import contextlib
import io
import json
import re
import sys
import types


payload = json.load(sys.stdin)
trace = []
dimension_expressions = []
created_sketch_count = 0
selected = {"plane": None, "height": None, "operation": None, "direction": None}
existing_names = set(payload.get("existingNames", []))
parameters = {"wall": 0.4}


class Collection:
    def __init__(self, values=()):
        self.values = list(values)

    @property
    def count(self):
        return len(self.values)

    def item(self, index):
        return self.values[index]


class Point3D:
    def __init__(self, x, y, z):
        self.x, self.y, self.z = x, y, z

    @staticmethod
    def create(x=0.0, y=0.0, z=0.0):
        return Point3D(x, y, z)


class ValueInput:
    def __init__(self, expression):
        self.expression = expression

    @staticmethod
    def createByString(expression):
        return ValueInput(expression)


class Plane:
    def __init__(self, name, token, component=None, assembly_context=None):
        self.name = name
        self.entityToken = token
        self.component = component
        self.assemblyContext = assembly_context
        self.objectType = "adsk::fusion::ConstructionPlane"


class Face:
    def __init__(self, token, component):
        self.name = "Face"
        self.entityToken = token
        self.parentComponent = component
        self.assemblyContext = None
        self.objectType = "adsk::fusion::BRepFace"


class Attribute:
    def __init__(self, value):
        self.value = value


class Attributes:
    def __init__(self, values):
        self.values = values

    def itemByName(self, group, name):
        assert group == "fmcad.aliases"
        value = self.values.get(name)
        return None if value is None else Attribute(value)


class UnitsManager:
    def isValidExpression(self, expression, units):
        if units == "cm/cm":
            return bool(re.fullmatch(r"\s*(?:\d+(?:\.\d*)?|\.\d+)\s*", expression))
        return self._value(expression) is not None

    def evaluateExpression(self, expression, units="cm"):
        value = self._value(expression)
        if value is None:
            return -1.0
        return value

    def _value(self, expression):
        text = expression.strip()
        if text in parameters:
            return parameters[text]
        match = re.fullmatch(r"(-?(?:\d+(?:\.\d*)?|\.\d+))\s*(mm|cm)", text)
        if match is None:
            return None
        value = float(match.group(1))
        return value / 10 if match.group(2) == "mm" else value


class SketchPoint:
    def __init__(self, geometry):
        self.geometry = geometry


class SketchLine:
    def __init__(self, start, end):
        self.startSketchPoint = SketchPoint(start)
        self.endSketchPoint = SketchPoint(end)


class SketchLines:
    def addTwoPointRectangle(self, first, second):
        trace.append("rectangle")
        x0, y0 = first.x, first.y
        x1, y1 = second.x, second.y
        return Collection(
            [
                SketchLine(Point3D(x0, y0, 0), Point3D(x1, y0, 0)),
                SketchLine(Point3D(x1, y0, 0), Point3D(x1, y1, 0)),
                SketchLine(Point3D(x1, y1, 0), Point3D(x0, y1, 0)),
                SketchLine(Point3D(x0, y1, 0), Point3D(x0, y0, 0)),
            ]
        )


class SketchCurves:
    def __init__(self):
        self.sketchLines = SketchLines()


class SketchGeometricConstraints:
    def addCoincident(self, point, entity):
        trace.append("constraint:origin")
        assert (
            point.geometry.x == entity.geometry.x
            and point.geometry.y == entity.geometry.y
            and point.geometry.z == entity.geometry.z
        )
        return object()


class DimensionParameter:
    def __init__(self):
        self._expression = ""

    @property
    def expression(self):
        return self._expression

    @expression.setter
    def expression(self, value):
        self._expression = value
        dimension_expressions.append(value)


class SketchDimensions:
    def addDistanceDimension(self, point_one, point_two, orientation, text_point):
        assert point_one is not point_two
        assert orientation == 0
        assert isinstance(text_point, Point3D)
        trace.append("dimension:width" if len(dimension_expressions) == 0 else "dimension:depth")
        return types.SimpleNamespace(parameter=DimensionParameter())


