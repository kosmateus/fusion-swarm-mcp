import math
import re
import adsk.core
import adsk.fusion
from collections.abc import Callable
from typing import Literal
from typing import cast


def _contains_length(
    design: "adsk.fusion.Design", expression: object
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
    manager = design.unitsManager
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
        raise ValueError("Expression evaluated to a non-finite value: " + expression)
    return value


def _contains_point(
    design: "adsk.fusion.Design", specification: object
) -> list[float]:
    if isinstance(specification, dict):
        if "point" in specification:
            specification = cast("object", specification["point"])
        elif "coordinates" in specification:
            specification = cast("object", specification["coordinates"])
    if not isinstance(specification, (list, tuple)):
        raise ValueError("Points require three length expressions")
    values = cast("list[object] | tuple[object, ...]", specification)
    if len(values) != 3:
        raise ValueError("Points require three length expressions")
    return [_contains_length(design, value) for value in values]


def _contains_direction(value: object) -> list[float]:
    if not isinstance(value, (list, tuple)):
        raise ValueError("Direction must be three finite unitless numbers")
    items = cast("list[object] | tuple[object, ...]", value)
    if len(items) != 3:
        raise ValueError("Direction must be three finite unitless numbers")
    values: list[float] = []
    for item in items:
        if (
            isinstance(item, bool)
            or not isinstance(item, (int, float))
            or not math.isfinite(item)
        ):
            raise ValueError("Direction must be three finite unitless numbers")
        values.append(float(item))
    norm = math.hypot(*values)
    if norm == 0 or not math.isfinite(norm):
        raise ValueError("Direction cannot be zero or have non-finite magnitude")
    return [item / norm for item in values]


def _contains_cylinder_distance(
    origin: list[float],
    direction: list[float],
    radius: float,
    height: float,
    point: list[float],
) -> float:
    delta = [point[index] - origin[index] for index in range(3)]
    axial = sum(delta[index] * direction[index] for index in range(3))
    radial = math.sqrt(
        sum(
            (delta[index] - direction[index] * axial) ** 2
            for index in range(3)
        )
    )
    if radial <= radius and 0.0 <= axial <= height:
        return min(radius - radial, axial, height - axial)
    radial_distance = max(radial - radius, 0.0)
    axial_distance = max(-axial, axial - height, 0.0)
    if radial <= radius:
        return -axial_distance
    if 0.0 <= axial <= height:
        return -radial_distance
    return -math.hypot(radial_distance, axial_distance)


def _contains_signed_cylinder(
    design: "adsk.fusion.Design",
    region: "dict[str, object]",
    point: list[float],
) -> float:
    origin = _contains_point(design, region["origin"])
    direction = _contains_direction(region["direction"])
    radius = _contains_length(design, region["radius"])
    height = _contains_length(design, region["height"])
    if radius <= 0 or height <= 0:
        raise ValueError("Cylinder radius and height must be positive")
    return _contains_cylinder_distance(origin, direction, radius, height, point)


def _contains_signed_ring(
    design: "adsk.fusion.Design",
    region: "dict[str, object]",
    point: list[float],
) -> float:
    origin = _contains_point(design, region["origin"])
    direction = _contains_direction(region["direction"])
    outer_radius = _contains_length(design, region["outerRadius"])
    inner_radius = _contains_length(design, region["innerRadius"])
    height = _contains_length(design, region["height"])
    if inner_radius < 0 or outer_radius <= inner_radius or height <= 0:
        raise ValueError("Ring requires 0 <= innerRadius < outerRadius and positive height")
    outer = _contains_cylinder_distance(
        origin, direction, outer_radius, height, point
    )
    inner = _contains_cylinder_distance(
        origin, direction, inner_radius, height, point
    )
    return min(outer, -inner)


def _contains_signed_box(
    design: "adsk.fusion.Design",
    region: "dict[str, object]",
    point: list[float],
) -> float:
    minimum = _contains_point(design, region["min"])
    maximum = _contains_point(design, region["max"])
    if any(minimum[index] > maximum[index] for index in range(3)):
        raise ValueError("Box minimum coordinates must not exceed maximum coordinates")
    if all(minimum[index] <= point[index] <= maximum[index] for index in range(3)):
        return min(
            min(point[index] - minimum[index], maximum[index] - point[index])
            for index in range(3)
        )
    squared_distance = 0.0
    for index in range(3):
        if point[index] < minimum[index]:
            squared_distance += (minimum[index] - point[index]) ** 2
        elif point[index] > maximum[index]:
            squared_distance += (point[index] - maximum[index]) ** 2
    return -math.sqrt(squared_distance)


def _contains_signed_sphere(
    design: "adsk.fusion.Design",
    region: "dict[str, object]",
    point: list[float],
) -> float:
    center = _contains_point(design, region["center"])
    radius = _contains_length(design, region["radius"])
    if radius <= 0:
        raise ValueError("Sphere radius must be positive")
    distance = math.sqrt(
        sum((point[index] - center[index]) ** 2 for index in range(3))
    )
    return radius - distance


def _contains_classify(
    distance: float, tolerance: float
) -> "Literal['error', 'inside', 'outside', 'boundary']":
    if not math.isfinite(distance):
        return "error"
    if distance > tolerance:
        return "inside"
    if distance < -tolerance:
        return "outside"
    return "boundary"


def _contains_result(
    doc: "_CadPinDocument",
    region: "dict[str, object]",
    results: "list[dict[str, object]]",
    tolerance: float,
    method: str,
    sampling_budget: int,
) -> "dict[str, object]":
    counts = {"inside": 0, "outside": 0, "boundary": 0, "error": 0, "unknown": 0}
    for row in results:
        classification = row["classification"]
        if classification == "inside":
            counts["inside"] += 1
        elif classification == "outside":
            counts["outside"] += 1
        elif classification == "boundary":
            counts["boundary"] += 1
        elif classification == "error":
            counts["error"] += 1
        else:
            counts["unknown"] += 1
    status = "unknown" if counts["unknown"] or counts["error"] else "pass"
    return {
        "schemaVersion": 1,
        "operation": "measure.contains",
        "documentIdentity": {"name": doc.name},
        "units": {"length": "cm", "angle": "rad"},
        "frame": {
            "space": "component",
            "component": {"kind": "component", "name": "root"},
        },
        "associativity": "snapshot",
        "warnings": [],
        "limitations": [
            "Native BRepBody.pointContainment has no tolerance; native signed distance uses minimum distance to the copied body faces. Unsupported or unknown SDK results remain unknown.",
            "Corridor clearance is geometric swept-section clearance, not CFD or a routing guarantee."
        ],
        "provenance": {"requirement": "GM20", "source": "docs/CONTAINMENT.md"},
        "affected": [],
        "results": results,
        "counts": counts,
        "boundaryTolerance": tolerance,
        "method": method,
        "samplingBudget": sampling_budget,
        "samplingUsed": len(results),
        "region": region,
        "status": status,
        "success": status == "pass",
    }


def _contains_analytic(
    doc: "_CadPinDocument",
    design: "adsk.fusion.Design",
    region: "dict[str, object]",
    point_specifications: "list[object]",
    tolerance_expression: object,
    method: str,
    sampling_budget: int,
    distance: "Callable[[adsk.fusion.Design, dict[str, object], list[float]], float]",
) -> "dict[str, object]":
    tolerance = _contains_length(design, tolerance_expression)
    if tolerance < 0:
        raise ValueError("boundaryTolerance must be nonnegative")
    results: list[dict[str, object]] = []
    for specification in point_specifications:
        point = _contains_point(design, specification)
        signed_distance = distance(design, region, point)
        results.append(
            {
                "point": point,
                "classification": _contains_classify(signed_distance, tolerance),
                "signedDistance": signed_distance,
                "boundaryDistance": abs(signed_distance),
            }
        )
    return _contains_result(
        doc, region, results, tolerance, method, sampling_budget
    )


def _contains_native_face_distance(
    measure_manager: "adsk.core.MeasureManager",
    body: "adsk.fusion.BRepBody",
    point: "adsk.core.Point3D",
) -> "float | None":
    faces = cast(
        "adsk.fusion.BRepFaces | None", getattr(body, "faces", None)
    )
    measure_minimum_distance = cast(
        "object", getattr(measure_manager, "measureMinimumDistance", None)
    )
    if faces is None or not callable(measure_minimum_distance):
        return None
    try:
        count = faces.count
        if type(count) is not int or count < 1:
            return None
        distances: list[float] = []
        for index in range(count):
            face = cast("adsk.fusion.BRepFace | None", faces.item(index))
            if face is None:
                return None
            measured = measure_minimum_distance(face, point)
            distance = cast("object", getattr(measured, "value", None))
            if (
                not isinstance(distance, (int, float))
                or not math.isfinite(distance)
                or distance < 0
            ):
                return None
            distances.append(float(distance))
        return min(distances)
    except Exception:
        return None


def _contains_native(
    doc: "_CadPinDocument",
    ctx: "CadContext",
    measure_manager: "adsk.core.MeasureManager",
    design: "adsk.fusion.Design",
    region: "dict[str, object]",
    point_specifications: "list[object]",
    tolerance: float,
    method: str,
    sampling_budget: int,
) -> "dict[str, object]":
    body = cast("adsk.fusion.BRepBody", ctx.resolve(region["ref"], "body"))
    native = cast(
        "adsk.fusion.BRepBody", getattr(body, "nativeObject", None) or body
    )
    occurrence = cast(
        "adsk.fusion.Occurrence | None", getattr(body, "assemblyContext", None)
    )

    def unknown_rows(reason: str) -> "list[dict[str, object]]":
        return [
            {
                "point": point,
                "classification": "unknown",
                "signedDistance": None,
                "boundaryDistance": None,
                "reason": reason,
            }
            for point in points
        ]

    points = [_contains_point(design, specification) for specification in point_specifications]
    try:
        manager = adsk.fusion.TemporaryBRepManager.get()
        target = cast("adsk.fusion.BRepBody | None", manager.copy(native))
    except Exception as exc:
        return _contains_result(
            doc,
            region,
            unknown_rows("Temporary BRep copy failed: %s" % exc),
            tolerance,
            method,
            sampling_budget,
        )
    if target is None:
        return _contains_result(
            doc,
            region,
            unknown_rows("Temporary BRep copy failed"),
            tolerance,
            method,
            sampling_budget,
        )
    if occurrence is not None:
        try:
            transformed = manager.transform(target, occurrence.transform2)
        except Exception as exc:
            return _contains_result(
                doc,
                region,
                unknown_rows("Temporary body transform failed: %s" % exc),
                tolerance,
                method,
                sampling_budget,
            )
        if not transformed:
            return _contains_result(
                doc,
                region,
                unknown_rows("Temporary body transform failed"),
                tolerance,
                method,
                sampling_budget,
            )
    try:
        inside_state = cast(
            "adsk.fusion.PointContainment",
            adsk.fusion.PointContainment.PointInsidePointContainment,
        )
        on_state = cast(
            "adsk.fusion.PointContainment",
            adsk.fusion.PointContainment.PointOnPointContainment,
        )
        outside_state = cast(
            "adsk.fusion.PointContainment",
            adsk.fusion.PointContainment.PointOutsidePointContainment,
        )
        unknown_state = cast(
            "adsk.fusion.PointContainment",
            adsk.fusion.PointContainment.UnknownPointContainment,
        )
    except AttributeError as exc:
        return _contains_result(
            doc,
            region,
            unknown_rows("PointContainment values are unavailable: %s" % exc),
            tolerance,
            method,
            sampling_budget,
        )

    results: list[dict[str, object]] = []
    for coordinates in points:
        try:
            sdk_point = adsk.core.Point3D.create(*coordinates)
            if sdk_point is None:
                raise RuntimeError("Create containment point failed")
        except Exception as exc:
            results.append(
                {
                    "point": coordinates,
                    "classification": "unknown",
                    "signedDistance": None,
                    "boundaryDistance": None,
                    "reason": "Point3D creation failed: %s" % exc,
                }
            )
            continue
        try:
            state = target.pointContainment(sdk_point)
        except Exception as exc:
            results.append(
                {
                    "point": coordinates,
                    "classification": "unknown",
                    "signedDistance": None,
                    "boundaryDistance": None,
                    "reason": "BRepBody.pointContainment failed: %s" % exc,
                }
            )
            continue
        if state == unknown_state:
            results.append(
                {
                    "point": coordinates,
                    "classification": "unknown",
                    "signedDistance": None,
                    "boundaryDistance": None,
                    "reason": "BRepBody.pointContainment returned UnknownPointContainment",
                }
            )
            continue
        if state == on_state:
            results.append(
                {
                    "point": coordinates,
                    "classification": "boundary",
                    "signedDistance": 0.0,
                    "boundaryDistance": 0.0,
                }
            )
            continue
        if state not in (inside_state, outside_state):
            results.append(
                {
                    "point": coordinates,
                    "classification": "unknown",
                    "signedDistance": None,
                    "boundaryDistance": None,
                    "reason": "BRepBody.pointContainment returned an unrecognized value",
                }
            )
            continue
        distance = _contains_native_face_distance(
            measure_manager, target, sdk_point
        )
        if distance is None:
            results.append(
                {
                    "point": coordinates,
                    "classification": "unknown",
                    "signedDistance": None,
                    "boundaryDistance": None,
                    "reason": "Minimum distance to copied BRepBody faces is unavailable",
                }
            )
            continue
        signed_distance = distance if state == inside_state else -distance
        results.append(
            {
                "point": coordinates,
                "classification": _contains_classify(signed_distance, tolerance),
                "signedDistance": signed_distance,
                "boundaryDistance": distance,
            }
        )
    return _contains_result(
        doc, region, results, tolerance, method, sampling_budget
    )
