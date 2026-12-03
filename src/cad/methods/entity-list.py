"""Canonical handler source for the public entity.list operation."""

from typing import cast as _cad_entity_list_cast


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