class ProfileLoops:
    count = 1


class Profile:
    profileLoops = ProfileLoops()


class Sketch:
    def __init__(self, plane):
        self._name = ""
        self.entityToken = "token-sketch"
        self.parentComponent = root
        self.assemblyContext = None
        self.objectType = "adsk::fusion::Sketch"
        self.referencePlane = plane
        self.sketchCurves = SketchCurves()
        self.geometricConstraints = SketchGeometricConstraints()
        self.sketchDimensions = SketchDimensions()
        self.originPoint = SketchPoint(Point3D(0, 0, 0))
        self.profiles = Collection([Profile()])

    @property
    def name(self):
        return self._name

    @name.setter
    def name(self, value):
        self._name = value
        trace.append("sketch:name")


class Sketches(Collection):
    def addWithoutEdges(self, plane):
        global created_sketch_count
        created_sketch_count += 1
        selected["plane"] = plane.name
        trace.append("sketch:add")
        sketch = Sketch(plane)
        self.values.append(sketch)
        return sketch


class NamedCollection(Collection):
    pass


class DistanceExtentDefinition:
    def __init__(self, value):
        self.value = value

    @staticmethod
    def create(value):
        return DistanceExtentDefinition(value)


class ExtrudeInput:
    def __init__(self, profile, operation):
        self.profile = profile
        self.operation = operation
        self.isSolid = False

    def setOneSideExtent(self, extent, direction):
        trace.append("extrude:extent")
        selected["height"] = extent.value.expression
        selected["direction"] = direction
        return True


class Body:
    def __init__(self):
        self.entityToken = "token-body"
        self.name = "Block body"
        self.parentComponent = root
        self.assemblyContext = None


class Feature:
    def __init__(self, feature_input):
        self.entityToken = "token-feature"
        self._name = "Extrude1"
        self.parentComponent = root
        self.assemblyContext = None
        self.healthState = 0
        self.errorOrWarningMessage = ""
        self.bodies = Collection([Body()])
        self.input = feature_input

    @property
    def name(self):
        return self._name

    @name.setter
    def name(self, value):
        self._name = value
        trace.append("feature:name")


class ExtrudeFeatures(Collection):
    def createInput(self, profile, operation):
        trace.append("extrude:input")
        selected["operation"] = operation
        return ExtrudeInput(profile, operation)

    def add(self, feature_input):
        trace.append("extrude:add")
        feature = Feature(feature_input)
        self.values.append(feature)
        return feature


class Features(Collection):
    def __init__(self):
        super().__init__()
        self.extrudeFeatures = ExtrudeFeatures()

    @property
    def count(self):
        return len(self.values) + len(self.extrudeFeatures.values)

    def item(self, index):
        values = self.values + self.extrudeFeatures.values
        return values[index]


class Component:
    def __init__(self):
        self.name = "root"
        self.entityToken = "token-root"
        self.objectType = "adsk::fusion::Component"
        self.assemblyContext = None
        self.sketches = Sketches()
        self.constructionPlanes = NamedCollection()
        self.constructionPoints = NamedCollection()
        self.constructionAxes = NamedCollection()
        self.features = Features()
        self.bRepBodies = NamedCollection()
        self.attributes = Attributes(payload.get("aliases", {}))
        self.xYConstructionPlane = Plane("XY", "token-xy", self)
        self.xZConstructionPlane = Plane("XZ", "token-xz", self)
        self.yZConstructionPlane = Plane("YZ", "token-yz", self)
        self.xConstructionAxis = types.SimpleNamespace(
            name="X", objectType="adsk::fusion::ConstructionAxis", component=self,
            assemblyContext=None, entityToken="token-x"
        )
        self.yConstructionAxis = types.SimpleNamespace(
            name="Y", objectType="adsk::fusion::ConstructionAxis", component=self,
            assemblyContext=None, entityToken="token-y"
        )
        self.zConstructionAxis = types.SimpleNamespace(
            name="Z", objectType="adsk::fusion::ConstructionAxis", component=self,
            assemblyContext=None, entityToken="token-z"
        )
        self.originConstructionPoint = types.SimpleNamespace(
            name="origin", objectType="adsk::fusion::ConstructionPoint", component=self,
            assemblyContext=None, entityToken="token-origin"
        )
        self.constructionPlanes.values.extend(
            [
                self.xYConstructionPlane,
                self.xZConstructionPlane,
                self.yZConstructionPlane,
            ]
        )


