import math as _wall_map_math
import re as _wall_map_re


def _wall_map_length(
    design: "_cad_document_fusion.Design", expression: object
) -> float:
    if not isinstance(expression, str) or not expression.strip():
        raise ValueError(
            "Dimension expressions must be nonempty strings with units or parameter references"
        )
    expression = expression.strip()
    words = _cad_document_cast(
        "list[str]",
        _wall_map_re.findall(
            r"[A-Za-z_][A-Za-z_0-9]*",
            _wall_map_re.sub(
                r"(?<![A-Za-z_0-9])(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?",
                "",
                expression,
            ),
        ),
    )
    constants = (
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
    )
    if all(word in constants for word in words):
        raise ValueError(
            "Explicit units or a parameter reference are required: " + expression
        )
    manager = design.unitsManager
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
    if not _wall_map_math.isfinite(value):
        raise ValueError("Expression evaluated to a non-finite value: " + expression)
    return value


def _wall_map_distance(point: list[float], opposite: list[float]) -> float:
    delta = [
        opposite[0] - point[0],
        opposite[1] - point[1],
        opposite[2] - point[2],
    ]
    return _wall_map_math.sqrt(
        delta[0] * delta[0] + delta[1] * delta[1] + delta[2] * delta[2]
    )
