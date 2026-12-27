import math
import adsk.core as _clearance_grid_core


def _clearance_grid_contract(
    doc: "adsk.core.Document",
    result: "dict[str, object]",
    status: str,
) -> "dict[str, object]":
    limitations = _cad_cast("list[object]", result.pop("limitations", []))
    return {
        "schemaVersion": 1,
        "operation": "clearance.grid",
        "status": status,
        "success": status == "pass",
        "documentIdentity": {"creationId": doc.creationId, "name": doc.name},
        "units": {"length": "cm", "volume": "cm^3", "angle": "rad"},
        "frame": {
            "space": "component",
            "component": {"kind": "component", "name": "root"},
        },
        "associativity": "snapshot",
        "method": "GM19 interference/clearance grid and motion envelope audit",
        "provenance": {
            "requirement": "GM19",
            "source": "docs/INTERFERENCE.md",
        },
        "warnings": [],
        "limitations": [
            "Unsigned distance is not penetration depth; a failed Boolean is not an empty intersection.",
            "Dense sampled grids do not prove continuous no-collision; continuousVerified requires a coverage proof.",
            "Expected contacts must declare a cause and allowed range; they are never deleted wholesale.",
            *limitations,
        ],
        "affected": [],
        **result,
    }


def _clearance_grid_contract_restore(
    doc: "adsk.core.Document",
    result: "dict[str, object]",
    status: str,
) -> "dict[str, object]":
    warnings = _cad_cast("list[object]", result.pop("warnings", []))
    output = _clearance_grid_contract(doc, result, status)
    output["warnings"] = warnings
    return output


def _clearance_grid_type_name(entity: object) -> str:
    object_type = getattr(entity, "objectType", None)
    if not isinstance(object_type, str):
        return ""
    return object_type.split("::")[-1]


def _clearance_grid_body_owner(
    entity: "CadEntity",
) -> "adsk.fusion.Component | None":
    native = getattr(entity, "nativeObject", None) or entity
    return _cad_cast(
        "adsk.fusion.Component | None",
        getattr(native, "parentComponent", None),
    )


def _clearance_grid_reference_owner(
    entity: "CadEntity",
) -> "adsk.fusion.Component | None":
    native = getattr(entity, "nativeObject", None) or entity
    kind = _clearance_grid_type_name(native)
    if kind == "Component":
        return _cad_cast("adsk.fusion.Component", native)
    if kind == "Occurrence":
        return _cad_cast(
            "adsk.fusion.Occurrence", native
        ).component
    return _cad_cast(
        "adsk.fusion.Component | None",
        getattr(native, "parentComponent", None),
    )


def _clearance_grid_measure_space(
    ctx: "CadContext", entities: "list[CadEntity]"
) -> None:
    owners: list[object] = []
    assembly = False
    root_occurrences = _cad_items(ctx.root.allOccurrences)
    for entity in entities:
        occurrence = _cad_cast(
            "_cad_document_fusion.Occurrence | None",
            getattr(entity, "assemblyContext", None),
        )
        if occurrence is not None:
            if occurrence not in root_occurrences:
                raise ValueError(
                    "Assembly context must be a root-context occurrence; resolve its full occurrence path, not a nested native token"
                )
            assembly = True
        else:
            owner = _clearance_grid_body_owner(entity)
            if owner is not None and owner not in owners:
                owners.append(owner)
    if len(owners) > 1 or (
        assembly and any(owner != ctx.root for owner in owners)
    ):
        raise ValueError(
            "Mixed coordinate contexts; supply occurrence-qualified proxy refs for assembly measurements"
        )


