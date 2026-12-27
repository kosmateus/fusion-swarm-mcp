"""Native surface.trim adapter with explicit planning and apply phases."""

import time as _surface_trim_time
from typing import TYPE_CHECKING as _SURFACE_TRIM_TYPE_CHECKING


if _SURFACE_TRIM_TYPE_CHECKING:
    import adsk.core

    from typing import Protocol as _SURFACE_TRIM_PROTOCOL

    class _SurfaceTrimCollection(_SURFACE_TRIM_PROTOCOL):
        @property
        def count(self) -> int: ...

        def item(self, index: int, /) -> "adsk.core.Base": ...

    class _SurfaceTrimBodyCaster(_SURFACE_TRIM_PROTOCOL):
        @staticmethod
        def cast(arg: "adsk.core.Base") -> "_cad_document_fusion.BRepBody | None": ...

    class _SurfaceTrimFaceCaster(_SURFACE_TRIM_PROTOCOL):
        @staticmethod
        def cast(arg: "adsk.core.Base") -> "_cad_document_fusion.BRepFace | None": ...

    class _SurfaceTrimPlaneCaster(_SURFACE_TRIM_PROTOCOL):
        @staticmethod
        def cast(arg: "adsk.core.Base") -> "_cad_document_fusion.ConstructionPlane | None": ...

    class _SurfaceTrimCurveCaster(_SURFACE_TRIM_PROTOCOL):
        @staticmethod
        def cast(arg: "adsk.core.Base") -> "_cad_document_fusion.SketchCurve | None": ...

    class _SurfaceTrimSketchCaster(_SURFACE_TRIM_PROTOCOL):
        @staticmethod
        def cast(arg: "adsk.core.Base") -> "_cad_document_fusion.Sketch | None": ...


_SURFACE_TRIM_LIMITS = [
    "Native acceptance pending; kernel feasibility is not proven by this contract.",
    "Continuity labels requested at creation are conditions, not measurements; surface.check measures seams separately.",
    "No automatic retry, rollback, styling inference or implicit solid substitution.",
]


def _surface_trim_identity(
    doc: "_CadPinDocument",
) -> dict[str, str | None]:
    return {"creationId": doc.creationId, "name": doc.name}


def _surface_trim_assert_identity(
    doc: "_CadPinDocument", name: str, creation_id: str
) -> None:
    if (
        not bool(getattr(doc, "isValid", False))
        or doc.name != name
        or doc.creationId != creation_id
    ):
        raise RuntimeError("Pinned document identity changed during surface.trim")


def _surface_trim_items(
    collection: "_SurfaceTrimCollection",
) -> list["adsk.core.Base"]:
    return [collection.item(index) for index in range(collection.count)]


def _surface_trim_unique_tool(
    candidates: list["adsk.core.Base"], label: str
) -> "adsk.core.Base":
    unique: list["adsk.core.Base"] = []
    for candidate in candidates:
        if not any(candidate == item for item in unique):
            unique.append(candidate)
    if len(unique) != 1:
        raise ValueError(
            "%s: expected one match, found %d" % (label, len(unique))
        )
    return unique[0]


def _surface_trim_owner_body(
    body: "_cad_document_fusion.BRepBody",
    root: "_cad_document_fusion.Component",
) -> bool:
    return (
        getattr(body, "assemblyContext", None) is None
        and body.parentComponent == root
    )


def _surface_trim_owner_face(
    face: "_cad_document_fusion.BRepFace",
    root: "_cad_document_fusion.Component",
) -> bool:
    return (
        getattr(face, "assemblyContext", None) is None
        and face.body.parentComponent == root
    )


def _surface_trim_owner_plane(
    plane: "_cad_document_fusion.ConstructionPlane",
    root: "_cad_document_fusion.Component",
) -> bool:
    return (
        getattr(plane, "assemblyContext", None) is None
        and plane.component == root
    )


def _surface_trim_owner_curve(
    curve: "_cad_document_fusion.SketchCurve",
    root: "_cad_document_fusion.Component",
) -> bool:
    return (
        getattr(curve, "assemblyContext", None) is None
        and curve.parentSketch.parentComponent == root
    )


def _surface_trim_resolve_body_token(
    design: "_cad_document_fusion.Design",
    root: "_cad_document_fusion.Component",
    token: str,
) -> "adsk.core.Base":
    candidates: list["adsk.core.Base"] = []
    for entity in design.findEntityByToken(token):
        body = _cad_document_cast(
            "_SurfaceTrimBodyCaster", _cad_document_fusion.BRepBody
        ).cast(entity)
        if body is not None and _surface_trim_owner_body(body, root):
            candidates.append(body)
    return _surface_trim_unique_tool(candidates, "Entity token")


