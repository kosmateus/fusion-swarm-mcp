"""Narrow candidate selection for component queries."""

from typing import TYPE_CHECKING as _CAD_TYPE_CHECKING


if _CAD_TYPE_CHECKING:
    import adsk.core
    import adsk.fusion

    class _CadComponentSelectionContext(Protocol):
        @property
        def root(self) -> 'adsk.fusion.Component': ...

        @property
        def design(self) -> 'adsk.fusion.Design': ...

        def assert_identity(self) -> None: ...

        def _scope(
                self, data: 'JsonObject'
                ) -> 'tuple[adsk.fusion.Component, adsk.fusion.Occurrence | None]': ...

        def resolve(self, ref: object, kind: 'str | None' = None) -> 'CadEntity': ...

        def ref(self, entity: 'CadEntity') -> 'JsonRecord': ...

        def length(self, expression: object) -> float: ...

        def angle(self, expression: object) -> float: ...

        def point(self, coordinates: object) -> 'adsk.core.Point3D': ...

    class CadQueryLengthContext(Protocol):
        def length(self, expression: object) -> float: ...

    class CadQueryAngleContext(Protocol):
        def angle(self, expression: object) -> float: ...

    class CadQueryPointContext(Protocol):
        def point(self, coordinates: object) -> 'adsk.core.Point3D': ...

    class CadQueryToleranceContext(Protocol):
        def length(self, expression: object) -> float: ...

        def angle(self, expression: object) -> float: ...

    class CadQueryAdjacencyContext(CadQueryToleranceContext, Protocol):
        def resolve(self, ref: object, kind: 'str | None' = None) -> 'CadEntity': ...


_COMPONENT_GROUP_FIELDS = (
    'kind', 'geometry', 'component', 'occurrence', 'body',
    'radius', 'length', 'axis', 'level')
_COMPONENT_FILTER_FIELDS = (
    'name', 'geometry', 'radius', 'length', 'axis', 'position',
    'bbox', 'level', 'adjacency', 'tolerance', 'angleTolerance', 'attributes')
_COMPONENT_GEOMETRY_INVALID: tuple[str, ...] = ()


def _component_scope_root(ctx: "_CadComponentSelectionContext") -> tuple["JsonObject", "adsk.fusion.Component", "adsk.fusion.Occurrence | None"]:
    return {}, ctx.root, None


def _component_scope(ctx: "_CadComponentSelectionContext", data: "JsonObject") -> tuple["JsonObject", "adsk.fusion.Component", "adsk.fusion.Occurrence | None"]:
    scope = _entity_json_object(data.get('scope', {}), 'scope')
    _entity_fields(scope, optional=('component', 'occurrence'))
    if 'scope' in data and any(key in data for key in ('component', 'occurrence')):
        raise ValueError('scope cannot combine with top-level component/occurrence')
    component, occurrence = _cad_context_scope(ctx, scope if 'scope' in data else data)
    return scope, component, occurrence


def _component_scope_target(ctx: "_CadComponentSelectionContext", data: "JsonObject") -> tuple["JsonObject", "adsk.fusion.Component | None", "adsk.fusion.Occurrence | None", "adsk.core.Base"]:
    scope = _entity_json_object(data.get('scope', {}), 'scope')
    _entity_fields(scope, optional=('component', 'occurrence', 'body', 'feature'))
    if 'scope' in data and any(key in data for key in ('component', 'occurrence')):
        raise ValueError('scope cannot combine with top-level component/occurrence')
    if 'body' in scope and 'feature' in scope:
        raise ValueError('scope body and feature are exclusive')
    component, occurrence = _cad_context_scope(ctx, scope if 'scope' in data else data)
    for key in ('body', 'feature'):
        if key not in scope:
            continue
        reference_value = scope[key]
        if isinstance(reference_value, str):
            reference: JsonObject = {'name': reference_value}
        elif isinstance(reference_value, dict):
            reference = _entity_json_object(reference_value, key + ' reference')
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
                raise ValueError('Supply body/feature query context either in scope or in its query, not both')
            reference['query'] = {**nested, **context_fields}
        else:
            reference.update(context_fields)
        target = ctx.resolve(reference, key)
        component = _cad_owner(target)
        occurrence = _cad_cast("adsk.fusion.Occurrence | None", getattr(target, 'assemblyContext', None))
        return scope, component, occurrence, target
    raise ValueError('Component target scope requires body or feature')


