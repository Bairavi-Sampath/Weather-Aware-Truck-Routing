from __future__ import annotations

import math
from collections.abc import Callable
from datetime import datetime, timedelta, timezone

from django.test import SimpleTestCase
from django.test.utils import override_settings

from trips.services.ors import METERS_PER_MILE
from trips.services.plan_sampling import (
    HEATMAP_MAX_POINTS,
    WEATHER_POINT_REUSE_RADIUS_MILES,
    PlanInputError,
    _new_weather_client,
    build_heatmap_points,
    build_plan_samples,
    build_route_checkpoints,
)
from trips.services.route_generator import destination_point, haversine_m
from trips.services.weather import WeatherInputError, WeatherPoint

ORIGIN = (47.60, -122.30)


def utc(year: int, month: int, day: int, hour: int, minute: int = 0) -> datetime:
    return datetime(year, month, day, hour, minute, tzinfo=timezone.utc)


def make_route(
    route_id: str,
    distance_miles: float,
    duration_seconds: float = 3600.0,
    *,
    steps: list[tuple[float, float]] | None = None,
    label: str | None = None,
    origin: tuple[float, float] = ORIGIN,
) -> dict:
    origin_lat, origin_lon = origin
    destination = destination_point(
        origin, 180.0, distance_miles * METERS_PER_MILE
    )
    distance_m = haversine_m(origin, destination)
    if steps is None:
        steps = [(1.0, duration_seconds)]

    step_records = []
    legs = []
    elapsed_seconds = 0.0
    elapsed_distance_m = 0.0
    for index, (fraction, step_duration) in enumerate(steps):
        step_distance = distance_m * fraction
        step_records.append(
            {
                "leg_index": 0,
                "distance_m": step_distance,
                "duration_seconds": step_duration,
                "elapsed_distance_m": elapsed_distance_m,
                "elapsed_seconds": elapsed_seconds,
            }
        )
        elapsed_distance_m += step_distance
        elapsed_seconds += step_duration
    legs.append(
        {
            "index": 0,
            "distance_m": distance_m,
            "duration_seconds": elapsed_seconds,
            "start_elapsed_seconds": 0.0,
            "start_elapsed_distance_m": 0.0,
            "steps": step_records,
        }
    )
    return {
        "id": route_id,
        "label": label or route_id,
        "profile": "driving-hgv",
        "geometry": {
            "type": "LineString",
            "coordinates": [
                [origin_lon, origin_lat],
                [destination[1], destination[0]],
            ],
        },
        "distance_m": distance_m,
        "distance_miles": round(distance_m / METERS_PER_MILE, 3),
        "duration_seconds": elapsed_seconds,
        "duration_minutes": round(elapsed_seconds / 60, 2),
        "legs": legs,
        "steps": step_records,
    }


def shift_route_east(route: dict, miles: float) -> dict:
    route = dict(route)
    shifted = []
    for lon, lat in route["geometry"]["coordinates"]:
        shifted.append(destination_point((lat, lon), 90.0, miles * METERS_PER_MILE))
    route["geometry"] = {
        "type": "LineString",
        "coordinates": [[lon, lat] for lat, lon in shifted],
    }
    return route


class FakeWeatherClient:
    def __init__(
        self,
        missing_predicate: Callable[[WeatherPoint, datetime], bool] | None = None,
    ) -> None:
        self.missing_predicate = missing_predicate
        self.fetch_calls: list[dict] = []
        self.weather_at_calls: list[tuple[WeatherPoint, datetime]] = []

    def fetch_hourly(
        self,
        coordinates,
        *,
        forecast_hours=None,
        forecast_window=None,
    ) -> list[WeatherPoint]:
        coordinates = [tuple(point) for point in coordinates]
        self.fetch_calls.append(
            {
                "coordinates": coordinates,
                "forecast_hours": forecast_hours,
                "forecast_window": forecast_window,
            }
        )
        return [
            WeatherPoint(latitude=latitude, longitude=longitude, hours=[])
            for latitude, longitude in coordinates
        ]

    def weather_at(
        self, point: WeatherPoint, target_time: datetime
    ) -> dict[str, float | None]:
        self.weather_at_calls.append((point, target_time))
        if self.missing_predicate is not None and self.missing_predicate(
            point, target_time
        ):
            return {
                "wind_speed_mph": None,
                "rain_inches": 0.0,
                "snowfall_inches": 0.0,
            }
        hour = target_time.astimezone(timezone.utc).hour
        return {
            "wind_speed_mph": 10.0 + hour,
            "rain_inches": 0.25,
            "snowfall_inches": 0.5,
        }


