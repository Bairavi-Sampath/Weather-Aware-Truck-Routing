"""Small, testable client for the Open-Meteo forecast API.

Open-Meteo is free and requires no API key. Multiple coordinates are batched in
a single request; results are cached in Django's cache for 30 minutes.

Only fetching and normalizing belongs here. Risk evaluation stays out of this
module.
"""

from __future__ import annotations

import hashlib
import json
import math
import time
from collections.abc import Mapping, Sequence
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
from typing import Any

import requests
from django.conf import settings
from django.core.cache import cache

WEATHER_BASE_URL = "https://api.open-meteo.com/v1/forecast"
HOURLY_VARIABLES = ("wind_speed_10m", "rain", "showers", "snowfall")
RETRYABLE_STATUS_CODES = {429, 500, 502, 503, 504}
OPEN_METEO_MAX_FORECAST_DAYS = 16
OPEN_METEO_MAX_FORECAST_HOURS = OPEN_METEO_MAX_FORECAST_DAYS * 24  # 384
WEATHER_HORIZON_HOURS = 48

# Preceding-hour totals refer to the hour ending at the requested timestamp.
# Wind is sampled at the nearest hour.


class WeatherError(Exception):
    """Base class for errors safe to return to an API client."""

    code = "weather_error"
    http_status = 502
    default_message = "The weather service is unavailable."

    def __init__(self, message: str | None = None, *, retry_after: int | None = None) -> None:
        self.message = (message or self.default_message).strip()
        self.retry_after = retry_after
        super().__init__(self.message)


class WeatherInputError(WeatherError):
    code = "invalid_request"
    http_status = 400
    default_message = "The weather request is invalid."


class WeatherRateLimited(WeatherError):
    code = "weather_rate_limited"
    http_status = 429
    default_message = "The weather service rate limit was reached. Try again shortly."


class WeatherTimeout(WeatherError):
    code = "weather_timeout"
    http_status = 504
    default_message = "The weather service timed out. Try again shortly."


class WeatherUnavailable(WeatherError):
    code = "weather_unavailable"
    http_status = 502
    default_message = "The weather service is temporarily unavailable."


class WeatherInvalidResponse(WeatherError):
    code = "weather_invalid_response"
    http_status = 502
    default_message = "The weather service returned an unexpected response."


@dataclass(frozen=True)
class WeatherHour:
    """One hourly slot from Open-Meteo, all times in GMT."""

    time: str  # ISO GMT timestamp, e.g. "2026-12-16T13:00"
    wind_speed_mph: float | None
    rain_inches: float | None  # rain + showers; None if either component missing
    snowfall_inches: float | None


@dataclass(frozen=True)
class WeatherPoint:
    latitude: float  # snapped to the Open-Meteo grid
    longitude: float
    hours: list[WeatherHour]


@dataclass(frozen=True)
class ForecastWindow:
    """Inclusive hourly range requested from Open-Meteo (all UTC)."""

    start_hour: datetime
    end_hour: datetime
    hours: int
    required_end: datetime


def _utc(value: datetime) -> datetime:
    """Return a timezone-aware UTC datetime (naive values are treated as GMT)."""
    if value.tzinfo is None:
        return value.replace(tzinfo=timezone.utc)
    return value.astimezone(timezone.utc)


def _floor_to_hour(value: datetime) -> datetime:
    value = _utc(value)
    return value.replace(minute=0, second=0, microsecond=0, tzinfo=timezone.utc)


def _ceil_to_hour(value: datetime) -> datetime:
    floored = _floor_to_hour(value)
    if value > floored:
        return floored + timedelta(hours=1)
    return floored


def _round_to_hour(value: datetime) -> datetime:
    """Nearest hour, rounding half up (10:30 -> 11:00)."""
    floored = _floor_to_hour(value)
    minutes = (value - floored).total_seconds() / 60.0
    if minutes >= 30:
        return floored + timedelta(hours=1)
    return floored


def _parse_time(text: str) -> datetime:
    return datetime.fromisoformat(text).replace(tzinfo=timezone.utc)