def _component_global_candidates(ctx: "_CadComponentSelectionContext", component: "adsk.fusion.Component", occurrence: "adsk.fusion.Occurrence | None") -> list["adsk.core.Base"]:
    if component != ctx.root or occurrence is not None:
        raise ValueError('Global component candidates require root scope')
    collection = ctx.design.allComponents
    result: list["adsk.core.Base"] = []
    for index in range(collection.count):
        entity = collection.item(index)
        if not any(entity == other for other in result):
            result.append(entity)
    return result


def _component_scoped_candidate(component: "adsk.fusion.Component") -> list["adsk.core.Base"]:
    return [component]


def _component_instance_candidates(ctx: "_CadComponentSelectionContext", component: "adsk.fusion.Component", occurrence: "adsk.fusion.Occurrence | None") -> list["adsk.core.Base"]:
    if occurrence is not None:
        contexts: list["adsk.fusion.Occurrence | None"] = [
            item for item in _cad_items(ctx.root.allOccurrences)
            if item.fullPathName == occurrence.fullPathName
            or item.fullPathName.startswith(occurrence.fullPathName + '+')
        ]
    else:
        contexts = [
            item for item in _cad_items(ctx.root.allOccurrences)
            if component == ctx.root or item.component == component
        ]
        if component == ctx.root:
            contexts.insert(0, None)
    result: list["adsk.core.Base"] = []
    for context in contexts:
        current = context.component if context is not None else component
        entity = current
        if not any(entity == other for other in result):
            result.append(entity)
    return result


def _component_target_single_candidate(component: "adsk.fusion.Component | None", occurrence: "adsk.fusion.Occurrence | None", target: "adsk.core.Base") -> list["adsk.core.Base"]:
    current = occurrence.component if occurrence is not None else component
    if current != component:
        return []
    native = _cad_cast("adsk.core.Base", getattr(target, 'nativeObject', None) or target)
    if _cad_kind(native) == 'body':
        raise ValueError('Body scope supports body/face/edge/vertex')
    raise ValueError('Feature scope supports feature/body/face/edge/vertex')


def _component_target_instance_candidates(ctx: "_CadComponentSelectionContext", component: "adsk.fusion.Component | None", occurrence: "adsk.fusion.Occurrence | None", target: "adsk.core.Base") -> list["adsk.core.Base"]:
    if occurrence is not None:
        contexts: list["adsk.fusion.Occurrence | None"] = [
            item for item in _cad_items(ctx.root.allOccurrences)
            if item.fullPathName == occurrence.fullPathName
            or item.fullPathName.startswith(occurrence.fullPathName + '+')
        ]
    else:
        contexts = [
            item for item in _cad_items(ctx.root.allOccurrences)
            if component == ctx.root or item.component == component
        ]
        if component == ctx.root:
            contexts.insert(0, None)
    for context in contexts:
        current = context.component if context is not None else component
        if current != component:
            continue
        native = _cad_cast("adsk.core.Base", getattr(target, 'nativeObject', None) or target)
        if _cad_kind(native) == 'body':
            raise ValueError('Body scope supports body/face/edge/vertex')
        raise ValueError('Feature scope supports feature/body/face/edge/vertex')
    return []


def _component_filter_fields(value: "JsonValue", allowed: "Sequence[str]" = _COMPONENT_FILTER_FIELDS) -> "JsonObject":
    filters = _entity_json_object(value, 'filters')
    unsupported = set(filters) - set(allowed)
    if unsupported:
        raise ValueError('Unsupported geometry filters: ' + ', '.join(sorted(unsupported)))
    return filters


def _component_filter_values(filters: "Mapping[str, object]", validators: "Sequence[tuple[str, Callable[[object], object]]]") -> dict[str, object]:
    return {key: validate(filters[key]) for key, validate in validators}


def _component_linear_tolerance(ctx: "CadQueryLengthContext", filters: "JsonObject") -> float:
    tolerance = ctx.length(filters.get('tolerance', '0.001 mm'))
    if tolerance < 0:
        raise ValueError('Tolerances must be nonnegative; angleTolerance must be at most 90 deg')
    return tolerance