def total_unavailable_values(result: dict) -> int:
    count = 0
    for route in result["routes"]:
        for checkpoint in route["checkpoints"]:
            count += sum(
                1
                for key in ("wind_speed_mph", "rain_inches", "snowfall_inches")
                if checkpoint["weather"][key] is None
            )
    for point in result["heatmap_points"]:
        for hour in point["hourly"]:
            count += sum(
                1
                for key in ("wind_speed_mph", "rain_inches", "snowfall_inches")
                if hour[key] is None
            )
    return count


class CheckpointTests(SimpleTestCase):
    def test_checkpoints_include_start_destination_and_ownership_sums_to_route(self):
        route = make_route("A", 47.0, steps=[(0.5, 1800.0), (0.5, 3600.0)])
        departure = utc(2026, 12, 19, 13)

        result = build_route_checkpoints(route, departure, 10)

        checkpoints = result["checkpoints"]
        self.assertEqual(
            [checkpoint["distance_miles"] for checkpoint in checkpoints],
            [0.0, 10.0, 20.0, 30.0, 40.0, 47.0],
        )
        self.assertEqual(result["checkpoint_count"], 6)
        self.assertTrue(checkpoints[0]["is_start"])
        self.assertFalse(checkpoints[0]["is_destination"])
        self.assertTrue(checkpoints[-1]["is_destination"])
        self.assertFalse(checkpoints[-1]["is_start"])
        self.assertEqual(
            [round(checkpoint["owned_miles"], 6) for checkpoint in checkpoints],
            [5.0, 10.0, 10.0, 10.0, 8.5, 3.5],
        )
        self.assertAlmostEqual(
            sum(checkpoint["owned_miles"] for checkpoint in checkpoints),
            result["route_length_miles"],
            places=9,
        )
        self.assertAlmostEqual(
            sum(checkpoint["owned_miles"] for checkpoint in checkpoints),
            47.0,
            places=9,
        )
        self.assertAlmostEqual(result["owned_miles_total"], 47.0, places=9)
        # Each geometry-sampled checkpoint lies between start and destination.
        start = checkpoints[0]
        destination = checkpoints[-1]
        self.assertEqual(start["latitude"], route["geometry"]["coordinates"][0][1])
        self.assertEqual(destination["latitude"], route["geometry"]["coordinates"][1][1])
        for checkpoint in checkpoints[1:-1]:
            self.assertLess(checkpoint["latitude"], start["latitude"])
            self.assertGreater(checkpoint["latitude"], destination["latitude"])

    def test_eta_comes_from_ors_step_durations_and_crosses_midnight_in_utc(self):
        route = make_route("A", 40.0, steps=[(0.5, 1800.0), (0.5, 3600.0)])
        departure = utc(2026, 12, 16, 23, 30)

        result = build_route_checkpoints(route, departure, 10)

        checkpoints = result["checkpoints"]
        expected_elapsed = [0.0, 900.0, 1800.0, 3600.0, 5400.0]
        self.assertEqual(
            [checkpoint["elapsed_seconds"] for checkpoint in checkpoints],
            expected_elapsed,
        )
        expected_etas = [
            utc(2026, 12, 16, 23, 30),
            utc(2026, 12, 16, 23, 45),
            utc(2026, 12, 17, 0, 0),
            utc(2026, 12, 17, 0, 30),
            utc(2026, 12, 17, 1, 0),
        ]
        for checkpoint, expected_eta in zip(checkpoints, expected_etas):
            eta = datetime.fromisoformat(checkpoint["eta_utc"])
            self.assertEqual(eta.tzinfo, timezone.utc)
            self.assertEqual(eta, expected_eta)
        self.assertEqual(
            datetime.fromisoformat(result["last_eta_utc"]),
            utc(2026, 12, 17, 1, 0),
        )

    def test_interval_25_and_50_and_exact_multiple_destination_not_duplicated(self):
        route_100 = make_route("A", 100.0)
        result_25 = build_route_checkpoints(route_100, utc(2026, 12, 19, 13), 25)
        result_50 = build_route_checkpoints(route_100, utc(2026, 12, 19, 13), 50)
        self.assertEqual(
            [c["distance_miles"] for c in result_50["checkpoints"]],
            [0.0, 50.0, 100.0],
        )
        self.assertEqual(
            [c["distance_miles"] for c in result_25["checkpoints"]],
            [0.0, 25.0, 50.0, 75.0, 100.0],
        )
        for result in (result_25, result_50):
            self.assertAlmostEqual(
                sum(c["owned_miles"] for c in result["checkpoints"]),
                100.0,
                places=9,
            )

    def test_short_route_has_only_start_and_destination(self):
        route = make_route("A", 18.0)
        result = build_route_checkpoints(route, utc(2026, 12, 19, 13), 25)

        checkpoints = result["checkpoints"]
        self.assertEqual(len(checkpoints), 2)
        self.assertEqual(
            [round(c["distance_miles"], 6) for c in checkpoints], [0.0, 18.0]
        )
        self.assertEqual(
            [round(c["owned_miles"], 6) for c in checkpoints], [9.0, 9.0]
        )

    def test_invalid_interval_rejected(self):
        route = make_route("A", 40.0)
        for interval in (15, 0, "bad", True, None):
            with self.assertRaises(PlanInputError):
                build_route_checkpoints(route, utc(2026, 12, 19, 13), interval)


