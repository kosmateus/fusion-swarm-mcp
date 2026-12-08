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
        raise ValueError("%s must be an explicit nonempty string" % key)
    return item


def _clean_control_document(
    app: adsk.core.Application, pin: dict[str, object]
) -> adsk.core.Document:
    matches = [
        document
        for document in app.documents
        if document.creationId == _text(pin, "creationId")
        and document.name == _text(pin, "name")
    ]
    if len(matches) != 1:
        raise ValueError("Protected control document is missing or ambiguous")
    document = matches[0]
    data_file = document.dataFile
    if (
        document.isSaved is not True
        or document.isModified is not False
        or data_file.id != _text(pin, "fileId")
        or data_file.versionNumber != pin.get("version")
        or data_file.isComplete is not True
    ):
        raise ValueError("Protected control document changed")
    return document


def _geometry(component: adsk.fusion.Component, length_expression: str) -> tuple[adsk.fusion.ExtrudeFeature, adsk.fusion.BRepBody]:
    sketch = component.sketches.add(component.xYConstructionPlane)
    first = adsk.core.Point3D.create(0.0, 0.0, 0.0)
    second = adsk.core.Point3D.create(4.0, 2.0, 0.0)
    if first is None or second is None:
        raise RuntimeError("Could not create fixture sketch points")
    sketch.sketchCurves.sketchLines.addTwoPointRectangle(
        first,
        second,
    )
    if sketch.profiles.count != 1:
        raise RuntimeError("Fixture rectangle did not produce one profile")
    extrude = _cast(
        "adsk.fusion.ExtrudeFeature | None",
        component.features.extrudeFeatures.addSimple(
            sketch.profiles.item(0),
            adsk.core.ValueInput.createByString(length_expression),
            _cast(
                "adsk.fusion.FeatureOperations",
                adsk.fusion.FeatureOperations.NewBodyFeatureOperation,
            ),
        ),
    )
    if extrude is None or extrude.isValid is not True:
        raise RuntimeError("Fixture source extrusion failed")
    extrude.name = "Owned Source Extrude"
    if component.bRepBodies.count != 1:
        raise RuntimeError("Fixture source must contain exactly one body")
    body = component.bRepBodies.item(0)
    body.name = "Owned Fixture Body"
    if body.isValid is not True:
        raise RuntimeError("Fixture source body is invalid")
    return extrude, body


