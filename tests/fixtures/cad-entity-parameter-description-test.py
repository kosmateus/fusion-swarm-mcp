"""Frozen parameter description oracle and drift tests."""

import enum
import json
import math
import unittest
from pathlib import Path


ROOT = Path(__file__).resolve().parents[2]
QUERY_SOURCE = ROOT / "src/cad/methods/shared/entity-query.py"
DESCRIPTION_SOURCE = ROOT / "src/cad/methods/shared/entity-parameter-description.py"


def cast(_annotation, value):
    return value


MODULE = {
    "_CAD_TYPE_CHECKING": False,
    "_cad_document_cast": cast,
    "enum": enum,
    "json": json,
    "math": math,
}
exec(compile(QUERY_SOURCE.read_text(), str(QUERY_SOURCE), "exec"), MODULE)
exec(compile(DESCRIPTION_SOURCE.read_text(), str(DESCRIPTION_SOURCE), "exec"), MODULE)


def legacy_parameter_snapshot(parameter):
    attribute = parameter.attributes.itemByName("fmcad.parameter", "metadata")
    is_text = parameter.unit.lower() == "text"
    return {
        "name": parameter.name,
        "expression": parameter.expression,
        "unit": parameter.unit,
        "value": parameter.textValue if is_text else parameter.value,
        "valueType": "text" if is_text else "numeric",
        "valueUnits": None if is_text else "Fusion internal units (cm, rad, kg, s)",
        "comment": parameter.comment,
        "metadata": json.loads(attribute.value) if attribute else {},
    }


def legacy_describe_after_ref(parameter, reference):
    result = dict(reference)
    result["objectType"] = parameter.objectType
    for key in ("isValid", "isVisible", "isSolid", "isSuppressed", "errorOrWarningMessage"):
        if hasattr(parameter, key):
            result[key] = getattr(parameter, key)
    if hasattr(parameter, "healthState"):
        result["healthState"] = parameter.healthState
    if hasattr(parameter, "boundingBox"):
        result["boundingBox"] = parameter.boundingBox
    if hasattr(parameter, "geometry"):
        result["geometry"] = parameter.geometry
    for prop, unit in (("area", "cm^2"), ("volume", "cm^3"), ("length", "cm")):
        if hasattr(parameter, prop):
            result[prop] = {"value": float(getattr(parameter, prop)), "units": unit}
    result.update(legacy_parameter_snapshot(parameter))
    return result


class Attribute:
    def __init__(self, value):
        self.value = value


class Attributes:
    def __init__(self, events, metadata):
        self.events = events
        self.metadata = metadata

    def itemByName(self, group, name):
        self.events.append(("attributes.itemByName", group, name))
        return Attribute(json.dumps(self.metadata)) if self.metadata is not None else None


class ObservedString(str):
    def __new__(cls, value, events):
        instance = super().__new__(cls, value)
        instance.events = events
        return instance

    def lower(self):
        self.events.append("unit.lower")
        return super().lower()


class Parameter:
    def __init__(
        self,
        *,
        object_type,
        unit,
        value,
        text_value,
        metadata,
        name="Width",
        expression="25 mm",
        comment="fixture parameter",
        token="parameter-token",
    ):
        self.events = []
        self._object_type = object_type
        self._unit = unit
        self._value = value
        self._text_value = text_value
        self._metadata = metadata
        self._name = name
        self._expression = expression
        self._comment = comment
        self._token = token
        self._valid = True
        self.attributes = Attributes(self.events, metadata)

    @property
    def objectType(self):
        self.events.append("parameter.objectType")
        return self._object_type

    @property
    def entityToken(self):
        self.events.append("parameter.entityToken")
        return self._token

    @property
    def name(self):
        self.events.append("parameter.name")
        return self._name

    @property
    def isValid(self):
        self.events.append("parameter.isValid")
        return self._valid

    @property
    def unit(self):
        self.events.append("parameter.unit")
        if not isinstance(self._unit, str):
            return self._unit
        return ObservedString(self._unit, self.events)

    @property
    def expression(self):
        self.events.append("parameter.expression")
        return self._expression

    @property
    def value(self):
        self.events.append("parameter.value")
        if self._unit.lower() == "text":
            raise AssertionError("text parameter must not read numeric value")
        return self._value

    @property
    def textValue(self):
        self.events.append("parameter.textValue")
        if self._unit.lower() != "text":
            raise AssertionError("numeric parameter must not read textValue")
        return self._text_value

    @property
    def comment(self):
        self.events.append("parameter.comment")
        return self._comment

    def __getattr__(self, name):
        if name in {
            "isVisible",
            "isSolid",
            "isSuppressed",
            "errorOrWarningMessage",
            "healthState",
            "boundingBox",
            "geometry",
            "area",
            "volume",
            "length",
        }:
            self.events.append(("parameter.absent", name))
        raise AttributeError(name)


