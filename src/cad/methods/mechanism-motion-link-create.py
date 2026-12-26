import json as _motion_link_json
import math as _motion_link_math
import re as _motion_link_re
import adsk.core as _motion_link_core
import adsk.fusion as _motion_link_fusion


def _motion_link_unique(candidates: list[object], label: str) -> object:
    unique: list[object] = []
    for candidate in candidates:
        if not any(candidate == existing for existing in unique):
            unique.append(candidate)
    if len(unique) != 1:
        raise ValueError(
            "%s: expected one match, found %d" % (label, len(unique))
        )
    return unique[0]


def _motion_link_component_token(
    design: "_motion_link_fusion.Design", token: str
) -> "_motion_link_fusion.Component":
    if not token:
        raise ValueError("component token must be nonempty")
    candidates: list[object] = []
    for entity in design.findEntityByToken(token):
        if _cad_joint_motion_type_name(entity) == "Component":
            candidates.append(entity)
    return _cad_joint_motion_cast(
        "_motion_link_fusion.Component",
        _motion_link_unique(candidates, "Component token"),
    )


def _motion_link_component_name(
    design: "_motion_link_fusion.Design",
    root: "_motion_link_fusion.Component",
    name: str,
    alias_snapshots: "dict[str, object]",
    resolving: "set[str]",
) -> "_motion_link_fusion.Component":
    if not name:
        raise ValueError("component name must be nonempty")
    if name == "root":
        return root
    marker = "component:" + name
    if marker in resolving:
        raise ValueError("Component alias cycle")
    resolving.add(marker)
    try:
        matches: list[object] = []
        components = design.allComponents
        for index in range(components.count):
            component = components.item(index)
            if component.name == name:
                matches.append(component)

        attribute = root.attributes.itemByName("fmcad.aliases", name)
        alias_value = _cad_joint_motion_cast(
            "str | None", getattr(attribute, "value", None)
        )
        alias_snapshots[name] = alias_value
        if alias_value is not None:
            target = _cad_joint_motion_cast(
                "object", _motion_link_json.loads(alias_value)
            )
            alias_component: object | None
            if isinstance(target, str):
                alias_component = _motion_link_component_name(
                    design, root, target, alias_snapshots, resolving
                )
            elif isinstance(target, dict):
                target_record = _cad_joint_motion_cast(
                    "dict[str, object]", target
                )
                target_kind = target_record.get("kind")
                if target_kind not in (None, "component", "Component"):
                    alias_component = None
                elif isinstance(target_record.get("token"), str) and target_record[
                    "token"
                ]:
                    alias_component = _motion_link_component_token(
                        design,
                        _cad_joint_motion_cast("str", target_record["token"]),
                    )
                elif isinstance(target_record.get("name"), str) and target_record[
                    "name"
                ]:
                    alias_component = _motion_link_component_name(
                        design,
                        root,
                        _cad_joint_motion_cast("str", target_record["name"]),
                        alias_snapshots,
                        resolving,
                    )
                else:
                    raise ValueError("Component alias requires a token or name")
            else:
                raise ValueError("Component alias must contain an exact reference")
            if alias_component is not None:
                matches.append(alias_component)
        return _cad_joint_motion_cast(
            "_motion_link_fusion.Component",
            _motion_link_unique(matches, "Component " + name),
        )
    finally:
        resolving.remove(marker)


def _motion_link_joint_token_candidates(
    design: "_motion_link_fusion.Design", token: str, kind: object
) -> list[object]:
    if not token:
        raise ValueError("joint token must be nonempty")
    if kind not in (None, "joint", "Joint", "AsBuiltJoint"):
        raise ValueError("joint reference kind is invalid")
    candidates: list[object] = []
    for entity in design.findEntityByToken(token):
        entity_kind = _cad_joint_motion_type_name(entity)
        if entity_kind not in ("Joint", "AsBuiltJoint"):
            continue
        if kind in ("Joint", "AsBuiltJoint") and entity_kind != kind:
            continue
        candidates.append(entity)
    return candidates


def _motion_link_joint_token(
    design: "_motion_link_fusion.Design", token: str, kind: object
) -> "_motion_link_fusion.Joint | _motion_link_fusion.AsBuiltJoint":
    return _cad_joint_motion_cast(
        "_motion_link_fusion.Joint | _motion_link_fusion.AsBuiltJoint",
        _motion_link_unique(
            _motion_link_joint_token_candidates(design, token, kind),
            "Joint token",
        ),
    )


