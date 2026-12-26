"""Signed draft evaluation from declared face normals and pull directions."""

import math as _measure_draft_math
import re as _measure_draft_re
from typing import TYPE_CHECKING as _MEASURE_DRAFT_TYPE_CHECKING
from typing import cast as _measure_draft_cast

if _MEASURE_DRAFT_TYPE_CHECKING:
    from typing import Protocol as _MEASURE_DRAFT_PROTOCOL

    class _MeasureDraftUnitsManager(_MEASURE_DRAFT_PROTOCOL):
        def isValidExpression(self, expression: str, units: str) -> bool: ...

        def evaluateExpression(self, expression: str, units: str) -> float: ...


def _measure_draft_fields(
    data: dict[str, object],
    required: tuple[str, ...],
    optional: tuple[str, ...],
) -> None:
    missing = set(required) - data.keys()
    unsupported = data.keys() - set(required) - set(optional)
    if missing or unsupported:
        raise ValueError(
            "Missing inputs: %s; unsupported inputs: %s"
            % (sorted(missing), sorted(unsupported))
        )


def _measure_draft_validate(
    data: dict[str, object],
) -> tuple[list[object], list[object]]:
    _measure_draft_fields(
        data,
        ("faces", "pullDirections"),
        (
            "minDraft",
            "pullWallWindow",
            "draftTolerance",
            "method",
            "frame",
            "schemaVersion",
        ),
    )
    if data.get("schemaVersion", 1) != 1:
        raise ValueError("measure.draft requires schemaVersion 1")
    faces = data["faces"]
    pulls = data["pullDirections"]
    if not isinstance(faces, list) or not faces:
        raise ValueError("faces must be a nonempty array")
    if not isinstance(pulls, list) or not pulls:
        raise ValueError("pullDirections must be a nonempty array")
    return (
        _measure_draft_cast("list[object]", faces),
        _measure_draft_cast("list[object]", pulls),
    )


def _measure_draft_contract(
    document_name: str, result: dict[str, object], status: str = "pass"
) -> dict[str, object]:
    merged: dict[str, object] = dict(
        schemaVersion=1,
        operation="measure.draft",
        documentIdentity={"name": document_name},
        units={"length": "cm", "angle": "deg"},
        frame={"space": "component", "component": {"kind": "component", "name": "root"}},
        associativity="snapshot",
        warnings=[],
        method="GM31 local analytic manufacturing evaluation",
        limitations=[
            "Draft/undercut/wall-thickness are computed from declared face and wall samples; native B-Rep ray sampling is a separate gated path.",
            "A positive draft alone never proves demoldability; parting lines, slides and mold flow are not solved.",
            "Wall thickness behind a void is reported as void-backed, not as material thickness.",
            "No mold-flow, thermal or CAE result is claimed.",
            "Declared face refs are snapshots; native refs must be revalidated after any topology change.",
        ],
        provenance={"requirement": "GM31", "source": "docs/DFM.md"},
        affected=[],
    )
    merged.update(result)
    merged.setdefault("status", status)
    merged["success"] = merged["status"] == "pass"
    return merged