def _clearance_grid_measure_arguments(
    ctx: "CadContext", entities: "list[CadEntity]"
) -> "tuple[list[CadEntity], _cad_document_fusion.Occurrence | None]":
    native = [
        entity
        for entity in entities
        if getattr(entity, "assemblyContext", None) is None
        and _clearance_grid_body_owner(entity) not in (None, ctx.root)
    ]
    if not native:
        return entities, None
    owner = _clearance_grid_body_owner(native[0])
    if len(native) != len(entities) or any(
        _clearance_grid_body_owner(entity) != owner for entity in entities
    ):
        raise ValueError(
            "Manager measurements require one native component frame or explicit occurrence-qualified refs"
        )
    matches = [
        occurrence
        for occurrence in _cad_items(ctx.root.allOccurrences)
        if occurrence.component == owner
    ]
    if len(matches) != 1:
        raise ValueError(
            "Native child-component measurement requires a unique root-context occurrence; found %d. Supply occurrence-qualified refs with a full occurrence path."
            % len(matches)
        )
    occurrence = matches[0]
    return [
        _cad_entity_proxy(entity, occurrence) for entity in entities
    ], occurrence


def _clearance_grid_require_result(result: object, operation: str) -> object:
    if result is None or result is False:
        raise RuntimeError(operation + " failed; inspect the document for partial changes")
    return result


def _clearance_grid_measurement_manager() -> "_ClearanceGridMeasureManager":
    return _cad_cast(
        "_ClearanceGridMeasureManager",
        _clearance_grid_core.Application.get().measureManager,
    )


def _clearance_grid_copy_body(
    entity: "CadEntity",
) -> "_ClearanceGridBody":
    if _clearance_grid_type_name(entity) != "BRepBody":
        raise ValueError(
            "Temporary geometry operations require explicit BRepBody refs"
        )
    manager = _cad_cast(
        "_ClearanceGridTemporaryManager",
        _cad_document_fusion.TemporaryBRepManager.get(),
    )
    native = _cad_cast(
        "_clearance_grid_core.Base", getattr(entity, "nativeObject", None) or entity
    )
    body = _cad_cast(
        "_ClearanceGridBody",
        _clearance_grid_require_result(
            manager.copy(native), "Copy temporary body"
        ),
    )
    occurrence = _cad_cast(
        "_cad_document_fusion.Occurrence | None",
        getattr(entity, "assemblyContext", None),
    )
    if occurrence is not None:
        _clearance_grid_require_result(
            manager.transform(body, occurrence.transform2),
            "Transform temporary body into assembly context",
        )
    return body


def _clearance_grid_measure_minimum(
    first: "_ClearanceGridBody", second: "_ClearanceGridBody", label: str
) -> "_ClearanceGridMeasureResult":
    measured = _clearance_grid_measurement_manager().measureMinimumDistance(
        first, second
    )
    return _cad_cast(
        "_ClearanceGridMeasureResult",
        _clearance_grid_require_result(measured, label),
    )


def _clearance_grid_volume_tolerance(
    ctx: "CadContext", expression: object
) -> float:
    if not isinstance(expression, str) or not expression.strip():
        raise ValueError(
            "Dimension expressions must be nonempty strings with units or parameter references"
        )
    expression = expression.strip()
    words = _cad_cast(
        "list[str]",
        re.findall(
            "[A-Za-z_][A-Za-z_0-9]*",
            re.sub(
                "(?<![A-Za-z_0-9])(?:\\d+(?:\\.\\d*)?|\\.\\d+)(?:[eE][+-]?\\d+)?",
                "",
                expression,
            ),
        ),
    )
    constants = {
        "pi",
        "PI",
        "e",
        "sin",
        "cos",
        "tan",
        "asin",
        "acos",
        "atan",
        "atan2",
        "sqrt",
        "abs",
        "min",
        "max",
        "floor",
        "ceil",
        "round",
        "exp",
        "log",
        "ln",
    }
    if not any(word not in constants for word in words):
        raise ValueError(
            "Explicit units or a parameter reference are required: "
            + expression
        )
    manager = _cad_cast("_CadQueryContext", ctx).design.unitsManager
    if not manager.isValidExpression(expression, "cm^3"):
        raise ValueError(
            "Invalid or incompatible expression %r for units %r"
            % (expression, "cm^3")
        )
    if manager.isValidExpression(expression, "cm/cm"):
        raise ValueError(
            "Dimensionless expression cannot implicitly acquire units: "
            + expression
        )
    value = manager.evaluateExpression(expression, "cm^3")
    if not math.isfinite(value):
        raise ValueError(
            "Expression evaluated to a non-finite value: " + expression
        )
    return value


