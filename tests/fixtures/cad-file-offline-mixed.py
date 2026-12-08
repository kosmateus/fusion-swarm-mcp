import adsk.core
import fmcad as cad

_EVENTS = ["top-level"]


def _document_name() -> str:
    document: adsk.core.Document = FMCAD.doc
    return document.name


def run(context: object) -> None:
    if _EVENTS != ["top-level"]:
        raise RuntimeError("run(context) must follow module setup")
    _EVENTS.append("run")
    document = FMCAD.doc
    root = FMCAD.root
    if cad.doc is not document:
        raise RuntimeError("The facade alias must resolve to the pinned document")
    if _document_name() != document.name:
        raise RuntimeError("Direct SDK and facade document access disagree")

    history = FMCAD.call("history.recompute", {})
    pose_data = {"schemaVersion": 1, "frame": "component"}
    poses = FMCAD.call("pose.list", pose_data)
    FMCAD.emit(
        {
            "events": list(_EVENTS),
            "history": history,
            "poses": poses,
            "documentName": document.name,
            "rootName": root.name,
        }
    )
