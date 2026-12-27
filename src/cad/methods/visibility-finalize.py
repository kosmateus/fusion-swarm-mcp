_VISIBILITY_LIMITATIONS = [
    "Section creation/editing requires installed SectionAnalyses API; otherwise inspect/edit are blocked.",
    "Presentation restore undoes only visibility/section/camera state, never recompute or geometry.",
    "Recompute/checkHealth is a real mutation, not a read-only inspection.",
]


class _VisibilityContext:
    doc: "adsk.core.Document"
    design: "adsk.fusion.Design"
    root: "adsk.fusion.Component"
    component: "adsk.fusion.Component"
    occurrence: "adsk.fusion.Occurrence | None"
    basic_reference_aliases: "Mapping[str, str | None]"
    entities: "Callable[[str | None, adsk.fusion.Component | None, adsk.fusion.Occurrence | None], Sequence[CadEntity]]"
    resolve: "Callable[[object, str | None], CadEntity]"
    ref: "Callable[[CadEntity], JsonRecord]"
    assert_identity: "Callable[[], None]"


def _visibility_identity(ctx: "_VisibilityContext") -> "JsonRecord":
    ctx.assert_identity()
    return {
        "creationId": getattr(ctx.doc, "creationId", None),
        "name": ctx.doc.name,
    }


def _visibility_contract(
    ctx: "_VisibilityContext",
    result: "JsonRecord",
    status: str = "pass",
    read_only: bool = False,
    warnings: "list[str] | None" = None,
    limitations: "list[str] | None" = None,
) -> "JsonRecord":
    warnings_value = list(
        _cad_cast("list[str]", result.pop("warnings", warnings or []))
    )
    limitations_value = list(
        _cad_cast("list[str]", result.pop("limitations", limitations or []))
    )
    affected_value = list(
        _cad_cast("list[JsonValue]", result.pop("affected", []))
    )
    restore_errors = list(
        _cad_cast("list[JsonValue]", result.pop("restoreErrors", []))
    )
    base: "JsonRecord" = {
        "schemaVersion": 1,
        "operation": "visibility.finalize",
        "status": status,
        "success": status == "pass",
        "documentIdentity": _visibility_identity(ctx),
        "units": {"length": "cm", "angle": "rad"},
        "frame": {"space": "component", "component": ctx.ref(ctx.component)},
        "associativity": "snapshot" if read_only else "nativeProperty",
        "warnings": warnings_value,
        "method": "Public Fusion section/camera/visibility SDK with explicit availability gates (GM30)",
        "limitations": _VISIBILITY_LIMITATIONS + limitations_value,
        "provenance": {"requirement": "GM30", "source": "docs/PRESENTATION.md"},
        "affected": affected_value,
        "restoreErrors": restore_errors,
    }
    merged: "JsonRecord" = dict(base)
    merged.update(_cad_cast("Mapping[str, JsonValue]", result))
    merged["status"] = status
    merged["success"] = status == "pass"
    return merged


def _visibility_health_name(state: "object", states: "object") -> "str | None":
    if state is None:
        return None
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
            if hasattr(states, name) and getattr(states, name) == state
        ),
        "unknown",
    )


def _visibility_health_check(
    design: "adsk.fusion.Design", states: "object"
) -> "JsonRecord":
    timeline = _cad_cast(
        "adsk.fusion.Timeline | None", getattr(design, "timeline", None)
    )
    if timeline is None:
        return {"available": False, "items": [], "unhealthy": [], "warningItems": []}
    items: "list[JsonRecord]" = []
    unhealthy: "list[JsonRecord]" = []
    warning_items: "list[JsonRecord]" = []
    for index in range(timeline.count):
        item = timeline.item(index)
        state = _visibility_health_name(getattr(item, "healthState", None), states)
        row = {
            "name": item.name,
            "state": state,
            "message": getattr(item, "errorOrWarningMessage", ""),
        }
        items.append(row)
        if state == "ErrorFeatureHealthState":
            unhealthy.append(row)
        elif state == "WarningFeatureHealthState":
            warning_items.append(row)
    return {
        "available": True,
        "items": items,
        "unhealthy": unhealthy,
        "warningItems": warning_items,
    }


def _visibility_chain(entity: "CadEntity") -> "list[CadEntity]":
    chain = [entity]
    seen = {id(entity)}
    current = entity
    while True:
        parent = _cad_cast(
            "CadEntity | None", getattr(current, "assemblyContext", None)
        )
        if parent is None or id(parent) in seen:
            break
        chain.append(parent)
        seen.add(id(parent))
        current = parent
    return chain


