"""Offline behavioral fixture for the section.view SDK boundary."""

import json
import runpy
import unittest
from pathlib import Path


ROOT = Path(__file__).resolve().parents[1]
ORACLE = json.loads(
    (ROOT / "tests/fixtures/cad-section-view-oracle.json").read_text(
        encoding="utf-8"
    )
)
EVENTS: list[str] = []


class Items:
    def __init__(self, values=()):
        self.values = list(values)

    @property
    def count(self):
        return len(self.values)

    def item(self, index):
        return self.values[index]


class Entity:
    def __init__(self, kind, name, token, visible=True):
        self.objectType = "adsk::fusion::" + kind
        self.name = name
        self.entityToken = token
        self._is_light_bulb_on = visible
        self.analyses = None

    @property
    def isLightBulbOn(self):
        EVENTS.append("read-section-light-bulb")
        return self._is_light_bulb_on

    @isLightBulbOn.setter
    def isLightBulbOn(self, value):
        EVENTS.append("write-section-light-bulb:" + str(value))
        self._is_light_bulb_on = value

    @property
    def isVisible(self):
        EVENTS.append("read-section-visibility")
        return self._is_light_bulb_on and self.analyses.isLightBulbOn


class Analyses:
    def __init__(self, sections, is_light_bulb_on):
        self.sectionAnalyses = sections
        self._is_light_bulb_on = is_light_bulb_on

    @property
    def isLightBulbOn(self):
        EVENTS.append("read-analyses-light-bulb")
        return self._is_light_bulb_on

    @isLightBulbOn.setter
    def isLightBulbOn(self, value):
        EVENTS.append("write-analyses-light-bulb:" + str(value))
        self._is_light_bulb_on = value


class Sections(Items):
    def __init__(self, values=(), *, create=True, add=True):
        super().__init__(values)
        if create:
            self.createInput = self._create_input
        if add:
            self.add = self._add

    def _create_input(self, plane, offset):
        EVENTS.append("create-input:" + plane.entityToken + ":" + str(offset))
        return {"plane": plane, "offset": offset}

    def _add(self, section_input):
        EVENTS.append("add-section")
        section = Entity("SectionAnalysis", "Section", "section-token", False)
        section.analyses = self.analyses
        self.values.append(section)
        return section


class Context:
    def __init__(self, analyses, plane=None):
        self.design = type("Design", (), {"analyses": analyses})()
        self.plane = plane
        self.resolved = []
        self.lengths = []
        self.refs = []

    def resolve(self, reference):
        EVENTS.append("resolve-plane")
        self.resolved.append(reference)
        return self.plane

    def length(self, expression):
        EVENTS.append("evaluate-offset:" + str(expression))
        self.lengths.append(expression)
        return -0.2

    def ref(self, entity):
        EVENTS.append("read-section-ref")
        self.refs.append(entity)
        return {
            "token": entity.entityToken,
            "kind": entity.objectType.split("::")[-1],
            "name": entity.name,
        }


def cad_items(collection):
    if isinstance(collection, (list, tuple)):
        return list(collection)
    return [collection.item(index) for index in range(collection.count)]


def cad_kind(entity):
    return {
        "ConstructionPlane": "plane",
        "BRepFace": "face",
    }.get(entity.objectType.split("::")[-1], entity.objectType.split("::")[-1])


def cad_unique(entities, label):
    unique = []
    for entity in entities:
        if not any(entity == other for other in unique):
            unique.append(entity)
    if len(unique) != 1:
        raise ValueError("%s: expected one match, found %d" % (label, len(unique)))
    return unique[0]


def cad_require_result(result, operation):
    if result is None or result is False:
        raise RuntimeError(
            operation + " failed; inspect the document for partial changes"
        )
    return result


HANDLERS = runpy.run_path(
    ROOT / "src/cad/methods/section-view.py",
    init_globals={
        "_cad_items": cad_items,
        "_cad_kind": cad_kind,
        "_cad_unique": cad_unique,
        "_cad_require_result": cad_require_result,
    },
)

def create(ctx, data):
    return HANDLERS["_section_view_create"](
        ctx, ctx.design, ctx.resolve, data
    )