def _clearance_grid_measure_distance_points(
    ctx: "CadContext", first: "CadEntity", second: "CadEntity"
) -> "list[list[float]]":
    arguments, occurrence = _clearance_grid_measure_arguments(
        ctx, [first, second]
    )
    measured = _clearance_grid_measure_minimum(
        _cad_cast("_ClearanceGridBody", arguments[0]),
        _cad_cast("_ClearanceGridBody", arguments[1]),
        "Minimum distance",
    )
    points = [measured.positionOne.copy(), measured.positionTwo.copy()]
    if occurrence is not None:
        inverse = occurrence.transform2.copy()
        _clearance_grid_require_result(inverse.invert(), "Invert measurement occurrence transform")
        for point in points:
            _clearance_grid_require_result(
                point.transformBy(inverse),
                "Return closest point to component local frame",
            )
    return [
        [float(value) * 10.0 for value in (point.x, point.y, point.z)]
        for point in points
    ]


def _clearance_grid_measure_pair(
    ctx: "CadContext",
    first_ref: object,
    second_ref: object,
    minimum_expression: object,
    volume_tolerance_expression: object,
) -> "dict[str, object]":
    query_ctx = _cad_cast("_CadQueryContext", ctx)
    entities = [
        ctx.resolve(first_ref, "body"),
        ctx.resolve(second_ref, "body"),
    ]
    if entities[0] == entities[1]:
        raise ValueError("Assembly checks require two distinct body instances")
    _clearance_grid_measure_space(ctx, entities)
    minimum = query_ctx.length(minimum_expression)
    volume_tolerance = _clearance_grid_volume_tolerance(
        ctx, volume_tolerance_expression
    )
    if minimum < 0 or volume_tolerance < 0:
        raise ValueError(
            "Clearance and volume tolerance must be nonnegative"
        )
    bodies = [
        _clearance_grid_copy_body(entity) for entity in entities
    ]
    if any(not body.isSolid for body in bodies):
        raise ValueError("Interference/clearance requires solid bodies")
    manager = _cad_cast(
        "_ClearanceGridTemporaryManager",
        _cad_document_fusion.TemporaryBRepManager.get(),
    )
    overlap = _cad_cast(
        "_ClearanceGridBody",
        _clearance_grid_require_result(
            manager.copy(bodies[0]), "Copy interference target"
        ),
    )
    _clearance_grid_require_result(
        manager.booleanOperation(
            overlap,
            bodies[1],
            _cad_document_fusion.BooleanTypes.IntersectionBooleanType,
        ),
        "Temporary intersection",
    )
    volume = float(overlap.volume)
    distance = (
        0.0
        if volume > 0
        else _clearance_grid_measure_minimum(
            bodies[0], bodies[1], "Body minimum distance"
        ).value
    )
    interferes = volume > volume_tolerance
    result: dict[str, object] = {
        "interferes": interferes,
        "overlapVolume": {
            "value": volume * 1000.0,
            "units": "mm3",
            "dimension": "volume",
        },
        "distance": {
            "value": float(distance) * 10.0,
            "units": "mm",
            "dimension": "length",
        },
        "clearancePassed": volume <= volume_tolerance and distance >= minimum,
    }
    if not interferes:
        try:
            result["witnessPoints"] = _clearance_grid_measure_distance_points(
                ctx, entities[0], entities[1]
            )
        except Exception:
            result["witnessPoints"] = None
    else:
        result["witnessPoints"] = None
    return result


