"""Query-backed entity reference resolution shared by read-only CAD consumers."""

import enum

def _cad_xyz(value: 'adsk.core.Point3D | adsk.core.Vector3D') -> list[float]:
    return [float(value.x), float(value.y), float(value.z)]


def _cad_json(value: object) -> 'JsonValue':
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


def _cad_geometry(geometry: 'adsk.core.Base') -> 'JsonRecord':
    result: JsonRecord = {'type': _cad_type(geometry), 'lengthUnits': 'cm', 'angleUnits': 'rad'}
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


def _cad_direction(value: object) -> list[float]:
    if not isinstance(value, (list, tuple)):
        raise ValueError('Direction must be three finite unitless numbers')
    items = _cad_cast('list[object] | tuple[object, ...]', value)
    if len(items) != 3:
        raise ValueError('Direction must be three finite unitless numbers')
    values: list[int | float] = []
    for item in items:
        if isinstance(item, bool) or not isinstance(item, (int, float)) or not math.isfinite(item):
            raise ValueError('Direction must be three finite unitless numbers')
        values.append(item)
    return _cad_direction_values(values)


def _cad_direction_values(values: "Sequence[int | float]") -> list[float]:
    norm = math.hypot(*values)
    if norm == 0 or not math.isfinite(norm):
        raise ValueError('Direction cannot be zero or have non-finite magnitude')
    return [item / norm for item in values]


def _cad_parameter_snapshot(parameter: '_EntityFusionTypes.Parameter') -> 'JsonRecord':
    attribute = _cad_cast('_EntityCoreTypes.Attribute | None', parameter.attributes.itemByName(_ENTITY_PARAMETER_GROUP, 'metadata'))
    is_text = parameter.unit.lower() == 'text'
    return _cad_parameter_snapshot_record(
        parameter.name, parameter.expression, parameter.unit,
        parameter.textValue if is_text else parameter.value,
        'text' if is_text else 'numeric',
        None if is_text else 'Fusion internal units (cm, rad, kg, s)',
        parameter.comment, attribute)


def _cad_parameter_numeric_snapshot(parameter: '_EntityFusionTypes.Parameter') -> 'JsonRecord':
    attribute = _cad_cast('_EntityCoreTypes.Attribute | None', parameter.attributes.itemByName(_ENTITY_PARAMETER_GROUP, 'metadata'))
    unit = parameter.unit
    return {
        'name': parameter.name,
        'expression': parameter.expression,
        'unit': unit,
        'value': parameter.value,
        'valueType': 'numeric',
        'valueUnits': 'Fusion internal units (cm, rad, kg, s)',
        'comment': parameter.comment,
        'metadata': _cad_cast('JsonValue', json.loads(attribute.value)) if attribute else {},
    }


def _cad_parameter_snapshot_record(name: 'str', expression: 'str', unit: 'str',
                                   value: 'JsonValue', value_type: 'str',
                                   value_units: 'str | None', comment: 'str',
                                   attribute: '_EntityCoreTypes.Attribute | None') -> 'JsonRecord':
    return {'name': name, 'expression': expression, 'unit': unit,
            'value': value, 'valueType': value_type, 'valueUnits': value_units,
            'comment': comment,
            'metadata': _cad_cast('JsonValue', json.loads(attribute.value)) if attribute else {}}


def _cad_parameter_info(ctx: 'CadContext', parameter: 'adsk.fusion.Parameter') -> 'JsonRecord':
    return _cad_parameter_snapshot(parameter)


_ENTITY_FRAME_GROUP = 'fmcad.frames'
_ENTITY_PARAMETER_GROUP = 'fmcad.parameter'


def _entity_input_keys(data: "Mapping[str, object]", required: tuple[str, ...]=(), optional: tuple[str, ...]=()) -> None:
    missing = set(required) - data.keys()
    unknown = data.keys() - set(required) - set(optional)
    if missing or unknown:
        raise ValueError('Missing inputs: %s; unsupported inputs: %s' % (sorted(missing), sorted(unknown)))


def _entity_fields(data: "Mapping[str, object]", required: tuple[str, ...]=(), optional: tuple[str, ...]=()) -> None:
    _entity_input_keys(data, required, optional)
    for key in ('confirm', 'overwrite', 'unique', 'replace', 'includeModel'):
        if key in data and type(data[key]) is not bool:
            raise ValueError(key + ' must be boolean')


_ENTITY_GEOMETRY_PLANE = ('Plane',)
_ENTITY_GEOMETRY_CYLINDER = ('Cylinder',)
_ENTITY_GEOMETRY_CONE = ('Cone',)
_ENTITY_GEOMETRY_SPHERE = ('Sphere',)
_ENTITY_GEOMETRY_TORUS = ('Torus',)
_ENTITY_GEOMETRY_CIRCLE = ('Circle3D', 'Arc3D')
_ENTITY_GEOMETRY_ELLIPSE = ('Ellipse3D', 'EllipticalArc3D')
_ENTITY_GEOMETRY_LINE = ('Line3D', 'InfiniteLine3D')
_ENTITY_GEOMETRY_POINT = ('Point3D',)
_ENTITY_GEOMETRY_NURBS_CURVE = ('NurbsCurve3D',)
_ENTITY_GEOMETRY_NURBS_SURFACE = ('NurbsSurface',)

_ENTITY_TYPES = {
    'plane': _ENTITY_GEOMETRY_PLANE,
    'cylinder': _ENTITY_GEOMETRY_CYLINDER,
    'cone': _ENTITY_GEOMETRY_CONE,
    'sphere': _ENTITY_GEOMETRY_SPHERE,
    'torus': _ENTITY_GEOMETRY_TORUS,
    'circle': _ENTITY_GEOMETRY_CIRCLE,
    'ellipse': _ENTITY_GEOMETRY_ELLIPSE,
    'line': _ENTITY_GEOMETRY_LINE,
    'point': _ENTITY_GEOMETRY_POINT,
    'nurbsCurve': _ENTITY_GEOMETRY_NURBS_CURVE,
    'nurbsSurface': _ENTITY_GEOMETRY_NURBS_SURFACE,
}


_ENTITY_QUERY_FIELDS = ('schemaVersion', 'kind', 'component', 'occurrence', 'scope',
                        'instances', 'frame', 'filters', 'expect', 'unique', 'groupBy')


_ENTITY_IDENTITY = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]


def _cad_context_scope(ctx: object, data: "JsonObject") -> "tuple[adsk.fusion.Component, adsk.fusion.Occurrence | None]":
    resolver = _cad_cast(
        "Callable[[JsonObject], tuple[adsk.fusion.Component, adsk.fusion.Occurrence | None]]",
        getattr(ctx, '_scope'))
    return resolver(data)


def _cad_context_proxy(ctx: object, entity: "adsk.core.Base",
                       occurrence: "adsk.fusion.Occurrence | None") -> "adsk.core.Base":
    proxy = _cad_cast(
        "Callable[[adsk.core.Base, adsk.fusion.Occurrence | None], adsk.core.Base]",
        getattr(ctx, '_proxy'))
    return proxy(entity, occurrence)


def _cad_context_entities(ctx: "CadContext", kind: "str | None",
                          component: "adsk.fusion.Component | None",
                          occurrence: "adsk.fusion.Occurrence | None") -> "Sequence[CadEntity]":
    entities = _cad_cast(
        "Callable[[str | None, adsk.fusion.Component | None, adsk.fusion.Occurrence | None], Sequence[CadEntity]]",
        getattr(ctx, '_entities'))
    return entities(kind, component, occurrence)


def _reference_query_context_resolve(
        ctx: object, reference: object, kind: str
        ) -> "adsk.core.Base":
    resolve = _cad_cast(
        "Callable[[object, str | None], adsk.core.Base]",
        getattr(ctx, 'resolve'))
    return resolve(reference, kind)


def _reference_query_context_ref(
        ctx: object, entity: "adsk.core.Base"
        ) -> "JsonRecord":
    ref = _cad_cast(
        "Callable[[adsk.core.Base], JsonRecord]", getattr(ctx, 'ref'))
    return ref(entity)


def _reference_query_context_root(ctx: object) -> "adsk.fusion.Component":
    return _cad_cast("adsk.fusion.Component", getattr(ctx, 'root'))


def _reference_query_context_design(ctx: object) -> "adsk.fusion.Design":
    return _cad_cast("adsk.fusion.Design", getattr(ctx, 'design'))


def _reference_query_context_length(ctx: object, expression: object) -> float:
    length = _cad_cast("Callable[[object], float]", getattr(ctx, 'length'))
    return length(expression)


def _reference_query_context_angle(ctx: object, expression: object) -> float:
    angle = _cad_cast("Callable[[object], float]", getattr(ctx, 'angle'))
    return angle(expression)


def _reference_query_context_point(
        ctx: object, coordinates: object
        ) -> "adsk.core.Point3D":
    point = _cad_cast(
        "Callable[[object], adsk.core.Point3D]", getattr(ctx, 'point'))
    return point(coordinates)


def _reference_query_entity_valid(entity: "adsk.core.Base") -> None:
    if getattr(entity, 'isValid', True) is False:
        raise ValueError('Invalid entity; re-query current topology')


def _reference_query_geometry(entity: "adsk.core.Base") -> object:
    geometry = getattr(entity, 'worldGeometry', None)
    if geometry is None:
        geometry = getattr(entity, 'geometry', None)
    return geometry


def _reference_query_geometry_type(entity: "adsk.core.Base") -> str | None:
    geometry = _reference_query_geometry(entity)
    if geometry is None:
        return None
    return _cad_type(_cad_cast("adsk.core.Base", geometry))


def _reference_query_geometry_member(
        entity: "adsk.core.Base", member: str
        ) -> object:
    geometry = _reference_query_geometry(entity)
    return getattr(geometry, member, None) if geometry is not None else None


def _reference_query_entity_length(
        entity: "adsk.core.Base"
        ) -> "JsonValue":
    length = getattr(entity, 'length', None)
    if length is None:
        return None
    return {'value': float(_cad_cast("int | float", length)), 'units': 'cm'}


def _reference_query_entity_bounds(
        entity: "adsk.core.Base", matrix: "Sequence[int | float]"
        ) -> "_EntityBox | None":
    bounds_value = getattr(entity, 'boundingBox', None)
    if bounds_value is None:
        return None
    bounds = _cad_cast("adsk.core.BoundingBox3D", bounds_value)
    minimum = _cad_xyz(bounds.minPoint)
    maximum = _cad_xyz(bounds.maxPoint)
    corners = [
        [x, y, z]
        for x in (minimum[0], maximum[0])
        for y in (minimum[1], maximum[1])
        for z in (minimum[2], maximum[2])
    ]
    transformed = [_entity_xyz(matrix, point) for point in corners]
    return {
        'min': [min(point[i] for point in transformed) for i in range(3)],
        'max': [max(point[i] for point in transformed) for i in range(3)],
    }


