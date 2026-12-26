import math as _measure_check_math


class _MeasureContext(Protocol):
    @property
    def root(self) -> "adsk.fusion.Component": ...

    def resolve(self, ref: object, kind: str | None = None) -> CadEntity: ...


_MEASURE_CHECK_LENGTH_UNITS = {
    "mm": 10.0,
    "cm": 1.0,
    "m": 0.01,
    "in": 1 / 2.54,
}
_MEASURE_CHECK_ANGLE_UNITS = {
    "deg": 180 / _measure_check_math.pi,
    "rad": 1.0,
}
_MEASURE_CHECK_AREA_UNITS = {"mm2": 100.0, "cm2": 1.0, "m2": 0.0001}
_MEASURE_CHECK_VOLUME_UNITS = {
    "mm3": 1000.0,
    "cm3": 1.0,
    "m3": 0.000001,
}
_MEASURE_CHECK_MASS_UNITS = {"kg": 1.0, "g": 1000.0}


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


def _measure_check(
    ctx: "_MeasureContext",
    data: "JsonObject",
    operation: str,
    dimension: str,
    measure: "Callable[[_MeasureContext, JsonObject], JsonObject]",
    convert: "Callable[[float, JsonObject], JsonObject]",
    internal_units: str,
) -> "JsonObject":
    _measure_check_fields(
        data,
        ("measurement",),
        ("min", "max", "expected", "tolerance", "id", "source"),
    )
    spec = _cad_cast("JsonObject", data["measurement"])
    _measure_check_fields(spec, ("operation", "data"), ())
    if spec["operation"] != operation:
        raise ValueError("check requires a scalar measure operation")
    if not any(key in data for key in ("min", "max", "expected")):
        raise ValueError("Supply min/max or expected with an optional tolerance")
    if ("expected" in data and ("min" in data or "max" in data)) or (
        "tolerance" in data and "expected" not in data
    ):
        raise ValueError("Use expected/tolerance OR min/max")

    actual = measure(ctx, _cad_cast("JsonObject", spec["data"]))
    if _cad_cast("str", actual["dimension"]) != dimension:
        raise RuntimeError("Scalar measurement returned the wrong dimension")
    units = _cad_cast("str", actual["units"])
    values = {
        key: _cad_cast(
            "float",
            convert(
                _measure_check_expression(ctx, data[key], internal_units),
                {"units": units},
            )["value"],
        )
        for key in ("min", "max", "expected", "tolerance")
        if key in data
    }
    if values.get("tolerance", 0) < 0:
        raise ValueError("tolerance must be nonnegative")
    if "expected" in values:
        low = values["expected"] - values.get("tolerance", 0)
        high = values["expected"] + values.get("tolerance", 0)
    else:
        low, high = values.get("min"), values.get("max")
    if low is not None and high is not None and low > high:
        raise ValueError("min exceeds max")
    actual_value = _cad_cast("float", actual["value"])
    passed = (low is None or actual_value >= low) and (
        high is None or actual_value <= high
    )
    return {
        "id": data.get("id"),
        "source": data.get("source"),
        "actual": actual,
        "acceptance": {"min": low, "max": high, "units": units},
        "passed": passed,
        "status": "pass" if passed else "fail",
    }


def _measure_check_value_length(value: float, data: "JsonObject") -> "JsonObject":
    units = _cad_cast("str", data.get("units", "mm"))
    if units not in _MEASURE_CHECK_LENGTH_UNITS:
        raise ValueError("Unsupported length units: %s" % units)
    converted = float(value) * _MEASURE_CHECK_LENGTH_UNITS[units]
    if not _measure_check_math.isfinite(converted):
        raise ValueError("Measurement is non-finite")
    return {"value": converted, "units": units, "dimension": "length"}


def _measure_check_value_angle(value: float, data: "JsonObject") -> "JsonObject":
    units = _cad_cast("str", data.get("units", "deg"))
    if units not in _MEASURE_CHECK_ANGLE_UNITS:
        raise ValueError("Unsupported angle units: %s" % units)
    converted = float(value) * _MEASURE_CHECK_ANGLE_UNITS[units]
    if not _measure_check_math.isfinite(converted):
        raise ValueError("Measurement is non-finite")
    return {"value": converted, "units": units, "dimension": "angle"}


