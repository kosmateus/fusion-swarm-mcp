import json as _pose_delete_json


_POSE_DELETE_GROUP = "fmcad.pose"
_POSE_DELETE_INDEX = "__index__"


def _pose_delete_read_index(
    attributes: "adsk.core.Attributes",
) -> dict[str, object]:
    attribute_value = _cad_document_cast(
        "object", attributes.itemByName(_POSE_DELETE_GROUP, _POSE_DELETE_INDEX)
    )
    if attribute_value is None:
        return {}
    attribute = _cad_document_cast("adsk.core.Attribute", attribute_value)
    value = _cad_document_cast("object", _pose_delete_json.loads(attribute.value))
    return (
        _cad_document_cast("dict[str, object]", value)
        if isinstance(value, dict)
        else {}
    )


def _pose_delete_write_index(
    attributes: "adsk.core.Attributes", index: dict[str, object]
) -> None:
    stored = _cad_document_cast(
        "object",
        attributes.add(
            _POSE_DELETE_GROUP, _POSE_DELETE_INDEX, _pose_delete_json.dumps(index)
        ),
    )
    if stored is None or stored is False:
        raise RuntimeError(
            "Store pose index failed; inspect the document for partial changes"
        )


def pose_delete(
    attributes: "adsk.core.Attributes",
    name: str,
    confirm: bool,
    document_name: str,
    creation_id: str,
) -> dict[str, object]:
    if confirm is not True:
        raise ValueError("This operation requires confirm: true")

    index = _pose_delete_read_index(attributes)
    if name not in index:
        raise ValueError("No saved pose named " + name)
    removed = index.pop(name)
    _pose_delete_write_index(attributes, index)
    revision = (
        _cad_document_cast("dict[str, object]", removed).get("revision")
        if isinstance(removed, dict)
        else None
    )

    return {
        "schemaVersion": 1,
        "operation": "pose.delete",
        "status": "pass",
        "success": True,
        "documentIdentity": {"creationId": creation_id, "name": document_name},
        "units": {"length": "cm", "angle": "rad"},
        "frame": {
            "space": "component",
            "component": {"kind": "component", "name": "root"},
        },
        "associativity": "snapshot",
        "method": "GM18 named product states; local manifest, not a native ConfigurationTable",
        "provenance": {"requirement": "GM18", "source": "docs/POSES.md"},
        "warnings": [],
        "limitations": [
            "Local attribute manifest, not a native Fusion ConfigurationTable.",
            "Fill/spring/route/service states are manifest-carried; their mass/force effect is resolved by GM12/GM23, not recomputed here.",
        ],
        "affected": [],
        "name": name,
        "deleted": True,
        "revision": revision,
    }
