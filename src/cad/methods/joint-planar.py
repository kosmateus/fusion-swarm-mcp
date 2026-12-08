import json
import math


def _joint_planar_reference(
    reference: object, field: str, expected_kind: str
) -> str:
    if not isinstance(reference, dict):
        raise ValueError(field + " must be an exact token reference object")
    reference = _cad_document_cast("dict[str, object]", reference)
    if set(reference) - {"token", "kind"}:
        raise ValueError(field + " has unsupported reference fields")
    token = reference.get("token")
    if not isinstance(token, str) or not token.strip():
        raise ValueError(field + ".token must be a nonempty string")
    kind = reference.get("kind")
    if kind != expected_kind:
        raise ValueError(field + ".kind does not match the prepared resolver")
    return token


def _joint_planar_resolve(
    design: "_cad_document_fusion.Design",
    reference: object,
    field: str,
    expected_kind: str,
) -> "_JointPlanarEntity":
    token = _joint_planar_reference(reference, field, expected_kind)
    matches = design.findEntityByToken(token)
    if len(matches) != 1:
        raise ValueError(
            "%s: expected one exact token match, found %d" % (field, len(matches))
        )
    entity = _cad_document_cast("_JointPlanarEntity", matches[0])
    if not entity.isValid:
        raise ValueError(field + " is invalid; re-inspect the pinned design")
    return entity


def _joint_planar_assert_current(
    design: "_cad_document_fusion.Design",
    reference: object,
    field: str,
    expected_kind: str,
    expected: object,
) -> None:
    current = _joint_planar_resolve(design, reference, field, expected_kind)
    if current != expected:
        raise RuntimeError(field + " changed after preflight")


def _joint_planar_owner_component(
    entity: "_JointPlanarEntity",
) -> "_cad_document_fusion.Component":
    native = entity.nativeObject or entity
    return _cad_document_cast("_JointPlanarComponentEntity", native).component


def _joint_planar_owner_body(
    entity: "_JointPlanarEntity",
) -> "_cad_document_fusion.Component":
    native = entity.nativeObject or entity
    body = _cad_document_cast("_JointPlanarBodyEntity", native).body
    return body.parentComponent


def _joint_planar_reference_scope(
    entity: "_JointPlanarEntity",
    root: "_cad_document_fusion.Component",
    occurrence_one: "_cad_document_fusion.Occurrence",
    occurrence_two: "_cad_document_fusion.Occurrence",
    field: str,
    owner_resolver: "Callable[[_JointPlanarEntity], _cad_document_fusion.Component]",
) -> str:
    context = entity.assemblyContext
    if context is None:
        if owner_resolver(entity) != root:
            raise ValueError(field + " must be native to the root component")
        return "root"
    if context != occurrence_one and context != occurrence_two:
        raise ValueError(field + " proxy must belong to one joint endpoint")
    if entity.nativeObject is None:
        raise ValueError(field + " proxy has no native entity")
    if owner_resolver(entity) != context.component:
        raise ValueError(field + " proxy owner does not match its endpoint")
    return "occurrence"


def _joint_planar_occurrence(
    entity: "_JointPlanarEntity", root: "_cad_document_fusion.Component", field: str
) -> "_cad_document_fusion.Occurrence":
    if _cad_joint_motion_type_name(entity) != "Occurrence":
        raise ValueError(field + " must resolve to an Occurrence")
    occurrence = _cad_document_cast("_cad_document_fusion.Occurrence", entity)
    if entity.assemblyContext is not None:
        raise ValueError(field + " must be a direct-root native occurrence")
    if occurrence.isReferencedComponent:
        raise ValueError(field + " external referenced occurrences are unsupported")
    if not any(
        root.occurrences.item(index) == occurrence
        for index in range(root.occurrences.count)
    ):
        raise ValueError(field + " must be a direct child of the root component")
    if not occurrence.isValid:
        raise ValueError(field + " is invalid; re-inspect the pinned design")
    return occurrence


