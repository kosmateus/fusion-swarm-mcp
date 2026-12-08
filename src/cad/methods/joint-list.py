from collections.abc import Callable as _joint_list_callable


def _joint_list_component_ref(
    component: "_JointListComponent", root: "_JointListComponent"
) -> dict[str, object]:
    if component == root:
        return {"kind": "component", "name": "root"}
    token = component.entityToken
    name = component.name
    if not isinstance(token, str) or not token or not isinstance(name, str):
        raise ValueError("Component has no exact token and name")
    return {"token": token, "kind": "component", "name": name}


def _joint_list_occurrence_ref(
    occurrence: "_JointListOccurrence | None", root: "_JointListComponent"
) -> dict[str, object] | None:
    if occurrence is None:
        return None
    token = occurrence.entityToken
    name = occurrence.name
    path = occurrence.fullPathName
    if (
        not isinstance(token, str)
        or not token
        or not isinstance(name, str)
        or not isinstance(path, str)
        or not path
    ):
        raise ValueError("Occurrence has no exact token, name, or path")
    return {
        "token": token,
        "kind": "occurrence",
        "name": name,
        "component": _joint_list_component_ref(occurrence.component, root),
        "path": path,
    }


def _joint_list_joint_ref(
    joint: "_JointListJoint", owner_ref: dict[str, object]
) -> dict[str, object]:
    token = joint.entityToken
    name = joint.name
    if not isinstance(token, str) or not token or not isinstance(name, str):
        raise ValueError("Joint has no exact token and name")
    return {
        "token": token,
        "kind": "joint",
        "name": name,
        "component": owner_ref,
    }


def _joint_list_component_from_ref(
    design: "_JointListResolvableDesign", reference: dict[str, object]
) -> "_JointListComponent":
    root = design.rootComponent
    if reference == {"kind": "component", "name": "root"}:
        return root
    token = reference.get("token")
    name = reference.get("name")
    if reference.get("kind") != "component" or not isinstance(token, str):
        raise ValueError("Component scope requires an exact component reference")
    matches = [
        item
        for item in design.findEntityByToken(token)
        if getattr(item, "objectType", None) == "adsk::fusion::Component"
        and getattr(item, "entityToken", None) == token
        and getattr(item, "name", None) == name
    ]
    if len(matches) != 1:
        raise ValueError("Component reference must resolve to one exact component")
    return _cad_document_cast("_JointListComponent", matches[0])


def _joint_list_occurrence_from_ref(
    design: "_JointListResolvableDesign", reference: dict[str, object]
) -> "_JointListOccurrence":
    root = _cad_document_cast(
        "_JointListOccurrenceRoot", design.rootComponent
    )
    token = reference.get("token")
    name = reference.get("name")
    path = reference.get("path")
    component_reference = reference.get("component")
    if (
        reference.get("kind") != "occurrence"
        or not isinstance(token, str)
        or not isinstance(name, str)
        or not isinstance(path, str)
        or not isinstance(component_reference, dict)
    ):
        raise ValueError("Occurrence scope requires token, name, component, and path")
    component_ref = _cad_document_cast("dict[str, object]", component_reference)
    component = _joint_list_component_from_ref(design, component_ref)
    matches: list["_JointListOccurrence"] = []
    for index in range(root.allOccurrences.count):
        occurrence = root.allOccurrences.item(index)
        if (
            occurrence.entityToken == token
            and occurrence.name == name
            and occurrence.fullPathName == path
            and occurrence.component == component
        ):
            matches.append(occurrence)
    if len(matches) != 1:
        raise ValueError("Occurrence reference must resolve to one exact occurrence")
    return matches[0]


def _joint_list_scope_root(
    design: "_JointListDesign", scope: object
) -> tuple[
    "_JointListComponent",
    dict[str, object],
    None,
    dict[str, object],
]:
    root = design.rootComponent
    root_ref: dict[str, object] = {"kind": "component", "name": "root"}
    return root, root_ref, None, root_ref


