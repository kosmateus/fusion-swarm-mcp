"""Inline semantic snapshot v2 for explicit body bindings."""


def _snapshot_capture_document(
    document: "adsk.core.Document",
) -> "JsonRecord":
    data_file = document.dataFile if document.isSaved else None
    return {
        "creationId": document.creationId,
        "fileId": data_file.id if data_file else None,
        "version": data_file.versionNumber if data_file else None,
    }


def _snapshot_capture_occurrence(
    ctx: "CadContext", path: object
) -> "adsk.fusion.Occurrence":
    if not isinstance(path, list):
        raise ValueError("An explicit nonempty root-qualified instance path is required")
    path_values = _cad_cast("list[object]", path)
    if (
        not path_values
        or len(path_values) > 64
        or not all(isinstance(part, str) and part.strip() for part in path_values)
    ):
        raise ValueError("An explicit nonempty root-qualified instance path is required")
    path_segments = _cad_cast("list[str]", path_values)
    occurrences = ctx.root.allOccurrences
    matches: list["adsk.fusion.Occurrence"] = []
    for index in range(occurrences.count):
        occurrence = occurrences.item(index)
        if occurrence.fullPathName.split("+") == path_segments:
            matches.append(occurrence)
    if len(matches) != 1:
        raise ValueError("Occurrence path must resolve uniquely")
    return matches[0]


def _snapshot_capture_pair_root(
    ctx: "CadContext", binding: "JsonObject"
) -> "tuple[adsk.fusion.BRepBody, adsk.fusion.BRepBody, adsk.fusion.Occurrence | None]":
    body = ctx.resolve(binding["ref"], "body")
    native = _cad_cast(
        "adsk.fusion.BRepBody", getattr(body, "nativeObject", None) or body
    )
    if native.parentComponent != ctx.root:
        raise ValueError("A non-root body requires an explicit instance")
    return native, native, None


def _snapshot_capture_pair_instance(
    ctx: "CadContext", binding: "JsonObject"
) -> "tuple[adsk.fusion.BRepBody, adsk.fusion.BRepBody, adsk.fusion.Occurrence | None]":
    body = ctx.resolve(binding["ref"], "body")
    native = _cad_cast(
        "adsk.fusion.BRepBody", getattr(body, "nativeObject", None) or body
    )
    occurrence = _snapshot_capture_occurrence(
        ctx, _cad_cast("list[str]", binding["instance"])
    )
    if native.parentComponent != occurrence.component:
        raise ValueError("Body source and occurrence component disagree")
    supplied_context = _cad_cast(
        "adsk.fusion.Occurrence | None",
        getattr(body, "assemblyContext", None),
    )
    if (
        supplied_context is not None
        and supplied_context.fullPathName != occurrence.fullPathName
    ):
        raise ValueError("Body proxy context disagrees with explicit instance")
    proxy = native.createForAssemblyContext(occurrence)
    return native, proxy, occurrence


def _snapshot_capture_xyz(
    point: "adsk.core.Point3D | adsk.core.Vector3D",
) -> "list[float]":
    return [float(point.x), float(point.y), float(point.z)]


def _snapshot_capture_attributes(
    body: "adsk.fusion.BRepBody",
) -> "list[dict[str, str]]":
    attributes = body.attributes
    rows: list[dict[str, str]] = []
    for index in range(attributes.count):
        attribute = attributes.item(index)
        rows.append(
            {
                "group": attribute.groupName,
                "name": attribute.name,
                "value": attribute.value,
            }
        )
    return sorted(rows, key=lambda row: (row["group"], row["name"]))


