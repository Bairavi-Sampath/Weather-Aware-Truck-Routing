"""Pure-ish trip planning orchestration for POST /api/trips/plan/.

This module validates the plan request, runs geocoding, route generation,
weather sampling, risk evaluation/recommendation, and simplifies route geometry
only for the HTTP response. All calculations use the original ORS geometry.
"""

from __future__ import annotations

import json
import math
from collections.abc import Callable, Mapping, Sequence
from datetime import datetime, timezone
from time import perf_counter
from typing import Any

from .ors import (
    OrsError,
    OrsInputError,
    OrsInvalidResponse,
    OrsPlaceNotFound,
    parse_lat_lon,
    weight_tonnes,
)
from .plan_sampling import build_plan_samples
from .recommendation import analyze_plan
from .route_generator import generate_routes
from .weather import WeatherClient, compute_forecast_window

CHECKPOINT_INTERVALS = (10, 25, 50)
GEOMETRY_SIMPLIFY_TOLERANCE_M = 25.0
MAX_PLACE_QUERY_LENGTH = 200
MAX_LABEL_LENGTH = 300


def _parse_departure(value: Any) -> datetime:
    if not isinstance(value, str):
        raise OrsInputError(
            "departure is required and must be an ISO 8601 timestamp with a timezone, "
            "for example 2026-12-19T13:00:00Z."
        )
    text = value.strip()
    if not text:
        raise OrsInputError("departure is required.")
    normalized = f"{text[:-1]}+00:00" if text.lower().endswith("z") else text
    try:
        parsed = datetime.fromisoformat(normalized)
    except ValueError as exc:
        raise OrsInputError(
            "departure must be a valid ISO 8601 timestamp, for example "
            "2026-12-19T13:00:00Z."
        ) from exc
    if parsed.tzinfo is None:
        raise OrsInputError(
            "departure must include a timezone offset, for example "
            "2026-12-19T13:00:00Z."
        )
    return parsed.astimezone(timezone.utc)


def _validate_interval(value: Any) -> int:
    if isinstance(value, bool):
        raise OrsInputError("interval_miles must be 10, 25, or 50 miles.")
    try:
        interval = float(value)
    except (TypeError, ValueError) as exc:
        raise OrsInputError(
            "interval_miles must be 10, 25, or 50 miles."
        ) from exc
    if not math.isfinite(interval) or interval not in CHECKPOINT_INTERVALS:
        raise OrsInputError("interval_miles must be 10, 25, or 50 miles.")
    return int(interval)


def _validate_load(load_lbs: Any) -> float:
    # Reuse the same validation/weight helper as routing so the endpoint and
    # ORS weight conversion agree on what a valid load is.
    weight_tonnes(load_lbs)
    return float(load_lbs)


def _clean_label(raw: Any, field: str, fallback: str) -> str:
    if raw is None:
        return fallback
    if not isinstance(raw, str):
        raise OrsInputError(f"{field}.label must be a string.")
    label = raw.strip()
    if not label:
        return fallback
    if len(label) > MAX_LABEL_LENGTH:
        raise OrsInputError(
            f"{field}.label must be {MAX_LABEL_LENGTH} characters or fewer."
        )
    return label


def _validate_place_input(raw_value: Any, field: str) -> None:
    if isinstance(raw_value, str):
        query = raw_value.strip()
        if not query:
            raise OrsInputError(f"{field} is required.")
        if len(query) > MAX_PLACE_QUERY_LENGTH:
            raise OrsInputError(
                f"{field} search text must be {MAX_PLACE_QUERY_LENGTH} characters or fewer."
            )
        return
    if isinstance(raw_value, Mapping):
        parse_lat_lon(raw_value, field)
        _clean_label(
            raw_value.get("label"),
            field,
            f"{raw_value.get('lat')}, {raw_value.get('lon')}",
        )
        return
    if raw_value is None:
        raise OrsInputError(f"{field} is required.")
    raise OrsInputError(
        f"{field} must be a place name or an object with numeric lat and lon."
    )


