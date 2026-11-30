import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import path from "node:path";
import test from "node:test";
import type { DocumentPin, JsonValue } from "../src/contracts";
import { createCadRuntime, loadCadMethodModules } from "../src/cad";
import { createPythonAdmission } from "../src/python";
import { preparePinnedPython } from "../src/runtime/python";

type CameraSetFixture = {
  document: DocumentPin;
  orthographic: Record<string, JsonValue>;
  perspective: Record<string, JsonValue>;
};

const root = process.cwd();
const modules = loadCadMethodModules(
  path.resolve(__dirname, "../src/cad/methods")
);
const method = modules.find(
  (candidate) => candidate.operation === "camera.set"
);
assert.ok(method);
const fixture = JSON.parse(
  readFileSync(path.join(root, "tests/fixtures/cad-camera-set.json"), "utf8")
) as CameraSetFixture;
const runtime = createCadRuntime({ sourceRoot: root, methods: [method] });
const prepare = (data: JsonValue, document: DocumentPin = fixture.document) =>
  runtime.prepare({
    operation: "camera.set",
    data,
    document,
    requestId: "camera-set-offline",
  });

test("camera.set selects a Native envelope without caller-result lookup", async () => {
  const prepared = prepare({
    projection: "orthographic",
    extents: ["300 mm", "200 mm"],
  });
  assert.equal(prepared.request.resultMode, "none");
  assert.match(prepared.request.code, /print\(json\.dumps\(/);
  assert.match(
    prepared.request.code,
    /def _camera_set_commit_without_finish\(/
  );
  assert.match(
    prepared.request.code,
    /_camera_set_commit_without_finish\(viewport, doc, before, prepared, _camera_set_apply_orthographic\)/
  );
  assert.doesNotMatch(
    prepared.request.code,
    /def _camera_set_commit\(|def _camera_set_finish_(?:fit|orientation)\(/
  );
  assert.doesNotMatch(
    prepared.request.code,
    /_camera_set_finish_(?:fit|orientation)|, finish, view, fit/
  );
  assert.match(prepared.request.code, /_restore_camera_apply\(/);
  assert.match(
    prepared.request.code,
    /_restore_camera_validate\(doc, before\)/
  );

  const native = preparePinnedPython(
    prepared.request.code,
    prepared.request.document,
    prepared.request.resultMode
  );
  assert.doesNotMatch(
    native.code,
    /str\(_swarm_scope\["_mcp_result"\]\) if _swarm_scope\.get\("_mcp_result"\)/
  );
  assert.doesNotMatch(native.code, /_swarm_scope\.get\("_mcp_result"\)/);
  assert.match(native.code, /def _camera_set_commit_without_finish\(/);
  assert.doesNotMatch(
    native.code,
    /def _camera_set_commit\(|def _camera_set_finish_(?:fit|orientation)\(/
  );
  assert.doesNotMatch(
    native.code,
    /_camera_set_finish_(?:fit|orientation)|, finish, view, fit/
  );
  assert.match(native.code, /"returnValue": None/);
  assert.match(native.code, /_mcp_result = _swarm_json\.dumps\(/);
  assert.match(native.code, /_swarm_assert_target\(\)/);
  assert.match(native.code, /DOCUMENT_IDENTITY_MISMATCH/);

  const admission = createPythonAdmission({
    typingRoot: path.resolve("runtime/python/typing"),
  });
  await admission.check(admission.prepare(native.code));
});

const pythonHarness = (code: string, setup = "") => `
import contextlib, io, json, math, re, sys, types
adsk = types.ModuleType("adsk")
adsk.__path__ = []
adsk.core = types.ModuleType("adsk.core")
adsk.fusion = types.ModuleType("adsk.fusion")
adsk.core.CameraTypes = types.SimpleNamespace(
    OrthographicCameraType=0,
    PerspectiveCameraType=1,
    PerspectiveWithOrthoFacesCameraType=2,
)
adsk.core.ViewOrientations = types.SimpleNamespace(
    FrontViewOrientation=10,
    BackViewOrientation=11,
    TopViewOrientation=12,
    BottomViewOrientation=13,
    LeftViewOrientation=14,
    RightViewOrientation=15,
    IsoTopLeftViewOrientation=16,
    IsoTopRightViewOrientation=17,
    IsoBottomLeftViewOrientation=18,
    IsoBottomRightViewOrientation=19,
)
class Point:
    def __init__(self, x, y, z):
        self.x, self.y, self.z = x, y, z
    @staticmethod
    def create(x, y, z):
        return Point(x, y, z)
adsk.core.Point3D = Point
adsk.core.Vector3D = Point
sys.modules.update({
    "adsk": adsk,
    "adsk.core": adsk.core,
    "adsk.fusion": adsk.fusion,
})
events = []
class Camera:
    def __init__(self):
        self._camera_type = 0
        self._eye = Point(10, 0, 0)
        self._target = Point(0, 0, 0)
        self._up = Point(0, 0, 1)
        self._extents = [20, 15]
        self._angle = 0.7
        self._fit = False
        self._smooth = False
        self._view = None
    @property
    def cameraType(self):
        return self._camera_type
    @cameraType.setter
    def cameraType(self, value):
        events.append("projection:" + str(value))
        self._camera_type = value
    @property
    def eye(self):
        return self._eye
    @eye.setter
    def eye(self, value):
        events.append("eye:" + ",".join(str(v) for v in (value.x, value.y, value.z)))
        self._eye = value
    @property
    def target(self):
        return self._target
    @target.setter
    def target(self, value):
        events.append("target:" + ",".join(str(v) for v in (value.x, value.y, value.z)))
        self._target = value
    @property
    def upVector(self):
        return self._up
    @upVector.setter
    def upVector(self, value):
        events.append("up")
        self._up = value
    @property
    def perspectiveAngle(self):
        if self._camera_type == 0:
            raise RuntimeError("perspectiveAngle is invalid for orthographic camera")
        return self._angle
    @perspectiveAngle.setter
    def perspectiveAngle(self, value):
        if self._camera_type == 0:
            raise RuntimeError("perspectiveAngle is invalid for orthographic camera")
        events.append("fov:" + str(value))
        self._angle = value
        self._eye = Point(100, 100, 100)
        self._target = Point(1, 1, 1)
    @property
    def isFitView(self):
        return self._fit
    @isFitView.setter
    def isFitView(self, value):
        events.append("fit:" + str(value))
        self._fit = value
    @property
    def isSmoothTransition(self):
        return self._smooth
    @isSmoothTransition.setter
    def isSmoothTransition(self, value):
        events.append("smooth:" + str(value))
        self._smooth = value
    @property
    def viewOrientation(self):
        return self._view
    @viewOrientation.setter
    def viewOrientation(self, value):
        events.append("orientation:" + str(value))
        self._view = value
    def getExtents(self):
        if self._camera_type != 0:
            raise AssertionError("getExtents is orthographic-only")
        return (True, *self._extents)
    def setExtents(self, width, height):
        if self._camera_type != 0:
            raise AssertionError("setExtents is orthographic-only")
        events.append("extents:" + str(width) + "," + str(height))
        self._extents = [width, height]
        self._eye = Point(200, 200, 200)
        return True
class Viewport:
    def __init__(self, doc, camera):
        self.parentDocument = doc
        self._camera = camera
        self.writes = 0
        self.fail_write_at = None
    @property
    def camera(self):
        return self._camera
    @camera.setter
    def camera(self, value):
        self.writes += 1
        events.append("viewport:" + str(self.writes))
        if self.writes == self.fail_write_at:
            raise RuntimeError("Injected viewport assignment failure")
        self._camera = value
class UnitsManager:
    def _value(self, expression):
        match = re.fullmatch(r"\\s*([+-]?(?:\\d+(?:\\.\\d*)?|\\.\\d+))\\s*(mm|cm|m|in|deg|rad)?\\s*", expression)
        if not match:
            return None, None
        value = float(match.group(1))
        unit = match.group(2)
        return value, unit
    def isValidExpression(self, expression, units):
        value, unit = self._value(expression)
        if value is None:
            return False
        if units == "cm/cm":
            return unit is None
        if units == "cm":
            return unit in ("mm", "cm", "m", "in")
        if units == "rad":
            return unit in ("deg", "rad")
        return False
    def evaluateExpression(self, expression, units):
        value, unit = self._value(expression)
        if units == "cm":
            return value * {"mm": 0.1, "cm": 1, "m": 100, "in": 2.54}[unit]
        if units == "rad":
            return value * (math.pi / 180 if unit == "deg" else 1)
        raise ValueError(units)
class Design:
    def __init__(self, doc):
        self.parentDocument = doc
        self.rootComponent = object()
        self.unitsManager = UnitsManager()
    @staticmethod
    def cast(value):
        return value
adsk.fusion.Design = Design
class Products:
    def itemByProductType(self, name):
        return design if name == "DesignProductType" else None
class Document:
    name = ${JSON.stringify(fixture.document.name)}
    creationId = ${JSON.stringify(fixture.document.creationId)}
    dataFile = None
    isValid = True
    allDocumentReferences = types.SimpleNamespace(count=0)
    def __init__(self):
        self.products = Products()
class Documents:
    count = 1
    def item(self, index):
        if index != 0:
            raise IndexError(index)
        return doc
doc = Document()
design = Design(doc)
camera = Camera()
viewport = Viewport(doc, camera)
app = types.SimpleNamespace(
    documents=Documents(),
    activeDocument=doc,
    activeViewport=viewport,
)
adsk.core.Application = types.SimpleNamespace(get=lambda: app)
${setup}
program = ${JSON.stringify(code)}
captured = io.StringIO()
try:
    with contextlib.redirect_stdout(captured):
        exec(compile(program, "<camera-set>", "exec"), {})
    outcome = {"result": json.loads(captured.getvalue())}
except Exception as error:
    outcome = {"errorType": type(error).__name__, "error": str(error)}
outcome["writes"] = viewport.writes
outcome["events"] = events
outcome["camera"] = {
    "cameraType": camera.cameraType,
    "eye": [camera.eye.x, camera.eye.y, camera.eye.z],
    "target": [camera.target.x, camera.target.y, camera.target.z],
    "up": [camera.upVector.x, camera.upVector.y, camera.upVector.z],
    "fit": camera.isFitView,
    "orientation": camera.viewOrientation,
}
if camera.cameraType == 0:
    outcome["camera"]["extents"] = camera.getExtents()[1:]
else:
    outcome["camera"]["perspectiveAngle"] = camera.perspectiveAngle
print(json.dumps(outcome, allow_nan=False))
`;

const runPython = (code: string, setup = "") =>
  spawnSync("python3", ["-I", "-S", "-B", "-c", pythonHarness(code, setup)], {
    encoding: "utf8",
  });

const pythonFunction = (source: string, name: string) => {
  const lines = source.split("\n");
  const start = lines.findIndex((line) => line.startsWith(`def ${name}(`));
  assert.notEqual(start, -1, `missing Python function ${name}`);
  let end = start + 1;
  while (
    end < lines.length &&
    !lines[end]!.startsWith("def ") &&
    !lines[end]!.startsWith("class ") &&
    !lines[end]!.startsWith("import ") &&
    !lines[end]!.startsWith("from ")
  )
    end += 1;
  return lines.slice(start, end).join("\n");
};

test("camera.set specializes its source closure to the concrete request", () => {
  const perspective = prepare(fixture.perspective);
  const code = perspective.request.code;
  assert.deepEqual(perspective.request.document, fixture.document);
  assert.equal(
    perspective.artifact.sha256,
    createHash("sha256").update(code).digest("hex")
  );
  assert.ok(code.includes("def _camera_set_apply_perspective("));
  assert.ok(code.includes("def _camera_set_point("));
  assert.ok(code.includes("def _cad_document_pin_fields("));
  assert.ok(code.includes("def _cad_document_target_identity("));
  assert.ok(
    code.includes(
      `cad_document_name, cad_document_creation_id = _cad_document_pin_fields(${JSON.stringify(fixture.document)})`
    )
  );
  assert.ok(
    code.includes(
      "app.documents.item(index) for index in range(app.documents.count)"
    )
  );
  assert.ok(code.includes("import adsk.fusion as _cad_document_fusion"));
  assert.ok(!code.includes("_CAD_FUSION"));
  assert.ok(code.includes("from collections.abc import Callable"));
  assert.ok(code.includes("class _CadProducts(_CAD_PROTOCOL):"));
  assert.ok(!code.includes("def _camera_set_apply_orthographic("));
  for (const unused of [
    "def _cad_document_target(",
    "def _cad_document_pin_names(",
    "def _cad_document_pin_identity(",
    "_cad_document_pin_validate_file_id",
    "_cad_document_pin_validate_version",
    "_cad_document_pin_verify_file_id",
    "_cad_document_pin_verify_version",
    "cad_document_pin,",
    'request["document"]',
    "_CadApplication",
    "_CadDataFile",
    "_CadPinFile",
    "_CadPinVersion",
    "versionNumber",
  ])
    assert.ok(!code.includes(unused), unused);
  assert.ok(code.includes("dataFileId"));
  assert.ok(!code.includes("def _camera_set_finish_orientation("));
  assert.ok(code.includes("prepared = _restore_camera_validate(doc, state)"));
  assert.ok(!code.includes("def _camera_set_prepare_pose("));
  assert.ok(!code.includes("ViewOrientations"));
  const perspectiveWrapper = code.slice(code.indexOf("\nrequest = "));
  assert.equal(
    perspectiveWrapper.match(
      /prepared = _restore_camera_validate\(doc, state\)/g
    )?.length,
    1
  );
  assert.ok(
    perspectiveWrapper.indexOf(
      "prepared = _restore_camera_validate(doc, state)"
    ) < perspectiveWrapper.indexOf("_camera_set_commit")
  );
  for (const redundantValidation of [
    'if "perspectiveAngle" not in state:',
    'if "extents" in data:',
    'angle = state["perspectiveAngle"]',
    "type(angle) not in (int, float)",
    "_restore_math.isfinite(angle)",
  ])
    assert.ok(
      !perspectiveWrapper.includes(redundantValidation),
      redundantValidation
    );
  for (const unrelated of [
    "_CadQueryContext",
    "_entity_query",
    "def camera_restore(",
    "def camera_save(",
    "_io_camera",
    "class CadContext",
  ])
    assert.ok(!code.includes(unrelated), unrelated);
  const perspectiveApply = pythonFunction(
    code,
    "_camera_set_apply_perspective"
  );
  assert.ok(!perspectiveApply.includes("OrthographicCameraType"));
  assert.ok(!perspectiveApply.includes("setExtents"));

  const fitOnly = prepare({ fit: true }).request.code;
  assert.ok(fitOnly.includes("def _camera_set_apply_orthographic("));
  assert.ok(fitOnly.includes("def _camera_set_apply_perspective("));
  assert.ok(fitOnly.includes("def _camera_set_finish_fit("));
  assert.ok(!fitOnly.includes("def _camera_set_finish_orientation("));
  assert.ok(!fitOnly.includes("def _camera_set_expression("));
  assert.ok(!fitOnly.includes("def _camera_set_point("));
  assert.ok(!fitOnly.includes("_camera_set_math"));
  assert.ok(!fitOnly.includes("_CadQueryContext"));

  const orientation = prepare(fixture.orthographic).request.code;
  assert.ok(orientation.includes("def _camera_set_apply_orthographic("));
  assert.ok(orientation.includes("def _camera_set_apply_perspective("));
  assert.ok(orientation.includes("def _camera_set_finish_orientation("));
  assert.ok(!orientation.includes("def _camera_set_finish_fit("));
  assert.ok(orientation.includes("ViewOrientations.FrontViewOrientation"));
  assert.ok(!orientation.includes("_CadQueryContext"));
  assert.ok(!orientation.includes("def camera_restore("));
  assert.ok(
    orientation.includes('if state["cameraType"] == "OrthographicCameraType":')
  );
  const orthographicApply = pythonFunction(
    orientation,
    "_camera_set_apply_orthographic"
  );
  assert.ok(!orthographicApply.includes("perspectiveAngle"));
  assert.ok(!orthographicApply.includes("PerspectiveCameraType"));

  const extentsOnly = prepare({
    extents: ["300 mm", "200 mm"],
  }).request.code;
  assert.ok(extentsOnly.includes("def _camera_set_apply_orthographic("));
  assert.ok(extentsOnly.includes("def _camera_set_apply_perspective("));
  assert.ok(!extentsOnly.includes("def _camera_set_point("));
  assert.ok(!extentsOnly.includes("def _camera_set_angle("));
  assert.ok(!extentsOnly.includes("ViewOrientations"));
});

test("camera.set reuses the canonical typing.cast import", () => {
  const code = prepare(fixture.perspective).request.code;
  assert.deepEqual(
    code.match(/^from typing import cast(?: as [A-Za-z_]\w*)?$/gm) ?? [],
    ["from typing import cast as _cad_document_cast"]
  );
  assert.ok(code.includes("cast = _cad_document_cast"));
});

test("camera.set reuses the canonical math import and rejects non-finite expressions", () => {
  const code = prepare({ perspectiveAngle: "50 deg" }).request.code;
  assert.deepEqual(code.match(/^import math as _[A-Za-z_]\w*$/gm) ?? [], [
    "import math as _restore_math",
  ]);
  assert.ok(code.includes("_restore_math.isfinite(value)"));
  assert.ok(!code.includes("_camera_set_math"));

  const invalid = runPython(
    code,
    'design.unitsManager.evaluateExpression = lambda expression, units: float("inf")'
  );
  assert.equal(invalid.status, 0, invalid.stderr);
  const output = JSON.parse(invalid.stdout) as {
    errorType: string;
    error: string;
    writes: number;
  };
  assert.equal(output.errorType, "ValueError");
  assert.match(output.error, /non-finite/);
  assert.equal(output.writes, 0);
});

test("camera.set emits its known Name/CID pin as a Python literal for every input shape", () => {
  const shapes: JsonValue[] = [
    fixture.orthographic,
    { ...fixture.orthographic, projection: "orthographic" },
    fixture.perspective,
    { perspectiveAngle: "50 deg" },
    { fit: true },
    { extents: ["30 cm", "20 cm"] },
  ];
  const literal = JSON.stringify(fixture.document);
  if (typeof method.roots !== "function")
    throw new Error("camera.set roots must be request-dependent");
  for (const data of shapes) {
    const code = prepare(data).request.code;
    assert.deepEqual(
      code.match(/^from typing import cast(?: as [A-Za-z_]\w*)?$/gm) ?? [],
      ["from typing import cast as _cad_document_cast"]
    );
    assert.ok(code.includes("cast = _cad_document_cast"));
    assert.ok(
      code.includes(`_cad_document_pin_fields(${literal})`),
      JSON.stringify(data)
    );
    assert.ok(
      !code.includes(
        JSON.stringify(JSON.stringify({ data, document: fixture.document }))
      ),
      JSON.stringify(data)
    );
    assert.ok(!code.includes('request["document"]'), JSON.stringify(data));
    assert.ok(!code.includes("_cad_document_pin_names"), JSON.stringify(data));
    assert.ok(
      !code.includes("_cad_document_pin_identity"),
      JSON.stringify(data)
    );
    const roots = method.roots({ data, document: fixture.document });
    assert.ok(roots.includes("_cad_document_cast"));
    assert.ok(roots.includes("adsk"));
    assert.ok(!roots.includes("_cad_document_pin_names"));
  }
});

test("camera.set Name/CID uses the narrow selector annotation contract", () => {
  const code = prepare(fixture.perspective).request.code;
  assert.match(code, /app = adsk\.core\.Application\.get\(\)/);
  assert.match(
    code,
    /doc = _cad_document_cast\("adsk\.core\.Document", pinned_doc\)/
  );
  assert.doesNotMatch(code, /cast\("_CadPinApplication/);
  assert.doesNotMatch(
    code,
    /_CAD_GENERIC|_CAD_TYPEVAR|_CadPinApplicationT|_CadPinDocuments|_CadPinApplication/
  );
});

test("camera.set fileId and version pins retain selector typing and strict admission", async () => {
  const admission = createPythonAdmission({
    typingRoot: path.resolve("runtime/python/typing"),
  });
  for (const document of [
    { ...fixture.document, fileId: "camera-set-file-id" },
    { ...fixture.document, fileId: "camera-set-file-id", version: 7 },
  ]) {
    const code = prepare(fixture.perspective, document).request.code;
    const validation = document.version === undefined ? "file_id" : "version";
    const versionOnlyType =
      document.version === undefined
        ? "versionNumber"
        : "_CadPinVersionDataFile";
    assert.ok(
      code.includes(
        `cad_document_pin: dict[str, object] = ${JSON.stringify(document)}`
      )
    );
    assert.ok(
      code.includes(
        "cad_document_name, cad_document_creation_id = _cad_document_pin_fields(cad_document_pin)"
      )
    );
    assert.ok(!code.includes('request["document"]'));
    assert.ok(!code.includes("_cad_document_pin_names"));
    assert.match(code, /_CAD_TYPEVAR/);
    assert.match(code, /_CadPinApplicationT/);
    assert.doesNotMatch(
      code,
      /class _CadPinDocuments|class _CadPinApplication/
    );
    assert.ok(
      code.includes(
        `_cad_document_pin_validate_${validation}(cad_document_pin)`
      )
    );
    assert.ok(
      code.includes(
        `_cad_document_pin_verify_${validation}(doc, cad_document_pin, cad_document_name)`
      )
    );
    if (document.version === undefined)
      assert.ok(!code.includes(versionOnlyType));
    else assert.ok(code.includes(versionOnlyType));
    await admission.check(admission.prepare(code));
  }
});

test("camera.set passes strict Python admission for each selected projection", async () => {
  const admission = createPythonAdmission({
    typingRoot: path.resolve("runtime/python/typing"),
  });
  for (const data of [
    fixture.orthographic,
    { ...fixture.orthographic, projection: "orthographic" },
    fixture.perspective,
    { perspectiveAngle: "50 deg" },
    { fit: true },
    { extents: ["30 cm", "20 cm"] },
  ])
    await admission.check(admission.prepare(prepare(data).request.code));
});

test("camera.set reads back orientation, projection, pose, and framing", () => {
  const orthographic = prepare(fixture.orthographic);
  const result = runPython(orthographic.request.code);
  assert.equal(result.status, 0, result.stderr);
  const output = JSON.parse(result.stdout) as {
    result: {
      restoreState: Record<string, unknown>;
      state: Record<string, unknown>;
    };
    error?: string;
    writes: number;
    events: string[];
    camera: Record<string, unknown>;
  };
  assert.equal(output.error, undefined, JSON.stringify(output));
  assert.equal(output.writes, 1);
  assert.deepEqual(output.result.restoreState, {
    document: {
      creationId: fixture.document.creationId,
      name: fixture.document.name,
      dataFileId: null,
    },
    eye: [10, 0, 0],
    target: [0, 0, 0],
    up: [0, 0, 1],
    cameraType: "OrthographicCameraType",
    units: "cm",
    extents: [20, 15],
  });
  assert.deepEqual(output.camera, {
    cameraType: 0,
    eye: [10, 0, 0],
    target: [1, 2, 3],
    up: [0, 0, 1],
    fit: true,
    orientation: 10,
    extents: [30, 20],
  });
  assert.equal(
    (output.result.state["document"] as Record<string, unknown>)["creationId"],
    fixture.document.creationId
  );
  assert.deepEqual(output.result.state["extents"], [30, 20]);
  assert.ok(
    output.events.indexOf("extents:30.0,20.0") <
      output.events.indexOf("orientation:10")
  );

  const perspective = prepare(fixture.perspective);
  const changed = runPython(perspective.request.code);
  assert.equal(changed.status, 0, changed.stderr);
  const changedOutput = JSON.parse(changed.stdout) as {
    result: { state: Record<string, unknown> };
    error?: string;
    writes: number;
    events: string[];
    camera: Record<string, unknown>;
  };
  assert.equal(changedOutput.error, undefined, JSON.stringify(changedOutput));
  assert.equal(changedOutput.writes, 2);
  assert.deepEqual(changedOutput.camera, {
    cameraType: 1,
    eye: [12, -9, 10],
    target: [0, 0, 0],
    up: [0, 0, 1],
    fit: false,
    orientation: null,
    perspectiveAngle: Math.PI / 4,
  });
  assert.deepEqual(changedOutput.result.state["eye"], [12, -9, 10]);
  assert.ok(
    changedOutput.events.indexOf("projection:1") <
      changedOutput.events.indexOf("fov:" + Math.PI / 4)
  );
  assert.ok(
    changedOutput.events.indexOf("fov:" + Math.PI / 4) <
      changedOutput.events.indexOf("eye:12.0,-9.0,10.0")
  );
});

test("camera.set preserves the current projection for inputs without projection fields", () => {
  const fitOnly = prepare({ fit: true });
  const orthographic = runPython(fitOnly.request.code);
  assert.equal(orthographic.status, 0, orthographic.stderr);
  const orthographicOutput = JSON.parse(orthographic.stdout) as {
    result: { state: Record<string, unknown> };
    writes: number;
    camera: Record<string, unknown>;
  };
  assert.equal(orthographicOutput.writes, 1);
  assert.equal(orthographicOutput.camera["cameraType"], 0);
  assert.equal(orthographicOutput.camera["fit"], true);
  assert.deepEqual(orthographicOutput.result.state["extents"], [20, 15]);

  const orientationOnly = prepare({ orientation: "top" });
  const orientationResult = runPython(orientationOnly.request.code);
  assert.equal(orientationResult.status, 0, orientationResult.stderr);
  const orientationOutput = JSON.parse(orientationResult.stdout) as {
    result: { state: Record<string, unknown> };
    camera: Record<string, unknown>;
  };
  assert.equal(orientationOutput.camera["orientation"], 12);
  assert.deepEqual(orientationOutput.result.state["extents"], [20, 15]);

  const targetOnly = prepare({
    target: ["0 mm", "10 mm", "0 mm"],
  });
  const perspective = runPython(
    targetOnly.request.code,
    "camera._camera_type = 1"
  );
  assert.equal(perspective.status, 0, perspective.stderr);
  const perspectiveOutput = JSON.parse(perspective.stdout) as {
    result: { state: Record<string, unknown> };
    writes: number;
    camera: Record<string, unknown>;
  };
  assert.equal(perspectiveOutput.writes, 1);
  assert.equal(perspectiveOutput.camera["cameraType"], 1);
  assert.deepEqual(perspectiveOutput.result.state["target"], [0, 1, 0]);
  assert.equal(perspectiveOutput.camera["perspectiveAngle"], 0.7);

  const sameProjection = prepare({ projection: "orthographic" });
  const retainedFraming = runPython(sameProjection.request.code);
  assert.equal(retainedFraming.status, 0, retainedFraming.stderr);
  const retainedOutput = JSON.parse(retainedFraming.stdout) as {
    result: { state: Record<string, unknown> };
    camera: Record<string, unknown>;
  };
  assert.deepEqual(retainedOutput.result.state["extents"], [20, 15]);
  assert.equal(retainedOutput.camera["cameraType"], 0);

  const explicitOrthographic = prepare({
    projection: "orthographic",
    extents: ["300 mm", "200 mm"],
  });
  const setOrthographic = runPython(explicitOrthographic.request.code);
  assert.equal(setOrthographic.status, 0, setOrthographic.stderr);
  const explicitOrthographicOutput = JSON.parse(setOrthographic.stdout) as {
    error?: string;
    result: { state: Record<string, unknown> };
    camera: Record<string, unknown>;
  };
  assert.equal(explicitOrthographicOutput.error, undefined);
  assert.equal(explicitOrthographicOutput.camera["cameraType"], 0);
  assert.deepEqual(
    explicitOrthographicOutput.result.state["extents"],
    [30, 20]
  );

  const explicitPerspective = prepare({ projection: "perspective" });
  const setPerspective = runPython(
    explicitPerspective.request.code,
    "camera._camera_type = 1"
  );
  assert.equal(setPerspective.status, 0, setPerspective.stderr);
  const explicitPerspectiveOutput = JSON.parse(setPerspective.stdout) as {
    error?: string;
    camera: Record<string, unknown>;
  };
  assert.equal(explicitPerspectiveOutput.error, undefined);
  assert.equal(explicitPerspectiveOutput.camera["cameraType"], 1);
  assert.equal(explicitPerspectiveOutput.camera["perspectiveAngle"], 0.7);

  const missingTransitionFraming = prepare({ projection: "perspective" });
  const missingFraming = runPython(missingTransitionFraming.request.code);
  assert.equal(missingFraming.status, 0, missingFraming.stderr);
  const missingOutput = JSON.parse(missingFraming.stdout) as {
    errorType: string;
    error: string;
    writes: number;
  };
  assert.equal(missingOutput.errorType, "ValueError");
  assert.match(missingOutput.error, /requires perspectiveAngle/);
  assert.equal(missingOutput.writes, 0);
});

test("camera.set specializes dynamic framing checks to supplied fields", () => {
  const angleOnly = prepare({ perspectiveAngle: "60 deg" }).request.code;
  const angleOnlyWrapper = angleOnly.slice(angleOnly.indexOf("\nrequest = "));
  assert.ok(
    angleOnlyWrapper.includes(
      'if state["cameraType"] == "OrthographicCameraType":'
    )
  );
  assert.ok(!angleOnlyWrapper.includes('if "perspectiveAngle" not in state:'));
  assert.ok(!angleOnlyWrapper.includes('if "extents" in data:'));
  assert.ok(!angleOnlyWrapper.includes('angle = state["perspectiveAngle"]'));
  assert.ok(!angleOnlyWrapper.includes("_restore_math.isfinite(angle)"));

  const onPerspective = runPython(angleOnly, "camera._camera_type = 1");
  assert.equal(onPerspective.status, 0, onPerspective.stderr);
  const perspectiveOutput = JSON.parse(onPerspective.stdout) as {
    error?: string;
    camera: Record<string, unknown>;
  };
  assert.equal(perspectiveOutput.error, undefined);
  assert.equal(perspectiveOutput.camera["perspectiveAngle"], Math.PI / 3);

  const onOrthographic = runPython(angleOnly);
  assert.equal(onOrthographic.status, 0, onOrthographic.stderr);
  const orthographicOutput = JSON.parse(onOrthographic.stdout) as {
    error: string;
    writes: number;
  };
  assert.match(orthographicOutput.error, /requires perspective projection/);
  assert.equal(orthographicOutput.writes, 0);
});

test("camera.set validates pose before mutation and rolls back failed assignment", () => {
  const invalid = prepare({
    extents: ["30 cm", "20 cm"],
    up: [1, 0, 0],
  });
  const rejected = runPython(invalid.request.code);
  assert.equal(rejected.status, 0, rejected.stderr);
  const rejectedOutput = JSON.parse(rejected.stdout) as {
    errorType: string;
    error: string;
    writes: number;
    events: string[];
    camera: Record<string, unknown>;
  };
  assert.equal(rejectedOutput.errorType, "ValueError");
  assert.match(rejectedOutput.error, /parallel/);
  assert.equal(rejectedOutput.writes, 0);
  assert.deepEqual(rejectedOutput.camera, {
    cameraType: 0,
    eye: [10, 0, 0],
    target: [0, 0, 0],
    up: [0, 0, 1],
    fit: false,
    orientation: null,
    extents: [20, 15],
  });

  const badExtents = prepare({ extents: ["0 cm", "20 cm"] });
  const rejectedExtents = runPython(badExtents.request.code);
  assert.equal(rejectedExtents.status, 0, rejectedExtents.stderr);
  const rejectedExtentsOutput = JSON.parse(rejectedExtents.stdout) as {
    errorType: string;
    error: string;
    writes: number;
  };
  assert.equal(rejectedExtentsOutput.errorType, "ValueError");
  assert.match(rejectedExtentsOutput.error, /positive/);
  assert.equal(rejectedExtentsOutput.writes, 0);

  const badAngle = prepare({
    projection: "perspective",
    perspectiveAngle: "180 deg",
  });
  const rejectedAngle = runPython(badAngle.request.code);
  assert.equal(rejectedAngle.status, 0, rejectedAngle.stderr);
  const rejectedAngleOutput = JSON.parse(rejectedAngle.stdout) as {
    errorType: string;
    error: string;
    writes: number;
  };
  assert.equal(rejectedAngleOutput.errorType, "ValueError");
  assert.match(rejectedAngleOutput.error, /Perspective angle/);
  assert.equal(rejectedAngleOutput.writes, 0);

  const incompatible = prepare({ extents: ["30 cm", "20 cm"] });
  const perspectiveMismatch = runPython(
    incompatible.request.code,
    "camera._camera_type = 1"
  );
  assert.equal(perspectiveMismatch.status, 0, perspectiveMismatch.stderr);
  const mismatchOutput = JSON.parse(perspectiveMismatch.stdout) as {
    errorType: string;
    error: string;
    writes: number;
  };
  assert.equal(mismatchOutput.errorType, "ValueError");
  assert.match(
    mismatchOutput.error,
    /extents requires orthographic projection/
  );
  assert.equal(mismatchOutput.writes, 0);

  const projection = prepare({
    projection: "perspective",
    perspectiveAngle: "45 deg",
    eye: ["120 mm", "-90 mm", "100 mm"],
    target: ["0 mm", "0 mm", "0 mm"],
    up: [0, 0, 1],
  });
  assert.ok(
    projection.request.code.includes("def _camera_set_commit_without_finish(")
  );
  const failed = runPython(
    projection.request.code,
    "viewport.fail_write_at = 2"
  );
  assert.equal(failed.status, 0, failed.stderr);
  const failedOutput = JSON.parse(failed.stdout) as {
    errorType: string;
    error: string;
    writes: number;
    camera: Record<string, unknown>;
  };
  assert.equal(failedOutput.errorType, "RuntimeError");
  assert.match(failedOutput.error, /Injected viewport assignment failure/);
  assert.deepEqual(failedOutput.camera, {
    cameraType: 0,
    eye: [10, 0, 0],
    target: [0, 0, 0],
    up: [0, 0, 1],
    fit: false,
    orientation: null,
    extents: [20, 15],
  });
});