class SectionViewContractTests(unittest.TestCase):
    def setUp(self):
        EVENTS.clear()

    def test_create_returns_real_section_and_does_not_enable_analyses(self):
        sections = Sections()
        analyses = Analyses(sections, is_light_bulb_on=False)
        sections.analyses = analyses
        plane = Entity("ConstructionPlane", "XZ", "plane-token")
        ctx = Context(analyses, plane)

        result = create(
            ctx,
            {
                "mode": "create",
                "name": "Cut",
                "plane": {"kind": "plane", "token": "plane-token"},
                "offset": "-2 mm",
            },
        )

        self.assertEqual(result["representation"], ORACLE["representation"])
        self.assertEqual(result["ref"], ORACLE["createdRef"])
        self.assertEqual(
            result["previousVisibility"], ORACLE["createPreviousVisibility"]
        )
        self.assertIs(result["isVisible"], ORACLE["createIsVisible"])
        self.assertEqual(result["limitations"], ORACLE["limitations"])
        self.assertEqual(ctx.resolved, [{"kind": "plane", "token": "plane-token"}])
        self.assertEqual(ctx.lengths, ["-2 mm"])
        self.assertEqual(len(sections.values), 1)
        self.assertFalse(analyses._is_light_bulb_on)
        self.assertEqual(
            EVENTS,
            [
                "resolve-plane",
                "evaluate-offset:-2 mm",
                "create-input:plane-token:-0.2",
                "add-section",
                "read-section-ref",
                "read-section-light-bulb",
                "read-analyses-light-bulb",
                "write-section-light-bulb:True",
                "read-section-ref",
                "read-section-visibility",
                "read-analyses-light-bulb",
            ],
        )

    def test_create_rejects_context_without_length_before_section_mutation(self):
        sections = Sections()
        analyses = Analyses(sections, is_light_bulb_on=False)
        sections.analyses = analyses
        plane = Entity("ConstructionPlane", "XZ", "plane-token")

        class RuntimeCadContextWithoutLength:
            def __init__(self):
                self.design = type("Design", (), {"analyses": analyses})()
                self.resolved = []

            def resolve(self, reference):
                EVENTS.append("resolve-plane")
                self.resolved.append(reference)
                return plane

            def ref(self, entity):
                raise AssertionError("section reference is not reached")

        ctx = RuntimeCadContextWithoutLength()
        self.assertFalse(hasattr(ctx, "length"))

        with self.assertRaisesRegex(AttributeError, "length"):
            create(
                ctx,
                {
                    "mode": "create",
                    "name": "Cut",
                    "plane": {"kind": "plane", "token": "plane-token"},
                    "offset": ORACLE["createOffset"]["expression"],
                },
            )

        self.assertEqual(ctx.resolved, [{"kind": "plane", "token": "plane-token"}])
        self.assertEqual(sections.values, [])
        self.assertEqual(EVENTS, ["resolve-plane"])

    def test_create_preserves_preflight_and_mutation_error_order(self):
        sections = Sections(create=False)
        analyses = Analyses(sections, is_light_bulb_on=True)
        sections.analyses = analyses
        ctx = Context(analyses)
        with self.assertRaisesRegex(ValueError, "Installed API cannot create sections"):
            create(
                ctx, {"mode": "create", "name": "Cut", "plane": "XZ"}
            )
        self.assertEqual(ctx.resolved, [])
        self.assertEqual(ctx.lengths, [])

        sections = Sections()
        analyses = Analyses(sections, is_light_bulb_on=True)
        sections.analyses = analyses
        sections.values.append(Entity("SectionAnalysis", "Cut", "old-token"))
        ctx = Context(analyses)
        with self.assertRaisesRegex(ValueError, "Section name already exists"):
            create(
                ctx,
                {
                    "mode": "create",
                    "name": "Cut",
                    "plane": "XZ",
                    "visible": 1,
                },
            )
        self.assertEqual(ctx.resolved, [])
        self.assertEqual(ctx.lengths, [])

        sections.values.clear()
        with self.assertRaisesRegex(ValueError, "visible must be boolean"):
            create(
                ctx,
                {
                    "mode": "create",
                    "name": "Cut",
                    "plane": "XZ",
                    "visible": 1,
                },
            )
        self.assertEqual(ctx.resolved, [])

    def test_create_rejects_non_plane_before_calling_section_api(self):
        sections = Sections()
        analyses = Analyses(sections, is_light_bulb_on=True)
        sections.analyses = analyses
        ctx = Context(analyses, Entity("BRepBody", "Body", "body-token"))

        with self.assertRaisesRegex(ValueError, "Section plane must be"):
            create(
                ctx, {"mode": "create", "name": "Cut", "plane": "Body"}
            )
        self.assertEqual(ctx.resolved, ["Body"])
        self.assertFalse(any(event.startswith("create-input:") for event in EVENTS))

    def test_toggle_only_changes_the_named_section_light_bulb(self):
        section = Entity("SectionAnalysis", "Cut", "section-token", True)
        sections = Sections([section])
        analyses = Analyses(sections, is_light_bulb_on=False)
        sections.analyses = analyses
        section.analyses = analyses
        ctx = Context(analyses)

        result = HANDLERS["_section_view_toggle"](
            ctx, {"mode": "hide", "name": "Cut"}, False
        )

        self.assertEqual(result["previousVisibility"], {"section": True, "analyses": False})
        self.assertFalse(result["isVisible"])
        self.assertFalse(analyses._is_light_bulb_on)
        self.assertEqual(ctx.resolved, [])
        self.assertEqual(ctx.lengths, [])
        self.assertEqual(
            EVENTS,
            [
                "read-section-light-bulb",
                "read-analyses-light-bulb",
                "write-section-light-bulb:False",
                "read-section-ref",
                "read-section-visibility",
            ],
        )

    def test_toggle_requires_one_exact_name_match(self):
        sections = Sections()
        analyses = Analyses(sections, is_light_bulb_on=True)
        sections.analyses = analyses
        ctx = Context(analyses)

        with self.assertRaisesRegex(ValueError, "expected one match, found 0"):
            HANDLERS["_section_view_toggle"](
                ctx, {"mode": "show", "name": "Missing"}, True
            )

        sections.values.extend(
            [
                Entity("SectionAnalysis", "Cut", "one"),
                Entity("SectionAnalysis", "Cut", "two"),
            ]
        )
        with self.assertRaisesRegex(ValueError, "expected one match, found 2"):
            HANDLERS["_section_view_toggle"](
                ctx, {"mode": "show", "name": "Cut"}, True
            )

    def test_helper_delegates_exactly_and_never_touches_section_analyses(self):
        sections = object()
        analyses = Analyses(sections, is_light_bulb_on=True)
        ctx = Context(analyses)
        request = ORACLE["helperRequest"]
        returned = {"ref": {"token": "helper-token", "kind": "ConstructionPlane", "name": "Helper"}}
        calls = []

        def datum_plane(actual_ctx, data, reference_kind):
            calls.append((actual_ctx, data, reference_kind))
            return returned

        result = HANDLERS["_section_view_helper"](
            ctx,
            {
                "mode": "helper",
                "name": "Helper",
                "plane": request["plane"],
                "offset": request["offset"],
            },
            datum_plane,
            request["plane"]["kind"],
        )

        self.assertEqual(result, ORACLE["helper"])
        self.assertEqual(calls, [(ctx, request, "face")])
        self.assertEqual(EVENTS, [])
        self.assertEqual(ctx.resolved, [])
        self.assertEqual(ctx.lengths, [])

    def test_helper_rejects_section_only_fields_before_delegation(self):
        sections = object()
        analyses = Analyses(sections, is_light_bulb_on=True)
        ctx = Context(analyses)
        calls = []

        with self.assertRaisesRegex(ValueError, "unsupported inputs"):
            HANDLERS["_section_view_helper"](
                ctx,
                {
                    "mode": "helper",
                    "name": "Helper",
                    "plane": "XZ",
                    "offset": "0 mm",
                    "visible": True,
                },
                lambda *_: calls.append("called"),
                "plane",
            )
        self.assertEqual(calls, [])
        self.assertEqual(EVENTS, [])


if __name__ == "__main__":
    unittest.main()
