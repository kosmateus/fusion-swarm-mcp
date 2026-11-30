"""Runtime parameter expression evaluation for thread.custom-profile."""

import math as _thread_math
import adsk.core


def _thread_expression(
    design: "_cad_document_fusion.Design", expression: str, units: str
) -> float:
    manager = design.unitsManager
    if not manager.isValidExpression(expression, units):
        raise ValueError(
            "Invalid or incompatible expression %r for units %r" % (expression, units)
        )
    if manager.isValidExpression(expression, "cm/cm"):
        raise ValueError(
            "Dimensionless expression cannot implicitly acquire units: " + expression
        )
    value = manager.evaluateExpression(expression, units)
    if not _thread_math.isfinite(value):
        raise ValueError("Expression evaluated to a non-finite value: " + expression)
    return value
