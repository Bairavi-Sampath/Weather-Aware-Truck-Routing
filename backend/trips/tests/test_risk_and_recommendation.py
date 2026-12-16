from __future__ import annotations

import re
from datetime import datetime, timezone

from django.test import SimpleTestCase

from trips.services.plan_sampling import build_plan_samples
from trips.services.recommendation import (
    DELAY_ACTION,
    NO_COMPLETE_ACTION,
    RECOMMEND_ACTION,
    analyze_plan,
    analyze_routes,
    apply_heatmap_risk,
    evaluate_route,
    evaluate_routes,
    rank_routes,
    ranking_key,
    recommend_routes,
)
from trips.services.risk import (
    HIGH,
    LOW,
    MODERATE,
    NO_TRAVEL,
    RISK_LEVELS,
    SEVERE,
    UNAVAILABLE,
    classify_rain,
    classify_snow,
    classify_wind,
    evaluate_risk,
    evaluate_weather_risk,
)
from trips.tests.test_plan_sampling import FakeWeatherClient, make_route, utc


def weather(wind: float = 0.0, rain: float = 0.0, snow: float = 0.0) -> dict:
    return {
        "wind_speed_mph": wind,
        "rain_inches": rain,
        "snowfall_inches": snow,
    }


def checkpoint(owned_miles: float, wind: float = 0.0, rain: float = 0.0, snow: float = 0.0) -> dict:
    return {
        "owned_miles": owned_miles,
        "weather": weather(wind, rain, snow),
    }


def route(route_id: str, checkpoints: list[dict], duration_seconds: float) -> dict:
    return {
        "route_id": route_id,
        "duration_seconds": duration_seconds,
        "checkpoints": checkpoints,
    }


def missing_weather_checkpoint(owned_miles: float = 10.0) -> dict:
    return {
        "owned_miles": owned_miles,
        "weather": {
            "wind_speed_mph": None,
            "rain_inches": 0.0,
            "snowfall_inches": 0.0,
        },
    }


def single_sentence(text: str) -> bool:
    return (
        isinstance(text, str)
        and text.endswith(".")
        and "\n" not in text
        and re.search(r"\.\s+[A-Z]", text) is None
    )


