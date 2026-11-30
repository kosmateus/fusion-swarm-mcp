"""Offline oracle for query-reference cases in entity_query_test.py at 95ce613d."""
import enum
import json
import math
from pathlib import Path
import re
import types
import unittest


ROOT = Path(__file__).resolve().parents[2]
SOURCE = ROOT / "src/cad/methods/shared/entity-query.py"
STATISTICS_SOURCE = ROOT / "src/cad/methods/shared/query-statistics.py"
ATTRIBUTE_SOURCE = ROOT / "runtime/python/cad/entity_attribute_get.py"
_CAD_KINDS = {
    "Component": "component",
    "Occurrence": "occurrence",
    "BRepBody": "body",
    "BRepFace": "face",
    "BRepEdge": "edge",
    "BRepVertex": "vertex",
    "Sketch": "sketch",
    "Profile": "profile",
    "ConstructionPlane": "plane",
    "ConstructionAxis": "axis",
    "ConstructionPoint": "point",
    "SketchPoint": "point",
    "UserParameter": "parameter",
    "ModelParameter": "parameter",
}


def cast(_type, value):
    return value


def items(collection):
    if isinstance(collection, (list, tuple)):
        return list(collection)
    return [collection.item(index) for index in range(collection.count)]


def entity_type(entity):
    return entity.objectType.split("::")[-1]


def entity_kind(entity):
    name = entity_type(entity)
    return _CAD_KINDS.get(name, "feature" if name.endswith("Feature") else name)


def entity_owner(entity):
    kind = entity_kind(getattr(entity, "nativeObject", None) or entity)
    if kind == "component":
        return entity
    if kind == "occurrence":
        return entity.component
    return getattr(entity, "parentComponent", None)


def unique(entities, label):
    result = []
    for entity in entities:
        if not any(entity == previous for previous in result):
            result.append(entity)
    if len(result) != 1:
        raise ValueError("%s: expected one match, found %d" % (label, len(result)))
    return result[0]


def fields(data, required=(), optional=()):
    missing = set(required) - data.keys()
    unknown = data.keys() - set(required) - set(optional)
    if missing or unknown:
        raise ValueError(
            "Missing inputs: %s; unsupported inputs: %s"
            % (sorted(missing), sorted(unknown))
        )
    for key in ("confirm", "overwrite", "unique", "replace", "includeModel"):
        if key in data and type(data[key]) is not bool:
            raise ValueError(key + " must be boolean")


def load_module():
    namespace = {
        "_CAD_TYPE_CHECKING": False,
        "_CAD_KINDS": _CAD_KINDS,
        "_cad_cast": cast,
        "_cad_fields": fields,
        "_cad_items": items,
        "_cad_type": entity_type,
        "_cad_kind": entity_kind,
        "_cad_owner": entity_owner,
        "_cad_unique": unique,
        "json": json,
        "math": math,
        "enum": enum,
    }
    exec(compile(SOURCE.read_text(), str(SOURCE), "exec"), namespace)
    exec(compile(STATISTICS_SOURCE.read_text(), str(STATISTICS_SOURCE), "exec"), namespace)
    namespace["_ENTITY_STAT_EXTRACTORS"]["radius"] = namespace["_entity_stat_radius"]
    return namespace


MODULE = load_module()
ATTRIBUTE_MODULE = {}
exec(compile(ATTRIBUTE_SOURCE.read_text(), str(ATTRIBUTE_SOURCE), "exec"), ATTRIBUTE_MODULE)


class Point:
    objectType = "adsk::core::Point3D"

    def __init__(self, x, y, z):
        self.x, self.y, self.z = x, y, z


class Entity:
    def __init__(self, sdk_kind, name, parent):
        self.objectType = "adsk::fusion::" + sdk_kind
        self.name = name
        self.entityToken = "token-" + name
        self.parentComponent = parent
        self.nativeObject = None
        self.assemblyContext = None
        self.isValid = True

    def __eq__(self, other):
        return isinstance(other, Entity) and self.entityToken == other.entityToken


class Attribute:
    def __init__(self, group, name, value):
        self.group = group
        self.name = name
        self.value = value


class Attributes:
    def __init__(self):
        self.values = {}

    def itemByName(self, group, name):
        return self.values.get((group, name))

    def itemsByGroup(self, group):
        return [value for (namespace, _), value in self.values.items()
                if namespace == group]


