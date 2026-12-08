import math


def _model_derive_resolve_token(
    design: "_cad_document_fusion.Design", token: str, expected_type: str
) -> "adsk.core.Base":
    matches: list[adsk.core.Base] = design.findEntityByToken(token)
    matches = [
        entity
        for entity in matches
        if entity.objectType.split("::")[-1] == expected_type
    ]
    unique: list[adsk.core.Base] = []
    for entity in matches:
        if not any(entity == existing for existing in unique):
            unique.append(entity)
    if len(unique) != 1:
        raise ValueError(
            "Source token: expected one %s, found %d" % (expected_type, len(unique))
        )
    entity = unique[0]
    if entity.isValid is not True:
        raise ValueError("Source entity is invalid")
    return entity


def _model_derive_resolve_feature(
    design: "_cad_document_fusion.Design", token: str
) -> "_cad_document_fusion.Feature":
    matches: list[adsk.core.Base] = design.findEntityByToken(token)
    matches = [
        entity
        for entity in matches
        if entity.objectType.split("::")[-1].endswith("Feature")
    ]
    unique: list[adsk.core.Base] = []
    for entity in matches:
        if not any(entity == existing for existing in unique):
            unique.append(entity)
    if len(unique) != 1:
        raise ValueError(
            "Insertion token: expected one native feature, found %d" % len(unique)
        )
    feature = _cad_document_cast(
        "_cad_document_fusion.Feature", unique[0]
    )
    if feature.isValid is not True or feature.assemblyContext:
        raise ValueError("Insertion feature is invalid or an assembly-context proxy")
    return feature


def _model_derive_require_identity(
    document: "adsk.core.Document",
    design: "_cad_document_fusion.Design",
    pin: "dict[str, object]",
) -> None:
    if (
        document.isValid is not True
        or document.name != pin["name"]
        or document.creationId != pin["creationId"]
    ):
        raise ValueError("Pinned document identity changed")
    data_file = document.dataFile
    if (
        data_file.id != pin["fileId"]
        or data_file.versionNumber != pin["version"]
        or data_file.isComplete is not True
    ):
        raise ValueError("Pinned document file or version changed")
    if design.parentDocument != document:
        raise ValueError("Fusion Design no longer belongs to the pinned document")


def _model_derive_require_saved_document(
    document: "adsk.core.Document",
    design: "_cad_document_fusion.Design",
    pin: "dict[str, object]",
) -> None:
    _model_derive_require_identity(document, design, pin)
    if document.isSaved is not True or document.isModified is not False:
        raise ValueError("model.derive requires clean, saved source and target documents")


def _model_derive_entity_reference(
    entity: "adsk.core.Base",
    expected_kind: str,
    expected_object_type: str,
) -> "dict[str, object]":
    if entity.objectType.split("::")[-1] != expected_object_type:
        raise ValueError("Derived entity has an unexpected native type")
    if entity.isValid is not True:
        raise ValueError("Derived entity is invalid")
    token = _cad_document_cast(
        "str | None", getattr(entity, "entityToken", None)
    )
    if not token:
        raise ValueError("Derived entity has no native entity token")
    name = _cad_document_cast("str | None", getattr(entity, "name", None))
    result: dict[str, object] = {"token": token, "kind": expected_kind}
    if name is not None:
        result["name"] = name
    return result


def _model_derive_parameter_record(
    parameter: "_cad_document_fusion.DerivedParameter",
    units_manager: "adsk.core.UnitsManager",
) -> "dict[str, object]":
    unit = parameter.unit
    value_type = _cad_document_cast("int", parameter.valueType)
    if (
        value_type
        == _cad_document_fusion.ParameterValueTypes.NumericParameterValueType
    ):
        value = parameter.value
        if unit:
            value = units_manager.convert(value, "internalUnits", unit)
            if value == -1:
                raise ValueError("Could not convert a derived parameter value to its unit")
        if not math.isfinite(value):
            raise ValueError("Derived parameter value is not finite")
    elif value_type == _cad_document_fusion.ParameterValueTypes.TextParameterValueType:
        value = parameter.textValue
    else:
        raise ValueError("Derived parameter has an unsupported value type")
    return {
        "ref": {
            "token": parameter.entityToken,
            "kind": "parameter",
        },
        "name": parameter.name,
        "expression": parameter.expression,
        "unit": unit,
        "value": value,
    }