class RiskThresholdTests(SimpleTestCase):
    def test_wind_boundaries_just_below_at_and_above(self):
        cases = [
            (0.0, LOW),
            (24.99, LOW),
            (25.0, MODERATE),
            (34.99, MODERATE),
            (35.0, HIGH),
            (44.99, HIGH),
            (45.0, SEVERE),
            (54.99, SEVERE),
            (55.0, NO_TRAVEL),
            (80.0, NO_TRAVEL),
        ]
        for value, expected in cases:
            with self.subTest(wind=value):
                self.assertEqual(classify_wind(value), expected)
                result = evaluate_risk(value, 0.0, 0.0, 0)
                self.assertTrue(result["available"])
                self.assertEqual(result["level"], expected)
                self.assertIn("Wind", result["reason"])
                self.assertIn(expected, result["reason"])

    def test_rain_boundaries_just_below_at_and_above(self):
        cases = [
            (0.0, LOW),
            (0.099, LOW),
            (0.10, MODERATE),
            (0.249, MODERATE),
            (0.25, HIGH),
            (0.499, HIGH),
            (0.50, SEVERE),
            (1.00, SEVERE),
            (1.001, NO_TRAVEL),
            (1.50, NO_TRAVEL),
        ]
        for value, expected in cases:
            with self.subTest(rain=value):
                self.assertEqual(classify_rain(value), expected)
                result = evaluate_risk(0.0, value, 0.0, 0)
                self.assertTrue(result["available"])
                self.assertEqual(result["level"], expected)
                self.assertIn("Rain", result["reason"])

    def test_snow_boundaries_just_below_at_and_above(self):
        cases = [
            (0.0, LOW),
            (0.499, LOW),
            (0.5, MODERATE),
            (0.999, MODERATE),
            (1.0, HIGH),
            (1.999, HIGH),
            (2.0, SEVERE),
            (3.0, SEVERE),
            (3.001, NO_TRAVEL),
            (4.0, NO_TRAVEL),
        ]
        for value, expected in cases:
            with self.subTest(snow=value):
                self.assertEqual(classify_snow(value), expected)
                result = evaluate_risk(0.0, 0.0, value, 0)
                self.assertTrue(result["available"])
                self.assertEqual(result["level"], expected)
                self.assertIn("Snow", result["reason"])

    def test_summed_rain_is_rounded_before_boundary_comparison(self):
        # 0.01 + 0.09 is 0.09999999999999999 in binary floating point.
        summed = 0.01 + 0.09
        self.assertLess(summed, 0.10)
        self.assertEqual(classify_rain(summed), MODERATE)
        result = evaluate_risk(0.0, summed, 0.0, 0)
        self.assertEqual(result["level"], MODERATE)
        self.assertIn("Rain 0.10 in/hr", result["reason"])

        self.assertEqual(classify_rain(0.1 + 0.15), HIGH)
        self.assertEqual(classify_rain(0.25 + 0.25), SEVERE)
        self.assertEqual(classify_rain(0.5 + 0.5), SEVERE)
        self.assertEqual(classify_rain(0.51 + 0.5), NO_TRAVEL)

    def test_worst_of_three_wins_and_reason_names_contributing_components(self):
        result = evaluate_risk(30.0, 0.30, 1.0, 0)
        self.assertEqual(result["level"], HIGH)
        self.assertEqual(result["base_level"], HIGH)
        self.assertIn("Rain", result["reason"])
        self.assertIn("Snow", result["reason"])
        self.assertNotIn("Wind", result["reason"])

        result = evaluate_risk(0.0, 0.5, 3.0, 0)
        self.assertEqual(result["level"], SEVERE)
        self.assertIn("Rain", result["reason"])
        self.assertIn("Snow", result["reason"])

    def test_reason_is_returned_for_each_level(self):
        cases = {
            LOW: (0.0, 0.0, 0.0),
            MODERATE: (25.0, 0.0, 0.0),
            HIGH: (35.0, 0.0, 0.0),
            SEVERE: (45.0, 0.0, 0.0),
            NO_TRAVEL: (55.0, 0.0, 0.0),
        }
        for expected, values in cases.items():
            with self.subTest(level=expected):
                result = evaluate_risk(*values, 20_000)
                self.assertEqual(result["level"], expected)
                self.assertIsInstance(result["reason"], str)
                self.assertTrue(result["reason"].strip())
                self.assertIn(expected, result["reason"])