def _reference_query_entity_bounds_sketch(
        entity: "adsk.core.Base", matrix: "Sequence[int | float]"
        ) -> "_EntityBox | None":
    bounds_value = getattr(entity, 'boundingBox', None)
    if bounds_value is None:
        return None
    bounds = _cad_cast("adsk.core.BoundingBox3D", bounds_value)
    minimum = _cad_xyz(bounds.minPoint)
    maximum = _cad_xyz(bounds.maxPoint)
    sketch = _cad_cast("adsk.fusion.Sketch", entity)
    corners = [
        _entity_sketch_model_point(sketch, (x, y, z))
        for x in (minimum[0], maximum[0])
        for y in (minimum[1], maximum[1])
        for z in (minimum[2], maximum[2])
    ]
    transformed = [_entity_xyz(matrix, point) for point in corners]
    return {
        'min': [min(point[i] for point in transformed) for i in range(3)],
        'max': [max(point[i] for point in transformed) for i in range(3)],
    }


def _reference_query_entity_bounds_profile(
        entity: "adsk.core.Base", matrix: "Sequence[int | float]"
        ) -> "_EntityBox | None":
    bounds_value = getattr(entity, 'boundingBox', None)
    if bounds_value is None:
        return None
    bounds = _cad_cast("adsk.core.BoundingBox3D", bounds_value)
    minimum = _cad_xyz(bounds.minPoint)
    maximum = _cad_xyz(bounds.maxPoint)
    profile = _cad_cast("adsk.fusion.Profile", entity)
    sketch = _cad_cast("adsk.fusion.Sketch", profile.parentSketch)
    corners = [
        _entity_sketch_model_point(sketch, (x, y, z))
        for x in (minimum[0], maximum[0])
        for y in (minimum[1], maximum[1])
        for z in (minimum[2], maximum[2])
    ]
    transformed = [_entity_xyz(matrix, point) for point in corners]
    return {
        'min': [min(point[i] for point in transformed) for i in range(3)],
        'max': [max(point[i] for point in transformed) for i in range(3)],
    }


def _reference_query_entity_vector(
        entity: "adsk.core.Base", matrix: "Sequence[int | float]",
        first: str, second: str | None = None,
        third: str | None = None
        ) -> "list[int | float] | None":
    value = _reference_query_geometry_member(entity, first)
    if value is None and second is not None:
        value = _reference_query_geometry_member(entity, second)
    if value is None and third is not None:
        value = _reference_query_geometry_member(entity, third)
    if value is None:
        return None
    return _cad_direction(_entity_xyz(
        matrix, _cad_xyz(_cad_cast(
            "adsk.core.Point3D | adsk.core.Vector3D", value)), True))


def _reference_query_entity_position(
        entity: "adsk.core.Base",
        matrix: "Sequence[int | float]",
        bounds_reader: "Callable[[adsk.core.Base, Sequence[int | float]], _EntityBox | None]"
        ) -> "list[int | float] | None":
    value = None
    for member in ('origin', 'center', 'xyz', 'startPoint'):
        value = _reference_query_geometry_member(entity, member)
        if value is not None:
            break
    if value is None:
        bounds = bounds_reader(entity, matrix)
        if bounds is None:
            return None
        return [
            (low + high) / 2
            for low, high in zip(bounds['min'], bounds['max'])
        ]
    return _entity_xyz(
        matrix, _cad_xyz(_cad_cast(
            "adsk.core.Point3D | adsk.core.Vector3D", value)))


if _CAD_TYPE_CHECKING:
    import adsk.core as _EntityCoreTypes
    import adsk.fusion as _EntityFusionTypes
    from typing import Iterable, Literal, NotRequired as _EntityNotRequired, Protocol as _EntityProtocol, TypedDict as _EntityTypedDict

    class _EntityEnumValue(_EntityProtocol):
        @property
        def value(self) -> object: ...

    class _EntityAttributeValue(_EntityProtocol):
        @property
        def value(self) -> str: ...

    class _CadAttributes(_EntityProtocol):
        def itemByName(self, groupName: str, name: str, /) -> _EntityAttributeValue | None: ...

    class _EntityBox(_EntityTypedDict):
        min: list[float]
        max: list[float]
        mode: _EntityNotRequired[Literal['inside', 'intersects']]

    class _EntityQuantity(_EntityTypedDict):
        value: int | float
        units: str

    class _EntityGeometry(_EntityTypedDict, total=False):
        type: str
        origin: list[float]
        center: list[float]
        startPoint: list[float]
        endPoint: list[float]
        xyz: list[float]
        axis: list[float]
        normal: list[float]
        direction: list[float]
        radius: float
        space: str
        frame: JsonRecord
        directionUnits: str
        lengthUnits: str
        angleUnits: str
        majorRadius: float
        minorRadius: float
        halfAngle: float
        startAngle: float
        endAngle: float

    class _EntityAttributePredicate(_EntityTypedDict):
        group: str
        name: str
        value: str
        owner: Literal['native', 'proxy', 'occurrence']

    class _EntityLevel(_EntityTypedDict):
        axis: Literal['x', 'y', 'z']
        value: tuple[int | float | None, int | float | None]
        at: _EntityNotRequired[Literal['min', 'max', 'center']]

    class _EntityAdjacency(_EntityTypedDict):
        kind: Literal['body', 'face', 'edge', 'vertex']
        filters: "_EntityNormalizedFilters"
        expect: tuple[int | float | None, int | float | None]
        refs: _EntityNotRequired[list[adsk.core.Base]]

    class _EntityNormalizedFilters(_EntityTypedDict):
        tolerance: float
        angleTolerance: float
        name: _EntityNotRequired[str]
        geometry: _EntityNotRequired[str]
        radius: _EntityNotRequired[tuple[int | float | None, int | float | None]]
        length: _EntityNotRequired[tuple[int | float | None, int | float | None]]
        axis: _EntityNotRequired[list[float]]
        position: _EntityNotRequired[list[float]]
        bbox: _EntityNotRequired[_EntityBox]
        level: _EntityNotRequired[_EntityLevel]
        adjacency: _EntityNotRequired[_EntityAdjacency]
        attributes: _EntityNotRequired[list[_EntityAttributePredicate]]

def _entity_matrix(values: "Iterable[object]") -> list[int | float]:
    values = list(values)
    if len(values) != 16 or any(
            type(v) not in (int, float) or not math.isfinite(_cad_cast("int | float", v))
            for v in values):
        raise ValueError('Frame requires a finite 4x4 rigid matrix')
    values = _cad_cast("list[int | float]", values)
    columns: list[list[int | float]] = [[values[4 * r + c] for r in range(3)] for c in range(3)]
    dot: Callable[[Sequence[int | float], Sequence[int | float]], int | float] = lambda a, b: sum(x * y for x, y in zip(a, b))
    det = (columns[0][0] * (columns[1][1] * columns[2][2] - columns[1][2] * columns[2][1])
           - columns[1][0] * (columns[0][1] * columns[2][2] - columns[0][2] * columns[2][1])
           + columns[2][0] * (columns[0][1] * columns[1][2] - columns[0][2] * columns[1][1]))
    if (any(abs(dot(a, b) - (1 if i == j else 0)) > 1e-8
            for i, a in enumerate(columns) for j, b in enumerate(columns))
            or abs(det - 1) > 1e-8 or any(abs(a - b) > 1e-8 for a, b in zip(values[12:], [0, 0, 0, 1]))):
        raise ValueError('Scaled, reflected, or non-rigid frames are unsupported')
    return values


def _entity_multiply(a: "Sequence[int | float]", b: "Sequence[int | float]") -> list[int | float]:
    return [sum(a[4 * r + k] * b[4 * k + c] for k in range(4)) for r in range(4) for c in range(4)]


def _entity_inverse(m: "Sequence[int | float]") -> list[int | float]:
    out = _cad_cast("list[int | float]", list(_ENTITY_IDENTITY))
    for r in range(3):
        for c in range(3):
            out[4 * r + c] = m[4 * c + r]
        out[4 * r + 3] = -sum(m[4 * c + r] * m[4 * c + 3] for c in range(3))
    return out


def _entity_linear_row(m: "Sequence[int | float]", xyz: "Sequence[int | float]", r: int) -> int | float:
    return sum(m[4 * r + c] * xyz[c] for c in range(3))


def _entity_point_xyz(m: "Sequence[int | float]", xyz: "Sequence[int | float]") -> list[int | float]:
    return [_entity_linear_row(m, xyz, r) + m[4 * r + 3] for r in range(3)]


def _entity_vector_xyz(m: "Sequence[int | float]", xyz: "Sequence[int | float]") -> list[int | float]:
    return [_entity_linear_row(m, xyz, r) for r in range(3)]


def _entity_xyz(m: "Sequence[int | float]", xyz: "Sequence[int | float]", vector: bool = False) -> list[int | float]:
    return _entity_vector_xyz(m, xyz) if vector else _entity_point_xyz(m, xyz)


def _entity_occurrence_matrix(ctx: object, occurrence: "adsk.fusion.Occurrence") -> list[int | float]:
    # root.allOccurrences supplies root-qualified proxies. transform2 includes
    # occurrence overrides; reconstructing from native definitions loses them.
    result: list[int | float] = list(_ENTITY_IDENTITY)
    parts = occurrence.fullPathName.split('+')
    all_occurrences = _cad_items(
        _reference_query_context_root(ctx).allOccurrences)
    for depth in range(1, len(parts) + 1):
        path = '+'.join(parts[:depth])
        item = _cad_unique([o for o in all_occurrences if o.fullPathName == path], 'Occurrence path ' + path)
        result = _entity_matrix(item.transform2.asArray())
    return result


def _entity_owner_matrix(ctx: object, owner: "adsk.fusion.Component | None",
                         occurrence: "adsk.fusion.Occurrence | None" = None) -> list[int | float]:
    root = _reference_query_context_root(ctx)
    if owner == root or owner is None:
        return _cad_cast("list[int | float]", list(_ENTITY_IDENTITY))
    if occurrence is None:
        occurrence = _cad_unique([o for o in _cad_items(root.allOccurrences) if o.component == owner],
                                 'Frame conversion requires an explicit occurrence')
    if occurrence.component != owner:
        raise ValueError('Frame occurrence and component disagree')
    return _entity_occurrence_matrix(ctx, occurrence)


def _entity_sketch_model_point(sketch: "adsk.fusion.Sketch",
                               coordinates: "tuple[int | float, int | float, int | float]") -> list[int | float]:
    point = adsk.core.Point3D.create(*coordinates)
    if point is None:
        raise ValueError('Fusion could not create a sketch-frame point')
    return _cad_xyz(sketch.sketchToModelSpace(point))


def _entity_object(value: object, label: str) -> dict[str, object]:
    if not isinstance(value, dict):
        raise ValueError(label + ' must be an object')
    entries = _cad_cast("dict[object, object]", value)
    if any(not isinstance(key, str) for key in entries):
        raise ValueError(label + ' keys must be strings')
    return _cad_cast("dict[str, object]", entries)


def _entity_json_object(value: "JsonValue", label: str) -> "JsonObject":
    return _cad_cast("JsonObject", _entity_object(value, label))


