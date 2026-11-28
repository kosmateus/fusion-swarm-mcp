from typing import Protocol as _APPEARANCE_PROTOCOL
from typing import TYPE_CHECKING as _APPEARANCE_TYPE_CHECKING


if _APPEARANCE_TYPE_CHECKING:
    class _AppearanceListValue(_APPEARANCE_PROTOCOL):
        @property
        def id(self) -> str: ...

        @property
        def name(self) -> str: ...


def _appearance_value(value: "_AppearanceListValue") -> dict[str, str]:
    return {"id": value.id, "name": value.name}


def _appearance_loaded_libraries(
    app: "adsk.core.Application",
) -> list[dict[str, str]]:
    libraries = app.materialLibraries
    return [
        _appearance_value(libraries.item(index))
        for index in range(libraries.count)
    ]


def _appearance_list_items(
    collection: "adsk.core.Appearances",
) -> list[dict[str, str]]:
    return [
        _appearance_value(collection.item(index))
        for index in range(collection.count)
    ]


def _appearance_list_search_items(
    collection: "adsk.core.Appearances", search: str
) -> list[dict[str, str]]:
    folded_search = search.casefold()
    return [
        _appearance_value(item)
        for item in (
            collection.item(index) for index in range(collection.count)
        )
        if folded_search in item.name.casefold()
    ]


def _appearance_library_source(
    app: "adsk.core.Application", library_id: str
) -> "adsk.core.MaterialLibrary":
    libraries = app.materialLibraries
    matches: list["adsk.core.MaterialLibrary"] = []
    for index in range(libraries.count):
        library = libraries.item(index)
        if library.id == library_id:
            matches.append(library)
    if len(matches) != 1:
        raise ValueError(
            "Loaded library ID: expected one match, found %d" % len(matches)
        )
    return matches[0]


def _appearance_list_result(
    items: list[dict[str, str]],
    library: str | None,
    libraries: list[dict[str, str]],
) -> dict[str, object]:
    return {
        "kind": "appearance",
        "items": items,
        "library": library,
        "libraries": libraries,
        "affected": [],
        "count": 0,
    }
