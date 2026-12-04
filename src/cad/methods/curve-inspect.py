import time


_curve_query_plans: "Sequence[tuple[JsonObject, Callable[[object, JsonObject], tuple[list[adsk.core.Base], JsonRecord]]]]" = ()
_curve_basic_reference_resolver: "Callable[[CadContext, object, str | None], CadEntity] | None" = None
_curve_observed_slots: "Sequence[JsonRecord]" = ()
_curve_alias_shapes: "Mapping[str, str]" = {}


def _curve_query_dispatch(
    ctx: "CadContext", data: "JsonObject"
) -> "tuple[list[adsk.core.Base], JsonRecord]":
    for query, resolver in _curve_query_plans:
        if data == query:
            return resolver(ctx, data)
    raise ValueError("Reference query was not included in the observed plan")


def _curve_is_query_reference(value: object) -> bool:
    return isinstance(value, dict) and "query" in value


def _curve_query_reference(value: object) -> "JsonObject":
    return _entity_json_object(_cad_cast("JsonValue", value), "Reference")


def _curve_reference_resolver(
    ctx: "CadContext", ref: object, kind: str | None = None
) -> "CadEntity":
    if _curve_is_query_reference(ref):
        return _entity_resolve_reference_impl(
            ctx,
            _curve_query_reference(ref),
            kind,
            _curve_query_dispatch,
        )
    if _curve_basic_reference_resolver is None:
        raise RuntimeError("Basic reference resolver was not included")
    return _curve_basic_reference_resolver(
        ctx, _cad_cast("str | JsonObject", ref), kind
    )


def _curve_basic_reference_name_alias(
    ctx: "CadContext",
    data: "JsonObject",
    kind: str | None,
    component: "adsk.fusion.Component",
    occurrence: "adsk.fusion.Occurrence | None",
    resolve_reference: "Callable[[object, str | None], CadEntity]",
    matches: "list[CadEntity]",
) -> "CadEntity":
    name = _cad_cast("str", data["name"])
    alias_snapshot = _cad_basic_reference_name_present_snapshot(ctx, name)
    target = resolve_reference(_cad_cast(object, json.loads(alias_snapshot)), None)
    native = _cad_cast(
        "adsk.core.Base", getattr(target, "nativeObject", None) or target
    )
    expected_shape = _curve_alias_shapes.get(name)
    parent_component = _cad_cast(
        "adsk.fusion.Component | None", getattr(native, "parentComponent", None)
    )
    if parent_component is None:
        parent_sketch = _cad_cast(
            "adsk.fusion.Sketch | None", getattr(native, "parentSketch", None)
        )
        if parent_sketch is not None:
            parent_component = parent_sketch.parentComponent
    target_occurrence = _cad_cast(
        "adsk.fusion.Occurrence | None",
        getattr(native, "assemblyContext", None),
    )
    if (
        expected_shape is not None
        and native.objectType == expected_shape
        and parent_component == component
        and occurrence is None
        and target_occurrence is None
    ):
        matches.append(target)
    return _cad_unique(matches, "Reference " + name)


def _curve_basic_reference_name_alias_root_sketch(
    ctx: "CadContext",
    data: "JsonObject",
    kind: str | None,
    component: "adsk.fusion.Component",
    occurrence: "adsk.fusion.Occurrence | None",
    resolve_reference: "Callable[[object, str | None], CadEntity]",
    matches: "list[CadEntity]",
) -> "CadEntity":
    name = _cad_cast("str", data["name"])
    alias_snapshot = _cad_basic_reference_name_present_snapshot(ctx, name)
    target = resolve_reference(_cad_cast(object, json.loads(alias_snapshot)), None)
    native = _cad_cast(
        "adsk.core.Base", getattr(target, "nativeObject", None) or target
    )
    parent_component = _cad_cast(
        "adsk.fusion.Component | None", getattr(native, "parentComponent", None)
    )
    target_occurrence = _cad_cast(
        "adsk.fusion.Occurrence | None",
        getattr(native, "assemblyContext", None),
    )
    if (
        (kind is None or kind == "sketch")
        and native.objectType == "adsk::fusion::Sketch"
        and parent_component == component
        and occurrence is None
        and target_occurrence is None
    ):
        matches.append(target)
    return _cad_unique(matches, "Reference " + name)


