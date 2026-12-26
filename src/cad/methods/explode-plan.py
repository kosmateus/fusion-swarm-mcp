"""Read-only deterministic occurrence explosion plan."""
import json as _explode_json
import math as _explode_math


_EXPLODE_EASINGS = ("linear", "smoothstep", "easeIn", "easeOut", "easeInOut")
_EXPLODE_LIMITS = [
    "Explosion poses are deterministic interpolations of occurrence transforms; they are not a continuous collision or service-path proof.",
    "Instances are moved, never loose body copies; a moving parent occurrence carries its nested content natively.",
    "Native storyboard action authoring is separate from playback; these frames do not create a native action sequence.",
    "Restoration is not rollback; a restore failure is reported separately and the original error is preserved.",
]


def _explode_number(value: object, label: str) -> float:
    if type(value) is int:
        number = float(value)
    elif type(value) is float:
        number = value
    else:
        raise ValueError(label + " must be a finite number")
    if not _explode_math.isfinite(number):
        raise ValueError(label + " must be a finite number")
    return number


def _explode_seconds(value: object) -> float:
    if isinstance(value, str):
        parts = value.strip().split()
        if len(parts) != 2:
            raise ValueError(
                'duration must be a finite positive number of seconds or "<n> s"/"<n> ms"'
            )
        number, unit = _explode_number(float(parts[0]), "duration"), parts[1]
        seconds = number if unit == "s" else number / 1000.0 if unit == "ms" else None
        if seconds is None:
            raise ValueError("duration unit must be s or ms")
    else:
        seconds = _explode_number(value, "duration")
    if seconds <= 0:
        raise ValueError("duration must be positive")
    return seconds


def _explode_direction(value: object) -> list[float]:
    if not isinstance(value, (list, tuple)):
        raise ValueError("axis must be three finite unitless numbers")
    components = _cad_cast("Sequence[object]", value)
    if (
        len(components) != 3
        or any(
            isinstance(component, bool)
            or not isinstance(component, (int, float))
            or not _explode_math.isfinite(component)
            for component in components
        )
    ):
        raise ValueError("axis must be three finite unitless numbers")
    numeric_components = [_cad_cast("int | float", component) for component in components]
    norm = _explode_math.hypot(*numeric_components)
    if norm == 0:
        raise ValueError("axis cannot be zero")
    return [component / norm for component in numeric_components]


def _explode_ease(name: str, t: float) -> float:
    if name == "linear":
        return t
    if name == "smoothstep":
        return t * t * (3 - 2 * t)
    if name == "easeIn":
        return t * t
    if name == "easeOut":
        return 1 - (1 - t) * (1 - t)
    if name == "easeInOut":
        return 2 * t * t if t < 0.5 else 1 - (-2 * t + 2) ** 2 / 2
    raise ValueError("easing must be one of: " + ", ".join(_EXPLODE_EASINGS))


def _explode_version(data: "JsonObject") -> None:
    if type(data.get("schemaVersion")) is not int or data.get("schemaVersion") != 1:
        raise ValueError("GM36 explode operations require schemaVersion:1")


def _explode_ref_key(ref: object) -> object:
    if isinstance(ref, dict):
        reference = _cad_cast("JsonObject", ref)
        return reference.get("token") or reference.get("name") or str(reference)
    return str(ref)


def _explode_origin(occurrence: "adsk.fusion.Occurrence") -> list[float]:
    matrix = occurrence.transform2.asArray()
    return [float(matrix[3]), float(matrix[7]), float(matrix[11])]


def _explode_occurrence_reference(
    ctx: "CadContext", entity: "adsk.core.Base"
) -> "JsonRecord":
    if entity == ctx.root:
        return {"kind": "component", "name": "root"}
    occurrence = _cad_cast("adsk.fusion.Occurrence", entity)
    component = occurrence.component
    return _cad_cast("JsonRecord", {
        "token": occurrence.entityToken,
        "kind": "occurrence",
        "name": occurrence.name,
        "component": {
            "token": component.entityToken,
            "kind": "component",
            "name": component.name,
        },
        "path": occurrence.fullPathName,
    })


