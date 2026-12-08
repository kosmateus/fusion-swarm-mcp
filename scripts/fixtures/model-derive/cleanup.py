import adsk.core
import adsk.fusion
import json
from typing import cast as _cast


config: dict[str, object] = __MODEL_DERIVE_FIXTURE_CONFIG__


def _record(value: object, label: str) -> dict[str, object]:
    if not isinstance(value, dict):
        raise ValueError("%s must be an object" % label)
    return _cast("dict[str, object]", value)


def _text(value: dict[str, object], key: str) -> str:
    item = value.get(key)
    if not isinstance(item, str) or not item:
        raise ValueError("%s must be a nonempty string" % key)
    return item


def _document(
    app: adsk.core.Application, pin: dict[str, object], label: str
) -> adsk.core.Document:
    matches = [
        document
        for document in app.documents
        if document.name == _text(pin, "name")
        and document.creationId == _text(pin, "creationId")
    ]
    if len(matches) != 1:
        raise ValueError("%s owned fixture document is missing or ambiguous" % label)
    document = matches[0]
    data_file = document.dataFile
    if (
        document.isValid is not True
        or data_file.id != _text(pin, "fileId")
        or data_file.versionNumber != pin.get("version")
    ):
        raise ValueError("%s owned fixture pin changed" % label)
    return document


def _feature(
    design: adsk.fusion.Design, reference: dict[str, object]
) -> adsk.fusion.DeriveFeature:
    matches = [
        entity
        for entity in design.findEntityByToken(_text(reference, "token"))
        if entity.objectType.split("::")[-1] == "DeriveFeature"
    ]
    unique: list[adsk.core.Base] = []
    for entity in matches:
        if not any(entity == existing for existing in unique):
            unique.append(entity)
    if len(unique) != 1:
        raise ValueError("Owned Derive feature token is missing or ambiguous")
    feature = _cast("adsk.fusion.DeriveFeature", unique[0])
    if feature.name != _text(reference, "name") or feature.isValid is not True:
        raise ValueError("Owned Derive feature identity changed")
    return feature


def _exact_data_file(
    app: adsk.core.Application,
    pin: dict[str, object],
    folder_id: str,
    label: str,
) -> adsk.core.DataFile:
    file_id = _text(pin, "fileId")
    data_file = _cast(
        "adsk.core.DataFile | None", app.data.findFileById(file_id)
    )
    if (
        data_file is None
        or data_file.id != file_id
        or data_file.name != _text(pin, "name")
        or data_file.versionNumber != pin.get("version")
        or data_file.parentFolder.id != folder_id
        or data_file.isComplete is not True
    ):
        raise ValueError("%s exact owned DataFile is missing or changed" % label)
    return data_file


app = adsk.core.Application.get()
control_pin = _record(config.get("control"), "control")
control_document = _document(app, control_pin, "Protected control")
if (
    control_document.isModified is not False
    or control_document.dataFile.isComplete is not True
):
    raise ValueError("Protected control document changed")

folder = _record(config.get("folder"), "folder")
project_id = _text(folder, "projectId")
parent_folder_id = _text(folder, "parentFolderId")
folder_id = _text(folder, "folderId")
folder_name = _text(folder, "folderName")
parent = _cast(
    "adsk.core.DataFolder | None", app.data.findFolderById(parent_folder_id)
)
owned_folder = _cast(
    "adsk.core.DataFolder | None", app.data.findFolderById(folder_id)
)
if (
    parent is None
    or parent.id != parent_folder_id
    or parent.parentProject.id != project_id
    or owned_folder is None
    or owned_folder.id != folder_id
    or owned_folder.name != folder_name
    or owned_folder.parentFolder.id != parent_folder_id
    or owned_folder.parentProject.id != project_id
):
    raise ValueError("Owned fixture folder ancestry changed")

source_pin = _record(config.get("source"), "source")
targets = _record(config.get("targets"), "targets")
feature_refs = _record(config.get("featureRefs"), "featureRefs")
target_keys = [
    "geometryEnd",
    "favoriteParameters",
    "componentParameters",
    "geometryBeforeFeature",
]
pins: list[tuple[str, dict[str, object]]] = [("source", source_pin)]
for key in target_keys:
    pins.append((key, _record(targets.get(key), key)))

expected_files = {
    _text(pin, "fileId")
    for _, pin in pins
}
folder_files = owned_folder.dataFiles.asArray()
if (
    owned_folder.dataFolders.count != 0
    or len(folder_files) != len(expected_files)
    or {data_file.id for data_file in folder_files} != expected_files
):
    raise ValueError("Owned fixture folder contains an unexpected asset")
