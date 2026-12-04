"""Method-owned observed profiles and edge stages for entity.stats."""


def _entity_stats_body_proxy(
        entity: "adsk.core.Base",
        occurrence: "adsk.fusion.Occurrence | None"
        ) -> "adsk.core.Base":
    if occurrence is not None or getattr(entity, 'assemblyContext', None) is not None:
        raise ValueError('Observed body query requires native root topology')
    if entity.objectType != 'adsk::fusion::BRepBody':
        raise ValueError('Observed body query candidate changed kind')
    return entity


def _entity_stats_body_reference(
        ctx: "_CadRootBodyContext",
        body: "adsk.core.Base"
        ) -> "JsonRecord":
    if body.objectType != 'adsk::fusion::BRepBody':
        raise ValueError('Observed body reference kind changed')
    if getattr(body, 'parentComponent', None) != ctx.root:
        raise ValueError('Observed body left the pinned root component')
    token = getattr(body, 'entityToken', None)
    if not isinstance(token, str) or not token:
        raise ValueError('Observed body has no resolvable entity token')
    return _cad_cast(
        'JsonRecord',
        ctx.ref(_cad_cast('adsk.fusion.BRepBody', body))
    )


def _entity_stats_observe_bodies(
        ctx: "_CadRootBodyContext",
        bodies: "Sequence[adsk.core.Base]"
        ) -> "list[JsonRecord]":
    observed: list[JsonRecord] = []
    seen_tokens: list[str] = []
    for body in bodies:
        if body.objectType != 'adsk::fusion::BRepBody':
            raise ValueError('Observed entity is no longer a BRepBody')
        if body.isValid is not True:
            raise ValueError('Invalid body; re-query current topology')
        if getattr(body, 'assemblyContext', None) is not None:
            raise ValueError('Observed body occurrence context is unsupported')
        reference = _entity_stats_body_reference(ctx, body)
        token = _cad_cast('str', reference['token'])
        if token in seen_tokens:
            raise RuntimeError('Observed body selection contains a duplicate token')
        seen_tokens.append(token)
        resolved = list(ctx.design.findEntityByToken(token))
        if len(resolved) != 1 or resolved[0] != body:
            raise ValueError('Observed body token does not resolve to this entity')
        observed.append({
            'token': token,
            'entityType': body.objectType,
            'owner': {'kind': 'component', 'name': 'root'},
        })
    return observed


def _entity_stats_assert_observed_bodies(
        ctx: "_CadRootBodyContext",
        bodies: "Sequence[adsk.core.Base]",
        observed: "Sequence[JsonRecord]",
        candidate_count: int,
        observed_candidate_count: int
        ) -> None:
    if candidate_count != observed_candidate_count or len(bodies) != len(observed):
        raise RuntimeError('Body selection changed after shape observation')
    resolved_by_observation: list[adsk.core.Base] = []
    for item in observed:
        token = item.get('token')
        if not isinstance(token, str) or not token:
            raise ValueError('Observed body token is invalid')
        resolved = list(ctx.design.findEntityByToken(token))
        if len(resolved) != 1:
            raise RuntimeError('Observed body token no longer resolves')
        resolved_by_observation.append(resolved[0])
    seen_bodies: list[adsk.core.Base] = []
    for body, resolved, expected in zip(bodies, resolved_by_observation, observed):
        if resolved != body or any(previous == body for previous in seen_bodies):
            raise RuntimeError('Observed body identity, uniqueness, or order changed')
        seen_bodies.append(body)
        if (
                body.objectType != expected.get('entityType') or
                body.objectType != 'adsk::fusion::BRepBody' or
                body.isValid is not True or
                getattr(body, 'parentComponent', None) != ctx.root or
                getattr(body, 'assemblyContext', None) is not None or
                expected.get('owner') != {'kind': 'component', 'name': 'root'}):
            raise RuntimeError('Observed body owner or shape changed')


