def _fastener_stack(ctx: '_FastenerStackContext', data: 'JsonObject') -> 'JsonObject':
    result, _length, _total, status, warnings = _fastener_stack_core(ctx, data)
    return _fastener_contract(
        ctx, 'fastener.stack', result, status=status, warnings=warnings,
        limitations=[
            'Bottoming and access are reported only when the receptacle depth / tool diameter are declared.',
        ])