def _clearance_grid_bounds(
    ctx: "CadContext", reference: object
) -> "dict[str, object]":
    entity = ctx.resolve(reference)
    kind = _clearance_grid_type_name(entity)
    if kind == "BRepBody":
        _clearance_grid_measure_space(ctx, [entity])
        bodies = [_cad_cast("_ClearanceGridBoundedBody", entity)]
    elif kind == "Occurrence":
        if entity not in _cad_items(ctx.root.allOccurrences):
            raise ValueError(
                "Assembly context must be a root-context occurrence; resolve its full occurrence path, not a nested native token"
            )
        pending = [_cad_cast("_ClearanceGridOccurrence", entity)]
        bodies: list[_ClearanceGridBoundedBody] = []
        while pending:
            occurrence = pending.pop()
            bodies.extend(
                _cad_cast(
                    "list[_ClearanceGridBoundedBody]",
                    _cad_items(occurrence.bRepBodies),
                )
            )
            pending.extend(
                _cad_cast(
                    "list[_ClearanceGridOccurrence]",
                    _cad_items(occurrence.childOccurrences),
                )
            )
    else:
        raise ValueError(
            "Bounds requires B-Rep geometry, a component, or an occurrence (not sketch-local bounds)"
        )
    if not bodies:
        raise ValueError("Bounds requires nonempty B-Rep geometry")
    low: list[float] | None = None
    high: list[float] | None = None
    for body in bodies:
        box = body.preciseBoundingBox
        if box is None:
            raise ValueError("Bounds returned no geometric bounding box")
        minimum = [
            float(point) * 10.0
            for point in (box.minPoint.x, box.minPoint.y, box.minPoint.z)
        ]
        maximum = [
            float(point) * 10.0
            for point in (box.maxPoint.x, box.maxPoint.y, box.maxPoint.z)
        ]
        if any(not math.isfinite(value) for value in minimum + maximum) or any(
            lower > upper for lower, upper in zip(minimum, maximum)
        ):
            raise ValueError(
                "Bounds returned invalid or non-finite geometric extents"
            )
        low = (
            minimum
            if low is None
            else [min(previous, value) for previous, value in zip(low, minimum)]
        )
        high = (
            maximum
            if high is None
            else [max(previous, value) for previous, value in zip(high, maximum)]
        )
    return {"min": low, "max": high}


def _clearance_grid_aabb_overlap(
    first: "dict[str, object]", second: "dict[str, object]"
) -> bool:
    first_min = _cad_cast("list[float]", first["min"])
    first_max = _cad_cast("list[float]", first["max"])
    second_min = _cad_cast("list[float]", second["min"])
    second_max = _cad_cast("list[float]", second["max"])
    return not any(
        first_min[index] > second_max[index]
        or second_min[index] > first_max[index]
        for index in range(3)
    )


def _clearance_grid_length_cm(measurement: object) -> "float | None":
    if not isinstance(measurement, dict):
        return None
    measurement_data = _cad_cast("dict[str, object]", measurement)
    if measurement_data.get("value") is None:
        return None
    factor = {
        "mm": 0.1,
        "cm": 1.0,
        "m": 100.0,
        "in": 2.54,
    }.get(_cad_cast("str", measurement_data.get("units")))
    if factor is None:
        return None
    return float(_cad_cast("float", measurement_data["value"])) * factor


def _clearance_grid_expected_pass(
    ctx: "CadContext",
    result: "dict[str, object]",
    contact: "dict[str, object]",
) -> bool:
    query_ctx = _cad_cast("_CadQueryContext", ctx)
    distance = _clearance_grid_length_cm(result.get("distance"))
    if distance is None:
        return False
    low = query_ctx.length(contact["min"])
    high = query_ctx.length(contact["max"])
    if low > high:
        raise ValueError("expected contact clearance min exceeds max")
    return low <= distance <= high


