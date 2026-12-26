"""Guarded in-place regeneration of durable native parameter recipes."""

import json
import math
import re


_DEFINITION_GROUP = "fmcad.recipes.v1"
_DEFINITION_OWNER = "fmcad.recipeOwner.v1"

if TYPE_CHECKING:
    class _DefinitionAttributes(Protocol):
        def itemByName(self, group: str, name: str, /) -> object | None: ...

    class _DefinitionOwnedEntity(Protocol):
        attributes: _DefinitionAttributes

    class _DefinitionSketchCurve(Protocol):
        objectType: str
        isConstruction: bool
        isFixed: bool
        geometry: adsk.core.Curve3D


def _definition_id(value: object) -> str:
    if not isinstance(value, str) or not re.fullmatch(r"[A-Za-z0-9_-]+", value):
        raise ValueError(
            "Recipe id must contain letters, digits, underscores or hyphens"
        )
    return value


def _definition_ready(ctx: "_CadDocumentContext", file_id: str) -> None:
    ctx.assert_identity()
    if (
        not file_id
        or not ctx.doc.dataFile
        or ctx.doc.dataFile.id != file_id
    ):
        raise ValueError(
            "Durable recipes require a saved document pinned with --doc-file-id"
        )
    if ctx.design.designType != _cad_document_fusion.DesignTypes.ParametricDesignType:
        raise ValueError("Durable recipes require native parametric history")
    timeline = ctx.design.timeline
    if timeline.markerPosition != timeline.count:
        raise ValueError(
            "Recipe requires timeline at end; marker is not moved automatically"
        )
    if any(
        _cad_cast(object, item.healthState)
        != _cad_cast(
            object,
            _cad_document_fusion.FeatureHealthStates.HealthyFeatureHealthState,
        )
        for item in _cad_items(timeline)
    ):
        raise ValueError("Unhealthy history blocks recipe changes")


def _definition_store(ctx: "_CadDocumentContext", record: "JsonRecord") -> None:
    result = _cad_cast(
        object,
        ctx.root.attributes.add(
            _DEFINITION_GROUP,
            _cad_cast("str", record["id"]),
            json.dumps(record, allow_nan=False, sort_keys=True),
        ),
    )
    if result is None or result is False:
        raise RuntimeError("Store durable recipe failed; inspect the document")


def _definition_load(
    ctx: "_CadDocumentContext", name: str, file_id: str
) -> "JsonRecord":
    attribute = ctx.root.attributes.itemByName(_DEFINITION_GROUP, _definition_id(name))
    if not attribute:
        raise ValueError("Missing durable recipe/source: " + name)
    decoded = _cad_cast("object", json.loads(attribute.value))
    if not isinstance(decoded, dict):
        raise ValueError("Recipe format or document identity conflict")
    record = _cad_cast("JsonRecord", decoded)
    if (
        record.get("formatVersion") != 1
        or record.get("fileId") != file_id
    ):
        raise ValueError("Recipe format or document identity conflict")
    return record


def _definition_xyz(value: "adsk.core.Point3D") -> list[float]:
    return [float(value.x), float(value.y), float(value.z)]


def _definition_kind(entity: "adsk.core.Base") -> str:
    name = entity.objectType.split("::")[-1]
    if name in ("Component", "Occurrence", "Sketch"):
        return name.lower()
    return "feature" if name.endswith("Feature") else name


def _definition_ref(
    ctx: "_CadDocumentContext", entity: "adsk.core.Base"
) -> "JsonRecord":
    if entity == ctx.root:
        return {"kind": "component", "name": "root"}
    kind = _definition_kind(entity)
    result: JsonRecord = {
        "token": _cad_cast("str | None", getattr(entity, "entityToken", None)),
        "kind": kind,
        "name": _cad_cast("str | None", getattr(entity, "name", None)),
    }
    native = _cad_cast(
        "adsk.core.Base", getattr(entity, "nativeObject", None) or entity
    )
    native_kind = _definition_kind(native)
    if native_kind == "component":
        owner = _cad_cast("adsk.fusion.Component", native)
    elif native_kind == "occurrence":
        owner = _cad_cast("adsk.fusion.Occurrence", native).component
    else:
        owner_value = _cad_cast(
            "object", getattr(native, "parentComponent", None)
        )
        owner = (
            _cad_cast("adsk.fusion.Component", owner_value)
            if owner_value is not None
            else None
        )
    if owner is not None and owner != entity:
        result["component"] = _definition_ref(ctx, owner)
    occurrence = _cad_cast(
        "adsk.fusion.Occurrence | None",
        getattr(entity, "assemblyContext", None),
    )
    if occurrence is not None and kind != "occurrence":
        result["occurrence"] = _definition_ref(ctx, occurrence)
    if kind == "occurrence":
        result["path"] = _cad_cast(
            "adsk.fusion.Occurrence", entity
        ).fullPathName
    return result