def _model_fields(
    data: "JsonObject", required: tuple[str, ...], optional: tuple[str, ...]
) -> None:
    missing = set(required) - data.keys()
    unknown = data.keys() - set(required) - set(optional)
    if missing or unknown:
        raise ValueError(
            "Missing inputs: %s; unsupported inputs: %s"
            % (sorted(missing), sorted(unknown))
        )


def _sketch_target(
    ctx: "_CadQueryContext",
    reference: object,
    expected: "JsonRecord",
) -> "adsk.fusion.Sketch":
    sketch = _cad_cast("adsk.fusion.Sketch", ctx.resolve(reference))
    if (
        sketch.objectType != expected["objectType"]
        or getattr(sketch, "entityToken", None) != expected["token"]
        or getattr(sketch, "name", None) != expected["name"]
    ):
        raise RuntimeError("Entity kind or reference changed after its snapshot")
    assembly_context = _cad_cast(
        "adsk.fusion.Occurrence | None", sketch.assemblyContext
    )
    if assembly_context is not None or sketch.parentComponent != ctx.component:
        raise ValueError(
            "Sketch edits require a native sketch in the selected component"
        )
    return sketch


def _model_entities(
    ctx: "_CadQueryContext",
    references: object,
    sketch: "adsk.fusion.Sketch",
    expected_slots: "list[JsonRecord]",
) -> "list[CadEntity]":
    if not isinstance(references, list) or not references:
        raise ValueError("entities must be a nonempty array of references")
    references = _cad_cast("list[object]", references)
    if len(references) != len(expected_slots):
        raise RuntimeError("Entity reference list changed after its snapshot")
    entities = [ctx.resolve(reference) for reference in references]
    for entity, expected in zip(entities, expected_slots):
        if (
            entity.objectType != expected["objectType"]
            or getattr(entity, "entityToken", None) != expected["token"]
            or getattr(entity, "name", None) != expected["name"]
        ):
            raise RuntimeError("Entity kind or reference changed after its snapshot")
        if getattr(entity, "parentSketch", None) != sketch:
            raise ValueError("All entities must belong to the selected sketch")
    return entities


def _sketch_identity(ctx: "_CadQueryContext") -> "JsonRecord":
    ctx.assert_identity()
    return {"creationId": ctx.doc.creationId, "name": ctx.doc.name}


def _curve_reference(entity: "adsk.core.Base", kind: str) -> "JsonRecord":
    return {
        "token": _cad_cast("str | None", getattr(entity, "entityToken", None)),
        "kind": kind,
        "name": _cad_cast("str | None", getattr(entity, "name", None)),
        "component": {"kind": "component", "name": "root"},
    }


def _curve_query_serializer(
    ctx: "CadContext", entity: "adsk.core.Base"
) -> "JsonRecord":
    native = _cad_cast(
        "adsk.core.Base", getattr(entity, "nativeObject", None) or entity
    )
    if native == ctx.root:
        return {"kind": "component", "name": "root"}
    kind = native.objectType.split("::")[-1]
    for slot in _curve_observed_slots:
        if slot["objectType"] == native.objectType:
            kind = _cad_cast("str", slot["kind"])
            break
    return _curve_reference(native, kind)


def _curve_distance(
    a: list[float] | tuple[float, ...], b: list[float] | tuple[float, ...]
) -> float:
    return math.sqrt(sum((x - y) ** 2 for x, y in zip(a, b)))


def _curve_segment_distance(
    p: list[float] | tuple[float, ...],
    a: list[float] | tuple[float, ...],
    b: list[float] | tuple[float, ...],
) -> float:
    delta = [y - x for x, y in zip(a, b)]
    norm = sum(x * x for x in delta)
    t = (
        max(
            0,
            min(
                1,
                sum((x - y) * z for x, y, z in zip(p, a, delta)) / norm,
            ),
        )
        if norm
        else 0
    )
    return _curve_distance(p, [x + t * y for x, y in zip(a, delta)])


