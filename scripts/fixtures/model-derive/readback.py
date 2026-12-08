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
        or data_file.isComplete is not True
    ):
        raise ValueError("%s exact file/version pin changed" % label)
    return document


def _design(document: adsk.core.Document) -> adsk.fusion.Design:
    product = _cast(
        "adsk.core.Product | None",
        document.products.itemByProductType("DesignProductType"),
    )
    if product is None:
        raise ValueError("Pinned document has no Fusion Design")
    design = _cast("adsk.fusion.Design", product)
    if design.parentDocument != document:
        raise ValueError("Design no longer belongs to the pinned document")
    return design


def _one_token(
    design: adsk.fusion.Design, token: str, suffix: str
) -> adsk.core.Base:
    matches = [
        entity
        for entity in design.findEntityByToken(token)
        if entity.objectType.split("::")[-1].endswith(suffix)
    ]
    unique: list[adsk.core.Base] = []
    for entity in matches:
        if not any(entity == existing for existing in unique):
            unique.append(entity)
    if len(unique) != 1 or unique[0].isValid is not True:
        raise ValueError("Pinned %s token is missing or ambiguous" % suffix)
    return unique[0]


def _body_geometry(body: adsk.fusion.BRepBody) -> dict[str, object]:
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
    return {
        "dimensionsCm": dimensions,
        "volumeCm3": round(body.volume, 6),
    }


def _source_parameter(
    design: adsk.fusion.Design,
    name: str,
    units_manager: adsk.core.UnitsManager,
) -> dict[str, object]:
    parameter = _cast(
        "adsk.fusion.UserParameter | None",
        design.userParameters.itemByName(name),
    )
    if parameter is None or parameter.isFavorite is not True:
        raise ValueError("Source favorite parameter oracle changed")
    value = units_manager.convert(
        parameter.value, "internalUnits", parameter.unit
    )
    return {
        "name": parameter.name,
        "expression": parameter.expression,
        "unit": parameter.unit,
        "value": round(value, 6),
    }


def _component_parameter(
    design: adsk.fusion.Design,
    extrude: adsk.fusion.ExtrudeFeature,
    units_manager: adsk.core.UnitsManager,
) -> dict[str, object]:
    parameters = [
        parameter
        for parameter in design.allParameters
        if isinstance(parameter, adsk.fusion.ModelParameter)
        and parameter.createdBy == extrude
        and parameter.component == design.rootComponent
    ]
    if len(parameters) != 1:
        raise ValueError("Source feature parameter oracle changed")
    parameter = parameters[0]
    value = units_manager.convert(
        parameter.value, "internalUnits", parameter.unit
    )
    return {
        "name": parameter.name,
        "expression": parameter.expression,
        "unit": parameter.unit,
        "value": round(value, 6),
    }


def _derived_parameter_records(
    design: adsk.fusion.Design, feature: adsk.fusion.DeriveFeature
) -> list[dict[str, object]]:
    records: list[dict[str, object]] = []
    for parameter in design.derivedParameters:
        if parameter.deriveFeature != feature:
            continue
        value_type = _cast("int", parameter.valueType)
        if value_type != adsk.fusion.ParameterValueTypes.NumericParameterValueType:
            raise ValueError("Fixture oracle expected numeric derived parameters")
        value = design.unitsManager.convert(
            parameter.value, "internalUnits", parameter.unit
        )
        records.append(
            {
                "name": parameter.name,
                "expression": parameter.expression,
                "unit": parameter.unit,
                "value": round(value, 6),
            }
        )
    return sorted(records, key=lambda item: str(item["name"]))