def reference_for(parameter):
    return {
        "token": parameter._token,
        "kind": "parameter",
        "name": parameter._name,
    }


class EntityParameterDescriptionTests(unittest.TestCase):
    def test_numeric_and_text_descriptions_match_frozen_legacy_oracle(self):
        cases = (
            {
                "object_type": "adsk::fusion::UserParameter",
                "unit": "mm",
                "value": 2.5,
                "text_value": "not read",
                "metadata": {"source": "fixture", "sequence": 2},
            },
            {
                "object_type": "adsk::fusion::UserParameter",
                "unit": "Text",
                "value": None,
                "text_value": "alpha",
                "metadata": {"source": "fixture", "sequence": 3},
            },
            {
                "object_type": "adsk::fusion::ModelParameter",
                "unit": "cm",
                "value": 0.0,
                "text_value": "not read",
                "metadata": None,
            },
            {
                "object_type": "adsk::fusion::UserParameter",
                "unit": "mm",
                "value": 1.5,
                "text_value": "not read",
                "metadata": ["array", 4, False],
            },
        )
        for case in cases:
            with self.subTest(case=case):
                parameter = Parameter(**case)
                reference = reference_for(parameter)
                expected = legacy_describe_after_ref(parameter, reference)
                expected_events = parameter.events[:]
                parameter.events.clear()

                actual = MODULE["_cad_entity_parameter_description"](
                    parameter, reference
                )

                self.assertEqual(actual, expected)
                self.assertEqual(
                    parameter.events,
                    expected_events
                    + [
                        "parameter.entityToken",
                        "parameter.name",
                        "parameter.objectType",
                    ],
                )

    def test_description_rejects_identity_shape_and_value_drift(self):
        cases = (
            (
                Parameter(
                    object_type="adsk::fusion::Parameter",
                    unit="mm",
                    value=1.0,
                    text_value="unused",
                    metadata={},
                ),
                None,
            ),
            (
                Parameter(
                    object_type="adsk::fusion::UserParameter",
                    unit="mm",
                    value="1",
                    text_value="unused",
                    metadata={},
                ),
                None,
            ),
            (
                Parameter(
                    object_type="adsk::fusion::UserParameter",
                    unit="Text",
                    value=None,
                    text_value=3,
                    metadata={},
                ),
                None,
            ),
            (
                Parameter(
                    object_type="adsk::fusion::UserParameter",
                    unit=3,
                    value=1.0,
                    text_value="unused",
                    metadata={},
                ),
                None,
            ),
            (
                Parameter(
                    object_type="adsk::fusion::UserParameter",
                    unit="mm",
                    value=1.0,
                    text_value="unused",
                    metadata={},
                    expression=7,
                ),
                None,
            ),
        )
        for parameter, _expected in cases:
            with self.subTest(parameter=parameter._object_type, unit=parameter._unit):
                with self.assertRaises((AttributeError, TypeError, ValueError)):
                    MODULE["_cad_entity_parameter_description"](
                        parameter, reference_for(parameter)
                    )

        parameter = Parameter(
            object_type="adsk::fusion::UserParameter",
            unit="mm",
            value=1.0,
            text_value="unused",
            metadata={},
        )
        reference = reference_for(parameter)
        reference["token"] = "different-token"
        with self.assertRaises(ValueError):
            MODULE["_cad_entity_parameter_description"](parameter, reference)

        parameter = Parameter(
            object_type="adsk::fusion::UserParameter",
            unit="mm",
            value=1.0,
            text_value="unused",
            metadata={},
        )
        reference = reference_for(parameter)
        reference["name"] = "different-name"
        with self.assertRaises(ValueError):
            MODULE["_cad_entity_parameter_description"](parameter, reference)

        parameter = Parameter(
            object_type="adsk::fusion::UserParameter",
            unit="mm",
            value=1.0,
            text_value="unused",
            metadata={},
        )
        reference = reference_for(parameter)
        reference["component"] = {"kind": "component", "name": "unexpected"}
        with self.assertRaises(ValueError):
            MODULE["_cad_entity_parameter_description"](parameter, reference)

    def test_description_rejects_new_canonical_flags_without_fallback(self):
        parameter = Parameter(
            object_type="adsk::fusion::UserParameter",
            unit="mm",
            value=1.0,
            text_value="unused",
            metadata={},
        )
        parameter._valid = 1
        with self.assertRaises(ValueError):
            MODULE["_cad_entity_parameter_description"](
                parameter, reference_for(parameter)
            )

        parameter = Parameter(
            object_type="adsk::fusion::UserParameter",
            unit="mm",
            value=1.0,
            text_value="unused",
            metadata={},
        )
        parameter.isVisible = True
        with self.assertRaises(ValueError):
            MODULE["_cad_entity_parameter_description"](
                parameter, reference_for(parameter)
            )


if __name__ == "__main__":
    unittest.main()
