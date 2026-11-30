"""Recompute the pinned design before reporting its root timeline health."""


def _history_recompute(design: "_cad_document_fusion.Design") -> None:
    result = _cad_document_cast(object, design.computeAll())
    if result is None or result is False:
        raise RuntimeError(
            "Recompute design failed; inspect the document for partial changes"
        )
