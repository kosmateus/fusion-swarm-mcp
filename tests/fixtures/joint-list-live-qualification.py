"""Opt-in joint.list live qualification helpers for a dedicated empty scratch."""

from typing import Protocol, cast

import adsk.core
import adsk.fusion


_FIXTURE_PREFIX = "FMCAD_JOINT_LIST_"
_ATTRIBUTE_GROUP = "FMCAD_JOINT_LIST_QUALIFICATION"
_ATTRIBUTE_NAME = "runId"
_MOTION_TYPES = (
    "RigidJointMotion",
    "RevoluteJointMotion",
    "SliderJointMotion",
    "CylindricalJointMotion",
    "PinSlotJointMotion",
    "PlanarJointMotion",
    "BallJointMotion",
)


class _Attributable(Protocol):
    @property
    def attributes(self) -> adsk.core.Attributes: ...


def _design(document: adsk.core.Document) -> adsk.fusion.Design:
    if document.isValid is not True:
        raise RuntimeError("The pinned joint-list document is invalid")
    design = cast(
        adsk.fusion.Design,
        cast(
            adsk.core.Base,
            document.products.itemByProductType("DesignProductType"),
        )
    )
    if design.parentDocument != document:
        raise RuntimeError("The pinned document has no matching Fusion design")
    return design


def _check_document(
    document: adsk.core.Document,
    name: str,
    creation_id: str,
    run_id: str,
    confirmed: bool,
) -> adsk.fusion.Design:
    if confirmed is not True:
        raise ValueError("Explicit confirmation is required")
    if (
        not run_id
        or len(run_id) > 48
        or not run_id.isascii()
        or not run_id.replace("-", "").isalnum()
    ):
        raise ValueError("run_id must contain only letters, digits, and hyphens")
    if name != _FIXTURE_PREFIX + run_id:
        raise ValueError("The active document is not the named owned scratch")
    if (
        document.name != name
        or document.creationId != creation_id
        or not creation_id
        or document.isSaved is not False
    ):
        raise RuntimeError("The pinned unsaved scratch document identity changed")
    return _design(document)


def _component_ref(
    component: adsk.fusion.Component,
    root: adsk.fusion.Component,
) -> dict[str, object]:
    token = component.entityToken
    name = component.name
    if not token or not name:
        raise RuntimeError("A fixture component has no exact identity")
    if component == root:
        return {"kind": "component", "name": "root"}
    return {"token": token, "kind": "component", "name": name}


def _occurrence_ref(
    occurrence: adsk.fusion.Occurrence,
    root: adsk.fusion.Component,
) -> dict[str, object]:
    token = occurrence.entityToken
    name = occurrence.name
    path = occurrence.fullPathName
    if not token or not name or not path:
        raise RuntimeError("A fixture occurrence has no exact identity")
    return {
        "token": token,
        "kind": "occurrence",
        "name": name,
        "component": _component_ref(occurrence.component, root),
        "path": path,
    }


def _mark_owned(entity: _Attributable, run_id: str) -> None:
    entity.attributes.add(_ATTRIBUTE_GROUP, _ATTRIBUTE_NAME, run_id)


def _is_owned(entity: _Attributable, run_id: str) -> bool:
    return entity.attributes.itemByName(
        _ATTRIBUTE_GROUP, _ATTRIBUTE_NAME
    ).value == run_id


def _new_occurrence(
    owner: adsk.fusion.Component,
    root: adsk.fusion.Component,
    name: str,
    run_id: str,
    occurrences: list[dict[str, object]],
) -> adsk.fusion.Occurrence:
    transform = adsk.core.Matrix3D.create()
    if not transform.setToIdentity():
        raise RuntimeError("Could not initialize a fixture transform")
    occurrence = owner.occurrences.addNewComponent(transform)
    try:
        occurrence.component.name = name
        _mark_owned(occurrence.component, run_id)
        _mark_owned(occurrence, run_id)
        occurrences.append(
            {
                "ref": _occurrence_ref(occurrence, root),
                "parent": _component_ref(owner, root),
            }
        )
    except Exception as setup_error:
        if not occurrence.deleteMe():
            raise RuntimeError(
                "A newly created fixture occurrence could not be removed"
            ) from setup_error
        raise
    return occurrence