def _resolve_place(
    ors_client: Any,
    raw_value: Any,
    field: str,
) -> dict[str, Any]:
    if isinstance(raw_value, str):
        query = raw_value.strip()
        if not query:
            raise OrsInputError(f"{field} is required.")
        if len(query) > MAX_PLACE_QUERY_LENGTH:
            raise OrsInputError(
                f"{field} search text must be {MAX_PLACE_QUERY_LENGTH} characters or fewer."
            )
        try:
            results = ors_client.geocode(query, limit=1)
        except OrsPlaceNotFound as exc:
            raise OrsPlaceNotFound(
                f"No place matched the {field} search."
            ) from exc
        if not isinstance(results, list) or not results:
            raise OrsPlaceNotFound(f"No place matched the {field} search.")
        top = results[0]
        if not isinstance(top, Mapping):
            raise OrsInvalidResponse()
        try:
            lat = float(top["lat"])
            lon = float(top["lon"])
        except (KeyError, TypeError, ValueError) as exc:
            raise OrsInvalidResponse() from exc
        if not (
            math.isfinite(lat)
            and math.isfinite(lon)
            and -90 <= lat <= 90
            and -180 <= lon <= 180
        ):
            raise OrsInvalidResponse()
        raw_label = top.get("label")
        label = (
            raw_label.strip()
            if isinstance(raw_label, str) and raw_label.strip()
            else query
        )
        if len(label) > MAX_LABEL_LENGTH:
            label = label[:MAX_LABEL_LENGTH]
        return {
            "lat": lat,
            "lon": lon,
            "label": label,
            "query": query,
        }

    if isinstance(raw_value, Mapping):
        lat, lon = parse_lat_lon(raw_value, field)
        fallback = f"{lat:.5f}, {lon:.5f}"
        label = _clean_label(raw_value.get("label"), field, fallback)
        return {"lat": lat, "lon": lon, "label": label}

    if raw_value is None:
        raise OrsInputError(f"{field} is required.")
    raise OrsInputError(
        f"{field} must be a place name or an object with numeric lat and lon."
    )


def simplify_route_coordinates(
    coordinates: Sequence[Sequence[Any]],
    tolerance_m: float = GEOMETRY_SIMPLIFY_TOLERANCE_M,
) -> list[list[float]]:
    """Return Ramer-Douglas-Peucker simplified [lon, lat] coordinates.

    Only the response copy is simplified. Endpoints are always preserved.
    """

    points: list[tuple[float, float]] = []
    for coordinate in coordinates:
        if not isinstance(coordinate, (list, tuple)) or len(coordinate) < 2:
            raise OrsInvalidResponse()
        try:
            longitude = float(coordinate[0])
            latitude = float(coordinate[1])
        except (TypeError, ValueError) as exc:
            raise OrsInvalidResponse() from exc
        if not (
            math.isfinite(latitude)
            and math.isfinite(longitude)
            and -90 <= latitude <= 90
            and -180 <= longitude <= 180
        ):
            raise OrsInvalidResponse()
        points.append((longitude, latitude))

    if len(points) <= 2 or tolerance_m <= 0:
        return [[longitude, latitude] for longitude, latitude in points]

    mean_latitude = math.radians(
        sum(latitude for _longitude, latitude in points) / len(points)
    )
    longitude_scale = 111_320.0 * max(math.cos(mean_latitude), 0.01)
    latitude_scale = 111_320.0
    projected = [
        (longitude * longitude_scale, latitude * latitude_scale)
        for longitude, latitude in points
    ]

    def segment_distance_sq(
        point: tuple[float, float],
        start: tuple[float, float],
        end: tuple[float, float],
    ) -> float:
        dx = end[0] - start[0]
        dy = end[1] - start[1]
        length_sq = dx * dx + dy * dy
        if length_sq <= 0:
            return (point[0] - start[0]) ** 2 + (point[1] - start[1]) ** 2
        fraction = (
            (point[0] - start[0]) * dx + (point[1] - start[1]) * dy
        ) / length_sq
        fraction = max(0.0, min(1.0, fraction))
        closest_x = start[0] + dx * fraction
        closest_y = start[1] + dy * fraction
        return (point[0] - closest_x) ** 2 + (point[1] - closest_y) ** 2

    tolerance_sq = float(tolerance_m) ** 2
    keep = [False] * len(points)
    keep[0] = True
    keep[-1] = True
    stack: list[tuple[int, int]] = [(0, len(points) - 1)]
    while stack:
        first_index, last_index = stack.pop()
        if last_index <= first_index + 1:
            continue
        max_distance_sq = -1.0
        farthest_index = first_index
        start = projected[first_index]
        end = projected[last_index]
        for index in range(first_index + 1, last_index):
            distance_sq = segment_distance_sq(projected[index], start, end)
            if distance_sq > max_distance_sq:
                max_distance_sq = distance_sq
                farthest_index = index
        if max_distance_sq > tolerance_sq:
            keep[farthest_index] = True
            stack.append((first_index, farthest_index))
            stack.append((farthest_index, last_index))

    return [
        [longitude, latitude]
        for (longitude, latitude), selected in zip(points, keep)
        if selected
    ]