def _measure_draft_expression(
    manager: "_MeasureDraftUnitsManager", expression: object, units: str
) -> float:
    if not isinstance(expression, str) or not expression.strip():
        raise ValueError(
            "Dimension expressions must be nonempty strings with units or parameter references"
        )
    expression = expression.strip()
    words = _measure_draft_cast(
        "list[str]",
        _measure_draft_re.findall(
            r"[A-Za-z_][A-Za-z_0-9]*",
            _measure_draft_re.sub(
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
    if manager.isValidExpression(expression, "cm/cm"):
        raise ValueError(
            "Dimensionless expression cannot implicitly acquire units: " + expression
        )
    value = manager.evaluateExpression(expression, units)
    if not _measure_draft_math.isfinite(value):
        raise ValueError("Expression evaluated to a non-finite value: " + expression)
    return value


def _measure_draft_angle(
    manager: "_MeasureDraftUnitsManager", expression: object
) -> float:
    return _measure_draft_expression(manager, expression, "rad")


def _measure_draft_point(
    manager: "_MeasureDraftUnitsManager", coordinates: object
) -> list[float]:
    if not isinstance(coordinates, (list, tuple)):
        raise ValueError("Point requires three length expressions")
    coordinates = _measure_draft_cast(
        "list[object] | tuple[object, ...]", coordinates
    )
    if len(coordinates) != 3:
        raise ValueError("Point requires three length expressions")
    return [
        _measure_draft_expression(manager, coordinate, "cm")
        for coordinate in coordinates
    ]


def _measure_draft_direction(value: object) -> list[float]:
    if not isinstance(value, (list, tuple)):
        raise ValueError("Direction must be three finite unitless numbers")
    value = _measure_draft_cast("list[object] | tuple[object, ...]", value)
    if len(value) != 3 or any(
        isinstance(coordinate, bool)
        or not isinstance(coordinate, (int, float))
        or not _measure_draft_math.isfinite(coordinate)
        for coordinate in value
    ):
        raise ValueError("Direction must be three finite unitless numbers")
    numeric = _measure_draft_cast(
        "list[int | float] | tuple[int | float, ...]", value
    )
    coordinates = [float(coordinate) for coordinate in numeric]
    norm = _measure_draft_math.hypot(*coordinates)
    if norm == 0 or not _measure_draft_math.isfinite(norm):
        raise ValueError("Direction cannot be zero or have non-finite magnitude")
    return [coordinate / norm for coordinate in coordinates]


def _measure_draft_face(
    manager: "_MeasureDraftUnitsManager", spec: object, index: int
) -> dict[str, object]:
    if not isinstance(spec, dict) or "point" not in spec or "normal" not in spec:
        raise ValueError("face %d requires point and normal" % index)
    spec = _measure_draft_cast("dict[str, object]", spec)
    return {
        "name": spec.get("name"),
        "point": _measure_draft_point(manager, spec["point"]),
        "normal": _measure_draft_direction(spec["normal"]),
    }


def _measure_draft_pull(spec: object, index: int) -> dict[str, object]:
    if isinstance(spec, (list, tuple)):
        return {
            "name": "pull-%d" % index,
            "axis": _measure_draft_direction(
                _measure_draft_cast(
                    "list[object] | tuple[object, ...]", spec
                )
            ),
        }
    if not isinstance(spec, dict) or "axis" not in spec:
        raise ValueError("pullDirection %d requires an axis" % index)
    spec = _measure_draft_cast("dict[str, object]", spec)
    return {
        "name": spec.get("name", "pull-%d" % index),
        "axis": _measure_draft_direction(spec["axis"]),
    }


def _measure_draft_dot(a: list[float], b: list[float]) -> float:
    return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]


def _measure_draft_degrees(radians: float) -> float:
    return radians * 180.0 / _measure_draft_math.pi


def _measure_draft(
    document_name: str,
    manager: "_MeasureDraftUnitsManager",
    data: dict[str, object],
) -> dict[str, object]:
    faces_value, pulls_value = _measure_draft_validate(data)
    faces = faces_value
    pulls = pulls_value
    min_draft = _measure_draft_angle(manager, data.get("minDraft", "0 deg"))
    window = _measure_draft_angle(manager, data.get("pullWallWindow", "30 deg"))
    tolerance = _measure_draft_angle(manager, data.get("draftTolerance", "0.1 deg"))
    if min_draft < 0 or window < 0 or tolerance < 0:
        raise ValueError("draft angles must be nonnegative")
    parsed_faces = [_measure_draft_face(manager, face, i) for i, face in enumerate(faces)]
    parsed_pulls = [_measure_draft_pull(pull, i) for i, pull in enumerate(pulls)]
    rows: list[dict[str, object]] = []
    for pull in parsed_pulls:
        for face in parsed_faces:
            normal = _measure_draft_cast("list[float]", face["normal"])
            axis = _measure_draft_cast("list[float]", pull["axis"])
            dot = max(-1.0, min(1.0, _measure_draft_dot(normal, axis)))
            signed = 90.0 - _measure_draft_degrees(_measure_draft_math.acos(dot))
            pull_wall = abs(signed) <= _measure_draft_degrees(window)
            violation = pull_wall and abs(signed) < _measure_draft_degrees(min_draft)
            rows.append(
                {
                    "face": face["name"],
                    "pull": pull["name"],
                    "signedDraft": signed,
                    "signedDraftUnits": "deg",
                    "normalDotPull": dot,
                    "pullWall": pull_wall,
                    "drafts": not violation,
                    "draftViolation": violation,
                }
            )
    violations = [row for row in rows if row["draftViolation"] is True]
    return _measure_draft_contract(
        document_name,
        {
            "draftMap": rows,
            "minDraft": {"value": _measure_draft_degrees(min_draft), "units": "deg"},
            "pullWallWindow": {"value": _measure_draft_degrees(window), "units": "deg"},
            "draftTolerance": {"value": _measure_draft_degrees(tolerance), "units": "deg"},
            "faceCount": len(parsed_faces),
            "pullCount": len(parsed_pulls),
            "violationCount": len(violations),
            "draftViolations": violations,
            "demoldableByDraft": not violations,
            "demoldableIsNotDraftAlone": True,
        },
    )


def _measure_draft_native(
    document_name: str, data: dict[str, object]
) -> dict[str, object]:
    _measure_draft_validate(data)
    return _measure_draft_contract(
        document_name,
        {
            "requestedMethod": "native",
            "blocked": True,
            "nativeSampling": {
                "available": False,
                "reason": "Native B-Rep face/wall sampling is a gated availability; it is not faked. Use the analytic declared-sample method.",
            },
        },
        status="blocked",
    )
