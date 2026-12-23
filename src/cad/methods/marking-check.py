import json


def _marking_check_assert_identity(
    document: object, design: object, name: str, creation_id: str
) -> None:
    if (
        not getattr(document, "isValid", False)
        or getattr(document, "name", None) != name
        or getattr(document, "creationId", None) != creation_id
    ):
        raise RuntimeError("Pinned document identity changed during entity reference resolution")
    if design is not None and getattr(design, "parentDocument") != document:
        raise RuntimeError("Design no longer belongs to the pinned document")


def _marking_check_length(design: object, expression: object) -> float:
    if not isinstance(expression, str) or not expression.strip():
        raise ValueError("Dimension expressions must be nonempty strings with units or parameter references")
    expression = expression.strip()
    words = _cad_document_cast(
        "list[str]",
        re.findall(
            r"[A-Za-z_][A-Za-z_0-9]*",
            re.sub(r"(?<![A-Za-z_0-9])(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?", "", expression),
        ),
    )
    constants = {
        "pi",
        "PI",
        "e",
        "sin",
        "cos",
        "tan",
        "asin",
        "acos",
        "atan",
        "atan2",
        "sqrt",
        "abs",
        "min",
        "max",
        "floor",
        "ceil",
        "round",
        "exp",
        "log",
        "ln",
    }
    if not any(word not in constants for word in words):
        raise ValueError("Explicit units or a parameter reference are required: " + expression)
    manager = _cad_document_cast("object", getattr(design, "unitsManager"))
    is_valid_expression = _cad_document_cast(
        "Callable[[str, str], bool]", getattr(manager, "isValidExpression")
    )
    evaluate_expression = _cad_document_cast(
        "Callable[[str, str], float]", getattr(manager, "evaluateExpression")
    )
    if not is_valid_expression(expression, "cm"):
        raise ValueError("Invalid or incompatible expression %r for units %r" % (expression, "cm"))
    if is_valid_expression(expression, _CAD_UNITLESS):
        raise ValueError("Dimensionless expression cannot implicitly acquire units: " + expression)
    value = evaluate_expression(expression, "cm")
    if not math.isfinite(value):
        raise ValueError("Expression evaluated to a non-finite value: " + expression)
    return value


def _marking_check_point3(design: object, coordinates: object) -> list[float]:
    if not isinstance(coordinates, (list, tuple)):
        raise ValueError("Point requires three length expressions")
    values = _cad_document_cast("list[object] | tuple[object, ...]", coordinates)
    if len(values) != 3:
        raise ValueError("Point requires three length expressions")
    return [_marking_check_length(design, value) for value in values]


def _marking_check_text_content(name: str, content: object) -> None:
    if not isinstance(content, str) or not content.strip():
        raise ValueError("mark %r: text/symbol requires nonempty content" % name)


def _marking_check_dimensions(name: str, height: float, width: float, stroke: float) -> None:
    if height <= 0 or width < 0 or stroke < 0:
        raise ValueError("mark %r: height must be positive and width/stroke/depth nonnegative" % name)


def _marking_check_depth(name: str, depth: float) -> None:
    if depth < 0:
        raise ValueError("mark %r: height must be positive and width/stroke/depth nonnegative" % name)


def _marking_check_region(
    name: object,
    kind: object,
    low: list[float],
    high: list[float],
    what: str,
    index: int,
) -> dict[str, object]:
    if any(low[i] > high[i] for i in range(3)):
        raise ValueError("%s %d region has min > max" % (what, index))
    return {"name": name, "kind": kind, "region": {"min": low, "max": high}}


def _marking_check_occupancy(
    position: list[float], width: float, height: float, depth: float
) -> dict[str, object]:
    half_width = width / 2.0
    half_height = height / 2.0
    half_depth = depth / 2.0
    return {
        "min": [
            position[0] - half_width,
            position[1] - half_height,
            position[2] - half_depth,
        ],
        "max": [
            position[0] + half_width,
            position[1] + half_height,
            position[2] + half_depth,
        ],
        "size": [width, height, depth],
        "units": "cm",
    }


def _marking_check_box_overlap(left: dict[str, object], right: dict[str, object]) -> bool:
    left_min = _cad_document_cast("list[float]", left["min"])
    left_max = _cad_document_cast("list[float]", left["max"])
    right_min = _cad_document_cast("list[float]", right["min"])
    right_max = _cad_document_cast("list[float]", right["max"])
    return all(
        left_min[index] <= right_max[index] and right_min[index] <= left_max[index]
        for index in range(3)
    )


def _marking_check_level_compare(
    mark_id: str, bound: str, actual: float, expected: float, tolerance: float
) -> tuple[list[dict[str, object]], list[dict[str, object]]]:
    passed = abs(actual - expected) <= tolerance
    checks: list[dict[str, object]] = [
        {
            "check": "level-derivation",
            "bound": bound,
            "actual": actual,
            "expected": expected,
            "passed": passed,
        }
    ]
    violations: list[dict[str, object]] = []
    if not passed:
        violations.append(
            {
                "mark": mark_id,
                "kind": "level",
                "bound": bound,
                "message": "MIN/MAX is not derived from the computed liquid level",
            }
        )
    return checks, violations


