"""Selective styles.report helpers for the document CAD adapter."""

import math
from collections.abc import Sequence as _STYLES_REPORT_SEQUENCE
from typing import TYPE_CHECKING as _STYLES_REPORT_TYPE_CHECKING
from typing import cast as _STYLES_REPORT_CAST


if _STYLES_REPORT_TYPE_CHECKING:
    class _StylesReportCollection(_CAD_PROTOCOL):
        @property
        def count(self) -> int: ...

        def item(self, index: int, /) -> object: ...

    class _StylesReportStyleValue(_CAD_PROTOCOL):
        @property
        def id(self) -> str: ...

        @property
        def name(self) -> str: ...

    class _StylesReportProperty(_CAD_PROTOCOL):
        @property
        def name(self) -> str: ...

        @property
        def value(self) -> object: ...

    class _StylesReportPropertyCollection(_CAD_PROTOCOL):
        @property
        def count(self) -> int: ...

        def item(self, index: int, /) -> _StylesReportProperty: ...

    class _StylesReportComponent(_CAD_PROTOCOL):
        @property
        def entityToken(self) -> str | None: ...

        @property
        def name(self) -> str: ...

        @property
        def appearance(self) -> _StylesReportStyleValue | None: ...

        @property
        def material(self) -> _StylesReportStyleValue | None: ...

    class _StylesReportInventoryComponent(_StylesReportComponent, _CAD_PROTOCOL):
        @property
        def bRepBodies(self) -> _StylesReportCollection: ...

    class _StylesReportOccurrence(_CAD_PROTOCOL):
        @property
        def entityToken(self) -> str | None: ...

        @property
        def objectType(self) -> str: ...

        @property
        def name(self) -> str: ...

        @property
        def component(self) -> _StylesReportComponent: ...

        @property
        def fullPathName(self) -> str: ...

        @property
        def appearance(self) -> _StylesReportStyleValue | None: ...

    class _StylesReportBody(_CAD_PROTOCOL):
        @property
        def entityToken(self) -> str | None: ...

        @property
        def name(self) -> str: ...

        @property
        def parentComponent(self) -> _StylesReportComponent: ...

        @property
        def assemblyContext(self) -> _StylesReportOccurrence | None: ...

        @property
        def appearance(self) -> _StylesReportStyleValue | None: ...

        @property
        def material(self) -> _StylesReportStyleValue | None: ...

    class _StylesReportInventoryBody(_StylesReportBody, _CAD_PROTOCOL):
        @property
        def faces(self) -> _StylesReportCollection: ...

    class _StylesReportFace(_CAD_PROTOCOL):
        @property
        def entityToken(self) -> str | None: ...

        @property
        def name(self) -> str: ...

        @property
        def body(self) -> _StylesReportBody: ...

        @property
        def assemblyContext(self) -> _StylesReportOccurrence | None: ...

        @property
        def appearance(self) -> _StylesReportStyleValue | None: ...

    class _StylesReportMaterial(_StylesReportStyleValue, _CAD_PROTOCOL):
        @property
        def materialProperties(self) -> _StylesReportPropertyCollection | None: ...

    class _StylesReportStyleDesign(_CAD_PROTOCOL):
        @property
        def appearances(self) -> _StylesReportCollection: ...

        @property
        def materials(self) -> _StylesReportCollection: ...

    class _StylesReportIdentityDocument(_CAD_PROTOCOL):
        @property
        def creationId(self) -> str: ...

        @property
        def name(self) -> str: ...

    class _StylesReportIdentityDesign(_CAD_PROTOCOL):
        @property
        def parentDocument(self) -> _StylesReportIdentityDocument: ...

    class _StylesReportDesign(
        _StylesReportStyleDesign,
        _StylesReportIdentityDesign,
        _CAD_PROTOCOL,
    ):
        @property
        def rootComponent(self) -> _StylesReportComponent: ...

        def findEntityByToken(self, token: str, /) -> _STYLES_REPORT_SEQUENCE[object]: ...

    class _StylesReportInventoryRoot(
        _StylesReportInventoryComponent, _CAD_PROTOCOL
    ):
        @property
        def allOccurrences(self) -> _StylesReportCollection: ...

    class _StylesReportInventoryDesign(_StylesReportDesign, _CAD_PROTOCOL):
        @property
        def rootComponent(self) -> _StylesReportInventoryRoot: ...

        @property
        def allComponents(self) -> _StylesReportCollection: ...

    class _StylesReportKind(_CAD_PROTOCOL):
        @property
        def objectType(self) -> str: ...