class LoadRuleTests(SimpleTestCase):
    def test_wind_55_or_higher_is_no_travel_for_any_load(self):
        for load in (0, 20_000, 30_000, 100_000):
            with self.subTest(load=load):
                result = evaluate_risk(55.0, 0.0, 0.0, load)
                self.assertEqual(result["level"], NO_TRAVEL)
                self.assertTrue(result["available"])
                self.assertIn("Wind 55 mph is No Travel", result["reason"])

    def test_wind_45_to_under_55_with_load_above_30000_is_no_travel(self):
        exactly = evaluate_risk(50.0, 0.0, 0.0, 30_000)
        self.assertEqual(exactly["level"], SEVERE)
        self.assertEqual(exactly["base_level"], SEVERE)
        self.assertFalse(exactly["load_rule_applied"])
        self.assertIsNone(exactly["load_rule_effect"])

        just_above = evaluate_risk(50.0, 0.0, 0.0, 30_001)
        self.assertEqual(just_above["level"], NO_TRAVEL)
        self.assertEqual(just_above["base_level"], SEVERE)
        self.assertTrue(just_above["load_rule_applied"])
        self.assertIn("30,000 lb", just_above["reason"])
        self.assertIn("No Travel", just_above["reason"])

        for wind in (45.0, 54.99):
            with self.subTest(wind=wind):
                result = evaluate_risk(wind, 0.0, 0.0, 30_001)
                self.assertEqual(result["level"], NO_TRAVEL)
                self.assertTrue(result["load_rule_applied"])

        below_45 = evaluate_risk(44.99, 0.0, 0.0, 30_001)
        self.assertEqual(below_45["level"], HIGH)

    def test_wind_35_to_under_45_with_load_above_40000_is_severe(self):
        exactly = evaluate_risk(40.0, 0.0, 0.0, 40_000)
        self.assertEqual(exactly["level"], HIGH)
        self.assertEqual(exactly["base_level"], HIGH)
        self.assertFalse(exactly["load_rule_applied"])
        self.assertIsNone(exactly["load_rule_effect"])

        just_above = evaluate_risk(40.0, 0.0, 0.0, 40_001)
        self.assertEqual(just_above["level"], SEVERE)
        self.assertEqual(just_above["base_level"], HIGH)
        self.assertTrue(just_above["load_rule_applied"])
        self.assertIn("40,000 lb", just_above["reason"])
        self.assertIn("Severe", just_above["reason"])

        for wind in (35.0, 44.99):
            with self.subTest(wind=wind):
                result = evaluate_risk(wind, 0.0, 0.0, 40_001)
                self.assertEqual(result["level"], SEVERE)
                self.assertTrue(result["load_rule_applied"])

        below_35 = evaluate_risk(34.99, 0.0, 0.0, 40_001)
        self.assertEqual(below_35["level"], MODERATE)

    def test_load_rules_never_lower_a_worse_weather_level(self):
        rain_no_travel = evaluate_risk(50.0, 1.50, 0.0, 31_000)
        self.assertEqual(rain_no_travel["level"], NO_TRAVEL)
        self.assertFalse(rain_no_travel["load_rule_applied"])

        snow_no_travel = evaluate_risk(40.0, 0.0, 3.5, 45_000)
        self.assertEqual(snow_no_travel["level"], NO_TRAVEL)
        self.assertFalse(snow_no_travel["load_rule_applied"])

        severe_rain = evaluate_risk(40.0, 0.60, 0.0, 45_000)
        self.assertEqual(severe_rain["level"], SEVERE)
        self.assertFalse(severe_rain["load_rule_applied"])

        low_wind = evaluate_risk(20.0, 0.0, 0.0, 100_000)
        self.assertEqual(low_wind["level"], LOW)
        self.assertFalse(low_wind["load_rule_applied"])

    def test_invalid_load_is_rejected(self):
        for load in (-1, "30000", True, None, float("nan"), float("inf")):
            with self.subTest(load=load):
                with self.assertRaises(ValueError):
                    evaluate_risk(10.0, 0.0, 0.0, load)


class MissingWeatherTests(SimpleTestCase):
    def test_missing_any_weather_value_is_unavailable_not_low(self):
        cases = [
            (None, 0.0, 0.0, "wind speed missing"),
            (10.0, None, 0.0, "rain missing"),
            (10.0, 0.0, None, "snowfall missing"),
            (None, None, None, "wind speed missing"),
        ]
        for wind, rain, snow, missing_text in cases:
            with self.subTest(wind=wind, rain=rain, snow=snow):
                result = evaluate_risk(wind, rain, snow, 20_000)
                self.assertIsNone(result["level"])
                self.assertFalse(result["available"])
                self.assertEqual(result["status"], UNAVAILABLE)
                self.assertEqual(result["base_level"], None)
                self.assertIn(missing_text, result["reason"])

    def test_invalid_weather_values_are_unavailable(self):
        cases = [
            ("10", 0.0, 0.0),
            (True, 0.0, 0.0),
            (float("nan"), 0.0, 0.0),
            (float("inf"), 0.0, 0.0),
            (-1.0, 0.0, 0.0),
            (10.0, -0.1, 0.0),
            (10.0, 0.0, -0.5),
        ]
        for wind, rain, snow in cases:
            with self.subTest(wind=wind, rain=rain, snow=snow):
                result = evaluate_risk(wind, rain, snow, 20_000)
                self.assertIsNone(result["level"])
                self.assertFalse(result["available"])
                self.assertEqual(result["status"], UNAVAILABLE)
                self.assertIn("invalid", result["reason"])

    def test_real_zero_weather_is_available_and_low(self):
        result = evaluate_risk(0.0, 0.0, 0.0, 20_000)
        self.assertTrue(result["available"])
        self.assertEqual(result["level"], LOW)
        self.assertEqual(result["status"], "available")

    def test_evaluate_weather_risk_uses_shared_keys(self):
        result = evaluate_weather_risk(
            {"wind_speed_mph": 55.0, "rain_inches": 0.0, "snowfall_inches": 0.0},
            20_000,
        )
        self.assertEqual(result["level"], NO_TRAVEL)