class Context:
    def __init__(self):
        self.root = Entity("Component", "root", None)
        self.root.parentComponent = self.root
        self.root.allOccurrences = []
        self.root.attributes = Attributes()
        self.component = self.root
        self.occurrence = None
        self._profile_selections = []
        self._entity_reference_depth = 0
        self.identity_checks = 0
        self.body = Entity("BRepBody", "body", self.root)
        self.short = self.edge("short", 0.01, -1)
        self.long = self.edge("long", 2.0, 1)
        self.doc = types.SimpleNamespace(
            name="Query",
            creationId="query-test",
            dataFile=types.SimpleNamespace(id="file-test", versionNumber=7),
        )
        self.body.attributes = Attributes()
        self.body.attributes.values[("coverage", "source")] = Attribute(
            "coverage", "source", "query-readback")

    def edge(self, name, length, normal_z):
        edge = Entity("BRepEdge", name, self.root)
        edge.body = self.body
        edge.length = length
        edge.geometry = types.SimpleNamespace(
            objectType="adsk::core::Circle3D",
            center=Point(1, 0, 0),
            normal=Point(0, 0, normal_z),
            radius=0.2,
        )
        return edge

    def assert_identity(self):
        self.identity_checks += 1

    def _scope(self, data):
        component = self.component
        occurrence = self.occurrence
        if data.get("component") is not None:
            component = self.resolve(data["component"], "component")
            occurrence = None
        if data.get("occurrence") is not None:
            occurrence = self.resolve(data["occurrence"], "occurrence")
            if data.get("component") is not None and occurrence.component != component:
                raise ValueError("Component and occurrence contexts disagree")
            component = occurrence.component
        return component, occurrence

    def _proxy(self, entity, _occurrence):
        return entity

    def _entities(self, kind=None, component=None, _occurrence=None):
        component = component or self.component
        if component != self.root:
            return []
        if kind == "component":
            return [self.root]
        if kind == "body":
            return [self.body]
        if kind == "edge":
            return [self.short, self.long]
        return []

    def ref(self, entity):
        if entity == self.root:
            return {"kind": "component", "name": "root"}
        return {
            "token": entity.entityToken,
            "kind": entity_kind(entity),
            "name": entity.name,
        }

    def describe(self, entity):
        result = self.ref(entity)
        result["objectType"] = entity.objectType
        result["geometry"] = (
            MODULE["_cad_geometry"](entity.geometry)
            if getattr(entity, "geometry", None) is not None
            else None
        )
        for key, units in (("length", "cm"), ("area", "cm^2"), ("volume", "cm^3")):
            if hasattr(entity, key):
                result[key] = {"value": float(getattr(entity, key)), "units": units}
        return result

    def length(self, expression):
        value, unit = re.fullmatch(r"\s*(-?\d+(?:\.\d+)?)\s*(mm|cm|m)\s*", expression).groups()
        scale = {"mm": 0.1, "cm": 1.0, "m": 100.0}[unit]
        return float(value) * scale

    def angle(self, expression):
        value, unit = re.fullmatch(r"\s*(-?\d+(?:\.\d+)?)\s*(deg|rad)\s*", expression).groups()
        return math.radians(float(value)) if unit == "deg" else float(value)

    def point(self, coordinates):
        return Point(*(self.length(value) for value in coordinates))

    def resolve(self, ref, kind=None):
        if isinstance(ref, dict) and "query" in ref:
            return MODULE["_entity_resolve_reference"](self, ref, kind)
        if isinstance(ref, str):
            alias = self.root.attributes.itemByName("fmcad.aliases", ref)
            if alias:
                return self.resolve(json.loads(alias.value), kind)
            ref = {"name": ref}
        if not isinstance(ref, dict):
            raise TypeError("Entity reference must be a name or reference object")
        reference_kind = ref.get("kind")
        if kind and reference_kind and kind != reference_kind:
            raise ValueError("Reference kind conflicts with required kind")
        kind = kind or reference_kind
        component, occurrence = self._scope(ref)
        name = ref.get("name")
        if ref.get("token"):
            matches = [entity for entity in self._entities(kind, component, occurrence)
                       if entity.entityToken == ref["token"]]
        else:
            matches = [
                entity
                for entity in self._entities(kind, component, occurrence)
                if entity.name == name
            ]
        entity = unique(matches, "Reference " + str(name))
        if kind and entity_kind(entity) != kind:
            raise ValueError("Expected %s, got %s" % (kind, entity_kind(entity)))
        return entity


