from typing import TYPE_CHECKING as _APPEARANCE_CREATE_TYPE_CHECKING


if _APPEARANCE_CREATE_TYPE_CHECKING:
    class _AppearanceCreateProperty(_CAD_PROTOCOL):
        @property
        def id(self) -> str: ...

        @property
        def name(self) -> str: ...

        @property
        def isReadOnly(self) -> bool: ...

    class _AppearanceCreateProperties(_CAD_PROTOCOL):
        @property
        def count(self) -> int: ...

        def item(self, index: int, /) -> _AppearanceCreateProperty: ...

    class _AppearanceCreateAppearance(_CAD_PROTOCOL):
        @property
        def id(self) -> str: ...

        @property
        def name(self) -> str: ...

        @property
        def appearanceProperties(
            self,
        ) -> "_AppearanceCreateProperties | None": ...

    class _AppearanceCreateCollection(_CAD_PROTOCOL):
        @property
        def count(self) -> int: ...

        def item(
            self, index: int, /
        ) -> "_AppearanceCreateAppearance": ...

        def addByCopy(
            self, appearance: "_AppearanceCreateAppearance", name: str, /
        ) -> "_AppearanceCreateAppearance | None": ...

    class _AppearanceCreateDesign(_CAD_PROTOCOL):
        @property
        def appearances(self) -> _AppearanceCreateCollection: ...

    class _AppearanceCreatePropertyCaster(_CAD_PROTOCOL):
        def cast(self, arg: object, /) -> object | None: ...

    class _AppearanceCreatePropertyValue(_CAD_PROTOCOL):
        @property
        def value(self) -> object: ...

    class _AppearanceCreatePropertyUnits(_CAD_PROTOCOL):
        @property
        def units(self) -> str: ...

    class _AppearanceCreatePropertyTextureFlags(_CAD_PROTOCOL):
        @property
        def hasConnectedTexture(self) -> bool: ...

        @property
        def hasLimits(self) -> bool: ...

    class _AppearanceCreateColorValue(_CAD_PROTOCOL):
        @property
        def red(self) -> int: ...

        @property
        def green(self) -> int: ...

        @property
        def blue(self) -> int: ...

        @property
        def opacity(self) -> int: ...

    class _AppearanceCreateTypedValue(_CAD_PROTOCOL):
        @property
        def objectType(self) -> str: ...

        @property
        def x(self) -> float: ...

        @property
        def y(self) -> float: ...

        @property
        def z(self) -> float: ...

    class _AppearanceCreateNamedValue(_CAD_PROTOCOL):
        @property
        def name(self) -> str: ...

        @property
        def value(self) -> object: ...

    class _AppearanceCreateLibrary(_CAD_PROTOCOL):
        @property
        def id(self) -> str: ...

        @property
        def appearances(self) -> _AppearanceCreateCollection: ...

    class _AppearanceCreateLibraries(_CAD_PROTOCOL):
        @property
        def count(self) -> int: ...

        def item(self, index: int, /) -> _AppearanceCreateLibrary: ...

    class _AppearanceCreateAdder(_CAD_PROTOCOL):
        def add(
            self, name: str, surface_type: object, /
        ) -> _AppearanceCreateAppearance | None: ...


import math as _appearance_create_math


def _appearance_create_name_guard(
    collection: "_AppearanceCreateCollection", name: str
) -> None:
    if any(
        collection.item(index).name == name
        for index in range(collection.count)
    ):
        raise ValueError(
            "Appearance name already exists in the Design; copy/edit the existing resource"
        )


def _appearance_create_value(
    value: "_AppearanceCreateAppearance",
) -> dict[str, str]:
    return {"id": value.id, "name": value.name}


def _appearance_create_property_type(prop: object) -> str:
    for name in (
        "FloatProperty",
        "IntegerProperty",
        "BooleanProperty",
        "StringProperty",
        "ColorProperty",
        "ChoiceProperty",
        "AppearanceTextureProperty",
    ):
        cls_value = getattr(adsk.core, name, None)
        if cls_value is not None:
            caster = _cad_document_cast(
                "_AppearanceCreatePropertyCaster", cls_value
            )
            if caster.cast(prop) is not None:
                return name
    return "Property"


