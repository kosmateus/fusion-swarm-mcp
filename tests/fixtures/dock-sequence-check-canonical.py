def _dock_sequence(ctx: "CadContext", data: "JsonObject") -> "JsonRecord":
    _model_fields(data, ('schemaVersion', 'frame', 'connect'),
                  ('disconnect', 'float', 'axialTolerance', 'locatorTolerance', 'minimumSealBeforeOpen'))
    if data.get('schemaVersion') != 1 or data.get('frame') != 'component':
        raise ValueError('dock.sequence-check requires schemaVersion:1 and frame:component')
    connect_value = data['connect']
    if not isinstance(connect_value, list) or not connect_value:
        raise ValueError('connect must be a nonempty event array')
    connect = connect_value
    positions: dict[str, float] = {}
    order: list[tuple[str, float]] = []
    for event in connect:
        if not isinstance(event, dict) or 'event' not in event or 'at' not in event:
            raise ValueError('each connect event requires event and at')
        name, at = _cad_cast(str, event['event']), _seal_mm(ctx, event['at'])
        order.append((name, at))
        positions[name] = at
    if positions.get('seal-contact') is None:
        raise ValueError('connect must include a seal-contact event')
    if not any('valve-open' == e for e, _ in order):
        raise ValueError('connect must include at least one valve-open event')
    for i in range(1, len(order)):
        if order[i][1] < order[i - 1][1] - 1e-9:
            raise ValueError('connect events must be monotonic in axial position')
    seal_at = positions['seal-contact']
    valve_ats: list[tuple[str, float]] = [(event_name, at) for event_name, at in order if event_name == 'valve-open']
    nominal_margin = min(at for _, at in valve_ats) - seal_at
    axial_tolerance = _seal_mm(ctx, data.get('axialTolerance', '0 mm'))
    float_travel = _seal_mm(ctx, data.get('float', '0 mm'))
    locator_tolerance = _seal_mm(ctx, data.get('locatorTolerance', '0 mm'))
    worst_case = nominal_margin - axial_tolerance - float_travel - locator_tolerance
    minimum = _seal_mm(ctx, data.get('minimumSealBeforeOpen', '0.5 mm'))
    disconnect_value = data.get('disconnect')
    disconnect = list(reversed(connect)) if disconnect_value is None else _cad_cast("Sequence[JsonObject]", disconnect_value)
    if not isinstance(disconnect, list) or not disconnect:
        raise ValueError('disconnect must be a nonempty event array (defaults to reversed connect)')
    disconnect_records = _cad_cast("Sequence[JsonObject]", disconnect)
    disconnect_events: list[tuple[str, float]] = [
        (_cad_cast(str, event['event']), _seal_mm(ctx, event['at'])) for event in disconnect_records]
    d_seal = next((at for e, at in disconnect_events if e == 'seal-contact'), None)
    d_valve = [(e, at) for e, at in disconnect_events if e == 'valve-close' or e == 'valve-open']
    both_open = len([e for e, _ in order if e == 'valve-open']) >= 2 or 'both-valve-open' in positions
    checks: list[JsonValue] = []
    status = 'pass'
    if worst_case + 1e-9 >= minimum:
        checks.append({'check': 'seal-before-open', 'status': 'pass',
                       'nominalMargin': {'value': nominal_margin, 'units': 'mm'},
                       'worstCaseMargin': {'value': worst_case, 'units': 'mm'},
                       'required': {'value': minimum, 'units': 'mm'}})
    else:
        checks.append({'check': 'seal-before-open', 'status': 'fail',
                       'nominalMargin': {'value': nominal_margin, 'units': 'mm'},
                       'worstCaseMargin': {'value': worst_case, 'units': 'mm'},
                       'required': {'value': minimum, 'units': 'mm'}})
        status = 'fail'
    checks.append({'check': 'both-valve-open', 'status': 'pass' if both_open else 'fail',
                   'message': 'both valves open during connect' if both_open else 'second valve open not evidenced'})
    if d_seal is not None:
        first_close = min((at for e, at in d_valve), default=d_seal)
        disconnect_margin = d_seal - first_close if d_valve else None
        checks.append({'check': 'seal-after-close', 'status': 'pass' if disconnect_margin is not None and disconnect_margin >= 0 else 'unknown',
                       'margin': {'value': disconnect_margin, 'units': 'mm'} if disconnect_margin is not None else None})
    result: JsonRecord = {'connectOrder': _cad_cast("JsonValue", order),
              'disconnectOrder': _cad_cast("JsonValue", disconnect_events),
              'sealContact': {'value': seal_at, 'units': 'mm'},
              'valveOpen': [{'at': {'value': at, 'units': 'mm'}} for _, at in valve_ats],
              'sealBeforeOpenMargin': {'value': nominal_margin, 'units': 'mm'},
              'worstCaseMargin': {'value': worst_case, 'units': 'mm'},
              'float': {'value': float_travel, 'units': 'mm'},
              'axialTolerance': {'value': axial_tolerance, 'units': 'mm'},
              'locatorTolerance': {'value': locator_tolerance, 'units': 'mm'},
              'requiredMargin': {'value': minimum, 'units': 'mm'},
              'checks': checks}
    return _seal_contract(ctx, 'dock.sequence-check', result, status=status, read_only=True,
                          limitations=['Event order is resolved from declared positions; it does not certify sealing or valve function.',
                                       'Jumps and float are represented as worst-case axial/locator tolerances.'])
