# Frozen source: fmcad d4d5b6d127a89b9b05b325f235b4a56e478176ab.
# assets/cad/core.py and runtime/python/fmcad/adapters/fusion/assembly.py.
# These historical definitions are an offline oracle, never a CAD payload.
def _cad_require_result(result: '_CadItem | None', operation: str) -> '_CadItem':
    if result is None or result is False:
        raise RuntimeError(operation + ' failed; inspect the document for partial changes')
    return result


def _cad_fields(data: 'Mapping[str, object]', required: tuple[str, ...]=(), optional: tuple[str, ...]=()) -> None:
    missing = set(required) - data.keys()
    unknown = data.keys() - set(required) - set(optional)
    if missing or unknown:
        raise ValueError('Missing inputs: %s; unsupported inputs: %s' % (sorted(missing), sorted(unknown)))
    for key in ('confirm', 'overwrite', 'unique', 'replace', 'includeModel'):
        if key in data and type(data[key]) is not bool:
            raise ValueError(key + ' must be boolean')


def _assembly_history(ctx: "CadContext", data: "JsonObject", mode: str) -> "JsonValue":
    if mode == 'dependencies':
        return ctx.call('param.dependencies', data)
    if mode in ('edit', 'preview'):
        feature, plan = _assembly_feature_plan(ctx, data)
        changes = [{'parameter': p.name, 'before': p.expression, 'after': expression} for p, expression in plan]
        if mode == 'edit':
            for parameter, expression in plan:
                parameter.expression = expression
            if 'name' in data:
                feature.name = _assembly_fusion_cast(str, data['name'])
        return {'feature': ctx.describe(feature), 'parameters': changes, 'proposedName': data.get('name'),
                'applied': mode == 'edit', 'atomic': False, 'scope': 'feature name/model parameter expressions only; no geometry simulation or rebuild prediction'}
    if mode in ('inspect', 'suppress', 'unsuppress'):
        _cad_fields(data, ('feature',))
        feature = ctx.resolve(data['feature'], 'feature')
        if mode != 'inspect':
            if _assembly_fusion_cast(object, ctx.design.designType) != adsk.fusion.DesignTypes.ParametricDesignType:
                raise ValueError('Feature suppression requires parametric history')
            feature.isSuppressed = mode == 'suppress'
        return {'feature': ctx.describe(feature), 'parameters': [
            {'name': p.name, 'expression': p.expression, 'unit': p.unit}
            for p in _cad_items(ctx.design.allParameters) if getattr(p, 'createdBy', None) == feature]}
    if mode == 'check':
        return _assembly_history_check(ctx, data)
    _cad_fields(data)
    if mode == 'list':
        return {'features': [ctx.describe(f) for f in _cad_items(ctx.component.features)]}
    if mode == 'recompute':
        _cad_require_result(ctx.design.computeAll(), 'Recompute design')
    return _assembly_history_check(ctx, {}, recomputed=mode == 'recompute')
