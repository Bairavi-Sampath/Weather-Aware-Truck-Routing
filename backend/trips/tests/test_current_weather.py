from unittest.mock import patch

import requests
from django.core.cache import cache
from django.test import SimpleTestCase, override_settings

from trips.services.current_weather import serialize_current_weather
from trips.services.weather import (
    CURRENT_VARIABLES,
    CurrentWeather,
    WeatherClient,
    WeatherError,
    WeatherInputError,
    WeatherInvalidResponse,
    WeatherRateLimited,
    WeatherTimeout,
    WeatherUnavailable,
    _current_cache_key,
    describe_weather_code,
    weather_client_from_settings,
    wind_direction_label,
)

PROXY_URL = "https://weather-proxy.example.workers.dev/v1/forecast"
PROXY_TOKEN = "proxy-secret-token-value"


class FakeResponse:
    def __init__(
        self,
        status_code: int = 200,
        payload: object = None,
        headers: dict[str, str] | None = None,
        *,
        invalid_json: bool = False,
    ) -> None:
        self.status_code = status_code
        self._payload = {} if payload is None else payload
        self.headers = headers or {}
        self._invalid_json = invalid_json

    def json(self) -> object:
        if self._invalid_json:
            raise ValueError("not json")
        return self._payload


class FakeSession:
    def __init__(self, responses: list[object]) -> None:
        self.responses = list(responses)
        self.calls: list[dict[str, object]] = []

    def request(self, method: str, url: str, **kwargs: object) -> FakeResponse:
        self.calls.append({"method": method, "url": url, **kwargs})
        if not self.responses:
            raise AssertionError("FakeSession ran out of responses.")
        response = self.responses.pop(0)
        if isinstance(response, Exception):
            raise response
        return response


def current_payload(**current_overrides: object) -> dict[str, object]:
    current: dict[str, object] = {
        "time": "2026-12-17T14:00",
        "interval": 900,
        "temperature_2m": 7.4,
        "relative_humidity_2m": 81,
        "apparent_temperature": 4.9,
        "precipitation": 0.04,
        "rain": 0.03,
        "showers": 0.01,
        "snowfall": 0.0,
        "weather_code": 61,
        "cloud_cover": 92,
        "wind_speed_10m": 13.6,
        "wind_direction_10m": 225,
    }
    current.update(current_overrides)
    return {
        "latitude": 47.61,
        "longitude": -122.33,
        "timezone": "America/Los_Angeles",
        "timezone_abbreviation": "PST",
        "current_units": {
            "temperature_2m": "°F",
            "wind_speed_10m": "mp/h",
            "precipitation": "inch",
        },
        "current": current,
    }


def sample_current(**overrides: object) -> CurrentWeather:
    values: dict[str, object] = {
        "latitude": 47.61,
        "longitude": -122.33,
        "observed_at": "2026-12-17T14:00",
        "timezone": "America/Los_Angeles",
        "timezone_abbreviation": "PST",
        "temperature": 7.4,
        "feels_like": 4.9,
        "humidity": 81.0,
        "precipitation": 0.04,
        "rain": 0.03,
        "showers": 0.01,
        "rainfall": 0.04,
        "snowfall": 0.0,
        "weather_code": 61,
        "cloud_cover": 92.0,
        "wind_speed": 13.6,
        "wind_direction": 225.0,
        "condition": "Slight rain",
        "icon": "rain",
    }
    values.update(overrides)
    return CurrentWeather(**values)  # type: ignore[arg-type]


def make_client(
    responses: list[object],
    *,
    base_url: str = PROXY_URL,
    proxy_token: str | None = PROXY_TOKEN,
    max_attempts: int = 1,
    **kwargs: object,
) -> tuple[WeatherClient, FakeSession]:
    session = FakeSession(responses)
    client = WeatherClient(
        base_url=base_url,
        session=session,
        sleep=lambda _seconds: None,
        max_attempts=max_attempts,
        proxy_token=proxy_token,
        **kwargs,
    )
    return client, session


