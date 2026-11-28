def _entity_find(ctx: "CadContext", data: "JsonObject") -> "JsonRecord":
    matches, result = _entity_query(ctx, data)
    result['operation'] = 'entity.find'
    legacy_filters_value = data.get('filters', {})
    legacy_filters = _entity_json_object(legacy_filters_value, 'filters') if isinstance(legacy_filters_value, dict) else {}
    legacy = (set(data) <= {'kind', 'component', 'occurrence', 'filters', 'unique'}
              and set(legacy_filters) <= {'name', 'geometry', 'radius', 'axis', 'position', 'tolerance', 'angleTolerance'}
              and not isinstance(legacy_filters.get('radius'), dict))
    if data.get('unique'):
        _cad_unique(matches, 'Geometry search')
        if legacy:
            return ctx.describe(matches[0])
        row = _cad_cast("JsonRecord", _cad_cast("Sequence[JsonValue]", result['entities'])[0])
        for key in ('schemaVersion', 'operation', 'success', 'status', 'documentIdentity', 'units', 'affected', 'warnings', 'method', 'limitations', 'provenance'):
            row[key] = result[key]
        return row
    if legacy:
        return {'entities': [ctx.describe(e) for e in matches], 'count': len(matches)}
    return result
