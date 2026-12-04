import contextlib
import io
import json
import sys
import types


payload = json.load(sys.stdin)
fixture = payload["fixture"]
drift = payload.get("drift", {})
input_data = payload.get("input", fixture["input"])
aliases = payload.get("aliases", {})


class Collection:
    def __init__(self, values):
        self.values = values
        self.count = len(values)

    def item(self, index):
        return self.values[index]


class Point:
    def __init__(self, x, y, z):
        self.x, self.y, self.z = x, y, z


class Evaluator:
    def __init__(self, spec):
        self.spec = spec
        self.stroke_calls = 0
        self.curvature_calls = 0
        self.derivative_calls = 0

    def getParameterExtents(self):
        return self.spec.get("extentsOk", True), self.spec["start"], self.spec["end"]

    def getStrokes(self, start, end, tolerance):
        self.stroke_calls += 1
        assert (start, end) == (self.spec["start"], self.spec["end"])
        self.tolerance = tolerance
        return self.spec.get("strokesOk", True), [
            Point(*row) for row in self.spec["strokes"]
        ]

    def getCurvature(self, parameter):
        self.curvature_calls += 1
        return (
            self.spec.get("curvatureOk", True),
            Point(1.0, 0.0, 0.0),
            self.spec["curvature"],
        )

    def getFirstDerivative(self, parameter):
        self.derivative_calls += 1
        return self.spec.get("derivativeOk", True), Point(*self.spec["tangent"])


component = types.SimpleNamespace(
    entityToken="root-token",
    name="root",
    objectType="adsk::fusion::Component",
)
component_attributes = types.SimpleNamespace(
    itemByName=lambda group, name: (
        types.SimpleNamespace(value=aliases[name])
        if group == "fmcad.aliases" and name in aliases
        else None
    )
)
component.attributes = component_attributes


class Sketch:
    def __init__(self):
        sketch_reference = input_data["sketch"]
        self.entityToken = drift.get(
            "sketchToken",
            sketch_reference.get("token")
            if isinstance(sketch_reference, dict)
            else None,
        ) or fixture["expected"]["frame"]["sketch"]["token"]
        self.name = drift.get("sketchName", "Profile")
        self.objectType = drift.get("sketchObjectType", "adsk::fusion::Sketch")
        self.parentComponent = component
        self.assemblyContext = None
        self.sketchPoints = Collection([])


sketch = Sketch()
evaluator = Evaluator(fixture["evaluator"])
curve_reference = input_data["entities"][0]
curve = types.SimpleNamespace(
    entityToken=drift.get(
        "curveToken",
        curve_reference.get("token")
        if isinstance(curve_reference, dict)
        else None,
    ),
    name=drift.get("curveName", "Line"),
    objectType=drift.get("curveObjectType", "adsk::fusion::SketchLine"),
    parentSketch=sketch,
    assemblyContext=None,
    geometry=types.SimpleNamespace(evaluator=evaluator),
)
component.sketches = Collection([sketch])
component.bRepBodies = Collection([])
component.features = Collection([])
component.constructionPlanes = Collection([])
component.constructionAxes = Collection([])
component.constructionPoints = Collection([])
component.allOccurrences = Collection([])


class UnitsManager:
    def isValidExpression(self, expression, units):
        return expression == "0.001 mm" and units == "cm"

    def evaluateExpression(self, expression, units):
        assert expression == "0.001 mm" and units == "cm"
        return 0.0001


class Design:
    def __init__(self):
        self.rootComponent = component
        self.unitsManager = UnitsManager()
        self.entities = {sketch.entityToken: sketch, curve.entityToken: curve}
        self.allComponents = Collection([component])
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
        self.name = fixture["expected"]["documentIdentity"]["name"]
        self._creation_id = fixture["expected"]["documentIdentity"]["creationId"]
        self.identity_reads = 0
        self.isValid = True
        self.allDocumentReferences = Collection([])
        self.products = types.SimpleNamespace(
            itemByProductType=lambda product_type: design
        )

    @property
    def creationId(self):
        self.identity_reads += 1
        return self._creation_id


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

namespace = {}
output = io.StringIO()
with contextlib.redirect_stdout(output):
    exec(compile(payload["source"], "<curve-inspect-caller>", "exec"), namespace)
result = json.loads(output.getvalue())
assert result == fixture["expected"], json.dumps(result, sort_keys=True)
assert evaluator.stroke_calls == 1
assert evaluator.curvature_calls == 65
assert evaluator.derivative_calls == 65
assert evaluator.tolerance == fixture["expected"]["inspection"]["strokeTolerance"]
assert document.identity_reads >= 4, document.identity_reads

print(
    json.dumps(
        {
            "status": "pass",
            "strokeCalls": evaluator.stroke_calls,
            "curvatureCalls": evaluator.curvature_calls,
            "derivativeCalls": evaluator.derivative_calls,
            "identityReads": document.identity_reads,
            "result": result,
        }
    )
)
