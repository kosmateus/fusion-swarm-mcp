"""Fake Fusion document for executing the actual observed joint.inspect payload."""

import contextlib
import io
import json
import sys
import types


class Base:
    pass


class Point3D:
    def __init__(self, x, y, z):
        self.x = x
        self.y = y
        self.z = z

    @staticmethod
    def create(x, y, z):
        return Point3D(x, y, z)


class BoundingBox:
    def __init__(self, minimum, maximum):
        self.minPoint = Point3D(*minimum)
        self.maxPoint = Point3D(*maximum)


class UnitsManager:
    def isValidExpression(self, expression, units):
        parts = expression.split()
        return len(parts) == 2 and units == "cm" and parts[1] in ("cm", "mm")

    def evaluateExpression(self, expression, units):
        value, source_units = expression.split()
        return float(value) * (0.1 if source_units == "mm" else 1.0)


class Limits:
    def __init__(self, values):
        for key, value in values.items():
            setattr(self, key, value)


class Collection:
    def __init__(self, values=()):
        self.values = list(values)
        self.count = len(self.values)

    def item(self, index):
        return self.values[index]


class Attributes:
    def itemByName(self, group, name):
        return None


class Component(Base):
    def __init__(self, token, name):
        self.objectType = "adsk::fusion::Component"
        self.entityToken = token
        self.name = name
        if token == "fixture-root":
            minimum, maximum = (10, 10, 10), (11, 11, 11)
        elif token == "component-base":
            minimum, maximum = (-0.00005, -0.00005, -0.00005), (
                0.00005,
                0.00005,
                0.00005,
            )
        else:
            minimum, maximum = (20, 20, 20), (21, 21, 21)
        self.boundingBox = BoundingBox(minimum, maximum)
        self.attributes = Attributes()
        self.allOccurrences = Collection()


class Occurrence(Base):
    def __init__(self, data, components):
        self.objectType = "adsk::fusion::Occurrence"
        self.entityToken = data["token"]
        self.name = data["name"]
        self.fullPathName = data.get("path", data["name"])
        component = data.get("component")
        self.component = (
            components[component["token"]] if component is not None else self
        )


class Motion:
    def __init__(self, source):
        self.objectType = f"adsk::fusion::{source['type']}"
        for axis in ("rotation", "slide"):
            value_key = f"{axis}Value"
            limits_key = f"{axis}Limits"
            if value_key in source:
                setattr(self, value_key, source[value_key])
            if limits_key in source:
                setattr(self, limits_key, Limits(source[limits_key]))


class Joint(Base):
    def __init__(self, case, components, occurrences):
        self.objectType = f"adsk::fusion::{case['jointType']}"
        reference = case["jointInput"]
        self.entityToken = reference["token"]
        self.name = reference["name"]
        component = reference.get("component")
        self.parentComponent = (
            components[component["token"]]
            if component is not None
            else components[case["jointDescription"]["component"]["token"]]
        )
        self.jointMotion = Motion(case["motion"])
        self.occurrenceOne = (
            None
            if case["occurrenceOne"] is None
            else occurrences[case["occurrenceOne"]["token"]]
        )
        self.occurrenceTwo = (
            None
            if case["occurrenceTwo"] is None
            else occurrences[case["occurrenceTwo"]["token"]]
        )
        assembly_context = case["assemblyContext"]
        self.assemblyContext = (
            None
            if assembly_context is None
            else occurrences[assembly_context["token"]]
        )
        self.isValid = True
        if "isSuppressed" in case["jointDescription"]:
            self.isSuppressed = case["jointDescription"]["isSuppressed"]
        if "healthState" in case["jointDescription"]:
            self.healthState = case["jointDescription"]["healthState"]["value"]


class Design:
    def __init__(self, document, root, entities):
        self.parentDocument = document
        self.rootComponent = root
        self.entities = entities
        self.unitsManager = UnitsManager()
        self.allComponents = Collection(
            [root, *(entity for entity in entities if isinstance(entity, Component))]
        )

    def findEntityByToken(self, token):
        return [entity for entity in self.entities if entity.entityToken == token]


class Products:
    def __init__(self, design):
        self.design = design

    def itemByProductType(self, product_type):
        return self.design if product_type == "DesignProductType" else None


class Document:
    def __init__(self, identity):
        self.name = identity["name"]
        self.creationId = identity["creationId"]
        self.isValid = True
        self.products = None


def install_adsk():
    adsk = types.ModuleType("adsk")
    fusion = types.ModuleType("adsk.fusion")
    core = types.ModuleType("adsk.core")

    class DesignType:
        @staticmethod
        def cast(value):
            return value

    class FeatureHealthStates:
        HealthyFeatureHealthState = 1
        WarningFeatureHealthState = 2
        ErrorFeatureHealthState = 3
        SuppressedFeatureHealthState = 4

    fusion.Design = DesignType
    fusion.FeatureHealthStates = FeatureHealthStates
    core.Base = Base
    core.Point3D = Point3D
    adsk.fusion = fusion
    adsk.core = core
    sys.modules.update(
        {"adsk": adsk, "adsk.core": core, "adsk.fusion": fusion}
    )


def document_for(case, identity):
    component_data = {}
    for source in (
        case["jointInput"].get("component"),
        case["jointDescription"].get("component"),
        *(
            occurrence.get("component")
            for occurrence in (
                case["occurrenceOne"],
                case["occurrenceTwo"],
                case["assemblyContext"],
            )
            if occurrence is not None
        ),
    ):
        if source is not None:
            component_data[source["token"]] = source

    components = {
        token: Component(token, data["name"])
        for token, data in component_data.items()
    }
    root = Component("fixture-root", "Root")
    occurrences_data = {}
    for occurrence in (
        case["occurrenceOne"],
        case["occurrenceTwo"],
        case["assemblyContext"],
    ):
        if occurrence is not None:
            previous = occurrences_data.get(occurrence["token"])
            if previous is None or (
                "name" not in previous and "name" in occurrence
            ):
                occurrences_data[occurrence["token"]] = occurrence
    occurrences = {
        token: Occurrence(data, components)
        for token, data in occurrences_data.items()
    }
    joint = Joint(case, components, occurrences)
    document = Document(identity)
    design = Design(document, root, [*components.values(), *occurrences.values(), joint])
    document.products = Products(design)
    return document, design, joint


def run():
    request = json.loads(sys.stdin.read())
    case = request["case"]
    install_adsk()
    document, _design, joint = document_for(case, request["document"])
    before = {
        key: vars(value).copy() if isinstance(value, Limits) else value
        for key, value in vars(joint.jointMotion).items()
    }
    namespace = {"__swarm_document__": document}
    output = io.StringIO()
    with contextlib.redirect_stdout(output):
        exec(compile(request["code"], "<joint-inspect-observed>", "exec"), namespace)
    text = output.getvalue()
    result = json.loads(text)
    after = {
        key: vars(value).copy() if isinstance(value, Limits) else value
        for key, value in vars(joint.jointMotion).items()
    }
    if after != before:
        raise AssertionError("Prepared joint.inspect mutated motion values or limits")
    if request["mode"] == "observation":
        print(
            json.dumps(
                {"stdout": text.strip(), "stderr": "", "returnValue": None},
                allow_nan=False,
            )
        )
        return
    if request["mode"] != "execute":
        raise AssertionError(f"Unknown observed mode: {request['mode']}")
    print(json.dumps({"result": result}, allow_nan=False))


if __name__ == "__main__":
    run()