def _appearance_create_property_value(value: object) -> object:
    if value is None:
        return None
    if hasattr(value, "red") and hasattr(value, "green") and hasattr(value, "blue"):
        color = _cad_document_cast("_AppearanceCreateColorValue", value)
        opacity = _cad_document_cast(int, getattr(value, "opacity", 255))
        return {
            "color": [
                int(color.red),
                int(color.green),
                int(color.blue),
                int(opacity),
            ]
        }
    if hasattr(value, "objectType"):
        typed_value = _cad_document_cast("_AppearanceCreateTypedValue", value)
        kind = typed_value.objectType.split("::")[-1]
        if kind in ("Point3D", "Vector3D"):
            return {
                "type": kind,
                "xyz": [
                    float(typed_value.x),
                    float(typed_value.y),
                    float(typed_value.z),
                ],
            }
    if isinstance(value, bool):
        return value
    if isinstance(value, (int, float)) and _appearance_create_math.isfinite(value):
        return value
    if isinstance(value, str):
        return value
    if hasattr(value, "name") and hasattr(value, "value"):
        named_value = _cad_document_cast("_AppearanceCreateNamedValue", value)
        return {"name": named_value.name, "value": named_value.value}
    return str(value)


def _appearance_create_property_info(prop: object) -> dict[str, object]:
    typed_prop = _cad_document_cast("_AppearanceCreateProperty", prop)
    info: dict[str, object] = {
        "id": typed_prop.id,
        "name": typed_prop.name,
        "isReadOnly": typed_prop.isReadOnly,
        "type": _appearance_create_property_type(prop),
    }
    if hasattr(type(prop), "units"):
        try:
            units = _cad_document_cast("_AppearanceCreatePropertyUnits", prop)
            info["units"] = units.units
        except Exception:
            info["units"] = "unknown"
    if hasattr(prop, "value"):
        value = _cad_document_cast("_AppearanceCreatePropertyValue", prop)
        info["value"] = _appearance_create_property_value(value.value)
    if hasattr(prop, "hasConnectedTexture"):
        flags = _cad_document_cast(
            "_AppearanceCreatePropertyTextureFlags", prop
        )
        info["hasConnectedTexture"] = flags.hasConnectedTexture
    if hasattr(prop, "hasLimits"):
        flags = _cad_document_cast(
            "_AppearanceCreatePropertyTextureFlags", prop
        )
        info["hasLimits"] = flags.hasLimits
    return info


def _appearance_create_properties(
    item: "_AppearanceCreateAppearance",
) -> list[dict[str, object]]:
    collection = getattr(item, "appearanceProperties", None)
    if collection is None:
        return []
    properties = _cad_document_cast("_AppearanceCreateProperties", collection)
    return [
        _appearance_create_property_info(properties.item(index))
        for index in range(properties.count)
    ]


def _appearance_create_require_result(
    result: object, operation: str
) -> "_AppearanceCreateAppearance":
    if result is None or result is False:
        raise RuntimeError(
            operation + " failed; inspect the document for partial changes"
        )
    return _cad_document_cast("_AppearanceCreateAppearance", result)


def _appearance_create_resolve(
    collection: "_AppearanceCreateCollection",
    local_collection: "_AppearanceCreateCollection",
    style_id: str,
) -> "tuple[_AppearanceCreateAppearance, dict[str, object]]":
    candidates: list[_AppearanceCreateAppearance] = []
    for index in range(collection.count):
        item = collection.item(index)
        if item.id == style_id and not any(item == other for other in candidates):
            candidates.append(item)
    if not candidates:
        raise ValueError("appearance ID: no match")

    all_candidates = candidates
    precedence = "unique" if len(candidates) == 1 else "collection-order"
    if len(candidates) > 1:
        design_local = [
            item
            for item in candidates
            if any(
                item == local_collection.item(index)
                for index in range(local_collection.count)
            )
        ]
        if design_local:
            candidates = design_local
            precedence = "design-local"
        if len(candidates) > 1:
            canonical = [item for item in candidates if item.name == style_id]
            if len(canonical) == 1:
                candidates = canonical
                precedence = "canonical-name"
            else:
                precedence = "collection-order"

    selected = candidates[0]
    return selected, {
        "selected": _appearance_create_value(selected),
        "candidates": [
            _appearance_create_value(item) for item in all_candidates
        ],
        "ambiguous": len(all_candidates) > 1,
        "precedence": precedence,
    }


