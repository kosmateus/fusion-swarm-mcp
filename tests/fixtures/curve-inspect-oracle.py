import ast
import json
import sys
import types


payload = json.load(sys.stdin)
fixture = payload["fixture"]
source = payload["source"]
tree = ast.parse(source, filename="src/cad/methods/curve-inspect.py")
expected_functions = {
    "_sketch_target",
    "_model_entities",
    "_sketch_identity",
    "_curve_distance",
    "_curve_segment_distance",
    "_curve_xyz",
    "_curve_intersections",
    "_curve_tolerance",
    "_curve_evidence",
    "_curve_reference",
    "_curve_result",
    "curve_inspect",
    "_curve_is_query_reference",
    "_curve_query_reference",
    "_curve_reference_resolver",
    "_curve_basic_reference_name_alias",
    "_curve_basic_reference_name_alias_root_sketch",
}
actual_functions = {
    node.name for node in tree.body if isinstance(node, ast.FunctionDef)
}
assert actual_functions == expected_functions, (actual_functions, expected_functions)
assert not any(isinstance(node, ast.ClassDef) for node in tree.body)
actual_assignments = {
    target.id
    for node in tree.body
    if isinstance(node, (ast.Assign, ast.AnnAssign))
    for target in (
        node.targets
        if isinstance(node, ast.Assign)
        else [node.target]
    )
    if isinstance(target, ast.Name)
}
assert actual_assignments == {
    "_curve_basic_reference_resolver",
    "_curve_alias_shapes",
}, actual_assignments
imports = sorted(ast.unparse(node) for node in tree.body if isinstance(node, (ast.Import, ast.ImportFrom)))
assert imports == ["import time"]
assert not any(
    isinstance(node, ast.If)
    and "offset" in ast.unparse(node.test)
    for node in ast.walk(tree)
)
assert "curve_fit" not in source
assert "curve_offset" not in source


class Point:
    def __init__(self, x, y, z):
        self.x, self.y, self.z = x, y, z


class Evaluator:
    def __init__(self, spec):
        self.spec = spec
        self.stroke_calls = 0
        self.curvature_calls = 0
        self.derivative_calls = 0

    def getParameterExtents(self):
        return (
            self.spec.get("extentsOk", True),
            self.spec["start"],
            self.spec["end"],
        )

    def getStrokes(self, start, end, tolerance):
        self.stroke_calls += 1
        assert (start, end) == (self.spec["start"], self.spec["end"])
        self.tolerance = tolerance
        return self.spec.get("strokesOk", True), [
            Point(*row) for row in self.spec["strokes"]
        ]

    def getCurvature(self, parameter):
        self.curvature_calls += 1
        return (
            self.spec.get("curvatureOk", True),
            Point(1.0, 0.0, 0.0),
            self.spec["curvature"],
        )

    def getFirstDerivative(self, parameter):
        self.derivative_calls += 1
        return self.spec.get("derivativeOk", True), Point(*self.spec["tangent"])


class Entity:
    def __init__(self, reference, sketch, evaluator):
        self.entityToken = reference["token"]
        self.name = "Line"
        self.objectType = "adsk::fusion::SketchLine"
        self.parentSketch = sketch
        self.geometry = types.SimpleNamespace(evaluator=evaluator)


class Sketch:
    def __init__(self, reference, component):
        self.entityToken = reference["token"]
        self.name = "Profile"
        self.objectType = "adsk::fusion::Sketch"
        self.parentComponent = component
        self.assemblyContext = None


class Context:
    def __init__(self, sketch, entities):
        self.doc = types.SimpleNamespace(
            creationId="curve-inspect-oracle", name="Curve inspect oracle"
        )
        self.root = sketch.parentComponent
        self.component = sketch.parentComponent
        self.sketch = sketch
        self.entities = {entity.entityToken: entity for entity in entities}
        self.events = []

    def length(self, expression):
        self.events.append(("length", expression))
        if expression == "0.001 mm":
            return 0.0001
        if expression == "0.001 cm":
            return 0.001
        raise ValueError("Invalid or incompatible expression")

    def resolve(self, reference, kind=None):
        self.events.append(("resolve", reference, kind))
        token = reference.get("token") if isinstance(reference, dict) else reference
        if token == "sketch-token":
            return self.sketch
        if token in self.entities:
            return self.entities[token]
        raise ValueError("Entity reference not found")

    def ref(self, entity):
        self.events.append(("ref", entity))
        if entity is self.sketch:
            return {
                "kind": "sketch",
                "token": "sketch-token",
                "name": "Profile",
                "component": {"kind": "component", "name": "root"},
            }
        if entity.entityToken in self.entities:
            return {
                "kind": "SketchLine",
                "token": entity.entityToken,
                "name": entity.name,
                "component": {"kind": "component", "name": "root"},
            }
        raise AssertionError("Unexpected entity passed to ctx.ref")

    def assert_identity(self):
        self.events.append(("assert_identity",))