def _component_angular_tolerance(ctx: "CadQueryAngleContext", filters: "JsonObject") -> float:
    angle_tolerance = ctx.angle(filters.get('angleTolerance', '0.01 deg'))
    if not 0 <= angle_tolerance <= 1.5707963267948966:
        raise ValueError('Tolerances must be nonnegative; angleTolerance must be at most 90 deg')
    return angle_tolerance


def _component_tolerance_values(ctx: "CadQueryToleranceContext", filters: "JsonObject") -> tuple[float, float]:
    tolerance = ctx.length(filters.get('tolerance', '0.001 mm'))
    angle_tolerance = ctx.angle(filters.get('angleTolerance', '0.01 deg'))
    if tolerance < 0 or not 0 <= angle_tolerance <= 1.5707963267948966:
        raise ValueError('Tolerances must be nonnegative; angleTolerance must be at most 90 deg')
    return tolerance, angle_tolerance


def _component_nonnegative_interval(ctx: "CadQueryLengthContext", value: object, label: str) -> tuple[int | float | None, int | float | None]:
    def scalar(item: object) -> float:
        number = ctx.length(item)
        if number < 0:
            raise ValueError(label + ' cannot be negative')
        return number
    return _entity_interval_limits(value, label, scalar)


def _component_signed_interval(ctx: "CadQueryLengthContext", value: object, label: str) -> tuple[int | float | None, int | float | None]:
    return _entity_interval_limits(value, label, ctx.length)


def _component_position_filter(ctx: "CadQueryPointContext", value: object) -> list[float]:
    return _cad_xyz(ctx.point(value))


def _component_bbox_filter(ctx: "CadQueryPointContext", value: object) -> dict[str, object]:
    box = _entity_json_object(_cad_cast("JsonValue", value), 'bbox')
    _entity_fields(box, ('min', 'max'), ('mode',))
    mode = box.get('mode', 'inside')
    if not isinstance(mode, str) or mode not in ('inside', 'intersects'):
        raise ValueError('bbox mode must be inside or intersects')
    minimum = _cad_xyz(ctx.point(box['min']))
    maximum = _cad_xyz(ctx.point(box['max']))
    if any(low > high for low, high in zip(minimum, maximum)):
        raise ValueError('bbox min exceeds max')
    result: dict[str, object] = {'min': minimum, 'max': maximum}
    if 'mode' in box:
        result['mode'] = mode
    return result


def _component_level_filter(ctx: "CadQueryLengthContext", value: object) -> dict[str, object]:
    level = _entity_json_object(_cad_cast("JsonValue", value), 'level')
    _entity_fields(level, ('axis', 'value'), ('at',))
    axis = level['axis']
    at = level.get('at', 'center')
    if not isinstance(axis, str) or axis not in ('x', 'y', 'z') or not isinstance(at, str) or at not in ('min', 'max', 'center'):
        raise ValueError('level requires axis x/y/z and at min/max/center')
    return {
        'axis': axis,
        'at': at,
        'value': _component_signed_interval(ctx, level['value'], 'level'),
    }


def _component_attribute_reasons(entity: "adsk.core.Base", predicates: "Sequence[_EntityAttributePredicate]") -> list[str]:
    attributes = _cad_cast("_CadAttributes | None", getattr(entity, 'attributes', None))
    reasons: list[str] = []
    for predicate in predicates:
        group, name, expected = predicate['group'], predicate['name'], predicate['value']
        attribute = attributes.itemByName(group, name) if attributes is not None else None
        label = group + '/' + name
        if attribute is None:
            reasons.append('attribute missing: ' + label)
        elif attribute.value != expected:
            reasons.append('attribute value mismatch: ' + label)
    return reasons


def _component_reason(_entity: "adsk.core.Base", reason: str) -> list[str]:
    return [reason]


