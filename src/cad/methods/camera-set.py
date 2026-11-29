"""Small camera.set-specific operations assembled by the CAD source plan."""

import re as _camera_set_re


cast = _cad_document_cast


def _camera_set_expression(
    design: "_cad_document_fusion.Design", expression: "object", units: "str"
) -> "float":
    if not isinstance(expression, str) or not expression.strip():
        raise ValueError(
            "Dimension expressions must be nonempty strings with units or parameter references"
        )
    expression = expression.strip()
    words = _cad_document_cast(
        "list[str]",
        _camera_set_re.findall(
            r"[A-Za-z_][A-Za-z_0-9]*",
            _camera_set_re.sub(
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
    manager = design.unitsManager
    if not manager.isValidExpression(expression, units):
        raise ValueError(
            "Invalid or incompatible expression %r for units %r" % (expression, units)
        )
    if manager.isValidExpression(expression, "cm/cm"):
        raise ValueError("Dimensionless expression cannot implicitly acquire units: " + expression)
    value = manager.evaluateExpression(expression, units)
    if not _restore_math.isfinite(value):
        raise ValueError("Expression evaluated to a non-finite value: " + expression)
    return float(value)


def _camera_set_length(
    design: "_cad_document_fusion.Design", expression: "object"
) -> "float":
    return _camera_set_expression(design, expression, "cm")


def _camera_set_angle(
    design: "_cad_document_fusion.Design", expression: "object"
) -> "float":
    return _camera_set_expression(design, expression, "rad")


def _camera_set_point(
    design: "_cad_document_fusion.Design", coordinates: "object"
) -> "list[float]":
    if not isinstance(coordinates, (list, tuple)):
        raise ValueError("Point requires three length expressions")
    coordinates = _cad_document_cast(
        "list[object] | tuple[object, ...]", coordinates
    )
    if len(coordinates) != 3:
        raise ValueError("Point requires three length expressions")
    point = adsk.core.Point3D.create(
        *(_camera_set_length(design, value) for value in coordinates)
    )
    if point is None:
        raise ValueError("Point requires three finite length expressions")
    return [float(point.x), float(point.y), float(point.z)]


def _camera_set_pose(
    camera: "adsk.core.Camera", prepared: "dict[str, object]"
) -> "adsk.core.Camera":
    camera.target = _cad_document_cast("adsk.core.Point3D", prepared["target"])
    camera.eye = _cad_document_cast("adsk.core.Point3D", prepared["eye"])
    camera.upVector = adsk.core.Vector3D.create(
        *_cad_document_cast("list[float]", prepared["up"])
    )
    camera.isFitView = False
    camera.isSmoothTransition = False
    return camera


def _camera_set_apply_orthographic(
    viewport: "adsk.core.Viewport", prepared: "dict[str, object]"
) -> "adsk.core.Camera":
    state = _cad_document_cast("dict[str, object]", prepared["state"])
    camera = viewport.camera
    camera_type = _cad_document_cast(
        "adsk.core.CameraTypes", prepared["cameraType"]
    )
    camera.isFitView = False
    camera.isSmoothTransition = False
    if camera.cameraType != camera_type:
        camera.cameraType = camera_type
        viewport.camera = camera
    camera = viewport.camera
    _restore_require_result(
        camera.setExtents(
            *_cad_document_cast("list[float]", state["extents"])
        ),
        "Set camera extents",
    )
    return _camera_set_pose(camera, prepared)


def _camera_set_apply_perspective(
    viewport: "adsk.core.Viewport", prepared: "dict[str, object]"
) -> "adsk.core.Camera":
    state = _cad_document_cast("dict[str, object]", prepared["state"])
    camera = viewport.camera
    camera_type = _cad_document_cast(
        "adsk.core.CameraTypes", prepared["cameraType"]
    )
    perspective_angle = _cad_document_cast(
        float, state["perspectiveAngle"]
    )
    camera.isFitView = False
    camera.isSmoothTransition = False
    if camera.cameraType != camera_type:
        camera.cameraType = camera_type
        camera.perspectiveAngle = perspective_angle
        viewport.camera = camera
    elif camera.perspectiveAngle != perspective_angle:
        camera.perspectiveAngle = perspective_angle
        viewport.camera = camera
    return _camera_set_pose(viewport.camera, prepared)


def _camera_set_finish_fit(
    camera: "adsk.core.Camera", _view: "object", fit: "bool"
) -> "adsk.core.Camera":
    camera.isFitView = fit
    return camera


def _camera_set_finish_orientation(
    camera: "adsk.core.Camera", view: "object", fit: "bool"
) -> "adsk.core.Camera":
    camera.viewOrientation = _cad_document_cast(
        "adsk.core.ViewOrientations", view
    )
    camera.isFitView = fit
    return camera


def _camera_set_commit_without_finish(
    viewport: "adsk.core.Viewport",
    doc: "adsk.core.Document",
    before: "dict[str, object]",
    prepared: "dict[str, object]",
    target_apply: "Callable[[adsk.core.Viewport, dict[str, object]], adsk.core.Camera]",
) -> "None":
    try:
        camera = target_apply(viewport, prepared)
        viewport.camera = camera
    except Exception as error:
        try:
            _restore_camera_apply(
                viewport, doc, _restore_camera_validate(doc, before), before
            )
        except Exception as restore_error:
            raise RuntimeError(
                "Camera apply failed: "
                + str(error)
                + "; camera rollback also failed: "
                + str(restore_error)
            ) from error
        raise


def _camera_set_commit(
    viewport: "adsk.core.Viewport",
    doc: "adsk.core.Document",
    before: "dict[str, object]",
    prepared: "dict[str, object]",
    target_apply: "Callable[[adsk.core.Viewport, dict[str, object]], adsk.core.Camera]",
    finish: "Callable[[adsk.core.Camera, object, bool], adsk.core.Camera]",
    view: "object",
    fit: "bool",
) -> "None":
    try:
        camera = target_apply(viewport, prepared)
        camera = finish(camera, view, fit)
        viewport.camera = camera
    except Exception as error:
        try:
            _restore_camera_apply(
                viewport, doc, _restore_camera_validate(doc, before), before
            )
        except Exception as restore_error:
            raise RuntimeError(
                "Camera apply failed: "
                + str(error)
                + "; camera rollback also failed: "
                + str(restore_error)
            ) from error
        raise
