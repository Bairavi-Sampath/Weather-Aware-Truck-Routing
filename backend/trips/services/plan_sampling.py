"""Checkpoint, ETA and heatmap sampling for a trip plan.

This module turns generated ORS routes into geometry-derived checkpoints and
corridor heatmap points, computes UTC ETAs from ORS step durations, assigns
half-distance checkpoint ownership, and attaches raw weather inputs for later
risk evaluation. Risk classification, ranking, recommendation, and HTTP
orchestration intentionally stay outside this module.
"""

from __future__ import annotations

import copy
import math
from collections.abc import Mapping, Sequence
from datetime import datetime, timedelta, timezone
from time import perf_counter
from typing import Any

from django.conf import settings

from .ors import METERS_PER_MILE
from .route_generator import (
    destination_point,
    haversine_m,
    point_and_bearing_at,
    point_at_distance,
)
from .weather import (
    ForecastWindow,
    WeatherClient,
    WeatherPoint,
    compute_forecast_window,
)

CHECKPOINT_INTERVAL_MILES = (10, 25, 50)
HEATMAP_ALONG_SPACING_MILES = 25.0
# Positive lateral values are to the left of the route's travel direction.
HEATMAP_LATERAL_BANDS_MILES = (0.0, 12.5, -12.5, 25.0, -25.0)
HEATMAP_DEDUPE_MILES = 2.0
HEATMAP_MAX_POINTS = 80
HEATMAP_HOUR_OFFSETS = tuple(range(0, 49))  # departure + 0..48 inclusive
WEATHER_POINT_REUSE_RADIUS_MILES = 5.0
WEATHER_KEYS = ("wind_speed_mph", "rain_inches", "snowfall_inches")


class PlanInputError(ValueError):
    """Invalid input for plan sampling."""

    code = "invalid_request"
    http_status = 400

    def __init__(self, message: str) -> None:
        self.message = message.strip()
        super().__init__(self.message)


def _to_utc(value: datetime) -> datetime:
    if value.tzinfo is None:
        return value.replace(tzinfo=timezone.utc)
    return value.astimezone(timezone.utc)


def _parse_departure(value: Any) -> datetime:
    if isinstance(value, datetime):
        return _to_utc(value)
    if not isinstance(value, str):
        raise PlanInputError("departure must be an ISO 8601 timestamp.")
    text = value.strip()
    if not text:
        raise PlanInputError("departure is required.")
    if text.lower().endswith("z"):
        text = f"{text[:-1]}+00:00"
    try:
        parsed = datetime.fromisoformat(text)
    except ValueError as exc:
        raise PlanInputError("departure must be a valid ISO 8601 timestamp.") from exc
    return _to_utc(parsed)


def _validate_interval(value: Any) -> int:
    if isinstance(value, bool):
        raise PlanInputError("Checkpoint interval must be 10, 25, or 50 miles.")
    try:
        interval = float(value)
    except (TypeError, ValueError) as exc:
        raise PlanInputError("Checkpoint interval must be 10, 25, or 50 miles.") from exc
    if not math.isfinite(interval) or interval not in CHECKPOINT_INTERVAL_MILES:
        raise PlanInputError("Checkpoint interval must be 10, 25, or 50 miles.")
    return int(interval)


def _number_or_none(value: Any) -> float | None:
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        return None
    number = float(value)
    return number if math.isfinite(number) else None


def _nonnegative_or_zero(value: Any) -> float:
    number = _number_or_none(value)
    if number is None or number < 0:
        return 0.0
    return number


