import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

const root = process.cwd();
const source = fs.readFileSync(
  path.join(root, "src/cad/methods/camera-save.py"),
  "utf8"
);
const golden = JSON.parse(
  fs.readFileSync(
    path.join(root, "tests/fixtures/cad-camera-save.json"),
    "utf8"
  )
) as {
  document: { creationId: string; name: string; dataFileId: string };
  eye: number[];
  target: number[];
  up: number[];
  projections: {
    value: number;
    name: string;
    extents?: number[];
    perspectiveAngle?: number;
  }[];
};

const runPython = (extra: string) =>
  spawnSync(
    "python3",
    ["-I", "-S", "-B", "-c", `${pythonHarness}\n${extra}`],
    { encoding: "utf8" }
  );

const pythonHarness = `
import ast, json, math, sys, types

source = ${JSON.stringify(source)}
tree = ast.parse(source, filename="src/cad/methods/camera-save.py")
expected_functions = {
    "_camera_active_viewport",
    "_camera_document_identity",
    "_camera_xyz",
    "_camera_snapshot",
    "camera_save",
}
functions = {node.name for node in tree.body if isinstance(node, ast.FunctionDef)}
assert functions == expected_functions, (functions, expected_functions)
imports = sorted(ast.unparse(node) for node in tree.body if isinstance(node, (ast.Import, ast.ImportFrom)))
assert imports == ["import adsk.core", "import math as _camera_math"], imports
assert not any(isinstance(node, (ast.ClassDef, ast.Assign)) for node in tree.body)

adsk = types.ModuleType("adsk")
adsk.__path__ = []
adsk.core = types.ModuleType("adsk.core")
adsk.core.CameraTypes = types.SimpleNamespace(
    OrthographicCameraType=0,
    PerspectiveCameraType=1,
    PerspectiveWithOrthoFacesCameraType=2,
)
sys.modules.update({"adsk": adsk, "adsk.core": adsk.core})
namespace = {}
exec(compile(tree, "src/cad/methods/camera-save.py", "exec"), namespace)

def point(xyz):
    return types.SimpleNamespace(x=xyz[0], y=xyz[1], z=xyz[2])

class Camera:
    def __init__(self, projection, extents, angle):
        self._projection = projection
        self._eye = point(${JSON.stringify(golden.eye)})
        self._target = point(${JSON.stringify(golden.target)})
        self._up = point(${JSON.stringify(golden.up)})
        self._extents = extents
        self._angle = angle
        self.reads = []
    @property
    def cameraType(self):
        self.reads.append("cameraType")
        return self._projection
    @cameraType.setter
    def cameraType(self, value):
        raise AssertionError("camera.save must not write cameraType")
    @property
    def eye(self):
        self.reads.append("eye")
        return self._eye
    @eye.setter
    def eye(self, value):
        raise AssertionError("camera.save must not write eye")
    @property
    def target(self):
        self.reads.append("target")
        return self._target
    @target.setter
    def target(self, value):
        raise AssertionError("camera.save must not write target")
    @property
    def upVector(self):
        self.reads.append("upVector")
        return self._up
    @upVector.setter
    def upVector(self, value):
        raise AssertionError("camera.save must not write upVector")
    @property
    def perspectiveAngle(self):
        self.reads.append("perspectiveAngle")
        return self._angle
    @perspectiveAngle.setter
    def perspectiveAngle(self, value):
        raise AssertionError("camera.save must not write perspectiveAngle")
    def getExtents(self):
        self.reads.append("getExtents")
        return (True, *self._extents)

class Document:
    def __init__(self):
        self.name = ${JSON.stringify(golden.document.name)}
        self.creationId = ${JSON.stringify(golden.document.creationId)}
        self.dataFile = types.SimpleNamespace(id=${JSON.stringify(golden.document.dataFileId)})
        self.save_calls = 0
    def save(self, *args):
        self.save_calls += 1
        raise AssertionError("camera.save must not save the document")

class Viewport:
    def __init__(self, doc, camera):
        object.__setattr__(self, "parentDocument", doc)
        object.__setattr__(self, "_camera", camera)
        object.__setattr__(self, "writes", 0)
    @property
    def camera(self):
        return self._camera
    def __setattr__(self, name, value):
        object.__setattr__(self, "writes", self.writes + 1)
        raise AssertionError("camera.save must not write the viewport")

class Fixture:
    def __init__(self, projection, extents=(30, 12), angle=0.7):
        self.doc = Document()
        self.camera = Camera(projection, extents, angle)
        self.viewport = Viewport(self.doc, self.camera)
        self.app = types.SimpleNamespace(activeDocument=self.doc, activeViewport=self.viewport)

    def save(self):
        return namespace["camera_save"](self.app, self.doc)

def expect_error(call, error_type, text):
    try:
        call()
    except error_type as error:
        assert text in str(error), str(error)
    else:
        raise AssertionError("Expected " + error_type.__name__ + ": " + text)
`;

