"""Offline Fusion fixture for the prepared joint.planar payload."""

import contextlib
import io
import json
import math
import os
import sys
import types


test_state = {
    "addCalls": 0,
    "created": [],
    "failName": False,
    "failReadback": False,
    "raiseAdd": False,
    "setMotion": [],
}


class Items:
    def __init__(self, values=()):
        self.values = list(values)

    @property
    def count(self):
        return len(self.values)

    def item(self, index):
        return self.values[index]

    def itemByName(self, name):
        return next((value for value in self.values if value.name == name), None)

    def append(self, value):
        self.values.append(value)


class Vector:
    def __init__(self, x, y, z):
        self.x = float(x)
        self.y = float(y)
        self.z = float(z)

    def isPerpendicularTo(self, other):
        dot = self.x * other.x + self.y * other.y + self.z * other.z
        left = math.sqrt(self.x * self.x + self.y * self.y + self.z * self.z)
        right = math.sqrt(other.x * other.x + other.y * other.y + other.z * other.z)
        return abs(dot) <= 1e-9 * left * right


class Matrix:
    def asArray(self):
        return [
            1.0, 0.0, 0.0, 0.0,
            0.0, 1.0, 0.0, 0.0,
            0.0, 0.0, 1.0, 0.0,
            2.0, 3.0, 4.0, 1.0,
        ]


class Point:
    def __init__(self, x, y, z):
        self.x = float(x)
        self.y = float(y)
        self.z = float(z)

    def vectorTo(self, point):
        return Vector(point.x - self.x, point.y - self.y, point.z - self.z)


class Line:
    def __init__(self, kind, direction):
        self.objectType = "adsk::core::" + kind
        if kind == "InfiniteLine3D":
            self.direction = direction
        else:
            self.startPoint = Point(0, 0, 0)
            self.endPoint = Point(direction.x, direction.y, direction.z)


def line_direction(line):
    if line.objectType.endswith("InfiniteLine3D"):
        return line.direction
    return line.startPoint.vectorTo(line.endPoint)


class Component:
    objectType = "adsk::fusion::Component"
    isValid = True

    def __init__(self, name):
        self.name = name
        self.occurrences = Items()
        self.joints = Items()
        self.asBuiltJoints = AsBuiltJoints()


class Occurrence:
    objectType = "adsk::fusion::Occurrence"
    isValid = True
    isReferencedComponent = False
    assemblyContext = None

    def __init__(self, token, name, component):
        self.entityToken = token
        self.fullPathName = name
        self.component = component
        self.transform2 = Matrix()
        self.nativeObject = self


class Entity:
    isValid = True
    assemblyContext = None

    def __init__(self, token, kind):
        self.entityToken = token
        self.objectType = "adsk::fusion::" + kind
        self.nativeObject = self


class ConstructionPoint(Entity):
    def __init__(self, token, component):
        super().__init__(token, "ConstructionPoint")
        self.component = component


class ConstructionAxis(Entity):
    def __init__(self, token, component, direction):
        super().__init__(token, "ConstructionAxis")
        self.component = component
        self.geometry = Line("InfiniteLine3D", direction)


class Body:
    def __init__(self, component):
        self.parentComponent = component


class BRepVertex(Entity):
    def __init__(self, token, component):
        super().__init__(token, "BRepVertex")
        self.body = Body(component)


class BRepEdge(Entity):
    def __init__(self, token, component, direction):
        super().__init__(token, "BRepEdge")
        self.body = Body(component)
        self.geometry = Line("Line3D", direction)


class Timeline:
    markerPosition = 2
    count = 2


class Snapshots:
    hasPendingSnapshot = False


class Design:
    def __init__(self, document, root, entities):
        self.parentDocument = document
        self.rootComponent = root
        self.timeline = Timeline()
        self.snapshots = Snapshots()
        self.entities = entities
        self.lookups = {}

    def findEntityByToken(self, token):
        self.lookups[token] = self.lookups.get(token, 0) + 1
        changed = globals().get("changed_token")
        if changed is not None and token == changed[0] and self.lookups[token] > 1:
            return [changed[1]]
        entity = self.entities.get(token)
        return [] if entity is None else [entity]


class Document:
    isValid = True

    def __init__(self, name, creation_id):
        self.name = name
        self.creationId = creation_id

class Application:
    @staticmethod
    def get():
        return app


def component_name(entity):
    component = getattr(entity, "component", None)
    if component is not None:
        return component.name
    body = getattr(entity, "body", None)
    if body is not None:
        return body.parentComponent.name
    return None


def joint_evidence(joint):
    return {
        "type": joint.jointMotion.objectType,
        "anchorToken": joint.geometry.point.entityToken,
        "occurrenceTokens": [
            joint.occurrenceOne.entityToken,
            joint.occurrenceTwo.entityToken,
        ],
        "pointOwner": component_name(joint.geometry.point),
        "normalAxisToken": joint.normalAxis.entityToken,
        "normalAxisOwner": component_name(joint.normalAxis),
        "primaryAxisToken": joint.primaryAxis.entityToken,
        "primaryAxisOwner": component_name(joint.primaryAxis),
        "poses": [
            joint.occurrenceOne.transform2.asArray(),
            joint.occurrenceTwo.transform2.asArray(),
        ],
    }