class RouteMetricTests(SimpleTestCase):
    def test_evaluate_route_adds_checkpoint_risk_and_rounds_metrics(self):
        raw = route(
            "A",
            [
                checkpoint(12.4, wind=0.0),
                checkpoint(12.4, wind=25.0),
                checkpoint(25.2, wind=35.0),
                checkpoint(10.0, wind=0.0),
            ],
            3_600.0,
        )

        evaluated = evaluate_route(raw, 20_000)

        self.assertEqual(evaluated["route_id"], "A")
        self.assertTrue(evaluated["complete"])
        self.assertEqual(
            [cp["risk"]["level"] for cp in evaluated["checkpoints"]],
            [LOW, MODERATE, HIGH, LOW],
        )
        for cp in evaluated["checkpoints"]:
            self.assertEqual(cp["risk_level"], cp["risk"]["level"])
            self.assertEqual(cp["risk_available"], True)
            self.assertTrue(cp["risk_reason"].strip())
            self.assertEqual(cp["risk_reason"], cp["risk"]["reason"])
        metrics = evaluated["metrics"]
        self.assertTrue(metrics["complete"])
        self.assertEqual(metrics["checkpoint_count"], 4)
        self.assertEqual(metrics["unavailable_checkpoint_count"], 0)
        self.assertEqual(metrics["low_miles"], 22)
        self.assertEqual(metrics["moderate_miles"], 12)
        self.assertEqual(metrics["high_miles"], 25)
        self.assertEqual(metrics["severe_miles"], 0)
        self.assertEqual(metrics["no_travel_miles"], 0)
        # (12.4*1 + 25.2*2) / 60 = 1.046666... -> 1.05
        self.assertEqual(metrics["average_risk"], 1.05)
        self.assertEqual(metrics["duration_seconds"], 3_600.0)
        self.assertEqual(metrics["duration_minutes"], 60.0)
        # Input route is untouched.
        self.assertNotIn("metrics", raw)
        self.assertNotIn("risk", raw["checkpoints"][0])

    def test_metrics_round_level_miles_to_whole_numbers(self):
        evaluated_route = evaluate_route(
            route(
                "A",
                [
                    checkpoint(0.6, wind=45.0),  # Severe
                    checkpoint(99.4, wind=0.0),
                ],
                3_600.0,
            ),
            0,
        )
        self.assertEqual(evaluated_route["metrics"]["severe_miles"], 1)
        self.assertEqual(evaluated_route["metrics"]["no_travel_miles"], 0)

        no_travel = evaluate_route(
            route(
                "B",
                [
                    checkpoint(0.6, wind=55.0),
                    checkpoint(99.4, wind=0.0),
                ],
                3_600.0,
            ),
            0,
        )
        self.assertEqual(no_travel["metrics"]["no_travel_miles"], 1)

    def test_incomplete_route_has_no_average_risk_and_cannot_be_ranked(self):
        complete = route(
            "A", [checkpoint(100.0, wind=0.0)], duration_seconds=3_600.0
        )
        incomplete = route(
            "B",
            [
                missing_weather_checkpoint(10.0),
                checkpoint(90.0, wind=0.0),
            ],
            duration_seconds=60.0,
        )

        analysis = analyze_routes([complete, incomplete], 20_000)
        evaluated_b = analysis["routes"][1]
        self.assertFalse(evaluated_b["complete"])
        self.assertFalse(evaluated_b["metrics"]["complete"])
        self.assertEqual(evaluated_b["metrics"]["unavailable_checkpoint_count"], 1)
        self.assertIsNone(evaluated_b["metrics"]["average_risk"])
        self.assertFalse(evaluated_b["checkpoints"][0]["risk_available"])
        self.assertIsNone(evaluated_b["checkpoints"][0]["risk_level"])
        self.assertFalse(evaluated_b["checkpoints"][0]["load_rule_applied"])

        self.assertEqual(analysis["ranking"], ["A"])
        recommendation = analysis["recommendation"]
        self.assertEqual(recommendation["recommended_route_id"], "A")
        self.assertEqual(recommendation["action"], RECOMMEND_ACTION)
        self.assertEqual(recommendation["incomplete_route_ids"], ["B"])
        self.assertTrue(single_sentence(recommendation["reason"]))
        self.assertIn("Route A is recommended", recommendation["reason"])

        with self.assertRaises(ValueError):
            ranking_key(evaluated_b)

    def test_all_routes_incomplete_recommendation_is_null_with_reason(self):
        routes = [
            route("A", [missing_weather_checkpoint()], 3_600.0),
            route("B", [missing_weather_checkpoint()], 3_600.0),
        ]

        recommendation = recommend_routes(evaluate_routes(routes, 20_000))

        self.assertIsNone(recommendation["recommended_route_id"])
        self.assertEqual(recommendation["action"], NO_COMPLETE_ACTION)
        self.assertEqual(recommendation["ranked_route_ids"], [])
        self.assertEqual(recommendation["incomplete_route_ids"], ["A", "B"])
        self.assertIn("complete weather data", recommendation["reason"])
        self.assertTrue(single_sentence(recommendation["reason"]))


