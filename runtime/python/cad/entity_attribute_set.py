"""Write one exact namespaced string attribute to an owned Fusion entity."""

from typing import Protocol as _CAD_PROTOCOL, cast


class _AttributeCollection(_CAD_PROTOCOL):
    def itemByName(
        self, groupName: str, name: str, /
    ) -> "adsk.core.Attribute | None": ...

    def add(
        self, groupName: str, name: str, value: str, /
    ) -> "adsk.core.Attribute": ...


def _attr_data(data: object) -> "dict[str, object]":
    if not isinstance(data, dict):
        raise TypeError("Operation data must be an object")
    operation_data = cast("dict[str, object]", data)
    missing: set[str] = {"ref", "group", "name", "value"} - operation_data.keys()
    unknown: set[str] = operation_data.keys() - {
        "ref",
        "group",
        "name",
        "value",
    }
    if missing or unknown:
        raise ValueError(
            "Missing inputs: %s; unsupported inputs: %s"
            % (sorted(missing), sorted(unknown))
        )
    return operation_data


def _attr_entity(entity: "adsk.core.Base") -> _AttributeCollection:
    if not hasattr(entity, "attributes"):
        raise ValueError(
            "Target does not expose attributes; select a component, body, face, occurrence, or parameter"
        )
    attributes_value = cast("object | None", getattr(entity, "attributes", None))
    if attributes_value is None:
        raise ValueError(
            "Target does not expose attributes; select a component, body, face, occurrence, or parameter"
        )
    return cast("_AttributeCollection", attributes_value)


def _attr_assert_identity(
    doc: "_CadPinDocument",
    design: "_cad_document_fusion.Design",
    creation_id: str,
) -> None:
    document = _cad_document_cast("adsk.core.Document", doc)
    if not document.isValid or doc.creationId != creation_id:
        raise RuntimeError(
            "Pinned document identity changed during entity reference resolution"
        )
    if design.parentDocument != doc:
        raise RuntimeError("Design no longer belongs to the pinned document")


def _attr_check(data: "dict[str, object]") -> "tuple[str, str, str]":
    group = data["group"]
    name = data["name"]
    if not isinstance(group, str) or not group.strip():
        raise ValueError("group (namespace) must be a nonempty string")
    if not isinstance(name, str) or not name.strip():
        raise ValueError("name must be a nonempty string")
    value = data["value"]
    if not isinstance(value, str):
        raise ValueError("value must be a string")
    return group, name, value


def _attr_body_by_token(
    design: "_cad_document_fusion.Design", reference: "dict[str, object]"
) -> "_cad_document_fusion.BRepBody":
    token = reference.get("token")
    if not isinstance(token, str) or not token:
        raise ValueError("Entity reference requires a nonempty token")
    matches: list["_cad_document_fusion.BRepBody"] = []
    for candidate in design.findEntityByToken(token):
        if candidate.objectType.split("::")[-1] != "BRepBody":
            continue
        body = cast("_cad_document_fusion.BRepBody", candidate)
        if body.parentComponent != design.rootComponent:
            continue
        if not any(body == other for other in matches):
            matches.append(body)
    if len(matches) != 1:
        raise ValueError(
            "Entity token: expected one match, found %d" % len(matches)
        )
    return matches[0]


def _attr_store(
    attributes: _AttributeCollection, group: str, name: str, value: str
) -> "tuple[str | None, bool]":
    previous = attributes.itemByName(group, name)
    previous_value = None if previous is None else previous.value
    stored = cast("object | None", attributes.add(group, name, value))
    if stored is None or stored is False:
        raise RuntimeError(
            "Store attribute failed; inspect the document for partial changes"
        )
    return previous_value, previous_value != value


def _attr_write(
    doc: "_CadPinDocument",
    resource_identity: "dict[str, object]",
    component_identity: "dict[str, object]",
    group: str,
    name: str,
    value: str,
    previous_value: "str | None",
    changed: bool,
) -> "dict[str, object]":
    result: dict[str, object] = {
        "resourceIdentity": resource_identity,
        "group": group,
        "name": name,
        "value": value,
        "previousValue": previous_value,
        "changed": changed,
        "affected": [
            {
                "ref": resource_identity,
                "group": group,
                "name": name,
                "before": previous_value,
                "after": value,
            }
        ],
        "associativity": "durableAttribute",
        "limitations": [
            "Attributes persist on the user's next save; this operation does not save.",
            "Values are strings limited by the Fusion attribute API; larger payloads must be split.",
        ],
    }
    result.update(
        schemaVersion=1,
        operation="entity.attribute.set",
        status="pass",
        success=True,
        documentIdentity={
            "creationId": getattr(doc, "creationId", None),
            "name": doc.name,
        },
        units={},
        frame={"space": "component", "component": component_identity},
        warnings=[],
        method="Public Fusion Attributes.add/itemByName API (GM29)",
        provenance={"requirement": "GM29", "source": "docs/APPEARANCES.md"},
    )
    return result


def entity_attribute_set_body_token(
    doc: "_CadPinDocument",
    design: "_cad_document_fusion.Design",
    data: object,
) -> "dict[str, object]":
    operation_data = _attr_data(data)
    reference = operation_data["ref"]
    if not isinstance(reference, dict):
        raise ValueError("Expected a body reference")
    reference_data = cast("dict[str, object]", reference)
    if reference_data.get("kind") != "body":
        raise ValueError("Expected a body reference")
    body = _attr_body_by_token(design, reference_data)
    attributes = _attr_entity(body)
    group, name, value = _attr_check(operation_data)
    previous_value, changed = _attr_store(attributes, group, name, value)
    resource_identity: dict[str, object] = {
        "token": body.entityToken,
        "kind": "body",
        "name": body.name,
        "component": {"kind": "component", "name": "root"},
    }
    return _attr_write(
        doc,
        resource_identity,
        {"kind": "component", "name": "root"},
        group,
        name,
        value,
        previous_value,
        changed,
    )


def entity_attribute_set_component_root(
    doc: "_CadPinDocument",
    design: "_cad_document_fusion.Design",
    data: object,
) -> "dict[str, object]":
    operation_data = _attr_data(data)
    if operation_data["ref"] != {"kind": "component", "name": "root"}:
        raise ValueError("Expected the root component reference")
    component = design.rootComponent
    attributes = _attr_entity(component)
    group, name, value = _attr_check(operation_data)
    previous_value, changed = _attr_store(attributes, group, name, value)
    identity: dict[str, object] = {"kind": "component", "name": "root"}
    return _attr_write(
        doc, identity, identity, group, name, value, previous_value, changed
    )
