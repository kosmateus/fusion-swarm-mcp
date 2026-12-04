"""Input-qualified fragments of the canonical read-only entity context."""
import adsk.fusion
from collections.abc import Mapping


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
    """Canonical describe for the guarded, observed Component/BoundingBox3D shape."""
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