class RankingAndRecommendationTests(SimpleTestCase):
    def test_fewest_no_travel_miles_wins(self):
        route_a = route(
            "A",
            [checkpoint(10.0, wind=55.0), checkpoint(90.0, wind=0.0)],
            duration_seconds=1_000.0,
        )
        route_b = route(
            "B",
            [checkpoint(50.0, wind=45.0), checkpoint(50.0, wind=0.0)],
            duration_seconds=10_000.0,
        )

        analysis = analyze_routes([route_a, route_b], 20_000)

        self.assertEqual(analysis["ranking"], ["B", "A"])
        recommendation = analysis["recommendation"]
        self.assertEqual(recommendation["recommended_route_id"], "B")
        self.assertIn("No Travel miles", recommendation["reason"])
        self.assertIn("0 No Travel miles", recommendation["reason"])
        self.assertIn("10 for Route A", recommendation["reason"])
        self.assertTrue(single_sentence(recommendation["reason"]))

    def test_fewest_severe_miles_wins_after_no_travel_tie(self):
        route_a = route(
            "A",
            [checkpoint(20.0, wind=45.0), checkpoint(80.0, wind=0.0)],
            duration_seconds=1_000.0,
        )
        route_b = route(
            "B",
            [checkpoint(10.0, wind=45.0), checkpoint(90.0, wind=35.0)],
            duration_seconds=10_000.0,
        )

        analysis = analyze_routes([route_a, route_b], 20_000)

        self.assertEqual(analysis["ranking"], ["B", "A"])
        self.assertEqual(
            analysis["recommendation"]["recommended_route_id"], "B"
        )
        self.assertIn("Severe miles", analysis["recommendation"]["reason"])
        self.assertTrue(single_sentence(analysis["recommendation"]["reason"]))

    def test_fewest_high_miles_wins_after_no_travel_and_severe_tie(self):
        route_a = route(
            "A",
            [checkpoint(20.0, wind=35.0), checkpoint(80.0, wind=0.0)],
            duration_seconds=1_000.0,
        )
        route_b = route(
            "B",
            [checkpoint(10.0, wind=35.0), checkpoint(90.0, wind=25.0)],
            duration_seconds=10_000.0,
        )

        analysis = analyze_routes([route_a, route_b], 20_000)

        self.assertEqual(analysis["ranking"], ["B", "A"])
        self.assertEqual(
            analysis["recommendation"]["recommended_route_id"], "B"
        )
        self.assertIn("High miles", analysis["recommendation"]["reason"])
        self.assertTrue(single_sentence(analysis["recommendation"]["reason"]))

    def test_lowest_average_risk_wins_when_mileage_criteria_tie(self):
        route_a = route(
            "A",
            [checkpoint(10.0, wind=25.0), checkpoint(90.0, wind=0.0)],
            duration_seconds=9_000.0,
        )
        route_b = route(
            "B",
            [checkpoint(50.0, wind=25.0), checkpoint(50.0, wind=0.0)],
            duration_seconds=1_000.0,
        )

        analysis = analyze_routes([route_a, route_b], 20_000)

        self.assertEqual(analysis["ranking"], ["A", "B"])
        self.assertEqual(
            analysis["recommendation"]["recommended_route_id"], "A"
        )
        reason = analysis["recommendation"]["reason"]
        self.assertIn("average risk", reason)
        self.assertIn("0.10", reason)
        self.assertIn("0.50", reason)
        self.assertTrue(single_sentence(reason))

    def test_shortest_duration_wins_when_risk_metrics_tie(self):
        route_a = route(
            "A", [checkpoint(100.0, wind=0.0)], duration_seconds=7_200.0
        )
        route_b = route(
            "B", [checkpoint(100.0, wind=0.0)], duration_seconds=3_600.0
        )

        analysis = analyze_routes([route_a, route_b], 20_000)

        self.assertEqual(analysis["ranking"], ["B", "A"])
        self.assertEqual(
            analysis["recommendation"]["recommended_route_id"], "B"
        )
        reason = analysis["recommendation"]["reason"]
        self.assertIn("duration", reason)
        self.assertIn("3600 seconds", reason)
        self.assertIn("7200 seconds", reason)
        self.assertTrue(single_sentence(reason))

    def test_route_id_breaks_full_tie_deterministically(self):
        route_b = route(
            "B", [checkpoint(100.0, wind=0.0)], duration_seconds=3_600.0
        )
        route_a = route(
            "A", [checkpoint(100.0, wind=0.0)], duration_seconds=3_600.0
        )

        analysis = analyze_routes([route_b, route_a], 20_000)

        self.assertEqual(analysis["ranking"], ["A", "B"])
        self.assertEqual(
            analysis["recommendation"]["recommended_route_id"], "A"
        )
        reason = analysis["recommendation"]["reason"]
        self.assertIn("tie-breaker", reason)
        self.assertTrue(single_sentence(reason))

    def test_rounded_miles_and_average_are_used_before_ranking(self):
        # A has 0.1 raw No Travel miles (rounds to 0) and a raw average risk
        # of 0.004 (rounds to 0.00); without rounding B would win by No Travel
        # miles, but after rounding the shorter duration of A wins.
        route_a = route(
            "A",
            [checkpoint(0.1, wind=55.0), checkpoint(99.9, wind=0.0)],
            duration_seconds=1_000.0,
        )
        route_b = route(
            "B",
            [checkpoint(100.0, wind=0.0)],
            duration_seconds=2_000.0,
        )

        analysis = analyze_routes([route_a, route_b], 20_000)
        evaluated_a, evaluated_b = analysis["routes"]

        self.assertEqual(evaluated_a["metrics"]["no_travel_miles"], 0)
        self.assertEqual(evaluated_a["metrics"]["average_risk"], 0.0)
        self.assertEqual(evaluated_b["metrics"]["no_travel_miles"], 0)
        self.assertEqual(evaluated_b["metrics"]["average_risk"], 0.0)
        self.assertEqual(analysis["ranking"], ["A", "B"])
        self.assertEqual(
            analysis["recommendation"]["recommended_route_id"], "A"
        )
        self.assertIn("duration", analysis["recommendation"]["reason"])

    def test_rounded_average_risk_can_tie_and_move_to_duration(self):
        # Both routes have 23.4 High miles (rounds to 23) and raw averages
        # 0.468 (A) and 0.470 (B), which both round to 0.47. B then wins on
        # shorter duration even though A's unrounded average was lower.
        route_a = route(
            "A",
            [checkpoint(23.4, wind=35.0), checkpoint(76.6, wind=0.0)],
            duration_seconds=2_000.0,
        )
        route_b = route(
            "B",
            [
                checkpoint(23.4, wind=35.0),
                checkpoint(0.2, wind=25.0),
                checkpoint(76.4, wind=0.0),
            ],
            duration_seconds=1_000.0,
        )

        analysis = analyze_routes([route_a, route_b], 20_000)
        evaluated_a, evaluated_b = analysis["routes"]

        self.assertEqual(evaluated_a["metrics"]["high_miles"], 23)
        self.assertEqual(evaluated_b["metrics"]["high_miles"], 23)
        self.assertEqual(evaluated_a["metrics"]["average_risk"], 0.47)
        self.assertEqual(evaluated_b["metrics"]["average_risk"], 0.47)
        self.assertEqual(analysis["ranking"], ["B", "A"])
        self.assertEqual(
            analysis["recommendation"]["recommended_route_id"], "B"
        )
        self.assertIn("duration", analysis["recommendation"]["reason"])

    def test_every_complete_route_with_no_travel_miles_recommends_delay(self):
        route_a = route(
            "A",
            [checkpoint(1.0, wind=55.0), checkpoint(99.0, wind=0.0)],
            duration_seconds=3_600.0,
        )
        route_b = route(
            "B",
            [checkpoint(5.0, wind=55.0), checkpoint(95.0, wind=0.0)],
            duration_seconds=3_600.0,
        )
        incomplete = route(
            "C", [missing_weather_checkpoint()], duration_seconds=3_600.0
        )

        analysis = analyze_routes([route_a, route_b, incomplete], 20_000)
        recommendation = analysis["recommendation"]

        self.assertIsNone(recommendation["recommended_route_id"])
        self.assertEqual(recommendation["action"], DELAY_ACTION)
        self.assertIn("delaying departure", recommendation["reason"])
        self.assertTrue(single_sentence(recommendation["reason"]))
        self.assertEqual(recommendation["ranked_route_ids"], ["A", "B"])
        self.assertEqual(recommendation["incomplete_route_ids"], ["C"])

    def test_rank_routes_excludes_incomplete_and_orders_complete(self):
        evaluated = evaluate_routes(
            [
                route("B", [checkpoint(100.0, wind=0.0)], 3_600.0),
                route("A", [checkpoint(100.0, wind=0.0)], 3_600.0),
                route("C", [missing_weather_checkpoint(100.0)], 60.0),
            ],
            20_000,
        )

        ranked = rank_routes(evaluated)

        self.assertEqual([route["route_id"] for route in ranked], ["A", "B"])
        self.assertEqual(
            [route["route_id"] for route in evaluated], ["B", "A", "C"]
        )