def _entity_vector(value: "JsonValue", label: str) -> list[float]:
    if not isinstance(value, (list, tuple)) or len(value) != 3:
        raise ValueError(label + ' must contain three numeric values')
    result: list[float] = []
    for item in value:
        if isinstance(item, bool) or not isinstance(item, (int, float)):
            raise ValueError(label + ' must contain three finite numeric values')
        if not math.isfinite(item):
            raise ValueError(label + ' must contain three finite numeric values')
        result.append(float(item))
    return result


def _entity_geometry(value: "JsonValue") -> "_EntityGeometry":
    if value is None:
        return {}
    geometry = _entity_json_object(value, 'geometry')
    geometry_type = geometry.get('type')
    if not isinstance(geometry_type, str):
        raise ValueError('geometry type must be text')
    for key in ('origin', 'center', 'startPoint', 'endPoint', 'xyz', 'axis', 'normal', 'direction'):
        if key in geometry:
            geometry[key] = _entity_vector(geometry[key], 'geometry ' + key)
    for key in ('radius', 'majorRadius', 'minorRadius', 'halfAngle', 'startAngle', 'endAngle'):
        if key in geometry:
            number = geometry[key]
            if isinstance(number, bool) or not isinstance(number, (int, float)) or not math.isfinite(number):
                raise ValueError('geometry ' + key + ' must be finite and numeric')
            geometry[key] = float(number)
    if 'frame' in geometry:
        geometry['frame'] = _entity_json_object(geometry['frame'], 'geometry frame')
    for key in ('space', 'directionUnits', 'lengthUnits', 'angleUnits'):
        if key in geometry and not isinstance(geometry[key], str):
            raise ValueError('geometry ' + key + ' must be text')
    return _cad_cast("_EntityGeometry", geometry)


def _entity_bounds(value: "JsonValue", label: str = 'boundingBox') -> "_EntityBox":
    bounds = _entity_json_object(value, label)
    minimum, maximum = bounds.get('min'), bounds.get('max')
    if minimum is None or maximum is None:
        raise ValueError(label + ' requires min and max')
    return {'min': _entity_vector(minimum, label + ' min'),
            'max': _entity_vector(maximum, label + ' max')}


def _entity_quantity(value: "JsonValue", label: str) -> "_EntityQuantity":
    quantity = _entity_json_object(value, label)
    _entity_fields(quantity, ('value', 'units'), ('accuracy',))
    amount, units = quantity['value'], quantity['units']
    if isinstance(amount, bool) or not isinstance(amount, (int, float)) or not math.isfinite(amount):
        raise ValueError(label + ' value must be finite and numeric')
    if not isinstance(units, str):
        raise ValueError(label + ' units must be text')
    return {'value': amount, 'units': units}


def _entity_frame_target(ctx: object, frame: "JsonValue") -> tuple["adsk.fusion.Component", "adsk.fusion.Occurrence | None", list[int | float], "JsonRecord"]:
    if not isinstance(frame, dict):
        raise ValueError('frame must be context, component, root, or a frame descriptor')
    frame = _entity_json_object(frame, 'frame')
    local = _cad_cast("list[int | float]", list(_ENTITY_IDENTITY))
    if 'sketch' in frame:
        _entity_fields(frame, ('sketch',))
        sketch = _reference_query_context_resolve(
            ctx, frame['sketch'], 'sketch')
        native = _cad_cast("adsk.fusion.Sketch", getattr(sketch, 'nativeObject', None) or sketch)
        points = [_entity_sketch_model_point(native, p)
                  for p in ((0, 0, 0), (1, 0, 0), (0, 1, 0), (0, 0, 1))]
        local = [points[c + 1][r] - points[0][r] if c < 3 else points[0][r]
                 for r in range(3) for c in range(4)] + [0, 0, 0, 1]
        component = _cad_owner(sketch)
        if component is None:
            raise ValueError('Sketch frame has no owning component')
        target_occurrence = _cad_cast("adsk.fusion.Occurrence | None", getattr(sketch, 'assemblyContext', None))
        local = _entity_matrix(local)
        label: JsonRecord = {
            'kind': 'sketch',
            'ref': _reference_query_context_ref(ctx, sketch)}
    else:
        _entity_fields(frame, optional=('component', 'occurrence', 'datum'))
        if not frame:
            raise ValueError('Empty frame descriptor')
        component, target_occurrence = _cad_context_scope(ctx, frame)
        label = {
            'kind': 'occurrence' if target_occurrence else 'component',
            'ref': _reference_query_context_ref(
                ctx, target_occurrence or component)}
        if 'datum' in frame:
            datum_name = frame['datum']
            if not isinstance(datum_name, str):
                raise ValueError('datum must be a frame name')
            attribute = _cad_cast("adsk.core.Attribute | None", component.attributes.itemByName(_ENTITY_FRAME_GROUP, datum_name))
            if attribute is None:
                raise ValueError('Unknown named datum frame: ' + datum_name)
            stored_value = _cad_cast("JsonValue", json.loads(attribute.value))
            if not isinstance(stored_value, dict) or 'matrix' not in stored_value:
                raise ValueError('Stored datum frame is malformed')
            stored = _entity_json_object(stored_value, 'Stored datum frame')
            matrix = stored['matrix']
            if not isinstance(matrix, list):
                raise ValueError('Stored datum frame matrix must be an array')
            local = _entity_matrix(_cad_cast("list[object]", matrix))
            label.update(kind='datum', name=datum_name)
    return component, target_occurrence, local, label


def _entity_frame(ctx: object, frame: "str | JsonObject", owner: "adsk.fusion.Component | None",
                  occurrence: "adsk.fusion.Occurrence | None") -> tuple[list[int | float], "JsonRecord"]:
    if frame == 'context':
        frame = 'root' if occurrence is not None else 'component'
    if frame == 'component':
        return _cad_cast("list[int | float]", list(_ENTITY_IDENTITY)), {
            'kind': 'component',
            'ref': _reference_query_context_ref(
                ctx, owner or _reference_query_context_root(ctx))}
    if frame == 'root':
        root = _reference_query_context_root(ctx)
        return _entity_owner_matrix(ctx, owner, occurrence), {
            'kind': 'root',
            'ref': _reference_query_context_ref(ctx, root)}
    component, target_occurrence, local, label = _entity_frame_target(ctx, frame)
    if component == owner and (target_occurrence is None or target_occurrence == occurrence):
        # Same-definition local conversion does not need an arbitrary placement.
        return _entity_inverse(local), label
    source = _entity_owner_matrix(ctx, owner, occurrence)
    target = _entity_multiply(_entity_owner_matrix(ctx, component, target_occurrence), local)
    return _entity_multiply(_entity_inverse(target), source), label


def _entity_interval_limits(value: object, label: str,
                            scalar: "Callable[[object], int | float]") -> tuple[int | float | None, int | float | None]:
    if isinstance(value, dict):
        entries = _entity_object(_cad_cast(object, value), label + ' interval')
        _entity_input_keys(entries, optional=('min', 'max'))
        if not entries:
            raise ValueError(label + ' interval cannot be empty')
        low = scalar(entries['min']) if 'min' in entries else None
        high = scalar(entries['max']) if 'max' in entries else None
    else:
        low = high = scalar(value)
    if low is not None and high is not None and low > high:
        raise ValueError(label + ' interval min exceeds max')
    return low, high


def _entity_count(value: object, label: str) -> int:
    if type(value) is not int or value < 0:
        raise ValueError(label + ' requires nonnegative integer counts')
    return value


def _entity_count_interval_exact(value: object, label: str) -> tuple[int, int]:
    number = _entity_count(value, label)
    return number, number


def _entity_count_interval_entries(value: object, label: str,
                                   keys: tuple[str, ...]) -> dict[str, object]:
    entries = _entity_object(value, label + ' interval')
    _entity_input_keys(entries, required=keys)
    return entries


def _entity_count_interval_min(value: object, label: str) -> tuple[int, None]:
    entries = _entity_count_interval_entries(value, label, ('min',))
    return _entity_count(entries['min'], label), None


def _entity_count_interval_max(value: object, label: str) -> tuple[None, int]:
    entries = _entity_count_interval_entries(value, label, ('max',))
    return None, _entity_count(entries['max'], label)


def _entity_count_interval_bounds(value: object, label: str) -> tuple[int, int]:
    entries = _entity_count_interval_entries(value, label, ('min', 'max'))
    low = _entity_count(entries['min'], label)
    high = _entity_count(entries['max'], label)
    if low > high:
        raise ValueError(label + ' interval min exceeds max')
    return low, high


def _entity_count_interval(value: object, label: str) -> tuple[int | None, int | None]:
    if not isinstance(value, dict):
        return _entity_count_interval_exact(value, label)
    mapping = _cad_cast("dict[object, object]", value)
    if 'min' in mapping:
        if 'max' in mapping:
            return _entity_count_interval_bounds(mapping, label)
        return _entity_count_interval_min(mapping, label)
    if 'max' in mapping:
        return _entity_count_interval_max(mapping, label)
    entries = _entity_object(mapping, label + ' interval')
    _entity_input_keys(entries, optional=('min', 'max'))
    raise ValueError(label + ' interval cannot be empty')


def _entity_interval(ctx: "CadContext", value: "JsonValue", label: str,
                     count: bool = False, signed: bool = False) -> tuple[int | float | None, int | float | None]:
    if count:
        return _entity_count_interval(value, label)

    def scalar(v: object) -> float:
        number = ctx.length(v)
        if not signed and number < 0:
            raise ValueError(label + ' cannot be negative')
        return number
    return _entity_interval_limits(value, label, scalar)


def _entity_attribute_filters(value: "JsonValue") -> list["_EntityAttributePredicate"]:
    if not isinstance(value, list) or not value:
        raise ValueError('filters.attributes must be a nonempty array')
    entries = value
    predicates: list[_EntityAttributePredicate] = []
    for entry in entries:
        predicate = _entity_json_object(entry, 'attribute predicate')
        _entity_fields(predicate, ('group', 'name', 'value', 'owner'))
        for key in ('group', 'name'):
            text = predicate[key]
            if not isinstance(text, str) or not text.strip():
                raise ValueError('attribute ' + key + ' must be nonempty text')
        if not isinstance(predicate['value'], str):
            raise ValueError('attribute value must be text')
        owner = predicate['owner']
        if not isinstance(owner, str) or owner not in ('native', 'proxy', 'occurrence'):
            raise ValueError('attribute owner must be native, proxy, or occurrence')
        predicate['owner'] = owner
        predicates.append(_cad_cast("_EntityAttributePredicate", dict(predicate)))
    return predicates


def _entity_attribute_owner(entity: "adsk.core.Base", owner: str) -> "adsk.core.Base | None":
    if owner == 'native':
        native = _cad_cast("adsk.core.Base | None", getattr(entity, 'nativeObject', None))
        if native is not None:
            return native
        context = _cad_cast("adsk.fusion.Occurrence | None", getattr(entity, 'assemblyContext', None))
        return None if context is not None else entity
    if owner == 'proxy':
        context = _cad_cast("adsk.fusion.Occurrence | None", getattr(entity, 'assemblyContext', None))
        return entity if context is not None else None
    if _cad_type(entity) == 'Occurrence':
        return entity
    return _cad_cast("adsk.fusion.Occurrence | None", getattr(entity, 'assemblyContext', None))


