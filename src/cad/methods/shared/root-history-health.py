from collections.abc import Callable
from typing import cast as _cad_root_history_health_cast

import adsk.fusion as _cad_root_history_health_fusion


_CAD_ROOT_HISTORY_HEALTH_KINDS = {
    "Component": "component",
    "Occurrence": "occurrence",
    "BRepBody": "body",
    "BRepFace": "face",
    "BRepEdge": "edge",
    "BRepVertex": "vertex",
    "Sketch": "sketch",
    "Profile": "profile",
    "ConstructionPlane": "plane",
    "ConstructionAxis": "axis",
    "ConstructionPoint": "point",
    "SketchPoint": "point",
    "UserParameter": "parameter",
    "ModelParameter": "parameter",
}


def _cad_root_history_health_kind(entity: object) -> str:
    name = _cad_root_history_health_cast(
        str, getattr(entity, "objectType")
    ).split("::")[-1]
    return _CAD_ROOT_HISTORY_HEALTH_KINDS.get(
        name, "feature" if name.endswith("Feature") else name
    )


def _cad_root_history_health_owner(entity: object) -> object | None:
    native = _cad_root_history_health_cast(
        object, getattr(entity, "nativeObject", None) or entity
    )
    kind = _cad_root_history_health_kind(native)
    if kind == "component":
        return native
    if kind == "occurrence":
        return _cad_root_history_health_cast(object, getattr(native, "component"))
    if kind in ("plane", "axis", "point") and hasattr(native, "component"):
        return _cad_root_history_health_cast(
            object, getattr(native, "component")
        )
    if hasattr(native, "parentComponent"):
        return _cad_root_history_health_cast(
            object, getattr(native, "parentComponent")
        )
    if hasattr(native, "body"):
        body = _cad_root_history_health_cast(object, getattr(native, "body"))
        return _cad_root_history_health_cast(object, getattr(body, "parentComponent"))
    parent_sketch = _cad_root_history_health_cast(
        object | None, getattr(native, "parentSketch", None)
    )
    if parent_sketch is not None:
        return _cad_root_history_health_cast(
            object, getattr(parent_sketch, "parentComponent")
        )
    return None


def _cad_root_history_health_ref(
    root: object, entity: object
) -> dict[str, object]:
    if entity == root:
        return {"kind": "component", "name": "root"}
    kind = _cad_root_history_health_kind(entity)
    result: dict[str, object] = {
        "token": _cad_root_history_health_cast(
            str | None, getattr(entity, "entityToken", None)
        ),
        "kind": kind,
        "name": _cad_root_history_health_cast(
            str | None, getattr(entity, "name", None)
        ),
    }
    owner = _cad_root_history_health_owner(entity)
    if owner is not None and owner != entity:
        result["component"] = _cad_root_history_health_ref(root, owner)
    occurrence = _cad_root_history_health_cast(
        object | None, getattr(entity, "assemblyContext", None)
    )
    if occurrence is not None and kind != "occurrence":
        result["occurrence"] = _cad_root_history_health_ref(root, occurrence)
    if kind == "occurrence":
        result["path"] = _cad_root_history_health_cast(
            str, getattr(entity, "fullPathName")
        )
    if kind == "profile":
        sketch = _cad_root_history_health_cast(object, getattr(entity, "parentSketch"))
        result["sketch"] = _cad_root_history_health_ref(root, sketch)
    return result


def _cad_root_history_health_key(root: object, entity: object) -> str:
    try:
        kind = _cad_root_history_health_kind(entity)
    except Exception:
        kind = None
    if kind == "parameter":
        name = getattr(entity, "name", None)
        if isinstance(name, str) and name:
            return "parameter:" + name
    try:
        reference = _cad_root_history_health_ref(root, entity)
        token = _cad_root_history_health_cast(
            str | None, reference.get("token")
        )
        if token:
            return "token:" + token
    except Exception:
        pass
    return "object:%s" % id(entity)


def _cad_root_history_health_state_name(states: object, state: object) -> str:
    names = (
        "HealthyFeatureHealthState",
        "WarningFeatureHealthState",
        "ErrorFeatureHealthState",
        "SuppressedFeatureHealthState",
    )
    return next(
        (
            name
            for name in names
            if hasattr(states, name)
            and _cad_root_history_health_cast(
                int, getattr(states, name)
            )
            == state
        ),
        "unknown",
    )


def _cad_root_history_health_items(collection: object) -> list[object]:
    count = _cad_root_history_health_cast(
        int, getattr(collection, "count")
    )
    item_at = _cad_root_history_health_cast(
        Callable[[int], object], getattr(collection, "item")
    )
    return [item_at(index) for index in range(count)]


