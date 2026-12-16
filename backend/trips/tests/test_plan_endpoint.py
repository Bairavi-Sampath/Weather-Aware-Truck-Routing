from __future__ import annotations

import copy
import gzip
import json
from datetime import datetime, timedelta, timezone

from django.test import Client, SimpleTestCase
from unittest.mock import patch

from trips.services import plan_sampling as plan_sampling_module
from trips.services.ors import (
    OrsInvalidResponse,
    OrsNoRoute,
    OrsPlaceNotFound,
    OrsRateLimited,
    OrsTimeout,
    OrsUnavailable,
)
from trips.services.plan import simplify_route_coordinates
from trips.services.weather import WeatherInputError, WeatherTimeout
from trips.tests.test_plan_sampling import FakeWeatherClient, make_route

PLAN_URL = "/api/trips/plan/"
SEATTLE = (47.6062, -122.3321)
PORTLAND = (45.5231, -122.6765)
SEATTLE_RESULT = {
    "lat": SEATTLE[0],
    "lon": SEATTLE[1],
    "label": "Seattle, WA, USA",
}
PORTLAND_RESULT = {
    "lat": PORTLAND[0],
    "lon": PORTLAND[1],
    "label": "Portland, OR, USA",
}


def dense_route(
    route_id: str,
    miles: float,
    duration_seconds: float,
    *,
    label: str,
    point_count: int = 10,
) -> dict:
    route = make_route(
        route_id,
        miles,
        duration_seconds,
        label=label,
        origin=SEATTLE,
    )
    start, end = route["geometry"]["coordinates"]
    route["geometry"]["coordinates"] = [
        [
            start[0] + (end[0] - start[0]) * index / (point_count - 1),
            start[1] + (end[1] - start[1]) * index / (point_count - 1),
        ]
        for index in range(point_count)
    ]
    return route


def route_result(routes: list[dict], warnings: list[str] | None = None) -> dict:
    return {
        "routes": routes,
        "warnings": warnings if warnings is not None else [],
        "ors_calls_used": 6,
        "max_ors_calls": 14,
        "cache_hit": False,
        "generated_at": datetime.now(timezone.utc).isoformat(),
        "elapsed_ms": 12.3,
        "attempts": [],
    }


class FakeOrsClient:
    def __init__(self, geocode_results=None, geocode_errors=None):
        self.geocode_results = geocode_results or {
            "Seattle, WA": SEATTLE_RESULT,
            "Portland, OR": PORTLAND_RESULT,
        }
        self.geocode_errors = geocode_errors or {}
        self.geocode_calls = []

    def geocode(self, query, *, limit=5):
        self.geocode_calls.append((query, limit))
        if query in self.geocode_errors:
            raise self.geocode_errors[query]
        result = self.geocode_results.get(query)
        if result is None:
            raise OrsPlaceNotFound()
        return [copy.deepcopy(result)]


def real_sampling_with_fake_weather(
    *,
    missing_predicate=None,
    captured: dict | None = None,
):
    real_build = plan_sampling_module.build_plan_samples

    def fake_build(routes, departure, interval_miles, *, weather_client=None, now=None):
        if captured is not None:
            captured["routes_before_sampling"] = copy.deepcopy(routes)
            captured["departure"] = departure
            captured["interval_miles"] = interval_miles
        return real_build(
            routes,
            departure,
            interval_miles,
            weather_client=FakeWeatherClient(missing_predicate=missing_predicate),
            now=now,
        )

    return fake_build


def future_departure(days: int = 3) -> datetime:
    return (datetime.now(timezone.utc) + timedelta(days=days)).replace(
        microsecond=0
    )


def iso_utc(value: datetime) -> str:
    return value.astimezone(timezone.utc).isoformat().replace("+00:00", "Z")


