"""Rename one Fusion component definition and return its refreshed reference."""

from typing import (
    TYPE_CHECKING as _COMPONENT_RENAME_TYPE_CHECKING,
    Protocol as _CAD_PROTOCOL,
    cast as _component_rename_cast,
)

import adsk.core
import adsk.fusion

if _COMPONENT_RENAME_TYPE_CHECKING:
    class CadContext(_CAD_PROTOCOL):
        @property
        def root(self) -> "adsk.fusion.Component": ...

        @property
        def design(self) -> "adsk.fusion.Design": ...

        def assert_identity(self) -> None: ...


class _ComponentRenameQueryContext:
    def __init__(
        self, document: "adsk.core.Document", design: "adsk.fusion.Design"
    ) -> None:
        self.doc = document
        self.design = design
        self.root = design.rootComponent
        self._document_creation_id = document.creationId

    def assert_identity(self) -> None:
        if (
            not self.doc.isValid
            or self.doc.creationId != self._document_creation_id
        ):
            raise RuntimeError(
                "Pinned document identity changed during entity reference resolution"
            )
        if self.design.parentDocument != self.doc:
            raise RuntimeError("Design no longer belongs to the pinned document")


def _component_rename_unique(
    entities: list["adsk.core.Base"], label: str
) -> "adsk.core.Base":
    unique: list["adsk.core.Base"] = []
    for entity in entities:
        if not any(entity == other for other in unique):
            unique.append(entity)
    if len(unique) != 1:
        raise ValueError("%s: expected one match, found %d" % (label, len(unique)))
    return unique[0]


def _component_rename_kind(entity: "adsk.core.Base") -> str:
    return entity.objectType.split("::")[-1]


def _component_rename_by_token(
    design: "adsk.fusion.Design", token: str
) -> "adsk.fusion.Component":
    candidates = [
        entity
        for entity in design.findEntityByToken(token)
        if _component_rename_kind(entity) == "Component"
    ]
    return _component_rename_cast(
        "adsk.fusion.Component",
        _component_rename_unique(candidates, "Entity token"),
    )


def _component_rename_by_scoped_token_root(
    design: "adsk.fusion.Design", token: str
) -> "adsk.fusion.Component":
    candidates = [
        entity
        for entity in design.findEntityByToken(token)
        if _component_rename_kind(entity) == "Component"
        and entity == design.rootComponent
    ]
    return _component_rename_cast(
        "adsk.fusion.Component",
        _component_rename_unique(candidates, "Entity token"),
    )


def _component_rename_reference(
    design: "adsk.fusion.Design", component: "adsk.fusion.Component"
) -> dict[str, object]:
    if component == design.rootComponent:
        return {"kind": "component", "name": "root"}
    return {
        "token": component.entityToken,
        "kind": "component",
        "name": component.name,
    }


def _component_rename_finish(
    design: "adsk.fusion.Design", component: "adsk.fusion.Component", name: str
) -> dict[str, object]:
    component.name = name
    return {
        "component": _component_rename_reference(design, component),
        "affectsAllInstances": True,
    }


def component_rename_token(
    design: "adsk.fusion.Design", data: object
) -> dict[str, object]:
    if not isinstance(data, dict):
        raise TypeError("Operation data must be an object")
    values = _component_rename_cast("dict[str, object]", data)
    if set(values) != {"component", "name"}:
        raise ValueError("component.rename requires only component and name")
    reference = values["component"]
    if not isinstance(reference, dict):
        raise TypeError("Entity reference must be a reference object")
    reference_data = _component_rename_cast("dict[str, object]", reference)
    kind = reference_data.get("kind")
    if kind is not None and kind != "component":
        raise ValueError("Reference kind conflicts with required kind")
    token = reference_data.get("token")
    if not isinstance(token, str) or not token:
        raise ValueError("Component reference requires a token")
    name = values["name"]
    if not isinstance(name, str) or not name.strip():
        raise ValueError("name must be nonempty text")
    component = _component_rename_by_token(design, token)
    return _component_rename_finish(design, component, name)


def component_rename_scoped_token_root(
    design: "adsk.fusion.Design", data: object
) -> dict[str, object]:
    if not isinstance(data, dict):
        raise TypeError("Operation data must be an object")
    values = _component_rename_cast("dict[str, object]", data)
    if set(values) != {"component", "name"}:
        raise ValueError("component.rename requires only component and name")
    reference = values["component"]
    if not isinstance(reference, dict):
        raise TypeError("Entity reference must be a reference object")
    reference_data = _component_rename_cast("dict[str, object]", reference)
    kind = reference_data.get("kind")
    if kind is not None and kind != "component":
        raise ValueError("Reference kind conflicts with required kind")
    token = reference_data.get("token")
    if not isinstance(token, str) or not token:
        raise ValueError("Component reference requires a token")
    name = values["name"]
    if not isinstance(name, str) or not name.strip():
        raise ValueError("name must be nonempty text")
    component = _component_rename_by_scoped_token_root(design, token)
    return _component_rename_finish(design, component, name)


def component_rename_root(
    design: "adsk.fusion.Design", data: object
) -> dict[str, object]:
    if not isinstance(data, dict):
        raise TypeError("Operation data must be an object")
    values = _component_rename_cast("dict[str, object]", data)
    if set(values) != {"component", "name"}:
        raise ValueError("component.rename requires only component and name")
    reference = values["component"]
    if reference == "root":
        pass
    elif isinstance(reference, dict):
        reference_data = _component_rename_cast("dict[str, object]", reference)
        if (
            reference_data.get("name") != "root"
            or reference_data.get("kind") not in (None, "component")
            or reference_data.get("token")
        ):
            raise ValueError("Expected the root component reference")
    else:
        raise ValueError("Expected the root component reference")
    name = values["name"]
    if not isinstance(name, str) or not name.strip():
        raise ValueError("name must be nonempty text")
    return _component_rename_finish(design, design.rootComponent, name)
