"""Historical dispatch semantics after selecting canonical spatial predicates."""
from pathlib import Path
import math
import random
import runpy
import unittest


MODULE = runpy.run_path(str(Path(__file__).with_name("entity-query-test.py")))["MODULE"]
reasons = MODULE["_entity_reasons"]


class SpatialPredicates(unittest.TestCase):
    def evaluate(self, row, **filters):
        return reasons(None, object(), row, {"tolerance": 0, **filters}, "context")

    def test_plane_distance_is_to_infinite_plane_and_unoriented(self):
        for normal in ([0, 0, 2], [0, 0, -2]):
            row = {"geometry": {"type": "Plane", "origin": [0, 0, 1], "normal": normal}}
            self.assertEqual(self.evaluate(row, position=[20, -50, 3], tolerance=2), [])
            self.assertEqual(self.evaluate(row, position=[20, -50, 3], tolerance=1.999), ["position"])

    def test_axis_distance_is_to_infinite_axis_not_cylinder_surface(self):
        for axis in ([0, 0, 2], [0, 0, -2]):
            row = {"geometry": {"type": "Cylinder", "origin": [0, 0, 0],
                                "axis": axis, "radius": 99}}
            self.assertEqual(self.evaluate(row, position=[3, 4, 100], tolerance=5), [])
            self.assertEqual(self.evaluate(row, position=[3, 4, 100], tolerance=4.999), ["position"])

    def test_point_and_box_fallback_and_unavailable_position(self):
        self.assertEqual(self.evaluate(
            {"geometry": {"type": "Point3D", "xyz": [1, 2, 3]}},
            position=[4, 6, 3], tolerance=5), [])
        row = {"boundingBox": {"min": [0, 0, 0], "max": [2, 4, 6]}}
        self.assertEqual(self.evaluate(row, position=[1, 2, 3]), [])
        self.assertEqual(self.evaluate({}, position=[0, 0, 0]), ["position unavailable"])

    def test_missing_geometry_direction_errors_are_preserved(self):
        for geometry, message in (
                ({"type": "Plane", "origin": [0, 0, 0]}, "Plane geometry is missing its normal"),
                ({"type": "Cylinder", "origin": [0, 0, 0]}, "Linear geometry is missing its direction")):
            with self.assertRaisesRegex(ValueError, message):
                self.evaluate({"geometry": geometry}, position=[0, 0, 0])

    def test_missing_box_and_level_semantics(self):
        box = {"min": [0, 0, 0], "max": [2, 4, 6]}
        self.assertEqual(self.evaluate({}, bbox={**box, "mode": "inside"}), ["bbox unavailable"])
        self.assertEqual(self.evaluate({}, level={"axis": "z", "value": (0, 0)}), ["level"])
        for at, value in (("min", 0), ("max", 6), ("center", 3)):
            self.assertEqual(self.evaluate(
                {"boundingBox": box}, level={"axis": "z", "at": at, "value": (value, value)}), [])
        self.assertEqual(self.evaluate(
            {"boundingBox": box}, level={"axis": "z", "value": (3, 3)}), [])

    def test_box_modes_keep_inclusive_tolerance(self):
        row = {"boundingBox": {"min": [0, 0, 0], "max": [1, 2, 3]}}
        self.assertEqual(self.evaluate(row, bbox={
            "min": [0, 0, 0], "max": [1, 2, 3], "mode": "inside"}), [])
        self.assertEqual(self.evaluate(row, bbox={
            "min": [1.5, 0, 0], "max": [2, 3, 4], "mode": "intersects"}, tolerance=0.5), [])
        self.assertEqual(self.evaluate(row, bbox={
            "min": [1.5001, 0, 0], "max": [2, 3, 4], "mode": "intersects"}, tolerance=0.5), ["bbox"])

    def test_selected_distance_helpers_match_independent_analytic_oracle(self):
        rng = random.Random(320)
        for _ in range(200):
            delta = [rng.uniform(-100, 100) for _ in range(3)]
            direction = [rng.uniform(-10, 10) for _ in range(3)]
            norm = math.sqrt(sum(value * value for value in direction))
            plane = abs(sum(a * b for a, b in zip(delta, direction))) / norm
            cross = [
                delta[1] * direction[2] - delta[2] * direction[1],
                delta[2] * direction[0] - delta[0] * direction[2],
                delta[0] * direction[1] - delta[1] * direction[0],
            ]
            axis = math.sqrt(sum(value * value for value in cross)) / norm
            self.assertTrue(math.isclose(
                MODULE["_entity_plane_position_distance"](delta, direction),
                plane, rel_tol=1e-12, abs_tol=1e-12))
            self.assertTrue(math.isclose(
                MODULE["_entity_axis_position_distance"](delta, direction),
                axis, rel_tol=1e-12, abs_tol=1e-12))
            self.assertEqual(
                MODULE["_entity_point_position_distance"](delta),
                math.dist([0, 0, 0], delta))

    def test_normalization_guards_remain_required(self):
        for symbol in ("_entity_plane_position_distance", "_entity_axis_position_distance"):
            for direction in ([0, 0, 0], [math.inf, 0, 0], [math.nan, 0, 0]):
                with self.assertRaisesRegex(ValueError, "zero or have non-finite magnitude"):
                    MODULE[symbol]([1, 2, 3], direction)


if __name__ == "__main__":
    unittest.main()