class PlanEndpointSuccessTests(SimpleTestCase):
    def setUp(self):
        self.csrf_client = Client(enforce_csrf_checks=True)
        self.departure = future_departure(3)
        self.payload = {
            "origin": "Seattle, WA",
            "destination": "Portland, OR",
            "departure": iso_utc(self.departure),
            "load_lbs": 20_000,
            "interval_miles": 25,
        }

    def post_plan(self, payload=None):
        return self.csrf_client.post(
            PLAN_URL,
            data=json.dumps(payload if payload is not None else self.payload),
            content_type="application/json",
        )

    @patch("trips.services.plan.build_plan_samples")
    @patch("trips.services.plan.generate_routes")
    @patch("trips.views.get_ors_client")
    def test_plan_returns_complete_response_with_simplified_geometry(
        self, get_ors_client, generate, build_samples
    ):
        fake_client = FakeOrsClient()
        get_ors_client.return_value = fake_client
        routes = [
            dense_route("A", 60.0, 3_600.0, label="Direct"),
            dense_route("B", 40.0, 2_400.0, label="Left alternative"),
        ]
        generation = route_result(
            routes,
            warnings=["Only 2 valid routes could be generated."],
        )
        generate.return_value = generation
        captured: dict = {}
        build_samples.side_effect = real_sampling_with_fake_weather(
            captured=captured
        )

        response = self.post_plan()

        self.assertEqual(response.status_code, 200)
        body = response.json()
        self.assertEqual(body["origin"]["label"], "Seattle, WA, USA")
        self.assertAlmostEqual(body["origin"]["lat"], SEATTLE[0])
        self.assertAlmostEqual(body["origin"]["lon"], SEATTLE[1])
        self.assertEqual(body["destination"]["label"], "Portland, OR, USA")
        self.assertAlmostEqual(body["destination"]["lat"], PORTLAND[0])
        self.assertAlmostEqual(body["destination"]["lon"], PORTLAND[1])
        self.assertEqual(
            datetime.fromisoformat(body["departure_utc"]),
            self.departure,
        )
        self.assertEqual(body["load_lbs"], 20_000)
        self.assertEqual(body["checkpoint_interval_miles"], 25)
        self.assertEqual(body["forecast_window"]["hours"] > 0, True)
        self.assertEqual(body["warnings"], ["Only 2 valid routes could be generated."])
        self.assertFalse(body["route_cache_hit"])
        self.assertEqual(body["ors_calls_used"], 6)
        self.assertGreaterEqual(body["elapsed_ms"], 0)
        self.assertEqual(
            set(body["timings_ms"]),
            {
                "geocoding",
                "routing",
                "sampling_weather",
                "risk_recommendation",
                "geometry_simplification",
                "total",
            },
        )
        self.assertIsInstance(body["generated_at"], str)
        self.assertGreater(body["response_size_bytes"], 0)
        self.assertEqual(
            body["response_size_bytes"], len(response.content)
        )

        # Both string places were geocoded with limit 1, and routing received
        # the resolved coordinates plus the original provided load.
        self.assertEqual(
            fake_client.geocode_calls,
            [("Seattle, WA", 1), ("Portland, OR", 1)],
        )
        generate.assert_called_once_with(
            SEATTLE, PORTLAND, 20_000, client=fake_client
        )

        # Calculations saw the unsimplified 10-point geometries.
        self.assertEqual(
            [
                len(route["geometry"]["coordinates"])
                for route in captured["routes_before_sampling"]
            ],
            [10, 10],
        )

        self.assertEqual(len(body["routes"]), 2)
        self.assertEqual([route["route_id"] for route in body["routes"]], ["A", "B"])
        self.assertEqual(
            [route["id"] for route in body["routes"]], ["A", "B"]
        )
        for route_response in body["routes"]:
            self.assertTrue(route_response["complete"])
            self.assertTrue(route_response["metrics"]["complete"])
            self.assertEqual(route_response["checkpoint_count"], len(route_response["checkpoints"]))
            self.assertEqual(route_response["geometry"]["type"], "LineString")
            # Collinear intermediate points were dropped for the response only.
            self.assertEqual(route_response["geometry_point_count"], 2)
            self.assertEqual(route_response["original_geometry_point_count"], 10)
            self.assertEqual(len(route_response["geometry"]["coordinates"]), 2)
            first_lat, first_lon = route_response["geometry"]["coordinates"][0]
            self.assertAlmostEqual(first_lat, SEATTLE[0], places=5)
            self.assertAlmostEqual(first_lon, SEATTLE[1], places=5)
            for checkpoint in route_response["checkpoints"]:
                self.assertEqual(checkpoint["risk_level"], "High")
                self.assertTrue(checkpoint["risk_available"])
                self.assertTrue(checkpoint["risk_reason"])
                self.assertEqual(
                    set(checkpoint["weather"]),
                    {"wind_speed_mph", "rain_inches", "snowfall_inches"},
                )

        self.assertEqual(body["geometry_simplification"]["original_points"], 20)
        self.assertEqual(body["geometry_simplification"]["response_points"], 4)
        self.assertEqual(
            body["routes"][0]["checkpoint_count"], 4  # 0, 25, 50, 60
        )
        self.assertEqual(
            body["routes"][1]["checkpoint_count"], 3  # 0, 25, 40
        )
        self.assertEqual(body["ranking"], ["B", "A"])
        self.assertEqual(body["recommended_route_id"], "B")
        self.assertEqual(
            body["recommendation"]["recommended_route_id"], "B"
        )
        self.assertTrue(body["recommendation"]["reason"].endswith("."))

        self.assertGreater(body["heatmap_point_count"], 0)
        self.assertEqual(
            len(body["heatmap_points"]), body["heatmap_point_count"]
        )
        for point in body["heatmap_points"]:
            self.assertTrue(point["route_ids"])
            self.assertEqual(len(point["hourly"]), 49)
            self.assertEqual(
                [hour["offset_hours"] for hour in point["hourly"]],
                list(range(49)),
            )
            for hour in point["hourly"]:
                self.assertEqual(hour["risk_level"], "High")
                self.assertTrue(hour["available"])
                self.assertTrue(hour["risk_reason"])
                self.assertIn("T", hour["time_utc"])

        # The original route result/geometry was never mutated by response
        # simplification or risk enrichment.
        self.assertEqual(
            [
                len(route["geometry"]["coordinates"])
                for route in generation["routes"]
            ],
            [10, 10],
        )
        self.assertNotIn("risk", generation["routes"][0])
        self.assertNotIn("metrics", generation["routes"][0])

    @patch("trips.services.plan.build_plan_samples")
    @patch("trips.services.plan.generate_routes")
    @patch("trips.views.get_ors_client")
    def test_plan_response_is_gzip_compressed_when_accepted(
        self, get_ors_client, generate, build_samples
    ):
        get_ors_client.return_value = FakeOrsClient()
        generate.return_value = route_result(
            [dense_route("A", 60.0, 3_600.0, label="Direct")]
        )
        build_samples.side_effect = real_sampling_with_fake_weather()

        response = self.csrf_client.post(
            PLAN_URL,
            data=json.dumps(self.payload),
            content_type="application/json",
            HTTP_ACCEPT_ENCODING="gzip",
        )

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response["Content-Encoding"], "gzip")
        self.assertIn("Accept-Encoding", response["Vary"])
        uncompressed = gzip.decompress(response.content)
        self.assertLess(len(response.content), len(uncompressed))
        body = json.loads(uncompressed)
        self.assertEqual(body["response_size_bytes"], len(uncompressed))

    @patch("trips.services.plan.build_plan_samples")
    @patch("trips.services.plan.generate_routes")
    @patch("trips.views.get_ors_client")
    def test_plan_accepts_coordinate_objects_and_interval_alias(
        self, get_ors_client, generate, build_samples
    ):
        fake_client = FakeOrsClient()
        get_ors_client.return_value = fake_client
        generate.return_value = route_result(
            [dense_route("A", 60.0, 3_600.0, label="Direct")]
        )
        build_samples.side_effect = real_sampling_with_fake_weather()
        payload = {
            "origin": {
                "lat": SEATTLE[0],
                "lon": SEATTLE[1],
                "label": "Seattle coordinates",
            },
            "destination": {
                "lat": PORTLAND[0],
                "lon": PORTLAND[1],
                "label": "Portland coordinates",
            },
            "departure": iso_utc(self.departure),
            "load_lbs": 20_000,
            "interval": 50,
        }

        response = self.post_plan(payload)

        self.assertEqual(response.status_code, 200)
        body = response.json()
        self.assertEqual(body["origin"]["label"], "Seattle coordinates")
        self.assertEqual(body["destination"]["label"], "Portland coordinates")
        self.assertEqual(body["checkpoint_interval_miles"], 50)
        self.assertEqual(fake_client.geocode_calls, [])
        self.assertEqual(body["routes"][0]["checkpoint_count"], 3)  # 0, 50, 60

    @patch("trips.services.plan.build_plan_samples")
    @patch("trips.services.plan.generate_routes")
    @patch("trips.views.get_ors_client")
    def test_plan_warns_and_recommends_delay_when_all_routes_incomplete(
        self, get_ors_client, generate, build_samples
    ):
        get_ors_client.return_value = FakeOrsClient()
        generate.return_value = route_result(
            [dense_route("A", 60.0, 3_600.0, label="Direct")],
            warnings=["Only 1 valid route could be generated."],
        )
        build_samples.side_effect = real_sampling_with_fake_weather(
            missing_predicate=lambda _point, _time: True
        )

        response = self.post_plan()

        self.assertEqual(response.status_code, 200)
        body = response.json()
        self.assertIsNone(body["recommended_route_id"])
        self.assertEqual(
            body["recommendation"]["action"], "no_complete_route"
        )
        self.assertEqual(body["ranking"], [])
        self.assertFalse(body["routes"][0]["complete"])
        self.assertIsNone(body["routes"][0]["metrics"]["average_risk"])
        self.assertIsNone(body["routes"][0]["checkpoints"][0]["risk_level"])
        self.assertFalse(body["routes"][0]["checkpoints"][0]["risk_available"])
        self.assertEqual(len(body["warnings"]), 2)
        self.assertIn("Incomplete routes cannot be recommended", body["warnings"][1])
        first_hour = body["heatmap_points"][0]["hourly"][0]
        self.assertIsNone(first_hour["risk_level"])
        self.assertFalse(first_hour["available"])
        self.assertEqual(len(body["heatmap_points"][0]["hourly"]), 49)


