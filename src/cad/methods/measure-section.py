"""Temporary body-plane intersection for the public measure.section method."""

import math


def _measure_section_unique(entities: "Sequence[object]", label: str) -> object:
    unique: list[object] = []
    for entity in entities:
        if not any(entity == other for other in unique):
            unique.append(entity)
    if len(unique) != 1:
        raise ValueError("%s: expected one match, found %d" % (label, len(unique)))
    return unique[0]


def _measure_section_body_name_candidates(
    component: "adsk.fusion.Component", name: str
) -> "list[adsk.fusion.BRepBody]":
    return [
        body
        for body in _cad_entity_candidate_bodies(component)
        if body.name == name
    ]


def _measure_section_body_proxy_name_candidates(
    component: "adsk.fusion.Component",
    name: str,
    occurrence: "adsk.fusion.Occurrence",
) -> "list[adsk.fusion.BRepBody]":
    return [
        _cad_document_cast(
            "adsk.fusion.BRepBody", _measure_section_proxy(body, occurrence)
        )
        for body in _cad_entity_candidate_bodies(component)
        if body.name == name
    ]


def _measure_section_plane_name_candidates(
    component: "adsk.fusion.Component", name: str
) -> "list[adsk.core.Base]":
    matches = _measure_section_plane_only_name_candidates(component, name)
    matches.extend(_measure_section_face_name_candidates(component, name))
    return matches


def _measure_section_plane_only_name_candidates(
    component: "adsk.fusion.Component", name: str
) -> "list[adsk.core.Base]":
    return [
        plane
        for plane in _cad_items(component.constructionPlanes)
        if plane.name == name
    ]


def _measure_section_face_name_candidates(
    component: "adsk.fusion.Component", name: str
) -> "list[adsk.core.Base]":
    matches: list[adsk.core.Base] = []
    for body in _cad_entity_candidate_bodies(component):
        matches.extend(face for face in _cad_items(body.faces) if face.name == name)
    return matches


def _measure_section_plane_proxy_name_candidates(
    component: "adsk.fusion.Component",
    name: str,
    occurrence: "adsk.fusion.Occurrence",
) -> "list[adsk.core.Base]":
    matches = _measure_section_plane_only_proxy_name_candidates(
        component, name, occurrence
    )
    matches.extend(_measure_section_face_proxy_name_candidates(component, name, occurrence))
    return matches


def _measure_section_plane_only_proxy_name_candidates(
    component: "adsk.fusion.Component",
    name: str,
    occurrence: "adsk.fusion.Occurrence",
) -> "list[adsk.core.Base]":
    return [
        _measure_section_proxy(plane, occurrence)
        for plane in _cad_items(component.constructionPlanes)
        if plane.name == name
    ]


def _measure_section_face_proxy_name_candidates(
    component: "adsk.fusion.Component",
    name: str,
    occurrence: "adsk.fusion.Occurrence",
) -> "list[adsk.core.Base]":
    matches: list[adsk.core.Base] = []
    for body in _cad_entity_candidate_bodies(component):
        matches.extend(
            _measure_section_proxy(face, occurrence)
            for face in _cad_items(body.faces)
            if face.name == name
        )
    return matches


def _measure_section_proxy(
    entity: "adsk.core.Base", occurrence: "adsk.fusion.Occurrence"
) -> "adsk.core.Base":
    native = _cad_document_cast(
        "adsk.core.Base", getattr(entity, "nativeObject", None) or entity
    )
    create_proxy = getattr(native, "createForAssemblyContext", None)
    if create_proxy is None:
        raise ValueError("Entity cannot be represented in the requested occurrence")
    create_proxy = _cad_document_cast(
        "Callable[[adsk.fusion.Occurrence], adsk.core.Base]", create_proxy
    )
    return _cad_document_cast(
        "adsk.core.Base",
        _measure_section_require_result(
            create_proxy(occurrence), "Create assembly proxy"
        ),
    )


def _measure_section_root_query_proxy(
    entity: "adsk.core.Base",
    occurrence: "adsk.fusion.Occurrence | None",
) -> "adsk.core.Base":
    if occurrence is not None:
        raise ValueError("Root-scoped query unexpectedly supplied an occurrence")
    return entity


def _measure_section_component_name_candidates(
    design: "adsk.fusion.Design", name: str
) -> "list[adsk.fusion.Component]":
    return [
        component
        for component in _cad_items(design.allComponents)
        if component.name == name
    ]