def _joint_planar_point(
    entity: "_JointPlanarEntity",
    root: "_cad_document_fusion.Component",
    occurrence_one: "_cad_document_fusion.Occurrence",
    occurrence_two: "_cad_document_fusion.Occurrence",
    reference: object,
    expected_type: str,
    expected_kind: str,
    owner_resolver: "Callable[[_JointPlanarEntity], _cad_document_fusion.Component]",
) -> "_JointPlanarEntity":
    if _cad_joint_motion_type_name(entity) != expected_type:
        raise ValueError("point must resolve to " + expected_type)
    if not isinstance(reference, dict):
        raise ValueError("point must be an exact token reference object")
    reference = _cad_document_cast("dict[str, object]", reference)
    reference_kind = reference.get("kind")
    if reference_kind != expected_kind:
        raise ValueError("point reference kind does not match its resolved entity")
    _joint_planar_reference_scope(
        entity, root, occurrence_one, occurrence_two, "point", owner_resolver
    )
    return entity


def _joint_planar_point_construction(
    entity: "_JointPlanarEntity",
    root: "_cad_document_fusion.Component",
    occurrence_one: "_cad_document_fusion.Occurrence",
    occurrence_two: "_cad_document_fusion.Occurrence",
    reference: object,
) -> "_JointPlanarEntity":
    return _joint_planar_point(
        entity,
        root,
        occurrence_one,
        occurrence_two,
        reference,
        "ConstructionPoint",
        "point",
        _joint_planar_owner_component,
    )


def _joint_planar_point_vertex(
    entity: "_JointPlanarEntity",
    root: "_cad_document_fusion.Component",
    occurrence_one: "_cad_document_fusion.Occurrence",
    occurrence_two: "_cad_document_fusion.Occurrence",
    reference: object,
) -> "_JointPlanarEntity":
    return _joint_planar_point(
        entity,
        root,
        occurrence_one,
        occurrence_two,
        reference,
        "BRepVertex",
        "vertex",
        _joint_planar_owner_body,
    )


def _joint_planar_unit_vector(
    vector: "_cad_document_fusion.core.Vector3D", field: str
) -> tuple[float, float, float]:
    values = (float(vector.x), float(vector.y), float(vector.z))
    if not all(math.isfinite(value) for value in values):
        raise ValueError(field + " direction must be finite")
    length = math.sqrt(sum(value * value for value in values))
    if not math.isfinite(length) or length <= 0:
        raise ValueError(field + " direction must be nonzero")
    return (
        values[0] / length,
        values[1] / length,
        values[2] / length,
    )


def _joint_planar_direction_infinite(
    geometry: object, field: str
) -> "_cad_document_fusion.core.Vector3D":
    line = _cad_document_cast(
        "_cad_document_fusion.core.InfiniteLine3D", geometry
    )
    if _cad_joint_motion_type_name(line) != "InfiniteLine3D":
        raise ValueError(field + " geometry must be an infinite line")
    vector = line.direction
    _joint_planar_unit_vector(vector, field)
    return vector


def _joint_planar_direction_segment(
    geometry: object, field: str
) -> "_cad_document_fusion.core.Vector3D":
    line = _cad_document_cast("_cad_document_fusion.core.Line3D", geometry)
    if _cad_joint_motion_type_name(line) != "Line3D":
        raise ValueError(field + " geometry must be a line segment")
    vector = line.startPoint.vectorTo(line.endPoint)
    _joint_planar_unit_vector(vector, field)
    return vector


def _joint_planar_axis(
    entity: "_JointPlanarEntity",
    root: "_cad_document_fusion.Component",
    occurrence_one: "_cad_document_fusion.Occurrence",
    occurrence_two: "_cad_document_fusion.Occurrence",
    reference: object,
    field: str,
    expected_type: str,
    expected_kind: str,
    direction_resolver: "Callable[[object, str], _cad_document_fusion.core.Vector3D]",
    orientation: str,
    owner_resolver: "Callable[[_JointPlanarEntity], _cad_document_fusion.Component]",
) -> tuple["_JointPlanarEntity", "_cad_document_fusion.core.Vector3D", str]:
    if _cad_joint_motion_type_name(entity) != expected_type:
        raise ValueError(field + " must resolve to " + expected_type)
    if not isinstance(reference, dict):
        raise ValueError(field + " must be an exact token reference object")
    reference = _cad_document_cast("dict[str, object]", reference)
    if reference.get("kind") != expected_kind:
        raise ValueError(field + " reference kind does not match its resolved entity")
    scope = _joint_planar_reference_scope(
        entity, root, occurrence_one, occurrence_two, field, owner_resolver
    )
    if scope != "root":
        raise ValueError(field + " must be native to the root component")
    geometry = _cad_document_cast("_JointPlanarAxisEntity", entity).geometry
    vector = direction_resolver(geometry, field)
    return entity, vector, orientation


