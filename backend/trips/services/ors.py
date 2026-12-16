"""Small, testable client for the openrouteservice public API.

The API key is sent in the Authorization header and is never included in URLs,
exception messages, or logs.
"""

from __future__ import annotations

import math
import threading
import time
from collections.abc import Mapping, Sequence
from typing import Any

import requests

LB_PER_METRIC_TONNE = 2204.6226218487757
TRUCK_WEIGHT_LBS = 35_000
METERS_PER_MILE = 1609.344
DEFAULT_BASE_URL = "https://api.heigit.org"
GEOCODE_PATH = "/pelias/v1/search"
DIRECTIONS_PATH = "/openrouteservice/v2/directions/driving-hgv/geojson"
SNAP_PATH = "/openrouteservice/v2/snap/driving-hgv/json"

RETRYABLE_STATUS_CODES = {429, 500, 502, 503, 504}


class OrsError(Exception):
    """Base class for errors that are safe to return to an API client."""

    code = "ors_error"
    http_status = 502
    default_message = "The routing service is unavailable."

    def __init__(
        self,
        message: str | None = None,
        *,
        retry_after: int | None = None,
    ) -> None:
        self.message = (message or self.default_message).strip()
        self.retry_after = retry_after
        super().__init__(self.message)


class OrsNotConfigured(OrsError):
    code = "ors_not_configured"
    http_status = 503
    default_message = "The routing service is not configured on the server."


class OrsInputError(OrsError):
    code = "invalid_request"
    http_status = 400
    default_message = "The routing request is invalid."


class OrsAuthError(OrsError):
    code = "ors_auth_failed"
    http_status = 502
    default_message = "The routing service rejected the server API key."


class OrsRateLimited(OrsError):
    code = "ors_rate_limited"
    http_status = 429
    default_message = "The routing service rate limit was reached. Try again shortly."


class OrsPlaceNotFound(OrsError):
    code = "place_not_found"
    http_status = 404
    default_message = "No place matched that search."


class OrsNoRoute(OrsError):
    code = "no_route"
    http_status = 422
    default_message = "No driving route was found between those locations."


class OrsBadRequest(OrsError):
    code = "ors_bad_request"
    http_status = 400
    default_message = "The routing service rejected the request."


class OrsTimeout(OrsError):
    code = "ors_timeout"
    http_status = 504
    default_message = "The routing service timed out. Try again shortly."


class OrsUnavailable(OrsError):
    code = "ors_unavailable"
    http_status = 502
    default_message = "The routing service is temporarily unavailable."


class OrsInvalidResponse(OrsError):
    code = "ors_invalid_response"
    http_status = 502
    default_message = "The routing service returned an unexpected response."


LatLon = tuple[float, float]


def _number(value: Any, name: str) -> float:
    if value is None:
        raise OrsInputError(f"{name} is required.")
    if isinstance(value, bool):
        raise OrsInputError(f"{name} must be a number.")
    try:
        number = float(value)
    except (TypeError, ValueError) as exc:
        raise OrsInputError(f"{name} must be a number.") from exc
    if not math.isfinite(number):
        raise OrsInputError(f"{name} must be a finite number.")
    return number


def weight_tonnes(load_lbs: Any) -> float:
    """Convert the truck load plus the 35,000 lb base weight to tonnes."""

    load = _number(load_lbs, "load_lbs")
    if load <= 0:
        raise OrsInputError("load_lbs must be greater than zero.")
    return (load + TRUCK_WEIGHT_LBS) / LB_PER_METRIC_TONNE


def _validate_lat_lon(value: Sequence[Any], field: str) -> LatLon:
    if not isinstance(value, (tuple, list)) or len(value) != 2:
        raise OrsInputError(f"{field} must contain latitude and longitude.")
    lat = _number(value[0], f"{field}.lat")
    lon = _number(value[1], f"{field}.lon")
    if not -90 <= lat <= 90:
        raise OrsInputError(f"{field}.lat must be between -90 and 90.")
    if not -180 <= lon <= 180:
        raise OrsInputError(f"{field}.lon must be between -180 and 180.")
    return lat, lon


def parse_lat_lon(value: Any, field: str) -> LatLon:
    """Parse an API object such as {"lat": 47.6, "lon": -122.3}."""

    if not isinstance(value, Mapping):
        raise OrsInputError(
            f"{field} must be an object with numeric lat and lon values."
        )
    return _validate_lat_lon((value.get("lat"), value.get("lon")), field)


def _optional_number(value: Any) -> float | None:
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        return None
    number = float(value)
    return number if math.isfinite(number) else None


