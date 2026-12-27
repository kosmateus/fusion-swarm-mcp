from typing import cast


def _visibility_restore_fields(
    data: "object",
) -> "tuple[dict[str, object], list[tuple[object, bool]]]":
    if not isinstance(data, dict):
        raise ValueError("Visibility restore inputs must be an object")
    supplied = cast("dict[str, object]", data)
    if set(supplied) != {"state"}:
        raise ValueError("visibility.restore accepts only state")
    state_value = supplied["state"]
    if not isinstance(state_value, dict):
        raise ValueError("Visibility state must be an object")
    state = cast("dict[str, object]", state_value)
    if set(state) != {"document", "items"}:
        raise ValueError("Visibility state requires document and items only")
    if not isinstance(state["document"], dict):
        raise ValueError("Visibility state document must be an object")
    items_value = state["items"]
    if not isinstance(items_value, list):
        raise ValueError("Visibility state items must be an array")
    items = cast("list[object]", items_value)
    rows: "list[tuple[object, bool]]" = []
    for item_value in items:
        if not isinstance(item_value, dict):
            raise ValueError("Visibility row must be an object")
        item = cast("dict[str, object]", item_value)
        if set(item) != {"ref", "isLightBulbOn"}:
            raise ValueError("Visibility row requires ref and isLightBulbOn only")
        visible = item["isLightBulbOn"]
        if type(visible) is not bool:
            raise ValueError("Visibility rows require isLightBulbOn:boolean")
        rows.append((item["ref"], visible))
    return state, rows


def _visibility_restore_identity(doc: "adsk.core.Document") -> "dict[str, object]":
    data_file = doc.dataFile
    return {
        "creationId": doc.creationId,
        "name": doc.name,
        "dataFileId": data_file.id if data_file else None,
    }


def _visibility_restore_assert_document(
    doc: "adsk.core.Document",
    design: "_cad_document_fusion.Design",
    identity: "object",
) -> None:
    if design.parentDocument != doc:
        raise ValueError("Design does not belong to the scoped document")
    if identity != _visibility_restore_identity(doc):
        raise ValueError(
            "State belongs to a different document; recapture state for this document"
        )


def _visibility_restore_unique(
    entities: "list[adsk.core.Base]", label: "str"
) -> "adsk.core.Base":
    unique: "list[adsk.core.Base]" = []
    for entity in entities:
        if not any(entity == other for other in unique):
            unique.append(entity)
    if len(unique) != 1:
        raise ValueError(
            "%s: expected one match, found %d" % (label, len(unique))
        )
    return unique[0]


def _visibility_restore_proxy(
    entity: "adsk.core.Base",
    occurrence: "_cad_document_fusion.Occurrence",
) -> "adsk.core.Base":
    if getattr(entity, "assemblyContext", None) == occurrence:
        return entity
    native = cast("adsk.core.Base", getattr(entity, "nativeObject", None) or entity)
    create_proxy_value = getattr(native, "createForAssemblyContext", None)
    if not callable(create_proxy_value):
        raise ValueError(
            "Entity cannot be represented in the requested occurrence context"
        )
    create_proxy = cast(
        "Callable[[_cad_document_fusion.Occurrence], adsk.core.Base | None]",
        create_proxy_value,
    )
    proxy = create_proxy(occurrence)
    if proxy is None:
        raise RuntimeError(
            "Create proxy failed; inspect the document for partial changes"
        )
    return proxy


def visibility_restore(
    doc: "adsk.core.Document",
    design: "_cad_document_fusion.Design",
    data: "object",
    resolvers: "list[tuple[Callable[[], adsk.core.Base], Callable[[adsk.core.Base], dict[str, object]]]]",
) -> "dict[str, object]":
    state, rows = _visibility_restore_fields(data)
    _visibility_restore_assert_document(doc, design, state["document"])
    if len(rows) != len(resolvers):
        raise ValueError("Visibility state references could not be prepared")
    entities = [resolve() for resolve, _ in resolvers]
    values = [visible for _, visible in rows]
    before = {
        "document": _visibility_restore_identity(doc),
        "items": [
            {
                "ref": serialize(entity),
                "isLightBulbOn": getattr(entity, "isLightBulbOn"),
            }
            for entity, (_, serialize) in zip(entities, resolvers)
        ],
    }
    for entity, visible in zip(entities, values):
        setattr(entity, "isLightBulbOn", visible)
    return {
        "restoreState": before,
        "items": [
            {
                "ref": serialize(entity),
                "isLightBulbOn": getattr(entity, "isLightBulbOn"),
                "isVisible": getattr(entity, "isVisible", None),
            }
            for entity, (_, serialize) in zip(entities, resolvers)
        ],
        "limitations": [
            "Only specified light bulbs change; ancestor and folder visibility can still hide entities."
        ],
    }
