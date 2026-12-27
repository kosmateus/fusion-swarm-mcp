import math as _measure_check_math


class _MeasureContext(Protocol):
    @property
    def root(self) -> "adsk.fusion.Component": ...

    def resolve(self, ref: object, kind: str | None = None) -> CadEntity: ...


def _measure_check_fields(
    data: object, required: "tuple[str, ...]", optional: "tuple[str, ...]"
) -> None:
    if not isinstance(data, dict):
        raise ValueError("Measurement data must be an object")
    data = _cad_cast("JsonObject", data)
    missing = [key for key in required if key not in data]
    unsupported = sorted(key for key in data if key not in required + optional)
    if missing or unsupported:
        raise ValueError(
            "Invalid fields: missing %s; unsupported %s"
            % (", ".join(sorted(missing)), ", ".join(unsupported))
        )


def _measure_check_expression(
    ctx: "_MeasureContext", expression: "JsonValue", units: str
) -> float:
    delegate = _cad_cast(
        "Callable[[JsonValue, str], tuple[str, float]] | None",
        getattr(ctx, "expression", None),
    )
    if callable(delegate):
        return delegate(expression, units)[1]
    return _cad_cast(
        "Callable[[JsonValue, str | None, bool], tuple[str, float]]",
        getattr(ctx, "_expression"),
    )(expression, units, False)[1]


def _measure_check_actual(
    ctx: "_MeasureContext",
    data: "JsonObject",
    operation: str,
    dimension: str,
    measure: "Callable[[_MeasureContext, JsonObject, Callable[[float], JsonObject]], JsonObject]",
    convert: "Callable[[float], JsonObject]",
    required: "tuple[str, ...]",
    optional: "tuple[str, ...]",
) -> "tuple[JsonObject, str, float]":
    _measure_check_fields(data, required, optional)
    spec = _cad_cast("JsonObject", data["measurement"])
    _measure_check_fields(spec, ("operation", "data"), ())
    if spec["operation"] != operation:
        raise ValueError("check requires a scalar measure operation")
    actual = measure(ctx, _cad_cast("JsonObject", spec["data"]), convert)
    if _cad_cast("str", actual["dimension"]) != dimension:
        raise RuntimeError("Scalar measurement returned the wrong dimension")
    units = _cad_cast("str", actual["units"])
    return actual, units, _cad_cast("float", actual["value"])


def _measure_check_finish(
    data: "JsonObject",
    actual: "JsonObject",
    units: str,
    low: float | None,
    high: float | None,
    passed: bool,
) -> "JsonObject":
    return {
        "id": data.get("id"),
        "source": data.get("source"),
        "actual": actual,
        "acceptance": {"min": low, "max": high, "units": units},
        "passed": passed,
        "status": "pass" if passed else "fail",
    }


def _measure_check_min(
    ctx: "_MeasureContext",
    data: "JsonObject",
    operation: str,
    dimension: str,
    measure: "Callable[[_MeasureContext, JsonObject, Callable[[float], JsonObject]], JsonObject]",
    convert: "Callable[[float], JsonObject]",
    internal_units: str,
) -> "JsonObject":
    actual, units, actual_value = _measure_check_actual(
        ctx, data, operation, dimension, measure, convert,
        ("measurement", "min"), ("id", "source")
    )
    minimum = _cad_cast(
        "float", convert(_measure_check_expression(ctx, data["min"], internal_units))["value"]
    )
    return _measure_check_finish(
        data, actual, units, minimum, None, actual_value >= minimum
    )


def _measure_check_max(
    ctx: "_MeasureContext",
    data: "JsonObject",
    operation: str,
    dimension: str,
    measure: "Callable[[_MeasureContext, JsonObject, Callable[[float], JsonObject]], JsonObject]",
    convert: "Callable[[float], JsonObject]",
    internal_units: str,
) -> "JsonObject":
    actual, units, actual_value = _measure_check_actual(
        ctx, data, operation, dimension, measure, convert,
        ("measurement", "max"), ("id", "source")
    )
    maximum = _cad_cast(
        "float", convert(_measure_check_expression(ctx, data["max"], internal_units))["value"]
    )
    return _measure_check_finish(
        data, actual, units, None, maximum, actual_value <= maximum
    )


def _measure_check_min_max(
    ctx: "_MeasureContext",
    data: "JsonObject",
    operation: str,
    dimension: str,
    measure: "Callable[[_MeasureContext, JsonObject, Callable[[float], JsonObject]], JsonObject]",
    convert: "Callable[[float], JsonObject]",
    internal_units: str,
) -> "JsonObject":
    actual, units, actual_value = _measure_check_actual(
        ctx, data, operation, dimension, measure, convert,
        ("measurement", "min", "max"), ("id", "source")
    )
    minimum = _cad_cast(
        "float", convert(_measure_check_expression(ctx, data["min"], internal_units))["value"]
    )
    maximum = _cad_cast(
        "float", convert(_measure_check_expression(ctx, data["max"], internal_units))["value"]
    )
    if minimum > maximum:
        raise ValueError("min exceeds max")
    return _measure_check_finish(
        data, actual, units, minimum, maximum,
        actual_value >= minimum and actual_value <= maximum
    )


def _measure_check_expected(
    ctx: "_MeasureContext",
    data: "JsonObject",
    operation: str,
    dimension: str,
    measure: "Callable[[_MeasureContext, JsonObject, Callable[[float], JsonObject]], JsonObject]",
    convert: "Callable[[float], JsonObject]",
    internal_units: str,
) -> "JsonObject":
    actual, units, actual_value = _measure_check_actual(
        ctx, data, operation, dimension, measure, convert,
        ("measurement", "expected"), ("id", "source")
    )
    expected = _cad_cast(
        "float",
        convert(_measure_check_expression(ctx, data["expected"], internal_units))["value"],
    )
    return _measure_check_finish(
        data, actual, units, expected, expected,
        actual_value >= expected and actual_value <= expected
    )


