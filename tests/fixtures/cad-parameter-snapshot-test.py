"""Offline oracle for the canonical CAD parameter snapshot."""

import enum
import json
import math
import unittest
from pathlib import Path


ROOT = Path(__file__).resolve().parents[2]
SOURCE = ROOT / "src/cad/methods/shared/entity-query.py"


def cast(_type, value):
    return value


MODULE = {
    "_CAD_TYPE_CHECKING": False,
    "_cad_cast": cast,
    "enum": enum,
    "json": json,
    "math": math,
}
exec(compile(SOURCE.read_text(), str(SOURCE), "exec"), MODULE)


class Attribute:
    def __init__(self, value):
        self.value = value


class Attributes:
    def __init__(self, metadata):
        self.metadata = metadata
        self.lookups = []

    def itemByName(self, group, name):
        self.lookups.append((group, name))
        return Attribute(json.dumps(self.metadata)) if self.metadata is not None else None


class Parameter:
    def __init__(
        self,
        *,
        name,
        expression,
        unit,
        value,
        text_value,
        comment,
        metadata,
    ):
        self.name = name
        self.expression = expression
        self.unit = unit
        self.value = value
        self.textValue = text_value
        self.comment = comment
        self.attributes = Attributes(metadata)


class ParameterSnapshotTests(unittest.TestCase):
    def test_numeric_value_and_json_metadata_keep_historical_units(self):
        parameter = Parameter(
            name="Width",
            expression="25 mm",
            unit="mm",
            value=2.5,
            text_value="unused",
            comment="fixture numeric parameter",
            metadata={"fixture": "snapshot", "sequence": 2},
        )

        result = MODULE["_cad_parameter_snapshot"](parameter)

        self.assertEqual(
            result,
            {
                "name": "Width",
                "expression": "25 mm",
                "unit": "mm",
                "value": 2.5,
                "valueType": "numeric",
                "valueUnits": "Fusion internal units (cm, rad, kg, s)",
                "comment": "fixture numeric parameter",
                "metadata": {"fixture": "snapshot", "sequence": 2},
            },
        )
        self.assertEqual(
            parameter.attributes.lookups,
            [("fmcad.parameter", "metadata")],
        )

    def test_numeric_snapshot_does_not_read_text_value(self):
        class NumericParameter(Parameter):
            def __getattribute__(self, name):
                if name == "textValue":
                    raise AssertionError("numeric snapshots must not read textValue")
                return super().__getattribute__(name)

        parameter = NumericParameter(
            name="Width",
            expression="25 mm",
            unit="mm",
            value=2.5,
            text_value="must not be read",
            comment="fixture numeric parameter",
            metadata={"fixture": "snapshot", "sequence": 2},
        )

        result = MODULE["_cad_parameter_numeric_snapshot"](parameter)

        self.assertEqual(
            result,
            {
                "name": "Width",
                "expression": "25 mm",
                "unit": "mm",
                "value": 2.5,
                "valueType": "numeric",
                "valueUnits": "Fusion internal units (cm, rad, kg, s)",
                "comment": "fixture numeric parameter",
                "metadata": {"fixture": "snapshot", "sequence": 2},
            },
        )

    def test_snapshot_preserves_sdk_getter_and_metadata_read_order(self):
        for unit, value_type, value_name, value in (
            ("mm", "numeric", "value", 2.5),
            ("Text", "text", "textValue", "alpha"),
        ):
            with self.subTest(unit=unit):
                events = []

                class Attribute:
                    @property
                    def value(self):
                        events.append("attribute.value")
                        return json.dumps({"fixture": "ordered"})

                class Attributes:
                    def itemByName(self, group, name):
                        events.append("attributes.itemByName")
                        return Attribute()

                class Unit(str):
                    def lower(self):
                        events.append("unit.lower")
                        return super().lower()

                class ObservedParameter:
                    attributes = Attributes()

                    @property
                    def unit(self):
                        events.append("parameter.unit")
                        return Unit(unit)

                    @property
                    def name(self):
                        events.append("parameter.name")
                        return "Observed"

                    @property
                    def expression(self):
                        events.append("parameter.expression")
                        return "observed"

                    @property
                    def value(self):
                        events.append("parameter.value")
                        return 2.5

                    @property
                    def textValue(self):
                        events.append("parameter.textValue")
                        return "alpha"

                    @property
                    def comment(self):
                        events.append("parameter.comment")
                        return "ordered getter fixture"

                result = MODULE["_cad_parameter_snapshot"](ObservedParameter())

                self.assertEqual(result["valueType"], value_type)
                self.assertEqual(result["value"], value)
                self.assertEqual(result["metadata"], {"fixture": "ordered"})
                self.assertEqual(
                    events,
                    [
                        "attributes.itemByName",
                        "parameter.unit",
                        "unit.lower",
                        "parameter.name",
                        "parameter.expression",
                        "parameter.unit",
                        f"parameter.{value_name}",
                        "parameter.comment",
                        "attribute.value",
                    ],
                )

    def test_text_uses_text_value_and_keeps_null_value_units(self):
        parameter = Parameter(
            name="Label",
            expression="'alpha'",
            unit="Text",
            value=None,
            text_value="alpha",
            comment="fixture text parameter",
            metadata={"fixture": "snapshot", "sequence": 3},
        )

        result = MODULE["_cad_parameter_snapshot"](parameter)

        self.assertEqual(result["value"], "alpha")
        self.assertEqual(result["valueType"], "text")
        self.assertIsNone(result["valueUnits"])
        self.assertEqual(
            result["metadata"],
            {"fixture": "snapshot", "sequence": 3},
        )

    def test_missing_metadata_keeps_empty_object_and_zero(self):
        parameter = Parameter(
            name="Angle",
            expression="0 deg",
            unit="deg",
            value=0.0,
            text_value="unused",
            comment="",
            metadata=None,
        )

        snapshot = MODULE["_cad_parameter_snapshot"](parameter)

        self.assertEqual(snapshot["metadata"], {})
        self.assertEqual(snapshot["value"], 0.0)

    def test_legacy_info_delegates_to_canonical_snapshot(self):
        parameter = Parameter(
            name="Width",
            expression="25 mm",
            unit="mm",
            value=2.5,
            text_value="unused",
            comment="fixture numeric parameter",
            metadata={"fixture": "snapshot", "sequence": 2},
        )
        expected = {"canonical": "snapshot"}
        calls = []
        original = MODULE["_cad_parameter_snapshot"]

        def snapshot(value):
            calls.append(value)
            return expected

        MODULE["_cad_parameter_snapshot"] = snapshot
        try:
            result = MODULE["_cad_parameter_info"](None, parameter)
        finally:
            MODULE["_cad_parameter_snapshot"] = original

        self.assertIs(result, expected)
        self.assertEqual(calls, [parameter])


if __name__ == "__main__":
    unittest.main()
