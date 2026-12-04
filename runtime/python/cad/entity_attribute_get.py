"""Read namespaced attributes from one explicitly resolved Fusion entity."""

from typing import Protocol as _CAD_PROTOCOL, cast


class _AttributeCollection(_CAD_PROTOCOL):
    def itemByName(
        self, groupName: str, name: str, /
    ) -> "adsk.core.Attribute | None": ...

    def itemsByGroup(self, groupName: str, /) -> "list[adsk.core.Attribute]": ...


def _attr_entity(
    ctx: "CadContext", data: dict[str, object]
) -> "tuple[adsk.core.Base, object]":
    entity = ctx.resolve(data["ref"])
    if not hasattr(entity, "attributes"):
        raise ValueError(
            "Target does not expose attributes; select a component, body, face, occurrence, or parameter"
        )
    attributes_value = cast("object | None", getattr(entity, "attributes", None))
    if attributes_value is None:
        raise ValueError(
            "Target does not expose attributes; select a component, body, face, occurrence, or parameter"
        )
    return entity, attributes_value


def _attr_operation_data(data: object) -> dict[str, object]:
    if not isinstance(data, dict):
        raise TypeError("Operation data must be an object")
    operation_data = cast("dict[str, object]", data)
    missing = {"ref", "group"} - operation_data.keys()
    unknown = operation_data.keys() - {"ref", "group", "name"}
    if missing or unknown:
        raise ValueError(
            "Missing inputs: %s; unsupported inputs: %s"
            % (sorted(missing), sorted(unknown))
        )
    return operation_data


def _attr_get_result(
    ctx: "CadContext",
    entity: "adsk.core.Base",
    group: str,
    attributes: list[dict[str, str]],
) -> dict[str, object]:
    result: dict[str, object] = {
        "resourceIdentity": ctx.ref(entity),
        "group": group,
        "attributes": attributes,
        "count": len(attributes),
        "limitations": [
            "Reads the named group only; other namespaces are not enumerated."
        ],
    }
    result.update(
        schemaVersion=1,
        operation="entity.attribute.get",
        status="pass",
        success=True,
        documentIdentity={
            "creationId": getattr(ctx.doc, "creationId", None),
            "name": ctx.doc.name,
        },
        units={},
        frame={"space": "component", "component": ctx.ref(ctx.root)},
        warnings=[],
        method="Public Fusion Attributes.itemByName/itemsByGroup API (GM29)",
        provenance={"requirement": "GM29", "source": "docs/APPEARANCES.md"},
    )
    return result


def _attr_get_named(
    ctx: "CadContext", operation_data: dict[str, object]
) -> dict[str, object]:
    entity, attributes_collection = _attr_entity(ctx, operation_data)
    group = operation_data["group"]
    if not isinstance(group, str) or not group.strip():
        raise ValueError("group (namespace) must be a nonempty string")
    name = operation_data.get("name")
    if not isinstance(name, str) or not name.strip():
        raise ValueError("name must be a nonempty string")
    collection = cast("_AttributeCollection", attributes_collection)
    attribute = collection.itemByName(group, name)
    attributes = (
        []
        if attribute is None
        else [{"name": attribute.name, "value": attribute.value}]
    )
    return _attr_get_result(ctx, entity, group, attributes)


def _attr_root_body_by_name(
    ctx: "_CadRootBodyContext", name: str
) -> "adsk.fusion.BRepBody":
    matches = [
        body
        for body in _cad_entity_candidate_bodies(ctx.root)
        if body.name == name
    ]
    if len(matches) != 1:
        raise ValueError(
            "Body %s: expected one match, found %d" % (name, len(matches))
        )
    return matches[0]


def entity_attribute_get_body_named(
    ctx: "_CadRootBodyContext", body_name: str, group: str, name: str
) -> dict[str, object]:
    entity = _attr_root_body_by_name(ctx, body_name)
    attributes_value = _cad_document_cast(
        "object | None", getattr(entity, "attributes", None)
    )
    if attributes_value is None:
        raise ValueError(
            "Target does not expose attributes; select a component, body, face, occurrence, or parameter"
        )
    collection = _cad_document_cast("_AttributeCollection", attributes_value)
    attribute = collection.itemByName(group, name)
    attributes = (
        []
        if attribute is None
        else [{"name": attribute.name, "value": attribute.value}]
    )
    result: dict[str, object] = {
        "resourceIdentity": ctx.ref(entity),
        "group": group,
        "attributes": attributes,
        "count": len(attributes),
        "limitations": [
            "Reads the named group only; other namespaces are not enumerated."
        ],
    }
    result.update(
        schemaVersion=1,
        operation="entity.attribute.get",
        status="pass",
        success=True,
        documentIdentity={
            "creationId": ctx.doc.creationId,
            "name": ctx.doc.name,
        },
        units={},
        frame={"space": "component", "component": ctx.ref(ctx.root)},
        warnings=[],
        method="Public Fusion Attributes.itemByName/itemsByGroup API (GM29)",
        provenance={"requirement": "GM29", "source": "docs/APPEARANCES.md"},
    )
    return result


def _attr_get_group(
    ctx: "CadContext", operation_data: dict[str, object]
) -> dict[str, object]:
    entity, attributes_collection = _attr_entity(ctx, operation_data)
    group = operation_data["group"]
    if not isinstance(group, str) or not group.strip():
        raise ValueError("group (namespace) must be a nonempty string")
    collection = cast("_AttributeCollection", attributes_collection)
    attributes = [
        {"name": attribute.name, "value": attribute.value}
        for attribute in collection.itemsByGroup(group)
    ]
    return _attr_get_result(ctx, entity, group, attributes)


def entity_attribute_get(
    ctx: "CadContext", data: object
) -> dict[str, object]:
    operation_data = _attr_operation_data(data)
    if "name" in operation_data:
        return _attr_get_named(ctx, operation_data)
    return _attr_get_group(ctx, operation_data)