class HeatmapGeometryTests(SimpleTestCase):
    def test_heatmap_samples_centerline_and_about_25_miles_each_side(self):
        route = make_route("A", 25.0)
        origin = route["geometry"]["coordinates"][0]
        destination = route["geometry"]["coordinates"][1]
        origin_point = (origin[1], origin[0])
        destination_point_latlon = (destination[1], destination[0])

        points = build_heatmap_points([route])

        self.assertEqual(len(points), 10)  # 2 along-route positions x 5 bands
        self.assertTrue(all(point["route_ids"] == ["A"] for point in points))
        centers = (origin_point, destination_point_latlon)
        groups: dict[int, list[float]] = {0: [], 1: []}
        for point in points:
            distances = [
                haversine_m(center, (point["latitude"], point["longitude"]))
                / METERS_PER_MILE
                for center in centers
            ]
            nearest = 0 if distances[0] <= distances[1] else 1
            groups[nearest].append(distances[nearest])
        for distances in groups.values():
            distances.sort()
            # Centerline point plus two 12.5-mile and two 25-mile side points.
            self.assertEqual(len(distances), 5)
            self.assertAlmostEqual(distances[0], 0.0, places=5)
            self.assertAlmostEqual(distances[1], 12.5, places=2)
            self.assertAlmostEqual(distances[2], 12.5, places=2)
            self.assertAlmostEqual(distances[3], 25.0, places=2)
            self.assertAlmostEqual(distances[4], 25.0, places=2)

    def test_heatmap_dedupes_overlapping_routes_and_unions_route_ids(self):
        route_a = make_route("A", 60.0)
        route_b = shift_route_east(route_a, 1.0)
        route_b["id"] = "B"

        single = build_heatmap_points([route_a])
        combined = build_heatmap_points([route_a, route_b])

        self.assertEqual(len(combined), len(single))
        self.assertTrue(all(point["route_ids"] == ["A", "B"] for point in combined))
        # No near-duplicate pair survives the ~2-mile grid.
        for index, first in enumerate(combined):
            for second in combined[index + 1 :]:
                distance_miles = (
                    haversine_m(
                        (first["latitude"], first["longitude"]),
                        (second["latitude"], second["longitude"]),
                    )
                    / METERS_PER_MILE
                )
                self.assertGreater(distance_miles, 2.0)

    def test_heatmap_cap_is_80_and_selection_is_deterministic(self):
        route = make_route("A", 2000.0)
        first = build_heatmap_points([route])
        second = build_heatmap_points([route])

        self.assertEqual(len(first), HEATMAP_MAX_POINTS)
        self.assertEqual(len(first), 80)
        self.assertEqual(first, second)
        self.assertTrue(all(point["route_ids"] == ["A"] for point in first))

    def test_heatmap_invalid_inputs_rejected(self):
        route = make_route("A", 60.0)
        with self.assertRaises(PlanInputError):
            build_heatmap_points([])
        with self.assertRaises(PlanInputError):
            build_heatmap_points([route], along_spacing_miles=0)
        with self.assertRaises(PlanInputError):
            build_heatmap_points([route], dedupe_miles=0)
        with self.assertRaises(PlanInputError):
            build_heatmap_points([route], max_points=0)


