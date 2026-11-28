"""Read-only camera snapshot method for a document already selected by CAD."""

import math as _camera_math

import adsk.core


def _camera_active_viewport(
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


def _camera_document_identity(doc: "adsk.core.Document") -> dict[str, object]:
    data_file = doc.dataFile
    return {
        "creationId": doc.creationId,
        "name": doc.name,
        "dataFileId": data_file.id if data_file else None,
    }


def _camera_xyz(
    value: "adsk.core.Point3D | adsk.core.Vector3D",
) -> list[float]:
    coordinates = [float(value.x), float(value.y), float(value.z)]
    if any(not _camera_math.isfinite(coordinate) for coordinate in coordinates):
        raise ValueError("Camera coordinates must be finite")
    return coordinates


def _camera_snapshot(
    doc: "adsk.core.Document", camera: "adsk.core.Camera"
) -> dict[str, object]:
    camera_types = adsk.core.CameraTypes
    projections = (
        ("OrthographicCameraType", camera_types.OrthographicCameraType),
        ("PerspectiveCameraType", camera_types.PerspectiveCameraType),
        (
            "PerspectiveWithOrthoFacesCameraType",
            camera_types.PerspectiveWithOrthoFacesCameraType,
        ),
    )
    projection = camera.cameraType
    name = next(
        (
            candidate
            for candidate, value in projections
            if value == projection
        ),
        None,
    )
    if name is None:
        raise ValueError(
            "Unsupported camera type; cannot provide a restorable snapshot"
        )

    state: dict[str, object] = {
        "document": _camera_document_identity(doc),
        "eye": _camera_xyz(camera.eye),
        "target": _camera_xyz(camera.target),
        "up": _camera_xyz(camera.upVector),
        "cameraType": name,
        "units": "cm",
    }
    if name == "OrthographicCameraType":
        if not hasattr(camera, "getExtents"):
            raise ValueError(
                "Installed API lacks Camera.getExtents; update Fusion to capture restorable orthographic views"
            )
        ok, width, height = camera.getExtents()
        if not ok:
            raise RuntimeError(
                "Read camera extents failed; inspect the document for partial changes"
            )
        extents = [float(width), float(height)]
        if any(
            not _camera_math.isfinite(value) or value <= 0 for value in extents
        ):
            raise ValueError("Camera extents must be two positive finite cm values")
        state["extents"] = extents
    else:
        angle = float(camera.perspectiveAngle)
        if not _camera_math.isfinite(angle) or not 0 < angle < _camera_math.pi:
            raise ValueError(
                "Perspective angle must be a finite value between zero and pi radians"
            )
        state["perspectiveAngle"] = angle
    return state


def camera_save(
    app: "adsk.core.Application", doc: "adsk.core.Document"
) -> dict[str, object]:
    """Return the restorable snapshot without changing the viewport or document."""
    viewport = _camera_active_viewport(app, doc)
    return {"state": _camera_snapshot(doc, viewport.camera)}
