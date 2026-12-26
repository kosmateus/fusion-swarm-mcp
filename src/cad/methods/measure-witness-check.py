import json
import math
import time
import adsk.fusion
from typing import Callable as _WitnessCallable
from typing import cast as _witness_cast


class _WitnessBudget:
    def __init__(self, kernel_calls: int, output_bytes: int, time_ms: int) -> None:
        self.kernel_calls = kernel_calls
        self.output_bytes = output_bytes
        self.time_ms = time_ms
        self.calls = 0
        self.started = time.monotonic()

    def invoke(
        self, function: "_WitnessCallable[..., object]", *args: object
    ) -> object:
        if (
            self.calls >= self.kernel_calls
            or (time.monotonic() - self.started) * 1000 >= self.time_ms
        ):
            raise RuntimeError("Witness work budget exhausted")
        self.calls += 1
        return function(*args)

    def finish(self, result: "JsonRecord") -> "JsonRecord":
        result["kernelCalls"] = self.calls
        if len(json.dumps(result, allow_nan=False).encode("utf-8")) > self.output_bytes:
            raise ValueError("Witness output byte budget exceeded")
        return result


def _witness_number(value: object, label: str) -> float:
    if isinstance(value, bool) or not isinstance(value, (int, float)) or not math.isfinite(value):
        raise ValueError(label + " must be finite")
    return float(value)


def _witness_verdict(residual: object, tolerance: float) -> str:
    value = _witness_number(residual, "Residual volume")
    if value < 0:
        raise ValueError("Residual volume must be nonnegative")
    return "pass" if value <= tolerance else "fail"


def _witness_base(operation_frame: "JsonRecord") -> "JsonRecord":
    return {
        "schemaVersion": 1,
        "operation": "measure.witness-check",
        "frame": operation_frame,
        "units": {"length": "cm", "area": "cm^2", "volume": "cm^3", "angle": "rad"},
        "associativity": "snapshot",
        "affected": [],
        "precision": "kernel",
        "precisionDetail": {
            "method": "native BRep kernel",
            "exact": False,
            "kernelTolerance": "SDK controlled; not certified by this operation",
        },
        "limitations": [
            "No model mutation or geometry repair.",
            "Time budget gates calls; an admitted SDK call cannot be interrupted.",
            "Offline tests are not native Fusion qualification.",
            "Volume proof only, within explicit tolerance; not boundary/contact clearance or a manufacturability proof.",
        ],
    }


def _witness_owner(
    entity: "adsk.fusion.BRepBody",
) -> "adsk.fusion.Component | None":
    native = _witness_cast(
        "adsk.fusion.BRepBody", getattr(entity, "nativeObject", None) or entity
    )
    return _witness_cast(
        "adsk.fusion.Component | None", getattr(native, "parentComponent", None)
    )


def _witness_frame_assembly(
    ctx: "CadContext",
    entities: "list[adsk.fusion.BRepBody]",
    component_ref: object,
) -> "JsonRecord":
    for entity in entities:
        occurrence = _witness_cast(
            "adsk.fusion.Occurrence | None", getattr(entity, "assemblyContext", None)
        )
        if occurrence is not None:
            occurrences = ctx.root.allOccurrences
            if not any(
                occurrences.item(index) == occurrence
                for index in range(occurrences.count)
            ):
                raise ValueError(
                    "Assembly context must be a root-context occurrence; resolve its full occurrence path, not a nested native token"
                )
            continue
        owner = _witness_owner(entity)
        if owner is None:
            raise ValueError("Witness body has no owning component")
        if owner != ctx.root:
            raise ValueError(
                "Mixed coordinate contexts; supply occurrence-qualified proxy refs for assembly measurements"
            )
    declared = ctx.resolve(component_ref, "component")
    if declared != ctx.root:
        raise ValueError(
            "Geometry reference does not belong to the declared frame component"
        )
    return {"space": "assembly", "component": ctx.ref(ctx.root)}


def _witness_frame_component_local(
    ctx: "CadContext",
    entities: "list[adsk.fusion.BRepBody]",
    component_ref: object,
) -> "JsonRecord":
    owners: list[adsk.fusion.Component] = []
    for entity in entities:
        occurrence = _witness_cast(
            "adsk.fusion.Occurrence | None", getattr(entity, "assemblyContext", None)
        )
        if occurrence is not None:
            raise ValueError(
                "Mixed coordinate contexts; supply occurrence-qualified proxy refs for assembly measurements"
            )
        owner = _witness_owner(entity)
        if owner is None:
            raise ValueError("Witness body has no owning component")
        if owner == ctx.root:
            raise ValueError(
                "Geometry reference does not belong to the declared frame"
            )
        if owner not in owners:
            owners.append(owner)
    if len(owners) != 1:
        raise ValueError(
            "Mixed coordinate contexts; supply occurrence-qualified proxy refs for assembly measurements"
        )
    component = owners[0]
    declared = ctx.resolve(component_ref, "component")
    if declared != component:
        raise ValueError(
            "Geometry reference does not belong to the declared frame component"
        )
    return {"space": "component local", "component": ctx.ref(component)}