def _explode_resolve_token(
    ctx: "CadContext", ref: object, kind: str | None = None
) -> "adsk.fusion.Occurrence":
    if kind is not None and kind != "occurrence":
        raise ValueError("explode.plan references must be occurrences")
    if not isinstance(ref, dict):
        raise TypeError("Occurrence reference must contain a token")
    data = _cad_cast("JsonObject", ref)
    reference_kind = data.get("kind")
    if reference_kind is not None and reference_kind != "occurrence":
        raise ValueError("Reference kind conflicts with required kind")
    token = data.get("token")
    if not isinstance(token, str) or not token:
        raise ValueError("Occurrence reference requires a nonempty token")
    candidates = [
        _cad_cast("adsk.fusion.Occurrence", entity)
        for entity in ctx.design.findEntityByToken(token)
        if entity.objectType.split("::")[-1] == "Occurrence"
    ]
    if len(candidates) != 1:
        raise ValueError(
            "Occurrence reference: expected one match, found %d" % len(candidates)
        )
    return candidates[0]


def _explode_resolve_token_path(
    ctx: "CadContext", ref: object, kind: str | None = None
) -> "adsk.fusion.Occurrence":
    if kind is not None and kind != "occurrence":
        raise ValueError("explode.plan references must be occurrences")
    if not isinstance(ref, dict):
        raise TypeError("Occurrence reference must contain a token")
    data = _cad_cast("JsonObject", ref)
    reference_kind = data.get("kind")
    if reference_kind is not None and reference_kind != "occurrence":
        raise ValueError("Reference kind conflicts with required kind")
    token = data.get("token")
    path = data.get("path")
    if not isinstance(token, str) or not token:
        raise ValueError("Occurrence reference requires a nonempty token")
    if not isinstance(path, str) or not path:
        raise ValueError("Occurrence reference requires a nonempty path")
    candidates = [
        _cad_cast("adsk.fusion.Occurrence", entity)
        for entity in ctx.design.findEntityByToken(token)
        if entity.objectType.split("::")[-1] == "Occurrence"
        and _cad_cast("adsk.fusion.Occurrence", entity).fullPathName == path
    ]
    if len(candidates) != 1:
        raise ValueError(
            "Occurrence reference: expected one match, found %d" % len(candidates)
        )
    return candidates[0]


def _explode_resolve_token_component(
    ctx: "CadContext", ref: object, kind: str | None = None
) -> "adsk.fusion.Occurrence":
    if kind is not None and kind != "occurrence":
        raise ValueError("explode.plan references must be occurrences")
    if not isinstance(ref, dict):
        raise TypeError("Occurrence reference must contain a token")
    data = _cad_cast("JsonObject", ref)
    if data.get("kind") not in (None, "occurrence"):
        raise ValueError("Reference kind conflicts with required kind")
    token = data.get("token")
    component_value = data["component"]
    if not isinstance(token, str) or not token or not isinstance(component_value, dict):
        raise ValueError("Occurrence reference requires token and component")
    component_ref = component_value
    component_token = component_ref.get("token")
    component_name = component_ref.get("name")
    if (
        component_ref.get("kind") != "component"
        or not isinstance(component_token, str)
        or not component_token
        or (
            component_name is not None
            and (not isinstance(component_name, str) or not component_name)
        )
    ):
        raise ValueError("Occurrence component reference requires a component token")
    candidates: list["adsk.fusion.Occurrence"] = []
    for entity in ctx.design.findEntityByToken(token):
        if entity.objectType.split("::")[-1] == "Occurrence":
            occurrence = _cad_cast("adsk.fusion.Occurrence", entity)
            if (
                occurrence.component.entityToken == component_token
                and (
                    component_name is None
                    or occurrence.component.name == component_name
                )
            ):
                candidates.append(occurrence)
    if len(candidates) != 1:
        raise ValueError(
            "Occurrence reference: expected one match, found %d" % len(candidates)
        )
    return candidates[0]