def _marking_check_unevaluable(mark_id: str, reason: str) -> list[dict[str, object]]:
    return [{"mark": mark_id, "reason": reason}]


def _marking_check_flow_match(
    mark_id: str, direction: list[float], flows: list[dict[str, object]]
) -> tuple[list[dict[str, object]], list[dict[str, object]]]:
    match = None
    for flow in flows:
        flow_direction = _cad_document_cast("list[float]", flow["direction"])
        if (
            abs(
                sum(
                    left * right
                    for left, right in zip(direction, flow_direction)
                )
            )
            > 1.0 - 1e-9
        ):
            match = flow
            break
    passed = match is not None
    checks = [
        {
            "check": "flow-derivation",
            "actual": direction,
            "matched": match["id"] if match else None,
            "passed": passed,
        }
    ]
    violations: list[dict[str, object]] = []
    if not passed:
        violations.append(
            {
                "mark": mark_id,
                "kind": "flow",
                "message": "arrow direction is not from a defined flow",
            }
        )
    return checks, violations


def _marking_check_protected_zone(
    mark_id: str, occupancy: dict[str, object], zone: dict[str, object]
) -> tuple[list[dict[str, object]], list[dict[str, object]]]:
    region = _cad_document_cast("dict[str, object]", zone["region"])
    if not _marking_check_box_overlap(occupancy, region):
        return [], []
    return (
        [{"check": "protected-zone", "zone": zone["name"], "passed": False}],
        [
            {
                "mark": mark_id,
                "kind": "zone",
                "zone": zone["name"],
                "message": "mark inside protected %s zone" % zone["kind"],
            }
        ],
    )


def _marking_check_keepout(
    mark_id: str, occupancy: dict[str, object], keepout: dict[str, object]
) -> tuple[list[dict[str, object]], list[dict[str, object]]]:
    region = _cad_document_cast("dict[str, object]", keepout["region"])
    if not _marking_check_box_overlap(occupancy, region):
        return [], []
    return (
        [{"check": "keepout", "keepout": keepout["name"], "passed": False}],
        [
            {
                "mark": mark_id,
                "kind": "keepout",
                "keepout": keepout["name"],
                "message": "mark inside declared keepout region",
            }
        ],
    )


def _marking_check_image_substitution(
    mark_id: str,
) -> tuple[list[dict[str, object]], list[dict[str, object]]]:
    return (
        [{"check": "no-image-substitution", "passed": False}],
        [
            {
                "mark": mark_id,
                "kind": "substitution",
                "message": "geometry request was implicitly replaced by an image",
            }
        ],
    )


def _marking_check_mark_result(
    mark_id: str,
    kind: str,
    checks: list[dict[str, object]],
    occupancy: dict[str, object],
    violations: list[dict[str, object]],
) -> dict[str, object]:
    return {
        "id": mark_id,
        "kind": kind,
        "checks": checks,
        "occupancy": occupancy,
        "passed": not any(violation["mark"] == mark_id for violation in violations),
    }


def _marking_check(
    document: object,
    marks: list[dict[str, object]],
    violations: list[dict[str, object]],
    unevaluable: list[dict[str, object]],
    levels: object,
    flows: list[dict[str, object]],
) -> dict[str, object]:
    if violations:
        status = "fail"
    elif unevaluable:
        status = "unknown"
    else:
        status = "pass"
    identity = None
    name = _cad_document_cast("str | None", getattr(document, "name", None))
    if name is not None:
        identity = {"name": name}
    result: dict[str, object] = {
        "schemaVersion": 1,
        "operation": "marking.check",
        "documentIdentity": identity,
        "units": {"length": "cm", "angle": "deg"},
        "frame": {"space": "component"},
        "associativity": "snapshot",
        "warnings": [],
        "method": "GM34 marking evaluation",
        "limitations": [
            "User text/symbol content is preserved verbatim; no translation is applied.",
            "Native emboss/engrave geometry authoring is gated and reported as notEvaluated, never silently replaced by an image.",
            "Occupancy is an axis-aligned box from declared dimensions; text advance width and real glyph extents are not measured.",
            "MIN/MAX derivation and arrow/flow matching are verified against declared levels and flows, not a solver result.",
            "MIN/MAX derivation is verified against declared level values, not recomputed fluid geometry.",
            "Zone containment uses axis-aligned occupancy bounds, not native glyph outlines.",
        ],
        "provenance": {"requirement": "GM34", "source": "docs/MARKING.md"},
        "affected": [],
        "marks": marks,
        "violations": violations,
        "violationCount": len(violations),
        "unevaluable": unevaluable,
        "levels": levels,
        "flows": flows,
        "status": status,
    }
    if status == "pass":
        result["passed"] = True
    elif status == "fail":
        result["passed"] = False
    result["success"] = status in ("pass", "unknown")
    return result