def _existing_occurrence(
    owner: adsk.fusion.Component,
    component: adsk.fusion.Component,
    root: adsk.fusion.Component,
    run_id: str,
    occurrences: list[dict[str, object]],
) -> adsk.fusion.Occurrence:
    transform = adsk.core.Matrix3D.create()
    if not transform.setToIdentity():
        raise RuntimeError("Could not initialize a fixture transform")
    occurrence = owner.occurrences.addExistingComponent(component, transform)
    try:
        _mark_owned(occurrence, run_id)
        occurrences.append(
            {
                "ref": _occurrence_ref(occurrence, root),
                "parent": _component_ref(owner, root),
            }
        )
    except Exception as setup_error:
        if not occurrence.deleteMe():
            raise RuntimeError(
                "A newly created fixture occurrence could not be removed"
            ) from setup_error
        raise
    return occurrence


def _joint_geometry(
    occurrence: adsk.fusion.Occurrence,
) -> adsk.fusion.JointGeometry:
    point = occurrence.component.originConstructionPoint.createForAssemblyContext(
        occurrence
    )
    geometry = adsk.fusion.JointGeometry.createByPoint(point)
    return geometry


def _set_motion(
    joint_input: adsk.fusion.JointInput | adsk.fusion.AsBuiltJointInput,
    motion_type: str,
) -> None:
    directions = adsk.fusion.JointDirections
    if motion_type == "RigidJointMotion":
        ok = joint_input.setAsRigidJointMotion()
    elif motion_type == "RevoluteJointMotion":
        ok = joint_input.setAsRevoluteJointMotion(
            directions.ZAxisJointDirection
        )
    elif motion_type == "SliderJointMotion":
        ok = joint_input.setAsSliderJointMotion(directions.ZAxisJointDirection)
    elif motion_type == "CylindricalJointMotion":
        ok = joint_input.setAsCylindricalJointMotion(
            directions.ZAxisJointDirection
        )
    elif motion_type == "PinSlotJointMotion":
        ok = joint_input.setAsPinSlotJointMotion(
            directions.ZAxisJointDirection,
            directions.XAxisJointDirection,
        )
    elif motion_type == "PlanarJointMotion":
        ok = joint_input.setAsPlanarJointMotion(directions.ZAxisJointDirection)
    elif motion_type == "BallJointMotion":
        ok = joint_input.setAsBallJointMotion(
            directions.ZAxisJointDirection,
            directions.XAxisJointDirection,
        )
    else:
        raise ValueError("Unsupported qualification motion type")
    if not ok:
        raise RuntimeError("Fusion rejected the requested joint motion")


def _limits_for_motion(
    motion: adsk.fusion.JointMotion, motion_type: str
) -> list[tuple[adsk.fusion.JointLimits, str]]:
    if motion_type == "RevoluteJointMotion":
        value = cast(adsk.fusion.RevoluteJointMotion, motion)
        return [(value.rotationLimits, "rad")]
    if motion_type == "SliderJointMotion":
        value = cast(adsk.fusion.SliderJointMotion, motion)
        return [(value.slideLimits, "cm")]
    if motion_type == "CylindricalJointMotion":
        value = cast(adsk.fusion.CylindricalJointMotion, motion)
        return [(value.rotationLimits, "rad"), (value.slideLimits, "cm")]
    if motion_type == "PinSlotJointMotion":
        value = cast(adsk.fusion.PinSlotJointMotion, motion)
        return [(value.rotationLimits, "rad"), (value.slideLimits, "cm")]
    if motion_type == "PlanarJointMotion":
        value = cast(adsk.fusion.PlanarJointMotion, motion)
        return [
            (value.rotationLimits, "rad"),
            (value.primarySlideLimits, "cm"),
            (value.secondarySlideLimits, "cm"),
        ]
    if motion_type == "BallJointMotion":
        value = cast(adsk.fusion.BallJointMotion, motion)
        return [
            (value.rollLimits, "rad"),
            (value.pitchLimits, "rad"),
            (value.yawLimits, "rad"),
        ]
    return []


