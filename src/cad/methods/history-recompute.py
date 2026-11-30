"""Recompute the pinned design before reporting its root timeline health."""


def _history_recompute(design: "_cad_document_fusion.Design") -> None:
    result = _cad_document_cast(object, design.computeAll())
    if result is None or result is False:
        raise RuntimeError(
            "Recompute design failed; inspect the document for partial changes"
        )


def _cad_root_history_health_passed(
    rows: list[dict[str, object]],
) -> bool:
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
        if row.get("state") != "HealthyFeatureHealthState":
            return False
        if row.get("rolledBack"):
            return False
    return True
