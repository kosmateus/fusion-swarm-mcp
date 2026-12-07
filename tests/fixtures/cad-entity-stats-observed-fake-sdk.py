"""Execute prepared entity.stats body and edge stages against a tiny fake SDK."""

import json
import sys
import types


request = json.loads(sys.stdin.readline())
payload = sys.stdin.read()


class Collection:
    def __init__(self, values):
        self.values = values

    @property
    def count(self):
        return len(self.values)

    def item(self, index):
        return self.values[index]


class Base:
    pass


class Point(Base):
    def __init__(self, x, y, z):
        self.x, self.y, self.z = x, y, z


class BoundingBox(Base):
    objectType = "adsk::core::BoundingBox3D"

    def __init__(self):
        self.minPoint = Point(0.0, 0.0, 0.0)
        self.maxPoint = Point(1.0, 0.0, 0.0)


class Matrix(Base):
    objectType = "adsk::core::Matrix3D"

    def asArray(self):
        return [
            1.0, 0.0, 0.0, 0.5,
            0.0, 1.0, 0.0, -0.25,
            0.0, 0.0, 1.0, 1.0,
            0.0, 0.0, 0.0, 1.0,
        ]


class Attribute:
    def __init__(self, value):
        self.value = value


class Attributes:
    def __init__(self, metadata):
        self.metadata = metadata

    def itemByName(self, group, name):
        if group == "fmcad.parameter" and name == "metadata":
            return self.metadata
        return None


class Parameter(Base):
    def __init__(
        self,
        name,
        token,
        object_type,
        expression,
        unit,
        value,
        comment,
        metadata=None,
        text_value=None,
    ):
        self.name = name
        self.entityToken = token
        self.objectType = object_type
        self.isValid = True
        self.expression = expression
        self.unit = unit
        self.value = value
        self.comment = comment
        self.attributes = Attributes(
            None if metadata is None else Attribute(json.dumps(metadata))
        )
        self.textValue = text_value


class Occurrence(Base):
    objectType = "adsk::fusion::Occurrence"
    isValid = True
    isVisible = True

    def __init__(self, component):
        self.entityToken = "occurrence-1"
        self.name = "Qualification Component:1"
        self.fullPathName = self.name
        self.component = component
        self.boundingBox = BoundingBox()
        self.transform2 = Matrix()


class Arc3D(Base):
    objectType = "adsk::core::Arc3D"

    def __init__(self):
        self.center = Point(0.5, 0.0, 0.0)
        self.normal = Point(0.0, 0.0, 1.0)
        self.startPoint = Point(1.0, 0.0, 0.0)
        self.endPoint = Point(0.0, 1.0, 0.0)
        self.radius = 0.75 if request.get("arcRadiusDrift") else 0.5
        self.startAngle = 0.0
        self.endAngle = 1.5707963267948966


class Line3D(Base):
    objectType = "adsk::core::Line3D"

    def __init__(self):
        self.startPoint = Point(0.0, 0.0, 0.0)
        self.endPoint = Point(1.0, 0.0, 0.0)


class Circle3D(Base):
    objectType = "adsk::core::Circle3D"

    def __init__(self):
        self.center = Point(0.5, 0.0, 0.0)
        self.normal = Point(0.0, 0.0, 1.0)
        self.radius = 0.5


class Ellipse3D(Base):
    objectType = "adsk::core::Ellipse3D"

    def __init__(self):
        self.center = Point(0.5, 0.0, 0.0)
        self.normal = Point(0.0, 0.0, 1.0)
        self.majorRadius = 0.5
        self.minorRadius = 0.25


class EllipticalArc3D(Base):
    objectType = "adsk::core::EllipticalArc3D"

    def __init__(self):
        self.center = Point(0.5, 0.0, 0.0)
        self.normal = Point(0.0, 0.0, 1.0)
        self.majorRadius = 0.5
        self.minorRadius = 0.25
        self.startAngle = 0.0
        self.endAngle = 1.5707963267948966


class NurbsCurve3D(Base):
    objectType = "adsk::core::NurbsCurve3D"


class OtherGeometry(Base):
    def __init__(self, name):
        self.objectType = "adsk::core::" + name


class Body(Base):
    objectType = "adsk::fusion::BRepBody"
    isValid = True
    isVisible = True
    isSolid = True

    def __init__(self, component):
        self.entityToken = "body-2" if request.get("bodyTokenDrift") else "body-1"
        self.name = "Body"
        self.parentComponent = (
            Component() if request.get("bodyOwnerDrift") else component
        )
        self.boundingBox = BoundingBox()
        self.area = 99.0 if request.get("bodyShapeDrift") else 12.5
        self.volume = 7.25
        self.edges = Collection([])


class Component(Base):
    objectType = "adsk::fusion::Component"

    def __init__(self, name="Root", token="root-component"):
        self.name = name
        self.entityToken = token
        self.isValid = True
        self.boundingBox = BoundingBox()
        self.bRepBodies = Collection([])
        self.allOccurrences = Collection([])


