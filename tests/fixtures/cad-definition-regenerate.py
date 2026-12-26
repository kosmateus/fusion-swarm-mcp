"""In-memory SDK fixture for offline definition.regenerate qualification."""

import contextlib
import hashlib
import io
import json
import re
import sys
import types


class Attribute:
    def __init__(self, value):
        self.value = value


class Attributes:
    def __init__(self):
        self.values = {}
        self.writes = []

    def itemByName(self, group, name):
        return self.values.get((group, name))

    def add(self, group, name, value):
        self.values[group, name] = Attribute(value)
        self.writes.append({"group": group, "name": name, "value": value})
        return True


class Collection:
    def __init__(self, values=()):
        self.values = list(values)

    @property
    def count(self):
        return len(self.values)

    @property
    def markerPosition(self):
        return self.count

    def item(self, index):
        return self.values[index]


class Products:
    def __init__(self, design):
        self.design = design

    def itemByProductType(self, product_type):
        return self.design if product_type == "DesignProductType" else None


class Feature:
    def __init__(self, root):
        self.objectType = "adsk::fusion::ExtrudeFeature"
        self.name = "Owned feature"
        self.entityToken = "owned-feature-token"
        self.parentComponent = root
        self.isSuppressed = False
        self.attributes = Attributes()


class Parameter:
    def __init__(self, feature, expression):
        self.name = "heightParam"
        self.unit = "cm"
        self.createdBy = feature
        self._expression = expression
        self.writes = []

    @property
    def expression(self):
        return self._expression

    @expression.setter
    def expression(self, value):
        self._expression = value
        self.writes.append(value)


class UnitsManager:
    def isValidExpression(self, expression, units):
        if units == "cm/cm":
            return bool(re.fullmatch(r"\s*\d+(?:\.\d+)?\s*", expression))
        return bool(re.fullmatch(r"\s*\d+(?:\.\d+)?\s*mm\s*", expression))

    def evaluateExpression(self, expression, units):
        number = float(re.search(r"\d+(?:\.\d+)?", expression)[0])
        return number / 10 if units == "cm" else number


class Design:
    @staticmethod
    def cast(value):
        return value

    def __init__(self, root):
        self.parentDocument = None
        self.rootComponent = root
        self.designType = 1
        self.timeline = Collection()
        self.allParameters = Collection()
        self.unitsManager = UnitsManager()
        self.computeCalls = 0
        self.computeResult = True

    def computeAll(self):
        self.computeCalls += 1
        return self.computeResult


class Vector:
    def __init__(self, values):
        self.values = values

    def __iter__(self):
        return iter(self.values)


def fixture(scenario):
    root = types.SimpleNamespace(
        objectType="adsk::fusion::Component",
        name="Root",
        attributes=Attributes(),
    )
    design = Design(root)
    sketch_point = types.SimpleNamespace(
        objectType="adsk::core::Point3D",
        x=1.0,
        y=2.0,
        z=3.0,
    )
    curve = types.SimpleNamespace(
        objectType="adsk::fusion::SketchLine",
        isConstruction=False,
        isFixed=False,
        geometry=types.SimpleNamespace(
            objectType="adsk::core::Line3D",
            asNurbsCurve=types.SimpleNamespace(
                getData=lambda: (
                    True,
                    Vector([sketch_point]),
                    2,
                    Vector([0.0, 0.0, 1.0, 1.0]),
                    True,
                    Vector([1.0]),
                    False,
                )
            ),
        ),
    )
    sketch = types.SimpleNamespace(
        objectType="adsk::fusion::Sketch",
        name="Owned baseline sketch",
        entityToken="baseline-sketch-token",
        parentComponent=root,
        isSuppressed=False,
        sketchCurves=Collection([curve]),
        sketchPoints=Collection(),
        geometricConstraints=Collection(),
        sketchDimensions=Collection(),
    )
    feature = Feature(root)
    design.timeline = Collection(
        [
            types.SimpleNamespace(entity=sketch, healthState=0),
            types.SimpleNamespace(entity=feature, healthState=0),
        ]
    )
    parameter = Parameter(feature, "10 mm")
    design.allParameters = Collection([parameter])
    document = types.SimpleNamespace(
        name="Definition regenerate offline fixture",
        creationId="definition-regenerate-offline",
        dataFile=types.SimpleNamespace(id="definition-regenerate-file"),
        isValid=True,
        products=Products(design),
        saveCalls=0,
        activationCalls=0,
    )
    design.parentDocument = document

    sketch_reference = {
        "token": sketch.entityToken,
        "kind": "sketch",
        "name": sketch.name,
        "component": {"kind": "component", "name": "root"},
    }
    reference = {
        "token": feature.entityToken,
        "kind": "feature",
        "name": feature.name,
        "component": {"kind": "component", "name": "root"},
    }
    state = {
        "type": feature.objectType,
        "name": feature.name,
        "suppressed": feature.isSuppressed,
        "parameters": [
            {"name": parameter.name, "expression": parameter.expression, "unit": parameter.unit}
        ],
    }
    record = {
        "formatVersion": 1,
        "id": "recipe-1",
        "revision": 1,
        "fileId": "definition-regenerate-file",
        "sourceHash": "a" * 64,
        "source": {"operations": [{"id": "feature"}]},
        "status": "ready",
        "bindings": [
            {
                "parameter": "height",
                "target": reference,
                "name": parameter.name,
                "unit": parameter.unit,
                "expression": parameter.expression,
            }
        ],
        "snapshot": [
            {
                "ref": sketch_reference,
                "state": {
                    "type": sketch.objectType,
                    "name": sketch.name,
                    "suppressed": sketch.isSuppressed,
                    "parameters": [],
                    "curves": [
                        {
                            "type": curve.objectType,
                            "construction": curve.isConstruction,
                            "fixed": curve.isFixed,
                            "data": [
                                [
                                    {
                                        "type": "Point3D",
                                        "xyz": [1.0, 2.0, 3.0],
                                    }
                                ],
                                2,
                                [0.0, 0.0, 1.0, 1.0],
                                True,
                                [1.0],
                                False,
                            ],
                        }
                    ],
                    "points": [],
                    "constraints": [],
                    "dimensions": [],
                },
            },
            {"ref": reference, "state": state},
        ],
        "owned": [reference],
        "userParameters": [],
        "parameters": {"height": "10 mm"},
    }
    root.attributes.add(
        "fmcad.recipes.v1",
        record["id"],
        json.dumps(record, sort_keys=True, allow_nan=False),
    )
    root.attributes.writes.clear()
    feature.attributes.add("fmcad.recipeOwner.v1", "id", record["id"])
    feature.attributes.writes.clear()

    if scenario == "foreign-history":
        foreign = Feature(root)
        foreign.name = "Foreign feature"
        foreign.entityToken = "foreign-feature-token"
        design.timeline.values.append(
            types.SimpleNamespace(entity=foreign, healthState=0)
        )
    elif scenario == "user-edit":
        parameter._expression = "11 mm"
    elif scenario == "sketch-control-edit":
        sketch_point.x = 9.0
    elif scenario == "ownership-loss":
        feature.attributes.values.clear()
    elif scenario == "compute-fails":
        design.computeResult = False
    elif scenario == "revision-conflict":
        record["revision"] = 2
        root.attributes.values[
            ("fmcad.recipes.v1", record["id"])
        ].value = json.dumps(record, sort_keys=True, allow_nan=False)
    elif scenario == "missing-source":
        record["source"] = None
        root.attributes.values[
            ("fmcad.recipes.v1", record["id"])
        ].value = json.dumps(record, sort_keys=True, allow_nan=False)
    elif scenario == "building":
        record["status"] = "building"
        root.attributes.values[
            ("fmcad.recipes.v1", record["id"])
        ].value = json.dumps(record, sort_keys=True, allow_nan=False)
    elif scenario == "user-parameter":
        design.allParameters.values.append(
            types.SimpleNamespace(
                name="external",
                expression="10 mm",
                unit="cm",
            )
        )
    elif scenario == "invalid-binding":
        record["bindings"][0]["name"] = "missingParameter"
        root.attributes.values[
            ("fmcad.recipes.v1", record["id"])
        ].value = json.dumps(record, sort_keys=True, allow_nan=False)
    elif scenario == "identity-invalid":
        document.isValid = False
    elif scenario == "identity-change":
        def change_identity_during_recompute():
            design.computeCalls += 1
            document.creationId = "changed-during-recompute"
            return True

        design.computeAll = change_identity_during_recompute

    return {
        "document": document,
        "design": design,
        "feature": feature,
        "parameter": parameter,
        "record": record,
        "root": root,
        "sketch": sketch,
        "sketchPoint": sketch_point,
        "scenario": scenario,
    }