def _visibility_snapshot(
    entities: "list[CadEntity]",
) -> "list[tuple[CadEntity, bool | None]]":
    rows: "list[tuple[CadEntity, bool | None]]" = []
    seen: "list[CadEntity]" = []
    for entity in entities:
        for target in _visibility_chain(entity):
            if not any(target is other for other in seen):
                seen.append(target)
                rows.append(
                    (
                        target,
                        _cad_cast(
                            "bool | None",
                            getattr(target, "isLightBulbOn", None),
                        ),
                    )
                )
    return rows


def _visibility_restore(
    rows: "list[tuple[CadEntity, bool | None]]",
) -> "list[JsonRecord]":
    errors: "list[JsonRecord]" = []
    for target, value in rows:
        if value is None:
            continue
        try:
            setattr(target, "isLightBulbOn", value)
        except Exception as error:
            errors.append({"type": type(error).__name__, "message": str(error)})
    return errors


class _VisibilityUnhealthyHistory(Exception):
    health: "JsonRecord"

    def __init__(self, health: "JsonRecord") -> None:
        super().__init__("Unhealthy timeline history")
        self.health = health


def visibility_finalize(
    ctx: "_VisibilityContext",
    data: "JsonObject",
    states: "object",
    to_hide: "list[CadEntity]",
    to_show: "list[CadEntity]",
) -> "JsonRecord":
    if any(key not in ("hide", "show", "recompute", "checkHealth") for key in data):
        raise ValueError("Unexpected visibility.finalize field")
    hide_refs = data.get("hide", [])
    show_refs = data.get("show", [])
    if not isinstance(hide_refs, list) or not isinstance(show_refs, list):
        raise ValueError("hide and show must be arrays")
    if not hide_refs and not show_refs:
        raise ValueError("visibility.finalize requires hide and/or show refs")
    recompute = data.get("recompute", True)
    check_health = data.get("checkHealth", True)
    if type(recompute) is not bool or type(check_health) is not bool:
        raise ValueError("recompute and checkHealth must be boolean")
    for entity in to_hide + to_show:
        if not hasattr(entity, "isLightBulbOn"):
            raise ValueError(
                "Target lacks isLightBulbOn; select bodies, occurrences, sketches, or construction geometry"
            )
    snapshot = _visibility_snapshot(to_hide + to_show)
    applied: "list[JsonValue]" = []
    recomputed = False
    health = None
    try:
        for entity in to_hide:
            setattr(entity, "isLightBulbOn", False)
            applied.append(ctx.ref(entity))
        for entity in to_show:
            setattr(entity, "isLightBulbOn", True)
            applied.append(ctx.ref(entity))
        if recompute:
            result = ctx.design.computeAll()
            if not result:
                raise RuntimeError(
                    "Recompute design failed; inspect the document for partial changes"
                )
            recomputed = True
        health = _visibility_health_check(ctx.design, states)
        healthy = not health["unhealthy"]
        if check_health and not healthy:
            raise _VisibilityUnhealthyHistory(health)
        return _visibility_contract(
            ctx,
            {
                "applied": applied,
                "hidden": [ctx.ref(entity) for entity in to_hide],
                "shown": [ctx.ref(entity) for entity in to_show],
                "recomputed": recomputed,
                "leftRequestedState": True,
                "health": health,
                "restored": False,
                "limitations": [
                    "The requested presentation state is intentionally left in place on success.",
                    "Ancestor/folder visibility is only touched for the explicitly listed entities and their occurrence parents.",
                ],
            },
            status="pass",
        )
    except BaseException as error:
        restore_errors = _visibility_restore(snapshot)
        unhealthy_rows = (
            _cad_cast("list[JsonRecord]", error.health["unhealthy"])
            if isinstance(error, _VisibilityUnhealthyHistory)
            else []
        )
        unhealthy = [
            _cad_cast("str", row["name"]) for row in unhealthy_rows
        ]
        return _visibility_contract(
            ctx,
            {
                "applied": applied,
                "restored": not bool(restore_errors),
                "restoreErrors": restore_errors,
                "health": health,
                "recomputed": recomputed,
                "error": {"type": type(error).__name__, "message": str(error)},
                "warnings": (
                    ["Unhealthy timeline history: " + ", ".join(unhealthy)]
                    if unhealthy
                    else []
                ),
            },
            status="fail",
            limitations=[
                "Presentation changes were restored; recompute/geometry were not undone.",
                "checkHealth:true reports unhealthy history as a failed control, not a silent pass.",
            ],
        )
