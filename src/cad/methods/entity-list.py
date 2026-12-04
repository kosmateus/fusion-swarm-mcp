"""Canonical handler source for the public entity.list operation."""

from typing import cast as _cad_entity_list_cast


def _cad_entity_list_root_body_description(
    body: "adsk.fusion.BRepBody", reference: "dict[str, object]"
) -> "dict[str, object]":
    """Keep the canonical BRepBody description without the query-only validity guard."""
    result = dict(reference)
    result["objectType"] = body.objectType
    result["isValid"] = body.isValid
    result["isVisible"] = body.isVisible
    result["isSolid"] = body.isSolid
    box = body.boundingBox
    low, high = box.minPoint, box.maxPoint
    result["boundingBox"] = {
        "min": [float(low.x), float(low.y), float(low.z)],
        "max": [float(high.x), float(high.y), float(high.z)],
        "units": "cm",
    }
    result["area"] = {"value": float(body.area), "units": "cm^2"}
    result["volume"] = {"value": float(body.volume), "units": "cm^3"}
    return result


def _cad_entity_list_default_points(
    component: "adsk.fusion.Component",
) -> "list[adsk.fusion.ConstructionPoint]":
    points = component.constructionPoints
    return [points.item(index) for index in range(points.count)]


def entity_list_root_body(ctx: "_CadRootBodyContext") -> "dict[str, object]":
    return {
        "entities": [
            _cad_entity_list_root_body_description(body, ctx.ref(body))
            for body in _cad_entity_candidate_bodies(ctx.root)
        ]
    }


def _cad_entity_list_component_reference(
    component: "adsk.fusion.Component", root: "adsk.fusion.Component"
) -> "dict[str, object]":
    """Serialize only root/native components; refuse owner/proxy shape drift."""
    if component == root:
        return {"kind": "component", "name": "root"}
    token = getattr(component, "entityToken", None)
    if component.objectType != "adsk::fusion::Component":
        raise ValueError("Component reference shape changed")
    name = getattr(component, "name", None)
    if getattr(component, "nativeObject", None):
        raise ValueError("Component reference shape changed")
    if component.objectType != "adsk::fusion::Component":
        raise ValueError("Component reference shape changed")
    if getattr(component, "assemblyContext", None) is not None:
        raise ValueError("Component reference shape changed")
    return {
        "token": token,
        "kind": "component",
        "name": name,
    }


def _cad_entity_list_component_description(
    component: "adsk.fusion.Component", root: "adsk.fusion.Component"
) -> "dict[str, object]":
    reference = _cad_entity_list_component_reference(component, root)
    return _cad_entity_component_box_snapshot(component, reference)


def entity_list_component_root(
    ctx: "_CadDocumentContext",
) -> "dict[str, object]":
    return {
        "entities": [
            _cad_entity_list_component_description(component, ctx.root)
            for component in _cad_entities_component(ctx.design)
        ]
    }


def entity_list(ctx: "CadContext", data: "JsonObject") -> "JsonRecord":
    if not isinstance(data, dict):
        raise TypeError("Operation data must be an object")
    unknown = data.keys() - {"kind", "component", "occurrence"}
    if unknown:
        raise ValueError(
            "Missing inputs: []; unsupported inputs: %s" % sorted(unknown)
        )
    component, occurrence = ctx._scope(data)
    entities = ctx._entities
    kind = _cad_entity_list_cast("str | None", data.get("kind"))
    return {
        "entities": [
            ctx.describe(entity)
            for entity in entities(kind, component, occurrence)
        ]
    }


def _cad_entity_list_entity_base(
    entity: "adsk.core.Base", reference: "Mapping[str, object]"
) -> "dict[str, object]":
    result = dict(reference)
    result["objectType"] = entity.objectType
    return result


def _cad_entity_list_bounding_box(
    bounds: "adsk.core.BoundingBox3D",
) -> "dict[str, object]":
    if bounds.objectType != "adsk::core::BoundingBox3D":
        raise ValueError("Entity bounding box shape changed")
    minimum = bounds.minPoint
    maximum = bounds.maxPoint
    return {
        "min": [float(minimum.x), float(minimum.y), float(minimum.z)],
        "max": [float(maximum.x), float(maximum.y), float(maximum.z)],
        "units": "cm",
    }


def _cad_entity_list_xyz(
    point: "adsk.core.Point3D | adsk.core.Vector3D",
) -> "list[float]":
    return [
        float(_cad_cast("int | float", _cad_cast("object", point.x))),
        float(_cad_cast("int | float", _cad_cast("object", point.y))),
        float(_cad_cast("int | float", _cad_cast("object", point.z))),
    ]