def cad_kind(entity):
    name = entity.objectType.split("::")[-1]
    return {"Sketch": "sketch"}.get(name, name)


def cad_owner(entity):
    return getattr(
        entity,
        "parentComponent",
        getattr(getattr(entity, "parentSketch", None), "parentComponent", None),
    )


context = {
    "math": __import__("math"),
    "_cad_cast": __import__("typing").cast,
    "_cad_kind": cad_kind,
    "_cad_owner": cad_owner,
}
exec(compile(tree, "src/cad/methods/curve-inspect.py", "exec"), context)
assert abs(
    context["_curve_segment_distance"](
        [11.0, 4.0, 0.0], [10.0, 0.0, 0.0], [10.0, 10.0, 0.0]
    )
    - 1.0
) < 1e-12

def make_case(data, specifications):
    component = object()
    sketch = Sketch(data["sketch"], component)
    evaluators = [Evaluator(specification) for specification in specifications]
    entities = [
        Entity(reference, sketch, evaluator)
        for reference, evaluator in zip(data["entities"], evaluators)
    ]
    return Context(sketch, entities), sketch, entities, evaluators


def invoke(context_instance, data):
    references = [context_instance.sketch, *context_instance.entities.values()]
    slots = [
        {
            "kind": "sketch" if index == 0 else "SketchLine",
            "objectType": entity.objectType,
            "token": entity.entityToken,
            "name": entity.name,
        }
        for index, entity in enumerate(references)
    ]
    tolerance = context["_curve_tolerance"](
        context_instance, data.get("tolerance", "0.001 mm")
    )
    maximum = data.get("maxSamples", 2000)
    deadline = context["time"].monotonic() + data.get("budgetMs", 10000) / 1000
    return context["curve_inspect"](
        context_instance, data, slots, tolerance, maximum, deadline
    )


context_instance, sketch, entities, evaluators = make_case(
    fixture["input"], [fixture["evaluator"]]
)
actual = invoke(context_instance, fixture["input"])
assert actual == fixture["expected"], json.dumps(actual, sort_keys=True)
assert evaluators[0].curvature_calls == 65
assert evaluators[0].derivative_calls == 65
assert (
    evaluators[0].tolerance
    == fixture["expected"]["inspection"]["strokeTolerance"]
)
assert context_instance.events[-1][0] == "assert_identity"

crossing_input = {
    **fixture["input"],
    "entities": [{"token": "curve-a"}, {"token": "curve-b"}],
}
crossing_context, _, _, _ = make_case(
    crossing_input,
    [
        {
            **fixture["evaluator"],
            "strokes": [[0.0, 0.0, 0.0], [1.0, 1.0, 0.0]],
        },
        {
            **fixture["evaluator"],
            "strokes": [[0.0, 1.0, 0.0], [1.0, 0.0, 0.0]],
        },
    ],
)
crossing = invoke(crossing_context, crossing_input)
assert crossing["status"] == "fail"
assert crossing["inspection"]["selfIntersections"] == [
    {"curves": [0, 1], "segments": [0, 0], "kind": "crossing"}
]
assert crossing["inspection"]["loops"] == [
    {"curveIndexes": [0], "closed": False},
    {"curveIndexes": [1], "closed": False},
]

self_crossing_input = fixture["input"]
self_crossing_context, _, _, _ = make_case(
    self_crossing_input,
    [
        {
            **fixture["evaluator"],
            "strokes": [
                [0.0, 0.0, 0.0],
                [2.0, 2.0, 0.0],
                [0.0, 2.0, 0.0],
                [2.0, 0.0, 0.0],
            ],
        }
    ],
)
self_crossing = invoke(self_crossing_context, self_crossing_input)
assert self_crossing["status"] == "fail"
assert self_crossing["inspection"]["selfIntersections"] == [
    {"curves": [0, 0], "segments": [0, 2], "kind": "crossing"}
]