def _measure_section_occurrence_name_candidates(
    root: "adsk.fusion.Component", name: str
) -> "list[adsk.fusion.Occurrence]":
    return [
        occurrence
        for occurrence in _cad_items(root.allOccurrences)
        if occurrence.name == name or occurrence.fullPathName == name
    ]

def _measure_section_kind(entity: "adsk.core.Base") -> str:
    return entity.objectType.split("::")[-1]


def _measure_section_token_any(
    design: "adsk.fusion.Design", token: str
) -> "adsk.core.Base":
    candidates = list(design.findEntityByToken(token))
    return _cad_document_cast(
        "adsk.core.Base",
        _measure_section_unique(candidates, "Entity token"),
    )


def _measure_section_token_kind(
    design: "adsk.fusion.Design", token: str, object_type: str
) -> "adsk.core.Base":
    candidates = [
        entity
        for entity in design.findEntityByToken(token)
        if _measure_section_kind(entity) == object_type
    ]
    return _cad_document_cast(
        "adsk.core.Base",
        _measure_section_unique(candidates, "Entity token"),
    )


def _measure_section_face_geometry(
    entity: "adsk.core.Base",
) -> "adsk.core.Plane":
    face = _cad_document_cast("adsk.fusion.BRepFace", entity)
    if hasattr(face, "worldGeometry"):
        geometry = _cad_document_cast(
            "adsk.core.Base", getattr(face, "worldGeometry")
        )
    else:
        geometry = _cad_document_cast("adsk.core.Base", face.geometry)
    if _measure_section_kind(geometry) != "Plane":
        raise ValueError("Section plane must be planar")
    return _cad_document_cast("adsk.core.Plane", geometry)


def _measure_section_construction_plane_geometry(
    entity: "adsk.core.Base",
) -> "adsk.core.Plane":
    plane = _cad_document_cast("adsk.fusion.ConstructionPlane", entity)
    return plane.geometry


def _measure_section_plane_geometry(
    plane: "adsk.core.Base",
) -> "adsk.core.Plane":
    kind = _measure_section_kind(plane)
    if kind == "BRepFace":
        return _measure_section_face_geometry(plane)
    if kind == "ConstructionPlane":
        return _measure_section_construction_plane_geometry(plane)
    raise ValueError("Section plane must be a construction plane or planar face")


def _measure_section_xyz(
    value: "adsk.core.Point3D | adsk.core.Vector3D",
) -> "list[float]":
    return [float(value.x), float(value.y), float(value.z)]


def _measure_section_curve_geometry(
    geometry: "adsk.core.Base",
) -> "dict[str, object]":
    kind = _measure_section_kind(geometry)
    result: dict[str, object] = {
        "type": kind,
        "lengthUnits": "cm",
        "angleUnits": "rad",
    }
    for key in (
        "origin",
        "center",
        "normal",
        "axis",
        "direction",
        "startPoint",
        "endPoint",
    ):
        if hasattr(geometry, key):
            result[key] = _measure_section_xyz(
                _cad_document_cast(
                    "adsk.core.Point3D | adsk.core.Vector3D",
                    getattr(geometry, key),
                )
            )
    for key in ("radius", "majorRadius", "minorRadius", "halfAngle", "startAngle", "endAngle"):
        if hasattr(geometry, key):
            result[key] = float(
                _cad_document_cast("int | float", getattr(geometry, key))
            )
    if kind == "Line3D":
        line = _cad_document_cast("adsk.core.Line3D", geometry)
        start = _measure_section_xyz(line.startPoint)
        end = _measure_section_xyz(line.endPoint)
        vector = [b - a for a, b in zip(start, end)]
        magnitude = math.hypot(*vector)
        if magnitude == 0 or not math.isfinite(magnitude):
            raise ValueError("Section line direction is zero or non-finite")
        result["direction"] = [value / magnitude for value in vector]
    return result


def _measure_section_require_result(result: object, operation: str) -> object:
    if result is None or result is False:
        raise RuntimeError(operation + " failed")
    return result


def _measure_section_copy_local(
    body: "adsk.fusion.BRepBody",
) -> "adsk.fusion.BRepBody":
    manager = adsk.fusion.TemporaryBRepManager.get()
    return _cad_document_cast(
        "adsk.fusion.BRepBody",
        _measure_section_require_result(
            manager.copy(body), "Copy temporary section body"
        ),
    )