def _optional_number(value: Any) -> float | None:
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        return None
    number = float(value)
    return number if math.isfinite(number) else None


def _combine_rain(rain: Any, showers: Any) -> float | None:
    """Rain = rain + showers. Missing either component means unknown total."""
    rain_value = _optional_number(rain)
    showers_value = _optional_number(showers)
    if rain_value is None or showers_value is None:
        return None
    return rain_value + showers_value


def compute_forecast_window(
    departure: datetime,
    *,
    last_route_eta: datetime | None = None,
    now: datetime | None = None,
) -> ForecastWindow:
    """Return the hourly Open-Meteo range needed for a trip.

    The range starts at the current UTC hour and ends at the hour containing the
    later of ``last_route_eta`` and ``departure + 48 hours``. It is inclusive,
    capped at Open-Meteo's 384-hour (16-day) forecast horizon.
    """

    if not isinstance(departure, datetime):
        raise WeatherInputError("departure must be a datetime.")
    departure_utc = _utc(departure)
    now_utc = _utc(now) if now is not None else datetime.now(timezone.utc)
    if departure_utc < now_utc:
        raise WeatherInputError("Departure time cannot be in the past.")

    if last_route_eta is not None:
        if not isinstance(last_route_eta, datetime):
            raise WeatherInputError("last_route_eta must be a datetime.")
        last_eta_utc = _utc(last_route_eta)
        if last_eta_utc < departure_utc:
            raise WeatherInputError("last_route_eta cannot be before departure.")
    else:
        last_eta_utc = departure_utc

    required_end = max(
        departure_utc + timedelta(hours=WEATHER_HORIZON_HOURS), last_eta_utc
    )
    start_hour = _floor_to_hour(now_utc)
    end_hour = _ceil_to_hour(required_end)
    hours = int((end_hour - start_hour).total_seconds() // 3600) + 1
    if hours > OPEN_METEO_MAX_FORECAST_HOURS:
        raise WeatherInputError(
            "Departure is too far in the future for the weather forecast: the "
            f"trip's last ETA and 48-hour weather window need {hours} hours, but "
            f"Open-Meteo provides at most {OPEN_METEO_MAX_FORECAST_HOURS} hours "
            f"({OPEN_METEO_MAX_FORECAST_DAYS} days) from now. Choose an earlier "
            "departure."
        )

    return ForecastWindow(
        start_hour=start_hour,
        end_hour=end_hour,
        hours=hours,
        required_end=required_end,
    )


def _normalize_window(window: ForecastWindow) -> tuple[datetime, datetime, int]:
    if not isinstance(window, ForecastWindow):
        raise WeatherInputError("forecast_window must be a ForecastWindow.")
    start_hour = _utc(window.start_hour)
    end_hour = _utc(window.end_hour)
    if start_hour != _floor_to_hour(start_hour) or end_hour != _floor_to_hour(end_hour):
        raise WeatherInputError("Forecast window hours must be aligned to the hour.")
    if end_hour < start_hour:
        raise WeatherInputError("Forecast window end must not be before its start.")
    hours = int((end_hour - start_hour).total_seconds() // 3600) + 1
    if int(window.hours) != hours:
        raise WeatherInputError(
            "Forecast window hours do not match its start and end hours."
        )
    if hours > OPEN_METEO_MAX_FORECAST_HOURS:
        raise WeatherInputError(
            f"Forecast window exceeds Open-Meteo's {OPEN_METEO_MAX_FORECAST_DAYS}-day "
            f"({OPEN_METEO_MAX_FORECAST_HOURS}-hour) limit."
        )
    return start_hour, end_hour, hours


def _cache_key(
    coordinates: Sequence[tuple[float, float]],
    forecast_hours: int,
    *,
    forecast_start: datetime | None = None,
    forecast_end: datetime | None = None,
) -> str:
    payload = json.dumps(
        {
            "version": 2,
            "forecast_hours": forecast_hours,
            "forecast_start": (
                forecast_start.isoformat() if forecast_start is not None else None
            ),
            "forecast_end": (
                forecast_end.isoformat() if forecast_end is not None else None
            ),
            "coordinates": [tuple(map(float, point)) for point in coordinates],
        },
        sort_keys=True,
        separators=(",", ":"),
    )
    digest = hashlib.sha256(payload.encode("utf-8")).hexdigest()
    return f"weatherroute:weather:v2:{digest}"


class WeatherClient:
    def __init__(
        self,
        *,
        base_url: str = WEATHER_BASE_URL,
        timeout: float = 15.0,
        session: requests.Session | Any | None = None,
        sleep: Any = time.sleep,
        max_attempts: int = 3,
        cache_ttl_seconds: int | None = None,
        max_coordinates_per_request: int = 50,
    ) -> None:
        self._base_url = (base_url or WEATHER_BASE_URL).rstrip("/")
        self._timeout = timeout
        self._session = session or requests.Session()
        self._sleep = sleep
        self._max_attempts = max(1, int(max_attempts))
        self._cache_ttl_seconds = (
            cache_ttl_seconds
            if cache_ttl_seconds is not None
            else getattr(settings, "WEATHER_CACHE_TTL_SECONDS", 1800)
        )
        self._max_coordinates_per_request = max(1, int(max_coordinates_per_request))

    # ------------------------------------------------------------------ fetch

    def fetch_hourly(
        self,
        coordinates: Sequence[tuple[float, float]],
        *,
        forecast_hours: int | None = None,
        forecast_window: ForecastWindow | None = None,
    ) -> list[WeatherPoint]:
        """Fetch hourly weather for many coordinates in as few requests as
        possible, honoring a 30-minute cache.

        Pass ``forecast_window`` to request an exact inclusive UTC range, or
        ``forecast_hours`` to request a number of hours from the current hour.
        Values missing from the payload are ``None`` (unavailable), never zero.
        """

        points = [tuple(map(float, point)) for point in coordinates]
        if not points:
            raise WeatherInputError("At least one coordinate is required.")
        start_hour: datetime | None = None
        end_hour: datetime | None = None
        if forecast_window is not None:
            if forecast_hours is not None:
                raise WeatherInputError(
                    "Provide either forecast_hours or forecast_window, not both."
                )
            start_hour, end_hour, hours = _normalize_window(forecast_window)
        else:
            hours = (
                self._default_forecast_hours()
                if forecast_hours is None
                else int(forecast_hours)
            )
            if hours <= 0:
                raise WeatherInputError("forecast_hours must be greater than zero.")
            if hours > OPEN_METEO_MAX_FORECAST_HOURS:
                raise WeatherInputError(
                    f"forecast_hours must be at most {OPEN_METEO_MAX_FORECAST_HOURS} "
                    f"({OPEN_METEO_MAX_FORECAST_DAYS} days)."
                )

        cache_key = _cache_key(
            points,
            hours,
            forecast_start=start_hour,
            forecast_end=end_hour,
        )
        cached = cache.get(cache_key)
        if cached is not None:
            return [self._deserialize_point(entry) for entry in cached]

        results: list[WeatherPoint] = []
        for chunk in self._chunks(points, self._max_coordinates_per_request):
            results.extend(
                self._fetch_chunk(
                    chunk,
                    hours,
                    start_hour=start_hour,
                    end_hour=end_hour,
                )
            )

        serializable = [self._serialize_point(point) for point in results]
        cache.set(cache_key, serializable, timeout=self._cache_ttl_seconds)
        return results

    def _default_forecast_hours(self) -> int:
        return int(getattr(settings, "WEATHER_DEFAULT_FORECAST_HOURS", 48))

    @staticmethod
    def _chunks(
        coordinates: list[tuple[float, float]], size: int
    ) -> list[list[tuple[float, float]]]:
        return [
            coordinates[index : index + size]
            for index in range(0, len(coordinates), size)
        ]

    def _fetch_chunk(
        self,
        coordinates: Sequence[tuple[float, float]],
        forecast_hours: int,
        *,
        start_hour: datetime | None = None,
        end_hour: datetime | None = None,
    ) -> list[WeatherPoint]:
        params: dict[str, Any] = {
            "latitude": ",".join(str(lat) for lat, _ in coordinates),
            "longitude": ",".join(str(lon) for _, lon in coordinates),
            "hourly": ",".join(HOURLY_VARIABLES),
            "wind_speed_unit": "mph",
            "precipitation_unit": "inch",
            "timezone": "GMT",
        }
        if start_hour is not None and end_hour is not None:
            params["start_hour"] = start_hour.strftime("%Y-%m-%dT%H:%M")
            params["end_hour"] = end_hour.strftime("%Y-%m-%dT%H:%M")
        else:
            params["forecast_hours"] = forecast_hours
        payload = self._request(
            "GET",
            kind="forecast",
            params=params,
        )

        entries = payload if isinstance(payload, list) else [payload]
        if len(entries) != len(coordinates):
            raise WeatherInvalidResponse(
                f"Expected weather for {len(coordinates)} locations, "
                f"got {len(entries)}."
            )

        return [self._normalize_location(entry) for entry in entries]

    # ------------------------------------------------------------- normalize

    def _normalize_location(self, entry: Any) -> WeatherPoint:
        if not isinstance(entry, dict):
            raise WeatherInvalidResponse("Weather location entry is not an object.")

        latitude = _optional_number(entry.get("latitude"))
        longitude = _optional_number(entry.get("longitude"))
        if latitude is None or longitude is None:
            raise WeatherInvalidResponse("Weather location is missing coordinates.")

        hourly = entry.get("hourly")
        if not isinstance(hourly, dict):
            raise WeatherInvalidResponse("Weather hourly data is missing.")

        times = hourly.get("time")
        winds = hourly.get("wind_speed_10m")
        rains = hourly.get("rain")
        showers = hourly.get("showers")
        snowfalls = hourly.get("snowfall")
        arrays = [times, winds, rains, showers, snowfalls]
        if not all(isinstance(array, list) for array in arrays):
            raise WeatherInvalidResponse("Weather hourly arrays are missing.")
        if not (
            len(times)
            == len(winds)
            == len(rains)
            == len(showers)
            == len(snowfalls)
        ):
            raise WeatherInvalidResponse("Weather hourly arrays have unequal lengths.")

        hours = []
        for index, time_text in enumerate(times):
            hours.append(
                WeatherHour(
                    time=str(time_text),
                    wind_speed_mph=_optional_number(winds[index]),
                    rain_inches=_combine_rain(rains[index], showers[index]),
                    snowfall_inches=_optional_number(snowfalls[index]),
                )
            )
        return WeatherPoint(latitude=latitude, longitude=longitude, hours=hours)

    # ------------------------------------------------------------------- lookup

    def weather_at(
        self,
        point: WeatherPoint,
        target_time: datetime,
    ) -> dict[str, float | None]:
        """Return weather relevant to `target_time` (GMT).

        Wind uses the nearest hour. Rain and snow are preceding-hour totals, so
        they use the timestamp at the end of the requested hour. Missing values
        or times outside the forecast are `None` (unavailable), never zero.
        """

        target_utc = _utc(target_time)
        wind_hour = _round_to_hour(target_utc)
        precip_hour = _ceil_to_hour(target_utc)

        wind_index = self._hour_index(point.hours, wind_hour)
        precip_index = self._hour_index(point.hours, precip_hour)

        wind_hour_obj = point.hours[wind_index] if wind_index is not None else None
        precip_hour_obj = (
            point.hours[precip_index] if precip_index is not None else None
        )

        return {
            "wind_speed_mph": wind_hour_obj.wind_speed_mph if wind_hour_obj is not None else None,
            "rain_inches": precip_hour_obj.rain_inches if precip_hour_obj is not None else None,
            "snowfall_inches": precip_hour_obj.snowfall_inches if precip_hour_obj is not None else None,
        }

    @staticmethod
    def _hour_index(
        hours: Sequence[WeatherHour], target_hour: datetime
    ) -> int | None:
        target_hour = _floor_to_hour(target_hour)
        if not hours:
            return None
        first = _parse_time(hours[0].time)
        offset_seconds = (target_hour - first).total_seconds()
        if offset_seconds < 0:
            return None
        index_float = offset_seconds / 3600.0
        if abs(index_float - round(index_float)) > 1e-6:
            return None
        index = int(round(index_float))
        if index < 0 or index >= len(hours):
            return None
        if _parse_time(hours[index].time) != target_hour:
            return None
        return index

    # ------------------------------------------------------------------ request

    def _headers(self) -> dict[str, str]:
        return {
            "Accept": "application/json",
            "User-Agent": "WeatherRouteApp/0.1",
        }

    def _request(
        self,
        method: str,
        *,
        kind: str,
        params: dict[str, Any] | None = None,
    ) -> dict[str, Any]:
        url = self._base_url
        last_error: Exception | None = None
        for attempt in range(1, self._max_attempts + 1):
            try:
                response = self._session.request(
                    method,
                    url,
                    headers=self._headers(),
                    params=params,
                    timeout=self._timeout,
                )
            except requests.Timeout as exc:
                last_error = exc
                if attempt >= self._max_attempts:
                    raise WeatherTimeout() from exc
                self._sleep(self._retry_delay(attempt, None))
                continue
            except requests.RequestException as exc:
                last_error = exc
                if attempt >= self._max_attempts:
                    raise WeatherUnavailable() from exc
                self._sleep(self._retry_delay(attempt, None))
                continue

            if response.status_code in RETRYABLE_STATUS_CODES and attempt < self._max_attempts:
                retry_after = self._retry_after_seconds(response.headers)
                self._sleep(self._retry_delay(attempt, retry_after))
                continue

            if response.status_code >= 400:
                raise self._error_from_response(response, kind)

            return self._json_body(response)

        raise WeatherUnavailable() if last_error is None else WeatherUnavailable() from last_error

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
            raise WeatherInvalidResponse() from exc
        return payload

    @classmethod
    def _error_from_response(cls, response: Any, kind: str) -> WeatherError:
        status = response.status_code
        retry_after = cls._retry_after_seconds(response.headers)

        if status in {401, 403}:
            return WeatherError(
                "The weather service rejected the request.",
                retry_after=int(retry_after) if retry_after is not None else None,
            )
        if status == 429:
            return WeatherRateLimited(
                retry_after=int(retry_after) if retry_after is not None else None
            )
        if status == 400:
            return WeatherInputError("The weather service rejected the request.")
        if status >= 500:
            return WeatherUnavailable(
                retry_after=int(retry_after) if retry_after is not None else None
            )
        return WeatherError()

    # ------------------------------------------------------------------ cache

    @staticmethod
    def _serialize_point(point: WeatherPoint) -> dict[str, Any]:
        return {
            "latitude": point.latitude,
            "longitude": point.longitude,
            "hours": [
                {
                    "time": hour.time,
                    "wind_speed_mph": hour.wind_speed_mph,
                    "rain_inches": hour.rain_inches,
                    "snowfall_inches": hour.snowfall_inches,
                }
                for hour in point.hours
            ],
        }

    @classmethod
    def _deserialize_point(cls, entry: Any) -> WeatherPoint:
        if not isinstance(entry, dict):
            raise WeatherInvalidResponse("Cached weather entry is not an object.")
        latitude = _optional_number(entry.get("latitude"))
        longitude = _optional_number(entry.get("longitude"))
        if latitude is None or longitude is None:
            raise WeatherInvalidResponse("Cached weather entry is missing coordinates.")
        raw_hours = entry.get("hours")
        if not isinstance(raw_hours, list):
            raise WeatherInvalidResponse("Cached weather entry is missing hours.")
        hours = [
            WeatherHour(
                time=str(raw_hour.get("time")),
                wind_speed_mph=_optional_number(raw_hour.get("wind_speed_mph")),
                rain_inches=_optional_number(raw_hour.get("rain_inches")),
                snowfall_inches=_optional_number(raw_hour.get("snowfall_inches")),
            )
            for raw_hour in raw_hours
        ]
        return WeatherPoint(latitude=latitude, longitude=longitude, hours=hours)
