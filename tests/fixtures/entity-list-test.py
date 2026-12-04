"""Run entity.list against an independent pinned semantic oracle."""

import builtins
import json
from pathlib import Path
import sys
import types
import unittest


ROOT = Path(__file__).resolve().parents[2]
ORACLE = json.loads(
    (ROOT / "tests/fixtures/entity-list-oracle.json").read_text()
)
SOURCE = ROOT / "src/cad/methods/entity-list.py"
CONTEXT_SOURCE = ROOT / "src/cad/methods/shared/entity-context.py"


class FixtureContext:
    def __init__(self, case):
        self.case = case
        self.events = []

    def _scope(self, data):
        self.events.append(["scope", data])
        if "scopeError" in self.case:
            raise ValueError(self.case["scopeError"]["message"])
        if "scope" not in self.case:
            raise AssertionError("scope called for invalid input")
        return tuple(self.case["scope"])

    def _entities(self, kind, component, occurrence):
        self.events.append(["entities", kind, component, occurrence])
        if kind != self.case.get("kind"):
            raise AssertionError("kind differs from the pinned input")
        if component != self.case.get("scope", [None, None])[0]:
            raise AssertionError("component differs from the pinned scope")
        if occurrence != self.case.get("scope", [None, None])[1]:
            raise AssertionError("occurrence differs from the pinned scope")
        if "error" in self.case:
            error = self.case["error"]
            if error["type"] == "ValueError" and error["message"].startswith(
                "Unsupported kind:"
            ):
                raise ValueError(error["message"])
        return list(self.case.get("entities", []))

    def describe(self, entity):
        self.events.append(["describe", entity])
        return {"kind": entity.split("-")[0], "name": entity}


def load_handler():
    namespace = {"CadContext": object}
    source = SOURCE.read_text()
    exec(compile(source, str(SOURCE), "exec"), namespace)
    return namespace["entity_list"]


class SDKEntity:
    def __init__(self, kind, name):
        self.objectType = "adsk::fusion::" + kind
        self.name = name


class Collection:
    def __init__(self, values=()):
        self.values = list(values)

    @property
    def count(self):
        return len(self.values)

    def item(self, index):
        return self.values[index]


class EntityListOracleTests(unittest.TestCase):
    def test_pinned_cases(self):
        handler = load_handler()
        for case in ORACLE["cases"]:
            with self.subTest(case=case["name"]):
                context = FixtureContext(case)
                expected_error = case.get("error", case.get("scopeError"))
                if expected_error is not None:
                    error_type = getattr(builtins, expected_error["type"])
                    with self.assertRaises(error_type) as raised:
                        handler(context, case["data"])
                    self.assertEqual(
                        str(raised.exception), expected_error["message"]
                    )
                else:
                    self.assertEqual(handler(context, case["data"]), case["result"])
                self.assertEqual(context.events, case["events"])

    def test_optional_fields_are_not_prevalidated(self):
        handler = load_handler()
        case = {
            "data": {"component": 17},
            "scope": ["default-component", None],
            "kind": None,
            "entities": [],
            "events": [
                ["scope", {"component": 17}],
                ["entities", None, "default-component", None],
            ],
        }
        context = FixtureContext(case)
        self.assertEqual(handler(context, case["data"]), {"entities": []})
        self.assertEqual(context.events, case["events"])