def _clearance_grid_summary(
    results: "list[dict[str, object]]",
    pair_count: int,
    config_count: int,
    total_checks: int,
    broad_phase_pruned: int,
    max_checks: int | None,
) -> "tuple[dict[str, object], str]":
    tested = [row for row in results if row["status"] == "tested"]
    failed = [row for row in results if row["status"] == "failed"]
    unknown = [row for row in results if row["status"] == "unknown"]
    gaps = [
        gap
        for row in tested
        if row.get("distance") is not None
        and not row.get("expected", False)
        for gap in [_clearance_grid_length_cm(row.get("distance"))]
        if gap is not None
    ]
    minimum_config = (
        min(
            tested,
            key=lambda row: _clearance_grid_length_cm(
                row.get("distance")
            )
            or math.inf,
        )
        if tested
        else None
    )
    worst_case_gap = min(gaps) if gaps else None
    result: dict[str, object] = {
        "plan": {
            "pairCount": pair_count,
            "configCount": config_count,
            "totalChecks": total_checks,
            "broadPhasePruned": broad_phase_pruned,
            "budget": {"maxChecks": max_checks},
            "withinBudget": max_checks is None or total_checks <= max_checks,
        },
        "results": results,
        "minimumConfig": minimum_config,
        "worstCaseGap": (
            {"value": worst_case_gap, "units": "cm"}
            if worst_case_gap is not None
            else None
        ),
        "coverage": {
            "tested": len(tested),
            "skipped": 0,
            "failed": len(failed),
            "unknown": len(unknown),
            "total": len(results),
            "continuousVerified": False,
        },
        "poseRestored": True,
        "restoreErrors": [],
        "continuousVerified": False,
        "limitations": [
            "Coverage is sampled; continuous no-collision is not certified by a dense grid."
        ],
    }
    status = (
        "fail"
        if failed
        else "unknown"
        if unknown
        else "pass"
    )
    return result, status


def _clearance_grid_summary_restore(
    results: "list[dict[str, object]]",
    restore_errors: "list[dict[str, object]]",
    pair_count: int,
    config_count: int,
    total_checks: int,
    broad_phase_pruned: int,
    max_checks: int | None,
) -> "tuple[dict[str, object], str]":
    result, status = _clearance_grid_summary(
        results,
        pair_count,
        config_count,
        total_checks,
        broad_phase_pruned,
        max_checks,
    )
    pose_restored = not restore_errors
    result["poseRestored"] = pose_restored
    result["restoreErrors"] = restore_errors
    if not pose_restored:
        result["warnings"] = [
            "Real pose was not fully restored after sampling; inspect the document before continuing."
        ]
        status = "fail"
    return result, status


def _clearance_grid_rotation_values(
    ctx: "CadContext", start: object, end: object, samples: int
) -> "list[float]":
    query_ctx = _cad_cast("_CadQueryContext", ctx)
    first, last = query_ctx.angle(start), query_ctx.angle(end)
    return [
        first
        if index == 0
        else last
        if index == samples - 1
        else first * (1 - index / (samples - 1))
        + last * (index / (samples - 1))
        for index in range(samples)
    ]


def _clearance_grid_slide_values(
    ctx: "CadContext", start: object, end: object, samples: int
) -> "list[float]":
    query_ctx = _cad_cast("_CadQueryContext", ctx)
    first, last = query_ctx.length(start), query_ctx.length(end)
    return [
        first
        if index == 0
        else last
        if index == samples - 1
        else first * (1 - index / (samples - 1))
        + last * (index / (samples - 1))
        for index in range(samples)
    ]


def _clearance_grid_joint_rotation(
    ctx: "CadContext", joint_ref: object
) -> "tuple[object | None, str]":
    joint_context = _cad_joint_motion_cast(
        "_CadJointMotionReadContext", ctx
    )
    joint = _cad_joint_motion_read_target(joint_context, joint_ref)
    motion = joint.jointMotion
    return getattr(motion, "rotationValue", None), _cad_joint_motion_type_name(
        motion
    )


