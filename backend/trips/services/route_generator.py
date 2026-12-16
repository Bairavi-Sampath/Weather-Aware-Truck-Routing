"""Generate and validate up to three HGV routes for one trip.

Only the direct route and two waypoint-based alternatives are produced. No
weather or UI concerns belong in this module.
"""

from __future__ import annotations

import copy
import hashlib
import json
import math
from collections.abc import Sequence
from time import perf_counter
from typing import Any

from django.conf import settings
from django.core.cache import cache
from django.utils import timezone

from .ors import (
    OrsBadRequest,
    OrsClient,
    OrsError,
    OrsInputError,
    OrsInvalidResponse,
    OrsNoRoute,
    OrsPlaceNotFound,
    weight_tonnes,
)

EARTH_RADIUS_M = 6_371_008.8
MAX_ORS_CALLS_PER_REQUEST = 10
MAX_CANDIDATE_DIRECTIONS = 8
OFFSET_FRACTIONS = (0.02, 0.04, 0.07, 0.12, 0.20, 0.30)
MIN_OFFSET_M = 1_500
MAX_OFFSET_M = 150_000
SNAP_RADIUS_M = 25_000
DURATION_LIMIT_FACTOR = 1.4
OVERLAP_DISTANCE_M = 1_000
OVERLAP_SAMPLE_M = 1_000
OVERLAP_LIMIT = 0.90
SPUR_WINDOW_M = 3_000
SPUR_STEP_M = 100
SPUR_CLOSE_M = 80
SPUR_MIN_M = 600
CACHE_VERSION = 2
DEFAULT_CACHE_TTL_SECONDS = 3_600


def haversine_m(first: tuple[float, float], second: tuple[float, float]) -> float:
    lat1, lon1 = map(math.radians, first)
    lat2, lon2 = map(math.radians, second)
    dlat = lat2 - lat1
    dlon = lon2 - lon1
    a = (
        math.sin(dlat / 2) ** 2
        + math.cos(lat1) * math.cos(lat2) * math.sin(dlon / 2) ** 2
    )
    return 2 * EARTH_RADIUS_M * math.asin(math.sqrt(a))


def bearing_degrees(first: tuple[float, float], second: tuple[float, float]) -> float:
    lat1, lon1 = map(math.radians, first)
    lat2, lon2 = map(math.radians, second)
    dlon = lon2 - lon1
    y = math.sin(dlon) * math.cos(lat2)
    x = math.cos(lat1) * math.sin(lat2) - math.sin(lat1) * math.cos(lat2) * math.cos(
        dlon
    )
    return (math.degrees(math.atan2(y, x)) + 360) % 360


def destination_point(
    origin: tuple[float, float], bearing: float, distance_m: float
) -> tuple[float, float]:
    lat1, lon1 = map(math.radians, origin)
    angular = distance_m / EARTH_RADIUS_M
    bearing_rad = math.radians(bearing)
    lat2 = math.asin(
        math.sin(lat1) * math.cos(angular)
        + math.cos(lat1) * math.sin(angular) * math.cos(bearing_rad)
    )
    lon2 = lon1 + math.atan2(
        math.sin(bearing_rad) * math.sin(angular) * math.cos(lat1),
        math.cos(angular) - math.sin(lat1) * math.sin(lat2),
    )
    return math.degrees(lat2), ((math.degrees(lon2) + 540) % 360) - 180


def _coordinate_latlon(coordinate: Sequence[Any]) -> tuple[float, float]:
    return float(coordinate[1]), float(coordinate[0])


def _geometry_points(geometry: dict[str, Any]) -> list[tuple[float, float]]:
    coordinates = geometry.get("coordinates")
    if not isinstance(coordinates, list) or len(coordinates) < 2:
        raise OrsNoRoute("The route has no usable geometry.")
    try:
        return [_coordinate_latlon(coordinate) for coordinate in coordinates]
    except (TypeError, ValueError, IndexError) as exc:
        raise OrsError("The route geometry is invalid.") from exc