def _entity_stats_build_body_result(
        ctx: "_CadRootBodyContext",
        data: "JsonObject",
        bodies: "Sequence[adsk.core.Base]",
        query: "JsonRecord",
        rejected: "Sequence[JsonRecord]",
        rows: "Sequence[JsonRecord]"
        ) -> "JsonRecord":
    if len(rows) != len(bodies):
        raise RuntimeError('Observed body descriptions do not match selection')
    expect = _cad_cast('JsonRecord', query['expect'])
    expect_max = _cad_cast('int | None', expect['max'])
    passed = _cad_cast(bool, query['success'])
    document = ctx.doc
    data_file = getattr(document, 'dataFile', None)
    return {
        'schemaVersion': 1,
        'operation': 'entity.stats',
        'success': passed,
        'status': 'pass' if passed else 'fail',
        'documentIdentity': {
            'name': document.name,
            'creationId': getattr(document, 'creationId', None),
            'fileId': getattr(data_file, 'id', None),
            'version': getattr(data_file, 'versionNumber', None),
        },
        'entities': list(rows),
        'refs': [_entity_stats_body_reference(ctx, body) for body in bodies],
        'count': len(bodies),
        'candidateCount': query['candidateCount'],
        'rejected': list(rejected),
        'ambiguous': (
            [_entity_stats_body_reference(ctx, body) for body in bodies]
            if expect_max is not None and len(bodies) > expect_max
            else []
        ),
        'expect': expect,
        'statistics': _entity_statistics(rows),
        'groups': [],
        'units': {'length': 'cm', 'angle': 'rad', 'area': 'cm^2', 'volume': 'cm^3'},
        'frame': 'context',
        'associativity': 'snapshot',
        'affected': [],
        'warnings': [],
        'method': 'current native topology, analytic filters and conservative transformed AABB',
        'limitations': [
            'Re-run after topology, pose, or parameter changes; no native selection rule is stored.',
            'Bounding boxes are conservative transformed native boxes, not exact containment.',
            'Grouping uses exact values; axis grouping canonicalizes unoriented directions to 12 decimals.',
        ],
        'provenance': {'query': data},
    }


def _entity_stats_native_proxy(
        entity: "adsk.core.Base",
        occurrence: "adsk.fusion.Occurrence | None"
        ) -> "adsk.core.Base":
    if occurrence is not None or getattr(entity, 'assemblyContext', None) is not None:
        raise ValueError('Observed edge fixture accepts native root topology only')
    return entity


def _cad_items(collection: '_CadItemCollection[_CadItem]') -> 'list[_CadItem]':
    return [collection.item(index) for index in range(collection.count)]


def _entity_stats_edge_reference(
        ctx: "CadContext",
        entity: "adsk.core.Base"
        ) -> "JsonRecord":
    object_type = entity.objectType
    if object_type == 'adsk::fusion::BRepEdge':
        kind = 'edge'
        body = getattr(entity, 'body', None)
        owner = getattr(body, 'parentComponent', None)
    elif object_type == 'adsk::fusion::BRepBody':
        kind = 'body'
        owner = getattr(entity, 'parentComponent', None)
    else:
        raise ValueError('Observed edge reference kind changed')
    if owner != ctx.root:
        raise ValueError('Observed edge reference left the pinned root component')
    return {
        'token': getattr(entity, 'entityToken', None),
        'kind': kind,
        'name': getattr(entity, 'name', None),
        'component': {'kind': 'component', 'name': 'root'},
    }


def _entity_stats_observe_edge_matches(
        ctx: "CadContext",
        matches: "Sequence[adsk.core.Base]"
        ) -> "list[JsonRecord]":
    observed: list[JsonRecord] = []
    for edge in matches:
        if edge.objectType != 'adsk::fusion::BRepEdge':
            raise ValueError('Observed entity is no longer a BRepEdge')
        if edge.isValid is not True:
            raise ValueError('Invalid edge; re-query current topology')
        if getattr(edge, 'assemblyContext', None) is not None:
            raise ValueError('Observed edge occurrence context is unsupported')
        geometry = getattr(edge, 'geometry', None)
        if geometry is None:
            raise ValueError('Observed edge geometry is unavailable')
        geometry_type = _cad_type(_cad_cast('adsk.core.Base', geometry))
        token = getattr(edge, 'entityToken', None)
        if not isinstance(token, str) or not token:
            raise ValueError('Observed edge has no resolvable entity token')
        resolved = list(ctx.design.findEntityByToken(token))
        if len(resolved) != 1 or resolved[0] != edge:
            raise ValueError('Observed edge token does not resolve to this entity')
        observed.append({
            'token': token,
            'entityType': edge.objectType,
            'geometryType': geometry_type,
        })
    return observed


def _entity_stats_assert_observed_edges(
        ctx: "CadContext",
        matches: "Sequence[adsk.core.Base]",
        observed: "Sequence[JsonRecord]",
        candidate_count: int,
        observed_candidate_count: int
        ) -> None:
    if candidate_count != observed_candidate_count or len(matches) != len(observed):
        raise RuntimeError('Edge selection changed after geometry observation')
    resolved_by_observation: list[adsk.core.Base] = []
    for item in observed:
        token = item.get('token')
        if not isinstance(token, str) or not token:
            raise ValueError('Observed edge token is invalid')
        resolved = list(ctx.design.findEntityByToken(token))
        if len(resolved) != 1:
            raise RuntimeError('Observed edge token no longer resolves')
        resolved_by_observation.append(resolved[0])
    seen_edges: list[adsk.core.Base] = []
    for edge, resolved, expected in zip(matches, resolved_by_observation, observed):
        if resolved != edge or any(previous == edge for previous in seen_edges):
            raise RuntimeError('Observed edge identity, uniqueness, or order changed')
        seen_edges.append(edge)
        if (
                expected.get('entityType') != edge.objectType or
                getattr(edge, 'assemblyContext', None) is not None):
            raise RuntimeError('Observed edge shape or occurrence context changed')
        geometry = getattr(edge, 'geometry', None)
        if (
                geometry is None or
                _cad_type(_cad_cast('adsk.core.Base', geometry)) != expected.get('geometryType')):
            raise RuntimeError('Observed edge geometry shape changed')
    if len(matches) != len(observed):
        raise RuntimeError('Observed edge selection contains a stale entity')


