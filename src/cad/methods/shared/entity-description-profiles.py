"""Input-qualified fragments of the canonical read-only entity context."""
import adsk.fusion


def _cad_entities_component(
        design: 'adsk.fusion.Design') -> 'list[adsk.fusion.Component]':
    components = design.allComponents
    return [components.item(index) for index in range(components.count)]
