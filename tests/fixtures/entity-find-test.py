"""Historical entity.find output contracts from entity.py at 95ce613d."""
from pathlib import Path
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


if __name__ == "__main__":
    unittest.main()