def _motion_link_joint_token_in_component(
    design: "_motion_link_fusion.Design",
    token: str,
    kind: object,
    component: "_motion_link_fusion.Component",
) -> "_motion_link_fusion.Joint | _motion_link_fusion.AsBuiltJoint":
    candidates = [
        entity
        for entity in _motion_link_joint_token_candidates(design, token, kind)
        if getattr(entity, "parentComponent", None) == component
    ]
    return _cad_joint_motion_cast(
        "_motion_link_fusion.Joint | _motion_link_fusion.AsBuiltJoint",
        _motion_link_unique(candidates, "Joint token in component"),
    )


def _motion_link_joint_name(
    design: "_motion_link_fusion.Design",
    root: "_motion_link_fusion.Component",
    component: "_motion_link_fusion.Component",
    name: str,
    kind: object,
    alias_snapshots: "dict[str, object]",
    resolving: "set[str]",
) -> "_motion_link_fusion.Joint | _motion_link_fusion.AsBuiltJoint":
    if not name:
        raise ValueError("joint name must be nonempty")
    if kind not in (None, "joint", "Joint", "AsBuiltJoint"):
        raise ValueError("joint reference kind is invalid")
    marker = "joint:" + name
    if marker in resolving:
        raise ValueError("Joint alias cycle")
    resolving.add(marker)
    try:
        matches: list[object] = []
        for collection in (component.joints, component.asBuiltJoints):
            for index in range(collection.count):
                joint = collection.item(index)
                joint_kind = _cad_joint_motion_type_name(joint)
                if joint.name != name or joint_kind not in (
                    "Joint",
                    "AsBuiltJoint",
                ):
                    continue
                if kind in ("Joint", "AsBuiltJoint") and joint_kind != kind:
                    continue
                matches.append(joint)

        attribute = root.attributes.itemByName("fmcad.aliases", name)
        alias_value = _cad_joint_motion_cast(
            "str | None", getattr(attribute, "value", None)
        )
        alias_snapshots[name] = alias_value
        if alias_value is not None:
            target = _cad_joint_motion_cast(
                "object", _motion_link_json.loads(alias_value)
            )
            target_joint: object | None = None
            target_kind: object = None
            target_component = root
            if isinstance(target, str):
                target_joint = _motion_link_joint_name(
                    design,
                    root,
                    root,
                    target,
                    None,
                    alias_snapshots,
                    resolving,
                )
            elif isinstance(target, dict):
                target_record = _cad_joint_motion_cast(
                    "dict[str, object]", target
                )
                target_kind = target_record.get("kind")
                if target_kind not in (None, "joint", "Joint", "AsBuiltJoint"):
                    target_joint = None
                else:
                    component_reference = target_record.get("component")
                    if component_reference is not None:
                        if isinstance(component_reference, str):
                            target_component = _motion_link_component_name(
                                design,
                                root,
                                component_reference,
                                alias_snapshots,
                                resolving,
                            )
                        elif isinstance(component_reference, dict):
                            component_target = _cad_joint_motion_cast(
                                "dict[str, object]", component_reference
                            )
                            component_token = component_target.get("token")
                            component_name = component_target.get("name")
                            component_kind = component_target.get("kind")
                            if component_kind not in (
                                None,
                                "component",
                                "Component",
                            ):
                                raise ValueError(
                                    "Component alias target kind is invalid"
                                )
                            if isinstance(component_token, str) and component_token:
                                target_component = _motion_link_component_token(
                                    design, component_token
                                )
                            elif isinstance(component_name, str) and component_name:
                                target_component = _motion_link_component_name(
                                    design,
                                    root,
                                    component_name,
                                    alias_snapshots,
                                    resolving,
                                )
                            else:
                                raise ValueError(
                                    "Component alias target requires a token or name"
                                )
                        else:
                            raise ValueError(
                                "Joint alias component must be an exact reference"
                            )

                    target_token = target_record.get("token")
                    target_name = target_record.get("name")
                    if isinstance(target_token, str) and target_token:
                        if component_reference is not None:
                            target_joint = _motion_link_joint_token_in_component(
                                design,
                                target_token,
                                target_kind,
                                target_component,
                            )
                        else:
                            target_joint = _motion_link_joint_token(
                                design, target_token, target_kind
                            )
                    elif isinstance(target_name, str) and target_name:
                        target_joint = _motion_link_joint_name(
                            design,
                            root,
                            target_component,
                            target_name,
                            target_kind,
                            alias_snapshots,
                            resolving,
                        )
                    else:
                        raise ValueError("Joint alias requires a token or name")
            else:
                raise ValueError("Joint alias must contain an exact reference")

            target_joint_kind = (
                _cad_joint_motion_type_name(target_joint)
                if target_joint is not None
                else ""
            )
            if (
                target_joint is not None
                and target_joint_kind in ("Joint", "AsBuiltJoint")
                and (kind not in ("Joint", "AsBuiltJoint") or target_joint_kind == kind)
                and getattr(target_joint, "parentComponent", None) == component
            ):
                matches.append(target_joint)
        return _cad_joint_motion_cast(
            "_motion_link_fusion.Joint | _motion_link_fusion.AsBuiltJoint",
            _motion_link_unique(matches, "Joint " + name),
        )
    finally:
        resolving.remove(marker)