def _joint_planar_axis_construction(
    entity: "_JointPlanarEntity",
    root: "_cad_document_fusion.Component",
    occurrence_one: "_cad_document_fusion.Occurrence",
    occurrence_two: "_cad_document_fusion.Occurrence",
    reference: object,
    field: str,
) -> tuple["_JointPlanarEntity", "_cad_document_fusion.core.Vector3D", str]:
    return _joint_planar_axis(
        entity,
        root,
        occurrence_one,
        occurrence_two,
        reference,
        field,
        "ConstructionAxis",
        "axis",
        _joint_planar_direction_infinite,
        "entity",
        _joint_planar_owner_component,
    )


def _joint_planar_axis_edge(
    entity: "_JointPlanarEntity",
    root: "_cad_document_fusion.Component",
    occurrence_one: "_cad_document_fusion.Occurrence",
    occurrence_two: "_cad_document_fusion.Occurrence",
    reference: object,
    field: str,
) -> tuple["_JointPlanarEntity", "_cad_document_fusion.core.Vector3D", str]:
    return _joint_planar_axis(
        entity,
        root,
        occurrence_one,
        occurrence_two,
        reference,
        field,
        "BRepEdge",
        "edge",
        _joint_planar_direction_segment,
        "sdk",
        _joint_planar_owner_body,
    )


def _joint_planar_history(design: "_cad_document_fusion.Design") -> None:
    if design.timeline.markerPosition != design.timeline.count:
        raise ValueError("Move the timeline marker to the end before creating a joint")
    if design.snapshots.hasPendingSnapshot:
        raise ValueError(
            "Resolve pending assembly positions before creating a joint"
        )


def _joint_planar_pose(
    occurrence: "_cad_document_fusion.Occurrence", field: str
) -> tuple[float, ...]:
    values = occurrence.transform2.asArray()
    if len(values) != 16 or not all(math.isfinite(value) for value in values):
        raise ValueError(field + " transform is invalid")
    return tuple(values)


def _joint_planar_duplicate_name(root: "_cad_document_fusion.Component", name: str) -> None:
    if _cad_document_cast(
        "_cad_document_fusion.Joint | None", root.joints.itemByName(name)
    ) is not None:
        raise ValueError("A root joint already uses this name")
    if _cad_document_cast(
        "_cad_document_fusion.AsBuiltJoint | None", root.asBuiltJoints.itemByName(name)
    ) is not None:
        raise ValueError("A root as-built joint already uses this name")


