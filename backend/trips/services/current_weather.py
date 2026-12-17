"""Serialization helpers for current-location weather responses."""

from __future__ import annotations

from typing import Any

from .weather import CurrentWeather, wind_direction_label

CURRENT_WEATHER_UNITS = {
    "temperature": "°F",
    "wind_speed": "mph",
    "precipitation": "in",
}


def serialize_current_weather(
    current: CurrentWeather,
    *,
    fetched_at: str,
) -> dict[str, Any]:
    """Build the public API payload for current weather conditions."""

    return {
        "location": {
            "latitude": current.latitude,
            "longitude": current.longitude,
        },
        "observed_at": current.observed_at,
        "fetched_at": fetched_at,
        "timezone": current.timezone,
        "timezone_abbreviation": current.timezone_abbreviation,
        "units": dict(CURRENT_WEATHER_UNITS),
        "weather": {
            "temperature": current.temperature,
            "feels_like": current.feels_like,
            "humidity": current.humidity,
            "precipitation": current.precipitation,
            "rain": current.rain,
            "showers": current.showers,
            "rainfall": current.rainfall,
            "snowfall": current.snowfall,
            "cloud_cover": current.cloud_cover,
            "wind_speed": current.wind_speed,
            "wind_direction": current.wind_direction,
            "wind_direction_label": wind_direction_label(current.wind_direction),
            "weather_code": current.weather_code,
            "condition": current.condition,
            "icon": current.icon,
        },
    }