def _model_derive_parameters(
    design: "_cad_document_fusion.Design",
    feature: "_cad_document_fusion.DeriveFeature",
) -> "list[dict[str, object]]":
    return [
        _model_derive_parameter_record(parameter, design.unitsManager)
        for parameter in design.derivedParameters
        if parameter.deriveFeature == feature
    ]


def _model_derive_health(
    feature: "_cad_document_fusion.DeriveFeature",
) -> "dict[str, str]":
    state = feature.healthState
    names = (
        "HealthyFeatureHealthState",
        "WarningFeatureHealthState",
        "ErrorFeatureHealthState",
        "SuppressedFeatureHealthState",
    )
    state_name = next(
        (
            name
            for name in names
            if getattr(_cad_document_fusion.FeatureHealthStates, name) == state
        ),
        "unknown",
    )
    return {
        "state": state_name,
        "message": feature.errorOrWarningMessage,
    }


def _model_derive_prepare(
    target_design: "_cad_document_fusion.Design",
    source_design: "_cad_document_fusion.Design",
    source_entities: "list[adsk.core.Base]",
) -> "_cad_document_fusion.DeriveFeatureInput":
    unique: list[adsk.core.Base] = []
    for entity in source_entities:
        if entity.isValid is not True:
            raise ValueError("model.derive requires valid native source entities")
        if any(entity == existing for existing in unique):
            raise ValueError("sourceEntities resolve to duplicate native entities")
        unique.append(entity)

    derive_features = target_design.rootComponent.features.deriveFeatures
    derive_input = _cad_document_cast(
        "_cad_document_fusion.DeriveFeatureInput | None",
        derive_features.createInput(source_design),
    )
    if derive_input is None or derive_input.isValid is not True:
        raise RuntimeError("DeriveFeatures.createInput failed")
    if derive_input.sourceDesign != source_design:
        raise RuntimeError("DeriveFeatureInput sourceDesign readback mismatch")
    derive_input.sourceEntities = source_entities
    if (
        len(derive_input.sourceEntities) != len(source_entities)
        or any(
            selected != requested
            for selected, requested in zip(
                derive_input.sourceEntities, source_entities
            )
        )
    ):
        raise RuntimeError("DeriveFeatureInput sourceEntities readback mismatch")
    return derive_input


def _model_derive_add(
    derive_features: "_cad_document_fusion.DeriveFeatures",
    derive_input: "_cad_document_fusion.DeriveFeatureInput",
) -> "tuple[_cad_document_fusion.DeriveFeature | None, list[dict[str, str]]]":
    previous = [
        derive_features.item(index)
        for index in range(derive_features.count)
    ]
    failures: list[dict[str, str]] = []
    feature: _cad_document_fusion.DeriveFeature | None = None
    add_error: str | None = None
    try:
        feature = _cad_document_cast(
            "_cad_document_fusion.DeriveFeature | None",
            derive_features.add(derive_input),
        )
    except Exception as error:
        add_error = str(error)
    if feature is None or add_error is not None:
        try:
            current = [
                derive_features.item(index)
                for index in range(derive_features.count)
            ]
        except Exception as error:
            failures.append(
                {
                    "stage": "add",
                    "error": (
                        add_error + "; " if add_error is not None else ""
                    )
                    + "could not observe features after add: "
                    + str(error),
                }
            )
            return feature, failures
        created = [
            candidate
            for candidate in current
            if not any(candidate == existing for existing in previous)
        ]
        if feature is None and len(created) == 1:
            feature = created[0]
        if feature is None or add_error is not None:
            if add_error is not None:
                failure = add_error
                if feature is not None:
                    failure += "; retained the uniquely observed feature"
            elif feature is not None:
                failure = "add returned no feature; retained the newly observed feature"
            else:
                failure = "add returned no feature and no unique new feature was observable"
            failures.append({"stage": "add", "error": failure})
            return feature, failures
    if any(feature == existing for existing in previous):
        failures.append(
            {
                "stage": "add",
                "error": "add returned an existing feature; no new feature is claimed",
            }
        )
        return None, failures
    return feature, failures


def _model_derive_record_failure(
    result: "dict[str, object]", stage: str, error: "object"
) -> None:
    result["status"] = "unknown" if result.get("status") == "unknown" else "partial"
    failure = {"stage": stage, "error": str(error)}
    existing = result.get("partialFailure")
    if not isinstance(existing, dict):
        result["partialFailure"] = failure
        return
    existing = _cad_document_cast("dict[str, object]", existing)
    additional = existing.get("additionalErrors")
    if not isinstance(additional, list):
        additional = []
        existing["additionalErrors"] = additional
    _cad_document_cast("list[object]", additional).append(failure)