def _joint_list_guard_root(
    design: "_JointListDesign",
    owner: "_JointListComponent",
    context: "_JointListOccurrence | None",
    scope_ref: dict[str, object],
    scope: object,
) -> None:
    if (
        design.rootComponent != owner
        or context is not None
        or scope_ref != {"kind": "component", "name": "root"}
    ):
        raise RuntimeError("Root joint scope changed during listing")


def _joint_list_scope_component(
    design: "_JointListResolvableDesign", scope: object
) -> tuple[
    "_JointListComponent",
    dict[str, object],
    None,
    dict[str, object],
]:
    if not isinstance(scope, dict):
        raise ValueError("Component scope requires a component reference")
    scope_value = _cad_document_cast("dict[str, object]", scope)
    reference = scope_value.get("component")
    if not isinstance(reference, dict):
        raise ValueError("Component scope requires a component reference")
    reference = _cad_document_cast("dict[str, object]", reference)
    owner = _joint_list_component_from_ref(design, reference)
    owner_ref = _joint_list_component_ref(owner, design.rootComponent)
    return owner, owner_ref, None, owner_ref


def _joint_list_guard_component(
    design: "_JointListResolvableDesign",
    owner: "_JointListComponent",
    context: "_JointListOccurrence | None",
    scope_ref: dict[str, object],
    scope: object,
) -> None:
    current, current_ref, _, _ = _joint_list_scope_component(design, scope)
    if current != owner or current_ref != scope_ref or context is not None:
        raise RuntimeError("Component joint scope changed during listing")


def _joint_list_scope_occurrence(
    design: "_JointListResolvableDesign", scope: object
) -> tuple[
    "_JointListComponent",
    dict[str, object],
    "_JointListOccurrence",
    dict[str, object],
]:
    if not isinstance(scope, dict):
        raise ValueError("Occurrence scope requires an occurrence reference")
    scope_value = _cad_document_cast("dict[str, object]", scope)
    reference = scope_value.get("occurrence")
    if not isinstance(reference, dict):
        raise ValueError("Occurrence scope requires an occurrence reference")
    occurrence = _joint_list_occurrence_from_ref(
        design, _cad_document_cast("dict[str, object]", reference)
    )
    owner = occurrence.component
    owner_ref = _joint_list_component_ref(owner, design.rootComponent)
    occurrence_ref = _joint_list_occurrence_ref(occurrence, design.rootComponent)
    if occurrence_ref is None:
        raise RuntimeError("Occurrence reference disappeared during resolution")
    return owner, owner_ref, occurrence, occurrence_ref


def _joint_list_guard_occurrence(
    design: "_JointListResolvableDesign",
    owner: "_JointListComponent",
    context: "_JointListOccurrence | None",
    scope_ref: dict[str, object],
    scope: object,
) -> None:
    current_owner, _, current, current_ref = _joint_list_scope_occurrence(
        design, scope
    )
    if current_owner != owner or current != context or current_ref != scope_ref:
        raise RuntimeError("Occurrence joint scope changed during listing")


def _joint_list_row_fields(
    joint: "_JointListJoint",
    root: "_JointListComponent",
    owner: "_JointListComponent",
    owner_ref: dict[str, object],
    collection: str,
) -> dict[str, object]:
    native = getattr(joint, "nativeObject", None) or joint
    if native.parentComponent != owner:
        raise RuntimeError("Joint owner changed during listing")
    reference = _joint_list_joint_ref(native, owner_ref)
    return {
        "ref": reference,
        "nativeRef": reference,
        "collection": collection,
        "name": joint.name,
        "owner": owner_ref,
        "occurrenceOne": _joint_list_occurrence_ref(joint.occurrenceOne, root),
        "occurrenceTwo": _joint_list_occurrence_ref(joint.occurrenceTwo, root),
        "isSuppressed": joint.isSuppressed,
    }