def _geometry_data(
    route: Mapping[str, Any],
) -> tuple[list[tuple[float, float]], list[float], float, float]:
    geometry = route.get("geometry")
    if not isinstance(geometry, Mapping):
        raise PlanInputError("Route geometry is missing.")
    coordinates = geometry.get("coordinates")
    if not isinstance(coordinates, list) or len(coordinates) < 2:
        raise PlanInputError("Route geometry must contain at least two points.")

    points: list[tuple[float, float]] = []
    for coordinate in coordinates:
        if not isinstance(coordinate, (list, tuple)) or len(coordinate) < 2:
            raise PlanInputError("Route geometry contains an invalid coordinate.")
        longitude = _number_or_none(coordinate[0])
        latitude = _number_or_none(coordinate[1])
        if (
            latitude is None
            or longitude is None
            or not -90 <= latitude <= 90
            or not -180 <= longitude <= 180
        ):
            raise PlanInputError("Route geometry contains an invalid coordinate.")
        points.append((latitude, longitude))

    cumulative = [0.0]
    for first, second in zip(points, points[1:]):
        cumulative.append(cumulative[-1] + haversine_m(first, second))
    geometry_length_m = cumulative[-1]
    if geometry_length_m <= 0:
        raise PlanInputError("Route geometry has zero length.")

    route_distance_m = _number_or_none(route.get("distance_m"))
    if route_distance_m is None or route_distance_m <= 0:
        route_distance_m = geometry_length_m
    return points, cumulative, geometry_length_m, route_distance_m


def _route_point_at_distance(
    geometry: tuple[list[tuple[float, float]], list[float], float, float],
    target_m: float,
) -> tuple[float, float]:
    points, cumulative, geometry_length_m, route_distance_m = geometry
    clamped = max(0.0, min(route_distance_m, target_m))
    geometry_target_m = clamped / route_distance_m * geometry_length_m
    return point_at_distance(points, cumulative, geometry_target_m)


def _route_point_and_bearing_at_distance(
    geometry: tuple[list[tuple[float, float]], list[float], float, float],
    target_m: float,
) -> tuple[tuple[float, float], float]:
    points, cumulative, geometry_length_m, route_distance_m = geometry
    clamped = max(0.0, min(route_distance_m, target_m))
    geometry_target_m = clamped / route_distance_m * geometry_length_m
    return point_and_bearing_at(points, cumulative, geometry_target_m)


def _route_segments(route: Mapping[str, Any]) -> list[tuple[float, float]]:
    """Return ordered (distance_m, duration_seconds) travel segments."""

    steps = route.get("steps")
    segments: list[tuple[float, float]] = []
    if isinstance(steps, list):
        for step in steps:
            if not isinstance(step, Mapping):
                continue
            distance = _nonnegative_or_zero(step.get("distance_m"))
            duration = _nonnegative_or_zero(step.get("duration_seconds"))
            if distance > 0 or duration > 0:
                segments.append((distance, duration))
    if segments:
        return segments

    legs = route.get("legs")
    if isinstance(legs, list):
        for leg in legs:
            if not isinstance(leg, Mapping):
                continue
            distance = _nonnegative_or_zero(leg.get("distance_m"))
            duration = _nonnegative_or_zero(leg.get("duration_seconds"))
            if distance > 0 or duration > 0:
                segments.append((distance, duration))
    if segments:
        return segments

    distance = _number_or_none(route.get("distance_m"))
    duration = _number_or_none(route.get("duration_seconds"))
    if distance is not None and distance > 0:
        return [(distance, max(0.0, duration or 0.0))]
    return []


def _timing_profile(
    route: Mapping[str, Any],
) -> tuple[list[tuple[float, float, float, float]], float, float]:
    segments = _route_segments(route)
    profile: list[tuple[float, float, float, float]] = []
    cumulative_distance = 0.0
    cumulative_duration = 0.0
    for distance, duration in segments:
        start_distance = cumulative_distance
        start_duration = cumulative_duration
        cumulative_distance += distance
        cumulative_duration += duration
        if distance > 0:
            profile.append(
                (
                    start_distance,
                    cumulative_distance,
                    start_duration,
                    cumulative_duration,
                )
            )
    return profile, cumulative_distance, cumulative_duration


def eta_seconds_at_distance(
    route: Mapping[str, Any],
    target_m: float,
    *,
    route_distance_m: float | None = None,
) -> float:
    """Return elapsed seconds at a route distance using ORS step durations."""

    if route_distance_m is None:
        route_distance_m = _geometry_data(route)[3]
    if route_distance_m <= 0:
        return 0.0

    clamped = max(0.0, min(route_distance_m, float(target_m)))
    if clamped <= 0:
        return 0.0

    profile, total_step_distance, total_step_duration = _timing_profile(route)
    if clamped >= route_distance_m:
        return total_step_duration
    if total_step_distance <= 0:
        return total_step_duration * (clamped / route_distance_m)

    target_on_steps = clamped / route_distance_m * total_step_distance
    for start_distance, end_distance, start_time, end_time in profile:
        if target_on_steps <= end_distance:
            if end_distance <= start_distance:
                return start_time
            fraction = (target_on_steps - start_distance) / (
                end_distance - start_distance
            )
            fraction = max(0.0, min(1.0, fraction))
            return start_time + fraction * (end_time - start_time)
    return total_step_duration


