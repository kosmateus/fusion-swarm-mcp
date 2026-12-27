from typing import TYPE_CHECKING as _APPEARANCE_ASSIGN_TYPE_CHECKING


if _APPEARANCE_ASSIGN_TYPE_CHECKING:
    class _AppearanceAssignStyle(_CAD_PROTOCOL):
        @property
        def id(self) -> str: ...

        @property
        def name(self) -> str: ...


def _appearance_assign_reference(
    ctx: "CadContext", entity: "adsk.core.Base"
) -> "JsonRecord":
    if entity == ctx.root:
        return {"kind": "component", "name": "root"}
    kind = _cad_kind(entity)
    if kind not in ("component", "body", "face", "occurrence"):
        raise ValueError(
            "Appearance references only support Component, BRepBody, BRepFace, or Occurrence"
        )
    result: JsonRecord = {
        "token": _cad_cast("str | None", getattr(entity, "entityToken", None)),
        "kind": kind,
        "name": _cad_cast("str | None", getattr(entity, "name", None)),
    }
    owner = _cad_owner(entity)
    if owner is not None and owner != entity:
        result["component"] = ctx.ref(owner)
    if kind == "occurrence":
        result["path"] = _cad_cast(
            "adsk.fusion.Occurrence", entity
        ).fullPathName
    return result


def _appearance_assign_style_value(
    value: "_AppearanceAssignStyle | None",
) -> "dict[str, str] | None":
    return {"id": value.id, "name": value.name} if value is not None else None


def _appearance_assign_items(
    collection: "_CadItemCollection[_AppearanceAssignStyle]",
) -> "list[_AppearanceAssignStyle]":
    return [collection.item(index) for index in range(collection.count)]


def _appearance_assign_deduplicate(
    items: "list[_AppearanceAssignStyle]",
) -> "list[_AppearanceAssignStyle]":
    unique: list[_AppearanceAssignStyle] = []
    for item in items:
        if not any(item == other for other in unique):
            unique.append(item)
    return unique