near_contact_context, _, _, _ = make_case(
    crossing_input,
    [
        {
            **fixture["evaluator"],
            "strokes": [[0.0, 0.0, 0.0], [10.0, 0.0, 0.0]],
        },
        {
            **fixture["evaluator"],
            "strokes": [[1.0, 0.00005, 0.0], [2.0, 0.00005, 0.0]],
        },
    ],
)
near_contact = invoke(near_contact_context, crossing_input)
assert near_contact["status"] == "fail"
assert near_contact["inspection"]["selfIntersections"] == [
    {"curves": [0, 1], "segments": [0, 0], "kind": "nearContact"}
]

unknown_input = fixture["input"]
unknown_context, _, _, unknown_evaluators = make_case(
    unknown_input, [{**fixture["evaluator"], "curvatureOk": False}]
)
unknown = invoke(unknown_context, unknown_input)
assert unknown["status"] == "unknown"
assert unknown["inspection"]["curves"][0]["curvatureStatus"] == "unknown"
assert unknown_evaluators[0].curvature_calls == 65
assert unknown_evaluators[0].derivative_calls == 65

cusp_context, _, _, cusp_evaluators = make_case(
    unknown_input, [{**fixture["evaluator"], "tangent": [0.0, 0.0, 0.0]}]
)
cusp = invoke(cusp_context, unknown_input)
assert cusp["status"] == "fail"
assert len(cusp["inspection"]["cusps"]) == 65
assert cusp["inspection"]["cusps"][0] == {
    "curve": 0,
    "parameter": 0.0,
    "reason": "zero derivative",
}
assert cusp_evaluators[0].curvature_calls == 65
assert cusp_evaluators[0].derivative_calls == 65


closed_context, _, closed_entities, closed_evaluators = make_case(
    unknown_input,
    [
        {
            **fixture["evaluator"],
            "strokes": [
                [0.0, 0.0, 0.0],
                [1.0, 0.0, 0.0],
                [1.0, 1.0, 0.0],
                [0.0, 0.0, 0.0],
            ],
            "curvature": 1.0,
        }
    ],
)
closed = invoke(closed_context, unknown_input)
assert closed["status"] == "pass"
assert closed["inspection"]["curves"][0]["closed"] is True
assert closed["inspection"]["curves"][0]["sampledMinimumRadius"] == 1.0
assert closed["inspection"]["loops"] == [
    {"curveIndexes": [0], "closed": True}
]
assert closed["inspection"]["selfIntersections"] == []
assert closed_evaluators[0].curvature_calls == 65
assert closed_evaluators[0].derivative_calls == 65


def expect_error(data, specifications, message):
    error_context, _, _, error_evaluators = make_case(data, specifications)
    try:
        invoke(error_context, data)
    except (TypeError, ValueError) as error:
        assert message in str(error), str(error)
        return error_context, error_evaluators
    raise AssertionError("Expected ValueError: " + message)


bad_sketch_context, _ = expect_error(
    {**fixture["input"], "sketch": {"token": "missing-sketch"}},
    [fixture["evaluator"]],
    "Entity reference not found",
)
assert [event[0] for event in bad_sketch_context.events] == [
    "length",
    "resolve",
]

empty_entities = {**fixture["input"], "entities": []}
empty_context, _ = expect_error(
    empty_entities,
    [fixture["evaluator"]],
    "entities must be a nonempty array of references",
)
assert empty_context.events[0] == (
    "length",
    "0.001 mm",
)
assert empty_context.events[1][0:2] == ("resolve", fixture["input"]["sketch"])

too_many_strokes = {
    **fixture["input"],
    "maxSamples": 2,
}
stroke_context, stroke_evaluators = expect_error(
    too_many_strokes,
    [
        {
            **fixture["evaluator"],
            "strokes": [
                [0.0, 0.0, 0.0],
                [0.5, 0.0, 0.0],
                [1.0, 0.0, 0.0],
            ],
        }
    ],
    "Native stroke count exceeds maxSamples",
)
assert stroke_evaluators[0].curvature_calls == 0