def _measure_check_value_area(value: float, data: "JsonObject") -> "JsonObject":
    units = _cad_cast("str", data.get("units", "mm2"))
    if units not in _MEASURE_CHECK_AREA_UNITS:
        raise ValueError("Unsupported area units: %s" % units)
    converted = float(value) * _MEASURE_CHECK_AREA_UNITS[units]
    if not _measure_check_math.isfinite(converted):
        raise ValueError("Measurement is non-finite")
    return {"value": converted, "units": units, "dimension": "area"}


def _measure_check_value_volume(value: float, data: "JsonObject") -> "JsonObject":
    units = _cad_cast("str", data.get("units", "mm3"))
    if units not in _MEASURE_CHECK_VOLUME_UNITS:
        raise ValueError("Unsupported volume units: %s" % units)
    converted = float(value) * _MEASURE_CHECK_VOLUME_UNITS[units]
    if not _measure_check_math.isfinite(converted):
        raise ValueError("Measurement is non-finite")
    return {"value": converted, "units": units, "dimension": "volume"}


def _measure_check_value_mass(value: float, data: "JsonObject") -> "JsonObject":
    units = _cad_cast("str", data.get("units", "kg"))
    if units not in _MEASURE_CHECK_MASS_UNITS:
        raise ValueError("Unsupported mass units: %s" % units)
    converted = float(value) * _MEASURE_CHECK_MASS_UNITS[units]
    if not _measure_check_math.isfinite(converted):
        raise ValueError("Measurement is non-finite")
    return {"value": converted, "units": units, "dimension": "mass"}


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
    ctx: "_MeasureContext", data: "JsonObject"
) -> "JsonObject":
    _measure_check_fields(data, ("ref",), ("units",))
    entity = ctx.resolve(data["ref"])
    context = _measure_space(ctx, [entity])
    _measure_check_value_length(0, data)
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
        _measure_check_value_length(value, data),
        "analytic " + geometry_type,
    )


def _measure_radius(ctx: "_MeasureContext", data: "JsonObject") -> "JsonObject":
    _measure_check_fields(data, ("ref",), ("units",))
    entity = ctx.resolve(data["ref"])
    context = _measure_space(ctx, [entity])
    _measure_check_value_length(0, data)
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
        _measure_check_value_length(_cad_cast("float", getattr(geometry, "radius")), data),
        "analytic " + geometry_type,
    )


def _measure_distance_minimum(
    ctx: "_MeasureContext", data: "JsonObject"
) -> "JsonObject":
    _measure_check_fields(data, ("a", "b"), ("mode", "direction", "units", "space"))
    _measure_check_value_length(0, data)
    if "direction" in data or "space" in data:
        raise ValueError(
            "Minimum mode uses entity contexts; direction/space only apply to point projection modes"
        )
    entities = [ctx.resolve(data[key]) for key in ("a", "b")]
    context = _measure_space(ctx, entities)
    arguments, occurrence = _measure_manager_arguments(ctx, entities)
    app = _cad_cast("adsk.core.Application", getattr(ctx, "app"))
    measured = _cad_require_result(
        app.measureManager.measureMinimumDistance(*arguments),
        "Minimum distance",
    )
    result = _measure_check_value_length(
        _cad_cast("float", getattr(measured, "value")), data
    )
    scale = _MEASURE_CHECK_LENGTH_UNITS[_cad_cast("str", result["units"])]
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


def _measure_projected_common(
    ctx: "_MeasureContext",
    data: "JsonObject",
    point_a: "Callable[[_MeasureContext, JsonValue], tuple[adsk.core.Point3D, CadEntity | None]]",
    point_b: "Callable[[_MeasureContext, JsonValue], tuple[adsk.core.Point3D, CadEntity | None]]",
) -> "tuple[JsonObject, list[float], float]":
    if "direction" not in data or data.get("space") not in (
        "assembly",
        "component local",
    ):
        raise ValueError(
            "Point projection requires direction and explicit space: assembly or component local"
        )
    space = _cad_cast("str", data["space"])
    points = [point_a(ctx, data["a"]), point_b(ctx, data["b"])]
    entities = [entity for _, entity in points if entity is not None]
    if entities:
        context = _measure_space(ctx, entities)
    else:
        ref = _cad_cast(
            "Callable[[adsk.core.Base], JsonRecord]", getattr(ctx, "ref")
        )
        selected_component = (
            _cad_cast("adsk.fusion.Component", getattr(ctx, "root"))
            if space == "assembly"
            else _cad_cast("adsk.fusion.Component", getattr(ctx, "component"))
        )
        context = _cad_cast(
            "JsonObject", {"space": space, "component": ref(selected_component)}
        )
    if context["space"] != space:
        raise ValueError("Explicit point space disagrees with reference context")
    if len(entities) < 2 and space == "component local":
        component = _cad_cast(
            "adsk.fusion.Component", getattr(ctx, "component")
        )
        if any(_cad_owner(entity) != component for entity in entities):
            raise ValueError(
                "Coordinate arrays use the selected component; point refs must use that same component"
            )
    direction = _cad_direction(data["direction"])
    delta = [
        second - first
        for first, second in zip(
            (points[0][0].x, points[0][0].y, points[0][0].z),
            (points[1][0].x, points[1][0].y, points[1][0].z),
        )
    ]
    projected = _cad_cast(
        "float", sum(first * second for first, second in zip(delta, direction))
    )
    return context, direction, projected


