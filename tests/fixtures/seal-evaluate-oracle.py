"""Pinned pure-domain oracle copied from canonical fmcad seal.evaluate sources.

Canonical runtime commit: d4d5b6d127a89b9b05b325f235b4a56e478176ab.
Adapter SHA256: bc0f13c044cd1190f86cc204a5e142ad35f346b55c3e359e6e2af4e2cf9a4ca9.
Seal-rule SHA256: c3f1b7c5c924715f9c22d00705408747bfb2366187c0cbad612b84cdc168b901.
Geometry-model SHA256: d669181d93ebf45e83fb6a1626d84e3aebe83c1ef0ca5d333f0b4a0923bff6cf.
This fixture intentionally keeps only the handler and the helpers it calls.
"""

import math as _seal_adapter_math
import math as _seal_rules_math
import re
from typing import cast as _cad_cast

CANONICAL_RUNTIME_SHA = "d4d5b6d127a89b9b05b325f235b4a56e478176ab"
_geometry_model_fields_cast = _cad_cast


class Context:
    def __init__(self):
        self.doc = type("Document", (), {"name": "Seal fixture", "creationId": "seal-fixture-1"})()
        self.component = object()

    def ref(self, entity):
        return {"kind": "component", "name": "root"}

    def length(self, expression):
        if not isinstance(expression, str) or not expression.strip():
            raise ValueError(
                "Dimension expressions must be nonempty strings with units or parameter references"
            )
        match = re.fullmatch(r"\s*(-?(?:\d+(?:\.\d*)?|\.\d+))\s*(mm|cm)\s*", expression)
        if match is None:
            raise ValueError(
                "Invalid or incompatible expression %r for units %r"
                % (expression.strip(), "cm")
            )
        value = float(match.group(1))
        return value / 10.0 if match.group(2) == "mm" else value


def _seal_mm(ctx: "CadContext", expression: object) -> float:
    return ctx.length(expression) * 10.0


def _seal_contract(ctx: "CadContext", operation: str, result: "JsonRecord", status: str = 'pass',
                   read_only: bool = True, associativity: "str | None" = None,
                   warnings: "list[str] | None" = None,
                   limitations: "list[str] | None" = None, **extra: "JsonValue") -> "JsonRecord":
    identity: JsonRecord | None = None
    if hasattr(ctx, 'doc') and getattr(ctx.doc, 'name', None) is not None:
        identity = {'creationId': getattr(ctx.doc, 'creationId', None), 'name': ctx.doc.name}
    component: JsonValue = None
    if hasattr(ctx, 'component') and hasattr(ctx, 'ref'):
        try:
            component = _cad_cast("JsonValue", ctx.ref(ctx.component))
        except Exception:
            component = None
    contract: JsonRecord = dict(schemaVersion=1, operation=operation, status=status, success=status == 'pass',
                documentIdentity=identity,
                units={'length': 'mm', 'angle': 'rad', 'volume': 'mm^3', 'ratio': '1'},
                frame={'space': 'component', 'component': component},
                associativity=associativity or ('snapshot' if read_only else 'recipeRegeneration'),
                warnings=list(warnings or []),
                method='GM15 seal geometry and seal-sequence resolution',
                limitations=['Geometry is a geometric envelope; it does not certify leak-tightness, contact pressure or service life.',
                             'Gland values come from declared dimensions/tolerances, never from diameter alone.'] + list(limitations or []),
                provenance={'requirement': 'GM15', 'source': 'docs/SEALS.md'},
                 affected=list(_cad_cast("Sequence[JsonValue]", result.pop('affected', []))), **extra, **result)
    return contract


def _o_ring_dimensions(ctx: "CadContext", o_ring: object) -> "_ORingDimensions":
    if not isinstance(o_ring, dict):
        raise ValueError('oRing must be an object with id and cs')
    o_ring_record = _cad_cast("JsonObject", o_ring)
    _model_fields(o_ring_record, ('id', 'cs'), ())
    inner = _seal_mm(ctx, o_ring_record['id'])
    cs = _seal_mm(ctx, o_ring_record['cs'])
    if inner <= 0 or cs <= 0 or cs >= inner:
        raise ValueError('o-ring id and cs must be positive with cs < id')
    mean = (inner + cs) / 2.0
    cross_radius = cs / 2.0
    return {'innerDiameter': inner, 'cs': cs, 'meanRadius': mean, 'crossRadius': cross_radius,
            'crossArea': _seal_adapter_math.pi * cross_radius * cross_radius,
            'volume': 2.0 * _seal_adapter_math.pi * _seal_adapter_math.pi * mean * cross_radius * cross_radius}