def _explode_resolve_token_path_component(
    ctx: "CadContext", ref: object, kind: str | None = None
) -> "adsk.fusion.Occurrence":
    if kind is not None and kind != "occurrence":
        raise ValueError("explode.plan references must be occurrences")
    if not isinstance(ref, dict):
        raise TypeError("Occurrence reference must contain a token")
    data = _cad_cast("JsonObject", ref)
    if data.get("kind") not in (None, "occurrence"):
        raise ValueError("Reference kind conflicts with required kind")
    token = data.get("token")
    path = data["path"]
    component_value = data["component"]
    if (
        not isinstance(token, str)
        or not token
        or not isinstance(path, str)
        or not path
        or not isinstance(component_value, dict)
    ):
        raise ValueError("Occurrence reference requires token, path, and component")
    component_ref = component_value
    component_token = component_ref.get("token")
    component_name = component_ref.get("name")
    if (
        component_ref.get("kind") != "component"
        or not isinstance(component_token, str)
        or not component_token
        or (
            component_name is not None
            and (not isinstance(component_name, str) or not component_name)
        )
    ):
        raise ValueError("Occurrence component reference requires a component token")
    candidates: list["adsk.fusion.Occurrence"] = []
    for entity in ctx.design.findEntityByToken(token):
        if entity.objectType.split("::")[-1] == "Occurrence":
            occurrence = _cad_cast("adsk.fusion.Occurrence", entity)
            if (
                occurrence.fullPathName == path
                and occurrence.component.entityToken == component_token
                and (
                    component_name is None
                    or occurrence.component.name == component_name
                )
            ):
                candidates.append(occurrence)
    if len(candidates) != 1:
        raise ValueError(
            "Occurrence reference: expected one match, found %d" % len(candidates)
        )
    return candidates[0]


def _explode_occurrence_name_candidates(
    ctx: "CadContext", name: str
) -> list["adsk.fusion.Occurrence"]:
    occurrences = ctx.root.allOccurrences
    candidates: list["adsk.fusion.Occurrence"] = []
    for index in range(occurrences.count):
        occurrence = occurrences.item(index)
        if occurrence.name == name or occurrence.fullPathName == name:
            candidates.append(occurrence)
    return candidates


def _explode_resolve_name_absent(
    ctx: "CadContext", ref: object, kind: str | None = None
) -> "adsk.fusion.Occurrence":
    if kind is not None and kind != "occurrence":
        raise ValueError("explode.plan references must be occurrences")
    if isinstance(ref, str):
        name = ref
    elif isinstance(ref, dict):
        data = _cad_cast("JsonObject", ref)
        if data.get("kind") not in (None, "occurrence"):
            raise ValueError("Reference kind conflicts with required kind")
        if set(data) - {"kind", "name"}:
            raise ValueError("Named occurrence reference has unsupported qualifiers")
        name = data.get("name")
    else:
        raise TypeError("Occurrence reference must be a name or reference object")
    if not isinstance(name, str) or not name:
        raise ValueError("Occurrence reference requires a nonempty name")
    aliases = _cad_cast(
        "Mapping[str, str | None] | None",
        getattr(ctx, "basic_reference_aliases", None),
    )
    if aliases is None or name not in aliases or aliases[name] is not None:
        raise RuntimeError("Occurrence alias changed after its reference snapshot")
    _cad_alias_assert_absent(ctx.root, name)
    candidates = _explode_occurrence_name_candidates(ctx, name)
    if len(candidates) != 1:
        raise ValueError(
            "Occurrence reference: expected one match, found %d" % len(candidates)
        )
    return candidates[0]