def _enable_limits(
    joint: adsk.fusion.Joint | adsk.fusion.AsBuiltJoint,
    motion_type: str,
) -> None:
    for limits, _units in _limits_for_motion(joint.jointMotion, motion_type):
        limits.minimumValue = -0.5
        limits.maximumValue = 0.5
        limits.restValue = 0.0
        limits.isMinimumValueEnabled = True
        limits.isMaximumValueEnabled = True
        limits.isRestValueEnabled = True


def _add_regular_joint(
    owner: adsk.fusion.Component,
    root: adsk.fusion.Component,
    first: adsk.fusion.Occurrence,
    second: adsk.fusion.Occurrence,
    name: str,
    motion_type: str,
    run_id: str,
    joints: list[dict[str, object]],
) -> adsk.fusion.Joint:
    joint_input = owner.joints.createInput(
        _joint_geometry(first), _joint_geometry(second)
    )
    _set_motion(joint_input, motion_type)
    joint = owner.joints.add(joint_input)
    try:
        joint.name = name
        _mark_owned(joint, run_id)
        _enable_limits(joint, motion_type)
        joints.append(
            {
                "token": joint.entityToken,
                "kind": "joint",
                "name": joint.name,
                "collection": "regular",
                "owner": _component_ref(joint.parentComponent, root),
            }
        )
    except Exception as setup_error:
        if not joint.deleteMe():
            raise RuntimeError(
                "A newly created fixture joint could not be removed"
            ) from setup_error
        raise
    return joint


def _add_as_built_joint(
    owner: adsk.fusion.Component,
    root: adsk.fusion.Component,
    first: adsk.fusion.Occurrence,
    second: adsk.fusion.Occurrence,
    name: str,
    motion_type: str,
    run_id: str,
    joints: list[dict[str, object]],
) -> adsk.fusion.AsBuiltJoint:
    geometry = (
        None if motion_type == "RigidJointMotion" else _joint_geometry(first)
    )
    joint_input = owner.asBuiltJoints.createInput(first, second, geometry)
    _set_motion(joint_input, motion_type)
    joint = owner.asBuiltJoints.add(joint_input)
    try:
        joint.name = name
        _mark_owned(joint, run_id)
        _enable_limits(joint, motion_type)
        joints.append(
            {
                "token": joint.entityToken,
                "kind": "joint",
                "name": joint.name,
                "collection": "asBuilt",
                "owner": _component_ref(joint.parentComponent, root),
            }
        )
    except Exception as setup_error:
        if not joint.deleteMe():
            raise RuntimeError(
                "A newly created fixture joint could not be removed"
            ) from setup_error
        raise
    return joint