def _seal_evaluate(ctx: "CadContext", data: "JsonObject") -> "JsonRecord":
    _model_fields(data, ('schemaVersion', 'frame', 'oRing', 'gland'),
                  ('type', 'gap', 'swell', 'stretch', 'extrusionGapLimit', 'pressure', 'hardStop'))
    if data.get('schemaVersion') != 1 or data.get('frame') != 'component':
        raise ValueError('seal.evaluate requires schemaVersion:1 and frame:component')
    dims = _o_ring_dimensions(ctx, data['oRing'])
    gland_value = data['gland']
    if not isinstance(gland_value, dict):
        raise ValueError('gland must be an object')
    gland = gland_value
    _model_fields(gland, ('depth', 'width'), ())
    depth = _seal_mm(ctx, gland['depth'])
    width = _seal_mm(ctx, gland['width'])
    if depth <= 0 or width <= 0:
        raise ValueError('gland depth and width must be positive')
    swell = _seal_fraction(data.get('swell', 0.0), 'swell')
    cs_installed = dims['cs'] * _seal_adapter_math.sqrt(1.0 + swell)
    squeeze = (cs_installed - depth) / cs_installed
    fill = (_seal_adapter_math.pi / 4.0) * cs_installed * cs_installed / (depth * width)
    gland_volume = depth * width  # per unit length of the seal ring
    seal_area = (_seal_adapter_math.pi / 4.0) * cs_installed * cs_installed
    checks: list[JsonValue] = []
    status = 'pass'
    if squeeze <= 0 or squeeze >= 1:
        checks.append({'check': 'squeeze', 'status': 'fail', 'value': squeeze,
                       'message': 'squeeze must be in (0, 1); installed cs must exceed groove depth'})
        status = 'fail'
    else:
        checks.append({'check': 'squeeze', 'status': 'pass', 'value': squeeze})
    if fill <= 0:
        checks.append({'check': 'fill', 'status': 'fail', 'value': fill})
        status = 'fail'
    else:
        checks.append({'check': 'fill', 'status': 'pass', 'value': fill})
    if seal_area > gland_volume:
        checks.append({'check': 'gland-volume', 'status': 'fail',
                       'value': {'sealArea': seal_area, 'glandVolume': gland_volume},
                       'message': 'installed seal cross-section exceeds the groove area'})
        status = 'fail'
    else:
        checks.append({'check': 'gland-volume', 'status': 'pass',
                       'value': {'sealArea': seal_area, 'glandVolume': gland_volume}})
    if 'gap' in data:
        gap = _seal_mm(ctx, data['gap'])
        limit = _seal_mm(ctx, data['extrusionGapLimit']) if 'extrusionGapLimit' in data else None
        if limit is None:
            checks.append({'check': 'extrusion-gap', 'status': 'notEvaluated', 'value': {'value': gap, 'units': 'mm'},
                           'message': 'extrusion gap limit requires pressure and material hardness data; not derived from diameter'})
        else:
            ok = gap <= limit
            checks.append({'check': 'extrusion-gap', 'status': 'pass' if ok else 'fail',
                           'value': {'value': gap, 'units': 'mm'}, 'limit': {'value': limit, 'units': 'mm'}})
            status = 'fail' if not ok else status
    else:
        checks.append({'check': 'extrusion-gap', 'status': 'notEvaluated', 'message': 'no diametral clearance declared'})
    if 'hardStop' in data:
        hard_value = data['hardStop']
        if not isinstance(hard_value, dict):
            raise ValueError('hardStop must be an object')
        hard = hard_value
        _model_fields(hard, ('clearance',), ())
        clearance = _seal_mm(ctx, hard['clearance'])
        checks.append({'check': 'hard-stop', 'status': 'pass' if clearance >= 0 else 'fail',
                       'clearance': {'value': clearance, 'units': 'mm'}})
        status = 'fail' if clearance < 0 else status
    result: JsonRecord = {'type': data.get('type', 'radial'),
              'squeeze': squeeze, 'fill': fill,
              'sealCrossArea': {'value': seal_area, 'units': 'mm^2'},
              'glandCrossArea': {'value': gland_volume, 'units': 'mm^2'},
              'oRingVolume': {'value': dims['volume'], 'units': 'mm^3'},
              'installedCs': {'value': cs_installed, 'units': 'mm'},
              'installedEnvelope': 'geometric groove fit only; no material/sealing solution is implied',
              'checks': checks}
    return _seal_contract(ctx, 'seal.evaluate', result, status=status, read_only=True)


def _seal_fraction(value: object, label: str, maximum: float = 1.0) -> float:
    if isinstance(value, bool) or not isinstance(value, (int, float)) or not _seal_rules_math.isfinite(value):
        raise ValueError(label + ' must be a finite number')
    number = float(value)
    if not 0.0 <= number <= maximum:
        raise ValueError(label + ' must be in [0, ' + str(maximum) + ']')
    return number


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


def canonical_oracle(ctx, data):
    return _seal_evaluate(ctx, data)
