"""Canonical GM12 spring evaluation without helix generation."""
import math as _spring_evaluate_math
import re as _spring_evaluate_re
from typing import cast as _spring_evaluate_cast
from typing import TYPE_CHECKING as _SPRING_EVALUATE_TYPE_CHECKING

_SPRING_EVALUATE_PRESSURE_MPA = {
    "Pa": 1e-6,
    "kPa": 1e-3,
    "MPa": 1.0,
    "GPa": 1e3,
    "N/mm^2": 1.0,
    "N/mm2": 1.0,
    "N/m^2": 1e-6,
    "psi": 0.006894757293168,
    "ksi": 6.894757293168,
}
_SPRING_EVALUATE_DENSITY_KGPM3 = {
    "kg/m^3": 1.0,
    "kg/m3": 1.0,
    "g/cm^3": 1000.0,
    "g/cm3": 1000.0,
    "kg/mm^3": 1e9,
    "kg/mm3": 1e9,
    "lb/in^3": 27679.904710203,
    "lb/in3": 27679.904710203,
}


if _SPRING_EVALUATE_TYPE_CHECKING:
    from typing import TypedDict as _spring_evaluate_TypedDict

    class _SpringEvaluateDimensions(_spring_evaluate_TypedDict):
        wireDiameter: float
        meanDiameter: float
        activeCoils: float
        totalCoils: float
        freeLength: float
        solidHeight: float
        shearModulus: float
        density: float

    class _SpringEvaluateGeometryPositive(_SpringEvaluateDimensions):
        pitch: float
        wireLength: float
        mass: float
        stiffness: float
        volume: float

    class _SpringEvaluateGeometryZero(_SpringEvaluateDimensions):
        pitch: float
        wireLength: float
        mass: float
        stiffness: None
        volume: float

    class _SpringEvaluateContext(CadRootExpressionContext):
        doc: "adsk.core.Document"
        component: "adsk.fusion.Component"


# Method-specific projection of canonical
# domain.geometry_model._model_fields.
def _spring_evaluate_model_fields(
    data: object, required: tuple[str, ...], optional: tuple[str, ...]
) -> None:
    if not isinstance(data, dict):
        raise ValueError("Command data must be an object")
    data = _spring_evaluate_cast("dict[str, object]", data)
    missing = set(required) - data.keys()
    unknown = data.keys() - set(required) - set(optional)
    if missing or unknown:
        raise ValueError(
            "Missing inputs: %s; unsupported inputs: %s"
            % (sorted(missing), sorted(unknown))
        )
    if "name" in data and (
        not isinstance(data["name"], str) or not data["name"].strip()
    ):
        raise ValueError("name must be a nonempty string")


def _spring_evaluate_number(value: object, label: str) -> float:
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        raise ValueError(label + " must be a finite number")
    number = float(value)
    if not _spring_evaluate_math.isfinite(number):
        raise ValueError(label + " must be finite")
    if number < 0:
        raise ValueError(label + " must be at least 0.0")
    return number


def _spring_evaluate_measure(
    value: object, table: dict[str, float], label: str, default: float
) -> float:
    if value is None:
        return default
    if isinstance(value, (int, float)) and not isinstance(value, bool):
        number = float(value)
        if not _spring_evaluate_math.isfinite(number):
            raise ValueError(label + " must be finite")
        return number
    if not isinstance(value, str) or not value.strip():
        raise ValueError(label + " must be a unit-bearing quantity or number")
    match = _spring_evaluate_re.match(
        r"^([+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?)\s*([A-Za-z0-9/_^]+)$",
        value.strip(),
    )
    if not match:
        raise ValueError(label + " cannot be parsed as a quantity: " + value)
    number, unit = float(match.group(1)), match.group(2)
    if unit not in table:
        raise ValueError(label + " has an unsupported unit: " + unit)
    return number * table[unit]


def _spring_evaluate_length(
    ctx: "_SpringEvaluateContext", expression: object
) -> float:
    return ctx.length(expression) * 10.0


