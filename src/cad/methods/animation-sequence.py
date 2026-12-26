"""Deterministic, read-only animation sequence frame-manifest planning."""

import math
import re
from typing import cast as _animation_sequence_cast
from collections.abc import Callable


def _ANIMATION_SEQUENCE_LIMITATIONS() -> list[str]:
    return [
        "The sequence is a deterministic evaluated frame manifest, not a native storyboard action sequence.",
        "Native storyboard action authoring is separate from playback and is never claimed here.",
        "Film export runs the declared encoder on the Fusion machine; no fake video file is produced without one.",
        "Camera/visibility/section values are interpolated or stepped plan data, not a rendered-view equivalence proof.",
    ]


def _animation_sequence_design(document: object) -> object:
    products = getattr(document, "products")
    design = products.itemByProductType("DesignProductType")
    if design is None:
        raise ValueError(
            "Document has no Fusion Design product: "
            + str(getattr(document, "name", ""))
        )
    return design


def _animation_sequence(
    document: object,
    design: object | None,
    duration: float,
    fps: int,
    phase_names: list[str],
    easing: str,
    track_specs: list[
        tuple[
            "Callable[..., Callable[..., None]]",
            dict[str, object],
            int,
            tuple[object, ...],
        ]
    ],
) -> dict[str, object]:
    creation_id = getattr(document, "creationId", None)
    if not getattr(document, "isValid", False) or not isinstance(creation_id, str):
        raise RuntimeError("Pinned document is invalid before animation sequence planning")
    if design is not None and getattr(design, "parentDocument", None) != document:
        raise RuntimeError("Design no longer belongs to the pinned document")

    frame_count = int(math.floor(duration * fps)) + 1
    if frame_count < 2:
        raise ValueError("duration * fps must span at least one frame interval")
    phase_span = duration / len(phase_names)
    phase_schedule = [
        {
            "name": name,
            "startTime": round(index * phase_span, 9),
            "endTime": round((index + 1) * phase_span, 9),
            "frameStart": int(index * phase_span * fps),
            "frameEnd": min(
                frame_count - 1, int(math.ceil((index + 1) * phase_span * fps))
            ),
        }
        for index, name in enumerate(phase_names)
    ]

    callbacks: list[Callable[..., None]] = []
    for builder, track, phase, builder_args in track_specs:
        callbacks.append(builder(design, track, phase, phase_span, builder_args))

    frames: list[dict[str, object]] = []
    visibility_state: dict[str, bool] = {}
    section_state: dict[str, bool] = {}
    for index in range(frame_count):
        time = index / fps
        frame: dict[str, object] = {
            "index": index,
            "timeSeconds": round(time, 9),
            "camera": None,
            "joints": {},
            "occurrences": {},
            "visibility": {},
            "sections": {},
        }
        for callback in callbacks:
            callback(time, index, frame, visibility_state, section_state)
        frames.append(frame)

    if (
        not getattr(document, "isValid", False)
        or getattr(document, "creationId", None) != creation_id
        or (
            design is not None
            and getattr(design, "parentDocument", None) != document
        )
    ):
        raise RuntimeError("Pinned document identity changed during animation sequence planning")

    return {
        "schemaVersion": 1,
        "operation": "animation.sequence",
        "status": "pass",
        "success": True,
        "documentIdentity": {
            "creationId": creation_id,
            "name": getattr(document, "name", None),
        },
        "units": {"length": "cm", "angle": "rad", "time": "s"},
        "frame": {
            "space": "root",
            "component": {"kind": "component", "name": "root"},
        },
        "associativity": "snapshot",
        "method": "GM36 deterministic animation sequence/film export",
        "provenance": {
            "requirement": "GM36",
            "source": "docs/EXPLODE_ANIMATION.md",
        },
        "warnings": [],
        "limitations": _ANIMATION_SEQUENCE_LIMITATIONS(),
        "affected": [],
        "frameCount": frame_count,
        "durationSeconds": round(duration, 9),
        "fps": fps,
        "frameDurationSeconds": round(1.0 / fps, 9),
        "easing": easing,
        "phaseSchedule": phase_schedule,
        "frames": frames,
        "trackCount": len(track_specs),
        "nativeStoryboardActionsCreated": False,
    }


