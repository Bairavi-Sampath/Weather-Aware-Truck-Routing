"""Pure risk classification and load rules.

No Django, network, cache, or database access belongs here. The same function
is used for checkpoints and for every heatmap hour.
"""

from __future__ import annotations

import math
from collections.abc import Mapping
from typing import Any

LOW = "Low"
MODERATE = "Moderate"
HIGH = "High"
SEVERE = "Severe"
NO_TRAVEL = "No Travel"

RISK_LEVELS = (LOW, MODERATE, HIGH, SEVERE, NO_TRAVEL)
# Low=0 through No Travel=4, used for distance-weighted average risk.
RISK_WEIGHTS = {LOW: 0, MODERATE: 1, HIGH: 2, SEVERE: 3, NO_TRAVEL: 4}
AVAILABLE = "available"
UNAVAILABLE = "unavailable"

# Open-Meteo precipitation in inches is supplied to thousandths of an inch.
# Rounding that total before threshold checks prevents binary noise such as
# 0.01 + 0.09 = 0.09999999999999999 from falling below 0.10.
RAIN_COMPARISON_DECIMALS = 3


def _finite_nonnegative(value: Any) -> float | None:
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        return None
    number = float(value)
    if not math.isfinite(number) or number < 0:
        return None
    return number


def validate_load_lbs(load_lbs: Any) -> float:
    """Validate the provided load weight used by the load rules."""

    if isinstance(load_lbs, bool) or not isinstance(load_lbs, (int, float)):
        raise ValueError("load_lbs must be a number.")
    load = float(load_lbs)
    if not math.isfinite(load) or load < 0:
        raise ValueError("load_lbs must be a finite, non-negative number.")
    return load


def _format_value(value: float) -> str:
    return f"{value:g}"


def _format_rain(value: float) -> str:
    return f"{value:.2f}"


def classify_wind(wind_speed_mph: float) -> str:
    """Classify a valid wind speed in mph."""

    if wind_speed_mph < 25:
        return LOW
    if wind_speed_mph < 35:
        return MODERATE
    if wind_speed_mph < 45:
        return HIGH
    if wind_speed_mph < 55:
        return SEVERE
    return NO_TRAVEL


def classify_rain(rain_inches: float) -> str:
    """Classify hourly rain in inches after rounding the summed total."""

    value = round(float(rain_inches), RAIN_COMPARISON_DECIMALS)
    if value < 0.10:
        return LOW
    if value < 0.25:
        return MODERATE
    if value < 0.50:
        return HIGH
    if value <= 1.00:
        return SEVERE
    return NO_TRAVEL


def classify_snow(snowfall_inches: float) -> str:
    """Classify hourly snowfall in inches."""

    if snowfall_inches < 0.5:
        return LOW
    if snowfall_inches < 1.0:
        return MODERATE
    if snowfall_inches < 2.0:
        return HIGH
    if snowfall_inches <= 3.0:
        return SEVERE
    return NO_TRAVEL


def _wind_reason(value: float, level: str) -> str:
    display = _format_value(value)
    bands = {
        LOW: "<25 mph",
        MODERATE: "25 to <35 mph",
        HIGH: "35 to <45 mph",
        SEVERE: "45 to <55 mph",
        NO_TRAVEL: "55 mph or higher",
    }
    return f"Wind {display} mph is {level} ({bands[level]})."


def _rain_reason(value: float, level: str) -> str:
    display = _format_rain(value)
    bands = {
        LOW: "<0.10 in/hr",
        MODERATE: "0.10 to <0.25 in/hr",
        HIGH: "0.25 to <0.50 in/hr",
        SEVERE: "0.50 to 1.00 in/hr",
        NO_TRAVEL: ">1.00 in/hr",
    }
    return f"Rain {display} in/hr is {level} ({bands[level]})."


def _snow_reason(value: float, level: str) -> str:
    display = _format_value(value)
    bands = {
        LOW: "<0.5 in/hr",
        MODERATE: "0.5 to <1.0 in/hr",
        HIGH: "1.0 to <2.0 in/hr",
        SEVERE: "2.0 to 3.0 in/hr",
        NO_TRAVEL: ">3.0 in/hr",
    }
    return f"Snow {display} in/hr is {level} ({bands[level]})."