def _motion_link_aliases_current(
    root: "_motion_link_fusion.Component", expected: "dict[str, object]"
) -> None:
    for name, value in expected.items():
        current = getattr(
            root.attributes.itemByName("fmcad.aliases", name), "value", None
        )
        if current != value:
            raise RuntimeError("Entity alias changed after its reference snapshot")


def _motion_link_guard(
    doc: "_motion_link_core.Document",
    design: "_motion_link_fusion.Design",
    app: "_motion_link_core.Application",
    expected_name: str,
    expected_creation_id: str,
) -> None:
    if (
        not doc.isValid
        or doc.name != expected_name
        or doc.creationId != expected_creation_id
        or design.parentDocument != doc
        or app.activeDocument != doc
    ):
        raise ValueError("The exact pinned design must be the active valid document")
    ui = app.userInterface
    if ui.activeCommand not in ("", "SelectCommand"):
        raise ValueError("Finish the active Fusion command before creating a MotionLink")
    try:
        animation_manager = design.animationManager
    except AttributeError:
        animation_manager = None
    if (
        animation_manager is not None
        and animation_manager.isAnimationWorkspaceActive
    ):
        raise ValueError("MotionLink creation is unavailable in Animation workspace")


def _motion_link_explicit_units(expression: str) -> None:
    words = [
        match.group(0)
        for match in _motion_link_re.finditer(
            r"[A-Za-z_][A-Za-z_0-9]*",
            _motion_link_re.sub(
                r"(?<![A-Za-z_0-9])(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?",
                "",
                expression,
            ),
        )
    ]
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
            "Explicit units or a dimensional parameter reference are required: "
            + expression
        )


def _motion_link_angle(
    design: "_motion_link_fusion.Design", expression: str, name: str
) -> float:
    if not expression.strip():
        raise ValueError(name + " must be a nonempty angle expression")
    _motion_link_explicit_units(expression)
    manager = design.unitsManager
    if not manager.isValidExpression(expression, "rad"):
        raise ValueError("Invalid or incompatible angle expression: " + expression)
    if manager.isValidExpression(expression, "cm/cm"):
        raise ValueError("Dimensionless expression cannot be used as an angle")
    value = manager.evaluateExpression(expression, "rad")
    if (
        type(value) not in (int, float)
        or not _motion_link_math.isfinite(
            _cad_joint_motion_cast("int | float", value)
        )
    ):
        raise ValueError(name + " must evaluate to a finite angle")
    angle = float(value)
    if angle <= 0:
        raise ValueError(name + " must evaluate to a positive angle")
    return angle


def _motion_link_capture_ready(design: "_motion_link_fusion.Design") -> None:
    if design.designType == _motion_link_fusion.DesignTypes.ParametricDesignType:
        if design.timeline.markerPosition != design.timeline.count:
            raise ValueError(
                "Move the timeline marker to the end before creating a MotionLink"
            )
        if design.snapshots.hasPendingSnapshot:
            raise ValueError(
                "Resolve pending positions before creating a MotionLink"
            )


def _motion_link_require_result(result: object, operation: str) -> object:
    if result is None or result is False:
        raise RuntimeError(
            operation + " failed; inspect the document for partial changes"
        )
    return result


def _motion_link_number(value: object, name: str) -> float:
    if type(value) not in (int, float):
        raise ValueError(name + " must be a finite number")
    number = _cad_joint_motion_cast("int | float", value)
    if not _motion_link_math.isfinite(number):
        raise ValueError(name + " must be a finite number")
    return float(number)


