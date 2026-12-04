"""Input-qualified fragments of the canonical read-only entity context."""
import adsk.fusion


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
