import math as _sensor_alignment_math
import re as _sensor_alignment_re


def _sensor_alignment_expression(
    design: "_cad_document_fusion.Design", expression: object, units: str
) -> float:
    if not isinstance(expression, str) or not expression.strip():
        raise ValueError(
            "Dimension expressions must be nonempty strings with units or parameter references"
        )
    expression = expression.strip()
    words = _cad_document_cast(
        "list[str]",
        _sensor_alignment_re.findall(
            r"[A-Za-z_][A-Za-z_0-9]*",
            _sensor_alignment_re.sub(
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
    manager = design.unitsManager
    if not manager.isValidExpression(expression, units):
        raise ValueError(
            "Invalid or incompatible expression %r for units %r"
            % (expression, units)
        )
    if manager.isValidExpression(expression, "cm/cm"):
        raise ValueError(
            "Dimensionless expression cannot implicitly acquire units: " + expression
        )
    value = manager.evaluateExpression(expression, units)
    if not _sensor_alignment_math.isfinite(value):
        raise ValueError("Expression evaluated to a non-finite value: " + expression)
    return float(value)


def _sensor_alignment_point(
    design: "_cad_document_fusion.Design", coordinates: "list[str]"
) -> "list[float]":
    return [
        _sensor_alignment_expression(design, coordinate, "cm")
        for coordinate in coordinates
    ]


def _sensor_alignment_unit(value: object) -> "list[float]":
    if not isinstance(value, (list, tuple)):
        raise ValueError("Direction must be three finite unitless numbers")
    components = _cad_document_cast("list[object] | tuple[object, ...]", value)
    if len(components) != 3 or any(
        isinstance(component, bool)
        or not isinstance(component, (int, float))
        or not _sensor_alignment_math.isfinite(component)
        for component in components
    ):
        raise ValueError("Direction must be three finite unitless numbers")
    x, y, z = _cad_document_cast(
        "tuple[int | float, int | float, int | float]", tuple(components)
    )
    norm = _sensor_alignment_math.hypot(x, y, z)
    if norm == 0 or not _sensor_alignment_math.isfinite(norm):
        raise ValueError("Direction cannot be zero or have non-finite magnitude")
    return [x / norm, y / norm, z / norm]


def _sensor_alignment_axis_metrics(
    p1: "list[float]",
    d1: "list[float]",
    p2: "list[float]",
    d2: "list[float]",
) -> "tuple[float, float, float]":
    cos_angle = max(
        -1.0,
        min(1.0, d1[0] * d2[0] + d1[1] * d2[1] + d1[2] * d2[2]),
    )
    angle = _sensor_alignment_math.acos(cos_angle)

    a = d1[0] * d1[0] + d1[1] * d1[1] + d1[2] * d1[2]
    b = d1[0] * d2[0] + d1[1] * d2[1] + d1[2] * d2[2]
    c = d2[0] * d2[0] + d2[1] * d2[1] + d2[2] * d2[2]
    w0 = [p1[0] - p2[0], p1[1] - p2[1], p1[2] - p2[2]]
    dd = d1[0] * w0[0] + d1[1] * w0[1] + d1[2] * w0[2]
    ee = d2[0] * w0[0] + d2[1] * w0[1] + d2[2] * w0[2]
    denominator = a * c - b * b
    if abs(denominator) < 1e-12:
        cross = [
            d1[1] * (p2[2] - p1[2]) - d1[2] * (p2[1] - p1[1]),
            d1[2] * (p2[0] - p1[0]) - d1[0] * (p2[2] - p1[2]),
            d1[0] * (p2[1] - p1[1]) - d1[1] * (p2[0] - p1[0]),
        ]
        lateral = _sensor_alignment_math.sqrt(
            cross[0] * cross[0] + cross[1] * cross[1] + cross[2] * cross[2]
        )
    else:
        s = (b * ee - c * dd) / denominator
        t = (a * ee - b * dd) / denominator
        closest1 = [p1[i] + d1[i] * s for i in range(3)]
        closest2 = [p2[i] + d2[i] * t for i in range(3)]
        lateral = _sensor_alignment_math.sqrt(
            sum((closest1[i] - closest2[i]) ** 2 for i in range(3))
        )

    axial_gap = (
        (p1[0] - p2[0]) * d2[0]
        + (p1[1] - p2[1]) * d2[1]
        + (p1[2] - p2[2]) * d2[2]
    )
    return angle, lateral, axial_gap


def _sensor_alignment_line_box_intersects(
    origin: "list[float]",
    direction: "list[float]",
    minv: "list[float]",
    maxv: "list[float]",
) -> bool:
    tmin, tmax = 0.0, _sensor_alignment_math.inf
    for i in range(3):
        if abs(direction[i]) < 1e-12:
            if origin[i] < minv[i] or origin[i] > maxv[i]:
                return False
            continue
        inverse = 1.0 / direction[i]
        t1 = (minv[i] - origin[i]) * inverse
        t2 = (maxv[i] - origin[i]) * inverse
        if t1 > t2:
            t1, t2 = t2, t1
        tmin = max(tmin, t1)
        tmax = min(tmax, t2)
        if tmin > tmax:
            return False
    return True
