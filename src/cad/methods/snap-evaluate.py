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


def _snap_evaluate_length_literal(
    ctx: "_SnapEvaluateContext", expression: str
) -> float:
    expression = expression.strip()
    manager = ctx.design.unitsManager
    if not manager.isValidExpression(expression, "cm"):
        raise ValueError(
            "Invalid or incompatible expression %r for units %r"
            % (expression, "cm")
        )
    value = manager.evaluateExpression(expression, "cm")
    if not math.isfinite(value):
        raise ValueError("Expression evaluated to a non-finite value: " + expression)
    return value


def _snap_evaluate_length_expression(
    ctx: "_SnapEvaluateContext", expression: object
) -> float:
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
            "Explicit units or a parameter reference are required: " + expression
        )
    manager = ctx.design.unitsManager
    if not manager.isValidExpression(expression, "cm"):
        raise ValueError(
            "Invalid or incompatible expression %r for units %r"
            % (expression, "cm")
        )
    if manager.isValidExpression(expression, "cm/cm"):
        raise ValueError(
            "Dimensionless expression cannot implicitly acquire units: " + expression
        )
    value = manager.evaluateExpression(expression, "cm")
    if not math.isfinite(value):
        raise ValueError("Expression evaluated to a non-finite value: " + expression)
    return value


def _snap_evaluate_metrics(
    length: float,
    width: float,
    thickness: float,
    deflection: float,
    modulus: float,
    stiffness_factor: float,
    strain_factor: float,
    model: str,
) -> tuple["JsonObject", float]:
    inertia = width * thickness**3 / 12.0
    stiffness = stiffness_factor * modulus * inertia / length**3
    force = stiffness * deflection
    strain = strain_factor * thickness * deflection / (length * length)
    stress = strain * modulus
    return (
        {
            "stiffness": {"value": stiffness, "units": "N/mm"},
            "engagementForce": {"value": force, "units": "N"},
            "deflection": {"value": deflection, "units": "mm"},
            "strain": strain,
            "stress": {"value": stress, "units": "MPa"},
            "model": model,
            "scope": "no fatigue-life or large-deflection claim",
        },
        strain,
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
    yield_strength: float,
) -> tuple["JsonObject", str]:
    stress_metrics = _cad_document_cast("JsonObject", metrics["stress"])
    stress = _cad_document_cast("float", stress_metrics["value"])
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
