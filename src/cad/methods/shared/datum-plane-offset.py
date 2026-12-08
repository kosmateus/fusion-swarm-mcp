import adsk.core as _datum_plane_core
import adsk.fusion as _datum_plane_fusion
from typing import Protocol
from typing import cast as _datum_plane_cast


class _DatumPlaneContext(Protocol):
    @property
    def design(self) -> "adsk.fusion.Design": ...

    @property
    def component(self) -> "adsk.fusion.Component": ...

    @property
    def occurrence(self) -> "adsk.fusion.Occurrence | None": ...

    def assert_identity(self) -> None: ...

    def proxy(
        self,
        entity: "CadEntity",
        occurrence: "adsk.fusion.Occurrence | None",
    ) -> "CadEntity": ...

    def ref(self, entity: "adsk.core.Base") -> "JsonRecord": ...

    def resolve(
        self, ref: object, kind: str | None = None
    ) -> "CadEntity": ...


class _DatumPlaneOffsetContext(_DatumPlaneContext, Protocol):
    def length(self, expression: object) -> float: ...


class _DatumPlaneXYZ(Protocol):
    @property
    def x(self) -> float: ...

    @property
    def y(self) -> float: ...

    @property
    def z(self) -> float: ...


class _DatumPlaneGeometry(Protocol):
    @property
    def origin(self) -> "_DatumPlaneXYZ": ...

    @property
    def normal(self) -> "_DatumPlaneXYZ": ...


class _DatumPlaneBoundingBox(Protocol):
    @property
    def minPoint(self) -> "_DatumPlaneXYZ": ...

    @property
    def maxPoint(self) -> "_DatumPlaneXYZ": ...


def _datum_plane_name(
    name: object, collection: "_CadItemCollection[CadEntity]"
) -> str:
    if not isinstance(name, str) or not name.strip():
        raise ValueError("Datum name must be nonempty")
    if any(
        _datum_plane_cast(
            "str | None", getattr(entity, "name", None)
        )
        == name
        for entity in _cad_items(collection)
    ):
        raise ValueError("Datum already exists: " + name)
    return name


def _datum_plane_associativity(
    ctx: "_DatumPlaneContext", parametric_value: str
) -> str:
    if ctx.design.designType == _datum_plane_cast(
        "adsk.fusion.DesignTypes",
        _datum_plane_fusion.DesignTypes.ParametricDesignType,
    ):
        return parametric_value
    return "snapshot"


def _datum_plane_finish(
    ctx: "_DatumPlaneContext",
    entity: "adsk.fusion.ConstructionPlane | None",
    name: str,
    parametric_associativity: str,
) -> "JsonRecord":
    entity = _cad_require_result(entity, "Create datum plane")
    entity.name = name
    proxy = _datum_plane_cast(
        "adsk.fusion.ConstructionPlane", ctx.proxy(entity, ctx.occurrence)
    )
    result = ctx.ref(proxy)
    result["objectType"] = proxy.objectType
    result["associativity"] = _datum_plane_associativity(
        ctx, parametric_associativity
    )

    for key in ("isValid", "isVisible", "errorOrWarningMessage"):
        if hasattr(proxy, key):
            result[key] = getattr(proxy, key)
    if hasattr(proxy, "healthState"):
        state = _datum_plane_cast("int", proxy.healthState)
        states = _datum_plane_fusion.FeatureHealthStates
        state_names = (
            "HealthyFeatureHealthState",
            "WarningFeatureHealthState",
            "ErrorFeatureHealthState",
            "SuppressedFeatureHealthState",
        )
        result["healthState"] = {
            "value": state,
            "name": next(
                (
                    state_name
                    for state_name in state_names
                    if hasattr(states, state_name)
                    and _datum_plane_cast(
                        "int", getattr(states, state_name)
                    )
                    == state
                ),
                "unknown",
            ),
        }

    geometry = _datum_plane_cast(
        "_DatumPlaneGeometry | None",
        getattr(proxy, "worldGeometry")
        if hasattr(proxy, "worldGeometry")
        else getattr(proxy, "geometry"),
    )
    if geometry is None:
        result["geometry"] = None
    else:
        origin = geometry.origin
        normal = geometry.normal
        result["geometry"] = {
            "type": "Plane",
            "origin": [origin.x, origin.y, origin.z],
            "normal": [normal.x, normal.y, normal.z],
            "lengthUnits": "cm",
            "angleUnits": "rad",
            "space": (
                "assembly"
                if getattr(proxy, "assemblyContext", None) is not None
                else "component local"
            ),
        }

    bounds = _datum_plane_cast(
        "_DatumPlaneBoundingBox | None",
        getattr(proxy, "boundingBox")
        if hasattr(proxy, "boundingBox")
        else None,
    )
    if bounds is not None:
        minimum = bounds.minPoint
        maximum = bounds.maxPoint
        result["boundingBox"] = {
            "min": [minimum.x, minimum.y, minimum.z],
            "max": [maximum.x, maximum.y, maximum.z],
            "units": "cm",
        }

    return result