def _spring_evaluate_dimensions(
    ctx: "_SpringEvaluateContext", data: "JsonObject"
) -> "_SpringEvaluateDimensions":
    _spring_evaluate_model_fields(
        data,
        (
            "schemaVersion",
            "frame",
            "wireDiameter",
            "meanDiameter",
            "activeCoils",
            "totalCoils",
            "freeLength",
        ),
        (
            "material",
            "shearModulus",
            "density",
            "endStyle",
            "transition",
            "operation",
            "section",
            "hand",
            "name",
            "installedLength",
            "compressedLength",
            "deflection",
            "guide",
        ),
    )
    if data.get("schemaVersion") != 1 or data.get("frame") != "component":
        raise ValueError(
            "GM12 spring evaluation requires schemaVersion:1 and frame:component"
        )
    wire = _spring_evaluate_length(ctx, data["wireDiameter"])
    mean = _spring_evaluate_length(ctx, data["meanDiameter"])
    if wire <= 0 or mean <= 0 or mean <= wire:
        raise ValueError(
            "wireDiameter and meanDiameter must be positive with meanDiameter > wireDiameter"
        )
    active = _spring_evaluate_number(data["activeCoils"], "activeCoils")
    total = _spring_evaluate_number(data["totalCoils"], "totalCoils")
    if total < active:
        raise ValueError("totalCoils must be at least activeCoils")
    free = _spring_evaluate_length(ctx, data["freeLength"])
    if free <= 0:
        raise ValueError("freeLength must be positive")
    end_style = data.get("endStyle", "plain")
    if end_style not in ("plain", "ground", "open"):
        raise ValueError("endStyle must be plain, ground or open")
    shear = _spring_evaluate_measure(
        data.get("shearModulus"),
        _SPRING_EVALUATE_PRESSURE_MPA,
        "shearModulus",
        default=79000.0,
    )
    density = _spring_evaluate_measure(
        data.get("density"),
        _SPRING_EVALUATE_DENSITY_KGPM3,
        "density",
        default=7850.0,
    )
    solid = total * wire
    if free <= solid:
        raise ValueError(
            "freeLength must exceed solid height (totalCoils * wireDiameter)"
        )
    return {
        "wireDiameter": wire,
        "meanDiameter": mean,
        "activeCoils": active,
        "totalCoils": total,
        "freeLength": free,
        "solidHeight": solid,
        "shearModulus": shear,
        "density": density,
    }


def _spring_evaluate_wire_length(
    radius: float, pitch: float, turns: float
) -> float:
    # Keep only _helix_metrics.arcLength; curvature outputs are unused here.
    turn_length = _spring_evaluate_math.hypot(
        pitch, 2.0 * _spring_evaluate_math.pi * radius
    )
    return turn_length * turns


def _spring_evaluate_geometry_positive(
    dimensions: "_SpringEvaluateDimensions",
) -> "_SpringEvaluateGeometryPositive":
    wire = dimensions["wireDiameter"]
    mean = dimensions["meanDiameter"]
    active = dimensions["activeCoils"]
    pitch = (dimensions["freeLength"] - wire) / active
    wire_length = _spring_evaluate_wire_length(
        mean / 2.0, pitch, dimensions["totalCoils"]
    )
    cross_section = _spring_evaluate_math.pi * wire**2 / 4.0
    volume = wire_length * cross_section
    mass = volume * dimensions["density"] * 1e-9
    stiffness = (
        dimensions["shearModulus"] * wire**4 / (8.0 * mean**3 * active)
    )
    return {
        **dimensions,
        "pitch": pitch,
        "wireLength": wire_length,
        "mass": mass,
        "stiffness": stiffness,
        "volume": volume,
    }


def _spring_evaluate_geometry_zero(
    dimensions: "_SpringEvaluateDimensions",
) -> "_SpringEvaluateGeometryZero":
    wire = dimensions["wireDiameter"]
    mean = dimensions["meanDiameter"]
    pitch = 0.0
    wire_length = _spring_evaluate_wire_length(
        mean / 2.0, pitch, dimensions["totalCoils"]
    )
    cross_section = _spring_evaluate_math.pi * wire**2 / 4.0
    volume = wire_length * cross_section
    mass = volume * dimensions["density"] * 1e-9
    return {
        **dimensions,
        "pitch": pitch,
        "wireLength": wire_length,
        "mass": mass,
        "stiffness": None,
        "volume": volume,
    }


def _spring_evaluate_force(
    state: str, free_length: float, length: float, stiffness: float
) -> "JsonObject":
    deflection = free_length - length
    return {
        "state": state,
        "deflection": {"value": deflection, "units": "mm"},
        "force": {"value": stiffness * deflection, "units": "N"},
    }


