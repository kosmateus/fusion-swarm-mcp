"""Frozen _CadQueryContext.describe and _cad_json at d193bf5.

The scenarios exercise the qualified Component shape only. Other entity-kind
branches are retained verbatim but their unrelated dependencies are not loaded.
"""
import enum
import math


def _cad_cast(_annotation, value):
    return value


def _cad_type(entity):
    return entity.objectType.split('::')[-1]


def _cad_kind(entity):
    return {'Component': 'component'}.get(_cad_type(entity), _cad_type(entity))


def _cad_xyz(value):
    return [float(value.x), float(value.y), float(value.z)]


def _cad_json(value):
    """Do not stringify opaque Fusion objects and pretend they are useful data."""
    if isinstance(value, enum.Enum):
        return {'name': value.name, 'value': _cad_json(_cad_cast('_EntityEnumValue', value).value)}
    if value is None or isinstance(value, (str, bool, int)):
        return value
    if isinstance(value, float):
        if not math.isfinite(value):
            raise ValueError('Non-finite value cannot be serialized')
        return value
    if isinstance(value, (list, tuple)):
        items = _cad_cast('list[object] | tuple[object, ...]', value)
        return [_cad_json(item) for item in items]
    if isinstance(value, dict):
        entries = _cad_cast('dict[object, object]', value)
        return {str(key): _cad_json(item) for key, item in entries.items()}
    entity = _cad_cast('adsk.core.Base', value)
    kind = _cad_type(entity)
    if kind in ('Point3D', 'Vector3D'):
        return {'type': kind, 'xyz': _cad_xyz(_cad_cast('adsk.core.Point3D | adsk.core.Vector3D', entity))}
    if kind == 'Matrix3D':
        matrix = _cad_cast('adsk.core.Matrix3D', entity)
        return {'type': kind, 'matrix': list(matrix.asArray())}
    if kind == 'BoundingBox3D':
        bounds = _cad_cast('adsk.core.BoundingBox3D', entity)
        return {'min': _cad_xyz(bounds.minPoint), 'max': _cad_xyz(bounds.maxPoint), 'units': 'cm'}
    raise TypeError('Unsupported serialization type: ' + kind)


def canonical_describe(self, entity):
    result = self.ref(entity)
    if _cad_kind(entity) == 'body':
        return _cad_cast(
            'JsonRecord',
            _cad_entity_native_body_snapshot(
                _cad_cast('adsk.fusion.BRepBody', entity), result))
    result['objectType'] = entity.objectType
    for key in ('isValid', 'isVisible', 'isSolid', 'isSuppressed', 'errorOrWarningMessage'):
        if hasattr(entity, key):
            result[key] = _cad_json(_cad_cast(object, getattr(entity, key)))
    if hasattr(entity, 'healthState'):
        state = _cad_cast(int, getattr(entity, 'healthState'))
        states = adsk.fusion.FeatureHealthStates
        result['healthState'] = {'value': int(state), 'name': next((n for n in
            ('HealthyFeatureHealthState', 'WarningFeatureHealthState', 'ErrorFeatureHealthState',
             'SuppressedFeatureHealthState') if hasattr(states, n) and _cad_cast(int, getattr(states, n)) == state), 'unknown')}
    if hasattr(entity, 'boundingBox'):
        bounding_box = _cad_cast('adsk.core.BoundingBox3D', getattr(entity, 'boundingBox'))
        result['boundingBox'] = _cad_json(bounding_box)
        if _cad_kind(entity) == 'profile':
            _cad_cast('JsonRecord', result['boundingBox'])['space'] = 'sketch'
    if hasattr(entity, 'geometry'):
        geometry_value = _cad_cast(object, getattr(entity, 'worldGeometry') if hasattr(entity, 'worldGeometry') else getattr(entity, 'geometry'))
        geometry = _cad_cast('adsk.core.Base | None', geometry_value)
        result['geometry'] = _cad_geometry(geometry) if geometry is not None else None
        if result['geometry'] is not None:
            result['geometry']['space'] = 'assembly' if _cad_cast('adsk.fusion.Occurrence | None', getattr(entity, 'assemblyContext', None)) else 'component local'
    for prop, unit in (('area', 'cm^2'), ('volume', 'cm^3'), ('length', 'cm')):
        if hasattr(entity, prop):
            result[prop] = {'value': float(_cad_cast('int | float', getattr(entity, prop))), 'units': unit}
    if _cad_kind(entity) == 'profile':
        profile = _cad_cast('adsk.fusion.Profile', entity)
        area = profile.areaProperties()
        result['area'] = {'value': area.area, 'units': 'cm^2'}
        _cad_cast('JsonRecord', result['area'])['accuracy'] = 'Fusion default low accuracy, approximately +/- 1%'
        result['centroid'] = {'xyz': _cad_xyz(area.centroid), 'units': 'cm', 'space': 'sketch'}
        result['loops'] = profile.profileLoops.count
        result['indexStability'] = 'Profile indices are topology-dependent; re-inspect after sketch edits'
    if _cad_kind(entity) == 'occurrence':
        result['transform'] = _cad_json(_cad_cast('object', _cad_cast('adsk.fusion.Occurrence', entity).transform2))
    if _cad_kind(entity) == 'parameter':
        result.update(_cad_parameter_info(self, _cad_cast('adsk.fusion.Parameter', entity)))
    return result
