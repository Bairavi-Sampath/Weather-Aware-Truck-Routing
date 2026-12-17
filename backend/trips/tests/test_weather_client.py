from __future__ import annotations

from datetime import datetime, timedelta, timezone

import requests
from django.core.cache import cache
from django.test import SimpleTestCase
from django.test.utils import override_settings

from trips.services import weather as weather_module
from trips.services.weather import (
    ForecastWindow,
    OPEN_METEO_MAX_FORECAST_HOURS,
    WeatherClient,
    WeatherError,
    WeatherInputError,
    WeatherInvalidResponse,
    WeatherPoint,
    WeatherRateLimited,
    WeatherTimeout,
    WeatherUnavailable,
    compute_forecast_window,
)

TEST_BASE_URL = "https://api.open-meteo.com/v1/forecast"
SEATTLE = (47.6062, -122.3321)
PORTLAND = (45.5231, -122.6765)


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
        if isinstance(response, BaseException):
            raise response
        if not isinstance(response, FakeResponse):
            response = FakeResponse(payload=response)
        return response


def make_client(
    responses: list[object] | None = None,
    *,
    base_url: str = TEST_BASE_URL,
    cache_ttl_seconds: int = 1800,
    max_attempts: int = 1,
    max_retry_wait_seconds: float = 15.0,
    sleeps: list[float] | None = None,
    proxy_token: str | None = None,
) -> tuple[WeatherClient, FakeSession]:
    session = FakeSession(responses or [])
    sleep_log = sleeps if sleeps is not None else []
    client = WeatherClient(
        base_url=base_url,
        session=session,
        sleep=sleep_log.append,
        max_attempts=max_attempts,
        cache_ttl_seconds=cache_ttl_seconds,
        max_retry_wait_seconds=max_retry_wait_seconds,
        proxy_token=proxy_token,
    )
    return client, session


def location_payload(
    latitude: float,
    longitude: float,
    times: list[str],
    winds: list[float | None],
    rains: list[float | None],
    showers: list[float | None],
    snowfalls: list[float | None],
) -> dict[str, object]:
    return {
        "latitude": latitude,
        "longitude": longitude,
        "hourly": {
            "time": times,
            "wind_speed_10m": winds,
            "rain": rains,
            "showers": showers,
            "snowfall": snowfalls,
        },
    }


def gmt(year, month, day, hour, minute=0) -> datetime:
    return datetime(year, month, day, hour, minute, tzinfo=timezone.utc)


