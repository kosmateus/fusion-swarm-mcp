from typing import Protocol


class _CadJointInspectContext(Protocol):
    @property
    def design(self) -> "adsk.fusion.Design": ...

    @property
    def root(self) -> "adsk.fusion.Component": ...

    def resolve(self, reference: object, /) -> object: ...

    def ref(self, entity: "adsk.core.Base", /) -> "JsonRecord": ...

    def assert_identity(self) -> None: ...


class _CadJointInspectTokenContext(Protocol):
    @property
    def design(self) -> "adsk.fusion.Design": ...

    def resolve(self, reference: object, /) -> "CadEntity": ...


class _CadJointInspectBasicResolver(Protocol):
    def __call__(
        self, reference: object, kind: str | None = None, /
    ) -> "CadEntity": ...


class _CadJointInspectQueryResolver(Protocol):
    def __call__(
        self,
        ctx: object,
        reference: "JsonObject",
        kind: str | None = None,
        /
    ) -> "CadEntity": ...


def _joint_inspect_validate(data: dict[str, object]) -> object:
    if "schemaVersion" in data and (
        type(data["schemaVersion"]) is not int or data["schemaVersion"] != 1
    ):
        raise ValueError("GM04 schemaVersion must be 1")
    missing = {"joint"} - data.keys()
    unsupported = data.keys() - {"joint"}
    if missing or unsupported:
        raise ValueError(
            "Missing inputs: %s; unsupported inputs: %s"
            % (sorted(missing), sorted(unsupported))
        )
    return data["joint"]


def _joint_inspect_reference_kind(entity: object) -> str:
    object_type = getattr(entity, "objectType", None)
    if not isinstance(object_type, str):
        return ""
    name = object_type.split("::")[-1]
    return {"Component": "component", "Occurrence": "occurrence"}.get(name, name)


def _joint_inspect_resolve_token(
    ctx: "_CadJointInspectTokenContext",
    reference: object,
) -> "CadEntity":
    if not isinstance(reference, dict):
        raise TypeError("Entity reference must be a token reference object")
    reference_object = _cad_joint_motion_cast("JsonObject", reference)
    token = _cad_joint_motion_cast("str", reference_object["token"])
    reference_kind = _cad_joint_motion_cast(
        "str | None", reference_object.get("kind")
    )
    candidates = ctx.design.findEntityByToken(token)
    if reference_kind:
        candidates = [
            entity
            for entity in candidates
            if _joint_inspect_reference_kind(entity) == reference_kind
        ]
    return _cad_unique(candidates, "Entity token")


def _joint_inspect_resolve_typed_joint_token(
    ctx: "_CadJointInspectTokenContext",
    token: str,
    reference_kind: str,
) -> "CadEntity":
    candidates = ctx.design.findEntityByToken(token)
    return _cad_unique(
        [
            entity
            for entity in candidates
            if _cad_joint_motion_type_name(entity) == reference_kind
        ],
        "Joint token",
    )


def _joint_inspect_document_design(document: object) -> "adsk.fusion.Design":
    products = _cad_joint_motion_cast(
        "_CadProducts", getattr(document, "products")
    )
    design_cast = _cad_joint_motion_cast(
        "Callable[[object], adsk.fusion.Design | None]",
        getattr(adsk.fusion.Design, "cast"),
    )
    design = design_cast(products.itemByProductType("DesignProductType"))
    if design is None:
        document_name = _cad_joint_motion_cast(
            "str", getattr(document, "name")
        )
        raise ValueError(
            "Document has no Fusion Design product: " + document_name
        )
    return design


def _joint_inspect_reference_owner(
    entity: "adsk.core.Base",
) -> "adsk.fusion.Component | None":
    native = _cad_joint_motion_cast(
        "adsk.core.Base", getattr(entity, "nativeObject", None) or entity
    )
    kind = _joint_inspect_reference_kind(native)
    if kind == "component":
        return _cad_joint_motion_cast("adsk.fusion.Component", native)
    if kind == "occurrence":
        return _cad_joint_motion_cast(
            "adsk.fusion.Component | None", getattr(native, "component", None)
        )
    return _cad_joint_motion_cast(
        "adsk.fusion.Component | None",
        getattr(native, "parentComponent", None),
    )


