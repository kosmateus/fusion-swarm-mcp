from typing import TYPE_CHECKING as _CAD_STYLE_PROPERTY_TYPE_CHECKING
from typing import Protocol as _CAD_STYLE_PROPERTY_PROTOCOL
import math as _style_math
import adsk.core


if _CAD_STYLE_PROPERTY_TYPE_CHECKING:
    class _CadStylePropertyCaster(_CAD_STYLE_PROPERTY_PROTOCOL):
        def cast(self, value: "adsk.core.Property", /) -> object | None: ...

    class _CadStylePropertyUnits(_CAD_STYLE_PROPERTY_PROTOCOL):
        @property
        def units(self) -> str: ...

    class _CadStylePropertyValue(_CAD_STYLE_PROPERTY_PROTOCOL):
        @property
        def value(self) -> object: ...

    class _CadStylePropertyColor(_CAD_STYLE_PROPERTY_PROTOCOL):
        @property
        def red(self) -> int: ...

        @property
        def green(self) -> int: ...

        @property
        def blue(self) -> int: ...

    class _CadStylePropertyNamed(_CAD_STYLE_PROPERTY_PROTOCOL):
        @property
        def name(self) -> object: ...

        @property
        def value(self) -> object: ...

    class _CadStylePropertyTyped(_CAD_STYLE_PROPERTY_PROTOCOL):
        @property
        def objectType(self) -> str: ...

    class _CadStylePropertyXYZ(_CAD_STYLE_PROPERTY_PROTOCOL):
        @property
        def x(self) -> float: ...

        @property
        def y(self) -> float: ...

        @property
        def z(self) -> float: ...


def _cad_style_property_color(value: "_CadStylePropertyColor") -> dict[str, list[int]]:
    return {
        "color": [
            int(value.red),
            int(value.green),
            int(value.blue),
            int(getattr(value, "opacity", 255)),
        ]
    }


def _cad_style_property_sdk_color(value: "adsk.core.Color") -> dict[str, list[int]]:
    return {"color": [int(value.red), int(value.green), int(value.blue), int(value.opacity)]}


def _cad_style_property_sdk_point(value: "adsk.core.Point3D") -> dict[str, object]:
    return {"type": "Point3D", "xyz": [float(value.x), float(value.y), float(value.z)]}


def _cad_style_property_sdk_vector(value: "adsk.core.Vector3D") -> dict[str, object]:
    return {"type": "Vector3D", "xyz": [float(value.x), float(value.y), float(value.z)]}


def _cad_style_property_xyz(
    value: "_CadStylePropertyXYZ", kind: str
) -> dict[str, object]:
    return {"type": kind, "xyz": [float(value.x), float(value.y), float(value.z)]}


def _cad_style_property_named(
    value: "_CadStylePropertyNamed",
) -> dict[str, object]:
    return {"name": value.name, "value": value.value}


def _cad_style_property_value_shape(value: object) -> str:
    if value is None:
        return "null"
    if hasattr(value, "red") and hasattr(value, "green") and hasattr(value, "blue"):
        return "color"
    if hasattr(value, "objectType"):
        kind = _cad_cast("_CadStylePropertyTyped", value).objectType.split("::")[-1]
        if kind in ("Point3D", "Vector3D"):
            return kind
    if isinstance(value, bool):
        return "boolean"
    if isinstance(value, (int, float)) and _style_math.isfinite(value):
        return "number"
    if isinstance(value, str):
        return "string"
    if hasattr(value, "name") and hasattr(value, "value"):
        return "named"
    return "repr"


def _cad_style_property_type(prop: "adsk.core.Property") -> str:
    for name in (
        "FloatProperty",
        "IntegerProperty",
        "BooleanProperty",
        "StringProperty",
        "ColorProperty",
        "ChoiceProperty",
        "AppearanceTextureProperty",
    ):
        cls_value = _cad_cast("object | None", getattr(adsk.core, name, None))
        if cls_value is not None:
            caster = _cad_cast("_CadStylePropertyCaster", cls_value)
            if caster.cast(prop) is not None:
                return name
    return "Property"


def _cad_style_property_units(prop: "_CadStylePropertyUnits") -> str:
    try:
        return prop.units
    except Exception:
        return "unknown"


def _cad_style_property_float_units(prop: "adsk.core.FloatProperty") -> str:
    try:
        return prop.units
    except Exception:
        return "unknown"


def _cad_style_property_shape(prop: "adsk.core.Property") -> dict[str, object]:
    shape: dict[str, object] = {
        "id": prop.id,
        "type": _cad_style_property_type(prop),
        "pythonClass": type(prop).__name__,
        "objectType": prop.objectType,
        "units": hasattr(type(prop), "units"),
        "texture": False,
        "limits": False,
        "valueShape": None,
        "valueClass": None,
        "valueObjectType": None,
    }
    if hasattr(prop, "value"):
        value = _cad_cast("_CadStylePropertyValue", prop).value
        value_shape = _cad_style_property_value_shape(value)
        shape["valueShape"] = value_shape
        shape["valueClass"] = type(value).__module__ + "." + type(value).__qualname__
        if value_shape != "color" and hasattr(value, "objectType"):
            shape["valueObjectType"] = _cad_cast("_CadStylePropertyTyped", value).objectType
    shape["texture"] = hasattr(prop, "hasConnectedTexture")
    shape["limits"] = hasattr(prop, "hasLimits")
    return shape