def _explode_resolve_name_present(
    ctx: "CadContext", ref: object, kind: str | None = None
) -> "adsk.fusion.Occurrence":
    if kind is not None and kind != "occurrence":
        raise ValueError("explode.plan references must be occurrences")
    if isinstance(ref, str):
        name = ref
    elif isinstance(ref, dict):
        data = _cad_cast("JsonObject", ref)
        if data.get("kind") not in (None, "occurrence"):
            raise ValueError("Reference kind conflicts with required kind")
        if set(data) - {"kind", "name"}:
            raise ValueError("Named occurrence reference has unsupported qualifiers")
        name = data.get("name")
    else:
        raise TypeError("Occurrence reference must be a name or reference object")
    if not isinstance(name, str) or not name:
        raise ValueError("Occurrence reference requires a nonempty name")
    aliases = _cad_cast(
        "Mapping[str, str | None] | None",
        getattr(ctx, "basic_reference_aliases", None),
    )
    if aliases is None or name not in aliases:
        raise RuntimeError("Occurrence alias source was not included")
    snapshot = aliases[name]
    if not isinstance(snapshot, str):
        raise RuntimeError("Occurrence alias changed after its reference snapshot")
    _cad_alias_assert_current(ctx.root, name, snapshot)
    target = _cad_cast("JsonValue", _explode_json.loads(snapshot))
    candidates = _explode_occurrence_name_candidates(ctx, name)
    alias_target = _cad_cast(
        "adsk.fusion.Occurrence", ctx.resolve(target, "occurrence")
    )
    if not any(alias_target == candidate for candidate in candidates):
        candidates.append(alias_target)
    if len(candidates) != 1:
        raise ValueError(
            "Occurrence reference: expected one match, found %d" % len(candidates)
        )
    return candidates[0]


def _explode_resolve_unplanned(
    _ctx: "CadContext", _ref: object, _kind: str | None = None
) -> "adsk.fusion.Occurrence":
    raise ValueError("Occurrence reference was not part of its observed payload plan")


class _ExplodeQueryContext(_CadQueryContext):
    def resolve(self, ref: object, kind: str | None = None) -> "CadEntity":
        if not isinstance(ref, (str, dict)):
            raise TypeError("Entity reference must be a name or reference object")
        if isinstance(ref, dict) and "query" in ref:
            resolver = _cad_cast(
                "Callable[[object, JsonObject, str | None], CadEntity]",
                getattr(self, "_explode_query_resolver"),
            )
            return resolver(self, _cad_cast("JsonObject", ref), kind)
        return self._cad_resolve_basic_reference(
            _cad_cast("str | JsonObject", ref), kind
        )


def _explode_specs(
    ctx: "_CadQueryContext", occurrences: "JsonValue"
) -> list["JsonRecord"]:
    if not isinstance(occurrences, list) or not occurrences:
        raise ValueError("occurrences must be a nonempty array")
    occurrence_values = _cad_cast("Sequence[JsonValue]", occurrences)
    specs: list[JsonRecord] = []
    seen: set[object] = set()
    for position, spec_value in enumerate(occurrence_values):
        if not isinstance(spec_value, dict) or "ref" not in spec_value:
            raise ValueError("occurrence entries require a ref")
        if "axis" not in spec_value or "distance" not in spec_value:
            raise ValueError("occurrence entries require axis and distance")
        occurrence = _cad_cast(
            "adsk.fusion.Occurrence",
            ctx.resolve(spec_value["ref"], "occurrence"),
        )
        reference = _explode_occurrence_reference(ctx, occurrence)
        key = _explode_ref_key(reference)
        if key in seen:
            raise ValueError("duplicate occurrence reference")
        seen.add(key)
        axis = _explode_direction(spec_value["axis"])
        distance = ctx.length(spec_value["distance"])
        if distance < 0:
            raise ValueError("distance must be nonnegative")
        label = spec_value.get("label")
        if label is not None and (not isinstance(label, str) or not label.strip()):
            raise ValueError("label must be nonempty text")
        specs.append(
            {
                "ref": reference,
                "axis": axis,
                "distance": distance,
                "phase": spec_value.get("phase"),
                "label": label,
                "position": position,
                "origin": _explode_origin(occurrence),
            }
        )
    return specs