def _entity_stats_assert_empty_edges(
        _ctx: "CadContext",
        matches: "Sequence[adsk.core.Base]",
        observed: "Sequence[JsonRecord]",
        candidate_count: int,
        observed_candidate_count: int
        ) -> None:
    if candidate_count != observed_candidate_count or matches or observed:
        raise RuntimeError('Previously empty edge selection changed')


def _entity_stats_describe_native_edge(
        ctx: "CadContext",
        edge: "adsk.core.Base",
        frame: str,
        describe_geometry: "Callable[[object], dict[str, object]]"
        ) -> "JsonRecord":
    native_edge = _cad_cast('adsk.fusion.BRepEdge', edge)
    row = _cad_cast('JsonRecord', _cad_entity_native_edge_snapshot(
        native_edge, _entity_stats_edge_reference(ctx, edge), describe_geometry)
    )
    row['body'] = _entity_stats_edge_reference(ctx, native_edge.body)
    row['frame'] = frame
    row['associativity'] = 'snapshot'
    row['occurrencePath'] = None
    geometry = _cad_cast('JsonRecord', row['geometry'])
    geometry.pop('space', None)
    geometry['frame'] = frame
    geometry['directionUnits'] = 'unitless'
    bounds = _cad_cast('JsonRecord', row['boundingBox'])
    bounds['frame'] = frame
    bounds['method'] = 'transformed native AABB (conservative)'
    return row


def _entity_stats_build_observed_edge_result(
        ctx: "CadContext",
        data: "JsonObject",
        matches: "Sequence[adsk.core.Base]",
        query: "JsonRecord",
        rejected: "Sequence[JsonRecord]",
        observed: "Sequence[JsonRecord]",
        observed_candidate_count: int,
        frame: str,
        validate_selection: "Callable[[CadContext, Sequence[adsk.core.Base], Sequence[JsonRecord], int, int], None]",
        rows: "Sequence[JsonRecord]"
        ) -> "JsonRecord":
    candidate_count = _cad_cast('int', query['candidateCount'])
    validate_selection(
        ctx, matches, observed, candidate_count, observed_candidate_count)
    group_by = _reference_query_validate_group_by(data.get('groupBy', []))
    if any(key not in ('body', 'geometry') for key in group_by):
        raise ValueError('Observed edge grouping supports body and geometry')
    if len(rows) != len(matches):
        raise RuntimeError('Observed edge descriptions do not match selection')
    rows = list(rows)
    groups: dict[str, tuple[JsonRecord, list[JsonRecord]]] = {}
    for row in rows:
        keys: JsonRecord = {}
        for key in group_by:
            if key == 'body':
                keys[key] = row['body']
            else:
                geometry = _cad_cast('JsonRecord', row['geometry'])
                keys[key] = geometry.get('type')
        if group_by:
            group_key = json.dumps(keys, sort_keys=True)
            group = groups.get(group_key)
            if group is None:
                group_rows: list[JsonRecord] = []
                group = (keys, group_rows)
                groups[group_key] = group
            group[1].append(row)
    expect = _cad_cast('JsonRecord', query['expect'])
    expect_max = _cad_cast('int | None', expect['max'])
    passed = _cad_cast(bool, query['success'])
    document = ctx.doc
    data_file = getattr(document, 'dataFile', None)
    return {
        'schemaVersion': 1,
        'operation': 'entity.stats',
        'success': passed,
        'status': 'pass' if passed else 'fail',
        'documentIdentity': {
            'name': document.name,
            'creationId': getattr(document, 'creationId', None),
            'fileId': getattr(data_file, 'id', None),
            'version': getattr(data_file, 'versionNumber', None),
        },
        'entities': rows,
        'refs': [_entity_stats_edge_reference(ctx, edge) for edge in matches],
        'count': len(matches),
        'candidateCount': query['candidateCount'],
        'rejected': list(rejected),
        'ambiguous': (
            [_entity_stats_edge_reference(ctx, edge) for edge in matches]
            if expect_max is not None and len(matches) > expect_max
            else []
        ),
        'expect': expect,
        'statistics': _entity_statistics(rows),
        'groups': [
            {
                'key': keys,
                'count': len(group_rows),
                'entities': group_rows,
                'statistics': _entity_statistics(group_rows),
            }
            for keys, group_rows in groups.values()
        ],
        'units': {'length': 'cm', 'angle': 'rad', 'area': 'cm^2', 'volume': 'cm^3'},
        'frame': frame,
        'associativity': 'snapshot',
        'affected': [],
        'warnings': [],
        'method': 'current native topology, analytic filters and conservative transformed AABB',
        'limitations': [
            'Re-run after topology, pose, or parameter changes; no native selection rule is stored.',
            'Bounding boxes are conservative transformed native boxes, not exact containment.',
            'Grouping uses exact values; axis grouping canonicalizes unoriented directions to 12 decimals.',
        ],
        'provenance': {'query': data},
    }


