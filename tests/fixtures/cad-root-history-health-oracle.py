# Frozen source: fmcad d4d5b6d127a89b9b05b325f235b4a56e478176ab.
# Exact historical definitions are offline test oracle code, never a CAD payload.
from typing import cast as _cad_cast

_assembly_fusion_cast = _cad_cast

_CAD_KINDS = {
    'Component': 'component', 'Occurrence': 'occurrence', 'BRepBody': 'body',
    'BRepFace': 'face', 'BRepEdge': 'edge', 'BRepVertex': 'vertex',
    'Sketch': 'sketch', 'Profile': 'profile', 'ConstructionPlane': 'plane',
    'ConstructionAxis': 'axis', 'ConstructionPoint': 'point', 'SketchPoint': 'point',
    'UserParameter': 'parameter', 'ModelParameter': 'parameter',
}


def _cad_items(collection: '_CadItemCollection[_CadItem] | list[_CadItem] | tuple[_CadItem, ...]') -> 'list[_CadItem]':
    if isinstance(collection, (list, tuple)):
        return list(collection)
    return [collection.item(i) for i in range(collection.count)]


def _cad_type(entity: 'adsk.core.Base') -> str:
    return entity.objectType.split('::')[-1]


def _cad_kind(entity: 'adsk.core.Base') -> str:
    name = _cad_type(entity)
    return _CAD_KINDS.get(name, 'feature' if name.endswith('Feature') else name)


def _cad_owner(entity: 'CadEntity') -> 'adsk.fusion.Component | None':
    native = _cad_cast('adsk.core.Base', getattr(entity, 'nativeObject', None) or entity)
    kind = _cad_kind(native)
    if kind == 'component':
        return _cad_cast('adsk.fusion.Component', native)
    if kind == 'occurrence':
        return _cad_cast('adsk.fusion.Occurrence', native).component
    if kind in ('plane', 'axis', 'point') and hasattr(native, 'component'):
        return _cad_cast('adsk.fusion.Component', getattr(native, 'component'))
    if hasattr(native, 'parentComponent'):
        return _cad_cast('adsk.fusion.Component', getattr(native, 'parentComponent'))
    if hasattr(native, 'body'):
        body = _cad_cast('adsk.fusion.BRepBody', getattr(native, 'body'))
        return _cad_cast('adsk.fusion.Component', getattr(body, 'parentComponent'))
    parent_sketch = _cad_cast('adsk.fusion.Sketch | None', getattr(native, 'parentSketch', None))
    if parent_sketch is not None:
        return _cad_cast('adsk.fusion.Component', getattr(parent_sketch, 'parentComponent'))
    return None


def _cad_fields(data: 'Mapping[str, object]', required: tuple[str, ...]=(), optional: tuple[str, ...]=()) -> None:
    missing = set(required) - data.keys()
    unknown = data.keys() - set(required) - set(optional)
    if missing or unknown:
        raise ValueError('Missing inputs: %s; unsupported inputs: %s' % (sorted(missing), sorted(unknown)))
    for key in ('confirm', 'overwrite', 'unique', 'replace', 'includeModel'):
        if key in data and type(data[key]) is not bool:
            raise ValueError(key + ' must be boolean')


class _CadRootHistoryHealthFrozenContext:
    def __init__(self, root, design):
        self.root = root
        self.design = design
        self._profile_selections = []

    def resolve(self, reference, kind=None):
        raise AssertionError('root oracle must not resolve selectors')

    def ref(self, entity: 'adsk.core.Base') -> 'JsonRecord':
        # Fusion exposes a root token that findEntityByToken may not resolve.
        if entity == self.root:
            return {'kind': 'component', 'name': 'root'}
        result: JsonRecord = {'token': _cad_cast('str | None', getattr(entity, 'entityToken', None)), 'kind': _cad_kind(entity),
                  'name': _cad_cast('str | None', getattr(entity, 'name', None))}
        owner = _cad_owner(entity)
        if owner is not None and owner != entity:
            result['component'] = self.ref(owner)
        occurrence = _cad_cast('adsk.fusion.Occurrence | None', getattr(entity, 'assemblyContext', None))
        if occurrence is not None and result['kind'] != 'occurrence':
            result['occurrence'] = self.ref(occurrence)
        if result['kind'] == 'occurrence':
            result['path'] = _cad_cast('adsk.fusion.Occurrence', entity).fullPathName
        if result['kind'] == 'profile':
            result['sketch'] = self.ref(_cad_cast('adsk.fusion.Profile', entity).parentSketch)
            for selected, index in self._profile_selections:
                if selected == entity:
                    result['index'] = index
                    break
        return result