def _entity_attribute_reasons(entity: "adsk.core.Base", predicates: "Sequence[_EntityAttributePredicate]") -> list[str]:
    reasons: list[str] = []
    for predicate in predicates:
        group, name, expected = predicate['group'], predicate['name'], predicate['value']
        target = _entity_attribute_owner(entity, predicate['owner'])
        attributes = _cad_cast("_CadAttributes | None", getattr(target, 'attributes', None)) if target is not None else None
        attribute = attributes.itemByName(group, name) if attributes is not None else None
        label = group + '/' + name
        if attribute is None:
            reasons.append('attribute missing: ' + label)
        elif attribute.value != expected:
            reasons.append('attribute value mismatch: ' + label)
    return reasons


def _entity_attribute_occurrence_context(data: "JsonObject", predicates: "Sequence[_EntityAttributePredicate]") -> None:
    if not any(predicate['owner'] in ('proxy', 'occurrence') for predicate in predicates):
        return
    scope = data.get('scope', {})
    if not isinstance(scope, dict):
        return  # Let the query scope validator provide the structural error.
    scope = _entity_json_object(scope, 'scope')
    has_occurrence = ('occurrence' in data or 'occurrence' in scope or
                      any(isinstance(scope.get(key), dict) and
                          'occurrence' in _entity_json_object(scope[key], key)
                          for key in ('body', 'feature')))
    if data.get('kind') == 'component':
        raise ValueError('proxy and occurrence attribute predicates are not valid for component candidates')
    if not has_occurrence and not data.get('instances', False) and data.get('kind', 'face') != 'occurrence':
        raise ValueError('proxy and occurrence attribute predicates require an occurrence scope, kind:occurrence, or instances:true')


def _entity_attribute_predicates(filters: "_EntityNormalizedFilters") -> list["_EntityAttributePredicate"]:
    predicates = list(filters.get('attributes', []))
    adjacency = filters.get('adjacency')
    if adjacency is not None:
        predicates.extend(_entity_attribute_predicates(adjacency['filters']))
    return predicates


def _entity_in(value: int | float | None, interval: tuple[int | float | None, int | float | None], tolerance: float = 0) -> bool:
    return value is not None and (interval[0] is None or value >= interval[0] - tolerance) and (interval[1] is None or value <= interval[1] + tolerance)


def _entity_name_filter(value: object) -> str:
    if not isinstance(value, str):
        raise ValueError('name filter must be text')
    return value


def _entity_name_matches(name: object, expected: str) -> bool:
    return name == expected


def _entity_name_reasons(name: object, expected: str) -> list[str]:
    return [] if _entity_name_matches(name, expected) else ['name']


def _entity_geometry_filter(value: object, supported: "Sequence[str]") -> str:
    if not isinstance(value, str) or value not in supported:
        raise ValueError('Unsupported geometry type')
    return value


def _entity_geometry_type_reasons(actual: object, allowed: "Sequence[str]") -> list[str]:
    return [] if actual in allowed else ['geometry']


def _reference_query_filter_fields(value: "JsonValue") -> "JsonObject":
    filters = _entity_json_object(value, 'filters')
    allowed = ('name', 'geometry', 'radius', 'length', 'axis', 'position',
               'bbox', 'level', 'adjacency', 'tolerance', 'angleTolerance',
               'attributes')
    unsupported = set(filters) - set(allowed)
    if unsupported:
        raise ValueError('Unsupported geometry filters: ' + ', '.join(sorted(unsupported)))
    return filters


def _reference_query_filter_name(value: object) -> str:
    return _entity_name_filter(value)


def _reference_query_filter_attributes(value: "JsonValue") -> list["_EntityAttributePredicate"]:
    return _entity_attribute_filters(value)


def _reference_query_filter_geometry(
        value: object, supported: "Sequence[str]") -> str:
    return _entity_geometry_filter(value, supported)


def _reference_query_filter_geometry_expected(
        value: object, expected: str) -> str:
    if not isinstance(value, str) or value != expected:
        raise ValueError('Unsupported geometry type')
    return value


def _reference_query_filter_nonnegative_interval(
        ctx: object, value: object, label: str
        ) -> tuple[int | float | None, int | float | None]:
    def scalar(item: object) -> float:
        number = _reference_query_context_length(ctx, item)
        if number < 0:
            raise ValueError(label + ' cannot be negative')
        return number
    return _entity_interval_limits(value, label, scalar)


def _reference_query_filter_signed_interval(
        ctx: object, value: object, label: str
        ) -> tuple[int | float | None, int | float | None]:
    return _entity_interval_limits(
        value, label, lambda item: _reference_query_context_length(ctx, item))


def _reference_query_filter_tolerance(
        ctx: object, value: object) -> float:
    return _reference_query_context_length(ctx, value)


def _reference_query_filter_angle_tolerance(
        ctx: object, value: object) -> float:
    return _reference_query_context_angle(ctx, value)


def _reference_query_filter_validate_tolerances(
        tolerance: float, angle_tolerance: float) -> None:
    if tolerance < 0 or not 0 <= angle_tolerance <= math.pi / 2:
        raise ValueError('Tolerances must be nonnegative; angleTolerance must be at most 90 deg')


def _reference_query_filter_axis(value: object) -> list[float]:
    return _cad_direction(value)


def _reference_query_filter_position(
        ctx: object, value: object) -> list[float]:
    return _cad_xyz(_reference_query_context_point(ctx, value))


def _reference_query_filter_bbox(
        ctx: object, value: "JsonValue") -> "_EntityBox":
    box = _entity_json_object(value, 'bbox')
    _entity_fields(box, ('min', 'max'), ('mode',))
    mode = box.get('mode', 'inside')
    if not isinstance(mode, str) or mode not in ('inside', 'intersects'):
        raise ValueError('bbox mode must be inside or intersects')
    minimum = _cad_xyz(_reference_query_context_point(ctx, box['min']))
    maximum = _cad_xyz(_reference_query_context_point(ctx, box['max']))
    if any(low > high for low, high in zip(minimum, maximum)):
        raise ValueError('bbox min exceeds max')
    normalized: _EntityBox = {'min': minimum, 'max': maximum}
    if 'mode' in box:
        normalized['mode'] = mode
    return normalized


def _reference_query_filter_level(
        ctx: object, value: "JsonValue") -> "_EntityLevel":
    level = _entity_json_object(value, 'level')
    _entity_fields(level, ('axis', 'value'), ('at',))
    axis = level['axis']
    at = level.get('at', 'center')
    if (not isinstance(axis, str) or axis not in ('x', 'y', 'z')
            or not isinstance(at, str) or at not in ('min', 'max', 'center')):
        raise ValueError('level requires axis x/y/z and at min/max/center')
    return {
        'axis': axis,
        'at': at,
        'value': _reference_query_filter_signed_interval(ctx, level['value'], 'level'),
    }


def _reference_query_filter_adjacency_fields(
        value: "JsonValue"
        ) -> "tuple[Literal['body', 'face', 'edge', 'vertex'], JsonObject]":
    adjacency = _entity_json_object(value, 'adjacency')
    _entity_fields(adjacency, ('kind',), ('filters', 'expect', 'refs'))
    kind = adjacency['kind']
    if not isinstance(kind, str) or kind not in ('body', 'face', 'edge', 'vertex'):
        raise ValueError('Adjacency kind must be body, face, edge, or vertex')
    return kind, adjacency


def _reference_query_filter_name_reasons(name: object, expected: str) -> list[str]:
    return _entity_name_reasons(name, expected)


def _reference_query_filter_attributes_reasons(
        entity: "adsk.core.Base",
        predicates: "Sequence[_EntityAttributePredicate]") -> list[str]:
    return _entity_attribute_reasons(entity, predicates)


def _reference_query_filter_geometry_reasons(
        actual: object, allowed: "Sequence[str]") -> list[str]:
    return _entity_geometry_type_reasons(actual, allowed)


def _reference_query_filter_radius_reasons(
        radius: object, interval: "tuple[int | float | None, int | float | None]",
        tolerance: float) -> list[str]:
    actual = _cad_cast("int | float | None", radius)
    return [] if _entity_in(actual, interval, tolerance) else ['radius']


def _reference_query_filter_length_reasons(
        length: object, interval: "tuple[int | float | None, int | float | None]",
        tolerance: float) -> list[str]:
    record = _entity_quantity(_cad_cast("JsonValue", length), 'length') if length is not None else None
    actual = record['value'] if record is not None else None
    return [] if _entity_in(actual, interval, tolerance) else ['length']


def _reference_query_filter_axis_reasons(
        actual: object, expected: "Sequence[int | float]",
        angle_tolerance: float) -> list[str]:
    if actual is None:
        return ['axis']
    direction = _cad_direction(actual)
    angle = math.acos(min(1, abs(sum(a * b for a, b in zip(expected, direction)))))
    return [] if angle <= angle_tolerance else ['axis']


def _reference_query_filter_position_reasons(
        position: "Sequence[int | float]", actual: "Sequence[int | float] | None",
        geometry_type: str | None, normal: "Sequence[int | float] | None",
        direction: "Sequence[int | float] | None", tolerance: float) -> list[str]:
    if actual is None:
        return ['position unavailable']
    delta = _entity_position_delta(position, actual)
    if geometry_type == 'Plane':
        distance = _entity_plane_position_distance(delta, normal)
    elif geometry_type in ('Cylinder', 'InfiniteLine3D'):
        distance = _entity_axis_position_distance(delta, direction)
    else:
        distance = _entity_point_position_distance(delta)
    return [] if distance <= tolerance else ['position']


def _reference_query_filter_bbox_reasons(
        actual: "_EntityBox | None", wanted: "_EntityBox",
        tolerance: float) -> list[str]:
    if actual is None:
        return ['bbox unavailable']
    if wanted.get('mode', 'inside') == 'inside':
        matches = _entity_bbox_inside(
            actual['min'], actual['max'], wanted['min'], wanted['max'], tolerance)
    else:
        matches = _entity_bbox_intersects(
            actual['min'], actual['max'], wanted['min'], wanted['max'], tolerance)
    return [] if matches else ['bbox']


def _reference_query_filter_level_reasons(
        actual: "_EntityBox | None", level: "_EntityLevel",
        tolerance: float) -> list[str]:
    if actual is None:
        value = None
    else:
        index = 'xyz'.index(level['axis'])
        at = level.get('at', 'center')
        if at == 'center':
            value = _entity_level_center(actual['min'], actual['max'], index)
        elif at == 'min':
            value = _entity_level_endpoint(actual['min'], index)
        else:
            value = _entity_level_endpoint(actual['max'], index)
    return [] if _entity_in(value, level['value'], tolerance) else ['level']


