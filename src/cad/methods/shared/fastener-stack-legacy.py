def _fastener_stack(ctx: '_FastenerStackContext', data: 'JsonObject') -> 'JsonObject':
    stack = data.get('stack')
    part_optional_fields = (
        tuple(('id', 'material') for _ in stack)
        if isinstance(stack, list) else ())
    result, length, total, status, warnings = _fastener_stack_core(
        ctx, data,
        ('receptacle', 'torque', 'tool', 'chamfer', 'gap', 'material', 'process'),
        ('majorDiameter', 'pitch', 'headDiameter', 'driver', 'material'),
        part_optional_fields)
    receptacle = data.get('receptacle')
    if receptacle is not None:
        if not isinstance(receptacle, dict):
            raise ValueError('receptacle must be an object')
        _fastener_fields(receptacle, ('kind',), ('threadLength', 'depth'))
        if receptacle['kind'] not in ('nut', 'tapped', 'insert'):
            raise ValueError('receptacle kind must be nut, tapped or insert')
        if 'threadLength' in receptacle:
            _fastener_stack_receptacle_thread(ctx, receptacle)
        if receptacle.get('kind') in ('tapped', 'insert') and 'depth' in receptacle:
            result['bottoming'] = _fastener_stack_bottoming(
                ctx, length, total, receptacle)
    tool = data.get('tool')
    if tool is not None:
        if not isinstance(tool, dict):
            raise ValueError('tool must be an object')
        result['toolAccess'] = (
            _fastener_stack_tool_recess(ctx, tool, ('length',))
            if 'recess' in tool
            else _fastener_stack_tool_plain(ctx, tool, ('length',))
        )
    return _fastener_contract(
        ctx, 'fastener.stack', result, status=status, warnings=warnings,
        limitations=[
            'Bottoming and access are reported only when the receptacle depth / tool diameter are declared.',
        ])
