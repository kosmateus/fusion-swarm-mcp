import math as _ray_math
import adsk.core as _ray_core
import adsk.fusion as _ray_fusion
from typing import cast as _ray_cast


def _measure_ray_design(document: "_ray_core.Document") -> "_ray_fusion.Design":
    product = document.products.itemByProductType("DesignProductType")
    product = _ray_cast("object | None", product)
    if product is None or getattr(product, "objectType", None) != "adsk::fusion::Design":
        raise ValueError("Pinned document has no matching Fusion Design")
    design = _ray_cast("_ray_fusion.Design", product)
    if design.parentDocument != document:
        raise ValueError("Pinned document has no matching Fusion Design")
    return design


def _measure_ray_root_component(
    design: "_ray_fusion.Design",
) -> "_ray_fusion.Component":
    component = design.rootComponent
    if not component.isValid:
        raise ValueError("Root component is invalid")
    return component


def _measure_ray_token_component(
    design: "_ray_fusion.Design", token: str, name: str | None = None
) -> "_ray_fusion.Component":
    matches: list["_ray_fusion.Component"] = []
    for entity in design.findEntityByToken(token):
        if entity.objectType != "adsk::fusion::Component":
            continue
        component = _ray_cast("_ray_fusion.Component", entity)
        if component.entityToken != token:
            continue
        if not component.isValid:
            raise ValueError("Pinned component reference is invalid")
        matches.append(component)
    if len(matches) != 1:
        raise ValueError(
            "Component token: expected one native match, found %d" % len(matches)
        )
    component = matches[0]
    if name is not None and component.name != name:
        raise ValueError("Pinned component name changed")
    return component


def _measure_ray_body(
    design: "_ray_fusion.Design",
    token: str,
    component: "_ray_fusion.Component",
    name: str | None = None,
) -> "_ray_fusion.BRepBody":
    matches: list["_ray_fusion.BRepBody"] = []
    for entity in design.findEntityByToken(token):
        if entity.objectType != "adsk::fusion::BRepBody":
            continue
        body = _ray_cast("_ray_fusion.BRepBody", entity)
        if body.entityToken != token:
            continue
        if not body.isValid:
            raise ValueError("Pinned body reference is invalid")
        if getattr(body, "assemblyContext", None) is not None:
            raise ValueError("Assembly body proxies are not supported")
        matches.append(body)
    if len(matches) != 1:
        raise ValueError(
            "Body token: expected one native match, found %d" % len(matches)
        )
    body = matches[0]
    if body.parentComponent != component:
        raise ValueError("Body does not belong to frame.component")
    if name is not None and body.name != name:
        raise ValueError("Pinned body name changed")
    return body


def _measure_ray_length_cm(
    manager: "_ray_core.UnitsManager", expression: str
) -> float:
    if not manager.isValidExpression(expression, "cm") or manager.isValidExpression(
        expression, "cm/cm"
    ):
        raise ValueError("Invalid or dimensionless length expression: %r" % expression)
    value = manager.evaluateExpression(expression, "cm")
    if not _ray_math.isfinite(value):
        raise ValueError("Length expression is non-finite")
    return value


def _measure_ray_point(
    design: "_ray_fusion.Design", coordinates: "list[str]"
) -> "_ray_core.Point3D":
    units = design.unitsManager
    point = _ray_core.Point3D.create(
        _measure_ray_length_cm(units, coordinates[0]),
        _measure_ray_length_cm(units, coordinates[1]),
        _measure_ray_length_cm(units, coordinates[2]),
    )
    if point is None:
        raise RuntimeError("Fusion could not create the ray origin")
    return point


def _measure_ray_component_ref(
    component: "_ray_fusion.Component", root: "_ray_fusion.Component"
) -> dict[str, object]:
    if component == root:
        return {"kind": "component", "name": "root"}
    token = component.entityToken
    if not component.isValid or not token:
        raise RuntimeError("Component identity is unavailable")
    return {"kind": "component", "token": token, "name": component.name}


def _measure_ray_body_ref(
    body: "_ray_fusion.BRepBody", root: "_ray_fusion.Component"
) -> dict[str, object]:
    if not body.isValid or not body.entityToken:
        raise RuntimeError("Body identity is unavailable")
    return {
        "kind": "body",
        "token": body.entityToken,
        "name": body.name,
        "component": _measure_ray_component_ref(body.parentComponent, root),
    }


def _measure_ray_face_ref(
    face: "_ray_fusion.BRepFace", root: "_ray_fusion.Component"
) -> dict[str, object]:
    if not face.isValid or not face.entityToken:
        raise RuntimeError("Face identity is unavailable")
    return {
        "kind": "face",
        "token": face.entityToken,
        "component": _measure_ray_component_ref(face.body.parentComponent, root),
    }


