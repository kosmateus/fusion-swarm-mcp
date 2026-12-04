import base64
import builtins
import json
import sys
import types


events = []
fixture = json.loads(sys.stdin.read())


class Collection:
    def __init__(self, values, label):
        self.values = values
        self.label = label

    @property
    def count(self):
        events.append(self.label + ".count")
        return len(self.values)

    def item(self, index):
        events.append(self.label + ".item." + str(index))
        return self.values[index]


class Point:
    def __init__(self, coordinates, label):
        self.coordinates = coordinates
        self.label = label

    @property
    def x(self):
        events.append(self.label + ".x")
        return self.coordinates[0]

    @property
    def y(self):
        events.append(self.label + ".y")
        return self.coordinates[1]

    @property
    def z(self):
        events.append(self.label + ".z")
        return self.coordinates[2]


class BoundingBox:
    def __init__(self, value, label):
        self.label = label
        self.objectType = value.get("objectType", "adsk::core::BoundingBox3D")
        self._min = Point(value["min"], label + ".min")
        self._max = Point(value["max"], label + ".max")

    @property
    def minPoint(self):
        events.append(self.label + ".minPoint")
        return self._min

    @property
    def maxPoint(self):
        events.append(self.label + ".maxPoint")
        return self._max


class Component:
    def __init__(self, value, label):
        self.value = value
        self.label = label
        self._bounding_box = BoundingBox(value["boundingBox"], label + ".bounds")
        self._bodies = Collection(
            [
                types.SimpleNamespace(
                    objectType=body.get("objectType", "adsk::fusion::BRepBody"),
                    entityToken=body.get("entityToken"),
                    name=body.get("name"),
                    nativeObject=None,
                    parentComponent=self,
                    isValid=body["isValid"],
                    isVisible=body["isVisible"],
                    isSolid=body["isSolid"],
                    boundingBox=BoundingBox(
                        body["boundingBox"], label + ".body.bounds"
                    ),
                    area=body["area"],
                    volume=body["volume"],
                )
                for body in value.get("bodies", [])
            ],
            label + ".bodies",
        )

    @property
    def objectType(self):
        events.append(self.label + ".objectType")
        return self.value.get("objectType", "adsk::fusion::Component")

    @property
    def nativeObject(self):
        events.append(self.label + ".nativeObject")
        return object() if self.value.get("nativeObject") else None

    @property
    def assemblyContext(self):
        events.append(self.label + ".assemblyContext")
        return object() if self.value.get("assemblyContext") else None

    @property
    def entityToken(self):
        events.append(self.label + ".entityToken")
        return self.value.get("entityToken")

    @property
    def name(self):
        events.append(self.label + ".name")
        return self.value.get("name")

    @property
    def isValid(self):
        events.append(self.label + ".isValid")
        return self.value["isValid"]

    @property
    def boundingBox(self):
        events.append(self.label + ".boundingBox")
        return self._bounding_box

    @property
    def bRepBodies(self):
        events.append(self.label + ".bRepBodies")
        return self._bodies

    def __getattr__(self, name):
        events.append(self.label + "." + name + ".hasattr")
        if name in self.value.get("extraAttributes", {}):
            return self.value["extraAttributes"][name]
        raise AttributeError(name)


class Design:
    def __init__(self, root, components):
        self._root = root
        self._parent = None
        self._all_components = Collection(components, "components")

    @property
    def rootComponent(self):
        events.append("design.rootComponent")
        return self._root

    @property
    def allComponents(self):
        events.append("design.allComponents")
        return self._all_components

    @staticmethod
    def cast(value):
        events.append("Design.cast")
        return value

    @property
    def parentDocument(self):
        events.append("design.parentDocument")
        return self._parent


class Products:
    def __init__(self, design):
        self.design = design

    def itemByProductType(self, product_type):
        events.append("products.itemByProductType")
        return self.design


class Document:
    def __init__(self, design):
        self._name = fixture.get(
            "actualDocumentName", "Component profile"
        )
        self._creation_id = fixture.get(
            "actualDocumentCreationId", "component-profile-doc"
        )
        self._is_valid = fixture.get("documentValid", True)
        self.allDocumentReferences = Collection([], "documentReferences")
        self.products = Products(design)

    @property
    def name(self):
        events.append("doc.name")
        return self._name

    @property
    def creationId(self):
        events.append("doc.creationId")
        return self._creation_id

    @property
    def isValid(self):
        events.append("doc.isValid")
        return self._is_valid


class Application:
    @staticmethod
    def get():
        events.append("Application.get")
        return app


root = Component(fixture["root"], "root")
components = [
    root if item.get("useRoot") else Component(item, "component." + str(index))
    for index, item in enumerate(fixture.get("components", []))
]
design = Design(root, components)
doc = Document(design)
design._parent = doc if fixture.get("designMatchesDocument", True) else object()
app = types.SimpleNamespace(documents=Collection([doc], "documents"))

adsk = types.ModuleType("adsk")
adsk.__path__ = []
core = types.ModuleType("adsk.core")
fusion = types.ModuleType("adsk.fusion")
core.Application = Application
fusion.Design = Design
adsk.core, adsk.fusion = core, fusion
sys.modules.update({"adsk": adsk, "adsk.core": core, "adsk.fusion": fusion})

prepared_code = base64.b64decode(sys.argv[1]).decode("utf-8")
printed = []
original_print = builtins.print
builtins.print = lambda *args, **kwargs: printed.append(
    " ".join(str(arg) for arg in args)
)
try:
    exec(
        compile(prepared_code, "<prepared-entity-list-component-profile>", "exec"),
        globals(),
    )
except BaseException as error:
    outcome = {"errorType": type(error).__name__, "error": str(error)}
else:
    outcome = {"stdout": printed[-1] if printed else None}
finally:
    builtins.print = original_print
outcome["events"] = events
original_print(json.dumps(outcome, allow_nan=False))
