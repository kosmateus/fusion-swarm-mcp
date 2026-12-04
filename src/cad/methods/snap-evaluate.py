"""GM16 snap-fit analytical evaluation from declared beam geometry and material."""

import adsk.core
import json
import math
import re


class _SnapEvaluateContext:
    def __init__(
        self, doc: "adsk.core.Document", design: "_cad_document_fusion.Design"
    ) -> None:
        self.doc = doc
        self.design = design
        self.root = design.rootComponent
        self._document_creation_id = doc.creationId

    def assert_identity(self) -> None:
        if not self.doc.isValid or self.doc.creationId != self._document_creation_id:
            raise RuntimeError(
                "Pinned document identity changed during entity reference resolution"
            )
        if self.design.parentDocument != self.doc:
            raise RuntimeError("Design no longer belongs to the pinned document")

    def ref(self, entity: "adsk.core.Base") -> "JsonRecord":
        if entity != self.root:
            raise RuntimeError("snap.evaluate only serializes the pinned root")
        return {"kind": "component", "name": "root"}

    def length(self, expression: object) -> float:
        if not isinstance(expression, str) or not expression.strip():
            raise ValueError(
                "Dimension expressions must be nonempty strings with units or parameter references"
            )
        expression = expression.strip()
        words: list[str] = re.findall(
            r"[A-Za-z_][A-Za-z_0-9]*",
            re.sub(
                r"(?<![A-Za-z_0-9])(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?",
                "",
                expression,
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
                "Explicit units or a parameter reference are required: "
                + expression
            )
        manager = self.design.unitsManager
        if not manager.isValidExpression(expression, "cm"):
            raise ValueError(
                "Invalid or incompatible expression %r for units %r"
                % (expression, "cm")
            )
        if manager.isValidExpression(expression, "cm/cm"):
            raise ValueError(
                "Dimensionless expression cannot implicitly acquire units: "
                + expression
            )
        value = manager.evaluateExpression(expression, "cm")
        if not math.isfinite(value):
            raise ValueError(
                "Expression evaluated to a non-finite value: " + expression
            )
        return value


def _snap_evaluate_pressure_string(value: str) -> float:
    """String path of canonical fmcad _pressure_mpa at runtime d4d5b6d."""
    if not value.strip():
        raise ValueError(
            "material modulus/yield require a unit-bearing pressure quantity"
        )
    match = re.match(
        r"^([+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?)\s*([A-Za-z0-9/_^]+)$",
        value.strip(),
    )
    if not match:
        raise ValueError("cannot parse pressure quantity: " + value)
    number, unit = match.group(1), match.group(2)
    table = {
        "Pa": 1e-6,
        "kPa": 1e-3,
        "MPa": 1.0,
        "GPa": 1e3,
        "N/mm^2": 1.0,
        "N/mm2": 1.0,
        "N/m^2": 1e-6,
        "psi": 0.006894757293168,
        "ksi": 6.894757293168,
    }
    if unit not in table:
        raise ValueError("unsupported pressure unit: " + unit)
    return float(number) * table[unit]


def _snap_evaluate_metrics(
    length: float,
    width: float,
    thickness: float,
    deflection: float,
    modulus: float,
    stiffness_factor: float,
) -> tuple["JsonObject", float, float]:
    inertia = width * thickness**3 / 12.0
    stiffness = stiffness_factor * modulus * inertia / length**3
    force = stiffness * deflection
    strain = 3.0 * thickness * deflection / (2.0 * length * length)
    stress = strain * modulus
    return (
        {
            "stiffness": {"value": stiffness, "units": "N/mm"},
            "engagementForce": {"value": force, "units": "N"},
            "deflection": {"value": deflection, "units": "mm"},
            "strain": strain,
            "stress": {"value": stress, "units": "MPa"},
            "model": "linear elastic small-deflection beam: deflection = P L^3 / (3 E I) (cantilever), I = w t^3 / 12",
            "scope": "no fatigue-life or large-deflection claim",
        },
        strain,
        stress,
    )


def _snap_evaluate_without_yield(
    metrics: "JsonObject", support: str, strain: float
) -> tuple["JsonObject", str]:
    return (
        {
            "support": support,
            **metrics,
            "checks": [
                {
                    "check": "strain",
                    "status": "notEvaluated",
                    "strain": strain,
                    "message": "no yield strength declared; strain cannot be judged",
                }
            ],
        },
        "pass",
    )


def _snap_evaluate_with_yield(
    metrics: "JsonObject",
    support: str,
    strain: float,
    stress: float,
    yield_strength: float,
) -> tuple["JsonObject", str]:
    status = "fail" if stress >= yield_strength else "pass"
    return (
        {
            "support": support,
            **metrics,
            "checks": [
                {
                    "check": "strain",
                    "status": status,
                    "strain": strain,
                    "stress": {"value": stress, "units": "MPa"},
                    "yieldStrength": {"value": yield_strength, "units": "MPa"},
                    "safetyFactor": yield_strength / stress if stress else None,
                }
            ],
        },
        status,
    )
