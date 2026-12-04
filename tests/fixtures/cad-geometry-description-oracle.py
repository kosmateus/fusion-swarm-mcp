"""Frozen _cad_geometry at 961c8a5; independent of profile selection."""

import math


def _cad_cast(_annotation, value):
    return value


def _cad_type(entity):
    return entity.objectType.split('::')[-1]


def _cad_xyz(value):
    return [float(value.x), float(value.y), float(value.z)]


def _cad_direction(value):
    if not isinstance(value, (list, tuple)):
        raise ValueError('Direction must be three finite unitless numbers')
    if len(value) != 3:
        raise ValueError('Direction must be three finite unitless numbers')
    values = []
    for item in value:
        if isinstance(item, bool) or not isinstance(item, (int, float)) or not math.isfinite(item):
            raise ValueError('Direction must be three finite unitless numbers')
        values.append(item)
    norm = math.hypot(*values)
    if norm == 0 or not math.isfinite(norm):
        raise ValueError('Direction cannot be zero or have non-finite magnitude')
    return [item / norm for item in values]


def canonical_geometry(geometry):
    result = {'type': _cad_type(geometry), 'lengthUnits': 'cm', 'angleUnits': 'rad'}
    for key in ('origin', 'center', 'normal', 'axis', 'direction', 'startPoint', 'endPoint'):
        if hasattr(geometry, key):
            result[key] = _cad_xyz(_cad_cast('adsk.core.Point3D | adsk.core.Vector3D', getattr(geometry, key)))
    for key in ('radius', 'majorRadius', 'minorRadius', 'halfAngle', 'startAngle', 'endAngle'):
        if hasattr(geometry, key):
            result[key] = float(_cad_cast('int | float', getattr(geometry, key)))
    if result['type'] in ('Point3D', 'Vector3D'):
        result['xyz'] = _cad_xyz(_cad_cast('adsk.core.Point3D | adsk.core.Vector3D', geometry))
    if result['type'] == 'Line3D':
        result['direction'] = _cad_direction([b - a for a, b in zip(_cad_cast('list[float]', result['startPoint']), _cad_cast('list[float]', result['endPoint']))])
    return result