def _cad_entity_list_health_state(state: "int") -> "dict[str, object]":
    import adsk.fusion as _cad_fusion

    states = _cad_fusion.FeatureHealthStates
    names = (
        "HealthyFeatureHealthState",
        "WarningFeatureHealthState",
        "ErrorFeatureHealthState",
        "SuppressedFeatureHealthState",
    )
    return {
        "value": int(state),
        "name": next(
            (
                name
                for name in names
                if hasattr(states, name)
                and _cad_cast("int", getattr(states, name)) == state
            ),
            "unknown",
        ),
    }


def _cad_entity_list_geometry(
    entity: "adsk.core.Base",
) -> "JsonRecord | None":
    import adsk.core as _cad_core

    geometry = _cad_cast(
        "object | None", getattr(entity, "worldGeometry", None)
    )
    if geometry is None:
        geometry = _cad_cast("object | None", getattr(entity, "geometry", None))
    if geometry is None:
        return None
    native_geometry = _cad_cast("adsk.core.Base", geometry)
    geometry_type = _cad_type(native_geometry)
    result: JsonRecord = {
        "type": geometry_type,
        "lengthUnits": "cm",
        "angleUnits": "rad",
    }
    for key in ("origin", "center", "normal", "axis", "direction", "startPoint", "endPoint"):
        if hasattr(native_geometry, key):
            point = _cad_cast(
                "adsk.core.Point3D | adsk.core.Vector3D",
                _cad_cast("object", getattr(native_geometry, key)),
            )
            result[key] = _cad_entity_list_xyz(point)
    for key in ("radius", "majorRadius", "minorRadius", "halfAngle", "startAngle", "endAngle"):
        if hasattr(native_geometry, key):
            result[key] = float(
                _cad_cast("int | float", _cad_cast("object", getattr(native_geometry, key)))
            )
    if geometry_type in ("Point3D", "Vector3D"):
        point = _cad_cast("adsk.core.Point3D | adsk.core.Vector3D", native_geometry)
        result["xyz"] = _cad_entity_list_xyz(point)
    if isinstance(native_geometry, _cad_core.Line3D):
        start = _cad_cast("list[float]", result["startPoint"])
        end = _cad_cast("list[float]", result["endPoint"])
        direction = [right - left for left, right in zip(start, end)]
        if any(not math.isfinite(value) for value in direction):
            raise ValueError("Direction must be three finite unitless numbers")
        norm = math.hypot(*direction)
        if norm == 0 or not math.isfinite(norm):
            raise ValueError("Direction cannot be zero or have non-finite magnitude")
        result["direction"] = [value / norm for value in direction]
    result["space"] = (
        "assembly" if getattr(entity, "assemblyContext", None) is not None
        else "component local"
    )
    return result


def _cad_entity_list_sketch_description(
    sketch: "adsk.fusion.Sketch", reference: "Mapping[str, object]"
) -> "dict[str, object]":
    result = _cad_entity_list_entity_base(sketch, reference)
    for key in ("isValid", "isVisible", "isSuppressed", "errorOrWarningMessage"):
        if hasattr(sketch, key):
            result[key] = _cad_cast("object", getattr(sketch, key))
    if hasattr(sketch, "healthState"):
        result["healthState"] = _cad_entity_list_health_state(
            _cad_cast("int", getattr(sketch, "healthState"))
        )
    if hasattr(sketch, "boundingBox"):
        result["boundingBox"] = _cad_entity_list_bounding_box(
            _cad_cast("adsk.core.BoundingBox3D", getattr(sketch, "boundingBox"))
        )
    if hasattr(sketch, "geometry"):
        result["geometry"] = _cad_entity_list_geometry(sketch)
    for key in ("area", "volume", "length"):
        if hasattr(sketch, key):
            unit = {"area": "cm^2", "volume": "cm^3", "length": "cm"}[key]
            result[key] = {
                "value": float(_cad_cast("int | float", getattr(sketch, key))),
                "units": unit,
            }
    return result


def _cad_entity_list_feature_description(
    feature: "adsk.fusion.Feature", reference: "Mapping[str, object]"
) -> "dict[str, object]":
    result = _cad_entity_list_entity_base(feature, reference)
    for key in ("isValid", "isVisible", "isSolid", "isSuppressed", "errorOrWarningMessage"):
        if hasattr(feature, key):
            result[key] = _cad_cast("object", getattr(feature, key))
    if hasattr(feature, "healthState"):
        result["healthState"] = _cad_entity_list_health_state(
            _cad_cast("int", getattr(feature, "healthState"))
        )
    if hasattr(feature, "boundingBox"):
        result["boundingBox"] = _cad_entity_list_bounding_box(
            _cad_cast("adsk.core.BoundingBox3D", getattr(feature, "boundingBox"))
        )
    if hasattr(feature, "geometry"):
        result["geometry"] = _cad_entity_list_geometry(feature)
    for key in ("area", "volume", "length"):
        if hasattr(feature, key):
            unit = {"area": "cm^2", "volume": "cm^3", "length": "cm"}[key]
            result[key] = {
                "value": float(_cad_cast("int | float", getattr(feature, key))),
                "units": unit,
            }
    return result