def _create_joint_list_fixture(
    document: adsk.core.Document,
    expected_name: str,
    expected_creation_id: str,
    run_id: str,
    confirmed: bool,
    occurrences: list[dict[str, object]],
    joints: list[dict[str, object]],
) -> dict[str, object]:
    design = _check_document(
        document, expected_name, expected_creation_id, run_id, confirmed
    )
    root = design.rootComponent
    has_other_components = any(
        design.allComponents.item(index) != root
        for index in range(design.allComponents.count)
    )
    if (
        root.occurrences.count != 0
        or root.allOccurrences.count != 0
        or root.joints.count != 0
        or root.asBuiltJoints.count != 0
        or has_other_components
    ):
        raise RuntimeError(
            "Owned scratch must contain only its root component and no joints"
        )

    prefix = _FIXTURE_PREFIX + run_id

    for motion_type in _MOTION_TYPES:
        first = _new_occurrence(
            root, root, prefix + "_regular_a_" + motion_type, run_id, occurrences
        )
        second = _new_occurrence(
            root, root, prefix + "_regular_b_" + motion_type, run_id, occurrences
        )
        _add_regular_joint(
            root,
            root,
            first,
            second,
            prefix + "_regular_" + motion_type,
            motion_type,
            run_id,
            joints,
        )

    for motion_type in ("RigidJointMotion", "RevoluteJointMotion"):
        first = _new_occurrence(
            root, root, prefix + "_asbuilt_a_" + motion_type, run_id, occurrences
        )
        second = _new_occurrence(
            root, root, prefix + "_asbuilt_b_" + motion_type, run_id, occurrences
        )
        _add_as_built_joint(
            root,
            root,
            first,
            second,
            prefix + "_asBuilt_" + motion_type,
            motion_type,
            run_id,
            joints,
        )

    scope = _new_occurrence(
        root, root, prefix + "_component", run_id, occurrences
    )
    component = scope.component
    regular_first = _new_occurrence(
        component, root, prefix + "_nested_regular_a", run_id, occurrences
    )
    regular_second = _new_occurrence(
        component, root, prefix + "_nested_regular_b", run_id, occurrences
    )
    _add_regular_joint(
        component,
        root,
        regular_first,
        regular_second,
        prefix + "_nested_regular_BallJointMotion",
        "BallJointMotion",
        run_id,
        joints,
    )
    as_built_first = _new_occurrence(
        component, root, prefix + "_nested_asBuilt_a", run_id, occurrences
    )
    as_built_second = _new_occurrence(
        component, root, prefix + "_nested_asBuilt_b", run_id, occurrences
    )
    _add_as_built_joint(
        component,
        root,
        as_built_first,
        as_built_second,
        prefix + "_nested_asBuilt_RevoluteJointMotion",
        "RevoluteJointMotion",
        run_id,
        joints,
    )
    scope_copy = _existing_occurrence(
        root, component, root, run_id, occurrences
    )

    document_pin = {"name": document.name, "creationId": document.creationId}
    component_reference = _component_ref(component, root)
    occurrence_reference = _occurrence_ref(scope, root)
    occurrence_copy_reference = _occurrence_ref(scope_copy, root)
    cases: list[dict[str, object]] = [
        {
            "id": "root-both",
            "data": {
                "scope": "root",
                "collection": "both",
                "include": ["motionValues", "limits"],
                "limit": 100,
            },
        },
        {
            "id": "root-name-limit",
            "data": {
                "scope": "root",
                "collection": "both",
                "name": prefix + "_regular_RevoluteJointMotion",
                "limit": 1,
            },
        },
        {
            "id": "component-both",
            "data": {
                "scope": {"component": component_reference},
                "collection": "both",
                "include": ["motionValues", "limits", "health"],
                "limit": 100,
            },
        },
        {
            "id": "occurrence-regular",
            "data": {
                "scope": {"occurrence": occurrence_reference},
                "collection": "regular",
                "include": ["motionValues", "limits", "health"],
                "limit": 100,
            },
        },
        {
            "id": "occurrence-asBuilt",
            "data": {
                "scope": {"occurrence": occurrence_copy_reference},
                "collection": "asBuilt",
                "include": ["motionValues", "limits"],
                "limit": 100,
            },
        },
    ]
    for case in cases:
        case_id = cast(str, case["id"])
        case["operation"] = "joint.list"
        case["requestId"] = prefix + "_" + case_id
        case["document"] = document_pin

    if (
        document.isValid is not True
        or document.creationId != expected_creation_id
        or document.isSaved is not False
        or design.parentDocument != document
    ):
        raise RuntimeError("Pinned scratch identity changed during setup")
    return {
        "schemaVersion": 1,
        "runId": run_id,
        "document": document_pin,
        "scopeComponent": component_reference,
        "scopeOccurrence": occurrence_reference,
        "scopeOccurrenceCopy": occurrence_copy_reference,
        "occurrences": occurrences,
        "joints": joints,
        "cases": cases,
    }