def unavailable_risk(reason: str) -> dict[str, Any]:
    """Return an unavailable result; missing weather is never a risk level."""

    return {
        "level": None,
        "available": False,
        "status": UNAVAILABLE,
        "reason": reason.strip(),
        "base_level": None,
        "load_rule_applied": False,
        "load_rule_effect": None,
    }


def evaluate_risk(
    wind_speed_mph: Any,
    rain_inches: Any,
    snowfall_inches: Any,
    load_lbs: Any,
) -> dict[str, Any]:
    """Evaluate weather risk and apply load rules.

    Missing, non-numeric, non-finite, or negative weather values produce an
    unavailable result with ``level=None``. They are never treated as Low.
    """

    load = validate_load_lbs(load_lbs)

    raw_values = {
        "wind speed": wind_speed_mph,
        "rain": rain_inches,
        "snowfall": snowfall_inches,
    }
    values: dict[str, float] = {}
    missing: list[str] = []
    invalid: list[str] = []
    for label, raw in raw_values.items():
        if raw is None:
            missing.append(label)
            continue
        number = _finite_nonnegative(raw)
        if number is None:
            invalid.append(label)
            continue
        values[label] = number

    if missing or invalid:
        parts = []
        if missing:
            parts.append(", ".join(f"{label} missing" for label in missing))
        if invalid:
            parts.append(", ".join(f"{label} invalid" for label in invalid))
        return unavailable_risk(f"Weather data is unavailable: {'; '.join(parts)}.")

    wind = values["wind speed"]
    rain = round(values["rain"], RAIN_COMPARISON_DECIMALS)
    snow = values["snowfall"]

    wind_level = classify_wind(wind)
    rain_level = classify_rain(rain)
    snow_level = classify_snow(snow)

    component_results = (
        (wind_level, _wind_reason(wind, wind_level)),
        (rain_level, _rain_reason(rain, rain_level)),
        (snow_level, _snow_reason(snow, snow_level)),
    )
    base_rank = max(RISK_WEIGHTS[level] for level, _reason in component_results)
    base_level = next(
        level for level, _reason in component_results if RISK_WEIGHTS[level] == base_rank
    )
    base_reason = " ".join(
        reason
        for level, reason in component_results
        if RISK_WEIGHTS[level] == base_rank
    )

    level = base_level
    load_rule_applied = False
    load_rule_effect: str | None = None
    load_display = _format_value(load)

    required_level: str | None = None
    rule_reason: str | None = None
    if wind >= 55:
        required_level = NO_TRAVEL
        rule_reason = (
            f"Wind {_format_value(wind)} mph is at or above 55 mph, "
            "which requires No Travel."
        )
    elif 45 <= wind < 55 and load > 30_000:
        required_level = NO_TRAVEL
        rule_reason = (
            f"Wind {_format_value(wind)} mph with load {load_display} lb exceeds "
            "the 30,000 lb load limit for 45 to <55 mph winds, raising the risk "
            f"from {base_level} to No Travel."
        )
    elif 35 <= wind < 45 and load > 40_000:
        required_level = SEVERE
        rule_reason = (
            f"Wind {_format_value(wind)} mph with load {load_display} lb exceeds "
            "the 40,000 lb load limit for 35 to <45 mph winds, raising the risk "
            f"from {base_level} to Severe."
        )

    if required_level is not None and RISK_WEIGHTS[required_level] > RISK_WEIGHTS[level]:
        level = required_level
        load_rule_applied = True
        load_rule_effect = rule_reason

    reason = base_reason
    if load_rule_effect:
        reason = f"{base_reason} {load_rule_effect}"

    return {
        "level": level,
        "available": True,
        "status": AVAILABLE,
        "reason": reason,
        "base_level": base_level,
        "load_rule_applied": load_rule_applied,
        "load_rule_effect": load_rule_effect,
    }


def evaluate_weather_risk(weather: Mapping[str, Any], load_lbs: Any) -> dict[str, Any]:
    """Evaluate one weather mapping with the shared risk function.

    Both checkpoint weather dictionaries and heatmap hourly entries use the
    keys ``wind_speed_mph``, ``rain_inches``, and ``snowfall_inches``.
    """

    mapping: Mapping[str, Any] = weather if isinstance(weather, Mapping) else {}
    return evaluate_risk(
        mapping.get("wind_speed_mph"),
        mapping.get("rain_inches"),
        mapping.get("snowfall_inches"),
        load_lbs,
    )
