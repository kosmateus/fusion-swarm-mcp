"""Minimal resolver and named attribute projection for parameter references."""

from typing import Protocol


class _ParameterAttributeValue(Protocol):
    @property
    def name(self) -> str: ...

    @property
    def value(self) -> str: ...


class _ParameterAttributeCollection(Protocol):
    def itemByName(
        self, groupName: str, name: str, /
    ) -> "_ParameterAttributeValue | None": ...


def _cad_parameter_by_name(
    design: "_cad_document_fusion.Design", name: str
) -> "_cad_document_fusion.Parameter":
    collection = design.allParameters
    matches: list["_cad_document_fusion.Parameter"] = []
    for index in range(collection.count):
        parameter = collection.item(index)
        if parameter.name == name:
            matches.append(parameter)
    if len(matches) != 1:
        raise ValueError(
            "Parameter %s: expected one match, found %d" % (name, len(matches))
        )
    return matches[0]


def _cad_document_parameter_identity(
    document: object, design: "_cad_document_fusion.Design", creation_id: str
) -> None:
    if (
        not getattr(document, "isValid")
        or getattr(document, "creationId") != creation_id
    ):
        raise RuntimeError(
            "Pinned document identity changed during entity reference resolution"
        )
    if design.parentDocument != document:
        raise RuntimeError("Design no longer belongs to the pinned document")


def entity_attribute_get_parameter(
    doc: object,
    parameter: "_cad_document_fusion.Parameter",
    group: str,
    name: str,
) -> dict[str, object]:
    if not hasattr(parameter, "attributes"):
        raise ValueError(
            "Target does not expose attributes; select a component, body, face, occurrence, or parameter"
        )
    attributes_value = getattr(parameter, "attributes", None)
    if attributes_value is None:
        raise ValueError(
            "Target does not expose attributes; select a component, body, face, occurrence, or parameter"
        )
    attributes_collection = cast(
        "_ParameterAttributeCollection", attributes_value
    )
    attribute = attributes_collection.itemByName(group, name)
    attributes = (
        []
        if attribute is None
        else [{"name": attribute.name, "value": attribute.value}]
    )
    result: dict[str, object] = {
        "resourceIdentity": {
            "token": getattr(parameter, "entityToken", None),
            "kind": "parameter",
            "name": getattr(parameter, "name", None),
        },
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
            "creationId": getattr(doc, "creationId", None),
            "name": getattr(doc, "name", None),
        },
        units={},
        frame={
            "space": "component",
            "component": {"kind": "component", "name": "root"},
        },
        warnings=[],
        method="Public Fusion Attributes.itemByName/itemsByGroup API (GM29)",
        provenance={"requirement": "GM29", "source": "docs/APPEARANCES.md"},
    )
    return result
