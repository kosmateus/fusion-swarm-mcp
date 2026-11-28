"""Restore a document-scoped Fusion camera from a validated snapshot."""

import math as _restore_math
from typing import cast

import adsk.core


def _restore_fields(
    data: "object",
    required: "tuple[str, ...]",
    optional: "tuple[str, ...]" = (),
) -> None:
    if not isinstance(data, dict):
        raise ValueError("Camera restore inputs must be an object")
    fields = cast(dict[str, object], data)
    missing = set(required) - fields.keys()
    unknown = fields.keys() - set(required) - set(optional)
    if missing or unknown:
        raise ValueError(
            "Missing inputs: %s; unsupported inputs: %s"
            % (sorted(missing), sorted(unknown))
        )


def _restore_vector(value: "object", label: "str", count: "int") -> "list[float]":
    if not isinstance(value, list):
        raise ValueError(label + " must contain " + str(count) + " finite numbers")
    coordinates = cast(list[object], value)
    if len(coordinates) != count:
        raise ValueError(label + " must contain " + str(count) + " finite numbers")
    result: list[float] = []
    for coordinate in coordinates:
        if type(coordinate) not in (int, float) or not _restore_math.isfinite(
            cast(int | float, coordinate)
        ):
            raise ValueError(
                label + " must contain " + str(count) + " finite numbers"
            )
        result.append(float(cast(int | float, coordinate)))
    return result


def _restore_direction(value: "object") -> "list[float]":
    coordinates = _restore_vector(value, "Direction", 3)
    norm = _restore_math.hypot(*coordinates)
    if norm == 0 or not _restore_math.isfinite(norm):
        raise ValueError("Direction cannot be zero or have non-finite magnitude")
    return [coordinate / norm for coordinate in coordinates]


def _restore_snapshot(value: "object") -> "dict[str, object]":
    if not isinstance(value, dict):
        raise ValueError("Camera state must be an object")
    state = dict(cast(dict[str, object], value))
    _restore_fields(
        state,
        ("document", "eye", "target", "up", "cameraType", "units"),
        ("extents", "perspectiveAngle"),
    )
    document = state["document"]
    if not isinstance(document, dict):
        raise ValueError("Camera state document must be an object")
    document = cast(dict[str, object], document)
    eye = _restore_vector(state["eye"], "Snapshot points", 3)
    target = _restore_vector(state["target"], "Snapshot points", 3)
    up = _restore_vector(state["up"], "Snapshot up vector", 3)
    camera_type = state["cameraType"]
    camera_types = (
        "OrthographicCameraType",
        "PerspectiveCameraType",
        "PerspectiveWithOrthoFacesCameraType",
    )
    if not isinstance(camera_type, str) or camera_type not in camera_types:
        raise ValueError("Unsupported snapshot cameraType")
    if state["units"] != "cm":
        raise ValueError("Camera snapshot units must be cm")
    if camera_type == "OrthographicCameraType":
        extents_value = state.get("extents")
        if extents_value is None:
            raise ValueError("Camera extents must be two positive finite cm values")
        extents = _restore_vector(extents_value, "Camera extents", 2)
        if any(extent <= 0 for extent in extents):
            raise ValueError("Camera extents must be two positive finite cm values")
        state["extents"] = extents
    else:
        angle = state.get("perspectiveAngle")
        if angle is None or type(angle) not in (int, float):
            raise ValueError("Perspective angle must be between zero and pi radians")
        angle = cast(int | float, angle)
        if not _restore_math.isfinite(angle) or not 0 < angle < _restore_math.pi:
            raise ValueError("Perspective angle must be between zero and pi radians")
        state["perspectiveAngle"] = float(angle)
    state.update(document=document, eye=eye, target=target, up=up, units="cm")
    return state


def _restore_camera_identity(doc: "adsk.core.Document") -> "dict[str, object]":
    data_file = doc.dataFile
    return {
        "creationId": doc.creationId,
        "name": doc.name,
        "dataFileId": data_file.id if data_file else None,
    }


def _restore_camera_viewport(
    app: "adsk.core.Application", doc: "adsk.core.Document"
) -> "adsk.core.Viewport":
    if app.activeDocument != doc:
        raise ValueError(
            "View operations require the explicitly scoped document to already be active; activate it first"
        )
    viewport = app.activeViewport
    if viewport.parentDocument != doc:
        raise ValueError("Active viewport does not belong to the scoped document")
    return viewport