def _clearance_grid_joint_slide(
    ctx: "CadContext", joint_ref: object
) -> "tuple[object | None, str]":
    joint_context = _cad_joint_motion_cast(
        "_CadJointMotionReadContext", ctx
    )
    joint = _cad_joint_motion_read_target(joint_context, joint_ref)
    motion = joint.jointMotion
    return getattr(motion, "slideValue", None), _cad_joint_motion_type_name(
        motion
    )


def _clearance_grid_drive_rotation(
    ctx: "CadContext",
    joint_ref: object,
    expression: str,
    motion_type: str,
) -> None:
    _cad_joint_motion_drive_rotation(
        _cad_joint_motion_cast("_CadJointMotionRotationDriveContext", ctx),
        joint_ref,
        expression,
        motion_type,
    )


def _clearance_grid_drive_slide(
    ctx: "CadContext",
    joint_ref: object,
    expression: str,
    motion_type: str,
) -> None:
    _cad_joint_motion_drive_slide(
        _cad_joint_motion_cast("_CadJointMotionSlideDriveContext", ctx),
        joint_ref,
        expression,
        motion_type,
    )


def _clearance_grid_ref(
    ctx: "CadContext", entity: "adsk.core.Base"
) -> "JsonRecord":
    if entity == ctx.root:
        return {"kind": "component", "name": "root"}
    return {
        "token": getattr(entity, "entityToken", None),
        "kind": _clearance_grid_type_name(entity),
        "name": getattr(entity, "name", None),
    }


def _clearance_grid_resolve_direct_token(
    ctx: "CadContext",
    reference: object,
    required_kind: str | None,
    kind_types: "dict[str, str]",
    allowed_types: "tuple[str, ...]",
) -> "CadEntity":
    data, kind = _cad_basic_reference_data(reference, required_kind)
    expected_type = kind_types.get(kind) if kind is not None else None
    candidates = [
        entity
        for entity in ctx.design.findEntityByToken(
            _cad_cast("str", data["token"])
        )
        if _clearance_grid_type_name(entity) in allowed_types
        and (kind is None or _clearance_grid_type_name(entity) == expected_type)
    ]
    return _cad_unique(candidates, "Entity token")


def _clearance_grid_resolve_body_token(
    ctx: "CadContext", reference: object, required_kind: str | None
) -> "CadEntity":
    return _clearance_grid_resolve_direct_token(
        ctx, reference, required_kind, {"body": "BRepBody"}, ("BRepBody",)
    )


def _clearance_grid_resolve_motion_token(
    ctx: "CadContext", reference: object, required_kind: str | None
) -> "CadEntity":
    return _clearance_grid_resolve_direct_token(
        ctx,
        reference,
        required_kind,
        {
            "body": "BRepBody",
            "Joint": "Joint",
            "AsBuiltJoint": "AsBuiltJoint",
        },
        ("BRepBody", "Joint", "AsBuiltJoint"),
    )


def _clearance_grid_resolve_instance_token(
    ctx: "CadContext", reference: object, required_kind: str | None
) -> "CadEntity":
    return _clearance_grid_resolve_direct_token(
        ctx,
        reference,
        required_kind,
        {"body": "BRepBody", "occurrence": "Occurrence"},
        ("BRepBody", "Occurrence"),
    )