def _entity_stats_build_empty_edge_result(
        ctx: "CadContext",
        data: "JsonObject",
        matches: "Sequence[adsk.core.Base]",
        query: "JsonRecord",
        rejected: "Sequence[JsonRecord]",
        observed: "Sequence[JsonRecord]",
        observed_candidate_count: int,
        frame: str,
        validate_selection: "Callable[[CadContext, Sequence[adsk.core.Base], Sequence[JsonRecord], int, int], None]"
        ) -> "JsonRecord":
    candidate_count = _cad_cast('int', query['candidateCount'])
    validate_selection(
        ctx, matches, observed, candidate_count, observed_candidate_count)
    group_by = _reference_query_validate_group_by(data.get('groupBy', []))
    if any(key not in ('body', 'geometry') for key in group_by):
        raise ValueError('Observed edge grouping supports body and geometry')
    expect = _cad_cast('JsonRecord', query['expect'])
    document = ctx.doc
    data_file = getattr(document, 'dataFile', None)
    return {
        'schemaVersion': 1,
        'operation': 'entity.stats',
        'success': _cad_cast(bool, query['success']),
        'status': _cad_cast(str, query['status']),
        'documentIdentity': {
            'name': document.name,
            'creationId': getattr(document, 'creationId', None),
            'fileId': getattr(data_file, 'id', None),
            'version': getattr(data_file, 'versionNumber', None),
        },
        'entities': [],
        'refs': [],
        'count': 0,
        'candidateCount': query['candidateCount'],
        'rejected': list(rejected),
        'ambiguous': [],
        'expect': expect,
        'statistics': _entity_statistics([]),
        'groups': [],
        'units': {'length': 'cm', 'angle': 'rad', 'area': 'cm^2', 'volume': 'cm^3'},
        'frame': frame,
        'associativity': 'snapshot',
        'affected': [],
        'warnings': [],
        'method': 'current native topology, analytic filters and conservative transformed AABB',
        'limitations': [
            'Re-run after topology, pose, or parameter changes; no native selection rule is stored.',
            'Bounding boxes are conservative transformed native boxes, not exact containment.',
            'Grouping uses exact values; axis grouping canonicalizes unoriented directions to 12 decimals.',
        ],
        'provenance': {'query': data},
    }


def _entity_stats_component_reference(
        ctx: "CadContext",
        component: "adsk.core.Base"
        ) -> "JsonRecord":
    if component.objectType != 'adsk::fusion::Component':
        raise ValueError('Observed component kind changed')
    if component == ctx.root:
        return {'kind': 'component', 'name': 'root'}
    token = getattr(component, 'entityToken', None)
    name = getattr(component, 'name', None)
    if not isinstance(token, str) or not token or not isinstance(name, str):
        raise ValueError('Observed component identity changed')
    return {'token': token, 'kind': 'component', 'name': name}


def _entity_stats_observe_components(
        ctx: "CadContext",
        matches: "Sequence[adsk.core.Base]"
        ) -> "list[JsonRecord]":
    observed: list[JsonRecord] = []
    seen: list[adsk.core.Base] = []
    for component in matches:
        if component.objectType != 'adsk::fusion::Component':
            raise ValueError('Observed entity is no longer a Component')
        name = getattr(component, 'name', None)
        if not isinstance(name, str):
            raise ValueError('Observed component name changed')
        valid = getattr(component, 'isValid', None)
        if type(valid) is not bool:
            raise ValueError('Observed component validity shape changed')
        reference = _entity_stats_component_reference(ctx, component)
        if component != ctx.root:
            token = reference.get('token')
            if not isinstance(token, str):
                raise ValueError('Observed component token is invalid')
            resolved = list(ctx.design.findEntityByToken(token))
            if len(resolved) != 1 or resolved[0] != component:
                raise ValueError('Observed component token does not resolve to this entity')
        if any(previous == component for previous in seen):
            raise RuntimeError('Observed component selection contains a duplicate entity')
        seen.append(component)
        observed.append({
            'reference': reference,
            'name': name,
            'objectType': component.objectType,
            'isValid': valid,
        })
    return observed