def _witness_copy_bodies(
    entities: "list[adsk.fusion.BRepBody]", budget: _WitnessBudget
) -> "tuple[adsk.fusion.TemporaryBRepManager, list[adsk.fusion.BRepBody]]":
    manager = adsk.fusion.TemporaryBRepManager.get()
    bodies: list[adsk.fusion.BRepBody] = []
    for entity in entities:
        native = _witness_cast(
            "adsk.core.Base", getattr(entity, "nativeObject", None) or entity
        )
        copied = _witness_cast(
            "adsk.fusion.BRepBody | None", budget.invoke(manager.copy, native)
        )
        if copied is None or not copied.isValid:
            raise RuntimeError("Temporary body copy failed")
        occurrence = _witness_cast(
            "adsk.fusion.Occurrence | None", getattr(entity, "assemblyContext", None)
        )
        if occurrence is not None:
            native_occurrence = _witness_cast(
                "adsk.fusion.Occurrence | None",
                getattr(occurrence, "nativeObject", None),
            )
            transform_source = native_occurrence or occurrence
            transformed = budget.invoke(manager.transform, copied, transform_source.transform2)
            if transformed is not True:
                raise RuntimeError("Temporary body transform failed")
        bodies.append(copied)
    return manager, bodies


def _witness_boolean_material(
    manager: "adsk.fusion.TemporaryBRepManager",
    bodies: "list[adsk.fusion.BRepBody]",
    budget: _WitnessBudget,
) -> float:
    target, tool = bodies[1], bodies[0]
    if (
        budget.invoke(
            manager.booleanOperation,
            target,
            tool,
            adsk.fusion.BooleanTypes.DifferenceBooleanType,
        )
        is not True
    ):
        raise RuntimeError("Witness Boolean failed")
    if getattr(target, "isValid", True) is False:
        raise RuntimeError("Boolean result invalid; empty result is not certified")
    return target.volume


def _witness_boolean_void(
    manager: "adsk.fusion.TemporaryBRepManager",
    bodies: "list[adsk.fusion.BRepBody]",
    budget: _WitnessBudget,
) -> float:
    target, tool = bodies[1], bodies[0]
    if (
        budget.invoke(
            manager.booleanOperation,
            target,
            tool,
            adsk.fusion.BooleanTypes.IntersectionBooleanType,
        )
        is not True
    ):
        raise RuntimeError("Witness Boolean failed")
    if getattr(target, "isValid", True) is False:
        raise RuntimeError("Boolean result invalid; empty result is not certified")
    return target.volume


def measure_witness_check(
    ctx: "CadContext",
    body_ref: object,
    witness_ref: object,
    frame_component_ref: object,
    frame_check: "_WitnessCallable[..., object]",
    boolean_check: "_WitnessCallable[..., object]",
    expect: str,
    volume_tolerance: str,
    kernel_calls: int,
    output_bytes: int,
    time_ms: int,
) -> "JsonRecord":
    expression = _witness_cast(
        "_WitnessCallable[[object, str | None], tuple[str, float]]",
        getattr(ctx, "_expression"),
    )
    tolerance = _witness_number(
        expression(volume_tolerance, "cm^3")[1], "Volume tolerance"
    )
    if tolerance < 0:
        raise ValueError("Volume tolerance must be nonnegative")
    budget = _WitnessBudget(kernel_calls, output_bytes, time_ms)
    entities = [
        _witness_cast("adsk.fusion.BRepBody", ctx.resolve(body_ref, "body")),
        _witness_cast("adsk.fusion.BRepBody", ctx.resolve(witness_ref, "body")),
    ]
    frame = _witness_cast(
        "JsonRecord", frame_check(ctx, entities, frame_component_ref)
    )
    if any(not entity.isSolid for entity in entities):
        raise ValueError("Section/witness requires finite solid BRep bodies")
    manager, bodies = _witness_copy_bodies(entities, budget)
    volume = _witness_number(bodies[1].volume, "Witness volume")
    if volume <= 0:
        raise ValueError("Witness must have positive finite volume")
    result = _witness_base(frame)
    result.update(
        expect=expect,
        coverage="unknown",
        coverageDetail={"kind": "finite solid Boolean", "sampled": False},
        witnessVolume=volume,
        volumeTolerance=tolerance,
        residualVolume=None,
    )
    try:
        residual = _witness_cast(
            "float", boolean_check(manager, bodies, budget)
        )
        result.update(
            status=_witness_verdict(residual, tolerance),
            coverage="pass",
            residualVolume=residual,
        )
    except Exception as error:
        result.update(status="unknown", reason=str(error))
    status = _witness_cast("str", result["status"])
    result["passed"] = (
        True if status == "pass" else False if status == "fail" else None
    )
    return budget.finish(result)


def _witness_reference_resolver(
    ctx: "CadContext", reference: object, kind: str | None
) -> "CadEntity":
    if isinstance(reference, str):
        return _cad_basic_reference_resolver(ctx, reference, kind)
    if not isinstance(reference, dict):
        return _cad_basic_reference_resolver(ctx, reference, kind)
    reference_data = _witness_cast("JsonObject", reference)
    if "query" in reference_data:
        return _reference_query_resolve_composed(
            ctx, reference_data, kind
        )
    return _cad_basic_reference_resolver(ctx, reference_data, kind)