def _surface_trim_resolve_face_token(
    design: "_cad_document_fusion.Design",
    root: "_cad_document_fusion.Component",
    token: str,
) -> "adsk.core.Base":
    candidates: list["adsk.core.Base"] = []
    for entity in design.findEntityByToken(token):
        face = _cad_document_cast(
            "_SurfaceTrimFaceCaster", _cad_document_fusion.BRepFace
        ).cast(entity)
        if face is not None and _surface_trim_owner_face(face, root):
            candidates.append(face)
    return _surface_trim_unique_tool(candidates, "Entity token")


def _surface_trim_resolve_plane_token(
    design: "_cad_document_fusion.Design",
    root: "_cad_document_fusion.Component",
    token: str,
) -> "adsk.core.Base":
    candidates: list["adsk.core.Base"] = []
    for entity in design.findEntityByToken(token):
        plane = _cad_document_cast(
            "_SurfaceTrimPlaneCaster", _cad_document_fusion.ConstructionPlane
        ).cast(entity)
        if plane is not None and _surface_trim_owner_plane(plane, root):
            candidates.append(plane)
    return _surface_trim_unique_tool(candidates, "Entity token")


def _surface_trim_resolve_curve_token(
    design: "_cad_document_fusion.Design",
    root: "_cad_document_fusion.Component",
    token: str,
) -> "adsk.core.Base":
    candidates: list["adsk.core.Base"] = []
    for entity in design.findEntityByToken(token):
        curve = _cad_document_cast(
            "_SurfaceTrimCurveCaster", _cad_document_fusion.SketchCurve
        ).cast(entity)
        if curve is not None and _surface_trim_owner_curve(curve, root):
            candidates.append(curve)
    return _surface_trim_unique_tool(candidates, "Entity token")


def _surface_trim_resolve_body_name(
    root: "_cad_document_fusion.Component", name: str
) -> "adsk.core.Base":
    candidates: list["adsk.core.Base"] = []
    for entity in _surface_trim_items(root.bRepBodies):
        body = _cad_document_cast(
            "_SurfaceTrimBodyCaster", _cad_document_fusion.BRepBody
        ).cast(entity)
        if (
            body is not None
            and body.name == name
            and _surface_trim_owner_body(body, root)
        ):
            candidates.append(body)
    return _surface_trim_unique_tool(candidates, "Reference " + name)


def _surface_trim_resolve_face_name(
    root: "_cad_document_fusion.Component", name: str
) -> "adsk.core.Base":
    candidates: list["adsk.core.Base"] = []
    for body_value in _surface_trim_items(root.bRepBodies):
        body = _cad_document_cast(
            "_SurfaceTrimBodyCaster", _cad_document_fusion.BRepBody
        ).cast(body_value)
        if body is None:
            continue
        for entity in _surface_trim_items(body.faces):
            face = _cad_document_cast(
                "_SurfaceTrimFaceCaster", _cad_document_fusion.BRepFace
            ).cast(entity)
            if (
                face is not None
                and getattr(face, "name", None) == name
                and _surface_trim_owner_face(face, root)
            ):
                candidates.append(face)
    return _surface_trim_unique_tool(candidates, "Reference " + name)


def _surface_trim_resolve_plane_name(
    root: "_cad_document_fusion.Component", name: str
) -> "adsk.core.Base":
    candidates: list["adsk.core.Base"] = []
    for entity in _surface_trim_items(root.constructionPlanes):
        plane = _cad_document_cast(
            "_SurfaceTrimPlaneCaster", _cad_document_fusion.ConstructionPlane
        ).cast(entity)
        if (
            plane is not None
            and plane.name == name
            and _surface_trim_owner_plane(plane, root)
        ):
            candidates.append(plane)
    return _surface_trim_unique_tool(candidates, "Reference " + name)


