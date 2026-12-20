from math import isfinite as _mechanism_inspect_isfinite
from math import pi as _mechanism_inspect_pi
import json


def _mechanism_inspect_expression(
    design: "_cad_document_fusion.Design",
    expression: object,
    units: str,
    label: str,
) -> float:
    if not isinstance(expression, str) or not expression.strip():
        raise ValueError(label + " must be a nonempty dimension expression")
    expression = expression.strip()
    manager = design.unitsManager
    if not manager.isValidExpression(expression, units):
        raise ValueError(
            "Invalid or incompatible expression %r for units %r"
            % (expression, units)
        )
    if manager.isValidExpression(expression, "cm/cm"):
        raise ValueError(
            "Dimensionless expression cannot implicitly acquire units: "
            + expression
        )
    value = manager.evaluateExpression(expression, units)
    if not _mechanism_inspect_isfinite(value):
        raise ValueError("Expression evaluated to a non-finite value: " + expression)
    return value


def _mechanism_inspect_result(
    document: object,
    driver: float,
    driven_actual: float,
    expected: float,
    residual: float,
    engaged: bool,
    kind: str,
    ratio: float | None,
    lead: float | None,
    sign: int,
    zero_phase: float,
    driven_units: str,
) -> dict[str, object]:
    return {
        "schemaVersion": 1,
        "operation": "mechanism.inspect",
        "status": "pass" if engaged else "fail",
        "success": engaged,
        "documentIdentity": {
            "creationId": getattr(document, "creationId", None),
            "name": getattr(document, "name", None),
        },
        "units": {"length": "cm", "angle": "rad"},
        "frame": {
            "space": "component",
            "component": {"kind": "component", "name": "root"},
        },
        "associativity": "snapshot",
        "warnings": [],
        "method": "GM17 mechanism coupling, stop and limit evaluation",
        "limitations": [
            "Explicit evaluated track; angles may be unwrapped beyond 360 deg.",
            "Gear ratio and screw lead are distinct relationships.",
            "A disconnected follower is independent; engagement is never assumed.",
        ],
        "provenance": {
            "requirement": "GM17",
            "source": "docs/MECHANISMS.md",
        },
        "affected": [],
        "actual": {
            "driver": {"value": driver, "units": "rad"},
            "driven": {"value": driven_actual, "units": driven_units},
        },
        "expectedDriven": {"value": expected, "units": driven_units},
        "residual": {"value": residual, "units": driven_units},
        "engaged": engaged,
        "type": kind,
        "ratio": ratio,
        "lead": lead,
        "sign": sign,
        "zeroPhase": {"value": zero_phase, "units": "rad"},
    }


def _mechanism_inspect_rotation(
    design: "_cad_document_fusion.Design",
    document: object,
    driver_expression: str,
    driven_expression: str,
    ratio: float,
    sign: int,
    zero_phase_expression: str,
    driven_zero_expression: str,
) -> dict[str, object]:
    driver = _mechanism_inspect_expression(
        design, driver_expression, "rad", "driverValue"
    )
    driven_actual = _mechanism_inspect_expression(
        design, driven_expression, "rad", "drivenValue"
    )
    zero_phase = _mechanism_inspect_expression(
        design, zero_phase_expression, "rad", "coupling.zeroPhase"
    )
    driven_zero = _mechanism_inspect_expression(
        design, driven_zero_expression, "rad", "coupling.drivenZero"
    )
    expected = ratio * (driver - zero_phase) + driven_zero
    residual = driven_actual - expected
    if not _mechanism_inspect_isfinite(expected) or not _mechanism_inspect_isfinite(
        residual
    ):
        raise ValueError("Coupling inspection result must be finite")
    return _mechanism_inspect_result(
        document,
        driver,
        driven_actual,
        expected,
        residual,
        True,
        "rotation",
        ratio,
        None,
        sign,
        zero_phase,
        "rad",
    )