class WeatherCodeTests(SimpleTestCase):
    def test_required_weather_groups_are_mapped(self):
        expected = {
            0: ("Clear sky", "clear"),
            1: ("Mainly clear", "mainly-clear"),
            2: ("Partly cloudy", "partly-cloudy"),
            3: ("Overcast", "overcast"),
            45: ("Fog", "fog"),
            48: ("Depositing rime fog", "fog"),
            51: ("Light drizzle", "drizzle"),
            53: ("Moderate drizzle", "drizzle"),
            55: ("Dense drizzle", "drizzle"),
            61: ("Slight rain", "rain"),
            63: ("Moderate rain", "rain"),
            65: ("Heavy rain", "rain"),
            71: ("Slight snow", "snow"),
            73: ("Moderate snow", "snow"),
            75: ("Heavy snow", "snow"),
            80: ("Slight rain showers", "rain-showers"),
            81: ("Moderate rain showers", "rain-showers"),
            82: ("Violent rain showers", "rain-showers"),
            85: ("Slight snow showers", "snow-showers"),
            86: ("Heavy snow showers", "snow-showers"),
            95: ("Thunderstorm", "thunderstorm"),
            96: ("Thunderstorm with slight hail", "thunderstorm"),
            99: ("Thunderstorm with heavy hail", "thunderstorm"),
        }
        for code, pair in expected.items():
            with self.subTest(code=code):
                self.assertEqual(describe_weather_code(code), pair)

    def test_unknown_or_missing_code_is_not_guessed(self):
        self.assertEqual(describe_weather_code(42), ("Unknown", "unknown"))
        self.assertEqual(describe_weather_code(None), ("Unknown", "unknown"))

    def test_wind_direction_labels(self):
        cases = {
            0: "N",
            45: "NE",
            90: "E",
            135: "SE",
            180: "S",
            225: "SW",
            270: "W",
            315: "NW",
            359: "N",
        }
        for degrees, label in cases.items():
            with self.subTest(degrees=degrees):
                self.assertEqual(wind_direction_label(degrees), label)
        self.assertIsNone(wind_direction_label(None))