def _surface_trim_resolve_curve_name(
    root: "_cad_document_fusion.Component", name: str
) -> "adsk.core.Base":
    candidates: list["adsk.core.Base"] = []
    for sketch_value in _surface_trim_items(root.sketches):
        sketch = _cad_document_cast(
            "_SurfaceTrimSketchCaster", _cad_document_fusion.Sketch
        ).cast(sketch_value)
        if sketch is None:
            continue
        for entity in _surface_trim_items(sketch.sketchCurves):
            curve = _cad_document_cast(
                "_SurfaceTrimCurveCaster", _cad_document_fusion.SketchCurve
            ).cast(entity)
            if (
                curve is not None
                and getattr(curve, "name", None) == name
                and _surface_trim_owner_curve(curve, root)
            ):
                candidates.append(curve)
    return _surface_trim_unique_tool(candidates, "Reference " + name)


def _surface_trim_tool_kind(
    entity: "adsk.core.Base", root: "_cad_document_fusion.Component"
) -> "adsk.core.Base | None":
    body = _cad_document_cast(
        "_SurfaceTrimBodyCaster", _cad_document_fusion.BRepBody
    ).cast(entity)
    if body is not None and _surface_trim_owner_body(body, root):
        return body
    face = _cad_document_cast(
        "_SurfaceTrimFaceCaster", _cad_document_fusion.BRepFace
    ).cast(entity)
    if face is not None and _surface_trim_owner_face(face, root):
        return face
    plane = _cad_document_cast(
        "_SurfaceTrimPlaneCaster", _cad_document_fusion.ConstructionPlane
    ).cast(entity)
    if plane is not None and _surface_trim_owner_plane(plane, root):
        return plane
    curve = _cad_document_cast(
        "_SurfaceTrimCurveCaster", _cad_document_fusion.SketchCurve
    ).cast(entity)
    if curve is not None and _surface_trim_owner_curve(curve, root):
        return curve
    return None


def _surface_trim_resolve_name_any(
    root: "_cad_document_fusion.Component",
    name: str,
) -> "adsk.core.Base":
    if name == "XY":
        return root.xYConstructionPlane
    if name == "XZ":
        return root.xZConstructionPlane
    if name == "YZ":
        return root.yZConstructionPlane
    candidates: list["adsk.core.Base"] = []
    for body_value in _surface_trim_items(root.bRepBodies):
        body = _cad_document_cast(
            "_SurfaceTrimBodyCaster", _cad_document_fusion.BRepBody
        ).cast(body_value)
        if body is not None and body.name == name:
            match = _surface_trim_tool_kind(body, root)
            if match is not None:
                candidates.append(match)
        if body is None:
            continue
        for face_value in _surface_trim_items(body.faces):
            face = _cad_document_cast(
                "_SurfaceTrimFaceCaster", _cad_document_fusion.BRepFace
            ).cast(face_value)
            if face is not None and getattr(face, "name", None) == name:
                match = _surface_trim_tool_kind(face, root)
                if match is not None:
                    candidates.append(match)
    for plane_value in _surface_trim_items(root.constructionPlanes):
        plane = _cad_document_cast(
            "_SurfaceTrimPlaneCaster", _cad_document_fusion.ConstructionPlane
        ).cast(plane_value)
        if plane is not None and plane.name == name:
            match = _surface_trim_tool_kind(plane, root)
            if match is not None:
                candidates.append(match)
    for sketch_value in _surface_trim_items(root.sketches):
        sketch = _cad_document_cast(
            "_SurfaceTrimSketchCaster", _cad_document_fusion.Sketch
        ).cast(sketch_value)
        if sketch is None:
            continue
        for curve_value in _surface_trim_items(sketch.sketchCurves):
            curve = _cad_document_cast(
                "_SurfaceTrimCurveCaster", _cad_document_fusion.SketchCurve
            ).cast(curve_value)
            if curve is not None and getattr(curve, "name", None) == name:
                match = _surface_trim_tool_kind(curve, root)
                if match is not None:
                    candidates.append(match)
    return _surface_trim_unique_tool(candidates, "Reference " + name)


def _surface_trim_resolve_token_any(
    design: "_cad_document_fusion.Design",
    root: "_cad_document_fusion.Component",
    token: str,
) -> "adsk.core.Base":
    candidates: list["adsk.core.Base"] = []
    for entity in design.findEntityByToken(token):
        match = _surface_trim_tool_kind(entity, root)
        if match is not None:
            candidates.append(match)
    return _surface_trim_unique_tool(candidates, "Entity token")


def _surface_trim_origin_xy(
    root: "_cad_document_fusion.Component",
) -> "adsk.core.Base":
    return root.xYConstructionPlane


def _surface_trim_origin_xz(
    root: "_cad_document_fusion.Component",
) -> "adsk.core.Base":
    return root.xZConstructionPlane