def _cumulative_distances(points: Sequence[tuple[float, float]]) -> list[float]:
    cumulative = [0.0]
    for first, second in zip(points, points[1:]):
        cumulative.append(cumulative[-1] + haversine_m(first, second))
    return cumulative


def geometry_length_m(points: Sequence[tuple[float, float]]) -> float:
    return _cumulative_distances(points)[-1]


def point_at_distance(
    points: Sequence[tuple[float, float]],
    cumulative: Sequence[float],
    target_m: float,
) -> tuple[float, float]:
    if not points:
        raise ValueError("At least one point is required.")
    if target_m <= 0:
        return points[0]
    if target_m >= cumulative[-1]:
        return points[-1]

    low, high = 0, len(cumulative) - 1
    while low + 1 < high:
        middle = (low + high) // 2
        if cumulative[middle] <= target_m:
            low = middle
        else:
            high = middle

    segment_length = cumulative[high] - cumulative[low]
    if segment_length <= 0:
        return points[low]
    fraction = (target_m - cumulative[low]) / segment_length
    first = points[low]
    second = points[high]
    return (
        first[0] + (second[0] - first[0]) * fraction,
        first[1] + (second[1] - first[1]) * fraction,
    )


def midpoint_and_bearing(
    points: Sequence[tuple[float, float]],
) -> tuple[tuple[float, float], float, float]:
    cumulative = _cumulative_distances(points)
    total = cumulative[-1]
    if total <= 0:
        raise OrsNoRoute("The route has zero length.")

    middle_distance = total / 2
    middle = point_at_distance(points, cumulative, middle_distance)
    look_behind = point_at_distance(points, cumulative, max(0.0, middle_distance - 250))
    look_ahead = point_at_distance(
        points, cumulative, min(total, middle_distance + 250)
    )
    if look_behind == look_ahead:
        bearing = bearing_degrees(points[0], points[-1])
    else:
        bearing = bearing_degrees(look_behind, look_ahead)
    return middle, bearing, total


def offset_waypoint(
    midpoint: tuple[float, float],
    route_bearing: float,
    offset_m: float,
    side: str,
) -> tuple[float, float]:
    if side == "left":
        bearing = (route_bearing - 90) % 360
    elif side == "right":
        bearing = (route_bearing + 90) % 360
    else:
        raise ValueError("side must be left or right.")
    return destination_point(midpoint, bearing, offset_m)


def candidate_schedule(distance_m: float):
    seen_offsets: set[float] = set()
    for fraction in OFFSET_FRACTIONS:
        offset_m = min(
            max(distance_m * fraction, MIN_OFFSET_M),
            MAX_OFFSET_M,
        )
        key = round(offset_m, 1)
        if key in seen_offsets:
            continue
        seen_offsets.add(key)
        for side in ("left", "right"):
            yield side, fraction, offset_m


def sample_geometry(
    points: Sequence[tuple[float, float]], spacing_m: float = OVERLAP_SAMPLE_M
) -> list[tuple[float, float]]:
    if not points:
        return []
    if len(points) == 1 or spacing_m <= 0:
        return [points[0]]

    samples = [points[0]]
    next_sample = spacing_m
    traversed = 0.0

    for first, second in zip(points, points[1:]):
        segment_length = haversine_m(first, second)
        if segment_length <= 0:
            continue
        segment_end = traversed + segment_length
        while next_sample <= segment_end:
            fraction = (next_sample - traversed) / segment_length
            samples.append(
                (
                    first[0] + (second[0] - first[0]) * fraction,
                    first[1] + (second[1] - first[1]) * fraction,
                )
            )
            next_sample += spacing_m
        traversed = segment_end

    if samples[-1] != points[-1]:
        samples.append(points[-1])
    return samples