class HeatmapRiskTests(SimpleTestCase):
    def test_same_risk_function_applies_to_all_49_heatmap_hours(self):
        hourly = []
        for offset in range(49):
            if offset == 1:
                values = {
                    "wind_speed_mph": None,
                    "rain_inches": 0.0,
                    "snowfall_inches": 0.0,
                }
            elif offset == 2:
                values = weather(wind=40.0)
            elif offset == 3:
                values = weather(rain=1.01)
            else:
                values = weather(wind=0.0)
            hourly.append(
                {
                    "offset_hours": offset,
                    "time_utc": datetime(
                        2026, 12, 19, 13, tzinfo=timezone.utc
                    ).isoformat(),
                    **values,
                }
            )
        point = {
            "latitude": 47.6,
            "longitude": -122.3,
            "route_ids": ["A"],
            "hourly": hourly,
        }

        result = apply_heatmap_risk([point], 45_000)

        self.assertEqual(len(result), 1)
        evaluated_hourly = result[0]["hourly"]
        self.assertEqual(len(evaluated_hourly), 49)
        self.assertEqual(
            [hour["offset_hours"] for hour in evaluated_hourly], list(range(49))
        )
        for hour in evaluated_hourly:
            self.assertIn("risk", hour)
            self.assertEqual(hour["risk_level"], hour["risk"]["level"])
            self.assertEqual(hour["risk_reason"], hour["risk"]["reason"])
            self.assertTrue(hour["risk_reason"].strip())

        self.assertEqual(evaluated_hourly[0]["risk"]["level"], LOW)
        self.assertFalse(evaluated_hourly[1]["risk_available"])
        self.assertIsNone(evaluated_hourly[1]["risk_level"])
        self.assertEqual(evaluated_hourly[1]["risk"]["status"], UNAVAILABLE)
        self.assertIn("wind speed missing", evaluated_hourly[1]["risk_reason"])
        # Wind 40 mph with load 45,000 lb is raised from High to Severe.
        self.assertEqual(evaluated_hourly[2]["risk"]["level"], SEVERE)
        self.assertTrue(evaluated_hourly[2]["risk"]["load_rule_applied"])
        self.assertIn("40,000 lb", evaluated_hourly[2]["risk_reason"])
        self.assertEqual(evaluated_hourly[3]["risk"]["level"], NO_TRAVEL)
        self.assertEqual(evaluated_hourly[48]["risk"]["level"], LOW)
        # Input is untouched.
        self.assertNotIn("risk", point["hourly"][0])

    def test_heatmap_risk_applies_load_rule_on_every_hour(self):
        hourly = [
            {"offset_hours": offset, **weather(wind=40.0)}
            for offset in range(49)
        ]
        points = [
            {
                "latitude": 47.0,
                "longitude": -122.0,
                "route_ids": ["A"],
                "hourly": hourly,
            }
        ]

        evaluated = apply_heatmap_risk(points, 40_000)
        self.assertTrue(
            all(
                hour["risk"]["level"] == HIGH
                for hour in evaluated[0]["hourly"]
            )
        )
        evaluated = apply_heatmap_risk(points, 40_001)
        self.assertTrue(
            all(
                hour["risk"]["level"] == SEVERE
                for hour in evaluated[0]["hourly"]
            )
        )


