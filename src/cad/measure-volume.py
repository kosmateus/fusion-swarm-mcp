"""Method-owned volume result logic, independent of reference resolution."""
from math import isfinite as _measure_volume_isfinite
from typing import cast as _measure_volume_cast

import adsk.fusion as _measure_volume_fusion

_MEASURE_VOLUME_UNITS = {'mm3': 1000.0, 'cm3': 1.0, 'm3': 0.000001}


def _measure_volume_fields(data: dict[str, object]) -> None:
    missing = {'ref'} - data.keys()
    unknown = data.keys() - {'ref', 'units'}
    if missing or unknown:
        raise ValueError(
            'Missing inputs: %s; unsupported inputs: %s'
            % (sorted(missing), sorted(unknown)))


def _measure_volume_root(
        root: 'adsk.fusion.Component', data: dict[str, object]
        ) -> dict[str, object]:
    _measure_volume_fields(data)
    _measure_volume_value(0, data)
    result = _measure_volume_value(
        _measure_volume_physical_volume(root), data)
    reference = {'kind': 'component', 'name': 'root'}
    return dict(
        result, ref=reference,
        method='physical properties, high calculation accuracy',
        context={'space': 'assembly', 'component': reference})


def _measure_volume_value(value: float, data: dict[str, object]) -> dict[str, object]:
    units = _measure_volume_cast(str, data.get('units', 'mm3'))
    if units not in _MEASURE_VOLUME_UNITS:
        raise ValueError('Unsupported volume units: %s' % units)
    value = float(value) * _MEASURE_VOLUME_UNITS[units]
    if not _measure_volume_isfinite(value):
        raise ValueError('Measurement is non-finite')
    return {'value': value, 'units': units, 'dimension': 'volume'}


def _measure_volume_context(
        ctx: 'CadContext', entity: 'adsk.core.Base'
        ) -> dict[str, object]:
    kind = _cad_kind(entity)
    occurrence = (
        _measure_volume_cast('adsk.fusion.Occurrence', entity)
        if kind == 'occurrence'
        else _measure_volume_cast(
            'adsk.fusion.Occurrence | None',
            getattr(entity, 'assemblyContext', None)))
    if occurrence is not None:
        occurrences = ctx.root.allOccurrences
        if not any(
                occurrences.item(index) == occurrence
                for index in range(occurrences.count)):
            raise ValueError(
                'Assembly context must be a root-context occurrence; '
                'resolve its full occurrence path, not a nested native token')
        return {
            'space': 'assembly',
            'component': ctx.ref(ctx.root),
        }
    owner = _cad_owner(entity)
    return {
        'space': 'assembly' if owner == ctx.root else 'component local',
        'component': ctx.ref(owner or ctx.root),
    }


def _measure_volume_physical_volume(entity: 'adsk.core.Base') -> float:
    provider = _measure_volume_cast(
        'adsk.fusion.BRepBody | adsk.fusion.Component | adsk.fusion.Occurrence',
        entity)
    properties = provider.getPhysicalProperties(
        _measure_volume_cast(
            'adsk.fusion.CalculationAccuracy',
            _measure_volume_fusion.CalculationAccuracy.HighCalculationAccuracy))
    return float(properties.volume)


def _measure_volume_entity(
        ctx: 'CadContext',
        entity: 'adsk.core.Base',
        data: dict[str, object]
        ) -> dict[str, object]:
    context = _measure_volume_context(ctx, entity)
    _measure_volume_value(0, data)
    kind = _cad_kind(entity)
    if kind not in ('body', 'component', 'occurrence'):
        raise ValueError('volume requires a body, component, or occurrence')
    result = _measure_volume_value(
        _measure_volume_physical_volume(entity), data)
    return dict(
        result, ref=ctx.ref(entity),
        method='physical properties, high calculation accuracy',
        context=context)


def _measure_volume(
        ctx: 'CadContext',
        data: dict[str, object]
        ) -> dict[str, object]:
    """Offline adapter preserving the historical resolver-port behavior."""
    _measure_volume_fields(data)
    entity = ctx.resolve(data['ref'])
    return _measure_volume_entity(ctx, entity, data)
