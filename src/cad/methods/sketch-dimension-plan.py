"""Read-only, input-specific sketch dimension planning."""
from collections.abc import Callable as _SketchPlanCallable
from collections.abc import Sequence as _SketchPlanSequence
import hashlib as _sketch_plan_hashlib
import json as _sketch_plan_json_module
import math as _sketch_plan_math
import re as _sketch_plan_re
import time as _sketch_plan_time
from typing import TypedDict as _SketchPlanTypedDict
from typing import cast as _sketch_plan_cast


_SKETCH_RECOGNITION = {
    "SketchRadialDimension": ("radius", ("entity",)),
    "SketchDiameterDimension": ("radius", ("entity",)),
    "SketchEllipseMajorRadiusDimension": ("majorRadius", ("ellipse",)),
    "SketchEllipseMinorRadiusDimension": ("minorRadius", ("ellipse",)),
    "SketchLinearDimension": ("distance", ("entityOne", "entityTwo")),
    "SketchAngularDimension": ("angle", ("lineOne", "lineTwo")),
    "HorizontalConstraint": ("horizontal", ("line",)),
    "VerticalConstraint": ("vertical", ("line",)),
    "HorizontalPointsConstraint": ("horizontalPoints", ("pointOne", "pointTwo")),
    "VerticalPointsConstraint": ("verticalPoints", ("pointOne", "pointTwo")),
    "CoincidentConstraint": ("coincident", ("point", "entity")),
    "ParallelConstraint": ("parallel", ("lineOne", "lineTwo")),
    "PerpendicularConstraint": ("perpendicular", ("line", "curve")),
    "ConcentricConstraint": ("concentric", ("entityOne", "entityTwo")),
    "EqualConstraint": ("equal", ("curveOne", "curveTwo")),
}


class _SketchExisting(_SketchPlanTypedDict):
    type: str
    entities: list["adsk.core.Base"]
    ref: "JsonRecord"
    orientation: int | None
    driving: bool | None


class _SketchPending(_SketchPlanTypedDict):
    type: str
    entities: list["adsk.core.Base"]
    orientation: int | None


class _SketchPlanWork(_SketchPlanTypedDict):
    sketch: "adsk.fusion.Sketch"
    curves: list["adsk.core.Base"]
    maximum: int
    tolerance: float
    seconds: int | float
    started: float
    existing: list[_SketchExisting]
    unknown: list["JsonRecord"]
    proposals: list["JsonRecord"]
    skipped: list["JsonRecord"]
    recognized: list["JsonRecord"]
    pending: list[_SketchExisting | _SketchPending]
    budget: "_SketchPlanCallable[[], None]"


def _sketch_plan_items(collection: object) -> list[object]:
    if isinstance(collection, (list, tuple)):
        return list(
            _sketch_plan_cast("_SketchPlanSequence[object]", collection)
        )
    count = _sketch_plan_cast(int, getattr(collection, "count"))
    item = _sketch_plan_cast(
        "_SketchPlanCallable[[int], object]", getattr(collection, "item")
    )
    return [item(index) for index in range(count)]


def _sketch_plan_kind(entity: "adsk.core.Base") -> str:
    object_type = entity.objectType.rsplit("::", 1)[-1]
    return {
        "Component": "component",
        "Occurrence": "occurrence",
        "Sketch": "sketch",
        "SketchPoint": "point",
    }.get(object_type, object_type)


def _sketch_plan_ref(
    ctx: "CadContext", entity: "adsk.core.Base"
) -> "JsonRecord":
    if entity == ctx.root:
        return _sketch_plan_cast(
            "JsonRecord", {"kind": "component", "name": "root"}
        )
    return _sketch_plan_cast(
        "JsonRecord",
        {
            "token": getattr(entity, "entityToken", None),
            "kind": _sketch_plan_kind(entity),
            "name": getattr(entity, "name", None),
            "component": {"kind": "component", "name": "root"},
        },
    )


def _sketch_plan_candidate_sketches(
    ctx: "CadContext",
) -> list["adsk.core.Base"]:
    return _sketch_plan_cast(
        "list[adsk.core.Base]", _sketch_plan_items(ctx.root.sketches)
    )


def _sketch_plan_candidate_points(
    ctx: "CadContext",
) -> list["adsk.core.Base"]:
    sketch = _sketch_plan_cast(
        "adsk.fusion.Sketch", getattr(ctx, "_sketch_plan_target")
    )
    return _sketch_plan_cast(
        "list[adsk.core.Base]", _sketch_plan_items(sketch.sketchPoints)
    )


def _sketch_plan_candidate_curves(
    ctx: "CadContext",
) -> list["adsk.core.Base"]:
    sketch = _sketch_plan_cast(
        "adsk.fusion.Sketch", getattr(ctx, "_sketch_plan_target")
    )
    return _sketch_plan_cast(
        "list[adsk.core.Base]", _sketch_plan_items(sketch.sketchCurves)
    )


