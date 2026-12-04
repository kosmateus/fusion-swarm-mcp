"""Canonical handler source for the public entity.list operation."""

from typing import cast as _cad_entity_list_cast


def _cad_entity_list_root_body_description(
    body: "adsk.fusion.BRepBody", reference: "dict[str, object]"
) -> "dict[str, object]":
    """Keep the canonical BRepBody description without the query-only validity guard."""
    result = dict(reference)
    result["objectType"] = body.objectType
    result["isValid"] = body.isValid
    result["isVisible"] = body.isVisible
    result["isSolid"] = body.isSolid
    box = body.boundingBox
    low, high = box.minPoint, box.maxPoint
    result["boundingBox"] = {
        "min": [float(low.x), float(low.y), float(low.z)],
        "max": [float(high.x), float(high.y), float(high.z)],
        "units": "cm",
    }
    result["area"] = {"value": float(body.area), "units": "cm^2"}
    result["volume"] = {"value": float(body.volume), "units": "cm^3"}
    return result


def entity_list_root_body(ctx: "_CadRootBodyContext") -> "dict[str, object]":
    return {
        "entities": [
            _cad_entity_list_root_body_description(body, ctx.ref(body))
            for body in _cad_entity_candidate_bodies(ctx.root)
        ]
    }


def _cad_entity_list_component_reference(
    component: "adsk.fusion.Component", root: "adsk.fusion.Component"
) -> "dict[str, object]":
    """Serialize only root/native components; refuse owner/proxy shape drift."""
    if component == root:
        return {"kind": "component", "name": "root"}
    token = getattr(component, "entityToken", None)
    if component.objectType != "adsk::fusion::Component":
        raise ValueError("Component reference shape changed")
    name = getattr(component, "name", None)
    if getattr(component, "nativeObject", None):
        raise ValueError("Component reference shape changed")
    if component.objectType != "adsk::fusion::Component":
        raise ValueError("Component reference shape changed")
    if getattr(component, "assemblyContext", None) is not None:
        raise ValueError("Component reference shape changed")
    return {
        "token": token,
        "kind": "component",
        "name": name,
    }


def _cad_entity_list_component_description(
    component: "adsk.fusion.Component", root: "adsk.fusion.Component"
) -> "dict[str, object]":
    reference = _cad_entity_list_component_reference(component, root)
    return _cad_entity_component_box_snapshot(component, reference)


def entity_list_component_root(
    ctx: "_CadDocumentContext",
) -> "dict[str, object]":
    return {
        "entities": [
            _cad_entity_list_component_description(component, ctx.root)
            for component in _cad_entities_component(ctx.design)
        ]
    }


def entity_list(ctx: "CadContext", data: "JsonObject") -> "JsonRecord":
    if not isinstance(data, dict):
        raise TypeError("Operation data must be an object")
    unknown = data.keys() - {"kind", "component", "occurrence"}
    if unknown:
        raise ValueError(
            "Missing inputs: []; unsupported inputs: %s" % sorted(unknown)
        )
    component, occurrence = ctx._scope(data)
    entities = ctx._entities
    kind = _cad_entity_list_cast("str | None", data.get("kind"))
    return {
        "entities": [
            ctx.describe(entity)
            for entity in entities(kind, component, occurrence)
        ]
    }