def _measure_check_expected_tolerance(
    ctx: "_MeasureContext",
    data: "JsonObject",
    operation: str,
    dimension: str,
    measure: "Callable[[_MeasureContext, JsonObject, Callable[[float], JsonObject]], JsonObject]",
    convert: "Callable[[float], JsonObject]",
    internal_units: str,
) -> "JsonObject":
    actual, units, actual_value = _measure_check_actual(
        ctx, data, operation, dimension, measure, convert,
        ("measurement", "expected", "tolerance"), ("id", "source")
    )
    expected = _cad_cast(
        "float",
        convert(_measure_check_expression(ctx, data["expected"], internal_units))["value"],
    )
    tolerance = _cad_cast(
        "float",
        convert(_measure_check_expression(ctx, data["tolerance"], internal_units))["value"],
    )
    if tolerance < 0:
        raise ValueError("tolerance must be nonnegative")
    low = expected - tolerance
    high = expected + tolerance
    return _measure_check_finish(
        data, actual, units, low, high,
        actual_value >= low and actual_value <= high
    )


def _measure_check_value(
    value: float, factor: float, units: str, dimension: str
) -> "JsonObject":
    converted = float(value) * factor
    if not _measure_check_math.isfinite(converted):
        raise ValueError("Measurement is non-finite")
    return {"value": converted, "units": units, "dimension": dimension}


def _measure_space(
    ctx: "_MeasureContext", entities: "Sequence[CadEntity]"
) -> "JsonObject":
    root = _cad_cast("adsk.fusion.Component", getattr(ctx, "root"))
    ref = _cad_cast(
        "Callable[[adsk.core.Base], JsonRecord]", getattr(ctx, "ref")
    )
    owners: "list[adsk.fusion.Component]" = []
    assembly = False
    for entity in entities:
        occurrence = (
            entity
            if _cad_kind(entity) == "occurrence"
            else getattr(entity, "assemblyContext", None)
        )
        if occurrence is not None:
            if occurrence not in _cad_items(root.allOccurrences):
                raise ValueError(
                    "Assembly context must be a root-context occurrence; resolve its full occurrence path"
                )
            assembly = True
        else:
            owner = _cad_owner(entity)
            if owner is not None and owner not in owners:
                owners.append(owner)
    if len(owners) > 1 or (assembly and any(owner != root for owner in owners)):
        raise ValueError(
            "Mixed coordinate contexts; supply occurrence-qualified proxy refs for assembly measurements"
        )
    return {
        "space": "assembly" if assembly or owners == [root] else "component local",
        "component": ref(owners[0] if owners and not assembly else root),
    }


def _measure_space_one(
    ctx: "_MeasureContext", entity: "CadEntity"
) -> "JsonObject":
    root = _cad_cast("adsk.fusion.Component", getattr(ctx, "root"))
    ref = _cad_cast(
        "Callable[[adsk.core.Base], JsonRecord]", getattr(ctx, "ref")
    )
    occurrence = getattr(entity, "assemblyContext", None)
    if occurrence is not None:
        if occurrence not in _cad_items(root.allOccurrences):
            raise ValueError(
                "Assembly context must be a root-context occurrence; resolve its full occurrence path"
            )
        return {"space": "assembly", "component": ref(root)}
    owner = _measure_point_owner(entity)
    if owner is None:
        return {"space": "component local", "component": ref(root)}
    return {
        "space": "assembly" if owner == root else "component local",
        "component": ref(owner),
    }


def _measure_point_owner(
    entity: "CadEntity",
) -> "adsk.fusion.Component | None":
    native = _cad_cast(
        "adsk.core.Base", getattr(entity, "nativeObject", None) or entity
    )
    kind = native.objectType.split("::")[-1]
    if kind in ("ConstructionPoint", "SketchPoint") and hasattr(
        native, "component"
    ):
        return _cad_cast("adsk.fusion.Component", getattr(native, "component"))
    if hasattr(native, "parentComponent"):
        return _cad_cast("adsk.fusion.Component", getattr(native, "parentComponent"))
    if hasattr(native, "body"):
        body = _cad_cast("adsk.fusion.BRepBody", getattr(native, "body"))
        return _cad_cast("adsk.fusion.Component", getattr(body, "parentComponent"))
    parent_sketch = _cad_cast(
        "adsk.fusion.Sketch | None", getattr(native, "parentSketch", None)
    )
    if parent_sketch is not None:
        return _cad_cast(
            "adsk.fusion.Component", getattr(parent_sketch, "parentComponent")
        )
    return None


def _measure_geometry(entity: "CadEntity") -> "adsk.core.Base":
    return _cad_cast(
        "adsk.core.Base",
        getattr(entity, "worldGeometry")
        if hasattr(entity, "worldGeometry")
        else getattr(entity, "geometry"),
    )