def _derived_body(
    feature: adsk.fusion.DeriveFeature,
    source_body: adsk.fusion.BRepBody,
    source_root: adsk.fusion.Component,
    expected_geometry: dict[str, object],
) -> adsk.fusion.BRepBody:
    direct = _cast(
        "adsk.core.Base | None", feature.getDerivedEntity(source_body)
    )
    if direct is not None and direct.objectType.split("::")[-1] == "BRepBody":
        body = _cast("adsk.fusion.BRepBody", direct)
        if body.isValid is True:
            return body
    derived_root = _cast(
        "adsk.core.Base | None", feature.getDerivedEntity(source_root)
    )
    if derived_root is None:
        raise ValueError("Derive feature has no root-component lineage")
    object_type = derived_root.objectType.split("::")[-1]
    if object_type == "Component":
        component = _cast("adsk.fusion.Component", derived_root)
    elif object_type == "Occurrence":
        component = _cast(
            "adsk.fusion.Occurrence", derived_root
        ).component
    else:
        raise ValueError("Derived root entity has an unexpected native type")
    matches = [
        body
        for body in component.bRepBodies
        if body.isValid is True and _body_geometry(body) == expected_geometry
    ]
    if len(matches) != 1:
        raise ValueError("Derived component does not contain one oracle-matching body")
    return matches[0]


app = adsk.core.Application.get()
control_pin = _record(config.get("control"), "control")
control_document = _document(app, control_pin, "Protected control")
if control_document.isModified is not False:
    raise ValueError("Protected control document changed")

source_pin = _record(config.get("source"), "source")
target_pin = _record(config.get("target"), "target")
source_document = _document(app, source_pin, "Source")
target_document = _document(app, target_pin, "Target")
source_design = _design(source_document)
target_design = _design(target_document)
if (
    source_document.isSaved is not True
    or source_document.isModified is not False
    or source_document.dataFile.versionNumber != source_pin.get("version")
    or target_document.isSaved is not True
    or target_document.isModified is not True
    or target_document.dataFile.versionNumber != target_pin.get("version")
):
    raise ValueError("Source/target save and revision guards changed")
if source_document.allDocumentReferences.count != 0:
    raise ValueError("Source dependency graph is no longer empty")
if (
    source_design.activeEditObject != source_design.rootComponent
    or target_design.activeEditObject != target_design.rootComponent
    or source_design.snapshots.hasPendingSnapshot
    or target_design.snapshots.hasPendingSnapshot
):
    raise ValueError("Source or target is not at a stable root edit state")

body_token = _text(config, "bodyToken")
source_body = _cast("adsk.fusion.BRepBody",
    _one_token(source_design, body_token, "BRepBody")
)
source_root = source_design.rootComponent
source_extrude = _cast("adsk.fusion.ExtrudeFeature",
    _one_token(
        source_design,
        _text(config, "sourceExtrudeToken"),
        "ExtrudeFeature",
    )
)
expected = _record(config.get("expected"), "expected")
geometry_oracle = _record(expected.get("geometryOracle"), "geometryOracle")
source_geometry = _body_geometry(source_body)
if source_geometry != geometry_oracle:
    raise ValueError("Source geometry differs from the independent fixture oracle")

parameter_oracle = _record(expected.get("parameterOracle"), "parameterOracle")
favorite_oracle = _record(parameter_oracle.get("favorite"), "favorite")
component_oracle = _record(parameter_oracle.get("component"), "component")
if _source_parameter(
    source_design,
    _text(favorite_oracle, "name"),
    source_design.unitsManager,
) != {
    "name": favorite_oracle.get("name"),
    "expression": favorite_oracle.get("expression"),
    "unit": favorite_oracle.get("unit"),
    "value": favorite_oracle.get("value"),
}:
    raise ValueError("Favorite source parameter differs from setup oracle")
if _component_parameter(
    source_design, source_extrude, source_design.unitsManager
) != {
    "name": component_oracle.get("name"),
    "expression": component_oracle.get("expression"),
    "unit": component_oracle.get("unit"),
    "value": component_oracle.get("value"),
}:
    raise ValueError("Component source parameter differs from setup oracle")

feature_reference = _record(config.get("featureRef"), "featureRef")
feature = _cast("adsk.fusion.DeriveFeature",
    _one_token(
        target_design,
        _text(feature_reference, "token"),
        "DeriveFeature",
    )
)
if feature.name != _text(feature_reference, "name"):
    raise ValueError("Created Derive feature name changed")