def _cad_entity_list_face_description(
    face: "adsk.fusion.BRepFace", reference: "Mapping[str, object]"
) -> "dict[str, object]":
    result = _cad_entity_list_entity_base(face, reference)
    for key in ("isValid", "isVisible", "isSolid"):
        if hasattr(face, key):
            result[key] = _cad_cast("object", getattr(face, key))
    if hasattr(face, "boundingBox"):
        result["boundingBox"] = _cad_entity_list_bounding_box(
            _cad_cast("adsk.core.BoundingBox3D", getattr(face, "boundingBox"))
        )
    if hasattr(face, "geometry"):
        result["geometry"] = _cad_entity_list_geometry(face)
    for key in ("area", "volume", "length"):
        if hasattr(face, key):
            unit = {"area": "cm^2", "volume": "cm^3", "length": "cm"}[key]
            result[key] = {
                "value": float(_cad_cast("int | float", getattr(face, key))),
                "units": unit,
            }
    return result


def _cad_entity_list_vertex_description(
    vertex: "adsk.fusion.BRepVertex", reference: "Mapping[str, object]"
) -> "dict[str, object]":
    result = _cad_entity_list_entity_base(vertex, reference)
    if hasattr(vertex, "isValid"):
        result["isValid"] = _cad_cast("object", getattr(vertex, "isValid"))
    if hasattr(vertex, "boundingBox"):
        result["boundingBox"] = _cad_entity_list_bounding_box(
            _cad_cast("adsk.core.BoundingBox3D", getattr(vertex, "boundingBox"))
        )
    if hasattr(vertex, "geometry"):
        result["geometry"] = _cad_entity_list_geometry(vertex)
    return result


def _cad_entity_list_profile_description(
    profile: "adsk.fusion.Profile", reference: "Mapping[str, object]"
) -> "dict[str, object]":
    result = _cad_entity_list_entity_base(profile, reference)
    if hasattr(profile, "isValid"):
        result["isValid"] = profile.isValid
    if hasattr(profile, "boundingBox"):
        bounds = _cad_entity_list_bounding_box(profile.boundingBox)
        bounds["space"] = "sketch"
        result["boundingBox"] = bounds
    area = profile.areaProperties()
    result["area"] = {
        "value": float(area.area),
        "units": "cm^2",
        "accuracy": "Fusion default low accuracy, approximately +/- 1%",
    }
    centroid = area.centroid
    result["centroid"] = {
        "xyz": [float(centroid.x), float(centroid.y), float(centroid.z)],
        "units": "cm",
        "space": "sketch",
    }
    result["loops"] = profile.profileLoops.count
    result["indexStability"] = (
        "Profile indices are topology-dependent; re-inspect after sketch edits"
    )
    return result


def _cad_entity_list_plane_description(
    plane: "adsk.fusion.ConstructionPlane", reference: "Mapping[str, object]"
) -> "dict[str, object]":
    result = _cad_entity_list_entity_base(plane, reference)
    if hasattr(plane, "isValid"):
        result["isValid"] = _cad_cast("object", getattr(plane, "isValid"))
    if hasattr(plane, "isVisible"):
        result["isVisible"] = _cad_cast("object", getattr(plane, "isVisible"))
    if hasattr(plane, "geometry"):
        result["geometry"] = _cad_entity_list_geometry(plane)
    return result


def _cad_entity_list_axis_description(
    axis: "adsk.fusion.ConstructionAxis", reference: "Mapping[str, object]"
) -> "dict[str, object]":
    result = _cad_entity_list_entity_base(axis, reference)
    if hasattr(axis, "isValid"):
        result["isValid"] = _cad_cast("object", getattr(axis, "isValid"))
    if hasattr(axis, "isVisible"):
        result["isVisible"] = _cad_cast("object", getattr(axis, "isVisible"))
    if hasattr(axis, "geometry"):
        result["geometry"] = _cad_entity_list_geometry(axis)
    return result


def _cad_entity_list_point_description(
    point: "adsk.core.Base", reference: "Mapping[str, object]"
) -> "dict[str, object]":
    result = _cad_entity_list_entity_base(point, reference)
    if hasattr(point, "isValid"):
        result["isValid"] = _cad_cast("object", getattr(point, "isValid"))
    if hasattr(point, "isVisible"):
        result["isVisible"] = _cad_cast("object", getattr(point, "isVisible"))
    if hasattr(point, "boundingBox"):
        result["boundingBox"] = _cad_entity_list_bounding_box(
            _cad_cast("adsk.core.BoundingBox3D", getattr(point, "boundingBox"))
        )
    if hasattr(point, "geometry"):
        result["geometry"] = _cad_entity_list_geometry(point)
    return result


