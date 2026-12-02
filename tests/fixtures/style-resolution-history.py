# Frozen behavioral oracle based on fmcad d4d5b6d127a89b9b05b325f235b4a56e478176ab.
# The helpers preserve source selection, equality deduplication, precedence and
# warning behavior from assets/cad/core.py and runtime/python/fmcad.
def _cad_items(collection):
    if isinstance(collection, (list, tuple)):
        return list(collection)
    return [collection.item(index) for index in range(collection.count)]


def _cad_unique(entities, label):
    unique = []
    for entity in entities:
        if not any(entity == other for other in unique):
            unique.append(entity)
    if len(unique) != 1:
        raise ValueError("%s: expected one match, found %d" % (label, len(unique)))
    return unique[0]


def _cad_dedup(entities):
    unique = []
    for entity in entities:
        if not any(entity == other for other in unique):
            unique.append(entity)
    return unique


def _cad_style_is_design_local(item, collection):
    return any(item == other for other in _cad_items(collection))


def _cad_style_resolve(matches, label, local_collection, style_id):
    candidates = _cad_dedup(matches)
    if not candidates:
        raise ValueError("%s: no match" % label)
    all_candidates = candidates
    precedence = "unique" if len(candidates) == 1 else "collection-order"
    if len(candidates) > 1:
        design_local = [
            item for item in candidates if _cad_style_is_design_local(item, local_collection)
        ]
        if design_local:
            candidates = design_local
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
        "candidates": [{"id": item.id, "name": item.name} for item in all_candidates],
        "ambiguous": len(all_candidates) > 1,
        "precedence": precedence,
    }


def _style_collection(ctx, kind, library=None):
    source = ctx.design
    if library is not None:
        if not isinstance(library, str) or not library:
            raise ValueError("library must be an exact loaded library ID")
        source = _cad_unique(
            [
                value
                for value in _cad_items(ctx.app.materialLibraries)
                if value.id == library
            ],
            "Loaded library ID",
        )
    if kind == "appearance":
        collection = source.appearances
    else:
        collection = source.materials
    return source, collection


def _style_resolve(ctx, kind, style_id, collection):
    local_collection = ctx.design.materials
    selected, resolution = _cad_style_resolve(
        [
            value
            for value in _cad_items(collection)
            if value.id == style_id
        ],
        kind + " ID",
        local_collection,
        style_id,
    )
    return selected, _cad_cast("_StyleResolutionInfo", resolution)


def _style_resolution_warning(kind, style_id, resolution):
    if not resolution["ambiguous"]:
        return None
    return (
        "%s ID %r is not unique; deterministically resolved to %r "
        "(precedence %s) among %d candidates"
        % (
            kind,
            style_id,
            resolution["selected"]["name"],
            resolution["precedence"],
            len(resolution["candidates"]),
        )
    )
