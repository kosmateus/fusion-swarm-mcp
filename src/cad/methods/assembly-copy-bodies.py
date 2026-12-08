from typing import TYPE_CHECKING as _ASSEMBLY_COPY_TYPE_CHECKING


if _ASSEMBLY_COPY_TYPE_CHECKING:
    class _AssemblyCopyCollection(_CAD_PROTOCOL):
        @property
        def count(self) -> int: ...

        def item(self, index: int, /) -> object: ...

    class _AssemblyCopyDataFile(_CAD_PROTOCOL):
        @property
        def id(self) -> str: ...

        @property
        def versionNumber(self) -> int: ...

        @property
        def isComplete(self) -> bool: ...

        @property
        def isReadOnly(self) -> bool: ...

        @property
        def isValid(self) -> bool: ...

    class _AssemblyCopyDocument(_CAD_PROTOCOL):
        @property
        def name(self) -> str: ...

        @property
        def creationId(self) -> str: ...

        @property
        def isValid(self) -> bool: ...

        @property
        def isModified(self) -> bool: ...

        @property
        def dataFile(self) -> _AssemblyCopyDataFile | None: ...

        @property
        def allDocumentReferences(self) -> _AssemblyCopyCollection: ...

    class _AssemblyCopyTimeline(_CAD_PROTOCOL):
        @property
        def count(self) -> int: ...

        @property
        def markerPosition(self) -> int: ...

    class _AssemblyCopySnapshots(_CAD_PROTOCOL):
        @property
        def hasPendingSnapshot(self) -> bool: ...

    class _AssemblyCopyMatrix(_CAD_PROTOCOL):
        def asArray(self) -> list[int | float]: ...

        def setWithArray(self, values: list[int | float], /) -> bool: ...

    class _AssemblyCopyBody(_CAD_PROTOCOL):
        @property
        def entityToken(self) -> str: ...

        @property
        def name(self) -> str: ...

        @name.setter
        def name(self, value: str, /) -> None: ...

        @property
        def isValid(self) -> bool: ...

        @property
        def parentComponent(self) -> object: ...

        @property
        def assemblyContext(self) -> object | None: ...

    class _AssemblyCopyBodyCollection(_AssemblyCopyCollection, _CAD_PROTOCOL):
        def add(
            self,
            body: "_AssemblyCopyBody",
            baseFeature: "_AssemblyCopyBaseFeature",
            /,
        ) -> "_AssemblyCopyBody | None": ...

    class _AssemblyCopyOccurrenceComponent(_CAD_PROTOCOL):
        @property
        def isValid(self) -> bool: ...

        @property
        def entityToken(self) -> str: ...

        @property
        def name(self) -> str: ...

        @property
        def bRepBodies(self) -> _AssemblyCopyBodyCollection: ...

    class _AssemblyCopyOccurrence(_CAD_PROTOCOL):
        @property
        def entityToken(self) -> str: ...

        @property
        def name(self) -> str: ...

        @property
        def fullPathName(self) -> str: ...

        @property
        def isValid(self) -> bool: ...

        @property
        def component(self) -> _AssemblyCopyOccurrenceComponent: ...

        @property
        def transform2(self) -> _AssemblyCopyMatrix: ...

    class _AssemblyCopyBaseFeature(_CAD_PROTOCOL):
        @property
        def entityToken(self) -> str: ...

        @property
        def name(self) -> str: ...

        @property
        def isValid(self) -> bool: ...

        @property
        def bodies(self) -> "_AssemblyCopyBodyCollection": ...

        def startEdit(self) -> bool: ...

        def finishEdit(self) -> bool: ...

    class _AssemblyCopyBaseFeatures(_CAD_PROTOCOL):
        def add(self) -> _AssemblyCopyBaseFeature | None: ...

    class _AssemblyCopyFeatures(_CAD_PROTOCOL):
        @property
        def baseFeatures(self) -> _AssemblyCopyBaseFeatures: ...

    class _AssemblyCopyRootComponent(_CAD_PROTOCOL):
        @property
        def isValid(self) -> bool: ...

        @property
        def bRepBodies(self) -> _AssemblyCopyBodyCollection: ...

        @property
        def features(self) -> _AssemblyCopyFeatures: ...

    class _AssemblyCopyOccurrenceRootComponent(
        _AssemblyCopyRootComponent, _CAD_PROTOCOL
    ):
        @property
        def allOccurrences(self) -> _AssemblyCopyCollection: ...

    class _AssemblyCopyDesign(_CAD_PROTOCOL):
        @property
        def parentDocument(self) -> _AssemblyCopyDocument: ...

        @property
        def designType(self) -> object: ...

        @property
        def isConfiguredDesign(self) -> bool: ...

        @property
        def isConfiguration(self) -> bool: ...

        @property
        def activeEditObject(self) -> _AssemblyCopyRootComponent | None: ...

        @property
        def rootComponent(self) -> _AssemblyCopyRootComponent: ...

        @property
        def timeline(self) -> _AssemblyCopyTimeline: ...

        @property
        def snapshots(self) -> _AssemblyCopySnapshots: ...

    class _AssemblyCopyTemporaryBRepManager(_CAD_PROTOCOL):
        def copy(self, body: _AssemblyCopyBody, /) -> _AssemblyCopyBody | None: ...

    class _AssemblyCopyTemporaryBRepTransformManager(
        _AssemblyCopyTemporaryBRepManager, _CAD_PROTOCOL
    ):
        def transform(
            self,
            body: _AssemblyCopyBody,
            transform: _AssemblyCopyMatrix,
            /,
        ) -> bool: ...


