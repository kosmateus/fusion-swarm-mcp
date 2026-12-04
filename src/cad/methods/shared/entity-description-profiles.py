"""Input-qualified fragments of the canonical read-only entity context."""
import adsk.core
import adsk.fusion
import math
from collections.abc import Callable, Mapping


def _cad_entities_component(
        design: 'adsk.fusion.Design') -> 'list[adsk.fusion.Component]':
    components = design.allComponents
    return [components.item(index) for index in range(components.count)]


def _cad_entities_occurrence(
        root: 'adsk.fusion.Component') -> 'list[adsk.fusion.Occurrence]':
    occurrences = root.allOccurrences
    return [occurrences.item(index) for index in range(occurrences.count)]


def _cad_entities_parameter(
        design: 'adsk.fusion.Design') -> 'list[adsk.fusion.Parameter]':
    parameters = design.allParameters
    return [parameters.item(index) for index in range(parameters.count)]


def _cad_entity_component_box_snapshot(
        component: 'adsk.fusion.Component', reference: 'Mapping[str, object]'
        ) -> 'dict[str, object]':
    object_type = component.objectType
    if object_type != 'adsk::fusion::Component':
        raise ValueError('Component description shape changed')
    result = dict(reference)
    result['objectType'] = object_type
    if not hasattr(component, 'isValid'):
        raise ValueError('Component description shape changed')
    valid = component.isValid
    if type(valid) is not bool:
        raise ValueError('Component validity shape changed')
    result['isValid'] = valid
    if any(hasattr(component, key) for key in (
            'isVisible', 'isSolid', 'isSuppressed', 'errorOrWarningMessage', 'healthState')):
        raise ValueError('Component description shape changed')
    if not hasattr(component, 'boundingBox'):
        raise ValueError('Component description shape changed')
    bounds = component.boundingBox
    if bounds.objectType != 'adsk::core::BoundingBox3D':
        raise ValueError('Component bounding box shape changed')
    minimum = bounds.minPoint
    minimum_coordinates = [float(minimum.x), float(minimum.y), float(minimum.z)]
    maximum = bounds.maxPoint
    result['boundingBox'] = {
        'min': minimum_coordinates,
        'max': [float(maximum.x), float(maximum.y), float(maximum.z)],
        'units': 'cm',
    }
    if any(hasattr(component, key) for key in ('geometry', 'area', 'volume', 'length')):
        raise ValueError('Component description shape changed')
    return result


def _cad_entity_native_edge_snapshot(
        edge: 'adsk.fusion.BRepEdge', reference: 'Mapping[str, object]',
        describe_geometry: 'Callable[[object], dict[str, object]]'
        ) -> 'dict[str, object]':
    object_type = edge.objectType
    if object_type != 'adsk::fusion::BRepEdge':
        raise ValueError('Edge description shape changed')
    valid = edge.isValid
    if valid is not True:
        raise ValueError('Invalid edge; re-query current topology')
    if any(hasattr(edge, key) for key in (
            'isVisible', 'isSolid', 'isSuppressed', 'errorOrWarningMessage',
            'healthState', 'worldGeometry', 'area', 'volume')):
        raise ValueError('Edge description shape changed')
    result = dict(reference)
    result['objectType'] = object_type
    result['isValid'] = valid
    bounds = edge.boundingBox
    if bounds.objectType != 'adsk::core::BoundingBox3D':
        raise ValueError('Edge bounding box shape changed')
    minimum = bounds.minPoint
    minimum_coordinates = [float(minimum.x), float(minimum.y), float(minimum.z)]
    maximum = bounds.maxPoint
    result['boundingBox'] = {
        'min': minimum_coordinates,
        'max': [float(maximum.x), float(maximum.y), float(maximum.z)],
        'units': 'cm',
    }
    description = describe_geometry(edge.geometry)
    if getattr(edge, 'assemblyContext', None) is not None:
        raise ValueError('Native edge assembly context changed')
    description['space'] = 'component local'
    result['geometry'] = description
    result['length'] = {'value': float(edge.length), 'units': 'cm'}
    return result


def _cad_entity_arc_geometry_snapshot(geometry: object) -> 'dict[str, object]':
    if not isinstance(geometry, adsk.core.Arc3D):
        raise ValueError('Arc geometry shape changed')
    if any(hasattr(geometry, key) for key in (
            'origin', 'axis', 'direction', 'majorRadius', 'minorRadius', 'halfAngle')):
        raise ValueError('Arc geometry shape changed')
    return {
        'type': _cad_type(geometry),
        'lengthUnits': 'cm',
        'angleUnits': 'rad',
        'center': _cad_xyz(geometry.center),
        'normal': _cad_xyz(geometry.normal),
        'startPoint': _cad_xyz(geometry.startPoint),
        'endPoint': _cad_xyz(geometry.endPoint),
        'radius': float(geometry.radius),
        'startAngle': float(geometry.startAngle),
        'endAngle': float(geometry.endAngle),
    }


