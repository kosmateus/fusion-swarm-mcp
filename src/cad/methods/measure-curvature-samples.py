import adsk.fusion
import adsk.core
import json
import math
import re

from collections.abc import Callable


def _curvature_validate_common(
    data: object, expected_units: str
) -> tuple[dict[str, object], list[float]]:
    if not isinstance(data, dict):
        raise ValueError("Request must be an object")
    request = _cad_cast("dict[str, object]", data)
    if set(request) - {"source", "samples", "units"} or not {
        "source",
        "samples",
    } <= set(request):
        raise ValueError("Request requires only source, samples, and optional units")
    units = request.get("units", "mm")
    if units != expected_units:
        raise ValueError("Output units do not match the compiled request")
    source = request["source"]
    if not isinstance(source, dict):
        raise ValueError("source must be an object")
    samples = request["samples"]
    if not isinstance(samples, dict):
        raise ValueError("samples must be an object")
    sample_data = _cad_cast("dict[str, object]", samples)
    if set(sample_data) != {"fractions"}:
        raise ValueError("samples requires only fractions")
    raw_fractions = sample_data["fractions"]
    if not isinstance(raw_fractions, list):
        raise ValueError("fractions must contain 1..10000 values")
    raw_fractions = _cad_cast("list[object]", raw_fractions)
    if not 1 <= len(raw_fractions) <= 10000:
        raise ValueError("fractions must contain 1..10000 values")
    fractions: list[float] = []
    for value in raw_fractions:
        if type(value) not in (int, float):
            raise ValueError("Each fraction must be a finite number in [0, 1]")
        fraction = float(_cad_cast("int | float", value))
        if not math.isfinite(fraction) or not 0 <= fraction <= 1:
            raise ValueError("Each fraction must be a finite number in [0, 1]")
        fractions.append(fraction)
    return _cad_cast("dict[str, object]", source), fractions


def _curvature_validate_reference(
    data: object,
    expected_units: str,
    expected_kind: str,
    scope_fields: list[str],
) -> tuple[dict[str, object], dict[str, object], list[float]]:
    source, fractions = _curvature_validate_common(data, expected_units)
    if set(source) != {"ref"}:
        raise ValueError("Reference source must contain only ref")
    reference = source["ref"]
    if not isinstance(reference, dict):
        raise ValueError("Curve ref must be an object")
    ref = _cad_cast("dict[str, object]", reference)
    allowed = {"kind", "token", "name"} | set(scope_fields)
    if set(ref) - allowed:
        raise ValueError("Curve ref contains unsupported fields")
    if ref.get("kind") != expected_kind:
        raise ValueError("Curve ref kind does not match the compiled input")
    token = ref.get("token")
    if not isinstance(token, str) or not token.strip():
        raise ValueError("Curve ref requires an exact token")
    name = ref.get("name")
    if name is not None and (not isinstance(name, str) or not name.strip()):
        raise ValueError("Curve ref name must be nonempty")
    return source, ref, fractions


def _curvature_unique_reference(
    candidates: object, label: str
) -> "adsk.core.Base":
    entities = _cad_cast("list[adsk.core.Base]", candidates)
    unique: list["adsk.core.Base"] = []
    for candidate in entities:
        if not any(candidate == existing for existing in unique):
            unique.append(candidate)
    if len(unique) != 1:
        raise ValueError("%s: expected one match, found %d" % (label, len(unique)))
    return unique[0]


def _curvature_validate_nurbs(
    data: object, expected_units: str
) -> tuple[dict[str, object], dict[str, object], list[float]]:
    source, fractions = _curvature_validate_common(data, expected_units)
    if set(source) != {"nurbs"}:
        raise ValueError("NURBS source must contain only nurbs")
    descriptor = source["nurbs"]
    if not isinstance(descriptor, dict):
        raise ValueError("NURBS descriptor must be an object")
    nurbs = _cad_cast("dict[str, object]", descriptor)
    if "weights" in nurbs or nurbs.get("rational") is True or nurbs.get(
        "isRational"
    ) is True:
        raise ValueError("Rational NURBS descriptors are unsupported")
    if nurbs.get("periodic") is True:
        raise ValueError("Periodic NURBS descriptors are unsupported")
    if set(nurbs) != {"degree", "controlPoints", "knots", "periodic"}:
        raise ValueError("NURBS descriptor has missing or unsupported fields")
    degree = nurbs["degree"]
    if type(degree) is not int or degree < 1:
        raise ValueError("NURBS degree must be a positive integer")
    control_points = nurbs["controlPoints"]
    if not isinstance(control_points, list):
        raise ValueError("NURBS control points must be a list")
    control_points = _cad_cast("list[object]", control_points)
    if len(control_points) <= degree:
        raise ValueError("NURBS control point count must exceed its degree")
    for point in control_points:
        if not isinstance(point, list):
            raise ValueError("Each control point requires three length expressions")
        coordinates = _cad_cast("list[object]", point)
        if len(coordinates) != 3 or any(
            not isinstance(value, str) or not value.strip()
            for value in coordinates
        ):
            raise ValueError("Each control point requires three length expressions")
    knots = nurbs["knots"]
    if not isinstance(knots, list):
        raise ValueError("NURBS knots must be a list")
    knots = _cad_cast("list[object]", knots)
    if len(knots) != len(control_points) + degree + 1:
        raise ValueError("NURBS knot count must equal control points + degree + 1")
    knot_values: list[float] = []
    for knot in knots:
        if type(knot) not in (int, float):
            raise ValueError("NURBS knots must be finite numbers")
        value = float(_cad_cast("int | float", knot))
        if not math.isfinite(value):
            raise ValueError("NURBS knots must be finite numbers")
        if knot_values and value < knot_values[-1]:
            raise ValueError("NURBS knots must be nondecreasing")
        knot_values.append(value)
    if nurbs["periodic"] is not False:
        raise ValueError("Only nonperiodic NURBS descriptors are supported")
    if knot_values[degree] >= knot_values[-degree - 1]:
        raise ValueError("NURBS active knot interval must be nondegenerate")
    return source, nurbs, fractions


