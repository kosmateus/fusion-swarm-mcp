"""Offline Fusion fixture for the prepared param.apply payload."""

import contextlib
import io
import json
import math
import re
import sys
import types


fail_metadata_names = set()


class Items:
    def __init__(self, values=()):
        self.values = list(values)

    @property
    def count(self):
        return len(self.values)

    def item(self, index):
        return self.values[index]

    def itemByName(self, name):
        return next((item for item in self.values if item.name == name), None)

    def append(self, value):
        self.values.append(value)


class Attribute:
    def __init__(self, value):
        self.value = value


class Attributes:
    def __init__(self, parameter):
        self.parameter = parameter
        self.values = {}

    def itemByName(self, group, name):
        return self.values.get((group, name))

    def add(self, group, name, value):
        if self.parameter.name in fail_metadata_names:
            return False
        attribute = self.values.setdefault((group, name), Attribute(value))
        attribute.value = value
        return attribute


class UnitsManager:
    _categories = {
        "mm": "length",
        "cm": "length",
        "m": "length",
        "in": "length",
        "deg": "angle",
        "rad": "angle",
        "mm^2": "area",
        "cm^2": "area",
        "mm^3": "volume",
        "cm^3": "volume",
        "kg": "mass",
        "s": "time",
    }

    def __init__(self):
        self.design = None
        self._resolving = set()

    def _expression_category(self, expression):
        units = re.findall(
            r"(?<![A-Za-z_])(?:mm|cm|m|in|deg|rad|mm\^2|cm\^2|mm\^3|cm\^3|kg|s)(?![A-Za-z_])",
            expression,
        )
        if not units:
            return "unitless"
        categories = {self._categories[unit] for unit in units}
        return next(iter(categories)) if len(categories) == 1 else "incompatible"

    def isValidExpression(self, expression, units):
        expected = (
            "unitless"
            if units == "cm/cm"
            else self._categories.get(units, "unknown")
        )
        return self._expression_category(expression) == expected

    def evaluateExpression(self, expression, units):
        factors = {
            "mm": 0.1 if units == "cm" else 1.0,
            "cm": 1.0 if units == "cm" else 10.0,
            "m": 100.0 if units == "cm" else 1000.0,
            "in": 2.54 if units == "cm" else 25.4,
            "deg": math.pi / 180.0 if units == "rad" else 1.0,
            "rad": 1.0,
            "mm^2": 0.01 if units == "cm^2" else 1.0,
            "cm^2": 1.0 if units == "cm^2" else 100.0,
            "mm^3": 0.001 if units == "cm^3" else 1.0,
            "cm^3": 1.0 if units == "cm^3" else 1000.0,
            "kg": 1.0,
            "s": 1.0,
        }

        def replace(match):
            number, unit = match.groups()
            return "(%s * %r)" % (number, factors[unit])

        if self.design is not None:
            for parameter in self.design.allParameters.values:
                pattern = r"\b" + re.escape(parameter.name) + r"\b"
                if re.search(pattern, expression):
                    if parameter.name in self._resolving:
                        raise ValueError("Cyclic parameter reference")
                    self._resolving.add(parameter.name)
                    parameter_expression = self.standardizeExpression(
                        parameter.expression, parameter.unit
                    ) if parameter.unit else parameter.expression
                    parameter_value = self.evaluateExpression(
                        parameter_expression, units
                    )
                    self._resolving.remove(parameter.name)
                    expression = re.sub(
                        pattern, "(%r)" % parameter_value, expression
                    )
        normalized = re.sub(
            r"(?<![A-Za-z_0-9.])((?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?)\s*(mm\^2|cm\^2|mm\^3|cm\^3|mm|cm|m|in|deg|rad|kg|s)\b",
            replace,
            expression,
        )
        return eval(
            normalized,
            {"__builtins__": {}},
            {"pi": math.pi, "e": math.e},
        )

    def standardizeExpression(self, expression, units):
        if self._expression_category(expression) != "unitless":
            return expression
        return expression + " " + units