class WeatherClientTests(SimpleTestCase):
    def setUp(self) -> None:
        cache.clear()

    # ------------------------------------------------------------------ fetch

    def test_fetch_returns_parsed_hourly_for_multiple_coordinates(self):
        times = ["2026-12-16T13:00", "2026-12-16T14:00"]
        payload = [
            location_payload(
                47.59, -122.32, times, [5.2, 2.3], [0.0, 0.1], [0.0, 0.0], [0.0, 0.0]
            ),
            location_payload(
                45.52, -122.69, times, [7.4, 7.3], [0.2, None], [0.0, 0.0], [0.0, 0.0]
            ),
        ]
        client, session = make_client([payload])

        points = client.fetch_hourly([SEATTLE, PORTLAND], forecast_hours=2)

        self.assertEqual(len(points), 2)
        self.assertEqual(points[0].latitude, 47.59)
        self.assertEqual(points[0].longitude, -122.32)
        self.assertEqual(len(points[0].hours), 2)
        self.assertEqual(points[0].hours[0].time, "2026-12-16T13:00")
        self.assertEqual(points[0].hours[0].wind_speed_mph, 5.2)
        self.assertEqual(points[0].hours[0].rain_inches, 0.0)
        self.assertEqual(points[0].hours[1].rain_inches, 0.1)
        self.assertEqual(points[1].hours[1].rain_inches, None)
        self.assertEqual(len(session.calls), 1)
        params = session.calls[0]["params"]
        self.assertEqual(params["latitude"], "47.61,45.52")
        self.assertEqual(params["longitude"], "-122.33,-122.68")
        self.assertEqual(params["hourly"], "wind_speed_10m,rain,showers,snowfall")
        self.assertEqual(params["wind_speed_unit"], "mph")
        self.assertEqual(params["precipitation_unit"], "inch")
        self.assertEqual(params["timezone"], "GMT")
        self.assertEqual(params["forecast_hours"], 2)

    def test_fetch_single_coordinate(self):
        payload = location_payload(
            47.59, -122.32, ["2026-12-16T13:00"], [5.2], [0.0], [0.0], [0.0]
        )
        client, session = make_client([payload])

        points = client.fetch_hourly([SEATTLE])

        self.assertEqual(len(points), 1)
        self.assertEqual(len(session.calls), 1)

    def test_missing_values_are_unavailable_never_zero(self):
        # null wind, null rain with null showers, zero rain with zero showers
        payload = [
            location_payload(
                47.59,
                -122.32,
                ["2026-12-16T13:00", "2026-12-16T14:00"],
                [None, 5.2],
                [None, 0.0],
                [None, 0.0],
                [None, 0.0],
            )
        ]
        client, _ = make_client([payload])
        points = client.fetch_hourly([SEATTLE], forecast_hours=2)

        self.assertEqual(points[0].hours[0].wind_speed_mph, None)
        self.assertEqual(points[0].hours[0].rain_inches, None)
        self.assertEqual(points[0].hours[0].snowfall_inches, None)
        # 0.0 is a real measured value (no precipitation), not "missing".
        self.assertEqual(points[0].hours[1].rain_inches, 0.0)
        self.assertEqual(points[0].hours[1].wind_speed_mph, 5.2)

    def test_rain_combines_rain_and_showers(self):
        payload = [
            location_payload(
                47.59,
                -122.32,
                ["2026-12-16T13:00"],
                [5.2],
                [0.10],
                [0.05],
                [0.0],
            )
        ]
        client, _ = make_client([payload])
        points = client.fetch_hourly([SEATTLE], forecast_hours=1)

        self.assertAlmostEqual(points[0].hours[0].rain_inches, 0.15)

    def test_forecast_hours_defaults_to_setting(self):
        payload = [
            location_payload(
                47.59, -122.32, ["2026-12-16T13:00"], [5.2], [0.0], [0.0], [0.0]
            )
        ]
        client, session = make_client([payload])

        with override_settings(WEATHER_DEFAULT_FORECAST_HOURS=12):
            client.fetch_hourly([SEATTLE])

        self.assertEqual(session.calls[0]["params"]["forecast_hours"], 12)

    def test_fetch_rejects_empty_coordinates(self):
        client, _ = make_client([])

        with self.assertRaises(WeatherInputError):
            client.fetch_hourly([])

        self.assertEqual(len(client._session.calls), 0)

    def test_fetch_rejects_nonpositive_forecast_hours(self):
        client, _ = make_client([])

        for hours in (0, -5):
            with self.assertRaises(WeatherInputError):
                client.fetch_hourly([SEATTLE], forecast_hours=hours)

        self.assertEqual(len(client._session.calls), 0)

    def test_fetch_uses_cache_without_calling_service(self):
        payload = [
            location_payload(
                47.59, -122.32, ["2026-12-16T13:00"], [5.2], [0.0], [0.0], [0.0]
            )
        ]
        client, session = make_client([payload])

        first = client.fetch_hourly([SEATTLE])
        second = client.fetch_hourly([SEATTLE])

        self.assertEqual(
            [(p.latitude, p.longitude, [(h.time, h.wind_speed_mph) for h in p.hours]) for p in first],
            [(p.latitude, p.longitude, [(h.time, h.wind_speed_mph) for h in p.hours]) for p in second],
        )
        # Only one service call was made; the second was served from cache.
        self.assertEqual(len(session.calls), 1)

    def test_fetch_chunks_many_coordinates_into_multiple_requests(self):
        coordinates = [(47.6 + i * 0.1, -122.3 + i * 0.1) for i in range(5)]
        single = location_payload(
            47.6, -122.3, ["2026-12-16T13:00"], [5.2], [0.0], [0.0], [0.0]
        )
        # Force one coordinate per request so chunking is exercised.
        client, session = make_client([single] * 5, cache_ttl_seconds=1800)
        client._max_coordinates_per_request = 1

        client.fetch_hourly(coordinates, forecast_hours=1)

        self.assertEqual(len(session.calls), 5)
        latitudes = {
            call["params"]["latitude"] for call in session.calls
        }
        expected = {str(round(lat, 2)) for lat, _ in coordinates}
        self.assertEqual(latitudes, expected)

    def test_cache_is_keyed_by_rounded_coordinates_across_requests(self):
        payload = [
            location_payload(
                47.59, -122.32, ["2026-12-16T13:00"], [5.2], [0.0], [0.0], [0.0]
            )
        ]
        client, session = make_client([payload])

        first = client.fetch_hourly([SEATTLE], forecast_hours=1)
        # Rounding to 2 decimals maps both points to the same grid cell.
        nearby = (47.607, -122.329)
        second = client.fetch_hourly([nearby], forecast_hours=1)

        self.assertEqual(len(session.calls), 1)
        self.assertEqual(first[0].hours[0].wind_speed_mph, 5.2)
        self.assertEqual(second[0].hours[0].wind_speed_mph, 5.2)

    def test_fetch_reuses_cached_point_inside_multi_coordinate_request(self):
        payload_a = [
            location_payload(
                47.59, -122.32, ["2026-12-16T13:00"], [5.2], [0.0], [0.0], [0.0]
            )
        ]
        payload_b = [
            location_payload(
                45.52, -122.68, ["2026-12-16T13:00"], [7.4], [0.0], [0.0], [0.0]
            )
        ]
        client, session = make_client([payload_a, payload_b])

        client.fetch_hourly([SEATTLE], forecast_hours=1)
        both = client.fetch_hourly([SEATTLE, PORTLAND], forecast_hours=1)

        self.assertEqual(len(both), 2)
        self.assertEqual(both[1].hours[0].wind_speed_mph, 7.4)
        self.assertEqual(len(session.calls), 2)
        second_params = session.calls[1]["params"]
        self.assertEqual(second_params["latitude"], "45.52")
        self.assertEqual(second_params["longitude"], "-122.68")

    def test_fetch_with_forecast_window_sends_range_and_keys_cache_by_range(self):
        payload_a = [
            location_payload(
                47.59,
                -122.32,
                ["2026-12-16T13:00", "2026-12-16T14:00"],
                [5.2, 4.0],
                [0.0, 0.0],
                [0.0, 0.0],
                [0.0, 0.0],
            )
        ]
        payload_b = [
            location_payload(
                47.59,
                -122.32,
                [
                    "2026-12-16T13:00",
                    "2026-12-16T14:00",
                    "2026-12-16T15:00",
                ],
                [5.2, 4.0, 3.0],
                [0.0, 0.0, 0.0],
                [0.0, 0.0, 0.0],
                [0.0, 0.0, 0.0],
            )
        ]
        window_a = ForecastWindow(
            start_hour=gmt(2026, 12, 16, 13),
            end_hour=gmt(2026, 12, 16, 14),
            hours=2,
            required_end=gmt(2026, 12, 16, 13, 30),
        )
        window_b = ForecastWindow(
            start_hour=gmt(2026, 12, 16, 13),
            end_hour=gmt(2026, 12, 16, 15),
            hours=3,
            required_end=gmt(2026, 12, 16, 14, 30),
        )
        client, session = make_client([payload_a, payload_b])

        first = client.fetch_hourly([SEATTLE], forecast_window=window_a)
        second = client.fetch_hourly([SEATTLE], forecast_window=window_b)
        cached_first = client.fetch_hourly([SEATTLE], forecast_window=window_a)

        self.assertEqual(len(session.calls), 2)
        params_a = session.calls[0]["params"]
        self.assertEqual(params_a["start_hour"], "2026-12-16T13:00")
        self.assertEqual(params_a["end_hour"], "2026-12-16T14:00")
        self.assertNotIn("forecast_hours", params_a)
        params_b = session.calls[1]["params"]
        self.assertEqual(params_b["start_hour"], "2026-12-16T13:00")
        self.assertEqual(params_b["end_hour"], "2026-12-16T15:00")
        self.assertEqual(len(first[0].hours), 2)
        self.assertEqual(len(second[0].hours), 3)
        self.assertEqual(len(cached_first[0].hours), 2)

    def test_fetch_rejects_forecast_window_over_16_days(self):
        window = ForecastWindow(
            start_hour=gmt(2026, 12, 16, 13),
            end_hour=gmt(2026, 12, 16, 13) + timedelta(hours=384),
            hours=385,
            required_end=gmt(2026, 12, 16, 13) + timedelta(hours=384),
        )
        client, session = make_client([])

        with self.assertRaises(WeatherInputError) as ctx:
            client.fetch_hourly([SEATTLE], forecast_window=window)

        self.assertIn("16-day", ctx.exception.message)
        self.assertEqual(len(session.calls), 0)

    def test_fetch_rejects_both_forecast_hours_and_window(self):
        window = ForecastWindow(
            start_hour=gmt(2026, 12, 16, 13),
            end_hour=gmt(2026, 12, 16, 14),
            hours=2,
            required_end=gmt(2026, 12, 16, 13, 30),
        )
        client, session = make_client([])

        with self.assertRaises(WeatherInputError):
            client.fetch_hourly(
                [SEATTLE], forecast_hours=2, forecast_window=window
            )

        self.assertEqual(len(session.calls), 0)

    def test_fetch_rejects_forecast_hours_over_16_days(self):
        client, session = make_client([])

        with self.assertRaises(WeatherInputError):
            client.fetch_hourly(
                [SEATTLE], forecast_hours=OPEN_METEO_MAX_FORECAST_HOURS + 1
            )

        self.assertEqual(len(session.calls), 0)

    # --------------------------------------------------------------- weather_at

    def _point(self, times, winds, rains, showers, snowfalls) -> WeatherPoint:
        hours = [
            weather_module.WeatherHour(
                time=t,
                wind_speed_mph=w,
                rain_inches=weather_module._combine_rain(r, s),
                snowfall_inches=n,
            )
            for t, w, r, s, n in zip(times, winds, rains, showers, snowfalls)
        ]
        return WeatherPoint(latitude=47.6, longitude=-122.3, hours=hours)

    def test_wind_uses_nearest_hour(self):
        point = self._point(
            ["2026-12-16T10:00", "2026-12-16T11:00", "2026-12-16T12:00"],
            [5.0, 9.0, 4.0],
            [0.0, 0.0, 0.0],
            [0.0, 0.0, 0.0],
            [0.0, 0.0, 0.0],
        )
        client = WeatherClient()

        self.assertEqual(client.weather_at(point, gmt(2026, 12, 16, 10, 20))["wind_speed_mph"], 5.0)
        # 10:30 rounds half up to 11:00.
        self.assertEqual(client.weather_at(point, gmt(2026, 12, 16, 10, 30))["wind_speed_mph"], 9.0)
        self.assertEqual(client.weather_at(point, gmt(2026, 12, 16, 10, 40))["wind_speed_mph"], 9.0)
        # Exactly on an hour uses that hour.
        self.assertEqual(client.weather_at(point, gmt(2026, 12, 16, 11, 0))["wind_speed_mph"], 9.0)

    def test_rain_and_snow_use_end_of_requested_hour(self):
        point = self._point(
            ["2026-12-16T10:00", "2026-12-16T11:00"],
            [5.0, 9.0],
            [0.0, 0.25],
            [0.0, 0.0],
            [0.0, 0.5],
        )
        client = WeatherClient()

        # 10:20 is in the hour ending 11:00 -> preceding-hour total at 11:00.
        result = client.weather_at(point, gmt(2026, 12, 16, 10, 20))
        self.assertEqual(result["rain_inches"], 0.25)
        self.assertEqual(result["snowfall_inches"], 0.5)
        # Exactly on the hour: hour ending at 11:00.
        result = client.weather_at(point, gmt(2026, 12, 16, 11, 0))
        self.assertEqual(result["rain_inches"], 0.25)
        # 11:30 is in the hour ending 12:00, which is beyond the forecast.
        result = client.weather_at(point, gmt(2026, 12, 16, 11, 30))
        self.assertEqual(result["rain_inches"], None)
        self.assertEqual(result["snowfall_inches"], None)

    def test_crossing_midnight(self):
        # Forecast spans the Dec 16 -> Dec 17 midnight boundary.
        point = self._point(
            [
                "2026-12-16T22:00",
                "2026-12-16T23:00",
                "2026-12-17T00:00",
                "2026-12-17T01:00",
            ],
            [5.0, 6.0, 7.0, 8.0],
            [0.0, 0.1, 0.2, 0.3],
            [0.0, 0.0, 0.0, 0.0],
            [0.0, 0.0, 0.0, 0.0],
        )
        client = WeatherClient()

        # 23:20 on Dec 16 -> wind nearest hour 23:00; rain/snow use the hour
        # ending Dec 17 00:00 (crosses midnight).
        result = client.weather_at(point, gmt(2026, 12, 16, 23, 20))
        self.assertEqual(result["wind_speed_mph"], 6.0)
        self.assertEqual(result["rain_inches"], 0.2)
        # Wind nearest hour to 23:50 is Dec 17 00:00 (crosses midnight).
        self.assertEqual(
            client.weather_at(point, gmt(2026, 12, 16, 23, 50))["wind_speed_mph"], 7.0
        )

    def test_times_before_forecast_are_unavailable(self):
        point = self._point(
            ["2026-12-16T13:00", "2026-12-16T14:00"],
            [5.0, 6.0],
            [0.0, 0.0],
            [0.0, 0.0],
            [0.0, 0.0],
        )
        client = WeatherClient()

        result = client.weather_at(point, gmt(2026, 12, 16, 12, 0))
        self.assertEqual(result["wind_speed_mph"], None)
        self.assertEqual(result["rain_inches"], None)
        self.assertEqual(result["snowfall_inches"], None)

    def test_times_beyond_forecast_are_unavailable(self):
        point = self._point(
            ["2026-12-16T13:00", "2026-12-16T14:00"],
            [5.0, 6.0],
            [0.0, 0.0],
            [0.0, 0.0],
            [0.0, 0.0],
        )
        client = WeatherClient()

        result = client.weather_at(point, gmt(2026, 12, 16, 15, 0))
        self.assertEqual(result["wind_speed_mph"], None)
        self.assertEqual(result["rain_inches"], None)
        self.assertEqual(result["snowfall_inches"], None)

    # ------------------------------------------------------------- proxy auth

    def _single_hour_payload(self) -> list[dict[str, object]]:
        return [
            location_payload(
                47.59,
                -122.32,
                ["2026-12-16T13:00"],
                [5.2],
                [0.0],
                [0.0],
                [0.0],
            )
        ]

    def test_proxy_token_header_is_sent_when_setting_is_configured(self):
        with override_settings(WEATHER_PROXY_TOKEN="proxy-secret"):
            client, session = make_client([self._single_hour_payload()])
            client.fetch_hourly([SEATTLE], forecast_hours=1)

        self.assertEqual(session.calls[0]["url"], TEST_BASE_URL)
        self.assertEqual(
            session.calls[0]["headers"]["X-Proxy-Token"],
            "proxy-secret",
        )
        self.assertEqual(session.calls[0]["headers"]["Accept"], "application/json")

    def test_proxy_token_header_is_omitted_when_setting_is_empty_or_blank(self):
        for token in ("", "   "):
            cache.clear()
            with override_settings(WEATHER_PROXY_TOKEN=token):
                client, session = make_client([self._single_hour_payload()])
                client.fetch_hourly([SEATTLE], forecast_hours=1)

            self.assertNotIn("X-Proxy-Token", session.calls[0]["headers"])
            self.assertEqual(session.calls[0]["url"], TEST_BASE_URL)

    def test_explicit_proxy_token_overrides_setting_and_uses_proxy_base_url(self):
        proxy_url = "https://weather-proxy.example.workers.dev"
        with override_settings(WEATHER_PROXY_TOKEN="setting-token"):
            client, session = make_client(
                [self._single_hour_payload()],
                base_url=proxy_url,
                proxy_token="explicit-token",
            )
            client.fetch_hourly([SEATTLE], forecast_hours=1)

        self.assertEqual(session.calls[0]["url"], proxy_url)
        self.assertEqual(
            session.calls[0]["headers"]["X-Proxy-Token"],
            "explicit-token",
        )

    def test_proxy_token_is_not_logged_or_included_in_errors(self):
        token = "proxy-secret-token-value"
        with override_settings(WEATHER_PROXY_TOKEN=token):
            client, session = make_client(
                [FakeResponse(status_code=401, payload={})]
            )
            with self.assertNoLogs(level="DEBUG"):
                with self.assertRaises(WeatherError) as ctx:
                    client.fetch_hourly([SEATTLE], forecast_hours=1)

        self.assertEqual(session.calls[0]["headers"]["X-Proxy-Token"], token)
        self.assertNotIn(token, str(ctx.exception))
        self.assertNotIn(token, repr(ctx.exception))

    # -------------------------------------------------------------- errors

    def test_timeout_raises_weather_timeout(self):
        client, session = make_client([requests.Timeout()])

        with self.assertRaises(WeatherTimeout):
            client.fetch_hourly([SEATTLE])

        self.assertEqual(len(session.calls), 1)

    def test_rate_limit_raises_weather_rate_limited_with_retry_after(self):
        response = FakeResponse(
            status_code=429,
            payload={},
            headers={"Retry-After": "10"},
        )
        client, session = make_client([response])

        with self.assertRaises(WeatherRateLimited) as ctx:
            client.fetch_hourly([SEATTLE])

        self.assertEqual(ctx.exception.retry_after, 10)
        self.assertEqual(len(session.calls), 1)

    def test_per_minute_limit_retries_respecting_retry_after(self):
        rate_limited = FakeResponse(
            status_code=429,
            payload={
                "error": True,
                "reason": "Minutely API request limit exceeded. Please try again in 60 seconds.",
            },
            headers={"Retry-After": "2"},
        )
        success = location_payload(
            47.59, -122.32, ["2026-12-16T13:00"], [5.2], [0.0], [0.0], [0.0]
        )
        sleeps: list[float] = []
        client, session = make_client(
            [rate_limited, success],
            max_attempts=3,
            sleeps=sleeps,
        )

        points = client.fetch_hourly([SEATTLE], forecast_hours=1)

        self.assertEqual(len(points), 1)
        self.assertEqual(points[0].hours[0].wind_speed_mph, 5.2)
        self.assertEqual(len(session.calls), 2)
        self.assertEqual(sleeps, [2.0])

    def test_per_minute_limit_uses_delay_from_reason_without_header(self):
        rate_limited = FakeResponse(
            status_code=429,
            payload={
                "error": True,
                "reason": "Minutely API request limit exceeded. Please try again in 3 seconds.",
            },
        )
        success = location_payload(
            47.59, -122.32, ["2026-12-16T13:00"], [5.2], [0.0], [0.0], [0.0]
        )
        sleeps: list[float] = []
        client, session = make_client(
            [rate_limited, success],
            max_attempts=2,
            sleeps=sleeps,
        )

        client.fetch_hourly([SEATTLE], forecast_hours=1)

        self.assertEqual(len(session.calls), 2)
        self.assertEqual(sleeps, [3.0])

    def test_per_minute_limit_identified_by_window_header(self):
        rate_limited = FakeResponse(
            status_code=429,
            payload={},
            headers={"Retry-After": "1", "X-RateLimit-Window": "60"},
        )
        success = location_payload(
            47.59, -122.32, ["2026-12-16T13:00"], [5.2], [0.0], [0.0], [0.0]
        )
        sleeps: list[float] = []
        client, session = make_client(
            [rate_limited, success],
            max_attempts=2,
            sleeps=sleeps,
        )

        client.fetch_hourly([SEATTLE], forecast_hours=1)

        self.assertEqual(len(session.calls), 2)
        self.assertEqual(sleeps, [1.0])

    def test_per_minute_limit_does_not_retry_when_wait_exceeds_budget(self):
        rate_limited = FakeResponse(
            status_code=429,
            payload={
                "error": True,
                "reason": "Minutely API request limit exceeded. Please try again in 60 seconds.",
            },
            headers={"Retry-After": "30"},
        )
        sleeps: list[float] = []
        client, session = make_client(
            [rate_limited],
            max_attempts=3,
            max_retry_wait_seconds=10.0,
            sleeps=sleeps,
        )

        with self.assertRaises(WeatherRateLimited) as ctx:
            client.fetch_hourly([SEATTLE], forecast_hours=1)

        self.assertEqual(ctx.exception.retry_after, 30)
        self.assertEqual(ctx.exception.limit_kind, "per_minute")
        self.assertEqual(len(session.calls), 1)
        self.assertEqual(sleeps, [])

    def test_daily_limit_is_not_retried(self):
        rate_limited = FakeResponse(
            status_code=429,
            payload={
                "error": True,
                "reason": "Daily API request limit exceeded. Please try again tomorrow.",
            },
            headers={"Retry-After": "3600"},
        )
        sleeps: list[float] = []
        client, session = make_client(
            [rate_limited],
            max_attempts=3,
            sleeps=sleeps,
        )

        with self.assertRaises(WeatherRateLimited) as ctx:
            client.fetch_hourly([SEATTLE], forecast_hours=1)

        self.assertEqual(ctx.exception.limit_kind, "daily")
        self.assertEqual(ctx.exception.retry_after, 3600)
        self.assertIn("daily", ctx.exception.message.lower())
        self.assertEqual(len(session.calls), 1)
        self.assertEqual(sleeps, [])

    def test_bad_json_raises_invalid_response(self):
        client, session = make_client([FakeResponse(status_code=200, invalid_json=True)])

        with self.assertRaises(WeatherInvalidResponse):
            client.fetch_hourly([SEATTLE])

        self.assertEqual(len(session.calls), 1)

    def test_server_error_raises_unavailable(self):
        client, session = make_client([FakeResponse(status_code=502, payload={})])

        with self.assertRaises(WeatherUnavailable):
            client.fetch_hourly([SEATTLE])

        self.assertEqual(len(session.calls), 1)

    def test_upstream_server_error_logs_status_without_proxy_token(self):
        token = "proxy-secret-token-value"
        client, session = make_client(
            [FakeResponse(status_code=502, payload={})],
            base_url="https://weather-proxy.example.workers.dev/v1/forecast",
            proxy_token=token,
        )

        with self.assertLogs("trips.services.weather", level="WARNING") as captured:
            with self.assertRaises(WeatherUnavailable):
                client.fetch_hourly([SEATTLE], forecast_hours=1)

        output = "\n".join(captured.output)
        self.assertEqual(len(session.calls), 1)
        self.assertIn("host=weather-proxy.example.workers.dev", output)
        self.assertIn("path=/v1/forecast", output)
        self.assertIn("status=502", output)
        self.assertNotIn(token, output)

    def test_request_exception_logs_sanitised_class_and_message(self):
        token = "proxy-secret-token-value"
        error = requests.ConnectionError(
            f"Failed to connect to https://weather-proxy.example.workers.dev/v1/forecast"
            f"?latitude=47.61&token={token} X-Proxy-Token: {token}"
        )
        client, session = make_client(
            [error],
            base_url="https://weather-proxy.example.workers.dev/v1/forecast",
            proxy_token=token,
        )

        with self.assertLogs("trips.services.weather", level="WARNING") as captured:
            with self.assertRaises(WeatherUnavailable):
                client.fetch_hourly([SEATTLE], forecast_hours=1)

        output = "\n".join(captured.output)
        self.assertEqual(len(session.calls), 1)
        self.assertIn("host=weather-proxy.example.workers.dev", output)
        self.assertIn("path=/v1/forecast", output)
        self.assertIn("exception=ConnectionError", output)
        self.assertNotIn(token, output)
        self.assertNotIn("latitude=47.61", output)
        self.assertNotIn("https://weather-proxy.example.workers.dev", output)

    def test_bad_request_raises_input_error(self):
        client, session = make_client([FakeResponse(status_code=400, payload={})])

        with self.assertRaises(WeatherInputError):
            client.fetch_hourly([SEATTLE])

        self.assertEqual(len(session.calls), 1)

    def test_wrong_entry_count_raises_invalid_response(self):
        # Asked for 2 coordinates, service returned 1.
        payload = [
            location_payload(
                47.59, -122.32, ["2026-12-16T13:00"], [5.2], [0.0], [0.0], [0.0]
            )
        ]
        client, _ = make_client([payload])

        with self.assertRaises(WeatherInvalidResponse):
            client.fetch_hourly([SEATTLE, PORTLAND])

    def test_missing_hourly_arrays_raise_invalid_response(self):
        client, _ = make_client([{"latitude": 47.6, "longitude": -122.3}])

        with self.assertRaises(WeatherInvalidResponse):
            client.fetch_hourly([SEATTLE])


