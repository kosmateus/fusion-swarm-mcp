import math as _sketch_profile_math
import time as _sketch_profile_time
from typing import cast as _sketch_profile_cast

import adsk.core as _sketch_profile_core
import adsk.fusion as _sketch_profile_fusion


def _sketch_profile_distance(
    first: list[float], second: list[float]
) -> float:
    return _sketch_profile_math.dist(first, second)


def _sketch_profile_segment_distance(
    point: list[float], start: list[float], end: list[float]
) -> float:
    delta = [right - left for left, right in zip(start, end)]
    norm = sum(value * value for value in delta)
    parameter = (
        max(
            0.0,
            min(
                1.0,
                sum(
                    (value - origin) * direction
                    for value, origin, direction in zip(point, start, delta)
                )
                / norm,
            ),
        )
        if norm
        else 0.0
    )
    return _sketch_profile_distance(
        point,
        [origin + parameter * direction for origin, direction in zip(start, delta)],
    )


def _sketch_profile_segments_overlap(
    start: list[float],
    end: list[float],
    other_start: list[float],
    other_end: list[float],
    tolerance: float,
) -> bool:
    delta_x = end[0] - start[0]
    delta_y = end[1] - start[1]
    length = _sketch_profile_math.hypot(delta_x, delta_y)
    if length <= 1e-12:
        return False
    unit_x = delta_x / length
    unit_y = delta_y / length

    def perpendicular(point: list[float]) -> float:
        return abs(
            delta_x * (point[1] - start[1])
            - delta_y * (point[0] - start[0])
        ) / length

    if (
        perpendicular(other_start) > tolerance
        or perpendicular(other_end) > tolerance
    ):
        return False

    def project(point: list[float]) -> float:
        return (point[0] - start[0]) * unit_x + (point[1] - start[1]) * unit_y

    first = project(other_start)
    last = project(other_end)
    return min(length, max(first, last)) - max(0.0, min(first, last)) > 1e-12


def _sketch_profile_intersections(
    polylines: list[list[list[float]]], tolerance: float, deadline: float
) -> list[dict[str, object]]:
    segments = [
        (curve, index, start, end)
        for curve, points in enumerate(polylines)
        for index, (start, end) in enumerate(zip(points, points[1:]))
    ]
    found: list[dict[str, object]] = []
    for index, (curve, segment, start, end) in enumerate(segments):
        if _sketch_profile_time.monotonic() > deadline:
            raise ValueError("Curve analysis budget exceeded")
        for other_curve, other_segment, other_start, other_end in segments[index + 1 :]:
            adjacent = curve == other_curve and (
                abs(segment - other_segment) == 1
                or segment == 0
                and other_segment == len(polylines[curve]) - 2
                and _sketch_profile_distance(start, other_end) <= tolerance
            )
            overlapping = _sketch_profile_segments_overlap(
                start, end, other_start, other_end, tolerance
            )
            if adjacent:
                if overlapping:
                    found.append(
                        {
                            "curves": [curve, other_curve],
                            "segments": [segment, other_segment],
                            "kind": "overlap",
                        }
                    )
                continue
            if any(
                max(start[axis], end[axis]) + tolerance
                < min(other_start[axis], other_end[axis])
                or max(other_start[axis], other_end[axis]) + tolerance
                < min(start[axis], end[axis])
                for axis in (0, 1)
            ):
                continue
            first_side = (end[0] - start[0]) * (other_start[1] - start[1]) - (
                end[1] - start[1]
            ) * (other_start[0] - start[0])
            second_side = (end[0] - start[0]) * (other_end[1] - start[1]) - (
                end[1] - start[1]
            ) * (other_end[0] - start[0])
            third_side = (other_end[0] - other_start[0]) * (
                start[1] - other_start[1]
            ) - (other_end[1] - other_start[1]) * (
                start[0] - other_start[0]
            )
            fourth_side = (other_end[0] - other_start[0]) * (
                end[1] - other_start[1]
            ) - (other_end[1] - other_start[1]) * (
                end[0] - other_start[0]
            )
            proper = (
                first_side * second_side < 0 and third_side * fourth_side < 0
            )
            touching = min(
                _sketch_profile_segment_distance(start, other_start, other_end),
                _sketch_profile_segment_distance(end, other_start, other_end),
                _sketch_profile_segment_distance(other_start, start, end),
                _sketch_profile_segment_distance(other_end, start, end),
            ) <= tolerance
            shared = curve != other_curve and any(
                _sketch_profile_distance(first, second) <= tolerance
                for first in (start, end)
                for second in (other_start, other_end)
            )
            if overlapping or proper or touching and not shared:
                found.append(
                    {
                        "curves": [curve, other_curve],
                        "segments": [segment, other_segment],
                        "kind": (
                            "overlap"
                            if overlapping
                            else "crossing"
                            if proper
                            else "nearContact"
                        ),
                    }
                )
    return found