def _joint_planar_readback(
    joint: "_cad_document_fusion.AsBuiltJoint",
    expected_name: str,
    occurrence_one: "_cad_document_fusion.Occurrence",
    occurrence_two: "_cad_document_fusion.Occurrence",
    normal_vector: "_cad_document_fusion.core.Vector3D",
    primary_vector: "_cad_document_fusion.core.Vector3D",
    normal_orientation: str,
    primary_orientation: str,
    before_one: tuple[float, ...],
    before_two: tuple[float, ...],
) -> dict[str, object]:
    if not joint.isValid or _cad_joint_motion_type_name(joint) != "AsBuiltJoint":
        raise RuntimeError("created reference is not a valid AsBuiltJoint")
    if joint.name != expected_name:
        raise RuntimeError("created joint name does not match the requested name")
    if joint.occurrenceOne != occurrence_one or joint.occurrenceTwo != occurrence_two:
        raise RuntimeError("created joint endpoints do not match the requested occurrences")
    motion = _cad_document_cast(
        "_cad_document_fusion.PlanarJointMotion", joint.jointMotion
    )
    if _cad_joint_motion_type_name(motion) != "PlanarJointMotion":
        raise RuntimeError("created joint readback is not PlanarJointMotion")
    normal = motion.normalDirectionVector
    primary = motion.primarySlideDirectionVector
    secondary = motion.secondarySlideDirectionVector
    normal_unit = _joint_planar_unit_vector(normal, "normal")
    primary_unit = _joint_planar_unit_vector(primary, "primary")
    secondary_unit = _joint_planar_unit_vector(secondary, "secondary")
    if not normal.isPerpendicularTo(primary):
        raise RuntimeError("planar normal and primary readback are not perpendicular")
    if not normal.isPerpendicularTo(secondary) or not primary.isPerpendicularTo(
        secondary
    ):
        raise RuntimeError("planar secondary readback is not perpendicular")
    for actual, expected, orientation, field in (
        (normal_unit, _joint_planar_unit_vector(normal_vector, "normal"), normal_orientation, "normal"),
        (primary_unit, _joint_planar_unit_vector(primary_vector, "primary"), primary_orientation, "primary"),
    ):
        dot = sum(actual[index] * expected[index] for index in range(3))
        if abs(dot) < 0.999999 or (orientation == "entity" and dot < 0.999999):
            raise RuntimeError(field + " direction readback does not match its input axis")
    after_one = _joint_planar_pose(joint.occurrenceOne, "occurrenceOne")
    after_two = _joint_planar_pose(joint.occurrenceTwo, "occurrenceTwo")
    if any(abs(actual - before) > 1e-9 for actual, before in zip(after_one, before_one)):
        raise RuntimeError("occurrenceOne pose changed while creating the as-built joint")
    if any(abs(actual - before) > 1e-9 for actual, before in zip(after_two, before_two)):
        raise RuntimeError("occurrenceTwo pose changed while creating the as-built joint")
    values = (
        motion.rotationValue,
        motion.primarySlideValue,
        motion.secondarySlideValue,
    )
    if not all(math.isfinite(value) for value in values):
        raise RuntimeError("planar joint motion readback must be finite")
    paths = (joint.occurrenceOne.fullPathName, joint.occurrenceTwo.fullPathName)
    if not all(paths):
        raise RuntimeError("created joint occurrence paths are unavailable")
    return {
        "joint": {
            "token": joint.entityToken,
            "kind": "asBuiltJoint",
            "name": joint.name,
        },
        "type": "planar",
        "axes": {
            "normal": {"vector": list(normal_unit), "orientation": normal_orientation},
            "primary": {"vector": list(primary_unit), "orientation": primary_orientation},
            "secondary": {"vector": list(secondary_unit), "orientation": "sdk-derived"},
        },
        "occurrencePaths": list(paths),
        "motion": {
            "rotationRad": values[0],
            "primarySlideMm": values[1] * 10,
            "secondarySlideMm": values[2] * 10,
        },
        "created": True,
        "atomic": False,
    }