def _sketch_plan_alias_value_observed(
    ctx: "CadContext", name: str
) -> str | None:
    expected = _sketch_plan_cast(
        "dict[str, str | None]", getattr(ctx, "basic_reference_aliases")
    )
    if name not in expected:
        raise RuntimeError("Entity alias is missing from its reference snapshot")
    return expected[name]


def _sketch_plan_alias_value_unobserved(
    ctx: "CadContext", name: str
) -> None:
    current_attribute = ctx.root.attributes.itemByName(
        "fmcad.aliases", name
    )
    if getattr(current_attribute, "value", None) is not None:
        raise RuntimeError(
            "Entity alias resolution requires an observed reference snapshot"
        )


def _sketch_plan_unique(
    candidates: list["adsk.core.Base"], label: str
) -> "adsk.core.Base":
    unique: list[adsk.core.Base] = []
    for candidate in candidates:
        if not any(candidate == existing for existing in unique):
            unique.append(candidate)
    if len(unique) != 1:
        raise ValueError(
            "%s: expected one match, found %d" % (label, len(unique))
        )
    return unique[0]


def _sketch_plan_resolve_name_without_alias(
    name: str,
    candidates: list["adsk.core.Base"],
) -> "adsk.core.Base":
    physical = [
        entity for entity in candidates if getattr(entity, "name", None) == name
    ]
    return _sketch_plan_unique(physical, "Entity name " + name)


def _sketch_plan_resolve_name_unobserved_alias(
    ctx: "CadContext",
    name: str,
    candidates: list["adsk.core.Base"],
) -> "adsk.core.Base":
    _sketch_plan_alias_value_unobserved(ctx, name)
    physical = [
        entity for entity in candidates if getattr(entity, "name", None) == name
    ]
    return _sketch_plan_unique(physical, "Entity name " + name)


def _sketch_plan_resolve_name_alias_present_untyped(
    ctx: "CadContext",
    name: str,
    candidates: list["adsk.core.Base"],
) -> "adsk.core.Base":
    physical = [
        entity for entity in candidates if getattr(entity, "name", None) == name
    ]
    raw_alias = _sketch_plan_alias_value_observed(ctx, name)
    if raw_alias is not None:
        if not raw_alias:
            raise ValueError("Entity alias is empty")
        target = ctx.resolve(
            _sketch_plan_cast(
                "object", _sketch_plan_json_module.loads(raw_alias)
            ),
            None,
        )
        physical.append(target)
    return _sketch_plan_unique(physical, "Entity name " + name)


def _sketch_plan_resolve_name_alias_present_typed(
    ctx: "CadContext",
    name: str,
    expected_kind: str | None,
    candidates: list["adsk.core.Base"],
) -> "adsk.core.Base":
    physical = [
        entity for entity in candidates if getattr(entity, "name", None) == name
    ]
    raw_alias = _sketch_plan_alias_value_observed(ctx, name)
    if raw_alias is not None:
        if not raw_alias:
            raise ValueError("Entity alias is empty")
        target = ctx.resolve(
            _sketch_plan_cast(
                "object", _sketch_plan_json_module.loads(raw_alias)
            ),
            None,
        )
        if expected_kind is None or _sketch_plan_kind(target) == expected_kind:
            physical.append(target)
    return _sketch_plan_unique(physical, "Entity name " + name)


def _sketch_plan_fields(
    data: object,
    required: tuple[str, ...] = (),
    optional: tuple[str, ...] = (),
) -> None:
    if not isinstance(data, dict):
        raise ValueError("Command data must be an object")
    fields = _sketch_plan_cast("dict[str, object]", data)
    missing = set(required) - fields.keys()
    unknown = fields.keys() - set(required) - set(optional)
    if missing or unknown:
        raise ValueError(
            "Missing inputs: %s; unsupported inputs: %s"
            % (sorted(missing), sorted(unknown))
        )


