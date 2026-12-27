import math as _spq_math
import re as _spq_re
import time as _spq_time
from collections.abc import Iterable as _spq_Iterable
from typing import cast as _spq_cast
import adsk.core as _spq_core
import adsk.fusion as _spq_fusion


def _spq_status(statuses: "_spq_Iterable[str]") -> str:
    values = list(statuses)
    if "fail" in values:
        return "fail"
    if not values or "unknown" in values:
        return "unknown"
    return "pass"


def _spq_number(value: object, name: str, positive: bool = False) -> float:
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        raise ValueError(name + " must be a finite number")
    number = float(value)
    if not _spq_math.isfinite(number) or positive and number <= 0:
        raise ValueError(name + " must be finite" + (" and positive" if positive else ""))
    return number


def _spq_length(
    design: "adsk.fusion.Design",
    value: object,
    name: str,
    positive: bool = True,
) -> float:
    if not isinstance(value, str) or not value.strip():
        raise ValueError(name + " must be a length expression")
    expression = value.strip()
    words = _spq_cast(
        "list[str]",
        _spq_re.findall(
            r"[A-Za-z_][A-Za-z_0-9]*",
            _spq_re.sub(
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
        raise ValueError("Explicit units or a parameter reference are required: " + expression)
    manager = design.unitsManager
    if not manager.isValidExpression(expression, "cm"):
        raise ValueError(
            "Invalid or incompatible expression %r for units %r" % (expression, "cm")
        )
    if manager.isValidExpression(expression, _CAD_UNITLESS):
        raise ValueError("Dimensionless expression cannot implicitly acquire units: " + expression)
    return _spq_number(manager.evaluateExpression(expression, "cm"), name, positive)


def _spq_point(
    design: "adsk.fusion.Design", coordinates: object, name: str
) -> list[float]:
    if not isinstance(coordinates, (list, tuple)):
        raise ValueError("Expected three unit-bearing length expressions")
    values = _spq_cast("list[object] | tuple[object, ...]", coordinates)
    if len(values) != 3:
        raise ValueError("Expected three unit-bearing length expressions")
    point = _spq_core.Point3D.create(
        *(
            _spq_length(design, coordinate, name, False)
            for coordinate in values
        )
    )
    if point is None:
        raise ValueError("Fusion could not create the query point")
    return [point.x, point.y, point.z]


def _spq_vector(value: object) -> list[float]:
    if not isinstance(value, list):
        raise ValueError("Expected a finite three-coordinate point")
    coordinates = _spq_cast("list[object]", value)
    if len(coordinates) != 3:
        raise ValueError("Expected a finite three-coordinate point")
    return [_spq_number(coordinate, "coordinate") for coordinate in coordinates]


def _spq_distance(a: object, b: object) -> float:
    left, right = _spq_vector(a), _spq_vector(b)
    return _spq_math.sqrt(sum((x - y) ** 2 for x, y in zip(left, right)))


def _spq_compare_number(
    label: str,
    actual: object,
    expected: object,
    tolerance: float,
    method: str = "analytic",
) -> "JsonObject":
    expected_number = _spq_number(expected, label)
    if actual is None:
        return {
            "check": label,
            "status": "unknown",
            "actual": None,
            "expected": expected_number,
            "method": method,
        }
    actual_number = _spq_number(actual, label)
    error = abs(actual_number - expected_number)
    status = "pass" if error <= tolerance else "fail"
    return {
        "check": label,
        "status": status,
        "actual": actual_number,
        "expected": expected_number,
        "error": error,
        "tolerance": tolerance,
        "method": method,
    }


def _spq_compare_point(
    label: str,
    actual: object,
    expected: list[float],
    tolerance: float,
    method: str = "analytic",
) -> "JsonObject":
    if actual is None:
        return {
            "check": label,
            "status": "unknown",
            "actual": None,
            "expected": expected,
            "method": method,
        }
    actual_point = _spq_vector(actual)
    error = _spq_distance(actual_point, expected)
    status = "pass" if error <= tolerance else "fail"
    return {
        "check": label,
        "status": status,
        "actual": actual_point,
        "expected": expected,
        "error": error,
        "tolerance": tolerance,
        "method": method,
    }


def _spq_segment_distance(
    point: list[float], start: list[float], end: list[float]
) -> float:
    delta = [right - left for left, right in zip(start, end)]
    norm = sum(value * value for value in delta)
    t = (
        max(
            0.0,
            min(
                1.0,
                sum((p - a) * d for p, a, d in zip(point, start, delta)) / norm,
            ),
        )
        if norm
        else 0.0
    )
    nearest = [a + t * d for a, d in zip(start, delta)]
    return _spq_distance(point, nearest)


def _spq_intersections(
    polylines: list[list[list[float]]], tolerance: float, deadline: float
) -> list["JsonObject"]:
    segments = [
        (curve, index, start, end)
        for curve, points in enumerate(polylines)
        for index, (start, end) in enumerate(zip(points, points[1:]))
    ]
    found: list["JsonObject"] = []

    def cross(a: list[float], b: list[float], c: list[float]) -> float:
        return (b[0] - a[0]) * (c[1] - a[1]) - (b[1] - a[1]) * (c[0] - a[0])

    for index, (curve, segment, a, b) in enumerate(segments):
        if _spq_time.monotonic() > deadline:
            raise ValueError("Curve analysis budget exceeded")
        for other_curve, other_segment, c, d in segments[index + 1 :]:
            if curve == other_curve and (
                abs(segment - other_segment) == 1
                or segment == 0
                and other_segment == len(polylines[curve]) - 2
                and _spq_distance(a, d) <= tolerance
            ):
                continue
            if any(
                max(a[axis], b[axis]) + tolerance < min(c[axis], d[axis])
                or max(c[axis], d[axis]) + tolerance < min(a[axis], b[axis])
                for axis in (0, 1)
            ):
                continue
            proper = (
                cross(a, b, c) * cross(a, b, d) < 0
                and cross(c, d, a) * cross(c, d, b) < 0
            )
            touching = min(
                _spq_segment_distance(a, c, d),
                _spq_segment_distance(b, c, d),
                _spq_segment_distance(c, a, b),
                _spq_segment_distance(d, a, b),
            ) <= tolerance
            shared = curve != other_curve and any(
                _spq_distance(left, right) <= tolerance
                for left in (a, b)
                for right in (c, d)
            )
            if proper or touching and not shared:
                found.append(
                    {
                        "curves": [curve, other_curve],
                        "segments": [segment, other_segment],
                        "kind": "crossing" if proper else "nearContact",
                    }
                )
    return found


def _spq_curve_evidence(
    entities: list["adsk.core.Base"],
    tolerance: float,
    maximum: int,
    deadline: float,
) -> "JsonObject":
    polylines: list[list[list[float]]] = []
    cusps: list["JsonObject"] = []
    unknown = False
    stroke_count = 0
    for index, entity in enumerate(entities):
        if _spq_time.monotonic() > deadline:
            raise ValueError("Curve analysis budget exceeded")
        geometry = _spq_cast("adsk.core.Curve3D", getattr(entity, "geometry"))
        evaluator = geometry.evaluator
        ok, start, end = evaluator.getParameterExtents()
        if not ok:
            raise ValueError("Curve evaluator has no bounded parameter range")
        ok, points = evaluator.getStrokes(start, end, tolerance)
        if not ok or len(points) < 2:
            raise ValueError("Curve stroke evaluation failed")
        stroke_count += len(points)
        if stroke_count > maximum:
            raise ValueError("Native stroke count exceeds maxSamples")
        coordinates = [[point.x, point.y, point.z] for point in points]
        if any(abs(point[2]) > tolerance for point in coordinates):
            raise ValueError("Profile curve samples must be sketch-planar")
        polylines.append(coordinates)
        for sample in range(65):
            parameter = start + (end - start) * sample / 64
            good, direction, curvature = evaluator.getCurvature(parameter)
            valid, tangent = evaluator.getFirstDerivative(parameter)
            if not good or not valid:
                unknown = True
                continue
            speed = _spq_math.hypot(tangent.x, tangent.y)
            if speed < 1e-12:
                cusps.append(
                    {
                        "curve": index,
                        "parameter": parameter,
                        "reason": "zero derivative",
                    }
                )
    groups: list[list[int]] = []
    for index, points in enumerate(polylines):
        adjacent = [
            group
            for group in groups
            if any(
                _spq_distance(a, b) <= tolerance
                for member in group
                for a in (points[0], points[-1])
                for b in (polylines[member][0], polylines[member][-1])
            )
        ]
        joined = [index]
        for group in adjacent:
            joined.extend(group)
            groups.remove(group)
        groups.append(joined)
    loops: list["JsonObject"] = []
    for group in groups:
        endpoints = [point for index in group for point in (polylines[index][0], polylines[index][-1])]
        closed = all(
            sum(_spq_distance(point, other) <= tolerance for other in endpoints) == 2
            for point in endpoints
        )
        loops.append({"curveIndexes": group, "closed": closed})
    intersections = _spq_intersections(polylines, tolerance, deadline)
    status = (
        "fail"
        if intersections or cusps
        else "unknown"
        if unknown
        else "pass"
    )
    return {
        "polylines": polylines,
        "loops": loops,
        "selfIntersections": intersections,
        "cusps": cusps,
        "strokeCount": stroke_count,
        "status": status,
    }


def _spq_topology(evidence: "JsonObject", tolerance: float) -> "JsonObject":
    polylines = _spq_cast("list[list[list[float]]]", evidence["polylines"])
    endpoints = [
        (index, point)
        for index, line in enumerate(polylines)
        for point in (line[0], line[-1])
    ]
    branches = sorted(
        {
            index
            for index, point in endpoints
            if sum(
                _spq_distance(point, other) <= tolerance
                for _, other in endpoints
            )
            > 2
        }
    )
    degeneracies = [
        index
        for index, line in enumerate(polylines)
        if sum(_spq_distance(a, b) for a, b in zip(line, line[1:])) <= tolerance
    ]
    duplicates: list[list[int]] = []
    for index, line in enumerate(polylines):
        for prior, other in enumerate(polylines[:index]):
            same = len(line) == len(other) and any(
                all(
                    _spq_distance(a, b) <= tolerance
                    for a, b in zip(line, candidate)
                )
                for candidate in (other, list(reversed(other)))
            )
            if same:
                duplicates.append([prior, index])
    loops = _spq_cast("list[JsonObject]", evidence["loops"])
    closed = bool(loops) and all(loop.get("closed") is True for loop in loops)
    intersections = _spq_cast(
        "list[JsonObject]", evidence["selfIntersections"]
    )
    cusps = _spq_cast("list[JsonObject]", evidence["cusps"])
    status = (
        "fail"
        if not closed or branches or degeneracies or duplicates or intersections or cusps
        else _spq_cast(str, evidence["status"])
    )
    return {
        "status": status,
        "method": "sampled",
        "loops": loops,
        "branches": branches,
        "degeneracies": degeneracies,
        "duplicateEdges": duplicates,
        "selfIntersections": intersections,
        "strokeTolerance": tolerance,
    }


def _spq_contains(
    point: list[float],
    loops: list[list[list[list[float]]]],
    tolerance: float,
) -> str:
    x, y, z = point
    if abs(z) > tolerance:
        return "outside"
    inside = False
    for loop in loops:
        if not loop or any(len(line) < 2 for line in loop):
            return "unknown"
        endpoints = [point for line in loop for point in (line[0], line[-1])]
        segments = [
            (a, b)
            for line in loop
            for a, b in zip(line, line[1:])
        ]
        for index, endpoint in enumerate(endpoints):
            matches = [
                other
                for other, candidate in enumerate(endpoints)
                if other != index
                and _spq_distance(endpoint, candidate) <= tolerance
            ]
            if len(matches) != 1:
                return "unknown"
            if matches[0] > index:
                segments.append((endpoint, endpoints[matches[0]]))
        for a, b in segments:
            delta = [b[index] - a[index] for index in range(3)]
            norm = sum(value * value for value in delta)
            t = (
                max(
                    0.0,
                    min(
                        1.0,
                        sum((point[index] - a[index]) * delta[index] for index in range(3))
                        / norm,
                    ),
                )
                if norm
                else 0.0
            )
            nearest = [a[index] + t * delta[index] for index in range(3)]
            if _spq_distance(point, nearest) <= tolerance:
                return "unknown"
            if (a[1] > y) != (b[1] > y) and x < (
                (b[0] - a[0]) * (y - a[1]) / (b[1] - a[1]) + a[0]
            ):
                inside = not inside
    return "inside" if inside else "outside"


def _spq_contains_match(
    profile: "JsonObject", point: list[float], tolerance: float
) -> "JsonObject":
    boundaries = _spq_cast("list[list[list[list[float]]]]", profile["boundaries"])
    classification = (
        _spq_contains(point, boundaries, tolerance) if boundaries else "unknown"
    )
    return {
        "check": "contains",
        "classification": classification,
        "method": "sampled",
        "status": {
            "inside": "pass",
            "outside": "fail",
            "unknown": "unknown",
        }[classification],
    }


def _spq_profile_match(
    profile: "JsonObject",
    matchers: "list[Callable[[JsonObject, float, float], JsonObject]]",
    length_tolerance: float,
    area_tolerance: float,
) -> "JsonObject":
    checks = [
        matcher(profile, length_tolerance, area_tolerance)
        for matcher in matchers
    ]
    checks.extend(
        [
            {
                "check": "completeTopology",
                "status": profile["topologyStatus"],
                "method": "nativeTopology",
            },
            {
                "check": "nativeIntegral",
                "status": profile.get("integralStatus", "unknown"),
                "method": "nativeIntegral",
            },
            {
                "check": "sampledTopology",
                "status": profile.get("sampledTopologyStatus", "unknown"),
                "method": "sampled",
            },
        ]
    )
    typed_checks = checks
    return {
        "status": _spq_status(
            str(check["status"]) for check in typed_checks
        ),
        "checks": typed_checks,
    }


def _spq_select(
    profiles: list["JsonObject"],
    matchers: "list[Callable[[JsonObject, float, float], JsonObject]]",
    length_tolerance: float,
    area_tolerance: float,
) -> "JsonObject":
    matches: list[int] = []
    unresolved: list[int] = []
    results: list["JsonValue"] = []
    for profile in profiles:
        index = _spq_cast(int, profile["index"])
        result = _spq_profile_match(
            profile, matchers, length_tolerance, area_tolerance
        )
        results.append({"index": index, **result})
        if result["status"] == "pass":
            matches.append(index)
        elif result["status"] == "unknown":
            unresolved.append(index)
    selected = matches[0] if len(matches) == 1 and not unresolved else None
    status = (
        "pass"
        if selected is not None
        else "unknown"
        if unresolved
        else "fail"
    )
    reason = (
        None
        if selected is not None
        else "incompleteEvidence"
        if unresolved
        else "ambiguous"
        if matches
        else "noMatch"
    )
    return {
        "status": status,
        "selectedIndex": selected,
        "matches": matches,
        "unresolved": unresolved,
        "reason": reason,
        "candidates": _spq_cast("list[JsonObject]", results),
    }


class SketchProfileQueryFusion:
    def __init__(self, ctx: "CadContext") -> None:
        self.ctx = ctx

    def _xyz(self, point: "adsk.core.Point3D") -> list[float]:
        return [point.x, point.y, point.z]

    def _length(
        self, value: "JsonValue", name: str, positive: bool = True
    ) -> float:
        return _spq_length(self.ctx.design, value, name, positive)

    def _area(self, value: "JsonValue", name: str) -> float:
        return _spq_number(value, name, True)

    def _target(self, data: "JsonObject") -> "adsk.fusion.Sketch":
        if type(data.get("schemaVersion")) is not int or data.get("schemaVersion") != 1:
            raise ValueError("Sketch proof requires schemaVersion 1")
        self.ctx.assert_identity()
        sketch = _spq_cast(
            "adsk.fusion.Sketch", self.ctx.resolve(data["sketch"], "sketch")
        )
        if (
            getattr(sketch, "assemblyContext", None) is not None
            or sketch.parentComponent != self.ctx.component
        ):
            raise ValueError(
                "Sketch profile query requires a native sketch in the selected component"
            )
        return sketch

    def _result(
        self,
        sketch: "adsk.fusion.Sketch",
        geometry_status: str,
        extra: "JsonObject",
    ) -> "JsonObject":
        health_state = int(_spq_cast(int, sketch.healthState))
        health = (
            "pass"
            if health_state
            == _spq_fusion.FeatureHealthStates.HealthyFeatureHealthState
            else "fail"
        )
        sampled = _spq_cast("JsonObject | None", extra.get("sampled"))
        sampled_requested = not (
            isinstance(sampled, dict) and sampled.get("status") == "notRequested"
        )
        status = _spq_status([health, geometry_status])
        result: "JsonObject" = {
            "schemaVersion": 1,
            "operation": "sketch.profile-query",
            "status": status,
            "success": status == "pass",
            "evidenceStatus": "partial" if status == "pass" and sampled_requested else status,
            "precision": "sampled" if sampled_requested else "analytic",
            "healthStatus": health,
            "geometryStatus": geometry_status,
            "documentIdentity": {
                "creationId": self.ctx.doc.creationId,
                "name": self.ctx.doc.name,
            },
            "sketch": self.ctx.ref(sketch),
            "units": {"length": "cm", "area": "cm^2", "angle": "rad"},
            "frame": {"space": "sketch", "model": "native component"},
            "associativity": "snapshot",
            "affected": [],
            "warnings": [],
            "method": "Read-only Fusion sketch, profile and evaluator APIs",
            "limitations": [
                "Offline doubles do not qualify native geometry.",
                "Containment, gaps, branches and duplicate strokes are sampled, not a continuous analytic certificate.",
                "No solve, recompute, repair, mutation or implicit profile selection is performed.",
            ],
        }
        result.update(extra)
        return result

    def _limits(
        self, data: "JsonObject"
    ) -> "tuple[float, int, float]":
        tolerance = self._length(data.get("tolerance", "0.001 mm"), "tolerance")
        maximum, budget = data.get("maxSamples", 2000), data.get("budgetMs", 10000)
        if (
            type(maximum) is not int
            or not 2 <= maximum <= 10000
            or type(budget) is not int
            or not 1 <= budget <= 120000
        ):
            raise ValueError("Invalid sketch proof work budget")
        return tolerance, maximum, _spq_time.monotonic() + budget / 1000

    def _sample(
        self,
        entities: list["adsk.core.Base"],
        limits: "tuple[float, int, float]",
        consumed: list[int],
    ) -> "JsonObject":
        tolerance, maximum, deadline = limits
        if _spq_time.monotonic() > deadline:
            raise ValueError("Sketch proof budget exceeded")
        evidence = _spq_curve_evidence(
            entities, tolerance, maximum - consumed[0], deadline
        )
        consumed[0] += int(_spq_cast(int, evidence["strokeCount"]))
        return evidence

    def _profile(
        self,
        profile: "adsk.fusion.Profile",
        index: int,
        limits: "tuple[float, int, float]",
        consumed: list[int],
    ) -> "JsonObject":
        result: "JsonObject" = {
            "index": index,
            "area": None,
            "centroid": None,
            "outerLoops": None,
            "innerLoops": None,
            "topologyStatus": "unknown",
            "integralStatus": "unknown",
            "sampledTopologyStatus": "unknown",
            "boundaries": [],
            "loops": [],
        }
        try:
            accuracy = _spq_cast(
                "adsk.fusion.CalculationAccuracy",
                _spq_fusion.CalculationAccuracy.HighCalculationAccuracy,
            )
            properties = profile.areaProperties(accuracy)
            area = _spq_number(properties.area, "native area")
            result["area"] = area
            result["centroid"] = self._xyz(properties.centroid)
            result["integralStatus"] = "pass" if area > 0 else "fail"
            native_loops = _cad_items(profile.profileLoops)
            if not native_loops:
                return result
            outer_count = 0
            boundaries: list["JsonValue"] = []
            loop_results: list["JsonObject"] = []
            for loop_index, loop in enumerate(native_loops):
                outer_count += int(loop.isOuter)
                profile_curves = _cad_items(loop.profileCurves)
                if not profile_curves:
                    return result
                curve_entities = _spq_cast(
                    "list[adsk.core.Base]", profile_curves
                )
                evidence = self._sample(curve_entities, limits, consumed)
                topology = _spq_topology(evidence, limits[0])
                boundaries.append(evidence["polylines"])
                loop_result: "JsonObject" = {"isOuter": loop.isOuter}
                loop_result.update(topology)
                loop_result["index"] = loop_index
                loop_results.append(loop_result)
            result["outerLoops"] = outer_count
            result["innerLoops"] = len(native_loops) - outer_count
            result["topologyStatus"] = "pass" if outer_count == 1 else "fail"
            result["sampledTopologyStatus"] = _spq_status(
                str(loop["status"]) for loop in loop_results
            )
            result["boundaries"] = boundaries
            result["loops"] = _spq_cast("list[JsonValue]", loop_results)
        except (AttributeError, RuntimeError):
            return result
        return result

    def profile_query(
        self,
        data: "JsonObject",
        query_setup: "Callable[[float, float], list[Callable[[JsonObject, float, float], JsonObject]]]",
        expected_checks_for: "Callable[[JsonObject], list[JsonObject]]",
    ) -> "JsonObject":
        sketch = self._target(data)
        limits = self._limits(data)
        area_tolerance = self._area(
            data.get("areaTolerance", 0.000001), "areaTolerance"
        )
        matchers = query_setup(limits[0], area_tolerance)
        consumed = [0]
        sketch_curves = [
            curve
            for curve in _cad_items(sketch.sketchCurves)
            if not curve.isConstruction
        ]
        if len(sketch_curves) > 256:
            raise ValueError("Sketch proof supports at most 256 curves")
        if sketch_curves:
            curve_entities = _spq_cast("list[adsk.core.Base]", sketch_curves)
            sampled = _spq_topology(
                self._sample(curve_entities, limits, consumed), limits[0]
            )
        else:
            sampled: "JsonObject" = {
                "status": "unknown",
                "method": "sampled",
                "loops": [],
                "reason": "missingSketchCurves",
            }
        native_profiles = _cad_items(sketch.profiles)
        if len(native_profiles) > 256:
            raise ValueError("Sketch proof supports at most 256 profiles")
        profiles = [
            self._profile(profile, index, limits, consumed)
            for index, profile in enumerate(native_profiles)
        ]
        selection = _spq_select(
            profiles, matchers, limits[0], area_tolerance
        )
        complete = all(
            profile["outerLoops"] is not None
            and profile["innerLoops"] is not None
            for profile in profiles
        )
        total_loops = (
            sum(
                _spq_cast(int, profile["outerLoops"])
                + _spq_cast(int, profile["innerLoops"])
                for profile in profiles
            )
            if complete
            else None
        )
        total_outer = (
            sum(_spq_cast(int, profile["outerLoops"]) for profile in profiles)
            if complete
            else None
        )
        total_inner = (
            sum(_spq_cast(int, profile["innerLoops"]) for profile in profiles)
            if complete
            else None
        )
        counts: "JsonObject" = {
            "profiles": len(profiles),
            "loops": total_loops,
            "outerLoops": total_outer,
            "innerLoops": total_inner,
        }
        expected_checks = expected_checks_for(counts)
        analytic_status = _spq_status(
            [
                *(str(profile["topologyStatus"]) for profile in profiles),
                *(str(profile["integralStatus"]) for profile in profiles),
                *(str(check["status"]) for check in expected_checks),
            ]
        )
        sampled_status = _spq_status(
            [
                str(sampled["status"]),
                *(str(profile["sampledTopologyStatus"]) for profile in profiles),
            ]
        )
        sampled["status"] = sampled_status
        geometry_status = _spq_status(
            [str(selection["status"]), analytic_status, sampled_status]
        )
        selected = (
            selection["selectedIndex"] if geometry_status == "pass" else None
        )
        profile_ref = (
            {"kind": "profile", "sketch": data["sketch"], "index": selected}
            if selected is not None
            else None
        )
        return self._result(
            sketch,
            geometry_status,
            {
                "profile": profile_ref,
                "selection": selection,
                "profiles": profiles,
                "counts": counts,
                "analytic": {
                    "status": analytic_status,
                    "expectedChecks": expected_checks,
                    "method": "High-accuracy native area/centroid and native profile-loop enumeration",
                },
                "sampled": sampled,
                "strokeCount": consumed[0],
                "strokeTolerance": limits[0],
                "areaTolerance": area_tolerance,
            },
        )


def _sketch_profile_query(
    ctx: "CadContext",
    data: "JsonObject",
    query_setup: "Callable[[float, float], list[Callable[[JsonObject, float, float], JsonObject]]]",
    expected_checks_for: "Callable[[JsonObject], list[JsonObject]]",
) -> "JsonObject":
    return SketchProfileQueryFusion(ctx).profile_query(
        data, query_setup, expected_checks_for
    )
