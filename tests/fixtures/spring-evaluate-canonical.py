"""Frozen canonical spring.evaluate oracle; source extracted from a pinned runtime."""

# Canonical commit: d4d5b6d127a89b9b05b325f235b4a56e478176ab

# Source SHA-256 pins:

# runtime/python/fmcad/adapters/fusion/spring.py: 68ee676b6f0be0cec8aff5983576cf479d9a07e1ea78df003d6b03726e5d10cf

# runtime/python/fmcad/domain/spring.py: 9cf2b1128e31aa988377b4a91a00a429f0d657150cf5fbe808b126c70c77124b

# runtime/python/fmcad/domain/geometry_model.py: d669181d93ebf45e83fb6a1626d84e3aebe83c1ef0ca5d333f0b4a0923bff6cf

# packages/core/src/application/modeling/spring.ts: 72c81150259ff74b723d9e3a15ef3e4d9695bb32f6ee024e1a8a86e7a6e296fd



import math as _spring_fusion_math

import re as _spring_fusion_re

import math as _spring_domain_math

import re as _spring_domain_re

from collections.abc import Mapping as _spring_fusion_Mapping

from typing import TypedDict as _spring_fusion_TypedDict

from typing import TypedDict as _spring_TypedDict

from typing import cast as _spring_fusion_cast

from typing import cast as _geometry_model_fields_cast



class _SpringGeometry(_spring_fusion_TypedDict):
    wireDiameter: float
    meanDiameter: float
    activeCoils: float
    totalCoils: float
    freeLength: float
    solidHeight: float
    pitch: float
    endStyle: str
    shearModulus: float
    density: float
    wireLength: float
    mass: float
    stiffness: float | None
    volume: float

class _SpringParameters(_spring_TypedDict):
    hand: str
    turns: float
    startPhase: float
    radius: float
    pitch: float
    height: float

class _SpringMetrics(_spring_TypedDict):
    turnLength: float
    arcLength: float
    curvature: float
    curvatureRadius: float | None

_SPRING_PRESSURE_MPA = {'Pa': 1e-6, 'kPa': 1e-3, 'MPa': 1.0, 'GPa': 1e3,
                        'N/mm^2': 1.0, 'N/mm2': 1.0, 'N/m^2': 1e-6,
                        'psi': 0.006894757293168, 'ksi': 6.894757293168}

_SPRING_DENSITY_KGPM3 = {'kg/m^3': 1.0, 'kg/m3': 1.0, 'g/cm^3': 1000.0, 'g/cm3': 1000.0,
                         'kg/mm^3': 1e9, 'kg/mm3': 1e9, 'lb/in^3': 27679.904710203,
                         'lb/in3': 27679.904710203}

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

def _spring_number(value: object, label: str, minimum: float | None = None,
                   integer: bool = False) -> float:
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        raise ValueError(label + ' must be a finite number')
    number = float(value)
    if not _spring_domain_math.isfinite(number):
        raise ValueError(label + ' must be finite')
    if integer and number != int(number):
        raise ValueError(label + ' must be an integer')
    if minimum is not None and number < minimum:
        raise ValueError(label + ' must be at least ' + str(minimum))
    return number

def _spring_measure(value: object, table: dict[str, float], label: str,
                    default: float | None = None) -> float:
    if default is not None and value is None:
        return default
    if isinstance(value, (int, float)) and not isinstance(value, bool):
        number = float(value)
        if not _spring_domain_math.isfinite(number):
            raise ValueError(label + ' must be finite')
        return number
    if not isinstance(value, str) or not value.strip():
        raise ValueError(label + ' must be a unit-bearing quantity or number')
    match = _spring_domain_re.match(r'^([+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?)\s*([A-Za-z0-9/_^]+)$', value.strip())
    if not match:
        raise ValueError(label + ' cannot be parsed as a quantity: ' + value)
    number, unit = float(match.group(1)), match.group(2)
    if unit not in table:
        raise ValueError(label + ' has an unsupported unit: ' + unit)
    return number * table[unit]

def _helix_metrics(params: _SpringParameters) -> _SpringMetrics:
    turn_length = _spring_domain_math.hypot(params['pitch'], 2.0 * _spring_domain_math.pi * params['radius'])
    arc_length = turn_length * params['turns']
    curvature = params['radius'] / (params['radius'] ** 2 + (params['pitch'] / (2.0 * _spring_domain_math.pi)) ** 2)
    return {'turnLength': turn_length, 'arcLength': arc_length,
            'curvature': curvature, 'curvatureRadius': 1.0 / curvature if curvature else None}

def _spring_length(ctx: "CadContext", expression: object) -> float:
    return ctx.length(expression) * 10.0

