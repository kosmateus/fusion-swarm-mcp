def _dock_sequence_default_disconnect(
    data: "JsonObject",
) -> "Sequence[JsonObject]":
    connect = _cad_cast("Sequence[JsonObject]", data["connect"])
    return list(reversed(connect))


def _dock_sequence_explicit_disconnect(
    data: "JsonObject",
) -> "Sequence[JsonObject]":
    return _cad_cast("Sequence[JsonObject]", data["disconnect"])


def _dock_sequence_mm(
    ctx: "CadRootExpressionContext", expression: object
) -> float:
    return ctx.length(expression) * 10.0


def _dock_sequence_contract(
    ctx: "CadRootExpressionContext", result: "JsonRecord", status: str
) -> "JsonRecord":
    identity: JsonRecord | None = None
    cad_context = _cad_cast("CadContext", ctx)
    if (
        hasattr(cad_context, "doc")
        and getattr(cad_context.doc, "name", None) is not None
    ):
        identity = {
            "creationId": getattr(cad_context.doc, "creationId", None),
            "name": cad_context.doc.name,
        }
    component: JsonValue = None
    try:
        component = _cad_cast("JsonValue", ctx.ref(cad_context.root))
    except Exception:
        component = None
    return dict(
        schemaVersion=1,
        operation="dock.sequence-check",
        status=status,
        success=status == "pass",
        documentIdentity=identity,
        units={"length": "mm", "angle": "rad", "volume": "mm^3", "ratio": "1"},
        frame={"space": "component", "component": component},
        associativity="snapshot",
        warnings=[],
        method="GM15 seal geometry and seal-sequence resolution",
        limitations=[
            "Geometry is a geometric envelope; it does not certify leak-tightness, contact pressure or service life.",
            "Gland values come from declared dimensions/tolerances, never from diameter alone.",
            "Event order is resolved from declared positions; it does not certify sealing or valve function.",
            "Jumps and float are represented as worst-case axial/locator tolerances.",
        ],
        provenance={"requirement": "GM15", "source": "docs/SEALS.md"},
        affected=list(_cad_cast("Sequence[JsonValue]", result.pop("affected", []))),
        **result,
    )


