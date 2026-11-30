from typing import TYPE_CHECKING as _DOCUMENT_STATUS_TYPE_CHECKING

if _DOCUMENT_STATUS_TYPE_CHECKING:
    import adsk.core


def _document_readback_status(doc: "adsk.core.Document") -> dict[str, object]:
    saved = doc.isSaved
    file = doc.dataFile if saved else None
    folder = file.parentFolder if file else None
    project = folder.parentProject if folder else None
    return {
        "creationId": doc.creationId,
        "saved": saved,
        "modified": doc.isModified,
        "fileId": file.id if file else None,
        "version": getattr(file, "versionNumber", None),
        "isComplete": getattr(file, "isComplete", None),
        "projectId": project.id if project else None,
    }