def _joint_planar_create(
    document: "_cad_document_fusion.core.Document",
    design: "_cad_document_fusion.Design",
    data: object,
    expected_name: str,
    expected_creation_id: str,
    point_kind: str,
    normal_axis_kind: str,
    primary_slide_axis_kind: str,
    point_resolver: "Callable[[_JointPlanarEntity, _cad_document_fusion.Component, _cad_document_fusion.Occurrence, _cad_document_fusion.Occurrence, object], _JointPlanarEntity]",
    normal_axis_resolver: "Callable[[_JointPlanarEntity, _cad_document_fusion.Component, _cad_document_fusion.Occurrence, _cad_document_fusion.Occurrence, object, str], tuple[_JointPlanarEntity, _cad_document_fusion.core.Vector3D, str]]",
    primary_axis_resolver: "Callable[[_JointPlanarEntity, _cad_document_fusion.Component, _cad_document_fusion.Occurrence, _cad_document_fusion.Occurrence, object, str], tuple[_JointPlanarEntity, _cad_document_fusion.core.Vector3D, str]]",
) -> dict[str, object]:
    if not isinstance(data, dict):
        raise ValueError("Operation data must be an object")
    data = _cad_document_cast("dict[str, object]", data)
    required = {
        "name",
        "occurrenceOne",
        "occurrenceTwo",
        "point",
        "normalAxis",
        "primarySlideAxis",
    }
    if set(data) != required:
        raise ValueError("joint.planar requires exactly name and five token references")
    name = data["name"]
    if not isinstance(name, str) or not name.strip() or "\0" in name:
        raise ValueError("name must be a nonempty string")
    if (
        not document.isValid
        or document.name != expected_name
        or document.creationId != expected_creation_id
        or design.parentDocument != document
    ):
        raise RuntimeError("Pinned document identity changed before joint creation")
    root = design.rootComponent
    if not root.isValid or _cad_joint_motion_type_name(root) != "Component":
        raise ValueError("Pinned design root component is invalid")
    _joint_planar_history(design)
    occurrence_one_ref = data["occurrenceOne"]
    occurrence_two_ref = data["occurrenceTwo"]
    point_ref = data["point"]
    normal_ref = data["normalAxis"]
    primary_ref = data["primarySlideAxis"]
    occurrence_one = _joint_planar_occurrence(
        _joint_planar_resolve(
            design, occurrence_one_ref, "occurrenceOne", "occurrence"
        ),
        root,
        "occurrenceOne",
    )
    occurrence_two = _joint_planar_occurrence(
        _joint_planar_resolve(
            design, occurrence_two_ref, "occurrenceTwo", "occurrence"
        ),
        root,
        "occurrenceTwo",
    )
    if occurrence_one == occurrence_two:
        raise ValueError("occurrenceOne and occurrenceTwo must be distinct")
    point = point_resolver(
        _joint_planar_resolve(design, point_ref, "point", point_kind),
        root,
        occurrence_one,
        occurrence_two,
        point_ref,
    )
    normal_axis, normal_vector, normal_orientation = normal_axis_resolver(
        _joint_planar_resolve(
            design, normal_ref, "normalAxis", normal_axis_kind
        ),
        root,
        occurrence_one,
        occurrence_two,
        normal_ref,
        "normalAxis",
    )
    primary_axis, primary_vector, primary_orientation = primary_axis_resolver(
        _joint_planar_resolve(
            design,
            primary_ref,
            "primarySlideAxis",
            primary_slide_axis_kind,
        ),
        root,
        occurrence_one,
        occurrence_two,
        primary_ref,
        "primarySlideAxis",
    )
    if not normal_vector.isPerpendicularTo(primary_vector):
        raise ValueError("normalAxis and primarySlideAxis must be perpendicular")
    _joint_planar_duplicate_name(root, name)
    before_one = _joint_planar_pose(occurrence_one, "occurrenceOne")
    before_two = _joint_planar_pose(occurrence_two, "occurrenceTwo")
    for reference, field, expected_kind, entity in (
        (occurrence_one_ref, "occurrenceOne", "occurrence", occurrence_one),
        (occurrence_two_ref, "occurrenceTwo", "occurrence", occurrence_two),
        (point_ref, "point", point_kind, point),
        (normal_ref, "normalAxis", normal_axis_kind, normal_axis),
        (primary_ref, "primarySlideAxis", primary_slide_axis_kind, primary_axis),
    ):
        _joint_planar_assert_current(
            design, reference, field, expected_kind, entity
        )
    if (
        not document.isValid
        or document.name != expected_name
        or document.creationId != expected_creation_id
        or design.parentDocument != document
    ):
        raise RuntimeError("Pinned document identity changed after preflight")
    _joint_planar_history(design)
    _joint_planar_duplicate_name(root, name)
    geometry = _cad_document_fusion.JointGeometry.createByPoint(
        _cad_document_cast("_cad_document_fusion.core.Base", point)
    )
    joints = root.asBuiltJoints
    joint_input = _cad_document_cast(
        "_cad_document_fusion.AsBuiltJointInput | None",
        joints.createInput(occurrence_one, occurrence_two, geometry),
    )
    if joint_input is None:
        raise RuntimeError("AsBuiltJoints.createInput failed before add")
    if not joint_input.setAsPlanarJointMotion(
        _cad_document_fusion.JointDirections.CustomJointDirection,
        _cad_document_cast("_cad_document_fusion.core.Base", normal_axis),
        _cad_document_cast("_cad_document_fusion.core.Base", primary_axis),
    ):
        raise RuntimeError("setAsPlanarJointMotion failed before add")
    try:
        joint = _cad_document_cast(
            "_cad_document_fusion.AsBuiltJoint | None", joints.add(joint_input)
        )
    except Exception as error:
        raise RuntimeError(
            "AsBuiltJoints.add outcome is uncertain; inspect the pinned document before retrying: "
            + str(error)
        ) from error
    if joint is None:
        raise RuntimeError("AsBuiltJoints.add returned no joint")
    stage = "name"
    try:
        joint.name = name
        stage = "readback"
        result = _joint_planar_readback(
            joint,
            name,
            occurrence_one,
            occurrence_two,
            normal_vector,
            primary_vector,
            normal_orientation,
            primary_orientation,
            before_one,
            before_two,
        )
        return result
    except Exception as error:
        return {
            "status": "partial",
            "created": True,
            "atomic": False,
            "joint": {
                "token": joint.entityToken,
                "kind": "asBuiltJoint",
            },
            "partialFailure": {
                "stage": stage,
                "error": str(error),
                "cleanupErrors": [],
                "restoreErrors": [],
            },
        }
