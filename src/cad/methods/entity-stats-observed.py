"""Method-owned observed edge stages for entity.stats."""


def _entity_stats_native_proxy(
        entity: "adsk.core.Base",
        occurrence: "adsk.fusion.Occurrence | None"
        ) -> "adsk.core.Base":
    if occurrence is not None or getattr(entity, 'assemblyContext', None) is not None:
        raise ValueError('Observed edge fixture accepts native root topology only')
    return entity


def _entity_stats_edge_reference(
        ctx: "CadContext",
        entity: "adsk.core.Base"
        ) -> "JsonRecord":
    if entity == ctx.root:
        return {'kind': 'component', 'name': 'root'}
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
            'occurrencePath': None,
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
    resolved_by_observation: list[list[adsk.core.Base]] = []
    for item in observed:
        token = item.get('token')
        if not isinstance(token, str) or not token:
            raise ValueError('Observed edge token is invalid')
        resolved = list(ctx.design.findEntityByToken(token))
        if len(resolved) != 1:
            raise RuntimeError('Observed edge token no longer resolves')
        resolved_by_observation.append(resolved)
    used: set[int] = set()
    for edge in matches:
        matches_for_edge = [
            index for index, resolved in enumerate(resolved_by_observation)
            if resolved[0] == edge
        ]
        if len(matches_for_edge) != 1 or matches_for_edge[0] in used:
            raise RuntimeError('Observed edge identity changed')
        index = matches_for_edge[0]
        used.add(index)
        expected = observed[index]
        if (
                expected.get('entityType') != edge.objectType or
                expected.get('occurrencePath') is not None or
                getattr(edge, 'assemblyContext', None) is not None):
            raise RuntimeError('Observed edge shape or occurrence context changed')
        geometry = getattr(edge, 'geometry', None)
        if (
                geometry is None or
                _cad_type(_cad_cast('adsk.core.Base', geometry)) != expected.get('geometryType')):
            raise RuntimeError('Observed edge geometry shape changed')
    if len(used) != len(observed):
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
        describe_edge: "Callable[[adsk.core.Base], JsonRecord] | None"
        ) -> "JsonRecord":
    candidate_count = _cad_cast('int', query['candidateCount'])
    validate_selection(
        ctx, matches, observed, candidate_count, observed_candidate_count)
    group_by = _reference_query_validate_group_by(data.get('groupBy', []))
    if any(key not in ('body', 'geometry') for key in group_by):
        raise ValueError('Observed edge grouping supports body and geometry')
    if matches and describe_edge is None:
        raise RuntimeError('Matched edges have no selected description profile')
    rows = [
        describe_edge(edge)
        for edge in matches
    ] if describe_edge is not None else []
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
