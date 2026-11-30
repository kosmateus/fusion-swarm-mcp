"""Read namespaced attributes from one explicitly resolved Fusion entity."""

from typing import Protocol as _CAD_PROTOCOL, cast as _cad_document_cast


class _AttributeCollection(_CAD_PROTOCOL):
    def itemByName(
        self, groupName: str, name: str, /
    ) -> "adsk.core.Attribute | None": ...

    def itemsByGroup(self, groupName: str, /) -> "list[adsk.core.Attribute]": ...


def _attr_entity(
    entity: "adsk.core.Base",
) -> "tuple[adsk.core.Base, _AttributeCollection]":
    if not hasattr(entity, "attributes"):
        raise ValueError(
            "Target does not expose attributes; select a component, body, face, occurrence, or parameter"
        )
    attributes_value = _cad_document_cast(
        "object | None", getattr(entity, "attributes", None)
    )
    if attributes_value is None:
        raise ValueError(
            "Target does not expose attributes; select a component, body, face, occurrence, or parameter"
        )
    return entity, _cad_document_cast("_AttributeCollection", attributes_value)


def _attr_request(data: object) -> "dict[str, object]":
    if not isinstance(data, dict):
        raise TypeError("Operation data must be an object")
    operation_data = _cad_document_cast("dict[str, object]", data)
    missing = {"ref", "group"} - operation_data.keys()
    unknown = operation_data.keys() - {"ref", "group", "name"}
    if missing or unknown:
        raise ValueError(
            "Missing inputs: %s; unsupported inputs: %s"
            % (sorted(missing), sorted(unknown))
        )
    return operation_data


def _attr_values(
    attributes_collection: "_AttributeCollection",
    operation_data: "dict[str, object]",
) -> "tuple[str, list[dict[str, str]]]":
    group = operation_data["group"]
    if not isinstance(group, str) or not group.strip():
        raise ValueError("group (namespace) must be a nonempty string")
    if "name" in operation_data:
        name = operation_data["name"]
        if not isinstance(name, str) or not name.strip():
            raise ValueError("name must be a nonempty string")
        attribute = attributes_collection.itemByName(group, name)
        attributes = (
            []
            if attribute is None
            else [{"name": attribute.name, "value": attribute.value}]
        )
    else:
        attributes = [
            {"name": attribute.name, "value": attribute.value}
            for attribute in attributes_collection.itemsByGroup(group)
        ]
    return group, attributes


def _attribute_result(
    resource_identity: "Mapping[str, object]",
    document_creation_id: object,
    document_name: object,
    component_identity: "Mapping[str, object]",
    group: str,
    attributes: "list[dict[str, str]]",
) -> "dict[str, object]":
    result: dict[str, object] = {
        "resourceIdentity": resource_identity,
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
            "creationId": document_creation_id,
            "name": document_name,
        },
        units={},
        frame={"space": "component", "component": component_identity},
        warnings=[],
        method="Public Fusion Attributes.itemByName/itemsByGroup API (GM29)",
        provenance={"requirement": "GM29", "source": "docs/APPEARANCES.md"},
    )
    return result


def entity_attribute_get(
    ctx: "CadContext", data: object
) -> "dict[str, object]":
    operation_data = _attr_request(data)
    entity, attributes_collection = _attr_entity(ctx.resolve(operation_data["ref"]))
    group, attributes = _attr_values(attributes_collection, operation_data)
    return _attribute_result(
        ctx.ref(entity),
        getattr(ctx.doc, "creationId", None),
        ctx.doc.name,
        ctx.ref(ctx.component),
        group,
        attributes,
    )


def entity_attribute_get_root(
    doc: object,
    root: "_cad_document_fusion.Component",
    data: object,
) -> "dict[str, object]":
    operation_data = _attr_request(data)
    reference = operation_data["ref"]
    reference_data = (
        _cad_document_cast("dict[str, object]", reference)
        if isinstance(reference, dict)
        else {}
    )
    if reference != "root" and not (
        isinstance(reference, dict)
        and reference_data.get("name") == "root"
        and not reference_data.keys() - {"name", "kind"}
        and reference_data.get("kind") in (None, "component")
    ):
        raise ValueError("Root reference changed after source planning")
    entity, attributes_collection = _attr_entity(root)
    group, attributes = _attr_values(attributes_collection, operation_data)
    root_identity: dict[str, object] = {"kind": "component", "name": "root"}
    return _attribute_result(
        root_identity,
        _cad_document_cast("object", getattr(doc, "creationId")),
        _cad_document_cast("object", getattr(doc, "name")),
        root_identity,
        group,
        attributes,
    )