def _cad_entity_line_geometry_snapshot(geometry: object) -> 'dict[str, object]':
    if not isinstance(geometry, adsk.core.Line3D):
        raise ValueError('Line geometry shape changed')
    if any(hasattr(geometry, key) for key in (
            'origin', 'center', 'normal', 'axis', 'direction', 'radius',
            'majorRadius', 'minorRadius', 'halfAngle', 'startAngle', 'endAngle')):
        raise ValueError('Line geometry shape changed')
    start = _cad_xyz(geometry.startPoint)
    end = _cad_xyz(geometry.endPoint)
    values = [b - a for a, b in zip(start, end)]
    if any(not math.isfinite(value) for value in values):
        raise ValueError('Direction must be three finite unitless numbers')
    norm = math.hypot(*values)
    if norm == 0 or not math.isfinite(norm):
        raise ValueError('Direction cannot be zero or have non-finite magnitude')
    return {
        'type': _cad_type(geometry),
        'lengthUnits': 'cm',
        'angleUnits': 'rad',
        'startPoint': start,
        'endPoint': end,
        'direction': [value / norm for value in values],
    }


def _cad_entity_circle_geometry_snapshot(geometry: object) -> 'dict[str, object]':
    if not isinstance(geometry, adsk.core.Circle3D):
        raise ValueError('Circle geometry shape changed')
    if any(hasattr(geometry, key) for key in (
            'origin', 'axis', 'direction', 'startPoint', 'endPoint',
            'majorRadius', 'minorRadius', 'halfAngle', 'startAngle', 'endAngle')):
        raise ValueError('Circle geometry shape changed')
    return {
        'type': _cad_type(geometry), 'lengthUnits': 'cm', 'angleUnits': 'rad',
        'center': _cad_xyz(geometry.center),
        'normal': _cad_xyz(geometry.normal),
        'radius': float(geometry.radius),
    }


def _cad_entity_ellipse_geometry_snapshot(geometry: object) -> 'dict[str, object]':
    if not isinstance(geometry, adsk.core.Ellipse3D):
        raise ValueError('Ellipse geometry shape changed')
    if any(hasattr(geometry, key) for key in (
            'origin', 'axis', 'direction', 'startPoint', 'endPoint',
            'radius', 'halfAngle', 'startAngle', 'endAngle')):
        raise ValueError('Ellipse geometry shape changed')
    return {
        'type': _cad_type(geometry), 'lengthUnits': 'cm', 'angleUnits': 'rad',
        'center': _cad_xyz(geometry.center),
        'normal': _cad_xyz(geometry.normal),
        'majorRadius': float(geometry.majorRadius),
        'minorRadius': float(geometry.minorRadius),
    }


def _cad_entity_elliptical_arc_geometry_snapshot(geometry: object) -> 'dict[str, object]':
    if not isinstance(geometry, adsk.core.EllipticalArc3D):
        raise ValueError('Elliptical arc geometry shape changed')
    if any(hasattr(geometry, key) for key in (
            'origin', 'axis', 'direction', 'startPoint', 'endPoint', 'radius', 'halfAngle')):
        raise ValueError('Elliptical arc geometry shape changed')
    return {
        'type': _cad_type(geometry), 'lengthUnits': 'cm', 'angleUnits': 'rad',
        'center': _cad_xyz(geometry.center),
        'normal': _cad_xyz(geometry.normal),
        'majorRadius': float(geometry.majorRadius),
        'minorRadius': float(geometry.minorRadius),
        'startAngle': float(geometry.startAngle),
        'endAngle': float(geometry.endAngle),
    }


def _cad_entity_nurbs_curve_geometry_snapshot(geometry: object) -> 'dict[str, object]':
    if not isinstance(geometry, adsk.core.NurbsCurve3D):
        raise ValueError('NURBS curve geometry shape changed')
    if any(hasattr(geometry, key) for key in (
            'origin', 'center', 'normal', 'axis', 'direction', 'startPoint', 'endPoint',
            'radius', 'majorRadius', 'minorRadius', 'halfAngle', 'startAngle', 'endAngle')):
        raise ValueError('NURBS curve geometry shape changed')
    return {
        'type': _cad_type(geometry), 'lengthUnits': 'cm', 'angleUnits': 'rad',
    }
