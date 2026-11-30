"""Audited in-place clearing for a pinned, saved cloud Design."""

import json as _document_clear_json
import adsk.core as _document_clear_core
from collections.abc import Iterable as _DOCUMENT_CLEAR_ITERABLE


class _DocumentClearCollection(_CAD_PROTOCOL):
    @property
    def count(self) -> int: ...

    def item(self, index: int, /) -> "_DocumentClearObject | None": ...


class _DocumentClearObject(_DocumentClearCollection):
    @property
    def objectType(self) -> str: ...

    @property
    def isValid(self) -> bool: ...

    @property
    def name(self) -> str: ...

    @property
    def creationId(self) -> str: ...

    @property
    def isSaved(self) -> bool: ...

    @property
    def isModified(self) -> bool: ...

    @property
    def dataFile(self) -> "_DocumentClearObject | None": ...

    @property
    def id(self) -> str: ...

    @property
    def isComplete(self) -> bool: ...

    @property
    def isReadOnly(self) -> bool: ...

    @property
    def products(self) -> _DocumentClearCollection: ...

    @property
    def documentReferences(self) -> _DocumentClearCollection: ...

    @property
    def selectionSets(self) -> _DocumentClearCollection: ...

    @property
    def contactSets(self) -> _DocumentClearCollection: ...

    @property
    def namedViews(self) -> _DocumentClearCollection: ...

    @property
    def analyses(self) -> _DocumentClearCollection: ...

    @property
    def designType(self) -> object: ...

    @property
    def isConfiguredDesign(self) -> bool: ...

    @property
    def isConfiguration(self) -> bool: ...

    @property
    def activeEditObject(self) -> "_DocumentClearObject | None": ...

    @property
    def rootComponent(self) -> "_DocumentClearObject": ...

    @property
    def allComponents(self) -> _DocumentClearCollection: ...

    @property
    def snapshots(self) -> _DocumentClearCollection: ...

    @property
    def timeline(self) -> "_DocumentClearObject": ...

    @property
    def markerPosition(self) -> int: ...

    @property
    def timelineGroups(self) -> _DocumentClearCollection: ...

    @property
    def userParameters(self) -> _DocumentClearCollection: ...

    @property
    def allParameters(self) -> _DocumentClearCollection: ...

    @property
    def attributes(self) -> _DocumentClearCollection: ...

    def findAttributes(
        self, group_name: str, name: str, /
    ) -> "_DOCUMENT_CLEAR_ITERABLE[_DocumentClearObject | None]": ...

    @property
    def flatPattern(self) -> "_DocumentClearObject | None": ...

    @property
    def parentDesign(self) -> "_DocumentClearObject": ...

    @property
    def parentComponent(self) -> "_DocumentClearObject": ...

    @property
    def component(self) -> "_DocumentClearObject": ...

    @property
    def occurrences(self) -> _DocumentClearCollection: ...

    @property
    def isReferencedComponent(self) -> bool: ...

    @property
    def isDerived(self) -> bool: ...

    @property
    def assemblyContext(self) -> "_DocumentClearObject | None": ...

    @property
    def baseFeature(self) -> "_DocumentClearObject | None": ...

    @property
    def sourceBodies(
        self,
    ) -> "_DOCUMENT_CLEAR_ITERABLE[_DocumentClearObject | None]": ...

    @property
    def isParametric(self) -> bool: ...

    @property
    def timelineObject(self) -> "_DocumentClearObject | None": ...

    @property
    def index(self) -> int: ...

    @property
    def parentTimeline(self) -> "_DocumentClearObject | None": ...

    @property
    def isGroup(self) -> bool: ...

    @property
    def isSuppressed(self) -> bool: ...

    @property
    def entity(self) -> "_DocumentClearObject | None": ...

    @property
    def createdBy(self) -> "_DocumentClearObject | None": ...

    @property
    def parentSketch(self) -> "_DocumentClearObject | None": ...

    @property
    def dependentParameters(self) -> _DocumentClearCollection: ...

    @property
    def dependencyParameters(self) -> _DocumentClearCollection: ...

    @property
    def isDeletable(self) -> bool: ...

    def deleteMe(self) -> bool: ...

    def deleteAllAfterMarker(self) -> bool: ...



