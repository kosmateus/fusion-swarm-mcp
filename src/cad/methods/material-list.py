from typing import TYPE_CHECKING as _MATERIAL_LIST_TYPE_CHECKING


if _MATERIAL_LIST_TYPE_CHECKING:
    class _MaterialListLibrary(_CAD_PROTOCOL):
        @property
        def materials(self) -> _CadStyleCollection: ...


def _cad_material_list_library_source(
    collection: "_CadStyleCollection", library_id: str
) -> "tuple[_CadStyleValue, list[dict[str, str]]]":
    libraries = _cad_style_values(collection)
    matches = [library for library in libraries if library.id == library_id]
    if len(matches) != 1:
        raise ValueError(
            "Loaded library ID: expected one match, found %d" % len(matches)
        )
    return matches[0], [_cad_style_value(library) for library in libraries]