def _appearance_assign_style_resolve(
    matches: "list[_AppearanceAssignStyle]",
    local_collection: "_CadItemCollection[_AppearanceAssignStyle]",
    style_id: str,
) -> "tuple[_AppearanceAssignStyle, JsonRecord]":
    candidates = _appearance_assign_deduplicate(matches)
    if not candidates:
        raise ValueError("appearance ID: no match")
    all_candidates = candidates
    precedence = "unique" if len(candidates) == 1 else "collection-order"
    if len(candidates) > 1:
        local_styles = _appearance_assign_items(local_collection)
        local = [
            item
            for item in candidates
            if any(item == local_item for local_item in local_styles)
        ]
        if local:
            candidates = local
            precedence = "design-local"
        if len(candidates) > 1:
            canonical = [
                item for item in candidates if getattr(item, "name", None) == style_id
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


def _appearance_assign_local_style(
    ctx: "CadContext", style_id: str
) -> "tuple[adsk.core.Appearance, JsonRecord]":
    candidates = [
        style
        for style in _appearance_assign_items(ctx.design.appearances)
        if style.id == style_id
    ]
    item, resolution = _appearance_assign_style_resolve(
        candidates, ctx.design.appearances, style_id
    )
    return _cad_cast("adsk.core.Appearance", item), resolution


def _appearance_assign_library_style(
    app: "adsk.core.Application",
    ctx: "CadContext",
    style_id: str,
    library_id: str,
) -> "tuple[adsk.core.Appearance, JsonRecord]":
    libraries = [
        item
        for item in _appearance_assign_items(app.materialLibraries)
        if item.id == library_id
    ]
    if len(libraries) != 1:
        raise ValueError(
            "Loaded library ID: expected one match, found %d" % len(libraries)
        )
    library = _cad_cast("adsk.core.MaterialLibrary", libraries[0])
    candidates = [
        style
        for style in _appearance_assign_items(library.appearances)
        if style.id == style_id
    ]
    item, resolution = _appearance_assign_style_resolve(
        candidates, ctx.design.appearances, style_id
    )
    local_styles = _appearance_assign_items(ctx.design.appearances)
    if any(
        style.id == item.id or style.name == item.name for style in local_styles
    ):
        raise ValueError(
            "Design-local ID/name collision: no equivalence assumed. Use appearance.list and explicitly select the local id without library; nothing was copied or assigned"
        )
    return _cad_cast("adsk.core.Appearance", item), resolution


def _appearance_assign_local_copy(
    _ctx: "CadContext", item: "adsk.core.Appearance", _has_targets: bool
) -> "tuple[adsk.core.Appearance, JsonRecord | None]":
    return item, None


def _appearance_assign_library_copy(
    ctx: "CadContext", item: "adsk.core.Appearance", has_targets: bool
) -> "tuple[adsk.core.Appearance, JsonRecord | None]":
    if not has_targets:
        return item, None
    copied = _cad_require_result(
        ctx.design.appearances.addByCopy(item, item.name),
        "Copy appearance",
    )
    return copied, _cad_cast(
        "JsonRecord | None", _appearance_assign_style_value(copied)
    )


def _appearance_assign_targets_from_groups(
    ctx: "CadContext",
    selected: "list[CadEntity]",
    groups: "list[list[CadEntity]]",
) -> "tuple[list[CadEntity], list[JsonRecord]]":
    entities: list[CadEntity] = []
    mappings: list[JsonRecord] = []
    for selected_entity, targets in zip(selected, groups):
        if not getattr(selected_entity, "isValid", True):
            raise ValueError("Style targets must be valid persistent entities")
        for entity in targets:
            entity_kind = _cad_kind(entity)
            if entity_kind not in ("component", "body", "face", "occurrence"):
                raise ValueError(
                    "Appearance requires Component, BRepBody, BRepFace, or Occurrence"
                )
            body = (
                _cad_cast("adsk.fusion.BRepFace", entity).body
                if entity_kind == "face"
                else entity
            )
            if getattr(body, "isTransient", False) or not getattr(
                entity, "isValid", True
            ):
                raise ValueError("Style targets must be valid persistent entities")
            native = getattr(entity, "nativeObject", None)
            if getattr(entity, "assemblyContext", None) is not None or (
                native is not None and native != entity
            ):
                raise ValueError(
                    "Proxy mutation is unsupported; select the native definition, or a native occurrence for an instance appearance"
                )
            if not hasattr(entity, "appearance"):
                raise ValueError("Installed API lacks writable appearance for selected target")
            if entity not in entities:
                entities.append(entity)
        mappings.append(
            {
                "selected": ctx.ref(selected_entity),
                "scope": "component-body-cascade"
                if _cad_kind(selected_entity) == "component"
                else "instance"
                if _cad_kind(selected_entity) == "occurrence"
                else "definition",
                "targets": [ctx.ref(entity) for entity in targets],
                "count": len(targets),
            }
        )
    return entities, mappings


def _appearance_assign_target_groups_direct(
    selected: "list[CadEntity]",
) -> "list[list[CadEntity]]":
    groups: list[list[CadEntity]] = []
    for selected_entity in selected:
        if _cad_kind(selected_entity) == "component":
            component = _cad_cast("adsk.fusion.Component", selected_entity)
            groups.append(_cad_cast("list[CadEntity]", _cad_items(component.bRepBodies)))
        else:
            groups.append([selected_entity])
    return groups


def _appearance_assign_target_groups_children(
    selected: "list[CadEntity]"
) -> "list[list[CadEntity]]":
    groups: list[list[CadEntity]] = []
    for selected_entity in selected:
        if _cad_kind(selected_entity) != "component":
            groups.append([selected_entity])
            continue
        components = [_cad_cast("adsk.fusion.Component", selected_entity)]
        for component in components:
            for occurrence in _cad_items(component.occurrences):
                if occurrence.component not in components:
                    components.append(occurrence.component)
        groups.append(
            [
                body
                for component in components
                for body in _cad_items(component.bRepBodies)
            ]
        )
    return groups


def _appearance_assign_require_component(selected: "list[CadEntity]") -> None:
    if not any(_cad_kind(entity) == "component" for entity in selected):
        raise ValueError(
            "includeChildren applies only to component definition selections"
        )


def _appearance_assign_targets_direct(
    ctx: "CadContext", selected: "list[CadEntity]"
) -> "tuple[list[CadEntity], list[JsonRecord]]":
    return _appearance_assign_targets_from_groups(
        ctx, selected, _appearance_assign_target_groups_direct(selected)
    )


def _appearance_assign_targets_direct_component(
    ctx: "CadContext", selected: "list[CadEntity]"
) -> "tuple[list[CadEntity], list[JsonRecord]]":
    _appearance_assign_require_component(selected)
    return _appearance_assign_targets_direct(ctx, selected)


def _appearance_assign_targets_children_component(
    ctx: "CadContext", selected: "list[CadEntity]"
) -> "tuple[list[CadEntity], list[JsonRecord]]":
    _appearance_assign_require_component(selected)
    return _appearance_assign_targets_from_groups(
        ctx, selected, _appearance_assign_target_groups_children(selected)
    )


def _appearance_assign_state(
    ctx: "CadContext", entity: "CadEntity"
) -> "JsonRecord":
    appearance = _cad_cast(
        "adsk.core.Appearance | None", getattr(entity, "appearance", None)
    )
    owner = _cad_owner(entity)
    return {
        "ref": ctx.ref(entity),
        "scope": "instance" if _cad_kind(entity) == "occurrence" else "definition",
        "definition": ctx.ref(owner) if owner is not None else None,
        "appearance": _appearance_assign_style_value(appearance),
    }


def appearance_assign(
    ctx: "CadContext",
    entities: "list[CadEntity]",
    mappings: "list[JsonRecord]",
    item: "adsk.core.Appearance",
    resolution: "JsonRecord",
    copy_style: "Callable[[CadContext, adsk.core.Appearance, bool], tuple[adsk.core.Appearance, JsonRecord | None]]",
    style_id: str,
    include_children: bool,
    library_id: "str | None",
) -> "JsonRecord":
    definitions: list["adsk.fusion.Component"] = []
    for entity in entities:
        owner = _cad_owner(entity)
        if (
            _cad_kind(entity) != "occurrence"
            and owner is not None
            and owner not in definitions
        ):
            definitions.append(owner)

    observed: list[CadEntity] = list(entities)
    for entity in list(observed):
        if _cad_kind(entity) == "body" and hasattr(entity, "faces"):
            body = _cad_cast("adsk.fusion.BRepBody", entity)
            for face in _cad_items(body.faces):
                if face not in observed:
                    observed.append(face)
    for occurrence in _cad_items(ctx.root.allOccurrences):
        if occurrence.component in definitions and occurrence not in observed:
            observed.append(occurrence)
    before = [_appearance_assign_state(ctx, entity) for entity in observed]

    result: JsonRecord = {
        "kind": "appearance",
        "action": "assign",
        "count": len(entities),
        "mapping": mappings,
        "affectedDefinitions": [ctx.ref(entity) for entity in definitions],
        "affectedDefinitionCount": len(definitions),
        "includeChildren": include_children,
        "atomic": False,
        "limitations": [
            "Appearance is visual only: no physical material or coating thickness is assigned.",
            "Definition changes are shared by all occurrences. Existing face and occurrence overrides are not cleared unless explicitly selected.",
            "Component appearance expands to current direct BRepBodies, not a component appearance property or future bodies.",
            "Prevalidation is not a transaction; runtime failures may leave copied styles or earlier assignments. No automatic rollback.",
        ],
        "requested": {"id": style_id, "library": library_id},
        "copiedStyle": None,
        "resolution": resolution,
    }
    if resolution["ambiguous"] is True:
        selected_resolution = _cad_cast("JsonRecord", resolution["selected"])
        candidate_resolutions = _cad_cast(
            "list[JsonRecord]", resolution["candidates"]
        )
        result["warnings"] = [
            "appearance ID %r is not unique; deterministically resolved to %r (precedence %s) among %d candidates"
            % (
                style_id,
                selected_resolution["name"],
                resolution["precedence"],
                len(candidate_resolutions),
            )
        ]

    try:
        item, copied_style = copy_style(ctx, item, bool(entities))
        result["copiedStyle"] = copied_style
        for entity in entities:
            _cad_cast(
                "adsk.fusion.BRepBody | adsk.fusion.BRepFace | adsk.fusion.Occurrence",
                entity,
            ).appearance = item
    except Exception as error:
        result["error"] = str(error)
        result["affected"] = [
            {
                "ref": ctx.ref(entity),
                "before": before_state,
                "after": _appearance_assign_state(ctx, entity),
            }
            for entity, before_state in zip(observed, before)
        ]
        raise RuntimeError(
            "Style operation failed without rollback: " + json.dumps(result)
        ) from error

    result["affected"] = [
        {
            "ref": ctx.ref(entity),
            "before": before_state,
            "after": _appearance_assign_state(ctx, entity),
        }
        for entity, before_state in zip(observed, before)
    ]
    affected_rows = _cad_cast("list[JsonRecord]", result["affected"])
    result["items"] = [row["after"] for row in affected_rows]
    result.update(
        id=item.id,
        assigned=[ctx.ref(entity) for entity in entities],
        previous=[
            {
                "ref": row["ref"],
                "id": _cad_cast("JsonRecord", row["appearance"])["id"]
                if row["appearance"] is not None
                else None,
            }
            for row in before[: len(entities)]
        ],
    )
    return result
