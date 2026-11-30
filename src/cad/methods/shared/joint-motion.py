from typing import cast as _cad_joint_motion_cast
import math
import adsk.fusion


def _cad_joint_motion_type_name(entity: object) -> str:
    object_type = getattr(entity, "objectType", None)
    if not isinstance(object_type, str):
        return ""
    return object_type.split("::")[-1]


def _cad_joint_motion_read_target(
    ctx: "_CadJointMotionReadContext", joint_ref: object
) -> "_CadJointMotionReadJoint":
    joint = ctx.resolve(joint_ref)
    if _cad_joint_motion_type_name(joint) not in ("Joint", "AsBuiltJoint"):
        raise ValueError("joint must resolve to a Joint or AsBuiltJoint token reference")
    return _cad_joint_motion_cast("_CadJointMotionReadJoint", joint)


def _cad_joint_motion_read_rotation(
    ctx: "_CadJointMotionReadContext",
    joint_ref: object,
    expected_motion_type: str,
) -> float:
    joint = _cad_joint_motion_read_target(ctx, joint_ref)
    motion = _cad_joint_motion_cast(
        "_CadJointMotionRotationRead", joint.jointMotion
    )
    if _cad_joint_motion_type_name(motion) != expected_motion_type:
        raise RuntimeError("Joint motion changed after observation")
    if not hasattr(motion, "rotationValue"):
        raise ValueError("Joint motion does not support rotation")
    return motion.rotationValue


def _cad_joint_motion_read_slide(
    ctx: "_CadJointMotionReadContext",
    joint_ref: object,
    expected_motion_type: str,
) -> float:
    joint = _cad_joint_motion_read_target(ctx, joint_ref)
    motion = _cad_joint_motion_cast("_CadJointMotionSlideRead", joint.jointMotion)
    if _cad_joint_motion_type_name(motion) != expected_motion_type:
        raise RuntimeError("Joint motion changed after observation")
    if not hasattr(motion, "slideValue"):
        raise ValueError("Joint motion does not support slide")
    return motion.slideValue


def _cad_joint_motion_limit_record(
    limits: "_CadJointMotionLimitRead", units: str
) -> dict[str, float | bool | str]:
    return {
        "minimumValue": limits.minimumValue,
        "maximumValue": limits.maximumValue,
        "restValue": limits.restValue,
        "isMinimumValueEnabled": limits.isMinimumValueEnabled,
        "isMaximumValueEnabled": limits.isMaximumValueEnabled,
        "isRestValueEnabled": limits.isRestValueEnabled,
        "units": units,
    }


def _cad_joint_motion_inspect_rotation(
    ctx: "_CadJointMotionReadContext",
    joint_ref: object,
    expected_motion_type: str,
) -> dict[str, object]:
    joint = _cad_joint_motion_read_target(ctx, joint_ref)
    motion = _cad_joint_motion_cast(
        "_CadJointMotionRotationInspect", joint.jointMotion
    )
    if _cad_joint_motion_type_name(motion) != expected_motion_type:
        raise RuntimeError("Joint motion changed after observation")
    if not hasattr(motion, "rotationValue") or not hasattr(motion, "rotationLimits"):
        raise ValueError("Joint motion does not expose rotation value and limits")
    return {
        "rotationValue": motion.rotationValue,
        "limits": {
            "rotation": _cad_joint_motion_limit_record(
                motion.rotationLimits, "rad"
            )
        },
    }


def _cad_joint_motion_inspect_slide(
    ctx: "_CadJointMotionReadContext",
    joint_ref: object,
    expected_motion_type: str,
) -> dict[str, object]:
    joint = _cad_joint_motion_read_target(ctx, joint_ref)
    motion = _cad_joint_motion_cast(
        "_CadJointMotionSlideInspect", joint.jointMotion
    )
    if _cad_joint_motion_type_name(motion) != expected_motion_type:
        raise RuntimeError("Joint motion changed after observation")
    if not hasattr(motion, "slideValue") or not hasattr(motion, "slideLimits"):
        raise ValueError("Joint motion does not expose slide value and limits")
    return {
        "slideValue": motion.slideValue,
        "limits": {
            "slide": _cad_joint_motion_limit_record(motion.slideLimits, "cm")
        },
    }


def _cad_joint_motion_collection_contains(
    collection: "_CadJointMotionItemCollection", expected: object
) -> bool:
    for index in range(collection.count):
        if collection.item(index) == expected:
            return True
    return False


def _cad_joint_motion_mutable_target(
    ctx: "_CadJointMotionDriveContext", joint_ref: object
) -> "_CadJointMotionMutableJoint":
    joint = _cad_joint_motion_read_target(ctx, joint_ref)
    mutable_joint = _cad_joint_motion_cast(
        "_CadJointMotionMutableJoint", joint
    )
    if mutable_joint.assemblyContext is not None:
        raise ValueError("Mutations require a native joint, not an occurrence proxy")
    native = _cad_joint_motion_cast(
        "_CadJointMotionMutableJoint",
        getattr(mutable_joint, "nativeObject", None) or mutable_joint,
    )
    owner = _cad_joint_motion_cast(
        "object | None", getattr(native, "parentComponent", None)
    )
    if owner is None or not _cad_joint_motion_collection_contains(
        ctx.design.allComponents, owner
    ):
        raise ValueError("Joint must belong to a native component in this design")
    for index in range(ctx.root.allOccurrences.count):
        occurrence = _cad_joint_motion_cast(
            "_CadJointMotionOccurrence",
            ctx.root.allOccurrences.item(index),
        )
        if occurrence.component == owner and occurrence.isReferencedComponent:
            raise ValueError("External referenced joints are unsupported")
    return mutable_joint