def _measure_history_key(ctx: "CadContext", item: "CadEntity") -> str:
    try:
        kind = _cad_kind(item)
    except Exception:
        kind = None
    if kind == 'parameter':
        name = getattr(item, 'name', None)
        if isinstance(name, str) and name:
            return 'parameter:' + name
    try:
        ref: object = _cad_cast(object, ctx.ref(item))
        if isinstance(ref, dict) and _cad_cast("JsonObject", ref).get('token'):
            return 'token:' + str(_cad_cast("JsonObject", ref)['token'])
    except Exception:
        pass
    return 'object:%s' % id(item)


def _measure_health(ctx: "CadContext", items: "Sequence[adsk.fusion.TimelineObject] | None" = None,
                    owner: "adsk.fusion.Component | None" = None, recursive: bool = True,
                    allow_suppressed: "Sequence[CadEntity]" = ()) -> "list[JsonObject]":
    """Walk exposed timeline groups; never infer health for unvisited children."""
    if items is None:
        items = _cad_items(ctx.design.timeline)
    states = adsk.fusion.FeatureHealthStates
    names = ('HealthyFeatureHealthState', 'WarningFeatureHealthState', 'ErrorFeatureHealthState', 'SuppressedFeatureHealthState')
    allowed: set[str] = {_measure_history_key(ctx, item) for item in allow_suppressed}
    seen: dict[str, str] = {}
    rows: list[JsonObject] = []

    def walk(item: "adsk.fusion.TimelineObject", path: str) -> bool:
        is_group = _cad_cast(object, getattr(item, 'isGroup', False)) is True
        if is_group:
            group_state = _cad_cast(int | None, getattr(item, 'healthState', None))
            group_state_name = next((name for name in names if hasattr(states, name) and
                                     _cad_cast(int, getattr(states, name)) == group_state), 'unknown')
            group_row: JsonObject = {'index': int(path.rsplit('/', 1)[-1]), 'path': path,
                         'name': _cad_cast("JsonValue", getattr(item, 'name', None)),
                         'isGroup': True, 'healthState': int(group_state) if group_state is not None else None,
                         'state': group_state_name,
                         'message': _cad_cast("JsonValue", getattr(item, 'errorOrWarningMessage', '')),
                         'suppressed': bool(getattr(item, 'isSuppressed', False)),
                         'rolledBack': bool(getattr(item, 'isRolledBack', False))}
            child_start = len(rows)
            if recursive:
                children: list[str] = []
                for child_index in range(_cad_cast("adsk.fusion.TimelineGroup", item).count):
                    child_path = path + '/' + str(child_index)
                    if walk(_cad_cast("adsk.fusion.TimelineGroup", item).item(child_index), child_path):
                        children.append(child_path)
                group_row['visitedChildren'] = children
                group_row['childCount'] = _cad_cast("adsk.fusion.TimelineGroup", item).count
            else:
                group_row['childCount'] = _cad_cast("adsk.fusion.TimelineGroup", item).count
                group_row['unvisitedChildren'] = _cad_cast("adsk.fusion.TimelineGroup", item).count
            has_children = bool(group_row.get('visitedChildren'))
            if owner is not None and recursive and not has_children:
                del rows[child_start:]
                return False
            rows.insert(child_start, group_row)
            return has_children if recursive else True

        entity = _cad_cast("CadEntity", getattr(item, 'entity', None) or item)
        if owner is not None:
            try:
                item_owner = _cad_owner(entity)
                if item_owner not in (None, owner):
                    return False
            except Exception:
                item_owner = None
        else:
            try:
                item_owner = _cad_owner(entity)
            except Exception:
                item_owner = None
        key = _measure_history_key(ctx, entity)
        if key in seen:
            rows.append({'index': int(path.rsplit('/', 1)[-1]), 'path': path,
                         'name': _cad_cast("JsonValue", getattr(item, 'name', None)),
                         'duplicate': True, 'duplicateOf': seen[key]})
            return True
        seen[key] = path
        state = _cad_cast(int | None, getattr(item, 'healthState', None))
        state_name = next((name for name in names if hasattr(states, name) and
                           _cad_cast(int, getattr(states, name)) == state), 'unknown')
        row: JsonObject = {'index': int(path.rsplit('/', 1)[-1]), 'path': path,
               'name': _cad_cast("JsonValue", getattr(item, 'name', None)),
               'healthState': int(state) if state is not None else None,
               'state': 'unknown' if owner is not None and item_owner is None else state_name,
               'ownerUnknown': item_owner is None,
               'message': _cad_cast("JsonValue", getattr(item, 'errorOrWarningMessage', '')),
               'suppressed': bool(getattr(item, 'isSuppressed', False)),
               'rolledBack': bool(getattr(item, 'isRolledBack', False))}
        try:
            row['ref'] = ctx.ref(entity)
        except Exception:
            row['ref'] = None
        row['suppressedAllowed'] = row['suppressed'] and key in allowed
        rows.append(row)
        return True

    for index, item in enumerate(items):
        walk(item, str(index))
    return rows