def _component_adjacency_filter(ctx: "CadQueryAdjacencyContext", value: object, pre_validators: "Sequence[tuple[str, Callable[[object], object]]]", post_validators: "Sequence[tuple[str, Callable[[object], object]]]", count_interval: "Callable[[object, str], tuple[int | None, int | None]]") -> dict[str, object]:
    adjacency = _entity_json_object(_cad_cast("JsonValue", value), 'adjacency')
    _entity_fields(adjacency, ('kind',), ('filters', 'expect', 'refs'))
    kind = adjacency['kind']
    if not isinstance(kind, str) or kind not in ('body', 'face', 'edge', 'vertex'):
        raise ValueError('Adjacency kind must be body, face, edge, or vertex')
    nested_filters = _component_filter_fields(adjacency.get('filters', {}))
    normalized_filters = _component_filter_values(nested_filters, pre_validators)
    tolerance, angle_tolerance = _component_tolerance_values(ctx, nested_filters)
    normalized_filters['tolerance'] = tolerance
    normalized_filters['angleTolerance'] = angle_tolerance
    normalized_filters.update(_component_filter_values(nested_filters, post_validators))
    if 'adjacency' in nested_filters:
        raise ValueError('Nested adjacency queries are unsupported')
    expected = count_interval(adjacency.get('expect', {'min': 1}), 'adjacency expect')
    if 'refs' in adjacency:
        refs = adjacency['refs']
        if not isinstance(refs, list) or not refs:
            raise ValueError('adjacency refs must be a nonempty array')
        for ref in refs:
            ctx.resolve(ref, kind)
    return {'kind': kind, 'filters': normalized_filters, 'expect': expected}


def _component_adjacency_filter_without_refs(ctx: "CadQueryToleranceContext", value: object, pre_validators: "Sequence[tuple[str, Callable[[object], object]]]", post_validators: "Sequence[tuple[str, Callable[[object], object]]]", count_interval: "Callable[[object, str], tuple[int | None, int | None]]") -> dict[str, object]:
    adjacency = _entity_json_object(_cad_cast("JsonValue", value), 'adjacency')
    _entity_fields(adjacency, ('kind',), ('filters', 'expect'))
    kind = adjacency['kind']
    if not isinstance(kind, str) or kind not in ('body', 'face', 'edge', 'vertex'):
        raise ValueError('Adjacency kind must be body, face, edge, or vertex')
    nested_filters = _component_filter_fields(adjacency.get('filters', {}))
    normalized_filters = _component_filter_values(nested_filters, pre_validators)
    tolerance, angle_tolerance = _component_tolerance_values(ctx, nested_filters)
    normalized_filters['tolerance'] = tolerance
    normalized_filters['angleTolerance'] = angle_tolerance
    normalized_filters.update(_component_filter_values(nested_filters, post_validators))
    if 'adjacency' in nested_filters:
        raise ValueError('Nested adjacency queries are unsupported')
    expected = count_interval(adjacency.get('expect', {'min': 1}), 'adjacency expect')
    return {'kind': kind, 'filters': normalized_filters, 'expect': expected}


def _component_adjacency_reasons(_entity: "adsk.core.Base", adjacency: "Mapping[str, object]") -> list[str]:
    expected = _cad_cast("tuple[int | float | None, int | float | None]", adjacency['expect'])
    return [] if _entity_in(0, expected) else ['adjacency']


def _component_attribute_context_validate(filters: "Mapping[str, object]") -> None:
    predicates: list[Mapping[str, object]] = []
    attributes = filters.get('attributes')
    if isinstance(attributes, list):
        predicates.extend(_cad_cast("list[Mapping[str, object]]", attributes))
    adjacency_value = filters.get('adjacency')
    if isinstance(adjacency_value, dict):
        adjacency = _cad_cast("Mapping[str, object]", adjacency_value)
        nested_value = adjacency.get('filters')
        if isinstance(nested_value, dict):
            nested = _cad_cast("Mapping[str, object]", nested_value)
            nested_attributes = nested.get('attributes')
            if isinstance(nested_attributes, list):
                predicates.extend(
                    _cad_cast("list[Mapping[str, object]]", nested_attributes))
    if any(predicate.get('owner') != 'native' for predicate in predicates):
        raise ValueError('proxy and occurrence attribute predicates are not valid for component candidates')


def _component_bounds(entity: "adsk.core.Base") -> "tuple[list[float], list[float]] | None":
    box = _cad_cast("adsk.core.BoundingBox3D | None", getattr(entity, 'boundingBox', None))
    if box is None:
        return None
    return _cad_xyz(box.minPoint), _cad_xyz(box.maxPoint)


def _component_transform_bounds(matrix: "Sequence[int | float]", bounds: "tuple[list[float], list[float]]") -> "tuple[list[int | float], list[int | float]]":
    minimum, maximum = bounds
    corners = [
        _entity_xyz(matrix, [x, y, z])
        for x in (minimum[0], maximum[0])
        for y in (minimum[1], maximum[1])
        for z in (minimum[2], maximum[2])
    ]
    return (
        [min(point[index] for point in corners) for index in range(3)],
        [max(point[index] for point in corners) for index in range(3)],
    )