class WeatherClientCurrentTests(SimpleTestCase):
    def setUp(self) -> None:
        cache.clear()

    def test_fetch_current_sends_expected_request_and_parses_response(self):
        client, session = make_client([FakeResponse(payload=current_payload())])

        current = client.fetch_current(47.6062, -122.3321)

        self.assertEqual(len(session.calls), 1)
        call = session.calls[0]
        self.assertEqual(call["method"], "GET")
        self.assertEqual(call["url"], PROXY_URL)
        self.assertEqual(call["headers"]["X-Proxy-Token"], PROXY_TOKEN)
        params = call["params"]
        self.assertEqual(params["latitude"], 47.61)
        self.assertEqual(params["longitude"], -122.33)
        self.assertEqual(params["current"], ",".join(CURRENT_VARIABLES))
        self.assertEqual(params["temperature_unit"], "fahrenheit")
        self.assertEqual(params["wind_speed_unit"], "mph")
        self.assertEqual(params["precipitation_unit"], "inch")
        self.assertEqual(params["timezone"], "auto")

        self.assertEqual(current.latitude, 47.61)
        self.assertEqual(current.longitude, -122.33)
        self.assertEqual(current.observed_at, "2026-12-17T14:00")
        self.assertEqual(current.timezone, "America/Los_Angeles")
        self.assertEqual(current.timezone_abbreviation, "PST")
        self.assertEqual(current.temperature, 7.4)
        self.assertEqual(current.feels_like, 4.9)
        self.assertEqual(current.humidity, 81)
        self.assertEqual(current.precipitation, 0.04)
        self.assertEqual(current.rain, 0.03)
        self.assertEqual(current.showers, 0.01)
        self.assertAlmostEqual(current.rainfall, 0.04)
        self.assertEqual(current.snowfall, 0.0)
        self.assertEqual(current.weather_code, 61)
        self.assertEqual(current.condition, "Slight rain")
        self.assertEqual(current.icon, "rain")
        self.assertEqual(current.cloud_cover, 92)
        self.assertEqual(current.wind_speed, 13.6)
        self.assertEqual(current.wind_direction, 225)

    def test_fetch_current_reads_proxy_token_from_settings(self):
        with override_settings(WEATHER_PROXY_TOKEN=PROXY_TOKEN):
            client, session = make_client(
                [FakeResponse(payload=current_payload())],
                proxy_token=None,
            )
            client.fetch_current(47.6062, -122.3321)

        self.assertEqual(session.calls[0]["headers"]["X-Proxy-Token"], PROXY_TOKEN)

    @override_settings(WEATHER_PROXY_TOKEN="")
    def test_fetch_current_omits_blank_proxy_token(self):
        client, session = make_client(
            [FakeResponse(payload=current_payload())],
            proxy_token=None,
        )

        client.fetch_current(47.6062, -122.3321)

        self.assertNotIn("X-Proxy-Token", session.calls[0]["headers"])

    def test_fetch_current_caches_by_rounded_coordinate(self):
        client, session = make_client(
            [
                FakeResponse(payload=current_payload()),
                FakeResponse(payload=current_payload(temperature_2m=9.1)),
            ]
        )

        first = client.fetch_current(47.6062, -122.3321)
        second = client.fetch_current(47.6149, -122.3349)

        self.assertEqual(first.temperature, 7.4)
        self.assertEqual(second.temperature, 7.4)
        self.assertEqual(len(session.calls), 1)

        third = client.fetch_current(45.5231, -122.6765)

        self.assertEqual(third.temperature, 9.1)
        self.assertEqual(len(session.calls), 2)

    def test_fetch_current_uses_configured_cache_ttl(self):
        client, _session = make_client(
            [FakeResponse(payload=current_payload())],
            current_cache_ttl_seconds=120,
        )

        with patch("trips.services.weather.cache.set") as set_mock:
            client.fetch_current(47.6062, -122.3321)

        set_mock.assert_called_once()
        self.assertEqual(set_mock.call_args.kwargs["timeout"], 120)

    def test_fetch_current_replaces_malformed_cache_entry(self):
        client, session = make_client([FakeResponse(payload=current_payload())])
        key = _current_cache_key((47.61, -122.33))
        cache.set(key, {"not": "a current weather entry"}, timeout=600)

        current = client.fetch_current(47.6062, -122.3321)

        self.assertEqual(current.temperature, 7.4)
        self.assertEqual(len(session.calls), 1)

    def test_fetch_current_validates_coordinates(self):
        invalid_values = [
            (91, -122.33),
            (-91, -122.33),
            (47.6, 181),
            (47.6, -181),
            (float("nan"), -122.33),
            ("not-a-number", -122.33),
        ]
        for latitude, longitude in invalid_values:
            with self.subTest(latitude=latitude, longitude=longitude):
                client, session = make_client([])
                with self.assertRaises(WeatherInputError):
                    client.fetch_current(latitude, longitude)
                self.assertEqual(session.calls, [])

    def test_fetch_current_provider_errors_map_to_weather_errors(self):
        cases = [
            (FakeResponse(status_code=502, payload={}), WeatherUnavailable),
            (FakeResponse(status_code=401, payload={}), WeatherError),
            (FakeResponse(status_code=429, payload={}), WeatherRateLimited),
            (requests.Timeout(), WeatherTimeout),
            (FakeResponse(invalid_json=True), WeatherInvalidResponse),
            (FakeResponse(payload={"latitude": 47.6, "longitude": -122.3}), WeatherInvalidResponse),
        ]
        for response, expected in cases:
            with self.subTest(response=response, expected=expected.__name__):
                cache.clear()
                client, _session = make_client([response])
                with self.assertRaises(expected):
                    client.fetch_current(47.6062, -122.3321)

    def test_fetch_current_retries_5xx_then_succeeds(self):
        client, session = make_client(
            [
                FakeResponse(status_code=503, payload={}),
                FakeResponse(payload=current_payload()),
            ],
            max_attempts=3,
        )

        current = client.fetch_current(47.6062, -122.3321)

        self.assertEqual(current.temperature, 7.4)
        self.assertEqual(len(session.calls), 2)

    def test_fetch_current_does_not_log_proxy_token_on_failure(self):
        client, _session = make_client([FakeResponse(status_code=502, payload={})])

        with self.assertLogs("trips.services.weather", level="WARNING") as captured:
            with self.assertRaises(WeatherUnavailable):
                client.fetch_current(47.6062, -122.3321)

        output = "\n".join(captured.output)
        self.assertIn("status=502", output)
        self.assertNotIn(PROXY_TOKEN, output)