class _DocumentClearApplication(_CAD_PROTOCOL):
    @property
    def activeDocument(self) -> "_DocumentClearObject | None": ...


class _DocumentClearActivatableDocument(_CAD_PROTOCOL):
    def activate(self) -> bool: ...


class _DocumentClearMutableTimeline(_CAD_PROTOCOL):
    @property
    def markerPosition(self) -> int: ...

    @markerPosition.setter
    def markerPosition(self, value: int) -> None: ...

    def deleteAllAfterMarker(self) -> bool: ...


_DOCUMENT_CLEAR_TIMELINE_TYPES = {
    "Occurrence",
    "Sketch",
    "Canvas",
    "ConstructionPlane",
    "ConstructionAxis",
    "ConstructionPoint",
    "ExtrudeFeature",
    "RevolveFeature",
    "SweepFeature",
    "LoftFeature",
    "FilletFeature",
    "ChamferFeature",
    "ShellFeature",
    "DraftFeature",
    "HoleFeature",
    "CombineFeature",
    "MirrorFeature",
    "RectangularPatternFeature",
    "CircularPatternFeature",
    "PathPatternFeature",
    "MoveFeature",
    "ScaleFeature",
    "SplitBodyFeature",
    "SplitFaceFeature",
    "DeleteFaceFeature",
    "RemoveFeature",
    "OffsetFeature",
    "ThickenFeature",
    "StitchFeature",
    "UnstitchFeature",
    "PatchFeature",
    "ExtendFeature",
    "TrimFeature",
    "CutPasteBody",
    "Joint",
    "AsBuiltJoint",
    "JointOrigin",
    "RigidGroup",
    "Snapshot",
    "BaseFeature",
}

_DOCUMENT_CLEAR_COMPONENT_COLLECTIONS = (
    "occurrences",
    "bRepBodies",
    "sketches",
    "features",
    "constructionPlanes",
    "constructionAxes",
    "constructionPoints",
    "joints",
    "asBuiltJoints",
    "jointOrigins",
    "rigidGroups",
    "canvases",
    "customGraphicsGroups",
    "meshBodies",
    "decals",
    "pmiAnnotations",
    "userCoordinateSystems",
)

_DOCUMENT_CLEAR_RETAINED = [
    "Cloud file identity, name, location, metadata and version history; root component and origin datums.",
    "Units, materials, appearances, rules, view/render settings and document preferences are not reset.",
    "This is a supported design-content empty contract, not a literal new document. No save is performed.",
]


def _document_clear_type(entity: "_DocumentClearObject") -> str:
    return entity.objectType.rsplit("::", 1)[-1]


def _document_clear_items(
    collection: object, *, array: bool = False, label: str = "collection"
) -> "list[_DocumentClearObject]":
    if collection is None:
        raise ValueError("document.clear audit unavailable: null collection")
    # Product.findAttributes and BaseFeature contents return iterable arrays.
    # Never reinterpret a failed collection getter as an empty result.
    if array:
        values = list(
            _cad_document_cast(
                "_DOCUMENT_CLEAR_ITERABLE[_DocumentClearObject | None]",
                collection,
            )
        )
    else:
        sdk_collection = _cad_document_cast(
            "_DocumentClearCollection", collection
        )
        count = sdk_collection.count
        if type(count) is not int or count < 0:
            raise ValueError("document.clear audit unavailable: invalid collection count")
        values = [sdk_collection.item(index) for index in range(count)]
    items: list[_DocumentClearObject] = []
    for index, item in enumerate(values):
        if item is None or item.isValid is not True:
            kind = _document_clear_type(item) if item is not None else "<null>"
            raise ValueError(
                "document.clear audit unavailable: null/invalid entity at %s index %d type %s"
                % (label, index, kind)
            )
        items.append(item)
    return items


