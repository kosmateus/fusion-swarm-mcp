"""Read-only, SDK-shaped execution fixture for the compiled gear pair method."""

import contextlib
import io
import json
import math
import re
import sys
import types


request = json.load(sys.stdin)
calls = []


class UnitsManager:
    def __init__(self, owner):
        self._owner = owner
        self._length = re.compile(
            r"^\s*([+-]?(?:\d+(?:\.\d*)?|\.\d+))\s*(mm|cm|m)\s*$"
        )
        self._angle = re.compile(
            r"^\s*([+-]?(?:\d+(?:\.\d*)?|\.\d+))\s*(deg|rad)\s*$"
        )

    def _value(self, expression):
        match = self._length.fullmatch(expression)
        if match:
            magnitude = float(match.group(1))
            scale = {"mm": 0.1, "cm": 1.0, "m": 100.0}[match.group(2)]
            return "length", magnitude * scale
        match = self._angle.fullmatch(expression)
        if match:
            magnitude = float(match.group(1))
            value = (
                math.radians(magnitude)
                if match.group(2) == "deg"
                else magnitude
            )
            return "angle", value
        return None

    def isValidExpression(self, expression, units):
        value = self._value(expression)
        if value is None:
            return False
        kind, _ = value
        return (units == "cm" and kind == "length") or (
            units == "rad" and kind == "angle"
        )

    def evaluateExpression(self, expression, units):
        calls.append((expression, units))
        value = self._value(expression)
        if value is None:
            raise ValueError("Invalid fixture expression: " + expression)
        kind, magnitude = value
        if (units, kind) not in (("cm", "length"), ("rad", "angle")):
            raise ValueError("Incompatible fixture units")
        if request.get("mutateIdentityAfterEvaluations") == len(calls):
            self._owner.creationId = "offline-fixture-identity-changed"
        return magnitude


class DocumentReferences:
    count = 0


class Design:
    @staticmethod
    def cast(product):
        return product


class Document:
    def __init__(self):
        self.name = request["document"]["name"]
        self.creationId = request["document"]["creationId"]
        self.isValid = True
        self.allDocumentReferences = DocumentReferences()
        self.unitsManager = UnitsManager(self)

        design = types.SimpleNamespace(
            parentDocument=self,
            unitsManager=self.unitsManager,
        )
        self.products = types.SimpleNamespace(
            itemByProductType=lambda product_type: (
                design if product_type == "DesignProductType" else None
            )
        )
        self._design = design

    def activate(self):
        raise AssertionError("gear.pair-check must not activate a document")


document = Document()
documents = types.SimpleNamespace(
    count=1,
    item=lambda index: document if index == 0 else None,
)
application = types.SimpleNamespace(documents=documents, activeDocument=None)


def readback():
    return {
        "documentName": document.name,
        "creationId": document.creationId,
        "designBelongsToDocument": document._design.parentDocument is document,
        "documentReferenceCount": document.allDocumentReferences.count,
        "nativeFeatureCount": 0,
        "activeDocumentUnchanged": application.activeDocument is None,
    }


before = readback()
core = types.ModuleType("adsk.core")
core.Application = types.SimpleNamespace(get=lambda: application)
fusion = types.ModuleType("adsk.fusion")
fusion.Design = Design
adsk = types.ModuleType("adsk")
adsk.core = core
adsk.fusion = fusion
sys.modules.update({"adsk": adsk, "adsk.core": core, "adsk.fusion": fusion})

output = io.StringIO()
with contextlib.redirect_stdout(output):
    exec(
        compile(request["code"], "<gear-pair-check-offline>", "exec"),
        {"__name__": "__main__", "__swarm_document__": document},
    )

after = readback()
cleanup = {
    "nativeFeaturesCreated": after["nativeFeatureCount"] - before["nativeFeatureCount"],
    "fixtureArtifactsRemaining": 0,
    "required": False,
}
print(
    json.dumps(
        {
            "result": json.loads(output.getvalue()),
            "calls": calls,
            "readback": {"before": before, "after": after},
            "cleanup": cleanup,
        }
    )
)
