from __future__ import annotations

import copy
from typing import Any

import requests
from django.test import SimpleTestCase

from trips.services.ors import (
    DIRECTIONS_PATH,
    GEOCODE_PATH,
    SNAP_PATH,
    OrsAuthError,
    OrsBadRequest,
    OrsClient,
    OrsInputError,
    OrsInvalidResponse,
    OrsNoRoute,
    OrsNotConfigured,
    OrsPlaceNotFound,
    OrsRateLimited,
    OrsTimeout,
    OrsUnavailable,
    weight_tonnes,
)

TEST_KEY = "unit-test-ors-key-do-not-log"
BASE_URL = "https://api.heigit.org"

GEOCODE_PAYLOAD = {
    "type": "FeatureCollection",
    "features": [
        {
            "type": "Feature",
            "geometry": {"type": "Point", "coordinates": [-122.3321, 47.6062]},
            "properties": {
                "gid": "whosonfirst:locality:101730401",
                "label": "Seattle, WA, USA",
                "name": "Seattle",
                "layer": "locality",
                "country": "United States",
                "region": "Washington",
                "locality": "Seattle",
                "confidence": 0.9,
            },
        }
    ],
}

ROUTE_PAYLOAD = {
    "type": "FeatureCollection",
    "bbox": [-122.34, 47.49, -122.29, 47.61],
    "features": [
        {
            "type": "Feature",
            "bbox": [-122.34, 47.49, -122.29, 47.61],
            "geometry": {
                "type": "LineString",
                "coordinates": [[-122.33, 47.6], [-122.29, 47.49]],
            },
            "properties": {
                "summary": {"distance": 1609.344, "duration": 120.0},
                "way_points": [0, 1],
                "segments": [
                    {
                        "distance": 1609.344,
                        "duration": 120.0,
                        "steps": [
                            {
                                "distance": 400.0,
                                "duration": 50.0,
                                "type": 11,
                                "instruction": "Head south on 4th Avenue",
                                "name": "4th Avenue",
                                "way_points": [0, 1],
                            },
                            {
                                "distance": 1209.344,
                                "duration": 70.0,
                                "type": 10,
                                "instruction": "Arrive at your destination",
                                "name": "",
                                "way_points": [1, 1],
                            },
                        ],
                    }
                ],
            },
        }
    ],
}


class FakeResponse:
    def __init__(
        self,
        status_code: int = 200,
        payload: Any = None,
        headers: dict[str, str] | None = None,
        *,
        invalid_json: bool = False,
    ) -> None:
        self.status_code = status_code
        self._payload = payload if payload is not None else {}
        self.headers = headers or {}
        self._invalid_json = invalid_json

    def json(self) -> Any:
        if self._invalid_json:
            raise ValueError("not json")
        return self._payload


class FakeSession:
    def __init__(self, responses: list[Any]) -> None:
        self.responses = list(responses)
        self.calls: list[dict[str, Any]] = []

    def request(self, method: str, url: str, **kwargs: Any) -> FakeResponse:
        self.calls.append({"method": method, "url": url, **kwargs})
        if not self.responses:
            raise AssertionError("FakeSession ran out of responses.")
        response = self.responses.pop(0)
        if isinstance(response, BaseException):
            raise response
        return response


class OrsClientTestCase(SimpleTestCase):
    def make_client(
        self,
        responses: list[Any],
        *,
        api_key: str = TEST_KEY,
        max_attempts: int = 3,
        sleeps: list[float] | None = None,
    ) -> tuple[OrsClient, FakeSession]:
        session = FakeSession(responses)
        sleep_log = sleeps if sleeps is not None else []

        client = OrsClient(
            api_key,
            base_url=BASE_URL,
            timeout=5,
            session=session,
            sleep=sleep_log.append,
            max_attempts=max_attempts,
        )
        return client, session


class WeightTests(OrsClientTestCase):
    def test_adds_truck_weight_before_converting_to_tonnes(self):
        self.assertAlmostEqual(
            weight_tonnes(40_000),
            75_000 / 2204.6226218487757,
            places=12,
        )

    def test_rejects_missing_zero_and_non_finite_loads(self):
        for value in (None, 0, -1, float("nan"), float("inf"), True):
            with self.subTest(value=value):
                with self.assertRaises(OrsInputError):
                    weight_tonnes(value)


