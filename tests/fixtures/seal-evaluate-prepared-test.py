import json
import sys
import types

request = json.load(sys.stdin)

class UnitsManager:
    values = {
        ("10 mm", "cm"): 1.0,
        ("2 mm", "cm"): 0.2,
        ("1.6 mm", "cm"): 0.16,
        ("1.7 mm", "cm"): 0.17,
        ("2.4 mm", "cm"): 0.24,
        ("2.2 mm", "cm"): 0.22,
        ("1.5 mm", "cm"): 0.15,
        ("0.1 mm", "cm"): 0.01,
        ("0.2 mm", "cm"): 0.02,
        ("0.05 mm", "cm"): 0.005,
        ("0 mm", "cm"): 0.0,
        ("-0.05 mm", "cm"): -0.005,
    }

    def isValidExpression(self, expression, units):
        return (expression, units) in self.values

    def evaluateExpression(self, expression, units):
        return self.values[(expression, units)]


class Product:
    pass


class Products:
    def itemByProductType(self, _product_type):
        return Product()


class Document:
    def __init__(self, design, identity):
        self.name = identity["name"]
        self.creationId = identity["creationId"]
        self.isValid = True
        self.products = Products()
        self.design = design


class Documents:
    def __init__(self, document):
        self.document = document
        self.count = 1

    def item(self, index):
        if index != 0:
            raise IndexError(index)
        return self.document


class Application:
    instance = None

    @classmethod
    def get(cls):
        return cls.instance


core = types.ModuleType("adsk.core")
core.Application = Application
fusion = types.ModuleType("adsk.fusion")


class Design:
    @staticmethod
    def cast(_product):
        return design


fusion.Design = Design
adsk = types.ModuleType("adsk")
adsk.core = core
adsk.fusion = fusion
sys.modules["adsk"] = adsk
sys.modules["adsk.core"] = core
sys.modules["adsk.fusion"] = fusion

design = types.SimpleNamespace(
    rootComponent=object(),
    unitsManager=UnitsManager(),
)
document = Document(design, request["document"])
design.parentDocument = document
Application.instance = types.SimpleNamespace(documents=Documents(document))

exec(compile(request["code"], "<prepared-seal-evaluate-native>", "exec"), {})
