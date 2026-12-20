import math as _gear_pair_math
import re as _gear_pair_re


def _gear_pair_expression(
    design: "_cad_document_fusion.Design",
    expression: object,
    units: str,
) -> float:
    if not isinstance(expression, str) or not expression.strip():
        raise ValueError(
            "Dimension expressions must be nonempty strings with units or parameter references"
        )
    expression = expression.strip()
    words = _cad_document_cast(
        "list[str]",
        _gear_pair_re.findall(
            r"[A-Za-z_][A-Za-z_0-9]*",
            _gear_pair_re.sub(
                r"(?<![A-Za-z_0-9])(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?",
                "",
                expression,
            ),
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
        raise ValueError(
            "Explicit units or a parameter reference are required: " + expression
        )
    dimensionless = "cm/cm"
    manager = design.unitsManager
    if not manager.isValidExpression(expression, units):
        raise ValueError(
            "Invalid or incompatible expression %r for units %r"
            % (expression, units)
        )
    if manager.isValidExpression(expression, dimensionless):
        raise ValueError(
            "Dimensionless expression cannot implicitly acquire units: "
            + expression
        )
    value = manager.evaluateExpression(expression, units)
    if not _gear_pair_math.isfinite(value):
        raise ValueError("Expression evaluated to a non-finite value: " + expression)
    return value


def _gear_pair_diameters(
    design: "_cad_document_fusion.Design",
    module_expression: str,
    teeth: int,
    pressure_angle_expression: str,
    addendum_coefficient: float,
    dedendum_coefficient: float,
    profile_shift: float,
) -> dict[str, float | int]:
    module = _gear_pair_expression(design, module_expression, "cm")
    pressure_angle = _gear_pair_expression(
        design, pressure_angle_expression, "rad"
    )
    if module <= 0:
        raise ValueError("module must be positive")
    pitch = module * teeth
    base = pitch * _gear_pair_math.cos(pressure_angle)
    addendum = module * (teeth + 2 * addendum_coefficient + 2 * profile_shift)
    root = module * (teeth - 2 * dedendum_coefficient + 2 * profile_shift)
    if root <= 0:
        raise ValueError("root diameter must be positive; increase teeth or profile shift")
    return {
        "module": module,
        "teeth": teeth,
        "pressureAngle": pressure_angle,
        "addendumCoefficient": addendum_coefficient,
        "profileShift": profile_shift,
        "pitch": pitch,
        "base": base,
        "addendum": addendum,
        "root": root,
    }


def _gear_pair_undercut(
    parameters: dict[str, float | int],
) -> dict[str, bool | int]:
    pressure_angle = parameters["pressureAngle"]
    addendum_coefficient = parameters["addendumCoefficient"]
    profile_shift = parameters["profileShift"]
    teeth = parameters["teeth"]
    sine = _gear_pair_math.sin(pressure_angle)
    minimum_teeth = (
        _gear_pair_math.ceil(
            2 * (addendum_coefficient - profile_shift) / (sine * sine)
        )
        if sine > 0
        else 1
    )
    return {"undercut": teeth < minimum_teeth, "minimumTeeth": minimum_teeth}


def gear_pair_check(
    gear_one: dict[str, float | int],
    gear_two: dict[str, float | int],
    center_distance: float,
    nominal_center_distance: float,
    working_cosine: float,
    external: bool,
    phase: int | float,
    backlash: float,
    ratio: float,
    sign: int,
    undercut_one: dict[str, bool | int],
    undercut_two: dict[str, bool | int],
) -> dict[str, object]:
    working_angle = (
        _gear_pair_math.acos(min(max(working_cosine, -1.0), 1.0))
        if 0 < working_cosine < 1.0
        else gear_one["pressureAngle"]
    )
    undercuts = [undercut_one, undercut_two]
    infeasible = [
        name
        for name, undercut in zip(("gear1", "gear2"), undercuts)
        if undercut["undercut"]
    ]
    passed = not infeasible and working_angle > 0
    return {
        "schemaVersion": 1,
        "success": passed,
        "status": "pass" if passed else "fail",
        "operation": "gear.pair-check",
        "ratio": ratio,
        "sign": sign,
        "centerDistance": center_distance,
        "nominalCenterDistance": nominal_center_distance,
        "external": external,
        "phase": phase,
        "workingAngle": working_angle,
        "nominalPressureAngle": gear_one["pressureAngle"],
        "backlash": backlash,
        "undercut": {"gear1": undercut_one, "gear2": undercut_two},
        "teeth": (gear_one["teeth"], gear_two["teeth"]),
        "diameters": {
            "gear1": {
                key: gear_one[key] for key in ("pitch", "base", "addendum", "root")
            },
            "gear2": {
                key: gear_two[key] for key in ("pitch", "base", "addendum", "root")
            },
        },
        "units": {"length": "cm", "angle": "rad"},
        "frame": "component",
        "associativity": "snapshot",
        "warnings": ["Undercut gear: " + name for name in infeasible],
        "method": "Local involute model; d=mz, db=d*cos(alpha), da=m(z+2ha+2x), df=m(z-2hf+2x)",
        "limitations": [
            "Backlash is the sum of the two declared per-gear circular-backlash allocations and thickness reductions, not an unconditional split of one value.",
            "Operating working angle assumes involute contact and a declared center distance.",
        ],
        "provenance": {"requirement": "GM11", "source": "docs/GEARS.md"},
    }


def _gear_pair_assert_identity(
    document: object,
    design: "_cad_document_fusion.Design",
    creation_id: str,
) -> None:
    if _cad_document_cast("str", getattr(document, "creationId")) != creation_id:
        raise RuntimeError(
            "Pinned document identity changed during gear pair evaluation"
        )
    if design.parentDocument != document:
        raise RuntimeError("Design no longer belongs to the pinned document")