def _joint_inspect_reference(
    ctx: "_CadJointInspectContext", entity: "adsk.core.Base"
) -> "JsonRecord":
    if entity == ctx.root:
        return {"kind": "component", "name": "root"}
    kind = _joint_inspect_reference_kind(entity)
    result: "JsonRecord" = {
        "token": _cad_joint_motion_cast(
            "str | None", getattr(entity, "entityToken", None)
        ),
        "kind": kind,
        "name": _cad_joint_motion_cast("str | None", getattr(entity, "name", None)),
    }
    owner = _joint_inspect_reference_owner(entity)
    if owner is not None and owner != entity:
        result["component"] = ctx.ref(
            _cad_joint_motion_cast("adsk.core.Base", owner)
        )
    occurrence = _cad_joint_motion_cast(
        "adsk.fusion.Occurrence | None",
        getattr(entity, "assemblyContext", None),
    )
    if occurrence is not None and kind != "occurrence":
        result["occurrence"] = ctx.ref(
            _cad_joint_motion_cast("adsk.core.Base", occurrence)
        )
    if kind == "occurrence":
        result["path"] = _cad_joint_motion_cast(
            "adsk.fusion.Occurrence", entity
        ).fullPathName
    return result


def _joint_inspect_resolve_query(
    ctx: object,
    reference: object,
    kind: str | None,
    query_resolvers: dict[str, "_CadJointInspectQueryResolver"],
    basic_resolve: "_CadJointInspectBasicResolver",
) -> "CadEntity":
    if isinstance(reference, str):
        return basic_resolve(reference, kind)
    if not isinstance(reference, dict):
        raise TypeError("Entity reference must be a name or reference object")
    reference_object = _cad_joint_motion_cast("JsonObject", reference)
    if "query" not in reference_object:
        return basic_resolve(reference_object, kind)
    if kind and reference_object.get("kind", kind) != kind:
        raise ValueError("Reference kind conflicts with required kind")
    raw_query = reference_object["query"]
    if not isinstance(raw_query, dict):
        raise ValueError("Reference query must be an object")
    query: "JsonObject" = dict(raw_query)
    reference_kind = reference_object.get("kind")
    if reference_kind is not None and not isinstance(reference_kind, str):
        raise ValueError("Reference kind must be a string")
    required_kind = kind or reference_kind
    if required_kind:
        if query.get("kind", required_kind) != required_kind:
            raise ValueError("Query kind conflicts with required reference kind")
        query["kind"] = required_kind
    if "expect" not in query and not query.get("unique"):
        query["expect"] = 1
    key = json.dumps(query, sort_keys=True, separators=(",", ":"), allow_nan=False)
    resolver = query_resolvers.get(key)
    if resolver is None:
        raise ValueError("Reference query was not admitted by source plan")
    return resolver(ctx, reference_object, kind)


class _CadJointInspectJoint(Protocol):
    @property
    def jointMotion(self) -> object: ...

    @property
    def occurrenceOne(self) -> object | None: ...

    @property
    def occurrenceTwo(self) -> object | None: ...

    @property
    def assemblyContext(self) -> object | None: ...


class _CadJointInspectRotationLimits(Protocol):
    @property
    def rotationLimits(self) -> "_CadJointMotionLimitRead": ...


class _CadJointInspectSlideLimits(Protocol):
    @property
    def slideLimits(self) -> "_CadJointMotionLimitRead": ...


def _joint_inspect_observe_motion_type(
    joint: "_CadJointMotionReadJoint",
) -> str:
    return _cad_joint_motion_type_name(joint.jointMotion)


def _joint_inspect_observe_rotation(
    joint: "_CadJointMotionReadJoint",
    expected_motion_type: str,
) -> dict[str, bool]:
    motion = joint.jointMotion
    if _cad_joint_motion_type_name(motion) != expected_motion_type:
        raise RuntimeError("Joint motion changed after observation")
    return {
        "rotationValue": hasattr(motion, "rotationValue"),
        "rotationLimits": hasattr(motion, "rotationLimits"),
    }