class QueryReferenceTests(unittest.TestCase):
    def setUp(self):
        self.context = Context()

    def test_entity_statistics_keep_missing_units_aggregates_and_errors(self):
        stats = MODULE["_entity_stats"]([
            {
                "geometry": {"type": "Circle3D", "radius": 2},
                "length": {"value": 0.5, "units": "cm"},
                "area": {"value": 3, "units": "cm^2"},
                "volume": None,
            },
            {
                "geometry": None,
                "length": None,
                "area": {"value": 5, "units": "cm^2"},
                "volume": {"value": 4, "units": "cm^3"},
            },
        ])
        self.assertEqual(stats["radius"], {
            "count": 1, "missing": 1, "units": "cm",
            "min": 2.0, "max": 2.0, "sum": 2.0, "mean": 2.0,
        })
        self.assertEqual(stats["length"], {
            "count": 1, "missing": 1, "units": "cm",
            "min": 0.5, "max": 0.5, "sum": 0.5, "mean": 0.5,
        })
        self.assertEqual(stats["area"], {
            "count": 2, "missing": 0, "units": "cm^2",
            "min": 3.0, "max": 5.0, "sum": 8.0, "mean": 4.0,
        })
        self.assertEqual(stats["volume"], {
            "count": 1, "missing": 1, "units": "cm^3",
            "min": 4.0, "max": 4.0, "sum": 4.0, "mean": 4.0,
        })

        empty = MODULE["_entity_stats"]([])
        for key, units in (
            ("radius", "cm"), ("length", "cm"), ("area", "cm^2"), ("volume", "cm^3")
        ):
            self.assertEqual(empty[key], {
                "count": 0, "missing": 0, "units": units,
                "min": None, "max": None, "sum": None, "mean": None,
            })
        with self.assertRaisesRegex(ValueError, "geometry radius must be finite and numeric"):
            MODULE["_entity_stats"]([{"geometry": {"type": "Circle3D", "radius": True}}])
        with self.assertRaisesRegex(ValueError, "geometry center must contain three numeric values"):
            MODULE["_entity_stats"]([{
                "geometry": {"type": "Circle3D", "radius": 2, "center": [0, 0]}
            }])
        with self.assertRaisesRegex(ValueError, "area value must be finite and numeric"):
            MODULE["_entity_stats"]([{"area": {"value": float("nan"), "units": "cm^2"}}])

    def test_count_interval_dispatch_never_uses_length_units(self):
        context = types.SimpleNamespace(
            length=lambda value: self.fail("Count interval evaluated length units"))
        cases = [(0, (0, 0)), ({"min": 0}, (0, None)),
                 ({"max": 3}, (None, 3)), ({"min": 1, "max": 2}, (1, 2))]
        for value, expected in cases:
            self.assertEqual(MODULE["_entity_interval"](context, value, "expect", True), expected)
            self.assertEqual(MODULE["_entity_count_interval"](value, "expect"), expected)
        for value in [True, 1.0, -1, None, "1", {}, {"min": 2, "max": 1}, {"min": None}]:
            with self.assertRaises(ValueError):
                MODULE["_entity_interval"](context, value, "expect", True)

    def test_grouping_keeps_canonical_geometry_axis_level_and_row_order(self):
        first = {
            "kind": "edge",
            "frame": "root",
            "geometry": {"type": "Cylinder", "radius": 2, "axis": [0, 0, -4]},
            "boundingBox": {"min": [0, 0, 1], "max": [2, 4, 5], "units": "cm"},
        }
        second = dict(first, geometry=dict(first["geometry"], axis=[0, 0, 7]))
        keys = {
            "geometry": "Cylinder",
            "radius": {"value": 2, "units": "cm"},
            "axis": {"direction": [0.0, 0.0, 1.0], "units": "unitless", "frame": "root"},
            "level": {"value": 3.0, "units": "cm", "frame": "root"},
        }
        groups = MODULE["_entity_group_rows"](
            [first, second], ["geometry", "radius", "axis", "level"], {})
        self.assertEqual(list(groups.values()), [(keys, [first, second])])
        self.assertEqual(MODULE["_entity_group_rows"]([first], [], {}), {})
        minimum = MODULE["_entity_group_rows"](
            [first], ["level"], {"level": {"axis": "y", "at": "min"}})
        self.assertEqual(list(minimum.values())[0][0],
                         {"level": {"value": 0, "units": "cm", "frame": "root"}})
        missing = MODULE["_entity_group_rows"]([{"kind": "edge"}], ["radius", "level"], {})
        self.assertEqual(list(missing.values())[0][0], {"radius": None, "level": None})

    def test_short_edge_intervals_antiparallel_axes_and_rejected_diagnostics(self):
        matches, result = MODULE["_entity_query"](
            self.context,
            {
                "kind": "edge",
                "filters": {
                    "length": {"max": "0.1 mm"},
                    "radius": {"min": "2 mm", "max": "2 mm"},
                    "axis": [0, 0, 3],
                },
                "expect": 1,
            },
        )
        self.assertEqual(matches, [self.context.short])
        self.assertTrue(result["success"])
        self.assertEqual(result["refs"], [self.context.ref(self.context.short)])
        self.assertEqual(result["candidateCount"], 2)
        self.assertEqual(result["rejected"][0]["reasons"], ["length"])
        self.assertEqual(result["statistics"]["length"]["mean"], 0.01)
        self.assertEqual(result["statistics"]["length"]["units"], "cm")
        self.assertEqual(result["documentIdentity"]["version"], 7)
        self.assertEqual(result["associativity"], "snapshot")
        self.assertEqual(self.context.identity_checks, 2)

    def test_single_reference_enforces_kind_expectation_and_unique_cardinality(self):
        reference = {"query": {"kind": "edge", "filters": {"name": "short"}}}
        self.assertIs(self.context.resolve(reference, "edge"), self.context.short)
        self.assertEqual(reference["query"]["expect"], 1)

        with self.assertRaisesRegex(ValueError, "Query kind conflicts"):
            self.context.resolve({"kind": "body", "query": {"kind": "edge"}})
        with self.assertRaisesRegex(ValueError, "expectation failed"):
            self.context.resolve({"query": {"kind": "edge", "unique": True}})
        with self.assertRaisesRegex(ValueError, "found 2"):
            self.context.resolve(
                {"query": {"kind": "edge", "expect": {"min": 2, "max": 2}}}
            )
        with self.assertRaisesRegex(ValueError, "found 0"):
            self.context.resolve(
                {
                    "query": {
                        "kind": "edge",
                        "filters": {"name": "missing"},
                        "expect": 0,
                    }
                }
                )

    def test_attribute_readback_uses_direct_and_nested_alias_queries(self):
        get_attribute = ATTRIBUTE_MODULE["entity_attribute_get"]
        direct_query = {
            "query": {
                "kind": "body",
                "filters": {"name": "body"},
            }
        }
        direct_result = get_attribute(
            self.context,
            {"ref": direct_query, "group": "coverage", "name": "source"},
        )
        self.assertEqual(
            direct_result["resourceIdentity"], self.context.ref(self.context.body))
        self.assertEqual(
            direct_result["attributes"],
            [{"name": "source", "value": "query-readback"}],
        )

        alias_query = {
            "query": {
                "kind": "component",
                "filters": {"name": "root"},
            }
        }
        self.context.root.attributes.values[
            ("fmcad.aliases", "storedScopeAlias")
        ] = types.SimpleNamespace(value=json.dumps(alias_query))
        nested_reference = {
            "kind": "body",
            "token": self.context.body.entityToken,
            "name": "stale display name",
            "component": "storedScopeAlias",
        }
        nested_result = get_attribute(
            self.context,
            {"ref": nested_reference, "group": "coverage", "name": "source"},
        )
        self.assertEqual(
            nested_result["resourceIdentity"], self.context.ref(self.context.body))
        self.assertEqual(
            nested_result["attributes"],
            [{"name": "source", "value": "query-readback"}],
        )

    def test_reference_depth_is_limited_to_sixteen_and_state_is_restored(self):
        reference = {"query": {"kind": "body"}}
        for _ in range(15):
            reference = {
                "query": {"kind": "body", "scope": {"body": reference}}
            }
        self.assertIs(self.context.resolve(reference), self.context.body)
        self.assertEqual(self.context._entity_reference_depth, 0)

        for _ in range(16):
            reference = {
                "query": {"kind": "body", "scope": {"body": reference}}
            }
        with self.assertRaisesRegex(ValueError, "nesting exceeds 16"):
            self.context.resolve(reference)
        self.assertEqual(self.context._entity_reference_depth, 0)

    def test_json_geometry_and_parameter_readback_helpers_are_preserved(self):
        geometry = types.SimpleNamespace(
            objectType="adsk::core::Line3D",
            startPoint=Point(0, 0, 0),
            endPoint=Point(2, 0, 0),
        )
        described = MODULE["_cad_geometry"](geometry)
        self.assertEqual(described["direction"], [1.0, 0.0, 0.0])
        self.assertEqual(
            MODULE["_cad_json"](Point(1, 2, 3)),
            {"type": "Point3D", "xyz": [1.0, 2.0, 3.0]},
        )
        with self.assertRaisesRegex(ValueError, "Direction cannot be zero"):
            MODULE["_cad_direction"]([0, 0, 0])

        attributes = types.SimpleNamespace(
            itemByName=lambda group, name: types.SimpleNamespace(
                value=json.dumps({"tag": "fixture"})
            )
            if (group, name) == ("fmcad.parameter", "metadata")
            else None
        )
        parameter = types.SimpleNamespace(
            attributes=attributes,
            name="Width",
            expression="10 mm",
            unit="mm",
            value=1.0,
            textValue="",
            comment="read-only",
        )
        info = MODULE["_cad_parameter_info"](self.context, parameter)
        self.assertEqual(info["metadata"], {"tag": "fixture"})
        self.assertEqual(info["valueType"], "numeric")


if __name__ == "__main__":
    unittest.main()
