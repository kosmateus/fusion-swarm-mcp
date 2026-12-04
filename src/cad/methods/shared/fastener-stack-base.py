def _fastener_stack(ctx: '_FastenerStackContext', data: 'JsonObject') -> 'JsonObject':
    stack = data.get('stack')
    part_optional_fields = (
        tuple(('id', 'material') for _ in stack)
        if isinstance(stack, list) else ())
    result, _length, _total, status, warnings = _fastener_stack_core(
        ctx, data,
        ('receptacle', 'torque', 'tool', 'chamfer', 'gap', 'material', 'process'),
        ('majorDiameter', 'pitch', 'headDiameter', 'driver', 'material'),
        part_optional_fields)
    return _fastener_contract(
        ctx, 'fastener.stack', result, status=status, warnings=warnings,
        limitations=[
            'Bottoming and access are reported only when the receptacle depth / tool diameter are declared.',
        ])
