"""SDK-free sheet-metal recipe helpers shared by registered sheet methods."""

import math as _sheet_recipe_math
import re as _sheet_recipe_re
from typing import TYPE_CHECKING as _SHEET_RECIPE_TYPE_CHECKING
from typing import cast as _sheet_recipe_cast

if _SHEET_RECIPE_TYPE_CHECKING:
    from collections.abc import Callable as _sheet_recipe_Callable
    from typing import Protocol as _sheet_recipe_Protocol

    class _SheetRecipeUnitsManager(_sheet_recipe_Protocol):
        def isValidExpression(self, expression: str, units: str) -> bool: ...

        def evaluateExpression(self, expression: str, units: str) -> float: ...


_SHEET_RECIPE_UNITLESS = "cm/cm"
_SHEET_RECIPE_AXIS_NAMES = {"x", "y", "z"}
_SHEET_RECIPE_AXES = {
    "x": [1.0, 0.0, 0.0],
    "y": [0.0, 1.0, 0.0],
    "z": [0.0, 0.0, 1.0],
}


def _sheet_recipe_expression(
    manager: "_SheetRecipeUnitsManager", expression: object, units: str
) -> float:
    if not isinstance(expression, str) or not expression.strip():
        raise ValueError(
            "Dimension expressions must be nonempty strings with units or parameter references"
        )
    expression = expression.strip()
    words = _sheet_recipe_cast(
        "list[str]",
        _sheet_recipe_re.findall(
            r"[A-Za-z_][A-Za-z_0-9]*",
            _sheet_recipe_re.sub(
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
    if not manager.isValidExpression(expression, units):
        raise ValueError(
            "Invalid or incompatible expression %r for units %r"
            % (expression, units)
        )
    if manager.isValidExpression(expression, _SHEET_RECIPE_UNITLESS):
        raise ValueError(
            "Dimensionless expression cannot implicitly acquire units: " + expression
        )
    value = manager.evaluateExpression(expression, units)
    if not _sheet_recipe_math.isfinite(value):
        raise ValueError("Expression evaluated to a non-finite value: " + expression)
    return value


def _sheet_recipe_length(
    manager: "_SheetRecipeUnitsManager", expression: object
) -> float:
    return _sheet_recipe_expression(manager, expression, "cm")


def _sheet_recipe_angle(
    manager: "_SheetRecipeUnitsManager", expression: object
) -> float:
    return _sheet_recipe_expression(manager, expression, "rad")


def _sheet_recipe_flat_segment(
    index: int,
    segment: dict[str, object],
    length: "_sheet_recipe_Callable[[object], float]",
) -> dict[str, object]:
    segment_length = length(segment["length"])
    if segment_length <= 0:
        raise ValueError("flat segment %d length must be positive" % index)
    return {
        "type": "flat",
        "index": index,
        "length": segment_length,
    }


def _sheet_recipe_bend_segment(
    index: int,
    segment: dict[str, object],
    length: "_sheet_recipe_Callable[[object], float]",
    angle: "_sheet_recipe_Callable[[object], float]",
) -> dict[str, object]:
    radius = length(segment["radius"])
    if radius <= 0:
        raise ValueError("bend segment %d radius must be positive" % index)
    bend_angle = angle(segment["angle"])
    if bend_angle == 0:
        raise ValueError("bend segment %d angle must be nonzero" % index)
    axis = segment.get("axis", "y")
    if axis not in _SHEET_RECIPE_AXIS_NAMES:
        raise ValueError("bend segment %d axis must be x, y or z" % index)
    return {
        "type": "bend",
        "index": index,
        "radius": radius,
        "angle": bend_angle,
        "axis": _sheet_recipe_cast(str, axis),
        "K": segment.get("K"),
        "allowance": segment.get("allowance"),
    }


def _sheet_recipe_bend_k(
    thickness: float,
    segment: dict[str, object],
) -> tuple[float, float]:
    k = segment.get("K")
    allowance = segment.get("allowance")
    if k is None or allowance is not None:
        raise ValueError(
            "bend segment %d requires exactly one of K (K-factor) or allowance; "
            "neither may be guessed" % segment["index"]
        )
    if (
        not isinstance(k, (int, float))
        or isinstance(k, bool)
        or not 0.0 <= k <= 1.0
    ):
        raise ValueError(
            "bend segment %d K-factor must be a number within [0,1]"
            % segment["index"]
        )
    neutral_radius = (
        _sheet_recipe_cast(float, segment["radius"]) + k * thickness
    )
    developed = neutral_radius * abs(
        _sheet_recipe_cast(float, segment["angle"])
    )
    return neutral_radius, developed


def _sheet_recipe_bend_explicit_allowance(
    length: "_sheet_recipe_Callable[[object], float]",
    segment: dict[str, object],
) -> tuple[float, float]:
    k = segment.get("K")
    allowance = segment.get("allowance")
    if k is not None or allowance is None:
        raise ValueError(
            "bend segment %d requires exactly one of K (K-factor) or allowance; "
            "neither may be guessed" % segment["index"]
        )
    allowance = length(allowance)
    if allowance <= 0:
        raise ValueError(
            "bend segment %d allowance must be positive" % segment["index"]
        )
    neutral_radius = allowance / abs(
        _sheet_recipe_cast(float, segment["angle"])
    )
    return neutral_radius, allowance


def _sheet_recipe_bend_allowance(
    length: "_sheet_recipe_Callable[[object], float]",
    thickness: float,
    segment: dict[str, object],
) -> tuple[float, float]:
    if segment.get("K") is not None:
        return _sheet_recipe_bend_k(thickness, segment)
    return _sheet_recipe_bend_explicit_allowance(length, segment)


def _sheet_recipe_parse_segments(
    segments: object,
    length: "_sheet_recipe_Callable[[object], float]",
    angle: "_sheet_recipe_Callable[[object], float]",
) -> list[dict[str, object]]:
    if not isinstance(segments, list) or not segments:
        raise ValueError("segments must be a nonempty array")
    segments = _sheet_recipe_cast("list[object]", segments)
    parsed: list[dict[str, object]] = []
    for index, segment in enumerate(segments):
        if not isinstance(segment, dict) or "type" not in segment:
            raise ValueError("segment %d requires a type" % index)
        segment = _sheet_recipe_cast("dict[str, object]", segment)
        kind = _sheet_recipe_cast(str, segment["type"])
        if kind == "flat":
            parsed.append(_sheet_recipe_flat_segment(index, segment, length))
        elif kind == "bend":
            parsed.append(
                _sheet_recipe_bend_segment(index, segment, length, angle)
            )
        else:
            raise ValueError("segment %d type must be flat or bend" % index)
    return parsed


def _sheet_recipe_degrees(radians: float) -> float:
    return radians * 180.0 / _sheet_recipe_math.pi


def _sheet_recipe_bend_table(
    segments: list[dict[str, object]],
    calculate_allowance: "_sheet_recipe_Callable[[dict[str, object]], tuple[float, float]]",
) -> tuple[list[dict[str, object]], float]:
    rows: list[dict[str, object]] = []
    total_developed = 0.0
    for segment in segments:
        if _sheet_recipe_cast(str, segment["type"]) == "flat":
            total_developed += _sheet_recipe_cast(float, segment["length"])
            continue
        neutral_radius, developed = calculate_allowance(segment)
        angle = _sheet_recipe_cast(float, segment["angle"])
        rows.append(
            {
                "index": segment["index"],
                "type": "bend",
                "radius": segment["radius"],
                "angle": segment["angle"],
                "angleDeg": _sheet_recipe_degrees(angle),
                "axis": segment["axis"],
                "K": segment.get("K"),
                "allowance": developed,
                "neutralRadius": neutral_radius,
                "developedLength": developed,
                "direction": "up" if angle > 0 else "down",
            }
        )
        total_developed += developed
    return rows, total_developed


def _sheet_recipe_neutral_radii(
    length: "_sheet_recipe_Callable[[object], float]",
    thickness: float,
    segments: list[dict[str, object]],
) -> dict[int, float]:
    return {
        _sheet_recipe_cast(int, segment["index"]): _sheet_recipe_bend_allowance(
            length, thickness, segment
        )[0]
        for segment in segments
        if _sheet_recipe_cast(str, segment["type"]) == "bend"
    }


def _sheet_recipe_developed_lengths(
    length: "_sheet_recipe_Callable[[object], float]",
    thickness: float,
    segments: list[dict[str, object]],
) -> dict[int, float]:
    return {
        _sheet_recipe_cast(int, segment["index"]): _sheet_recipe_bend_allowance(
            length, thickness, segment
        )[1]
        for segment in segments
        if _sheet_recipe_cast(str, segment["type"]) == "bend"
    }


def _sheet_recipe_vadd(
    a: list[float], b: list[float]
) -> list[float]:
    return [a[0] + b[0], a[1] + b[1], a[2] + b[2]]


def _sheet_recipe_vscale(a: list[float], scale: float) -> list[float]:
    return [value * scale for value in a]


def _sheet_recipe_vdot(a: list[float], b: list[float]) -> float:
    return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]


def _sheet_recipe_vcross(a: list[float], b: list[float]) -> list[float]:
    return [
        a[1] * b[2] - a[2] * b[1],
        a[2] * b[0] - a[0] * b[2],
        a[0] * b[1] - a[1] * b[0],
    ]


def _sheet_recipe_vnorm(vector: list[float]) -> float:
    return _sheet_recipe_math.sqrt(_sheet_recipe_vdot(vector, vector))


def _sheet_recipe_vunit(vector: list[float]) -> list[float]:
    norm = _sheet_recipe_vnorm(vector)
    if norm == 0:
        raise ValueError("Degenerate zero vector")
    return [value / norm for value in vector]


def _sheet_recipe_rotate(
    vector: list[float], axis: list[float], angle: float
) -> list[float]:
    cosine = _sheet_recipe_math.cos(angle)
    sine = _sheet_recipe_math.sin(angle)
    axis = _sheet_recipe_vunit(axis)
    dot = _sheet_recipe_vdot(axis, vector)
    return _sheet_recipe_vadd(
        _sheet_recipe_vadd(
            _sheet_recipe_vscale(vector, cosine),
            _sheet_recipe_vscale(_sheet_recipe_vcross(axis, vector), sine),
        ),
        _sheet_recipe_vscale(axis, dot * (1 - cosine)),
    )


def _sheet_recipe_formed_walk(
    segments: list[dict[str, object]], neutral_radii: dict[int, float]
) -> tuple[list[list[float]], list[dict[str, object]]]:
    position = [0.0, 0.0, 0.0]
    tangent = [1.0, 0.0, 0.0]
    points = [list(position)]
    mapping: list[dict[str, object]] = []
    for segment in segments:
        segment_type = _sheet_recipe_cast(str, segment["type"])
        index = _sheet_recipe_cast(int, segment["index"])
        if segment_type == "flat":
            segment_length = _sheet_recipe_cast(float, segment["length"])
            position = _sheet_recipe_vadd(
                position, _sheet_recipe_vscale(tangent, segment_length)
            )
            mapping.append(
                {
                    "index": index,
                    "type": "flat",
                    "position": list(position),
                    "tangent": list(tangent),
                }
            )
        else:
            angle = _sheet_recipe_cast(float, segment["angle"])
            axis = _SHEET_RECIPE_AXES[
                _sheet_recipe_cast(str, segment["axis"])
            ]
            radius = neutral_radii[index]
            inward = _sheet_recipe_vunit(
                _sheet_recipe_vcross(axis, tangent)
            )
            if angle < 0:
                inward = _sheet_recipe_vscale(inward, -1.0)
            center = _sheet_recipe_vadd(
                position, _sheet_recipe_vscale(inward, radius)
            )
            end_radial = _sheet_recipe_rotate(
                _sheet_recipe_vscale(inward, -1.0), axis, angle
            )
            position = _sheet_recipe_vadd(
                center, _sheet_recipe_vscale(end_radial, radius)
            )
            tangent = _sheet_recipe_rotate(tangent, axis, angle)
            mapping.append(
                {
                    "index": index,
                    "type": "bend",
                    "position": list(position),
                    "tangent": list(tangent),
                    "neutralRadius": radius,
                    "angle": angle,
                }
            )
        points.append(list(position))
    return points, mapping


def _sheet_recipe_flat_walk(
    segments: list[dict[str, object]], developed: dict[int, float]
) -> tuple[list[list[float]], list[dict[str, object]]]:
    position = [0.0, 0.0, 0.0]
    tangent = [1.0, 0.0, 0.0]
    points = [list(position)]
    mapping: list[dict[str, object]] = []
    for segment in segments:
        segment_type = _sheet_recipe_cast(str, segment["type"])
        index = _sheet_recipe_cast(int, segment["index"])
        length = (
            _sheet_recipe_cast(float, segment["length"])
            if segment_type == "flat"
            else developed[index]
        )
        position = _sheet_recipe_vadd(
            position, _sheet_recipe_vscale(tangent, length)
        )
        mapping.append(
            {
                "index": index,
                "type": segment_type,
                "position": list(position),
                "developedLength": length if segment_type == "bend" else None,
            }
        )
        points.append(list(position))
    return points, mapping