def _measure_distance_projected(
    ctx: "_MeasureContext",
    data: "JsonObject",
    point_a: "Callable[[_MeasureContext, JsonValue], tuple[adsk.core.Point3D, CadEntity | None]]",
    point_b: "Callable[[_MeasureContext, JsonValue], tuple[adsk.core.Point3D, CadEntity | None]]",
) -> "JsonObject":
    context, direction, projected = _measure_projected_common(
        ctx, data, point_a, point_b
    )
    result = _measure_check_value_length(abs(projected), data)
    result.update(direction=direction, mode="projected", context=context)
    return result


def _measure_distance_axial(
    ctx: "_MeasureContext",
    data: "JsonObject",
    point_a: "Callable[[_MeasureContext, JsonValue], tuple[adsk.core.Point3D, CadEntity | None]]",
    point_b: "Callable[[_MeasureContext, JsonValue], tuple[adsk.core.Point3D, CadEntity | None]]",
) -> "JsonObject":
    context, direction, projected = _measure_projected_common(
        ctx, data, point_a, point_b
    )
    result = _measure_check_value_length(projected, data)
    result.update(direction=direction, mode="axial", context=context)
    return result


def _measure_distance_projected_coordinates_coordinates(
    ctx: "_MeasureContext", data: "JsonObject"
) -> "JsonObject":
    _measure_check_fields(data, ("a", "b"), ("mode", "direction", "units", "space"))
    _measure_check_value_length(0, data)
    return _measure_distance_projected(
        ctx, data, _measure_point_coordinates, _measure_point_coordinates
    )


def _measure_distance_projected_coordinates_reference(
    ctx: "_MeasureContext", data: "JsonObject"
) -> "JsonObject":
    _measure_check_fields(data, ("a", "b"), ("mode", "direction", "units", "space"))
    _measure_check_value_length(0, data)
    return _measure_distance_projected(
        ctx, data, _measure_point_coordinates, _measure_point_reference
    )


def _measure_distance_projected_reference_coordinates(
    ctx: "_MeasureContext", data: "JsonObject"
) -> "JsonObject":
    _measure_check_fields(data, ("a", "b"), ("mode", "direction", "units", "space"))
    _measure_check_value_length(0, data)
    return _measure_distance_projected(
        ctx, data, _measure_point_reference, _measure_point_coordinates
    )


def _measure_distance_projected_reference_reference(
    ctx: "_MeasureContext", data: "JsonObject"
) -> "JsonObject":
    _measure_check_fields(data, ("a", "b"), ("mode", "direction", "units", "space"))
    _measure_check_value_length(0, data)
    return _measure_distance_projected(
        ctx, data, _measure_point_reference, _measure_point_reference
    )


def _measure_distance_axial_coordinates_coordinates(
    ctx: "_MeasureContext", data: "JsonObject"
) -> "JsonObject":
    _measure_check_fields(data, ("a", "b"), ("mode", "direction", "units", "space"))
    _measure_check_value_length(0, data)
    return _measure_distance_axial(
        ctx, data, _measure_point_coordinates, _measure_point_coordinates
    )


def _measure_distance_axial_coordinates_reference(
    ctx: "_MeasureContext", data: "JsonObject"
) -> "JsonObject":
    _measure_check_fields(data, ("a", "b"), ("mode", "direction", "units", "space"))
    _measure_check_value_length(0, data)
    return _measure_distance_axial(
        ctx, data, _measure_point_coordinates, _measure_point_reference
    )


def _measure_distance_axial_reference_coordinates(
    ctx: "_MeasureContext", data: "JsonObject"
) -> "JsonObject":
    _measure_check_fields(data, ("a", "b"), ("mode", "direction", "units", "space"))
    _measure_check_value_length(0, data)
    return _measure_distance_axial(
        ctx, data, _measure_point_reference, _measure_point_coordinates
    )