def _restore_camera_state(
    doc: "adsk.core.Document", camera: "adsk.core.Camera"
) -> "dict[str, object]":
    camera_types = adsk.core.CameraTypes
    names = (
        "OrthographicCameraType",
        "PerspectiveCameraType",
        "PerspectiveWithOrthoFacesCameraType",
    )
    projection = camera.cameraType
    camera_type = next(
        (
            name
            for name in names
            if getattr(camera_types, name) == projection
        ),
        None,
    )
    if camera_type is None:
        raise ValueError("Unsupported camera type; cannot provide a restorable snapshot")
    eye = camera.eye
    target = camera.target
    up = camera.upVector
    state: dict[str, object] = {
        "document": _restore_camera_identity(doc),
        "eye": _restore_vector([eye.x, eye.y, eye.z], "Snapshot points", 3),
        "target": _restore_vector(
            [target.x, target.y, target.z], "Snapshot points", 3
        ),
        "up": _restore_vector(
            [up.x, up.y, up.z],
            "Snapshot up vector",
            3,
        ),
        "cameraType": camera_type,
        "units": "cm",
    }
    if camera_type == "OrthographicCameraType":
        if not hasattr(camera, "getExtents"):
            raise ValueError(
                "Installed API lacks Camera.getExtents; update Fusion to capture restorable orthographic views"
            )
        ok, width, height = camera.getExtents()
        if not ok:
            raise RuntimeError(
                "Read camera extents failed; inspect the document for partial changes"
            )
        state["extents"] = _restore_vector(
            [width, height], "Camera extents", 2
        )
        if any(extent <= 0 for extent in state["extents"]):
            raise ValueError("Camera extents must be two positive finite cm values")
    else:
        angle = camera.perspectiveAngle
        if not _restore_math.isfinite(angle) or not 0 < angle < _restore_math.pi:
            raise ValueError(
                "Perspective angle must be a finite value between zero and pi radians"
            )
        state["perspectiveAngle"] = float(angle)
    return state


def _restore_camera_validate(
    doc: "adsk.core.Document", value: "object"
) -> "dict[str, object]":
    state = _restore_snapshot(value)
    if state["document"] != _restore_camera_identity(doc):
        raise ValueError(
            "State belongs to a different document; recapture state for this document"
        )
    camera_type_name = cast(str, state["cameraType"])
    camera_types = adsk.core.CameraTypes
    camera_type = cast(
        adsk.core.CameraTypes,
        {
            "OrthographicCameraType": camera_types.OrthographicCameraType,
            "PerspectiveCameraType": camera_types.PerspectiveCameraType,
            "PerspectiveWithOrthoFacesCameraType": camera_types.PerspectiveWithOrthoFacesCameraType,
        }[camera_type_name],
    )
    eye_values = cast(list[float], state["eye"])
    target_values = cast(list[float], state["target"])
    points: list[adsk.core.Point3D] = []
    for xyz in (eye_values, target_values):
        point = adsk.core.Point3D.create(*xyz)
        if point is None:
            raise ValueError("Snapshot points must contain three finite numbers")
        points.append(point)
    direction = _restore_direction(
        [target - eye for eye, target in zip(eye_values, target_values)]
    )
    up = _restore_direction(cast(list[float], state["up"]))
    if abs(sum(left * right for left, right in zip(direction, up))) > 1 - 1e-9:
        raise ValueError("Camera up must not be parallel to sight direction")
    return {
        "state": state,
        "cameraType": camera_type,
        "eye": points[0],
        "target": points[1],
        "up": up,
    }


def _restore_require_result(result: "object", operation: "str") -> "object":
    if result is None or result is False:
        raise RuntimeError(operation + " failed; inspect the document for partial changes")
    return result


def _restore_camera_prepare(
    viewport: "adsk.core.Viewport", prepared: "dict[str, object]"
) -> "adsk.core.Camera":
    camera = viewport.camera
    state = cast(dict[str, object], prepared["state"])
    camera_type = cast(adsk.core.CameraTypes, prepared["cameraType"])
    target = cast(adsk.core.Point3D, prepared["target"])
    eye = cast(adsk.core.Point3D, prepared["eye"])
    up = cast(list[float], prepared["up"])
    camera.isFitView = False
    camera.isSmoothTransition = False
    if camera.cameraType != camera_type:
        camera.cameraType = camera_type
    if state["cameraType"] == "OrthographicCameraType":
        _restore_require_result(
            camera.setExtents(*cast(list[float], state["extents"])),
            "Set camera extents",
        )
    elif camera.perspectiveAngle != cast(float, state["perspectiveAngle"]):
        camera.perspectiveAngle = cast(float, state["perspectiveAngle"])
    camera.target = target
    camera.eye = eye
    camera.upVector = adsk.core.Vector3D.create(*up)
    camera.isFitView = False
    camera.isSmoothTransition = False
    return camera