def _assembly_copy_bodies_source_guard(
    source_doc: "_AssemblyCopyDocument",
    source_design: "_AssemblyCopyDesign",
    target_doc: "_AssemblyCopyDocument",
    source_pin: "dict[str, object]",
) -> dict[str, object]:
    creation_id = source_pin.get("creationId")
    file_id = source_pin.get("fileId")
    version = source_pin.get("version")
    if (
        source_doc.isValid is not True
        or source_doc.name != source_pin.get("name")
        or source_doc.creationId != creation_id
        or type(creation_id) is not str
        or type(file_id) is not str
        or type(version) is not int
        or source_doc == target_doc
        or source_doc.creationId == target_doc.creationId
        or source_design.parentDocument != source_doc
    ):
        raise ValueError("Source/target document identity or ownership changed")
    data_file = source_doc.dataFile
    if (
        data_file is None
        or data_file.isValid is not True
        or data_file.id != file_id
        or data_file.versionNumber != version
        or data_file.isComplete is not True
        or source_doc.isModified is not False
    ):
        raise ValueError("Source document is stale, modified, or not the exact saved version")
    return {
        "creationId": creation_id,
        "fileId": data_file.id,
        "version": data_file.versionNumber,
    }


def _assembly_copy_bodies_target_guard(
    target_doc: "_AssemblyCopyDocument",
    target_design: "_AssemblyCopyDesign",
    target_root: "_AssemblyCopyRootComponent",
    target_pin: "dict[str, object]",
    source_snapshot: "dict[str, object]",
) -> dict[str, object]:
    if (
        target_doc.isValid is not True
        or target_doc.name != target_pin.get("name")
        or target_doc.creationId != target_pin.get("creationId")
        or target_design.parentDocument != target_doc
        or target_root.isValid is not True
        or target_root != target_design.rootComponent
        or target_design.designType != adsk.fusion.DesignTypes.ParametricDesignType
        or target_design.isConfiguredDesign is not False
        or target_design.isConfiguration is not False
        or target_design.activeEditObject != target_root
        or target_design.timeline.markerPosition != target_design.timeline.count
        or target_design.snapshots.hasPendingSnapshot is not False
        or target_doc.allDocumentReferences.count != 0
    ):
        raise ValueError(
            "Target must be the exact owned root scratch design at history end with no pending positions or foreign edit"
        )
    data_file = target_doc.dataFile
    target_file_id = target_pin.get("fileId")
    target_version = target_pin.get("version")
    if data_file is not None:
        if (
            data_file.isValid is not True
            or data_file.isComplete is not True
            or data_file.isReadOnly is not False
            or (target_file_id is not None and data_file.id != target_file_id)
            or (
                target_version is not None
                and data_file.versionNumber != target_version
            )
        ):
            raise ValueError("Target DataFile is not the exact writable file pin")
    if target_file_id is not None and data_file is None:
        raise ValueError("Pinned target DataFile is unavailable")
    if target_version is not None and data_file is None:
        raise ValueError("Target DataFile version changed")
    if (
        target_file_id is not None
        and target_file_id == source_snapshot["fileId"]
    ):
        raise ValueError("Source and target must be different DataFiles")
    if target_doc.creationId == source_snapshot["creationId"]:
        raise ValueError("Source and target must be different editor documents")
    return {
        "creationId": target_doc.creationId,
        "fileId": getattr(data_file, "id", None),
        "version": getattr(data_file, "versionNumber", None),
        "timelineCount": target_design.timeline.count,
        "markerPosition": target_design.timeline.markerPosition,
        "modified": target_doc.isModified,
    }


