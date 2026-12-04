import contextlib
import io
import json
import sys
import types


payload = json.load(sys.stdin)
aliases = payload.get("aliases", {})
document_pin = payload["document"]


class Collection:
    def __init__(self, values):
        self.values = values
        self.count = len(values)

    def item(self, index):
        return self.values[index]


class Attributes:
    def itemByName(self, group, name):
        assert group == "fmcad.aliases"
        value = aliases.get(name)
        return None if value is None else types.SimpleNamespace(value=value)


class UnitsManager:
    def isValidExpression(self, expression, units):
        return expression == "0.001 mm" and units == "cm"

    def evaluateExpression(self, expression, units):
        assert expression == "0.001 mm" and units == "cm"
        return 0.0001


component = types.SimpleNamespace(
    entityToken="root-token",
    name="root",
    objectType="adsk::fusion::Component",
    attributes=Attributes(),
)
sketch = types.SimpleNamespace(
    entityToken="sketch-token",
    name="Profile",
    objectType="adsk::fusion::Sketch",
    parentComponent=component,
    assemblyContext=None,
)
curve = types.SimpleNamespace(
    entityToken="curve-token",
    name="Line",
    objectType="adsk::fusion::SketchLine",
    parentSketch=sketch,
    assemblyContext=None,
)
component.sketches = Collection([sketch])


class Design:
    def __init__(self):
        self.rootComponent = component
        self.unitsManager = UnitsManager()
        self.entities = {
            sketch.entityToken: sketch,
            curve.entityToken: curve,
        }
        self.parentDocument = None

    @staticmethod
    def cast(value):
        return value

    def findEntityByToken(self, token):
        entity = self.entities.get(token)
        return [] if entity is None else [entity]


design = Design()


class Document:
    def __init__(self):
        self.name = document_pin["name"]
        self.creationId = document_pin["creationId"]
        self.isValid = True
        self.allDocumentReferences = Collection([])
        self.products = types.SimpleNamespace(
            itemByProductType=lambda product_type: design
        )


document = Document()
design.parentDocument = document
application = types.SimpleNamespace(documents=Collection([document]))

adsk = types.ModuleType("adsk")
adsk.__path__ = []
core = types.ModuleType("adsk.core")
fusion = types.ModuleType("adsk.fusion")
core.Application = types.SimpleNamespace(get=lambda: application)
core.Base = type("Base", (), {})
fusion.Design = Design
adsk.core, adsk.fusion = core, fusion
sys.modules.update({"adsk": adsk, "adsk.core": core, "adsk.fusion": fusion})

output = io.StringIO()
with contextlib.redirect_stdout(output):
    exec(
        compile(
            "from __future__ import annotations\n" + payload["code"],
            "<curve-inspect-kind-observation>",
            "exec",
        ),
        {"__swarm_document__": document},
    )
json.loads(output.getvalue())
print(output.getvalue(), end="")
