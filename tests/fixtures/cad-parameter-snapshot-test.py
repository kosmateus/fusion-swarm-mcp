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