def _appearance_create_library_source(
    app: object, library_id: str
) -> "_AppearanceCreateLibrary":
    libraries = _cad_document_cast(
        "_AppearanceCreateLibraries", getattr(app, "materialLibraries")
    )
    matches: list[_AppearanceCreateLibrary] = []
    for index in range(libraries.count):
        library = libraries.item(index)
        if library.id == library_id:
            matches.append(library)
    if len(matches) != 1:
        raise ValueError(
            "Loaded library ID: expected one match, found %d" % len(matches)
        )
    return matches[0]


def _appearance_create_copy_design(
    design: "_AppearanceCreateDesign", name: str, style_id: str
) -> "tuple[_AppearanceCreateAppearance, dict[str, object]]":
    local = design.appearances
    selected, resolution = _appearance_create_resolve(local, local, style_id)
    created = _appearance_create_require_result(
        local.addByCopy(selected, name), "Copy appearance"
    )
    return created, resolution


def _appearance_create_copy_library(
    app: object,
    design: "_AppearanceCreateDesign",
    name: str,
    style_id: str,
    library_id: str,
) -> "tuple[_AppearanceCreateAppearance, dict[str, object]]":
    local = design.appearances
    if any(
        local.item(index).id == style_id for index in range(local.count)
    ):
        raise ValueError(
            "Design-local ID/name collision: no equivalence assumed; select the local id without library"
        )
    library = _appearance_create_library_source(app, library_id)
    selected, resolution = _appearance_create_resolve(
        library.appearances, local, style_id
    )
    created = _appearance_create_require_result(
        local.addByCopy(selected, name), "Copy appearance"
    )
    return created, resolution


def _appearance_create_neutral(
    design: "_AppearanceCreateDesign", name: str, surface_name: str
) -> "_AppearanceCreateAppearance":
    local = design.appearances
    if not hasattr(local, "add"):
        raise ValueError(
            "Installed SDK cannot create a neutral appearance; pass id/library to copy an existing one"
        )
    surface_types = _cad_document_cast(
        "object", getattr(adsk.core, "AppearanceSurfaceTypes")
    )
    surface_type = _cad_document_cast(
        "object", getattr(surface_types, surface_name)
    )
    adder = _cad_document_cast("_AppearanceCreateAdder", local)
    return _appearance_create_require_result(
        adder.add(name, surface_type), "Create appearance"
    )


def _appearance_create_copy_result(
    created: "_AppearanceCreateAppearance",
    style_id: str,
    library_id: str | None,
    resolution: "dict[str, object]",
) -> dict[str, object]:
    value = _appearance_create_value(created)
    result: dict[str, object] = {
        "created": value,
        "requested": {"id": style_id, "library": library_id},
        "id": created.id,
        "copiedFrom": style_id,
        "properties": _appearance_create_properties(created) or [],
        "resolution": resolution,
        "limitations": [
            "Appearances.add is a preview feature and the returned copy is design-local; verify in the UI."
        ],
        "affected": [
            {
                "ref": {"kind": "appearance", "id": created.id},
                "before": None,
                "after": value,
            }
        ],
    }
    if _cad_document_cast(bool, resolution["ambiguous"]):
        selected = _cad_document_cast(
            "dict[str, str]", resolution["selected"]
        )
        candidates = _cad_document_cast(
            "list[dict[str, str]]", resolution["candidates"]
        )
        precedence = _cad_document_cast(str, resolution["precedence"])
        result["warnings"] = [
            "appearance ID %r is not unique; deterministically resolved to %r (precedence %s) among %d candidates"
            % (style_id, selected["name"], precedence, len(candidates))
        ]
    return result


def _appearance_create_neutral_result(
    created: "_AppearanceCreateAppearance",
) -> dict[str, object]:
    value = _appearance_create_value(created)
    return {
        "created": value,
        "requested": {"id": None, "library": None},
        "id": created.id,
        "copiedFrom": None,
        "properties": _appearance_create_properties(created) or [],
        "resolution": None,
        "limitations": [
            "Appearances.add is a preview feature and the returned copy is design-local; verify in the UI."
        ],
        "affected": [
            {
                "ref": {"kind": "appearance", "id": created.id},
                "before": None,
                "after": value,
            }
        ],
    }