def _animation_sequence_dimension(
    design: object, expression: object, units: str
) -> float:
    if not isinstance(expression, str) or not expression.strip():
        raise ValueError(
            "Dimension expressions must be nonempty strings with units or parameter references"
        )
    expression = expression.strip()
    words = re.findall(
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

    manager = getattr(design, "unitsManager")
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
    if not math.isfinite(value):
        raise ValueError("Expression evaluated to a non-finite value: " + expression)
    return value


def _animation_sequence_point(design: object, value: object) -> list[float]:
    if not isinstance(value, (list, tuple)) or len(value) != 3:
        raise ValueError("camera eye/target require three length expressions")
    return [
        _animation_sequence_dimension(design, coordinate, "cm")
        for coordinate in value
    ]


def _animation_sequence_direction(value: object) -> list[float]:
    if not isinstance(value, (list, tuple)) or len(value) != 3:
        raise ValueError("axis must be three finite unitless numbers")
    components: list[float] = []
    for component in value:
        if type(component) not in (int, float) or not math.isfinite(component):
            raise ValueError("axis must be three finite unitless numbers")
        components.append(float(component))
    norm = math.hypot(*components)
    if norm == 0:
        raise ValueError("axis cannot be zero")
    return [component / norm for component in components]


def _animation_sequence_lerp(
    start: list[float], end: list[float], fraction: float
) -> list[float]:
    return [
        start[index] + (end[index] - start[index]) * fraction
        for index in range(3)
    ]


def _animation_sequence_ease_linear(fraction: float) -> float:
    return fraction


def _animation_sequence_ease_smoothstep(fraction: float) -> float:
    return fraction * fraction * (3 - 2 * fraction)


def _animation_sequence_ease_in(fraction: float) -> float:
    return fraction * fraction


def _animation_sequence_ease_out(fraction: float) -> float:
    return 1 - (1 - fraction) * (1 - fraction)


def _animation_sequence_ease_in_out(fraction: float) -> float:
    return (
        2 * fraction * fraction
        if fraction < 0.5
        else 1 - (-2 * fraction + 2) ** 2 / 2
    )


def _animation_sequence_camera(
    design: object,
    track: dict[str, object],
    phase: int,
    phase_span: float,
    builder_args: tuple[object, ...],
):
    start_value = _animation_sequence_cast("dict[str, object]", track["from"])
    end_value = _animation_sequence_cast("dict[str, object]", track["to"])
    start = {
        "eye": _animation_sequence_point(design, start_value["eye"]),
        "target": _animation_sequence_point(design, start_value["target"]),
        "up": _animation_sequence_direction(start_value["up"]),
    }
    end = {
        "eye": _animation_sequence_point(design, end_value["eye"]),
        "target": _animation_sequence_point(design, end_value["target"]),
        "up": _animation_sequence_direction(end_value["up"]),
    }
    easing = _animation_sequence_cast("Callable[[float], float]", builder_args[0])

    def apply(
        time: float,
        _index: int,
        frame: dict[str, object],
        _visibility_state: dict[str, bool],
        _section_state: dict[str, bool],
    ) -> None:
        local = max(0.0, min(1.0, (time - phase * phase_span) / phase_span))
        fraction = easing(local)
        frame["camera"] = {
            "eye": [
                round(value, 9)
                for value in _animation_sequence_lerp(
                    _animation_sequence_cast("list[float]", start["eye"]),
                    _animation_sequence_cast("list[float]", end["eye"]),
                    fraction,
                )
            ],
            "target": [
                round(value, 9)
                for value in _animation_sequence_lerp(
                    _animation_sequence_cast("list[float]", start["target"]),
                    _animation_sequence_cast("list[float]", end["target"]),
                    fraction,
                )
            ],
            "up": [
                round(value, 9)
                for value in _animation_sequence_lerp(
                    _animation_sequence_cast("list[float]", start["up"]),
                    _animation_sequence_cast("list[float]", end["up"]),
                    fraction,
                )
            ],
        }

    return apply


def _animation_sequence_joint_rotation(design: object, value: object) -> tuple[float, float]:
    value = _animation_sequence_cast("dict[str, object]", value)
    return (
        _animation_sequence_dimension(design, value["from"], "rad"),
        _animation_sequence_dimension(design, value["to"], "rad"),
    )


def _animation_sequence_joint_slide(design: object, value: object) -> tuple[float, float]:
    value = _animation_sequence_cast("dict[str, object]", value)
    return (
        _animation_sequence_dimension(design, value["from"], "cm"),
        _animation_sequence_dimension(design, value["to"], "cm"),
    )


def _animation_sequence_ref_key(reference: object) -> str:
    if isinstance(reference, dict):
        token = reference.get("token")
        name = reference.get("name")
        return str(token or name or str(reference))
    return str(reference)


def _animation_sequence_joint(
    design: object,
    track: dict[str, object],
    phase: int,
    phase_span: float,
    builder_args: tuple[object, ...],
):
    axis_builders = _animation_sequence_cast(
        "list[tuple[str, Callable[[object, object], tuple[float, float]]]]",
        builder_args[0],
    )
    axes = {
        name: axis_builder(design, track[name])
        for name, axis_builder in axis_builders
    }
    reference_key = _animation_sequence_ref_key(track["ref"])
    easing = _animation_sequence_cast("Callable[[float], float]", builder_args[1])

    def apply(
        time: float,
        _index: int,
        frame: dict[str, object],
        _visibility_state: dict[str, bool],
        _section_state: dict[str, bool],
    ) -> None:
        local = max(0.0, min(1.0, (time - phase * phase_span) / phase_span))
        fraction = easing(local)
        joint = {
            name: round(start * (1 - fraction) + end * fraction, 9)
            for name, (start, end) in axes.items()
        }
        joints = _animation_sequence_cast("dict[str, object]", frame["joints"])
        joints[reference_key] = joint

    return apply


def _animation_sequence_occurrence(
    design: object,
    track: dict[str, object],
    phase: int,
    phase_span: float,
    builder_args: tuple[object, ...],
):
    reference = _animation_sequence_cast(
        "dict[str, object]", track["ref"]
    )
    token = _animation_sequence_cast("str", reference["token"])
    find_by_token = getattr(design, "findEntityByToken")
    candidates = [
        entity
        for entity in find_by_token(token)
        if isinstance(getattr(entity, "objectType", None), str)
        and getattr(entity, "objectType").split("::")[-1] == "Occurrence"
    ]
    path = reference.get("path")
    if path is not None:
        candidates = [
            entity
            for entity in candidates
            if getattr(entity, "fullPathName", None) == path
        ]
    if len(candidates) != 1:
        raise ValueError(
            "Occurrence token must resolve to one exact occurrence; include path when ambiguous"
        )
    occurrence = candidates[0]
    reference_key = _animation_sequence_ref_key(
        _animation_sequence_occurrence_reference(occurrence, design)
    )
    matrix = getattr(getattr(occurrence, "transform2"), "asArray")()
    origin = [float(matrix[3]), float(matrix[7]), float(matrix[11])]
    axis = _animation_sequence_direction(track["axis"])
    distance = _animation_sequence_dimension(design, track["distance"], "cm")
    if distance < 0:
        raise ValueError("distance must be nonnegative")
    easing = _animation_sequence_cast("Callable[[float], float]", builder_args[0])

    def apply(
        time: float,
        _index: int,
        frame: dict[str, object],
        _visibility_state: dict[str, bool],
        _section_state: dict[str, bool],
    ) -> None:
        local = max(0.0, min(1.0, (time - phase * phase_span) / phase_span))
        fraction = easing(local)
        position = [
            round(origin[index] + axis[index] * distance * fraction, 9)
            for index in range(3)
        ]
        occurrences = _animation_sequence_cast(
            "dict[str, object]", frame["occurrences"]
        )
        occurrences[reference_key] = position

    return apply


def _animation_sequence_occurrence_reference(
    occurrence: object, design: object
) -> dict[str, object]:
    component = getattr(occurrence, "component")
    root_component = getattr(design, "rootComponent")
    if component == root_component:
        component_reference = {"kind": "component", "name": "root"}
    else:
        component_reference = {
            "token": getattr(component, "entityToken"),
            "kind": "component",
            "name": getattr(component, "name"),
        }
    return {
        "token": getattr(occurrence, "entityToken"),
        "kind": "occurrence",
        "name": getattr(occurrence, "name"),
        "component": component_reference,
        "path": getattr(occurrence, "fullPathName"),
    }


def _animation_sequence_visibility(
    _design: object,
    track: dict[str, object],
    phase: int,
    phase_span: float,
    builder_args: tuple[object, ...],
):
    reference_key = _animation_sequence_ref_key(track["ref"])
    visible = _animation_sequence_cast("bool", track["visible"])
    fps = _animation_sequence_cast("int", builder_args[0])

    def apply(
        _time: float,
        index: int,
        frame: dict[str, object],
        visibility_state: dict[str, bool],
        _section_state: dict[str, bool],
    ) -> None:
        if index >= phase * phase_span * fps:
            visibility_state[reference_key] = visible
        frame["visibility"] = dict(visibility_state)

    return apply


def _animation_sequence_section(
    _design: object,
    track: dict[str, object],
    phase: int,
    phase_span: float,
    builder_args: tuple[object, ...],
):
    name = _animation_sequence_cast("str", track["name"])
    is_light_bulb_on = _animation_sequence_cast("bool", track["isLightBulbOn"])
    fps = _animation_sequence_cast("int", builder_args[0])

    def apply(
        _time: float,
        index: int,
        frame: dict[str, object],
        _visibility_state: dict[str, bool],
        section_state: dict[str, bool],
    ) -> None:
        if index >= phase * phase_span * fps:
            section_state[name] = is_light_bulb_on
        frame["sections"] = dict(section_state)

    return apply