class GeocodeTests(OrsClientTestCase):
    def test_geocode_uses_authorization_header_and_normalizes_results(self):
        client, session = self.make_client([FakeResponse(payload=GEOCODE_PAYLOAD)])

        results = client.geocode("Seattle, WA", limit=3)

        self.assertEqual(len(session.calls), 1)
        call = session.calls[0]
        self.assertEqual(call["method"], "GET")
        self.assertEqual(call["url"], f"{BASE_URL}{GEOCODE_PATH}")
        self.assertEqual(call["params"], {"text": "Seattle, WA", "size": 3})
        self.assertEqual(call["headers"]["Authorization"], TEST_KEY)
        self.assertNotIn("api_key", call["params"])
        self.assertNotIn(TEST_KEY, call["url"])

        self.assertEqual(
            results,
            [
                {
                    "id": "whosonfirst:locality:101730401",
                    "label": "Seattle, WA, USA",
                    "name": "Seattle",
                    "lat": 47.6062,
                    "lon": -122.3321,
                    "layer": "locality",
                    "country": "United States",
                    "region": "Washington",
                    "locality": "Seattle",
                    "confidence": 0.9,
                }
            ],
        )

    def test_geocode_rejects_empty_query_without_calling_ors(self):
        client, session = self.make_client([])

        with self.assertRaises(OrsInputError):
            client.geocode("   ")

        self.assertEqual(session.calls, [])

    def test_geocode_returns_clear_error_when_place_is_unknown(self):
        client, _ = self.make_client(
            [FakeResponse(payload={"type": "FeatureCollection", "features": []})]
        )

        with self.assertRaises(OrsPlaceNotFound):
            client.geocode("Nowhere At All")


