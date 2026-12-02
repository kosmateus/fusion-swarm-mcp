from typing import TYPE_CHECKING as _CAD_STYLE_RESOLUTION_TYPE_CHECKING
from typing import Protocol as _CAD_PROTOCOL
from typing import TypedDict as _CAD_STYLE_RESOLUTION_TYPED_DICT
from typing import cast as _cad_cast


if _CAD_STYLE_RESOLUTION_TYPE_CHECKING:
    class _CadStyleIdentity(_CAD_STYLE_RESOLUTION_TYPED_DICT):
        id: str
        name: str

    class _CadStyleResolutionInfo(_CAD_STYLE_RESOLUTION_TYPED_DICT):
        selected: _CadStyleIdentity
        candidates: list[_CadStyleIdentity]
        ambiguous: bool
        precedence: str

    class _CadMaterialStyleLibrary(_CAD_PROTOCOL):
        @property
        def materials(self) -> "_CadStyleCollection": ...


def _cad_style_resolution_dedup(
    entities: "list[_CadStyleValue]",
) -> "list[_CadStyleValue]":
    unique: list[_CadStyleValue] = []
    for entity in entities:
        if not any(entity == other for other in unique):
            unique.append(entity)
    return unique


def _cad_style_is_design_local(
    item: "_CadStyleValue", collection: "_CadStyleCollection"
) -> bool:
    return any(item == other for other in _cad_style_values(collection))


def _cad_style_resolve(
    collection: "_CadStyleCollection",
    local_collection: "_CadStyleCollection",
    style_id: str,
) -> "tuple[_CadStyleValue, _CadStyleResolutionInfo]":
    candidates = _cad_style_resolution_dedup(
        [value for value in _cad_style_values(collection) if value.id == style_id]
    )
    if not candidates:
        raise ValueError("material ID: no match")
    all_candidates = candidates
    precedence = "unique" if len(candidates) == 1 else "collection-order"
    if len(candidates) > 1:
        design_local = [
            item
            for item in candidates
            if _cad_style_is_design_local(item, local_collection)
        ]
        if design_local:
            candidates = design_local
            precedence = "design-local"
        if len(candidates) > 1:
            canonical = [
                item for item in candidates if item.name == style_id
            ]
            if len(canonical) == 1:
                candidates = canonical
                precedence = "canonical-name"
            else:
                precedence = "collection-order"
    selected = candidates[0]
    return selected, {
        "selected": {"id": selected.id, "name": selected.name},
        "candidates": [
            {"id": item.id, "name": item.name} for item in all_candidates
        ],
        "ambiguous": len(all_candidates) > 1,
        "precedence": precedence,
    }


def _cad_style_resolution_warning(
    style_id: str, resolution: "_CadStyleResolutionInfo"
) -> str | None:
    if not resolution["ambiguous"]:
        return None
    return (
        "material ID %r is not unique; deterministically resolved to %r "
        "(precedence %s) among %d candidates"
        % (
            style_id,
            resolution["selected"]["name"],
            resolution["precedence"],
            len(resolution["candidates"]),
        )
    )


def _cad_material_style_library_source(
    collection: "_CadStyleCollection", library_id: object
) -> "_CadMaterialStyleLibrary":
    if not isinstance(library_id, str) or not library_id:
        raise ValueError("library must be an exact loaded library ID")
    matches = _cad_style_resolution_dedup(
        [library for library in _cad_style_values(collection) if library.id == library_id]
    )
    if len(matches) != 1:
        raise ValueError(
            "Loaded library ID: expected one match, found %d" % len(matches)
        )
    return _cad_cast("_CadMaterialStyleLibrary", matches[0])