def _cad_joint_motion_drive_motion(
    ctx: "_CadJointMotionDriveContext",
    joint_ref: object,
    expected_motion_type: str,
) -> object:
    joint = _cad_joint_motion_mutable_target(ctx, joint_ref)
    motion = joint.jointMotion
    if _cad_joint_motion_type_name(motion) != expected_motion_type:
        raise RuntimeError("Joint motion changed after observation")
    return motion


def _cad_joint_motion_drive_rotation_value(
    ctx: "_CadJointMotionRotationDriveContext",
    motion: object,
    expression: object,
) -> float:
    rotation = _cad_joint_motion_cast(
        "_CadJointMotionRotationDrive", motion
    )
    if not hasattr(rotation, "rotationValue") or not hasattr(
        rotation, "rotationLimits"
    ):
        raise ValueError("Joint motion does not support rotation")
    value = ctx.angle(expression)
    if not math.isfinite(value):
        raise ValueError("rotation must be finite")
    limits = rotation.rotationLimits
    if (
        limits.isMinimumValueEnabled
        and value < limits.minimumValue
    ) or (
        limits.isMaximumValueEnabled
        and value > limits.maximumValue
    ):
        raise ValueError("rotation is outside joint limits")
    return value


def _cad_joint_motion_drive_slide_value(
    ctx: "_CadJointMotionSlideDriveContext",
    motion: object,
    expression: object,
) -> float:
    slide = _cad_joint_motion_cast("_CadJointMotionSlideDrive", motion)
    if not hasattr(slide, "slideValue") or not hasattr(slide, "slideLimits"):
        raise ValueError("Joint motion does not support slide")
    value = ctx.length(expression)
    if not math.isfinite(value):
        raise ValueError("slide must be finite")
    limits = slide.slideLimits
    if (
        limits.isMinimumValueEnabled
        and value < limits.minimumValue
    ) or (
        limits.isMaximumValueEnabled
        and value > limits.maximumValue
    ):
        raise ValueError("slide is outside joint limits")
    return value


def _cad_joint_motion_capture_ready(
    ctx: "_CadJointMotionDriveContext",
) -> bool:
    parametric = (
        ctx.design.designType
        == adsk.fusion.DesignTypes.ParametricDesignType
    )
    if parametric:
        if ctx.design.timeline.markerPosition != ctx.design.timeline.count:
            raise ValueError("Move timeline marker to the end before assembly changes")
        if ctx.design.snapshots.hasPendingSnapshot:
            raise ValueError(
                "Resolve existing pending positions before this operation; "
                "they will not be captured implicitly"
            )
    return parametric


def _cad_joint_motion_capture(
    ctx: "_CadJointMotionDriveContext", parametric: bool
) -> object:
    if parametric and ctx.design.snapshots.hasPendingSnapshot:
        snapshot = ctx.design.snapshots.add()
        if snapshot is None or snapshot is False:
            raise RuntimeError(
                "Capture assembly position failed; inspect the document for partial changes"
            )
        return ctx.ref(snapshot)
    return None


def _cad_joint_motion_drive_transaction(
    ctx: "_CadJointMotionDriveContext",
    motion: object,
    evaluated: dict[str, float],
) -> dict[str, object]:
    parametric = _cad_joint_motion_capture_ready(ctx)
    for property_name, value in evaluated.items():
        setattr(motion, property_name, value)
    before_capture = {
        property_name: _cad_joint_motion_cast(
            "float", getattr(motion, property_name)
        )
        for property_name in evaluated
    }
    snapshot = _cad_joint_motion_capture(ctx, parametric)
    actual = {
        property_name: _cad_joint_motion_cast(
            "float", getattr(motion, property_name)
        )
        for property_name in evaluated
    }
    return {
        **actual,
        "coordinateReadback": {
            "evaluated": dict(evaluated),
            "beforeCapture": before_capture,
        },
        "snapshot": snapshot,
    }


def _cad_joint_motion_drive_rotation(
    ctx: "_CadJointMotionRotationDriveContext",
    joint_ref: object,
    expression: object,
    expected_motion_type: str,
) -> dict[str, object]:
    motion = _cad_joint_motion_drive_motion(
        ctx, joint_ref, expected_motion_type
    )
    value = _cad_joint_motion_drive_rotation_value(ctx, motion, expression)
    return _cad_joint_motion_drive_transaction(
        ctx, motion, {"rotationValue": value}
    )


def _cad_joint_motion_drive_slide(
    ctx: "_CadJointMotionSlideDriveContext",
    joint_ref: object,
    expression: object,
    expected_motion_type: str,
) -> dict[str, object]:
    motion = _cad_joint_motion_drive_motion(
        ctx, joint_ref, expected_motion_type
    )
    value = _cad_joint_motion_drive_slide_value(ctx, motion, expression)
    return _cad_joint_motion_drive_transaction(
        ctx, motion, {"slideValue": value}
    )


def _cad_joint_motion_drive_cylindrical(
    ctx: "_CadJointMotionCombinedDriveContext",
    joint_ref: object,
    rotation_expression: object,
    slide_expression: object,
    expected_motion_type: str,
) -> dict[str, object]:
    motion = _cad_joint_motion_drive_motion(
        ctx, joint_ref, expected_motion_type
    )
    rotation_value = _cad_joint_motion_drive_rotation_value(
        ctx, motion, rotation_expression
    )
    slide_value = _cad_joint_motion_drive_slide_value(
        ctx, motion, slide_expression
    )
    return _cad_joint_motion_drive_transaction(
        ctx,
        motion,
        {
            "rotationValue": rotation_value,
            "slideValue": slide_value,
        },
    )