def _reference_query_filter_adjacency_reasons(
        ctx: object, entity: "adsk.core.Base",
        adjacency: "Mapping[str, object]",
        predicates: "Sequence[Callable[[adsk.core.Base], list[str]]]") -> list[str]:
    occurrence = _cad_cast(
        "adsk.fusion.Occurrence | None",
        getattr(entity, 'assemblyContext', None))
    proxy = _cad_cast(
        "Callable[[adsk.core.Base, adsk.fusion.Occurrence | None], adsk.core.Base]",
        getattr(ctx, '_proxy'))
    kind = _cad_cast("str", adjacency['kind'])
    neighbors = [
        proxy(neighbor, occurrence)
        for neighbor in _entity_neighbors(entity, kind)
    ]
    references = _cad_cast(
        "Sequence[adsk.core.Base] | None", adjacency.get('refs'))
    matching = [
        neighbor for neighbor in neighbors
        if (references is None or any(neighbor == ref for ref in references))
        and not any(predicate(neighbor) for predicate in predicates)
    ]
    expected = _cad_cast(
        "tuple[int | float | None, int | float | None]", adjacency['expect'])
    return [] if _entity_in(len(matching), expected) else ['adjacency']


def _entity_filters(ctx: "CadContext", filters: "JsonValue", adjacency: bool = True) -> "_EntityNormalizedFilters":
    filters = _reference_query_filter_fields(filters)
    # The closed key set and validation below establish every field before the
    # normalized record is exposed to geometry predicates.
    out: dict[str, object] = _cad_cast("dict[str, object]", dict(filters))
    if 'attributes' in filters:
        out['attributes'] = _reference_query_filter_attributes(filters['attributes'])
    if 'name' in out:
        out['name'] = _reference_query_filter_name(out['name'])
    if 'geometry' in out:
        out['geometry'] = _reference_query_filter_geometry(out['geometry'], tuple(_ENTITY_TYPES))
    tolerance = _reference_query_filter_tolerance(ctx, filters.get('tolerance', '0.001 mm'))
    angle_tolerance = _reference_query_filter_angle_tolerance(ctx, filters.get('angleTolerance', '0.01 deg'))
    _reference_query_filter_validate_tolerances(tolerance, angle_tolerance)
    out['tolerance'] = tolerance
    out['angleTolerance'] = angle_tolerance
    for key in ('radius', 'length'):
        if key in filters:
            out[key] = _reference_query_filter_nonnegative_interval(ctx, filters[key], key)
    if 'axis' in filters:
        out['axis'] = _reference_query_filter_axis(filters['axis'])
    if 'position' in filters:
        out['position'] = _reference_query_filter_position(ctx, filters['position'])
    if 'bbox' in filters:
        out['bbox'] = _reference_query_filter_bbox(ctx, filters['bbox'])
    if 'level' in filters:
        out['level'] = _reference_query_filter_level(ctx, filters['level'])
    if 'adjacency' in filters:
        if not adjacency:
            raise ValueError('Nested adjacency queries are unsupported')
        adjacency_kind, adjacent = _reference_query_filter_adjacency_fields(filters['adjacency'])
        adjacent_filters = _entity_filters(ctx, adjacent.get('filters', {}), False)
        adjacent_expect = _entity_interval(ctx, adjacent.get('expect', {'min': 1}), 'adjacency expect', True)
        normalized_adjacency: _EntityAdjacency = {
            'kind': adjacency_kind,
            'filters': adjacent_filters,
            'expect': adjacent_expect,
        }
        if 'refs' in adjacent:
            if not isinstance(adjacent['refs'], list) or not adjacent['refs']:
                raise ValueError('adjacency refs must be a nonempty array')
            refs = adjacent['refs']
            normalized_adjacency['refs'] = [ctx.resolve(ref, adjacency_kind) for ref in refs]
        out['adjacency'] = normalized_adjacency
    # This cast follows the closed key set and field-by-field validator above.
    return _cad_cast("_EntityNormalizedFilters", out)


def _reference_query_scope(
        ctx: object, data: "JsonObject"
        ) -> "tuple[adsk.fusion.Component, adsk.fusion.Occurrence | None]":
    scope = _entity_json_object(data.get('scope', {}), 'scope')
    _entity_fields(scope, optional=('component', 'occurrence', 'body', 'feature'))
    if 'scope' in data and any(key in data for key in ('component', 'occurrence')):
        raise ValueError('scope cannot combine with top-level component/occurrence')
    if 'body' in scope and 'feature' in scope:
        raise ValueError('scope body and feature are exclusive')
    return _cad_context_scope(ctx, scope if 'scope' in data else data)


def _reference_query_scope_root(
        ctx: object
        ) -> "tuple[adsk.fusion.Component, adsk.fusion.Occurrence | None]":
    return (
        _cad_cast("adsk.fusion.Component", getattr(ctx, 'component')),
        _cad_cast(
            "adsk.fusion.Occurrence | None", getattr(ctx, 'occurrence')),
    )


def _reference_query_target_reference(
        scope: "JsonObject", key: str
        ) -> "JsonObject":
    value = scope[key]
    if isinstance(value, str):
        reference: JsonObject = {'name': value}
    elif isinstance(value, dict):
        reference = _entity_json_object(value, key + ' reference')
    else:
        raise ValueError(key + ' scope must be a name or reference object')
    context_fields = {
        field: scope[field]
        for field in ('component', 'occurrence')
        if field in scope
    }
    if 'query' in reference and context_fields:
        nested = _entity_json_object(reference['query'], 'Nested query')
        if any(field in nested for field in ('scope', 'component', 'occurrence')):
            raise ValueError(
                'Supply body/feature query context either in scope or in its query, not both')
        reference['query'] = {**nested, **context_fields}
    else:
        reference.update(context_fields)
    return reference


def _reference_query_scope_body(
        ctx: object, data: "JsonObject"
        ) -> "tuple[adsk.fusion.Component, adsk.fusion.Occurrence | None, adsk.core.Base]":
    scope = _entity_json_object(data.get('scope', {}), 'scope')
    _entity_fields(scope, optional=('component', 'occurrence', 'body', 'feature'))
    if 'scope' in data and any(key in data for key in ('component', 'occurrence')):
        raise ValueError('scope cannot combine with top-level component/occurrence')
    if 'feature' in scope:
        raise ValueError('scope body and feature are exclusive')
    _component, _scope_occurrence = _cad_context_scope(
        ctx, scope if 'scope' in data else data)
    target = _reference_query_context_resolve(
        ctx, _reference_query_target_reference(scope, 'body'), 'body')
    component = _cad_owner(target)
    if component is None:
        raise ValueError('Target scope has no owning component')
    return (
        component,
        _cad_cast(
            "adsk.fusion.Occurrence | None",
            getattr(target, 'assemblyContext', None)),
        target,
    )


def _reference_query_scope_feature(
        ctx: object, data: "JsonObject"
        ) -> "tuple[adsk.fusion.Component, adsk.fusion.Occurrence | None, adsk.core.Base]":
    scope = _entity_json_object(data.get('scope', {}), 'scope')
    _entity_fields(scope, optional=('component', 'occurrence', 'body', 'feature'))
    if 'scope' in data and any(key in data for key in ('component', 'occurrence')):
        raise ValueError('scope cannot combine with top-level component/occurrence')
    if 'body' in scope:
        raise ValueError('scope body and feature are exclusive')
    _component, _scope_occurrence = _cad_context_scope(
        ctx, scope if 'scope' in data else data)
    target = _reference_query_context_resolve(
        ctx, _reference_query_target_reference(scope, 'feature'), 'feature')
    return (
        _cad_owner(target),
        _cad_cast(
            "adsk.fusion.Occurrence | None",
            getattr(target, 'assemblyContext', None)),
        target,
    )


def _reference_query_instances(
        ctx: object, component: "adsk.fusion.Component",
        occurrence: "adsk.fusion.Occurrence | None"
        ) -> "list[adsk.fusion.Occurrence | None]":
    root = _reference_query_context_root(ctx)
    if occurrence is not None:
        prefix = occurrence.fullPathName
        return [
            item for item in _cad_items(root.allOccurrences)
            if item.fullPathName == prefix
            or item.fullPathName.startswith(prefix + '+')
        ]
    contexts = [
        item for item in _cad_items(root.allOccurrences)
        if component == root or item.component == component
    ]
    if component == root:
        contexts.insert(0, None)
    return contexts


def _reference_query_candidates_single(
        ctx: object, component: "adsk.fusion.Component",
        occurrence: "adsk.fusion.Occurrence | None",
        select: "Callable[[object, adsk.fusion.Component, adsk.fusion.Occurrence | None, adsk.core.Base | None], list[adsk.core.Base]]",
        target: "adsk.core.Base | None" = None
        ) -> list["adsk.core.Base"]:
    return select(ctx, component, occurrence, target)


def _reference_query_candidates_instances(
        ctx: object, component: "adsk.fusion.Component",
        occurrence: "adsk.fusion.Occurrence | None",
        select: "Callable[[object, adsk.fusion.Component, adsk.fusion.Occurrence | None, adsk.core.Base | None], list[adsk.core.Base]]",
        target: "adsk.core.Base | None" = None
        ) -> list["adsk.core.Base"]:
    result: "list[adsk.core.Base]" = []
    for context in _reference_query_instances(ctx, component, occurrence):
        current = context.component if context is not None else component
        result.extend(select(ctx, current, context, target))
    unique: "list[adsk.core.Base]" = []
    for entity in result:
        if not any(entity == other for other in unique):
            unique.append(entity)
    return unique


def _reference_query_target_candidates_single(
        ctx: object, component: "adsk.fusion.Component",
        occurrence: "adsk.fusion.Occurrence | None",
        select: "Callable[[object, adsk.fusion.Component, adsk.fusion.Occurrence | None, adsk.core.Base | None], list[adsk.core.Base]]",
        target: "adsk.core.Base | None" = None
        ) -> list["adsk.core.Base"]:
    if target is None:
        raise ValueError('Target scope is missing its resolved reference')
    return select(ctx, component, occurrence, target)


def _reference_query_target_candidates_instances(
        ctx: object, component: "adsk.fusion.Component",
        occurrence: "adsk.fusion.Occurrence | None",
        select: "Callable[[object, adsk.fusion.Component, adsk.fusion.Occurrence | None, adsk.core.Base | None], list[adsk.core.Base]]",
        target: "adsk.core.Base | None" = None
        ) -> list["adsk.core.Base"]:
    if target is None:
        raise ValueError('Target scope is missing its resolved reference')
    result: list[adsk.core.Base] = []
    for context in _reference_query_instances(ctx, component, occurrence):
        current = context.component if context is not None else component
        if current == component:
            result.extend(select(ctx, current, context, target))
    unique: list[adsk.core.Base] = []
    for entity in result:
        if not any(entity == other for other in unique):
            unique.append(entity)
    return unique


def _reference_query_topology_candidates(
        ctx: object, component: "adsk.fusion.Component",
        occurrence: "adsk.fusion.Occurrence | None",
        _target: "adsk.core.Base | None", member: str
        ) -> list["adsk.core.Base"]:
    bodies = _cad_entity_candidate_bodies(component)
    entities = [
        entity
        for body in bodies
        for entity in _cad_items(_cad_cast(
            "_CadItemCollection[adsk.core.Base]", getattr(body, member)))
    ]
    return [_cad_context_proxy(ctx, entity, occurrence) for entity in entities]


