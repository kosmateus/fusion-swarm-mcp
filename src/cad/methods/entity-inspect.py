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