def _measure_manager_arguments(
    ctx: "_MeasureContext", entities: "Sequence[CadEntity]"
) -> "tuple[Sequence[CadEntity], adsk.fusion.Occurrence | None]":
    root = _cad_cast("adsk.fusion.Component", getattr(ctx, "root"))
    natives = [
        entity
        for entity in entities
        if _cad_kind(entity) != "occurrence"
        and getattr(entity, "assemblyContext", None) is None
        and _cad_owner(entity) not in (None, root)
    ]
    if not natives:
        return entities, None
    owner = _cad_owner(natives[0])
    if len(natives) != len(entities) or any(
        _cad_owner(entity) != owner for entity in entities
    ):
        raise ValueError(
            "Manager measurements require one native component frame or explicit occurrence-qualified refs"
        )
    matches = [
        occurrence
        for occurrence in _cad_items(root.allOccurrences)
        if occurrence.component == owner
    ]
    if len(matches) != 1:
        raise ValueError(
            "Native child-component measurement requires a unique root-context occurrence; found %d"
            % len(matches)
        )
    occurrence = matches[0]
    return [
        _cad_entity_proxy(entity, occurrence) for entity in entities
    ], occurrence


def _measure_scalar_result(
    ctx: "_MeasureContext",
    entity: "CadEntity",
    context: "JsonObject",
    result: "JsonObject",
    method: str,
) -> "JsonObject":
    ref = _cad_cast(
        "Callable[[adsk.core.Base], JsonRecord]", getattr(ctx, "ref")
    )
    result.update(
        ref=ref(entity),
        method=method,
        context=context,
    )
    return result


def _measure_diameter(
    ctx: "_MeasureContext",
    data: "JsonObject",
    convert: "Callable[[float], JsonObject]",
) -> "JsonObject":
    _measure_check_fields(data, ("ref",), ("units",))
    entity = ctx.resolve(data["ref"])
    context = _measure_space(ctx, [entity])
    geometry = _measure_geometry(entity)
    geometry_type = geometry.objectType.split("::")[-1]
    if geometry_type not in ("Cylinder", "Circle3D", "Arc3D", "Sphere"):
        raise ValueError(
            "Radius/diameter requires an analytic cylinder, circle, arc, or sphere; never a bounding box"
        )
    value = _cad_cast("float", getattr(geometry, "radius")) * 2
    return _measure_scalar_result(
        ctx,
        entity,
        context,
        convert(value),
        "analytic " + geometry_type,
    )


def _measure_radius(
    ctx: "_MeasureContext",
    data: "JsonObject",
    convert: "Callable[[float], JsonObject]",
) -> "JsonObject":
    _measure_check_fields(data, ("ref",), ("units",))
    entity = ctx.resolve(data["ref"])
    context = _measure_space(ctx, [entity])
    geometry = _measure_geometry(entity)
    geometry_type = geometry.objectType.split("::")[-1]
    if geometry_type not in ("Cylinder", "Circle3D", "Arc3D", "Sphere"):
        raise ValueError(
            "Radius/diameter requires an analytic cylinder, circle, arc, or sphere; never a bounding box"
        )
    return _measure_scalar_result(
        ctx,
        entity,
        context,
        convert(_cad_cast("float", getattr(geometry, "radius"))),
        "analytic " + geometry_type,
    )


def _measure_distance_minimum(
    ctx: "_MeasureContext",
    data: "JsonObject",
    convert: "Callable[[float], JsonObject]",
) -> "JsonObject":
    _measure_check_fields(data, ("a", "b"), ("mode", "direction", "units", "space"))
    entities = [ctx.resolve(data[key]) for key in ("a", "b")]
    context = _measure_space(ctx, entities)
    arguments, occurrence = _measure_manager_arguments(ctx, entities)
    app = _cad_cast("adsk.core.Application", getattr(ctx, "app"))
    measured = _cad_require_result(
        app.measureManager.measureMinimumDistance(*arguments),
        "Minimum distance",
    )
    result = convert(_cad_cast("float", getattr(measured, "value")))
    scale = _cad_cast("float", convert(1)["value"])
    points = [measured.positionOne.copy(), measured.positionTwo.copy()]
    if occurrence is not None:
        inverse = occurrence.transform2.copy()
        _cad_require_result(inverse.invert(), "Invert measurement occurrence transform")
        for point in points:
            _cad_require_result(
                point.transformBy(inverse),
                "Return closest point to component local frame",
            )
    result.update(
        points=[
            [coordinate * scale for coordinate in (point.x, point.y, point.z)]
            for point in points
        ],
        mode="minimum",
        context=context,
    )
    return result


def _measure_distance_minimum_invalid_options(
    ctx: "_MeasureContext",
    data: "JsonObject",
) -> "JsonObject":
    _measure_check_fields(
        data, ("a", "b"), ("mode", "direction", "units", "space")
    )
    raise ValueError(
        "Minimum mode uses entity contexts; direction/space only apply to point projection modes"
    )


def _measure_point_coordinates(
    ctx: "_MeasureContext", spec: "JsonValue"
) -> "tuple[adsk.core.Point3D, None]":
    point = _cad_cast("Callable[[object], adsk.core.Point3D]", getattr(ctx, "point"))
    return point(spec), None


def _measure_point_reference(
    ctx: "_MeasureContext", spec: "JsonValue"
) -> "tuple[adsk.core.Point3D, CadEntity]":
    entity = ctx.resolve(spec)
    geometry = _measure_geometry(entity)
    if geometry.objectType.split("::")[-1] != "Point3D":
        raise ValueError(
            "Projected/axial modes require point refs or coordinate expression arrays"
        )
    return _cad_cast("adsk.core.Point3D", geometry), entity


def _measure_projected_context_coordinates_assembly(
    ctx: "_MeasureContext",
) -> "JsonObject":
    ref = _cad_cast(
        "Callable[[adsk.core.Base], JsonRecord]", getattr(ctx, "ref")
    )
    root = _cad_cast("adsk.fusion.Component", getattr(ctx, "root"))
    return {"space": "assembly", "component": ref(root)}