def _assembly_copy_bodies_target_after(
    target_doc: "_AssemblyCopyDocument",
    target_design: "_AssemblyCopyDesign",
    target_root: "_AssemblyCopyRootComponent",
    target_pin: "dict[str, object]",
    initial_snapshot: "dict[str, object]",
    feature: "_AssemblyCopyBaseFeature",
) -> None:
    data_file = target_doc.dataFile
    if (
        target_doc.isValid is not True
        or target_doc.name != target_pin.get("name")
        or target_doc.creationId != initial_snapshot["creationId"]
        or target_design.parentDocument != target_doc
        or target_design.rootComponent != target_root
        or target_design.activeEditObject != target_root
        or target_design.snapshots.hasPendingSnapshot is not False
        or target_design.timeline.markerPosition != target_design.timeline.count
        or target_design.timeline.count
        != _cad_document_cast("int", initial_snapshot["timelineCount"]) + 1
        or feature.isValid is not True
    ):
        raise RuntimeError("Target identity, history, or base-feature state changed")
    if (
        (data_file is None and initial_snapshot["fileId"] is not None)
        or (
            data_file is not None
            and (
                data_file.isValid is not True
                or getattr(data_file, "id", None) != initial_snapshot["fileId"]
                or getattr(data_file, "versionNumber", None)
                != initial_snapshot["version"]
                or data_file.isReadOnly is not False
            )
        )
    ):
        raise RuntimeError("Target file revision changed during body copy")


def _assembly_copy_bodies_root_bodies(
    root: "_AssemblyCopyRootComponent",
    reference: object,
    selection_index: int,
) -> list[dict[str, object]]:
    if not isinstance(reference, dict):
        raise ValueError("rootBody must be an object")
    reference = _cad_document_cast("dict[str, object]", reference)
    if set(reference) - {"token", "kind", "name", "component"}:
        raise ValueError("rootBody contains unsupported reference fields")
    token = reference.get("token")
    if not isinstance(token, str) or not token or reference.get("kind") != "body":
        raise ValueError("rootBody requires an exact native body token")
    component_reference = reference.get("component")
    if component_reference is not None:
        if not isinstance(component_reference, dict):
            raise ValueError("rootBody must belong to the source root component")
        component_reference = _cad_document_cast(
            "dict[str, object]", component_reference
        )
        if (
            set(component_reference) != {"kind", "name"}
            or component_reference.get("kind") != "component"
            or component_reference.get("name") != "root"
        ):
            raise ValueError("rootBody must belong to the source root component")
    bodies = root.bRepBodies
    matches: list[_AssemblyCopyBody] = []
    for index in range(bodies.count):
        body = _cad_document_cast("_AssemblyCopyBody", bodies.item(index))
        if body.entityToken == token:
            matches.append(body)
    if len(matches) != 1:
        raise ValueError("rootBody token must resolve to one native root body")
    body = matches[0]
    if (
        body.isValid is not True
        or body.parentComponent != root
        or body.assemblyContext is not None
        or ("name" in reference and body.name != reference["name"])
    ):
        raise ValueError("rootBody identity or ownership changed")
    return [
        {
            "body": body,
            "sourceInstancePath": "",
            "sourceBodyToken": body.entityToken,
            "sourceBodyName": body.name,
            "selectionIndex": selection_index,
            "bodyIndex": 0,
        }
    ]


