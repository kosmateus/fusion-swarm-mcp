"""Read-only component instance counts across root occurrence paths."""


def _assembly_parts_component_reference(
    component: "adsk.fusion.Component", root: "adsk.fusion.Component"
) -> dict[str, object]:
    if component == root:
        return {"kind": "component", "name": "root"}
    return {
        "token": component.entityToken,
        "kind": "component",
        "name": component.name,
    }


def _assembly_parts_occurrence_reference(
    occurrence: "adsk.fusion.Occurrence", root: "adsk.fusion.Component"
) -> dict[str, object]:
    native = _cad_document_cast(
        "adsk.fusion.Occurrence",
        getattr(occurrence, "nativeObject", None) or occurrence,
    )
    return {
        "token": occurrence.entityToken,
        "kind": "occurrence",
        "name": occurrence.name,
        "component": _assembly_parts_component_reference(
            native.component, root
        ),
        "path": occurrence.fullPathName,
    }


def _assembly_parts_catalog(
    component: "adsk.fusion.Component",
) -> dict[str, object] | None:
    attributes_value = getattr(component, "attributes", None)
    if attributes_value is None:
        raise ValueError("Data-import metadata target has no attributes collection")
    attributes = _cad_document_cast("adsk.core.Attributes", attributes_value)
    attribute = _cad_document_cast(
        "adsk.core.Attribute | None",
        attributes.itemByName("fmcad.dataImport.v1", "item"),
    )
    if attribute is None:
        return None
    stored: object = _cad_document_cast("object", json.loads(attribute.value))
    if not isinstance(stored, dict):
        raise ValueError("Stored import metadata must be an object")
    entries = _cad_document_cast("dict[object, object]", stored)
    if any(not isinstance(key, str) for key in entries):
        raise ValueError("Stored import metadata keys must be strings")
    return _cad_document_cast("dict[str, object]", entries)


def _assembly_parts(
    doc: "adsk.core.Document", design: "adsk.fusion.Design", data: object
) -> dict[str, object]:
    if not isinstance(data, dict) or data:
        raise ValueError("assembly.parts accepts only an empty object")
    creation_id = doc.creationId
    if not doc.isValid or design.parentDocument != doc:
        raise RuntimeError(
            "Pinned document identity changed during assembly parts inspection"
        )

    root = design.rootComponent
    components = design.allComponents
    occurrences = root.allOccurrences
    rows: list[dict[str, object]] = []
    for component_index in range(components.count):
        component = components.item(component_index)
        component_occurrences: list["adsk.fusion.Occurrence"] = []
        for occurrence_index in range(occurrences.count):
            occurrence = occurrences.item(occurrence_index)
            if occurrence.component == component:
                component_occurrences.append(occurrence)
        if component_occurrences:
            row: dict[str, object] = {
                "component": _assembly_parts_component_reference(
                    component, root
                ),
                "quantity": len(component_occurrences),
                "occurrences": [
                    _assembly_parts_occurrence_reference(occurrence, root)
                    for occurrence in component_occurrences
                ],
                "bodyCount": component.bRepBodies.count,
            }
            catalog = _assembly_parts_catalog(component)
            if catalog:
                row["catalog"] = catalog
            rows.append(row)

    if (
        not doc.isValid
        or doc.creationId != creation_id
        or design.parentDocument != doc
    ):
        raise RuntimeError(
            "Pinned document identity changed during assembly parts inspection"
        )
    return {
        "parts": rows,
        "scope": "all occurrence paths, including subassemblies; root excluded; not a manufacturing BOM",
    }