def _definition_resolve_timeline_ref(
    ctx: "_CadDocumentContext", reference: "JsonValue", kind: str | None = None
) -> "adsk.core.Base":
    if not isinstance(reference, dict):
        raise ValueError("Recipe reference is missing or invalid")
    candidates = [
        item.entity
        for item in _cad_items(ctx.design.timeline)
        if _definition_ref(ctx, item.entity) == reference
        and (kind is None or _definition_kind(item.entity) == kind)
    ]
    if len(candidates) != 1:
        raise ValueError(
            "Recipe reference: expected one timeline entity, found "
            + str(len(candidates))
        )
    return candidates[0]


def _definition_state(
    ctx: "_CadDocumentContext", entity: "adsk.core.Base"
) -> "JsonRecord":
    state: JsonRecord = {
        "type": entity.objectType,
        "name": _cad_cast("str | None", getattr(entity, "name", None)),
        "suppressed": _cad_cast(
            "JsonValue", getattr(entity, "isSuppressed", False)
        ),
    }
    all_parameters = _cad_items(ctx.design.allParameters)
    state["parameters"] = [
        {
            "name": parameter.name,
            "expression": parameter.expression,
            "unit": parameter.unit,
        }
        for parameter in all_parameters
        if getattr(parameter, "createdBy", None) == entity
    ]
    kind = entity.objectType.split("::")[-1]
    if kind == "Sketch":
        sketch = _cad_cast("adsk.fusion.Sketch", entity)
        curves: list[JsonRecord] = []
        curves_collection = _cad_cast(
            "_CadItemCollection[adsk.fusion.SketchCurve]", sketch.sketchCurves
        )
        for curve_value in _cad_items(curves_collection):
            curve = _cad_cast("_DefinitionSketchCurve", curve_value)
            geometry = curve.geometry
            nurbs_value = _cad_cast(
                "object", getattr(geometry, "asNurbsCurve", None)
            )
            if nurbs_value is None:
                raise ValueError(
                    "Recipe snapshot does not support curve type "
                    + geometry.objectType
                )
            nurbs = _cad_cast("adsk.core.NurbsCurve3D", nurbs_value)
            data = nurbs.getData()
            if not data[0]:
                raise ValueError(
                    "Cannot read curve control data for recipe ownership"
                )
            _, points, degree, knots, rational, weights, periodic = data
            curves.append(
                {
                    "type": curve.objectType,
                    "construction": curve.isConstruction,
                    "fixed": curve.isFixed,
                    "data": [
                        [
                            {
                                "type": point.objectType.split("::")[-1],
                                "xyz": _definition_xyz(point),
                            }
                            for point in points
                        ],
                        degree,
                        list(knots),
                        rational,
                        list(weights),
                        periodic,
                    ],
                }
            )
        state.update(
            curves=curves,
            points=[
                _definition_xyz(point.geometry)
                for point in _cad_items(
                    _cad_cast(
                        "_CadItemCollection[adsk.fusion.SketchPoint]",
                        sketch.sketchPoints,
                    )
                )
            ],
            constraints=[
                constraint.objectType
                for constraint in _cad_items(
                    _cad_cast(
                        "_CadItemCollection[adsk.fusion.GeometricConstraint]",
                        sketch.geometricConstraints,
                    )
                )
            ],
            dimensions=[
                {
                    "type": dimension.objectType,
                    "expression": dimension.parameter.expression,
                }
                for dimension in _cad_items(
                    _cad_cast(
                        "_CadItemCollection[adsk.fusion.SketchDimension]",
                        sketch.sketchDimensions,
                    )
                )
            ],
        )
    if kind == "Occurrence":
        occurrence = _cad_cast("adsk.fusion.Occurrence", entity)
        state["transform"] = list(occurrence.transform2.asArray())
    return state


def _definition_snapshot(ctx: "_CadDocumentContext") -> "list[JsonRecord]":
    return [
        {
            "ref": _definition_ref(ctx, item.entity),
            "state": _definition_state(ctx, item.entity),
        }
        for item in _cad_items(ctx.design.timeline)
    ]


def _definition_user_parameters(
    ctx: "_CadDocumentContext",
) -> "list[JsonRecord]":
    result: list[JsonRecord] = []
    for candidate in _cad_items(ctx.design.allParameters):
        if getattr(candidate, "createdBy", None) is not None:
            continue
        parameter = candidate
        result.append(
            {
                "name": parameter.name,
                "expression": parameter.expression,
                "unit": parameter.unit,
            }
        )
    return result