def _joint_list_row_native(
    joint: "_JointListJoint",
    root: "_JointListComponent",
    owner: "_JointListComponent",
    owner_ref: dict[str, object],
    collection: str,
) -> dict[str, object]:
    row = _joint_list_row_fields(joint, root, owner, owner_ref, collection)
    row["context"] = None
    return row


def _joint_list_row_occurrence(
    joint: "_JointListJoint",
    root: "_JointListComponent",
    owner: "_JointListComponent",
    context: "_JointListOccurrence | None",
    collection: str,
) -> dict[str, object]:
    if context is None or context.component != owner:
        raise RuntimeError("Occurrence context no longer matches the joint owner")
    if getattr(joint, "assemblyContext", None) != getattr(
        context, "assemblyContext", None
    ):
        raise RuntimeError("Joint proxy context changed during listing")
    native = getattr(joint, "nativeObject", None) or joint
    native_owner = native.parentComponent
    native_owner_ref = _joint_list_component_ref(native_owner, root)
    native_ref = _joint_list_joint_ref(native, native_owner_ref)
    row = _joint_list_row_fields(
        joint, root, native_owner, native_owner_ref, collection
    )
    context_ref = _joint_list_occurrence_ref(context, root)
    if context_ref is None:
        raise RuntimeError("Occurrence context has no exact reference")
    row["ref"] = {**native_ref, "occurrence": context_ref}
    row["context"] = context_ref
    return row


def _joint_list_match_all(joint: "_JointListJoint", name: str | None) -> bool:
    return True


def _joint_list_match_name(joint: "_JointListJoint", name: str | None) -> bool:
    if name is None:
        raise ValueError("Exact-name matcher requires a name")
    return joint.name == name


def _joint_list_error(
    collection: str,
    joint: "_JointListJoint",
    root: "_JointListComponent",
    context: "_JointListOccurrence | None",
    error: Exception,
) -> dict[str, object]:
    try:
        native = getattr(joint, "nativeObject", None) or joint
        native_owner_ref = _joint_list_component_ref(native.parentComponent, root)
        reference = _joint_list_joint_ref(native, native_owner_ref)
        context_ref = _joint_list_occurrence_ref(context, root)
        if context_ref is not None:
            reference = {**reference, "occurrence": context_ref}
    except Exception:
        reference = None
    return {"collection": collection, "ref": reference, "message": str(error)}


def _joint_list_snapshot(
    collection: "_JointListItemCollection",
) -> list["_JointListJoint"]:
    count = collection.count
    if type(count) is not int or count < 0:
        raise RuntimeError("Joint collection returned an invalid count")
    return [collection.item(index) for index in range(count)]


def _joint_list_assert_membership(
    collection: "_JointListItemCollection",
    snapshot: list["_JointListJoint"],
) -> None:
    if collection.count != len(snapshot):
        raise RuntimeError("Joint collection membership changed during listing")
    for index, joint in enumerate(snapshot):
        if collection.item(index) != joint:
            raise RuntimeError("Joint collection membership changed during listing")


def _joint_list_scan(
    collection: str,
    items: list["_JointListJoint"],
    root: "_JointListComponent",
    owner: "_JointListComponent",
    owner_ref: dict[str, object],
    context: "_JointListOccurrence | None",
    limit: int,
    matcher: _joint_list_callable[..., bool],
    name: str | None,
    row_builder: _joint_list_callable[..., dict[str, object]],
) -> tuple[list[dict[str, object]], list[dict[str, object]], bool]:
    rows: list[dict[str, object]] = []
    errors: list[dict[str, object]] = []
    truncated = False
    for joint in items:
        try:
            if not matcher(joint, name):
                continue
            if len(rows) >= limit:
                truncated = True
                break
            rows.append(
                row_builder(
                    joint, root, owner, owner_ref, context, collection, errors
                )
            )
        except Exception as error:
            errors.append(
                _joint_list_error(collection, joint, root, context, error)
            )
    return rows, errors, truncated


