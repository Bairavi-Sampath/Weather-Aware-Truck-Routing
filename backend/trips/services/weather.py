"""Small, testable client for the Open-Meteo forecast API.

Open-Meteo is free and requires no API key. Multiple coordinates are batched in
a single request; results are cached in Django's cache for 30 minutes.

Hosted deployments may route requests through a proxy by setting
WEATHER_BASE_URL and WEATHER_PROXY_TOKEN. When the token is set, it is sent in
the X-Proxy-Token header and is never logged. Local development can leave the
token empty and call Open-Meteo directly.

Only fetching and normalizing belongs here. Risk evaluation stays out of this
module.
"""

from __future__ import annotations

import hashlib
import json
import logging
import math
import re
import time
from collections.abc import Mapping, Sequence
from dataclasses import asdict, dataclass
from datetime import datetime, timedelta, timezone
from typing import Any
from urllib.parse import urlparse

import requests
from django.conf import settings
from django.core.cache import cache

logger = logging.getLogger(__name__)

WEATHER_BASE_URL = "https://api.open-meteo.com/v1/forecast"
HOURLY_VARIABLES = ("wind_speed_10m", "rain", "showers", "snowfall")
CURRENT_VARIABLES = (
    "temperature_2m",
    "relative_humidity_2m",
    "apparent_temperature",
    "precipitation",
    "rain",
    "showers",
    "snowfall",
    "weather_code",
    "cloud_cover",
    "wind_speed_10m",
    "wind_direction_10m",
)
# Open-Meteo WMO weather interpretation codes mapped to a readable condition
# and a stable icon key used by the frontend.
WMO_CONDITIONS: dict[int, tuple[str, str]] = {
    0: ("Clear sky", "clear"),
    1: ("Mainly clear", "mainly-clear"),
    2: ("Partly cloudy", "partly-cloudy"),
    3: ("Overcast", "overcast"),
    45: ("Fog", "fog"),
    48: ("Depositing rime fog", "fog"),
    51: ("Light drizzle", "drizzle"),
    53: ("Moderate drizzle", "drizzle"),
    55: ("Dense drizzle", "drizzle"),
    56: ("Light freezing drizzle", "freezing-drizzle"),
    57: ("Dense freezing drizzle", "freezing-drizzle"),
    61: ("Slight rain", "rain"),
    63: ("Moderate rain", "rain"),
    65: ("Heavy rain", "rain"),
    66: ("Light freezing rain", "freezing-rain"),
    67: ("Heavy freezing rain", "freezing-rain"),
    71: ("Slight snow", "snow"),
    73: ("Moderate snow", "snow"),
    75: ("Heavy snow", "snow"),
    77: ("Snow grains", "snow"),
    80: ("Slight rain showers", "rain-showers"),
    81: ("Moderate rain showers", "rain-showers"),
    82: ("Violent rain showers", "rain-showers"),
    85: ("Slight snow showers", "snow-showers"),
    86: ("Heavy snow showers", "snow-showers"),
    95: ("Thunderstorm", "thunderstorm"),
    96: ("Thunderstorm with slight hail", "thunderstorm"),
    99: ("Thunderstorm with heavy hail", "thunderstorm"),
}
WIND_DIRECTION_LABELS = ("N", "NE", "E", "SE", "S", "SW", "W", "NW")
RETRYABLE_STATUS_CODES = {429, 500, 502, 503, 504}
OPEN_METEO_MAX_FORECAST_DAYS = 16
OPEN_METEO_MAX_FORECAST_HOURS = OPEN_METEO_MAX_FORECAST_DAYS * 24  # 384
WEATHER_HORIZON_HOURS = 48
DEFAULT_COORDINATE_DECIMALS = 2
DEFAULT_MAX_RETRY_WAIT_SECONDS = 15.0
MAX_LOG_MESSAGE_LENGTH = 200

# Preceding-hour totals refer to the hour ending at the requested timestamp.
# Wind is sampled at the nearest hour.