def _document_clear_fields(data: object) -> "dict[str, object]":
    if not isinstance(data, dict):
        raise ValueError("document.clear inputs must be an object")
    values = _cad_document_cast("dict[str, object]", data)
    required = {"fileId", "confirm"}
    optional = {"dryRun"}
    missing = required - values.keys()
    unsupported = values.keys() - required - optional
    if missing or unsupported:
        raise ValueError(
            "Missing inputs: %s; unsupported inputs: %s"
            % (sorted(missing), sorted(unsupported))
        )
    file_id = values["fileId"]
    if (
        not isinstance(file_id, str)
        or not file_id
        or any(character.isspace() for character in file_id)
        or file_id.startswith("-")
    ):
        raise ValueError("fileId must be an exact DataFile.id")
    if type(values["confirm"]) is not bool or values["confirm"] is not True:
        raise ValueError("confirm must be true")
    dry_run = values.get("dryRun", False)
    if type(dry_run) is not bool:
        raise ValueError("dryRun must be boolean")
    values["dryRun"] = dry_run
    return values


def _document_clear_guard(
    doc: "_DocumentClearObject",
    file_id: str,
    context_file_id: str,
    expected_name: str,
    expected_creation_id: str,
) -> "dict[str, object]":
    if context_file_id != file_id:
        raise ValueError(
            "document.clear requires --doc-file-id and data.fileId with the same exact DataFile.id"
        )
    if (
        doc.isValid is not True
        or doc.name != expected_name
        or doc.creationId != expected_creation_id
        or doc.isSaved is not True
    ):
        raise ValueError(
            "document.clear requires the exact valid, previously saved cloud document"
        )
    file = doc.dataFile
    if (
        file is None
        or file.isValid is not True
        or file.id != file_id
        or file.isComplete is not True
        or file.isReadOnly is not False
    ):
        raise ValueError(
            "document.clear requires the exact complete, writable cloud DataFile"
        )
    if type(doc.isModified) is not bool:
        raise ValueError("document.clear modified status is unavailable")
    return {
        "fileId": file.id,
        "saved": True,
        "modified": doc.isModified,
        "isComplete": True,
        "readOnly": False,
    }


def _document_clear_require_result(
    result: object, operation: str
) -> object:
    if result is None or result is False:
        raise RuntimeError(operation + " failed; inspect the document for partial changes")
    return result


