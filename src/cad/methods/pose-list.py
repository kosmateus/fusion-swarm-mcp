import json
from typing import cast as _pose_list_cast


def pose_list(
    root: "_cad_document_fusion.Component",
    document_name: str,
    creation_id: str,
) -> dict[str, object]:
    attributes_value = getattr(root, "attributes", None)
    if attributes_value is None:
        raise ValueError("Pose manifest requires root-component attributes")
    attributes = _pose_list_cast("adsk.core.Attributes", attributes_value)
    attribute = _pose_list_cast(
        "adsk.core.Attribute | None",
        attributes.itemByName("fmcad.pose", "__index__"),
    )
    if attribute is None:
        index: dict[str, object] = {}
    else:
        value = _pose_list_cast("object", json.loads(attribute.value))
        index = (
            _pose_list_cast("dict[str, object]", value)
            if isinstance(value, dict)
            else {}
        )

    poses: list[dict[str, object]] = []
    for pose_name, manifest in index.items():
        if isinstance(manifest, dict):
            manifest_record = _pose_list_cast("dict[str, object]", manifest)
            poses.append(
                {
                    "name": pose_name,
                    "revision": manifest_record.get("revision"),
                    "savedAt": manifest_record.get("savedAt"),
                    "document": manifest_record.get("document"),
                }
            )
    poses.sort(key=lambda pose: str(pose["name"]))

    return {
        "schemaVersion": 1,
        "operation": "pose.list",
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
        "poses": poses,
        "count": len(poses),
    }