def _joint_list_collect_one(
    collection_name: str,
    collection_property: str,
    design: "_JointListDesign",
    owner: "_JointListComponent",
    owner_ref: dict[str, object],
    context: "_JointListOccurrence | None",
    limit: int,
    matcher: _joint_list_callable[..., bool],
    name: str | None,
    row_builder: _joint_list_callable[..., dict[str, object]],
) -> tuple[list[dict[str, object]], list[dict[str, object]], bool]:
    try:
        collection_owner = context if context is not None else owner
        collection = _cad_document_cast(
            "_JointListItemCollection",
            getattr(collection_owner, collection_property),
        )
    except Exception as error:
        return [], [
            {"collection": collection_name, "ref": None, "message": str(error)}
        ], False
    try:
        snapshot = _joint_list_snapshot(collection)
    except Exception as error:
        return [], [
            {"collection": collection_name, "ref": None, "message": str(error)}
        ], False
    result = _joint_list_scan(
        collection_name,
        snapshot,
        design.rootComponent,
        owner,
        owner_ref,
        context,
        limit,
        matcher,
        name,
        row_builder,
    )
    try:
        _joint_list_assert_membership(collection, snapshot)
    except Exception as error:
        return [], result[1] + [
            {"collection": collection_name, "ref": None, "message": str(error)}
        ], False
    return result


def _joint_list_collect_regular(
    design: "_JointListDesign",
    owner: "_JointListRegularComponent",
    owner_ref: dict[str, object],
    context: "_JointListOccurrence | None",
    limit: int,
    matcher: _joint_list_callable[..., bool],
    name: str | None,
    row_builder: _joint_list_callable[..., dict[str, object]],
) -> tuple[list[dict[str, object]], list[dict[str, object]], bool]:
    return _joint_list_collect_one(
        "regular",
        "joints",
        design,
        owner,
        owner_ref,
        context,
        limit,
        matcher,
        name,
        row_builder,
    )


def _joint_list_collect_as_built(
    design: "_JointListDesign",
    owner: "_JointListAsBuiltComponent",
    owner_ref: dict[str, object],
    context: "_JointListOccurrence | None",
    limit: int,
    matcher: _joint_list_callable[..., bool],
    name: str | None,
    row_builder: _joint_list_callable[..., dict[str, object]],
) -> tuple[list[dict[str, object]], list[dict[str, object]], bool]:
    return _joint_list_collect_one(
        "asBuilt",
        "asBuiltJoints",
        design,
        owner,
        owner_ref,
        context,
        limit,
        matcher,
        name,
        row_builder,
    )


def _joint_list_collect_both(
    design: "_JointListDesign",
    owner: "_JointListBothComponent",
    owner_ref: dict[str, object],
    context: "_JointListOccurrence | None",
    limit: int,
    matcher: _joint_list_callable[..., bool],
    name: str | None,
    row_builder: _joint_list_callable[..., dict[str, object]],
) -> tuple[list[dict[str, object]], list[dict[str, object]], bool]:
    regular = _joint_list_collect_one(
        "regular",
        "joints",
        design,
        owner,
        owner_ref,
        context,
        limit,
        matcher,
        name,
        row_builder,
    )
    rows, errors, truncated = regular
    as_built = _joint_list_collect_one(
        "asBuilt",
        "asBuiltJoints",
        design,
        owner,
        owner_ref,
        context,
        max(0, limit - len(rows)),
        matcher,
        name,
        row_builder,
    )
    rows.extend(as_built[0])
    errors.extend(as_built[1])
    return rows, errors, truncated or as_built[2]