def _measure_distance_axial_reference_reference(
    ctx: "_MeasureContext", data: "JsonObject"
) -> "JsonObject":
    _measure_check_fields(data, ("a", "b"), ("mode", "direction", "units", "space"))
    _measure_check_value_length(0, data)
    return _measure_distance_axial(
        ctx, data, _measure_point_reference, _measure_point_reference
    )


def _measure_distance_unsupported_mode(
    ctx: "_MeasureContext", data: "JsonObject"
) -> "JsonObject":
    _measure_check_fields(data, ("a", "b"), ("mode", "direction", "units", "space"))
    _measure_check_value_length(0, data)
    raise ValueError(
        "Distance mode must be minimum, projected (unsigned), or axial (signed point separation)"
    )


def _measure_angle_two_points(
    ctx: "_MeasureContext", data: "JsonObject"
) -> "JsonObject":
    _measure_check_fields(data, ("a", "b"), ("c", "units"))
    _measure_check_value_angle(0, data)
    entities = [ctx.resolve(data[key]) for key in ("a", "b")]
    context = _measure_space(ctx, entities)
    arguments, _ = _measure_manager_arguments(ctx, entities)
    app = _cad_cast("adsk.core.Application", getattr(ctx, "app"))
    measured = _cad_require_result(
        app.measureManager.measureAngle(*arguments), "Measure angle"
    )
    result = _measure_check_value_angle(
        _cad_cast("float", getattr(measured, "value")), data
    )
    result.update(
        context=context,
        method="Fusion measureAngle; second point is apex for three-point input",
    )
    return result


def _measure_angle_three_points(
    ctx: "_MeasureContext", data: "JsonObject"
) -> "JsonObject":
    _measure_check_fields(data, ("a", "b", "c"), ("units",))
    _measure_check_value_angle(0, data)
    entities = [ctx.resolve(data[key]) for key in ("a", "b", "c")]
    context = _measure_space(ctx, entities)
    arguments, _ = _measure_manager_arguments(ctx, entities)
    app = _cad_cast("adsk.core.Application", getattr(ctx, "app"))
    measured = _cad_require_result(
        app.measureManager.measureAngle(*arguments), "Measure angle"
    )
    result = _measure_check_value_angle(
        _cad_cast("float", getattr(measured, "value")), data
    )
    result.update(
        context=context,
        method="Fusion measureAngle; second point is apex for three-point input",
    )
    return result


def _measure_length(ctx: "_MeasureContext", data: "JsonObject") -> "JsonObject":
    _measure_check_fields(data, ("ref",), ("units",))
    entity = ctx.resolve(data["ref"])
    context = _measure_space(ctx, [entity])
    _measure_check_value_length(0, data)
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
        _measure_check_value_length(value, data),
        "length",
    )


def _measure_length_edge(
    ctx: "_MeasureContext", data: "JsonObject"
) -> "JsonObject":
    _measure_check_fields(data, ("ref",), ("units",))
    entity = ctx.resolve(data["ref"])
    context = _measure_space(ctx, [entity])
    _measure_check_value_length(0, data)
    return _measure_scalar_result(
        ctx,
        entity,
        context,
        _measure_check_value_length(
            _cad_cast("float", getattr(entity, "length")), data
        ),
        "length",
    )


def _measure_area_face(ctx: "_MeasureContext", data: "JsonObject") -> "JsonObject":
    _measure_check_fields(data, ("ref",), ("units",))
    entity = ctx.resolve(data["ref"])
    context = _measure_space(ctx, [entity])
    _measure_check_value_area(0, data)
    return _measure_scalar_result(
        ctx,
        entity,
        context,
        _measure_check_value_area(
            _cad_cast("float", getattr(entity, "area")), data
        ),
        "area",
    )


def _measure_area_profile(
    ctx: "_MeasureContext", data: "JsonObject"
) -> "JsonObject":
    _measure_check_fields(data, ("ref",), ("units",))
    entity = ctx.resolve(data["ref"])
    context = _measure_space(ctx, [entity])
    _measure_check_value_area(0, data)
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
        _measure_check_value_area(value, data),
        "profile area, high calculation accuracy",
    )