def _entity_stats_query_component(
        ctx: "CadContext",
        data: "JsonObject",
        count_interval: "Callable[[object, str], tuple[int | None, int | None]]"
        ) -> tuple[list["adsk.core.Base"], "JsonRecord", list["JsonRecord"]]:
    _entity_input_keys(
        data, optional=('schemaVersion', 'kind', 'filters', 'expect'))
    if 'schemaVersion' in data and (
            type(data['schemaVersion']) is not int or data['schemaVersion'] != 1):
        raise ValueError('schemaVersion must be 1')
    if data.get('kind') != 'component':
        raise ValueError('Observed component query kind changed')
    expected = count_interval(data.get('expect', {'min': 0}), 'expect')
    filters = _entity_json_object(data.get('filters', {}), 'filters')
    _entity_input_keys(filters, required=('name',))
    name = _entity_name_filter(filters['name'])
    _component_query_identity(ctx)
    candidates = _component_global_candidates(ctx, ctx.root, None)
    matches: list[adsk.core.Base] = []
    rejected: list[JsonRecord] = []
    for component in candidates:
        reasons = _entity_name_reasons(
            getattr(component, 'name', None), name)
        if reasons:
            rejected.append({
                'ref': _entity_stats_component_reference(ctx, component),
                'reasons': reasons,
            })
        else:
            matches.append(component)
    passed = _entity_in(len(matches), expected)
    _component_query_identity(ctx)
    query: JsonRecord = {
        'success': passed,
        'status': 'pass' if passed else 'fail',
        'count': len(matches),
        'candidateCount': len(candidates),
        'expect': {'min': expected[0], 'max': expected[1], 'passed': passed},
    }
    return matches, query, rejected


def _entity_stats_occurrence_reference(
        ctx: "CadContext",
        occurrence: "adsk.core.Base"
        ) -> "JsonRecord":
    if occurrence.objectType != 'adsk::fusion::Occurrence':
        raise ValueError('Observed entity kind changed')
    token = getattr(occurrence, 'entityToken', None)
    name = getattr(occurrence, 'name', None)
    path = getattr(occurrence, 'fullPathName', None)
    if (
            not isinstance(token, str) or not token
            or not isinstance(name, str) or not isinstance(path, str)):
        raise ValueError('Observed occurrence identity changed')
    component = getattr(occurrence, 'component', None)
    if component is None:
        raise ValueError('Observed occurrence component changed')
    component_entity = _cad_cast('adsk.core.Base', component)
    return {
        'token': token,
        'kind': 'occurrence',
        'name': name,
        'component': _entity_stats_component_reference(ctx, component_entity),
        'path': path,
    }


def _entity_stats_observe_occurrences(
        ctx: "CadContext",
        matches: "Sequence[adsk.core.Base]"
        ) -> "list[JsonRecord]":
    observed: list[JsonRecord] = []
    seen: list[adsk.core.Base] = []
    for occurrence in matches:
        if occurrence.objectType != 'adsk::fusion::Occurrence':
            raise ValueError('Observed entity is no longer an Occurrence')
        name = getattr(occurrence, 'name', None)
        if not isinstance(name, str):
            raise ValueError('Observed occurrence name changed')
        valid = getattr(occurrence, 'isValid', None)
        if type(valid) is not bool:
            raise ValueError('Observed occurrence validity shape changed')
        bounds_value = getattr(occurrence, 'boundingBox', None)
        if bounds_value is None:
            raise ValueError('Observed occurrence bounding-box shape changed')
        bounds = _cad_cast('adsk.core.BoundingBox3D', bounds_value)
        if bounds.objectType != 'adsk::core::BoundingBox3D':
            raise ValueError('Observed occurrence bounding-box shape changed')
        transform_value = getattr(occurrence, 'transform2', None)
        if transform_value is None:
            raise ValueError('Observed occurrence transform shape changed')
        transform = _cad_cast('adsk.core.Matrix3D', transform_value)
        if transform.objectType != 'adsk::core::Matrix3D':
            raise ValueError('Observed occurrence transform shape changed')
        reference = _entity_stats_occurrence_reference(ctx, occurrence)
        token = reference['token']
        if not isinstance(token, str):
            raise ValueError('Observed occurrence token is invalid')
        resolved = list(ctx.design.findEntityByToken(token))
        if len(resolved) != 1 or resolved[0] != occurrence:
            raise ValueError('Observed occurrence token does not resolve to this entity')
        if any(previous == occurrence for previous in seen):
            raise RuntimeError('Observed occurrence selection contains a duplicate entity')
        seen.append(occurrence)
        observed.append({
            'reference': reference,
            'name': name,
            'objectType': occurrence.objectType,
            'isValid': valid,
            'boundingBoxType': bounds.objectType,
            'transformType': transform.objectType,
        })
    return observed