def _assembly_copy_bodies_resolve_occurrence(
    root: "_AssemblyCopyOccurrenceRootComponent", reference: object
) -> "_AssemblyCopyOccurrence":
    if not isinstance(reference, dict):
        raise ValueError("occurrence must be an object")
    reference = _cad_document_cast("dict[str, object]", reference)
    if set(reference) - {"token", "kind", "name", "path", "component"}:
        raise ValueError("occurrence contains unsupported reference fields")
    token = reference.get("token")
    path = reference.get("path")
    if (
        not isinstance(token, str)
        or not token
        or reference.get("kind") != "occurrence"
        or not isinstance(path, str)
        or not path
    ):
        raise ValueError("occurrence requires an exact token and root-context path")
    occurrences = root.allOccurrences
    matches: list[_AssemblyCopyOccurrence] = []
    for index in range(occurrences.count):
        occurrence = _cad_document_cast(
            "_AssemblyCopyOccurrence", occurrences.item(index)
        )
        if occurrence.fullPathName == path and occurrence.entityToken == token:
            matches.append(occurrence)
    if len(matches) != 1:
        raise ValueError("Occurrence token/path must resolve to one root-context occurrence")
    occurrence = matches[0]
    if (
        occurrence.isValid is not True
        or ("name" in reference and occurrence.name != reference["name"])
    ):
        raise ValueError("Occurrence identity changed")
    component_reference = reference.get("component")
    if component_reference is not None:
        if not isinstance(component_reference, dict):
            raise ValueError("Occurrence component identity changed")
        component_reference = _cad_document_cast(
            "dict[str, object]", component_reference
        )
        component = occurrence.component
        if (
            component_reference.get("kind") != "component"
            or (
                "token" in component_reference
                and component.entityToken != component_reference["token"]
            )
            or (
                "name" in component_reference
                and component.name != component_reference["name"]
            )
        ):
            raise ValueError("Occurrence component identity changed")
    return occurrence


def _assembly_copy_bodies_occurrence_matrix(
    root: "_AssemblyCopyOccurrenceRootComponent",
    occurrence: "_AssemblyCopyOccurrence",
) -> list[int | float]:
    parts = occurrence.fullPathName.split("+")
    if not parts or any(not part for part in parts):
        raise ValueError("Occurrence has an invalid full root-context path")
    all_occurrences = root.allOccurrences
    result: list[int | float] = [
        1, 0, 0, 0,
        0, 1, 0, 0,
        0, 0, 1, 0,
        0, 0, 0, 1,
    ]
    for depth in range(1, len(parts) + 1):
        path = "+".join(parts[:depth])
        matches: list[_AssemblyCopyOccurrence] = []
        for index in range(all_occurrences.count):
            candidate = _cad_document_cast(
                "_AssemblyCopyOccurrence", all_occurrences.item(index)
            )
            if candidate.fullPathName == path:
                matches.append(candidate)
        if len(matches) != 1:
            raise ValueError("Occurrence transform chain is ambiguous at " + path)
        proxy = matches[0]
        root_transform = _entity_matrix(proxy.transform2.asArray())
        local_transform = _entity_matrix(
            _entity_multiply(_entity_inverse(result), root_transform)
        )
        result = _entity_matrix(
            _entity_multiply(result, local_transform)
        )
    return result


