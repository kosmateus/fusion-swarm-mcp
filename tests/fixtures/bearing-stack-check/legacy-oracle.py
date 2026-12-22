"""Frozen legacy oracle extracted verbatim from fmcad d4d5b6d127a89b9b05b325f235b4a56e478176ab."""

import math

import re

from collections.abc import Mapping as _fastener_fusion_Mapping

from typing import cast as _fastener_fusion_cast

from typing import cast as _geometry_model_fields_cast



def _model_fields(data: object, required: tuple[str, ...] = (), optional: tuple[str, ...] = ()) -> None:
    if not isinstance(data, dict):
        raise ValueError('Command data must be an object')
    fields = _geometry_model_fields_cast('dict[str, object]', data)
    missing = set(required) - fields.keys()
    unknown = fields.keys() - set(required) - set(optional)
    if missing or unknown:
        raise ValueError('Missing inputs: %s; unsupported inputs: %s' %
                         (sorted(missing), sorted(unknown)))
    if 'name' in fields and (not isinstance(fields['name'], str) or not fields['name'].strip()):
        raise ValueError('name must be a nonempty string')
    for key in ('visible', 'construction', 'fixed', 'delete', 'confirm', 'driving', 'linked',
                'symmetric', 'solid', 'closed', 'reverse', 'tangentChain', 'keepTools',
                'extend', 'internal', 'modeled', 'rightHanded'):
        if key in fields and type(fields[key]) is not bool:
            raise ValueError(key + ' must be boolean')



def _fm(ctx: "CadContext", expression: object) -> float:
    return ctx.length(expression) * 10.0



def _fastener_contract(ctx: "CadContext", operation: str,
                       result: _fastener_fusion_Mapping[str, "JsonValue"],
                       status: str = 'pass', read_only: bool = True,
                       associativity: str | None = None,
                       warnings: list["JsonValue"] | None = None,
                       limitations: list["JsonValue"] | None = None,
                       **extra: "JsonValue") -> "JsonObject":
    identity = None
    if hasattr(ctx, 'doc') and getattr(ctx.doc, 'name', None) is not None:
        identity = {'creationId': getattr(ctx.doc, 'creationId', None), 'name': ctx.doc.name}
    component = None
    if hasattr(ctx, 'component') and hasattr(ctx, 'ref'):
        try:
            component = ctx.ref(ctx.component)
        except Exception:
            component = None
    result_values = dict(result)
    affected = list(_fastener_fusion_cast(list["JsonValue"], result_values.pop('affected', [])))
    out: "JsonObject" = _fastener_fusion_cast("JsonObject", dict(schemaVersion=1, operation=operation, status=status, success=status == 'pass',
                documentIdentity=identity,
                units={'length': 'mm', 'angle': 'rad', 'force': 'N', 'torque': 'N*m', 'pressure': 'MPa'},
                frame={'space': 'component', 'component': component},
                associativity=associativity or ('snapshot' if read_only else 'recipeRegeneration'),
                warnings=list(warnings or []),
                method='GM16 fastener/mount/bearing/shaft/retention/snap evaluation',
                limitations=['No universal clearance, torque or fit is derived from diameter alone; use declared material/process/vendor data.',
                             'Analytical evaluations; geometry does not certify strength, fatigue or assembly feasibility.'] + list(limitations or []),
                provenance={'requirement': 'GM16', 'source': 'docs/FASTENERS.md'},
                affected=affected))
    out.update(extra)
    out.update(result_values)
    return out



