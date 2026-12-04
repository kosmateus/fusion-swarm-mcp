"""Input-qualified native entity enumerators from the canonical read context."""
import adsk.fusion


def _cad_entities_sketch(
        component: 'adsk.fusion.Component') -> 'list[adsk.fusion.Sketch]':
    sketches = component.sketches
    return [sketches.item(index) for index in range(sketches.count)]


def _cad_entities_feature(
        component: 'adsk.fusion.Component') -> 'list[adsk.fusion.Feature]':
    features = component.features
    return [features.item(index) for index in range(features.count)]


def _cad_entities_plane(
        component: 'adsk.fusion.Component') -> 'list[adsk.fusion.ConstructionPlane]':
    planes = component.constructionPlanes
    return [planes.item(index) for index in range(planes.count)]


def _cad_entities_axis(
        component: 'adsk.fusion.Component') -> 'list[adsk.fusion.ConstructionAxis]':
    axes = component.constructionAxes
    return [axes.item(index) for index in range(axes.count)]


def _cad_entities_point(
        component: 'adsk.fusion.Component'
        ) -> 'list[adsk.fusion.ConstructionPoint | adsk.fusion.SketchPoint]':
    construction_points = component.constructionPoints
    entities: list[adsk.fusion.ConstructionPoint | adsk.fusion.SketchPoint] = [
        construction_points.item(index)
        for index in range(construction_points.count)
    ]
    sketches = component.sketches
    sketch_items = [sketches.item(index) for index in range(sketches.count)]
    for sketch in sketch_items:
        sketch_points = sketch.sketchPoints
        entities.extend(
            sketch_points.item(index) for index in range(sketch_points.count))
    return entities


def _cad_entities_face(
        component: 'adsk.fusion.Component') -> 'list[adsk.fusion.BRepFace]':
    bodies = component.bRepBodies
    body_items = [bodies.item(index) for index in range(bodies.count)]
    entities: list[adsk.fusion.BRepFace] = []
    for body in body_items:
        faces = body.faces
        entities.extend(faces.item(index) for index in range(faces.count))
    return entities


def _cad_entities_edge(
        component: 'adsk.fusion.Component') -> 'list[adsk.fusion.BRepEdge]':
    bodies = component.bRepBodies
    body_items = [bodies.item(index) for index in range(bodies.count)]
    entities: list[adsk.fusion.BRepEdge] = []
    for body in body_items:
        edges = body.edges
        entities.extend(edges.item(index) for index in range(edges.count))
    return entities


def _cad_entities_vertex(
        component: 'adsk.fusion.Component') -> 'list[adsk.fusion.BRepVertex]':
    bodies = component.bRepBodies
    body_items = [bodies.item(index) for index in range(bodies.count)]
    entities: list[adsk.fusion.BRepVertex] = []
    for body in body_items:
        vertices = body.vertices
        entities.extend(
            vertices.item(index) for index in range(vertices.count))
    return entities


def _cad_entities_profile(
        component: 'adsk.fusion.Component') -> 'list[adsk.fusion.Profile]':
    sketches = component.sketches
    sketch_items = [sketches.item(index) for index in range(sketches.count)]
    entities: list[adsk.fusion.Profile] = []
    for sketch in sketch_items:
        profiles = sketch.profiles
        entities.extend(profiles.item(index) for index in range(profiles.count))
    return entities