def _assembly_copy_bodies_occurrence_bodies(
    root: "_AssemblyCopyOccurrenceRootComponent",
    reference: object,
    selection_index: int,
) -> list[dict[str, object]]:
    occurrence = _assembly_copy_bodies_resolve_occurrence(root, reference)
    return _assembly_copy_bodies_occurrence_bodies_for(
        root, occurrence, selection_index
    )


def _assembly_copy_bodies_occurrence_bodies_for(
    root: "_AssemblyCopyOccurrenceRootComponent",
    occurrence: "_AssemblyCopyOccurrence",
    selection_index: int,
) -> list[dict[str, object]]:
    component = occurrence.component
    if component.isValid is not True:
        raise ValueError("Occurrence component is invalid")
    matrix = _assembly_copy_bodies_occurrence_matrix(root, occurrence)
    bodies = component.bRepBodies
    plans: list[dict[str, object]] = []
    for body_index in range(bodies.count):
        body = _cad_document_cast("_AssemblyCopyBody", bodies.item(body_index))
        if (
            body.isValid is not True
            or body.parentComponent != component
            or body.assemblyContext is not None
        ):
            raise ValueError("Occurrence body is not a native body of its component")
        plans.append(
            {
                "body": body,
                "sourceInstancePath": occurrence.fullPathName,
                "sourceBodyToken": body.entityToken,
                "sourceBodyName": body.name,
                "selectionIndex": selection_index,
                "bodyIndex": body_index,
                "transform": matrix,
            }
        )
    return plans


def _assembly_copy_bodies_occurrence_recursive(
    root: "_AssemblyCopyOccurrenceRootComponent",
    reference: object,
    selection_index: int,
) -> list[dict[str, object]]:
    selected = _assembly_copy_bodies_resolve_occurrence(root, reference)
    prefix = selected.fullPathName
    occurrences = root.allOccurrences
    plans: list[dict[str, object]] = []
    found_selected = False
    for index in range(occurrences.count):
        occurrence = _cad_document_cast(
            "_AssemblyCopyOccurrence", occurrences.item(index)
        )
        path = occurrence.fullPathName
        if path != prefix and not path.startswith(prefix + "+"):
            continue
        if path == prefix:
            if occurrence.entityToken != selected.entityToken:
                raise ValueError("Occurrence identity changed during recursive selection")
            found_selected = True
        plans.extend(
            _assembly_copy_bodies_occurrence_bodies_for(
                root, occurrence, selection_index
            )
        )
    if not found_selected:
        raise ValueError("Selected occurrence disappeared during recursive traversal")
    return plans


def _assembly_copy_bodies_preflight(
    plans: list[dict[str, object]], max_bodies: int
) -> None:
    if type(max_bodies) is not int or not 1 <= max_bodies <= 10000:
        raise ValueError("maxBodies must be an integer from 1 through 10000")
    if not plans:
        raise ValueError("Selection resolved to no BRep bodies")
    seen: set[tuple[str, str]] = set()
    for plan in plans:
        path = plan.get("sourceInstancePath")
        token = plan.get("sourceBodyToken")
        body = _cad_document_cast("_AssemblyCopyBody", plan.get("body"))
        if (
            not isinstance(path, str)
            or not isinstance(token, str)
            or not token
            or body.isValid is not True
            or body.entityToken != token
        ):
            raise RuntimeError("Source body identity changed during preflight")
        key = (path, token)
        if key in seen:
            raise ValueError("Selection contains overlapping source body instances")
        seen.add(key)
    if len(plans) > max_bodies:
        raise ValueError("Selection exceeds maxBodies before any target write")