def _measure_projected_context_coordinates_component_local(
    ctx: "_MeasureContext",
) -> "JsonObject":
    ref = _cad_cast(
        "Callable[[adsk.core.Base], JsonRecord]", getattr(ctx, "ref")
    )
    component = _cad_cast("adsk.fusion.Component", getattr(ctx, "component"))
    return {"space": "component local", "component": ref(component)}


def _measure_projected_context_one_assembly(
    ctx: "_MeasureContext", entity: "CadEntity"
) -> "JsonObject":
    context = _measure_space_one(ctx, entity)
    if context["space"] != "assembly":
        raise ValueError("Explicit point space disagrees with reference context")
    return context


def _measure_projected_context_one_component_local(
    ctx: "_MeasureContext", entity: "CadEntity"
) -> "JsonObject":
    context = _measure_space_one(ctx, entity)
    if context["space"] != "component local":
        raise ValueError("Explicit point space disagrees with reference context")
    component = _cad_cast("adsk.fusion.Component", getattr(ctx, "component"))
    if _measure_point_owner(entity) != component:
        raise ValueError(
            "Coordinate arrays use the selected component; point refs must use that same component"
        )
    return context


def _measure_projected_context_two_assembly(
    ctx: "_MeasureContext", entities: "Sequence[CadEntity]"
) -> "JsonObject":
    context = _measure_space(ctx, entities)
    if context["space"] != "assembly":
        raise ValueError("Explicit point space disagrees with reference context")
    return context


def _measure_projected_context_two_component_local(
    ctx: "_MeasureContext", entities: "Sequence[CadEntity]"
) -> "JsonObject":
    context = _measure_space(ctx, entities)
    if context["space"] != "component local":
        raise ValueError("Explicit point space disagrees with reference context")
    return context


def _measure_projected_value(
    data: "JsonObject",
    point_a: "adsk.core.Point3D",
    point_b: "adsk.core.Point3D",
) -> "tuple[list[float], float]":
    direction = _cad_direction(data["direction"])
    delta = [
        second - first
        for first, second in zip(
            (point_a.x, point_a.y, point_a.z),
            (point_b.x, point_b.y, point_b.z),
        )
    ]
    projected = _cad_cast(
        "float", sum(first * second for first, second in zip(delta, direction))
    )
    return direction, projected


def _measure_distance_projected(
    data: "JsonObject",
    context: "JsonObject",
    point_a: "adsk.core.Point3D",
    point_b: "adsk.core.Point3D",
    convert: "Callable[[float], JsonObject]",
) -> "JsonObject":
    direction, projected = _measure_projected_value(data, point_a, point_b)
    result = convert(abs(projected))
    result.update(direction=direction, mode="projected", context=context)
    return result


def _measure_distance_axial(
    data: "JsonObject",
    context: "JsonObject",
    point_a: "adsk.core.Point3D",
    point_b: "adsk.core.Point3D",
    convert: "Callable[[float], JsonObject]",
) -> "JsonObject":
    direction, projected = _measure_projected_value(data, point_a, point_b)
    result = convert(projected)
    result.update(direction=direction, mode="axial", context=context)
    return result


def _measure_distance_projected_coordinates_coordinates_assembly(
    ctx: "_MeasureContext",
    data: "JsonObject",
    convert: "Callable[[float], JsonObject]",
) -> "JsonObject":
    _measure_check_fields(
        data, ("a", "b", "mode", "direction", "space"), ("units",)
    )
    point_a, _ = _measure_point_coordinates(ctx, data["a"])
    point_b, _ = _measure_point_coordinates(ctx, data["b"])
    context = _measure_projected_context_coordinates_assembly(ctx)
    return _measure_distance_projected(data, context, point_a, point_b, convert)


def _measure_distance_projected_coordinates_coordinates_component_local(
    ctx: "_MeasureContext",
    data: "JsonObject",
    convert: "Callable[[float], JsonObject]",
) -> "JsonObject":
    _measure_check_fields(
        data, ("a", "b", "mode", "direction", "space"), ("units",)
    )
    point_a, _ = _measure_point_coordinates(ctx, data["a"])
    point_b, _ = _measure_point_coordinates(ctx, data["b"])
    context = _measure_projected_context_coordinates_component_local(ctx)
    return _measure_distance_projected(data, context, point_a, point_b, convert)


def _measure_distance_projected_coordinates_reference_assembly(
    ctx: "_MeasureContext",
    data: "JsonObject",
    convert: "Callable[[float], JsonObject]",
) -> "JsonObject":
    _measure_check_fields(
        data, ("a", "b", "mode", "direction", "space"), ("units",)
    )
    point_a, _ = _measure_point_coordinates(ctx, data["a"])
    point_b, entity = _measure_point_reference(ctx, data["b"])
    context = _measure_projected_context_one_assembly(ctx, entity)
    return _measure_distance_projected(data, context, point_a, point_b, convert)


def _measure_distance_projected_coordinates_reference_component_local(
    ctx: "_MeasureContext",
    data: "JsonObject",
    convert: "Callable[[float], JsonObject]",
) -> "JsonObject":
    _measure_check_fields(
        data, ("a", "b", "mode", "direction", "space"), ("units",)
    )
    point_a, _ = _measure_point_coordinates(ctx, data["a"])
    point_b, entity = _measure_point_reference(ctx, data["b"])
    context = _measure_projected_context_one_component_local(ctx, entity)
    return _measure_distance_projected(data, context, point_a, point_b, convert)