def _joint_list_motion_values(
    joint: "_JointListMotionJoint",
) -> dict[str, object]:
    motion = joint.jointMotion
    motion_type = _cad_joint_motion_type_name(motion)
    if motion is None:
        if joint.jointMotion is not None:
            raise RuntimeError("Joint motion changed during value listing")
        return {"status": "unsupported"}
    if not motion_type:
        if _cad_joint_motion_type_name(joint.jointMotion) != motion_type:
            raise RuntimeError("Joint motion changed during value listing")
        return {"status": "unsupported"}
    axes_by_type: dict[
        str, tuple[tuple[str, str, str], ...]
    ] = {
        "RigidJointMotion": (),
        "RevoluteJointMotion": (("rotation", "rotationValue", "rad"),),
        "SliderJointMotion": (("slide", "slideValue", "cm"),),
        "CylindricalJointMotion": (
            ("rotation", "rotationValue", "rad"),
            ("slide", "slideValue", "cm"),
        ),
        "PinSlotJointMotion": (
            ("rotation", "rotationValue", "rad"),
            ("slide", "slideValue", "cm"),
        ),
        "PlanarJointMotion": (
            ("rotation", "rotationValue", "rad"),
            ("primarySlide", "primarySlideValue", "cm"),
            ("secondarySlide", "secondarySlideValue", "cm"),
        ),
        "BallJointMotion": (
            ("roll", "rollValue", "rad"),
            ("pitch", "pitchValue", "rad"),
            ("yaw", "yawValue", "rad"),
        ),
    }
    axes = axes_by_type.get(motion_type)
    if axes is None:
        if _cad_joint_motion_type_name(joint.jointMotion) != motion_type:
            raise RuntimeError("Joint motion changed during value listing")
        return {"status": "unsupported", "motionType": motion_type}
    value: dict[str, object] = {"motionType": motion_type}
    units: dict[str, str] = {}
    for axis, property_name, unit in axes:
        current = getattr(motion, property_name, None)
        if current is not None:
            value[property_name] = current
            units[axis] = unit
    value["units"] = units
    if _cad_joint_motion_type_name(joint.jointMotion) != motion_type:
        raise RuntimeError("Joint motion changed during value listing")
    for _, property_name, _ in axes:
        if getattr(motion, property_name, None) != value.get(property_name):
            raise RuntimeError("Joint motion value or capability changed during listing")
    if axes and not units:
        return {"status": "unsupported", "motionType": motion_type}
    return {"status": "available", "value": value}


def _joint_list_limits(
    joint: "_JointListMotionJoint",
) -> dict[str, object]:
    motion = joint.jointMotion
    motion_type = _cad_joint_motion_type_name(motion)
    if motion is None:
        if joint.jointMotion is not None:
            raise RuntimeError("Joint motion changed during limit listing")
        return {"status": "unsupported"}
    if not motion_type:
        if _cad_joint_motion_type_name(joint.jointMotion) != motion_type:
            raise RuntimeError("Joint motion changed during limit listing")
        return {"status": "unsupported"}
    axes_by_type: dict[str, tuple[tuple[str, str, str], ...]] = {
        "RigidJointMotion": (),
        "RevoluteJointMotion": (("rotation", "rotationLimits", "rad"),),
        "SliderJointMotion": (("slide", "slideLimits", "cm"),),
        "CylindricalJointMotion": (
            ("rotation", "rotationLimits", "rad"),
            ("slide", "slideLimits", "cm"),
        ),
        "PinSlotJointMotion": (
            ("rotation", "rotationLimits", "rad"),
            ("slide", "slideLimits", "cm"),
        ),
        "PlanarJointMotion": (
            ("rotation", "rotationLimits", "rad"),
            ("primarySlide", "primarySlideLimits", "cm"),
            ("secondarySlide", "secondarySlideLimits", "cm"),
        ),
        "BallJointMotion": (
            ("roll", "rollLimits", "rad"),
            ("pitch", "pitchLimits", "rad"),
            ("yaw", "yawLimits", "rad"),
        ),
    }
    axes = axes_by_type.get(motion_type)
    if axes is None:
        if _cad_joint_motion_type_name(joint.jointMotion) != motion_type:
            raise RuntimeError("Joint motion changed during limit listing")
        return {"status": "unsupported", "motionType": motion_type}
    value: dict[str, object] = {"motionType": motion_type}
    limits_by_axis: dict[str, object] = {}
    for axis, property_name, unit in axes:
        limits = getattr(motion, property_name, None)
        if limits is not None:
            record = _cad_joint_motion_limit_record(
                _cad_document_cast("_CadJointMotionLimitRead", limits), unit
            )
            value[axis] = record
            limits_by_axis[axis] = record
    if _cad_joint_motion_type_name(joint.jointMotion) != motion_type:
        raise RuntimeError("Joint motion changed during limit listing")
    for axis, property_name, unit in axes:
        limits = getattr(motion, property_name, None)
        if limits is None:
            if axis in limits_by_axis:
                raise RuntimeError("Joint limit capability changed during listing")
            continue
        record = _cad_joint_motion_limit_record(
            _cad_document_cast("_CadJointMotionLimitRead", limits), unit
        )
        if record != limits_by_axis.get(axis):
            raise RuntimeError("Joint limits changed during listing")
    if axes and not any(axis in value for axis, _, _ in axes):
        return {"status": "unsupported", "motionType": motion_type}
    return {"status": "available", "value": value}