def _sketch_plan_entities(
    ctx: "CadContext", refs: object, sketch: "adsk.fusion.Sketch"
) -> list["adsk.core.Base"]:
    if not isinstance(refs, list) or not refs:
        raise ValueError("entities must be a nonempty array of references")
    entities: list[adsk.core.Base] = []
    references = _sketch_plan_cast("list[object]", refs)
    for reference in references:
        if isinstance(reference, dict):
            row = _sketch_plan_cast("dict[str, object]", reference)
            if "entity" in row or "point" in row:
                _sketch_plan_fields(row, ("entity", "point"))
                selected = ctx.resolve(row["entity"])
                point_selector = _sketch_plan_cast("str", row["point"])
                point = {
                    "start": "startSketchPoint",
                    "end": "endSketchPoint",
                    "center": "centerSketchPoint",
                }.get(point_selector)
                if point is None:
                    raise ValueError("Point selector must be start, end, or center")
                selected_point = getattr(selected, point, None)
                if selected_point is None:
                    raise ValueError("Sketch entity has no requested point selector")
                entity = _sketch_plan_cast("adsk.core.Base", selected_point)
            else:
                entity = ctx.resolve(row)
        else:
            entity = ctx.resolve(reference)
        if getattr(entity, "parentSketch", None) != sketch:
            raise ValueError("All entities must belong to the selected sketch")
        entities.append(entity)
    return entities


def _sketch_plan_target(
    ctx: "CadContext", ref: object
) -> "adsk.fusion.Sketch":
    sketch = _sketch_plan_cast(
        "adsk.fusion.Sketch", ctx.resolve(ref, "sketch")
    )
    if (
        getattr(sketch, "assemblyContext", None) is not None
        or getattr(sketch, "parentComponent", None) != ctx.component
    ):
        raise ValueError(
            "Sketch edits require a native sketch in the selected component"
        )
    setattr(ctx, "_sketch_plan_target", sketch)
    return sketch


def _sketch_plan_identity(ctx: "CadContext") -> "JsonRecord":
    ctx.assert_identity()
    return {"creationId": ctx.doc.creationId, "name": ctx.doc.name}


def _sketch_plan_length(ctx: "CadContext", expression: object) -> float:
    if not isinstance(expression, str) or not expression.strip():
        raise ValueError(
            "Dimension expressions must be nonempty strings with units or parameter references"
        )
    text = expression.strip()
    words = _sketch_plan_cast("list[str]", _sketch_plan_re.findall(
        r"[A-Za-z_][A-Za-z_0-9]*",
        _sketch_plan_re.sub(
            r"(?<![A-Za-z_0-9])(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?",
            "",
            text,
        ),
    ))
    constants = {
        "pi", "PI", "e", "sin", "cos", "tan", "asin", "acos", "atan",
        "atan2", "sqrt", "abs", "min", "max", "floor", "ceil", "round",
        "exp", "log", "ln",
    }
    if not any(word not in constants for word in words):
        raise ValueError(
            "Explicit units or a parameter reference are required: " + text
        )
    manager = ctx.design.unitsManager
    if not manager.isValidExpression(text, "cm"):
        raise ValueError(
            "Invalid or incompatible expression %r for units %r" % (text, "cm")
        )
    if manager.isValidExpression(text, "cm/cm"):
        raise ValueError("Dimensionless expression cannot implicitly acquire units: " + text)
    value = manager.evaluateExpression(text, "cm")
    if not _sketch_plan_math.isfinite(value):
        raise ValueError("Expression evaluated to a non-finite value: " + text)
    return value


def _sketch_plan_existing(
    ctx: "CadContext", sketch: "adsk.fusion.Sketch"
) -> tuple[list[_SketchExisting], list["JsonRecord"]]:
    recognized: list[_SketchExisting] = []
    unknown: list[JsonRecord] = []
    for entity in _sketch_plan_items(sketch.geometricConstraints) + _sketch_plan_items(
        sketch.sketchDimensions
    ):
        native = _sketch_plan_cast("adsk.core.Base", entity)
        shape = _SKETCH_RECOGNITION.get(_sketch_plan_kind(native))
        if shape is None:
            unknown.append(_sketch_plan_ref(ctx, native))
            continue
        mode, props = shape
        selected = [
            getattr(entity, prop, None)
            for prop in props
        ]
        if any(selected_entity is None for selected_entity in selected):
            unknown.append(_sketch_plan_ref(ctx, native))
            continue
        recognized.append(
            {
                "type": mode,
                "entities": _sketch_plan_cast(
                    "list[adsk.core.Base]", selected
                ),
                "ref": _sketch_plan_ref(ctx, native),
                "orientation": _sketch_plan_cast(
                    "int | None", getattr(entity, "orientation", None)
                ),
                "driving": _sketch_plan_cast(
                    "bool | None", getattr(entity, "isDriving", None)
                ),
            }
        )
    return recognized, unknown


def _sketch_plan_same_entities(
    left: "_SketchPlanSequence[adsk.core.Base]",
    right: "_SketchPlanSequence[adsk.core.Base]",
) -> bool:
    return len(left) == len(right) and all(
        any(a == b for b in right) for a in left
    )


def _sketch_plan_has_direct(
    existing: "_SketchPlanSequence[_SketchExisting | _SketchPending]",
    mode: str,
    entities: "_SketchPlanSequence[adsk.core.Base]",
) -> bool:
    for item in existing:
        if (
            item["type"] == mode
            and _sketch_plan_same_entities(item["entities"], entities)
        ):
            return True
    return False