def _motion_link_reference(
    entity: "_motion_link_core.Base", root: "_motion_link_fusion.Component"
) -> "dict[str, object]":
    entity_kind = _cad_joint_motion_type_name(entity)
    kind = (
        "joint"
        if entity_kind in ("Joint", "AsBuiltJoint")
        else "motionLink"
        if entity_kind == "MotionLink"
        else entity_kind
    )
    result: dict[str, object] = {
        "token": _cad_joint_motion_cast(
            "str | None", getattr(entity, "entityToken", None)
        ),
        "kind": kind,
        "name": _cad_joint_motion_cast(
            "str | None", getattr(entity, "name", None)
        ),
    }
    owner = _cad_joint_motion_cast(
        "object | None", getattr(entity, "parentComponent", None)
    )
    if owner is not None:
        result["component"] = (
            {"kind": "component", "name": "root"}
            if owner == root
            else {
                "token": _cad_joint_motion_cast(
                    "str | None", getattr(owner, "entityToken", None)
                ),
                "kind": "component",
                "name": _cad_joint_motion_cast(
                    "str | None", getattr(owner, "name", None)
                ),
            }
        )
    return result


def _motion_link_validate_joint(
    design: "_motion_link_fusion.Design",
    root: "_motion_link_fusion.Component",
    joint: "_motion_link_fusion.Joint | _motion_link_fusion.AsBuiltJoint",
    label: str,
) -> "tuple[_motion_link_fusion.Joint | _motion_link_fusion.AsBuiltJoint, _motion_link_fusion.Component]":
    joint_kind = _cad_joint_motion_type_name(joint)
    if joint_kind not in ("Joint", "AsBuiltJoint"):
        raise ValueError(label + " must resolve to a Joint or AsBuiltJoint")
    if not joint.isValid or getattr(joint, "isSuppressed", False):
        raise ValueError(label + " must resolve to an unsuppressed native joint")
    if getattr(joint, "assemblyContext", None) is not None:
        raise ValueError("Occurrence proxy joints are unsupported")
    owner_value = getattr(joint, "parentComponent", None)
    if owner_value is None:
        raise ValueError(label + " has no native component owner")
    owner = _cad_joint_motion_cast("_motion_link_fusion.Component", owner_value)
    belongs_to_design = False
    for index in range(design.allComponents.count):
        if design.allComponents.item(index) == owner:
            belongs_to_design = True
            break
    if not belongs_to_design:
        raise ValueError("Joints must belong to the pinned design")
    for index in range(root.allOccurrences.count):
        occurrence = root.allOccurrences.item(index)
        if occurrence.component == owner and occurrence.isReferencedComponent:
            raise ValueError("Externally referenced joints are unsupported")
    if _cad_joint_motion_type_name(joint.jointMotion) != "RevoluteJointMotion":
        raise ValueError("MotionLink creation currently requires revolute joints")
    return joint, owner