def _definition_compare(
    ctx: "_CadDocumentContext", snapshot: "Sequence[JsonObject]"
) -> None:
    timeline = ctx.design.timeline
    if len(snapshot) != timeline.count:
        raise ValueError(
            "Downstream/history membership conflict; recipe migration required"
        )
    for index, saved in enumerate(snapshot):
        entity = timeline.item(index).entity
        if (
            _definition_ref(ctx, entity) != saved["ref"]
            or _definition_state(ctx, entity) != saved["state"]
        ):
            raise ValueError(
                "User edit or history order conflict at " + str(index)
            )


def _definition_regenerate_preflight(
    ctx: "_CadDocumentContext", data: "JsonValue", file_id: str
) -> "tuple[JsonRecord, JsonObject]":
    if not isinstance(data, dict):
        raise TypeError("Operation data must be an object")
    if set(data) - {"id", "expectedRevision", "sourceHash", "parameters", "dryRun"}:
        raise ValueError(
            "definition.regenerate accepts id, expectedRevision, sourceHash, "
            "parameters, dryRun only"
        )
    if not {"id", "expectedRevision", "sourceHash"}.issubset(data):
        raise ValueError(
            "Missing required inputs: id, expectedRevision, sourceHash"
        )
    dry_run = data.get("dryRun", True)
    expected_revision = data["expectedRevision"]
    source_hash = data["sourceHash"]
    if (
        type(dry_run) is not bool
        or type(expected_revision) is not int
        or expected_revision < 1
    ):
        raise ValueError(
            "dryRun must be boolean; expectedRevision must be a positive integer"
        )
    if not isinstance(source_hash, str) or not re.fullmatch(
        r"[a-f0-9]{64}", source_hash
    ):
        raise ValueError("sourceHash must be a SHA256 hex string")
    changes = data.get("parameters", {})
    if not isinstance(changes, dict):
        raise ValueError("parameters must be an object")
    name = _definition_id(data["id"])
    _definition_ready(ctx, file_id)
    record = _definition_load(ctx, name, file_id)
    if record.get("status") != "ready" or record.get("revision") != expected_revision:
        raise ValueError("Recipe revision/state conflict; no automatic retry")
    if not record.get("source") or record.get("sourceHash") != source_hash:
        raise ValueError(
            "Missing or changed source hash; preflight/migration required"
        )
    snapshot = record.get("snapshot")
    if not isinstance(snapshot, list):
        raise ValueError("Recipe snapshot is missing or invalid")
    _definition_compare(ctx, _cad_cast("Sequence[JsonObject]", snapshot))
    if _definition_user_parameters(ctx) != record.get("userParameters"):
        raise ValueError("User parameter/dependency conflict")
    owned_refs = record.get("owned")
    if not isinstance(owned_refs, list):
        raise ValueError("Recipe ownership record is missing or invalid")
    for reference in owned_refs:
        entity = _cad_cast(
            "_DefinitionOwnedEntity",
            _definition_resolve_timeline_ref(ctx, reference),
        )
        tag_value = _cad_cast(
            "object", entity.attributes.itemByName(_DEFINITION_OWNER, "id")
        )
        if not tag_value:
            raise ValueError("Recipe ownership conflict")
        tag = _cad_cast("adsk.core.Attribute", tag_value)
        if tag.value != record.get("id"):
            raise ValueError("Recipe ownership conflict")
    return record, changes


def _definition_regeneration_bindings(
    record: "JsonRecord", changes: "JsonObject"
) -> "list[JsonObject]":
    bindings = record.get("bindings")
    if not isinstance(bindings, list):
        raise ValueError("Recipe bindings are missing or invalid")
    available: set[str] = set()
    for binding_value in bindings:
        if not isinstance(binding_value, dict):
            raise ValueError("Recipe binding is invalid")
        parameter_key = binding_value.get("parameter")
        if isinstance(parameter_key, str):
            available.add(parameter_key)
    if changes.keys() - available:
        raise ValueError(
            "Unbound or structural parameter change; explicit recipe migration required"
        )
    result: list[JsonObject] = []
    for binding_value in bindings:
        if not isinstance(binding_value, dict):
            raise ValueError("Recipe binding is invalid")
        parameter_key = binding_value.get("parameter")
        if isinstance(parameter_key, str) and parameter_key in changes:
            result.append(binding_value)
    return result


def _definition_feature_parameter(
    ctx: "_CadDocumentContext", target: "JsonValue", name: object
) -> "tuple[adsk.fusion.Feature, adsk.fusion.ModelParameter]":
    feature = _cad_cast(
        "adsk.fusion.Feature",
        _definition_resolve_timeline_ref(ctx, target, "feature"),
    )
    candidates: list[adsk.fusion.ModelParameter] = []
    for candidate in _cad_items(ctx.design.allParameters):
        if not hasattr(candidate, "createdBy"):
            continue
        parameter = _cad_cast("adsk.fusion.ModelParameter", candidate)
        if parameter.createdBy == feature and parameter.name == name:
            candidates.append(parameter)
    if len(candidates) != 1:
        raise ValueError(
            "Recipe parameter binding: expected one match, found "
            + str(len(candidates))
        )
    return feature, candidates[0]