def _sketch_plan_has_radius(
    existing: "_SketchPlanSequence[_SketchExisting | _SketchPending]",
    entity: "adsk.core.Base",
    check_budget: "_SketchPlanCallable[[], None]",
) -> bool:
    def equal_to(left: "adsk.core.Base", right: "adsk.core.Base") -> bool:
        reached = [left]
        changed = True
        while changed:
            check_budget()
            changed = False
            for item in existing:
                if item["type"] != "equal" or len(item["entities"]) != 2:
                    continue
                a, b = item["entities"]
                if a in reached and b not in reached:
                    reached.append(b)
                    changed = True
                elif b in reached and a not in reached:
                    reached.append(a)
                    changed = True
        return right in reached

    for item in existing:
        if (
            item["type"] == "radius"
            and len(item["entities"]) == 1
            and equal_to(item["entities"][0], entity)
        ):
            return True
    return False


def _sketch_plan_has_distance(
    existing: "_SketchPlanSequence[_SketchExisting | _SketchPending]",
    entities: "_SketchPlanSequence[adsk.core.Base]",
    orientation: int | None,
    check_budget: "_SketchPlanCallable[[], None]",
) -> bool:
    def equivalent(
        left: "adsk.core.Base", right: "adsk.core.Base"
    ) -> bool:
        reached = [left]
        changed = True
        while changed:
            check_budget()
            changed = False
            for item in existing:
                if item["type"] != "coincident" or len(item["entities"]) != 2:
                    continue
                a, b = item["entities"]
                if any(
                    _sketch_plan_kind(entity) != "point" for entity in (a, b)
                ):
                    continue
                if a in reached and b not in reached:
                    reached.append(b)
                    changed = True
                elif b in reached and a not in reached:
                    reached.append(a)
                    changed = True
        return right in reached

    for item in existing:
        if (
            item["type"] != "distance"
            or len(item["entities"]) != 2
            or len(entities) != 2
            or item["orientation"] != orientation
        ):
            continue
        a, b = item["entities"]
        c, d = entities
        if (
            equivalent(a, c) and equivalent(b, d)
        ) or (
            equivalent(a, d) and equivalent(b, c)
        ):
            return True
    return False


def _sketch_plan_rectangles(
    lines: list["adsk.fusion.SketchLine"],
    tolerance: float,
    check_budget: "_SketchPlanCallable[[], None] | None" = None,
) -> list[list["adsk.fusion.SketchLine"]]:
    def near(
        left: "adsk.fusion.SketchPoint", right: "adsk.fusion.SketchPoint"
    ) -> bool:
        return _sketch_plan_math.dist(
            _sketch_plan_xyz(left.geometry), _sketch_plan_xyz(right.geometry)
        ) <= tolerance

    def ends(line: "adsk.fusion.SketchLine") -> list["adsk.fusion.SketchPoint"]:
        return [line.startSketchPoint, line.endSketchPoint]

    remaining = list(lines)
    result: list[list[adsk.fusion.SketchLine]] = []
    while remaining:
        if check_budget:
            check_budget()
        group = [remaining.pop(0)]
        changed = True
        while changed:
            if check_budget:
                check_budget()
            changed = False
            for line in list(remaining):
                if any(
                    near(a, b)
                    for member in group
                    for a in ends(member)
                    for b in ends(line)
                ):
                    group.append(line)
                    remaining.remove(line)
                    changed = True
        if len(group) != 4:
            continue
        if any(
            sum(
                near(point, other_point)
                for other in group
                if other != line
                for other_point in ends(other)
            )
            != 1
            for line in group
            for point in ends(line)
        ):
            continue
        first = group[0]
        ordered = [first]
        end = first.endSketchPoint
        while len(ordered) < 4:
            nxt = next(
                (
                    line
                    for line in group
                    if line not in ordered
                    and any(near(end, point) for point in ends(line))
                ),
                None,
            )
            if nxt is None:
                break
            end = (
                nxt.endSketchPoint
                if near(end, nxt.startSketchPoint)
                else nxt.startSketchPoint
            )
            ordered.append(nxt)
        if len(ordered) != 4:
            continue
        vectors = [
            (
                line.endSketchPoint.geometry.x - line.startSketchPoint.geometry.x,
                line.endSketchPoint.geometry.y - line.startSketchPoint.geometry.y,
            )
            for line in ordered
        ]
        lengths = [_sketch_plan_math.hypot(*vector) for vector in vectors]
        if min(lengths) <= tolerance:
            continue
        if all(
            abs(left[0] * right[0] + left[1] * right[1])
            <= 1e-7 * left_length * right_length
            for left, right, left_length, right_length in zip(
                vectors,
                vectors[1:] + vectors[:1],
                lengths,
                lengths[1:] + lengths[:1],
            )
        ):
            result.append(ordered)
    return result


