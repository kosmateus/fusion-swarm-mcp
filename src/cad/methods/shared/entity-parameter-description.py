"""Canonical parameter description with a closed, observed SDK shape."""


def _cad_entity_parameter_description(
        parameter: '_EntityFusionTypes.Parameter',
        reference: 'Mapping[str, object]'
        ) -> 'dict[str, object]':
    object_type = parameter.objectType
    if object_type not in (
            'adsk::fusion::UserParameter',
            'adsk::fusion::ModelParameter'):
        raise ValueError('Parameter description shape changed')

    if set(reference) != {'token', 'kind', 'name'}:
        raise ValueError('Parameter reference shape changed')
    token = reference.get('token')
    name = reference.get('name')
    if reference.get('kind') != 'parameter' or not isinstance(token, str) or not isinstance(name, str):
        raise ValueError('Parameter reference identity changed')

    result: dict[str, object] = dict(reference)
    result['objectType'] = object_type
    if not hasattr(parameter, 'isValid'):
        raise ValueError('Parameter description shape changed')
    is_valid = parameter.isValid
    if type(is_valid) is not bool:
        raise ValueError('Parameter validity shape changed')
    result['isValid'] = is_valid

    for key in (
            'isVisible', 'isSolid', 'isSuppressed', 'errorOrWarningMessage',
            'healthState', 'boundingBox', 'geometry', 'area', 'volume', 'length'):
        if hasattr(parameter, key):
            raise ValueError('Parameter description shape changed')

    snapshot = _cad_parameter_snapshot(parameter)
    if set(snapshot) != {
            'name', 'expression', 'unit', 'value', 'valueType', 'valueUnits',
            'comment', 'metadata'}:
        raise ValueError('Parameter snapshot shape changed')
    snapshot_name = snapshot['name']
    expression = snapshot['expression']
    unit = snapshot['unit']
    value = snapshot['value']
    value_type = snapshot['valueType']
    value_units = snapshot['valueUnits']
    comment = snapshot['comment']
    metadata = snapshot['metadata']
    if not isinstance(snapshot_name, str) or snapshot_name != name:
        raise ValueError('Parameter description identity changed')
    if not isinstance(expression, str) or not isinstance(unit, str) or not isinstance(comment, str):
        raise ValueError('Parameter snapshot value shape changed')

    expected_type = 'text' if str.lower(unit) == 'text' else 'numeric'
    if value_type != expected_type:
        raise ValueError('Parameter value type does not match its unit')
    if expected_type == 'text':
        if not isinstance(value, str) or value_units is not None:
            raise ValueError('Text parameter value shape changed')
    elif type(value) not in (int, float) or value_units != 'Fusion internal units (cm, rad, kg, s)':
        raise ValueError('Numeric parameter value shape changed')
    if (parameter.entityToken != token or parameter.name != name
            or parameter.objectType != object_type):
        raise ValueError('Parameter identity changed during description')
    result.update(snapshot)
    return result