class DirectionsTests(OrsClientTestCase):
    def test_directions_sends_hgv_weight_restriction_and_parses_steps(self):
        client, session = self.make_client([FakeResponse(payload=ROUTE_PAYLOAD)])

        route = client.directions((47.6, -122.33), (47.49, -122.29), 40_000)

        self.assertEqual(len(session.calls), 1)
        call = session.calls[0]
        self.assertEqual(call["method"], "POST")
        self.assertEqual(call["url"], f"{BASE_URL}{DIRECTIONS_PATH}")
        self.assertEqual(call["headers"]["Authorization"], TEST_KEY)

        body = call["json"]
        self.assertEqual(
            body["coordinates"],
            [[-122.33, 47.6], [-122.29, 47.49]],
        )
        self.assertTrue(body["instructions"])
        self.assertEqual(body["options"]["vehicle_type"], "hgv")
        self.assertAlmostEqual(
            body["options"]["profile_params"]["restrictions"]["weight"],
            75_000 / 2204.6226218487757,
            places=12,
        )
        self.assertNotIn(TEST_KEY, str(body))

        self.assertEqual(route["profile"], "driving-hgv")
        self.assertEqual(route["geometry"]["type"], "LineString")
        self.assertEqual(route["distance_m"], 1609.344)
        self.assertEqual(route["distance_miles"], 1.0)
        self.assertEqual(route["duration_seconds"], 120.0)
        self.assertEqual(route["duration_minutes"], 2.0)
        self.assertEqual(route["weight_tonnes"], 34.019)
        self.assertEqual(route["steps"][0]["duration_seconds"], 50.0)
        self.assertEqual(route["steps"][1]["instruction"], "Arrive at your destination")

    def test_directions_rejects_invalid_coordinates(self):
        client, session = self.make_client([])

        with self.assertRaises(OrsInputError):
            client.directions((91, 0), (0, 0), 40_000)

        self.assertEqual(session.calls, [])

    def test_directions_via_sends_every_waypoint_and_joins_leg_timings(self):
        payload = copy.deepcopy(ROUTE_PAYLOAD)
        feature = payload["features"][0]
        feature["geometry"]["coordinates"] = [
            [-122.33, 47.6],
            [-122.31, 47.55],
            [-122.29, 47.49],
        ]
        feature["properties"]["summary"] = {"distance": 3000.0, "duration": 200.0}
        feature["properties"]["way_points"] = [0, 1, 2]
        feature["properties"]["segments"] = [
            {
                "distance": 1500.0,
                "duration": 100.0,
                "steps": [
                    {
                        "distance": 1500.0,
                        "duration": 100.0,
                        "type": 11,
                        "instruction": "Head south on 4th Avenue",
                        "name": "4th Avenue",
                        "way_points": [0, 1],
                    }
                ],
            },
            {
                "distance": 1500.0,
                "duration": 100.0,
                "steps": [
                    {
                        "distance": 1000.0,
                        "duration": 60.0,
                        "type": 11,
                        "instruction": "Continue on 5th Avenue",
                        "name": "5th Avenue",
                        "way_points": [1, 2],
                    },
                    {
                        "distance": 500.0,
                        "duration": 40.0,
                        "type": 10,
                        "instruction": "Arrive at your destination",
                        "name": "",
                        "way_points": [2, 2],
                    },
                ],
            },
        ]

        client, session = self.make_client([FakeResponse(payload=payload)])

        route = client.directions_via(
            [(47.6, -122.33), (47.55, -122.31), (47.49, -122.29)],
            40_000,
        )

        body = session.calls[0]["json"]
        self.assertEqual(
            body["coordinates"],
            [[-122.33, 47.6], [-122.31, 47.55], [-122.29, 47.49]],
        )
        self.assertEqual(len(route["legs"]), 2)
        self.assertEqual(route["legs"][0]["index"], 0)
        self.assertEqual(route["legs"][0]["start_elapsed_seconds"], 0.0)
        self.assertEqual(route["legs"][1]["start_elapsed_seconds"], 100.0)
        self.assertEqual(route["legs"][1]["start_elapsed_distance_m"], 1500.0)
        self.assertEqual(route["legs"][1]["steps"][0]["elapsed_seconds"], 100.0)
        self.assertEqual(route["legs"][1]["steps"][1]["elapsed_seconds"], 160.0)
        self.assertEqual(
            route["legs"][1]["steps"][1]["elapsed_distance_m"], 2500.0
        )
        self.assertEqual(
            [step["instruction"] for step in route["steps"]],
            [
                "Head south on 4th Avenue",
                "Continue on 5th Avenue",
                "Arrive at your destination",
            ],
        )
        self.assertEqual(
            [step["leg_index"] for step in route["steps"]],
            [0, 1, 1],
        )

    def test_directions_via_rejects_consecutive_duplicate_waypoints(self):
        client, session = self.make_client([])

        with self.assertRaises(OrsInputError):
            client.directions_via(
                [(47.6, -122.33), (47.6, -122.33), (47.49, -122.29)],
                40_000,
            )

        self.assertEqual(session.calls, [])

    def test_directions_rejects_identical_endpoints(self):
        client, session = self.make_client([])

        with self.assertRaises(OrsInputError):
            client.directions((47.6, -122.33), (47.6, -122.33), 40_000)

        self.assertEqual(session.calls, [])


class SnapTests(OrsClientTestCase):
    def test_snap_sends_locations_and_parses_roads(self):
        payload = {
            "locations": [
                {
                    "location": [-122.33, 47.6],
                    "name": "4th Avenue",
                    "snapped_distance": 12.5,
                },
                None,
            ]
        }
        client, session = self.make_client([FakeResponse(payload=payload)])

        results = client.snap([(47.6, -122.33), (47.7, -122.4)], radius_m=20_000)

        self.assertEqual(len(session.calls), 1)
        call = session.calls[0]
        self.assertEqual(call["method"], "POST")
        self.assertEqual(call["url"], f"{BASE_URL}{SNAP_PATH}")
        self.assertEqual(call["headers"]["Authorization"], TEST_KEY)
        self.assertEqual(
            call["json"]["locations"],
            [[-122.33, 47.6], [-122.4, 47.7]],
        )
        self.assertEqual(call["json"]["radius"], 20_000.0)
        self.assertEqual(results[0]["lat"], 47.6)
        self.assertEqual(results[0]["lon"], -122.33)
        self.assertEqual(results[0]["name"], "4th Avenue")
        self.assertEqual(results[0]["snapped_distance_m"], 12.5)
        self.assertIsNone(results[1])

    def test_snap_rejects_empty_locations_without_calling_ors(self):
        client, session = self.make_client([])

        with self.assertRaises(OrsInputError):
            client.snap([])

        self.assertEqual(session.calls, [])

    def test_snap_rejects_invalid_radius_without_calling_ors(self):
        client, session = self.make_client([])

        with self.assertRaises(OrsInputError):
            client.snap([(47.6, -122.33)], radius_m=0)

        self.assertEqual(session.calls, [])

    def test_snap_reports_malformed_response(self):
        client, session = self.make_client(
            [FakeResponse(payload={"locations": [{"location": [1]}]})]
        )

        with self.assertRaises(OrsInvalidResponse):
            client.snap([(47.6, -122.33)])

        self.assertEqual(len(session.calls), 1)