for label, pin in pins:
    _exact_data_file(app, pin, folder_id, label)

source_document = _document(app, source_pin, "Source")
if source_document.isSaved is not True or source_document.isModified is not False:
    raise ValueError("Source changed; refusing fixture cleanup")
source_design_product = _cast(
    "adsk.core.Product | None",
    source_document.products.itemByProductType("DesignProductType"),
)
if source_design_product is None:
    raise ValueError("Source design is unavailable during cleanup")
source_design = _cast("adsk.fusion.Design", source_design_product)

target_documents: list[adsk.core.Document] = []
for key in target_keys:
    pin = _record(targets.get(key), key)
    document = _document(app, pin, key)
    product = _cast(
        "adsk.core.Product | None",
        document.products.itemByProductType("DesignProductType"),
    )
    if product is None:
        raise ValueError("%s target design is unavailable" % key)
    design = _cast("adsk.fusion.Design", product)
    reference = _record(feature_refs.get(key), key + " feature")
    feature = _feature(design, reference)
    baseline_count = pin.get("timelineCountBefore")
    if (
        document.isSaved is not True
        or document.isModified is not True
        or not isinstance(baseline_count, int)
        or design.timeline.count != baseline_count + 1
        or design.timeline.markerPosition != design.timeline.count
        or feature.sourceDesign != source_design
        or design.rootComponent.features.deriveFeatures.count != 1
        or design.rootComponent.features.deriveFeatures.item(0) != feature
    ):
        raise ValueError("%s target no longer matches the owned Derive result" % key)
    if key == "geometryBeforeFeature":
        anchor_reference = _record(pin.get("anchorFeature"), key + " anchor")
        anchor_matches = [
            entity
            for entity in design.findEntityByToken(
                _text(anchor_reference, "token")
            )
            if entity.objectType.split("::")[-1].endswith("Feature")
        ]
        unique_anchors: list[adsk.core.Base] = []
        for entity in anchor_matches:
            if not any(entity == existing for existing in unique_anchors):
                unique_anchors.append(entity)
        if len(unique_anchors) != 1:
            raise ValueError("Protected owned-target anchor is missing or ambiguous")
        anchor = _cast("adsk.fusion.Feature", unique_anchors[0])
        if (
            anchor.name != _text(anchor_reference, "name")
            or feature.timelineObject.index + 1 != anchor.timelineObject.index
        ):
            raise ValueError("Owned target Derive feature moved from its anchor")
    target_documents.append(document)

closed_documents: list[str] = []
for document in target_documents:
    if document.close(False) is not True:
        raise RuntimeError("Could not close an exact owned target document")
    closed_documents.append(document.creationId)
if source_document.close(False) is not True:
    raise RuntimeError("Could not close the exact owned source document")
closed_documents.append(source_document.creationId)

deleted_files: list[str] = []
for label, pin in pins[1:]:
    data_file = _exact_data_file(app, pin, folder_id, label)
    file_id = data_file.id
    if data_file.deleteMe() is not True:
        raise RuntimeError("Could not delete exact owned target file %s" % label)
    if _cast(
        "adsk.core.DataFile | None", app.data.findFileById(file_id)
    ) is not None:
        raise RuntimeError("Owned target file remains after deleteMe")
    deleted_files.append(file_id)

source_file = _exact_data_file(app, source_pin, folder_id, "source")
source_file_id = source_file.id
if source_file.deleteMe() is not True:
    raise RuntimeError("Could not delete the exact owned source file")
if _cast(
    "adsk.core.DataFile | None", app.data.findFileById(source_file_id)
) is not None:
    raise RuntimeError("Owned source file remains after deleteMe")
deleted_files.append(source_file_id)

if owned_folder.dataFiles.count != 0 or owned_folder.dataFolders.count != 0:
    raise RuntimeError("Owned fixture folder is not empty after file cleanup")
if owned_folder.deleteMe() is not True:
    raise RuntimeError("Could not delete the exact empty owned fixture folder")
if _cast(
    "adsk.core.DataFolder | None", app.data.findFolderById(folder_id)
) is not None:
    raise RuntimeError("Owned fixture folder remains after deleteMe")

result = {
    "schema": "model-derive.fixture.cleanup.v1",
    "status": "cleaned",
    "closedCreationIds": closed_documents,
    "deletedFileIds": deleted_files,
    "deletedFolderId": folder_id,
}
print(json.dumps(result, allow_nan=False))