def _explode_plan_model(
    ctx: "_CadQueryContext", data: "JsonObject"
) -> "JsonRecord":
    specs = _explode_specs(ctx, data["occurrences"])
    duration = _explode_seconds(data["duration"])
    fps_value = data["fps"]
    if type(fps_value) is not int or fps_value < 1:
        raise ValueError("fps must be a positive integer")
    fps = fps_value
    easing_value = data.get("easing", "linear")
    if not isinstance(easing_value, str) or easing_value not in _EXPLODE_EASINGS:
        raise ValueError("easing must be one of: " + ", ".join(_EXPLODE_EASINGS))
    easing = easing_value

    phases_value = data.get("phases", [])
    if not isinstance(phases_value, list):
        raise ValueError("phases must be an array of names")
    phases = _cad_cast("Sequence[JsonValue]", phases_value)
    phase_names: list[str] = []
    for phase in phases:
        if not isinstance(phase, str) or not phase.strip():
            raise ValueError("phases entries must be nonempty names")
        if phase in phase_names:
            raise ValueError("duplicate phase name: " + phase)
        phase_names.append(phase)
    if not phase_names:
        phase_names = ["explode"]
    phase_index = {name: index for index, name in enumerate(phase_names)}
    planned_specs: list[JsonRecord] = []
    for spec in specs:
        phase_value = spec["phase"]
        if phase_value is not None and not isinstance(phase_value, str):
            raise ValueError("occurrence phase must be a name")
        phase = phase_value if isinstance(phase_value, str) else phase_names[-1]
        if spec["phase"] is not None and phase not in phase_names:
            raise ValueError("occurrence phase references an unknown phase: " + phase)
        spec["phase"] = phase
        spec["phaseIndex"] = phase_index[phase]
        planned_specs.append(spec)

    by_key = {_explode_ref_key(spec["ref"]): spec for spec in planned_specs}
    disconnection_values = data.get("disconnections", [])
    if not isinstance(disconnection_values, list):
        raise ValueError("disconnections must be an array")
    disconnections = _cad_cast("Sequence[JsonValue]", disconnection_values)
    edges: list[tuple[object, object, object, object, object]] = []
    for disc_value in disconnections:
        if not isinstance(disc_value, dict):
            raise ValueError("disconnections entries require from and to occurrence refs")
        disc = disc_value
        if "from" not in disc or "to" not in disc:
            raise ValueError("disconnections entries require from and to occurrence refs")
        source = ctx.resolve(disc["from"], "occurrence")
        target = ctx.resolve(disc["to"], "occurrence")
        source_ref = _explode_occurrence_reference(ctx, source)
        target_ref = _explode_occurrence_reference(ctx, target)
        source_key = _explode_ref_key(source_ref)
        target_key = _explode_ref_key(target_ref)
        if source_key not in by_key or target_key not in by_key:
            raise ValueError("disconnection references an occurrence not listed in occurrences")
        edges.append((source_key, target_key, disc.get("name"), source_ref, target_ref))

    blockers = [
        {
            "from": source_ref,
            "to": target_ref,
            "name": name,
            "message": "disconnected-from occurrence must explode in an earlier phase",
        }
        for source, target, name, source_ref, target_ref in edges
        if _cad_cast("int", by_key[source]["phaseIndex"])
        >= _cad_cast("int", by_key[target]["phaseIndex"])
    ]

    adjacency: dict[object, list[object]] = {
        _explode_ref_key(spec["ref"]): [] for spec in planned_specs
    }
    for source, target, _name, _source_ref, _target_ref in edges:
        adjacency[source].append(target)
    visited: set[object] = set()
    visiting: set[object] = set()
    cycles: list[str] = []

    def visit(node: object, stack: list[object]) -> None:
        if node in visiting:
            cycles.append("cycle: " + " -> ".join(str(item) for item in stack + [node]))
            return
        if node in visited:
            return
        visiting.add(node)
        for next_node in adjacency.get(node, []):
            visit(next_node, stack + [node])
        visiting.remove(node)
        visited.add(node)

    for spec in planned_specs:
        visit(_explode_ref_key(spec["ref"]), [])

    order = sorted(
        planned_specs,
        key=lambda spec: (spec["phaseIndex"], spec["position"]),
    )
    order_rows = [
        {
            "ref": spec["ref"],
            "label": spec["label"],
            "phase": spec["phase"],
            "phaseIndex": spec["phaseIndex"],
        }
        for spec in order
    ]
    frame_count = int(_explode_math.floor(duration * fps)) + 1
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
                frame_count - 1,
                int(_explode_math.ceil((index + 1) * phase_span * fps)),
            ),
        }
        for index, name in enumerate(phase_names)
    ]

    poses: list[JsonRecord] = []
    pose_origins: list[list[list[float]]] = []
    for index in range(frame_count):
        time = index / fps
        rows: list[JsonRecord] = []
        frame_origins: list[list[float]] = []
        for spec in planned_specs:
            phase_start = _cad_cast("int", spec["phaseIndex"]) * phase_span
            local = max(0.0, min(1.0, (time - phase_start) / phase_span))
            fraction = _explode_ease(easing, local)
            origin = [
                _cad_cast("list[float]", spec["origin"])[axis]
                + _cad_cast("list[float]", spec["axis"])[axis]
                * _cad_cast("float", spec["distance"])
                * fraction
                for axis in range(3)
            ]
            frame_origins.append([round(value, 9) for value in origin])
            rows.append(
                {
                    "ref": spec["ref"],
                    "label": spec["label"],
                    "phase": spec["phase"],
                    "origin": [round(value, 9) for value in origin],
                    "axis": spec["axis"],
                    "distance": spec["distance"],
                    "fraction": round(fraction, 9),
                }
            )
        pose_origins.append(frame_origins)
        poses.append(
            {
                "index": index,
                "timeSeconds": round(time, 9),
                "occurrences": rows,
            }
        )

    trails = [
        {
            "ref": spec["ref"],
            "label": spec["label"],
            "points": [
                frame[_cad_cast("int", spec["position"])] for frame in pose_origins
            ],
        }
        for spec in order
    ]
    return _cad_cast("JsonRecord", {
        "order": order_rows,
        "phaseSchedule": phase_schedule,
        "frameCount": frame_count,
        "durationSeconds": round(duration, 9),
        "fps": fps,
        "frameDurationSeconds": round(1.0 / fps, 9),
        "easing": easing,
        "poses": poses,
        "trails": trails,
        "balloons": [
            {
                "ref": spec["ref"],
                "label": spec["label"],
                "position": [
                    round(
                        _cad_cast("list[float]", spec["origin"])[axis]
                        + _cad_cast("list[float]", spec["axis"])[axis]
                        * _cad_cast("float", spec["distance"]),
                        9,
                    )
                    for axis in range(3)
                ],
            }
            for spec in order
        ],
        "blockers": blockers,
        "cycles": cycles,
        "nativeStoryboardActionsCreated": False,
        "explodeIsNotServicePath": True,
        "affected": [spec["ref"] for spec in order],
    })