def _document_clear_audit(
    design: "_DocumentClearObject",
    root: "_DocumentClearObject",
    doc: "_DocumentClearObject",
) -> "tuple[dict[str, int], list[_DocumentClearObject]]":
    items = _document_clear_items
    if design.isValid is not True or root.isValid is not True:
        raise ValueError("document.clear requires valid Design/root objects")
    if design.designType != _cad_document_fusion.DesignTypes.ParametricDesignType:
        raise ValueError("document.clear does not support direct designs")
    if design.isConfiguredDesign is not False or design.isConfiguration is not False:
        raise ValueError("document.clear does not support configured designs/configurations")
    if design.activeEditObject != root:
        raise ValueError("document.clear requires root scope and root edit target")
    products = items(doc.products)
    if len(products) != 1 or products[0] != design:
        raise ValueError(
            "document.clear cannot certify non-Design products (including CAM/manufacturing)"
        )
    if items(doc.documentReferences):
        raise ValueError("document.clear does not support external document references")
    for name in ("selectionSets", "contactSets", "namedViews"):
        collection = _cad_document_cast(
            "_DocumentClearCollection", getattr(design, name)
        )
        if items(collection):
            raise ValueError("document.clear unsupported Design contents: " + name)
    analyses = items(design.analyses)
    for analysis in analyses:
        if _document_clear_type(analysis) != "SectionAnalysis":
            raise ValueError(
                "document.clear unsupported Design contents: analyses type "
                + _document_clear_type(analysis)
            )
    timeline = design.timeline
    rows = items(timeline, label="timeline")
    if timeline.markerPosition != len(rows):
        raise ValueError(
            "document.clear requires timeline marker at end for a complete audit"
        )
    groups = items(timeline.timelineGroups)
    audit_rows: list[_DocumentClearObject] = []
    seen_groups: list[_DocumentClearObject] = []
    for index, row in enumerate(rows):
        if row.isGroup is True:
            matches = [group for group in groups if group == row]
            if len(matches) != 1 or row.isSuppressed is not False:
                kind = (
                    _document_clear_type(row.entity)
                    if row.entity is not None
                    else "<no public entity>"
                )
                raise ValueError(
                    "document.clear timeline index %d type %s: grouped entry unsupported"
                    % (index, kind)
                )
            members = items(matches[0], label="timeline group")
            if not members or any(member.isGroup is not False for member in members):
                raise ValueError(
                    "document.clear empty/nested timeline group unsupported"
                )
            audit_rows.extend(members)
            seen_groups.append(matches[0])
        else:
            audit_rows.append(row)
    if len(seen_groups) != len(groups):
        raise ValueError("document.clear timeline group inventory mismatch")
    if not callable(timeline.deleteAllAfterMarker):
        raise ValueError("document.clear timeline deletion API unavailable")

    components = items(design.allComponents)
    current_occurrences = [
        occurrence
        for component in components
        for occurrence in items(component.occurrences)
    ]
    entities: list[_DocumentClearObject] = []
    for index, row in enumerate(audit_rows):
        entity = row.entity
        kind = _document_clear_type(entity) if entity is not None else "<no public entity>"
        location = "document.clear timeline index %d type %s: " % (index, kind)
        if row.isGroup is not False:
            raise ValueError(location + "grouped entry unsupported")
        if row.isSuppressed is not False:
            raise ValueError(location + "suppressed entry unsupported")
        if entity is None:
            raise ValueError(location + "no public API entity to audit")
        if entity.isValid is not True:
            raise ValueError(location + "invalid entity")
        if kind not in _DOCUMENT_CLEAR_TIMELINE_TYPES:
            raise ValueError(location + "unsupported public entity type")
        if kind in (
            "Occurrence",
            "Sketch",
            "Canvas",
            "ConstructionPlane",
            "ConstructionAxis",
            "ConstructionPoint",
        ):
            try:
                derived = entity.isDerived
            except RuntimeError as error:
                # A removed local occurrence has no current occPath. Audit its
                # historical local definition rather than assuming it is empty.
                if (
                    kind != "Occurrence"
                    or entity in current_occurrences
                    or "InternalValidationError : occPath.valid()" not in str(error)
                    or entity.isReferencedComponent is not False
                    or entity.component.isValid is not True
                    or entity.component.parentDesign != design
                ):
                    raise
            else:
                if derived is not False:
                    raise ValueError(location + "derived timeline entity unsupported")
        entities.append(entity)

    # allComponents omits definitions retained only by removed history.
    for entity in entities:
        owner = entity.component if _document_clear_type(entity) == "Occurrence" else None
        if owner is not None and owner not in components:
            components.append(owner)
    for component in components:
        for occurrence in items(component.occurrences):
            if occurrence.component not in components:
                components.append(occurrence.component)
    if root not in components:
        raise ValueError("document.clear audit missing root component")

    for index, entity in enumerate(entities):
        if _document_clear_type(entity) == "BaseFeature":
            if (
                _cad_document_cast(
                    "object", getattr(entity, "assemblyContext", "unavailable")
                )
                is not None
                or entity.baseFeature is not None
                or entity.parentComponent not in components
            ):
                raise ValueError("document.clear unsupported base feature ownership")
            for name in (
                "sketches",
                "constructionPlanes",
                "constructionAxes",
                "constructionPoints",
                "meshBodies",
                "linkedFeatures",
            ):
                if items(
                    _cad_document_cast(
                        "_DOCUMENT_CLEAR_ITERABLE[_DocumentClearObject | None]",
                        getattr(entity, name),
                    ),
                    array=True,
                    label="base feature " + name,
                ):
                    raise ValueError(
                        "document.clear unsupported base feature contents: " + name
                    )
            if any(
                body.isDerived is not False
                for body in items(
                    entity.sourceBodies,
                    array=True,
                    label="base feature source bodies",
                )
            ):
                raise ValueError(
                    "document.clear derived base feature source bodies unsupported"
                )
        if _document_clear_type(entity) == "CutPasteBody" and (
            entity.isParametric is not True
            or entity.baseFeature is not None
            or entity.parentComponent not in components
        ):
            raise ValueError(
                "document.clear timeline index %d type CutPasteBody: "
                "requires a local parametric feature outside a base feature"
                % index
            )

    counts: dict[str, int] = dict.fromkeys(
        _DOCUMENT_CLEAR_COMPONENT_COLLECTIONS, 0
    )
    snapshots = items(design.snapshots)
    if any(snapshot not in entities for snapshot in snapshots):
        raise ValueError("document.clear snapshot outside audited timeline")
    counts.update(
        timeline=len(rows),
        snapshots=len(snapshots),
        descendantComponents=len(components) - 1,
        analyses=len(analyses),
        userParameters=0,
        modelParameters=0,
        attributes=0,
    )
    canvases: list[_DocumentClearObject] = []
    graphics: list[_DocumentClearObject] = []
    audited_entities = list(entities)
    for component in components:
        if component.parentDesign != design or component.flatPattern is not None:
            raise ValueError(
                "document.clear unsupported component ownership/flat pattern"
            )
        for name in _DOCUMENT_CLEAR_COMPONENT_COLLECTIONS:
            collection = _cad_document_cast(
                "_DocumentClearCollection", getattr(component, name)
            )
            values = items(collection)
            counts[name] += len(values)
            if values and name in (
                "meshBodies",
                "decals",
                "pmiAnnotations",
                "userCoordinateSystems",
            ):
                raise ValueError(
                    "document.clear unsupported component contents: " + name
                )
            if name == "canvases":
                if any(value.isDerived is not False for value in values):
                    raise ValueError("document.clear derived canvas unsupported")
                canvases.extend(values)
            elif name == "customGraphicsGroups":
                graphics.extend(values)
            elif name == "features":
                for feature in values:
                    if feature in entities:
                        continue
                    # CutPasteBody may expose internal helpers at the canonical
                    # timeline index. Names never grant admission.
                    kind = _document_clear_type(feature)
                    binding = (
                        feature.timelineObject
                        if kind in ("Feature", "RemoveFeature")
                        else None
                    )
                    index = (
                        binding.index
                        if binding is not None and binding.isValid is True
                        else None
                    )
                    target_entity = None
                    if (
                        kind == "RemoveFeature"
                        and type(index) is int
                        and 0 <= index < len(rows)
                    ):
                        target_entity = rows[index].entity
                    removed_occurrence = (
                        kind == "RemoveFeature"
                        and binding is not None
                        and type(index) is int
                        and 0 <= index < len(rows)
                        and target_entity is not None
                        and _document_clear_type(target_entity) == "Occurrence"
                        and binding.entity == target_entity
                        and target_entity not in current_occurrences
                    )
                    if (
                        binding is None
                        or binding.isValid is not True
                        or type(index) is not int
                        or not 0 <= index < len(rows)
                        or binding.parentTimeline != timeline
                        or (
                            binding.entity != feature
                            and not removed_occurrence
                        )
                        or binding.isGroup is not False
                        or binding.isSuppressed is not False
                        or rows[index].index != index
                        or rows[index].parentTimeline != timeline
                        or feature.parentComponent != component
                        or feature.assemblyContext is not None
                        or feature.isParametric is not True
                        or feature.baseFeature is not None
                    ):
                        raise ValueError(
                            "document.clear feature type %s at timeline index %r: "
                            "not a valid local parametric CutPasteBody helper"
                            % (kind, index)
                        )
                    target_entity = rows[index].entity
                    if target_entity is None or (
                        _document_clear_type(target_entity) != "CutPasteBody"
                        and not removed_occurrence
                    ):
                        raise ValueError(
                            "document.clear feature type %s at timeline index %r: "
                            "not a valid local parametric CutPasteBody helper"
                            % (kind, index)
                        )
                    audited_entities.append(feature)
            elif name not in (
                "bRepBodies",
                "meshBodies",
                "decals",
                "pmiAnnotations",
                "userCoordinateSystems",
            ):
                if any(value not in entities for value in values):
                    raise ValueError(
                        "document.clear contents outside audited timeline: " + name
                    )
            if name == "occurrences":
                for occurrence in values:
                    if (
                        occurrence.isReferencedComponent is not False
                        or occurrence.component not in components
                    ):
                        raise ValueError(
                            "document.clear does not support external occurrences"
                        )
            if name == "bRepBodies":
                if any(
                    (
                        value.baseFeature is not None
                        and (
                            value.baseFeature not in entities
                            or _document_clear_type(value.baseFeature)
                            != "BaseFeature"
                        )
                    )
                    or value.isDerived is not False
                    for value in values
                ):
                    raise ValueError(
                        "document.clear direct/base/derived bodies unsupported"
                    )

    # CutPasteBody can leave source features in root and result bodies in child
    # components. Do not read sourceBody or rewind the timeline.
    if counts["bRepBodies"] and not counts["features"]:
        raise ValueError(
            "document.clear cannot certify bodies without parametric features"
        )
    parameters = items(design.userParameters)
    all_parameters = items(design.allParameters)
    if any(parameter not in all_parameters for parameter in parameters):
        raise ValueError("document.clear inconsistent parameter inventory")
    for parameter in all_parameters:
        if parameter not in parameters:
            if _document_clear_type(parameter) != "ModelParameter":
                raise ValueError("document.clear unsupported parameter type")
            owner = parameter.createdBy
            if owner is not None and hasattr(owner, "parentSketch"):
                owner = owner.parentSketch
            if owner not in audited_entities:
                raise ValueError(
                    "document.clear model parameter outside audited timeline"
                )

    # Plan dependent-first user deletion without rewriting expressions.
    dependents: list[list[_DocumentClearObject]] = []
    for parameter in parameters:
        deps = items(parameter.dependentParameters)
        dependencies = items(parameter.dependencyParameters)
        if any(item not in all_parameters for item in deps) or any(
            item not in parameters for item in dependencies
        ):
            raise ValueError("document.clear unsupported parameter relationships")
        if type(parameter.isDeletable) is not bool or (
            not deps and not parameter.isDeletable
        ):
            raise ValueError("document.clear undeletable user parameter")
        dependents.append(deps)
    order: list[_DocumentClearObject] = []
    while len(order) < len(parameters):
        ready = [
            parameter
            for parameter, deps in zip(parameters, dependents)
            if parameter not in order
            and all(dependent not in parameters or dependent in order for dependent in deps)
        ]
        if not ready:
            raise ValueError("document.clear cyclic user parameter relationships")
        order.extend(ready)

    attributes = (
        items(design.findAttributes("", ""), array=True)
        + items(design.attributes)
        + items(doc.attributes)
    )
    for entity in canvases + graphics + parameters + attributes:
        if not callable(entity.deleteMe):
            raise ValueError("document.clear required deletion API unavailable")
    counts.update(
        userParameters=len(parameters),
        modelParameters=len(all_parameters) - len(parameters),
        attributes=len(attributes),
    )
    return counts, order