def _clearance_grid_resolve_scoped_token(
    ctx: "CadContext", reference: object, required_kind: str | None
) -> "CadEntity":
    data, kind = _cad_basic_reference_data(reference, required_kind)
    component, occurrence = _cad_basic_reference_scope(ctx, data)
    candidates = list(
        ctx.design.findEntityByToken(_cad_cast("str", data["token"]))
    )
    if data.get("path") is not None:
        natives = [
            getattr(entity, "nativeObject", None) or entity
            for entity in candidates
        ]
        candidates = [
            entity
            for entity in _cad_items(ctx.root.allOccurrences)
            if entity.fullPathName == _cad_cast("str", data["path"])
            and (getattr(entity, "nativeObject", None) or entity) in natives
        ]
    if "component" in data or "occurrence" in data:
        candidates = [
            entity
            for entity in candidates
            if _clearance_grid_reference_owner(entity) == component
        ]
    kind_types = {
        "body": ("BRepBody",),
        "component": ("Component",),
        "occurrence": ("Occurrence",),
        "Joint": ("Joint",),
        "AsBuiltJoint": ("AsBuiltJoint",),
        "parameter": ("ModelParameter", "UserParameter"),
    }
    if kind is not None:
        expected_types = kind_types.get(kind, ())
        candidates = [
            entity
            for entity in candidates
            if _clearance_grid_type_name(entity) in expected_types
        ]
    entity = _cad_unique(
        _cad_cast("list[CadEntity]", candidates), "Entity token"
    )
    if (
        occurrence is not None
        and _clearance_grid_reference_owner(entity) == component
        and _clearance_grid_type_name(entity)
        not in ("Component", "Occurrence", "ModelParameter", "UserParameter")
    ):
        return _cad_entity_proxy(entity, occurrence)
    return entity


def _clearance_grid_resolve_name(
    ctx: "CadContext", reference: object, required_kind: str | None
) -> "CadEntity":
    data, kind = _cad_basic_reference_data(reference, required_kind)
    component, occurrence = _cad_basic_reference_scope(ctx, data)
    if data.get("token"):
        return _clearance_grid_resolve_scoped_token(ctx, data, kind)
    name = _cad_cast("str", data.get("name"))
    if kind == "body":
        matches = _cad_basic_reference_name_candidates_bodies(
            name, component, occurrence
        )
    elif kind == "component":
        matches = _cad_basic_reference_name_candidates_components(
            ctx, name
        )
    elif kind == "occurrence":
        matches = _cad_basic_reference_name_candidates_occurrences(ctx, name)
    elif kind is None:
        matches = (
            _cad_basic_reference_name_candidates_bodies(
                name, component, occurrence
            )
            + _cad_basic_reference_name_candidates_components(ctx, name)
            + _cad_basic_reference_name_candidates_occurrences(ctx, name)
        )
    else:
        raise ValueError("Unsupported kind: " + kind)
    alias_snapshot = _cad_basic_reference_name_snapshot(ctx, name)
    if alias_snapshot is not None:
        target_data = _cad_cast("object", json.loads(alias_snapshot))
        target_kind = None
        if isinstance(target_data, dict):
            target_kind = _cad_cast(
                "str | None",
                _cad_cast("dict[str, object]", target_data).get("kind"),
            )
        if target_kind is None or target_kind in (
            "body",
            "component",
            "occurrence",
            "Joint",
            "AsBuiltJoint",
            "parameter",
        ):
            target = _clearance_grid_resolve_name(
                ctx, _cad_cast("object", target_data), None
            )
            target_type = _clearance_grid_type_name(target)
            target_type_matches = kind is None or target_type == {
                "body": "BRepBody",
                "component": "Component",
                "occurrence": "Occurrence",
            }.get(kind)
            if target_type_matches and (
                _clearance_grid_reference_owner(target) == component
                or target_type in ("Component", "Occurrence", "ModelParameter", "UserParameter")
            ):
                target_context = _cad_cast(
                    "_cad_document_fusion.Occurrence | None",
                    getattr(target, "assemblyContext", None),
                )
                if (
                    occurrence is None
                    or target_context is None
                    or target_context == occurrence
                ):
                    if target_type in (
                        "Component",
                        "Occurrence",
                        "ModelParameter",
                        "UserParameter",
                    ):
                        matches.append(target)
                    else:
                        matches.append(_cad_entity_proxy(target, occurrence))
    if _cad_alias_snapshot(ctx.root, name) != alias_snapshot:
        raise RuntimeError("Entity alias changed after its reference snapshot")
    return _cad_unique(matches, "Reference " + name)
