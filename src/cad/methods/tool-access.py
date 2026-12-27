import math as _tool_access_math
import re as _tool_access_re
from typing import cast as _tool_access_cast


if _TOOL_ACCESS_TYPE_CHECKING:
    from collections.abc import Callable as _ToolAccessCallable
    from typing import Protocol as _ToolAccessProtocol

    class _ToolAccessUnitsManager(_ToolAccessProtocol):
        def isValidExpression(self, expression: str, units: str) -> bool: ...

        def evaluateExpression(self, expression: str, units: str) -> float: ...

    _ToolAccessGeometry = tuple[
        float,
        float,
        float,
        bool,
        bool,
        float,
    ]
    _ToolAccessDistance = _ToolAccessCallable[
        [_ToolAccessUnitsManager, dict[str, object], list[float]], float
    ]


def _tool_access_length(
    manager: "_ToolAccessUnitsManager", expression: str
) -> float:
    expression = expression.strip()
    words = _tool_access_cast(
        "list[str]",
        _tool_access_re.findall(
            r"[A-Za-z_][A-Za-z_0-9]*",
            _tool_access_re.sub(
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
    if not _tool_access_math.isfinite(value):
        raise ValueError("Expression evaluated to a non-finite value: " + expression)
    return float(value)


def _tool_access_point(
    manager: "_ToolAccessUnitsManager", coordinates: object
) -> list[float]:
    coordinates = _tool_access_cast("list[str]", coordinates)
    return [_tool_access_length(manager, value) for value in coordinates]


def _tool_access_geometry(
    manager: "_ToolAccessUnitsManager", data: dict[str, object]
) -> "_ToolAccessGeometry":
    tool = _tool_access_cast("dict[str, object]", data["tool"])
    diameter = _tool_access_length(
        manager, _tool_access_cast("str", tool["diameter"])
    )
    length = _tool_access_length(manager, _tool_access_cast("str", tool["length"]))
    if diameter <= 0 or length <= 0:
        raise ValueError("tool diameter and length must be positive")

    target = _tool_access_cast("dict[str, object]", data["target"])
    target_origin = _tool_access_point(manager, target["origin"])
    target_axis = _tool_access_cast("list[float]", target["axis"])
    engagement_depth = _tool_access_length(
        manager, _tool_access_cast("str", target["engagementDepth"])
    )
    if engagement_depth < 0:
        raise ValueError("engagementDepth must be nonnegative")

    entry = _tool_access_cast("dict[str, object]", data["entry"])
    entry_origin = _tool_access_point(manager, entry["origin"])
    entry_direction = _tool_access_cast("list[float]", entry["direction"])

    engage_point = [
        target_origin[index] + target_axis[index] * engagement_depth
        for index in range(3)
    ]
    to_target = [
        engage_point[index] - entry_origin[index] for index in range(3)
    ]
    reach = _tool_access_math.sqrt(sum(item * item for item in to_target))
    axis_aligned = (
        reach > 0
        and sum(
            entry_direction[index] * to_target[index] / reach
            for index in range(3)
        )
        > 1 - 1e-9
    )
    return (
        reach,
        diameter,
        length,
        reach <= length,
        axis_aligned,
        engagement_depth,
    )


def _tool_access_point_obstacle_distance(
    manager: "_ToolAccessUnitsManager",
    obstacle: dict[str, object],
    point: list[float],
) -> float:
    center = _tool_access_point(manager, obstacle["point"])
    radius = _tool_access_length(
        manager, _tool_access_cast("str", obstacle["radius"])
    )
    return (
        _tool_access_math.sqrt(
            sum((point[index] - center[index]) ** 2 for index in range(3))
        )
        - radius
    )


def _tool_access_box_obstacle_distance(
    manager: "_ToolAccessUnitsManager",
    obstacle: dict[str, object],
    point: list[float],
) -> float:
    box = _tool_access_cast("dict[str, object]", obstacle["box"])
    minimum = _tool_access_point(manager, box["min"])
    maximum = _tool_access_point(manager, box["max"])
    closest = [
        max(minimum[index], min(maximum[index], point[index]))
        for index in range(3)
    ]
    return _tool_access_math.sqrt(
        sum((point[index] - closest[index]) ** 2 for index in range(3))
    )


def _tool_access_contract(
    document: "_CadPinDocument",
    geometry: "_ToolAccessGeometry",
    clearances: list[dict[str, object]],
    min_clearance: float | None,
    blockers: list[object],
    reachable: bool,
) -> dict[str, object]:
    status = "pass" if reachable else "fail"
    return {
        "schemaVersion": 1,
        "operation": "tool.access",
        "documentIdentity": {"name": document.name},
        "units": {"length": "cm", "angle": "rad"},
        "frame": {
            "space": "component",
            "component": {"kind": "component", "name": "root"},
        },
        "associativity": "snapshot",
        "warnings": [],
        "method": "GM27 local assembly-sequence/service/tool/fixture geometry recipe",
        "limitations": [
            "An exploded endpoint is not a feasible insertion path; swept access is sampled along the withdrawal and reported as bounds, never a continuous proof.",
            "Flexible media (wires/hoses) are never rigidized into assembly joints; they are recorded as disconnection prerequisites only.",
            "A cylindrical tool envelope is a simplification, not a full fingers/grip model.",
        ],
        "provenance": {
            "requirement": "GM27",
            "source": "docs/ASSEMBLY_SEQUENCE.md",
        },
        "affected": [],
        "reachable": reachable,
        "reach": geometry[0],
        "toolDiameter": geometry[1],
        "toolLength": geometry[2],
        "lengthSufficient": geometry[3],
        "axisAligned": geometry[4],
        "engagementDepth": geometry[5],
        "clearances": clearances,
        "minClearance": min_clearance,
        "blockers": blockers,
        "status": status,
        "success": status == "pass",
    }


def _tool_access_result_no_obstacles(
    document: "_CadPinDocument", geometry: "_ToolAccessGeometry"
) -> dict[str, object]:
    reachable = geometry[3] and geometry[4]
    return _tool_access_contract(document, geometry, [], None, [], reachable)


def _tool_access_result_obstacles(
    document: "_CadPinDocument",
    manager: "_ToolAccessUnitsManager",
    geometry: "_ToolAccessGeometry",
    data: dict[str, object],
    obstacles: list[tuple[dict[str, object], "_ToolAccessDistance"]],
    minimum: float,
    samples: int,
) -> dict[str, object]:
    reach = geometry[0]
    entry = _tool_access_cast("dict[str, object]", data["entry"])
    entry_origin = _tool_access_point(manager, entry["origin"])
    entry_direction = _tool_access_cast("list[float]", entry["direction"])
    tool_radius = geometry[1] / 2.0
    rows: list[dict[str, object]] = []
    blockers: list[object] = []
    min_clearance: float | None = None
    for obstacle, distance in obstacles:
        obstacle_min = _tool_access_math.inf
        for index in range(samples + 1):
            station = reach * index / samples if reach > 0 else 0.0
            point = [
                entry_origin[axis] + entry_direction[axis] * station
                for axis in range(3)
            ]
            clearance = distance(manager, obstacle, point) - tool_radius
            obstacle_min = min(obstacle_min, clearance)
        measured = obstacle_min
        name = obstacle.get("name", "unnamed")
        blocked = measured < minimum
        rows.append(
            {"obstacle": name, "minClearance": measured, "blocks": blocked}
        )
        if blocked:
            blockers.append(name)
        if min_clearance is None or measured < min_clearance:
            min_clearance = measured
    reachable = geometry[3] and geometry[4] and not blockers
    return _tool_access_contract(
        document, geometry, rows, min_clearance, blockers, reachable
    )
