"""Native branches pinned from assets/cad/core.py at
480298512b443680f573053ab2ff8a7b894dae90.

The canonical context supplies component scope before these branches and
applies occurrence proxying after them; this oracle covers native collection
enumeration only.
"""


def _cad_items(collection):
    if isinstance(collection, (list, tuple)):
        return list(collection)
    return [collection.item(index) for index in range(collection.count)]


def _cad_cast(_annotation, value):
    return value


def canonical_entity_kind(context, kind):
    component = context.component
    entities = []
    for entity_kind, prop in (
            ('body', 'bRepBodies'), ('sketch', 'sketches'),
            ('feature', 'features'), ('plane', 'constructionPlanes'),
            ('axis', 'constructionAxes'), ('point', 'constructionPoints')):
        if kind is None or kind == entity_kind:
            entities.extend(_cad_items(getattr(component, prop)))
    if kind in ('face', 'edge', 'vertex'):
        for body in _cad_items(component.bRepBodies):
            entities.extend(_cad_items(_cad_cast(
                '_CadItemCollection[adsk.core.Base]',
                getattr(body, {'face': 'faces', 'edge': 'edges',
                               'vertex': 'vertices'}[kind]))))
    if kind == 'profile':
        for sketch in _cad_items(component.sketches):
            entities.extend(_cad_items(sketch.profiles))
    if kind == 'point':
        for sketch in _cad_items(component.sketches):
            entities.extend(_cad_items(sketch.sketchPoints))
    return entities
