def _cad_basic_reference_ref_face(
        ctx: 'CadContext', entity: 'adsk.core.Base'
        ) -> 'JsonRecord':
    if entity == ctx.root:
        return _cad_basic_reference_ref_root(ctx, entity)
    if _cad_type(entity) != 'BRepFace':
        raise ValueError('Expected a face reference')

    def component_reference(component: 'adsk.fusion.Component') -> 'JsonRecord':
        if component == ctx.root:
            return _cad_basic_reference_ref_root(ctx, component)
        result: JsonRecord = {
            'token': _cad_cast('str | None', getattr(component, 'entityToken', None)),
            'kind': 'component',
            'name': _cad_cast('str | None', getattr(component, 'name', None))}
        occurrence = _cad_cast(
            'adsk.fusion.Occurrence | None',
            getattr(component, 'assemblyContext', None))
        if occurrence is not None:
            result['occurrence'] = occurrence_reference(occurrence)
        return result

    def occurrence_reference(
            occurrence: 'adsk.fusion.Occurrence') -> 'JsonRecord':
        result: JsonRecord = {
            'token': _cad_cast('str | None', getattr(occurrence, 'entityToken', None)),
            'kind': 'occurrence',
            'name': _cad_cast('str | None', getattr(occurrence, 'name', None))}
        native = _cad_cast(
            'adsk.core.Base',
            getattr(occurrence, 'nativeObject', None) or occurrence)
        owner = _cad_cast(
            'adsk.fusion.Component | None',
            getattr(native, 'component', None))
        if owner is not None:
            result['component'] = component_reference(owner)
        result['path'] = occurrence.fullPathName
        return result

    result: JsonRecord = {
        'token': _cad_cast('str | None', getattr(entity, 'entityToken', None)),
        'kind': 'face',
        'name': _cad_cast('str | None', getattr(entity, 'name', None))}
    native = _cad_cast(
        'adsk.core.Base',
        getattr(entity, 'nativeObject', None) or entity)
    body = _cad_cast(
        'adsk.fusion.BRepBody | None', getattr(native, 'body', None))
    owner = _cad_cast(
        'adsk.fusion.Component | None', getattr(body, 'parentComponent', None))
    if owner is not None:
        result['component'] = component_reference(owner)
    occurrence = _cad_cast(
        'adsk.fusion.Occurrence | None',
        getattr(entity, 'assemblyContext', None))
    if occurrence is not None:
        result['occurrence'] = occurrence_reference(occurrence)
    return result