class ErrorHandlingTests(OrsClientTestCase):
    def test_missing_api_key_never_calls_ors(self):
        client, session = self.make_client([], api_key="")

        with self.assertRaises(OrsNotConfigured):
            client.geocode("Seattle")

        self.assertEqual(session.calls, [])

    def test_bad_api_key_is_reported_without_echoing_the_key(self):
        client, session = self.make_client(
            [FakeResponse(403, {"error": {"message": "Access denied"}})]
        )

        with self.assertRaises(OrsAuthError) as context:
            client.geocode("Seattle")

        self.assertNotIn(TEST_KEY, str(context.exception))
        self.assertEqual(len(session.calls), 1)

    def test_rate_limit_retries_and_then_succeeds(self):
        sleeps: list[float] = []
        client, session = self.make_client(
            [
                FakeResponse(429, headers={"Retry-After": "1"}),
                FakeResponse(payload=GEOCODE_PAYLOAD),
            ],
            sleeps=sleeps,
        )

        results = client.geocode("Seattle")

        self.assertEqual(len(results), 1)
        self.assertEqual(len(session.calls), 2)
        self.assertEqual(sleeps, [1.0])

    def test_rate_limit_exhaustion_preserves_retry_after(self):
        sleeps: list[float] = []
        client, session = self.make_client(
            [
                FakeResponse(429, headers={"Retry-After": "3"}),
                FakeResponse(429, headers={"Retry-After": "3"}),
                FakeResponse(429, headers={"Retry-After": "3"}),
            ],
            sleeps=sleeps,
        )

        with self.assertRaises(OrsRateLimited) as context:
            client.geocode("Seattle")

        self.assertEqual(context.exception.retry_after, 3)
        self.assertEqual(len(session.calls), 3)
        self.assertEqual(sleeps, [3.0, 3.0])

    def test_timeouts_are_retried_then_reported(self):
        sleeps: list[float] = []
        client, session = self.make_client(
            [
                requests.Timeout("first"),
                requests.Timeout("second"),
                requests.Timeout("third"),
            ],
            sleeps=sleeps,
        )

        with self.assertRaises(OrsTimeout):
            client.geocode("Seattle")

        self.assertEqual(len(session.calls), 3)
        self.assertEqual(sleeps, [0.5, 1.0])

    def test_no_route_is_not_retried(self):
        client, session = self.make_client([FakeResponse(404, {"error": {}})])

        with self.assertRaises(OrsNoRoute):
            client.directions((47.6, -122.33), (47.49, -122.29), 40_000)

        self.assertEqual(len(session.calls), 1)

    def test_bad_request_includes_safe_upstream_message(self):
        client, _ = self.make_client(
            [
                FakeResponse(
                    400,
                    {"error": {"message": "Could not find point 0"}},
                )
            ]
        )

        with self.assertRaises(OrsBadRequest) as context:
            client.directions((47.6, -122.33), (47.49, -122.29), 40_000)

        self.assertIn("Could not find point 0", str(context.exception))

    def test_server_errors_are_retried_then_reported_as_unavailable(self):
        client, session = self.make_client(
            [
                FakeResponse(500),
                FakeResponse(503),
                FakeResponse(504),
            ]
        )

        with self.assertRaises(OrsUnavailable):
            client.geocode("Seattle")

        self.assertEqual(len(session.calls), 3)

    def test_invalid_json_is_reported_as_bad_upstream_response(self):
        client, _ = self.make_client([FakeResponse(invalid_json=True)])

        with self.assertRaises(OrsInvalidResponse):
            client.geocode("Seattle")