class JointMotion:
    objectType = "adsk::fusion::PlanarJointMotion"
    rotationValue = 0.1
    primarySlideValue = 0.2
    secondarySlideValue = 0.3

    def __init__(self, normal, primary):
        self.normalDirectionVector = normal
        self.primarySlideDirectionVector = (
            Vector(-primary.x, -primary.y, -primary.z)
            if test_state["failReadback"]
            else primary
        )
        self.secondarySlideDirectionVector = Vector(
            primary.y * normal.z - primary.z * normal.y,
            primary.z * normal.x - primary.x * normal.z,
            primary.x * normal.y - primary.y * normal.x,
        )


class Joint:
    objectType = "adsk::fusion::AsBuiltJoint"
    isValid = True
    entityToken = "created-planar-token"

    def __init__(self, joint_input):
        self.occurrenceOne = joint_input.occurrenceOne
        self.occurrenceTwo = joint_input.occurrenceTwo
        self.geometry = joint_input.geometry
        self.normalAxis = joint_input.normalAxis
        self.primaryAxis = joint_input.primaryAxis
        self.jointMotion = JointMotion(
            line_direction(joint_input.normalAxis.geometry),
            line_direction(joint_input.primaryAxis.geometry),
        )
        self._name = "AsBuiltJoint"

    @property
    def name(self):
        return self._name

    @name.setter
    def name(self, value):
        if test_state["failName"]:
            raise RuntimeError("fixture name setter failure")
        self._name = value


class JointInput:
    def __init__(self, occurrence_one, occurrence_two, geometry):
        self.occurrenceOne = occurrence_one
        self.occurrenceTwo = occurrence_two
        self.geometry = geometry

    def setAsPlanarJointMotion(
        self, direction, normal_axis, primary_axis
    ):
        test_state["setMotion"].append(
            (direction, normal_axis.entityToken, primary_axis.entityToken)
        )
        self.normalAxis = normal_axis
        self.primaryAxis = primary_axis
        return True


class AsBuiltJoints(Items):
    def createInput(self, occurrence_one, occurrence_two, geometry):
        return JointInput(occurrence_one, occurrence_two, geometry)

    def add(self, joint_input):
        test_state["addCalls"] += 1
        joint = Joint(joint_input)
        self.append(joint)
        test_state["created"].append(joint)
        if test_state["raiseAdd"]:
            raise RuntimeError("fixture add failure after mutation")
        return joint


class JointGeometry:
    @staticmethod
    def createByPoint(point):
        return types.SimpleNamespace(point=point)


root = Component("Root")
base_component = Component("Base")
carriage_component = Component("Carriage")
base = Occurrence("base-occurrence", "Root:1", base_component)
carriage = Occurrence("carriage-occurrence", "Root:2", carriage_component)
root.occurrences.append(base)
root.occurrences.append(carriage)
document = Document("Planar joint fixture", "planar-joint-creation")
app = types.SimpleNamespace(
    documents=Items([document]),
)
joint_point = ConstructionPoint("joint-point", root)
normal_axis = ConstructionAxis("normal-axis", root, Vector(1, 0, 0))
primary_axis = ConstructionAxis("primary-axis", root, Vector(0, 0, 1))
entities = {
    base.entityToken: base,
    carriage.entityToken: carriage,
    joint_point.entityToken: joint_point,
    normal_axis.entityToken: normal_axis,
    primary_axis.entityToken: primary_axis,
}
design = Design(document, root, entities)
document.products = types.SimpleNamespace(
    itemByProductType=lambda product_type: design
    if product_type == "DesignProductType"
    else None
)
__swarm_document__ = document

adsk = types.ModuleType("adsk")
adsk.__path__ = []
adsk.core = types.ModuleType("adsk.core")
adsk.core.Application = Application
adsk.fusion = types.ModuleType("adsk.fusion")
adsk.fusion.Design = types.SimpleNamespace(cast=lambda value: value)
adsk.fusion.JointGeometry = JointGeometry
adsk.fusion.JointDirections = types.SimpleNamespace(CustomJointDirection=7)
sys.modules.update(
    {"adsk": adsk, "adsk.core": adsk.core, "adsk.fusion": adsk.fusion}
)

request = json.load(sys.stdin)
exec(compile(request.get("setup", ""), "<joint-planar-setup>", "exec"), globals())
captured = io.StringIO()
try:
    with contextlib.redirect_stdout(captured):
        exec(compile(request["code"], "<joint-planar>", "exec"), globals())
    outcome = {"result": json.loads(captured.getvalue())}
except Exception as error:
    outcome = {"errorType": type(error).__name__, "error": str(error)}
outcome["stdout"] = captured.getvalue()
outcome["pythonPid"] = os.getpid()
outcome["receipt"] = globals().get("_mcp_result")
outcome["addCalls"] = test_state["addCalls"]
outcome["createdTokens"] = [
    joint.entityToken for joint in test_state["created"]
]
outcome["jointNames"] = [joint.name for joint in root.asBuiltJoints.values]
outcome["motionInputs"] = test_state["setMotion"]
outcome["tokenLookups"] = dict(design.lookups)
outcome["jointEvidence"] = [
    joint_evidence(joint) for joint in test_state["created"]
]
print(json.dumps(outcome, allow_nan=False))