def _component_bounds_in_root_frame(ctx: "_CadComponentSelectionContext", entity: "adsk.core.Base") -> "tuple[list[int | float], list[int | float]] | None":
    bounds = _component_bounds(entity)
    if bounds is None:
        return None
    owner = _cad_cast("adsk.fusion.Component | None", entity)
    matrix = _entity_owner_matrix(ctx, owner)
    return _component_transform_bounds(matrix, bounds)


def _component_bounds_in_target_frame(ctx: "_CadComponentSelectionContext", entity: "adsk.core.Base", target: "tuple[adsk.fusion.Component, adsk.fusion.Occurrence | None, list[int | float]]") -> "tuple[list[int | float], list[int | float]] | None":
    bounds = _component_bounds(entity)
    if bounds is None:
        return None
    owner = _cad_cast("adsk.fusion.Component | None", entity)
    occurrence = _cad_cast("adsk.fusion.Occurrence | None", getattr(entity, 'assemblyContext', None))
    target_component, target_occurrence, local = target
    if target_component == owner and (target_occurrence is None or target_occurrence == occurrence):
        matrix = _entity_inverse(local)
    else:
        source = _entity_owner_matrix(ctx, owner, occurrence)
        target_matrix = _entity_multiply(
            _entity_owner_matrix(ctx, target_component, target_occurrence), local)
        matrix = _entity_multiply(_entity_inverse(target_matrix), source)
    return _component_transform_bounds(matrix, bounds)


def _component_position_reasons(position: "Sequence[int | float]", bounds: "tuple[Sequence[int | float], Sequence[int | float]] | None", tolerance: float) -> list[str]:
    if bounds is None:
        return ['position unavailable']
    minimum, maximum = bounds
    actual = [(low + high) / 2 for low, high in zip(minimum, maximum)]
    delta = _entity_position_delta(position, actual)
    return [] if _entity_point_position_distance(delta) <= tolerance else ['position']


def _component_bbox_reasons(wanted: "Mapping[str, object]", bounds: "tuple[Sequence[int | float], Sequence[int | float]] | None", tolerance: float) -> list[str]:
    if bounds is None:
        return ['bbox unavailable']
    minimum, maximum = bounds
    wanted_min = _cad_cast("Sequence[int | float]", wanted['min'])
    wanted_max = _cad_cast("Sequence[int | float]", wanted['max'])
    if wanted.get('mode', 'inside') == 'inside':
        matches = _entity_bbox_inside(minimum, maximum, wanted_min, wanted_max, tolerance)
    else:
        matches = _entity_bbox_intersects(minimum, maximum, wanted_min, wanted_max, tolerance)
    return [] if matches else ['bbox']


def _component_level_reasons(level: "Mapping[str, object]", bounds: "tuple[Sequence[int | float], Sequence[int | float]] | None", tolerance: float) -> list[str]:
    if bounds is None:
        actual = None
    else:
        minimum, maximum = bounds
        index = 'xyz'.index(_cad_cast("str", level['axis']))
        if level.get('at', 'center') == 'center':
            actual = _entity_level_center(minimum, maximum, index)
        elif level.get('at') == 'min':
            actual = _entity_level_endpoint(minimum, index)
        else:
            actual = _entity_level_endpoint(maximum, index)
    interval = _cad_cast("tuple[int | float | None, int | float | None]", level['value'])
    return [] if _entity_in(actual, interval, tolerance) else ['level']


def _component_query_fields(data: "JsonObject", count_interval: "Callable[[object, str], tuple[int | None, int | None]]", default_expect: object) -> tuple[int | None, int | None]:
    _entity_fields(data, optional=_ENTITY_QUERY_FIELDS)
    if 'schemaVersion' in data and (type(data['schemaVersion']) is not int or data['schemaVersion'] != 1):
        raise ValueError('schemaVersion must be 1')
    if 'instances' in data and type(data['instances']) is not bool:
        raise ValueError('instances must be boolean')
    if data.get('unique') and 'expect' in data:
        raise ValueError('unique and expect are exclusive')
    return count_interval(data.get('expect', default_expect), 'expect')


def _component_query_identity(ctx: "_CadComponentSelectionContext") -> None:
    ctx.assert_identity()