def _restore_camera_apply(
    viewport: "adsk.core.Viewport",
    doc: "adsk.core.Document",
    prepared: "dict[str, object]",
    before: "dict[str, object]",
) -> None:
    def apply(snapshot: "dict[str, object]") -> None:
        state = cast(dict[str, object], snapshot["state"])
        current = viewport.camera
        camera_type = cast(adsk.core.CameraTypes, snapshot["cameraType"])
        projection_changed = current.cameraType != camera_type
        perspective = state["cameraType"] != "OrthographicCameraType"
        if perspective:
            perspective_angle = state.get("perspectiveAngle")
            if perspective_angle is None:
                raise ValueError("Perspective angle must be between zero and pi radians")
            perspective_angle = cast(float, perspective_angle)
            if projection_changed or current.perspectiveAngle != perspective_angle:
                current.isFitView = False
                current.isSmoothTransition = False
                if projection_changed:
                    current.cameraType = camera_type
                current.perspectiveAngle = perspective_angle
                viewport.camera = current
        elif projection_changed:
            current.isFitView = False
            current.isSmoothTransition = False
            current.cameraType = camera_type
            viewport.camera = current
        viewport.camera = _restore_camera_prepare(viewport, snapshot)

    try:
        apply(prepared)
    except Exception as error:
        try:
            apply(_restore_camera_validate(doc, before))
        except Exception as restore_error:
            raise RuntimeError(
                "Camera apply failed: "
                + str(error)
                + "; camera rollback also failed: "
                + str(restore_error)
            ) from error
        raise


def _restore_document_target(
    app: "adsk.core.Application", pin: "object"
) -> "adsk.core.Document":
    if not isinstance(pin, dict):
        raise ValueError("An exact document pin is required")
    fields = cast(dict[str, object], pin)
    name = fields.get("name")
    creation_id = fields.get("creationId")
    if not isinstance(name, str) or not name.strip():
        raise ValueError("document.name must be explicit")
    if (
        not isinstance(creation_id, str)
        or not creation_id
        or any(character.isspace() for character in creation_id)
        or creation_id.startswith("-")
    ):
        raise ValueError("document.creationId must be an exact identity")
    file_id = fields.get("fileId")
    version = fields.get("version")
    if file_id is not None and (
        not isinstance(file_id, str)
        or not file_id
        or any(character.isspace() for character in file_id)
        or file_id.startswith("-")
    ):
        raise ValueError("document.fileId must be an exact identity")
    if version is not None and (type(version) is not int or version < 1 or file_id is None):
        raise ValueError("document.version requires a file pin and positive integer")
    expected_version = version

    documents = app.documents
    matches: list[adsk.core.Document] = []
    for index in range(documents.count):
        document = documents.item(index)
        if document.name != name:
            continue
        try:
            document.allDocumentReferences.count
        except AttributeError:
            pass
        except RuntimeError as error:
            if "non-top-level document" in str(error):
                continue
            if "Failed to get temporary file" not in str(error):
                raise
        matches.append(document)
    if len(matches) != 1:
        raise ValueError(
            "Document %s: expected one match, found %d" % (name, len(matches))
        )
    document = matches[0]
    if document.creationId != creation_id:
        raise ValueError(
            "doc-id mismatch for document %s: expected %s, got %s"
            % (name, creation_id, document.creationId)
        )

    if file_id is not None or version is not None:
        try:
            data_file = document.dataFile
        except RuntimeError as error:
            if "Failed to get temporary file" not in str(error):
                raise
            data_file = None
        if data_file is None:
            raise ValueError("doc-file-id cannot be verified for document %s" % name)
        if file_id is not None and data_file.id != file_id:
            raise ValueError(
                "doc-file-id mismatch for document %s: expected %s, got %s"
                % (name, file_id, data_file.id)
            )
        if (
            expected_version is not None
            and data_file.versionNumber != expected_version
        ):
            raise ValueError(
                "document.version mismatch for document %s: expected %s, got %s"
                % (name, expected_version, data_file.versionNumber)
            )
    return document


def camera_restore(
    app: "adsk.core.Application",
    doc: "adsk.core.Document",
    data: "dict[str, object]",
) -> "dict[str, object]":
    _restore_fields(data, ("state",))
    prepared = _restore_camera_validate(doc, data["state"])
    viewport = _restore_camera_viewport(app, doc)
    before = _restore_camera_state(doc, viewport.camera)
    _restore_camera_apply(viewport, doc, prepared, before)
    return {
        "restoreState": before,
        "state": _restore_camera_state(doc, viewport.camera),
        "limitations": [
            "Restoring to a different viewport aspect ratio can change framing."
        ],
    }
