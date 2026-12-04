def _fastener_stack_receptacle_nut(value: object) -> 'JsonObject':
    if not isinstance(value, dict):
        raise ValueError('receptacle must be an object')
    receptacle = _fastener_cast('JsonObject', value)
    _fastener_fields(receptacle, ('kind',), ('threadLength', 'depth'))
    if receptacle['kind'] != 'nut':
        raise ValueError('receptacle kind must be nut')
    return receptacle


def _fastener_stack_receptacle_tapped(value: object) -> 'JsonObject':
    if not isinstance(value, dict):
        raise ValueError('receptacle must be an object')
    receptacle = _fastener_cast('JsonObject', value)
    _fastener_fields(receptacle, ('kind',), ('threadLength', 'depth'))
    if receptacle['kind'] != 'tapped':
        raise ValueError('receptacle kind must be tapped')
    return receptacle


def _fastener_stack_receptacle_insert(value: object) -> 'JsonObject':
    if not isinstance(value, dict):
        raise ValueError('receptacle must be an object')
    receptacle = _fastener_cast('JsonObject', value)
    _fastener_fields(receptacle, ('kind',), ('threadLength', 'depth'))
    if receptacle['kind'] != 'insert':
        raise ValueError('receptacle kind must be insert')
    return receptacle