def _document_clear_prepare(
    doc: "_DocumentClearObject",
    design: "_DocumentClearObject",
    root: "_DocumentClearObject",
    data: object,
    context_file_id: str,
    expected_name: str,
    expected_creation_id: str,
) -> "tuple[dict[str, object], dict[str, object], dict[str, int], list[_DocumentClearObject]]":
    values = _document_clear_fields(data)
    file_id = _cad_document_cast("str", values["fileId"])
    original = _document_clear_guard(
        doc, file_id, context_file_id, expected_name, expected_creation_id
    )
    before, parameters = _document_clear_audit(design, root, doc)
    _document_clear_guard(
        doc, file_id, context_file_id, expected_name, expected_creation_id
    )
    return values, original, before, parameters


def _document_clear_inspect(
    doc: "_DocumentClearObject",
    design: "_DocumentClearObject",
    root: "_DocumentClearObject",
    data: object,
    context_file_id: str,
    expected_name: str,
    expected_creation_id: str,
) -> "dict[str, object]":
    values, original, before, _parameters = _document_clear_prepare(
        doc,
        design,
        root,
        data,
        context_file_id,
        expected_name,
        expected_creation_id,
    )
    if values["dryRun"] is not True:
        raise ValueError("document.clear inspection requires dryRun=true")
    return {
        "status": "inspected",
        "dryRun": True,
        "mutation": False,
        "before": before,
        "current": original,
        "savePerformed": False,
        "unsavedChanges": original["modified"],
        "retained": _DOCUMENT_CLEAR_RETAINED,
    }


