"""Save a GM18 pose as a root-component attribute manifest."""

import datetime as _pose_save_datetime
import json as _pose_save_json
import adsk.core
from typing import cast as _pose_save_cast


_POSE_SAVE_GROUP = "fmcad.pose"
_POSE_SAVE_INDEX = "__index__"


def _pose_save_identity(document: object) -> dict[str, object]:
    return {
        "creationId": getattr(document, "creationId", None),
        "name": getattr(document, "name", None),
    }


def _pose_save_attributes(root: object) -> "adsk.core.Attributes":
    if root is None or not hasattr(root, "attributes"):
        raise ValueError("Pose manifest requires root-component attributes")
    attributes = _pose_save_cast(
        "adsk.core.Attributes | None", getattr(root, "attributes")
    )
    if attributes is None:
        raise ValueError("Pose manifest requires root-component attributes")
    return attributes


def _pose_save_index_read(root: object) -> dict[str, object]:
    attribute_value = _pose_save_cast(
        object,
        _pose_save_attributes(root).itemByName(
            _POSE_SAVE_GROUP, _POSE_SAVE_INDEX
        ),
    )
    if attribute_value is None:
        return {}
    attribute = _pose_save_cast("adsk.core.Attribute", attribute_value)
    value = _pose_save_cast(object, _pose_save_json.loads(attribute.value))
    return (
        _pose_save_cast("dict[str, object]", value)
        if isinstance(value, dict)
        else {}
    )


def _pose_save_index_write(root: object, index: dict[str, object]) -> None:
    result = _pose_save_cast(
        object,
        _pose_save_attributes(root).add(
            _POSE_SAVE_GROUP,
            _POSE_SAVE_INDEX,
            _pose_save_json.dumps(index),
        ),
    )
    if result is None or result is False:
        raise RuntimeError(
            "Store pose index failed; inspect the document for partial changes"
        )


def _pose_save_manifest_data(
    name: str,
    revision: object,
    state: dict[str, object],
    identity: dict[str, object],
    saved_at: str,
) -> dict[str, object]:
    return {
        "schema": "fmcad.pose.manifest.v1",
        "name": name,
        "revision": revision,
        "document": identity,
        "savedAt": saved_at,
        **state,
    }


def _pose_save_next_revision(manifest: object) -> int:
    record = _pose_save_cast("dict[str, object]", manifest)
    return _pose_save_cast(int, record.get("revision", 0)) + 1


def _pose_save_commit(
    root: object,
    document: object,
    state: dict[str, object],
    index: dict[str, object],
    name: str,
    revision: object,
) -> dict[str, object]:
    identity = _pose_save_identity(document)
    saved_at = _pose_save_datetime.datetime.now(
        _pose_save_datetime.timezone.utc
    ).isoformat()
    manifest = _pose_save_manifest_data(
        name, revision, state, identity, saved_at
    )
    index[name] = manifest
    _pose_save_index_write(root, index)
    result_identity = _pose_save_identity(document)
    return {
        "schemaVersion": 1,
        "operation": "pose.save",
        "status": "pass",
        "success": True,
        "documentIdentity": result_identity,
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
        "revision": revision,
        "manifest": manifest,
        "identity": result_identity,
        "changed": True,
    }
