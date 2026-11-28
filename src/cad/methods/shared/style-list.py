from typing import TYPE_CHECKING as _CAD_STYLE_TYPE_CHECKING


if _CAD_STYLE_TYPE_CHECKING:
    from typing import Protocol as _CAD_STYLE_PROTOCOL
    from typing import TypeVar as _CAD_STYLE_TYPEVAR

    class _CadStyleValue(_CAD_STYLE_PROTOCOL):
        @property
        def id(self) -> str: ...

        @property
        def name(self) -> str: ...

    _CadStyleItem = _CAD_STYLE_TYPEVAR(
        "_CadStyleItem", bound=_CadStyleValue, covariant=True
    )

    class _CadStyleCollection(_CAD_STYLE_PROTOCOL[_CadStyleItem]):
        @property
        def count(self) -> int: ...

        def item(self, index: int, /) -> _CadStyleItem: ...


def _cad_style_value(value: "_CadStyleValue") -> dict[str, str]:
    return {"id": value.id, "name": value.name}


def _cad_style_values(
    collection: "_CadStyleCollection[_CadStyleItem]",
) -> "list[_CadStyleItem]":
    return [
        collection.item(index)
        for index in range(collection.count)
    ]


def _cad_style_items(
    collection: "_CadStyleCollection[_CadStyleItem]",
) -> list[dict[str, str]]:
    return [_cad_style_value(item) for item in _cad_style_values(collection)]


def _cad_style_search_items(
    collection: "_CadStyleCollection[_CadStyleItem]", search: str
) -> list[dict[str, str]]:
    folded_search = search.casefold()
    return [
        _cad_style_value(item)
        for item in _cad_style_values(collection)
        if folded_search in item.name.casefold()
    ]


def _cad_style_loaded_libraries(
    collection: "_CadStyleCollection[_CadStyleItem]",
) -> list[dict[str, str]]:
    return _cad_style_items(collection)


def _cad_style_library_source(
    collection: "_CadStyleCollection[_CadStyleItem]", library_id: str
) -> "_CadStyleItem":
    matches = [
        library
        for library in _cad_style_values(collection)
        if library.id == library_id
    ]
    if len(matches) != 1:
        raise ValueError(
            "Loaded library ID: expected one match, found %d" % len(matches)
        )
    return matches[0]


def _cad_style_list_result(
    items: list[dict[str, str]],
    library: str | None,
    libraries: list[dict[str, str]],
    kind: str,
) -> dict[str, object]:
    return {
        "kind": kind,
        "items": items,
        "library": library,
        "libraries": libraries,
        "affected": [],
        "count": 0,
    }