def _measure_distance_projected_reference_coordinates_assembly(
    ctx: "_MeasureContext",
    data: "JsonObject",
    convert: "Callable[[float], JsonObject]",
) -> "JsonObject":
    _measure_check_fields(
        data, ("a", "b", "mode", "direction", "space"), ("units",)
    )
    point_a, entity = _measure_point_reference(ctx, data["a"])
    point_b, _ = _measure_point_coordinates(ctx, data["b"])
    context = _measure_projected_context_one_assembly(ctx, entity)
    return _measure_distance_projected(data, context, point_a, point_b, convert)


def _measure_distance_projected_reference_coordinates_component_local(
    ctx: "_MeasureContext",
    data: "JsonObject",
    convert: "Callable[[float], JsonObject]",
) -> "JsonObject":
    _measure_check_fields(
        data, ("a", "b", "mode", "direction", "space"), ("units",)
    )
    point_a, entity = _measure_point_reference(ctx, data["a"])
    point_b, _ = _measure_point_coordinates(ctx, data["b"])
    context = _measure_projected_context_one_component_local(ctx, entity)
    return _measure_distance_projected(data, context, point_a, point_b, convert)


def _measure_distance_projected_reference_reference_assembly(
    ctx: "_MeasureContext",
    data: "JsonObject",
    convert: "Callable[[float], JsonObject]",
) -> "JsonObject":
    _measure_check_fields(
        data, ("a", "b", "mode", "direction", "space"), ("units",)
    )
    point_a, entity_a = _measure_point_reference(ctx, data["a"])
    point_b, entity_b = _measure_point_reference(ctx, data["b"])
    context = _measure_projected_context_two_assembly(ctx, [entity_a, entity_b])
    return _measure_distance_projected(data, context, point_a, point_b, convert)


def _measure_distance_projected_reference_reference_component_local(
    ctx: "_MeasureContext",
    data: "JsonObject",
    convert: "Callable[[float], JsonObject]",
) -> "JsonObject":
    _measure_check_fields(
        data, ("a", "b", "mode", "direction", "space"), ("units",)
    )
    point_a, entity_a = _measure_point_reference(ctx, data["a"])
    point_b, entity_b = _measure_point_reference(ctx, data["b"])
    context = _measure_projected_context_two_component_local(
        ctx, [entity_a, entity_b]
    )
    return _measure_distance_projected(data, context, point_a, point_b, convert)


def _measure_distance_axial_coordinates_coordinates_assembly(
    ctx: "_MeasureContext",
    data: "JsonObject",
    convert: "Callable[[float], JsonObject]",
) -> "JsonObject":
    _measure_check_fields(
        data, ("a", "b", "mode", "direction", "space"), ("units",)
    )
    point_a, _ = _measure_point_coordinates(ctx, data["a"])
    point_b, _ = _measure_point_coordinates(ctx, data["b"])
    context = _measure_projected_context_coordinates_assembly(ctx)
    return _measure_distance_axial(data, context, point_a, point_b, convert)


def _measure_distance_axial_coordinates_coordinates_component_local(
    ctx: "_MeasureContext",
    data: "JsonObject",
    convert: "Callable[[float], JsonObject]",
) -> "JsonObject":
    _measure_check_fields(
        data, ("a", "b", "mode", "direction", "space"), ("units",)
    )
    point_a, _ = _measure_point_coordinates(ctx, data["a"])
    point_b, _ = _measure_point_coordinates(ctx, data["b"])
    context = _measure_projected_context_coordinates_component_local(ctx)
    return _measure_distance_axial(data, context, point_a, point_b, convert)


def _measure_distance_axial_coordinates_reference_assembly(
    ctx: "_MeasureContext",
    data: "JsonObject",
    convert: "Callable[[float], JsonObject]",
) -> "JsonObject":
    _measure_check_fields(
        data, ("a", "b", "mode", "direction", "space"), ("units",)
    )
    point_a, _ = _measure_point_coordinates(ctx, data["a"])
    point_b, entity = _measure_point_reference(ctx, data["b"])
    context = _measure_projected_context_one_assembly(ctx, entity)
    return _measure_distance_axial(data, context, point_a, point_b, convert)


def _measure_distance_axial_coordinates_reference_component_local(
    ctx: "_MeasureContext",
    data: "JsonObject",
    convert: "Callable[[float], JsonObject]",
) -> "JsonObject":
    _measure_check_fields(
        data, ("a", "b", "mode", "direction", "space"), ("units",)
    )
    point_a, _ = _measure_point_coordinates(ctx, data["a"])
    point_b, entity = _measure_point_reference(ctx, data["b"])
    context = _measure_projected_context_one_component_local(ctx, entity)
    return _measure_distance_axial(data, context, point_a, point_b, convert)


def _measure_distance_axial_reference_coordinates_assembly(
    ctx: "_MeasureContext",
    data: "JsonObject",
    convert: "Callable[[float], JsonObject]",
) -> "JsonObject":
    _measure_check_fields(
        data, ("a", "b", "mode", "direction", "space"), ("units",)
    )
    point_a, entity = _measure_point_reference(ctx, data["a"])
    point_b, _ = _measure_point_coordinates(ctx, data["b"])
    context = _measure_projected_context_one_assembly(ctx, entity)
    return _measure_distance_axial(data, context, point_a, point_b, convert)


