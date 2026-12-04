import contextlib
import io
import json
import sys
import types


request = json.load(sys.stdin)
adsk = types.ModuleType("adsk")
adsk.__path__ = []
core = types.ModuleType("adsk.core")
fusion = types.ModuleType("adsk.fusion")


class Documents:
    def __init__(self, documents):
        self.documents = documents
        self.count = len(documents)

    def item(self, index):
        return self.documents[index]


class UnitsManager:
    def __init__(self):
        self.calls = []
        self.values = {
            "12 mm": 1.2,
            "10 mm": 1.0,
            "4 mm": 0.4,
            "1.6 mm": 0.16,
        }

    def isValidExpression(self, expression, units):
        self.calls.append([expression, units])
        return units == "cm" and expression in self.values

    def evaluateExpression(self, expression, units):
        assert units == "cm"
        return self.values[expression]


class Design:
    def __init__(self, document):
        self.parentDocument = document
        self.rootComponent = object()
        self.unitsManager = UnitsManager()

    @staticmethod
    def cast(value):
        return value


class Document:
    def __init__(self, name, creation_id):
        self.name = name
        self.creationId = creation_id
        self.isValid = True
        self.allDocumentReferences = types.SimpleNamespace(count=0)
        self.design = Design(self)
        self.products = types.SimpleNamespace(
            itemByProductType=lambda _product_type: self.design
        )
        self.activateCalls = 0
        self.saveCalls = 0

    def activate(self):
        self.activateCalls += 1
        raise AssertionError("fastener.schedule must not activate a document")

    def save(self):
        self.saveCalls += 1
        raise AssertionError("fastener.schedule must not save a document")


class Application:
    @staticmethod
    def get():
        return app


core.Application = Application
core.Base = type("Base", (), {})
fusion.Component = type("Component", (), {})
fusion.Occurrence = type("Occurrence", (), {})
fusion.Design = Design
adsk.core = core
adsk.fusion = fusion
sys.modules.update(
    {
        "adsk": adsk,
        "adsk.core": core,
        "adsk.fusion": fusion,
    }
)

peer = Document("Peer document", "peer-creation")
target = Document("Fastener schedule fixture", "fastener-schedule-creation")
app = types.SimpleNamespace(documents=Documents([peer, target]))
namespace = {"__name__": "__main__", "__swarm_document__": target}
stdout = io.StringIO()
with contextlib.redirect_stdout(stdout):
    exec(compile(request["code"], "<fastener-schedule-payload>", "exec"), namespace)

print(
    json.dumps(
        {
            "result": json.loads(stdout.getvalue()),
            "unitCalls": target.design.unitsManager.calls,
            "activationCalls": target.activateCalls,
            "saveCalls": target.saveCalls,
        }
    )
)
