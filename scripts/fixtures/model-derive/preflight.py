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
        raise ValueError("%s document is missing or ambiguous" % label)
    document = matches[0]
    data_file = document.dataFile
    if (
        document.isValid is not True
        or data_file.id != _text(pin, "fileId")
        or data_file.versionNumber != pin.get("version")
        or data_file.isReadOnly is not False
    ):
        raise ValueError("%s exact saved-file pin changed" % label)
    return document


def _design(document: adsk.core.Document) -> adsk.fusion.Design:
    product = _cast(
        "adsk.core.Product | None",
        document.products.itemByProductType("DesignProductType"),
    )
    if product is None:
        raise ValueError("Pinned document has no Fusion Design")
    design = _cast("adsk.fusion.Design", product)
    if (
        design.parentDocument != document
        or design.designType != adsk.fusion.DesignTypes.ParametricDesignType
    ):
        raise ValueError("Pinned document is not the expected parametric design")
    return design


def _feature(
    design: adsk.fusion.Design, reference: dict[str, object]
) -> adsk.fusion.Feature:
    token = _text(reference, "token")
    matches = [
        entity
        for entity in design.findEntityByToken(token)
        if entity.objectType.split("::")[-1].endswith("Feature")
    ]
    unique: list[adsk.core.Base] = []
    for entity in matches:
        if not any(entity == existing for existing in unique):
            unique.append(entity)
    if len(unique) != 1:
        raise ValueError("Protected anchor feature token is missing or ambiguous")
    feature = _cast("adsk.fusion.Feature", unique[0])
    if (
        feature.isValid is not True
        or feature.name != _text(reference, "name")
        or feature.assemblyContext
    ):
        raise ValueError("Protected anchor feature identity changed")
    return feature


app = adsk.core.Application.get()
control_pin = _record(config.get("control"), "control")
control_document = _document(app, control_pin, "Protected control")
control_file = control_document.dataFile
if (
    control_document.isSaved is not True
    or control_document.isModified is not False
    or control_file.isComplete is not True
):
    raise ValueError("Protected control document is not clean and complete")

source_pin = _record(config.get("source"), "source")
target_pin = _record(config.get("target"), "target")
folder_pin = _record(config.get("folder"), "folder")
if source_pin.get("fileId") == target_pin.get("fileId"):
    raise ValueError("Fixture source and target must be different files")
project_id = _text(folder_pin, "projectId")
parent_folder_id = _text(folder_pin, "parentFolderId")
folder_id = _text(folder_pin, "folderId")
parent_folder = _cast(
    "adsk.core.DataFolder | None", app.data.findFolderById(parent_folder_id)
)
fixture_folder = _cast(
    "adsk.core.DataFolder | None", app.data.findFolderById(folder_id)
)
if (
    parent_folder is None
    or parent_folder.id != parent_folder_id
    or parent_folder.name != _text(folder_pin, "parentFolderName")
    or parent_folder.parentProject.id != project_id
    or fixture_folder is None
    or fixture_folder.id != folder_id
    or fixture_folder.name != _text(folder_pin, "folderName")
    or fixture_folder.parentFolder.id != parent_folder_id
    or fixture_folder.parentProject.id != project_id
):
    raise ValueError("Fixture folder/project owner pins changed")
source_document = _document(app, source_pin, "Source")
target_document = _document(app, target_pin, "Target")
source_file = source_document.dataFile
target_file = target_document.dataFile
if (
    source_file.parentFolder.id != folder_id
    or target_file.parentFolder.id != folder_id
):
    raise ValueError("Pinned source or target escaped the owned fixture folder")
source_design = _design(source_document)
target_design = _design(target_document)
if (
    source_document.isSaved is not True
    or source_document.isModified is not False
    or source_file.isComplete is not True
    or source_document.allDocumentReferences.count != 0
):
    raise ValueError("Source is dirty, incomplete, or has unresolved dependencies")
if (
    target_document.isSaved is not True
    or target_document.isModified is not False
    or target_file.isComplete is not True
    or target_file.isReadOnly is not False
):
    raise ValueError("Target is dirty, incomplete, or read-only")
target_timeline_count = target_pin.get("timelineCountBefore")
if (
    not isinstance(target_timeline_count, int)
    or target_design.timeline.count != target_timeline_count
):
    raise ValueError("Target history differs from the setup baseline")
if (
    source_design.activeEditObject != source_design.rootComponent
    or target_design.activeEditObject != target_design.rootComponent
    or source_design.snapshots.hasPendingSnapshot
    or target_design.snapshots.hasPendingSnapshot
    or target_design.timeline.markerPosition != target_design.timeline.count
):
    raise ValueError("Fixture documents are not at a clean history end")

anchor_value = config.get("anchorFeature")
anchor_readback: dict[str, object] | None = None
if anchor_value is not None:
    anchor_reference = _record(anchor_value, "anchorFeature")
    anchor = _feature(target_design, anchor_reference)
    expected_index = anchor_reference.get("timelineIndex")
    if (
        not isinstance(expected_index, int)
        or anchor.timelineObject.index != expected_index
    ):
        raise ValueError("Protected anchor timeline position changed")
    anchor_readback = {
        "token": anchor.entityToken,
        "name": anchor.name,
        "timelineIndex": anchor.timelineObject.index,
    }

result = {
    "schema": "model-derive.fixture.preflight.v1",
    "status": (
        "ready"
        if source_file.isComplete is True and target_file.isComplete is True
        else "pending-upload"
    ),
    "control": {
        "name": control_document.name,
        "creationId": control_document.creationId,
        "fileId": control_file.id,
        "version": control_file.versionNumber,
    },
    "source": {
        "name": source_document.name,
        "creationId": source_document.creationId,
        "fileId": source_file.id,
        "version": source_file.versionNumber,
        "isModified": source_document.isModified,
    },
    "target": {
        "name": target_document.name,
        "creationId": target_document.creationId,
        "fileId": target_file.id,
        "version": target_file.versionNumber,
        "isModified": target_document.isModified,
        "timelineCount": target_design.timeline.count,
        "markerPosition": target_design.timeline.markerPosition,
        "anchorFeature": anchor_readback,
    },
}
print(json.dumps(result, allow_nan=False))