def _measure_distance_axial_reference_coordinates_component_local(
    ctx: "_MeasureContext",
    data: "JsonObject",
    convert: "Callable[[float], JsonObject]",
) -> "JsonObject":
    _measure_check_fields(
        data, ("a", "b", "mode", "direction", "space"), ("units",)
    )
    point_a, entity = _measure_point_reference(ctx, data["a"])
    point_b, _ = _measure_point_coordinates(ctx, data["b"])
    context = _measure_projected_context_one_component_local(ctx, entity)
    return _measure_distance_axial(data, context, point_a, point_b, convert)


def _measure_distance_axial_reference_reference_assembly(
    ctx: "_MeasureContext",
    data: "JsonObject",
    convert: "Callable[[float], JsonObject]",
) -> "JsonObject":
    _measure_check_fields(
        data, ("a", "b", "mode", "direction", "space"), ("units",)
    )
    point_a, entity_a = _measure_point_reference(ctx, data["a"])
    point_b, entity_b = _measure_point_reference(ctx, data["b"])
    context = _measure_projected_context_two_assembly(ctx, [entity_a, entity_b])
    return _measure_distance_axial(data, context, point_a, point_b, convert)


def _measure_distance_axial_reference_reference_component_local(
    ctx: "_MeasureContext",
    data: "JsonObject",
    convert: "Callable[[float], JsonObject]",
) -> "JsonObject":
    _measure_check_fields(
        data, ("a", "b", "mode", "direction", "space"), ("units",)
    )
    point_a, entity_a = _measure_point_reference(ctx, data["a"])
    point_b, entity_b = _measure_point_reference(ctx, data["b"])
    context = _measure_projected_context_two_component_local(
        ctx, [entity_a, entity_b]
    )
    return _measure_distance_axial(data, context, point_a, point_b, convert)


def _measure_distance_projected_invalid_space(
    ctx: "_MeasureContext",
    data: "JsonObject",
) -> "JsonObject":
    _measure_check_fields(data, ("a", "b"), ("mode", "direction", "units", "space"))
    raise ValueError(
        "Point projection requires direction and explicit space: assembly or component local"
    )


def _measure_distance_unsupported_mode(
    ctx: "_MeasureContext",
    data: "JsonObject",
) -> "JsonObject":
    _measure_check_fields(data, ("a", "b"), ("mode", "direction", "units", "space"))
    raise ValueError(
        "Distance mode must be minimum, projected (unsigned), or axial (signed point separation)"
    )


def _measure_angle_two_points(
    ctx: "_MeasureContext",
    data: "JsonObject",
    convert: "Callable[[float], JsonObject]",
) -> "JsonObject":
    _measure_check_fields(data, ("a", "b"), ("c", "units"))
    entities = [ctx.resolve(data[key]) for key in ("a", "b")]
    context = _measure_space(ctx, entities)
    arguments, _ = _measure_manager_arguments(ctx, entities)
    app = _cad_cast("adsk.core.Application", getattr(ctx, "app"))
    measured = _cad_require_result(
        app.measureManager.measureAngle(*arguments), "Measure angle"
    )
    result = convert(_cad_cast("float", getattr(measured, "value")))
    result.update(
        context=context,
        method="Fusion measureAngle; second point is apex for three-point input",
    )
    return result


def _measure_angle_three_points(
    ctx: "_MeasureContext",
    data: "JsonObject",
    convert: "Callable[[float], JsonObject]",
) -> "JsonObject":
    _measure_check_fields(data, ("a", "b", "c"), ("units",))
    entities = [ctx.resolve(data[key]) for key in ("a", "b", "c")]
    context = _measure_space(ctx, entities)
    arguments, _ = _measure_manager_arguments(ctx, entities)
    app = _cad_cast("adsk.core.Application", getattr(ctx, "app"))
    measured = _cad_require_result(
        app.measureManager.measureAngle(*arguments), "Measure angle"
    )
    result = convert(_cad_cast("float", getattr(measured, "value")))
    result.update(
        context=context,
        method="Fusion measureAngle; second point is apex for three-point input",
    )
    return result


def _measure_length(
    ctx: "_MeasureContext",
    data: "JsonObject",
    convert: "Callable[[float], JsonObject]",
) -> "JsonObject":
    _measure_check_fields(data, ("ref",), ("units",))
    entity = ctx.resolve(data["ref"])
    context = _measure_space(ctx, [entity])
    if _cad_kind(entity) == "edge" or (
        hasattr(entity, "parentSketch") and hasattr(entity, "length")
    ):
        value = _cad_cast("float", getattr(entity, "length"))
    else:
        raise ValueError("Length requires a BRepEdge or finite sketch curve")
    return _measure_scalar_result(
        ctx,
        entity,
        context,
        convert(value),
        "length",
    )


def _measure_length_edge(
    ctx: "_MeasureContext",
    data: "JsonObject",
    convert: "Callable[[float], JsonObject]",
) -> "JsonObject":
    _measure_check_fields(data, ("ref",), ("units",))
    entity = ctx.resolve(data["ref"])
    context = _measure_space(ctx, [entity])
    return _measure_scalar_result(
        ctx,
        entity,
        context,
        convert(_cad_cast("float", getattr(entity, "length"))),
        "length",
    )


def _measure_area_face(
    ctx: "_MeasureContext",
    data: "JsonObject",
    convert: "Callable[[float], JsonObject]",
) -> "JsonObject":
    _measure_check_fields(data, ("ref",), ("units",))
    entity = ctx.resolve(data["ref"])
    context = _measure_space(ctx, [entity])
    return _measure_scalar_result(
        ctx,
        entity,
        context,
        convert(_cad_cast("float", getattr(entity, "area"))),
        "area",
    )