def _checkpoint_distances(
    route_distance_m: float, interval_miles: int
) -> list[float]:
    interval_m = interval_miles * METERS_PER_MILE
    distances = [0.0]
    index = 1
    while index * interval_m < route_distance_m - 0.01:
        distances.append(index * interval_m)
        index += 1
    if not math.isclose(distances[-1], route_distance_m, abs_tol=0.01):
        distances.append(route_distance_m)
    else:
        distances[-1] = route_distance_m
    return distances


def _owned_distances_m(distances: Sequence[float]) -> list[float]:
    count = len(distances)
    if count == 1:
        return [0.0]
    owned: list[float] = []
    for index, distance in enumerate(distances):
        if index == 0:
            share = (distances[1] - distance) / 2
        elif index == count - 1:
            share = (distance - distances[index - 1]) / 2
        else:
            previous = (distance - distances[index - 1]) / 2
            following = (distances[index + 1] - distance) / 2
            share = previous + following
        owned.append(share)
    return owned


def _route_id(route: Mapping[str, Any], fallback: str) -> str:
    value = route.get("id")
    if value is None or str(value).strip() == "":
        return fallback
    return str(value)


def build_route_checkpoints(
    route: Mapping[str, Any],
    departure: datetime | str,
    interval_miles: Any,
    *,
    route_id: str | None = None,
) -> dict[str, Any]:
    """Build checkpoints, UTC ETAs, and owned miles for one route (no weather)."""

    if not isinstance(route, Mapping):
        raise PlanInputError("Each route must be an object.")
    departure_utc = _parse_departure(departure)
    interval = _validate_interval(interval_miles)
    geometry = _geometry_data(route)
    _points, _cumulative, _geometry_length_m, route_distance_m = geometry
    distances = _checkpoint_distances(route_distance_m, interval)
    owned_m = _owned_distances_m(distances)
    owned_total_m = sum(owned_m)
    if not math.isclose(owned_total_m, route_distance_m, rel_tol=1e-9, abs_tol=1e-6):
        raise PlanInputError(
            "Checkpoint ownership does not add up to the route length."
        )

    _profile, _step_distance, total_step_duration = _timing_profile(route)
    route_length_miles = route_distance_m / METERS_PER_MILE
    route_identifier = route_id or _route_id(route, "route")
    checkpoints: list[dict[str, Any]] = []
    last_index = len(distances) - 1
    for index, (distance_m, owned_miles_m) in enumerate(zip(distances, owned_m)):
        latitude, longitude = _route_point_at_distance(geometry, distance_m)
        elapsed_seconds = eta_seconds_at_distance(
            route,
            distance_m,
            route_distance_m=route_distance_m,
        )
        eta = departure_utc + timedelta(seconds=elapsed_seconds)
        checkpoints.append(
            {
                "index": index,
                "distance_miles": round(distance_m / METERS_PER_MILE, 3),
                "latitude": latitude,
                "longitude": longitude,
                "elapsed_seconds": round(elapsed_seconds, 3),
                "eta_utc": eta.isoformat(),
                "owned_miles": owned_miles_m / METERS_PER_MILE,
                "is_start": index == 0,
                "is_destination": index == last_index,
            }
        )

    last_eta = departure_utc + timedelta(seconds=total_step_duration)
    return {
        "route_id": route_identifier,
        "label": route.get("label"),
        "distance_m": route_distance_m,
        "distance_miles": round(route_length_miles, 3),
        "route_length_miles": route_length_miles,
        "duration_seconds": total_step_duration,
        "duration_minutes": round(total_step_duration / 60, 2),
        "last_eta_utc": last_eta.isoformat(),
        "owned_miles_total": owned_total_m / METERS_PER_MILE,
        "checkpoint_count": len(checkpoints),
        "checkpoints": checkpoints,
    }