class EntityEnumerationTests(unittest.TestCase):
    def setUp(self):
        adsk = types.ModuleType("adsk")
        adsk.__path__ = []
        adsk.core = types.ModuleType("adsk.core")
        adsk.fusion = types.ModuleType("adsk.fusion")
        adsk.core.Base = SDKEntity
        sys.modules.update(
            {"adsk": adsk, "adsk.core": adsk.core, "adsk.fusion": adsk.fusion}
        )

        self.root = self.component("Root")
        self.child = self.component("Part")
        body = SDKEntity("BRepBody", "body-a")
        body.parentComponent = self.root
        body.faces = Collection([SDKEntity("BRepFace", "face-a")])
        body.edges = Collection([SDKEntity("BRepEdge", "edge-a")])
        body.vertices = Collection([SDKEntity("BRepVertex", "vertex-a")])
        self.root.bRepBodies = Collection([body])
        sketch = SDKEntity("Sketch", "sketch-a")
        sketch.parentComponent = self.root
        sketch.profiles = Collection([SDKEntity("Profile", "profile-a")])
        sketch.sketchPoints = Collection([SDKEntity("SketchPoint", "sketch-point-a")])
        self.root.sketches = Collection([sketch])
        self.root.features = Collection([SDKEntity("ExtrudeFeature", "feature-a")])
        self.root.constructionPlanes = Collection(
            [SDKEntity("ConstructionPlane", "plane-a")]
        )
        self.root.constructionAxes = Collection(
            [SDKEntity("ConstructionAxis", "axis-a")]
        )
        self.root.constructionPoints = Collection(
            [SDKEntity("ConstructionPoint", "construction-point-a")]
        )
        self.occurrence = SDKEntity("Occurrence", "Part:1")
        self.occurrence.component = self.child
        self.root.allOccurrences = Collection([self.occurrence])
        self.design = types.SimpleNamespace(
            rootComponent=self.root,
            parentDocument=None,
            allComponents=Collection([self.root, self.child]),
            allParameters=Collection([SDKEntity("UserParameter", "parameter-a")]),
        )
        self.doc = types.SimpleNamespace(
            creationId="entity-list-doc", isValid=True
        )
        self.design.parentDocument = self.doc

        namespace = {}
        exec(
            compile(CONTEXT_SOURCE.read_text(), str(CONTEXT_SOURCE), "exec"),
            namespace,
        )
        self.context = namespace["CadContext"](
            self.doc,
            self.design,
            lambda context, reference, kind: None,
            lambda context, entity: {},
        )

    def component(self, name):
        component = SDKEntity("Component", name)
        component.bRepBodies = Collection()
        component.sketches = Collection()
        component.features = Collection()
        component.constructionPlanes = Collection()
        component.constructionAxes = Collection()
        component.constructionPoints = Collection()
        component.allOccurrences = Collection()
        return component

    def test_every_declared_kind_uses_its_canonical_collection_and_order(self):
        declared_kinds = {
            None,
            "component",
            "occurrence",
            "body",
            "sketch",
            "feature",
            "face",
            "edge",
            "vertex",
            "profile",
            "plane",
            "axis",
            "point",
            "parameter",
        }
        cases = ORACLE["enumerationCases"]
        self.assertEqual({case["kind"] for case in cases}, declared_kinds)
        for case in cases:
            with self.subTest(kind=case["kind"]):
                entities = self.context.entities(
                    case["kind"], self.root, None
                )
                self.assertEqual(
                    [entity.name for entity in entities], case["names"]
                )

    def test_occurrence_context_returns_proxies_in_collection_order(self):
        native = self.root.bRepBodies.item(0)
        proxy = SDKEntity("BRepBody", "body-proxy")
        proxy.nativeObject = native
        proxy.assemblyContext = self.occurrence
        native.createForAssemblyContext = lambda occurrence: (
            proxy if occurrence is self.occurrence else None
        )
        self.assertEqual(
            self.context.entities("body", self.root, self.occurrence), [proxy]
        )

    def test_scope_resolves_component_then_occurrence_and_rejects_mismatch(self):
        calls = []
        references = {
            ("Root", "component"): self.root,
            ("Part", "component"): self.child,
            ("Part:1", "occurrence"): self.occurrence,
        }
        self.context.resolve = lambda ref, kind=None: (
            calls.append((ref, kind)),
            references[(ref, kind)],
        )[1]

        self.assertEqual(self.context._scope({}), (self.root, None))
        self.assertEqual(
            self.context._scope({"component": "Part"}),
            (self.child, None),
        )
        self.assertEqual(
            self.context._scope({"occurrence": "Part:1"}),
            (self.child, self.occurrence),
        )
        self.assertEqual(
            self.context._scope(
                {"component": "Part", "occurrence": "Part:1"}
            ),
            (self.child, self.occurrence),
        )
        self.assertEqual(
            calls,
            [
                ("Part", "component"),
                ("Part:1", "occurrence"),
                ("Part", "component"),
                ("Part:1", "occurrence"),
            ],
        )

        calls.clear()
        with self.assertRaisesRegex(
            ValueError, "^Component and occurrence contexts disagree$"
        ):
            self.context._scope({"component": "Root", "occurrence": "Part:1"})
        self.assertEqual(
            calls,
            [("Root", "component"), ("Part:1", "occurrence")],
        )

    def test_document_identity_and_design_ownership_are_guarded(self):
        self.context.assert_identity()

        self.doc.creationId = "replacement-document"
        with self.assertRaisesRegex(RuntimeError, "identity changed"):
            self.context.assert_identity()

        self.doc.creationId = "entity-list-doc"
        self.doc.isValid = False
        with self.assertRaisesRegex(RuntimeError, "identity changed"):
            self.context.assert_identity()

        self.doc.isValid = True
        self.design.parentDocument = object()
        with self.assertRaisesRegex(RuntimeError, "Design no longer belongs"):
            self.context.assert_identity()


if __name__ == "__main__":
    unittest.main()