def setup_joint_list_fixture(
    document: adsk.core.Document,
    expected_name: str,
    expected_creation_id: str,
    run_id: str,
    confirmed: bool,
) -> dict[str, object]:
    """Populate an unsaved scratch named FMCAD_JOINT_LIST_<run_id>."""
    occurrences: list[dict[str, object]] = []
    joints: list[dict[str, object]] = []
    try:
        return _create_joint_list_fixture(
            document,
            expected_name,
            expected_creation_id,
            run_id,
            confirmed,
            occurrences,
            joints,
        )
    except Exception:
        if occurrences or joints:
            partial_manifest: dict[str, object] = {
                "runId": run_id,
                "document": {
                    "name": document.name,
                    "creationId": document.creationId,
                },
                "joints": joints,
                "occurrences": occurrences,
            }
            try:
                cleanup_joint_list_fixture(document, partial_manifest, True)
            except Exception as cleanup_error:
                raise RuntimeError(
                    "Fixture setup failed and guarded cleanup was incomplete"
                ) from cleanup_error
        raise


def _resolve_component(
    design: adsk.fusion.Design, reference: dict[str, object]
) -> adsk.fusion.Component:
    if reference == {"kind": "component", "name": "root"}:
        return design.rootComponent
    token = cast(str, reference.get("token", ""))
    name = cast(str, reference.get("name", ""))
    matches = [
        cast(adsk.fusion.Component, entity)
        for entity in design.findEntityByToken(token)
        if getattr(entity, "objectType", None) == "adsk::fusion::Component"
        and getattr(entity, "entityToken", None) == token
        and getattr(entity, "name", None) == name
    ]
    if len(matches) != 1:
        raise RuntimeError("Exact fixture component reference did not resolve")
    return matches[0]


def _resolve_occurrence(
    design: adsk.fusion.Design, reference: dict[str, object]
) -> adsk.fusion.Occurrence:
    token = cast(str, reference.get("token", ""))
    name = cast(str, reference.get("name", ""))
    path = cast(str, reference.get("path", ""))
    component_reference = cast(dict[str, object], reference.get("component"))
    root = design.rootComponent
    component = _resolve_component(design, component_reference)
    matches = [
        root.allOccurrences.item(index)
        for index in range(root.allOccurrences.count)
        if root.allOccurrences.item(index).entityToken == token
        and root.allOccurrences.item(index).name == name
        and root.allOccurrences.item(index).fullPathName == path
        and root.allOccurrences.item(index).component == component
    ]
    if len(matches) != 1:
        raise RuntimeError("Exact fixture occurrence reference did not resolve")
    return matches[0]