def _joint_inspect_observe_slide(
    joint: "_CadJointMotionReadJoint",
    expected_motion_type: str,
) -> dict[str, bool]:
    motion = joint.jointMotion
    if _cad_joint_motion_type_name(motion) != expected_motion_type:
        raise RuntimeError("Joint motion changed after observation")
    return {
        "slideValue": hasattr(motion, "slideValue"),
        "slideLimits": hasattr(motion, "slideLimits"),
    }


def _joint_inspect_observe_slide_after_rotation(
    joint: "_CadJointMotionReadJoint",
    expected_motion_type: str,
    has_rotation_value: bool,
    has_rotation_limits: bool,
) -> dict[str, bool]:
    motion = joint.jointMotion
    if _cad_joint_motion_type_name(motion) != expected_motion_type:
        raise RuntimeError("Joint motion changed after observation")
    if (
        hasattr(motion, "rotationValue") != has_rotation_value
        or hasattr(motion, "rotationLimits") != has_rotation_limits
    ):
        raise RuntimeError("Joint motion capabilities changed after observation")
    return {
        "slideValue": hasattr(motion, "slideValue"),
        "slideLimits": hasattr(motion, "slideLimits"),
    }


def _joint_inspect_describe(
    ctx: "_CadJointInspectContext", entity: object
) -> dict[str, object]:
    entity_base = _cad_joint_motion_cast("adsk.core.Base", entity)
    result = _cad_joint_motion_cast(
        "dict[str, object]", ctx.ref(entity_base)
    )
    result["objectType"] = _cad_joint_motion_cast(
        "str", getattr(entity, "objectType")
    )
    for key in (
        "isValid",
        "isVisible",
        "isSolid",
        "isSuppressed",
        "errorOrWarningMessage",
    ):
        if hasattr(entity, key):
            result[key] = getattr(entity, key)
    if hasattr(entity, "healthState"):
        state = _cad_joint_motion_cast(int, getattr(entity, "healthState"))
        states = adsk.fusion.FeatureHealthStates
        result["healthState"] = {
            "value": int(state),
            "name": next(
                (
                    name
                    for name in (
                        "HealthyFeatureHealthState",
                        "WarningFeatureHealthState",
                        "ErrorFeatureHealthState",
                        "SuppressedFeatureHealthState",
                    )
                    if hasattr(states, name)
                    and _cad_joint_motion_cast(int, getattr(states, name))
                    == state
                ),
                "unknown",
            ),
        }
    return result


def _joint_inspect_base(
    ctx: "_CadJointInspectContext",
    joint_ref: object,
    expected_motion_type: str,
) -> tuple["_CadJointInspectJoint", object, dict[str, object]]:
    joint = _cad_joint_motion_read_target(ctx, joint_ref)
    return _joint_inspect_base_resolved(ctx, joint, expected_motion_type)


def _joint_inspect_base_resolved(
    ctx: "_CadJointInspectContext",
    joint: object,
    expected_motion_type: str,
) -> tuple["_CadJointInspectJoint", object, dict[str, object]]:
    joint = _cad_joint_motion_cast("_CadJointInspectJoint", joint)
    motion = joint.jointMotion
    description = _joint_inspect_describe(ctx, joint)
    motion_type = _cad_joint_motion_type_name(motion)
    if motion_type != expected_motion_type:
        raise RuntimeError("Joint motion changed after observation")

    occurrences: list[object | None] = []
    for occurrence in (joint.occurrenceOne, joint.occurrenceTwo):
        occurrences.append(
            ctx.ref(_cad_joint_motion_cast("adsk.core.Base", occurrence))
            if occurrence is not None
            else None
        )

    result: dict[str, object] = {
        "joint": description,
        "motionType": motion_type,
        "occurrences": occurrences,
        "limits": {},
    }
    return joint, motion, result


def _joint_inspect_rotation_capabilities(
    motion: object, has_value: bool, has_limits: bool
) -> None:
    if (
        hasattr(motion, "rotationValue") != has_value
        or hasattr(motion, "rotationLimits") != has_limits
    ):
        raise RuntimeError("Joint motion capabilities changed after observation")


def _joint_inspect_slide_capabilities(
    motion: object, has_value: bool, has_limits: bool
) -> None:
    if (
        hasattr(motion, "slideValue") != has_value
        or hasattr(motion, "slideLimits") != has_limits
    ):
        raise RuntimeError("Joint motion capabilities changed after observation")