class Parameter:
    def __init__(self, name, expression, unit, comment):
        self.name = name
        self.entityToken = "parameter-token-" + name
        self.unit = unit
        self.comment = comment
        self.design = None
        self.attributes = Attributes(self)
        self._expression = expression

    @property
    def expression(self):
        return self._expression

    @expression.setter
    def expression(self, value):
        self._expression = value
        if self.design is not None:
            self.design.writes.append(self.name)

    @property
    def value(self):
        units = self.unit.lower()
        target_unit = (
            units
            if units in ("mm", "cm", "m", "in", "deg", "rad", "kg", "s")
            else "cm/cm"
        )
        references_parameter = any(
            re.search(r"\b" + re.escape(parameter.name) + r"\b", self.expression)
            for parameter in self.design.allParameters.values
        )
        expression = (
            self.design.unitsManager.standardizeExpression(self.expression, self.unit)
            if self.unit and not references_parameter
            else self.expression
        )
        value = self.design.unitsManager.evaluateExpression(expression, target_unit)
        return value * {"mm": 0.1, "m": 100.0, "in": 2.54}.get(units, 1.0)

    @property
    def textValue(self):
        return self.expression


class UserParameters(Items):
    def __init__(self, design):
        super().__init__()
        self.design = design

    def add_existing(self, parameter):
        parameter.design = self.design
        self.append(parameter)
        self.design.allParameters.append(parameter)

    def add(self, name, value_input, unit, comment):
        parameter = Parameter(name, value_input.expression, unit, comment)
        self.add_existing(parameter)
        self.design.writes.append(name)
        return parameter


class Design:
    def __init__(self):
        self.unitsManager = UnitsManager()
        self.allParameters = Items()
        self.userParameters = UserParameters(self)
        self.writes = []
        self.unitsManager.design = self


class Document:
    def __init__(self, name, creation_id, design):
        self.name = name
        self.creationId = creation_id
        self.isValid = True
        self.products = types.SimpleNamespace(
            itemByProductType=lambda value: design if value == "DesignProductType" else None
        )
        self.activateCalls = 0

    def activate(self):
        self.activateCalls += 1
        raise AssertionError("param.apply must not activate a document")


design = Design()
target = Document(
    "Parameter apply fixture", "parameter-apply-creation", design
)
peer = Document("Peer document", "peer-creation", Design())
app = types.SimpleNamespace(activeDocument=target, documents=Items([target, peer]))
user_parameters = design.userParameters
all_parameters = design.allParameters

adsk = types.ModuleType("adsk")
adsk.__path__ = []
adsk.core = types.ModuleType("adsk.core")
adsk.fusion = types.ModuleType("adsk.fusion")
adsk.core.Application = types.SimpleNamespace(get=lambda: app)
adsk.core.ValueInput = types.SimpleNamespace(
    createByString=lambda expression: types.SimpleNamespace(expression=expression)
)
adsk.fusion.Design = types.SimpleNamespace(cast=lambda value: value)
sys.modules.update(
    {"adsk": adsk, "adsk.core": adsk.core, "adsk.fusion": adsk.fusion}
)

request = json.load(sys.stdin)
exec(compile(request.get("setup", ""), "<param-apply-setup>", "exec"), globals())
captured = io.StringIO()
try:
    with contextlib.redirect_stdout(captured):
        exec(compile(request["code"], "<param-apply>", "exec"), globals())
    outcome = {"result": json.loads(captured.getvalue())}
except Exception as error:
    outcome = {"errorType": type(error).__name__, "error": str(error)}
outcome["writes"] = design.writes
outcome["parameterNames"] = [parameter.name for parameter in design.userParameters.values]
outcome["activeIsTarget"] = app.activeDocument is target
outcome["activateCalls"] = target.activateCalls
print(json.dumps(outcome, allow_nan=False))