def _direct_rows(
    design: adsk.fusion.Design, data: dict[str, object]
) -> tuple[dict[str, object], list[dict[str, object]]]:
    root = design.rootComponent
    scope = cast(dict[str, object] | str, data.get("scope", "root"))
    if scope == "root":
        owner: adsk.fusion.Component | adsk.fusion.Occurrence = root
        scope_reference: dict[str, object] = {
            "kind": "component",
            "name": "root",
        }
        context = None
    elif isinstance(scope, dict) and "component" in scope:
        scope_reference = cast(dict[str, object], scope["component"])
        owner = _resolve_component(design, scope_reference)
        context = None
    elif isinstance(scope, dict) and "occurrence" in scope:
        scope_reference = cast(dict[str, object], scope["occurrence"])
        owner = _resolve_occurrence(design, scope_reference)
        context = owner
    else:
        raise ValueError("Qualification query has an invalid scope")

    collection = cast(str, data.get("collection", "both"))
    collection_names = (
        ("regular", "asBuilt")
        if collection == "both"
        else (collection,)
    )
    name_filter = data.get("name")
    limit = cast(int, data.get("limit", 1000))
    result: list[dict[str, object]] = []
    for collection_name in collection_names:
        if collection_name == "regular":
            items = owner.joints
        elif collection_name == "asBuilt":
            items = owner.asBuiltJoints
        else:
            raise ValueError("Qualification query has an invalid collection")
        for index in range(items.count):
            joint = items.item(index)
            if name_filter is not None and joint.name != name_filter:
                continue
            if len(result) >= limit:
                break
            native = joint.nativeObject or joint
            native_owner = native.parentComponent
            owner_reference = _component_ref(native_owner, root)
            native_reference = {
                "token": native.entityToken,
                "kind": "joint",
                "name": native.name,
                "component": owner_reference,
            }
            row_reference = (
                {**native_reference, "occurrence": scope_reference}
                if context is not None
                else native_reference
            )
            row: dict[str, object] = {
                "ref": row_reference,
                "nativeRef": native_reference,
                "collection": collection_name,
                "name": joint.name,
                "owner": owner_reference,
                "occurrenceOne": _occurrence_ref(joint.occurrenceOne, root),
                "occurrenceTwo": _occurrence_ref(joint.occurrenceTwo, root),
                "isSuppressed": joint.isSuppressed,
                "context": scope_reference if context is not None else None,
            }
            include = cast(list[str], data.get("include", []))
            if "motionValues" in include:
                row["motionValues"] = _motion_values(native)
            if "limits" in include:
                row["limits"] = _motion_limits(native)
            if "health" in include:
                row["health"] = _health(native)
            result.append(row)
    return scope_reference, result