def _motion_link_create(
    doc: "_motion_link_core.Document",
    design: "_motion_link_fusion.Design",
    root: "_motion_link_fusion.Component",
    app: "_motion_link_core.Application",
    joint_one_value: "_motion_link_fusion.Joint | _motion_link_fusion.AsBuiltJoint",
    joint_two_value: "_motion_link_fusion.Joint | _motion_link_fusion.AsBuiltJoint",
    value_one_expression: str,
    value_two_expression: str,
    is_reversed: bool,
    expected_name: str,
    expected_creation_id: str,
) -> "dict[str, object]":
    _motion_link_guard(doc, design, app, expected_name, expected_creation_id)
    joint_one, owner_one = _motion_link_validate_joint(
        design, root, joint_one_value, "jointOne"
    )
    joint_two, owner_two = _motion_link_validate_joint(
        design, root, joint_two_value, "jointTwo"
    )
    if joint_one == joint_two:
        raise ValueError("MotionLink requires two distinct joints")
    if owner_one != owner_two:
        raise ValueError("MotionLink joints must belong to the same native component")

    value_one = _motion_link_angle(design, value_one_expression, "valueOne")
    value_two = _motion_link_angle(design, value_two_expression, "valueTwo")
    _motion_link_capture_ready(design)
    try:
        links_value = owner_one.motionLinks
    except AttributeError:
        links_value = None
    try:
        motion_type = _cad_joint_motion_cast(
            "_motion_link_fusion.JointMotionTypes",
            _motion_link_fusion.JointMotionTypes.RevoluteJointRotateMotionType,
        )
    except AttributeError:
        motion_type = None
    if links_value is None or motion_type is None:
        return {
            "schemaVersion": 1,
            "operation": "mechanism.motion-link.create",
            "status": "blocked",
            "success": False,
            "nativeMotionLink": False,
            "qualified": False,
            "reason": "The pinned Fusion runtime does not expose the documented MotionLinks creation API.",
            "documentIdentity": {
                "creationId": doc.creationId,
                "name": doc.name,
            },
            "limitations": [
                "No link was created; API availability is not native solver evidence."
            ],
        }

    links = links_value
    link_input = _cad_joint_motion_cast(
        "_motion_link_fusion.MotionLinkInput",
        _motion_link_require_result(
            links.createInput(joint_one, joint_two), "MotionLinks.createInput"
        ),
    )
    if not link_input.isValid:
        raise ValueError("MotionLinks.createInput returned an invalid input")
    link_input.motionOne = motion_type
    link_input.valueOne = _cad_joint_motion_cast(
        "_motion_link_core.ValueInput",
        _motion_link_require_result(
            _motion_link_core.ValueInput.createByString(value_one_expression),
            "MotionLink valueOne",
        ),
    )
    link_input.motionTwo = motion_type
    link_input.valueTwo = _cad_joint_motion_cast(
        "_motion_link_core.ValueInput",
        _motion_link_require_result(
            _motion_link_core.ValueInput.createByString(value_two_expression),
            "MotionLink valueTwo",
        ),
    )
    link_input.isReversed = is_reversed
    link = _cad_joint_motion_cast(
        "_motion_link_fusion.MotionLink",
        _motion_link_require_result(links.add(link_input), "MotionLinks.add"),
    )
    link_reference = _motion_link_reference(link, root)

    try:
        read_value_one = link.valueOne
        read_value_two = link.valueTwo
        actual_one = _motion_link_number(read_value_one.value, "MotionLink.valueOne")
        actual_two = _motion_link_number(read_value_two.value, "MotionLink.valueTwo")
        healthy = (
            link.healthState
            == _cad_joint_motion_cast(
                "_motion_link_fusion.FeatureHealthStates",
                _motion_link_fusion.FeatureHealthStates.HealthyFeatureHealthState,
            )
        )
        exact = (
            link.isValid
            and not link.isSuppressed
            and link.jointOne == joint_one
            and link.jointTwo == joint_two
            and link.motionOne == motion_type
            and link.motionTwo == motion_type
            and link.isReversed is is_reversed
            and abs(actual_one - value_one) <= 1e-10
            and abs(actual_two - value_two) <= 1e-10
            and healthy
        )
        try:
            error_message = link.errorOrWarningMessage
        except AttributeError:
            error_message = None
        readback: dict[str, object] = {
            "status": "pass" if exact else "fail",
            "joints": {
                "jointOne": _motion_link_reference(link.jointOne, root),
                "jointTwo": _motion_link_reference(link.jointTwo, root),
            },
            "motions": {
                "jointOne": int(_cad_joint_motion_cast("int", link.motionOne)),
                "jointTwo": int(_cad_joint_motion_cast("int", link.motionTwo)),
            },
            "values": {
                "jointOne": {
                    "value": actual_one,
                    "expression": getattr(read_value_one, "expression", None),
                    "units": "rad",
                },
                "jointTwo": {
                    "value": actual_two,
                    "expression": getattr(read_value_two, "expression", None),
                    "units": "rad",
                },
            },
            "isReversed": link.isReversed,
            "isSuppressed": link.isSuppressed,
            "healthState": int(_cad_joint_motion_cast("int", link.healthState)),
            "errorOrWarningMessage": error_message,
        }
    except Exception as error:
        return {
            "schemaVersion": 1,
            "operation": "mechanism.motion-link.create",
            "status": "unknown",
            "success": False,
            "nativeMotionLink": True,
            "motionLink": link_reference,
            "qualified": False,
            "createdLinkRetained": True,
            "readback": {
                "status": "unknown",
                "errors": [type(error).__name__ + ": " + str(error)],
            },
            "documentIdentity": {
                "creationId": doc.creationId,
                "name": doc.name,
            },
            "limitations": [
                "MotionLink was created but independent readback failed; inspect before continuing."
            ],
        }

    return {
        "schemaVersion": 1,
        "operation": "mechanism.motion-link.create",
        "status": readback["status"],
        "success": readback["status"] == "pass",
        "nativeMotionLink": True,
        "motionLink": link_reference,
        "readback": readback,
        "qualified": False,
        "createdLinkRetained": True,
        "documentIdentity": {
            "creationId": doc.creationId,
            "name": doc.name,
        },
        "limitations": [
            "Native link creation/readback is not a solver, geometry or drive-test qualification."
        ],
    }