def main():
    request = json.loads(sys.stdin.read())
    code = request["code"]
    state = fixture(request.get("scenario", "ready"))
    adsk = types.ModuleType("adsk")
    adsk.__path__ = []
    fusion = types.ModuleType("adsk.fusion")
    fusion.Design = Design
    fusion.DesignTypes = types.SimpleNamespace(ParametricDesignType=1)
    fusion.FeatureHealthStates = types.SimpleNamespace(HealthyFeatureHealthState=0)
    adsk.fusion = fusion
    sys.modules["adsk"] = adsk
    sys.modules["adsk.fusion"] = fusion

    namespace = {"__swarm_document__": state["document"]}
    captured = io.StringIO()
    error = None
    try:
        with contextlib.redirect_stdout(captured):
            exec(compile(code, "<definition-regenerate-caller>", "exec"), namespace)
            second_code = request.get("secondCode")
            if second_code is not None:
                exec(
                    compile(
                        second_code,
                        "<definition-regenerate-caller-second-revision>",
                        "exec",
                    ),
                    namespace,
                )
    except Exception as exception:
        error = {"type": type(exception).__name__, "message": str(exception)}

    stored = state["root"].attributes.itemByName(
        "fmcad.recipes.v1", "recipe-1"
    )
    record = json.loads(stored.value)
    root_writes = [
        json.loads(write["value"])
        for write in state["root"].attributes.writes
        if write["group"] == "fmcad.recipes.v1"
    ]
    outcome = {
        "caller": captured.getvalue(),
        "callerHash": hashlib.sha256(code.encode("utf-8")).hexdigest(),
        "error": error,
        "record": record,
        "rootWriteStatuses": [entry.get("status") for entry in root_writes],
        "parameterExpression": state["parameter"].expression,
        "parameterWrites": state["parameter"].writes,
        "computeCalls": state["design"].computeCalls,
        "timelineCount": state["design"].timeline.count,
        "documentSaveCalls": state["document"].saveCalls,
        "documentActivationCalls": state["document"].activationCalls,
        "cloudSaveCalls": 0,
    }
    state["root"].attributes.values.clear()
    state["feature"].attributes.values.clear()
    state["design"].timeline.values.clear()
    state["design"].allParameters.values.clear()
    state["sketch"].sketchCurves.values.clear()
    outcome["fixtureCleaned"] = (
        not state["root"].attributes.values
        and not state["feature"].attributes.values
        and not state["design"].timeline.values
        and not state["design"].allParameters.values
        and not state["sketch"].sketchCurves.values
    )
    print(json.dumps(outcome, allow_nan=False))


if __name__ == "__main__":
    main()