def _assembly_copy_bodies_copy_body(
    manager: "_AssemblyCopyTemporaryBRepManager",
    body: "_AssemblyCopyBody",
) -> "_AssemblyCopyBody":
    copied = manager.copy(body)
    if copied is None or copied.isValid is not True:
        raise RuntimeError("TemporaryBRepManager.copy failed")
    return copied


def _assembly_copy_bodies_copy_transformed_body(
    manager: "_AssemblyCopyTemporaryBRepTransformManager",
    body: "_AssemblyCopyBody",
    values: list[int | float],
) -> "_AssemblyCopyBody":
    copied = manager.copy(body)
    if copied is None or copied.isValid is not True:
        raise RuntimeError("TemporaryBRepManager.copy failed")
    matrix = adsk.core.Matrix3D.create()
    matrix = _cad_document_cast("_AssemblyCopyMatrix", matrix)
    if matrix.setWithArray(values) is not True:
        raise RuntimeError("Fusion rejected the composed occurrence transform")
    if manager.transform(copied, matrix) is not True:
        raise RuntimeError("TemporaryBRepManager.transform failed")
    return copied


def _assembly_copy_bodies_copy_root_plans(
    manager: "_AssemblyCopyTemporaryBRepManager",
    plans: list[dict[str, object]],
) -> "list[tuple[dict[str, object], _AssemblyCopyBody]]":
    return [
        (
            plan,
            _assembly_copy_bodies_copy_body(
                manager,
                _cad_document_cast("_AssemblyCopyBody", plan["body"]),
            ),
        )
        for plan in plans
    ]


def _assembly_copy_bodies_copy_occurrence_plans(
    manager: "_AssemblyCopyTemporaryBRepTransformManager",
    plans: list[dict[str, object]],
) -> "list[tuple[dict[str, object], _AssemblyCopyBody]]":
    copies: list[tuple[dict[str, object], _AssemblyCopyBody]] = []
    for plan in plans:
        transform = plan.get("transform")
        if not isinstance(transform, list):
            raise RuntimeError("Occurrence body plan has no composed root transform")
        copies.append(
            (
                plan,
                _assembly_copy_bodies_copy_transformed_body(
                    manager,
                    _cad_document_cast("_AssemblyCopyBody", plan["body"]),
                    _cad_document_cast("list[int | float]", transform),
                ),
            )
        )
    return copies