def _sketch_plan_relation_horizontal(
    entities: list["adsk.core.Base"],
) -> None:
    if any(_sketch_plan_kind(entity) != "SketchLine" for entity in entities):
        raise ValueError("Line relation requires lines")


def _sketch_plan_relation_vertical(
    entities: list["adsk.core.Base"],
) -> None:
    if any(_sketch_plan_kind(entity) != "SketchLine" for entity in entities):
        raise ValueError("Line relation requires lines")


def _sketch_plan_relation_parallel(
    entities: list["adsk.core.Base"],
) -> None:
    if any(_sketch_plan_kind(entity) != "SketchLine" for entity in entities):
        raise ValueError("Line relation requires lines")


def _sketch_plan_relation_perpendicular(
    entities: list["adsk.core.Base"],
) -> None:
    if any(_sketch_plan_kind(entity) != "SketchLine" for entity in entities):
        raise ValueError("Line relation requires lines")


def _sketch_plan_relation_concentric(
    entities: list["adsk.core.Base"],
) -> None:
    if any(
        _sketch_plan_kind(entity) not in ("SketchCircle", "SketchArc")
        for entity in entities
    ):
        raise ValueError("concentric requires circular curves")


def _sketch_plan_relation_equal(
    entities: list["adsk.core.Base"],
) -> None:
    kinds = [_sketch_plan_kind(entity) for entity in entities]
    if not (
        all(kind == "SketchLine" for kind in kinds)
        or all(kind in ("SketchCircle", "SketchArc") for kind in kinds)
    ):
        raise ValueError("equal requires compatible lines or circular curves")


def _sketch_plan_relation_coincident(
    entities: list["adsk.core.Base"],
) -> None:
    if _sketch_plan_kind(entities[0]) != "point":
        raise ValueError("coincident starts with a point")


def _sketch_plan_relation_horizontal_points(
    entities: list["adsk.core.Base"],
) -> None:
    if any(_sketch_plan_kind(entity) != "point" for entity in entities):
        raise ValueError("Point relation requires points")


def _sketch_plan_relation_vertical_points(
    entities: list["adsk.core.Base"],
) -> None:
    if any(_sketch_plan_kind(entity) != "point" for entity in entities):
        raise ValueError("Point relation requires points")


def _sketch_plan_xyz(
    value: "adsk.core.Point3D | adsk.core.Vector3D",
) -> list[float]:
    return [float(value.x), float(value.y), float(value.z)]


def _sketch_plan_geometry(geometry: "adsk.core.Base") -> "JsonRecord":
    result: JsonRecord = {"type": _sketch_plan_kind(geometry)}
    for key in ("center", "normal", "majorAxis", "minorAxis", "startPoint", "endPoint"):
        if hasattr(geometry, key):
            result[key] = _sketch_plan_xyz(
                _sketch_plan_cast(
                    "adsk.core.Point3D | adsk.core.Vector3D",
                    getattr(geometry, key),
                )
            )
    for key in ("radius", "majorRadius", "minorRadius", "startAngle", "endAngle"):
        if hasattr(geometry, key):
            result[key] = float(
                _sketch_plan_cast("int | float", getattr(geometry, key))
            )
    return result


def _sketch_plan_curve_snapshot(
    ctx: "CadContext", entity: "adsk.core.Base"
) -> "JsonRecord":
    curve = _sketch_plan_cast("adsk.fusion.SketchCurve", entity)
    result: JsonRecord = {
        "ref": _sketch_plan_ref(ctx, entity),
        "objectType": entity.objectType,
        "isConstruction": curve.isConstruction,
        "geometry": _sketch_plan_geometry(
            _sketch_plan_cast("adsk.core.Base", getattr(curve, "geometry"))
        ),
    }
    for key in (
        "isValid",
        "isVisible",
        "isFixed",
        "isReference",
        "isFullyConstrained",
        "errorOrWarningMessage",
    ):
        if hasattr(curve, key):
            result[key] = _sketch_plan_cast(
                "bool | str", getattr(curve, key)
            )
    if hasattr(curve, "boundingBox"):
        bounds = _sketch_plan_cast(
            "adsk.core.BoundingBox3D", getattr(curve, "boundingBox")
        )
        result["bounds"] = {
            "min": _sketch_plan_xyz(bounds.minPoint),
            "max": _sketch_plan_xyz(bounds.maxPoint),
        }
    return result