def _bearing_stack(ctx: "CadContext", data: "JsonObject") -> "JsonObject":
    _model_fields(data, ('schemaVersion', 'frame', 'rings', 'journal', 'seat'),
                  ('fits', 'shaftClearance', 'housingClearance', 'radialInternalClearance',
                   'shoulder', 'spacer', 'retainer', 'arrangement', 'axialLoad'))
    if data.get('schemaVersion') != 1 or data.get('frame') != 'component':
        raise ValueError('bearing.stack-check requires schemaVersion:1 and frame:component')
    rings = data['rings']
    if not isinstance(rings, dict):
        raise ValueError('rings must be an object')
    _model_fields(rings, ('inner', 'outer'), ())
    inner_ring = rings['inner']
    outer_ring = rings['outer']
    for key in ('inner', 'outer'):
        if not isinstance(rings[key], dict):
            raise ValueError('rings.' + key + ' must be an object')
        _model_fields(rings[key], (), ('bore', 'od', 'width'))
    inner_ring = _fastener_fusion_cast("JsonObject", inner_ring)
    outer_ring = _fastener_fusion_cast("JsonObject", outer_ring)
    journal = _fm(ctx, data['journal'])
    seat = _fm(ctx, data['seat'])
    if journal <= 0 or seat <= 0:
        raise ValueError('journal and seat must be positive')
    inner_bore = _fm(ctx, inner_ring['bore']) if 'bore' in inner_ring else journal
    outer_od = _fm(ctx, outer_ring['od']) if 'od' in outer_ring else seat
    fits = data.get('fits', {})
    if not isinstance(fits, dict):
        raise ValueError('fits must be an object')
    _model_fields(fits, (), ('shaft', 'housing'))
    shaft_fit = fits.get('shaft')
    housing_fit = fits.get('housing')
    shaft_clearance = _fm(ctx, data['shaftClearance']) if 'shaftClearance' in data else None
    housing_clearance = _fm(ctx, data['housingClearance']) if 'housingClearance' in data else None
    if shaft_fit is None and shaft_clearance is None:
        raise ValueError('declare fits.shaft or shaftClearance')
    if housing_fit is None and housing_clearance is None:
        raise ValueError('declare fits.housing or housingClearance')
    checks: list["JsonObject"] = []
    status = 'pass'
    fit: str = ''
    if shaft_clearance is not None:
        fit = 'interference' if shaft_clearance < 0 else 'clearance' if shaft_clearance > 0 else 'transition'
        checks.append({'check': 'shaft-fit', 'status': 'pass', 'fit': fit,
                       'clearance': {'value': shaft_clearance, 'units': 'mm'}})
    else:
        checks.append({'check': 'shaft-fit', 'status': 'pass', 'fit': shaft_fit,
                       'note': 'fit declared by class; clearance value not given'})
    if housing_clearance is not None:
        fit = 'interference' if housing_clearance < 0 else 'clearance' if housing_clearance > 0 else 'transition'
        checks.append({'check': 'housing-fit', 'status': 'pass', 'fit': fit,
                       'clearance': {'value': housing_clearance, 'units': 'mm'}})
    else:
        checks.append({'check': 'housing-fit', 'status': 'pass', 'fit': housing_fit,
                       'note': 'fit declared by class; clearance value not given'})
    arrangement = data.get('arrangement', 'fixed-floating')
    if arrangement not in ('fixed-floating', 'fixed-fixed', 'floating'):
        raise ValueError('arrangement must be fixed-floating, fixed-fixed or floating')
    shoulder = data.get('shoulder', {})
    shoulder = _fastener_fusion_cast("JsonObject", shoulder)
    retainer = data.get('retainer')
    fixed_ring = None
    if arrangement in ('fixed-floating', 'fixed-fixed'):
        fixed_ring = 'inner' if shoulder.get('inner') else 'outer' if shoulder.get('outer') else 'undeclared'
        checks.append({'check': 'fixed-ring', 'status': 'pass' if fixed_ring != 'undeclared' else 'unknown',
                       'fixedRing': fixed_ring,
                       'message': 'axial load chain runs through the fixed ring shoulder' if fixed_ring != 'undeclared' else 'no fixed ring shoulder declared'})
    radial = _fm(ctx, data['radialInternalClearance']) if 'radialInternalClearance' in data else None
    preload = 'none declared (no default preload is assumed)'
    result: "JsonObject" = {'rings': {'innerBore': {'value': inner_bore, 'units': 'mm'},
                        'outerOd': {'value': outer_od, 'units': 'mm'}},
              'journal': {'value': journal, 'units': 'mm'}, 'seat': {'value': seat, 'units': 'mm'},
              'shaftFit': shaft_fit or ('derived: ' + fit if shaft_clearance is not None else None),
              'housingFit': housing_fit or ('derived: ' + fit if housing_clearance is not None else None),
              'radialInternalClearance': {'value': radial, 'units': 'mm'} if radial is not None else None,
              'arrangement': arrangement, 'fixedRing': fixed_ring,
              'preload': preload, 'retainer': retainer, 'axialLoad': data.get('axialLoad'),
              'axialLoadChain': 'fixed ring -> shoulder -> spacer -> retainer' if fixed_ring else 'undeclared (no fixed ring)',
              'checks': checks}
    return _fastener_contract(ctx, 'bearing.stack-check', result, status=status, read_only=True,
                              limitations=['No default preload is assumed; floating arrangement clearance is declared, not derived.'])



class _LegacyContext:
    def __init__(self, document):
        self.doc = document
        self.component = object()

    def length(self, expression):
        if not isinstance(expression, str) or not expression.strip():
            raise ValueError("Dimension expressions must be nonempty strings with units or parameter references")
        match = re.fullmatch(
            r"\s*([+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?)\s*(mm|cm|m|in|ft)\s*",
            expression,
        )
        if match is None:
            raise ValueError("Invalid fixture length expression: " + expression)
        value = float(match.group(1))
        unit = match.group(2)
        centimeters = {"mm": 0.1, "cm": 1.0, "m": 100.0, "in": 2.54, "ft": 30.48}[unit]
        result = value * centimeters
        if not math.isfinite(result):
            raise ValueError("Non-finite fixture length")
        return result

    def ref(self, entity):
        if entity is not self.component:
            raise AssertionError("unexpected legacy component reference")
        return {"kind": "component", "name": "root"}


def bearing_stack_check(data, document):
    return _bearing_stack(_LegacyContext(document), data)