test("camera.save emits the golden restorable snapshot for all SDK projections", () => {
  const expectedGolden = JSON.stringify(golden);
  const program = `
golden = json.loads(${JSON.stringify(expectedGolden)})
results = []
for projection in golden["projections"]:
    fixture = Fixture(projection["value"])
    result = fixture.save()
    state = result["state"]
    expected = {
        "document": golden["document"],
        "eye": golden["eye"],
        "target": golden["target"],
        "up": golden["up"],
        "cameraType": projection["name"],
        "units": "cm",
    }
    if "extents" in projection:
        expected["extents"] = projection["extents"]
        assert fixture.camera.reads.count("getExtents") == 1
        assert "perspectiveAngle" not in fixture.camera.reads
    else:
        expected["perspectiveAngle"] = projection["perspectiveAngle"]
        assert "getExtents" not in fixture.camera.reads
        assert fixture.camera.reads.count("perspectiveAngle") == 1
    assert state == expected, (state, expected)
    assert fixture.viewport.writes == 0
    assert fixture.doc.save_calls == 0
    assert json.dumps(result, allow_nan=False)
    results.append(state)
assert len(results) == 3
`;
  const result = runPython(program);
  assert.equal(result.status, 0, result.stderr);
});

test("camera.save refuses a foreign viewport or a document that is not active", () => {
  const result = runPython(`
fixture = Fixture(0)
fixture.app.activeDocument = object()
expect_error(fixture.save, ValueError, "already be active")
assert fixture.camera.reads == []

fixture = Fixture(0)
object.__setattr__(fixture.viewport, "parentDocument", object())
expect_error(fixture.save, ValueError, "does not belong")
assert fixture.camera.reads == []
`);
  assert.equal(result.status, 0, result.stderr);
});

test("camera.save rejects unsupported or non-restorable SDK camera values", () => {
  const result = runPython(`
fixture = Fixture(99)
expect_error(fixture.save, ValueError, "Unsupported camera type")

fixture = Fixture(0, extents=(float("nan"), 12))
expect_error(fixture.save, ValueError, "positive finite")

fixture = Fixture(0, extents=(30, 0))
expect_error(fixture.save, ValueError, "positive finite")

fixture = Fixture(1, angle=float("inf"))
expect_error(fixture.save, ValueError, "finite value")

fixture = Fixture(2, angle=math.pi)
expect_error(fixture.save, ValueError, "finite value")

fixture = Fixture(1)
fixture.camera._eye.x = float("nan")
expect_error(fixture.save, ValueError, "coordinates must be finite")
`);
  assert.equal(result.status, 0, result.stderr);
});

test("camera.save preserves unsaved-document identity and extents SDK failures", () => {
  const result = runPython(`
fixture = Fixture(0)
fixture.doc.dataFile = None
assert fixture.save()["state"]["document"]["dataFileId"] is None

fixture = Fixture(0)
fixture.camera.getExtents = lambda: (False, 30, 12)
expect_error(fixture.save, RuntimeError, "Read camera extents failed")

del Camera.getExtents
fixture = Fixture(0)
expect_error(fixture.save, ValueError, "lacks Camera.getExtents")
`);
  assert.equal(result.status, 0, result.stderr);
});

test("source has no document save or viewport mutation path", () => {
  assert.doesNotMatch(source, /\.save\s*\(|\.activate\s*\(|\.camera\s*=/);
  assert.doesNotMatch(source, /DataFileFolderProject|DesignProductType/);
});
