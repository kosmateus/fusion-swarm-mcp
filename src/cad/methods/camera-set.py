"""Small camera.set-specific operations assembled by the CAD source plan."""

import math as _camera_set_math
import re as _camera_set_re


def _camera_set_expression(
    design: "adsk.fusion.Design", expression: "object", units: "str"
) -> "float":
    if not isinstance(expression, str) or not expression.strip():
        raise ValueError(
            "Dimension expressions must be nonempty strings with units or parameter references"
        )
    expression = expression.strip()
    words = cast(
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
    if not _camera_set_math.isfinite(value):
        raise ValueError("Expression evaluated to a non-finite value: " + expression)
    return float(value)


def _camera_set_length(
    design: "adsk.fusion.Design", expression: "object"
) -> "float":
    return _camera_set_expression(design, expression, "cm")


def _camera_set_angle(
    design: "adsk.fusion.Design", expression: "object"
) -> "float":
    return _camera_set_expression(design, expression, "rad")


def _camera_set_point(
    design: "adsk.fusion.Design", coordinates: "object"
) -> "list[float]":
    if not isinstance(coordinates, (list, tuple)):
        raise ValueError("Point requires three length expressions")
    coordinates = cast("list[object] | tuple[object, ...]", coordinates)
    if len(coordinates) != 3:
        raise ValueError("Point requires three length expressions")
    point = adsk.core.Point3D.create(
        *(_camera_set_length(design, value) for value in coordinates)
    )
    if point is None:
        raise ValueError("Point requires three finite length expressions")
    return [float(point.x), float(point.y), float(point.z)]


def _camera_set_prepare_pose(
    state: "dict[str, object]", camera_type_name: "str"
) -> "dict[str, object]":
    eye_values = _restore_vector(state["eye"], "Snapshot points", 3)
    target_values = _restore_vector(state["target"], "Snapshot points", 3)
    up = _restore_direction(state["up"])
    direction = _restore_direction(
        [target - eye for eye, target in zip(eye_values, target_values)]
    )
    if abs(sum(left * right for left, right in zip(direction, up))) > 1 - 1e-9:
        raise ValueError("Camera up must not be parallel to sight direction")
    eye = adsk.core.Point3D.create(*eye_values)
    target = adsk.core.Point3D.create(*target_values)
    if eye is None or target is None:
        raise ValueError("Snapshot points must contain three finite numbers")
    camera_type = cast(
        "adsk.core.CameraTypes",
        getattr(adsk.core.CameraTypes, camera_type_name),
    )
    return {
        "state": state,
        "cameraType": camera_type,
        "eye": eye,
        "target": target,
        "up": up,
    }


def _camera_set_pose(
    camera: "adsk.core.Camera", prepared: "dict[str, object]"
) -> "adsk.core.Camera":
    camera.target = cast("adsk.core.Point3D", prepared["target"])
    camera.eye = cast("adsk.core.Point3D", prepared["eye"])
    camera.upVector = adsk.core.Vector3D.create(
        *cast("list[float]", prepared["up"])
    )
    camera.isFitView = False
    camera.isSmoothTransition = False
    return camera


def _camera_set_apply_orthographic(
    viewport: "adsk.core.Viewport", prepared: "dict[str, object]"
) -> "adsk.core.Camera":
    state = cast("dict[str, object]", prepared["state"])
    camera = viewport.camera
    camera_type = cast("adsk.core.CameraTypes", prepared["cameraType"])
    camera.isFitView = False
    camera.isSmoothTransition = False
    if camera.cameraType != camera_type:
        camera.cameraType = camera_type
        viewport.camera = camera
    camera = viewport.camera
    _restore_require_result(
        camera.setExtents(*cast("list[float]", state["extents"])),
        "Set camera extents",
    )
    return _camera_set_pose(camera, prepared)


def _camera_set_apply_perspective(
    viewport: "adsk.core.Viewport", prepared: "dict[str, object]"
) -> "adsk.core.Camera":
    state = cast("dict[str, object]", prepared["state"])
    camera = viewport.camera
    camera_type = cast("adsk.core.CameraTypes", prepared["cameraType"])
    perspective_angle = cast(float, state["perspectiveAngle"])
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
    camera.viewOrientation = cast("adsk.core.ViewOrientations", view)
    camera.isFitView = fit
    return camera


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