def _clean_text(value: Any) -> str | None:
    if not isinstance(value, str):
        return None
    cleaned = value.strip()
    return cleaned or None


class OrsClient:
    def __init__(
        self,
        api_key: str,
        *,
        base_url: str = DEFAULT_BASE_URL,
        timeout: float = 15.0,
        session: requests.Session | Any | None = None,
        sleep: Any = time.sleep,
        max_attempts: int = 3,
    ) -> None:
        self._api_key = (api_key or "").strip()
        self._base_url = (base_url or DEFAULT_BASE_URL).rstrip("/")
        self._timeout = timeout
        # A requests.Session is not shared across threads. Keep injected test
        # sessions as-is and lazily create one session per worker thread.
        self._session = session
        self._session_local = threading.local()
        self._sleep = sleep
        self._max_attempts = max(1, int(max_attempts))

    def _request_session(self) -> requests.Session | Any:
        if self._session is not None:
            return self._session
        session = getattr(self._session_local, "session", None)
        if session is None:
            session = requests.Session()
            self._session_local.session = session
        return session

    def geocode(self, query: str, *, limit: int = 5) -> list[dict[str, Any]]:
        text = (query or "").strip()
        if not text:
            raise OrsInputError("Search text is required.")
        if len(text) > 200:
            raise OrsInputError("Search text must be 200 characters or fewer.")
        if not 1 <= limit <= 10:
            raise OrsInputError("limit must be between 1 and 10.")

        payload = self._request(
            "GET",
            GEOCODE_PATH,
            kind="geocode",
            params={"text": text, "size": limit},
        )
        features = payload.get("features")
        if not isinstance(features, list):
            raise OrsInvalidResponse()

        results = [
            normalized
            for feature in features
            if (normalized := self._normalize_geocode_feature(feature)) is not None
        ]
        if not results:
            raise OrsPlaceNotFound()
        return results

    def directions(
        self,
        origin: LatLon,
        destination: LatLon,
        load_lbs: Any,
    ) -> dict[str, Any]:
        return self.directions_via([origin, destination], load_lbs)

    def snap(
        self,
        coordinates: Sequence[LatLon],
        *,
        radius_m: float = 20_000,
    ) -> list[dict[str, Any] | None]:
        """Attach off-road points to the nearest road for the HGV profile."""

        if not isinstance(coordinates, (tuple, list)) or not coordinates:
            raise OrsInputError("At least one coordinate is required.")
        try:
            radius = float(radius_m)
        except (TypeError, ValueError) as exc:
            raise OrsInputError("radius_m must be a number.") from exc
        if not math.isfinite(radius) or radius <= 0:
            raise OrsInputError("radius_m must be greater than zero.")

        validated = [
            _validate_lat_lon(coordinate, f"locations[{index}]")
            for index, coordinate in enumerate(coordinates)
        ]
        payload = self._request(
            "POST",
            SNAP_PATH,
            kind="snap",
            json_body={
                "locations": [[lon, lat] for lat, lon in validated],
                "radius": round(radius, 1),
            },
        )
        locations = payload.get("locations")
        if not isinstance(locations, list) or len(locations) != len(validated):
            raise OrsInvalidResponse()

        results: list[dict[str, Any] | None] = []
        for item in locations:
            if item is None:
                results.append(None)
                continue
            if not isinstance(item, Mapping):
                raise OrsInvalidResponse()
            raw_point = item.get("location")
            try:
                latitude = float(raw_point[1])
                longitude = float(raw_point[0])
            except (TypeError, ValueError, IndexError) as exc:
                raise OrsInvalidResponse() from exc
            if not (
                math.isfinite(latitude)
                and math.isfinite(longitude)
                and -90 <= latitude <= 90
                and -180 <= longitude <= 180
            ):
                raise OrsInvalidResponse()
            results.append(
                {
                    "lat": latitude,
                    "lon": longitude,
                    "name": _clean_text(item.get("name")),
                    "snapped_distance_m": _optional_number(
                        item.get("snapped_distance")
                    ),
                }
            )
        return results

    def directions_via(
        self,
        coordinates: Sequence[LatLon],
        load_lbs: Any,
    ) -> dict[str, Any]:
        if not isinstance(coordinates, (tuple, list)) or len(coordinates) < 2:
            raise OrsInputError("At least an origin and destination are required.")

        validated: list[LatLon] = []
        for index, coordinate in enumerate(coordinates):
            point = _validate_lat_lon(coordinate, f"coordinates[{index}]")
            if validated and point == validated[-1]:
                raise OrsInputError("Consecutive waypoints must be different.")
            validated.append(point)

        if validated[0] == validated[-1]:
            raise OrsInputError("Origin and destination must be different.")

        truck_weight_tonnes = weight_tonnes(load_lbs)
        request_body = {
            "coordinates": [[lon, lat] for lat, lon in validated],
            "instructions": True,
            "language": "en",
            "options": {
                "vehicle_type": "hgv",
                "profile_params": {
                    "restrictions": {
                        "weight": truck_weight_tonnes,
                    }
                },
            },
        }
        payload = self._request(
            "POST",
            DIRECTIONS_PATH,
            kind="directions",
            json_body=request_body,
        )
        return self._normalize_route(payload, truck_weight_tonnes)

    def _headers(self) -> dict[str, str]:
        return {
            "Accept": "application/json, application/geo+json",
            "Authorization": self._api_key,
            "User-Agent": "WeatherRouteApp/0.1",
        }

    def _request(
        self,
        method: str,
        path: str,
        *,
        kind: str,
        params: dict[str, Any] | None = None,
        json_body: dict[str, Any] | None = None,
    ) -> dict[str, Any]:
        if not self._api_key:
            raise OrsNotConfigured()

        url = f"{self._base_url}{path}"
        for attempt in range(1, self._max_attempts + 1):
            try:
                response = self._request_session().request(
                    method,
                    url,
                    headers=self._headers(),
                    params=params,
                    json=json_body,
                    timeout=self._timeout,
                )
            except requests.Timeout as exc:
                if attempt >= self._max_attempts:
                    raise OrsTimeout() from exc
                self._sleep(self._retry_delay(attempt, None))
                continue
            except requests.RequestException as exc:
                if attempt >= self._max_attempts:
                    raise OrsUnavailable() from exc
                self._sleep(self._retry_delay(attempt, None))
                continue

            if (
                response.status_code in RETRYABLE_STATUS_CODES
                and attempt < self._max_attempts
            ):
                retry_after = self._retry_after_seconds(response.headers)
                self._sleep(self._retry_delay(attempt, retry_after))
                continue

            if response.status_code >= 400:
                raise self._error_from_response(response, kind)

            return self._json_body(response)

        raise OrsUnavailable()

    @staticmethod
    def _retry_after_seconds(headers: Mapping[str, Any] | None) -> float | None:
        if not headers:
            return None
        raw_value = headers.get("Retry-After")
        if raw_value is None:
            return None
        try:
            return max(0.0, float(raw_value))
        except (TypeError, ValueError):
            return None

    @staticmethod
    def _retry_delay(attempt: int, retry_after: float | None) -> float:
        if retry_after is not None:
            return min(retry_after, 5.0)
        return min(0.5 * (2 ** (attempt - 1)), 2.0)

    @staticmethod
    def _json_body(response: Any) -> dict[str, Any]:
        try:
            payload = response.json()
        except ValueError as exc:
            raise OrsInvalidResponse() from exc
        if not isinstance(payload, dict):
            raise OrsInvalidResponse()
        return payload

    @classmethod
    def _error_from_response(cls, response: Any, kind: str) -> OrsError:
        status = response.status_code
        retry_after = cls._retry_after_seconds(response.headers)

        if status in {401, 403}:
            return OrsAuthError()
        if status == 429:
            return OrsRateLimited(
                retry_after=int(retry_after) if retry_after is not None else None
            )
        if status == 404:
            if kind == "directions":
                return OrsNoRoute()
            return OrsPlaceNotFound()

        upstream_message = cls._upstream_message(response)
        if status in {400, 422}:
            if upstream_message:
                return OrsBadRequest(
                    f"The routing service rejected the request: "
                    f"{upstream_message[:300]}"
                )
            return OrsBadRequest()
        if status >= 500:
            return OrsUnavailable()
        if upstream_message:
            return OrsError(upstream_message[:300])
        return OrsError()

    @staticmethod
    def _upstream_message(response: Any) -> str | None:
        try:
            payload = response.json()
        except ValueError:
            return None
        if not isinstance(payload, Mapping):
            return None
        error = payload.get("error")
        if isinstance(error, Mapping):
            return _clean_text(error.get("message"))
        return _clean_text(error)

    @staticmethod
    def _normalize_geocode_feature(feature: Any) -> dict[str, Any] | None:
        if not isinstance(feature, Mapping):
            return None
        geometry = feature.get("geometry")
        if not isinstance(geometry, Mapping):
            return None
        coordinates = geometry.get("coordinates")
        if not isinstance(coordinates, list) or len(coordinates) != 2:
            return None
        try:
            lon = float(coordinates[0])
            lat = float(coordinates[1])
        except (TypeError, ValueError):
            return None
        if not (math.isfinite(lat) and math.isfinite(lon)):
            return None
        if not (-90 <= lat <= 90 and -180 <= lon <= 180):
            return None

        properties = feature.get("properties")
        if not isinstance(properties, Mapping):
            properties = {}
        name = _clean_text(properties.get("name"))
        label = _clean_text(properties.get("label")) or name
        confidence = _optional_number(properties.get("confidence"))

        return {
            "id": _clean_text(properties.get("gid"))
            or _clean_text(properties.get("id")),
            "label": label or f"{lat:.5f}, {lon:.5f}",
            "name": name,
            "lat": lat,
            "lon": lon,
            "layer": _clean_text(properties.get("layer")),
            "country": _clean_text(properties.get("country")),
            "region": _clean_text(properties.get("region")),
            "locality": _clean_text(properties.get("locality")),
            "confidence": confidence,
        }

    @staticmethod
    def _normalize_route(
        payload: Mapping[str, Any], truck_weight_tonnes: float
    ) -> dict[str, Any]:
        features = payload.get("features")
        if not isinstance(features, list) or not features:
            raise OrsNoRoute()
        feature = features[0]
        if not isinstance(feature, Mapping):
            raise OrsInvalidResponse()

        geometry = feature.get("geometry")
        if not isinstance(geometry, Mapping) or geometry.get("type") != "LineString":
            raise OrsInvalidResponse()
        coordinates = geometry.get("coordinates")
        if not isinstance(coordinates, list) or len(coordinates) < 2:
            raise OrsInvalidResponse()

        properties = feature.get("properties")
        if not isinstance(properties, Mapping):
            raise OrsInvalidResponse()
        summary = properties.get("summary")
        if not isinstance(summary, Mapping):
            raise OrsInvalidResponse()

        distance_m = _optional_number(summary.get("distance"))
        duration_seconds = _optional_number(summary.get("duration"))
        if distance_m is None or duration_seconds is None:
            raise OrsInvalidResponse()

        steps: list[dict[str, Any]] = []
        legs: list[dict[str, Any]] = []
        segments = properties.get("segments")
        if isinstance(segments, list):
            for segment_index, segment in enumerate(segments):
                if not isinstance(segment, Mapping):
                    continue
                leg_steps: list[dict[str, Any]] = []
                segment_steps = segment.get("steps")
                if isinstance(segment_steps, list):
                    for step in segment_steps:
                        if not isinstance(step, Mapping):
                            continue
                        way_points = step.get("way_points")
                        normalized_step = {
                            "segment_index": segment_index,
                            "leg_index": segment_index,
                            "instruction": _clean_text(step.get("instruction")) or "",
                            "name": _clean_text(step.get("name")) or "",
                            "distance_m": _optional_number(step.get("distance")),
                            "duration_seconds": _optional_number(step.get("duration")),
                            "type": step.get("type"),
                            "way_points": (
                                way_points
                                if isinstance(way_points, list)
                                else None
                            ),
                        }
                        steps.append(normalized_step)
                        leg_steps.append(normalized_step)

                legs.append(
                    {
                        "index": segment_index,
                        "distance_m": _optional_number(segment.get("distance")),
                        "duration_seconds": _optional_number(
                            segment.get("duration")
                        ),
                        "steps": leg_steps,
                    }
                )

        # Steps arrive in travel order across every leg. Accumulate ORS's own
        # per-step durations and distances so callers never have to re-join
        # leg timings themselves.
        elapsed_seconds = 0.0
        elapsed_distance_m = 0.0
        for leg in legs:
            leg["start_elapsed_seconds"] = round(elapsed_seconds, 3)
            leg["start_elapsed_distance_m"] = round(elapsed_distance_m, 3)
            for step in leg["steps"]:
                step["elapsed_seconds"] = round(elapsed_seconds, 3)
                step["elapsed_distance_m"] = round(elapsed_distance_m, 3)
                elapsed_seconds += step["duration_seconds"] or 0.0
                elapsed_distance_m += step["distance_m"] or 0.0

        return {
            "profile": "driving-hgv",
            "geometry": {
                "type": "LineString",
                "coordinates": coordinates,
            },
            "bbox": feature.get("bbox"),
            "distance_m": distance_m,
            "distance_miles": round(distance_m / METERS_PER_MILE, 3),
            "duration_seconds": duration_seconds,
            "duration_minutes": round(duration_seconds / 60, 2),
            "weight_tonnes": round(truck_weight_tonnes, 3),
            "way_points": properties.get("way_points"),
            "legs": legs,
            "steps": steps,
        }