def _measure_area_physical(
    ctx: "_MeasureContext", data: "JsonObject"
) -> "JsonObject":
    _measure_check_fields(data, ("ref",), ("units",))
    entity = ctx.resolve(data["ref"])
    context = _measure_space(ctx, [entity])
    _measure_check_value_area(0, data)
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
        _measure_check_value_area(properties.area, data),
        "physical properties, high calculation accuracy",
    )


def _measure_area_by_entity_kind(
    ctx: "_MeasureContext", data: "JsonObject"
) -> "JsonObject":
    _measure_check_fields(data, ("ref",), ("units",))
    entity = ctx.resolve(data["ref"])
    context = _measure_space(ctx, [entity])
    _measure_check_value_area(0, data)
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
        ctx, entity, context, _measure_check_value_area(value, data), method
    )


def _measure_area_unsupported_kind(
    ctx: "_MeasureContext", data: "JsonObject"
) -> "JsonObject":
    _measure_check_fields(data, ("ref",), ("units",))
    entity = ctx.resolve(data["ref"])
    context = _measure_space(ctx, [entity])
    _measure_check_value_area(0, data)
    raise ValueError("area requires a face, profile, body, component, or occurrence")


def _measure_volume(ctx: "_MeasureContext", data: "JsonObject") -> "JsonObject":
    _measure_check_fields(data, ("ref",), ("units",))
    entity = ctx.resolve(data["ref"])
    context = _measure_space(ctx, [entity])
    _measure_check_value_volume(0, data)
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
        _measure_check_value_volume(properties.volume, data),
        "physical properties, high calculation accuracy",
    )


def _volume_by_entity_kind(
    ctx: "_MeasureContext", data: "JsonObject"
) -> "JsonObject":
    _measure_check_fields(data, ("ref",), ("units",))
    entity = ctx.resolve(data["ref"])
    context = _measure_space(ctx, [entity])
    _measure_check_value_volume(0, data)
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
        _measure_check_value_volume(properties.volume, data),
        "physical properties, high calculation accuracy",
    )


def _volume_unsupported_kind(
    ctx: "_MeasureContext", data: "JsonObject"
) -> "JsonObject":
    _measure_check_fields(data, ("ref",), ("units",))
    entity = ctx.resolve(data["ref"])
    _measure_space(ctx, [entity])
    _measure_check_value_volume(0, data)
    raise ValueError("volume requires a body, component, or occurrence")


def _measure_mass(ctx: "_MeasureContext", data: "JsonObject") -> "JsonObject":
    _measure_check_fields(data, ("ref",), ("units",))
    entity = ctx.resolve(data["ref"])
    context = _measure_space(ctx, [entity])
    _measure_check_value_mass(0, data)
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
        _measure_check_value_mass(properties.mass, data),
        "physical properties, high calculation accuracy",
    )
    result["limitations"] = [
        "Uses assigned Fusion material densities, including defaults; material suitability is not verified."
    ]
    return result


def _mass_by_entity_kind(
    ctx: "_MeasureContext", data: "JsonObject"
) -> "JsonObject":
    _measure_check_fields(data, ("ref",), ("units",))
    entity = ctx.resolve(data["ref"])
    context = _measure_space(ctx, [entity])
    _measure_check_value_mass(0, data)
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
        _measure_check_value_mass(properties.mass, data),
        "physical properties, high calculation accuracy",
    )
    result["limitations"] = [
        "Uses assigned Fusion material densities, including defaults; material suitability is not verified."
    ]
    return result


def _mass_unsupported_kind(
    ctx: "_MeasureContext", data: "JsonObject"
) -> "JsonObject":
    _measure_check_fields(data, ("ref",), ("units",))
    entity = ctx.resolve(data["ref"])
    _measure_space(ctx, [entity])
    _measure_check_value_mass(0, data)
    raise ValueError("mass requires a body, component, or occurrence")


def _measure_thickness_parallel_planes(
    ctx: "_MeasureContext", data: "JsonObject"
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
    result = _measure_check_value_length(value, data)
    result.update(
        context=context,
        method="selected parallel face separation",
        limitations=[
            "Does not prove material continuity between faces or a global minimum wall thickness."
        ],
    )
    return result


def _measure_thickness_unsupported_mode(
    ctx: "_MeasureContext", data: "JsonObject"
) -> "JsonObject":
    _measure_check_fields(
        data,
        ("a", "b"),
        ("units", "mode", "tolerance", "angleTolerance"),
    )
    raise ValueError(
        "Thickness supports selected parallel planar faces only; global minimum wall and ray sampling are unsupported"
    )