root = Component()
custom_plane = Plane("Custom", "token-custom", root)
root.constructionPlanes.values.append(custom_plane)
face = Face("token-face", root)
foreign_component = Component()
foreign_plane = Plane("Foreign", "token-foreign", foreign_component)
for collection in (
    root.sketches,
    root.constructionPlanes,
    root.constructionPoints,
    root.constructionAxes,
    root.features,
    root.bRepBodies,
):
    for name in existing_names:
        collection.values.append(types.SimpleNamespace(name=name))

design = types.SimpleNamespace(
    rootComponent=root,
    unitsManager=UnitsManager(),
    parentDocument=None,
)
tokens = {
    "token-xy": root.xYConstructionPlane,
    "token-xz": root.xZConstructionPlane,
    "token-yz": root.yZConstructionPlane,
    "token-custom": custom_plane,
    "token-face": face,
    "token-foreign": foreign_plane,
}
design.findEntityByToken = lambda token: [tokens[token]] if token in tokens else []


class Products:
    def itemByProductType(self, product_type):
        assert product_type == "DesignProductType"
        return design


class Document:
    name = "Shape box fixture"
    creationId = "shape-box-creation"
    isValid = True
    allDocumentReferences = types.SimpleNamespace(count=0)
    products = Products()


document = Document()
design.parentDocument = document


class Documents(Collection):
    pass


app = types.SimpleNamespace(documents=Documents([document]))


class Application:
    @staticmethod
    def get():
        return app


core = types.ModuleType("adsk.core")
core.Application = Application
core.Point3D = Point3D
core.ValueInput = ValueInput
fusion = types.ModuleType("adsk.fusion")
fusion.Design = types.SimpleNamespace(cast=lambda value: value)
fusion.FeatureOperations = types.SimpleNamespace(NewBodyFeatureOperation=3)
fusion.ExtentDirections = types.SimpleNamespace(PositiveExtentDirection=0)
fusion.DimensionOrientations = types.SimpleNamespace(AlignedDimensionOrientation=0)
fusion.FeatureHealthStates = types.SimpleNamespace(ErrorFeatureHealthState=2)
fusion.DistanceExtentDefinition = DistanceExtentDefinition
adsk = types.ModuleType("adsk")
adsk.__path__ = []
adsk.core = core
adsk.fusion = fusion
sys.modules.update(
    {"adsk": adsk, "adsk.core": core, "adsk.fusion": fusion}
)

captured = io.StringIO()
error = None
result = None
try:
    with contextlib.redirect_stdout(captured):
        exec(compile(payload["code"], "<shape-box-payload>", "exec"), {})
    result = json.loads(captured.getvalue())
except Exception as caught:
    error = {"type": type(caught).__name__, "message": str(caught)}

print(
    json.dumps(
        {
            "result": result,
            "error": error,
            "trace": trace,
            "sketchCount": root.sketches.count,
            "createdSketchCount": created_sketch_count,
            "featureCount": root.features.extrudeFeatures.count,
            "dimensionExpressions": dimension_expressions,
            "heightExpression": selected["height"],
            "extrudeOperation": selected["operation"],
            "extentDirection": selected["direction"],
            "selectedPlane": selected["plane"],
        }
    )
)