def _assembly_copy_bodies_persist(
    source_doc: "_AssemblyCopyDocument",
    source_design: "_AssemblyCopyDesign",
    source_pin: "dict[str, object]",
    target_doc: "_AssemblyCopyDocument",
    target_design: "_AssemblyCopyDesign",
    target_root: "_AssemblyCopyRootComponent",
    target_pin: "dict[str, object]",
    target_snapshot: "dict[str, object]",
    copies: "list[tuple[dict[str, object], _AssemblyCopyBody]]",
    name_prefix: str,
) -> dict[str, object]:
    base_features = target_root.features.baseFeatures
    feature = base_features.add()
    if feature is None or feature.isValid is not True:
        raise RuntimeError("Fusion could not create a target BaseFeature")

    primary_error: Exception | None = None
    finish_error: Exception | None = None
    readback_error: Exception | None = None
    source_verification_error: Exception | None = None
    stage = "startEdit"
    edit_attempted = False
    attempted_plans: list[dict[str, object]] = []
    try:
        edit_attempted = True
        if feature.startEdit() is not True:
            raise RuntimeError("BaseFeature.startEdit failed")
        for plan, transient in copies:
            stage = "addBody"
            attempted_plans.append(plan)
            persisted = target_root.bRepBodies.add(transient, feature)
            if persisted is None or persisted.isValid is not True:
                raise RuntimeError("Target BRepBodies.add failed")
            stage = "nameBody"
            persisted.name = name_prefix + _cad_document_cast(
                "str", plan["sourceBodyName"]
            )
    except Exception as error:
        primary_error = error
    finally:
        if edit_attempted:
            try:
                if feature.finishEdit() is not True:
                    raise RuntimeError("BaseFeature.finishEdit failed")
            except Exception as error:
                finish_error = error

    created: list[dict[str, object]] = []
    if edit_attempted:
        try:
            result_bodies = feature.bodies
            if result_bodies.count != len(attempted_plans):
                readback_error = RuntimeError(
                    "BaseFeature result-body count does not match inserted bodies"
                )
            for index in range(min(result_bodies.count, len(attempted_plans))):
                plan = attempted_plans[index]
                body = _cad_document_cast(
                    "_AssemblyCopyBody", result_bodies.item(index)
                )
                if (
                    body.isValid is not True
                    or body.parentComponent != target_root
                    or body.assemblyContext is not None
                ):
                    raise RuntimeError("BaseFeature result body failed exact-target readback")
                created.append(
                    {
                        "sourceInstancePath": plan["sourceInstancePath"],
                        "sourceBodyToken": plan["sourceBodyToken"],
                        "sourceFileId": source_pin["fileId"],
                        "sourceVersion": source_pin["version"],
                        "targetBodyRef": {
                            "token": body.entityToken,
                            "kind": "body",
                            "name": body.name,
                            "component": {"kind": "component", "name": "root"},
                        },
                    }
                )
        except Exception as error:
            if readback_error is None:
                readback_error = error

    source_unchanged = True
    try:
        current_source = _assembly_copy_bodies_source_guard(
            source_doc, source_design, target_doc, source_pin
        )
        if current_source != {
            "creationId": source_pin["creationId"],
            "fileId": source_pin["fileId"],
            "version": source_pin["version"],
        }:
            raise RuntimeError("Source revision changed during target insertion")
    except Exception as error:
        source_unchanged = False
        if primary_error is None:
            primary_error = error
            stage = "sourceVerification"
        else:
            source_verification_error = error

    try:
        _assembly_copy_bodies_target_after(
            target_doc, target_design, target_root, target_pin, target_snapshot, feature
        )
    except Exception as error:
        if readback_error is None:
            readback_error = error

    base_feature_ref: dict[str, object] | None = None
    try:
        feature_token = feature.entityToken
        if not feature_token:
            raise RuntimeError(
                "BaseFeature did not expose an exact native entity token"
            )
        base_feature_ref = {
            "token": feature_token,
            "kind": "feature",
            "name": feature.name,
        }
    except Exception as error:
        if readback_error is None:
            readback_error = error
    result: dict[str, object] = {
        "sourcePin": source_pin,
        "targetPin": target_pin,
        "baseFeatureRef": base_feature_ref,
        "created": created,
        "bodyCount": len(created),
        "atomic": False,
        "sourceUnchanged": source_unchanged,
        "frame": {
            "from": {"documentCreationId": source_pin["creationId"], "component": "root"},
            "to": {"documentCreationId": target_pin["creationId"], "component": "root"},
            "matrix": [
                1, 0, 0, 0,
                0, 1, 0, 0,
                0, 0, 1, 0,
                0, 0, 0, 1,
            ],
            "matrixLayout": "row-major",
            "vectorConvention": "column",
            "lengthUnits": "cm",
        },
    }
    if (
        primary_error is not None
        or finish_error is not None
        or readback_error is not None
    ):
        result["partialFailure"] = {
            "stage": stage
            if primary_error is not None
            else "finishEdit"
            if finish_error is not None
            else "readback",
            **(
                {"error": str(primary_error)}
                if primary_error is not None
                else {}
            ),
            **(
                {"finishEditError": str(finish_error)}
                if finish_error is not None
                else {}
            ),
            **(
                {"readbackError": str(readback_error)}
                if readback_error is not None
                else {}
            ),
            **(
                {"sourceVerificationError": str(source_verification_error)}
                if source_verification_error is not None
                else {}
            ),
        }
    return result
