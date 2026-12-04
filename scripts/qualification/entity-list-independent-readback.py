"""Standalone read-only Fusion SDK readback for entity.list qualification.

This deliberately does not import the product serializer, query layer, or
runtime helpers. It reports names, types, and collection order only; SDK tokens
are intentionally never read.
"""
import adsk.core
import adsk.fusion
import json


QUALIFICATION_MODE = "OFFLINE"
DOCUMENT_PIN = {
    "name": "OFFLINE-PLACEHOLDER-NOT-A-REAL-DOCUMENT",
    "creationId": "offline-placeholder-not-a-readback",
}
REQUEST_DATA = {}


def _require_fresh_pin():
    if QUALIFICATION_MODE != "READBACK":
        raise RuntimeError(
            "Readback is disabled: set READBACK only after obtaining a fresh "
            "exact name and creationId from the existing document."
        )
    name = DOCUMENT_PIN.get("name")
    creation_id = DOCUMENT_PIN.get("creationId")
    if (
        not isinstance(name, str)
        or not name.strip()
        or "OFFLINE-PLACEHOLDER" in name
        or not isinstance(creation_id, str)
        or not creation_id.strip()
        or "placeholder" in creation_id.lower()
    ):
        raise RuntimeError("A fresh exact document name and creationId are required.")
    if set(DOCUMENT_PIN) != {"name", "creationId"}:
        raise RuntimeError("Only the exact name and creationId pin are accepted.")


def _find_exact_open_document(app, pin):
    matches = []
    documents = app.documents
    for index in range(documents.count):
        candidate = documents.item(index)
        if (
            candidate.isValid
            and candidate.name == pin["name"]
            and candidate.creationId == pin["creationId"]
        ):
            matches.append(candidate)
    if len(matches) != 1:
        raise RuntimeError("The exact pinned open document was not unique.")
    return matches[0]


def _assert_same_document(document, pin):
    if (
        not document.isValid
        or document.name != pin["name"]
        or document.creationId != pin["creationId"]
    ):
        raise RuntimeError("The readback document identity changed.")


def _items(collection):
    return [collection.item(index) for index in range(collection.count)]


def _entry(kind, entity):
    result = {
        "kind": kind,
        "name": str(entity.name),
        "objectType": str(entity.objectType),
    }
    if hasattr(entity, "isValid"):
        result["isValid"] = bool(entity.isValid)
    if kind == "occurrence":
        result["path"] = str(entity.fullPathName)
    return result


def _bounding_box(bounds):
    if bounds.objectType != "adsk::core::BoundingBox3D":
        raise RuntimeError("The component bounding box shape changed.")
    minimum = bounds.minPoint
    maximum = bounds.maxPoint
    return {
        "min": [float(minimum.x), float(minimum.y), float(minimum.z)],
        "max": [float(maximum.x), float(maximum.y), float(maximum.z)],
        "units": "cm",
    }


def _component_entry(component, root):
    result = {
        "kind": "component",
        "name": "root" if component == root else str(component.name),
        "objectType": str(component.objectType),
    }
    if hasattr(component, "isValid"):
        result["isValid"] = bool(component.isValid)
    bounds = component.boundingBox
    if bounds is None:
        raise RuntimeError("The component has no bounding box.")
    result["boundingBox"] = _bounding_box(bounds)
    return result


def _read_entities(design, data):
    root = design.rootComponent
    if data == {"kind": "component"}:
        return [
            _component_entry(component, root)
            for component in _items(design.allComponents)
        ]
    if data == {"kind": "occurrence"}:
        return [
            _entry("occurrence", occurrence)
            for occurrence in _items(root.allOccurrences)
        ]
    if data == {"kind": "body"}:
        return [
            _entry("body", body)
            for body in _items(root.bRepBodies)
        ]
    if data == {}:
        collections = (
            ("body", root.bRepBodies),
            ("sketch", root.sketches),
            ("feature", root.features),
            ("plane", root.constructionPlanes),
            ("axis", root.constructionAxes),
            ("point", root.constructionPoints),
        )
        return [
            _entry(kind, entity)
            for kind, collection in collections
            for entity in _items(collection)
        ]
    raise ValueError("Only root component, occurrence, body, or default input is supported.")


def run():
    _require_fresh_pin()
    pin = dict(DOCUMENT_PIN)
    data = dict(REQUEST_DATA)
    app = adsk.core.Application.get()
    document = _find_exact_open_document(app, pin)
    _assert_same_document(document, pin)
    design = adsk.fusion.Design.cast(
        document.products.itemByProductType("DesignProductType")
    )
    if design is None:
        raise RuntimeError("The exact document has no Fusion design.")
    entities = _read_entities(design, data)
    _assert_same_document(document, pin)
    print(
        json.dumps(
            {
                "document": pin,
                "data": data,
                "readback": {"entities": entities},
            },
            allow_nan=False,
        )
    )


if __name__ == "__main__":
    run()
