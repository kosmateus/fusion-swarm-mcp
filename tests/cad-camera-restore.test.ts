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

type CameraSnapshot = Record<string, JsonValue> & {
  document: {
    creationId: string;
    name: string;
    dataFileId: string | null;
  };
  eye: number[];
  target: number[];
  up: number[];
  cameraType: string;
  units: string;
  extents?: number[];
  perspectiveAngle?: number;
};

const root = process.cwd();
const modules = loadCadMethodModules(
  path.resolve(__dirname, "../src/cad/methods")
);
const method = modules.find(
  (candidate) => candidate.operation === "camera.restore"
);
assert.ok(method);
const pin: DocumentPin = {
  name: "Camera restore fixture",
  creationId: "camera-restore-creation",
};
const snapshot = JSON.parse(
  readFileSync(
    path.join(root, "tests/fixtures/cad-camera-restore.json"),
    "utf8"
  )
) as CameraSnapshot;
const runtime = createCadRuntime({ sourceRoot: root, methods: [method] });

const prepare = (
  state: CameraSnapshot = snapshot,
  document: DocumentPin = pin
) =>
  runtime.prepare({
    operation: "camera.restore",
    data: { state },
    document,
    requestId: "camera-restore-offline",
  });

const wrapperData = (code: string): Record<string, unknown> => {
  const line = code
    .split("\n")
    .find((candidate) => candidate.startsWith("data = cast("));
  assert.ok(line);
  const start = line.indexOf("json.loads(") + "json.loads(".length;
  return JSON.parse(JSON.parse(line.slice(start, -2))) as Record<
    string,
    unknown
  >;
};

const pythonHarness = (
  code: string,
  setup = "",
  document: DocumentPin = pin
) => {
  const dataFile =
    document.fileId === undefined
      ? "None"
      : `types.SimpleNamespace(id=${JSON.stringify(document.fileId)}, versionNumber=${document.version ?? 7})`;
  return `
import contextlib, copy, io, json, math, sys, types
adsk = types.ModuleType("adsk")
adsk.__path__ = []
adsk.core = types.ModuleType("adsk.core")
adsk.core.CameraTypes = types.SimpleNamespace(
    OrthographicCameraType=0,
    PerspectiveCameraType=1,
    PerspectiveWithOrthoFacesCameraType=2,
)
class Point:
    def __init__(self, x, y, z):
        self.x, self.y, self.z = x, y, z
    @staticmethod
    def create(x, y, z):
        return Point(x, y, z)
adsk.core.Point3D = Point
adsk.core.Vector3D = Point
sys.modules.update({"adsk": adsk, "adsk.core": adsk.core})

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
        self.forbid_same_projection = False
    @property
    def cameraType(self):
        return self._camera_type
    @cameraType.setter
    def cameraType(self, value):
        events.append("projection:" + str(value))
        if self.forbid_same_projection and self._camera_type == value:
            raise AssertionError("settled projection must not be reassigned")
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

class Document:
    name = ${JSON.stringify(document.name)}
    creationId = ${JSON.stringify(document.creationId)}
    dataFile = ${dataFile}
    allDocumentReferences = types.SimpleNamespace(count=0)
class Documents:
    count = 1
    def item(self, index):
        if index != 0:
            raise IndexError(index)
        return doc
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

doc = Document()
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
        exec(compile(program, "<camera-restore>", "exec"), {})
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
}
if camera.cameraType == 0:
    outcome["camera"]["extents"] = camera.getExtents()[1:]
else:
    outcome["camera"]["perspectiveAngle"] = camera.perspectiveAngle
print(json.dumps(outcome, allow_nan=False))
`;
};

const runPython = (code: string, setup = "", document: DocumentPin = pin) =>
  spawnSync(
    "python3",
    ["-I", "-S", "-B", "-c", pythonHarness(code, setup, document)],
    {
      encoding: "utf8",
    }
  );