def _styles_report_items(
    collection: "_StylesReportCollection",
) -> list[object]:
    count = collection.count
    items = [collection.item(index) for index in range(count)]
    if collection.count != count or [
        collection.item(index) for index in range(count)
    ] != items:
        raise RuntimeError("Style inventory changed during observation.")
    return items


def _styles_report_unique(
    entities: "_STYLES_REPORT_SEQUENCE[object]", label: str
) -> object:
    unique: list[object] = []
    for entity in entities:
        if not any(entity == other for other in unique):
            unique.append(entity)
    if len(unique) != 1:
        raise ValueError("%s: expected one match, found %d" % (label, len(unique)))
    return unique[0]


def _styles_report_occurrence_candidates(
    root: "_StylesReportInventoryRoot", token: str, path: str
) -> list["_StylesReportOccurrence"]:
    return [
        occurrence
        for item in _styles_report_items(root.allOccurrences)
        for occurrence in [
            _STYLES_REPORT_CAST("_StylesReportOccurrence", item)
        ]
        if occurrence.fullPathName == path and occurrence.entityToken == token
    ]


def _styles_report_kind(entity: "_StylesReportKind") -> str:
    type_name = entity.objectType.split("::")[-1]
    return {
        "Component": "component",
        "BRepBody": "body",
        "BRepFace": "face",
        "Occurrence": "occurrence",
    }.get(type_name, type_name)


def _styles_report_value(
    value: "_StylesReportStyleValue | None",
) -> dict[str, str] | None:
    if value is None:
        return None
    return {"id": value.id, "name": value.name}


def _styles_report_assert_identity(
    doc: "_CadPinDocument",
    design: "_StylesReportIdentityDesign",
    expected_creation_id: str,
) -> None:
    if (
        doc.creationId != expected_creation_id
        or design.parentDocument != doc
    ):
        raise RuntimeError("Pinned document identity changed during style report.")


def _reference_query_scope_body(
    ctx: object, data: "JsonObject"
) -> "tuple[adsk.fusion.Component, adsk.fusion.Occurrence | None, adsk.core.Base]":
    scope = _entity_json_object(data.get("scope", {}), "scope")
    _entity_fields(scope, optional=("component", "occurrence", "body", "feature"))
    if "scope" in data and any(
        key in data for key in ("component", "occurrence")
    ):
        raise ValueError(
            "scope cannot combine with top-level component/occurrence"
        )
    if "feature" in scope:
        raise ValueError("scope body and feature are exclusive")
    _component, _scope_occurrence = _cad_context_scope(
        ctx, scope if "scope" in data else data
    )
    target = _reference_query_context_resolve(
        ctx, _reference_query_target_reference(scope, "body"), "body"
    )
    component = _cad_owner(target)
    if component is None:
        raise ValueError("Body scope has no owning component")
    return (
        component,
        _cad_cast(
            "adsk.fusion.Occurrence | None",
            getattr(target, "assemblyContext", None),
        ),
        target,
    )


def _styles_report_component_ref(
    component: "_StylesReportComponent", root: "_StylesReportComponent"
) -> dict[str, object]:
    if component == root:
        return {"kind": "component", "name": "root"}
    return {
        "token": component.entityToken,
        "kind": "component",
        "name": component.name,
    }


def _styles_report_body_ref(
    body: "_StylesReportBody", root: "_StylesReportComponent"
) -> dict[str, object]:
    return {
        "token": body.entityToken,
        "kind": "body",
        "name": body.name,
        "component": _styles_report_component_ref(body.parentComponent, root),
        **(
            {"occurrence": _styles_report_occurrence_ref(body.assemblyContext, root)}
            if body.assemblyContext is not None
            else {}
        ),
    }