def _sketch_profile_single_intersections(
    points: list[list[float]], tolerance: float, deadline: float
) -> list[dict[str, object]]:
    segments = [
        (index, start, end)
        for index, (start, end) in enumerate(zip(points, points[1:]))
    ]
    found: list[dict[str, object]] = []
    for index, (segment, start, end) in enumerate(segments):
        if _sketch_profile_time.monotonic() > deadline:
            raise ValueError("Curve analysis budget exceeded")
        for other_segment, other_start, other_end in segments[index + 1 :]:
            adjacent = abs(segment - other_segment) == 1 or (
                segment == 0
                and other_segment == len(points) - 2
                and _sketch_profile_distance(start, other_end) <= tolerance
            )
            overlapping = _sketch_profile_segments_overlap(
                start, end, other_start, other_end, tolerance
            )
            if adjacent:
                if overlapping:
                    found.append(
                        {
                            "curves": [0, 0],
                            "segments": [segment, other_segment],
                            "kind": "overlap",
                        }
                    )
                continue
            if any(
                max(start[axis], end[axis]) + tolerance
                < min(other_start[axis], other_end[axis])
                or max(other_start[axis], other_end[axis]) + tolerance
                < min(start[axis], end[axis])
                for axis in (0, 1)
            ):
                continue
            first_side = (end[0] - start[0]) * (other_start[1] - start[1]) - (
                end[1] - start[1]
            ) * (other_start[0] - start[0])
            second_side = (end[0] - start[0]) * (other_end[1] - start[1]) - (
                end[1] - start[1]
            ) * (other_end[0] - start[0])
            third_side = (other_end[0] - other_start[0]) * (
                start[1] - other_start[1]
            ) - (other_end[1] - other_start[1]) * (
                start[0] - other_start[0]
            )
            fourth_side = (other_end[0] - other_start[0]) * (
                end[1] - other_start[1]
            ) - (other_end[1] - other_start[1]) * (
                end[0] - other_start[0]
            )
            proper = (
                first_side * second_side < 0 and third_side * fourth_side < 0
            )
            touching = min(
                _sketch_profile_segment_distance(start, other_start, other_end),
                _sketch_profile_segment_distance(end, other_start, other_end),
                _sketch_profile_segment_distance(other_start, start, end),
                _sketch_profile_segment_distance(other_end, start, end),
            ) <= tolerance
            if overlapping or proper or touching:
                found.append(
                    {
                        "curves": [0, 0],
                        "segments": [segment, other_segment],
                        "kind": (
                            "overlap"
                            if overlapping
                            else "crossing"
                            if proper
                            else "nearContact"
                        ),
                    }
                )
    return found


def _sketch_profile_sketch_ref(
    sketch: "_sketch_profile_fusion.Sketch",
) -> dict[str, object]:
    token = sketch.entityToken
    if not token:
        raise ValueError("Sketch reference has no entity token")
    return {
        "token": token,
        "kind": "sketch",
        "name": sketch.name,
        "component": {"kind": "component", "name": "root"},
    }