def _measure_area_profile(
    ctx: "_MeasureContext",
    data: "JsonObject",
    convert: "Callable[[float], JsonObject]",
) -> "JsonObject":
    _measure_check_fields(data, ("ref",), ("units",))
    entity = ctx.resolve(data["ref"])
    context = _measure_space(ctx, [entity])
    profile = _cad_cast("adsk.fusion.Profile", entity)
    value = profile.areaProperties(
        _cad_cast(
            "adsk.fusion.CalculationAccuracy",
            adsk.fusion.CalculationAccuracy.HighCalculationAccuracy,
        )
    ).area
    return _measure_scalar_result(
        ctx,
        entity,
        context,
        convert(value),
        "profile area, high calculation accuracy",
    )


def _measure_area_physical(
    ctx: "_MeasureContext",
    data: "JsonObject",
    convert: "Callable[[float], JsonObject]",
) -> "JsonObject":
    _measure_check_fields(data, ("ref",), ("units",))
    entity = ctx.resolve(data["ref"])
    context = _measure_space(ctx, [entity])
    physical_properties = _cad_cast(
        "Callable[[adsk.fusion.CalculationAccuracy], adsk.fusion.PhysicalProperties]",
        getattr(entity, "getPhysicalProperties"),
    )
    properties = physical_properties(
        _cad_cast(
            "adsk.fusion.CalculationAccuracy",
            adsk.fusion.CalculationAccuracy.HighCalculationAccuracy,
        )
    )
    return _measure_scalar_result(
        ctx,
        entity,
        context,
        convert(properties.area),
        "physical properties, high calculation accuracy",
    )


def _measure_area_by_entity_kind(
    ctx: "_MeasureContext",
    data: "JsonObject",
    convert: "Callable[[float], JsonObject]",
) -> "JsonObject":
    _measure_check_fields(data, ("ref",), ("units",))
    entity = ctx.resolve(data["ref"])
    context = _measure_space(ctx, [entity])
    kind = _cad_kind(entity)
    if kind == "face":
        value = _cad_cast("float", getattr(entity, "area"))
        method = "area"
    elif kind == "profile":
        profile = _cad_cast("adsk.fusion.Profile", entity)
        value = profile.areaProperties(
            _cad_cast(
                "adsk.fusion.CalculationAccuracy",
                adsk.fusion.CalculationAccuracy.HighCalculationAccuracy,
            )
        ).area
        method = "profile area, high calculation accuracy"
    elif kind in ("body", "component", "occurrence"):
        physical_properties = _cad_cast(
            "Callable[[adsk.fusion.CalculationAccuracy], adsk.fusion.PhysicalProperties]",
            getattr(entity, "getPhysicalProperties"),
        )
        value = physical_properties(
            _cad_cast(
                "adsk.fusion.CalculationAccuracy",
                adsk.fusion.CalculationAccuracy.HighCalculationAccuracy,
            )
        ).area
        method = "physical properties, high calculation accuracy"
    else:
        raise ValueError("area requires a face, profile, body, component, or occurrence")
    return _measure_scalar_result(
        ctx, entity, context, convert(value), method
    )


def _measure_area_unsupported_kind(
    ctx: "_MeasureContext",
    data: "JsonObject",
) -> "JsonObject":
    _measure_check_fields(data, ("ref",), ("units",))
    entity = ctx.resolve(data["ref"])
    context = _measure_space(ctx, [entity])
    raise ValueError("area requires a face, profile, body, component, or occurrence")


def _measure_volume(
    ctx: "_MeasureContext",
    data: "JsonObject",
    convert: "Callable[[float], JsonObject]",
) -> "JsonObject":
    _measure_check_fields(data, ("ref",), ("units",))
    entity = ctx.resolve(data["ref"])
    context = _measure_space(ctx, [entity])
    physical_properties = _cad_cast(
        "Callable[[adsk.fusion.CalculationAccuracy], adsk.fusion.PhysicalProperties]",
        getattr(entity, "getPhysicalProperties"),
    )
    properties = physical_properties(
        _cad_cast(
            "adsk.fusion.CalculationAccuracy",
            adsk.fusion.CalculationAccuracy.HighCalculationAccuracy,
        )
    )
    return _measure_scalar_result(
        ctx,
        entity,
        context,
        convert(properties.volume),
        "physical properties, high calculation accuracy",
    )


def _volume_by_entity_kind(
    ctx: "_MeasureContext",
    data: "JsonObject",
    convert: "Callable[[float], JsonObject]",
) -> "JsonObject":
    _measure_check_fields(data, ("ref",), ("units",))
    entity = ctx.resolve(data["ref"])
    context = _measure_space(ctx, [entity])
    kind = _cad_kind(entity)
    if kind not in ("body", "component", "occurrence"):
        raise ValueError("volume requires a body, component, or occurrence")
    physical_properties = _cad_cast(
        "Callable[[adsk.fusion.CalculationAccuracy], adsk.fusion.PhysicalProperties]",
        getattr(entity, "getPhysicalProperties"),
    )
    properties = physical_properties(
        _cad_cast(
            "adsk.fusion.CalculationAccuracy",
            adsk.fusion.CalculationAccuracy.HighCalculationAccuracy,
        )
    )
    return _measure_scalar_result(
        ctx,
        entity,
        context,
        convert(properties.volume),
        "physical properties, high calculation accuracy",
    )


def _volume_unsupported_kind(
    ctx: "_MeasureContext",
    data: "JsonObject",
) -> "JsonObject":
    _measure_check_fields(data, ("ref",), ("units",))
    entity = ctx.resolve(data["ref"])
    _measure_space(ctx, [entity])
    raise ValueError("volume requires a body, component, or occurrence")