def _styles_report_face_ref(
    face: "_StylesReportFace", root: "_StylesReportComponent"
) -> dict[str, object]:
    body = face.body
    return {
        "token": face.entityToken,
        "kind": "face",
        "name": face.name,
        "component": _styles_report_component_ref(body.parentComponent, root),
        **(
            {"occurrence": _styles_report_occurrence_ref(face.assemblyContext, root)}
            if face.assemblyContext is not None
            else {}
        ),
    }


def _styles_report_occurrence_ref(
    occurrence: "_StylesReportOccurrence", root: "_StylesReportComponent"
) -> dict[str, object]:
    return {
        "token": occurrence.entityToken,
        "kind": "occurrence",
        "name": occurrence.name,
        "component": _styles_report_component_ref(occurrence.component, root),
        "path": occurrence.fullPathName,
    }


def _styles_report_component_row(
    component: "_StylesReportComponent", root: "_StylesReportComponent"
) -> dict[str, object]:
    return {
        "ref": _styles_report_component_ref(component, root),
        "appearance": _styles_report_value(component.appearance),
        "material": _styles_report_value(component.material),
    }


def _styles_report_body_row(
    body: "_StylesReportBody", root: "_StylesReportComponent"
) -> dict[str, object]:
    return {
        "ref": _styles_report_body_ref(body, root),
        "appearance": _styles_report_value(body.appearance),
        "material": _styles_report_value(body.material),
    }


def _styles_report_face_row(
    face: "_StylesReportFace", root: "_StylesReportComponent"
) -> dict[str, object]:
    return {
        "ref": _styles_report_face_ref(face, root),
        "appearance": _styles_report_value(face.appearance),
        "material": _styles_report_value(face.body.material),
    }


def _styles_report_occurrence_row(
    occurrence: "_StylesReportOccurrence", root: "_StylesReportComponent"
) -> dict[str, object]:
    return {
        "ref": _styles_report_occurrence_ref(occurrence, root),
        "appearance": _styles_report_value(occurrence.appearance),
        "material": _styles_report_value(occurrence.component.material),
    }


def _styles_report_inventory(
    design: "_StylesReportInventoryDesign",
) -> tuple[
    list["_StylesReportInventoryComponent"],
    list["_StylesReportInventoryBody"],
    list["_StylesReportFace"],
    list["_StylesReportOccurrence"],
]:
    root = design.rootComponent
    components = [
        _STYLES_REPORT_CAST("_StylesReportInventoryComponent", component)
        for component in _styles_report_items(design.allComponents)
    ]
    bodies: list["_StylesReportInventoryBody"] = []
    faces: list["_StylesReportFace"] = []
    for component in components:
        component_bodies = [
            _STYLES_REPORT_CAST("_StylesReportInventoryBody", body)
            for body in _styles_report_items(component.bRepBodies)
        ]
        bodies.extend(component_bodies)
        for body in component_bodies:
            faces.extend(
                _STYLES_REPORT_CAST("_StylesReportFace", face)
                for face in _styles_report_items(body.faces)
            )
    occurrences = [
        _STYLES_REPORT_CAST("_StylesReportOccurrence", occurrence)
        for occurrence in _styles_report_items(root.allOccurrences)
    ]
    if [
        _STYLES_REPORT_CAST("_StylesReportInventoryComponent", component)
        for component in _styles_report_items(design.allComponents)
    ] != components:
        raise RuntimeError("Component definitions changed during observation.")
    return components, bodies, faces, occurrences


def _styles_report_density_value(value: object) -> str | int | float | bool | None:
    if value is None or isinstance(value, (str, int, float, bool)):
        if isinstance(value, float) and not math.isfinite(value):
            raise ValueError("Material density must be finite.")
        return value
    return str(value)