def _component_frame_scope_target(ctx: "_CadComponentSelectionContext", frame_value: "JsonValue") -> "tuple[adsk.fusion.Component, adsk.fusion.Occurrence | None, list[int | float]]":
    if not isinstance(frame_value, dict):
        raise ValueError('frame must be context, component, root, or a frame descriptor')
    frame = _entity_json_object(frame_value, 'frame')
    _entity_fields(frame, optional=('component', 'occurrence'))
    if not frame:
        raise ValueError('Empty frame descriptor')
    component, occurrence = _cad_context_scope(ctx, frame)
    ctx.ref(occurrence or component)
    return component, occurrence, _cad_cast("list[int | float]", list(_ENTITY_IDENTITY))


def _component_frame_datum_target(ctx: "_CadComponentSelectionContext", frame_value: "JsonValue") -> "tuple[adsk.fusion.Component, adsk.fusion.Occurrence | None, list[int | float]]":
    if not isinstance(frame_value, dict):
        raise ValueError('frame must be context, component, root, or a frame descriptor')
    frame = _entity_json_object(frame_value, 'frame')
    _entity_fields(frame, optional=('component', 'occurrence', 'datum'))
    if not frame:
        raise ValueError('Empty frame descriptor')
    component, occurrence = _cad_context_scope(ctx, frame)
    ctx.ref(occurrence or component)
    datum_name = frame['datum']
    if not isinstance(datum_name, str):
        raise ValueError('datum must be a frame name')
    attributes = _cad_cast("_CadAttributes", component.attributes)
    attribute = attributes.itemByName(_ENTITY_FRAME_GROUP, datum_name)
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
    return component, occurrence, local


def _component_frame_sketch_target(ctx: "_CadComponentSelectionContext", frame_value: "JsonValue") -> "tuple[adsk.fusion.Component, adsk.fusion.Occurrence | None, list[int | float]]":
    if not isinstance(frame_value, dict):
        raise ValueError('frame must be context, component, root, or a frame descriptor')
    frame = _entity_json_object(frame_value, 'frame')
    _entity_fields(frame, ('sketch',))
    sketch = ctx.resolve(frame['sketch'], 'sketch')
    native = _cad_cast("adsk.fusion.Sketch", getattr(sketch, 'nativeObject', None) or sketch)
    points = [
        _entity_sketch_model_point(native, point)
        for point in ((0, 0, 0), (1, 0, 0), (0, 1, 0), (0, 0, 1))
    ]
    local = [
        points[column + 1][row] - points[0][row] if column < 3 else points[0][row]
        for row in range(3) for column in range(4)
    ] + [0, 0, 0, 1]
    component = _cad_owner(sketch)
    if component is None:
        raise ValueError('Sketch frame has no owning component')
    ctx.ref(sketch)
    occurrence = _cad_cast("adsk.fusion.Occurrence | None", getattr(sketch, 'assemblyContext', None))
    return component, occurrence, _entity_matrix(local)


def _component_frame_invalid_name(_ctx: "_CadComponentSelectionContext", _frame: "JsonValue") -> "tuple[adsk.fusion.Component, adsk.fusion.Occurrence | None, list[int | float]]":
    raise ValueError('frame must be context, component, root, or a frame descriptor')


def _component_query_frame(data: "JsonObject") -> "str | JsonObject":
    frame = data.get('frame', 'context')
    if not isinstance(frame, (str, dict)):
        raise ValueError('frame must be context, component, root, or a frame descriptor')
    if isinstance(frame, dict):
        frame = _entity_json_object(frame, 'frame')
    return frame


def _component_group_by_validate(value: "JsonValue") -> list[str]:
    if not isinstance(value, list) or any(
            not isinstance(key, str) or key not in _COMPONENT_GROUP_FIELDS
            for key in value):
        raise ValueError('groupBy must be distinct supported grouping fields')
    group_by = _cad_cast("list[str]", value)
    if len(set(group_by)) != len(group_by):
        raise ValueError('groupBy must be distinct supported grouping fields')
    return group_by


def _component_matches(candidates: "Sequence[adsk.core.Base]", predicates: "Sequence[Callable[[adsk.core.Base], list[str]]]") -> list["adsk.core.Base"]:
    matches: list["adsk.core.Base"] = []
    for entity in candidates:
        reasons: list[str] = []
        for predicate in predicates:
            reasons.extend(predicate(entity))
        if not reasons:
            matches.append(entity)
    return matches