def _measure_health_passed(rows: "Sequence[JsonObject]", require_owner: bool = False) -> bool:
    for row in rows:
        if row.get('duplicate') is True:
            continue
        if row.get('isGroup') is True:
            if row.get('state') not in ('HealthyFeatureHealthState', 'unknown') or \
                    row.get('suppressed') or row.get('rolledBack'):
                return False
            continue
        if require_owner and row.get('ownerUnknown'):
            return False
        if not (row.get('state') == 'HealthyFeatureHealthState' or
                row.get('state') == 'SuppressedFeatureHealthState' and row.get('suppressedAllowed')):
            return False
        if row.get('rolledBack'):
            return False
    return True


def _assembly_history_check(ctx: "CadContext", data: "JsonObject",
                            recomputed: bool = False) -> "JsonObject":
    _cad_fields(data, optional=('scope', 'recursive', 'allowSuppressed'))
    recursive = data.get('recursive', True)
    if type(recursive) is not bool:
        raise ValueError('recursive must be boolean')
    scope = data.get('scope', 'root')
    owner = None
    if scope == 'root':
        items = _cad_items(ctx.design.timeline)
        scope_result = {'root': ctx.ref(ctx.root)}
    elif isinstance(scope, dict) and set(scope) == {'component'}:
        owner = ctx.resolve(scope['component'], 'component')
        items = _cad_items(ctx.design.timeline)
        scope_result = {'component': ctx.ref(owner)}
    elif isinstance(scope, dict) and set(scope) == {'group'}:
        group = _assembly_history_group(ctx, scope['group'])
        items = [group]
        scope_result = {'group': scope['group']}
    else:
        raise ValueError("scope must be 'root', {component:REF}, or {group:TIMELINE_PATH}")
    allowed_refs = data.get('allowSuppressed', [])
    if not isinstance(allowed_refs, list):
        raise ValueError('allowSuppressed must be an array of feature refs')
    allowed = [ctx.resolve(ref, 'feature') for ref in allowed_refs]
    rows = _measure_health(ctx, items, owner=owner, recursive=recursive,
                           allow_suppressed=allowed)
    leaves = [row for row in rows if not row.get('isGroup') and not row.get('duplicate')]
    unvisited = sum(_assembly_fusion_cast(int, row.get('unvisitedChildren', 0)) for row in rows)
    unknown_leaves = sum(not row.get('isGroup') and not row.get('duplicate') and
                         (row.get('state') == 'unknown' or owner is not None and
                          _assembly_fusion_cast(bool, row.get('ownerUnknown', False)))
                         for row in rows)
    healthy = _measure_health_passed(rows, require_owner=owner is not None) and not unvisited
    status = 'unknown' if unvisited or unknown_leaves else ('pass' if healthy else 'fail')
    return {'timeline': rows, 'markerPosition': ctx.design.timeline.markerPosition,
            'recomputed': recomputed, 'healthy': healthy, 'status': status,
            'recursive': recursive, 'scope': scope_result,
            'allowSuppressed': [ctx.ref(entity) for entity in allowed],
            'coverage': {'visitedLeaves': len(leaves), 'unknownLeaves': unknown_leaves,
                         'unvisitedChildren': unvisited}}
