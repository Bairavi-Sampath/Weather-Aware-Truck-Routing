import math
import threading

from django.core.cache import cache
from django.test import SimpleTestCase, override_settings

from trips.services import route_generator as generator
from trips.services.ors import OrsInputError, OrsNoRoute

ORIGIN = (47.60, -122.33)
DESTINATION = (45.50, -122.60)


def interpolate(first, second, max_step_m=250.0):
    distance = generator.haversine_m(first, second)
    steps = max(1, math.ceil(distance / max_step_m))
    return [
        (
            first[0] + (second[0] - first[0]) * index / steps,
            first[1] + (second[1] - first[1]) * index / steps,
        )
        for index in range(1, steps + 1)
    ]


def straight_line(coordinates):
    points = [tuple(coordinates[0])]
    indices = [0]
    for point in coordinates[1:]:
        points.extend(interpolate(points[-1], tuple(point)))
        indices.append(len(points) - 1)
    return points, indices


def make_route(points, waypoint_indices, duration_factor=1.0):
    legs = []
    steps = []
    elapsed_seconds = 0.0
    elapsed_distance_m = 0.0

    for leg_index, (start, end) in enumerate(
        zip(waypoint_indices, waypoint_indices[1:])
    ):
        leg_points = points[start : end + 1]
        leg_distance = generator.geometry_length_m(leg_points)
        leg_duration = (leg_distance / 24.0) * duration_factor
        step = {
            "leg_index": leg_index,
            "distance_m": leg_distance,
            "duration_seconds": leg_duration,
            "elapsed_seconds": elapsed_seconds,
            "elapsed_distance_m": elapsed_distance_m,
        }
        legs.append(
            {
                "index": leg_index,
                "distance_m": leg_distance,
                "duration_seconds": leg_duration,
                "start_elapsed_seconds": elapsed_seconds,
                "start_elapsed_distance_m": elapsed_distance_m,
                "steps": [step],
            }
        )
        steps.append(step)
        elapsed_seconds += leg_duration
        elapsed_distance_m += leg_distance

    return {
        "profile": "driving-hgv",
        "geometry": {
            "type": "LineString",
            "coordinates": [[lon, lat] for lat, lon in points],
        },
        "distance_m": elapsed_distance_m,
        "duration_seconds": elapsed_seconds,
        "way_points": list(waypoint_indices),
        "legs": legs,
        "steps": steps,
    }


def straight_responder(coordinates, call_index):
    points, indices = straight_line(coordinates)
    return make_route(points, indices)


def slow_responder(coordinates, call_index):
    points, indices = straight_line(coordinates)
    factor = 1.6 if len(coordinates) == 3 else 1.0
    return make_route(points, indices, duration_factor=factor)


def very_slow_responder(coordinates, call_index):
    points, indices = straight_line(coordinates)
    factor = 2.0 if len(coordinates) == 3 else 1.0
    return make_route(points, indices, duration_factor=factor)


def along_track_fraction(origin, waypoint, destination):
    points, _ = straight_line([origin, destination])
    cumulative = generator._cumulative_distances(points)
    nearest = min(
        range(len(points)),
        key=lambda index: generator.haversine_m(points[index], waypoint),
    )
    return cumulative[nearest] / cumulative[-1]


def position_aware_responder(coordinates, call_index):
    points, indices = straight_line(coordinates)
    if len(coordinates) != 3:
        return make_route(points, indices)
    origin, waypoint, destination = coordinates
    fraction = along_track_fraction(origin, waypoint, destination)
    factor = 1.6 if abs(fraction - 0.5) > 0.15 else 2.0
    return make_route(points, indices, duration_factor=factor)


def same_line_responder(coordinates, call_index):
    direct_points, direct_indices = straight_line([ORIGIN, DESTINATION])
    return make_route(direct_points, direct_indices)


def spur_responder(coordinates, call_index):
    if len(coordinates) != 3:
        return straight_responder(coordinates, call_index)

    origin, waypoint, destination = coordinates
    first_leg = [origin, *interpolate(origin, waypoint)[1:]]
    waypoint_index = len(first_leg) - 1
    first_length = generator.geometry_length_m(first_leg)
    back_point = generator.point_at_distance(
        first_leg,
        generator._cumulative_distances(first_leg),
        first_length - 2_500,
    )
    points = first_leg + [back_point, *interpolate(back_point, destination)]
    return make_route(points, [0, waypoint_index, len(points) - 1])