test("camera.restore compiles only its registered closure and exact document pin", () => {
  const prepared = prepare();
  const code = prepared.request.code;
  assert.deepEqual(prepared.request.document, pin);
  assert.equal(
    prepared.artifact.sha256,
    createHash("sha256").update(code).digest("hex")
  );
  for (const expected of [
    "def camera_restore(",
    "def _restore_camera_apply(",
    "def _restore_camera_validate(",
    "def _cad_document_target_identity(",
    "camera rollback also failed",
    '"dataFileId": data_file.id if data_file else None',
  ])
    assert.ok(code.includes(expected), expected);
  assert.doesNotMatch(code, /def _cad_document_target\(/);
  for (const unrelated of [
    "camera_set",
    "camera_save",
    "_io_camera",
    "class CadContext",
    "DataFileFolderProject",
    "from fmcad",
  ])
    assert.ok(!code.includes(unrelated), unrelated);
  const result = runPython(code);
  assert.equal(result.status, 0, result.stderr);
  assert.equal(JSON.parse(result.stdout).error, undefined);

  const wrongPin = runPython(code, 'doc.creationId = "different-creation"');
  assert.equal(wrongPin.status, 0, wrongPin.stderr);
  const wrongPinOutput = JSON.parse(wrongPin.stdout) as {
    error: string;
    writes: number;
    events: string[];
  };
  assert.match(wrongPinOutput.error, /doc-id mismatch/);
  assert.equal(wrongPinOutput.writes, 0);
  assert.deepEqual(wrongPinOutput.events, []);
});

test("camera.restore requests no caller result and keeps its Native envelope", async () => {
  const admission = createPythonAdmission({
    typingRoot: path.resolve(root, "runtime/python/typing"),
  });
  const documents: readonly DocumentPin[] = [
    pin,
    { ...pin, fileId: "camera-file" },
    { ...pin, fileId: "camera-file", version: 7 },
  ];
  for (const document of documents) {
    const prepared = prepare(snapshot, document);
    const native = preparePinnedPython(
      prepared.request.code,
      prepared.request.document,
      prepared.request.resultMode
    ).code;
    const certificate = await admission.check(admission.prepare(native));

    assert.match(native, /"returnValue": None\}\)/);
    assert.match(native, /"swarmSourceHash": "[a-f0-9]{64}"/);
    assert.match(native, /"pid": _swarm_os\.getpid\(\)/);
    const receiptDocument = {
      name: document.name,
      creationId: document.creationId,
      ...(document.fileId === undefined ? {} : { fileId: document.fileId }),
      ...(document.version === undefined ? {} : { version: document.version }),
    };
    const receiptLiteral = `{${Object.entries(receiptDocument)
      .map(([key, value]) => `${JSON.stringify(key)}: ${JSON.stringify(value)}`)
      .join(", ")}}`;
    assert.ok(native.includes(`"document": ${receiptLiteral}`));
    assert.doesNotMatch(native, /_swarm_scope(?:\.get|\[).*_mcp_result/);
    assert.doesNotMatch(native, /str\(_swarm_scope/);
    assert.equal(prepared.request.resultMode, "none");
    assert.equal(certificate.report.status, "passed");
    certificate.fence(native);
  }
});

test("camera.restore pin literal ignores DocumentPin.toJSON additions", () => {
  class PinWithToJSON {
    readonly name = pin.name;
    readonly creationId = pin.creationId;

    toJSON() {
      return {
        name: this.name,
        creationId: this.creationId,
        fileId: null,
      };
    }
  }

  const document = new PinWithToJSON() as DocumentPin;
  const code = prepare(snapshot, document).request.code;
  const pinLiteral = JSON.stringify({
    name: document.name,
    creationId: document.creationId,
  });
  assert.ok(
    code.includes(
      `cad_document_name, cad_document_creation_id = _cad_document_pin_fields(${pinLiteral})`
    )
  );
  assert.doesNotMatch(code, /"fileId":null/);
  const result = runPython(code, "", document);
  assert.equal(result.status, 0, result.stderr);
});

test("camera.restore decodes the data object without a request envelope", () => {
  const code = prepare().request.code;
  assert.match(code, /^data = cast\("dict\[str, object\]", json\.loads\(/m);
  assert.doesNotMatch(code, /request = cast\(/);
  assert.doesNotMatch(code, /request\["data"\]/);
  assert.deepEqual(Object.keys(wrapperData(code)), ["state"]);
});

test("camera.restore emits only the selector and typing closure for each pin", async () => {
  const admission = createPythonAdmission({
    typingRoot: path.resolve(root, "runtime/python/typing"),
  });
  const pins: readonly {
    readonly document: DocumentPin;
    readonly required: readonly string[];
    readonly absent: RegExp;
  }[] = [
    {
      document: { ...pin, name: 'Śruba "górna" \\ łuk' },
      required: [
        "document.name must be explicit",
        "document.creationId must be an exact identity",
        "app = adsk.core.Application.get()",
        'cast("adsk.core.Document", doc)',
        `cad_document_name, cad_document_creation_id = _cad_document_pin_fields(${JSON.stringify({ ...pin, name: 'Śruba "górna" \\ łuk' })})`,
        "_cad_document_target_identity([app.documents.item(index) for index in range(app.documents.count)",
      ],
      absent:
        /\b(?:fileId|version|versionNumber)\b|\bpin_app\b|\bcad_document_pin\b|_cad_document_pin_names|_cad_document_pin_identity|_cad_document_pin_(?:validate|verify)_(?:file_id|version)|_cad_document_cast|isinstance\(pin, dict\)|_CadPin(?:File|Version)|_CAD_(?:FUSION|GENERIC|TYPEVAR)|_CadPin(?:DocumentT|ApplicationT|Documents|Application)|adsk\.fusion|request\["document"\]/,
    },
    {
      document: { ...pin, fileId: "camera-file" },
      required: [
        "document.fileId must be an exact identity",
        "doc-file-id mismatch",
        "_CadPinFileDataFile",
        "_CadPinFileIdDocument",
        "app = adsk.core.Application.get()",
        "_cad_document_target_identity([app.documents.item(index) for index in range(app.documents.count)",
        `pin: dict[str, object] = ${JSON.stringify({ ...pin, fileId: "camera-file" })}`,
        "_cad_document_pin_fields(pin)",
        "_cad_document_pin_validate_file_id(pin)",
        "_cad_document_pin_verify_file_id(doc, pin, cad_document_name)",
      ],
      absent:
        /\b(?:document\.version|versionNumber)\b|pin_app = cast\("_CadPinApplication|cast\("adsk\.core\.Document", doc\)|_cad_document_pin_names|_cad_document_pin_identity|_cad_document_pin_(?:validate|verify)_version|_cad_document_cast|isinstance\(pin, dict\)|_CadPinVersion|_CAD_FUSION|adsk\.fusion|request\["document"\]/,
    },
    {
      document: { ...pin, fileId: "camera-file", version: 7 },
      required: [
        "document.version requires a file pin and positive integer",
        "doc-file-id mismatch",
        "document.version mismatch",
        "versionNumber",
        "_CadPinVersionDataFile",
        "_CadPinVersionDocument",
        "app = adsk.core.Application.get()",
        "_cad_document_target_identity([app.documents.item(index) for index in range(app.documents.count)",
        `pin: dict[str, object] = ${JSON.stringify({ ...pin, fileId: "camera-file", version: 7 })}`,
        "_cad_document_pin_fields(pin)",
        "_cad_document_pin_validate_version(pin)",
        "_cad_document_pin_verify_version(doc, pin, cad_document_name)",
      ],
      absent:
        /pin_app = cast\("_CadPinApplication|cast\("adsk\.core\.Document", doc\)|_cad_document_pin_names|_cad_document_pin_identity|_cad_document_pin_(?:validate|verify)_file_id|_cad_document_cast|isinstance\(pin, dict\)|_CadPinFileIdDocument|_CAD_FUSION|adsk\.fusion|request\["document"\]/,
    },
  ];

  for (const { document, required, absent } of pins) {
    assert.ok(document.creationId);
    const code = prepare(
      {
        ...snapshot,
        document: {
          creationId: document.creationId,
          name: document.name,
          dataFileId: document.fileId ?? null,
        },
      },
      document
    ).request.code;
    const data = wrapperData(code);
    assert.deepEqual(Object.keys(data), ["state"]);
    for (const expected of [
      ...required,
      '"dataFileId": data_file.id if data_file else None',
    ])
      assert.ok(code.includes(expected), expected);
    assert.doesNotMatch(code, absent);
    assert.doesNotMatch(code, /def _cad_document_target\(/);
    await admission.check(admission.prepare(code));

    const execution = runPython(code, "", document);
    assert.equal(execution.status, 0, execution.stderr);
    const output = JSON.parse(execution.stdout) as {
      result: {
        restoreState: { document: Record<string, unknown> };
        state: { document: Record<string, unknown> };
      };
    };
    assert.equal(
      output.result.restoreState.document["dataFileId"],
      document.fileId ?? null
    );
    assert.equal(
      output.result.state.document["dataFileId"],
      document.fileId ?? null
    );
  }
});

test("camera.restore reads back framing and commits projection before explicit pose", () => {
  const prepared = prepare();
  const result = runPython(
    prepared.request.code,
    "camera.forbid_same_projection = True"
  );
  assert.equal(result.status, 0, result.stderr);
  const output = JSON.parse(result.stdout) as {
    result: {
      restoreState: Record<string, unknown>;
      state: Record<string, unknown>;
    };
    writes: number;
    events: string[];
    camera: Record<string, unknown>;
  };
  assert.equal(output.writes, 1);
  assert.deepEqual(output.result.restoreState, {
    document: {
      creationId: pin.creationId,
      name: pin.name,
      dataFileId: null,
    },
    eye: [10, 0, 0],
    target: [0, 0, 0],
    up: [0, 0, 1],
    cameraType: "OrthographicCameraType",
    units: "cm",
    extents: [20, 15],
  });
  assert.deepEqual(output.result.state, snapshot);
  assert.deepEqual(output.camera, {
    cameraType: 0,
    eye: snapshot.eye,
    target: snapshot.target,
    up: snapshot.up,
    extents: snapshot.extents,
  });
  assert.ok(
    output.events.indexOf("extents:30.0,12.0") <
      output.events.indexOf("target:1.0,0.6,0.5")
  );
  assert.ok(
    output.events.indexOf("target:1.0,0.6,0.5") <
      output.events.indexOf("eye:8.0,6.0,5.0")
  );

  const perspective: CameraSnapshot = {
    ...snapshot,
    cameraType: "PerspectiveCameraType",
    perspectiveAngle: 0.7,
  };
  delete perspective.extents;
  const projectionChange = prepare(perspective);
  const changed = runPython(projectionChange.request.code);
  assert.equal(changed.status, 0, changed.stderr);
  const changedOutput = JSON.parse(changed.stdout) as {
    result: { state: Record<string, unknown> };
    writes: number;
    events: string[];
    camera: Record<string, unknown>;
  };
  assert.equal(changedOutput.writes, 2);
  assert.deepEqual(changedOutput.result.state, perspective);
  assert.deepEqual(changedOutput.camera, {
    cameraType: 1,
    eye: perspective.eye,
    target: perspective.target,
    up: perspective.up,
    perspectiveAngle: perspective.perspectiveAngle,
  });
  assert.ok(
    changedOutput.events.indexOf("projection:1") <
      changedOutput.events.indexOf("fov:0.7")
  );
  assert.ok(
    changedOutput.events.indexOf("fov:0.7") <
      changedOutput.events.indexOf("viewport:1")
  );
  assert.ok(
    changedOutput.events.indexOf("viewport:1") <
      changedOutput.events.indexOf("target:1.0,0.6,0.5")
  );
  assert.ok(
    changedOutput.events.indexOf("target:1.0,0.6,0.5") <
      changedOutput.events.indexOf("eye:8.0,6.0,5.0")
  );

  const orthographicChange = runPython(
    prepared.request.code,
    "camera._camera_type = 1\ncamera.forbid_same_projection = True"
  );
  assert.equal(orthographicChange.status, 0, orthographicChange.stderr);
  const orthographicOutput = JSON.parse(orthographicChange.stdout) as {
    result: { state: Record<string, unknown> };
    writes: number;
    events: string[];
    camera: Record<string, unknown>;
  };
  assert.equal(orthographicOutput.writes, 2);
  assert.deepEqual(orthographicOutput.result.state, snapshot);
  assert.deepEqual(orthographicOutput.camera, {
    cameraType: 0,
    eye: snapshot.eye,
    target: snapshot.target,
    up: snapshot.up,
    extents: snapshot.extents,
  });
  assert.ok(
    orthographicOutput.events.indexOf("projection:0") <
      orthographicOutput.events.indexOf("viewport:1")
  );
  assert.ok(
    orthographicOutput.events.indexOf("viewport:1") <
      orthographicOutput.events.indexOf("extents:30.0,12.0")
  );
  assert.ok(
    orthographicOutput.events.indexOf("extents:30.0,12.0") <
      orthographicOutput.events.indexOf("target:1.0,0.6,0.5")
  );
  assert.ok(
    orthographicOutput.events.indexOf("target:1.0,0.6,0.5") <
      orthographicOutput.events.indexOf("eye:8.0,6.0,5.0")
  );
});

test("camera.restore validates before setters and rolls back failed viewport assignment", () => {
  const malformed = prepare({ ...snapshot, up: [7, 5.4, 4.5] });
  const invalid = runPython(malformed.request.code);
  assert.equal(invalid.status, 0, invalid.stderr);
  const invalidOutput = JSON.parse(invalid.stdout) as {
    errorType: string;
    error: string;
    writes: number;
    events: string[];
  };
  assert.equal(invalidOutput.errorType, "ValueError");
  assert.match(invalidOutput.error, /parallel/);
  assert.equal(invalidOutput.writes, 0);
  assert.deepEqual(invalidOutput.events, []);

  const perspective: CameraSnapshot = {
    ...snapshot,
    cameraType: "PerspectiveCameraType",
    perspectiveAngle: 0.7,
  };
  delete perspective.extents;
  const restoreOrtho = prepare();
  const setup = "camera._camera_type = 1\nviewport.fail_write_at = 2";
  const failedFinalAssign = runPython(restoreOrtho.request.code, setup);
  assert.equal(failedFinalAssign.status, 0, failedFinalAssign.stderr);
  const recovered = JSON.parse(failedFinalAssign.stdout) as {
    errorType: string;
    error: string;
    writes: number;
    camera: Record<string, unknown>;
  };
  assert.equal(recovered.writes, 4);
  assert.equal(recovered.errorType, "RuntimeError");
  assert.match(recovered.error, /Injected viewport assignment failure/);
  assert.deepEqual(recovered.camera, {
    cameraType: 1,
    eye: [10, 0, 0],
    target: [0, 0, 0],
    up: perspective.up,
    perspectiveAngle: perspective.perspectiveAngle,
  });

  const failedRollback = runPython(
    restoreOrtho.request.code,
    "camera._camera_type = 1\nviewport.fail_write_at = (2, 4)\noriginal_setter = viewport.__class__.camera.fset\n" +
      "def fail_selected(self, value):\n    self.writes += 1\n    events.append('viewport:' + str(self.writes))\n    if self.writes in self.fail_write_at:\n        raise RuntimeError('Injected viewport assignment failure')\n    self._camera = value\nviewport.__class__.camera = property(viewport.__class__.camera.fget, fail_selected)"
  );
  assert.equal(failedRollback.status, 0, failedRollback.stderr);
  const failedOutput = JSON.parse(failedRollback.stdout) as {
    errorType: string;
    error: string;
    writes: number;
  };
  assert.equal(failedOutput.errorType, "RuntimeError");
  assert.match(failedOutput.error, /Camera apply failed:/);
  assert.match(failedOutput.error, /camera rollback also failed:/);
  assert.equal(failedOutput.writes, 4);
});