def _surface_trim_origin_yz(
    root: "_cad_document_fusion.Component",
) -> "adsk.core.Base":
    return root.yZConstructionPlane


def _surface_trim_ref(
    entity: "adsk.core.Base",
) -> dict[str, object]:
    return {
        "token": getattr(entity, "entityToken", None),
        "kind": entity.objectType.split("::")[-1],
        "name": getattr(entity, "name", None),
    }


def _surface_trim_deadline(budget_ms: int) -> float:
    return _surface_trim_time.monotonic() + budget_ms / 1000


def _surface_trim_check_budget(deadline: float) -> None:
    if _surface_trim_time.monotonic() > deadline:
        raise ValueError("Trim operation budget exceeded")


def _surface_trim_ok(result: object, operation: str) -> object:
    if result is None or result is False:
        raise RuntimeError("Fusion failed: " + operation)
    return result


def _surface_trim_cancel_plan(
    inp: "_cad_document_fusion.TrimFeatureInput",
) -> None:
    try:
        _surface_trim_ok(inp.cancel(), "TrimFeatureInput.cancel")
    except Exception as primary:
        raise RuntimeError(
            "Trim plan could not be cancelled; the native trim transaction may be left open: "
            + str(primary)
        ) from primary


def _surface_trim_contract(
    doc: "_CadPinDocument",
    payload: dict[str, object],
    expected_name: str,
    expected_creation_id: str,
    status: str = "pass",
    warnings: list[str] | None = None,
    associativity: str = "nativeExpression",
    limitations: list[str] | None = None,
) -> dict[str, object]:
    _surface_trim_assert_identity(doc, expected_name, expected_creation_id)
    return {
        "schemaVersion": 1,
        "operation": "surface.trim",
        "status": status,
        "success": status == "pass",
        "documentIdentity": _surface_trim_identity(doc),
        "units": {"length": "cm", "angle": "rad", "curvature": "1/cm"},
        "frame": {
            "space": "component",
            "component": {"kind": "component", "name": "root"},
        },
        "associativity": associativity,
        "warnings": list(warnings or []),
        "method": "Public Fusion surface feature SDK with explicit availability gates (GM08)",
        "limitations": _SURFACE_TRIM_LIMITS + list(limitations or []),
        "provenance": {"requirement": "GM08", "source": "docs/SURFACE.md"},
        "affected": [],
        **payload,
    }


def _surface_trim_blocked(
    doc: "_CadPinDocument",
    expected_name: str,
    expected_creation_id: str,
    reason: str,
) -> dict[str, object]:
    return _surface_trim_contract(
        doc,
        {},
        expected_name,
        expected_creation_id,
        status="blocked",
        warnings=[reason],
        associativity="snapshot",
        limitations=[
            "requestedRepresentation not available through the installed SDK; an explicit alternative must be chosen, none was silently substituted"
        ],
    )


def _surface_trim_plan(
    doc: "_CadPinDocument",
    features: "_cad_document_fusion.TrimFeatures",
    tool: "adsk.core.Base",
    max_items: int,
    budget_ms: int,
    expected_name: str,
    expected_creation_id: str,
) -> dict[str, object]:
    _surface_trim_assert_identity(doc, expected_name, expected_creation_id)
    deadline = _surface_trim_deadline(budget_ms)
    inp = _cad_document_cast(
        "_cad_document_fusion.TrimFeatureInput",
        _surface_trim_ok(
            features.createInput(tool), "TrimFeatures.createInput"
        ),
    )
    try:
        _surface_trim_check_budget(deadline)
        cells = _surface_trim_items(inp.bRepCells)
        rows = [
            {"index": index, "selected": bool(getattr(cell, "isSelected", False))}
            for index, cell in enumerate(cells[:max_items])
        ]
        _surface_trim_check_budget(deadline)
    except Exception:
        _surface_trim_cancel_plan(inp)
        raise
    _surface_trim_cancel_plan(inp)
    warnings = [
        "Planning started a native partial compute and cancelled it; the operation is not read-only."
    ]
    if len(cells) > max_items:
        warnings.append("Trim plan cells truncated to maxItems=%d" % max_items)
    return _surface_trim_contract(
        doc,
        {
            "plan": {
                "schemaVersion": 1,
                "operation": "surface.trim",
                "documentIdentity": _surface_trim_identity(doc),
                "tool": _surface_trim_ref(tool),
                "cells": rows,
                "cellCount": len(cells),
            }
        },
        expected_name,
        expected_creation_id,
        associativity="snapshot",
        warnings=warnings,
    )


