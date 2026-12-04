"""Offline behavioral checks for the method-owned entity.inspect profile handlers."""

import unittest
from pathlib import Path
from types import SimpleNamespace


ROOT = Path(__file__).resolve().parents[2]
SOURCE = ROOT / "src/cad/methods/entity-inspect.py"


class Context:
    def __init__(self, entity):
        self.entity = entity
        self.calls = []

    def assert_identity(self):
        self.calls.append("identity")

    def resolve(self, reference, kind):
        self.calls.append(("resolve", reference, kind))
        return self.entity

    def ref(self, entity):
        self.calls.append(("ref", entity))
        return {"kind": "component", "name": "root"}


def _component_snapshot(component, reference):
    return {"reference": reference, "objectType": component.objectType}


def _body_snapshot(body, reference):
    return {"reference": reference, "objectType": body.objectType}


def _load_handlers():
    namespace = {
        "_cad_cast": lambda _type, value: value,
        "_cad_entity_component_box_snapshot": _component_snapshot,
        "_cad_entity_native_body_snapshot": _body_snapshot,
    }
    exec(compile(SOURCE.read_text(), str(SOURCE), "exec"), namespace)
    return namespace


def _component(**overrides):
    values = {
        "objectType": "adsk::fusion::Component",
        "isValid": True,
        "boundingBox": SimpleNamespace(
            objectType="adsk::core::BoundingBox3D"
        ),
    }
    values.update(overrides)
    return SimpleNamespace(**values)


class EntityInspectProfileTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.handlers = _load_handlers()

    def test_root_component_observation_guards_shape_and_document(self):
        root = _component()
        ctx = Context(root)
        document = SimpleNamespace(
            name="Pinned fixture", creationId="entity-inspect-fixture"
        )
        actual = self.handlers["_entity_inspect_component_shape"](
            ctx, document, root, {"kind": "component", "name": "root"}
        )
        self.assertEqual(
            actual,
            {
                "version": 1,
                "document": {
                    "name": "Pinned fixture",
                    "creationId": "entity-inspect-fixture",
                },
                "shape": {
                    "objectType": "adsk::fusion::Component",
                    "isValid": True,
                    "boundingBoxObjectType": "adsk::core::BoundingBox3D",
                    "absentOptionalMembers": [
                        "isVisible",
                        "isSolid",
                        "isSuppressed",
                        "errorOrWarningMessage",
                        "healthState",
                        "geometry",
                        "area",
                        "volume",
                        "length",
                    ],
                },
            },
        )
        self.assertEqual(
            ctx.calls,
            [
                "identity",
                "identity",
            ],
        )

    def test_component_observation_rejects_non_root_and_shape_drift(self):
        root = _component()
        ctx = Context(root)
        document = SimpleNamespace(name="Pinned fixture", creationId="cid")
        with self.assertRaisesRegex(ValueError, "root component"):
            self.handlers["_entity_inspect_component_shape"](
                ctx, document, root, {"kind": "component", "name": "Part"}
            )
        with self.assertRaisesRegex(ValueError, "root component"):
            self.handlers["_entity_inspect_component"](
                ctx, root, {"kind": "component", "name": "Part"}
            )

        for changed in (
            _component(isValid=1),
            _component(isVisible=True),
            _component(
                boundingBox=SimpleNamespace(objectType="adsk::core::Point3D")
            ),
            _component(geometry=object()),
        ):
            with self.subTest(changed=changed), self.assertRaises(ValueError):
                self.handlers["_entity_inspect_component_shape"](
                    Context(changed),
                    document,
                    changed,
                    {"kind": "component", "name": "root"},
                )

    def test_final_profiles_use_only_their_canonical_snapshot(self):
        component = _component()
        component_context = Context(component)
        component_result = self.handlers["_entity_inspect_component"](
            component_context, component, {"kind": "component", "name": "root"}
        )
        self.assertEqual(
            component_result,
            {
                "reference": {"kind": "component", "name": "root"},
                "objectType": "adsk::fusion::Component",
            },
        )
        self.assertEqual(
            component_context.calls,
            [
                "identity",
                "identity",
            ],
        )

        body = SimpleNamespace(objectType="adsk::fusion::BRepBody")
        body_context = Context(body)
        body_result = self.handlers["_entity_inspect_body"](
            body_context, body
        )
        self.assertEqual(
            body_result,
            {
                "reference": {"kind": "component", "name": "root"},
                "objectType": "adsk::fusion::BRepBody",
            },
        )
        self.assertEqual(
            body_context.calls,
            [
                "identity",
                ("ref", body),
                "identity",
            ],
        )


if __name__ == "__main__":
    unittest.main()