def _reference_query_candidates_body(
        ctx: object, component: "adsk.fusion.Component",
        occurrence: "adsk.fusion.Occurrence | None",
        _target: "adsk.core.Base | None"
        ) -> list["adsk.core.Base"]:
    return [
        _cad_context_proxy(ctx, body, occurrence)
        for body in _cad_entity_candidate_bodies(component)
    ]


def _reference_query_candidates_member(
        ctx: object, component: "adsk.fusion.Component",
        occurrence: "adsk.fusion.Occurrence | None",
        _target: "adsk.core.Base | None", member: str
        ) -> list["adsk.core.Base"]:
    return [
        _cad_context_proxy(ctx, entity, occurrence)
        for entity in _cad_items(_cad_cast(
            "_CadItemCollection[adsk.core.Base]", getattr(component, member)))
    ]


def _reference_query_candidates_profile(
        ctx: object, component: "adsk.fusion.Component",
        occurrence: "adsk.fusion.Occurrence | None",
        _target: "adsk.core.Base | None"
        ) -> list["adsk.core.Base"]:
    return [
        _cad_context_proxy(ctx, profile, occurrence)
        for sketch in _cad_items(component.sketches)
        for profile in _cad_items(sketch.profiles)
    ]


def _reference_query_candidates_point(
        ctx: object, component: "adsk.fusion.Component",
        occurrence: "adsk.fusion.Occurrence | None",
        _target: "adsk.core.Base | None"
        ) -> list["adsk.core.Base"]:
    points = [
        *_cad_items(component.constructionPoints),
        *(
            point
            for sketch in _cad_items(component.sketches)
            for point in _cad_items(sketch.sketchPoints)
        ),
    ]
    return [_cad_context_proxy(ctx, point, occurrence) for point in points]


def _reference_query_candidates_parameter(
        ctx: object, _component: "adsk.fusion.Component",
        _occurrence: "adsk.fusion.Occurrence | None",
        _target: "adsk.core.Base | None"
        ) -> list["adsk.core.Base"]:
    return _cad_items(_reference_query_context_design(ctx).allParameters)


def _reference_query_candidates_occurrence_scoped(
        ctx: object, component: "adsk.fusion.Component",
        occurrence: "adsk.fusion.Occurrence | None",
        _target: "adsk.core.Base | None"
        ) -> list["adsk.core.Base"]:
    if occurrence is not None:
        return [occurrence]
    root = _reference_query_context_root(ctx)
    return [item for item in _cad_items(root.allOccurrences)
            if component == root or item.component == component]


def _reference_query_candidates_occurrence_instances(
        _ctx: object, _component: "adsk.fusion.Component",
        occurrence: "adsk.fusion.Occurrence | None",
        _target: "adsk.core.Base | None"
        ) -> list["adsk.core.Base"]:
    return [occurrence] if occurrence is not None else []


def _reference_query_candidates_invalid_kind(
        _ctx: object, _component: "adsk.fusion.Component",
        _occurrence: "adsk.fusion.Occurrence | None",
        _target: "adsk.core.Base | None", kind: object
        ) -> list["adsk.core.Base"]:
    if not isinstance(kind, str):
        raise ValueError('query kind must be text')
    raise ValueError('Unsupported query kind')


def _reference_query_filter_nested_adjacency(
        value: "JsonValue") -> "JsonObject":
    filters = _entity_json_object(value, 'filters')
    if 'adjacency' in filters:
        raise ValueError('Nested adjacency queries are unsupported')
    return filters


def _reference_query_candidates_target_body(
        ctx: object, _component: "adsk.fusion.Component",
        occurrence: "adsk.fusion.Occurrence | None",
        target: "adsk.core.Base | None"
        ) -> list["adsk.core.Base"]:
    if target is None:
        raise ValueError('Target scope is missing its resolved reference')
    return [_cad_context_proxy(ctx, target, occurrence)]


def _reference_query_candidates_target_feature(
        ctx: object, _component: "adsk.fusion.Component",
        occurrence: "adsk.fusion.Occurrence | None",
        target: "adsk.core.Base | None"
        ) -> list["adsk.core.Base"]:
    if target is None:
        raise ValueError('Target scope is missing its resolved reference')
    return [_cad_context_proxy(ctx, target, occurrence)]


def _reference_query_candidates_target_feature_collection(
        ctx: object, _component: "adsk.fusion.Component",
        occurrence: "adsk.fusion.Occurrence | None",
        target: "adsk.core.Base | None", member: str
        ) -> list["adsk.core.Base"]:
    if target is None:
        raise ValueError('Target scope is missing its resolved reference')
    feature = _cad_cast("adsk.fusion.Feature", target)
    return [
        _cad_context_proxy(ctx, entity, occurrence)
        for entity in _cad_items(_cad_cast(
            "_CadItemCollection[adsk.core.Base]", getattr(feature, member)))
    ]


def _reference_query_candidates_target_body_topology(
        ctx: object, _component: "adsk.fusion.Component",
        occurrence: "adsk.fusion.Occurrence | None",
        target: "adsk.core.Base | None", member: str
        ) -> list["adsk.core.Base"]:
    if target is None:
        raise ValueError('Target scope is missing its resolved reference')
    collection = _cad_cast(
        "_CadItemCollection[adsk.core.Base]", getattr(target, member))
    return [
        _cad_context_proxy(ctx, entity, occurrence)
        for entity in _cad_items(collection)
    ]


def _reference_query_candidates_target_feature_topology(
        ctx: object, _component: "adsk.fusion.Component",
        occurrence: "adsk.fusion.Occurrence | None",
        target: "adsk.core.Base | None", member: str
        ) -> list["adsk.core.Base"]:
    if target is None:
        raise ValueError('Target scope is missing its resolved reference')
    feature = _cad_cast("adsk.fusion.Feature", target)
    return [
        _cad_context_proxy(ctx, entity, occurrence)
        for face in _cad_items(feature.faces)
        for entity in _cad_items(_cad_cast(
            "_CadItemCollection[adsk.core.Base]", getattr(face, member)))
    ]


def _reference_query_candidates_target_invalid_body(
        _ctx: object, _component: "adsk.fusion.Component",
        _occurrence: "adsk.fusion.Occurrence | None",
        _target: "adsk.core.Base | None"
        ) -> list["adsk.core.Base"]:
    raise ValueError('Body scope supports body/face/edge/vertex')


def _reference_query_candidates_target_invalid_feature(
        _ctx: object, _component: "adsk.fusion.Component",
        _occurrence: "adsk.fusion.Occurrence | None",
        _target: "adsk.core.Base | None"
        ) -> list["adsk.core.Base"]:
    raise ValueError('Feature scope supports feature/body/face/edge/vertex')


def _reference_query_validate_kind(value: object, expected: object) -> str:
    if not isinstance(value, str):
        raise ValueError('query kind must be text')
    if value != expected:
        raise ValueError('Unsupported query kind')
    return value


def _reference_query_validate_group_by(value: "JsonValue") -> list[str]:
    if not isinstance(value, list) or any(
            not isinstance(key, str) or key not in (
                'kind', 'geometry', 'component', 'occurrence', 'body',
                'radius', 'length', 'axis', 'level')
            for key in value):
        raise ValueError('groupBy must be distinct supported grouping fields')
    group_by = _cad_cast("list[str]", value)
    if len(set(group_by)) != len(group_by):
        raise ValueError('groupBy must be distinct supported grouping fields')
    return group_by


def _reference_query_assert_identity(ctx: object) -> None:
    assert_identity = _cad_cast("Callable[[], None]", getattr(ctx, 'assert_identity'))
    assert_identity()


def _entity_candidates(ctx: "CadContext", data: "JsonObject") -> list["adsk.core.Base"]:
    scope = _entity_json_object(data.get('scope', {}), 'scope')
    _entity_fields(scope, optional=('component', 'occurrence', 'body', 'feature'))
    if 'scope' in data and any(k in data for k in ('component', 'occurrence')):
        raise ValueError('scope cannot combine with top-level component/occurrence')
    if 'body' in scope and 'feature' in scope:
        raise ValueError('scope body and feature are exclusive')
    component, occurrence = _cad_context_scope(ctx, scope if 'scope' in data else data)
    kind = data.get('kind', 'face')
    if not isinstance(kind, str):
        raise ValueError('query kind must be text')
    target: adsk.core.Base | None = None
    for key in ('body', 'feature'):
        if key in scope:
            ref = scope[key]
            if isinstance(ref, str):
                reference: JsonObject = {'name': ref}
            elif isinstance(ref, dict):
                reference = _entity_json_object(ref, key + ' reference')
            else:
                raise ValueError(key + ' scope must be a name or reference object')
            context_fields = {field: scope[field] for field in ('component', 'occurrence') if field in scope}
            if 'query' in reference and context_fields:
                nested = _entity_json_object(reference['query'], 'Nested query')
                if any(field in nested for field in ('scope', 'component', 'occurrence')):
                    raise ValueError('Supply body/feature query context either in scope or in its query, not both')
                reference['query'] = {**nested, **context_fields}
            else:
                reference.update(context_fields)
            target = ctx.resolve(reference, key)
            component = _cad_owner(target)
            occurrence = _cad_cast("adsk.fusion.Occurrence | None", getattr(target, 'assemblyContext', None))
    contexts: list[adsk.fusion.Occurrence | None] = [occurrence]
    if data.get('instances', False):
        if occurrence is not None:
            contexts = [o for o in _cad_items(ctx.root.allOccurrences)
                        if o.fullPathName == occurrence.fullPathName or o.fullPathName.startswith(occurrence.fullPathName + '+')]
        else:
            contexts = [o for o in _cad_items(ctx.root.allOccurrences) if component == ctx.root or o.component == component]
        if occurrence is None and component == ctx.root:
            contexts.insert(0, None)
    result: list[adsk.core.Base] = []
    for context in contexts:
        current = context.component if context is not None else component
        entities: list[adsk.core.Base] = []
        if target is None and kind == 'component' and (data.get('instances') or 'component' in scope or 'occurrence' in scope or 'component' in data or 'occurrence' in data):
            entities = [_cad_cast("adsk.fusion.Component", current)]
        elif target is None and kind == 'occurrence':
            if data.get('instances'):
                entities = [context] if context is not None else []
            elif occurrence is not None:
                entities = [occurrence]
            else:
                entities = [o for o in _cad_items(ctx.root.allOccurrences) if component == ctx.root or o.component == component]
        elif target is not None:
            if current != component:
                continue
            native = _cad_cast("adsk.core.Base", getattr(target, 'nativeObject', None) or target)
            if _cad_kind(native) == 'body':
                body = _cad_cast("adsk.fusion.BRepBody", native)
                if kind == 'body':
                    entities = [body]
                elif kind in ('face', 'edge', 'vertex'):
                    collection = _cad_cast("_CadItemCollection[adsk.core.Base]",
                                           getattr(body, {'face': 'faces', 'edge': 'edges', 'vertex': 'vertices'}[kind]))
                    entities = _cad_items(collection)
                else:
                    raise ValueError('Body scope supports body/face/edge/vertex')
            else:
                feature = _cad_cast("adsk.fusion.Feature", native)
                if kind == 'feature':
                    entities = [feature]
                elif kind in ('body', 'face'):
                    collection = _cad_cast("_CadItemCollection[adsk.core.Base]",
                                           getattr(feature, {'body': 'bodies', 'face': 'faces'}[kind]))
                    entities = _cad_items(collection)
                elif kind in ('edge', 'vertex'):
                    faces = _cad_items(feature.faces)
                    entities = [edge
                                for face in faces
                                for edge in _cad_items(_cad_cast(
                                    "_CadItemCollection[adsk.core.Base]",
                                    getattr(face, 'edges' if kind == 'edge' else 'vertices')))]
                else:
                    raise ValueError('Feature scope supports feature/body/face/edge/vertex')
            entities = [_cad_context_proxy(ctx, e, context) for e in entities]
        else:
            entities = list(_cad_context_entities(ctx, kind, current, context))
        for entity in entities:
            if not any(entity == other for other in result):
                result.append(entity)
    return result