class PlanSampleWeatherTests(SimpleTestCase):
    def test_plan_samples_attach_weather_and_49_hourly_values(self):
        route_a = make_route("A", 60.0, duration_seconds=3600.0)
        route_b = make_route("B", 40.0, duration_seconds=2400.0)
        departure = utc(2026, 12, 19, 13)
        now = utc(2026, 12, 16, 13)
        fake_weather = FakeWeatherClient()

        result = build_plan_samples(
            [route_a, route_b],
            departure,
            25,
            weather_client=fake_weather,
            now=now,
        )

        self.assertEqual(len(fake_weather.fetch_calls), 1)
        fetch_call = fake_weather.fetch_calls[0]
        window = fetch_call["forecast_window"]
        self.assertIsNotNone(window)
        self.assertEqual(window.start_hour, utc(2026, 12, 16, 13))
        self.assertEqual(window.end_hour, utc(2026, 12, 21, 13))
        self.assertEqual(window.hours, 121)
        coordinates = fetch_call["coordinates"]
        self.assertEqual(len(coordinates), len(set(coordinates)))

        self.assertEqual(result["departure_utc"], departure.isoformat())
        self.assertEqual(result["checkpoint_interval_miles"], 25)
        self.assertEqual(
            result["forecast_window"],
            {
                "start_utc": utc(2026, 12, 16, 13).isoformat(),
                "end_utc": utc(2026, 12, 21, 13).isoformat(),
                "hours": 121,
                "last_route_eta_utc": utc(2026, 12, 19, 14).isoformat(),
            },
        )
        self.assertEqual(len(result["routes"]), 2)
        self.assertEqual(result["routes"][0]["checkpoint_count"], 4)  # 0,25,50,60
        self.assertEqual(result["routes"][1]["checkpoint_count"], 3)  # 0,25,40
        self.assertEqual(result["routes"][0]["route_id"], "A")
        self.assertEqual(result["routes"][1]["route_id"], "B")

        reuse_limit_m = WEATHER_POINT_REUSE_RADIUS_MILES * METERS_PER_MILE + 1e-6
        fetched_coordinate_set = set(coordinates)
        for route in result["routes"]:
            for checkpoint in route["checkpoints"]:
                checkpoint_point = (
                    checkpoint["latitude"],
                    checkpoint["longitude"],
                )
                nearest_fetched_m = min(
                    haversine_m(checkpoint_point, fetched)
                    for fetched in fetched_coordinate_set
                )
                self.assertLessEqual(nearest_fetched_m, reuse_limit_m)
                self.assertEqual(
                    set(checkpoint["weather"]),
                    {"wind_speed_mph", "rain_inches", "snowfall_inches"},
                )
                self.assertTrue(checkpoint["weather_available"])
                self.assertNotIn("risk", checkpoint)

        heatmap_points = result["heatmap_points"]
        self.assertEqual(result["heatmap_point_count"], len(heatmap_points))
        self.assertLessEqual(len(heatmap_points), HEATMAP_MAX_POINTS)
        self.assertGreater(len(heatmap_points), 0)
        for point in heatmap_points:
            point_coordinates = (point["latitude"], point["longitude"])
            nearest_fetched_m = min(
                haversine_m(point_coordinates, fetched)
                for fetched in fetched_coordinate_set
            )
            self.assertLessEqual(nearest_fetched_m, reuse_limit_m)
            self.assertEqual(len(point["hourly"]), 49)
            self.assertEqual(
                [hour["offset_hours"] for hour in point["hourly"]],
                list(range(49)),
            )
            self.assertEqual(point["hourly"][0]["time_utc"], departure.isoformat())
            self.assertEqual(
                point["hourly"][48]["time_utc"],
                (departure + timedelta(hours=48)).isoformat(),
            )
            for hour in point["hourly"]:
                self.assertTrue(hour["weather_available"])
                for key in ("wind_speed_mph", "rain_inches", "snowfall_inches"):
                    self.assertIsNotNone(hour[key])

        # Weather lookups used checkpoint ETAs and every heatmap hour offset.
        heatmap_target_times = {
            target
            for _point, target in fake_weather.weather_at_calls
            if target >= departure and target <= departure + timedelta(hours=48)
        }
        self.assertIn(departure, heatmap_target_times)
        self.assertIn(departure + timedelta(hours=48), heatmap_target_times)

    def test_plan_samples_forecast_window_uses_later_last_route_eta(self):
        route = make_route("A", 60.0, steps=[(1.0, 60 * 3600.0)])
        departure = utc(2026, 12, 19, 13)
        now = utc(2026, 12, 16, 13)
        fake_weather = FakeWeatherClient()

        result = build_plan_samples(
            [route],
            departure,
            50,
            weather_client=fake_weather,
            now=now,
        )

        # Last route ETA is departure + 60h, later than departure + 48h.
        expected_last_eta = departure + timedelta(hours=60)
        self.assertEqual(
            result["forecast_window"]["last_route_eta_utc"],
            expected_last_eta.isoformat(),
        )
        self.assertEqual(
            result["forecast_window"]["end_utc"], expected_last_eta.isoformat()
        )
        window = fake_weather.fetch_calls[0]["forecast_window"]
        self.assertEqual(window.end_hour, expected_last_eta)
        self.assertEqual(window.required_end, expected_last_eta)

    def test_plan_samples_reuse_nearby_weather_coordinates(self):
        route_a = make_route("A", 60.0, duration_seconds=3600.0)
        route_b = shift_route_east(route_a, 3.0)
        route_b["id"] = "B"
        departure = utc(2026, 12, 19, 13)
        fake_weather = FakeWeatherClient()

        result = build_plan_samples(
            [route_a, route_b],
            departure,
            25,
            weather_client=fake_weather,
            now=utc(2026, 12, 16, 13),
        )

        self.assertEqual(len(fake_weather.fetch_calls), 1)
        coordinates = fake_weather.fetch_calls[0]["coordinates"]
        total_points = sum(
            route["checkpoint_count"] for route in result["routes"]
        ) + result["heatmap_point_count"]
        self.assertLess(len(coordinates), total_points)
        self.assertEqual(len(coordinates), len(set(coordinates)))

        # Every checkpoint and heatmap coordinate maps to a fetched weather
        # point no farther away than the configured reuse radius.
        fetched_points = list(coordinates)
        reuse_limit_m = WEATHER_POINT_REUSE_RADIUS_MILES * METERS_PER_MILE + 1e-6
        for route in result["routes"]:
            for checkpoint in route["checkpoints"]:
                point = (checkpoint["latitude"], checkpoint["longitude"])
                self.assertLessEqual(
                    min(haversine_m(point, fetched) for fetched in fetched_points),
                    reuse_limit_m,
                )
        for point in result["heatmap_points"]:
            coordinate = (point["latitude"], point["longitude"])
            self.assertLessEqual(
                min(haversine_m(coordinate, fetched) for fetched in fetched_points),
                reuse_limit_m,
            )

    def test_plan_samples_reject_departure_beyond_forecast_limit_before_fetch(self):
        route = make_route("A", 60.0)
        now = utc(2026, 12, 16, 13)
        departure = now + timedelta(days=20)
        fake_weather = FakeWeatherClient()

        with self.assertRaises(WeatherInputError) as ctx:
            build_plan_samples(
                [route],
                departure,
                25,
                weather_client=fake_weather,
                now=now,
            )

        self.assertIn("16 days", ctx.exception.message)
        self.assertIn("384", ctx.exception.message)
        self.assertEqual(fake_weather.fetch_calls, [])

    def test_plan_samples_keep_missing_weather_unavailable_never_zero(self):
        route = make_route("A", 25.0, duration_seconds=3600.0)
        departure = utc(2026, 12, 19, 13)
        missing_time = departure + timedelta(hours=1)
        fake_weather = FakeWeatherClient(
            missing_predicate=lambda _point, target: target == missing_time
        )

        result = build_plan_samples(
            [route],
            departure,
            25,
            weather_client=fake_weather,
            now=utc(2026, 12, 16, 13),
        )

        destination = result["routes"][0]["checkpoints"][-1]
        self.assertEqual(destination["eta_utc"], missing_time.isoformat())
        self.assertIsNone(destination["weather"]["wind_speed_mph"])
        self.assertEqual(destination["weather"]["rain_inches"], 0.0)
        self.assertEqual(destination["weather"]["snowfall_inches"], 0.0)
        self.assertFalse(destination["weather_available"])

        point = result["heatmap_points"][0]
        self.assertEqual(len(point["hourly"]), 49)
        missing_hour = point["hourly"][1]
        self.assertEqual(missing_hour["offset_hours"], 1)
        self.assertIsNone(missing_hour["wind_speed_mph"])
        self.assertEqual(missing_hour["rain_inches"], 0.0)
        self.assertEqual(missing_hour["snowfall_inches"], 0.0)
        self.assertFalse(missing_hour["weather_available"])
        self.assertTrue(point["hourly"][0]["weather_available"])
        self.assertEqual(total_unavailable_values(result), 1 + len(result["heatmap_points"]))

    def test_plan_samples_validate_inputs(self):
        route = make_route("A", 60.0)
        departure = utc(2026, 12, 19, 13)
        with self.assertRaises(PlanInputError):
            build_plan_samples([], departure, 25, weather_client=FakeWeatherClient())
        with self.assertRaises(PlanInputError):
            build_plan_samples(
                [route], "not-a-date", 25, weather_client=FakeWeatherClient()
            )
        with self.assertRaises(PlanInputError):
            build_plan_samples(
                [route], departure, 15, weather_client=FakeWeatherClient()
            )


class WeatherClientFactoryTests(SimpleTestCase):
    @override_settings(
        WEATHER_BASE_URL="https://weather-proxy.example.workers.dev",
        WEATHER_PROXY_TOKEN="proxy-secret",
    )
    def test_new_weather_client_uses_proxy_base_url_and_token(self):
        client = _new_weather_client()

        self.assertEqual(
            client._base_url, "https://weather-proxy.example.workers.dev"
        )
        self.assertEqual(client._headers()["X-Proxy-Token"], "proxy-secret")

    @override_settings(
        WEATHER_BASE_URL="https://api.open-meteo.com/v1/forecast",
        WEATHER_PROXY_TOKEN="",
    )
    def test_new_weather_client_omits_token_for_direct_local_use(self):
        client = _new_weather_client()

        self.assertEqual(
            client._base_url, "https://api.open-meteo.com/v1/forecast"
        )
        self.assertNotIn("X-Proxy-Token", client._headers())
