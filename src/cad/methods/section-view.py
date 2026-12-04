"""Create a real section analysis, toggle one, or delegate helper-plane creation."""


def _section_view_fields(
    data: "JsonObject",
    required: tuple[str, ...],
    optional: tuple[str, ...] = (),
) -> None:
    missing = set(required) - data.keys()
    unknown = data.keys() - set(required) - set(optional)
    if missing or unknown:
        raise ValueError(
            "Missing inputs: %s; unsupported inputs: %s"
            % (sorted(missing), sorted(unknown))
        )


def _section_view_name(value: object) -> str:
    if not isinstance(value, str) or not value.strip():
        raise ValueError("name must be nonempty")
    return value


def _section_view_apply_visibility(
    serialize: "Callable[[adsk.core.Base], JsonRecord]",
    analyses: "adsk.fusion.Analyses",
    section: "adsk.fusion.SectionAnalysis",
    visible: bool,
) -> "JsonRecord":
    before = {
        "section": section.isLightBulbOn,
        "analyses": analyses.isLightBulbOn,
    }
    section.isLightBulbOn = visible
    return {
        "representation": "real section analysis",
        "ref": serialize(section),
        "previousVisibility": before,
        "isVisible": section.isVisible,
        "limitations": [
            "If the Analyses folder is hidden, enable it in the browser to see this section."
        ],
    }


def _section_view_create(
    ctx: "CadRootExpressionContext",
    design: "adsk.fusion.Design",
    resolve: "Callable[[object], CadEntity]",
    data: "JsonObject",
) -> "JsonRecord":
    _section_view_fields(
        data, ("mode", "name"), ("plane", "offset", "visible")
    )
    mode = data["mode"]
    name = _section_view_name(data["name"])
    if mode != "create":
        raise ValueError("section.view create handler requires mode=create")
    _section_view_fields(
        data, ("mode", "name", "plane"), ("offset", "visible")
    )
    if not hasattr(design, "analyses") or not hasattr(
        design.analyses, "sectionAnalyses"
    ):
        raise ValueError(
            "Installed API cannot access sections; update Fusion or use Inspect > Section Analysis in the UI"
        )
    analyses = design.analyses
    sections = analyses.sectionAnalyses
    if not hasattr(sections, "createInput") or not hasattr(sections, "add"):
        raise ValueError(
            "Installed API cannot create sections; update Fusion or create one via Inspect > Section Analysis, then use show"
        )
    if any(section.name == name for section in _cad_items(sections)):
        raise ValueError("Section name already exists")
    visible = data.get("visible", True)
    if type(visible) is not bool:
        raise ValueError("visible must be boolean")
    plane = resolve(data["plane"])
    if _cad_kind(plane) not in ("plane", "face"):
        raise ValueError(
            "Section plane must be a construction plane or planar face"
        )
    section_input = _cad_require_result(
        sections.createInput(plane, ctx.length(data.get("offset", "0 mm"))),
        "Define real section",
    )
    section = _cad_require_result(
        sections.add(section_input), "Create real section"
    )
    section.name = name
    ctx.ref(section)
    return _section_view_apply_visibility(
        ctx.ref, analyses, section, visible
    )


def _section_view_toggle(
    ctx: "CadContext", data: "JsonObject", visible: bool
) -> "JsonRecord":
    _section_view_fields(
        data, ("mode", "name"), ("plane", "offset", "visible")
    )
    mode = data["mode"]
    name = _section_view_name(data["name"])
    if mode not in ("show", "hide"):
        raise ValueError(
            "section.view toggle handler requires mode=show or mode=hide"
        )
    _section_view_fields(data, ("mode", "name"))
    if not hasattr(ctx.design, "analyses") or not hasattr(
        ctx.design.analyses, "sectionAnalyses"
    ):
        raise ValueError(
            "Installed API cannot access sections; update Fusion or use Inspect > Section Analysis in the UI"
        )
    analyses = ctx.design.analyses
    sections = analyses.sectionAnalyses
    section = _cad_unique(
        [candidate for candidate in _cad_items(sections) if candidate.name == name],
        "Section name",
    )
    return _section_view_apply_visibility(
        ctx.ref, analyses, section, visible
    )


def _section_view_helper(
    ctx: "_DatumPlaneOffsetContext",
    data: "JsonObject",
    datum_plane: "Callable[[_DatumPlaneOffsetContext, JsonObject, str], JsonRecord]",
    reference_kind: str,
) -> "JsonRecord":
    _section_view_fields(
        data, ("mode", "name"), ("plane", "offset", "visible")
    )
    mode = data["mode"]
    name = _section_view_name(data["name"])
    if mode != "helper":
        raise ValueError("section.view helper handler requires mode=helper")
    _section_view_fields(data, ("mode", "name", "plane", "offset"))
    entity = datum_plane(
        ctx,
        {"name": name, "plane": data["plane"], "offset": data["offset"]},
        reference_kind,
    )
    return {
        "representation": "construction plane helper, NOT a clipping section",
        "entity": entity,
    }