class FakeOrsClient:
    def __init__(self, responder=None, failure=None, snap_responder=None):
        self.responder = responder or straight_responder
        self.failure = failure
        self.snap_responder = snap_responder or default_snap
        self.calls = []
        self.snap_calls = []

    def snap(self, coordinates, *, radius_m=generator.SNAP_RADIUS_M):
        coordinates = [tuple(point) for point in coordinates]
        self.snap_calls.append({"coordinates": coordinates, "radius_m": radius_m})
        return self.snap_responder(coordinates, len(self.snap_calls))

    def directions_via(self, coordinates, load_lbs):
        coordinates = [tuple(point) for point in coordinates]
        self.calls.append({"coordinates": coordinates, "load_lbs": load_lbs})
        call_index = len(self.calls)
        if self.failure is not None:
            failure = self.failure(call_index, coordinates)
            if failure is not None:
                raise failure
        return self.responder(coordinates, call_index)


def default_snap(coordinates, call_index):
    return [
        {
            "lat": lat,
            "lon": lon,
            "name": None,
            "snapped_distance_m": 0.0,
        }
        for lat, lon in coordinates
    ]


def left_snap_fails(coordinates, call_index):
    results = []
    for lat, lon in coordinates:
        if client_side_is_left([ORIGIN, (lat, lon), DESTINATION]):
            results.append(None)
        else:
            results.append(
                {
                    "lat": lat,
                    "lon": lon,
                    "name": None,
                    "snapped_distance_m": 0.0,
                }
            )
    return results


def shifted_snap(coordinates, call_index):
    return [
        {
            "lat": lat + 0.01,
            "lon": lon,
            "name": "Test Road",
            "snapped_distance_m": 12.5,
        }
        for lat, lon in coordinates
    ]


class RouteGeneratorTestCase(SimpleTestCase):
    def setUp(self):
        cache.clear()

    def generate(self, client, *, load_lbs=40_000):
        return generator.generate_routes(
            ORIGIN,
            DESTINATION,
            load_lbs,
            client=client,
        )


class ThreeRouteTests(RouteGeneratorTestCase):
    def test_returns_direct_and_both_waypoint_routes(self):
        client = FakeOrsClient()

        result = self.generate(client)

        self.assertEqual([route["id"] for route in result["routes"]], ["A", "B", "C"])
        self.assertEqual(result["ors_calls_used"], 4)
        self.assertEqual(result["max_ors_calls"], generator.MAX_ORS_CALLS_PER_REQUEST)
        self.assertFalse(result["cache_hit"])
        self.assertEqual(result["warnings"], [])

        direct, left, right = result["routes"]
        self.assertEqual(direct["side"], None)
        self.assertEqual(left["side"], "left")
        self.assertEqual(right["side"], "right")
        self.assertEqual(len(left["waypoint"]), 2)
        self.assertGreater(left["offset"]["meters"], 0)
        self.assertEqual(left["offset"]["fraction"], right["offset"]["fraction"])
        self.assertFalse(direct["longer_alternative"])
        self.assertFalse(left["longer_alternative"])
        self.assertFalse(right["longer_alternative"])
        self.assertEqual(left["attempt_pass"], 1)
        self.assertEqual(right["attempt_pass"], 1)
        self.assertEqual(left["position_fraction"], 0.5)
        self.assertEqual(right["position_fraction"], 0.5)
        self.assertTrue(
            all(attempt["pass"] == 1 for attempt in result["attempts"])
        )

        self.assertEqual(len(direct["legs"]), 1)
        self.assertEqual(len(left["legs"]), 2)
        self.assertEqual(len(right["legs"]), 2)

        for route in result["routes"]:
            self.assertGreaterEqual(len(route["geometry"]["coordinates"]), 2)

    @override_settings(ORS_MAX_CONCURRENCY=2)
    def test_left_and_right_candidate_requests_run_in_parallel(self):
        barrier = threading.Barrier(2)
        client = FakeOrsClient()
        original = client.directions_via

        def concurrent_directions(coordinates, load_lbs):
            if len(coordinates) == 3:
                # Both sides of the first candidate round must be in flight
                # together; sequential calls would time out here.
                barrier.wait(timeout=2)
            return original(coordinates, load_lbs)

        client.directions_via = concurrent_directions

        result = self.generate(client)

        self.assertEqual([route["id"] for route in result["routes"]], ["A", "B", "C"])
        self.assertEqual(result["ors_calls_used"], 4)
        self.assertEqual(len(client.calls), 3)

    def test_waypoints_sit_on_opposite_sides_of_the_direct_route(self):
        client = FakeOrsClient()
        result = self.generate(client)

        direct, left, right = result["routes"]
        direct_points = [
            (lat, lon) for lon, lat in direct["geometry"]["coordinates"]
        ]
        midpoint, bearing, _ = generator.midpoint_and_bearing(direct_points)

        def side_of(route):
            point = (route["waypoint"]["lat"], route["waypoint"]["lon"])
            return generator.bearing_degrees(midpoint, point)

        left_bearing = side_of(left)
        right_bearing = side_of(right)
        expected_left = (bearing - 90) % 360
        expected_right = (bearing + 90) % 360

        self.assertLess(abs((left_bearing - expected_left + 180) % 360 - 180), 5)
        self.assertLess(abs((right_bearing - expected_right + 180) % 360 - 180), 5)

        for route in (left, right):
            point = (route["waypoint"]["lat"], route["waypoint"]["lon"])
            self.assertAlmostEqual(
                generator.haversine_m(midpoint, point),
                route["offset"]["meters"],
                delta=route["offset"]["meters"] * 0.02,
            )

    def test_leg_timings_are_joined_and_preserved(self):
        client = FakeOrsClient()

        result = self.generate(client)

        for route in result["routes"]:
            legs = route["legs"]
            self.assertEqual(
                route["steps"],
                [step for leg in legs for step in leg["steps"]],
            )
            running_seconds = 0.0
            for leg in legs:
                self.assertAlmostEqual(
                    leg["start_elapsed_seconds"], running_seconds, places=6
                )
                running_seconds += leg["duration_seconds"]
            self.assertAlmostEqual(running_seconds, route["duration_seconds"], places=6)

    def test_overlap_matrix_is_symmetric(self):
        client = FakeOrsClient()

        result = self.generate(client)

        routes = {route["id"]: route for route in result["routes"]}
        for first_id, first in routes.items():
            for second_id, second in routes.items():
                if first_id == second_id:
                    continue
                self.assertEqual(
                    first["overlap"]["with"][second_id],
                    second["overlap"]["with"][first_id],
                )
            self.assertEqual(
                first["overlap"]["max"],
                max(first["overlap"]["with"].values(), default=0.0),
            )
            self.assertEqual(first["overlap_ratio"], first["overlap"]["max"])


