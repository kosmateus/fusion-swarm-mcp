import math as _measure_corridor_math


from typing import TYPE_CHECKING as _MEASURE_CORRIDOR_TYPE_CHECKING

if _MEASURE_CORRIDOR_TYPE_CHECKING:
    from collections.abc import Callable as _measure_corridor_Callable
    from collections.abc import Sequence as _measure_corridor_Sequence
    from typing import Protocol as _measure_corridor_Protocol

    class _MeasureCorridorUnitsManager(_measure_corridor_Protocol):
        def isValidExpression(self, expression: str, units: str, /) -> bool: ...

        def evaluateExpression(self, expression: str, units: str, /) -> float: ...


def _measure_corridor_length(
    manager: "_MeasureCorridorUnitsManager", expression: object
) -> float:
    if not isinstance(expression, str) or not expression.strip():
        raise ValueError(
            "Dimension expressions must be nonempty strings with units or parameter references"
        )
    expression = expression.strip()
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
    if not _measure_corridor_math.isfinite(value):
        raise ValueError("Expression evaluated to a non-finite value: " + expression)
    return value


def _measure_corridor_point(
    length: "_measure_corridor_Callable[[object], float]", spec: object
) -> list[float]:
    if not isinstance(spec, (list, tuple)):
        raise ValueError("Points require three length expressions")
    coordinates = _cad_document_cast(
        "list[object] | tuple[object, ...]", spec
    )
    if len(coordinates) != 3:
        raise ValueError("Points require three length expressions")
    return [length(value) for value in coordinates]


def _measure_corridor_distance(
    a: "_measure_corridor_Sequence[float]",
    b: "_measure_corridor_Sequence[float]",
) -> float:
    return _measure_corridor_math.hypot(
        a[0] - b[0], a[1] - b[1], a[2] - b[2]
    )


def _measure_corridor_dot(
    a: "_measure_corridor_Sequence[float]",
    b: "_measure_corridor_Sequence[float]",
) -> float:
    return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]


def _measure_corridor_obstacle_point(
    length: "_measure_corridor_Callable[[object], float]", spec: object
) -> list[float]:
    if isinstance(spec, dict):
        obstacle = _cad_document_cast("dict[str, object]", spec)
        if "point" in obstacle:
            spec = obstacle["point"]
        elif "coordinates" in obstacle:
            spec = obstacle["coordinates"]
    return _measure_corridor_point(
        length, _cad_document_cast("object", spec)
    )


def _measure_corridor_polyline_distance(
    points: "_measure_corridor_Sequence[_measure_corridor_Sequence[float]]",
    point: "_measure_corridor_Sequence[float]",
) -> float:
    best: float | None = None
    for a, b in zip(points, points[1:]):
        ab = [b[axis] - a[axis] for axis in range(3)]
        ap = [point[axis] - a[axis] for axis in range(3)]
        segment_length = _measure_corridor_distance(a, b)
        t = (
            0.0
            if segment_length == 0
            else max(
                0.0,
                min(
                    1.0,
                    _measure_corridor_dot(ap, ab)
                    / (segment_length * segment_length),
                ),
            )
        )
        closest = [a[axis] + ab[axis] * t for axis in range(3)]
        distance = _measure_corridor_distance(point, closest)
        if best is None or distance < best:
            best = distance
    return (
        best
        if best is not None
        else _measure_corridor_distance(points[0], point)
    )


def _measure_corridor_point_at_station(
    centerline: "_measure_corridor_Sequence[_measure_corridor_Sequence[float]]",
    arc_lengths: "_measure_corridor_Sequence[float]",
    station: float,
) -> "_measure_corridor_Sequence[float]":
    for index in range(len(centerline) - 1):
        if arc_lengths[index + 1] >= station:
            span = arc_lengths[index + 1] - arc_lengths[index]
            t = (
                0.0
                if span == 0
                else (station - arc_lengths[index]) / span
            )
            return [
                centerline[index][axis]
                + (centerline[index + 1][axis] - centerline[index][axis]) * t
                for axis in range(3)
            ]
    return centerline[-1]