def _sketch_plan_state(
    ctx: "CadContext", sketch: "adsk.fusion.Sketch"
) -> "JsonRecord":
    return {
        "points": [
            _sketch_plan_xyz(
                _sketch_plan_cast(
                    "adsk.fusion.SketchPoint", raw_point
                ).geometry
            )
            for raw_point in _sketch_plan_items(sketch.sketchPoints)
        ],
        "curves": [
            _sketch_plan_curve_snapshot(ctx, _sketch_plan_cast("adsk.core.Base", entity))
            for entity in _sketch_plan_items(sketch.sketchCurves)
        ],
        "constraints": [
            _sketch_plan_ref(ctx, _sketch_plan_cast("adsk.core.Base", entity))
            for entity in _sketch_plan_items(sketch.geometricConstraints)
        ],
        "dimensions": [
            {
                "ref": _sketch_plan_ref(
                    ctx,
                    _sketch_plan_cast("adsk.core.Base", dimension),
                ),
                "expression": _sketch_plan_cast(
                    "adsk.fusion.SketchDimension", dimension
                ).parameter.expression,
                "driving": _sketch_plan_cast(
                    "adsk.fusion.SketchDimension", dimension
                ).isDriving,
            }
            for dimension in _sketch_plan_items(sketch.sketchDimensions)
        ],
        "healthState": int(_sketch_plan_cast("int", sketch.healthState)),
        "message": sketch.errorOrWarningMessage,
    }


def _sketch_plan_start(
    ctx: "CadContext",
    sketch: "adsk.fusion.Sketch",
    curves: list["adsk.core.Base"],
    maximum: int,
    tolerance: float,
    seconds: int | float,
    started: float,
) -> "_SketchPlanWork":
    def budget() -> None:
        if _sketch_plan_time.monotonic() - started > seconds:
            raise ValueError(
                "Sketch recognition exceeded maxSeconds; no mutations were made"
            )

    if len(curves) > maximum:
        raise ValueError("Sketch recognition exceeds maxEntities; narrow the selection")
    existing, unknown = _sketch_plan_existing(ctx, sketch)
    proposals: list[JsonRecord] = []
    skipped: list[JsonRecord] = []
    recognized: list[JsonRecord] = []
    pending: list[_SketchExisting | _SketchPending] = list(existing)

    return {
        "sketch": sketch,
        "curves": curves,
        "maximum": maximum,
        "tolerance": tolerance,
        "seconds": seconds,
        "started": started,
        "existing": existing,
        "unknown": unknown,
        "proposals": proposals,
        "skipped": skipped,
        "recognized": recognized,
        "pending": pending,
        "budget": budget,
    }


def _sketch_plan_propose_dimension(
    ctx: "CadContext",
    work: "_SketchPlanWork",
    mode: str,
    entities: list["adsk.core.Base"],
    reason: str,
    command: "JsonRecord",
    already_exists: bool,
    orientation: int | None = None,
) -> None:
    if already_exists:
        work["skipped"].append(
            {
                "reason": "existing constraint or dimension",
                "type": mode,
                "entities": [_sketch_plan_ref(ctx, entity) for entity in entities],
            }
        )
        return
    if all(
        getattr(entity, "isFullyConstrained", False)
        or getattr(entity, "isFixed", False)
        or getattr(entity, "isReference", False)
        for entity in entities
    ):
        work["skipped"].append(
            {
                "reason": "fixed, referenced or fully constrained",
                "type": mode,
                "entities": [_sketch_plan_ref(ctx, entity) for entity in entities],
            }
        )
        return
    work["proposals"].append(
        {
            "id": "p%d" % (len(work["proposals"]) + 1),
            "operation": "sketch.dimension",
            "reason": reason,
            "data": command,
        }
    )
    work["pending"].append(
        {"type": mode, "entities": entities, "orientation": orientation}
    )


def _sketch_plan_recognize_circle(
    ctx: "CadContext", work: "_SketchPlanWork", curve: "adsk.core.Base"
) -> None:
    circle = _sketch_plan_cast("adsk.fusion.SketchCircle", curve)
    if _sketch_plan_cast("adsk.fusion.SketchCurve", circle).isConstruction:
        return
    work["budget"]()
    entities: list[adsk.core.Base] = [circle]
    already_exists = _sketch_plan_has_radius(
        work["pending"], circle, work["budget"]
    )
    work["recognized"].append(
        {"type": "circle", "entities": [_sketch_plan_ref(ctx, circle)]}
    )
    _sketch_plan_propose_dimension(
        ctx,
        work,
        "radius",
        entities,
        "Recognized analytic SketchCircle",
        {
            "type": "radius",
            "entities": [_sketch_plan_ref(ctx, circle)],
            "expression": "%.17g cm" % circle.radius,
            "text": ["10 mm", "10 mm", "0 mm"],
        },
        already_exists,
    )


