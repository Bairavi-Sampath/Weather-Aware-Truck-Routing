import json
from unittest.mock import Mock, patch

from django.test import Client, SimpleTestCase

from trips.services.ors import (
    OrsAuthError,
    OrsInputError,
    OrsNoRoute,
    OrsNotConfigured,
    OrsPlaceNotFound,
    OrsRateLimited,
    OrsUnavailable,
)

DIRECTIONS_PAYLOAD = {
    "origin": {"lat": 47.6, "lon": -122.33},
    "destination": {"lat": 47.49, "lon": -122.29},
    "load_lbs": 40_000,
}


class GeocodeViewTests(SimpleTestCase):
    @patch("trips.views.get_ors_client")
    def test_geocode_returns_results(self, get_ors_client):
        fake_client = Mock()
        fake_client.geocode.return_value = [{"label": "Seattle, WA, USA"}]
        get_ors_client.return_value = fake_client

        response = self.client.get("/api/geocode?q=Seattle&limit=3")

        self.assertEqual(response.status_code, 200)
        self.assertEqual(
            response.json(),
            {"query": "Seattle", "results": [{"label": "Seattle, WA, USA"}]},
        )
        fake_client.geocode.assert_called_once_with("Seattle", limit=3)

    @patch("trips.views.get_ors_client")
    def test_geocode_requires_query(self, get_ors_client):
        response = self.client.get("/api/geocode")

        self.assertEqual(response.status_code, 400)
        self.assertEqual(response.json()["error"]["code"], "invalid_request")
        get_ors_client.assert_not_called()

    @patch("trips.views.get_ors_client")
    def test_geocode_rejects_invalid_limit(self, get_ors_client):
        response = self.client.get("/api/geocode?q=Seattle&limit=99")

        self.assertEqual(response.status_code, 400)
        get_ors_client.assert_not_called()

    @patch("trips.views.get_ors_client")
    def test_geocode_reports_unknown_place(self, get_ors_client):
        fake_client = Mock()
        fake_client.geocode.side_effect = OrsPlaceNotFound()
        get_ors_client.return_value = fake_client

        response = self.client.get("/api/geocode?q=Nowhere")

        self.assertEqual(response.status_code, 404)
        self.assertEqual(response.json()["error"]["code"], "place_not_found")


class DirectionsViewTests(SimpleTestCase):
    def setUp(self):
        self.csrf_client = Client(enforce_csrf_checks=True)

    def post_directions(self, payload=None):
        return self.csrf_client.post(
            "/api/directions/",
            data=json.dumps(payload if payload is not None else DIRECTIONS_PAYLOAD),
            content_type="application/json",
        )

    @patch("trips.views.get_ors_client")
    def test_directions_returns_route_without_csrf_token(self, get_ors_client):
        fake_client = Mock()
        fake_client.directions.return_value = {
            "distance_m": 1609.344,
            "steps": [{"instruction": "Head south"}],
        }
        get_ors_client.return_value = fake_client

        response = self.post_directions()

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["route"]["distance_m"], 1609.344)
        fake_client.directions.assert_called_once_with(
            (47.6, -122.33),
            (47.49, -122.29),
            40_000,
        )

    @patch("trips.views.get_ors_client")
    def test_directions_rejects_invalid_json(self, get_ors_client):
        response = self.csrf_client.post(
            "/api/directions/",
            data="{not json",
            content_type="application/json",
        )

        self.assertEqual(response.status_code, 400)
        self.assertEqual(response.json()["error"]["code"], "invalid_json")
        get_ors_client.assert_not_called()

    @patch("trips.views.get_ors_client")
    def test_directions_rejects_invalid_coordinate(self, get_ors_client):
        payload = {
            **DIRECTIONS_PAYLOAD,
            "origin": {"lat": 95, "lon": -122.33},
        }

        response = self.post_directions(payload)

        self.assertEqual(response.status_code, 400)
        self.assertEqual(response.json()["error"]["code"], "invalid_request")
        get_ors_client.assert_not_called()

    @patch("trips.views.get_ors_client")
    def test_directions_reports_missing_key(self, get_ors_client):
        fake_client = Mock()
        fake_client.directions.side_effect = OrsNotConfigured()
        get_ors_client.return_value = fake_client

        response = self.post_directions()

        self.assertEqual(response.status_code, 503)
        self.assertEqual(response.json()["error"]["code"], "ors_not_configured")

    @patch("trips.views.get_ors_client")
    def test_directions_reports_bad_key_without_leaking_it(self, get_ors_client):
        fake_client = Mock()
        fake_client.directions.side_effect = OrsAuthError()
        get_ors_client.return_value = fake_client

        response = self.post_directions()

        self.assertEqual(response.status_code, 502)
        self.assertEqual(response.json()["error"]["code"], "ors_auth_failed")
        self.assertNotIn("api key value", response.content.decode().lower())

    @patch("trips.views.get_ors_client")
    def test_directions_reports_rate_limit_with_retry_after(self, get_ors_client):
        fake_client = Mock()
        fake_client.directions.side_effect = OrsRateLimited(retry_after=7)
        get_ors_client.return_value = fake_client

        response = self.post_directions()

        self.assertEqual(response.status_code, 429)
        self.assertEqual(response["Retry-After"], "7")
        self.assertEqual(response.json()["error"]["code"], "ors_rate_limited")

    @patch("trips.views.get_ors_client")
    def test_directions_reports_no_route(self, get_ors_client):
        fake_client = Mock()
        fake_client.directions.side_effect = OrsNoRoute()
        get_ors_client.return_value = fake_client

        response = self.post_directions()

        self.assertEqual(response.status_code, 422)
        self.assertEqual(response.json()["error"]["code"], "no_route")

    @patch("trips.views.get_ors_client")
    def test_directions_reports_upstream_failure(self, get_ors_client):
        fake_client = Mock()
        fake_client.directions.side_effect = OrsUnavailable()
        get_ors_client.return_value = fake_client

        response = self.post_directions()

        self.assertEqual(response.status_code, 502)
        self.assertEqual(response.json()["error"]["code"], "ors_unavailable")

    @patch("trips.views.get_ors_client")
    def test_directions_reports_invalid_load(self, get_ors_client):
        fake_client = Mock()
        fake_client.directions.side_effect = OrsInputError(
            "load_lbs must be greater than zero."
        )
        get_ors_client.return_value = fake_client

        payload = {**DIRECTIONS_PAYLOAD, "load_lbs": 0}
        response = self.post_directions(payload)

        self.assertEqual(response.status_code, 400)
        self.assertIn("greater than zero", response.json()["error"]["message"])

    def test_directions_rejects_get(self):
        response = self.client.get("/api/directions/")

        self.assertEqual(response.status_code, 405)


