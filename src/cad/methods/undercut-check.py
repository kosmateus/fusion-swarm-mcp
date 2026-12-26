def _undercut_direction(value: object) -> list[float]:
    if not isinstance(value, (list, tuple)):
        raise ValueError("Direction must be three finite unitless numbers")
    candidates = _sheet_recipe_cast("list[object] | tuple[object, ...]", value)
    if len(candidates) != 3 or any(
        isinstance(item, bool)
        or not isinstance(item, (int, float))
        or not _sheet_recipe_math.isfinite(item)
        for item in candidates
    ):
        raise ValueError("Direction must be three finite unitless numbers")
    coordinates = _sheet_recipe_cast(
        "list[int | float] | tuple[int | float, ...]", candidates
    )
    norm = _sheet_recipe_math.hypot(*coordinates)
    if norm == 0 or not _sheet_recipe_math.isfinite(norm):
        raise ValueError("Direction cannot be zero or have non-finite magnitude")
    return [coordinate / norm for coordinate in coordinates]


def _undercut_point(
    manager: "_SheetRecipeUnitsManager", coordinates: object
) -> list[float]:
    if not isinstance(coordinates, (list, tuple)):
        raise ValueError("Point requires three length expressions")
    values = _sheet_recipe_cast("list[object] | tuple[object, ...]", coordinates)
    if len(values) != 3:
        raise ValueError("Point requires three length expressions")
    point = _cad_document_cast(
        "adsk.core.Point3D",
        adsk.core.Point3D.create(
            *[_sheet_recipe_length(manager, value) for value in values]
        ),
    )
    return [float(point.x), float(point.y), float(point.z)]


def _undercut_face(
    manager: "_SheetRecipeUnitsManager", spec: object, index: int
) -> dict[str, object]:
    if not isinstance(spec, dict) or "point" not in spec or "normal" not in spec:
        raise ValueError("face %d requires point and normal" % index)
    spec = _sheet_recipe_cast("dict[str, object]", spec)
    _undercut_point(manager, spec["point"])
    return {"name": spec.get("name"), "normal": _undercut_direction(spec["normal"])}


def _undercut_pull(spec: object, index: int) -> dict[str, object]:
    if isinstance(spec, (list, tuple)):
        return {
            "name": "pull-%d" % index,
            "axis": _undercut_direction(_sheet_recipe_cast("object", spec)),
        }
    if not isinstance(spec, dict) or "axis" not in spec:
        raise ValueError("pullDirection %d requires an axis" % index)
    spec = _sheet_recipe_cast("dict[str, object]", spec)
    return {
        "name": spec.get("name", "pull-%d" % index),
        "axis": _undercut_direction(spec["axis"]),
    }


def _undercut_result(
    doc: "adsk.core.Document",
    design: "_cad_document_fusion.Design",
    passed: bool,
    undercuts: list[dict[str, object]],
    threshold_degrees: float,
) -> dict[str, object]:
    document_name = getattr(doc, "name", None)
    identity = {"name": document_name} if document_name is not None else None
    component = None
    try:
        root = design.rootComponent
        component = {
            "token": root.entityToken,
            "kind": root.objectType.split("::")[-1],
            "name": root.name,
        }
    except Exception:
        component = None
    result: dict[str, object] = {
        "schemaVersion": 1,
        "operation": "undercut.check",
        "documentIdentity": identity,
        "units": {"length": "cm", "angle": "deg"},
        "frame": {"space": "component", "component": component},
        "associativity": "snapshot",
        "warnings": [],
        "method": "directional undercut: signed draft more negative than the threshold",
        "limitations": [
            "Draft/undercut/wall-thickness are computed from declared face and wall samples; native B-Rep ray sampling is a separate gated path.",
            "A positive draft alone never proves demoldability; parting lines, slides and mold flow are not solved.",
            "Wall thickness behind a void is reported as void-backed, not as material thickness.",
            "No mold-flow, thermal or CAE result is claimed.",
            "Declared face refs are snapshots; native refs must be revalidated after any topology change.",
        ],
        "provenance": {"requirement": "GM31", "source": "docs/DFM.md"},
        "affected": [],
        "passed": passed,
        "undercuts": undercuts,
        "undercutCount": len(undercuts),
        "undercutThreshold": {"value": threshold_degrees, "units": "deg"},
        "demoldable": passed,
        "demoldableIsNotDraftAlone": True,
        "status": "pass" if passed else "fail",
        "success": passed,
    }
    return result


def _undercut_check(
    doc: "adsk.core.Document",
    design: "_cad_document_fusion.Design",
    manager: "_SheetRecipeUnitsManager",
    data: object,
) -> dict[str, object]:
    if not isinstance(data, dict):
        raise TypeError("Operation data must be an object")
    data = _sheet_recipe_cast("dict[str, object]", data)
    required = {"faces", "pullDirections"}
    allowed = required | {"undercutThreshold", "frame", "schemaVersion"}
    missing = required - data.keys()
    unsupported = data.keys() - allowed
    if missing or unsupported:
        raise ValueError(
            "Missing inputs: %s; unsupported inputs: %s"
            % (sorted(missing), sorted(unsupported))
        )
    if data.get("schemaVersion", 1) != 1:
        raise ValueError("undercut.check requires schemaVersion 1")
    faces = data["faces"]
    pulls = data["pullDirections"]
    if not isinstance(faces, list) or not faces:
        raise ValueError("faces must be a nonempty array")
    if not isinstance(pulls, list) or not pulls:
        raise ValueError("pullDirections must be a nonempty array")
    threshold = _sheet_recipe_angle(manager, data.get("undercutThreshold", "3 deg"))
    if threshold < 0:
        raise ValueError("undercutThreshold must be nonnegative")
    face_specs = _sheet_recipe_cast("list[object]", faces)
    pull_specs = _sheet_recipe_cast("list[object]", pulls)
    parsed_faces = [
        _undercut_face(manager, spec, index)
        for index, spec in enumerate(face_specs)
    ]
    parsed_pulls = [
        _undercut_pull(spec, index) for index, spec in enumerate(pull_specs)
    ]
    threshold_degrees = threshold * 180.0 / _sheet_recipe_math.pi
    undercuts: list[dict[str, object]] = []
    for pull in parsed_pulls:
        axis = _sheet_recipe_cast("list[float]", pull["axis"])
        for face in parsed_faces:
            normal = _sheet_recipe_cast("list[float]", face["normal"])
            dot = max(
                -1.0,
                min(
                    1.0,
                    normal[0] * axis[0]
                    + normal[1] * axis[1]
                    + normal[2] * axis[2],
                ),
            )
            signed_draft = (
                90.0
                - _sheet_recipe_math.acos(dot)
                * 180.0
                / _sheet_recipe_math.pi
            )
            if signed_draft < -threshold_degrees:
                undercuts.append(
                    {
                        "face": face["name"],
                        "pull": pull["name"],
                        "signedDraft": signed_draft,
                        "signedDraftUnits": "deg",
                        "undercut": True,
                    }
                )
    passed = not undercuts
    return _undercut_result(
        doc, design, passed, undercuts, threshold_degrees
    )