def _model_derive_readback_failure(
    feature: "_cad_document_fusion.DeriveFeature | None",
    source_pin: "dict[str, object]",
    stage: str,
    error: "object",
) -> "dict[str, object]":
    feature_reference = None
    if feature is not None:
        try:
            token = feature.entityToken
            if token:
                feature_reference = {
                    "token": token,
                    "kind": "feature",
                    "name": feature.name,
                }
        except Exception as reference_error:
            error = "%s; feature reference readback failed: %s" % (
                error,
                reference_error,
            )
    return {
        "featureRef": feature_reference,
        "source": {
            "fileId": source_pin["fileId"],
            "version": source_pin["version"],
        },
        "insertedEntityRefs": [],
        "derivedParameters": [],
        "health": {"state": "unknown", "message": ""},
        "markerRestored": True,
        "status": "unknown" if feature is None else "partial",
        "partialFailure": {"stage": stage, "error": str(error)},
    }


def _model_derive_readback(
    target_document: "adsk.core.Document",
    target_design: "_cad_document_fusion.Design",
    target_pin: "dict[str, object]",
    source_document: "adsk.core.Document",
    source_design: "_cad_document_fusion.Design",
    source_pin: "dict[str, object]",
    source_entities: "list[adsk.core.Base]",
    source_kinds: "list[str]",
    source_object_types: "list[str]",
    feature: "_cad_document_fusion.DeriveFeature | None",
    add_failures: "list[dict[str, str]]",
    reference_serializer: "Callable[[adsk.core.Base, str, str], dict[str, object]]",
) -> "dict[str, object]":
    inserted_entity_refs: list[dict[str, object]] = []
    health: dict[str, str] = {"state": "unknown", "message": ""}
    result: dict[str, object] = {
        "featureRef": None,
        "source": {
            "fileId": source_pin["fileId"],
            "version": source_pin["version"],
        },
        "insertedEntityRefs": inserted_entity_refs,
        "derivedParameters": [],
        "health": health,
        "markerRestored": True,
        "status": "unknown" if feature is None else "partial",
    }
    if feature is None:
        result["partialFailure"] = {
            "stage": "add",
            "error": (
                add_failures[0]["error"]
                if add_failures
                else "Add result is unknown"
            ),
        }
        return result

    failures = list(add_failures)
    try:
        token = feature.entityToken
        if not token:
            raise ValueError("Created Derive feature has no entity token")
        feature_name = feature.name
        result["featureRef"] = {
            "token": token,
            "kind": "feature",
            "name": feature_name,
        }
    except Exception as error:
        failures.append({"stage": "featureRef", "error": str(error)})

    try:
        _model_derive_require_identity(target_document, target_design, target_pin)
        _model_derive_require_identity(source_document, source_design, source_pin)
        if source_document.isModified is not False:
            raise ValueError("Source document changed during model.derive")
        if feature.sourceDesign != source_design:
            raise ValueError("Created Derive feature sourceDesign readback mismatch")
        selected_sources = feature.sourceEntities
        if len(selected_sources) != len(source_entities) or any(
            selected != requested
            for selected, requested in zip(selected_sources, source_entities)
        ):
            raise ValueError("Created Derive feature sourceEntities readback mismatch")
    except Exception as error:
        failures.append({"stage": "identityReadback", "error": str(error)})

    for index, source_entity in enumerate(source_entities):
        try:
            derived_entity = _cad_document_cast(
                "adsk.core.Base | None",
                feature.getDerivedEntity(source_entity),
            )
            if derived_entity is None:
                raise ValueError("getDerivedEntity returned no entity")
            inserted_entity_refs.append(
                reference_serializer(
                    derived_entity,
                    source_kinds[index],
                    source_object_types[index],
                )
            )
        except Exception as error:
            failures.append(
                {
                    "stage": "entityReadback",
                    "error": "sourceEntities[%d]: %s" % (index, error),
                }
            )

    try:
        health = _model_derive_health(feature)
        result["health"] = health
        if health["state"] != "HealthyFeatureHealthState":
            failures.append(
                {
                    "stage": "healthReadback",
                    "error": health["message"] or "Created Derive feature is not healthy",
                }
            )
    except Exception as error:
        failures.append({"stage": "healthReadback", "error": str(error)})

    if failures:
        result["status"] = "partial"
        result["partialFailure"] = {
            "stage": failures[0]["stage"],
            "error": failures[0]["error"],
            "additionalErrors": failures[1:],
        }
    else:
        result["status"] = "created"
    return result