bad_extents_context, bad_extents_evaluators = expect_error(
    unknown_input,
    [{**fixture["evaluator"], "extentsOk": False}],
    "no bounded parameter range",
)
assert bad_extents_evaluators[0].stroke_calls == 0
assert bad_extents_evaluators[0].curvature_calls == 0

bad_strokes_context, bad_strokes_evaluators = expect_error(
    unknown_input,
    [{**fixture["evaluator"], "strokesOk": False}],
    "Curve stroke evaluation failed",
)
assert bad_strokes_evaluators[0].stroke_calls == 1
assert bad_strokes_evaluators[0].curvature_calls == 0

out_of_plane, out_of_plane_evaluators = expect_error(
    unknown_input,
    [
        {
            **fixture["evaluator"],
            "strokes": [[0.0, 0.0, 0.0], [1.0, 0.0, 0.01]],
        }
    ],
    "requires sketchXY geometry",
)
assert out_of_plane_evaluators[0].curvature_calls == 0

ownership_input = {
    **fixture["input"],
    "entities": [{"token": "curve-a"}, {"token": "curve-b"}],
}
ownership_context, _, ownership_entities, _ = make_case(
    ownership_input, [fixture["evaluator"], fixture["evaluator"]]
)
ownership_entities[0].parentSketch = Sketch(
    {"token": "other-sketch"}, ownership_context.component
)
try:
    invoke(ownership_context, ownership_input)
except ValueError as error:
    assert str(error) == "All entities must belong to the selected sketch"
else:
    raise AssertionError("Expected foreign curve ownership to be rejected")
resolved_entity_tokens = [
    event[1]["token"]
    for event in ownership_context.events
    if event[0] == "resolve"
    and isinstance(event[1], dict)
    and event[1].get("token") in {"curve-a", "curve-b"}
]
assert resolved_entity_tokens == ["curve-a", "curve-b"]

budget_context, _, _, budget_evaluators = make_case(
    unknown_input, [fixture["evaluator"]]
)

class ExpiredClock:
    def __init__(self):
        self.value = 0.0

    def monotonic(self):
        self.value += 0.002
        return self.value


context["time"] = ExpiredClock()
try:
    invoke(budget_context, {**unknown_input, "budgetMs": 1})
except ValueError as error:
    assert str(error) == "Curve analysis budget exceeded", str(error)
else:
    raise AssertionError("Expected cooperative curve budget to expire")
assert budget_evaluators[0].curvature_calls == 0
context["time"] = __import__("time")


class MidBatchClock:
    def __init__(self):
        self.calls = 0

    def monotonic(self):
        self.calls += 1
        return 2.0 if self.calls == 4 else 0.0


clock = MidBatchClock()
original_segment_distance = context["_curve_segment_distance"]
segment_distance_calls = 0


def counted_segment_distance(point, start, end):
    global segment_distance_calls
    segment_distance_calls += 1
    return original_segment_distance(point, start, end)


context["_curve_segment_distance"] = counted_segment_distance
context["time"] = clock
try:
    context["_curve_intersections"](
        [[[0.0, 0.0, 0.0], [1.0, 1.0, 0.0]]] * 8,
        0.0001,
        1.0,
    )
except ValueError as error:
    assert str(error) == "Curve analysis budget exceeded"
else:
    raise AssertionError("Expected curve pair-loop budget to expire")
assert clock.calls == 4
assert segment_distance_calls == 8, segment_distance_calls
context["_curve_segment_distance"] = original_segment_distance
context["time"] = __import__("time")

assert not any(
    isinstance(node, ast.Call)
    and isinstance(node.func, ast.Attribute)
    and node.func.attr in {"add", "delete", "move", "call"}
    for node in ast.walk(tree)
)

print(
    json.dumps(
        {
            "status": actual["status"],
            "curveCount": len(actual["inspection"]["curves"]),
            "crossings": len(crossing["inspection"]["selfIntersections"]),
            "selfCrossings": len(
                self_crossing["inspection"]["selfIntersections"]
            ),
            "nearContacts": len(near_contact["inspection"]["selfIntersections"]),
            "unknown": unknown["status"],
            "cusps": len(cusp["inspection"]["cusps"]),
            "closedLoops": len(closed["inspection"]["loops"]),
        }
    )
)