def _entity_describe(ctx: "CadContext", entity: "adsk.core.Base",
                     frame: "str | JsonObject" = 'context') -> "JsonRecord":
    if getattr(entity, 'isValid', True) is False:
        raise ValueError('Invalid entity; re-query current topology')
    native = _cad_cast("adsk.core.Base", getattr(entity, 'nativeObject', None) or entity)
    owner = _cad_owner(entity)
    occurrence = _cad_cast("adsk.fusion.Occurrence", entity) if _cad_kind(entity) == 'occurrence' else _cad_cast("adsk.fusion.Occurrence | None", getattr(entity, 'assemblyContext', None))
    matrix, label = _entity_frame(ctx, frame, owner, occurrence)
    result: JsonRecord = ctx.describe(native)
    if _cad_kind(entity) == 'occurrence':
        result.pop('boundingBox', None)
        occurrence_entity = _cad_cast("adsk.fusion.Occurrence", entity)
        component = occurrence_entity.component
        if hasattr(component, 'boundingBox'):
            result['boundingBox'] = _cad_json(component.boundingBox)
        result['transformFrame'] = {'from': occurrence_entity.fullPathName, 'to': occurrence_entity.fullPathName.rpartition('+')[0] or 'root', 'lengthUnits': 'cm'}
    result.update(ctx.ref(entity))
    result['frame'] = label
    result['associativity'] = 'snapshot'
    result['occurrencePath'] = occurrence.fullPathName if occurrence is not None else None
    geometry_value = result.get('geometry')
    if geometry_value is not None:
        geometry = _entity_geometry(geometry_value)
        geometry.pop('space', None)
        # Sketch worldGeometry is component-local; profile bounds remain sketch-local.
        origin = geometry.get('origin')
        if origin is not None:
            geometry['origin'] = _entity_xyz(matrix, origin)
        center = geometry.get('center')
        if center is not None:
            geometry['center'] = _entity_xyz(matrix, center)
        start_point = geometry.get('startPoint')
        if start_point is not None:
            geometry['startPoint'] = _entity_xyz(matrix, start_point)
        end_point = geometry.get('endPoint')
        if end_point is not None:
            geometry['endPoint'] = _entity_xyz(matrix, end_point)
        xyz = geometry.get('xyz')
        if xyz is not None:
            geometry['xyz'] = _entity_xyz(matrix, xyz)
        axis = geometry.get('axis')
        if axis is not None:
            geometry['axis'] = _cad_direction(_entity_xyz(matrix, axis, True))
        normal = geometry.get('normal')
        if normal is not None:
            geometry['normal'] = _cad_direction(_entity_xyz(matrix, normal, True))
        direction = geometry.get('direction')
        if direction is not None:
            geometry['direction'] = _cad_direction(_entity_xyz(matrix, direction, True))
        geometry['frame'] = label
        geometry['directionUnits'] = 'unitless'
        result['geometry'] = _cad_cast("JsonRecord", geometry)
    box_value = result.get('boundingBox')
    if box_value is not None:
        box_record = _entity_json_object(box_value, 'boundingBox')
        box = _entity_bounds(box_value)
        if box_record.get('space') == 'sketch' or _cad_type(native).startswith('Sketch'):
            sketch = _cad_cast("adsk.fusion.Sketch", native) if _cad_kind(native) == 'sketch' else _cad_cast("adsk.fusion.Profile", native).parentSketch
            def model_point(x: float, y: float, z: float) -> list[int | float]:
                point = adsk.core.Point3D.create(x, y, z)
                if point is None:
                    raise ValueError('Fusion could not create a transformed bounding-box point')
                return _cad_xyz(sketch.sketchToModelSpace(point))
            corners = [model_point(x, y, z)
                       for x in (box['min'][0], box['max'][0]) for y in (box['min'][1], box['max'][1]) for z in (box['min'][2], box['max'][2])]
        else:
            corners = [[x, y, z] for x in (box['min'][0], box['max'][0]) for y in (box['min'][1], box['max'][1]) for z in (box['min'][2], box['max'][2])]
        corners = [_entity_xyz(matrix, point) for point in corners]
        result['boundingBox'] = {'min': [min(p[i] for p in corners) for i in range(3)],
                                 'max': [max(p[i] for p in corners) for i in range(3)],
                                 'units': 'cm', 'frame': label, 'method': 'transformed native AABB (conservative)'}
    if 'centroid' in result:
        centroid = _entity_json_object(result['centroid'], 'centroid')
        _entity_fields(centroid, ('xyz', 'units'), ('space',))
        centroid_xyz = _entity_vector(centroid['xyz'], 'centroid xyz')
        if not isinstance(centroid['units'], str):
            raise ValueError('centroid units must be text')
        point_value = adsk.core.Point3D.create(*centroid_xyz)
        if point_value is None:
            raise ValueError('Fusion could not create a transformed centroid point')
        profile = _cad_cast("adsk.fusion.Profile", native)
        point = _cad_xyz(profile.parentSketch.sketchToModelSpace(point_value))
        result['centroid'] = {'xyz': _entity_xyz(matrix, point), 'units': 'cm', 'frame': label}
    native_kind = _cad_kind(native)
    if native_kind == 'body':
        body = _cad_cast("adsk.fusion.BRepBody", native)
    elif native_kind == 'face':
        body = _cad_cast("adsk.fusion.BRepFace", native).body
    elif native_kind == 'edge':
        body = _cad_cast("adsk.fusion.BRepEdge", native).body
    elif native_kind == 'vertex':
        body = _cad_cast("adsk.fusion.BRepVertex", native).body
    else:
        body = None
    if body is not None:
        result['body'] = ctx.ref(_cad_context_proxy(ctx, body, occurrence))
    return result


def _entity_neighbors(entity: "adsk.core.Base", kind: str) -> list["adsk.core.Base"]:
    native = _cad_cast("adsk.core.Base", getattr(entity, 'nativeObject', None) or entity)
    own_kind = _cad_kind(native)
    if kind == 'body':
        if own_kind == 'face':
            return [_cad_cast("adsk.fusion.BRepFace", native).body]
        if own_kind == 'edge':
            return [_cad_cast("adsk.fusion.BRepEdge", native).body]
        if own_kind == 'vertex':
            return [_cad_cast("adsk.fusion.BRepVertex", native).body]
        return []
    if kind == 'face':
        if own_kind == 'face':
            face = _cad_cast("adsk.fusion.BRepFace", native)
            values = [neighbor for bridge in _cad_items(face.edges)
                      for neighbor in _cad_items(bridge.faces) if neighbor != native]
        elif own_kind == 'edge':
            values = _cad_items(_cad_cast("adsk.fusion.BRepEdge", native).faces)
        elif own_kind == 'body':
            values = _cad_items(_cad_cast("adsk.fusion.BRepBody", native).faces)
        elif own_kind == 'feature':
            values = _cad_items(_cad_cast("adsk.fusion.Feature", native).faces)
        else:
            values = []
    elif kind == 'edge':
        if own_kind == 'face':
            values = _cad_items(_cad_cast("adsk.fusion.BRepFace", native).edges)
        elif own_kind == 'edge':
            edge = _cad_cast("adsk.fusion.BRepEdge", native)
            values = [neighbor for bridge in _cad_items(edge.faces)
                      for neighbor in _cad_items(bridge.edges) if neighbor != native]
        elif own_kind == 'body':
            values = _cad_items(_cad_cast("adsk.fusion.BRepBody", native).edges)
        else:
            values = []
    elif kind == 'vertex':
        if own_kind == 'edge':
            edge = _cad_cast("adsk.fusion.BRepEdge", native)
            values = [edge.startVertex, edge.endVertex]
        elif own_kind == 'vertex':
            vertex = _cad_cast("adsk.fusion.BRepVertex", native)
            values = [neighbor for edge in _cad_items(vertex.edges)
                      for neighbor in (edge.startVertex, edge.endVertex)
                      if neighbor != native]
        elif own_kind == 'face':
            values = _cad_items(_cad_cast("adsk.fusion.BRepFace", native).vertices)
        elif own_kind == 'body':
            values = _cad_items(_cad_cast("adsk.fusion.BRepBody", native).vertices)
        else:
            values = []
    else:
        values = []
    result: "list[adsk.core.Base]" = []
    for value in values:
        if not any(value == other for other in result):
            result.append(value)
    return result


def _entity_position_delta(position: "Sequence[int | float]", actual: "Sequence[int | float]") -> list[int | float]:
    return [a - b for a, b in zip(position, actual)]


def _entity_plane_position_distance(delta: "Sequence[int | float]", normal: "Sequence[int | float] | None") -> float:
    if normal is None:
        raise ValueError('Plane geometry is missing its normal')
    return abs(sum(a * b for a, b in zip(delta, _cad_direction_values(normal))))


def _entity_axis_position_distance(delta: "Sequence[int | float]", direction: "Sequence[int | float] | None") -> float:
    if direction is None:
        raise ValueError('Linear geometry is missing its direction')
    normalized = _cad_direction_values(direction)
    dot = sum(a * b for a, b in zip(delta, normalized))
    return math.hypot(*[a - dot * b for a, b in zip(delta, normalized)])


def _entity_point_position_distance(delta: "Sequence[int | float]") -> float:
    return math.hypot(*delta)


def _entity_bbox_inside(actual_min: "Sequence[int | float]", actual_max: "Sequence[int | float]",
                        wanted_min: "Sequence[int | float]", wanted_max: "Sequence[int | float]",
                        tolerance: float) -> bool:
    return not (any(a < b - tolerance for a, b in zip(actual_min, wanted_min)) or
                any(a > b + tolerance for a, b in zip(actual_max, wanted_max)))


def _entity_bbox_intersects(actual_min: "Sequence[int | float]", actual_max: "Sequence[int | float]",
                            wanted_min: "Sequence[int | float]", wanted_max: "Sequence[int | float]",
                            tolerance: float) -> bool:
    return not (any(a > b + tolerance for a, b in zip(actual_min, wanted_max)) or
                any(a < b - tolerance for a, b in zip(actual_max, wanted_min)))