def _make_document(
    app: adsk.core.Application,
    folder: adsk.core.DataFolder,
    kind: str,
    name: str,
    created_assets: list[dict[str, object]],
) -> tuple[adsk.core.Document, adsk.fusion.Design, dict[str, object]]:
    if any(item.name == name for item in folder.dataFiles):
        raise ValueError("Fixture file name already exists; refusing overwrite")
    document = _cast(
        "adsk.core.Document | None",
        app.documents.add(adsk.core.DocumentTypes.FusionDesignDocumentType),
    )
    if document is None:
        raise RuntimeError("Fusion could not create a new design document")
    asset: dict[str, object] = {
        "kind": kind,
        "name": name,
        "creationId": document.creationId,
        "fileId": None,
        "version": None,
        "saved": False,
        "complete": False,
    }
    created_assets.append(asset)
    design_product = _cast(
        "adsk.core.Product | None",
        document.products.itemByProductType("DesignProductType"),
    )
    if design_product is None:
        raise RuntimeError("New document has no Fusion Design product")
    design = _cast("adsk.fusion.Design", design_product)
    if (
        design.parentDocument != document
        or design.designType != adsk.fusion.DesignTypes.ParametricDesignType
    ):
        raise RuntimeError("New fixture document is not a parametric design")
    if kind == "target-before":
        sketch = design.rootComponent.sketches.add(
            design.rootComponent.xYConstructionPlane
        )
        first = adsk.core.Point3D.create(0.0, 0.0, 0.0)
        second = adsk.core.Point3D.create(1.0, 1.0, 0.0)
        if first is None or second is None:
            raise RuntimeError("Could not create anchor sketch points")
        sketch.sketchCurves.sketchLines.addTwoPointRectangle(first, second)
        if sketch.profiles.count != 1:
            raise RuntimeError("Anchor rectangle did not produce one profile")
        anchor = _cast(
            "adsk.fusion.ExtrudeFeature | None",
            design.rootComponent.features.extrudeFeatures.addSimple(
                sketch.profiles.item(0),
                adsk.core.ValueInput.createByReal(0.5),
                _cast(
                    "adsk.fusion.FeatureOperations",
                    adsk.fusion.FeatureOperations.NewBodyFeatureOperation,
                ),
            ),
        )
        if anchor is None or anchor.isValid is not True:
            raise RuntimeError("Protected anchor extrusion failed")
        anchor.name = "Owned Anchor Feature"
        asset["anchorFeature"] = {
            "kind": "feature",
            "token": anchor.entityToken,
            "name": anchor.name,
            "timelineIndex": anchor.timelineObject.index,
        }
    if kind == "source":
        favorite = _cast(
            "adsk.fusion.UserParameter | None",
            design.userParameters.add(
                "deriveFixtureFavoriteLength",
                adsk.core.ValueInput.createByString("37 mm"),
                "mm",
                "Owned model.derive fixture oracle",
            ),
        )
        if favorite is None:
            raise RuntimeError("Fixture favorite parameter creation failed")
        favorite.isFavorite = True
        if (
            favorite.name != "deriveFixtureFavoriteLength"
            or favorite.isFavorite is not True
        ):
            raise RuntimeError("Fixture favorite parameter did not read back")
        extrude, body = _geometry(
            design.rootComponent, "deriveFixtureFavoriteLength"
        )
        model_parameters = [
            parameter
            for parameter in design.allParameters
            if isinstance(parameter, adsk.fusion.ModelParameter)
            and parameter.createdBy == extrude
            and parameter.component == design.rootComponent
        ]
        if len(model_parameters) != 1:
            raise RuntimeError(
                "Fixture extrusion must create exactly one root model parameter"
            )
        component_parameter = model_parameters[0]
        component_parameter.name = "fixtureExtrudeDistance"
        if component_parameter.name != "fixtureExtrudeDistance":
            raise RuntimeError("Fixture model parameter rename did not read back")
        bounds = body.boundingBox
        minimum = bounds.minPoint
        maximum = bounds.maxPoint
        dimensions = sorted(
            [
                round(abs(maximum.x - minimum.x), 6),
                round(abs(maximum.y - minimum.y), 6),
                round(abs(maximum.z - minimum.z), 6),
            ]
        )
        volume = round(body.volume, 6)
        if dimensions != [2.0, 3.7, 4.0] or volume != 29.6:
            raise RuntimeError("Fixture body differs from its independent geometry oracle")
        favorite_value = design.unitsManager.convert(
            favorite.value, "internalUnits", favorite.unit
        )
        component_value = design.unitsManager.convert(
            component_parameter.value,
            "internalUnits",
            component_parameter.unit,
        )
        asset["bodyToken"] = body.entityToken
        asset["bodyName"] = body.name
        asset["sourceExtrudeToken"] = extrude.entityToken
        asset["rootComponentToken"] = design.rootComponent.entityToken
        asset["geometryOracle"] = {
            "dimensionsCm": dimensions,
            "volumeCm3": volume,
        }
        asset["parameterOracle"] = {
            "favorite": {
                "name": favorite.name,
                "expression": favorite.expression,
                "unit": favorite.unit,
                "value": round(favorite_value, 6),
                "isFavorite": favorite.isFavorite,
            },
            "component": {
                "name": component_parameter.name,
                "expression": component_parameter.expression,
                "unit": component_parameter.unit,
                "value": round(component_value, 6),
                "createdByToken": extrude.entityToken,
            },
        }
    if document.saveAs(name, folder, "Owned model.derive fixture", "") is not True:
        raise RuntimeError("Fusion Save As failed for a newly created fixture")
    data_file = document.dataFile
    if (
        data_file.id == ""
        or data_file.versionNumber < 1
        or data_file.name != name
        or data_file.parentFolder.id != folder.id
    ):
        raise RuntimeError("Saved fixture identity differs from its create request")
    asset["fileId"] = data_file.id
    asset["version"] = data_file.versionNumber
    asset["saved"] = document.isSaved
    asset["complete"] = data_file.isComplete
    asset["timelineCountBefore"] = design.timeline.count
    return document, design, asset


