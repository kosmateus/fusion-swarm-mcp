import adsk.core as _replace_face_core


def _replace_face_resolve_token(
    design: "_cad_document_fusion.Design",
    token: str,
    expected_type: str,
) -> "_replace_face_core.Base":
    matches: list[_replace_face_core.Base] = []
    for entity in design.findEntityByToken(token):
        if entity.objectType.split("::")[-1] != expected_type:
            continue
        if not any(entity == match for match in matches):
            matches.append(entity)
    if len(matches) != 1:
        raise ValueError(
            "Entity token: expected one %s match, found %d"
            % (expected_type, len(matches))
        )
    entity = matches[0]
    if not entity.isValid:
        raise ValueError("Entity token resolved to an invalid entity")
    if getattr(entity, "assemblyContext", None) is not None:
        raise ValueError("model.replace-face does not accept assembly proxies")
    return entity


def _replace_face_reference(
    entity: "_cad_document_fusion.Feature | _cad_document_fusion.BRepBody",
    kind: str,
) -> dict[str, str]:
    token = entity.entityToken
    if not token:
        raise RuntimeError("Fusion did not provide an entity token for readback")
    return {"kind": kind, "token": token}


def _replace_face_health(
    feature: "_cad_document_fusion.Feature",
) -> dict[str, str]:
    states = _cad_document_fusion.FeatureHealthStates
    state = _cad_document_cast("int", feature.healthState)
    if state == states.HealthyFeatureHealthState:
        name = "healthy"
    elif state == states.WarningFeatureHealthState:
        name = "warning"
    elif state == states.ErrorFeatureHealthState:
        name = "error"
    elif state == states.SuppressedFeatureHealthState:
        name = "suppressed"
    else:
        name = "unknown"
    return {"state": name, "message": feature.errorOrWarningMessage}


def _replace_face_name_available(
    component: "_cad_document_fusion.Component",
    name: str,
) -> None:
    feature = _cad_document_cast(
        "_cad_document_fusion.Feature | None",
        component.features.itemByName(name),
    )
    if feature is not None:
        raise ValueError("Feature name already exists: " + name)