class RejectionTests(RouteGeneratorTestCase):
    def test_returns_only_direct_route_when_waypoints_have_no_route(self):
        client = FakeOrsClient(
            failure=lambda index, coordinates: (
                OrsNoRoute() if len(coordinates) == 3 else None
            )
        )

        result = self.generate(client)

        self.assertEqual([route["id"] for route in result["routes"]], ["A"])
        self.assertEqual(result["ors_calls_used"], generator.MAX_ORS_CALLS_PER_REQUEST)
        self.assertEqual(
            len(client.calls),
            1 + generator.MAX_CANDIDATE_DIRECTIONS,
        )
        self.assertEqual(len(client.snap_calls), 1)
        warning_text = " ".join(result["warnings"])
        self.assertIn("Only 1 valid route", warning_text)
        self.assertIn("no usable route", warning_text)
        self.assertIn("candidate routes", warning_text)
        self.assertTrue(
            all(
                attempt["status"] == "no_route"
                for attempt in result["attempts"]
                if attempt["status"] != "accepted"
            )
        )

    def test_second_pass_accepts_longer_alternatives_up_to_1_8x(self):
        client = FakeOrsClient(responder=slow_responder)

        result = self.generate(client)

        self.assertEqual([route["id"] for route in result["routes"]], ["A", "B", "C"])
        self.assertEqual(result["warnings"], [])
        direct, left, right = result["routes"]
        self.assertFalse(direct["longer_alternative"])
        self.assertTrue(left["longer_alternative"])
        self.assertTrue(right["longer_alternative"])
        self.assertEqual(left["label"], "Longer left alternative")
        self.assertEqual(right["label"], "Longer right alternative")
        self.assertEqual(left["attempt_pass"], 2)
        self.assertEqual(right["attempt_pass"], 2)
        self.assertGreater(left["duration_ratio"], generator.DURATION_LIMIT_FACTOR)
        self.assertLessEqual(
            left["duration_ratio"], generator.LONGER_DURATION_LIMIT_FACTOR
        )
        first_pass_rejections = [
            attempt
            for attempt in result["attempts"]
            if attempt["pass"] == 1 and attempt["status"] == "too_long"
        ]
        self.assertTrue(first_pass_rejections)
        self.assertTrue(
            all(
                attempt["duration_limit"] == generator.DURATION_LIMIT_FACTOR
                for attempt in first_pass_rejections
            )
        )
        reused = [attempt for attempt in result["attempts"] if attempt["reused"]]
        self.assertTrue(reused)
        self.assertEqual(len(client.calls), 1 + generator.FIRST_PASS_DIRECTIONS)

    def test_second_pass_uses_one_third_and_two_thirds_positions(self):
        client = FakeOrsClient(responder=position_aware_responder)

        result = self.generate(client)

        self.assertEqual(len(result["routes"]), 3)
        longer_routes = [
            route for route in result["routes"] if route["longer_alternative"]
        ]
        self.assertTrue(longer_routes)
        for route in longer_routes:
            self.assertGreater(
                abs(route["position_fraction"] - 0.5),
                0.1,
                "longer alternatives should come from non-midpoint positions",
            )
            self.assertTrue(
                any(
                    abs(route["position_fraction"] - position) < 0.01
                    for position in generator.SECOND_PASS_POSITIONS
                )
            )

    def test_second_pass_still_rejects_candidates_over_1_8x(self):
        client = FakeOrsClient(responder=very_slow_responder)

        result = self.generate(client)

        self.assertEqual([route["id"] for route in result["routes"]], ["A"])
        rejected = [
            attempt
            for attempt in result["attempts"]
            if attempt["status"] != "accepted"
        ]
        self.assertTrue(rejected)
        self.assertTrue(all(attempt["status"] == "too_long" for attempt in rejected))
        warning_text = " ".join(result["warnings"])
        self.assertIn("1.4x", warning_text)
        self.assertIn("1.8x", warning_text)

    def test_rejects_candidates_that_mostly_overlap_an_accepted_route(self):
        client = FakeOrsClient(responder=same_line_responder)

        result = self.generate(client)

        self.assertEqual(len(result["routes"]), 1)
        rejected = [attempt for attempt in result["attempts"] if attempt["status"] != "accepted"]
        self.assertTrue(rejected)
        self.assertTrue(all(attempt["status"] == "overlap" for attempt in rejected))
        self.assertTrue(
            all(attempt["overlap"] >= generator.OVERLAP_LIMIT for attempt in rejected)
        )
        self.assertIn("overlapped", " ".join(result["warnings"]))

    def test_rejects_candidates_with_an_out_and_back_spur(self):
        client = FakeOrsClient(responder=spur_responder)

        result = self.generate(client)

        self.assertEqual(len(result["routes"]), 1)
        rejected = [attempt for attempt in result["attempts"] if attempt["status"] != "accepted"]
        self.assertTrue(rejected)
        self.assertTrue(all(attempt["status"] == "spur" for attempt in rejected))
        self.assertIn("out-and-back", " ".join(result["warnings"]))

    def test_keeps_two_routes_when_one_side_cannot_snap(self):
        client = FakeOrsClient(snap_responder=left_snap_fails)

        result = self.generate(client)

        self.assertEqual([route["id"] for route in result["routes"]], ["A", "C"])
        warning_text = " ".join(result["warnings"])
        self.assertIn("Only 2 valid routes", warning_text)
        self.assertIn("no road within the snap radius", warning_text)
        self.assertTrue(
            any(attempt["status"] == "snap_failed" for attempt in result["attempts"])
        )
        self.assertEqual(len(client.calls), 2)

    def test_uses_snapped_coordinates_for_waypoint_requests(self):
        client = FakeOrsClient(snap_responder=shifted_snap)

        result = self.generate(client)

        self.assertEqual(len(result["routes"]), 3)
        self.assertEqual(len(client.calls), 3)
        for attempt in result["attempts"]:
            if attempt["status"] != "accepted":
                continue
            raw = attempt["raw_waypoint"]
            snapped = attempt["waypoint"]
            self.assertAlmostEqual(snapped["lat"], raw["lat"] + 0.01, places=6)
            self.assertAlmostEqual(snapped["lon"], raw["lon"], places=6)
        self.assertEqual(
            result["routes"][1]["snap"],
            {"name": "Test Road", "distance_m": 12.5},
        )


