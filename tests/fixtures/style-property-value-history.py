# Unchanged _style_prop_type and _style_prop_value from fmcad
# d4d5b6d127a89b9b05b325f235b4a56e478176ab:
# runtime/python/fmcad/adapters/fusion/appearance.py, lines 234-267.
def _style_prop_type(prop: "adsk.core.Property") -> "_StylePropertyType":
    for name in ('FloatProperty', 'IntegerProperty', 'BooleanProperty', 'StringProperty',
                 'ColorProperty', 'ChoiceProperty', 'AppearanceTextureProperty'):
        cls_value = _cad_cast("object | None", getattr(adsk.core, name, None))
        if cls_value is not None:
            caster = _cad_cast("_StylePropertyCaster", cls_value)
            if caster.cast(prop) is not None:
                return _cad_cast("_StylePropertyType", name)
    return 'Property'


def _style_prop_value(value: object) -> "JsonValue":
    if value is None:
        return None
    if hasattr(value, 'red') and hasattr(value, 'green') and hasattr(value, 'blue'):
        color = _cad_cast("_StyleColorValue", value)
        opacity = _cad_cast(int, getattr(value, 'opacity', 255))
        return {'color': [int(color.red), int(color.green), int(color.blue), int(opacity)]}
    if hasattr(value, 'objectType'):
        typed_value = _cad_cast("_StyleTypedValue", value)
        kind = typed_value.objectType.split('::')[-1]
        if kind in ('Point3D', 'Vector3D'):
            return {'type': kind, 'xyz': _cad_xyz(
                _cad_cast("adsk.core.Point3D | adsk.core.Vector3D", value))}
    if isinstance(value, bool):
        return value
    if isinstance(value, (int, float)) and _style_math.isfinite(value):
        return value
    if isinstance(value, str):
        return value
    if hasattr(value, 'name') and hasattr(value, 'value'):
        named_value = _cad_cast("_StyleNamedValue", value)
        return {'name': named_value.name, 'value': named_value.value}
    return str(value)