def _datum_plane_reference_kind(
    ctx: "_DatumPlaneContext", reference: object
) -> str:
    if isinstance(reference, str):
        name = reference
    elif isinstance(reference, dict):
        data = _datum_plane_cast("JsonObject", reference)
        if "query" in data:
            raise ValueError("Query aliases are not supported for offset planes")
        kind = data.get("kind")
        if kind is not None:
            if not isinstance(kind, str):
                raise ValueError("Offset reference kind must be text")
            return kind
        token = data.get("token")
        if token:
            raise ValueError(
                "Offset reference token requires a method-owned observed kind"
            )
        name = data.get("name")
    else:
        raise ValueError("Offset reference must be a plane or planar face")

    if not isinstance(name, str) or not name:
        raise ValueError("Offset reference must be a plane or planar face")
    if name in ("XY", "XZ", "YZ"):
        return "plane"
    if name in ("X", "Y", "Z"):
        return "axis"
    if name == "origin":
        return "point"
    if name == "root":
        return "component"

    aliases = _datum_plane_cast(
        "dict[str, str | None] | None",
        getattr(ctx, "basic_reference_aliases", None),
    )
    if aliases is None:
        raise RuntimeError("Basic reference source was not included")
    visited: set[str] = set()
    while name in aliases:
        if name in visited:
            raise RuntimeError("Cyclic observed alias reference: " + name)
        visited.add(name)
        alias = aliases[name]
        if alias is None:
            return "plane"
        import json

        target = _datum_plane_cast("JsonObject", json.loads(alias))
        if "query" in target:
            raise ValueError("Query aliases are not supported for offset planes")
        kind = target.get("kind")
        if kind is not None:
            if not isinstance(kind, str):
                raise ValueError("Offset reference kind must be text")
            return kind
        if target.get("token"):
            raise ValueError(
                "Offset reference token requires a method-owned observed kind"
            )
        name = target.get("name")
        if not isinstance(name, str) or not name:
            raise ValueError("Offset reference must be a plane or planar face")
    raise RuntimeError("Basic reference source was not included")


def _datum_plane_apply(
    ctx: "_DatumPlaneOffsetContext",
    data: "JsonObject",
    planes: "adsk.fusion.ConstructionPlanes",
    name: str,
    plane_input: "adsk.fusion.ConstructionPlaneInput",
    plane: "adsk.fusion.ConstructionPlane",
) -> "JsonRecord":
    if not isinstance(data["offset"], str) or not data["offset"].strip():
        raise ValueError("Dimension expressions must be nonempty strings")
    ctx.length(data["offset"])
    value = _cad_require_result(
        _datum_plane_core.ValueInput.createByString(data["offset"]),
        "Create offset value",
    )
    _cad_require_result(
        plane_input.setByOffset(plane, value), "Define datum plane"
    )
    entity = planes.add(plane_input)
    result = _datum_plane_finish(ctx, entity, name, "nativeExpression")
    ctx.assert_identity()
    return result


def _datum_plane_start(
    ctx: "_DatumPlaneContext", data: "JsonObject"
) -> tuple[
    "adsk.fusion.ConstructionPlanes",
    str,
    "adsk.fusion.ConstructionPlaneInput",
]:
    if set(data) != {"name", "plane", "offset"}:
        raise ValueError("Offset datum plane requires name, plane, and offset")
    planes = ctx.component.constructionPlanes
    name = _datum_plane_name(data["name"], planes)
    ctx.assert_identity()
    plane_input = _cad_require_result(
        planes.createInput(), "Create datum plane input"
    )
    if ctx.occurrence is not None:
        plane_input.creationOccurrence = ctx.occurrence
    return planes, name, plane_input


def _datum_plane(
    ctx: "_DatumPlaneOffsetContext", data: "JsonObject"
) -> "JsonRecord":
    planes, name, plane_input = _datum_plane_start(ctx, data)
    reference_kind = _datum_plane_reference_kind(ctx, data["plane"])
    if reference_kind not in ("plane", "face"):
        raise ValueError(
            "Offset reference must be a construction plane or planar face"
        )
    plane = _datum_plane_cast(
        "adsk.fusion.ConstructionPlane",
        ctx.resolve(data["plane"], reference_kind),
    )
    return _datum_plane_apply(ctx, data, planes, name, plane_input, plane)


def _datum_plane_with_kind(
    ctx: "_DatumPlaneOffsetContext",
    data: "JsonObject",
    reference_kind: str,
) -> "JsonRecord":
    planes, name, plane_input = _datum_plane_start(ctx, data)
    if reference_kind not in ("plane", "face"):
        raise ValueError(
            "Offset reference must be a construction plane or planar face"
        )
    plane = _datum_plane_cast(
        "adsk.fusion.ConstructionPlane",
        ctx.resolve(data["plane"], reference_kind),
    )
    return _datum_plane_apply(ctx, data, planes, name, plane_input, plane)
