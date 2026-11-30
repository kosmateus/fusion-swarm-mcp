from typing import TYPE_CHECKING as _CAD_STYLE_PROPERTY_TYPE_CHECKING
from typing import Protocol as _CAD_STYLE_PROPERTY_PROTOCOL
from collections.abc import Callable as _CAD_STYLE_PROPERTY_CALLABLE
import math as _style_math
import adsk.core
import adsk.fusion as _cad_style_property_fusion


if _CAD_STYLE_PROPERTY_TYPE_CHECKING:
    class _CadStylePropertyCollection(_CAD_STYLE_PROPERTY_PROTOCOL):
        @property
        def count(self) -> int: ...

        def item(self, index: int, /) -> "adsk.core.Property": ...

    class _CadStylePropertyResource(_CAD_STYLE_PROPERTY_PROTOCOL):
        @property
        def id(self) -> str: ...

        @property
        def name(self) -> str: ...

        @property
        def materialProperties(self) -> _CadStylePropertyCollection: ...

    class _CadStylePropertyMaterialCollection(_CAD_STYLE_PROPERTY_PROTOCOL):
        @property
        def count(self) -> int: ...

        def item(
            self, index: int, /
        ) -> "_CadStylePropertyResource": ...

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


def _cad_style_property_type(
    prop: "adsk.core.Property", type_names: tuple[str, ...]
) -> str:
    for name in type_names:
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
        "name": prop.name,
        "type": _cad_style_property_type(
            prop,
            (
                "FloatProperty",
                "IntegerProperty",
                "BooleanProperty",
                "StringProperty",
                "ColorProperty",
                "ChoiceProperty",
                "AppearanceTextureProperty",
            ),
        ),
        "pythonClass": type(prop).__name__,
        "objectType": prop.objectType,
        "units": hasattr(type(prop), "units"),
        "texture": False,
        "limits": False,
        "valueShape": None,
        "valueClass": None,
        "valueObjectType": None,
        "valueObjectTypePresent": False,
    }
    if hasattr(prop, "value"):
        value = _cad_cast("_CadStylePropertyValue", prop).value
        value_shape = _cad_style_property_value_shape(value)
        shape["valueShape"] = value_shape
        shape["valueClass"] = type(value).__module__ + "." + type(value).__qualname__
        if value_shape != "color" and hasattr(value, "objectType"):
            shape["valueObjectTypePresent"] = True
            shape["valueObjectType"] = _cad_cast("_CadStylePropertyTyped", value).objectType
    shape["texture"] = hasattr(prop, "hasConnectedTexture")
    shape["limits"] = hasattr(prop, "hasLimits")
    return shape


def _cad_style_property_collection_shape(
    properties: "_CadStylePropertyCollection",
) -> list[dict[str, object]]:
    count = properties.count
    shapes = [
        _cad_style_property_shape(properties.item(index))
        for index in range(count)
    ]
    if properties.count != count:
        raise RuntimeError("Style property collection changed during observation.")
    return shapes


def _cad_style_property_resource_shape(
    document: "adsk.core.Document",
    resource: "_CadStylePropertyResource",
    expected_document_creation_id: str,
) -> dict[str, object]:
    document_creation_id = document.creationId
    if document_creation_id != expected_document_creation_id:
        raise RuntimeError("Style property document changed before observation.")
    resource_id = resource.id
    resource_name = resource.name
    properties = resource.materialProperties
    property_count = properties.count
    property_shapes = _cad_style_property_collection_shape(properties)
    current_properties = resource.materialProperties
    current_property_shapes = _cad_style_property_collection_shape(
        current_properties
    )
    if (
        document.creationId != document_creation_id
        or resource.id != resource_id
        or resource.name != resource_name
        or properties.count != property_count
        or current_properties.count != property_count
        or current_property_shapes != property_shapes
    ):
        raise RuntimeError("Style property resource changed during observation.")
    return {
        "documentCreationId": document_creation_id,
        "resourceId": resource_id,
        "resourceName": resource_name,
        "propertyCount": property_count,
        "properties": property_shapes,
    }


def _cad_style_property_owned_resource(
    document: "adsk.core.Document",
    expected_document_creation_id: str,
    expected_resource_id: str,
    expected_resource_name: str,
    design: "_cad_style_property_fusion.Design | None" = None,
) -> tuple[
    "_CadStylePropertyResource",
    "_CadStylePropertyMaterialCollection",
    "_cad_style_property_fusion.Design",
]:
    if design is None:
        design_cast: "_CAD_STYLE_PROPERTY_CALLABLE[[object], _cad_style_property_fusion.Design | None]" = _cad_cast(
            "_CAD_STYLE_PROPERTY_CALLABLE[[object], _cad_style_property_fusion.Design | None]",
            _cad_style_property_fusion.Design.cast,
        )
        design = design_cast(
            document.products.itemByProductType("DesignProductType")
        )
        if design is None:
            raise RuntimeError("Observed style document has no Design.")
    materials: "_CadStylePropertyMaterialCollection" = _cad_cast(
        "_CadStylePropertyMaterialCollection", getattr(design, "materials")
    )
    material_count = materials.count
    found: "_CadStylePropertyResource | None" = None
    for index in range(material_count):
        candidate = materials.item(index)
        candidate_id = candidate.id
        candidate_name = candidate.name
        if (
            candidate_id == expected_resource_id
            and candidate_name == expected_resource_name
        ):
            if found is not None:
                raise RuntimeError("Observed style material is ambiguous.")
            found = candidate
    if found is None:
        raise RuntimeError("Observed style material is no longer owned.")
    current_materials: "_CadStylePropertyMaterialCollection" = _cad_cast(
        "_CadStylePropertyMaterialCollection", getattr(design, "materials")
    )
    if (
        document.creationId != expected_document_creation_id
        or current_materials != materials
        or current_materials.count != material_count
    ):
        raise RuntimeError("Observed style material ownership changed.")
    return found, materials, design