class PlanEndpointValidationTests(SimpleTestCase):
    def setUp(self):
        self.csrf_client = Client(enforce_csrf_checks=True)
        self.departure = future_departure(3)
        self.payload = {
            "origin": "Seattle, WA",
            "destination": "Portland, OR",
            "departure": iso_utc(self.departure),
            "load_lbs": 20_000,
            "interval_miles": 25,
        }

    def post_body(self, body):
        return self.csrf_client.post(
            PLAN_URL, data=body, content_type="application/json"
        )

    def post_plan(self, payload=None):
        return self.post_body(
            json.dumps(payload if payload is not None else self.payload)
        )

    @patch("trips.views.get_ors_client")
    def test_rejects_invalid_json(self, get_ors_client):
        response = self.post_body("{not json")

        self.assertEqual(response.status_code, 400)
        self.assertEqual(response.json()["error"]["code"], "invalid_json")
        get_ors_client.assert_not_called()

    @patch("trips.views.get_ors_client")
    def test_rejects_non_object_json(self, get_ors_client):
        response = self.post_body(json.dumps(["Seattle", "Portland"]))

        self.assertEqual(response.status_code, 400)
        self.assertEqual(response.json()["error"]["code"], "invalid_request")
        self.assertIn("JSON object", response.json()["error"]["message"])
        get_ors_client.assert_not_called()

    @patch("trips.views.get_ors_client")
    def test_rejects_get(self, get_ors_client):
        response = self.csrf_client.get(PLAN_URL)

        self.assertEqual(response.status_code, 405)
        get_ors_client.assert_not_called()

    def assert_invalid_payload(self, payload, message_parts):
        with patch("trips.views.get_ors_client") as get_ors_client:
            response = self.post_plan(payload)
        self.assertEqual(response.status_code, 400)
        error = response.json()["error"]
        self.assertEqual(error["code"], "invalid_request")
        for part in message_parts:
            self.assertIn(part, error["message"])
        get_ors_client.assert_not_called()

    def test_rejects_missing_or_invalid_inputs_before_calling_ors(self):
        now = datetime.now(timezone.utc)
        cases = [
            ({**self.payload, "origin": None}, ["origin is required"]),
            ({**self.payload, "origin": "   "}, ["origin is required"]),
            ({**self.payload, "origin": 123}, ["origin must be a place name"]),
            (
                {**self.payload, "origin": "x" * 201},
                ["origin", "200 characters or fewer"],
            ),
            (
                {**self.payload, "origin": {"lat": 95, "lon": 0}},
                ["origin.lat", "between -90 and 90"],
            ),
            (
                {**self.payload, "destination": {"lat": 45}},
                ["destination.lon", "required"],
            ),
            (
                {**self.payload, "origin": {"lat": 47, "lon": -122, "label": 3}},
                ["origin.label", "string"],
            ),
            (
                {**self.payload, "destination": None},
                ["destination is required"],
            ),
            (
                {**self.payload, "destination": "  seattle, wa  "},
                ["Origin and destination must be different"],
            ),
            (
                {
                    **self.payload,
                    "origin": {"lat": SEATTLE[0], "lon": SEATTLE[1]},
                    "destination": {"lat": SEATTLE[0], "lon": SEATTLE[1]},
                },
                ["Origin and destination must be different"],
            ),
            ({**self.payload, "departure": None}, ["departure is required"]),
            ({**self.payload, "departure": "tomorrow"}, ["valid ISO 8601"]),
            (
                {
                    **self.payload,
                    "departure": self.departure.replace(tzinfo=None).isoformat(),
                },
                ["timezone offset"],
            ),
            (
                {**self.payload, "departure": "2020-01-01T00:00:00Z"},
                ["past"],
            ),
            (
                {
                    **self.payload,
                    "departure": (now + timedelta(days=20))
                    .replace(microsecond=0)
                    .isoformat(),
                },
                ["16 days", "384"],
            ),
            ({**self.payload, "load_lbs": None}, ["load_lbs is required"]),
            ({**self.payload, "load_lbs": 0}, ["greater than zero"]),
            ({**self.payload, "load_lbs": -10}, ["greater than zero"]),
            ({**self.payload, "load_lbs": "heavy"}, ["load_lbs", "number"]),
            ({**self.payload, "load_lbs": True}, ["load_lbs", "number"]),
            (
                {key: value for key, value in self.payload.items() if key != "interval_miles"},
                ["interval_miles must be 10, 25, or 50"],
            ),
            ({**self.payload, "interval_miles": 15}, ["10, 25, or 50"]),
            ({**self.payload, "interval_miles": "30"}, ["10, 25, or 50"]),
            ({**self.payload, "interval_miles": True}, ["10, 25, or 50"]),
        ]
        for index, (payload, message_parts) in enumerate(cases):
            with self.subTest(index=index, payload=payload):
                self.assert_invalid_payload(payload, message_parts)

    @patch("trips.services.plan.generate_routes")
    @patch("trips.views.get_ors_client")
    def test_reports_geocoding_place_not_found(self, get_ors_client, generate):
        get_ors_client.return_value = FakeOrsClient(
            geocode_errors={"Seattle, WA": OrsPlaceNotFound()}
        )

        response = self.post_plan()

        self.assertEqual(response.status_code, 404)
        error = response.json()["error"]
        self.assertEqual(error["code"], "place_not_found")
        self.assertIn("origin", error["message"])
        generate.assert_not_called()

    @patch("trips.services.plan.generate_routes")
    @patch("trips.views.get_ors_client")
    def test_reports_geocoding_rate_limit_with_retry_after(
        self, get_ors_client, generate
    ):
        get_ors_client.return_value = FakeOrsClient(
            geocode_errors={"Portland, OR": OrsRateLimited(retry_after=7)}
        )

        response = self.post_plan()

        self.assertEqual(response.status_code, 429)
        self.assertEqual(response["Retry-After"], "7")
        self.assertEqual(
            response.json()["error"]["code"], "ors_rate_limited"
        )
        generate.assert_not_called()

    @patch("trips.services.plan.generate_routes")
    @patch("trips.views.get_ors_client")
    def test_reports_geocoding_timeout(self, get_ors_client, generate):
        get_ors_client.return_value = FakeOrsClient(
            geocode_errors={"Seattle, WA": OrsTimeout()}
        )

        response = self.post_plan()

        self.assertEqual(response.status_code, 504)
        self.assertEqual(response.json()["error"]["code"], "ors_timeout")
        generate.assert_not_called()

    @patch("trips.services.plan.build_plan_samples")
    @patch("trips.services.plan.generate_routes")
    @patch("trips.views.get_ors_client")
    def test_reports_route_generation_errors(
        self, get_ors_client, generate, build_samples
    ):
        get_ors_client.return_value = FakeOrsClient()
        for error, status, code in (
            (OrsNoRoute(), 422, "no_route"),
            (OrsUnavailable(), 502, "ors_unavailable"),
        ):
            with self.subTest(error=code):
                generate.side_effect = error
                response = self.post_plan()
                self.assertEqual(response.status_code, status)
                self.assertEqual(response.json()["error"]["code"], code)
        build_samples.assert_not_called()

    @patch("trips.services.plan.build_plan_samples")
    @patch("trips.services.plan.generate_routes")
    @patch("trips.views.get_ors_client")
    def test_reports_weather_and_sampling_errors(
        self, get_ors_client, generate, build_samples
    ):
        get_ors_client.return_value = FakeOrsClient()
        generate.return_value = route_result(
            [dense_route("A", 60.0, 3_600.0, label="Direct")]
        )
        cases = [
            (WeatherTimeout(), 504, "weather_timeout"),
            (
                WeatherInputError("Departure is too far in the future for the forecast."),
                400,
                "invalid_request",
            ),
        ]
        for error, status, code in cases:
            with self.subTest(error=code):
                build_samples.side_effect = error
                response = self.post_plan()
                self.assertEqual(response.status_code, status)
                self.assertEqual(response.json()["error"]["code"], code)
                self.assertIn("error", response.json())


class GeometrySimplificationTests(SimpleTestCase):
    def test_removes_collinear_points_and_preserves_endpoints(self):
        coordinates = [
            [-122.3, 47.0],
            [-122.3, 47.1],
            [-122.3, 47.2],
            [-122.3, 47.3],
        ]

        simplified = simplify_route_coordinates(coordinates, tolerance_m=25.0)

        self.assertEqual(simplified, [[-122.3, 47.0], [-122.3, 47.3]])

    def test_keeps_points_outside_tolerance_and_respects_zero_tolerance(self):
        coordinates = [
            [-122.3, 47.0],
            [-122.295, 47.05],
            [-122.3, 47.1],
        ]

        simplified = simplify_route_coordinates(coordinates, tolerance_m=25.0)
        self.assertEqual(simplified, coordinates)
        self.assertEqual(
            simplify_route_coordinates(coordinates, tolerance_m=0.0),
            coordinates,
        )
        loose = simplify_route_coordinates(coordinates, tolerance_m=1_000.0)
        self.assertEqual(loose, [coordinates[0], coordinates[2]])

    def test_invalid_coordinates_rejected(self):
        with self.assertRaises(OrsInvalidResponse):
            simplify_route_coordinates([[0, 0], [1]], tolerance_m=25.0)