def _document_clear_activate(
    app: "_DocumentClearApplication",
    doc: "_DocumentClearObject",
    file_id: str,
    context_file_id: str,
    expected_name: str,
    expected_creation_id: str,
) -> None:
    _document_clear_guard(
        doc, file_id, context_file_id, expected_name, expected_creation_id
    )
    if app.activeDocument != doc:
        target = _cad_document_cast("_DocumentClearActivatableDocument", doc)
        if not target.activate():
            raise RuntimeError("Target document activation failed")
    if app.activeDocument != doc:
        raise RuntimeError("Active document does not match resolved target")
    _document_clear_guard(
        doc, file_id, context_file_id, expected_name, expected_creation_id
    )


def _document_clear(
    app: "_DocumentClearApplication",
    doc: "_DocumentClearObject",
    design: "_DocumentClearObject",
    root: "_DocumentClearObject",
    data: object,
    context_file_id: str,
    expected_name: str,
    expected_creation_id: str,
) -> "dict[str, object]":
    values, original, before, parameters = _document_clear_prepare(
        doc,
        design,
        root,
        data,
        context_file_id,
        expected_name,
        expected_creation_id,
    )
    if values["dryRun"] is not False:
        raise ValueError("document.clear mutation requires dryRun=false")
    file_id = _cad_document_cast("str", values["fileId"])

    # Activation follows the complete, read-only preflight.
    _document_clear_activate(
        app,
        doc,
        file_id,
        context_file_id,
        expected_name,
        expected_creation_id,
    )
    print(
        "FMCAD_PROGRESS "
        + _document_clear_json.dumps(
            {
                "operation": "document.clear",
                "state": "validated",
                "fileId": file_id,
                "before": before,
                "warning": "Destructive unsaved content change; no save, retry or rollback. Inspect any partial failure.",
            }
        )
    )
    if before["timeline"]:
        timeline = _cad_document_cast(
            "_DocumentClearMutableTimeline", design.timeline
        )
        timeline.markerPosition = 0
        if timeline.markerPosition != 0:
            raise RuntimeError(
                "document.clear marker did not reach zero; inspect partial changes"
            )
        _document_clear_require_result(
            timeline.deleteAllAfterMarker(), "Clear timeline"
        )
    for analysis in _document_clear_items(design.analyses):
        _document_clear_require_result(analysis.deleteMe(), "Clear section analysis")
    # Re-enumerate survivors; history deletion may remove child components.
    for component in _document_clear_items(design.allComponents):
        for name in ("canvases", "customGraphicsGroups"):
            collection = _cad_document_cast(
                "_DocumentClearCollection", getattr(component, name)
            )
            for entity in _document_clear_items(collection):
                _document_clear_require_result(
                    entity.deleteMe(), "Clear " + name
                )
    for parameter in parameters:
        if parameter.isValid is not True or parameter.isDeletable is not True:
            raise RuntimeError(
                "document.clear user parameter not deletable after history removal; inspect partial changes"
            )
        _document_clear_require_result(parameter.deleteMe(), "Clear user parameter")
    attributes = (
        _document_clear_items(design.findAttributes("", ""), array=True)
        + _document_clear_items(design.attributes)
        + _document_clear_items(doc.attributes)
    )
    for attribute in attributes:
        _document_clear_require_result(attribute.deleteMe(), "Clear attribute")

    current = _document_clear_guard(
        doc, file_id, context_file_id, expected_name, expected_creation_id
    )
    after, _unused = _document_clear_audit(design, root, doc)
    if any(after.values()):
        raise RuntimeError(
            "document.clear verification failed; partial unsaved contents remain: "
            + _document_clear_json.dumps(after)
        )
    changed = any(before.values())
    if changed and current["modified"] is not True:
        raise RuntimeError(
            "document.clear content changed but unsaved modification status was not observed"
        )
    return {
        "status": "cleared",
        "dryRun": False,
        "mutation": changed,
        "before": before,
        "after": after,
        "current": current,
        "savePerformed": False,
        "unsavedChanges": current["modified"],
        "retained": _DOCUMENT_CLEAR_RETAINED,
    }
