"""Minimal expression and starts validation used by thread.custom-profile."""

import math as _thread_math
import re as _thread_re
import adsk.core


def _thread_expression(
    design: "_cad_document_fusion.Design", expression: object, units: str
) -> float:
    if not isinstance(expression, str) or not expression.strip():
        raise ValueError(
            "Dimension expressions must be nonempty strings with units or parameter references"
        )
    expression = expression.strip()
    words: list[str] = _thread_re.findall(
        r"[A-Za-z_][A-Za-z_0-9]*",
        _thread_re.sub(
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


def _thread_starts(value: object) -> float:
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        raise ValueError("custom profile starts must be a finite number")
    number = float(value)
    if not _thread_math.isfinite(number):
        raise ValueError("custom profile starts must be a finite number")
    if number != int(number):
        raise ValueError("custom profile starts must be an integer")
    if number < 1:
        raise ValueError("custom profile starts must be at least 1")
    return number