def explode_plan(
    ctx: "_CadQueryContext", data: "JsonObject"
) -> "JsonRecord":
    allowed = {
        "schemaVersion",
        "occurrences",
        "duration",
        "fps",
        "phases",
        "disconnections",
        "easing",
        "frame",
    }
    missing = {"schemaVersion", "occurrences", "duration", "fps"} - data.keys()
    unsupported = set(data) - allowed
    if missing or unsupported:
        raise ValueError(
            "Missing inputs: ["
            + ", ".join(sorted(missing))
            + "]; unsupported inputs: ["
            + ", ".join(sorted(unsupported))
            + "]"
        )
    _explode_version(data)
    ctx.assert_identity()
    result = _explode_plan_model(ctx, data)
    ctx.assert_identity()
    status = "pass" if not result["blockers"] and not result["cycles"] else "fail"
    identity = {
        "creationId": ctx.doc.creationId,
        "name": ctx.doc.name,
    }
    component = _explode_occurrence_reference(ctx, ctx.root)
    return {
        "schemaVersion": 1,
        "operation": "explode.plan",
        "status": status,
        "success": status == "pass",
        "documentIdentity": identity,
        "units": {"length": "cm", "time": "s"},
        "frame": {"space": "root", "component": component},
        "associativity": "snapshot",
        "method": "GM36 deterministic explode plan/render over occurrence instances",
        "provenance": {
            "requirement": "GM36",
            "source": "docs/EXPLODE_ANIMATION.md",
        },
        "warnings": [],
        "limitations": list(_EXPLODE_LIMITS),
        **result,
    }