def _response_geometry(
    original_route: Mapping[str, Any],
    tolerance_m: float,
) -> tuple[dict[str, Any], dict[str, Any]]:
    geometry = original_route.get("geometry")
    if not isinstance(geometry, Mapping):
        raise OrsInvalidResponse()
    coordinates = geometry.get("coordinates")
    if not isinstance(coordinates, list) or len(coordinates) < 2:
        raise OrsInvalidResponse()
    simplified = simplify_route_coordinates(coordinates, tolerance_m)
    # Frontend geometry is [latitude, longitude], rounded to ~0.1 m.
    frontend_coordinates = [
        [round(latitude, 6), round(longitude, 6)]
        for longitude, latitude in simplified
    ]
    stats = {
        "original_points": len(coordinates),
        "response_points": len(frontend_coordinates),
        "tolerance_m": tolerance_m,
    }
    return (
        {"type": "LineString", "coordinates": frontend_coordinates},
        stats,
    )


def _heatmap_response(point: Mapping[str, Any]) -> dict[str, Any]:
    hourly = []
    for hour in point.get("hourly", []):
        hourly.append(
            {
                "offset_hours": hour.get("offset_hours"),
                "time_utc": hour.get("time_utc"),
                "risk_level": hour.get("risk_level"),
                "risk_reason": hour.get("risk_reason"),
                "available": bool(hour.get("risk_available")),
            }
        )
    return {
        "latitude": point.get("latitude"),
        "longitude": point.get("longitude"),
        "route_ids": point.get("route_ids", []),
        "hourly": hourly,
    }


def _route_response(
    analyzed_route: Mapping[str, Any],
    original_route: Mapping[str, Any],
    tolerance_m: float,
) -> tuple[dict[str, Any], dict[str, Any]]:
    geometry, stats = _response_geometry(original_route, tolerance_m)
    route_id = str(
        analyzed_route.get("route_id")
        or analyzed_route.get("id")
        or original_route.get("id")
        or ""
    )
    response_route = {
        "id": route_id,
        "route_id": route_id,
        "label": analyzed_route.get("label")
        or original_route.get("label"),
        "distance_m": analyzed_route.get("distance_m"),
        "distance_miles": analyzed_route.get("distance_miles"),
        "duration_seconds": analyzed_route.get("duration_seconds"),
        "duration_minutes": analyzed_route.get("duration_minutes"),
        "last_eta_utc": analyzed_route.get("last_eta_utc"),
        "checkpoint_count": analyzed_route.get("checkpoint_count"),
        "owned_miles_total": analyzed_route.get("owned_miles_total"),
        "complete": analyzed_route.get("complete"),
        "metrics": analyzed_route.get("metrics"),
        "geometry": geometry,
        "geometry_point_count": stats["response_points"],
        "original_geometry_point_count": stats["original_points"],
        "checkpoints": analyzed_route.get("checkpoints", []),
    }
    return response_route, stats


def _attach_response_size(payload: dict[str, Any]) -> dict[str, Any]:
    """Attach the exact UTF-8 byte length of the compact JSON response."""

    result = dict(payload)
    result["response_size_bytes"] = 0
    for _ in range(5):
        encoded = json.dumps(
            result,
            separators=(",", ":"),
            ensure_ascii=True,
        ).encode("utf-8")
        size = len(encoded)
        if result["response_size_bytes"] == size:
            break
        result["response_size_bytes"] = size
    return result