def _curve_xyz(point: "adsk.core.Point3D") -> list[float]:
    return [point.x, point.y, point.z]


def _curve_intersections(
    polylines: list[list[list[float]]], tolerance: float, deadline: float
) -> list["JsonObject"]:
    segments = [
        (k, i, a, b)
        for k, points in enumerate(polylines)
        for i, (a, b) in enumerate(zip(points, points[1:]))
    ]
    found: list[JsonObject] = []

    def cross(a: list[float], b: list[float], c: list[float]) -> float:
        return (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (
            c[0] - a[0]
        )

    for index, (k, i, a, b) in enumerate(segments):
        if time.monotonic() > deadline:
            raise ValueError("Curve analysis budget exceeded")
        for l, j, c, d in segments[index + 1 :]:
            if k == l and (
                abs(i - j) == 1
                or i == 0
                and j == len(polylines[k]) - 2
                and _curve_distance(a, d) <= tolerance
            ):
                continue
            if any(
                max(a[q], b[q]) + tolerance < min(c[q], d[q])
                or max(c[q], d[q]) + tolerance < min(a[q], b[q])
                for q in (0, 1)
            ):
                continue
            proper = (
                cross(a, b, c) * cross(a, b, d) < 0
                and cross(c, d, a) * cross(c, d, b) < 0
            )
            touching = min(
                _curve_segment_distance(a, c, d),
                _curve_segment_distance(b, c, d),
                _curve_segment_distance(c, a, b),
                _curve_segment_distance(d, a, b),
            ) <= tolerance
            shared = k != l and any(
                _curve_distance(x, y) <= tolerance
                for x in (a, b)
                for y in (c, d)
            )
            if proper or touching and not shared:
                found.append(
                    {
                        "curves": [k, l],
                        "segments": [i, j],
                        "kind": "crossing" if proper else "nearContact",
                    }
                )
    return found


def _curve_limits(
    ctx: "_CadQueryContext", data: "JsonObject"
) -> tuple[float, int, float]:
    if data.get("schemaVersion") != 1 or data.get("frame") != "sketch":
        raise ValueError("GM07 requires version 1 and sketch frame")
    tolerance = ctx.length(data.get("tolerance", "0.001 mm"))
    maximum, budget = data.get("maxSamples", 2000), data.get("budgetMs", 10000)
    if (
        not math.isfinite(tolerance)
        or tolerance <= 0
        or type(maximum) is not int
        or not 2 <= maximum <= 10000
        or type(budget) is not int
        or not 1 <= budget <= 120000
    ):
        raise ValueError("Invalid curve tolerance/work budget")
    return tolerance, maximum, time.monotonic() + budget / 1000


def _curve_evidence(
    entities: list["CadEntity"],
    expected_slots: "list[JsonRecord]",
    tolerance: float,
    maximum: int,
    deadline: float,
) -> "JsonObject":
    polylines, evidence, cusps = _cad_cast(
        "tuple[list[list[list[float]]], list[JsonObject], list[JsonObject]]",
        ([], [], []),
    )
    total = 0
    for index, entity in enumerate(entities):
        if time.monotonic() > deadline:
            raise ValueError("Curve analysis budget exceeded")
        evaluator = _cad_cast(
            "adsk.core.Curve3D", getattr(entity, "geometry")
        ).evaluator
        ok, start, end = evaluator.getParameterExtents()
        if not ok:
            raise ValueError("Curve evaluator has no bounded parameter range")
        ok, points = evaluator.getStrokes(start, end, tolerance)
        if not ok or len(points) < 2:
            raise ValueError("Curve stroke evaluation failed")
        total += len(points)
        if total > maximum:
            raise ValueError("Native stroke count exceeds maxSamples")
        xyz = [_curve_xyz(point) for point in points]
        if any(abs(point[2]) > tolerance for point in xyz):
            raise ValueError(
                "Planar curve inspection/offset requires sketchXY geometry"
            )
        polylines.append(xyz)
        radii, unknown = _cad_cast("tuple[list[float], bool]", ([], False))
        for j in range(65):
            parameter = start + (end - start) * j / 64
            ok, _direction, curvature = evaluator.getCurvature(parameter)
            good, tangent = evaluator.getFirstDerivative(parameter)
            if not ok or not good:
                unknown = True
                continue
            speed = math.hypot(tangent.x, tangent.y)
            if speed < 1e-12:
                cusps.append(
                    {
                        "curve": index,
                        "parameter": parameter,
                        "reason": "zero derivative",
                    }
                )
                continue
            if curvature > 0:
                radii.append(1 / curvature)
        evidence.append(
            {
                "entity": _curve_reference(
                    entity,
                    _cad_cast("str", expected_slots[index]["kind"]),
                ),
                "closed": _curve_distance(xyz[0], xyz[-1]) <= tolerance,
                "sampledMinimumRadius": min(radii) if radii else None,
                "curvatureStatus": "unknown" if unknown else "pass",
                "curvatureSamples": 65,
                "continuity": {"G0": "unknown", "G1": "unknown", "G2": "unknown"},
            }
        )
    groups: list[list[int]] = []
    for i, points in enumerate(polylines):
        adjacent = [
            group
            for group in groups
            if any(
                any(
                    _curve_distance(a, b) <= tolerance
                    for a in (points[0], points[-1])
                    for b in (polylines[j][0], polylines[j][-1])
                )
                for j in group
            )
        ]
        joined = [i]
        for group in adjacent:
            joined.extend(group)
            groups.remove(group)
        groups.append(joined)
    loops: list[JsonObject] = []
    for group in groups:
        endpoints = [
            point for i in group for point in (polylines[i][0], polylines[i][-1])
        ]
        closed = all(
            sum(_curve_distance(point, other) <= tolerance for other in endpoints)
            == 2
            for point in endpoints
        )
        loops.append({"curveIndexes": group, "closed": closed})
    intersections = _curve_intersections(polylines, tolerance, deadline)
    return {
        "curves": evidence,
        "loops": loops,
        "selfIntersections": intersections,
        "cusps": cusps,
        "strokeCount": total,
        "strokeTolerance": tolerance,
        "polylines": polylines,
        "status": (
            "fail"
            if intersections or cusps
            else "unknown"
            if any(curve["curvatureStatus"] == "unknown" for curve in evidence)
            else "pass"
        ),
        "method": "Tolerance-bounded evaluator strokes; sampled signed curvature; endpoint connectivity",
        "limitations": [
            "No continuous global curvature/self-contact certificate. G0/G1/G2 at joins not evaluated."
        ],
    }


def _curve_result(
    ctx: "_CadQueryContext",
    sketch: "adsk.fusion.Sketch",
    sketch_kind: str,
    evidence: "JsonObject",
) -> "JsonObject":
    return dict(
        schemaVersion=1,
        operation="curve.inspect",
        status=evidence["status"],
        documentIdentity=_sketch_identity(ctx),
        units={"length": "cm", "angle": "rad"},
        frame={
            "space": "sketch",
            "sketch": _curve_reference(sketch, sketch_kind),
        },
        associativity="snapshot",
        warnings=[],
        method=evidence["method"],
        limitations=evidence["limitations"],
        provenance={"requirement": "GM07"},
        affected=[],
        inspection=evidence,
    )


def curve_inspect(
    ctx: "_CadQueryContext",
    data: "JsonObject",
    expected_slots: "list[JsonRecord]",
) -> "JsonObject":
    _model_fields(
        data,
        ("schemaVersion", "sketch", "frame", "entities"),
        ("tolerance", "maxSamples", "budgetMs"),
    )
    limits = _curve_limits(ctx, data)
    if not expected_slots:
        raise RuntimeError("Reference kind observation is empty")
    sketch_kind = _cad_cast("str", expected_slots[0]["kind"])
    sketch = _sketch_target(ctx, data["sketch"], expected_slots[0])
    entity_slots = expected_slots[1:]
    entities = _model_entities(ctx, data["entities"], sketch, entity_slots)
    return _curve_result(
        ctx,
        sketch,
        sketch_kind,
        _curve_evidence(entities, entity_slots, *limits),
    )