def _curvature_edge_reference(
    ctx: "_CadDocumentContext", reference: dict[str, object]
) -> "adsk.fusion.BRepEdge":
    token = reference["token"]
    if not isinstance(token, str) or not token.strip():
        raise ValueError("Curve ref requires an exact token")
    candidates = [
        entity
        for entity in ctx.design.findEntityByToken(token)
        if isinstance(entity, adsk.fusion.BRepEdge)
    ]
    unique: list["adsk.fusion.BRepEdge"] = []
    for candidate in candidates:
        if not any(candidate == existing for existing in unique):
            unique.append(candidate)
    if len(unique) != 1:
        raise ValueError("Edge token: expected one match, found %d" % len(unique))
    return unique[0]


def _curvature_sketch_reference(
    ctx: "_CadDocumentContext", reference: dict[str, object]
) -> "adsk.fusion.SketchCurve":
    token = reference["token"]
    if not isinstance(token, str) or not token.strip():
        raise ValueError("Curve ref requires an exact token")
    candidates = [
        entity
        for entity in ctx.design.findEntityByToken(token)
        if isinstance(entity, adsk.fusion.SketchCurve)
    ]
    kind = reference["kind"]
    if kind not in ("sketchCurve", "SketchCurve"):
        candidates = [
            entity
            for entity in candidates
            if entity.objectType.split("::")[-1] == kind
        ]
    unique: list["adsk.fusion.SketchCurve"] = []
    for candidate in candidates:
        if not any(candidate == existing for existing in unique):
            unique.append(candidate)
    if len(unique) != 1:
        raise ValueError("Sketch curve token: expected one match, found %d" % len(unique))
    return unique[0]


def _curvature_reference_frame(entity: "adsk.core.Base") -> str:
    return (
        "assembly"
        if getattr(entity, "assemblyContext", None) is not None
        else "component-local"
    )


def _curvature_sample_result(
    source: dict[str, object],
    frame: str,
    evaluator: "adsk.core.CurveEvaluator3D",
    fractions: list[float],
    units: str,
    unit_to_cm: float,
) -> dict[str, object]:
    extents = evaluator.getParameterExtents()
    if extents[0] is not True:
        raise ValueError("Curve evaluator could not provide parameter extents")
    low, high = float(extents[1]), float(extents[2])
    if (
        not math.isfinite(low)
        or not math.isfinite(high)
        or high <= low
    ):
        raise ValueError("Curve evaluator has a degenerate parameter interval")
    low_value, high_value = low, high
    samples: list[dict[str, object]] = []
    radii: list[float] = []
    complete = True
    for fraction in fractions:
        parameter = low_value + (high_value - low_value) * fraction
        try:
            result = evaluator.getCurvature(parameter)
            if result[0] is not True:
                raise ValueError("Curve evaluator returned no curvature")
            curvature = result[2]
            if (
                type(curvature) not in (int, float)
                or not math.isfinite(float(curvature))
                or curvature < 0
            ):
                raise ValueError("Curve evaluator returned invalid curvature")
            curvature_value = float(curvature)
            if curvature_value == 0:
                samples.append(
                    {
                        "fraction": fraction,
                        "parameter": parameter,
                        "status": "ok",
                        "curvature": 0.0,
                        "radius": None,
                        "straight": True,
                    }
                )
                continue
            output_curvature = curvature_value * unit_to_cm
            if not math.isfinite(output_curvature) or output_curvature <= 0:
                raise ValueError("Curvature conversion is not finite")
            radius = 1.0 / output_curvature
            if not math.isfinite(radius):
                raise ValueError("Radius conversion is not finite")
            samples.append(
                {
                    "fraction": fraction,
                    "parameter": parameter,
                    "status": "ok",
                    "curvature": output_curvature,
                    "radius": radius,
                }
            )
            radii.append(radius)
        except Exception as error:
            complete = False
            samples.append(
                {
                    "fraction": fraction,
                    "parameter": parameter,
                    "status": "error",
                    "curvature": None,
                    "radius": None,
                    "error": str(error) or type(error).__name__,
                }
            )
    return {
        "schemaVersion": 1,
        "source": source,
        "frame": frame,
        "units": units,
        "parameterRange": [low_value, high_value],
        "parameterization": "normalizedParameter",
        "coverage": "samplesOnly",
        "continuousVerified": False,
        "complete": complete,
        "samples": samples,
        "minimumSampledRadius": min(radii) if radii else None,
    }


