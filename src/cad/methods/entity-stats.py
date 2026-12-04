"""Operation entry point for the public entity.stats query."""


def _entity_stats_without_query_references(
    ctx: "CadContext", ref: "JsonObject", kind: "str | None"
) -> "CadEntity":
    raise RuntimeError(
        "entity.stats source plan omitted query-reference resolution"
    )


def entity_stats(
    ctx: "CadContext", data: "JsonObject"
) -> "JsonRecord":
    result = _entity_query(ctx, data)[1]
    result["operation"] = "entity.stats"
    return result
