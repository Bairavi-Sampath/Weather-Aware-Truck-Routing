"""Pure route risk enrichment, ranking, recommendation, and heatmap risk.

No Django, network, cache, or database access belongs here. Every function
returns new data and leaves its inputs unchanged.
"""

from __future__ import annotations

import copy
import math
from collections.abc import Mapping, Sequence
from decimal import Decimal, ROUND_HALF_UP
from typing import Any

from .risk import (
    HIGH,
    LOW,
    MODERATE,
    NO_TRAVEL,
    RISK_LEVELS,
    RISK_WEIGHTS,
    SEVERE,
    evaluate_weather_risk,
    validate_load_lbs,
)

DELAY_ACTION = "delay_departure"
NO_COMPLETE_ACTION = "no_complete_route"
RECOMMEND_ACTION = "recommend_route"


def _round_half_up(value: float, places: int) -> float | int:
    quantum = Decimal(1).scaleb(-places)
    rounded = Decimal(str(value)).quantize(quantum, rounding=ROUND_HALF_UP)
    if places == 0:
        return int(rounded)
    return float(rounded)


def _validated_number(value: Any, label: str, *, minimum: float = 0.0) -> float:
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        raise ValueError(f"{label} must be a number.")
    number = float(value)
    if not math.isfinite(number) or number < minimum:
        raise ValueError(f"{label} must be a finite number of at least {minimum}.")
    return number


def _route_identifier(route: Mapping[str, Any]) -> str:
    value = route.get("route_id")
    if value is None or str(value).strip() == "":
        value = route.get("id")
    if value is None or str(value).strip() == "":
        return ""
    return str(value)


def _duration_seconds(route: Mapping[str, Any]) -> float:
    if route.get("duration_seconds") is not None:
        return _validated_number(route.get("duration_seconds"), "duration_seconds")
    if route.get("duration_minutes") is not None:
        minutes = _validated_number(route.get("duration_minutes"), "duration_minutes")
        return minutes * 60.0
    raise ValueError("Route must include duration_seconds.")


def evaluate_route(route: Mapping[str, Any], load_lbs: Any) -> dict[str, Any]:
    """Return a copy of a route with checkpoint risk and ranking metrics."""

    load = validate_load_lbs(load_lbs)
    if not isinstance(route, Mapping):
        raise ValueError("Each route must be an object.")

    evaluated = copy.deepcopy(dict(route))
    route_id = _route_identifier(evaluated)
    evaluated["route_id"] = route_id
    duration_seconds = _duration_seconds(evaluated)
    evaluated["duration_seconds"] = duration_seconds
    evaluated["duration_minutes"] = _round_half_up(duration_seconds / 60.0, 2)

    raw_checkpoints = evaluated.get("checkpoints")
    if not isinstance(raw_checkpoints, list) or not raw_checkpoints:
        raise ValueError("Each route must contain at least one checkpoint.")

    level_miles = {level: 0.0 for level in RISK_LEVELS}
    weighted_risk_sum = 0.0
    total_owned_miles = 0.0
    unavailable_checkpoint_count = 0
    checkpoints: list[dict[str, Any]] = []

    for raw_checkpoint in raw_checkpoints:
        if not isinstance(raw_checkpoint, Mapping):
            raise ValueError("Each checkpoint must be an object.")
        checkpoint = copy.deepcopy(dict(raw_checkpoint))
        owned_miles = _validated_number(
            checkpoint.get("owned_miles"), "owned_miles"
        )
        total_owned_miles += owned_miles
        weather = checkpoint.get("weather")
        risk = evaluate_weather_risk(
            weather if isinstance(weather, Mapping) else {}, load
        )
        checkpoint["risk"] = risk
        checkpoint["risk_level"] = risk["level"]
        checkpoint["risk_reason"] = risk["reason"]
        checkpoint["risk_available"] = risk["available"]
        checkpoint["load_rule_applied"] = risk["load_rule_applied"]
        checkpoint["load_rule_effect"] = risk["load_rule_effect"]

        if risk["available"]:
            level = risk["level"]
            level_miles[level] += owned_miles
            weighted_risk_sum += owned_miles * RISK_WEIGHTS[level]
        else:
            unavailable_checkpoint_count += 1
        checkpoints.append(checkpoint)

    complete = unavailable_checkpoint_count == 0
    average_risk: float | None = None
    if complete:
        if total_owned_miles <= 0:
            raise ValueError("Route checkpoints must own a positive distance.")
        average_risk = _round_half_up(
            weighted_risk_sum / total_owned_miles, 2
        )

    metrics = {
        "complete": complete,
        "checkpoint_count": len(checkpoints),
        "unavailable_checkpoint_count": unavailable_checkpoint_count,
        "low_miles": _round_half_up(level_miles[LOW], 0),
        "moderate_miles": _round_half_up(level_miles[MODERATE], 0),
        "high_miles": _round_half_up(level_miles[HIGH], 0),
        "severe_miles": _round_half_up(level_miles[SEVERE], 0),
        "no_travel_miles": _round_half_up(level_miles[NO_TRAVEL], 0),
        "average_risk": average_risk,
        "duration_seconds": duration_seconds,
        "duration_minutes": _round_half_up(duration_seconds / 60.0, 2),
        "owned_miles_total": _round_half_up(total_owned_miles, 3),
    }
    evaluated["checkpoints"] = checkpoints
    evaluated["complete"] = complete
    evaluated["metrics"] = metrics
    return evaluated


