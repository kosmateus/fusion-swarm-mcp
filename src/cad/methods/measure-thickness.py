import math
from typing import cast as _cad_cast
import adsk.core as _measure_thickness_core
import adsk.fusion as _cad_document_fusion

_cad_document_cast = _cad_cast


def _measure_thickness_geometry(entity: '_cad_document_fusion.BRepFace') -> '_measure_thickness_core.Base':
    return (_cad_cast(
        '_measure_thickness_core.Base', getattr(entity, 'worldGeometry'))
            if hasattr(entity, 'worldGeometry')
            else _cad_cast(
                '_measure_thickness_core.Base', entity.geometry))


def _measure_thickness_xyz(value: '_measure_thickness_core.Point3D | _measure_thickness_core.Vector3D') -> 'list[float]':
    return [float(value.x), float(value.y), float(value.z)]


def _measure_thickness_direction(value: 'list[float]') -> 'list[float]':
    if len(value) != 3 or any(not math.isfinite(x) for x in value):
        raise ValueError('Direction must be three finite unitless numbers')
    norm = math.hypot(*value)
    if norm == 0 or not math.isfinite(norm):
        raise ValueError('Direction cannot be zero or have non-finite magnitude')
    return [x / norm for x in value]


def _measure_thickness_face_owner(entity: '_cad_document_fusion.BRepFace') -> '_cad_document_fusion.Component | None':
    native = _cad_cast(
        '_measure_thickness_core.Base', getattr(entity, 'nativeObject', None) or entity)
    body = _cad_cast(
        '_cad_document_fusion.BRepBody | None', getattr(native, 'body', None))
    return (_cad_cast(
        '_cad_document_fusion.Component', getattr(body, 'parentComponent'))
            if body is not None else None)


def _measure_thickness_component_ref(
        ctx: 'CadContext',
        component: '_cad_document_fusion.Component') -> 'dict[str, object]':
    if component == ctx.root:
        return {'kind': 'component', 'name': 'root'}
    return {
        'token': _cad_cast(
            'str | None', getattr(component, 'entityToken', None)),
        'kind': 'component',
        'name': _cad_cast(
            'str | None', getattr(component, 'name', None)),
    }


def _measure_thickness_space(
        ctx: 'CadContext',
        entities: 'list[_cad_document_fusion.BRepFace]') -> 'dict[str, object]':
    owners: 'list[_cad_document_fusion.Component]' = []
    assembly = False
    for entity in entities:
        occurrence = _cad_cast(
            '_cad_document_fusion.Occurrence | None',
            getattr(entity, 'assemblyContext', None))
        if occurrence is not None:
            if occurrence not in [
                    ctx.root.allOccurrences.item(index)
                    for index in range(ctx.root.allOccurrences.count)]:
                raise ValueError(
                    'Assembly context must be a root-context occurrence; '
                    'resolve its full occurrence path, not a nested native token')
            assembly = True
        else:
            owner = _measure_thickness_face_owner(entity)
            if owner is not None and owner not in owners:
                owners.append(owner)
    if len(owners) > 1 or (assembly and any(owner != ctx.root for owner in owners)):
        raise ValueError(
            'Mixed coordinate contexts; supply occurrence-qualified proxy refs '
            'for assembly measurements')
    component = owners[0] if owners and not assembly else ctx.root
    return {
        'space': 'assembly' if assembly or owners == [ctx.root] else 'component local',
        'component': _measure_thickness_component_ref(ctx, component),
    }


def _measure_thickness_manager_arguments(
        ctx: 'CadContext',
        entities: 'list[_cad_document_fusion.BRepFace]'
        ) -> 'tuple[list[_cad_document_fusion.BRepFace], _cad_document_fusion.Occurrence | None]':
    natives = [
        entity for entity in entities
        if getattr(entity, 'assemblyContext', None) is None
        and _measure_thickness_face_owner(entity) not in (None, ctx.root)]
    if not natives:
        return entities, None
    owner = _measure_thickness_face_owner(natives[0])
    if owner is None or len(natives) != len(entities) or any(
            _measure_thickness_face_owner(entity) != owner for entity in entities):
        raise ValueError(
            'Manager measurements require one native component frame or '
            'explicit occurrence-qualified refs')
    matches = [
        occurrence for occurrence in [
            ctx.root.allOccurrences.item(index)
            for index in range(ctx.root.allOccurrences.count)]
        if occurrence.component == owner]
    if len(matches) != 1:
        raise ValueError(
            'Native child-component measurement requires a unique root-context '
            'occurrence; found %d. Supply occurrence-qualified refs with a full '
            'occurrence path.' % len(matches))
    occurrence = matches[0]
    return [
        _cad_cast(
            '_cad_document_fusion.BRepFace',
            _cad_entity_proxy(entity, occurrence))
        for entity in entities
    ], occurrence


def _measure_thickness_require_result(result: object, operation: str) -> object:
    if result is None or result is False:
        raise RuntimeError(
            operation + ' failed; inspect the document for partial changes')
    return result


def measure_thickness(
        ctx: '_CadQueryContext',
        app: '_measure_thickness_core.Application',
        face_a: object, face_b: object, angle_expression: object,
        tolerance_expression: object,
        face_context: 'Callable[[list[_cad_document_fusion.BRepFace]], dict[str, object]]',
        geometry_reader: 'Callable[[_cad_document_fusion.BRepFace], _measure_thickness_core.Base]',
        manager_arguments: 'Callable[[CadContext, list[_cad_document_fusion.BRepFace]], tuple[list[_cad_document_fusion.BRepFace], _cad_document_fusion.Occurrence | None]]'
        ) -> 'dict[str, object]':
    entities = [
        _cad_cast(
            '_cad_document_fusion.BRepFace', ctx.resolve(reference, 'face'))
        for reference in (face_a, face_b)]
    context = face_context(entities)
    if entities[0].body != entities[1].body:
        raise ValueError(
            'Thickness faces must belong to the same body in the same occurrence')
    geometries = [geometry_reader(entity) for entity in entities]
    if any(geometry.objectType.split('::')[-1] != 'Plane' for geometry in geometries):
        raise ValueError('Thickness requires planar faces')
    planes = [
        _cad_cast('_measure_thickness_core.Plane', geometry)
        for geometry in geometries]
    angle = ctx.angle(angle_expression)
    tolerance = ctx.length(tolerance_expression)
    if not 0 <= angle < math.pi / 2 or tolerance < 0:
        raise ValueError('Invalid thickness tolerances')
    normals = [
        _measure_thickness_direction(_measure_thickness_xyz(plane.normal))
        for plane in planes]
    dot = sum(a * b for a, b in zip(normals[0], normals[1]))
    if math.acos(min(1, abs(dot))) > angle:
        raise ValueError('Selected faces are not parallel within angleTolerance')
    delta = [
        b - a for a, b in zip(
            _measure_thickness_xyz(planes[0].origin),
            _measure_thickness_xyz(planes[1].origin))]
    value = abs(sum(a * b for a, b in zip(delta, normals[0])))
    arguments, _occurrence = manager_arguments(ctx, entities)
    measured = _measure_thickness_require_result(
        app.measureManager.measureMinimumDistance(*arguments),
        'Thickness face distance')
    minimum = _cad_cast('float', getattr(measured, 'value'))
    if value <= tolerance or abs(minimum - value) > tolerance:
        raise ValueError('Faces are coincident or have no normal overlap within tolerance')
    return {
        'value': value,
        'context': context,
        'method': 'selected parallel face separation',
        'limitations': [
            'Does not prove material continuity between faces or a global minimum wall thickness.'],
    }
