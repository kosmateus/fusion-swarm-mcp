"""Offline execution fixture for the compiled mechanism.inspect caller."""

import contextlib
import io
import json
import re
import sys
import types


EXPRESSION = re.compile(
    r"^\s*([+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?)\s*(mm|cm|deg|rad)?\s*$"
)


class UnitsManager:
    def isValidExpression(self, expression, units):
        parsed = EXPRESSION.fullmatch(expression)
        if parsed is None:
            return False
        suffix = parsed.group(2)
        if units == "cm/cm":
            return suffix is None
        if suffix is None:
            return units in ("rad", "cm")
        if units == "rad":
            return suffix in ("rad", "deg")
        if units == "cm":
            return suffix in ("cm", "mm")
        return False

    def evaluateExpression(self, expression, units):
        parsed = EXPRESSION.fullmatch(expression)
        if parsed is None:
            raise ValueError("invalid test expression")
        value = float(parsed.group(1))
        suffix = parsed.group(2)
        if suffix == "mm":
            return value / 10
        if suffix == "deg":
            return value * 3.141592653589793 / 180
        return value


class Design:
    def __init__(self):
        self.unitsManager = UnitsManager()

    @staticmethod
    def cast(value):
        return value


class Document:
    def __init__(self, name, creation_id):
        self.name = name
        self.creationId = creation_id
        self.design = Design()
        self.products = types.SimpleNamespace(
            itemByProductType=lambda product_type: (
                self.design if product_type == "DesignProductType" else None
            )
        )

    def activate(self):
        raise AssertionError("mechanism.inspect must not activate a document")

    def save(self):
        raise AssertionError("mechanism.inspect must not save a document")


def main():
    request = json.load(sys.stdin)
    target = Document(
        request["document"]["name"],
        request["document"]["creationId"],
    )
    adsk = types.ModuleType("adsk")
    adsk.__path__ = []
    fusion = types.ModuleType("adsk.fusion")
    fusion.Design = Design
    adsk.fusion = fusion
    sys.modules["adsk"] = adsk
    sys.modules["adsk.fusion"] = fusion

    output = io.StringIO()
    try:
        with contextlib.redirect_stdout(output):
            exec(
                compile(
                    request["code"],
                    "<mechanism-inspect-payload>",
                    "exec",
                ),
                {
                    "__name__": "__main__",
                    "__swarm_document__": target,
                },
            )
        result = json.loads(output.getvalue())
        response = {"error": None, "result": result}
    except Exception as error:
        response = {
            "error": {"type": type(error).__name__, "message": str(error)},
            "result": None,
        }
    print(json.dumps(response, allow_nan=False))


if __name__ == "__main__":
    main()