def plan_trip(
    origin: Any,
    destination: Any,
    departure: Any,
    load_lbs: Any,
    interval_miles: Any,
    *,
    ors_client: Any = None,
    ors_client_factory: Callable[[], Any] | None = None,
    weather_client: WeatherClient | None = None,
    now: datetime | None = None,
    geometry_tolerance_m: float = GEOMETRY_SIMPLIFY_TOLERANCE_M,
) -> dict[str, Any]:
    """Validate and run a complete trip plan, returning the response payload."""

    started = perf_counter()
    now_utc = now.astimezone(timezone.utc) if now is not None else datetime.now(timezone.utc)

    # Validate all inputs and the departure horizon before spending ORS calls.
    departure_utc = _parse_departure(departure)
    interval = _validate_interval(interval_miles)
    load_value = _validate_load(load_lbs)
    compute_forecast_window(departure_utc, now=now_utc)
    _validate_place_input(origin, "origin")
    _validate_place_input(destination, "destination")

    if (
        isinstance(origin, str)
        and isinstance(destination, str)
        and origin.strip().casefold() == destination.strip().casefold()
    ):
        raise OrsInputError("Origin and destination must be different.")
    if isinstance(origin, Mapping) and isinstance(destination, Mapping):
        if parse_lat_lon(origin, "origin") == parse_lat_lon(
            destination, "destination"
        ):
            raise OrsInputError("Origin and destination must be different.")

    active_ors_client = ors_client
    if active_ors_client is None:
        if ors_client_factory is None:
            raise OrsError("The routing service is not available.")
        active_ors_client = ors_client_factory()

    geocode_started = perf_counter()
    resolved_origin = _resolve_place(active_ors_client, origin, "origin")
    resolved_destination = _resolve_place(
        active_ors_client, destination, "destination"
    )
    if (resolved_origin["lat"], resolved_origin["lon"]) == (
        resolved_destination["lat"],
        resolved_destination["lon"],
    ):
        raise OrsInputError("Origin and destination must be different.")
    geocoding_ms = round((perf_counter() - geocode_started) * 1000, 1)

    routing_started = perf_counter()
    route_result = generate_routes(
        (resolved_origin["lat"], resolved_origin["lon"]),
        (resolved_destination["lat"], resolved_destination["lon"]),
        load_lbs,
        client=active_ors_client,
    )
    routing_ms = round((perf_counter() - routing_started) * 1000, 1)

    sampling_started = perf_counter()
    sampled_plan = build_plan_samples(
        route_result.get("routes", []),
        departure_utc,
        interval,
        weather_client=weather_client,
        now=now_utc,
    )
    sampling_weather_ms = round((perf_counter() - sampling_started) * 1000, 1)

    analysis_started = perf_counter()
    analyzed = analyze_plan(sampled_plan, load_value)
    risk_recommendation_ms = round((perf_counter() - analysis_started) * 1000, 1)

    simplification_started = perf_counter()
    original_routes_by_id: dict[str, dict[str, Any]] = {}
    for route in route_result.get("routes", []):
        route_id = str(route.get("id") or route.get("route_id") or "")
        original_routes_by_id[route_id] = route

    routes_response: list[dict[str, Any]] = []
    total_original_points = 0
    total_response_points = 0
    for analyzed_route in analyzed.get("routes", []):
        route_id = str(analyzed_route.get("route_id") or "")
        original_route = original_routes_by_id.get(route_id)
        if original_route is None:
            raise OrsInvalidResponse()
        route_response, stats = _route_response(
            analyzed_route,
            original_route,
            geometry_tolerance_m,
        )
        total_original_points += stats["original_points"]
        total_response_points += stats["response_points"]
        routes_response.append(route_response)
    simplification_ms = round((perf_counter() - simplification_started) * 1000, 1)

    recommendation = analyzed["recommendation"]
    warnings = list(route_result.get("warnings") or [])
    incomplete_ids = recommendation.get("incomplete_route_ids") or []
    if incomplete_ids:
        warnings.append(
            "Incomplete routes cannot be recommended because weather data is "
            f"unavailable: {', '.join(incomplete_ids)}."
        )

    total_ms = round((perf_counter() - started) * 1000, 1)
    return _attach_response_size({
        "origin": {
            "lat": resolved_origin["lat"],
            "lon": resolved_origin["lon"],
            "label": resolved_origin["label"],
        },
        "destination": {
            "lat": resolved_destination["lat"],
            "lon": resolved_destination["lon"],
            "label": resolved_destination["label"],
        },
        "departure_utc": analyzed["departure_utc"],
        "load_lbs": load_value,
        "checkpoint_interval_miles": analyzed["checkpoint_interval_miles"],
        "forecast_window": analyzed["forecast_window"],
        "routes": routes_response,
        "ranking": analyzed["ranking"],
        "recommendation": recommendation,
        "recommended_route_id": analyzed["recommended_route_id"],
        "heatmap_points": [
            _heatmap_response(point)
            for point in analyzed.get("heatmap_points", [])
        ],
        "heatmap_point_count": len(analyzed.get("heatmap_points", [])),
        "warnings": warnings,
        "geometry_simplification": {
            "tolerance_m": geometry_tolerance_m,
            "original_points": total_original_points,
            "response_points": total_response_points,
        },
        "generated_at": datetime.now(timezone.utc).isoformat(),
        "elapsed_ms": total_ms,
        "timings_ms": {
            "geocoding": geocoding_ms,
            "routing": routing_ms,
            "sampling_weather": sampling_weather_ms,
            "risk_recommendation": risk_recommendation_ms,
            "geometry_simplification": simplification_ms,
            "total": total_ms,
        },
        "route_cache_hit": bool(route_result.get("cache_hit")),
        "ors_calls_used": route_result.get("ors_calls_used"),
    })
