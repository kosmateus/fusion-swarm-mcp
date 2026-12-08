import adsk.core
import json
from typing import cast as _cast


config: dict[str, object] = __MODEL_DERIVE_FIXTURE_CONFIG__


def _document(
    app: adsk.core.Application, pin: dict[str, object]
) -> adsk.core.Document:
    matches = [
        document
        for document in app.documents
        if document.name == pin.get("name")
        and document.creationId == pin.get("creationId")
    ]
    if len(matches) != 1:
        raise ValueError("Protected control document is missing or ambiguous")
    document = matches[0]
    data_file = document.dataFile
    if (
        document.isSaved is not True
        or document.isModified is not False
        or data_file.id != pin.get("fileId")
        or data_file.versionNumber != pin.get("version")
        or data_file.isComplete is not True
    ):
        raise ValueError("Protected control document changed")
    return document


def _record(value: object, label: str) -> dict[str, object]:
    if not isinstance(value, dict):
        raise ValueError("%s must be an object" % label)
    return _cast("dict[str, object]", value)


def _text(value: dict[str, object], key: str) -> str:
    item = value.get(key)
    if not isinstance(item, str) or not item:
        raise ValueError("%s must be a nonempty string" % key)
    return item


app = adsk.core.Application.get()
control = _record(config.get("control"), "control")
_document(app, control)
folder = _record(config.get("folder"), "folder")
parent_id = _text(folder, "parentFolderId")
project_id = _text(folder, "projectId")
parent = _cast(
    "adsk.core.DataFolder | None", app.data.findFolderById(parent_id)
)
if (
    parent is None
    or parent.id != parent_id
    or parent.parentProject.id != project_id
):
    raise ValueError("Grant-pinned parent folder or project changed")

folder_id = _text(folder, "folderId")
if _cast(
    "adsk.core.DataFolder | None", app.data.findFolderById(folder_id)
) is not None:
    raise ValueError("Owned fixture folder still exists")

source = _record(config.get("source"), "source")
targets = _record(config.get("targets"), "targets")
file_pins = [source]
for key in (
    "geometryEnd",
    "favoriteParameters",
    "componentParameters",
    "geometryBeforeFeature",
):
    file_pins.append(_record(targets.get(key), key))

absent_file_ids: list[str] = []
for pin in file_pins:
    file_id = _text(pin, "fileId")
    if _cast(
        "adsk.core.DataFile | None", app.data.findFileById(file_id)
    ) is not None:
        raise ValueError("Owned fixture file still exists")
    absent_file_ids.append(file_id)

result = {
    "schema": "model-derive.fixture.absence.v1",
    "status": "absent",
    "folderId": folder_id,
    "fileIds": absent_file_ids,
}
print(json.dumps(result, allow_nan=False))