class ForecastWindowTests(SimpleTestCase):
    def test_forecast_window_covers_departure_plus_48_hours(self):
        now = gmt(2026, 12, 16, 13, 20)
        departure = gmt(2026, 12, 19, 13)

        window = compute_forecast_window(departure, now=now)

        self.assertEqual(window.start_hour, gmt(2026, 12, 16, 13))
        # Departure + 48 hours is Dec 21 13:00, inclusive.
        self.assertEqual(window.end_hour, gmt(2026, 12, 21, 13))
        self.assertEqual(window.required_end, gmt(2026, 12, 21, 13))
        self.assertEqual(window.hours, 121)

    def test_forecast_window_rounds_required_end_up_to_full_hour(self):
        now = gmt(2026, 12, 16, 13, 20)
        departure = gmt(2026, 12, 19, 15, 30)

        window = compute_forecast_window(departure, now=now)

        self.assertEqual(window.required_end, gmt(2026, 12, 21, 15, 30))
        self.assertEqual(window.end_hour, gmt(2026, 12, 21, 16))
        # Dec 16 13:00 through Dec 21 16:00 inclusive = 124 hours.
        self.assertEqual(window.hours, 124)

    def test_forecast_window_uses_later_last_route_eta(self):
        now = gmt(2026, 12, 16, 13)
        departure = gmt(2026, 12, 19, 13)
        last_eta = gmt(2026, 12, 22, 2, 15)

        window = compute_forecast_window(
            departure, last_route_eta=last_eta, now=now
        )

        self.assertEqual(window.required_end, last_eta)
        self.assertEqual(window.end_hour, gmt(2026, 12, 22, 3))
        self.assertEqual(window.hours, 135)

    def test_forecast_window_covers_route_longer_than_48_hours(self):
        now = gmt(2026, 12, 16, 13)
        departure = gmt(2026, 12, 17, 8)
        last_eta = departure + timedelta(hours=60)

        window = compute_forecast_window(
            departure, last_route_eta=last_eta, now=now
        )

        self.assertEqual(window.required_end, last_eta)
        self.assertEqual(window.end_hour, last_eta)

    def test_forecast_window_allows_exact_16_day_horizon(self):
        now = gmt(2026, 12, 16, 13)
        departure = now + timedelta(hours=OPEN_METEO_MAX_FORECAST_HOURS - 1 - 48)

        window = compute_forecast_window(departure, now=now)

        self.assertEqual(window.hours, OPEN_METEO_MAX_FORECAST_HOURS)
        self.assertEqual(window.end_hour, now + timedelta(hours=383))

    def test_forecast_window_rejects_departure_beyond_16_day_horizon(self):
        now = gmt(2026, 12, 16, 13)
        departure = now + timedelta(hours=OPEN_METEO_MAX_FORECAST_HOURS - 48)

        with self.assertRaises(WeatherInputError) as ctx:
            compute_forecast_window(departure, now=now)

        message = ctx.exception.message
        self.assertIn("too far in the future", message)
        self.assertIn("384", message)
        self.assertIn("16 days", message)

    def test_forecast_window_rejects_last_eta_before_departure(self):
        now = gmt(2026, 12, 16, 13)
        departure = gmt(2026, 12, 17, 8)

        with self.assertRaises(WeatherInputError):
            compute_forecast_window(
                departure,
                last_route_eta=departure - timedelta(minutes=1),
                now=now,
            )

    def test_forecast_window_rejects_past_departure(self):
        now = gmt(2026, 12, 16, 13)

        with self.assertRaises(WeatherInputError) as ctx:
            compute_forecast_window(
                gmt(2026, 12, 16, 12, 59), now=now
            )

        self.assertIn("past", ctx.exception.message)

    def test_forecast_window_converts_offset_to_utc(self):
        now = gmt(2026, 12, 16, 13)
        departure = datetime(
            2026, 12, 19, 18, tzinfo=timezone(timedelta(hours=5))
        )

        window = compute_forecast_window(departure, now=now)

        # 18:00 at UTC+5 is 13:00 UTC.
        self.assertEqual(window.required_end, gmt(2026, 12, 21, 13))
        self.assertEqual(window.hours, 121)