def _entity_stats_occurrence_description(
        occurrence: "_EntityFusionTypes.Occurrence",
        reference: "JsonRecord"
        ) -> "JsonRecord":
    object_type = occurrence.objectType
    if object_type != 'adsk::fusion::Occurrence':
        raise ValueError('Occurrence description shape changed')
    if set(reference) != {'token', 'kind', 'name', 'component', 'path'}:
        raise ValueError('Occurrence reference shape changed')
    token = reference.get('token')
    name = reference.get('name')
    path = reference.get('path')
    if (
            reference.get('kind') != 'occurrence'
            or not isinstance(token, str)
            or not isinstance(name, str)
            or not isinstance(path, str)):
        raise ValueError('Occurrence reference identity changed')

    result = dict(reference)
    result['objectType'] = object_type
    valid = occurrence.isValid
    if type(valid) is not bool:
        raise ValueError('Occurrence validity shape changed')
    result['isValid'] = valid
    visible = occurrence.isVisible
    if type(visible) is not bool:
        raise ValueError('Occurrence visibility shape changed')
    result['isVisible'] = visible
    for key in ('isSolid', 'isSuppressed', 'errorOrWarningMessage'):
        if hasattr(occurrence, key):
            raise ValueError('Occurrence description shape changed')
    if hasattr(occurrence, 'healthState'):
        raise ValueError('Occurrence description shape changed')
    bounds = occurrence.boundingBox
    if bounds.objectType != 'adsk::core::BoundingBox3D':
        raise ValueError('Occurrence bounding-box shape changed')
    minimum = bounds.minPoint
    maximum = bounds.maxPoint
    result['boundingBox'] = {
        'min': [float(minimum.x), float(minimum.y), float(minimum.z)],
        'max': [float(maximum.x), float(maximum.y), float(maximum.z)],
        'units': 'cm',
    }
    if hasattr(occurrence, 'geometry'):
        raise ValueError('Occurrence description shape changed')
    for key in ('area', 'volume', 'length'):
        if hasattr(occurrence, key):
            raise ValueError('Occurrence description shape changed')
    transform = occurrence.transform2
    if transform.objectType != 'adsk::core::Matrix3D':
        raise ValueError('Occurrence transform shape changed')
    result['transform'] = {
        'type': 'Matrix3D',
        'matrix': list(transform.asArray()),
    }
    if (
            occurrence.entityToken != token
            or occurrence.name != name
            or occurrence.fullPathName != path):
        raise ValueError('Occurrence identity changed during description')
    return result


def _entity_stats_query_occurrence(
        ctx: "CadContext",
        data: "JsonObject",
        count_interval: "Callable[[object, str], tuple[int | None, int | None]]"
        ) -> tuple[list["adsk.core.Base"], "JsonRecord", list["JsonRecord"]]:
    _entity_input_keys(
        data, optional=('schemaVersion', 'kind', 'filters', 'expect'))
    if 'schemaVersion' in data and (
            type(data['schemaVersion']) is not int or data['schemaVersion'] != 1):
        raise ValueError('schemaVersion must be 1')
    if data.get('kind') != 'occurrence':
        raise ValueError('Observed occurrence query kind changed')
    expected = count_interval(data.get('expect', {'min': 0}), 'expect')
    filters = _entity_json_object(data.get('filters', {}), 'filters')
    _entity_input_keys(filters, required=('name',))
    name = _entity_name_filter(filters['name'])
    ctx.assert_identity()
    candidates = _cad_entities_occurrence(ctx.root)
    matches: list[adsk.core.Base] = []
    rejected: list[JsonRecord] = []
    for occurrence in candidates:
        reasons = _entity_name_reasons(
            getattr(occurrence, 'name', None), name)
        if reasons:
            rejected.append({
                'ref': _entity_stats_occurrence_reference(ctx, occurrence),
                'reasons': reasons,
            })
        else:
            matches.append(occurrence)
    passed = _entity_in(len(matches), expected)
    ctx.assert_identity()
    query: JsonRecord = {
        'success': passed,
        'status': 'pass' if passed else 'fail',
        'count': len(matches),
        'candidateCount': len(candidates),
        'expect': {'min': expected[0], 'max': expected[1], 'passed': passed},
    }
    return matches, query, rejected


def _entity_stats_parameter_reference(
        parameter: "adsk.core.Base"
        ) -> "JsonRecord":
    if parameter.objectType not in (
            'adsk::fusion::UserParameter', 'adsk::fusion::ModelParameter'):
        raise ValueError('Observed entity kind changed')
    token = getattr(parameter, 'entityToken', None)
    name = getattr(parameter, 'name', None)
    if not isinstance(token, str) or not token or not isinstance(name, str):
        raise ValueError('Observed parameter identity changed')
    return {'token': token, 'kind': 'parameter', 'name': name}