def _cad_entity_list_edge_proxy_description(
    edge: "adsk.fusion.BRepEdge", reference: "Mapping[str, object]"
) -> "dict[str, object]":
    object_type = edge.objectType
    if object_type != "adsk::fusion::BRepEdge":
        raise ValueError("Edge description shape changed")
    valid = edge.isValid
    if valid is not True:
        raise ValueError("Invalid edge; re-query current topology")
    if any(
        hasattr(edge, key)
        for key in (
            "isVisible", "isSolid", "isSuppressed", "errorOrWarningMessage",
            "healthState", "area", "volume",
        )
    ):
        raise ValueError("Edge description shape changed")
    result = dict(reference)
    result["objectType"] = object_type
    result["isValid"] = valid
    result["boundingBox"] = _cad_entity_list_bounding_box(edge.boundingBox)
    geometry = _cad_cast("object | None", getattr(edge, "worldGeometry", None))
    if geometry is None:
        geometry = _cad_cast("object", edge.geometry)
    description = _cad_entity_list_edge_geometry(geometry)
    description["space"] = "assembly"
    result["geometry"] = description
    result["length"] = {"value": float(edge.length), "units": "cm"}
    return result


def _cad_entity_list_edge_geometry(geometry: "object") -> "dict[str, object]":
    if isinstance(geometry, adsk.core.Arc3D):
        result = _cad_entity_arc_geometry_snapshot(geometry)
    elif isinstance(geometry, adsk.core.Line3D):
        result = _cad_entity_line_geometry_snapshot(geometry)
    elif isinstance(geometry, adsk.core.Circle3D):
        result = _cad_entity_circle_geometry_snapshot(geometry)
    elif isinstance(geometry, adsk.core.Ellipse3D):
        result = _cad_entity_ellipse_geometry_snapshot(geometry)
    elif isinstance(geometry, adsk.core.EllipticalArc3D):
        result = _cad_entity_elliptical_arc_geometry_snapshot(geometry)
    elif isinstance(geometry, adsk.core.NurbsCurve3D):
        result = _cad_entity_nurbs_curve_geometry_snapshot(geometry)
    else:
        raise ValueError("Unsupported edge geometry type")
    return result


class _CadEntityListQueryContext(CadContext):
    def _expression(
        self, expression: "object", units: "str | None" = None, unitless: "bool" = False
    ) -> "tuple[str, float]":
        if not isinstance(expression, str) or not expression.strip():
            raise ValueError(
                "Dimension expressions must be nonempty strings with units or parameter references"
            )
        expression = expression.strip()
        words = _cad_cast(
            "list[str]",
            re.findall(
                r"[A-Za-z_][A-Za-z_0-9]*",
                re.sub(
                    r"(?<![A-Za-z_0-9])(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?",
                    "",
                    expression,
                ),
            ),
        )
        constants = {
            "pi",
            "PI",
            "e",
            "sin",
            "cos",
            "tan",
            "asin",
            "acos",
            "atan",
            "atan2",
            "sqrt",
            "abs",
            "min",
            "max",
            "floor",
            "ceil",
            "round",
            "exp",
            "log",
            "ln",
        }
        if not unitless and not any(word not in constants for word in words):
            raise ValueError(
                "Explicit units or a parameter reference are required: " + expression
            )
        manager = self.design.unitsManager
        candidates = (
            [units or "cm/cm"]
            if units is not None
            else ["cm", "rad", "cm/cm", "cm^2", "cm^3", "kg", "s"]
        )
        valid = next(
            (unit for unit in candidates if manager.isValidExpression(expression, unit)),
            None,
        )
        if valid is None:
            raise ValueError(
                "Invalid or incompatible expression %r for units %r"
                % (expression, units)
            )
        if units and manager.isValidExpression(expression, "cm/cm"):
            raise ValueError(
                "Dimensionless expression cannot implicitly acquire units: "
                + expression
            )
        value = manager.evaluateExpression(expression, valid)
        if not math.isfinite(value):
            raise ValueError(
                "Expression evaluated to a non-finite value: " + expression
            )
        return expression, value

    def length(self, expression: "object") -> "float":
        return self._expression(expression, "cm")[1]

    def angle(self, expression: "object") -> "float":
        return self._expression(expression, "rad")[1]

    def point(self, coordinates: "object") -> "adsk.core.Point3D":
        if not isinstance(coordinates, (list, tuple)):
            raise ValueError("Point requires three length expressions")
        values = _cad_cast("list[object] | tuple[object, ...]", coordinates)
        if len(values) != 3:
            raise ValueError("Point requires three length expressions")
        point = adsk.core.Point3D.create(*(self.length(value) for value in values))
        return _cad_cast("adsk.core.Point3D", point)