def _sketch_profile_entity_ref(
    entity: "_sketch_profile_fusion.SketchCurve",
) -> dict[str, object]:
    token = entity.entityToken
    if not token:
        raise ValueError("Sketch curve reference has no entity token")
    return {
        "token": token,
        "kind": entity.objectType.split("::")[-1],
        "component": {"kind": "component", "name": "root"},
    }


def _sketch_profile_create_lines(
    sketch: "_sketch_profile_fusion.Sketch",
    geometry: list[dict[str, object]],
    created: list["_sketch_profile_fusion.SketchCurve"],
) -> None:
    prepared: list[
        tuple["_sketch_profile_core.Point3D", "_sketch_profile_core.Point3D"]
    ] = []
    for spec in geometry:
        start = _sketch_profile_cast(list[float], spec["start"])
        end = _sketch_profile_cast(list[float], spec["end"])
        start_point = _sketch_profile_core.Point3D.create(
            start[0], start[1], start[2]
        )
        end_point = _sketch_profile_core.Point3D.create(end[0], end[1], end[2])
        if start_point is None or end_point is None:
            raise ValueError("Fusion could not create sketch profile points")
        prepared.append((start_point, end_point))
    for start_point, end_point in prepared:
        entity = sketch.sketchCurves.sketchLines.addByTwoPoints(
            start_point, end_point
        )
        created.append(entity)


def _sketch_profile_create_splines_open(
    sketch: "_sketch_profile_fusion.Sketch",
    geometry: list[dict[str, object]],
    created: list["_sketch_profile_fusion.SketchCurve"],
) -> None:
    prepared: list["_sketch_profile_core.ObjectCollection"] = []
    for spec in geometry:
        coordinates = _sketch_profile_cast(
            list[list[float]], spec["points"]
        )
        points = _sketch_profile_core.ObjectCollection.create()
        for coordinate in coordinates:
            point = _sketch_profile_core.Point3D.create(
                coordinate[0], coordinate[1], coordinate[2]
            )
            if point is None:
                raise ValueError("Fusion could not create sketch profile point")
            points.add(point)
        prepared.append(points)
    for points in prepared:
        entity = sketch.sketchCurves.sketchFittedSplines.add(points)
        created.append(entity)


def _sketch_profile_create_splines_closed(
    sketch: "_sketch_profile_fusion.Sketch",
    geometry: list[dict[str, object]],
    created: list["_sketch_profile_fusion.SketchCurve"],
) -> None:
    prepared: list["_sketch_profile_core.ObjectCollection"] = []
    for spec in geometry:
        coordinates = _sketch_profile_cast(
            list[list[float]], spec["points"]
        )
        points = _sketch_profile_core.ObjectCollection.create()
        for coordinate in coordinates:
            point = _sketch_profile_core.Point3D.create(
                coordinate[0], coordinate[1], coordinate[2]
            )
            if point is None:
                raise ValueError("Fusion could not create sketch profile point")
            points.add(point)
        prepared.append(points)
    for points in prepared:
        entity = sketch.sketchCurves.sketchFittedSplines.add(points)
        created.append(entity)
        entity.isClosed = True