def _sketch_plan_recognize_ellipse(
    ctx: "CadContext", work: "_SketchPlanWork", curve: "adsk.core.Base"
) -> None:
    ellipse = _sketch_plan_cast("adsk.fusion.SketchEllipse", curve)
    if _sketch_plan_cast("adsk.fusion.SketchCurve", ellipse).isConstruction:
        return
    work["recognized"].append(
        {"type": "ellipse", "entities": [_sketch_plan_ref(ctx, ellipse)]}
    )
    for mode, value in (
        ("majorRadius", ellipse.majorAxisRadius),
        ("minorRadius", ellipse.minorAxisRadius),
    ):
        work["budget"]()
        entities: list[adsk.core.Base] = [ellipse]
        already_exists = _sketch_plan_has_direct(
            work["pending"], mode, entities
        )
        _sketch_plan_propose_dimension(
            ctx,
            work,
            mode,
            entities,
            "Recognized analytic SketchEllipse",
            {
                "type": mode,
                "entities": [_sketch_plan_ref(ctx, ellipse)],
                "expression": "%.17g cm" % value,
                "text": ["10 mm", "10 mm", "0 mm"],
            },
            already_exists,
        )


def _sketch_plan_recognize_rectangles(
    ctx: "CadContext",
    work: "_SketchPlanWork",
    lines: list["adsk.fusion.SketchLine"],
) -> None:
    aligned = adsk.fusion.DimensionOrientations.AlignedDimensionOrientation
    for rectangle in _sketch_plan_rectangles(
        lines, work["tolerance"], work["budget"]
    ):
        work["recognized"].append(
            {
                "type": "rectangle",
                "entities": [
                    _sketch_plan_ref(ctx, line) for line in rectangle
                ],
            }
        )
        for line, opposite in (
            (rectangle[0], rectangle[2]),
            (rectangle[1], rectangle[3]),
        ):
            candidates = (
                [line.startSketchPoint, line.endSketchPoint],
                [opposite.startSketchPoint, opposite.endSketchPoint],
            )

            def same_side_dimension(item: _SketchExisting | _SketchPending) -> bool:
                if item["type"] != "distance" or not any(
                    _sketch_plan_has_distance(
                        work["pending"],
                        pair,
                        item["orientation"],
                        work["budget"],
                    )
                    for pair in candidates
                ):
                    return False
                a, b = line.startSketchPoint.geometry, line.endSketchPoint.geometry
                valid = [aligned]
                if abs(a.y - b.y) <= work["tolerance"]:
                    valid.append(
                        adsk.fusion.DimensionOrientations.HorizontalDimensionOrientation
                    )
                if abs(a.x - b.x) <= work["tolerance"]:
                    valid.append(
                        adsk.fusion.DimensionOrientations.VerticalDimensionOrientation
                    )
                return item["orientation"] in valid

            if not any(same_side_dimension(item) for item in work["pending"]):
                a, b = line.startSketchPoint.geometry, line.endSketchPoint.geometry
                entities = _sketch_plan_cast(
                    "list[adsk.core.Base]", candidates[0]
                )
                work["budget"]()
                already_exists = _sketch_plan_has_distance(
                    work["pending"], entities, aligned, work["budget"]
                )
                _sketch_plan_propose_dimension(
                    ctx,
                    work,
                    "distance",
                    entities,
                    "Recognized rectangle side; opposite-side dimensions also checked",
                    {
                        "type": "distance",
                        "entities": [_sketch_plan_ref(ctx, entity) for entity in entities],
                        "expression": "%.17g cm"
                        % _sketch_plan_math.dist(
                            _sketch_plan_xyz(a), _sketch_plan_xyz(b)
                        ),
                        "text": ["10 mm", "10 mm", "0 mm"],
                        "orientation": "aligned",
                    },
                    already_exists,
                    aligned,
                )


def _sketch_plan_recognize_all(
    ctx: "CadContext", work: "_SketchPlanWork"
) -> None:
    lines: list[adsk.fusion.SketchLine] = []
    for curve in work["curves"]:
        work["budget"]()
        kind = _sketch_plan_kind(curve)
        if kind == "SketchCircle":
            _sketch_plan_recognize_circle(ctx, work, curve)
        elif kind == "SketchEllipse":
            _sketch_plan_recognize_ellipse(ctx, work, curve)
        elif kind == "SketchLine":
            line = _sketch_plan_cast("adsk.fusion.SketchLine", curve)
            if not line.isConstruction:
                lines.append(line)
    _sketch_plan_recognize_rectangles(ctx, work, lines)


