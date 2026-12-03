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