def _cad_root_history_health_measure(
    root: object, items: list[object], states: object
) -> list[dict[str, object]]:
    seen: dict[str, str] = {}
    rows: list[dict[str, object]] = []

    def walk(item: object, path: str) -> bool:
        if _cad_root_history_health_cast(
            object, getattr(item, "isGroup", False)
        ) is True:
            group_state = _cad_root_history_health_cast(
                int | None, getattr(item, "healthState", None)
            )
            group_row: dict[str, object] = {
                "index": int(path.rsplit("/", 1)[-1]),
                "path": path,
                "name": getattr(item, "name", None),
                "isGroup": True,
                "healthState": int(group_state) if group_state is not None else None,
                "state": _cad_root_history_health_state_name(states, group_state),
                "message": getattr(item, "errorOrWarningMessage", ""),
                "suppressed": bool(getattr(item, "isSuppressed", False)),
                "rolledBack": bool(getattr(item, "isRolledBack", False)),
            }
            child_start = len(rows)
            children: list[str] = []
            count = _cad_root_history_health_cast(
                int, getattr(item, "count")
            )
            item_at = _cad_root_history_health_cast(
                Callable[[int], object], getattr(item, "item")
            )
            for child_index in range(count):
                child_path = path + "/" + str(child_index)
                if walk(item_at(child_index), child_path):
                    children.append(child_path)
            group_row["visitedChildren"] = children
            group_row["childCount"] = _cad_root_history_health_cast(
                int, getattr(item, "count")
            )
            has_children = bool(group_row.get("visitedChildren"))
            rows.insert(child_start, group_row)
            return has_children

        entity = _cad_root_history_health_cast(
            object, getattr(item, "entity", None) or item
        )
        try:
            item_owner = _cad_root_history_health_owner(entity)
        except Exception:
            item_owner = None
        key = _cad_root_history_health_key(root, entity)
        if key in seen:
            rows.append(
                {
                    "index": int(path.rsplit("/", 1)[-1]),
                    "path": path,
                    "name": getattr(item, "name", None),
                    "duplicate": True,
                    "duplicateOf": seen[key],
                }
            )
            return True
        seen[key] = path
        state = _cad_root_history_health_cast(
            int | None, getattr(item, "healthState", None)
        )
        suppressed = bool(getattr(item, "isSuppressed", False))
        row: dict[str, object] = {
            "index": int(path.rsplit("/", 1)[-1]),
            "path": path,
            "name": getattr(item, "name", None),
            "healthState": int(state) if state is not None else None,
            "state": _cad_root_history_health_state_name(states, state),
            "ownerUnknown": item_owner is None,
            "message": getattr(item, "errorOrWarningMessage", ""),
            "suppressed": suppressed,
            "rolledBack": bool(getattr(item, "isRolledBack", False)),
        }
        try:
            row["ref"] = _cad_root_history_health_ref(root, entity)
        except Exception:
            row["ref"] = None
        row["suppressedAllowed"] = False
        rows.append(row)
        return True

    for index, item in enumerate(items):
        walk(item, str(index))
    return rows


def _cad_root_history_health_passed(rows: list[dict[str, object]]) -> bool:
    for row in rows:
        if row.get("duplicate") is True:
            continue
        if row.get("isGroup") is True:
            if (
                row.get("state") not in ("HealthyFeatureHealthState", "unknown")
                or row.get("suppressed")
                or row.get("rolledBack")
            ):
                return False
            continue
        if not (
            row.get("state") == "HealthyFeatureHealthState"
            or row.get("state") == "SuppressedFeatureHealthState"
            and row.get("suppressedAllowed")
        ):
            return False
        if row.get("rolledBack"):
            return False
    return True


def _cad_root_history_health_report(
    design: object, recomputed: bool
) -> dict[str, object]:
    root = _cad_root_history_health_cast(
        object, getattr(design, "rootComponent")
    )
    timeline = _cad_root_history_health_cast(
        object, getattr(design, "timeline")
    )
    items = _cad_root_history_health_items(timeline)
    rows = _cad_root_history_health_measure(
        root, items, _cad_root_history_health_fusion.FeatureHealthStates
    )
    leaves = [
        row
        for row in rows
        if not row.get("isGroup") and not row.get("duplicate")
    ]
    unknown_leaves = sum(
        not row.get("isGroup")
        and not row.get("duplicate")
        and row.get("state") == "unknown"
        for row in rows
    )
    healthy = _cad_root_history_health_passed(rows)
    status = (
        "unknown"
        if unknown_leaves
        else "pass"
        if healthy
        else "fail"
    )
    return {
        "timeline": rows,
        "markerPosition": _cad_root_history_health_cast(
            int, getattr(timeline, "markerPosition")
        ),
        "recomputed": recomputed,
        "healthy": healthy,
        "status": status,
        "recursive": True,
        "scope": {"root": _cad_root_history_health_ref(root, root)},
        "allowSuppressed": [],
        "coverage": {
            "visitedLeaves": len(leaves),
            "unknownLeaves": unknown_leaves,
            "unvisitedChildren": 0,
        },
    }