def _entity_level_center(minimum: "Sequence[int | float]", maximum: "Sequence[int | float]", index: int) -> int | float:
    return (minimum[index] + maximum[index]) / 2


def _entity_level_endpoint(values: "Sequence[int | float]", index: int) -> int | float:
    return values[index]


def _entity_reasons(ctx: "CadContext", entity: "adsk.core.Base", row: "JsonRecord",
                    filters: "_EntityNormalizedFilters", frame: "str | JsonObject") -> list[str]:
    geometry_value = row.get('geometry')
    geometry = _entity_geometry(geometry_value)
    tolerance = filters['tolerance']
    reasons: list[str] = []
    if 'name' in filters:
        reasons.extend(_reference_query_filter_name_reasons(row.get('name'), filters['name']))
    if 'attributes' in filters:
        reasons.extend(_reference_query_filter_attributes_reasons(entity, filters['attributes']))
    if 'geometry' in filters:
        reasons.extend(_reference_query_filter_geometry_reasons(
            geometry.get('type'), _ENTITY_TYPES[filters['geometry']]))
    radius_interval = filters.get('radius')
    if radius_interval is not None:
        reasons.extend(_reference_query_filter_radius_reasons(
            geometry.get('radius'), radius_interval, tolerance))
    length_interval = filters.get('length')
    if length_interval is not None:
        reasons.extend(_reference_query_filter_length_reasons(
            row.get('length'), length_interval, tolerance))
    axis_filter = filters.get('axis')
    if axis_filter is not None:
        actual = geometry.get('axis', geometry.get('normal', geometry.get('direction')))
        reasons.extend(_reference_query_filter_axis_reasons(
            actual, axis_filter, filters['angleTolerance']))
    box_value = row.get('boundingBox')
    box = _entity_bounds(box_value) if box_value is not None else None
    position_filter = filters.get('position')
    if position_filter is not None:
        actual = geometry.get('origin', geometry.get('center', geometry.get('xyz', geometry.get('startPoint'))))
        if actual is None and box:
            actual = [(a + b) / 2 for a, b in zip(box['min'], box['max'])]
        direction = geometry.get('axis', geometry.get('direction'))
        reasons.extend(_reference_query_filter_position_reasons(
            position_filter, actual, geometry.get('type'), geometry.get('normal'),
            direction, tolerance))
    wanted = filters.get('bbox')
    if wanted is not None:
        reasons.extend(_reference_query_filter_bbox_reasons(box, wanted, tolerance))
    level = filters.get('level')
    if level is not None:
        reasons.extend(_reference_query_filter_level_reasons(box, level, tolerance))
    if 'adjacency' in filters:
        query = filters['adjacency']
        def adjacent_reasons(neighbor: "adsk.core.Base") -> list[str]:
            return _entity_reasons(
                ctx, neighbor, _entity_describe(ctx, neighbor, frame),
                query['filters'], frame)
        reasons.extend(_reference_query_filter_adjacency_reasons(
            ctx, entity, query, (adjacent_reasons,)))
    return reasons


def _entity_stats(rows: "Sequence[JsonRecord]") -> "JsonRecord":
    return _entity_statistics(rows)


def _entity_group_rows(rows: "Sequence[JsonRecord]", group_by: "Sequence[str]",
                       filters: "_EntityNormalizedFilters") -> "dict[str, tuple[JsonRecord, list[JsonRecord]]]":
    groups: dict[str, tuple[JsonRecord, list[JsonRecord]]] = {}
    for row in rows:
        keys: JsonRecord = {}
        for key in group_by:
            geometry_value = row.get('geometry')
            geometry = _entity_geometry(geometry_value)
            value: JsonValue = row.get(key)
            if key == 'geometry':
                value = geometry.get('type')
            elif key == 'radius':
                value = {'value': _cad_cast("int | float", geometry['radius']), 'units': 'cm'} if 'radius' in geometry else None
            elif key == 'axis':
                value = geometry.get('axis', geometry.get('normal', geometry.get('direction')))
                if value is not None:
                    value = _cad_direction(value)
                    sign = next((1 if v > 0 else -1 for v in value if abs(v) > 1e-12), 1)
                    value = {'direction': [round(sign * v, 12) or 0.0 for v in value], 'units': 'unitless', 'frame': row['frame']}
            elif key == 'level':
                box_value = row.get('boundingBox')
                box = _entity_bounds(box_value) if box_value is not None else None
                level = filters.get('level')
                axis = level['axis'] if level is not None else 'z'
                at = level.get('at', 'center') if level is not None else 'center'
                i = 'xyz'.index(axis)
                if box is None:
                    value = None
                elif at == 'center':
                    value = {'value': (box['min'][i] + box['max'][i]) / 2, 'units': 'cm', 'frame': row['frame']}
                elif at == 'min':
                    value = {'value': box['min'][i], 'units': 'cm', 'frame': row['frame']}
                else:
                    value = {'value': box['max'][i], 'units': 'cm', 'frame': row['frame']}
            keys[key] = value
        if group_by:
            key = json.dumps(keys, sort_keys=True)
            group: tuple[JsonRecord, list[JsonRecord]] | None = groups.get(key)
            if group is None:
                group = (keys, [])
                groups[key] = group
            group[1].append(row)
    return groups


def _entity_query(ctx: "CadContext", data: "JsonObject") -> tuple[list["adsk.core.Base"], "JsonRecord"]:
    """Return the actual entity set and its serializable snapshot, even on expect failure."""
    _entity_fields(data, optional=_ENTITY_QUERY_FIELDS)
    if 'schemaVersion' in data and (type(data['schemaVersion']) is not int or data['schemaVersion'] != 1):
        raise ValueError('schemaVersion must be 1')
    if 'instances' in data and type(data['instances']) is not bool:
        raise ValueError('instances must be boolean')
    if data.get('unique') and 'expect' in data:
        raise ValueError('unique and expect are exclusive')
    expect = _entity_interval(ctx, data.get('expect', 1 if data.get('unique') else {'min': 0}), 'expect', True)
    filters = _entity_filters(ctx, data.get('filters', {}))
    _entity_attribute_occurrence_context(data, _entity_attribute_predicates(filters))
    group_by = data.get('groupBy', [])
    if not isinstance(group_by, list) or any(
            not isinstance(k, str) or k not in ('kind', 'geometry', 'component', 'occurrence', 'body', 'radius', 'length', 'axis', 'level')
            for k in group_by):
        raise ValueError('groupBy must be distinct supported grouping fields')
    group_by = _cad_cast("list[str]", group_by)
    if len(set(group_by)) != len(group_by):
        raise ValueError('groupBy must be distinct supported grouping fields')
    frame_value = data.get('frame', 'context')
    frame = frame_value
    if not isinstance(frame, (str, dict)):
        raise ValueError('frame must be context, component, root, or a frame descriptor')
    if isinstance(frame, dict):
        frame = _entity_json_object(frame, 'frame')
    ctx.assert_identity()
    kind = data.get('kind', 'face')
    if not isinstance(kind, str) or kind not in set(_CAD_KINDS.values()) | {'feature'}:
        raise ValueError('Unsupported query kind')
    # Validate frame descriptors even when enumeration produces no candidates.
    if frame not in ('context', 'component', 'root'):
        _entity_frame_target(ctx, frame)
    candidates = _entity_candidates(ctx, data)
    matches: list[adsk.core.Base] = []
    rows: list[JsonRecord] = []
    rejected: list[JsonRecord] = []
    for entity in candidates:
        row = _entity_describe(ctx, entity, frame)
        reasons = _entity_reasons(ctx, entity, row, filters, frame)
        if reasons:
            rejected.append({'ref': ctx.ref(entity), 'reasons': reasons})
        else:
            matches.append(entity)
            rows.append(row)
    groups = _entity_group_rows(rows, group_by, filters)
    passed = _entity_in(len(matches), expect)
    doc = ctx.doc
    file = doc.dataFile
    result: JsonRecord = {'schemaVersion': 1, 'success': passed, 'status': 'pass' if passed else 'fail',
              'documentIdentity': {'name': doc.name, 'creationId': getattr(doc, 'creationId', None),
                                   'fileId': getattr(file, 'id', None), 'version': getattr(file, 'versionNumber', None)},
              'entities': rows, 'refs': [ctx.ref(e) for e in matches], 'count': len(matches),
              'candidateCount': len(candidates), 'rejected': rejected,
              'ambiguous': [ctx.ref(e) for e in matches] if expect[1] is not None and len(matches) > expect[1] else [],
              'expect': {'min': expect[0], 'max': expect[1], 'passed': passed},
              'statistics': _entity_stats(rows),
              'groups': [{'key': keys, 'count': len(group_rows), 'entities': group_rows, 'statistics': _entity_stats(group_rows)}
                         for keys, group_rows in groups.values()],
              'units': {'length': 'cm', 'angle': 'rad', 'area': 'cm^2', 'volume': 'cm^3'},
              'frame': frame, 'associativity': 'snapshot', 'affected': [], 'warnings': [],
              'method': 'current native topology, analytic filters and conservative transformed AABB',
              'limitations': ['Re-run after topology, pose, or parameter changes; no native selection rule is stored.',
                              'Bounding boxes are conservative transformed native boxes, not exact containment.',
                              'Grouping uses exact values; axis grouping canonicalizes unoriented directions to 12 decimals.'],
              'provenance': {'query': data}}
    ctx.assert_identity()
    return matches, result


def _entity_resolve_reference_impl(
        ctx: object, ref: "JsonObject", kind: str | None,
        query_resolver: "Callable[..., tuple[list[adsk.core.Base], JsonRecord]]"
        ) -> "adsk.core.Base":
    """Single-reference adapter for existing assignment/measurement/check consumers."""
    _entity_input_keys(ref, ('query',), ('kind',))
    if not isinstance(ref['query'], dict):
        raise ValueError('Reference query must be an object')
    query = _entity_json_object(ref['query'], 'Reference query')
    required_kind = kind or ref.get('kind')
    if kind and ref.get('kind', kind) != kind:
        raise ValueError('Reference kind conflicts with required kind')
    if required_kind:
        if query.get('kind', required_kind) != required_kind:
            raise ValueError('Query kind conflicts with required reference kind')
        query['kind'] = required_kind
    if 'expect' not in query and not query.get('unique'):
        query['expect'] = 1
    depth = _cad_cast(int, getattr(ctx, '_entity_reference_depth', 0))
    if depth >= 16:
        raise ValueError('Reference query nesting exceeds 16 levels')
    setattr(ctx, '_entity_reference_depth', depth + 1)
    try:
        entities, result = query_resolver(ctx, query)
        if not result['success']:
            raise ValueError('Reference query expectation failed: ' + json.dumps(result))
        return _cad_unique(entities, 'Reference query')
    finally:
        setattr(ctx, '_entity_reference_depth', depth)


def _entity_resolve_reference(
        ctx: "CadContext", ref: "JsonObject", kind: str | None = None
        ) -> "adsk.core.Base":
    return _entity_resolve_reference_impl(ctx, ref, kind, _entity_query)