def _model_replace_face(
    doc: "_replace_face_core.Document",
    design: "_cad_document_fusion.Design",
    face_refs: list[dict[str, str]],
    replacement_ref: dict[str, str],
    name: str | None = None,
) -> dict[str, object]:
    if not doc.isValid or design.parentDocument != doc:
        raise RuntimeError("Pinned document changed before replace-face")
    if design.designType != _cad_document_fusion.DesignTypes.ParametricDesignType:
        raise ValueError("model.replace-face requires parametric design history")
    timeline = design.timeline
    if timeline.markerPosition != timeline.count:
        raise ValueError("model.replace-face requires the end of the timeline")
    if design.snapshots.hasPendingSnapshot:
        raise ValueError("model.replace-face rejects pending position snapshots")

    faces = [
        _cad_document_cast(
            "_cad_document_fusion.BRepFace",
            _replace_face_resolve_token(
                design, reference["token"], "BRepFace"
            ),
        )
        for reference in face_refs
    ]
    replacement = _cad_document_cast(
        "_cad_document_fusion.BRepBody",
        _replace_face_resolve_token(
            design, replacement_ref["token"], "BRepBody"
        ),
    )
    source_body = faces[0].body
    if not source_body.isValid or not source_body.isSolid:
        raise ValueError("All source faces must belong to a valid solid body")
    if getattr(source_body, "assemblyContext", None) is not None:
        raise ValueError("model.replace-face requires native source bodies")
    component = source_body.parentComponent
    seen_faces: list[_cad_document_fusion.BRepFace] = []
    for face in faces:
        if not face.isValid or face.body != source_body:
            raise ValueError("All source faces must belong to one body")
        if getattr(face, "assemblyContext", None) is not None:
            raise ValueError("model.replace-face requires native source faces")
        if any(face == previous for previous in seen_faces):
            raise ValueError("Source faces must resolve to distinct entities")
        seen_faces.append(face)

    if not replacement.isValid or replacement.isSolid:
        raise ValueError("Replacement must be a valid nonsolid surface body")
    if getattr(replacement, "assemblyContext", None) is not None:
        raise ValueError("model.replace-face requires a native replacement body")
    if replacement.parentComponent != component:
        raise ValueError("Source and replacement bodies must share one component")
    if replacement.faces.count == 0:
        raise ValueError("Replacement body must contain surface faces")
    replacement_visible = replacement.isVisible
    replacement_output_ref = _replace_face_reference(replacement, "body")

    if name is not None:
        _replace_face_name_available(component, name)

    if not doc.isValid or design.parentDocument != doc:
        raise RuntimeError("Pinned document changed before replace-face add")
    source_collection = _replace_face_core.ObjectCollection.create()
    for face in faces:
        if not source_collection.add(face):
            raise RuntimeError("Could not add a source face to the SDK collection")
    replacement_collection = _replace_face_core.ObjectCollection.create()
    if not replacement_collection.add(replacement):
        raise RuntimeError("Could not add the replacement body to the SDK collection")

    replace_faces = component.features.replaceFaceFeatures
    feature_input = _cad_document_cast(
        "_cad_document_fusion.ReplaceFaceFeatureInput | None",
        replace_faces.createInput(
            source_collection, False, replacement_collection
        ),
    )
    if feature_input is None:
        raise RuntimeError("ReplaceFaceFeatures.createInput returned no input")
    try:
        feature = _cad_document_cast(
            "_cad_document_fusion.ReplaceFaceFeature | None",
            replace_faces.add(feature_input),
        )
    except Exception as error:
        message = str(error)
        return {
            "featureRef": None,
            "affectedBodyRefs": [],
            "replacementRef": replacement_output_ref,
            "health": {"state": "unknown", "message": message},
            "status": "unknown",
            "failures": [{"stage": "add", "message": message}],
        }
    if feature is None:
        message = "ReplaceFaceFeatures.add returned no feature; mutation state is unknown"
        return {
            "featureRef": None,
            "affectedBodyRefs": [],
            "replacementRef": replacement_output_ref,
            "health": {"state": "unknown", "message": message},
            "status": "unknown",
            "failures": [{"stage": "add", "message": message}],
        }

    failures: list[dict[str, str]] = []
    feature_ref: dict[str, str] | None = None
    try:
        if not feature.isValid:
            raise RuntimeError("Replace-face add returned an invalid feature")
        feature_ref = _replace_face_reference(feature, "feature")
    except Exception as error:
        failures.append({"stage": "feature-readback", "message": str(error)})

    if name is not None:
        try:
            feature.name = name
            if feature.name != name:
                failures.append(
                    {
                        "stage": "name-readback",
                        "message": "Fusion did not retain the requested feature name",
                    }
                )
        except Exception as error:
            failures.append({"stage": "name-readback", "message": str(error)})

    affected_body_refs: list[dict[str, str]] = []
    try:
        affected_bodies = feature.bodies
        if affected_bodies.count != 1:
            failures.append(
                {
                    "stage": "body-readback",
                    "message": "Expected one affected body, got %d"
                    % affected_bodies.count,
                }
            )
        for index in range(affected_bodies.count):
            try:
                body = _cad_document_cast(
                    "_cad_document_fusion.BRepBody | None",
                    affected_bodies.item(index),
                )
                if body is None or not body.isValid:
                    raise RuntimeError("Feature returned an invalid affected body")
                affected_body_refs.append(_replace_face_reference(body, "body"))
                if body.parentComponent != component or not body.isSolid:
                    failures.append(
                        {
                            "stage": "body-readback",
                            "message": "Affected body is not a solid in the source component",
                        }
                    )
            except Exception as error:
                failures.append({"stage": "body-readback", "message": str(error)})
    except Exception as error:
        failures.append({"stage": "body-readback", "message": str(error)})

    try:
        health = _replace_face_health(feature)
        if health["state"] != "healthy":
            failures.append(
                {
                    "stage": "health-readback",
                    "message": health["message"] or health["state"],
                }
            )
    except Exception as error:
        health = {"state": "unknown", "message": str(error)}
        failures.append({"stage": "health-readback", "message": str(error)})

    try:
        if not replacement.isValid:
            raise RuntimeError("Replacement surface body is no longer valid")
        if replacement.parentComponent != component:
            raise RuntimeError("Replacement body ownership changed")
        if replacement.isSolid:
            raise RuntimeError("Replacement body became solid")
        if replacement.isVisible != replacement_visible:
            raise RuntimeError("Replace-face changed replacement body visibility")
    except Exception as error:
        failures.append({"stage": "replacement-readback", "message": str(error)})

    try:
        if not doc.isValid or design.parentDocument != doc:
            raise RuntimeError("Pinned document changed after replace-face add")
    except Exception as error:
        failures.append(
            {
                "stage": "document-readback",
                "message": str(error),
            }
        )

    result: dict[str, object] = {
        "featureRef": feature_ref,
        "affectedBodyRefs": affected_body_refs,
        "replacementRef": replacement_output_ref,
        "health": health,
        "status": "created" if not failures else "partial",
    }
    if failures:
        result["failures"] = failures
    return result