def client_side_is_left(coordinates):
    origin, waypoint, destination = coordinates
    latitude_scale = math.cos(math.radians(origin[0]))
    direct_lat = destination[0] - origin[0]
    direct_lon = (destination[1] - origin[1]) * latitude_scale
    waypoint_lat = waypoint[0] - origin[0]
    waypoint_lon = (waypoint[1] - origin[1]) * latitude_scale
    cross = direct_lat * waypoint_lon - direct_lon * waypoint_lat
    return cross < 0


class CacheTests(RouteGeneratorTestCase):
    def test_second_request_is_served_from_cache_without_ors_calls(self):
        client = FakeOrsClient()

        first = self.generate(client)
        second = self.generate(client)

        self.assertFalse(first["cache_hit"])
        self.assertTrue(second["cache_hit"])
        self.assertEqual(second["ors_calls_used"], 0)
        self.assertEqual(len(client.calls), 3)
        self.assertEqual(len(client.snap_calls), 1)
        self.assertEqual(
            [route["id"] for route in second["routes"]],
            [route["id"] for route in first["routes"]],
        )

    def test_different_load_does_not_reuse_cached_routes(self):
        client = FakeOrsClient()

        self.generate(client, load_lbs=40_000)
        self.generate(client, load_lbs=20_000)

        self.assertEqual(len(client.calls), 6)
        self.assertEqual(len(client.snap_calls), 2)


