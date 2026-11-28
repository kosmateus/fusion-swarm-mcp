"""Historical entity.find output contracts from entity.py at 95ce613d."""
from pathlib import Path
import runpy
import unittest


def unique(matches, label):
    if len(matches) != 1:
        raise ValueError(label)
    return matches[0]


class Context:
    def describe(self, entity):
        return {"legacy": entity}


class FindTest(unittest.TestCase):
    def setUp(self):
        self.matches = ["owned"]
        self.result = {
            "entities": [{"name": "owned", "frame": "root"}],
            "count": 1,
            **{
                key: key
                for key in (
                    "schemaVersion", "success", "status", "documentIdentity",
                    "units", "affected", "warnings", "method", "limitations",
                    "provenance",
                )
            },
        }
        namespace = {
            "_entity_query": lambda ctx, data: (self.matches, self.result),
            "_entity_json_object": lambda value, label: value,
            "_cad_unique": unique,
            "_cad_cast": lambda kind, value: value,
        }
        source = Path(__file__).resolve().parents[2] / "src/cad/methods/entity-find.py"
        exec(compile(source.read_text(), str(source), "exec"), namespace)
        self.find = lambda data: namespace["_entity_find"](Context(), data)

    def test_legacy_list(self):
        self.assertEqual(
            self.find({"kind": "body", "filters": {"name": "owned"}}),
            {"entities": [{"legacy": "owned"}], "count": 1},
        )

    def test_legacy_unique(self):
        self.assertEqual(self.find({"kind": "body", "unique": True}), {"legacy": "owned"})

    def test_unique_requires_exactly_one(self):
        for matches in ([], ["one", "two"]):
            self.matches = matches
            with self.assertRaisesRegex(ValueError, "Geometry search"):
                self.find({"kind": "body", "unique": True})

    def test_explicit_frame_keeps_query_envelope(self):
        result = self.find({"kind": "body", "frame": "root"})
        self.assertIs(result, self.result)
        self.assertEqual(result["operation"], "entity.find")

    def test_structured_radius_is_not_legacy(self):
        result = self.find({"kind": "face", "filters": {"radius": {"min": "1 mm"}}})
        self.assertIs(result, self.result)

    def test_modern_unique_promotes_envelope_into_entity(self):
        row = self.find({"kind": "body", "frame": "root", "unique": True})
        self.assertEqual(row["name"], "owned")
        self.assertEqual(row["operation"], "entity.find")
        self.assertEqual(row["documentIdentity"], "documentIdentity")
        self.assertNotIn("entities", row)
        self.assertNotIn("legacy", row)


class HistoricalQueryTests(unittest.TestCase):
    """GM03 oracle cases executed through the real migrated query and find."""

    def setUp(self):
        fixture = runpy.run_path(str(Path(__file__).with_name("entity-query-test.py")))
        self.ctx = fixture["Context"]()
        namespace = dict(fixture["MODULE"])
        source = Path(__file__).resolve().parents[2] / "src/cad/methods/entity-find.py"
        exec(compile(source.read_text(), str(source), "exec"), namespace)
        self.query = lambda **data: namespace["_entity_find"](
            self.ctx, {"schemaVersion": 1, "kind": "edge", **data}
        )

    def test_short_edge_intervals_antiparallel_axes_and_rejected_diagnostics(self):
        # entity_query_test.py:56 at 95ce613d; fixture has two, not three edges.
        result = self.query(
            filters={
                "length": {"max": "0.1 mm"},
                "radius": {"min": "2 mm", "max": "2 mm"},
                "axis": [0, 0, 3],
            },
            expect=1,
        )
        self.assertEqual(result["refs"], [self.ctx.ref(self.ctx.short)])
        self.assertEqual(result["statistics"]["length"]["mean"], 0.01)
        self.assertEqual(result["statistics"]["length"]["units"], "cm")
        self.assertEqual(result["candidateCount"], 2)
        self.assertEqual(result["rejected"][0]["reasons"], ["length"])
        self.assertEqual(result["documentIdentity"]["version"], 7)
        self.assertEqual(result["associativity"], "snapshot")
        self.assertEqual(result["operation"], "entity.find")

    def test_zero_multiple_expected_count_and_no_first_match(self):
        # entity_query_test.py:83 at 95ce613d.
        all_rows = self.query(expect=1)
        self.assertFalse(all_rows["success"])
        self.assertEqual(len(all_rows["ambiguous"]), 2)
        self.assertEqual(all_rows["count"], 2)
        for expected, success in [(0, True), ({"max": 1}, True), ({"min": 1}, False)]:
            result = self.query(filters={"length": "99 mm"}, expect=expected)
            self.assertEqual(result["success"], success)
            self.assertIsNone(result["statistics"]["length"]["sum"])
        with self.assertRaisesRegex(ValueError, "found 2"):
            self.query(unique=True)
        self.assertTrue(self.query(expect={"min": 2, "max": 3})["success"])

    def test_legacy_find_runs_the_same_query_not_a_substitute(self):
        fixture = runpy.run_path(str(Path(__file__).with_name("entity-query-test.py")))
        namespace = dict(fixture["MODULE"])
        source = Path(__file__).resolve().parents[2] / "src/cad/methods/entity-find.py"
        exec(compile(source.read_text(), str(source), "exec"), namespace)
        result = namespace["_entity_find"](
            self.ctx, {"kind": "edge", "filters": {"name": "short"}, "unique": True}
        )
        self.assertEqual(result, self.ctx.describe(self.ctx.short))
        self.assertNotIn("operation", result)


if __name__ == "__main__":
    unittest.main()