class _PointGrid:
    def __init__(self, threshold_m: float) -> None:
        self.threshold_m = threshold_m
        self.latitude_cell = threshold_m / 111_320
        self.cells: dict[tuple[int, int], list[tuple[float, float]]] = {}

    def _keys(self, point: tuple[float, float]) -> tuple[int, int]:
        latitude, longitude = point
        latitude_key = math.floor(latitude / self.latitude_cell)
        longitude_cell = self.latitude_cell / max(
            math.cos(math.radians(latitude)), 0.2
        )
        longitude_key = math.floor(longitude / longitude_cell)
        return latitude_key, longitude_key

    def add(self, point: tuple[float, float]) -> None:
        self.cells.setdefault(self._keys(point), []).append(point)

    def has_nearby(self, point: tuple[float, float]) -> bool:
        latitude_key, longitude_key = self._keys(point)
        for lat_offset in (-1, 0, 1):
            for lon_offset in (-1, 0, 1):
                for candidate in self.cells.get(
                    (latitude_key + lat_offset, longitude_key + lon_offset), []
                ):
                    if haversine_m(point, candidate) <= self.threshold_m:
                        return True
        return False


def overlap_ratio(
    candidate: Sequence[tuple[float, float]],
    reference: Sequence[tuple[float, float]],
    *,
    threshold_m: float = OVERLAP_DISTANCE_M,
    sample_m: float = OVERLAP_SAMPLE_M,
) -> float:
    candidate_samples = sample_geometry(candidate, sample_m)
    reference_samples = sample_geometry(reference, sample_m)
    if not candidate_samples or not reference_samples:
        return 0.0

    grid = _PointGrid(threshold_m)
    for point in reference_samples:
        grid.add(point)
    nearby = sum(1 for point in candidate_samples if grid.has_nearby(point))
    return nearby / len(candidate_samples)


def symmetric_overlap(
    first: Sequence[tuple[float, float]],
    second: Sequence[tuple[float, float]],
) -> float:
    return max(overlap_ratio(first, second), overlap_ratio(second, first))


def _points_between(
    points: Sequence[tuple[float, float]],
    cumulative: Sequence[float],
    start_m: float,
    end_m: float,
    step_m: float,
) -> list[tuple[float, float]]:
    if end_m <= start_m:
        return []
    result = []
    distance = start_m
    while distance <= end_m:
        result.append(point_at_distance(points, cumulative, distance))
        distance += step_m
    return result


def waypoint_spur_ratio(
    route: dict[str, Any],
    waypoint: tuple[float, float],
) -> float:
    """Return how much of the departure path retraces the approach path."""

    points = _geometry_points(route["geometry"])
    cumulative = _cumulative_distances(points)
    way_points = route.get("way_points")
    if isinstance(way_points, list) and len(way_points) >= 3:
        try:
            waypoint_index = int(way_points[1])
        except (TypeError, ValueError):
            waypoint_index = -1
    else:
        waypoint_index = -1

    if not 0 <= waypoint_index < len(points):
        waypoint_index = min(
            range(len(points)),
            key=lambda index: haversine_m(points[index], waypoint),
        )

    center_distance = cumulative[waypoint_index]
    approach = _points_between(
        points,
        cumulative,
        max(0.0, center_distance - SPUR_WINDOW_M),
        center_distance,
        SPUR_STEP_M,
    )
    departure = _points_between(
        points,
        cumulative,
        center_distance + SPUR_MIN_M,
        min(cumulative[-1], center_distance + SPUR_WINDOW_M),
        SPUR_STEP_M,
    )
    if not approach or not departure:
        return 0.0

    grid = _PointGrid(SPUR_CLOSE_M)
    for point in approach:
        grid.add(point)
    retracing = sum(1 for point in departure if grid.has_nearby(point))
    return retracing / len(departure)


def has_waypoint_spur(route: dict[str, Any], waypoint: tuple[float, float]) -> bool:
    ratio = waypoint_spur_ratio(route, waypoint)
    return ratio >= 0.5


