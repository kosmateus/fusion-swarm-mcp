"""Single-entity inspection handler from the pinned canonical runtime."""


def _entity_inspect(ctx: "CadContext", data: "JsonObject") -> "JsonRecord":
    _cad_fields(data, ("ref",), ("frame", "schemaVersion"))
    if "schemaVersion" in data and (
        type(data["schemaVersion"]) is not int or data["schemaVersion"] != 1
    ):
        raise ValueError("schemaVersion must be 1")
    ctx.assert_identity()
    if set(data) == {"ref"}:
        return ctx.describe(ctx.resolve(data["ref"]))
    frame = data.get("frame", "context")
    if not isinstance(frame, (str, dict)):
        raise ValueError("frame must be context, component, root, or a frame descriptor")
    if isinstance(frame, dict):
        frame = _entity_json_object(frame, "frame")
    row = _entity_describe(ctx, ctx.resolve(data["ref"]), frame)
    file = ctx.doc.dataFile
    row.update(
        schemaVersion=1,
        success=True,
        status="pass",
        operation="entity.inspect",
        documentIdentity={
            "name": ctx.doc.name,
            "creationId": getattr(ctx.doc, "creationId", None),
            "fileId": getattr(file, "id", None),
            "version": getattr(file, "versionNumber", None),
        },
        units={"length": "cm", "angle": "rad", "area": "cm^2", "volume": "cm^3"},
        affected=[],
        warnings=[],
        method="native-to-root-to-output snapshot",
        limitations=[
            "Re-inspect after topology, pose, or parameter changes; no native selection rule.",
            "Bounding boxes are conservative transformed native AABBs.",
        ],
        provenance={"query": data},
    )
    ctx.assert_identity()
    return row


def _entity_inspect_component_shape(
    ctx: "_CadDocumentContext",
    doc: "adsk.core.Document",
    root: "adsk.fusion.Component",
    reference: object,
) -> "dict[str, object]":
    ctx.assert_identity()
    if reference != {"kind": "component", "name": "root"}:
        raise ValueError("Reference does not resolve to the root component")
    component = root
    object_type = component.objectType
    if object_type != "adsk::fusion::Component":
        raise ValueError("Component description shape changed")
    if not hasattr(component, "isValid"):
        raise ValueError("Component description shape changed")
    valid = component.isValid
    if type(valid) is not bool:
        raise ValueError("Component validity shape changed")
    optional_members = (
        "isVisible",
        "isSolid",
        "isSuppressed",
        "errorOrWarningMessage",
        "healthState",
    )
    if any(hasattr(component, key) for key in optional_members):
        raise ValueError("Component description shape changed")
    if not hasattr(component, "boundingBox"):
        raise ValueError("Component description shape changed")
    bounds = component.boundingBox
    bounds_type = bounds.objectType
    if bounds_type != "adsk::core::BoundingBox3D":
        raise ValueError("Component bounding box shape changed")
    geometry_members = ("geometry", "area", "volume", "length")
    if any(hasattr(component, key) for key in geometry_members):
        raise ValueError("Component description shape changed")
    ctx.assert_identity()
    return {
        "version": 1,
        "document": {"name": doc.name, "creationId": doc.creationId},
        "shape": {
            "objectType": object_type,
            "isValid": valid,
            "boundingBoxObjectType": bounds_type,
            "absentOptionalMembers": [*optional_members, *geometry_members],
        },
    }


def _entity_inspect_component(
    ctx: "_CadDocumentContext",
    root: "adsk.fusion.Component",
    reference: object,
) -> "dict[str, object]":
    ctx.assert_identity()
    if reference != {"kind": "component", "name": "root"}:
        raise ValueError("Reference does not resolve to the root component")
    component = root
    result = _cad_entity_component_box_snapshot(
        component, {"kind": "component", "name": "root"}
    )
    ctx.assert_identity()
    return result


def _entity_inspect_body(
    ctx: "_CadRootBodyContext", body: "adsk.fusion.BRepBody"
) -> "dict[str, object]":
    ctx.assert_identity()
    result = _cad_entity_native_body_snapshot(body, ctx.ref(body))
    ctx.assert_identity()
    return result


def _entity_inspect_body_reference(
    root: "adsk.fusion.Component",
    body: "adsk.fusion.BRepBody",
    component: "adsk.fusion.Component",
) -> "dict[str, object]":
    if (
        body.parentComponent != component
        or getattr(body, "assemblyContext", None) is not None
    ):
        raise RuntimeError("Body owner changed during scoped entity resolution")
    component_reference: dict[str, object]
    if component == root:
        component_reference = {"kind": "component", "name": "root"}
    else:
        component_reference = {
            "token": component.entityToken,
            "kind": "component",
            "name": component.name,
        }
    return {
        "token": body.entityToken,
        "kind": "body",
        "name": body.name,
        "component": component_reference,
    }