class InputValidationTests(RouteGeneratorTestCase):
    def test_rejects_identical_endpoints_before_calling_ors(self):
        client = FakeOrsClient()

        with self.assertRaises(OrsInputError):
            generator.generate_routes(ORIGIN, ORIGIN, 40_000, client=client)

        self.assertEqual(client.calls, [])

    def test_rejects_invalid_coordinates_before_calling_ors(self):
        client = FakeOrsClient()

        with self.assertRaises(OrsInputError):
            generator.generate_routes((95, 0), DESTINATION, 40_000, client=client)

        self.assertEqual(client.calls, [])

    def test_rejects_zero_load_before_calling_ors(self):
        client = FakeOrsClient()

        with self.assertRaises(OrsInputError):
            generator.generate_routes(ORIGIN, DESTINATION, 0, client=client)

        self.assertEqual(client.calls, [])


class GeometryTests(SimpleTestCase):
    def test_point_at_distance_interpolates_between_vertices(self):
        points = [(0.0, 0.0), (0.0, 0.01), (0.0, 0.02)]
        cumulative = generator._cumulative_distances(points)

        halfway = generator.point_at_distance(points, cumulative, cumulative[-1] / 2)

        self.assertAlmostEqual(halfway[0], 0.0, places=6)
        self.assertAlmostEqual(halfway[1], 0.01, places=6)

    def test_offset_waypoint_is_perpendicular_to_the_route(self):
        midpoint = (45.0, -122.0)
        offset_m = 5_000

        left = generator.offset_waypoint(midpoint, 0.0, offset_m, "left")
        right = generator.offset_waypoint(midpoint, 0.0, offset_m, "right")

        self.assertLess(left[1], midpoint[1])
        self.assertGreater(right[1], midpoint[1])
        self.assertAlmostEqual(generator.haversine_m(midpoint, left), offset_m, delta=5)
        self.assertAlmostEqual(generator.haversine_m(midpoint, right), offset_m, delta=5)

    def test_overlap_ratio_of_a_route_with_itself_is_one(self):
        points, _ = straight_line([ORIGIN, DESTINATION])

        self.assertAlmostEqual(generator.overlap_ratio(points, points), 1.0)

    def test_overlap_ratio_of_distant_routes_is_zero(self):
        first, _ = straight_line([ORIGIN, DESTINATION])
        second = [(lat, lon + 2.0) for lat, lon in first]

        self.assertEqual(generator.overlap_ratio(first, second), 0.0)


class CandidateSpecTests(SimpleTestCase):
    def test_second_pass_specs_cover_one_third_and_two_thirds(self):
        points, _ = straight_line([ORIGIN, DESTINATION])
        cumulative = generator._cumulative_distances(points)

        specs = generator.build_candidate_specs(
            points,
            cumulative,
            pass_number=2,
            positions=generator.SECOND_PASS_POSITIONS,
            fractions=(0.06,),
            duration_limit=generator.LONGER_DURATION_LIMIT_FACTOR,
            longer_alternative=True,
        )

        self.assertEqual(
            {spec["position_fraction"] for spec in specs},
            set(generator.SECOND_PASS_POSITIONS),
        )
        self.assertEqual(len(specs), 4)
        self.assertTrue(all(spec["longer_alternative"] for spec in specs))
        self.assertTrue(
            all(spec["duration_limit"] == generator.LONGER_DURATION_LIMIT_FACTOR for spec in specs)
        )
        self.assertEqual({spec["side"] for spec in specs}, {"left", "right"})