def _spring_evaluate_options_default(
    geometry: "_SpringEvaluateGeometryPositive | _SpringEvaluateGeometryZero",
) -> tuple[float, float | None, list["JsonObject"]]:
    return geometry["freeLength"], None, []


def _spring_evaluate_options_installed(
    ctx: "_SpringEvaluateContext",
    data: "JsonObject",
    geometry: "_SpringEvaluateGeometryPositive | _SpringEvaluateGeometryZero",
) -> tuple[float, None, list["JsonObject"]]:
    installed = _spring_evaluate_length(ctx, data["installedLength"])
    stiffness = _spring_evaluate_cast(float, geometry["stiffness"])
    forces: list["JsonObject"] = []
    if installed != geometry["freeLength"]:
        forces.append(
            _spring_evaluate_force(
                "installed", geometry["freeLength"], installed, stiffness
            )
        )
    return installed, None, forces


def _spring_evaluate_options_compressed(
    ctx: "_SpringEvaluateContext",
    data: "JsonObject",
    geometry: "_SpringEvaluateGeometryPositive | _SpringEvaluateGeometryZero",
) -> tuple[float, float, list["JsonObject"]]:
    compressed = _spring_evaluate_length(ctx, data["compressedLength"])
    stiffness = _spring_evaluate_cast(float, geometry["stiffness"])
    if compressed < geometry["solidHeight"]:
        raise ValueError(
            "compressedLength is below solid height; material volume would change silently"
        )
    forces = [
        _spring_evaluate_force(
            "compressed", geometry["freeLength"], compressed, stiffness
        )
    ]
    return geometry["freeLength"], compressed, forces


def _spring_evaluate_options_compressed_installed(
    ctx: "_SpringEvaluateContext",
    data: "JsonObject",
    geometry: "_SpringEvaluateGeometryPositive | _SpringEvaluateGeometryZero",
) -> tuple[float, float, list["JsonObject"]]:
    installed = _spring_evaluate_length(ctx, data["installedLength"])
    compressed = _spring_evaluate_length(ctx, data["compressedLength"])
    stiffness = _spring_evaluate_cast(float, geometry["stiffness"])
    if compressed < geometry["solidHeight"]:
        raise ValueError(
            "compressedLength is below solid height; material volume would change silently"
        )
    forces = [
        _spring_evaluate_force(
            "compressed", geometry["freeLength"], compressed, stiffness
        )
    ]
    if installed != geometry["freeLength"]:
        forces.append(
            _spring_evaluate_force(
                "installed", geometry["freeLength"], installed, stiffness
            )
        )
    return installed, compressed, forces


def _spring_evaluate_options_deflection(
    ctx: "_SpringEvaluateContext",
    data: "JsonObject",
    geometry: "_SpringEvaluateGeometryPositive | _SpringEvaluateGeometryZero",
) -> tuple[float, float, list["JsonObject"]]:
    compressed = geometry["freeLength"] - _spring_evaluate_length(
        ctx, data["deflection"]
    )
    stiffness = _spring_evaluate_cast(float, geometry["stiffness"])
    if compressed < geometry["solidHeight"]:
        raise ValueError(
            "compressedLength is below solid height; material volume would change silently"
        )
    forces = [
        _spring_evaluate_force(
            "compressed", geometry["freeLength"], compressed, stiffness
        )
    ]
    return geometry["freeLength"], compressed, forces


def _spring_evaluate_options_deflection_installed(
    ctx: "_SpringEvaluateContext",
    data: "JsonObject",
    geometry: "_SpringEvaluateGeometryPositive | _SpringEvaluateGeometryZero",
) -> tuple[float, float, list["JsonObject"]]:
    installed = _spring_evaluate_length(ctx, data["installedLength"])
    compressed = geometry["freeLength"] - _spring_evaluate_length(
        ctx, data["deflection"]
    )
    stiffness = _spring_evaluate_cast(float, geometry["stiffness"])
    if compressed < geometry["solidHeight"]:
        raise ValueError(
            "compressedLength is below solid height; material volume would change silently"
        )
    forces = [
        _spring_evaluate_force(
            "compressed", geometry["freeLength"], compressed, stiffness
        )
    ]
    if installed != geometry["freeLength"]:
        forces.append(
            _spring_evaluate_force(
                "installed", geometry["freeLength"], installed, stiffness
            )
        )
    return installed, compressed, forces


