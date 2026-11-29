"""Compute phase of the canonical history.recompute operation."""

from typing import cast as _cad_document_cast


def _history_recompute(design: "adsk.fusion.Design") -> None:
    result = _cad_document_cast(object, design.computeAll())
    if result is None or result is False:
        raise RuntimeError("Recompute design failed; inspect the document for partial changes")