def _curvature_measure_edge(
    source: dict[str, object],
    curve: "adsk.core.Base",
    fractions: list[float],
    units: str,
    unit_to_cm: float,
    assert_identity: "Callable[[], None]",
) -> dict[str, object]:
    if not isinstance(curve, adsk.fusion.BRepEdge):
        raise ValueError("Curve ref did not resolve to a BRepEdge")
    assert_identity()
    result = _curvature_sample_result(
        source,
        _curvature_reference_frame(curve),
        curve.evaluator,
        fractions,
        units,
        unit_to_cm,
    )
    assert_identity()
    return result


def _curvature_measure_sketch_curve(
    source: dict[str, object],
    curve: "adsk.core.Base",
    fractions: list[float],
    units: str,
    unit_to_cm: float,
    assert_identity: "Callable[[], None]",
) -> dict[str, object]:
    if not isinstance(curve, adsk.fusion.SketchCurve):
        raise ValueError("Curve ref did not resolve to a sketch curve")
    assert_identity()
    geometry = _cad_cast(
        "adsk.core.Curve3D | None", getattr(curve, "worldGeometry", None)
    )
    if geometry is None:
        raise ValueError("Sketch curve has no world-space geometry")
    result = _curvature_sample_result(
        source,
        _curvature_reference_frame(curve),
        geometry.evaluator,
        fractions,
        units,
        unit_to_cm,
    )
    assert_identity()
    return result


def _curvature_descriptor_point(
    design: "adsk.fusion.Design",
    coordinates: object,
    assert_identity: "Callable[[], None]",
) -> "adsk.core.Point3D":
    if not isinstance(coordinates, list):
        raise ValueError("Point requires three length expressions")
    coordinates = _cad_cast("list[object]", coordinates)
    if len(coordinates) != 3:
        raise ValueError("Point requires three length expressions")
    values: list[float] = []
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
    for coordinate in coordinates:
        if not isinstance(coordinate, str) or not coordinate.strip():
            raise ValueError("Point requires three length expressions")
        words = _cad_cast(
            "list[str]",
            re.findall(
                r"[A-Za-z_][A-Za-z_0-9]*",
                re.sub(
                    r"(?<![A-Za-z_0-9])(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?",
                    "",
                    coordinate,
                ),
            ),
        )
        if not any(word not in constants for word in words):
            raise ValueError(
                "Explicit units or a parameter reference are required: "
                + coordinate
            )
        assert_identity()
        if not design.unitsManager.isValidExpression(coordinate, "cm"):
            raise ValueError("Point coordinate must be a length expression")
        if design.unitsManager.isValidExpression(coordinate, "cm/cm"):
            raise ValueError("Dimensionless point coordinates are unsupported")
        value = design.unitsManager.evaluateExpression(coordinate, "cm")
        assert_identity()
        if not math.isfinite(value):
            raise ValueError("Point coordinate must be finite")
        values.append(value)
    point = adsk.core.Point3D.create(values[0], values[1], values[2])
    if point is None:
        raise ValueError("Fusion could not create a NURBS control point")
    return point


def _curvature_measure_nurbs(
    source: dict[str, object],
    descriptor: dict[str, object],
    fractions: list[float],
    units: str,
    unit_to_cm: float,
    ctx: "_CadDocumentContext",
    design: "adsk.fusion.Design",
) -> dict[str, object]:
    ctx.assert_identity()
    degree = _cad_cast("int", descriptor["degree"])
    control_points = _cad_cast("list[list[str]]", descriptor["controlPoints"])
    points = [
        _curvature_descriptor_point(design, point, ctx.assert_identity)
        for point in control_points
    ]
    knots = _cad_cast("list[float]", descriptor["knots"])
    curve = _cad_cast(
        "adsk.core.NurbsCurve3D | None",
        adsk.core.NurbsCurve3D.createNonRational(points, degree, knots, False),
    )
    if curve is None:
        raise ValueError("Fusion could not create the nonrational NURBS curve")
    ctx.assert_identity()
    result = _curvature_sample_result(
        source,
        "component-local",
        curve.evaluator,
        fractions,
        units,
        unit_to_cm,
    )
    ctx.assert_identity()
    return result
