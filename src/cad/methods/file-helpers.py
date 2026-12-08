"""Narrow Python-file facade helpers selected from the CAD helper registry."""

import json as _cad_file_json
import adsk.fusion as _cad_file_fusion
import adsk.core as _cad_file_core
import adsk.fusion as _cad_file_type_fusion
from collections.abc import Callable
from typing import cast as _cad_file_cast


def _cad_file_document() -> "_cad_file_core.Document":
    return _cad_file_cast(
        "_cad_file_core.Document", globals()["__swarm_document__"]
    )


def _cad_file_emit(value: object) -> None:
    print(_cad_file_json.dumps(value, allow_nan=False))


def _cad_file_design(doc: "_cad_file_core.Document") -> "_cad_file_type_fusion.Design":
    design_cast = _cad_file_cast(
        "Callable[[object], _cad_file_type_fusion.Design | None]",
        getattr(_cad_file_fusion.Design, "cast"),
    )
    design = design_cast(doc.products.itemByProductType("DesignProductType"))
    if design is None or design.parentDocument != doc:
        raise ValueError("Pinned document has no matching Fusion Design")
    return design


def _cad_file_root(doc: "_cad_file_core.Document") -> "_cad_file_type_fusion.Component":
    return _cad_file_design(doc).rootComponent