def _spring_evaluate_result(
    geometry: "_SpringEvaluateGeometryPositive | _SpringEvaluateGeometryZero",
    installed: float,
    compressed: float | None,
    forces: list["JsonObject"],
) -> "JsonObject":
    return {
        "stiffness": {"value": geometry["stiffness"], "units": "N/mm"},
        "wireLength": {"value": geometry["wireLength"], "units": "mm"},
        "mass": {"value": geometry["mass"], "units": "kg"},
        "solidHeight": {"value": geometry["solidHeight"], "units": "mm"},
        "solidHeightMargin": {
            "value": geometry["freeLength"] - geometry["solidHeight"],
            "units": "mm",
        },
        "freeLength": {"value": geometry["freeLength"], "units": "mm"},
        "installedLength": {"value": installed, "units": "mm"},
        "compressedLength": (
            {"value": compressed, "units": "mm"} if compressed is not None else None
        ),
        "pitch": {"value": geometry["pitch"], "units": "mm"},
        "forces": forces,
        "model": {
            "stiffness": "G * d^4 / (8 * D^3 * n)",
            "activeCoilsUsed": True,
            "solidHeight": "totalCoils * wireDiameter",
            "notes": (
                "Linear spring model; no buckling/fatigue. Active coils drive "
                "stiffness, total coils drive mass and solid height."
            ),
        },
    }


def _spring_evaluate_contract(
    ctx: "_SpringEvaluateContext", result: "JsonObject"
) -> "JsonObject":
    identity = None
    if hasattr(ctx, "doc") and getattr(ctx.doc, "name", None) is not None:
        identity = {
            "creationId": getattr(ctx.doc, "creationId", None),
            "name": ctx.doc.name,
        }
    component = None
    if hasattr(ctx, "component") and hasattr(ctx, "ref"):
        try:
            component = ctx.ref(ctx.component)
        except Exception:
            component = None
    result_values = dict(result)
    affected = list(
        _spring_evaluate_cast("list[JsonValue]", result_values.pop("affected", []))
    )
    out: "JsonObject" = {
        "schemaVersion": 1,
        "operation": "spring.evaluate",
        "status": "pass",
        "success": True,
        "documentIdentity": identity,
        "units": {
            "length": "cm",
            "angle": "rad",
            "pressure": "MPa",
            "mass": "kg",
            "stiffness": "N/mm",
        },
        "frame": {"space": "component", "component": component},
        "associativity": "snapshot",
        "warnings": [],
        "method": "GM12 helix/spring generation and engineering evaluation",
        "limitations": [
            "BRep recipe; native Coil is never claimed or substituted."
        ],
        "provenance": {
            "requirement": "GM12",
            "source": "docs/HELIX_SPRING.md",
        },
        "affected": affected,
    }
    out.update(result_values)
    return out


def spring_evaluate(
    ctx: "_SpringEvaluateContext", data: "JsonObject"
) -> "JsonObject":
    dimensions = _spring_evaluate_dimensions(ctx, data)
    if dimensions["activeCoils"] == 0:
        geometry = _spring_evaluate_geometry_zero(dimensions)
    else:
        geometry = _spring_evaluate_geometry_positive(dimensions)

    if "compressedLength" in data:
        if "installedLength" in data:
            installed, compressed, forces = (
                _spring_evaluate_options_compressed_installed(ctx, data, geometry)
            )
        else:
            installed, compressed, forces = _spring_evaluate_options_compressed(
                ctx, data, geometry
            )
    elif "deflection" in data:
        if "installedLength" in data:
            installed, compressed, forces = (
                _spring_evaluate_options_deflection_installed(ctx, data, geometry)
            )
        else:
            installed, compressed, forces = _spring_evaluate_options_deflection(
                ctx, data, geometry
            )
    elif "installedLength" in data:
        installed, compressed, forces = _spring_evaluate_options_installed(
            ctx, data, geometry
        )
    else:
        installed, compressed, forces = _spring_evaluate_options_default(geometry)

    result = _spring_evaluate_result(geometry, installed, compressed, forces)
    return _spring_evaluate_contract(ctx, result)