def _validate_point(value: Sequence[Any], name: str) -> tuple[float, float]:
    if not isinstance(value, (tuple, list)) or len(value) != 2:
        raise OrsInputError(f"{name} must contain latitude and longitude.")
    try:
        latitude = float(value[0])
        longitude = float(value[1])
    except (TypeError, ValueError) as exc:
        raise OrsInputError(f"{name} must contain numeric coordinates.") from exc
    if not (math.isfinite(latitude) and math.isfinite(longitude)):
        raise OrsInputError(f"{name} must contain finite coordinates.")
    if not -90 <= latitude <= 90:
        raise OrsInputError(f"{name}.lat must be between -90 and 90.")
    if not -180 <= longitude <= 180:
        raise OrsInputError(f"{name}.lon must be between -180 and 180.")
    return latitude, longitude


def _cache_key(
    origin: tuple[float, float],
    destination: tuple[float, float],
    load_lbs: float,
) -> str:
    payload = json.dumps(
        {
            "version": CACHE_VERSION,
            "max_calls": MAX_ORS_CALLS_PER_REQUEST,
            "origin": origin,
            "destination": destination,
            "load_lbs": load_lbs,
        },
        sort_keys=True,
        separators=(",", ":"),
    )
    digest = hashlib.sha256(payload.encode("utf-8")).hexdigest()
    return f"weatherroute:routes:v{CACHE_VERSION}:{digest}"


def _new_client() -> OrsClient:
    return OrsClient(
        settings.ORS_API_KEY,
        base_url=settings.ORS_BASE_URL,
        timeout=settings.ORS_TIMEOUT_SECONDS,
        max_attempts=settings.ORS_MAX_ATTEMPTS,
    )


def _route_base(route: dict[str, Any], route_id: str, label: str) -> dict[str, Any]:
    route = copy.deepcopy(route)
    route.update(
        {
            "id": route_id,
            "label": label,
            "out_and_back": False,
            "overlap_ratio": 0.0,
            "overlap": {"max": 0.0, "with": {}},
        }
    )
    return route


def _rejection_warning(
    routes: list[dict[str, Any]],
    attempts: list[dict[str, Any]],
    calls_used: int,
    direction_attempts: int,
) -> list[str]:
    if len(routes) >= 3:
        return []

    warnings = [
        (
            f"Only {len(routes)} valid route"
            f"{'' if len(routes) == 1 else 's'} could be generated."
        )
    ]
    rejected = [attempt for attempt in attempts if attempt["status"] != "accepted"]
    if rejected:
        counts: dict[str, int] = {}
        for attempt in rejected:
            counts[attempt["status"]] = counts.get(attempt["status"], 0) + 1
        labels = {
            "snap_failed": "waypoint had no road within the snap radius",
            "no_route": "no usable route through the waypoint",
            "too_long": "duration exceeded 1.4x the direct route",
            "overlap": "route mostly overlapped an accepted route",
            "spur": "route contained an out-and-back spur at the waypoint",
            "error": "ORS rejected the candidate",
        }
        reasons = ", ".join(
            f"{labels.get(status, status)} ({count})"
            for status, count in sorted(counts.items())
        )
        warnings.append(f"Alternative candidates rejected: {reasons}.")
    if direction_attempts >= MAX_CANDIDATE_DIRECTIONS and len(routes) < 3:
        warnings.append(
            f"The limit of {MAX_CANDIDATE_DIRECTIONS} candidate routes was reached."
        )
    elif calls_used >= MAX_ORS_CALLS_PER_REQUEST and len(routes) < 3:
        warnings.append(
            f"The ORS call limit of {MAX_ORS_CALLS_PER_REQUEST} was reached."
        )
    return warnings


def _snap_raw_waypoints(
    client: OrsClient,
    raw_waypoints: Sequence[tuple[float, float]],
) -> list[dict[str, Any] | None]:
    if not raw_waypoints:
        return []
    try:
        snapped = client.snap(list(raw_waypoints), radius_m=SNAP_RADIUS_M)
    except (OrsBadRequest, OrsNoRoute, OrsInvalidResponse, OrsPlaceNotFound):
        return [None] * len(raw_waypoints)
    if not isinstance(snapped, list):
        return [None] * len(raw_waypoints)
    padded = list(snapped[: len(raw_waypoints)])
    padded.extend([None] * (len(raw_waypoints) - len(padded)))
    return padded