def _surface_trim_plan_tool_matches(
    plan_tool: object, tool: "adsk.core.Base"
) -> bool:
    if not isinstance(plan_tool, dict):
        return False
    plan_tool = _cad_document_cast("dict[str, object]", plan_tool)
    reference = _surface_trim_ref(tool)
    if plan_tool.get("kind") != reference["kind"]:
        return False
    if plan_tool.get("token") != reference["token"]:
        return False
    if reference["token"] is None and plan_tool.get("name") != reference["name"]:
        return False
    return True


def _surface_trim_apply(
    doc: "_CadPinDocument",
    features: "_cad_document_fusion.TrimFeatures",
    tool: "adsk.core.Base",
    plan: object,
    remove_cells: list[int],
    name: object,
    max_items: int,
    budget_ms: int,
    expected_name: str,
    expected_creation_id: str,
) -> dict[str, object]:
    _surface_trim_assert_identity(doc, expected_name, expected_creation_id)
    if not isinstance(plan, dict):
        raise ValueError("Apply requires a reviewed plan from trim plan mode")
    plan = _cad_document_cast("dict[str, object]", plan)
    if (
        plan.get("schemaVersion") != 1
        or plan.get("operation") != "surface.trim"
        or plan.get("documentIdentity")
        != _surface_trim_identity(doc)
    ):
        raise ValueError(
            "Plan schema or document identity mismatch; replan before applying"
        )
    if not _surface_trim_plan_tool_matches(plan.get("tool"), tool):
        raise ValueError("Plan belongs to a different tool")
    plan_cells = plan.get("cells")
    cell_count = plan.get("cellCount")
    if (
        not isinstance(plan_cells, list)
        or not isinstance(cell_count, int)
        or isinstance(cell_count, bool)
    ):
        raise ValueError("Apply requires a reviewed plan from trim plan mode")
    plan_cells = _cad_document_cast("list[object]", plan_cells)
    if len(plan_cells) > cell_count:
        raise ValueError("Apply requires a reviewed plan from trim plan mode")

    deadline = _surface_trim_deadline(budget_ms)
    _surface_trim_check_budget(deadline)
    inp = _cad_document_cast(
        "_cad_document_fusion.TrimFeatureInput",
        _surface_trim_ok(
            features.createInput(tool), "TrimFeatures.createInput"
        ),
    )
    try:
        _surface_trim_check_budget(deadline)
    except Exception:
        _surface_trim_ok(inp.cancel(), "TrimFeatureInput.cancel")
        raise
    try:
        cells = _surface_trim_items(inp.bRepCells)
        if len(cells) != cell_count:
            raise ValueError(
                "Cell count changed since the plan was made; replan before applying"
            )
        if any(
            index >= len(cells) or index >= len(plan_cells)
            for index in remove_cells
        ):
            raise ValueError(
                "removeCells contains an index outside the planned cells"
            )
        for index in remove_cells:
            _surface_trim_check_budget(deadline)
            setattr(cells[index], "isSelected", True)
        _surface_trim_check_budget(deadline)
    except Exception:
        _surface_trim_ok(inp.cancel(), "TrimFeatureInput.cancel")
        raise
    feature = _cad_document_cast(
        "_cad_document_fusion.TrimFeature",
        _surface_trim_ok(features.add(inp), "surface.trim"),
    )
    if name is not None:
        if not isinstance(name, str) or not name.strip():
            raise ValueError("name must be a nonempty string")
        feature.name = name
    bodies = _surface_trim_items(feature.bodies)
    warnings = (
        ["Trim body report truncated to maxItems=%d" % max_items]
        if len(bodies) > max_items
        else []
    )
    health_state = _cad_document_cast("int", feature.healthState)
    return _surface_trim_contract(
        doc,
        {
            "feature": _surface_trim_ref(feature),
            "before": plan_cells,
            "removedCells": remove_cells,
            "bodies": [
                _surface_trim_ref(body) for body in bodies[:max_items]
            ],
            "healthState": health_state,
            "message": feature.errorOrWarningMessage,
        },
        expected_name,
        expected_creation_id,
        status="pass" if health_state == 0 else "fail",
        warnings=warnings,
        limitations=[
            "Cell identity is positional per plan; replan after any geometry change."
        ],
    )