class _EntityStatsParameterContext:
    def __init__(
            self, doc: "adsk.core.Document", design: "adsk.fusion.Design"
            ) -> None:
        self.doc = doc
        self.design = design
        self._document_creation_id = doc.creationId

    def assert_identity(self) -> None:
        if not self.doc.isValid or self.doc.creationId != self._document_creation_id:
            raise RuntimeError('Pinned document identity changed during parameter resolution')
        if self.design.parentDocument != self.doc:
            raise RuntimeError('Design no longer belongs to the pinned document')


def _entity_stats_observe_parameters(
        ctx: "_EntityStatsParameterContext",
        matches: "Sequence[adsk.core.Base]"
        ) -> "list[JsonRecord]":
    observed: list[JsonRecord] = []
    seen: list[adsk.core.Base] = []
    for parameter in matches:
        if parameter.objectType != 'adsk::fusion::UserParameter':
            raise ValueError('Observed parameter profile requires a UserParameter')
        name = getattr(parameter, 'name', None)
        if not isinstance(name, str):
            raise ValueError('Observed parameter name changed')
        valid = getattr(parameter, 'isValid', None)
        if type(valid) is not bool:
            raise ValueError('Observed parameter validity shape changed')
        unit = getattr(parameter, 'unit', None)
        if not isinstance(unit, str):
            raise ValueError('Observed parameter unit shape changed')
        value_type = 'text' if unit.lower() == 'text' else 'numeric'
        reference = _entity_stats_parameter_reference(parameter)
        token = reference['token']
        if not isinstance(token, str):
            raise ValueError('Observed parameter token is invalid')
        resolved = list(ctx.design.findEntityByToken(token))
        if len(resolved) != 1 or resolved[0] != parameter:
            raise ValueError('Observed parameter token does not resolve to this entity')
        if any(previous == parameter for previous in seen):
            raise RuntimeError('Observed parameter selection contains a duplicate entity')
        seen.append(parameter)
        observed.append({
            'reference': reference,
            'name': name,
            'objectType': parameter.objectType,
            'isValid': valid,
            'valueType': value_type,
        })
    return observed


def _entity_stats_numeric_parameter_description(
        parameter: "_EntityFusionTypes.UserParameter",
        reference: "JsonRecord"
        ) -> "JsonRecord":
    object_type = parameter.objectType
    if object_type != 'adsk::fusion::UserParameter':
        raise ValueError('Numeric parameter description shape changed')
    if set(reference) != {'token', 'kind', 'name'}:
        raise ValueError('Parameter reference shape changed')
    token = reference.get('token')
    name = reference.get('name')
    if (
            reference.get('kind') != 'parameter'
            or not isinstance(token, str)
            or not isinstance(name, str)):
        raise ValueError('Parameter reference identity changed')
    unit = parameter.unit
    if unit.lower() == 'text':
        raise ValueError('Numeric parameter unit shape changed')
    is_valid = parameter.isValid
    if type(is_valid) is not bool:
        raise ValueError('Parameter validity shape changed')
    for key in (
            'isVisible', 'isSolid', 'isSuppressed', 'errorOrWarningMessage',
            'healthState', 'boundingBox', 'geometry', 'area', 'volume', 'length'):
        if hasattr(parameter, key):
            raise ValueError('Parameter description shape changed')
    expression = parameter.expression
    value = parameter.value
    comment = parameter.comment
    if type(value) not in (int, float):
        raise ValueError('Numeric parameter snapshot shape changed')
    attribute = parameter.attributes.itemByName('fmcad.parameter', 'metadata')
    result = dict(reference)
    result.update({
        'objectType': object_type,
        'isValid': is_valid,
        'expression': expression,
        'unit': unit,
        'value': value,
        'valueType': 'numeric',
        'valueUnits': 'Fusion internal units (cm, rad, kg, s)',
        'comment': comment,
        'metadata': json.loads(attribute.value) if attribute else {},
    })
    if (
            parameter.entityToken != token
            or parameter.name != name
            or parameter.objectType != object_type):
        raise ValueError('Parameter identity changed during description')
    return result


