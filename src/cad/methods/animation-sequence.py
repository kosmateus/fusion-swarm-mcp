"""Deterministic, read-only animation sequence frame-manifest planning."""

import math
import re
from typing import cast as _animation_sequence_cast
from collections.abc import Callable
from typing import TYPE_CHECKING as _ANIMATION_SEQUENCE_TYPE_CHECKING

if _ANIMATION_SEQUENCE_TYPE_CHECKING:
    import adsk.core
    import adsk.fusion


def _ANIMATION_SEQUENCE_LIMITATIONS() -> list[str]:
    return [
        "The sequence is a deterministic evaluated frame manifest, not a native storyboard action sequence.",
        "Native storyboard action authoring is separate from playback and is never claimed here.",
        "Film export runs the declared encoder on the Fusion machine; no fake video file is produced without one.",
        "Camera/visibility/section values are interpolated or stepped plan data, not a rendered-view equivalence proof.",
    ]


def _animation_sequence_design(
    document: "adsk.core.Document",
) -> "adsk.fusion.Design":
    product = _animation_sequence_cast(
        "adsk.core.Product | None",
        document.products.itemByProductType("DesignProductType"),
    )
    if product is None:
        raise ValueError(
            "Document has no Fusion Design product: "
            + document.name
        )
    return _animation_sequence_cast("adsk.fusion.Design", product)


def _animation_sequence(
    document: "adsk.core.Document",
    design: "adsk.fusion.Design | None",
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
    creation_id = _animation_sequence_cast(
        "object", getattr(document, "creationId", None)
    )
    if not document.isValid or not isinstance(creation_id, str):
        raise RuntimeError("Pinned document is invalid before animation sequence planning")
    if design is not None and design.parentDocument != document:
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
        not document.isValid
        or document.creationId != creation_id
        or (design is not None and design.parentDocument != document)
    ):
        raise RuntimeError("Pinned document identity changed during animation sequence planning")

    return {
        "schemaVersion": 1,
        "operation": "animation.sequence",
        "status": "pass",
        "success": True,
        "documentIdentity": {
            "creationId": creation_id,
            "name": document.name,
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
    design: "adsk.fusion.Design", expression: object, units: str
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


def _animation_sequence_point(
    design: "adsk.fusion.Design", value: object
) -> list[float]:
    if not isinstance(value, (list, tuple)):
        raise ValueError("camera eye/target require three length expressions")
    coordinates = _animation_sequence_cast(
        "list[object] | tuple[object, ...]", value
    )
    if len(coordinates) != 3:
        raise ValueError("camera eye/target require three length expressions")
    return [
        _animation_sequence_dimension(design, coordinate, "cm")
        for coordinate in coordinates
    ]


def _animation_sequence_direction(value: object) -> list[float]:
    if not isinstance(value, (list, tuple)):
        raise ValueError("axis must be three finite unitless numbers")
    coordinates = _animation_sequence_cast(
        "list[object] | tuple[object, ...]", value
    )
    if len(coordinates) != 3:
        raise ValueError("axis must be three finite unitless numbers")
    components: list[float] = []
    for component in coordinates:
        if type(component) not in (int, float):
            raise ValueError("axis must be three finite unitless numbers")
        numeric = _animation_sequence_cast("int | float", component)
        if not math.isfinite(numeric):
            raise ValueError("axis must be three finite unitless numbers")
        components.append(float(numeric))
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
    design: "adsk.fusion.Design",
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
                    start["eye"],
                    end["eye"],
                    fraction,
                )
            ],
            "target": [
                round(value, 9)
                for value in _animation_sequence_lerp(
                    start["target"],
                    end["target"],
                    fraction,
                )
            ],
            "up": [
                round(value, 9)
                for value in _animation_sequence_lerp(
                    start["up"],
                    end["up"],
                    fraction,
                )
            ],
        }

    return apply


def _animation_sequence_joint_rotation(
    design: "adsk.fusion.Design", value: object
) -> tuple[float, float]:
    value = _animation_sequence_cast("dict[str, object]", value)
    return (
        _animation_sequence_dimension(design, value["from"], "rad"),
        _animation_sequence_dimension(design, value["to"], "rad"),
    )