def _sanitised_exception_message(exc: Exception, secret: str = "") -> str:
    """Return a short, log-safe exception message with URLs/tokens removed."""

    message = str(exc) or exc.__class__.__name__
    if secret:
        message = message.replace(secret, "<redacted>")
    message = re.sub(r"https?://\S+", "<url>", message)
    message = re.sub(
        r"(?i)\b(authorization|x-proxy-token|proxy-token|token)\b\s*[:=]\s*[^\s,;]+",
        r"\1=<redacted>",
        message,
    )
    message = " ".join(message.split())
    if len(message) > MAX_LOG_MESSAGE_LENGTH:
        message = message[: MAX_LOG_MESSAGE_LENGTH - 3] + "..."
    return message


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

    def __init__(
        self,
        message: str | None = None,
        *,
        retry_after: int | None = None,
        limit_kind: str = "unknown",
    ) -> None:
        self.limit_kind = limit_kind
        super().__init__(message, retry_after=retry_after)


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
class CurrentWeather:
    """Current conditions at one coordinate, in the requested units."""

    latitude: float
    longitude: float
    observed_at: str
    timezone: str
    timezone_abbreviation: str
    temperature: float | None
    feels_like: float | None
    humidity: float | None
    precipitation: float | None
    rain: float | None
    showers: float | None
    rainfall: float | None
    snowfall: float | None
    weather_code: int | None
    cloud_cover: float | None
    wind_speed: float | None
    wind_direction: float | None
    condition: str
    icon: str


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


def describe_weather_code(code: int | None) -> tuple[str, str]:
    """Return a readable condition and icon key for a WMO weather code."""

    if code is None:
        return "Unknown", "unknown"
    return WMO_CONDITIONS.get(int(code), ("Unknown", "unknown"))


