import adsk.core


def _cloud_file_snapshot(file: adsk.core.DataFile) -> dict[str, object]:
    if not file.isValid:
        raise ValueError("DATA_FILE_INVALID")
    folder = file.parentFolder
    project = folder.parentProject
    snapshot: dict[str, object] = {
        "fileId": file.id,
        "projectId": project.id,
        "version": file.versionNumber,
        "versionId": file.versionId,
        "name": file.name,
        "isComplete": file.isComplete,
        "folderId": folder.id,
    }
    if (
        not file.isValid
        or file.id != snapshot["fileId"]
        or file.versionNumber != snapshot["version"]
        or file.versionId != snapshot["versionId"]
        or file.name != snapshot["name"]
        or file.isComplete != snapshot["isComplete"]
        or file.parentFolder.id != snapshot["folderId"]
        or file.parentFolder.parentProject.id != snapshot["projectId"]
    ):
        raise ValueError("DATA_FILE_CHANGED_DURING_INSPECTION")
    return snapshot


def _cloud_file_select_version(
    file: adsk.core.DataFile,
    version: int,
    file_id: str,
    project_id: str,
) -> adsk.core.DataFile:
    selected = file
    if file.versionNumber != version:
        versions = file.versions
        matches: list[adsk.core.DataFile] = []
        for index in range(versions.count):
            candidate: adsk.core.DataFile = versions.item(index)
            if not getattr(candidate, "isValid", False):
                raise ValueError("DATA_FILE_VERSION_UNAVAILABLE")
            if candidate.versionNumber == version:
                matches.append(candidate)
        if len(matches) != 1:
            raise ValueError("DATA_FILE_VERSION_UNAVAILABLE")
        selected = matches[0]
    if (
        not selected.isValid
        or selected.id != file_id
        or selected.parentFolder.parentProject.id != project_id
        or selected.versionNumber != version
    ):
        raise ValueError("DATA_FILE_VERSION_IDENTITY_MISMATCH")
    return selected


def _cloud_file_latest(
    file: adsk.core.DataFile,
    file_id: str,
    project_id: str,
    selected_version: int,
) -> dict[str, object]:
    latest = file.latestVersion
    if not getattr(latest, "isValid", False):
        raise ValueError("LATEST_VERSION_UNAVAILABLE")
    snapshot = _cloud_file_snapshot(latest)
    if (
        snapshot["fileId"] != file_id
        or snapshot["projectId"] != project_id
        or latest.versionNumber != snapshot["version"]
        or latest.versionNumber < selected_version
    ):
        raise ValueError("LATEST_LINEAGE_MISMATCH")
    return snapshot


def _cloud_file_reference_rows(
    references: adsk.core.DataFiles, limit: int
) -> tuple[list[dict[str, object]], bool]:
    count = references.count
    rows: list[dict[str, object]] = []
    for index in range(min(count, limit)):
        file: adsk.core.DataFile = references.item(index)
        if not getattr(file, "isValid", False):
            raise ValueError("DATA_FILE_REFERENCE_UNAVAILABLE")
        rows.append(_cloud_file_snapshot(file))
    if references.count != count:
        raise ValueError("DATA_FILE_REFERENCES_CHANGED")
    return rows, count > limit


def _cloud_file_parent_references(
    file: adsk.core.DataFile, limit: int
) -> tuple[list[dict[str, object]], bool]:
    return _cloud_file_reference_rows(file.parentReferences, limit)


def _cloud_file_child_references(
    file: adsk.core.DataFile, limit: int
) -> tuple[list[dict[str, object]], bool]:
    return _cloud_file_reference_rows(file.childReferences, limit)


def _cloud_file_error(error: Exception) -> dict[str, str]:
    message = "".join(
        character
        if ord(character) >= 32 and not 127 <= ord(character) <= 159
        else " "
        for character in str(error)
    )[:2048]
    return {
        "type": type(error).__name__,
        "message": message or type(error).__name__,
    }