def _attach_overlap_matrix(routes: list[dict[str, Any]]) -> None:
    for route in routes:
        route["overlap"] = {"max": 0.0, "with": {}}
        route["overlap_ratio"] = 0.0

    for first_index, first in enumerate(routes):
        first_points = _geometry_points(first["geometry"])
        for second in routes[first_index + 1 :]:
            ratio = symmetric_overlap(first_points, _geometry_points(second["geometry"]))
            rounded = round(ratio, 4)
            first["overlap"]["with"][second["id"]] = rounded
            second["overlap"]["with"][first["id"]] = rounded
            if rounded > first["overlap"]["max"]:
                first["overlap"]["max"] = rounded
            if rounded > second["overlap"]["max"]:
                second["overlap"]["max"] = rounded
            first["overlap_ratio"] = first["overlap"]["max"]
            second["overlap_ratio"] = second["overlap"]["max"]


def generate_routes(
    origin: Sequence[Any],
    destination: Sequence[Any],
    load_lbs: Any,
    *,
    client: OrsClient | None = None,
) -> dict[str, Any]:
    started = perf_counter()
    origin_point = _validate_point(origin, "origin")
    destination_point_value = _validate_point(destination, "destination")
    if origin_point == destination_point_value:
        raise OrsInputError("Origin and destination must be different.")
    load_value = float(weight_tonnes(load_lbs))

    cache_key = _cache_key(origin_point, destination_point_value, load_value)
    cached = cache.get(cache_key)
    if cached is not None:
        result = copy.deepcopy(cached)
        result["cache_hit"] = True
        result["ors_calls_used"] = 0
        result["elapsed_ms"] = round((perf_counter() - started) * 1000, 1)
        return result

    active_client = client or _new_client()
    calls_used = 0
    attempts: list[dict[str, Any]] = []

    direct = active_client.directions_via(
        [origin_point, destination_point_value], load_lbs
    )
    calls_used += 1
    direct = _route_base(direct, "A", "Direct")
    direct["side"] = None
    direct["waypoint"] = None
    direct["offset"] = None
    direct["snap"] = None
    routes = [direct]

    direct_points = _geometry_points(direct["geometry"])
    midpoint, route_bearing, direct_distance_m = midpoint_and_bearing(direct_points)
    accepted: dict[str, dict[str, Any]] = {"left": None, "right": None}

    candidate_specs: list[dict[str, Any]] = []
    for side, fraction, offset_m in candidate_schedule(direct_distance_m):
        raw_waypoint = offset_waypoint(midpoint, route_bearing, offset_m, side)
        candidate_specs.append(
            {
                "side": side,
                "fraction": fraction,
                "offset_m": offset_m,
                "raw_waypoint": raw_waypoint,
            }
        )

    snap_results: list[dict[str, Any] | None] = [None] * len(candidate_specs)
    if candidate_specs and calls_used < MAX_ORS_CALLS_PER_REQUEST:
        calls_used += 1
        snap_results = _snap_raw_waypoints(
            active_client,
            [spec["raw_waypoint"] for spec in candidate_specs],
        )

    direction_attempts = 0
    for spec, snap_result in zip(candidate_specs, snap_results):
        side = spec["side"]
        if accepted[side] is not None:
            continue
        if direction_attempts >= MAX_CANDIDATE_DIRECTIONS:
            break
        if calls_used >= MAX_ORS_CALLS_PER_REQUEST:
            break

        raw_waypoint = spec["raw_waypoint"]
        attempt = {
            "side": side,
            "fraction": spec["fraction"],
            "offset_m": round(spec["offset_m"], 1),
            "raw_waypoint": {
                "lat": round(raw_waypoint[0], 6),
                "lon": round(raw_waypoint[1], 6),
            },
            "waypoint": None,
            "snap_name": None,
            "snapped_distance_m": None,
            "status": "accepted",
            "duration_ratio": None,
            "overlap": None,
            "spur_ratio": None,
        }

        if snap_result is None:
            attempt["status"] = "snap_failed"
            attempts.append(attempt)
            continue

        waypoint = (float(snap_result["lat"]), float(snap_result["lon"]))
        attempt["waypoint"] = {
            "lat": round(waypoint[0], 6),
            "lon": round(waypoint[1], 6),
        }
        attempt["snap_name"] = snap_result.get("name")
        attempt["snapped_distance_m"] = snap_result.get("snapped_distance_m")

        direction_attempts += 1
        calls_used += 1
        try:
            candidate = active_client.directions_via(
                [origin_point, waypoint, destination_point_value], load_lbs
            )
        except (OrsNoRoute, OrsBadRequest, OrsInputError):
            attempt["status"] = "no_route"
            attempts.append(attempt)
            continue
        except OrsError:
            raise

        route_id = "B" if side == "left" else "C"
        candidate = _route_base(
            candidate,
            route_id,
            "Left alternative" if side == "left" else "Right alternative",
        )
        candidate["side"] = side
        candidate["waypoint"] = {
            "lat": round(waypoint[0], 6),
            "lon": round(waypoint[1], 6),
        }
        candidate["offset"] = {
            "fraction": spec["fraction"],
            "meters": round(spec["offset_m"], 1),
        }
        candidate["snap"] = {
            "name": snap_result.get("name"),
            "distance_m": snap_result.get("snapped_distance_m"),
        }

        duration = float(candidate.get("duration_seconds") or 0)
        direct_duration = float(direct.get("duration_seconds") or 0)
        duration_ratio = duration / direct_duration if direct_duration else 0
        attempt["duration_ratio"] = round(duration_ratio, 4)
        if duration_ratio > DURATION_LIMIT_FACTOR:
            attempt["status"] = "too_long"
            attempts.append(attempt)
            continue

        spur_ratio = waypoint_spur_ratio(candidate, waypoint)
        attempt["spur_ratio"] = round(spur_ratio, 4)
        if spur_ratio >= 0.5:
            attempt["status"] = "spur"
            attempts.append(attempt)
            continue

        candidate_points = _geometry_points(candidate["geometry"])
        overlaps = {}
        for existing in routes:
            overlaps[existing["id"]] = symmetric_overlap(
                candidate_points, _geometry_points(existing["geometry"])
            )
        worst_overlap = max(overlaps.values(), default=0.0)
        attempt["overlap"] = round(worst_overlap, 4)
        if worst_overlap >= OVERLAP_LIMIT:
            attempt["status"] = "overlap"
            attempts.append(attempt)
            continue

        candidate["overlap"]["with"] = {
            route_id: round(value, 4) for route_id, value in overlaps.items()
        }
        candidate["overlap"]["max"] = round(worst_overlap, 4)
        candidate["overlap_ratio"] = round(worst_overlap, 4)
        routes.append(candidate)
        accepted[side] = candidate
        attempts.append(attempt)
        if accepted["left"] is not None and accepted["right"] is not None:
            break

    _attach_overlap_matrix(routes)
    warnings = _rejection_warning(
        routes,
        attempts,
        calls_used,
        direction_attempts,
    )
    result = {
        "routes": routes,
        "warnings": warnings,
        "ors_calls_used": calls_used,
        "max_ors_calls": MAX_ORS_CALLS_PER_REQUEST,
        "cache_hit": False,
        "generated_at": timezone.now().isoformat(),
        "elapsed_ms": round((perf_counter() - started) * 1000, 1),
        "attempts": attempts,
    }
    ttl = getattr(settings, "ROUTE_CACHE_TTL_SECONDS", DEFAULT_CACHE_TTL_SECONDS)
    cache.set(cache_key, copy.deepcopy(result), timeout=ttl)
    return result