def wind_direction_label(degrees: float | None) -> str | None:
    """Return an 8-point compass label for a wind direction in degrees."""

    if degrees is None or not math.isfinite(degrees):
        return None
    index = int(((degrees % 360) + 22.5) // 45) % len(WIND_DIRECTION_LABELS)
    return WIND_DIRECTION_LABELS[index]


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


def _round_coordinate(
    latitude: float, longitude: float, decimals: int
) -> tuple[float, float]:
    """Round a coordinate to a stable weather-cache grid cell."""

    rounded_latitude = round(float(latitude), decimals)
    rounded_longitude = round(float(longitude), decimals)
    # Avoid separate -0.0 and 0.0 cache entries.
    if rounded_latitude == 0:
        rounded_latitude = 0.0
    if rounded_longitude == 0:
        rounded_longitude = 0.0
    return rounded_latitude, rounded_longitude


def _point_cache_key(
    coordinate: tuple[float, float],
    forecast_hours: int,
    *,
    forecast_start: datetime | None = None,
    forecast_end: datetime | None = None,
) -> str:
    payload = json.dumps(
        {
            "version": 3,
            "forecast_hours": forecast_hours,
            "forecast_start": (
                forecast_start.isoformat() if forecast_start is not None else None
            ),
            "forecast_end": (
                forecast_end.isoformat() if forecast_end is not None else None
            ),
            "coordinate": [float(coordinate[0]), float(coordinate[1])],
        },
        sort_keys=True,
        separators=(",", ":"),
    )
    digest = hashlib.sha256(payload.encode("utf-8")).hexdigest()
    return f"weatherroute:weather:v3:point:{digest}"


def _current_cache_key(coordinate: tuple[float, float]) -> str:
    payload = json.dumps(
        {
            "version": 1,
            "coordinate": [float(coordinate[0]), float(coordinate[1])],
        },
        sort_keys=True,
        separators=(",", ":"),
    )
    digest = hashlib.sha256(payload.encode("utf-8")).hexdigest()
    return f"weatherroute:weather:v1:current:{digest}"


@dataclass(frozen=True)
class _RateLimitInfo:
    limit_kind: str
    retry_after: int | None
    delay_seconds: float | None
    retryable: bool
    reason: str | None


def _retry_seconds_from_text(text: str | None) -> float | None:
    if not text:
        return None
    match = re.search(
        r"try again in\s+(\d+(?:\.\d+)?)\s*(second|minute|hour|day)s?",
        text,
        flags=re.IGNORECASE,
    )
    if not match:
        return None
    value = float(match.group(1))
    unit = match.group(2).lower()
    multiplier = {
        "second": 1.0,
        "minute": 60.0,
        "hour": 3600.0,
        "day": 86400.0,
    }[unit]
    return value * multiplier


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
        coordinate_decimals: int | None = None,
        max_retry_wait_seconds: float | None = None,
        proxy_token: str | None = None,
        current_cache_ttl_seconds: int | None = None,
    ) -> None:
        self._base_url = (base_url or WEATHER_BASE_URL).rstrip("/")
        self._timeout = timeout
        self._session = session or requests.Session()
        self._sleep = sleep
        self._max_attempts = max(1, int(max_attempts))
        self._proxy_token = str(
            proxy_token
            if proxy_token is not None
            else getattr(settings, "WEATHER_PROXY_TOKEN", "")
            or ""
        ).strip()
        self._cache_ttl_seconds = (
            cache_ttl_seconds
            if cache_ttl_seconds is not None
            else getattr(settings, "WEATHER_CACHE_TTL_SECONDS", 1800)
        )
        self._current_cache_ttl_seconds = (
            current_cache_ttl_seconds
            if current_cache_ttl_seconds is not None
            else getattr(settings, "WEATHER_CURRENT_CACHE_TTL_SECONDS", 600)
        )
        self._max_coordinates_per_request = max(1, int(max_coordinates_per_request))
        self._coordinate_decimals = max(
            0,
            int(
                coordinate_decimals
                if coordinate_decimals is not None
                else getattr(
                    settings,
                    "WEATHER_COORDINATE_DECIMALS",
                    DEFAULT_COORDINATE_DECIMALS,
                )
            ),
        )
        self._max_retry_wait_seconds = max(
            0.0,
            float(
                max_retry_wait_seconds
                if max_retry_wait_seconds is not None
                else getattr(
                    settings,
                    "WEATHER_MAX_RETRY_WAIT_SECONDS",
                    DEFAULT_MAX_RETRY_WAIT_SECONDS,
                )
            ),
        )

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

        # Cache and request weather per rounded coordinate. Nearby points across
        # routes or requests share the same entry and are fetched only once.
        rounded_points = [
            _round_coordinate(latitude, longitude, self._coordinate_decimals)
            for latitude, longitude in points
        ]
        unique_points = list(dict.fromkeys(rounded_points))
        point_keys = {
            point: _point_cache_key(
                point,
                hours,
                forecast_start=start_hour,
                forecast_end=end_hour,
            )
            for point in unique_points
        }
        cached_entries = cache.get_many(list(point_keys.values()))
        cached_by_point: dict[tuple[float, float], WeatherPoint] = {}
        for point in unique_points:
            cached_entry = cached_entries.get(point_keys[point])
            if cached_entry is not None:
                cached_by_point[point] = self._deserialize_point(cached_entry)

        missing_points = [point for point in unique_points if point not in cached_by_point]
        for chunk in self._chunks(missing_points, self._max_coordinates_per_request):
            chunk_points = self._fetch_chunk(
                chunk,
                hours,
                start_hour=start_hour,
                end_hour=end_hour,
            )
            for point, weather_point in zip(chunk, chunk_points):
                cached_by_point[point] = weather_point
                cache.set(
                    point_keys[point],
                    self._serialize_point(weather_point),
                    timeout=self._cache_ttl_seconds,
                )

        return [cached_by_point[point] for point in rounded_points]

    def fetch_current(self, latitude: float, longitude: float) -> CurrentWeather:
        """Fetch current conditions for one coordinate.

        Reuses the same base URL, proxy token, retry policy, and error mapping
        as the route forecast requests. Results are cached briefly per rounded
        coordinate so repeated refreshes do not hit the provider each time.
        """

        try:
            lat = float(latitude)
            lon = float(longitude)
        except (TypeError, ValueError) as exc:
            raise WeatherInputError(
                "Latitude and longitude must be numeric."
            ) from exc
        if not math.isfinite(lat) or not math.isfinite(lon):
            raise WeatherInputError("Latitude and longitude must be finite numbers.")
        if not -90 <= lat <= 90:
            raise WeatherInputError("Latitude must be between -90 and 90.")
        if not -180 <= lon <= 180:
            raise WeatherInputError("Longitude must be between -180 and 180.")

        rounded = _round_coordinate(lat, lon, self._coordinate_decimals)
        cache_key = _current_cache_key(rounded)
        cached_entry = cache.get(cache_key)
        if cached_entry is not None:
            try:
                return self._deserialize_current(cached_entry)
            except WeatherInvalidResponse:
                cache.delete(cache_key)

        params: dict[str, Any] = {
            "latitude": rounded[0],
            "longitude": rounded[1],
            "current": ",".join(CURRENT_VARIABLES),
            "temperature_unit": "fahrenheit",
            "wind_speed_unit": "mph",
            "precipitation_unit": "inch",
            "timezone": "auto",
        }
        payload = self._request("GET", kind="current", params=params)
        entry = payload[0] if isinstance(payload, list) else payload
        current = self._normalize_current(entry)
        cache.set(
            cache_key,
            asdict(current),
            timeout=self._current_cache_ttl_seconds,
        )
        return current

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

    def _normalize_current(self, entry: Any) -> CurrentWeather:
        if not isinstance(entry, Mapping):
            raise WeatherInvalidResponse("Current weather entry is not an object.")

        current = entry.get("current")
        if not isinstance(current, Mapping):
            raise WeatherInvalidResponse("Current weather data is missing.")

        latitude = _optional_number(entry.get("latitude"))
        longitude = _optional_number(entry.get("longitude"))
        if latitude is None or longitude is None:
            raise WeatherInvalidResponse(
                "Current weather location is missing coordinates."
            )

        observed_at = current.get("time")
        if not isinstance(observed_at, str) or not observed_at.strip():
            raise WeatherInvalidResponse("Current weather time is missing.")

        raw_code = _optional_number(current.get("weather_code"))
        weather_code = int(raw_code) if raw_code is not None else None
        condition, icon = describe_weather_code(weather_code)
        rain = _optional_number(current.get("rain"))
        showers = _optional_number(current.get("showers"))

        return CurrentWeather(
            latitude=latitude,
            longitude=longitude,
            observed_at=observed_at.strip(),
            timezone=str(entry.get("timezone") or "GMT"),
            timezone_abbreviation=str(entry.get("timezone_abbreviation") or ""),
            temperature=_optional_number(current.get("temperature_2m")),
            feels_like=_optional_number(current.get("apparent_temperature")),
            humidity=_optional_number(current.get("relative_humidity_2m")),
            precipitation=_optional_number(current.get("precipitation")),
            rain=rain,
            showers=showers,
            rainfall=_combine_rain(rain, showers),
            snowfall=_optional_number(current.get("snowfall")),
            weather_code=weather_code,
            cloud_cover=_optional_number(current.get("cloud_cover")),
            wind_speed=_optional_number(current.get("wind_speed_10m")),
            wind_direction=_optional_number(current.get("wind_direction_10m")),
            condition=condition,
            icon=icon,
        )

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

    def _log_target(self) -> tuple[str, str]:
        parsed = urlparse(self._base_url)
        return parsed.hostname or "<unknown-host>", parsed.path or "/"

    def _log_failure(
        self,
        *,
        attempt: int,
        status: int | None = None,
        exc: Exception | None = None,
    ) -> None:
        host, path = self._log_target()
        if status is not None:
            logger.warning(
                "weather upstream failure host=%s path=%s attempt=%d status=%s",
                host,
                path,
                attempt,
                status,
            )
            return
        if exc is not None:
            logger.warning(
                "weather request failure host=%s path=%s attempt=%d exception=%s message=%s",
                host,
                path,
                attempt,
                type(exc).__name__,
                _sanitised_exception_message(exc, self._proxy_token),
            )

    def _headers(self) -> dict[str, str]:
        headers = {
            "Accept": "application/json",
            "User-Agent": "WeatherRouteApp/0.1",
        }
        if self._proxy_token:
            headers["X-Proxy-Token"] = self._proxy_token
        return headers

    def _request(
        self,
        method: str,
        *,
        kind: str,
        params: dict[str, Any] | None = None,
    ) -> dict[str, Any]:
        url = self._base_url
        last_error: Exception | None = None
        retry_budget = self._max_retry_wait_seconds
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
                    self._log_failure(attempt=attempt, exc=exc)
                    raise WeatherTimeout() from exc
                self._sleep(self._retry_delay(attempt, None))
                continue
            except requests.RequestException as exc:
                last_error = exc
                if attempt >= self._max_attempts:
                    self._log_failure(attempt=attempt, exc=exc)
                    raise WeatherUnavailable() from exc
                self._sleep(self._retry_delay(attempt, None))
                continue

            if response.status_code == 429:
                rate_limit = self._rate_limit_info(response)
                if rate_limit.retryable and attempt < self._max_attempts:
                    delay = rate_limit.delay_seconds
                    if delay is None:
                        delay = self._retry_delay(attempt, None)
                    delay = max(0.0, float(delay))
                    if delay <= retry_budget:
                        self._sleep(delay)
                        retry_budget -= delay
                        continue
                raise self._rate_limit_error(rate_limit)

            if response.status_code in RETRYABLE_STATUS_CODES and attempt < self._max_attempts:
                retry_after = self._retry_after_seconds(response.headers)
                self._sleep(self._retry_delay(attempt, retry_after))
                continue

            if response.status_code >= 400:
                if response.status_code >= 500:
                    self._log_failure(
                        attempt=attempt,
                        status=response.status_code,
                    )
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
    def _reset_after_seconds(headers: Mapping[str, Any] | None) -> float | None:
        if not headers:
            return None
        raw_value = headers.get("X-RateLimit-Reset") or headers.get(
            "x-ratelimit-reset"
        )
        if raw_value is None:
            return None
        try:
            value = float(raw_value)
        except (TypeError, ValueError):
            return None
        if not math.isfinite(value):
            return None
        if value > 1_000_000_000:
            return max(0.0, value - time.time())
        return max(0.0, value)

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

    @staticmethod
    def _response_reason(response: Any) -> str | None:
        try:
            payload = response.json()
        except Exception:
            return None
        if not isinstance(payload, Mapping):
            return None
        for key in ("reason", "message", "error"):
            value = payload.get(key)
            if isinstance(value, str) and value.strip():
                return value.strip()
            if isinstance(value, Mapping):
                nested = value.get("reason") or value.get("message")
                if isinstance(nested, str) and nested.strip():
                    return nested.strip()
        return None

    @classmethod
    def _rate_limit_info(cls, response: Any) -> _RateLimitInfo:
        headers = getattr(response, "headers", None) or {}
        reason = cls._response_reason(response)
        text = (reason or "").lower()
        window = str(
            headers.get("X-RateLimit-Window")
            or headers.get("x-ratelimit-window")
            or ""
        ).strip()

        if "daily" in text or "per day" in text or "day limit" in text or "tomorrow" in text:
            limit_kind = "daily"
        elif "hour" in text:
            limit_kind = "hourly"
        elif "minut" in text or window == "60":
            limit_kind = "per_minute"
        else:
            limit_kind = "unknown"

        header_delay = cls._retry_after_seconds(headers)
        reason_delay = _retry_seconds_from_text(reason)
        reset_delay = cls._reset_after_seconds(headers)
        if header_delay is not None:
            delay = header_delay
        elif reset_delay is not None:
            delay = reset_delay
        else:
            delay = reason_delay

        retry_after = (
            int(math.ceil(delay)) if delay is not None and math.isfinite(delay) else None
        )
        return _RateLimitInfo(
            limit_kind=limit_kind,
            retry_after=retry_after,
            delay_seconds=delay,
            # Only a per-minute limit is worth a brief in-request retry. Daily
            # and hourly limits are surfaced immediately.
            retryable=limit_kind == "per_minute",
            reason=reason,
        )

    @staticmethod
    def _rate_limit_error(info: _RateLimitInfo) -> WeatherRateLimited:
        if info.limit_kind == "daily":
            message = (
                "The weather service daily request limit was reached. Try again "
                "after the daily quota resets."
            )
        elif info.limit_kind == "hourly":
            message = (
                "The weather service hourly request limit was reached. Try again later."
            )
        elif info.limit_kind == "per_minute":
            message = "The weather service rate limit was reached. Try again shortly."
        else:
            message = None
        return WeatherRateLimited(
            message,
            retry_after=info.retry_after,
            limit_kind=info.limit_kind,
        )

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
            return cls._rate_limit_error(cls._rate_limit_info(response))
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

    @staticmethod
    def _deserialize_current(entry: Any) -> CurrentWeather:
        if not isinstance(entry, Mapping):
            raise WeatherInvalidResponse(
                "Cached current weather entry is not an object."
            )
        try:
            return CurrentWeather(**dict(entry))
        except (TypeError, ValueError) as exc:
            raise WeatherInvalidResponse(
                "Cached current weather entry is malformed."
            ) from exc


def weather_client_from_settings() -> WeatherClient:
    """Build a weather client from the shared Django settings."""

    return WeatherClient(
        base_url=settings.WEATHER_BASE_URL,
        timeout=settings.WEATHER_TIMEOUT_SECONDS,
        max_attempts=settings.WEATHER_MAX_ATTEMPTS,
        cache_ttl_seconds=settings.WEATHER_CACHE_TTL_SECONDS,
        max_coordinates_per_request=settings.WEATHER_MAX_COORDINATES_PER_REQUEST,
        coordinate_decimals=settings.WEATHER_COORDINATE_DECIMALS,
        max_retry_wait_seconds=settings.WEATHER_MAX_RETRY_WAIT_SECONDS,
        proxy_token=settings.WEATHER_PROXY_TOKEN,
        current_cache_ttl_seconds=settings.WEATHER_CURRENT_CACHE_TTL_SECONDS,
    )