def evaluate_routes(
    routes: Sequence[Mapping[str, Any]], load_lbs: Any
) -> list[dict[str, Any]]:
    """Evaluate checkpoint risk and metrics for every route, preserving order."""

    validate_load_lbs(load_lbs)
    if not isinstance(routes, (list, tuple)):
        raise ValueError("routes must be a list or tuple.")
    return [evaluate_route(route, load_lbs) for route in routes]


def ranking_key(route: Mapping[str, Any]) -> tuple[int, int, int, float, float, str]:
    """Return the deterministic ranking key for one complete evaluated route."""

    metrics = route.get("metrics")
    if not isinstance(metrics, Mapping) or not metrics.get("complete"):
        raise ValueError("Only complete routes can be ranked.")
    return (
        int(metrics["no_travel_miles"]),
        int(metrics["severe_miles"]),
        int(metrics["high_miles"]),
        float(metrics["average_risk"]),
        float(metrics["duration_seconds"]),
        _route_identifier(route),
    )


def rank_routes(evaluated_routes: Sequence[Mapping[str, Any]]) -> list[dict[str, Any]]:
    """Return complete routes sorted by the approved ranking rules."""

    complete_routes = [
        route
        for route in evaluated_routes
        if isinstance(route.get("metrics"), Mapping)
        and route["metrics"].get("complete")
    ]
    return sorted(complete_routes, key=ranking_key)


def _format_average(value: float) -> str:
    return f"{value:.2f}"


def _format_seconds(value: float) -> str:
    if float(value).is_integer():
        return str(int(value))
    return f"{value:g}"


def _winner_sentence(
    winner: Mapping[str, Any],
    runner_up: Mapping[str, Any] | None,
) -> str:
    winner_id = _route_identifier(winner)
    winner_metrics = winner["metrics"]
    if runner_up is None:
        return (
            f"Route {winner_id} is recommended because it is the only complete "
            f"route, with {winner_metrics['no_travel_miles']} No Travel miles, "
            f"{winner_metrics['severe_miles']} Severe miles, "
            f"{winner_metrics['high_miles']} High miles, average risk "
            f"{_format_average(winner_metrics['average_risk'])}, and a "
            f"duration of {_format_seconds(winner_metrics['duration_seconds'])} "
            "seconds."
        )

    runner_up_id = _route_identifier(runner_up)
    runner_up_metrics = runner_up["metrics"]
    if winner_metrics["no_travel_miles"] != runner_up_metrics["no_travel_miles"]:
        return (
            f"Route {winner_id} is recommended because it has "
            f"{winner_metrics['no_travel_miles']} No Travel miles versus "
            f"{runner_up_metrics['no_travel_miles']} for Route {runner_up_id}."
        )
    if winner_metrics["severe_miles"] != runner_up_metrics["severe_miles"]:
        return (
            f"Route {winner_id} is recommended because it has "
            f"{winner_metrics['severe_miles']} Severe miles versus "
            f"{runner_up_metrics['severe_miles']} for Route {runner_up_id}."
        )
    if winner_metrics["high_miles"] != runner_up_metrics["high_miles"]:
        return (
            f"Route {winner_id} is recommended because it has "
            f"{winner_metrics['high_miles']} High miles versus "
            f"{runner_up_metrics['high_miles']} for Route {runner_up_id}."
        )
    if winner_metrics["average_risk"] != runner_up_metrics["average_risk"]:
        return (
            f"Route {winner_id} is recommended because its average risk is "
            f"{_format_average(winner_metrics['average_risk'])} versus "
            f"{_format_average(runner_up_metrics['average_risk'])} for Route "
            f"{runner_up_id}."
        )
    if winner_metrics["duration_seconds"] != runner_up_metrics["duration_seconds"]:
        return (
            f"Route {winner_id} is recommended because its duration is "
            f"{_format_seconds(winner_metrics['duration_seconds'])} seconds "
            f"versus {_format_seconds(runner_up_metrics['duration_seconds'])} "
            f"seconds for Route {runner_up_id}."
        )
    return (
        f"Route {winner_id} is recommended because it tied Route {runner_up_id} "
        "on No Travel miles, Severe miles, High miles, average risk, and "
        "duration, and wins the route ID tie-breaker."
    )