def _measure_section_copy_proxy(
    body: "adsk.fusion.BRepBody",
) -> "adsk.fusion.BRepBody":
    manager = adsk.fusion.TemporaryBRepManager.get()
    native = _cad_document_cast(
        "adsk.core.Base", getattr(body, "nativeObject", None) or body
    )
    result = _cad_document_cast(
        "adsk.fusion.BRepBody",
        _measure_section_require_result(
            manager.copy(native), "Copy temporary section body"
        ),
    )
    occurrence = _cad_document_cast(
        "adsk.fusion.Occurrence | None", getattr(body, "assemblyContext", None)
    )
    if occurrence is not None:
        _measure_section_require_result(
            manager.transform(
                result,
                occurrence.transform2,
            ),
            "Transform temporary section body into assembly context",
        )
    return result


def _measure_section_owner(entity: "adsk.core.Base") -> "adsk.fusion.Component | None":
    native = _cad_document_cast(
        "adsk.core.Base", getattr(entity, "nativeObject", None) or entity
    )
    kind = _measure_section_kind(native)
    if kind == "ConstructionPlane":
        return _cad_document_cast(
            "adsk.fusion.ConstructionPlane", native
        ).component
    if kind == "BRepBody":
        return _cad_document_cast("adsk.fusion.BRepBody", native).parentComponent
    if kind == "BRepFace":
        return _cad_document_cast(
            "adsk.fusion.BRepFace", native
        ).body.parentComponent
    return None


def _measure_section_assert_owner(
    entity: "adsk.core.Base", component: "adsk.fusion.Component"
) -> None:
    if _measure_section_owner(entity) != component:
        raise ValueError("Reference token is outside its declared component")


def _measure_section_component_ref(
    root: "adsk.fusion.Component", component: "adsk.fusion.Component"
) -> "dict[str, object]":
    if component == root:
        return {"kind": "component", "name": "root"}
    return {
        "token": component.entityToken,
        "kind": "component",
        "name": component.name,
    }


def _measure_section_space(
    ctx: "_CadDocumentContext", entities: "list[adsk.core.Base]"
) -> "dict[str, object]":
    owners: list[adsk.fusion.Component] = []
    assembly = False
    for entity in entities:
        occurrence = getattr(entity, "assemblyContext", None)
        if occurrence is not None:
            if occurrence not in _cad_items(ctx.root.allOccurrences):
                raise ValueError(
                    "Assembly context must be a root-context occurrence; "
                    "resolve its full occurrence path, not a nested native token"
                )
            assembly = True
        else:
            owner = _measure_section_owner(entity)
            if owner is not None and owner not in owners:
                owners.append(owner)
    if len(owners) > 1 or (assembly and any(owner != ctx.root for owner in owners)):
        raise ValueError(
            "Mixed coordinate contexts; supply occurrence-qualified proxy refs "
            "for assembly measurements"
        )
    component = owners[0] if owners and not assembly else ctx.root
    return {
        "space": "assembly" if assembly or owners == [ctx.root] else "component local",
        "component": _measure_section_component_ref(ctx.root, component),
    }


def _measure_section_length(
    value: float, scale: float, units: str
) -> "dict[str, object]":
    converted = float(value) * scale
    if not math.isfinite(converted):
        raise ValueError("Measurement is non-finite")
    return {"value": converted, "units": units, "dimension": "length"}


def _measure_section_intersection(
    body: "adsk.fusion.BRepBody",
    plane: "adsk.core.Plane",
    context: "dict[str, object]",
    scale: float,
    units: str,
) -> "dict[str, object]":
    manager = adsk.fusion.TemporaryBRepManager.get()
    wire = _cad_document_cast(
        "adsk.fusion.BRepBody | None",
        manager.planeIntersection(body, plane),
    )
    if wire is None:
        raise RuntimeError(
            "Section returned no wire; no intersection or kernel failure "
            "(not reported as a verified empty section)"
        )
    edges = _cad_items(wire.edges)
    curves: list[dict[str, object]] = []
    for edge in edges:
        row = _measure_section_curve_geometry(edge.geometry)
        row["length"] = _measure_section_length(edge.length, scale, units)
        curves.append(row)
    return {
        "context": context,
        "method": "temporary B-Rep plane intersection",
        "curves": curves,
        "edgeCount": len(edges),
        "totalLength": _measure_section_length(
            sum(edge.length for edge in edges), scale, units
        ),
        "limitations": [
            "Curve geometry coordinates/radii use cm and angles rad as labeled; "
            "totalLength uses requested units.",
            "No persistent analysis, filled section area, or assumption that "
            "curves form closed loops.",
        ],
    }
