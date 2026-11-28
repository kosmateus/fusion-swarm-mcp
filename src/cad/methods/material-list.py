from typing import TYPE_CHECKING as _MATERIAL_LIST_TYPE_CHECKING


if _MATERIAL_LIST_TYPE_CHECKING:
    import adsk.core as _MATERIAL_LIST_CORE
    from typing import Protocol as _MATERIAL_LIST_PROTOCOL

    class _MaterialListLibrary(_MATERIAL_LIST_PROTOCOL):
        @property
        def materials(self) -> _MATERIAL_LIST_CORE.Materials: ...
