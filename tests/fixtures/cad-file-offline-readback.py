import contextlib
import io
import json
import sys
import types


class Document:
    def __init__(self, design):
        self.name = "Open design"
        self.creationId = "creation-1"
        self.products = Products(design)


class Products:
    def __init__(self, design):
        self.design = design

    def itemByProductType(self, product_type):
        return self.design if product_type == "DesignProductType" else None


class Attribute:
    def __init__(self, value):
        self.value = value


class Attributes:
    def itemByName(self, group_name, attribute_name):
        if (group_name, attribute_name) != ("fmcad.pose", "__index__"):
            return None
        value = {
            "Zulu": {"revision": 2, "savedAt": "offline-z", "document": "z"},
            "Alpha": {"revision": 1, "savedAt": "offline-a", "document": "a"},
        }
        return Attribute(json.dumps(value))


class Component:
    def __init__(self):
        self.name = "root"
        self.attributes = Attributes()


class Timeline:
    count = 0
    markerPosition = 7

    @staticmethod
    def item(index):
        raise IndexError(index)


class FeatureHealthStates:
    HealthyFeatureHealthState = 1
    WarningFeatureHealthState = 2
    ErrorFeatureHealthState = 3
    SuppressedFeatureHealthState = 4


class Design:
    def __init__(self):
        self.parentDocument = None
        self.rootComponent = Component()
        self.timeline = Timeline()
        self.computeCount = 0

    @staticmethod
    def cast(value):
        return value if isinstance(value, Design) else None

    def computeAll(self):
        self.computeCount += 1
        return True


def install_offline_sdk(document, design):
    root = types.ModuleType("adsk")
    root.__path__ = []
    core = types.ModuleType("adsk.core")
    fusion = types.ModuleType("adsk.fusion")
    core.Document = Document
    fusion.Design = Design
    fusion.FeatureHealthStates = FeatureHealthStates
    root.core = core
    root.fusion = fusion
    sys.modules["adsk"] = root
    sys.modules["adsk.core"] = core
    sys.modules["adsk.fusion"] = fusion
    design.parentDocument = document


def main():
    design = Design()
    document = Document(design)
    install_offline_sdk(document, design)
    namespace = {"__swarm_document__": document}
    output = io.StringIO()
    with open(sys.argv[1], encoding="utf-8") as payload:
        source = payload.read()
    with contextlib.redirect_stdout(output):
        exec(compile(source, sys.argv[1], "exec"), namespace)

    payload_output = [
        json.loads(line) for line in output.getvalue().splitlines() if line
    ]
    assert len(payload_output) == 1, output.getvalue()
    caller_result = payload_output[0]
    history = caller_result["history"]
    poses = caller_result["poses"]
    assert history["recomputed"] is True
    assert history["healthy"] is True
    assert history["status"] == "pass"
    assert history["markerPosition"] == 7
    assert poses["operation"] == "pose.list"
    assert [pose["name"] for pose in poses["poses"]] == ["Alpha", "Zulu"]
    assert caller_result == {
        "events": ["top-level", "run"],
        "history": history,
        "poses": poses,
        "documentName": document.name,
        "rootName": design.rootComponent.name,
    }
    assert design.computeCount == 1
    print(
        json.dumps(
            {
                "status": "offline-readback-passed",
                "computeCount": design.computeCount,
                "payloadOutput": payload_output,
            },
            allow_nan=False,
        )
    )


main()