def _entity_stats_text_parameter_description(
        parameter: "_EntityFusionTypes.UserParameter",
        reference: "JsonRecord"
        ) -> "JsonRecord":
    object_type = parameter.objectType
    if object_type != 'adsk::fusion::UserParameter':
        raise ValueError('Text parameter description shape changed')
    if set(reference) != {'token', 'kind', 'name'}:
        raise ValueError('Parameter reference shape changed')
    token = reference.get('token')
    name = reference.get('name')
    if (
            reference.get('kind') != 'parameter'
            or not isinstance(token, str)
            or not isinstance(name, str)):
        raise ValueError('Parameter reference identity changed')
    unit = parameter.unit
    if unit.lower() != 'text':
        raise ValueError('Text parameter unit shape changed')
    is_valid = parameter.isValid
    if type(is_valid) is not bool:
        raise ValueError('Parameter validity shape changed')
    for key in (
            'isVisible', 'isSolid', 'isSuppressed', 'errorOrWarningMessage',
            'healthState', 'boundingBox', 'geometry', 'area', 'volume', 'length'):
        if hasattr(parameter, key):
            raise ValueError('Parameter description shape changed')
    expression = parameter.expression
    value = parameter.textValue
    comment = parameter.comment
    attribute = parameter.attributes.itemByName('fmcad.parameter', 'metadata')
    result = dict(reference)
    result.update({
        'objectType': object_type,
        'isValid': is_valid,
        'expression': expression,
        'unit': unit,
        'value': value,
        'valueType': 'text',
        'valueUnits': None,
        'comment': comment,
        'metadata': json.loads(attribute.value) if attribute else {},
    })
    if (
            parameter.entityToken != token
            or parameter.name != name
            or parameter.objectType != object_type):
        raise ValueError('Parameter identity changed during description')
    return result


def _entity_stats_query_parameter(
        ctx: "_EntityStatsParameterContext",
        data: "JsonObject",
        count_interval: "Callable[[object, str], tuple[int | None, int | None]]"
        ) -> tuple[list["adsk.core.Base"], "JsonRecord", list["JsonRecord"]]:
    _entity_input_keys(
        data, optional=('schemaVersion', 'kind', 'filters', 'expect'))
    if 'schemaVersion' in data and (
            type(data['schemaVersion']) is not int or data['schemaVersion'] != 1):
        raise ValueError('schemaVersion must be 1')
    if data.get('kind') != 'parameter':
        raise ValueError('Observed parameter query kind changed')
    expected = count_interval(data.get('expect', {'min': 0}), 'expect')
    filters = _entity_json_object(data.get('filters', {}), 'filters')
    _entity_input_keys(filters, required=('name',))
    name = _entity_name_filter(filters['name'])
    ctx.assert_identity()
    candidates = _cad_entities_parameter(ctx.design)
    matches: list[adsk.core.Base] = []
    rejected: list[JsonRecord] = []
    for parameter in candidates:
        reasons = _entity_name_reasons(
            getattr(parameter, 'name', None), name)
        if reasons:
            rejected.append({
                'ref': _entity_stats_parameter_reference(parameter),
                'reasons': reasons,
            })
        else:
            matches.append(parameter)
    passed = _entity_in(len(matches), expected)
    ctx.assert_identity()
    query: JsonRecord = {
        'success': passed,
        'status': 'pass' if passed else 'fail',
        'count': len(matches),
        'candidateCount': len(candidates),
        'expect': {'min': expected[0], 'max': expected[1], 'passed': passed},
    }
    return matches, query, rejected


def _entity_stats_build_named_profile_result(
        document: "adsk.core.Document",
        data: "JsonObject",
        matches: "Sequence[adsk.core.Base]",
        query: "JsonRecord",
        rejected: "Sequence[JsonRecord]",
        references: "Sequence[JsonRecord]",
        rows: "Sequence[JsonRecord]",
        expect: "JsonRecord",
        ambiguous: bool
        ) -> "JsonRecord":
    if len(matches) != len(references) or len(matches) != len(rows):
        raise RuntimeError('Observed entity descriptions do not match selection')
    data_file = getattr(document, 'dataFile', None)
    kind = data.get('kind')
    if kind == 'parameter':
        method = 'current native parameter expression, value and metadata'
        limitations = [
            'Re-run after parameter changes; no native selection rule is stored.',
        ]
    elif kind == 'occurrence':
        method = 'current native occurrence identity, transform and bounding box'
        limitations = [
            'Re-run after occurrence, pose, or topology changes; no native selection rule is stored.',
        ]
    else:
        method = 'current native component identity and bounding box'
        limitations = [
            'Re-run after component or topology changes; no native selection rule is stored.',
        ]
    return {
        'schemaVersion': 1,
        'operation': 'entity.stats',
        'success': query['success'],
        'status': query['status'],
        'documentIdentity': {
            'name': document.name,
            'creationId': getattr(document, 'creationId', None),
            'fileId': getattr(data_file, 'id', None),
            'version': getattr(data_file, 'versionNumber', None),
        },
        'entities': list(rows),
        'refs': list(references),
        'count': len(matches),
        'candidateCount': query['candidateCount'],
        'rejected': list(rejected),
        'ambiguous': list(references) if ambiguous else [],
        'expect': expect,
        'statistics': _entity_statistics_missing(rows),
        'groups': [],
        'units': {'length': 'cm', 'angle': 'rad', 'area': 'cm^2', 'volume': 'cm^3'},
        'frame': 'context',
        'associativity': 'snapshot',
        'affected': [],
        'warnings': [],
        'method': method,
        'limitations': limitations,
        'provenance': {'query': data},
    }
