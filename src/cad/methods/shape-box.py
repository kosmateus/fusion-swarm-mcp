"""Minimal Fusion source for the public shape.box recipe."""

import json as _shape_box_json
import math as _shape_box_math
import re as _shape_box_re


def _shape_box_reserve(
    component: "_cad_document_fusion.Component", names: list[object]
) -> None:
    if (
        any(not isinstance(name, str) or not name.strip() for name in names)
        or len(set(names)) != len(names)
    ):
        raise ValueError("Generated names must be nonempty and distinct")
    collections = (
        component.sketches,
        component.constructionPlanes,
        component.constructionPoints,
        component.constructionAxes,
        component.features,
        component.bRepBodies,
    )
    collisions: set[str] = set()
    for collection in collections:
        for index in range(collection.count):
            existing = collection.item(index).name
            if existing in names:
                collisions.add(existing)
    if collisions:
        raise ValueError(
            "Reserved shape name already exists; no changes made: "
            + ", ".join(sorted(collisions))
        )


def _shape_box_length(
    manager: "adsk.core.UnitsManager", value: object, label: str
) -> tuple[str, float]:
    if not isinstance(value, str) or not value.strip():
        raise ValueError(
            "Dimension expressions must be nonempty strings with units or parameter references"
        )
    expression = value.strip()
    words = _cad_document_cast(
        "list[str]",
        _shape_box_re.findall(
            r"[A-Za-z_][A-Za-z_0-9]*",
            _shape_box_re.sub(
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
    if not any(word not in constants for word in words):
        raise ValueError("Explicit units or a parameter reference are required: " + expression)
    if not manager.isValidExpression(expression, "cm"):
        raise ValueError(
            "Invalid or incompatible expression %r for units %r" % (expression, "cm")
        )
    if manager.isValidExpression(expression, "cm/cm"):
        raise ValueError(
            "Dimensionless expression cannot implicitly acquire units: " + expression
        )
    result = manager.evaluateExpression(expression, "cm")
    if not _shape_box_math.isfinite(result):
        raise ValueError("Expression evaluated to a non-finite value: " + expression)
    if result <= 0:
        raise ValueError(label + " must be a positive length expression")
    return expression, result


def _shape_box_preflight(
    data: object,
    manager: "adsk.core.UnitsManager",
    component: "_cad_document_fusion.Component",
) -> (
    tuple[str, float, str, float, str]
    | dict[str, object]
):
    if isinstance(data, dict) and "name" in data:
        _shape_box_reserve(component, [data["name"]])
    try:
        if not isinstance(data, dict):
            raise ValueError("shape.box inputs must be an object")
        raw = _cad_document_cast("dict[object, object]", data)
        if any(not isinstance(key, str) for key in raw):
            raise ValueError("shape.box input keys must be strings")
        fields = _cad_document_cast("dict[str, object]", raw)
        required = {"name", "width", "depth", "height"}
        optional = {"plane"}
        missing = required - fields.keys()
        unsupported = fields.keys() - required - optional
        if missing or unsupported:
            raise ValueError(
                "Missing inputs: %s; unsupported inputs: %s"
                % (sorted(missing), sorted(unsupported))
            )
        width, width_value = _shape_box_length(manager, fields["width"], "width")
        depth, depth_value = _shape_box_length(manager, fields["depth"], "depth")
        height = _shape_box_length(manager, fields["height"], "height")[0]
        return (width, width_value, depth, depth_value, height)
    except ValueError as error:
        return {
            "status": "failed",
            "error": {"code": "INVALID_INPUT", "message": str(error)},
            "rejection": {
                "kind": "cad-input-rejection",
                "version": 1,
                "operation": "shape.box",
                "mutationStatus": "not_started",
            },
        }


def _shape_box_plane_xy(
    component: "_cad_document_fusion.Component",
) -> "_cad_document_fusion.ConstructionPlane":
    return component.xYConstructionPlane


def _shape_box_plane_xz(
    component: "_cad_document_fusion.Component",
) -> "_cad_document_fusion.ConstructionPlane":
    return component.xZConstructionPlane


def _shape_box_plane_yz(
    component: "_cad_document_fusion.Component",
) -> "_cad_document_fusion.ConstructionPlane":
    return component.yZConstructionPlane


def _shape_box_plane_token(
    design: "_cad_document_fusion.Design",
    component: "_cad_document_fusion.Component",
    reference: object,
) -> object:
    if not isinstance(reference, dict):
        raise ValueError("Entity reference must be a name or reference object")
    raw = _cad_document_cast("dict[object, object]", reference)
    if any(not isinstance(key, str) for key in raw):
        raise ValueError("reference keys must be strings")
    fields = _cad_document_cast("dict[str, object]", raw)
    kind = fields.get("kind")
    if kind is not None and not isinstance(kind, str):
        raise ValueError("Reference kind must be text")
    if (
        ("occurrence" in fields and fields["occurrence"] is not None)
        or ("path" in fields and fields["path"] is not None)
    ):
        raise ValueError("Shapes require native geometry in the selected component")
    selected_component = fields.get("component")
    if selected_component is not None and selected_component not in (
        "root",
        {"kind": "component", "name": "root"},
        {"name": "root"},
    ):
        raise ValueError("Reference component does not match native component scope")
    token = fields.get("token")
    if not isinstance(token, str) or not token:
        raise ValueError("Entity reference requires a persistent token")
    matches: list[object] = []
    for entity in design.findEntityByToken(token):
        if entity not in matches:
            matches.append(entity)
    if len(matches) != 1:
        raise ValueError(
            "Entity token: expected one match, found %d" % len(matches)
        )
    entity = matches[0]
    object_type = getattr(entity, "objectType", "")
    actual_kind = (
        "plane"
        if object_type.endswith("::ConstructionPlane")
        else "face"
        if object_type.endswith("::BRepFace")
        else "feature"
    )
    if actual_kind != "plane":
        raise ValueError("Primitive plane must be a construction plane, not a face")
    if (
        getattr(entity, "assemblyContext", None) is not None
        or getattr(entity, "component", None) != component
    ):
        raise ValueError("Shapes require native geometry in the selected component")
    if kind is not None and kind != actual_kind:
        raise ValueError("Reference kind conflicts with resolved entity")
    return entity


def _shape_box_plane_name(
    design: "_cad_document_fusion.Design",
    component: "_cad_document_fusion.Component",
    reference: object,
) -> object:
    if isinstance(reference, str):
        name = reference
        fields: dict[str, object] = {}
    elif isinstance(reference, dict):
        raw = _cad_document_cast("dict[object, object]", reference)
        if any(not isinstance(key, str) for key in raw):
            raise ValueError("reference keys must be strings")
        fields = _cad_document_cast("dict[str, object]", raw)
        kind = fields.get("kind")
        if kind is not None and kind != "plane":
            raise ValueError("Primitive plane reference kind must be plane")
        if "token" in fields:
            return _shape_box_plane_token(design, component, fields)
        if fields.get("path") is not None:
            raise ValueError("Reference path requires a persistent token")
        name = fields.get("name")
        if not isinstance(name, str) or not name:
            raise ValueError("Entity reference requires a name or token")
    else:
        raise ValueError("Entity reference must be a name or reference object")
    if fields.get("occurrence") is not None:
        raise ValueError("Shapes require native geometry in the selected component")
    selected_component = fields.get("component")
    if selected_component is not None and selected_component not in (
        "root",
        {"kind": "component", "name": "root"},
        {"name": "root"},
    ):
        raise ValueError("Reference component does not match native component scope")
    matches: list[object] = []
    planes = component.constructionPlanes
    for index in range(planes.count):
        plane = planes.item(index)
        if plane.name == name and plane not in matches:
            matches.append(plane)
    alias = _cad_document_cast(
        "adsk.core.Attribute | None",
        component.attributes.itemByName("fmcad.aliases", name),
    )
    if alias is not None:
        alias_reference = _cad_document_cast(
            "object", _shape_box_json.loads(alias.value)
        )
        if not isinstance(alias_reference, dict):
            raise ValueError("Alias reference must be an object")
        alias_reference = _cad_document_cast(
            "dict[object, object]", alias_reference
        )
        target = _shape_box_plane_token(design, component, alias_reference)
        if target not in matches:
            matches.append(target)
    if len(matches) != 1:
        raise ValueError(
            "Reference %s: expected one match, found %d" % (name, len(matches))
        )
    return matches[0]


def _shape_box_profile(
    sketch: "_cad_document_fusion.Sketch",
) -> "_cad_document_fusion.Profile":
    matches: list["_cad_document_fusion.Profile"] = []
    for index in range(sketch.profiles.count):
        profile = sketch.profiles.item(index)
        if profile.profileLoops.count == 1:
            matches.append(profile)
    if len(matches) != 1:
        raise ValueError(
            "Sketch profiles with loopCount 1: expected one match, found %d"
            % len(matches)
        )
    return matches[0]


def _shape_box_ref(
    entity: "_cad_document_fusion.Sketch | _cad_document_fusion.Feature | _cad_document_fusion.BRepBody",
    root: "_cad_document_fusion.Component",
    kind: str,
) -> dict[str, object]:
    if (
        getattr(entity, "assemblyContext", None) is not None
        or entity.parentComponent != root
    ):
        raise ValueError("Fusion returned geometry outside the native component")
    return {
        "token": entity.entityToken,
        "kind": kind,
        "name": entity.name,
        "component": {"kind": "component", "name": "root"},
    }


def _shape_box_create(
    component: "_cad_document_fusion.Component",
    plane: object,
    data: object,
    dimensions: tuple[str, float, str, float, str],
) -> dict[str, object]:
    if (
        getattr(plane, "assemblyContext", None) is not None
        or getattr(plane, "component", None) != component
    ):
        raise ValueError("Shapes require native geometry in the selected component")
    if not getattr(plane, "objectType", "").endswith("::ConstructionPlane"):
        raise ValueError("Primitive plane must be a construction plane, not a face")
    if not isinstance(data, dict):
        raise ValueError("shape.box inputs must be an object")
    fields = _cad_document_cast("dict[str, object]", data)
    name = _cad_document_cast(str, fields["name"])
    helper_name = name + "__section"
    width, width_value, depth, depth_value, height = dimensions
    _shape_box_reserve(component, [name, helper_name])

    construction_plane = _cad_document_cast(
        "_cad_document_fusion.ConstructionPlane", plane
    )
    sketch = _cad_document_cast(
        "_cad_document_fusion.Sketch | None",
        component.sketches.addWithoutEdges(construction_plane),
    )
    if sketch is None:
        raise RuntimeError("Fusion failed: sketch.create")
    sketch.name = helper_name

    first = adsk.core.Point3D.create(0, 0, 0)
    second = adsk.core.Point3D.create(width_value, depth_value, 0)
    text_point = adsk.core.Point3D.create(width_value, depth_value, 0)
    if first is None or second is None or text_point is None:
        raise RuntimeError("Fusion failed: Point3D.create")
    lines = _cad_document_cast(
        "_cad_document_fusion.SketchLineList | None",
        sketch.sketchCurves.sketchLines.addTwoPointRectangle(first, second),
    )
    if lines is None or lines.count != 4:
        raise RuntimeError("Fusion failed: sketch rectangle")
    origin_constraint = _cad_document_cast(
        "_cad_document_fusion.CoincidentConstraint | None",
        sketch.geometricConstraints.addCoincident(
            lines.item(0).startSketchPoint, sketch.originPoint
        ),
    )
    if origin_constraint is None:
        raise RuntimeError("Fusion failed: addCoincident")

    orientation = _cad_document_cast(
        "_cad_document_fusion.DimensionOrientations",
        _cad_document_fusion.DimensionOrientations.AlignedDimensionOrientation,
    )
    for line, expression in (
        (lines.item(0), width),
        (lines.item(1), depth),
    ):
        dimension = _cad_document_cast(
            "_cad_document_fusion.SketchLinearDimension | None",
            sketch.sketchDimensions.addDistanceDimension(
                line.startSketchPoint,
                line.endSketchPoint,
                orientation,
                text_point,
            ),
        )
        if dimension is None:
            raise RuntimeError("Fusion failed: addDistanceDimension")
        dimension.parameter.expression = expression

    profile = _shape_box_profile(sketch)
    extrudes = component.features.extrudeFeatures
    extrude_input = _cad_document_cast(
        "_cad_document_fusion.ExtrudeFeatureInput | None",
        extrudes.createInput(
            profile,
            _cad_document_cast(
                "_cad_document_fusion.FeatureOperations",
                _cad_document_fusion.FeatureOperations.NewBodyFeatureOperation,
            ),
        ),
    )
    if extrude_input is None:
        raise RuntimeError("Fusion failed: extrude.createInput")
    height_input = adsk.core.ValueInput.createByString(height)
    extent = _cad_document_cast(
        "_cad_document_fusion.DistanceExtentDefinition | None",
        _cad_document_fusion.DistanceExtentDefinition.create(height_input),
    )
    if extent is None:
        raise RuntimeError("Fusion failed: DistanceExtentDefinition.create")
    if (
        extrude_input.setOneSideExtent(
            extent,
            _cad_document_cast(
                "_cad_document_fusion.ExtentDirections",
                _cad_document_fusion.ExtentDirections.PositiveExtentDirection,
            ),
        )
        is not True
    ):
        raise RuntimeError("Fusion failed: setOneSideExtent")
    extrude_input.isSolid = True
    feature = _cad_document_cast(
        "_cad_document_fusion.ExtrudeFeature | None",
        extrudes.add(extrude_input),
    )
    if feature is None:
        raise RuntimeError("Fusion failed: extrude")
    feature.name = name
    health_state = _cad_document_cast(int, feature.healthState)
    if health_state == _cad_document_fusion.FeatureHealthStates.ErrorFeatureHealthState:
        raise RuntimeError(
            "extrude created an unhealthy feature %s: %s; inspect partial changes"
            % (feature.name, feature.errorOrWarningMessage)
        )
    bodies = [
        _shape_box_ref(feature.bodies.item(index), component, "body")
        for index in range(feature.bodies.count)
    ]
    return {
        "feature": _shape_box_ref(feature, component, "feature"),
        "bodies": bodies,
        "healthState": health_state,
        "message": feature.errorOrWarningMessage,
        "helpers": [_shape_box_ref(sketch, component, "sketch")],
        "recipe": "box",
    }
