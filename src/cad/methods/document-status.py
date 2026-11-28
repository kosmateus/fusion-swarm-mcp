"""Read-only status for the explicitly pinned Fusion document."""

from typing import TYPE_CHECKING as _DOCUMENT_STATUS_TYPE_CHECKING
from typing import cast as _cad_cast


if _DOCUMENT_STATUS_TYPE_CHECKING:
    import adsk.core


def _document_data_file(
    doc: "adsk.core.Document",
) -> "tuple[adsk.core.DataFile | None, None] | tuple[None, dict[str, str]]":
    try:
        return doc.dataFile, None
    except RuntimeError as error:
        if "Failed to get temporary file" not in str(error):
            raise
        return None, {"type": type(error).__name__, "message": str(error)}


def _document_snapshot(doc: "adsk.core.Document") -> dict[str, object]:
    saved = doc.isSaved
    file, error = _document_data_file(doc) if saved else (None, None)
    folder = file.parentFolder if file else None
    project = folder.parentProject if folder else None
    result: dict[str, object] = {
        "name": doc.name,
        "creationId": doc.creationId,
        "saved": saved,
        "modified": doc.isModified,
        "fileId": file.id if file else None,
        "fileName": file.name if file else None,
        "version": getattr(file, "versionNumber", None),
        "versionId": getattr(file, "versionId", None),
        "isComplete": getattr(file, "isComplete", None),
        "isReadOnly": getattr(file, "isReadOnly", None),
        "folderId": folder.id if folder else None,
        "projectId": project.id if project else None,
    }
    if error:
        result["dataFileError"] = error
    return result


def _document_status(doc: "adsk.core.Document") -> dict[str, object]:
    return _document_snapshot(doc)