def _animation_sequence_joint_slide(
    design: "adsk.fusion.Design", value: object
) -> tuple[float, float]:
    value = _animation_sequence_cast("dict[str, object]", value)
    return (
        _animation_sequence_dimension(design, value["from"], "cm"),
        _animation_sequence_dimension(design, value["to"], "cm"),
    )


def _animation_sequence_ref_key(reference: object) -> str:
    if isinstance(reference, dict):
        reference_object = _animation_sequence_cast(
            "dict[str, object]", reference
        )
        token = reference_object.get("token")
        name = reference_object.get("name")
        return str(token or name or reference_object)
    return str(reference)


def _animation_sequence_joint(
    design: "adsk.fusion.Design",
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
    design: "adsk.fusion.Design",
    track: dict[str, object],
    phase: int,
    phase_span: float,
    builder_args: tuple[object, ...],
):
    reference = _animation_sequence_cast(
        "dict[str, object]", track["ref"]
    )
    token = _animation_sequence_cast("str", reference["token"])
    find_by_token = design.findEntityByToken
    candidates: list["adsk.core.Base"] = []
    for entity in find_by_token(token):
        object_type = _animation_sequence_cast(
            "object", getattr(entity, "objectType", None)
        )
        if (
            isinstance(object_type, str)
            and object_type.split("::")[-1] == "Occurrence"
        ):
            candidates.append(entity)
    path = reference.get("path")
    if path is not None:
        candidates = [
            entity
            for entity in candidates
                if _animation_sequence_cast(
                    "adsk.fusion.Occurrence", entity
                ).fullPathName
                == path
        ]
    if len(candidates) != 1:
        raise ValueError(
            "Occurrence token must resolve to one exact occurrence; include path when ambiguous"
        )
    occurrence = _animation_sequence_cast(
        "adsk.fusion.Occurrence", candidates[0]
    )
    easing = _animation_sequence_cast("Callable[[float], float]", builder_args[0])
    return _animation_sequence_occurrence_apply(
        design, occurrence, track, phase, phase_span, easing
    )


def _animation_sequence_occurrence_apply(
    design: "adsk.fusion.Design",
    occurrence: "adsk.fusion.Occurrence",
    track: dict[str, object],
    phase: int,
    phase_span: float,
    easing: "Callable[[float], float]",
) -> "Callable[..., None]":
    reference_key = _animation_sequence_ref_key(
        _animation_sequence_occurrence_reference(occurrence, design)
    )
    matrix = occurrence.transform2.asArray()
    origin = [float(matrix[3]), float(matrix[7]), float(matrix[11])]
    axis = _animation_sequence_direction(track["axis"])
    distance = _animation_sequence_dimension(design, track["distance"], "cm")
    if distance < 0:
        raise ValueError("distance must be nonnegative")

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


def _animation_sequence_occurrence_resolved(
    design: "adsk.fusion.Design",
    track: dict[str, object],
    phase: int,
    phase_span: float,
    builder_args: tuple[object, ...],
):
    resolve_reference = _animation_sequence_cast(
        "Callable[[JsonValue, str | None], CadEntity]", builder_args[1]
    )
    occurrence = _animation_sequence_cast(
        "adsk.fusion.Occurrence",
        resolve_reference(
            _animation_sequence_cast("JsonValue", track["ref"]),
            "occurrence",
        ),
    )
    easing = _animation_sequence_cast("Callable[[float], float]", builder_args[0])
    return _animation_sequence_occurrence_apply(
        design, occurrence, track, phase, phase_span, easing
    )


def _animation_sequence_occurrence_reference(
    occurrence: "adsk.fusion.Occurrence", design: "adsk.fusion.Design"
) -> dict[str, object]:
    component = occurrence.component
    root_component = design.rootComponent
    if component == root_component:
        component_reference = {"kind": "component", "name": "root"}
    else:
        component_reference = {
            "token": component.entityToken,
            "kind": "component",
            "name": component.name,
        }
    return {
        "token": occurrence.entityToken,
        "kind": "occurrence",
        "name": occurrence.name,
        "component": component_reference,
        "path": occurrence.fullPathName,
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