def _snapshot_capture_v2(
    ctx: "CadContext",
    data: "JsonObject",
    pair_resolvers: "list[Callable[[CadContext, JsonObject], tuple[adsk.fusion.BRepBody, adsk.fusion.BRepBody, adsk.fusion.Occurrence | None]]]",
) -> "JsonRecord":
    ctx.assert_identity()
    scope_value = data.get("scope")
    if not isinstance(scope_value, dict):
        raise ValueError("Scope must be an object")
    scope = scope_value
    document = _snapshot_capture_document(ctx.design.parentDocument)
    if (
        scope.get("kind") != "explicit-bindings"
        or scope.get("document") != document
    ):
        raise ValueError(
            "Scope must pin the actual saved document and explicit-bindings coverage"
        )
    bindings_value = data.get("bindings")
    if (
        not isinstance(bindings_value, list)
        or len(bindings_value) > 256
        or len(bindings_value) != len(pair_resolvers)
        or any(not isinstance(binding, dict) for binding in bindings_value)
    ):
        raise ValueError("Explicit semantic bindings must be an array of objects")
    bindings = _cad_cast("list[JsonObject]", bindings_value)
    entities: list[JsonRecord] = []
    for index, binding in enumerate(bindings):
        pair_resolver = pair_resolvers[index]
        native, proxy, occurrence = pair_resolver(ctx, binding)
        box = native.boundingBox
        component = native.parentComponent
        entities.append(
            {
                "role": binding["role"],
                "instance": binding["instance"],
                "source": {
                    "id": binding["sourceId"],
                    "document": _snapshot_capture_document(
                        component.parentDesign.parentDocument
                    ),
                },
                "observedTokens": {
                    "body": native.entityToken,
                    "occurrence": occurrence.entityToken if occurrence else None,
                },
                "geometry": {
                    "volumeCm3": native.volume,
                    "areaCm2": native.area,
                    "boundsCm": [
                        _snapshot_capture_xyz(box.minPoint),
                        _snapshot_capture_xyz(box.maxPoint),
                    ],
                },
                "pose": (
                    list(occurrence.transform2.asArray())
                    if occurrence
                    else [
                        1,
                        0,
                        0,
                        0,
                        0,
                        1,
                        0,
                        0,
                        0,
                        0,
                        1,
                        0,
                        0,
                        0,
                        0,
                        1,
                    ]
                ),
                "attributes": _snapshot_capture_attributes(native),
                "topology": {
                    "faces": native.faces.count,
                    "edges": native.edges.count,
                    "vertices": native.vertices.count,
                    "shells": native.shells.count,
                },
                "visibility": {
                    "nativeLightBulb": native.isLightBulbOn,
                    "proxyVisible": proxy.isVisible,
                },
            }
        )
    ctx.assert_identity()
    return {
        "schemaVersion": 2,
        "status": "partial",
        "coverage": "partial",
        "precision": "observational",
        "scope": scope,
        "entities": entities,
        "exactBRepEquivalence": False,
    }


def _snapshot_capture_v2_empty(
    document: "adsk.core.Document",
    design: "adsk.fusion.Design",
    data: "JsonObject",
) -> "JsonRecord":
    creation_id = document.creationId
    actual_document = _snapshot_capture_document(document)
    scope_value = data.get("scope")
    if not isinstance(scope_value, dict):
        raise ValueError("Scope must be an object")
    scope = scope_value
    if (
        scope.get("kind") != "explicit-bindings"
        or scope.get("document") != actual_document
        or data.get("bindings") != []
    ):
        raise ValueError(
            "Scope must pin the actual saved document and explicit-bindings coverage"
        )
    if not document.isValid or design.parentDocument != document:
        raise RuntimeError("Pinned document identity changed during snapshot capture")
    if (
        document.creationId != creation_id
        or _snapshot_capture_document(document) != actual_document
        or design.parentDocument != document
    ):
        raise RuntimeError("Pinned document identity changed during snapshot capture")
    return {
        "schemaVersion": 2,
        "status": "partial",
        "coverage": "partial",
        "precision": "observational",
        "scope": scope,
        "entities": [],
        "exactBRepEquivalence": False,
    }


def _snapshot_capture_normalize_reference(
    reference: "JsonValue",
) -> "JsonValue":
    if not isinstance(reference, dict):
        return reference
    normalized: JsonObject = dict(reference)
    path = normalized.get("path")
    if isinstance(path, list):
        path_values = _cad_cast("list[object]", path)
        if (
            not path_values
            or len(path_values) > 64
            or not all(
                isinstance(part, str) and part.strip() for part in path_values
            )
        ):
            raise ValueError("Reference path must be a nonempty segment array")
        normalized["path"] = "+".join(_cad_cast("list[str]", path_values))
    elif path is not None and not isinstance(path, str):
        raise ValueError("Reference path must be a segment array or full path")
    for key in ("component", "occurrence"):
        if key in normalized:
            normalized[key] = _snapshot_capture_normalize_reference(
                normalized[key]
            )
    return normalized
