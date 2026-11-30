"""In-place mutation path for document.clear."""

import adsk.core as _document_clear_core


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


def _document_clear_require_result(
    result: object, operation: str
) -> object:
    if result is None or result is False:
        raise RuntimeError(operation + " failed; inspect the document for partial changes")
    return result


def _document_clear_activate(
    app: "_DocumentClearApplication",
    doc: "_DocumentClearObject",
    file_id: str,
    expected_name: str,
    expected_creation_id: str,
) -> None:
    _document_clear_guard(
        doc, file_id, expected_name, expected_creation_id
    )
    if app.activeDocument != doc:
        target = _cad_document_cast("_DocumentClearActivatableDocument", doc)
        if not target.activate():
            raise RuntimeError("Target document activation failed")
    if app.activeDocument != doc:
        raise RuntimeError("Active document does not match resolved target")
    _document_clear_guard(
        doc, file_id, expected_name, expected_creation_id
    )


def _document_clear(
    app: "_DocumentClearApplication",
    doc: "_DocumentClearObject",
    design: "_DocumentClearObject",
    root: "_DocumentClearObject",
    file_id: str,
    expected_name: str,
    expected_creation_id: str,
) -> "dict[str, object]":
    _original, before, parameters = _document_clear_prepare(
        doc,
        design,
        root,
        file_id,
        expected_name,
        expected_creation_id,
    )
    # Activation follows the complete, read-only preflight.
    _document_clear_activate(
        app,
        doc,
        file_id,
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
        doc, file_id, expected_name, expected_creation_id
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