def _measure_ray_query_faces(
    component: "_ray_fusion.Component",
    origin: "_ray_core.Point3D",
    direction: "_ray_core.Vector3D",
    tolerance_cm: float,
) -> "tuple[_ray_core.ObjectCollection, _ray_core.ObjectCollection]":
    hit_points = _ray_cast(
        "_ray_core.ObjectCollection | None",
        _ray_core.ObjectCollection.create(),
    )
    if hit_points is None:
        raise RuntimeError("Fusion could not create the ray hit-point collection")
    faces = _ray_cast(
        "_ray_core.ObjectCollection | None",
        component.findBRepUsingRay(
            origin,
            direction,
            _ray_cast(
                "_ray_fusion.BRepEntityTypes",
                _ray_fusion.BRepEntityTypes.BRepFaceEntityType,
            ),
            tolerance_cm,
            False,
            hit_points,
        ),
    )
    if faces is None:
        raise RuntimeError("Fusion ray query failed")
    if len(faces) != len(hit_points):
        raise RuntimeError("Fusion ray query returned mismatched face and point arrays")
    return faces, hit_points


def _measure_ray_hits_for_body(
    component: "_ray_fusion.Component",
    root: "_ray_fusion.Component",
    body: "_ray_fusion.BRepBody",
    origin: "_ray_core.Point3D",
    direction: "_ray_core.Vector3D",
    tolerance_cm: float,
    max_distance_cm: float | None = None,
) -> "list[tuple[float, tuple[float, float, float], dict[str, object]]]":
    faces, hit_points = _measure_ray_query_faces(
        component, origin, direction, tolerance_cm
    )
    origin_xyz = (origin.x, origin.y, origin.z)
    direction_xyz = (direction.x, direction.y, direction.z)
    hits: list[tuple[float, tuple[float, float, float], dict[str, object]]] = []
    for index in range(len(faces)):
        face_value = faces[index]
        if face_value.objectType != "adsk::fusion::BRepFace":
            raise RuntimeError("Fusion ray query returned a non-face entity")
        face = _ray_cast("_ray_fusion.BRepFace", face_value)
        if not face.isValid:
            raise RuntimeError("Fusion ray query returned an invalid face")
        if face.body != body:
            continue
        if getattr(face, "assemblyContext", None) is not None:
            raise RuntimeError("Fusion ray query returned a face proxy")
        point_value = hit_points[index]
        if point_value.objectType != "adsk::core::Point3D":
            raise RuntimeError("Fusion ray query returned a non-point hit")
        point = _ray_cast("_ray_core.Point3D", point_value)
        point_xyz = (point.x, point.y, point.z)
        if not all(_ray_math.isfinite(value) for value in point_xyz):
            raise RuntimeError("Fusion ray query returned a non-finite point")
        delta = tuple(point_xyz[axis] - origin_xyz[axis] for axis in range(3))
        signed_distance_cm = sum(
            delta[axis] * direction_xyz[axis] for axis in range(3)
        )
        if not _ray_math.isfinite(signed_distance_cm):
            raise RuntimeError("Fusion ray query returned a non-finite distance")
        if signed_distance_cm < -tolerance_cm:
            continue
        distance_cm = max(0.0, signed_distance_cm)
        if (
            max_distance_cm is not None
            and distance_cm > max_distance_cm + tolerance_cm
        ):
            continue
        result_point = origin_xyz if signed_distance_cm < 0 else point_xyz
        hits.append(
            (
                distance_cm,
                result_point,
                _measure_ray_face_ref(face, root),
            )
        )
    return hits


def _measure_ray_group_hits(
    hits: "list[tuple[float, tuple[float, float, float], dict[str, object]]]",
    tolerance_cm: float,
    max_hits: int,
) -> "tuple[list[tuple[float, tuple[float, float, float], list[dict[str, object]]]], bool]":
    groups: list[
        tuple[float, tuple[float, float, float], list[dict[str, object]]]
    ] = []
    for distance_cm, point_xyz, face_ref in sorted(hits, key=lambda hit: hit[0]):
        matching_index: int | None = None
        for index, group in enumerate(groups):
            anchor = group[1]
            squared_distance = sum(
                (point_xyz[axis] - anchor[axis]) ** 2 for axis in range(3)
            )
            if squared_distance <= tolerance_cm**2:
                matching_index = index
                break
        if matching_index is None:
            groups.append((distance_cm, point_xyz, [face_ref]))
            continue
        faces = groups[matching_index][2]
        if not any(existing["token"] == face_ref["token"] for existing in faces):
            faces.append(face_ref)
    return groups[:max_hits], len(groups) > max_hits


def _measure_ray_collect(
    component: "_ray_fusion.Component",
    root: "_ray_fusion.Component",
    body: "_ray_fusion.BRepBody",
    raw_hits: "list[tuple[float, tuple[float, float, float], dict[str, object]]]",
    tolerance_cm: float,
    max_hits: int,
) -> dict[str, object]:
    groups, truncated = _measure_ray_group_hits(
        raw_hits, tolerance_cm, max_hits
    )
    return {
        "bodyRef": _measure_ray_body_ref(body, root),
        "frame": {
            "space": "component",
            "component": _measure_ray_component_ref(component, root),
        },
        "hits": [
            {
                "distanceMm": distance_cm * 10,
                "pointMm": [coordinate * 10 for coordinate in point_xyz],
                "faceRefs": face_refs,
            }
            for distance_cm, point_xyz, face_refs in groups
        ],
        "complete": not truncated,
        "truncated": truncated,
        "toleranceMm": tolerance_cm * 10,
    }