app = adsk.core.Application.get()
control_pin = _record(config.get("control"), "control")
_clean_control_document(app, control_pin)

project_id = _text(config, "projectId")
parent_folder_id = _text(config, "parentFolderId")
parent_folder_name = _text(config, "parentFolderName")
run_id = _text(config, "runId")
parent_folder = _cast(
    "adsk.core.DataFolder | None", app.data.findFolderById(parent_folder_id)
)
if parent_folder is None:
    raise ValueError("Grant-pinned parent folder is unavailable")
if (
    parent_folder.id != parent_folder_id
    or parent_folder.name != parent_folder_name
    or parent_folder.parentProject.id != project_id
):
    raise ValueError("Grant-pinned folder/project ownership changed")
folder_name = "model-derive-" + run_id
if _cast(
    "adsk.core.DataFolder | None",
    parent_folder.dataFolders.itemByName(folder_name),
) is not None:
    raise ValueError("Fixture child folder already exists; refusing reuse")
fixture_folder = _cast(
    "adsk.core.DataFolder | None", parent_folder.dataFolders.add(folder_name)
)
if fixture_folder is None:
    raise RuntimeError("Could not create a unique owned fixture child folder")
if (
    fixture_folder.name != folder_name
    or fixture_folder.parentFolder.id != parent_folder_id
    or fixture_folder.parentProject.id != project_id
    or fixture_folder.dataFiles.count != 0
    or fixture_folder.dataFolders.count != 0
):
    raise RuntimeError("New fixture folder does not match the exact grant location")
folder_record: dict[str, object] = {
    "projectId": project_id,
    "parentFolderId": parent_folder_id,
    "parentFolderName": parent_folder_name,
    "folderId": fixture_folder.id,
    "folderName": fixture_folder.name,
}
created_assets: list[dict[str, object]] = []
assets: dict[str, object] = {}
try:
    specifications = [
        ("source", "source"),
        ("target-geometry-end", "geometryEnd"),
        ("target-favorite", "favoriteParameters"),
        ("target-component", "componentParameters"),
        ("target-before", "geometryBeforeFeature"),
    ]
    for kind, key in specifications:
        asset_name = "%s-%s" % (run_id, kind)
        document, design, asset = _make_document(
            app, fixture_folder, kind, asset_name, created_assets
        )
        if kind == "source":
            assets["source"] = {
                "name": document.name,
                "creationId": document.creationId,
                "fileId": document.dataFile.id,
                "version": document.dataFile.versionNumber,
                "complete": document.dataFile.isComplete,
                "bodyToken": asset["bodyToken"],
                "bodyName": asset["bodyName"],
                "sourceExtrudeToken": asset["sourceExtrudeToken"],
                "rootComponentToken": asset["rootComponentToken"],
                "geometryOracle": asset["geometryOracle"],
                "parameterOracle": asset["parameterOracle"],
            }
        else:
            targets = _record(assets.get("targets", {}), "targets")
            anchor_feature = asset.get("anchorFeature")
            targets[key] = {
                "name": document.name,
                "creationId": document.creationId,
                "fileId": document.dataFile.id,
                "version": document.dataFile.versionNumber,
                "complete": document.dataFile.isComplete,
                "timelineCountBefore": design.timeline.count,
                "anchorFeature": anchor_feature,
            }
            assets["targets"] = targets
    result: dict[str, object] = {
        "schema": "model-derive.fixture.provision.v1",
        "status": "provisioned",
        "folder": folder_record,
        "source": assets["source"],
        "targets": assets["targets"],
        "createdAssets": created_assets,
    }
except Exception as error:
    result = {
        "schema": "model-derive.fixture.provision.v1",
        "status": "partial",
        "folder": folder_record,
        "assets": assets,
        "createdAssets": created_assets,
        "error": str(error),
    }

_clean_control_document(app, control_pin)
print(json.dumps(result, allow_nan=False))