class RoutesViewTests(SimpleTestCase):
    def setUp(self):
        self.csrf_client = Client(enforce_csrf_checks=True)

    def post_routes(self, payload=None):
        return self.csrf_client.post(
            "/api/routes/",
            data=json.dumps(payload if payload is not None else DIRECTIONS_PAYLOAD),
            content_type="application/json",
        )

    @patch("trips.views.generate_routes")
    def test_routes_returns_generated_routes_without_csrf_token(self, generate):
        generate.return_value = {
            "routes": [{"id": "A"}, {"id": "B"}],
            "warnings": ["Only 2 valid routes could be generated."],
            "ors_calls_used": 4,
            "cache_hit": False,
        }

        response = self.post_routes()

        self.assertEqual(response.status_code, 200)
        body = response.json()
        self.assertEqual([route["id"] for route in body["routes"]], ["A", "B"])
        self.assertEqual(body["ors_calls_used"], 4)
        self.assertEqual(len(body["warnings"]), 1)
        generate.assert_called_once_with(
            (47.6, -122.33),
            (47.49, -122.29),
            40_000,
        )

    @patch("trips.views.generate_routes")
    def test_routes_rejects_invalid_json(self, generate):
        response = self.csrf_client.post(
            "/api/routes/",
            data="{not json",
            content_type="application/json",
        )

        self.assertEqual(response.status_code, 400)
        self.assertEqual(response.json()["error"]["code"], "invalid_json")
        generate.assert_not_called()

    @patch("trips.views.generate_routes")
    def test_routes_rejects_invalid_coordinates(self, generate):
        payload = {**DIRECTIONS_PAYLOAD, "destination": {"lat": 0}}
        response = self.post_routes(payload)

        self.assertEqual(response.status_code, 400)
        self.assertEqual(response.json()["error"]["code"], "invalid_request")
        generate.assert_not_called()

    @patch("trips.views.generate_routes")
    def test_routes_reports_no_route(self, generate):
        generate.side_effect = OrsNoRoute()

        response = self.post_routes()

        self.assertEqual(response.status_code, 422)
        self.assertEqual(response.json()["error"]["code"], "no_route")

    @patch("trips.views.generate_routes")
    def test_routes_reports_rate_limit_with_retry_after(self, generate):
        generate.side_effect = OrsRateLimited(retry_after=3)

        response = self.post_routes()

        self.assertEqual(response.status_code, 429)
        self.assertEqual(response["Retry-After"], "3")

    def test_routes_rejects_get(self):
        response = self.client.get("/api/routes/")

        self.assertEqual(response.status_code, 405)