def recommend_routes(evaluated_routes: Sequence[Mapping[str, Any]]) -> dict[str, Any]:
    """Rank complete routes and choose a recommendation.

    Incomplete routes are excluded from ranking and can never win. If every
    complete route has No Travel miles, no route is recommended and the caller
    is told to delay departure instead.
    """

    if not isinstance(evaluated_routes, (list, tuple)):
        raise ValueError("evaluated_routes must be a list or tuple.")

    ranked = rank_routes(evaluated_routes)
    ranked_ids = [_route_identifier(route) for route in ranked]
    incomplete_ids = [
        _route_identifier(route)
        for route in evaluated_routes
        if not (
            isinstance(route.get("metrics"), Mapping)
            and route["metrics"].get("complete")
        )
    ]

    if not ranked:
        return {
            "recommended_route_id": None,
            "action": NO_COMPLETE_ACTION,
            "reason": (
                "No route has complete weather data, so no route can be "
                "recommended."
            ),
            "ranked_route_ids": [],
            "incomplete_route_ids": incomplete_ids,
        }

    if all(route["metrics"]["no_travel_miles"] > 0 for route in ranked):
        return {
            "recommended_route_id": None,
            "action": DELAY_ACTION,
            "reason": (
                "Every complete route has No Travel miles, so no safe route "
                "can be recommended and delaying departure is recommended."
            ),
            "ranked_route_ids": ranked_ids,
            "incomplete_route_ids": incomplete_ids,
        }

    winner = ranked[0]
    runner_up = ranked[1] if len(ranked) > 1 else None
    return {
        "recommended_route_id": _route_identifier(winner),
        "action": RECOMMEND_ACTION,
        "reason": _winner_sentence(winner, runner_up),
        "ranked_route_ids": ranked_ids,
        "incomplete_route_ids": incomplete_ids,
    }


def analyze_routes(
    routes: Sequence[Mapping[str, Any]], load_lbs: Any
) -> dict[str, Any]:
    """Evaluate routes, build ranking metrics, and return a recommendation."""

    evaluated = evaluate_routes(routes, load_lbs)
    recommendation = recommend_routes(evaluated)
    return {
        "routes": evaluated,
        "ranking": recommendation["ranked_route_ids"],
        "recommendation": recommendation,
    }


def apply_heatmap_risk(
    heatmap_points: Sequence[Mapping[str, Any]], load_lbs: Any
) -> list[dict[str, Any]]:
    """Attach the same risk result to every hourly entry of every heatmap point."""

    load = validate_load_lbs(load_lbs)
    if not isinstance(heatmap_points, (list, tuple)):
        raise ValueError("heatmap_points must be a list or tuple.")

    evaluated_points: list[dict[str, Any]] = []
    for point in heatmap_points:
        if not isinstance(point, Mapping):
            raise ValueError("Each heatmap point must be an object.")
        point_copy = copy.deepcopy(dict(point))
        hourly = point_copy.get("hourly")
        if not isinstance(hourly, list):
            raise ValueError("Each heatmap point must contain hourly entries.")
        evaluated_hourly: list[dict[str, Any]] = []
        for hour in hourly:
            if not isinstance(hour, Mapping):
                raise ValueError("Each hourly heatmap entry must be an object.")
            hour_copy = copy.deepcopy(dict(hour))
            risk = evaluate_weather_risk(hour_copy, load)
            hour_copy["risk"] = risk
            hour_copy["risk_level"] = risk["level"]
            hour_copy["risk_reason"] = risk["reason"]
            hour_copy["risk_available"] = risk["available"]
            hour_copy["load_rule_applied"] = risk["load_rule_applied"]
            hour_copy["load_rule_effect"] = risk["load_rule_effect"]
            evaluated_hourly.append(hour_copy)
        point_copy["hourly"] = evaluated_hourly
        evaluated_points.append(point_copy)
    return evaluated_points


def analyze_plan(plan: Mapping[str, Any], load_lbs: Any) -> dict[str, Any]:
    """Enrich sampled plan output with route risk, heatmap risk, and a pick.

    This is pure: the incoming plan is copied and never mutated.
    """

    if not isinstance(plan, Mapping):
        raise ValueError("plan must be an object.")
    load = validate_load_lbs(load_lbs)
    plan_copy = copy.deepcopy(dict(plan))

    routes = plan_copy.get("routes")
    if not isinstance(routes, list) or not routes:
        raise ValueError("plan must contain at least one route.")
    route_analysis = analyze_routes(routes, load)
    plan_copy["routes"] = route_analysis["routes"]

    heatmap_points = plan_copy.get("heatmap_points", [])
    if not isinstance(heatmap_points, list):
        raise ValueError("plan heatmap_points must be a list.")
    evaluated_heatmap = apply_heatmap_risk(heatmap_points, load)
    plan_copy["heatmap_points"] = evaluated_heatmap
    plan_copy["heatmap_point_count"] = len(evaluated_heatmap)
    plan_copy["ranking"] = route_analysis["ranking"]
    plan_copy["recommendation"] = route_analysis["recommendation"]
    plan_copy["recommended_route_id"] = route_analysis["recommendation"][
        "recommended_route_id"
    ]
    return plan_copy