class _NearbyWeatherPointRegistry:
    """Register weather lookup points, reusing a nearby existing point."""

    def __init__(self, threshold_m: float) -> None:
        self.threshold_m = max(0.0, float(threshold_m))
        self.points: list[tuple[float, float]] = []
        self._exact: dict[tuple[float, float], int] = {}
        self._cells: dict[tuple[int, int], list[int]] = {}
        if self.threshold_m > 0:
            self.latitude_cell = self.threshold_m / 111_320
        else:
            self.latitude_cell = 0.0

    def _keys(self, point: tuple[float, float]) -> tuple[int, int]:
        latitude, longitude = point
        latitude_key = math.floor(latitude / self.latitude_cell)
        longitude_cell = self.latitude_cell / max(
            math.cos(math.radians(latitude)), 0.2
        )
        longitude_key = math.floor(longitude / longitude_cell)
        return latitude_key, longitude_key

    def register(self, latitude: float, longitude: float) -> int:
        point = (float(latitude), float(longitude))
        if self.threshold_m <= 0:
            existing = self._exact.get(point)
            if existing is not None:
                return existing
            index = len(self.points)
            self.points.append(point)
            self._exact[point] = index
            return index

        latitude_key, longitude_key = self._keys(point)
        best_index: int | None = None
        best_distance = float("inf")
        for lat_offset in (-1, 0, 1):
            for lon_offset in (-1, 0, 1):
                for index in self._cells.get(
                    (latitude_key + lat_offset, longitude_key + lon_offset), []
                ):
                    distance = haversine_m(point, self.points[index])
                    if distance <= self.threshold_m and distance < best_distance:
                        best_index = index
                        best_distance = distance
        if best_index is not None:
            return best_index

        index = len(self.points)
        self.points.append(point)
        self._cells.setdefault((latitude_key, longitude_key), []).append(index)
        return index


class _UniquePointGrid:
    """Spatial deduplicator that remembers every route touching a point."""

    def __init__(self, threshold_m: float) -> None:
        self.threshold_m = threshold_m
        self.latitude_cell = threshold_m / 111_320
        self.cells: dict[tuple[int, int], list[int]] = {}
        self.points: list[tuple[float, float]] = []
        self.route_ids: list[set[str]] = []

    def _keys(self, point: tuple[float, float]) -> tuple[int, int]:
        latitude, longitude = point
        latitude_key = math.floor(latitude / self.latitude_cell)
        longitude_cell = self.latitude_cell / max(
            math.cos(math.radians(latitude)), 0.2
        )
        longitude_key = math.floor(longitude / longitude_cell)
        return latitude_key, longitude_key

    def add(self, point: tuple[float, float], route_id: str) -> int:
        latitude_key, longitude_key = self._keys(point)
        best_index: int | None = None
        best_distance = float("inf")
        for lat_offset in (-1, 0, 1):
            for lon_offset in (-1, 0, 1):
                for index in self.cells.get(
                    (latitude_key + lat_offset, longitude_key + lon_offset), []
                ):
                    distance = haversine_m(point, self.points[index])
                    if distance <= self.threshold_m and distance < best_distance:
                        best_index = index
                        best_distance = distance
        if best_index is not None:
            self.route_ids[best_index].add(route_id)
            return best_index

        index = len(self.points)
        self.points.append(point)
        self.route_ids.append({route_id})
        self.cells.setdefault((latitude_key, longitude_key), []).append(index)
        return index


def _sample_distances(route_distance_m: float, spacing_miles: float) -> list[float]:
    spacing_m = spacing_miles * METERS_PER_MILE
    distances = [0.0]
    index = 1
    while index * spacing_m < route_distance_m - 0.01:
        distances.append(index * spacing_m)
        index += 1
    if not math.isclose(distances[-1], route_distance_m, abs_tol=0.01):
        distances.append(route_distance_m)
    else:
        distances[-1] = route_distance_m
    return distances