def _sketch_profile_inspection(
    entities: list["_sketch_profile_fusion.SketchCurve"],
    tolerance: float,
    maximum: int,
    deadline: float,
) -> dict[str, object]:
    polylines: list[list[list[float]]] = []
    curves: list[dict[str, object]] = []
    cusps: list[dict[str, object]] = []
    total = 0
    for index, entity in enumerate(entities):
        if _sketch_profile_time.monotonic() > deadline:
            raise ValueError("Curve analysis budget exceeded")
        geometry = _sketch_profile_cast(
            "_sketch_profile_core.Curve3D", getattr(entity, "geometry")
        )
        evaluator = geometry.evaluator
        success, start, end = evaluator.getParameterExtents()
        if not success:
            raise ValueError("Curve evaluator has no bounded parameter range")
        success, points = evaluator.getStrokes(start, end, tolerance)
        if not success or len(points) < 2:
            raise ValueError("Curve stroke evaluation failed")
        total += len(points)
        if total > maximum:
            raise ValueError("Native stroke count exceeds maxSamples")
        polyline = [[point.x, point.y, point.z] for point in points]
        if any(abs(point[2]) > tolerance for point in polyline):
            raise ValueError("Planar curve inspection requires sketchXY geometry")
        polylines.append(polyline)
        radii: list[float] = []
        unknown = False
        for sample in range(65):
            parameter = start + (end - start) * sample / 64
            success, direction, curvature = evaluator.getCurvature(parameter)
            derivative_success, tangent = evaluator.getFirstDerivative(parameter)
            if not success or not derivative_success:
                unknown = True
                continue
            speed = _sketch_profile_math.hypot(tangent.x, tangent.y)
            if speed < 1e-12:
                cusps.append(
                    {
                        "curve": index,
                        "parameter": parameter,
                        "reason": "zero derivative",
                    }
                )
                continue
            if curvature > 0:
                radii.append(1.0 / curvature)
        curves.append(
            {
                "entity": _sketch_profile_entity_ref(entity),
                "closed": _sketch_profile_distance(polyline[0], polyline[-1])
                <= tolerance,
                "sampledMinimumRadius": min(radii) if radii else None,
                "curvatureStatus": "unknown" if unknown else "pass",
                "curvatureSamples": 65,
                "continuity": {"G0": "unknown", "G1": "unknown", "G2": "unknown"},
            }
        )
    groups: list[list[int]] = []
    for index, points in enumerate(polylines):
        adjacent = [
            group
            for group in groups
            if any(
                any(
                    _sketch_profile_distance(first, second) <= tolerance
                    for first in (points[0], points[-1])
                    for second in (polylines[other][0], polylines[other][-1])
                )
                for other in group
            )
        ]
        joined = [index]
        for group in adjacent:
            joined.extend(group)
            groups.remove(group)
        groups.append(joined)
    loops: list[dict[str, object]] = []
    for group in groups:
        endpoints = [
            point for index in group for point in (polylines[index][0], polylines[index][-1])
        ]
        closed = all(
            sum(
                _sketch_profile_distance(point, other) <= tolerance
                for other in endpoints
            )
            == 2
            for point in endpoints
        )
        loops.append({"curveIndexes": group, "closed": closed})
    intersections = _sketch_profile_intersections(polylines, tolerance, deadline)
    return {
        "curves": curves,
        "loops": loops,
        "selfIntersections": intersections,
        "cusps": cusps,
        "strokeCount": total,
        "strokeTolerance": tolerance,
        "polylines": polylines,
        "status": (
            "fail"
            if intersections or cusps
            else "unknown"
            if any(curve["curvatureStatus"] == "unknown" for curve in curves)
            else "pass"
        ),
        "method": "Tolerance-bounded evaluator strokes; sampled signed curvature; endpoint connectivity",
        "limitations": [
            "No continuous global curvature/self-contact certificate. G0/G1/G2 at joins not evaluated."
        ],
    }


