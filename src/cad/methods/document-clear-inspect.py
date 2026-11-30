"""Read-only inspection path for document.clear."""


def _document_clear_inspect(
    doc: "_DocumentClearObject",
    design: "_DocumentClearObject",
    root: "_DocumentClearObject",
    file_id: str,
    expected_name: str,
    expected_creation_id: str,
) -> "dict[str, object]":
    original, before, _parameters = _document_clear_prepare(
        doc,
        design,
        root,
        file_id,
        expected_name,
        expected_creation_id,
    )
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
