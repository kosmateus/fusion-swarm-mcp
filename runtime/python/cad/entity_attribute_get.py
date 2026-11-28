"""Read namespaced attributes from one explicitly resolved Fusion entity."""


def _attr_entity(ctx, data):
    entity = ctx.resolve(data["ref"])
    if not hasattr(entity, "attributes"):
        raise ValueError(
            "Target does not expose attributes; select a component, body, face, occurrence, or parameter"
        )
    attributes = getattr(entity, "attributes", None)
    if attributes is None:
        raise ValueError(
            "Target does not expose attributes; select a component, body, face, occurrence, or parameter"
        )
    return entity, attributes


def entity_attribute_get(ctx, data):
    if not isinstance(data, dict):
        raise TypeError("Operation data must be an object")
    missing = {"ref", "group"} - data.keys()
    unknown = data.keys() - {"ref", "group", "name"}
    if missing or unknown:
        raise ValueError(
            "Missing inputs: %s; unsupported inputs: %s"
            % (sorted(missing), sorted(unknown))
        )

    entity, attributes_collection = _attr_entity(ctx, data)
    group = data["group"]
    if not isinstance(group, str) or not group.strip():
        raise ValueError("group (namespace) must be a nonempty string")
    if "name" in data:
        name = data["name"]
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

    result = {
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
        frame={"space": "component", "component": ctx.ref(ctx.component)},
        warnings=[],
        method="Public Fusion Attributes.itemByName/itemsByGroup API (GM29)",
        provenance={"requirement": "GM29", "source": "docs/APPEARANCES.md"},
    )
    return result