def _evenly_select(
    items: Sequence[dict[str, Any]], limit: int
) -> list[dict[str, Any]]:
    if len(items) <= limit:
        return list(items)
    if limit == 1:
        return [items[0]]
    count = len(items)
    indices: list[int] = []
    seen: set[int] = set()
    for position in range(limit):
        index = (position * (count - 1)) // (limit - 1)
        while index in seen:
            index += 1
        seen.add(index)
        indices.append(index)
    return [items[index] for index in indices]


def build_heatmap_points(
    routes: Sequence[Mapping[str, Any]],
    *,
    along_spacing_miles: float = HEATMAP_ALONG_SPACING_MILES,
    lateral_bands_miles: Sequence[float] = HEATMAP_LATERAL_BANDS_MILES,
    dedupe_miles: float = HEATMAP_DEDUPE_MILES,
    max_points: int = HEATMAP_MAX_POINTS,
) -> list[dict[str, Any]]:
    """Sample corridor points across routes, deduplicate them, and cap count.

    Each point is returned once with every route ID whose sampled bands mapped
    to it. The cap uses deterministic even selection over the ordered list.
    """

    if not isinstance(routes, (list, tuple)) or not routes:
        raise PlanInputError("At least one route is required.")
    if along_spacing_miles <= 0 or dedupe_miles <= 0:
        raise PlanInputError("Heatmap spacing and dedupe distance must be positive.")
    if max_points < 1:
        raise PlanInputError("Heatmap point cap must be at least one.")

    grid = _UniquePointGrid(dedupe_miles * METERS_PER_MILE)
    for route_index, route in enumerate(routes):
        if not isinstance(route, Mapping):
            raise PlanInputError("Each route must be an object.")
        route_identifier = _route_id(route, f"route-{route_index + 1}")
        geometry = _geometry_data(route)
        route_distance_m = geometry[3]
        for along_m in _sample_distances(route_distance_m, along_spacing_miles):
            center, bearing = _route_point_and_bearing_at_distance(geometry, along_m)
            for lateral_miles in lateral_bands_miles:
                if lateral_miles == 0:
                    point = center
                else:
                    offset_bearing = (
                        (bearing - 90) % 360
                        if lateral_miles > 0
                        else (bearing + 90) % 360
                    )
                    point = destination_point(
                        center,
                        offset_bearing,
                        abs(lateral_miles) * METERS_PER_MILE,
                    )
                grid.add(point, route_identifier)

    points = [
        {
            "latitude": latitude,
            "longitude": longitude,
            "route_ids": sorted(grid.route_ids[index]),
        }
        for index, (latitude, longitude) in enumerate(grid.points)
    ]
    return _evenly_select(points, int(max_points))


def _weather_available(weather: Mapping[str, Any]) -> bool:
    return all(weather.get(key) is not None for key in WEATHER_KEYS)


def _new_weather_client() -> WeatherClient:
    return WeatherClient(
        base_url=settings.WEATHER_BASE_URL,
        timeout=settings.WEATHER_TIMEOUT_SECONDS,
        max_attempts=settings.WEATHER_MAX_ATTEMPTS,
        cache_ttl_seconds=settings.WEATHER_CACHE_TTL_SECONDS,
        max_coordinates_per_request=settings.WEATHER_MAX_COORDINATES_PER_REQUEST,
        coordinate_decimals=settings.WEATHER_COORDINATE_DECIMALS,
        max_retry_wait_seconds=settings.WEATHER_MAX_RETRY_WAIT_SECONDS,
        proxy_token=settings.WEATHER_PROXY_TOKEN,
    )