def _spring_contract(ctx: "CadContext", operation: str,
                     result: _spring_fusion_Mapping[str, "JsonValue"],
                     status: str = 'pass', read_only: bool = False,
                     associativity: str | None = None,
                     warnings: list[str] | None = None,
                     limitations: list[str] | None = None,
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
    affected = list(_spring_fusion_cast(list["JsonValue"], result_values.pop('affected', [])))
    out: "JsonObject" = _spring_fusion_cast("JsonObject", dict(schemaVersion=1, operation=operation, status=status, success=status == 'pass',
                documentIdentity=identity,
                units={'length': 'cm', 'angle': 'rad', 'pressure': 'MPa', 'mass': 'kg', 'stiffness': 'N/mm'},
                frame={'space': 'component', 'component': component},
                associativity=associativity or ('snapshot' if read_only else 'recipeRegeneration'),
                 warnings=list(warnings or []),
                method='GM12 helix/spring generation and engineering evaluation',
                 limitations=['BRep recipe; native Coil is never claimed or substituted.'] + list(limitations or []),
                provenance={'requirement': 'GM12', 'source': 'docs/HELIX_SPRING.md'},
                  affected=affected))
    out.update(extra)
    out.update(result_values)
    return out

def _spring_geometry(ctx: "CadContext", data: "JsonObject") -> _SpringGeometry:
    _model_fields(data, ('schemaVersion', 'frame', 'wireDiameter', 'meanDiameter',
                         'activeCoils', 'totalCoils', 'freeLength'),
                  ('material', 'shearModulus', 'density', 'endStyle', 'transition',
                   'operation', 'section', 'hand', 'name', 'installedLength', 'compressedLength',
                   'deflection', 'guide'))
    if data.get('schemaVersion') != 1 or data.get('frame') != 'component':
        raise ValueError('GM12 spring evaluation requires schemaVersion:1 and frame:component')
    wire = _spring_length(ctx, data['wireDiameter'])
    mean = _spring_length(ctx, data['meanDiameter'])
    if wire <= 0 or mean <= 0 or mean <= wire:
        raise ValueError('wireDiameter and meanDiameter must be positive with meanDiameter > wireDiameter')
    active = _spring_number(data['activeCoils'], 'activeCoils', minimum=0.0)
    total = _spring_number(data['totalCoils'], 'totalCoils', minimum=0.0)
    if total < active:
        raise ValueError('totalCoils must be at least activeCoils')
    free = _spring_length(ctx, data['freeLength'])
    if free <= 0:
        raise ValueError('freeLength must be positive')
    end_style = data.get('endStyle', 'plain')
    if end_style not in ('plain', 'ground', 'open'):
        raise ValueError('endStyle must be plain, ground or open')
    end_style = _spring_fusion_cast(str, end_style)
    shear = _spring_measure(data.get('shearModulus'), _SPRING_PRESSURE_MPA, 'shearModulus', default=79000.0)
    density = _spring_measure(data.get('density'), _SPRING_DENSITY_KGPM3, 'density', default=7850.0)
    radius = mean / 2.0
    solid = total * wire
    if free <= solid:
        raise ValueError('freeLength must exceed solid height (totalCoils * wireDiameter)')
    pitch = (free - wire) / active if active > 0 else 0.0
    params = _spring_fusion_cast("_SpringParameters", {
        'radius': radius, 'pitch': pitch, 'turns': total, 'height': pitch * total,
        'hand': _spring_fusion_cast(str, data.get('hand', 'right')), 'startPhase': 0.0})
    metrics = _helix_metrics(params)
    wire_length = metrics['arcLength']
    cross_section = _spring_fusion_math.pi * wire ** 2 / 4.0
    volume = wire_length * cross_section
    mass = volume * density * 1e-9  # mm^3 -> m^3 -> kg
    stiffness = shear * wire ** 4 / (8.0 * mean ** 3 * active) if active > 0 else None
    return _spring_fusion_cast(_SpringGeometry, {'wireDiameter': wire, 'meanDiameter': mean, 'activeCoils': active, 'totalCoils': total,
            'freeLength': free, 'solidHeight': solid, 'pitch': pitch, 'endStyle': end_style,
            'shearModulus': shear, 'density': density, 'wireLength': wire_length, 'mass': mass,
            'stiffness': stiffness, 'volume': volume})

def spring_evaluate(ctx: "CadContext", data: "JsonObject") -> "JsonObject":
    geometry = _spring_geometry(ctx, data)
    installed = _spring_length(ctx, data['installedLength']) if 'installedLength' in data else geometry['freeLength']
    compressed = None
    if 'compressedLength' in data:
        compressed = _spring_length(ctx, data['compressedLength'])
    elif 'deflection' in data:
        compressed = geometry['freeLength'] - _spring_length(ctx, data['deflection'])
    k = _spring_fusion_cast(float, geometry['stiffness'])
    forces: list["JsonObject"] = []
    if compressed is not None:
        if compressed < geometry['solidHeight']:
            raise ValueError('compressedLength is below solid height; material volume would change silently')
        forces.append({'state': 'compressed', 'deflection': {'value': geometry['freeLength'] - compressed, 'units': 'mm'},
                       'force': {'value': k * (geometry['freeLength'] - compressed), 'units': 'N'}})
    if installed != geometry['freeLength']:
        forces.append({'state': 'installed', 'deflection': {'value': geometry['freeLength'] - installed, 'units': 'mm'},
                       'force': {'value': k * (geometry['freeLength'] - installed), 'units': 'N'}})
    result = {'stiffness': {'value': k, 'units': 'N/mm'},
              'wireLength': {'value': geometry['wireLength'], 'units': 'mm'},
              'mass': {'value': geometry['mass'], 'units': 'kg'},
              'solidHeight': {'value': geometry['solidHeight'], 'units': 'mm'},
              'solidHeightMargin': {'value': geometry['freeLength'] - geometry['solidHeight'], 'units': 'mm'},
              'freeLength': {'value': geometry['freeLength'], 'units': 'mm'},
              'installedLength': {'value': installed, 'units': 'mm'},
              'compressedLength': {'value': compressed, 'units': 'mm'} if compressed is not None else None,
              'pitch': {'value': geometry['pitch'], 'units': 'mm'},
              'forces': forces,
              'model': {'stiffness': 'G * d^4 / (8 * D^3 * n)', 'activeCoilsUsed': True,
                        'solidHeight': 'totalCoils * wireDiameter', 'notes': 'Linear spring model; no buckling/fatigue. Active coils drive stiffness, total coils drive mass and solid height.'}}
    return _spring_contract(ctx, 'spring.evaluate', result, status='pass', read_only=True)