def _definition_expression_require_units(expression: str) -> None:
    words = _cad_cast(
        "list[str]",
        re.findall(
            r"[A-Za-z_][A-Za-z_0-9]*",
            re.sub(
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


def _definition_expression(
    design: "adsk.fusion.Design", expression: object, units: str
) -> "tuple[str, float]":
    if not isinstance(expression, str) or not expression.strip():
        raise ValueError(
            "Dimension expressions must be nonempty strings with units or "
            "parameter references"
        )
    expression = expression.strip()
    if units:
        _definition_expression_require_units(expression)
    requested_units = units or "cm/cm"
    manager = design.unitsManager
    if not manager.isValidExpression(expression, requested_units):
        raise ValueError(
            "Invalid or incompatible expression %r for units %r"
            % (expression, units)
        )
    if units and manager.isValidExpression(expression, "cm/cm"):
        raise ValueError(
            "Dimensionless expression cannot implicitly acquire units: "
            + expression
        )
    value = manager.evaluateExpression(expression, requested_units)
    if not math.isfinite(value):
        raise ValueError(
            "Expression evaluated to a non-finite value: " + expression
        )
    return expression, value


def _definition_regenerate_plan(
    ctx: "_CadDocumentContext", record: "JsonRecord", changes: "JsonObject"
) -> "list[JsonRecord]":
    plan: list[JsonRecord] = []
    for binding in _definition_regeneration_bindings(record, changes):
        parameter_key = _cad_cast("str", binding["parameter"])
        target = binding["target"]
        name = binding["name"]
        feature, parameter = _definition_feature_parameter(ctx, target, name)
        expression = changes[parameter_key]
        _definition_expression(ctx.design, expression, parameter.unit)
        if (
            parameter.expression != binding["expression"]
            or parameter.unit != binding["unit"]
        ):
            raise ValueError("User-edited binding conflicts with durable recipe")
        plan.append(
            {
                "parameter": parameter_key,
                "name": parameter.name,
                "unit": parameter.unit,
                "target": _definition_ref(ctx, feature),
                "before": parameter.expression,
                "after": expression,
            }
        )
    return plan


def _definition_regenerate_apply(
    ctx: "_CadDocumentContext",
    record: "JsonRecord",
    changes: "JsonObject",
    plan: "list[JsonRecord]",
    file_id: str,
) -> "list[JsonValue]":
    record["status"] = "updating"
    record["pending"] = plan
    _definition_store(ctx, record)
    for change in plan:
        ctx.assert_identity()
        feature, parameter = _definition_feature_parameter(
            ctx, change["target"], change["name"]
        )
        if (
            parameter.expression != change["before"]
            or parameter.unit != change["unit"]
        ):
            raise ValueError("User-edited binding conflicts with durable recipe")
        parameter.expression = _cad_cast("str", change["after"])
    result = _cad_cast("object", ctx.design.computeAll())
    if result is None or result is False:
        raise RuntimeError("Recipe recompute failed; inspect for partial changes")
    _definition_ready(ctx, file_id)
    bindings = record["bindings"]
    if not isinstance(bindings, list):
        raise ValueError("Recipe bindings are missing or invalid")
    for binding_value in bindings:
        binding = _cad_cast("JsonObject", binding_value)
        parameter_key = _cad_cast("str", binding["parameter"])
        if parameter_key not in changes:
            continue
        feature, parameter = _definition_feature_parameter(
            ctx, binding["target"], binding["name"]
        )
        actual = parameter.expression
        units = _cad_cast("str", binding["unit"])
        expected_value = _definition_expression(
            ctx.design, changes[parameter_key], units
        )[1]
        actual_value = _definition_expression(ctx.design, actual, units)[1]
        if not math.isclose(
            expected_value, actual_value, rel_tol=1e-10, abs_tol=1e-12
        ):
            raise RuntimeError(
                "Native binding readback differs from requested expression"
            )
        binding["expression"] = actual
    parameters = record["parameters"]
    if not isinstance(parameters, dict):
        raise ValueError("Recipe parameter record is missing or invalid")
    parameters.update(changes)
    record.update(
        status="ready",
        revision=_cad_cast("int", record["revision"]) + 1,
        snapshot=_definition_snapshot(ctx),
    )
    del record["pending"]
    _definition_store(ctx, record)
    return [change["target"] for change in plan]