def _mechanism_inspect_rotation_tolerance(
    design: "_cad_document_fusion.Design",
    document: object,
    driver_expression: str,
    driven_expression: str,
    ratio: float,
    sign: int,
    zero_phase_expression: str,
    driven_zero_expression: str,
    tolerance_expression: str,
) -> dict[str, object]:
    driver = _mechanism_inspect_expression(
        design, driver_expression, "rad", "driverValue"
    )
    driven_actual = _mechanism_inspect_expression(
        design, driven_expression, "rad", "drivenValue"
    )
    zero_phase = _mechanism_inspect_expression(
        design, zero_phase_expression, "rad", "coupling.zeroPhase"
    )
    driven_zero = _mechanism_inspect_expression(
        design, driven_zero_expression, "rad", "coupling.drivenZero"
    )
    expected = ratio * (driver - zero_phase) + driven_zero
    residual = driven_actual - expected
    tolerance = _mechanism_inspect_expression(
        design, tolerance_expression, "rad", "tolerance"
    )
    if (
        not _mechanism_inspect_isfinite(expected)
        or not _mechanism_inspect_isfinite(residual)
    ):
        raise ValueError("Coupling inspection result must be finite")
    engaged = abs(residual) <= tolerance
    return _mechanism_inspect_result(
        document,
        driver,
        driven_actual,
        expected,
        residual,
        engaged,
        "rotation",
        ratio,
        None,
        sign,
        zero_phase,
        "rad",
    )


def _mechanism_inspect_screw(
    design: "_cad_document_fusion.Design",
    document: object,
    driver_expression: str,
    driven_expression: str,
    lead_expression: str,
    sign: int,
    zero_phase_expression: str,
    driven_zero_expression: str,
) -> dict[str, object]:
    driver = _mechanism_inspect_expression(
        design, driver_expression, "rad", "driverValue"
    )
    driven_actual = _mechanism_inspect_expression(
        design, driven_expression, "cm", "drivenValue"
    )
    lead = _mechanism_inspect_expression(
        design, lead_expression, "cm", "coupling.lead"
    )
    if lead <= 0:
        raise ValueError("screw lead must be positive")
    zero_phase = _mechanism_inspect_expression(
        design, zero_phase_expression, "rad", "coupling.zeroPhase"
    )
    driven_zero = _mechanism_inspect_expression(
        design, driven_zero_expression, "cm", "coupling.drivenZero"
    )
    expected = lead * (driver - zero_phase) / (2.0 * _mechanism_inspect_pi) + driven_zero
    residual = driven_actual - expected
    if not _mechanism_inspect_isfinite(expected) or not _mechanism_inspect_isfinite(
        residual
    ):
        raise ValueError("Coupling inspection result must be finite")
    return _mechanism_inspect_result(
        document,
        driver,
        driven_actual,
        expected,
        residual,
        True,
        "screw",
        None,
        lead,
        sign,
        zero_phase,
        "cm",
    )


def _mechanism_inspect_screw_tolerance(
    design: "_cad_document_fusion.Design",
    document: object,
    driver_expression: str,
    driven_expression: str,
    lead_expression: str,
    sign: int,
    zero_phase_expression: str,
    driven_zero_expression: str,
    tolerance_expression: str,
) -> dict[str, object]:
    driver = _mechanism_inspect_expression(
        design, driver_expression, "rad", "driverValue"
    )
    driven_actual = _mechanism_inspect_expression(
        design, driven_expression, "cm", "drivenValue"
    )
    lead = _mechanism_inspect_expression(
        design, lead_expression, "cm", "coupling.lead"
    )
    if lead <= 0:
        raise ValueError("screw lead must be positive")
    zero_phase = _mechanism_inspect_expression(
        design, zero_phase_expression, "rad", "coupling.zeroPhase"
    )
    driven_zero = _mechanism_inspect_expression(
        design, driven_zero_expression, "cm", "coupling.drivenZero"
    )
    expected = lead * (driver - zero_phase) / (2.0 * _mechanism_inspect_pi) + driven_zero
    residual = driven_actual - expected
    tolerance = _mechanism_inspect_expression(
        design, tolerance_expression, "cm", "tolerance"
    )
    if not _mechanism_inspect_isfinite(expected) or not _mechanism_inspect_isfinite(
        residual
    ):
        raise ValueError("Coupling inspection result must be finite")
    engaged = abs(residual) <= tolerance
    return _mechanism_inspect_result(
        document,
        driver,
        driven_actual,
        expected,
        residual,
        engaged,
        "screw",
        None,
        lead,
        sign,
        zero_phase,
        "cm",
    )