def _joint_list_health(joint: "_JointListJoint") -> dict[str, object]:
    if getattr(joint, "objectType", None) == "adsk::fusion::AsBuiltJoint":
        return {"status": "unsupported"}
    state = getattr(joint, "healthState", None)
    if state is None:
        if getattr(joint, "healthState", None) is not None:
            raise RuntimeError("Joint health capability changed during listing")
        return {"status": "unsupported"}
    try:
        health_state = int(_cad_document_cast("int", state))
    except (TypeError, ValueError):
        raise ValueError("Joint health state is not an integer")
    message = getattr(joint, "errorOrWarningMessage", None)
    if message is not None and not isinstance(message, str):
        raise ValueError("Joint health message is not a string")
    if (
        getattr(joint, "healthState", None) != state
        or getattr(joint, "errorOrWarningMessage", None) != message
    ):
        raise RuntimeError("Joint health changed during listing")
    return {
        "status": "available",
        "value": {
            "healthState": health_state,
            "errorOrWarningMessage": message,
        },
    }


def joint_list(
    document: "_JointListDocument",
    design: "_JointListDesign",
    expected_document: dict[str, str],
    scope: object,
    scope_resolver: _joint_list_callable[
        ...,
        tuple[
            "_JointListComponent",
            dict[str, object],
            "_JointListOccurrence | None",
            dict[str, object],
        ],
    ],
    scope_guard: _joint_list_callable[..., None],
    collector: _joint_list_callable[
        ...,
        tuple[list[dict[str, object]], list[dict[str, object]], bool],
    ],
    row_builder: _joint_list_callable[..., dict[str, object]],
    matcher: _joint_list_callable[..., bool],
    name: str | None,
    limit: int,
) -> dict[str, object]:
    creation_id = document.creationId
    document_name = document.name
    if (
        document.isValid is not True
        or document_name != expected_document.get("name")
        or creation_id != expected_document.get("creationId")
        or design.parentDocument != document
    ):
        raise RuntimeError("Pinned document identity changed before joint listing")
    owner, owner_ref, context, scope_ref = scope_resolver(design, scope)
    rows, errors, truncated = collector(
        design, owner, owner_ref, context, limit, matcher, name, row_builder
    )
    scope_guard(design, owner, context, scope_ref, scope)
    if (
        document.isValid is not True
        or document.creationId != creation_id
        or document.name != document_name
        or design.parentDocument != document
    ):
        raise RuntimeError("Pinned document identity changed during joint listing")
    return {
        "schemaVersion": 1,
        "document": {"name": document_name, "creationId": creation_id},
        "scope": scope_ref,
        "complete": not errors and not truncated,
        "truncated": truncated,
        "rows": rows,
        "errors": errors,
    }
