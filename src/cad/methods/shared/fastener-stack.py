from typing import Protocol
from typing import cast as _fastener_cast


class _FastenerStackContext(_FastenerContractContext, Protocol):
    def length(self, expression: object) -> float: ...


def _fastener_mm(ctx: '_FastenerStackContext', expression: object) -> float:
    return ctx.length(expression) * 10.0


def _fastener_fields(data: object, required: tuple[str, ...],
                     optional: tuple[str, ...]) -> None:
    if not isinstance(data, dict):
        raise ValueError('Command data must be an object')
    fields = _fastener_cast('JsonObject', data)
    missing = set(required) - fields.keys()
    unknown = fields.keys() - set(required) - set(optional)
    if missing or unknown:
        raise ValueError('Missing inputs: %s; unsupported inputs: %s' %
                         (sorted(missing), sorted(unknown)))


def _fastener_stack_core(
        ctx: '_FastenerStackContext', data: 'JsonObject',
        top_level_optional_fields: 'tuple[str, ...]',
        screw_optional_fields: 'tuple[str, ...]',
        part_optional_fields: 'tuple[tuple[str, ...], ...]'
        ) -> 'tuple[JsonObject, float, float, str, list[JsonValue]]':
    _fastener_fields(
        data, ('schemaVersion', 'frame', 'screw', 'stack'),
        top_level_optional_fields)
    if data.get('schemaVersion') != 1 or data.get('frame') != 'component':
        raise ValueError('fastener.stack requires schemaVersion:1 and frame:component')
    screw = data['screw']
    if not isinstance(screw, dict):
        raise ValueError('screw must be an object')
    _fastener_fields(
        screw, ('length', 'threadLength'),
        screw_optional_fields)
    length = _fastener_mm(ctx, screw['length'])
    thread_length = _fastener_mm(ctx, screw['threadLength'])
    if length <= 0 or thread_length <= 0 or thread_length > length:
        raise ValueError('screw length and threadLength must be positive with threadLength <= length')
    stack = data['stack']
    if not isinstance(stack, list) or not stack:
        raise ValueError('stack must be a nonempty array of clamped parts')
    if len(part_optional_fields) != len(stack):
        raise ValueError('part field selection must match the stack')
    total = 0.0
    parts: list['JsonObject'] = []
    for index, part in enumerate(stack):
        if not isinstance(part, dict) or 'thickness' not in part:
            raise ValueError('each stack part requires a thickness')
        _fastener_fields(part, ('thickness',), part_optional_fields[index])
        thickness = _fastener_mm(ctx, part['thickness'])
        if thickness < 0:
            raise ValueError('part thickness must be nonnegative')
        total += thickness
        parts.append({
            'id': part.get('id'),
            'thickness': {'value': thickness, 'units': 'mm'},
            'material': part.get('material'),
        })
    engagement = thread_length - total
    torque = data.get('torque')
    result: 'JsonObject' = {
        'screw': screw,
        'clampedLength': {'value': total, 'units': 'mm'},
        'parts': parts,
        'engagement': {'value': engagement, 'units': 'mm'},
        'receptacle': data.get('receptacle'),
        'bottoming': None,
        'torque': torque if isinstance(torque, str) else None,
        'torqueStatus': 'declared' if isinstance(torque, str) else 'missing (not derived from diameter)',
        'toolAccess': None,
        'note': 'Engagement is threadLength minus clamped stack; torque is a declared datum, never derived from diameter.',
    }
    status = 'pass'
    warnings: list['JsonValue'] = []
    if engagement <= 0:
        status = 'fail'
        warnings.append('No thread engagement: threadLength does not exceed the clamped stack')
    return result, length, total, status, warnings


def _fastener_stack_receptacle_thread(
        ctx: '_FastenerStackContext', receptacle: 'JsonObject') -> float:
    return _fastener_mm(ctx, receptacle['threadLength'])


def _fastener_stack_bottoming(
        ctx: '_FastenerStackContext', length: float, total: float,
        receptacle: 'JsonObject') -> 'JsonObject':
    depth = _fastener_mm(ctx, receptacle['depth'])
    protrusion = length - total
    clearance = depth - protrusion
    return {
        'clearance': {'value': clearance, 'units': 'mm'},
        'bottomed': clearance < 0,
    }


def _fastener_stack_tool_plain(
        ctx: '_FastenerStackContext', value: object,
        optional_fields: 'tuple[str, ...]') -> 'JsonObject':
    if not isinstance(value, dict):
        raise ValueError('tool must be an object')
    tool = _fastener_cast('JsonObject', value)
    _fastener_fields(tool, ('diameter',), optional_fields)
    diameter = _fastener_mm(ctx, tool['diameter'])
    return {'diameter': {'value': diameter, 'units': 'mm'}}


def _fastener_stack_tool_recess(
        ctx: '_FastenerStackContext', value: object,
        optional_fields: 'tuple[str, ...]') -> 'JsonObject':
    if not isinstance(value, dict):
        raise ValueError('tool must be an object')
    tool = _fastener_cast('JsonObject', value)
    _fastener_fields(tool, ('diameter', 'recess'), optional_fields)
    diameter = _fastener_mm(ctx, tool['diameter'])
    recess = _fastener_mm(ctx, tool['recess'])
    return {
        'diameter': {'value': diameter, 'units': 'mm'},
        'recessDiameter': {'value': recess, 'units': 'mm'},
        'fits': diameter <= recess,
    }