class CurrentWeatherFactoryTests(SimpleTestCase):
    @override_settings(
        WEATHER_BASE_URL=PROXY_URL,
        WEATHER_PROXY_TOKEN=PROXY_TOKEN,
        WEATHER_CURRENT_CACHE_TTL_SECONDS=300,
    )
    def test_weather_client_from_settings_uses_proxy_config(self):
        client = weather_client_from_settings()

        self.assertEqual(client._base_url, PROXY_URL)
        self.assertEqual(client._headers()["X-Proxy-Token"], PROXY_TOKEN)
        self.assertEqual(client._current_cache_ttl_seconds, 300)


class FakeWeatherClient:
    def __init__(
        self,
        result: CurrentWeather | None = None,
        error: Exception | None = None,
    ) -> None:
        self.result = result
        self.error = error
        self.calls: list[tuple[float, float]] = []

    def fetch_current(self, latitude: float, longitude: float) -> CurrentWeather:
        self.calls.append((latitude, longitude))
        if self.error is not None:
            raise self.error
        if self.result is None:
            raise AssertionError("FakeWeatherClient has no result.")
        return self.result


class CurrentWeatherEndpointTests(SimpleTestCase):
    def setUp(self) -> None:
        cache.clear()

    def test_returns_current_weather_payload(self):
        fake = FakeWeatherClient(result=sample_current())
        with patch("trips.views.weather_client_from_settings", return_value=fake):
            response = self.client.get(
                "/api/weather/current/",
                {"latitude": "47.6062", "longitude": "-122.3321"},
            )

        self.assertEqual(response.status_code, 200)
        self.assertEqual(fake.calls, [(47.6062, -122.3321)])
        payload = response.json()
        self.assertEqual(
            payload["location"],
            {"latitude": 47.61, "longitude": -122.33},
        )
        self.assertEqual(payload["observed_at"], "2026-12-17T14:00")
        self.assertIn("fetched_at", payload)
        self.assertEqual(payload["timezone"], "America/Los_Angeles")
        self.assertEqual(payload["timezone_abbreviation"], "PST")
        self.assertEqual(
            payload["units"],
            {"temperature": "°F", "wind_speed": "mph", "precipitation": "in"},
        )
        weather = payload["weather"]
        self.assertEqual(weather["temperature"], 7.4)
        self.assertEqual(weather["feels_like"], 4.9)
        self.assertEqual(weather["humidity"], 81.0)
        self.assertEqual(weather["precipitation"], 0.04)
        self.assertEqual(weather["rain"], 0.03)
        self.assertEqual(weather["showers"], 0.01)
        self.assertEqual(weather["rainfall"], 0.04)
        self.assertEqual(weather["snowfall"], 0.0)
        self.assertEqual(weather["cloud_cover"], 92.0)
        self.assertEqual(weather["wind_speed"], 13.6)
        self.assertEqual(weather["wind_direction"], 225.0)
        self.assertEqual(weather["wind_direction_label"], "SW")
        self.assertEqual(weather["weather_code"], 61)
        self.assertEqual(weather["condition"], "Slight rain")
        self.assertEqual(weather["icon"], "rain")
        self.assertNotIn(PROXY_TOKEN, response.content.decode())

    def test_endpoint_works_without_trailing_slash(self):
        fake = FakeWeatherClient(result=sample_current())
        with patch("trips.views.weather_client_from_settings", return_value=fake):
            response = self.client.get(
                "/api/weather/current",
                {"latitude": "47.6062", "longitude": "-122.3321"},
            )

        self.assertEqual(response.status_code, 200)

    def test_missing_parameters_return_invalid_request(self):
        fake = FakeWeatherClient(result=sample_current())
        with patch("trips.views.weather_client_from_settings", return_value=fake):
            no_params = self.client.get("/api/weather/current/")
            missing_longitude = self.client.get(
                "/api/weather/current/", {"latitude": "47.6"}
            )
            blank_latitude = self.client.get(
                "/api/weather/current/",
                {"latitude": " ", "longitude": "-122.3"},
            )

        for response, field in [
            (no_params, "latitude"),
            (missing_longitude, "longitude"),
            (blank_latitude, "latitude"),
        ]:
            with self.subTest(field=field):
                self.assertEqual(response.status_code, 400)
                payload = response.json()
                self.assertEqual(payload["error"]["code"], "invalid_request")
                self.assertIn(field, payload["error"]["message"])
        self.assertEqual(fake.calls, [])

    def test_invalid_coordinates_return_invalid_request(self):
        fake = FakeWeatherClient(result=sample_current())
        cases = [
            {"latitude": "91", "longitude": "-122.3"},
            {"latitude": "-90.1", "longitude": "-122.3"},
            {"latitude": "47.6", "longitude": "181"},
            {"latitude": "47.6", "longitude": "-180.1"},
            {"latitude": "abc", "longitude": "-122.3"},
            {"latitude": "47.6", "longitude": "NaN"},
            {"latitude": "Infinity", "longitude": "-122.3"},
        ]
        with patch("trips.views.weather_client_from_settings", return_value=fake):
            for params in cases:
                with self.subTest(params=params):
                    response = self.client.get("/api/weather/current/", params)
                    self.assertEqual(response.status_code, 400)
                    self.assertEqual(
                        response.json()["error"]["code"], "invalid_request"
                    )
        self.assertEqual(fake.calls, [])

    def test_provider_errors_are_mapped_to_http_responses(self):
        cases = [
            (WeatherUnavailable(), 502, "weather_unavailable"),
            (WeatherTimeout(), 504, "weather_timeout"),
            (WeatherRateLimited(), 429, "weather_rate_limited"),
            (WeatherError(), 502, "weather_error"),
            (WeatherInputError(), 400, "invalid_request"),
        ]
        for error, status, code in cases:
            with self.subTest(code=code, status=status):
                fake = FakeWeatherClient(error=error)
                with patch(
                    "trips.views.weather_client_from_settings", return_value=fake
                ):
                    response = self.client.get(
                        "/api/weather/current/",
                        {"latitude": "47.6", "longitude": "-122.3"},
                    )
                self.assertEqual(response.status_code, status)
                self.assertEqual(response.json()["error"]["code"], code)

    def test_rejects_non_get_methods(self):
        response = self.client.post(
            "/api/weather/current/",
            {"latitude": "47.6", "longitude": "-122.3"},
        )

        self.assertEqual(response.status_code, 405)

    def test_serialization_handles_missing_values(self):
        payload = serialize_current_weather(
            sample_current(
                temperature=None,
                feels_like=None,
                humidity=None,
                precipitation=None,
                rain=None,
                showers=None,
                rainfall=None,
                snowfall=None,
                cloud_cover=None,
                wind_speed=None,
                wind_direction=None,
                weather_code=None,
                condition="Unknown",
                icon="unknown",
            ),
            fetched_at="2026-12-17T14:05:00+00:00",
        )

        self.assertIsNone(payload["weather"]["temperature"])
        self.assertIsNone(payload["weather"]["wind_direction_label"])
        self.assertEqual(payload["weather"]["condition"], "Unknown")
        self.assertEqual(payload["weather"]["icon"], "unknown")
