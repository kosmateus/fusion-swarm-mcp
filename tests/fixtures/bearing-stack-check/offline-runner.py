"""Offline Fusion boundary, independent readback, and owned-fixture cleanup."""

import contextlib
import io
import json
import math
import os
import re
import runpy
import sys
import types


class UnitsManager:
    _LENGTH = re.compile(
        r"\s*([+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?)\s*(mm|cm|m|in|ft)\s*"
    )
    _TO_CM = {"mm": 0.1, "cm": 1.0, "m": 100.0, "in": 2.54, "ft": 30.48}

    def isValidExpression(self, expression, units):
        if not isinstance(expression, str):
            return False
        if units == "cm/cm":
            return self._LENGTH.fullmatch(expression) is None
        return units in ("cm", "mm") and self._LENGTH.fullmatch(expression) is not None

    def evaluateExpression(self, expression, units):
        match = self._LENGTH.fullmatch(expression)
        if match is None or units not in ("cm", "mm"):
            raise ValueError("Invalid fixture expression")
        value = float(match.group(1)) * self._TO_CM[match.group(2)]
        if units == "mm":
            value *= 10.0
        if not math.isfinite(value):
            raise ValueError("Non-finite fixture expression")
        return value


class Items:
    def __init__(self, values):
        self.values = values
        self.count = len(values)

    def item(self, index):
        return self.values[index]


class Design:
    def __init__(self, document):
        self.parentDocument = document
        self.unitsManager = UnitsManager()

    @staticmethod
    def cast(value):
        return value if isinstance(value, Design) else None


class Products:
    def __init__(self, design):
        self.design = design

    def itemByProductType(self, product_type):
        return self.design if product_type == "DesignProductType" else None


class Document:
    def __init__(self, name, creation_id):
        self.name = name
        self.creationId = creation_id
        self.isValid = True
        self.allDocumentReferences = types.SimpleNamespace(count=0)
        self.design = Design(self)
        self.products = Products(self.design)
        self.activateCalls = 0
        self.saveCalls = 0
        self.closeCalls = 0

    def activate(self):
        self.activateCalls += 1
        raise AssertionError("bearing.stack-check must not activate a document")

    def save(self, *args):
        self.saveCalls += 1
        raise AssertionError("bearing.stack-check must not save a document")

    def close(self, save_changes):
        if save_changes:
            raise AssertionError("fixture cleanup must discard changes")
        self.closeCalls += 1
        self.isValid = False


class Application:
    current = None

    @staticmethod
    def get():
        return Application.current


def _readback(app, expected_document, data, result):
    matches = [
        app.documents.item(index)
        for index in range(app.documents.count)
        if app.documents.item(index).name == expected_document["name"]
        and app.documents.item(index).creationId == expected_document["creationId"]
    ]
    if len(matches) != 1:
        raise AssertionError("independent readback requires one exact target")
    document = matches[0]
    design = Design.cast(document.products.itemByProductType("DesignProductType"))
    if design is None or design.parentDocument is not document:
        raise AssertionError("readback design is not owned by the pinned document")
    manager = design.unitsManager
    expressions = {
        "journal": data["journal"],
        "seat": data["seat"],
    }
    rings = data["rings"]
    if "bore" in rings["inner"]:
        expressions["innerBore"] = rings["inner"]["bore"]
    if "od" in rings["outer"]:
        expressions["outerOd"] = rings["outer"]["od"]
    if "shaftClearance" in data:
        expressions["shaftClearance"] = data["shaftClearance"]
    if "housingClearance" in data:
        expressions["housingClearance"] = data["housingClearance"]
    if "radialInternalClearance" in data:
        expressions["radialInternalClearance"] = data["radialInternalClearance"]
    values = {
        name: manager.evaluateExpression(expression, "mm")
        for name, expression in expressions.items()
    }
    if result["documentIdentity"] != {
        "name": document.name,
        "creationId": document.creationId,
    }:
        raise AssertionError("operation result escaped the exact target identity")
    return {
        "documentIdentity": {"name": document.name, "creationId": document.creationId},
        "dimensionsMm": values,
        "designBelongsToTarget": design.parentDocument is document,
    }


def _cleanup_owned_fixture(app, expected_document):
    matches = [
        app.documents.item(index)
        for index in range(app.documents.count)
        if app.documents.item(index).name == expected_document["name"]
        and app.documents.item(index).creationId == expected_document["creationId"]
    ]
    if len(matches) != 1:
        raise AssertionError("cleanup refuses an ambiguous or missing owned fixture")
    matches[0].close(False)
    return matches[0].closeCalls


def run(request):
    adsk = types.ModuleType("adsk")
    adsk.__path__ = []
    adsk.core = types.ModuleType("adsk.core")
    adsk.fusion = types.ModuleType("adsk.fusion")
    adsk.core.Application = Application
    adsk.fusion.Design = Design
    sys.modules.update({"adsk": adsk, "adsk.core": adsk.core, "adsk.fusion": adsk.fusion})

    target = Document(
        request["document"]["name"], request["document"]["creationId"]
    )
    peer = Document("Unrelated open document", "unrelated-creation")
    app = types.SimpleNamespace(
        documents=Items([peer, target]),
        activeDocument=peer,
    )
    Application.current = app

    namespace = {"__name__": "__main__"}
    stdout = io.StringIO()
    with contextlib.redirect_stdout(stdout):
        exec(compile(request["code"], "<bearing-stack-check-native>", "exec"), namespace)
    actual = json.loads(stdout.getvalue())

    oracle = runpy.run_path(
        os.path.join(os.path.dirname(__file__), "legacy-oracle.py")
    )
    legacy_document = types.SimpleNamespace(
        name=target.name, creationId=target.creationId
    )
    expected = oracle["bearing_stack_check"](request["data"], legacy_document)
    readback = _readback(app, request["document"], request["data"], actual)
    lifecycle = {
        "activeDocumentUnchanged": app.activeDocument is peer,
        "targetActivationCalls": target.activateCalls,
        "targetSaveCalls": target.saveCalls,
        "peerActivationCalls": peer.activateCalls,
        "peerSaveCalls": peer.saveCalls,
        "peerCloseCalls": peer.closeCalls,
    }
    cleanup_calls = _cleanup_owned_fixture(app, request["document"])
    return {
        "actual": actual,
        "legacyOracle": expected,
        "readback": readback,
        "lifecycle": lifecycle,
        "cleanupCalls": cleanup_calls,
        "targetValidAfterCleanup": target.isValid,
        "peerValidAfterCleanup": peer.isValid,
    }


print(json.dumps(run(json.load(sys.stdin)), allow_nan=False))