def _sketch_profile_inspection_line(
    entities: list["_sketch_profile_fusion.SketchCurve"],
    tolerance: float,
    maximum: int,
    deadline: float,
) -> dict[str, object]:
    if _sketch_profile_time.monotonic() > deadline:
        raise ValueError("Curve analysis budget exceeded")
    entity = entities[0]
    geometry = _sketch_profile_cast(
        "_sketch_profile_core.Curve3D", getattr(entity, "geometry")
    )
    evaluator = geometry.evaluator
    success, start, end = evaluator.getParameterExtents()
    if not success:
        raise ValueError("Curve evaluator has no bounded parameter range")
    success, points = evaluator.getStrokes(start, end, tolerance)
    if not success or len(points) < 2:
        raise ValueError("Curve stroke evaluation failed")
    if len(points) > maximum:
        raise ValueError("Native stroke count exceeds maxSamples")
    polyline = [[point.x, point.y, point.z] for point in points]
    if any(abs(point[2]) > tolerance for point in polyline):
        raise ValueError("Planar curve inspection requires sketchXY geometry")
    return {
        "curves": [
            {
                "entity": _sketch_profile_entity_ref(entity),
                "closed": False,
                "sampledMinimumRadius": None,
                "curvatureStatus": "pass",
                "curvatureSamples": 0,
                "continuity": {"G0": "unknown", "G1": "unknown", "G2": "unknown"},
            }
        ],
        "loops": [{"curveIndexes": [0], "closed": False}],
        "selfIntersections": [],
        "cusps": [],
        "strokeCount": len(points),
        "strokeTolerance": tolerance,
        "polylines": [polyline],
        "status": "pass",
        "method": "Tolerance-bounded evaluator strokes; native SketchLine geometry",
        "limitations": [
            "No continuous global curvature/self-contact certificate. G0/G1/G2 at joins not evaluated."
        ],
    }


def _sketch_profile_inspection_spline_single(
    entities: list["_sketch_profile_fusion.SketchCurve"],
    tolerance: float,
    maximum: int,
    deadline: float,
) -> dict[str, object]:
    if _sketch_profile_time.monotonic() > deadline:
        raise ValueError("Curve analysis budget exceeded")
    entity = entities[0]
    geometry = _sketch_profile_cast(
        "_sketch_profile_core.Curve3D", getattr(entity, "geometry")
    )
    evaluator = geometry.evaluator
    success, start, end = evaluator.getParameterExtents()
    if not success:
        raise ValueError("Curve evaluator has no bounded parameter range")
    success, points = evaluator.getStrokes(start, end, tolerance)
    if not success or len(points) < 2:
        raise ValueError("Curve stroke evaluation failed")
    if len(points) > maximum:
        raise ValueError("Native stroke count exceeds maxSamples")
    polyline = [[point.x, point.y, point.z] for point in points]
    if any(abs(point[2]) > tolerance for point in polyline):
        raise ValueError("Planar curve inspection requires sketchXY geometry")
    radii: list[float] = []
    cusps: list[dict[str, object]] = []
    unknown = False
    for sample in range(65):
        parameter = start + (end - start) * sample / 64
        success, direction, curvature = evaluator.getCurvature(parameter)
        derivative_success, tangent = evaluator.getFirstDerivative(parameter)
        if not success or not derivative_success:
            unknown = True
            continue
        speed = _sketch_profile_math.hypot(tangent.x, tangent.y)
        if speed < 1e-12:
            cusps.append(
                {"curve": 0, "parameter": parameter, "reason": "zero derivative"}
            )
            continue
        if curvature > 0:
            radii.append(1.0 / curvature)
    closed = _sketch_profile_distance(polyline[0], polyline[-1]) <= tolerance
    intersections = _sketch_profile_single_intersections(
        polyline, tolerance, deadline
    )
    return {
        "curves": [
            {
                "entity": _sketch_profile_entity_ref(entity),
                "closed": closed,
                "sampledMinimumRadius": min(radii) if radii else None,
                "curvatureStatus": "unknown" if unknown else "pass",
                "curvatureSamples": 65,
                "continuity": {"G0": "unknown", "G1": "unknown", "G2": "unknown"},
            }
        ],
        "loops": [{"curveIndexes": [0], "closed": closed}],
        "selfIntersections": intersections,
        "cusps": cusps,
        "strokeCount": len(points),
        "strokeTolerance": tolerance,
        "polylines": [polyline],
        "status": (
            "fail"
            if intersections or cusps
            else "unknown"
            if unknown
            else "pass"
        ),
        "method": "Tolerance-bounded evaluator strokes; sampled signed curvature",
        "limitations": [
            "No continuous global curvature/self-contact certificate. G0/G1/G2 at joins not evaluated."
        ],
    }