variant = _text(config, "variant")
include_favorite = variant == "favorite-parameters"
include_component = variant == "component-parameters"
if (
    feature.sourceDesign != source_design
    or feature.isIncludeFavoriteParameters is not include_favorite
    or feature.isIncludeComponentParameters is not include_component
):
    raise ValueError("Created Derive source lineage or parameter flags differ")
selected_sources = feature.sourceEntities
expected_source = (
    source_root
    if include_favorite or include_component
    else source_body
)
if len(selected_sources) != 1 or selected_sources[0] != expected_source:
    raise ValueError("Derive feature source entity lineage differs")

derived_body = _derived_body(
    feature, source_body, source_root, geometry_oracle
)
derived_geometry = _body_geometry(derived_body)
if derived_geometry != geometry_oracle:
    raise ValueError("Derived body geometry differs from source oracle")

expected_parameters: list[dict[str, object]] = []
if include_favorite:
    expected_parameters.append(
        {
            "name": favorite_oracle.get("name"),
            "expression": favorite_oracle.get("expression"),
            "unit": favorite_oracle.get("unit"),
            "value": favorite_oracle.get("value"),
        }
    )
if include_component:
    expected_parameters.append(
        {
            "name": component_oracle.get("name"),
            "expression": component_oracle.get("expression"),
            "unit": component_oracle.get("unit"),
            "value": component_oracle.get("value"),
        }
    )
expected_parameters = sorted(
    expected_parameters, key=lambda item: str(item["name"])
)
actual_parameters = _derived_parameter_records(target_design, feature)
if actual_parameters != expected_parameters:
    raise ValueError("Feature-owned derived parameters differ from source oracle")

timeline = target_design.timeline
expected_before = expected.get("targetTimelineCountBefore")
if (
    not isinstance(expected_before, int)
    or timeline.count != expected_before + 1
    or timeline.markerPosition != timeline.count
):
    raise ValueError("Target timeline count or current-end marker changed")
anchor_value = config.get("anchorFeature")
anchor_readback: dict[str, object] | None = None
if variant == "geometry-before-feature":
    anchor_reference = _record(anchor_value, "anchorFeature")
    anchor = _cast("adsk.fusion.Feature",
        _one_token(
            target_design,
            _text(anchor_reference, "token"),
            "Feature",
        )
    )
    if (
        anchor.name != _text(anchor_reference, "name")
        or feature.timelineObject.index + 1 != anchor.timelineObject.index
    ):
        raise ValueError("Derive feature is not immediately before the pinned anchor")
    anchor_readback = {
        "token": anchor.entityToken,
        "name": anchor.name,
        "timelineIndex": anchor.timelineObject.index,
    }
else:
    if feature.timelineObject.index != expected_before:
        raise ValueError("End-inserted Derive feature is not at the old timeline end")

health = feature.healthState
health_value = _cast("int", health)
if health_value != adsk.fusion.FeatureHealthStates.HealthyFeatureHealthState:
    raise ValueError("Created Derive feature is not healthy")
result = {
    "schema": "model-derive.fixture.readback.v1",
    "status": "verified",
    "variant": variant,
    "source": {
        "name": source_document.name,
        "creationId": source_document.creationId,
        "fileId": source_document.dataFile.id,
        "version": source_document.dataFile.versionNumber,
        "isModified": source_document.isModified,
    },
    "target": {
        "name": target_document.name,
        "creationId": target_document.creationId,
        "fileId": target_document.dataFile.id,
        "version": target_document.dataFile.versionNumber,
        "isModified": target_document.isModified,
        "timelineCount": timeline.count,
        "markerPosition": timeline.markerPosition,
    },
    "feature": {
        "token": feature.entityToken,
        "name": feature.name,
        "healthState": "HealthyFeatureHealthState",
        "sourceDesignCreationId": source_document.creationId,
        "sourceEntityToken": (
            source_root.entityToken
            if include_favorite or include_component
            else source_body.entityToken
        ),
        "derivedBodyToken": derived_body.entityToken,
        "derivedBodyGeometry": derived_geometry,
        "derivedParameters": actual_parameters,
        "anchorFeature": anchor_readback,
    },
}
print(json.dumps(result, allow_nan=False))