def build_plan_samples(
    routes: Sequence[Mapping[str, Any]],
    departure: datetime | str,
    interval_miles: Any,
    *,
    weather_client: WeatherClient | None = None,
    now: datetime | None = None,
) -> dict[str, Any]:
    """Build checkpoints, ETAs, heatmap points, and raw weather inputs.

    Weather is fetched in one batched sequence covering the later of the last
    route ETA and departure + 48 hours. Missing values stay ``None``. No risk
    levels, ranking, or recommendation are computed here.
    """

    started = perf_counter()
    departure_utc = _parse_departure(departure)
    interval = _validate_interval(interval_miles)
    if not isinstance(routes, (list, tuple)) or not routes:
        raise PlanInputError("At least one route is required.")

    route_checkpoint_data: list[dict[str, Any]] = []
    for index, route in enumerate(routes):
        if not isinstance(route, Mapping):
            raise PlanInputError("Each route must be an object.")
        route_checkpoint_data.append(
            build_route_checkpoints(
                route,
                departure_utc,
                interval,
                route_id=_route_id(route, f"route-{index + 1}"),
            )
        )

    last_route_eta = max(
        datetime.fromisoformat(item["last_eta_utc"])
        for item in route_checkpoint_data
    )
    forecast_window: ForecastWindow = compute_forecast_window(
        departure_utc,
        last_route_eta=last_route_eta,
        now=now,
    )
    heatmap_base = build_heatmap_points(routes)

    reuse_radius_miles = max(
        0.0,
        float(
            getattr(
                settings,
                "WEATHER_REUSE_RADIUS_MILES",
                WEATHER_POINT_REUSE_RADIUS_MILES,
            )
        ),
    )
    registry = _NearbyWeatherPointRegistry(
        reuse_radius_miles * METERS_PER_MILE
    )

    def register(latitude: float, longitude: float) -> int:
        return registry.register(latitude, longitude)

    checkpoint_weather_indices: list[list[int]] = []
    for item in route_checkpoint_data:
        indices = [
            register(checkpoint["latitude"], checkpoint["longitude"])
            for checkpoint in item["checkpoints"]
        ]
        checkpoint_weather_indices.append(indices)
    heatmap_weather_indices = [
        register(point["latitude"], point["longitude"]) for point in heatmap_base
    ]
    coordinates = list(registry.points)

    active_weather = weather_client or _new_weather_client()
    weather_points: list[WeatherPoint] = active_weather.fetch_hourly(
        coordinates,
        forecast_window=forecast_window,
    )
    if len(weather_points) != len(coordinates):
        raise PlanInputError(
            "The weather service returned an unexpected number of locations."
        )

    final_routes: list[dict[str, Any]] = []
    for item, indices in zip(route_checkpoint_data, checkpoint_weather_indices):
        final_item = copy.deepcopy(item)
        checkpoints = []
        for checkpoint, weather_index in zip(final_item["checkpoints"], indices):
            eta_utc = datetime.fromisoformat(checkpoint["eta_utc"])
            weather = active_weather.weather_at(
                weather_points[weather_index], eta_utc
            )
            checkpoint = dict(checkpoint)
            checkpoint["weather"] = weather
            checkpoint["weather_available"] = _weather_available(weather)
            checkpoints.append(checkpoint)
        final_item["checkpoints"] = checkpoints
        final_item["checkpoint_count"] = len(checkpoints)
        final_routes.append(final_item)

    final_heatmap: list[dict[str, Any]] = []
    for point, weather_index in zip(heatmap_base, heatmap_weather_indices):
        weather_point = weather_points[weather_index]
        hourly: list[dict[str, Any]] = []
        for offset in HEATMAP_HOUR_OFFSETS:
            target_time = departure_utc + timedelta(hours=offset)
            weather = active_weather.weather_at(weather_point, target_time)
            hourly.append(
                {
                    "offset_hours": offset,
                    "time_utc": target_time.isoformat(),
                    "wind_speed_mph": weather.get("wind_speed_mph"),
                    "rain_inches": weather.get("rain_inches"),
                    "snowfall_inches": weather.get("snowfall_inches"),
                    "weather_available": _weather_available(weather),
                }
            )
        point = dict(point)
        point["hourly"] = hourly
        final_heatmap.append(point)

    return {
        "departure_utc": departure_utc.isoformat(),
        "checkpoint_interval_miles": interval,
        "forecast_window": {
            "start_utc": forecast_window.start_hour.isoformat(),
            "end_utc": forecast_window.end_hour.isoformat(),
            "hours": forecast_window.hours,
            "last_route_eta_utc": last_route_eta.isoformat(),
        },
        "routes": final_routes,
        "heatmap_points": final_heatmap,
        "heatmap_point_count": len(final_heatmap),
        "generated_at": datetime.now(timezone.utc).isoformat(),
        "elapsed_ms": round((perf_counter() - started) * 1000, 1),
    }