def _motion_values(
    joint: adsk.fusion.Joint | adsk.fusion.AsBuiltJoint,
) -> dict[str, object]:
    motion = joint.jointMotion
    motion_type = motion.objectType.split("::")[-1]
    if motion_type == "RigidJointMotion":
        return {"status": "available", "value": {"motionType": motion_type, "units": {}}}
    axes: dict[str, tuple[tuple[str, str, str], ...]] = {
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
    selected_axes = axes.get(motion_type)
    if selected_axes is None:
        return {"status": "unsupported", "motionType": motion_type}
    value: dict[str, object] = {"motionType": motion_type}
    units: dict[str, str] = {}
    for axis, property_name, unit in selected_axes:
        current = getattr(motion, property_name, None)
        if current is not None:
            value[property_name] = current
            units[axis] = unit
    value["units"] = units
    if selected_axes and not units:
        return {"status": "unsupported", "motionType": motion_type}
    return {"status": "available", "value": value}


def _motion_limits(
    joint: adsk.fusion.Joint | adsk.fusion.AsBuiltJoint,
) -> dict[str, object]:
    motion = joint.jointMotion
    motion_type = motion.objectType.split("::")[-1]
    selected_limits = _limits_for_motion(motion, motion_type)
    if motion_type == "RigidJointMotion":
        return {"status": "available", "value": {"motionType": motion_type}}
    if not selected_limits:
        return {"status": "unsupported", "motionType": motion_type}
    value: dict[str, object] = {"motionType": motion_type}
    axes: dict[str, tuple[str, str]] = {
        "RevoluteJointMotion": ("rotation", "rad"),
        "SliderJointMotion": ("slide", "cm"),
        "CylindricalJointMotion": ("rotation", "rad"),
        "PinSlotJointMotion": ("rotation", "rad"),
        "PlanarJointMotion": ("rotation", "rad"),
        "BallJointMotion": ("roll", "rad"),
    }
    first_axis = axes.get(motion_type)
    if first_axis is not None:
        value[first_axis[0]] = _limit_record(selected_limits[0][0], first_axis[1])
    if motion_type in ("CylindricalJointMotion", "PinSlotJointMotion"):
        value["slide"] = _limit_record(selected_limits[1][0], "cm")
    elif motion_type == "PlanarJointMotion":
        value["primarySlide"] = _limit_record(selected_limits[1][0], "cm")
        value["secondarySlide"] = _limit_record(selected_limits[2][0], "cm")
    elif motion_type == "BallJointMotion":
        value["pitch"] = _limit_record(selected_limits[1][0], "rad")
        value["yaw"] = _limit_record(selected_limits[2][0], "rad")
    return {"status": "available", "value": value}


def _limit_record(
    limits: adsk.fusion.JointLimits, units: str
) -> dict[str, object]:
    return {
        "minimumValue": limits.minimumValue,
        "maximumValue": limits.maximumValue,
        "restValue": limits.restValue,
        "isMinimumValueEnabled": limits.isMinimumValueEnabled,
        "isMaximumValueEnabled": limits.isMaximumValueEnabled,
        "isRestValueEnabled": limits.isRestValueEnabled,
        "units": units,
    }


def _health(
    joint: adsk.fusion.Joint | adsk.fusion.AsBuiltJoint,
) -> dict[str, object]:
    if joint.objectType == "adsk::fusion::AsBuiltJoint":
        return {"status": "unsupported"}
    regular = cast(adsk.fusion.Joint, joint)
    return {
        "status": "available",
        "value": {
            "healthState": cast(int, regular.healthState),
            "errorOrWarningMessage": regular.errorOrWarningMessage,
        },
    }


def readback_joint_list_case(
    document: adsk.core.Document,
    manifest: dict[str, object],
    case_id: str,
    result: dict[str, object],
) -> dict[str, object]:
    """Compare a broker result with direct SDK collection/property reads."""
    run_id = cast(str, manifest["runId"])
    document_pin = cast(dict[str, object], manifest["document"])
    design = _check_document(
        document,
        cast(str, document_pin["name"]),
        cast(str, document_pin["creationId"]),
        run_id,
        True,
    )
    cases = cast(list[dict[str, object]], manifest["cases"])
    selected = [case for case in cases if case.get("id") == case_id]
    if len(selected) != 1:
        raise ValueError("Unknown joint-list qualification case")
    data = cast(dict[str, object], selected[0]["data"])
    scope_reference, expected_rows = _direct_rows(design, data)
    if (
        result.get("schemaVersion") != 1
        or result.get("document") != document_pin
        or result.get("scope") != scope_reference
        or result.get("complete") is not True
        or result.get("truncated") is not False
        or result.get("errors") != []
        or result.get("rows") != expected_rows
    ):
        raise AssertionError(
            "joint.list result differs from the independent Fusion SDK readback"
        )
    if (
        _check_document(
            document,
            cast(str, document_pin["name"]),
            cast(str, document_pin["creationId"]),
            run_id,
            True,
        )
        != design
    ):
        raise RuntimeError("Pinned scratch identity changed during readback")
    return {
        "passed": True,
        "oracle": "direct Fusion SDK collection and property readback",
        "case": case_id,
        "acceptedResultRows": len(expected_rows),
        "document": document_pin,
    }


def _resolve_owned_joint(
    design: adsk.fusion.Design, record: dict[str, object], run_id: str
) -> adsk.fusion.Joint | adsk.fusion.AsBuiltJoint | None:
    token = cast(str, record["token"])
    entities = design.findEntityByToken(token)
    if not entities:
        return None
    if len(entities) != 1 or getattr(entities[0], "entityToken", None) != token:
        raise RuntimeError("Owned fixture joint token did not resolve exactly")
    matches = [
        entity
        for entity in entities
        if getattr(entity, "name", None) == record["name"]
        and getattr(entity, "objectType", None)
        in ("adsk::fusion::Joint", "adsk::fusion::AsBuiltJoint")
    ]
    if len(matches) != 1:
        raise RuntimeError("Owned fixture joint did not resolve uniquely")
    if getattr(matches[0], "objectType", None) == "adsk::fusion::Joint":
        entity = cast(adsk.fusion.Joint, matches[0])
    else:
        entity = cast(adsk.fusion.AsBuiltJoint, matches[0])
    if not _is_owned(entity, run_id):
        raise RuntimeError("Refusing to delete a joint without the fixture marker")
    owner = _component_ref(entity.parentComponent, design.rootComponent)
    if owner != record["owner"]:
        raise RuntimeError("Owned fixture joint changed component owner")
    return entity


def _resolve_owned_occurrence(
    design: adsk.fusion.Design,
    record: dict[str, object],
    run_id: str,
) -> adsk.fusion.Occurrence | None:
    root = design.rootComponent
    reference = cast(dict[str, object], record["ref"])
    token = cast(str, reference["token"])
    entities = design.findEntityByToken(token)
    if not entities:
        return None
    if len(entities) != 1 or getattr(entities[0], "entityToken", None) != token:
        raise RuntimeError("Owned fixture occurrence token did not resolve exactly")
    parent = _resolve_component(
        design, cast(dict[str, object], record["parent"])
    )
    name = cast(str, reference["name"])
    path = cast(str, reference["path"])
    matches = [
        parent.occurrences.item(index)
        for index in range(parent.occurrences.count)
        if parent.occurrences.item(index).entityToken == token
        and parent.occurrences.item(index).name == name
        and parent.occurrences.item(index).fullPathName == path
        and _component_ref(parent.occurrences.item(index).component, root)
        == reference["component"]
    ]
    if len(matches) != 1 or not _is_owned(matches[0], run_id):
        raise RuntimeError("Owned fixture occurrence did not resolve uniquely")
    return matches[0]


def cleanup_joint_list_fixture(
    document: adsk.core.Document,
    manifest: dict[str, object],
    confirmed: bool,
) -> dict[str, object]:
    """Delete only marked entities from the manifest's exact scratch document."""
    document_pin = cast(dict[str, object], manifest["document"])
    run_id = cast(str, manifest["runId"])
    design = _check_document(
        document,
        cast(str, document_pin["name"]),
        cast(str, document_pin["creationId"]),
        run_id,
        confirmed,
    )
    joints = cast(list[dict[str, object]], manifest["joints"])
    occurrences = cast(list[dict[str, object]], manifest["occurrences"])
    owned_joints = [
        entity
        for item in joints
        if (
            entity := _resolve_owned_joint(design, item, run_id)
        )
        is not None
    ]
    owned_occurrences = [
        entity
        for item in sorted(
            occurrences,
            key=lambda item: len(
                cast(
                    str,
                    cast(dict[str, object], item["ref"])["path"],
                )
            ),
            reverse=True,
        )
        if (
            entity := _resolve_owned_occurrence(design, item, run_id)
        )
        is not None
    ]
    for joint in owned_joints:
        if not joint.deleteMe():
            raise RuntimeError("Fusion did not delete an owned fixture joint")
    for occurrence in owned_occurrences:
        if not occurrence.deleteMe():
            raise RuntimeError("Fusion did not delete an owned fixture occurrence")
    root = design.rootComponent
    if (
        root.occurrences.count != 0
        or root.allOccurrences.count != 0
        or root.joints.count != 0
        or root.asBuiltJoints.count != 0
    ):
        raise RuntimeError("Owned fixture entities remain after cleanup")
    for index in range(design.allComponents.count):
        if _is_owned(design.allComponents.item(index), run_id):
            raise RuntimeError("An owned fixture component remains after cleanup")
    if (
        _check_document(
            document,
            cast(str, document_pin["name"]),
            cast(str, document_pin["creationId"]),
            run_id,
            confirmed,
        )
        != design
    ):
        raise RuntimeError("Pinned scratch identity changed during cleanup")
    return {
        "passed": True,
        "removedJoints": len(owned_joints),
        "removedOccurrences": len(owned_occurrences),
        "absence": "verified in root occurrences, joints, and design components",
        "document": document_pin,
    }
