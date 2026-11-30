"""Private single-save primitive for the receipt-bound coordinator."""

import adsk.core
from typing import TYPE_CHECKING as _DOCUMENT_SAVE_TYPE_CHECKING
from typing import Protocol as _DOCUMENT_SAVE_PROTOCOL


if _DOCUMENT_SAVE_TYPE_CHECKING:
    class _DocumentSaveProject(_DOCUMENT_SAVE_PROTOCOL):
        @property
        def id(self) -> str: ...

    class _DocumentSaveDataFile(_DOCUMENT_SAVE_PROTOCOL):
        @property
        def id(self) -> str: ...

        @property
        def versionNumber(self) -> int: ...

        @property
        def parentProject(self) -> _DocumentSaveProject: ...

        @property
        def isReadOnly(self) -> bool: ...

        @property
        def isComplete(self) -> bool: ...

    class _DocumentSaveDocument(_DOCUMENT_SAVE_PROTOCOL):
        @property
        def creationId(self) -> str: ...

        @property
        def isValid(self) -> bool: ...

        @property
        def isSaved(self) -> bool: ...

        @property
        def isModified(self) -> bool: ...

        @property
        def dataFile(self) -> _DocumentSaveDataFile | None: ...

        def save(self, description: str) -> bool: ...

    class _DocumentSaveUserInterface(_DOCUMENT_SAVE_PROTOCOL):
        @property
        def activeCommand(self) -> str: ...

    class _DocumentSaveApplication(_DOCUMENT_SAVE_PROTOCOL):
        @property
        def activeDocument(self) -> _DocumentSaveDocument | None: ...

        @property
        def userInterface(self) -> _DocumentSaveUserInterface: ...

    __swarm_document__: _DocumentSaveDocument


def _document_save_blocked(
    reason: str, error: Exception | None = None
) -> dict[str, object]:
    result: dict[str, object] = {
        "status": "blocked",
        "accepted": False,
        "saveAttempted": False,
        "reason": reason,
    }
    if error is not None:
        result["error"] = {"type": type(error).__name__, "message": str(error)}
    return result


def _document_save_native(
    app: "_DocumentSaveApplication",
    doc: "_DocumentSaveDocument",
    data: "dict[str, str | int]",
) -> dict[str, object]:
    try:
        file = doc.dataFile
        project_id = file.parentProject.id if file else None
        if (
            doc.isValid is not True
            or doc.isSaved is not True
            or file is None
            or doc.creationId != data["creationId"]
            or file.id != data["fileId"]
            or project_id != data["projectId"]
            or type(file.versionNumber) is not int
            or file.versionNumber != data["version"]
        ):
            return _document_save_blocked("identityOrVersionMismatch")
        modified = doc.isModified
        if modified is False:
            return {
                "status": "noop",
                "accepted": False,
                "saveAttempted": False,
                "changed": False,
                "resultingVersion": data["version"],
                "fileId": file.id,
                "cloudComplete": file.isComplete is True,
            }
        if modified is not True:
            return _document_save_blocked("modifiedStateUnavailable")
        if app.activeDocument != doc:
            return _document_save_blocked("targetIsNotAlreadyActive")
        if app.userInterface.activeCommand not in ("", "SelectCommand"):
            return _document_save_blocked("interactiveCommandActive")
        if file.isReadOnly is not False or file.isComplete is not True:
            return _document_save_blocked("targetIsReadOnlyOrCloudIncomplete")
        description = data["description"]
        if not isinstance(description, str):
            return _document_save_blocked("descriptionIsInvalid")
    except Exception as error:
        return _document_save_blocked("preSaveIdentityReadbackFailed", error)

    try:
        accepted = doc.save(description)
    except Exception as error:
        return {
            "status": "unknown",
            "accepted": None,
            "saveAttempted": True,
            "reason": "saveCallRaisedAfterEntry",
            "error": {"type": type(error).__name__, "message": str(error)},
        }
    if accepted is not True:
        return {
            "status": "failed",
            "accepted": False,
            "saveAttempted": True,
            "reason": "saveNotAccepted",
        }
    return {
        "status": "accepted",
        "accepted": True,
        "saveAttempted": True,
        "changed": True,
        "baselineVersion": data["version"],
        "fileId": data["fileId"],
        "projectId": data["projectId"],
        "creationId": data["creationId"],
    }