def _measure_mass(
    ctx: "_MeasureContext",
    data: "JsonObject",
    convert: "Callable[[float], JsonObject]",
) -> "JsonObject":
    _measure_check_fields(data, ("ref",), ("units",))
    entity = ctx.resolve(data["ref"])
    context = _measure_space(ctx, [entity])
    physical_properties = _cad_cast(
        "Callable[[adsk.fusion.CalculationAccuracy], adsk.fusion.PhysicalProperties]",
        getattr(entity, "getPhysicalProperties"),
    )
    properties = physical_properties(
        _cad_cast(
            "adsk.fusion.CalculationAccuracy",
            adsk.fusion.CalculationAccuracy.HighCalculationAccuracy,
        )
    )
    result = _measure_scalar_result(
        ctx,
        entity,
        context,
        convert(properties.mass),
        "physical properties, high calculation accuracy",
    )
    result["limitations"] = [
        "Uses assigned Fusion material densities, including defaults; material suitability is not verified."
    ]
    return result


def _mass_by_entity_kind(
    ctx: "_MeasureContext",
    data: "JsonObject",
    convert: "Callable[[float], JsonObject]",
) -> "JsonObject":
    _measure_check_fields(data, ("ref",), ("units",))
    entity = ctx.resolve(data["ref"])
    context = _measure_space(ctx, [entity])
    kind = _cad_kind(entity)
    if kind not in ("body", "component", "occurrence"):
        raise ValueError("mass requires a body, component, or occurrence")
    physical_properties = _cad_cast(
        "Callable[[adsk.fusion.CalculationAccuracy], adsk.fusion.PhysicalProperties]",
        getattr(entity, "getPhysicalProperties"),
    )
    properties = physical_properties(
        _cad_cast(
            "adsk.fusion.CalculationAccuracy",
            adsk.fusion.CalculationAccuracy.HighCalculationAccuracy,
        )
    )
    result = _measure_scalar_result(
        ctx,
        entity,
        context,
        convert(properties.mass),
        "physical properties, high calculation accuracy",
    )
    result["limitations"] = [
        "Uses assigned Fusion material densities, including defaults; material suitability is not verified."
    ]
    return result


def _mass_unsupported_kind(
    ctx: "_MeasureContext",
    data: "JsonObject",
) -> "JsonObject":
    _measure_check_fields(data, ("ref",), ("units",))
    entity = ctx.resolve(data["ref"])
    _measure_space(ctx, [entity])
    raise ValueError("mass requires a body, component, or occurrence")


def _measure_thickness_parallel_planes(
    ctx: "_MeasureContext",
    data: "JsonObject",
    convert: "Callable[[float], JsonObject]",
) -> "JsonObject":
    _measure_check_fields(
        data,
        ("a", "b"),
        ("units", "mode", "tolerance", "angleTolerance"),
    )
    faces = [
        _cad_cast(
            "adsk.fusion.BRepFace", ctx.resolve(data[key], "face")
        )
        for key in ("a", "b")
    ]
    context = _measure_space(ctx, faces)
    if faces[0].body != faces[1].body:
        raise ValueError(
            "Thickness faces must belong to the same body in the same occurrence"
        )
    planes = [
        _cad_cast("adsk.core.Plane", _measure_geometry(face))
        for face in faces
    ]
    if any(plane.objectType.split("::")[-1] != "Plane" for plane in planes):
        raise ValueError("Thickness requires planar faces")
    angle = _measure_check_expression(
        ctx, data.get("angleTolerance", "0.001 deg"), "rad"
    )
    tolerance = _measure_check_expression(
        ctx, data.get("tolerance", "0.001 mm"), "cm"
    )
    if not 0 <= angle < _measure_check_math.pi / 2 or tolerance < 0:
        raise ValueError("Invalid thickness tolerances")
    normals = [
        _cad_direction((plane.normal.x, plane.normal.y, plane.normal.z))
        for plane in planes
    ]
    dot = sum(first * second for first, second in zip(normals[0], normals[1]))
    if _measure_check_math.acos(min(1, abs(dot))) > angle:
        raise ValueError("Selected faces are not parallel within angleTolerance")
    delta = [
        second - first
        for first, second in zip(
            (planes[0].origin.x, planes[0].origin.y, planes[0].origin.z),
            (planes[1].origin.x, planes[1].origin.y, planes[1].origin.z),
        )
    ]
    value = abs(sum(first * second for first, second in zip(delta, normals[0])))
    arguments, _ = _measure_manager_arguments(ctx, faces)
    app = _cad_cast("adsk.core.Application", getattr(ctx, "app"))
    minimum = _cad_cast(
        "float",
        getattr(
            _cad_require_result(
                app.measureManager.measureMinimumDistance(*arguments),
                "Thickness face distance",
            ),
            "value",
        ),
    )
    if value <= tolerance or abs(minimum - value) > tolerance:
        raise ValueError(
            "Faces are coincident or have no normal overlap within tolerance"
        )
    result = convert(value)
    result.update(
        context=context,
        method="selected parallel face separation",
        limitations=[
            "Does not prove material continuity between faces or a global minimum wall thickness."
        ],
    )
    return result


def _measure_thickness_unsupported_mode(
    ctx: "_MeasureContext",
    data: "JsonObject",
) -> "JsonObject":
    _measure_check_fields(
        data,
        ("a", "b"),
        ("units", "mode", "tolerance", "angleTolerance"),
    )
    raise ValueError(
        "Thickness supports selected parallel planar faces only; global minimum wall and ray sampling are unsupported"
    )