def _dock_sequence_check(
    ctx: "CadRootExpressionContext",
    data: object,
    disconnect_factory: "Callable[[JsonObject], Sequence[JsonObject]]",
) -> "JsonRecord":
    if not isinstance(data, dict):
        raise ValueError("Command data must be an object")
    data = _cad_cast("JsonObject", data)
    missing = {"schemaVersion", "frame", "connect"} - data.keys()
    unknown = data.keys() - {
        "schemaVersion",
        "frame",
        "connect",
        "disconnect",
        "float",
        "axialTolerance",
        "locatorTolerance",
        "minimumSealBeforeOpen",
    }
    if missing or unknown:
        raise ValueError(
            "Missing inputs: %s; unsupported inputs: %s"
            % (sorted(missing), sorted(unknown))
        )
    if data.get("schemaVersion") != 1 or data.get("frame") != "component":
        raise ValueError(
            "dock.sequence-check requires schemaVersion:1 and frame:component"
        )
    connect_value = data["connect"]
    if not isinstance(connect_value, list) or not connect_value:
        raise ValueError("connect must be a nonempty event array")
    connect = connect_value
    positions: dict[str, float] = {}
    order: list[tuple[str, float]] = []
    for event in connect:
        if not isinstance(event, dict) or "event" not in event or "at" not in event:
            raise ValueError("each connect event requires event and at")
        name, at = _cad_cast(str, event["event"]), _dock_sequence_mm(ctx, event["at"])
        order.append((name, at))
        positions[name] = at
    if positions.get("seal-contact") is None:
        raise ValueError("connect must include a seal-contact event")
    if not any("valve-open" == event for event, _ in order):
        raise ValueError("connect must include at least one valve-open event")
    for index in range(1, len(order)):
        if order[index][1] < order[index - 1][1] - 1e-9:
            raise ValueError("connect events must be monotonic in axial position")
    seal_at = positions["seal-contact"]
    valve_ats: list[tuple[str, float]] = [
        (event_name, at) for event_name, at in order if event_name == "valve-open"
    ]
    nominal_margin = min(at for _, at in valve_ats) - seal_at
    axial_tolerance = _dock_sequence_mm(ctx, data.get("axialTolerance", "0 mm"))
    float_travel = _dock_sequence_mm(ctx, data.get("float", "0 mm"))
    locator_tolerance = _dock_sequence_mm(ctx, data.get("locatorTolerance", "0 mm"))
    worst_case = nominal_margin - axial_tolerance - float_travel - locator_tolerance
    minimum = _dock_sequence_mm(ctx, data.get("minimumSealBeforeOpen", "0.5 mm"))
    disconnect = disconnect_factory(data)
    if not isinstance(disconnect, list) or not disconnect:
        raise ValueError(
            "disconnect must be a nonempty event array (defaults to reversed connect)"
        )
    disconnect_records = _cad_cast("Sequence[JsonObject]", disconnect)
    disconnect_events: list[tuple[str, float]] = [
        (_cad_cast(str, event["event"]), _dock_sequence_mm(ctx, event["at"]))
        for event in disconnect_records
    ]
    disconnect_seal = next(
        (at for event, at in disconnect_events if event == "seal-contact"), None
    )
    disconnect_valves = [
        (event, at)
        for event, at in disconnect_events
        if event == "valve-close" or event == "valve-open"
    ]
    both_open = (
        len([event for event, _ in order if event == "valve-open"]) >= 2
        or "both-valve-open" in positions
    )
    checks: list[JsonValue] = []
    status = "pass"
    if worst_case + 1e-9 >= minimum:
        checks.append(
            {
                "check": "seal-before-open",
                "status": "pass",
                "nominalMargin": {"value": nominal_margin, "units": "mm"},
                "worstCaseMargin": {"value": worst_case, "units": "mm"},
                "required": {"value": minimum, "units": "mm"},
            }
        )
    else:
        checks.append(
            {
                "check": "seal-before-open",
                "status": "fail",
                "nominalMargin": {"value": nominal_margin, "units": "mm"},
                "worstCaseMargin": {"value": worst_case, "units": "mm"},
                "required": {"value": minimum, "units": "mm"},
            }
        )
        status = "fail"
    checks.append(
        {
            "check": "both-valve-open",
            "status": "pass" if both_open else "fail",
            "message": (
                "both valves open during connect"
                if both_open
                else "second valve open not evidenced"
            ),
        }
    )
    if disconnect_seal is not None:
        first_close = min(
            (at for _, at in disconnect_valves), default=disconnect_seal
        )
        disconnect_margin = (
            disconnect_seal - first_close if disconnect_valves else None
        )
        checks.append(
            {
                "check": "seal-after-close",
                "status": (
                    "pass"
                    if disconnect_margin is not None and disconnect_margin >= 0
                    else "unknown"
                ),
                "margin": (
                    {"value": disconnect_margin, "units": "mm"}
                    if disconnect_margin is not None
                    else None
                ),
            }
        )
    result: JsonRecord = {
        "connectOrder": _cad_cast("JsonValue", order),
        "disconnectOrder": _cad_cast("JsonValue", disconnect_events),
        "sealContact": {"value": seal_at, "units": "mm"},
        "valveOpen": [{"at": {"value": at, "units": "mm"}} for _, at in valve_ats],
        "sealBeforeOpenMargin": {"value": nominal_margin, "units": "mm"},
        "worstCaseMargin": {"value": worst_case, "units": "mm"},
        "float": {"value": float_travel, "units": "mm"},
        "axialTolerance": {"value": axial_tolerance, "units": "mm"},
        "locatorTolerance": {"value": locator_tolerance, "units": "mm"},
        "requiredMargin": {"value": minimum, "units": "mm"},
        "checks": checks,
    }
    return _dock_sequence_contract(ctx, result, status)