class Edge(Base):
    objectType = "adsk::fusion::BRepEdge"
    isValid = True
    assemblyContext = None

    def __init__(self, body, token, length, geometry):
        self.body = body
        self.entityToken = token
        self.name = token
        self.length = length
        self.geometry = geometry
        self.boundingBox = BoundingBox()


def geometry_for(name):
    return {
        "Arc3D": Arc3D,
        "Line3D": Line3D,
        "Circle3D": Circle3D,
        "Ellipse3D": Ellipse3D,
        "EllipticalArc3D": EllipticalArc3D,
        "NurbsCurve3D": NurbsCurve3D,
    }.get(name, lambda: OtherGeometry(name))()


class UnitsManager:
    def isValidExpression(self, expression, units):
        return (
            expression in ("1 mm", "0.1 mm", "0.001 mm") and units == "cm"
        ) or (expression == "0.01 deg" and units == "rad")

    def evaluateExpression(self, expression, units):
        if units == "rad" and expression == "0.01 deg":
            return 0.00017453292519943296
        if units != "cm":
            raise ValueError("Unexpected fake unit expression")
        if expression == "1 mm":
            return 0.1
        if expression == "0.1 mm":
            return 0.01
        if expression == "0.001 mm":
            return 0.0001
        raise ValueError("Unexpected fake unit expression")


class Design(Base):
    @staticmethod
    def cast(value):
        return value

    def __init__(self, document):
        self.parentDocument = document
        self.rootComponent = Component()
        named_component = Component(
            "Qualification Component", "component-1"
        )
        occurrence = Occurrence(named_component)
        self.rootComponent.allOccurrences = Collection([occurrence])
        self.allComponents = Collection([self.rootComponent, named_component])
        numeric = Parameter(
            "swarm_qualification_numeric",
            "parameter-numeric",
            "adsk::fusion::UserParameter",
            "1.25 cm",
            "cm",
            1.25,
            "Owned numeric profile fixture",
            {"fixture": "description-profiles-v3", "number": 7},
        )
        text = Parameter(
            "swarm_qualification_text",
            "parameter-text",
            "adsk::fusion::UserParameter",
            "'Swarm profile fixture'",
            "Text",
            None,
            "Owned text profile fixture",
            text_value="Swarm profile fixture",
        )
        self.allParameters = Collection([numeric, text])
        self.userParameters = self.allParameters
        body = Body(self.rootComponent)
        self.rootComponent.bRepBodies = Collection(
            [] if request.get("bodyCandidateDrift") else [body]
        )
        first_geometry = (
            None
            if request.get("missingGeometry")
            else geometry_for(request.get("geometryType", "Arc3D"))
        )
        first = Edge(body, "edge-1", 0.05, first_geometry)
        second = Edge(body, "edge-2", 0.2, Arc3D())
        edges = (
            [first]
            if request.get("candidateDrift")
            else [first, first, second]
            if request.get("duplicateEdge")
            else [first, second]
        )
        if request.get("reverseEdges"):
            edges.reverse()
        body.edges = Collection(edges)
        self.unitsManager = UnitsManager()
        self.entities_by_token = {
            "edge-1": first,
            "edge-2": second,
            body.entityToken: body,
            "component-1": named_component,
            "occurrence-1": occurrence,
            "parameter-numeric": numeric,
            "parameter-text": text,
        }
        if request.get("tokenDrift"):
            self.entities_by_token["edge-1"] = Edge(
                body, "edge-1", 0.05, Arc3D()
            )

    def findEntityByToken(self, token):
        entity = self.entities_by_token.get(token)
        if entity is not None and request.get("duplicateToken"):
            return [entity, entity]
        return [] if entity is None else [entity]


class Products:
    def __init__(self, design):
        self.design = design

    def itemByProductType(self, product_type):
        if product_type != "DesignProductType":
            return None
        return self.design


class Document(Base):
    name = "Observed entity stats"
    creationId = "fake-edge-document"
    isValid = True
    dataFile = None

    def __init__(self):
        self.products = None


class Application:
    def __init__(self, document):
        self.documents = Collection([document])

    @classmethod
    def get(cls):
        return application


document = Document()
design = Design(document)
document.products = Products(design)
application = Application(document)

core = types.ModuleType("adsk.core")
core.Base = Base
core.Arc3D = Arc3D
core.Line3D = Line3D
core.Circle3D = Circle3D
core.Ellipse3D = Ellipse3D
core.EllipticalArc3D = EllipticalArc3D
core.NurbsCurve3D = NurbsCurve3D
core.Application = Application
fusion = types.ModuleType("adsk.fusion")
fusion.Design = Design
fusion.BRepBody = Body
fusion.Occurrence = Occurrence
fusion.Parameter = Parameter
adsk = types.ModuleType("adsk")
adsk.core = core
adsk.fusion = fusion
adsk.__path__ = []
sys.modules["adsk"] = adsk
sys.modules["adsk.core"] = core
sys.modules["adsk.fusion"] = fusion

namespace = {"__swarm_document__": document}
try:
    exec(compile(payload, "<prepared-entity-stats>", "exec"), namespace, namespace)
except Exception as error:
    print(json.dumps({"fakeError": str(error)}))
    raise