def _sketch_plan_propose_constraint(
    ctx: "CadContext",
    work: "_SketchPlanWork",
    mode: str,
    entities: list["adsk.core.Base"],
) -> None:
    work["budget"]()
    if _sketch_plan_has_direct(work["pending"], mode, entities):
        work["skipped"].append(
            {
                "reason": "existing constraint or dimension",
                "type": mode,
                "entities": [_sketch_plan_ref(ctx, entity) for entity in entities],
            }
        )
        return
    if all(
        getattr(entity, "isFullyConstrained", False)
        or getattr(entity, "isFixed", False)
        or getattr(entity, "isReference", False)
        for entity in entities
    ):
        work["skipped"].append(
            {
                "reason": "fixed, referenced or fully constrained",
                "type": mode,
                "entities": [_sketch_plan_ref(ctx, entity) for entity in entities],
            }
        )
        return
    command: JsonRecord = {
        "type": mode,
        "entities": [_sketch_plan_ref(ctx, entity) for entity in entities],
    }
    work["proposals"].append(
        {
            "id": "p%d" % (len(work["proposals"]) + 1),
            "operation": "sketch.constrain",
            "reason": "Explicitly requested relation",
            "data": command,
        }
    )
    work["pending"].append(
        {"type": mode, "entities": entities, "orientation": None}
    )


def _sketch_plan_add_relation_one(
    ctx: "CadContext",
    sketch: "adsk.fusion.Sketch",
    work: "_SketchPlanWork",
    mode: str,
    refs: object,
    handler: "_SketchPlanCallable[[list[adsk.core.Base]], None]",
) -> None:
    entities = _sketch_plan_entities(ctx, refs, sketch)
    handler(entities)
    _sketch_plan_propose_constraint(ctx, work, mode, entities)


def _sketch_plan_add_relation_two(
    ctx: "CadContext",
    sketch: "adsk.fusion.Sketch",
    work: "_SketchPlanWork",
    mode: str,
    refs: object,
    handler: "_SketchPlanCallable[[list[adsk.core.Base]], None]",
) -> None:
    entities = _sketch_plan_entities(ctx, refs, sketch)
    handler(entities)
    if entities[0] == entities[1]:
        work["skipped"].append({"reason": "same native entity", "type": mode})
    else:
        _sketch_plan_propose_constraint(ctx, work, mode, entities)


def _sketch_plan_finish(
    ctx: "CadContext",
    work: "_SketchPlanWork",
    options: "JsonRecord",
    relation_count: int,
) -> "JsonRecord":
    sketch = work["sketch"]
    curves = work["curves"]
    existing = work["existing"]
    proposals = work["proposals"]
    skipped = work["skipped"]
    recognized = work["recognized"]
    state = _sketch_plan_state(ctx, sketch)
    work["budget"]()
    fingerprint = _sketch_plan_hashlib.sha256(
        _sketch_plan_json_module.dumps(
            state, sort_keys=True, allow_nan=False
        ).encode()
    ).hexdigest()
    plan: JsonRecord = {
        "schemaVersion": 1,
        "documentIdentity": _sketch_plan_identity(ctx),
        "sketch": _sketch_plan_ref(ctx, sketch),
        "fingerprint": fingerprint,
        "options": options,
        "proposals": proposals,
    }
    return {
        "schemaVersion": 1,
        "success": True,
        "status": "pass",
        "operation": "sketch.dimension-plan",
        "documentIdentity": _sketch_plan_identity(ctx),
        "sketch": _sketch_plan_ref(ctx, sketch),
        "units": {"length": "cm", "angle": "rad"},
        "frame": {"space": "sketch", "sketch": _sketch_plan_ref(ctx, sketch)},
        "associativity": "snapshot",
        "warnings": (
            [sketch.errorOrWarningMessage]
            if sketch.errorOrWarningMessage
            else []
        ),
        "method": "Public Fusion sketch SDK; explicit constraints and reviewed proposals",
        "limitations": [
            "Kernel changes are not atomic. Inspect partial results before retry.",
            "Raw coordinates and transforms are snapshots; only explicit bindings persist.",
        ],
        "plan": plan,
        "recognized": recognized,
        "skipped": skipped,
        "existing": [
            {
                "type": item["type"],
                "ref": item["ref"],
                "entities": [
                    _sketch_plan_ref(ctx, entity) for entity in item["entities"]
                ],
                "driving": item["driving"],
            }
            for item in existing
        ],
        "unrecognizedConstraints": work["unknown"],
        "mutation": False,
        "work": {
            "entities": len(curves),
            "maxEntities": work["maximum"],
            "proposals": len(proposals),
            "candidatePairsUpperBound": len(curves) * (len(curves) - 1) // 2,
            "relations": relation_count,
            "maxSeconds": work["seconds"],
            "elapsedSeconds": _sketch_plan_time.monotonic() - work["started"],
        },
        "coverage": "Analytic circles/ellipses, isolated four-line rectangles and explicit relations; no solver feasibility claim",
    }