class AnalyzePlanIntegrationTests(SimpleTestCase):
    def test_analyze_plan_applies_risk_to_routes_heatmap_and_recommendation(self):
        route_a = make_route("A", 60.0, duration_seconds=3_600.0)
        route_b = make_route("B", 40.0, duration_seconds=2_400.0)
        plan = build_plan_samples(
            [route_a, route_b],
            utc(2026, 12, 19, 13),
            25,
            weather_client=FakeWeatherClient(),
            now=utc(2026, 12, 16, 13),
        )
        original_checkpoint = plan["routes"][0]["checkpoints"][0]
        original_heatmap_hour = plan["heatmap_points"][0]["hourly"][0]

        analyzed = analyze_plan(plan, 20_000)

        self.assertEqual(len(analyzed["routes"]), 2)
        for evaluated_route in analyzed["routes"]:
            self.assertTrue(evaluated_route["complete"])
            self.assertTrue(evaluated_route["metrics"]["complete"])
            self.assertIsNotNone(evaluated_route["metrics"]["average_risk"])
            for cp in evaluated_route["checkpoints"]:
                self.assertEqual(cp["risk"]["level"], HIGH)
                self.assertTrue(cp["risk"]["level"] in RISK_LEVELS)
                self.assertTrue(cp["risk_reason"].strip())

        self.assertEqual(
            len(analyzed["heatmap_points"]), plan["heatmap_point_count"]
        )
        self.assertEqual(
            analyzed["heatmap_point_count"], plan["heatmap_point_count"]
        )
        self.assertGreater(analyzed["heatmap_point_count"], 0)
        for point in analyzed["heatmap_points"]:
            self.assertEqual(len(point["hourly"]), 49)
            self.assertEqual(
                [hour["offset_hours"] for hour in point["hourly"]],
                list(range(49)),
            )
            for hour in point["hourly"]:
                self.assertEqual(hour["risk"]["level"], HIGH)
                self.assertTrue(hour["risk_available"])

        recommendation = analyzed["recommendation"]
        self.assertEqual(recommendation["recommended_route_id"], "B")
        self.assertEqual(analyzed["recommended_route_id"], "B")
        self.assertEqual(analyzed["ranking"], ["B", "A"])
        self.assertEqual(recommendation["ranked_route_ids"], ["B", "A"])
        self.assertTrue(single_sentence(recommendation["reason"]))
        self.assertIn("High miles", recommendation["reason"])

        # Pure analysis did not modify the original sampling output.
        self.assertNotIn("risk", original_checkpoint)
        self.assertNotIn("metrics", plan["routes"][0])
        self.assertNotIn("risk", original_heatmap_hour)
        self.assertNotIn("recommendation", plan)