def _styles_report_density(
    material: "_StylesReportMaterial",
) -> dict[str, object]:
    properties = material.materialProperties
    density: object = None
    if properties is not None:
        values = _styles_report_items(properties)
        density_property = next(
            (
                property_value
                for property_value in (
                    _STYLES_REPORT_CAST("_StylesReportProperty", prop)
                    for prop in values
                )
                if "density" in property_value.name.lower()
            ),
            None,
        )
        if density_property is not None:
            density = density_property.value
            if density_property.value != density:
                raise RuntimeError("Material density changed during observation.")
    return {
        "id": material.id,
        "name": material.name,
        "density": _styles_report_density_value(density),
        "densityMissing": density is None or density == 0,
    }


def _styles_report_analysis(
    design: "_StylesReportStyleDesign",
) -> tuple[
    int,
    int,
    dict[str, dict[str, list[str]]],
    dict[str, dict[str, list[str]]],
    list[dict[str, object]],
]:
    appearances = [
        _STYLES_REPORT_CAST("_StylesReportStyleValue", item)
        for item in _styles_report_items(design.appearances)
    ]
    materials = [
        _STYLES_REPORT_CAST("_StylesReportMaterial", item)
        for item in _styles_report_items(design.materials)
    ]
    duplicate_names: dict[str, dict[str, list[str]]] = {}
    duplicate_ids: dict[str, dict[str, list[str]]] = {}
    for collection, label in (
        (appearances, "appearance"),
        (materials, "material"),
    ):
        by_name: dict[str, list[str]] = {}
        by_id: dict[str, list[str]] = {}
        for item in collection:
            by_name.setdefault(item.name, []).append(item.id)
            by_id.setdefault(item.id, []).append(item.name)
        duplicate_names[label] = {
            name: ids for name, ids in by_name.items() if len(ids) > 1
        }
        duplicate_ids[label] = {
            style_id: names for style_id, names in by_id.items() if len(names) > 1
        }
    density = [_styles_report_density(material) for material in materials]
    return (
        len(appearances),
        len(materials),
        duplicate_names,
        duplicate_ids,
        density,
    )


def _styles_report_finalize(
    doc: "_CadPinDocument",
    root: "_StylesReportComponent",
    rows: list[dict[str, object]],
    definitions: list[dict[str, object]],
    appearance_count: int,
    material_count: int,
    duplicate_names: dict[str, dict[str, list[str]]],
    duplicate_ids: dict[str, dict[str, list[str]]],
    density: list[dict[str, object]],
) -> dict[str, object]:
    warnings = [
        label + " has duplicate names: " + ", ".join(ids)
        for label, duplicates in duplicate_names.items()
        for ids in duplicates.values()
    ]
    warnings.extend(
        label + " has duplicate IDs: " + ", ".join(names)
        for label, duplicates in duplicate_ids.items()
        for names in duplicates.values()
    )
    warnings.extend(
        str(material["name"]) + " has no density property"
        for material in density
        if material["densityMissing"]
    )
    has_duplicates = any(duplicate_names.values()) or any(duplicate_ids.values())
    return {
        "schemaVersion": 1,
        "operation": "styles.report",
        "status": "fail" if has_duplicates else "pass",
        "success": not has_duplicates,
        "documentIdentity": {
            "creationId": doc.creationId,
            "name": doc.name,
        },
        "units": {"length": "cm", "angle": "rad"},
        "frame": {
            "space": "component",
            "component": _styles_report_component_ref(root, root),
        },
        "associativity": "snapshot",
        "warnings": warnings,
        "method": "Public Fusion appearance/material SDK with explicit availability gates (GM29)",
        "limitations": [
            "Appearance and physical material are separate properties; assigning one never implies the other.",
            "A face override can mask a body style; inspect the concrete entity, not an assumed effective style.",
            "A missing density or coating is reported, never fabricated; measure mass separately.",
            "A duplicate name/ID is reported, not assumed equivalent.",
            "A missing density is reported, never replaced with a default.",
        ],
        "provenance": {"requirement": "GM29", "source": "docs/APPEARANCES.md"},
        "affected": [],
        "dependencies": "Direct native property read; no automatic recompute.",
        "result": {
            "styles": rows,
            "count": len(rows),
            "definitions": definitions,
            "appearanceCount": appearance_count,
            "materialCount": material_count,
            "duplicateNames": duplicate_names,
            "duplicateIds": duplicate_ids,
            "density": density,
        },
    }
