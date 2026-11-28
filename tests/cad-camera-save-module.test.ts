import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { spawnSync } from "node:child_process";
import { dirname, join, resolve } from "node:path";
import { tmpdir } from "node:os";
import test, { after } from "node:test";
import { createCadRuntime, loadCadMethodModules } from "../src/cad";
import type { DocumentPin } from "../src/contracts";

const methods = loadCadMethodModules(resolve(__dirname, "../src/cad/methods"));
assert.equal(
  methods.filter((method) => method.operation === "camera.save").length,
  1
);

test("camera.save discovery allows another registered method", () => {
  const moduleRoot = mkdtempSync(join(tmpdir(), "cad-method-discovery-"));
  try {
    for (const operation of ["camera.save", "document.status"]) {
      const filename = operation.replaceAll(".", "-");
      writeFileSync(
        join(moduleRoot, `${filename}.js`),
        `module.exports = { cadMethod: { operation: ${JSON.stringify(operation)}, roots: [], conditions: {}, definitions: [], sources: [], buildWrapper: () => "pass" } };\n`
      );
    }
    const multipleMethods = loadCadMethodModules(moduleRoot);
    assert.equal(multipleMethods.length, 2);
    assert.equal(
      multipleMethods.filter((method) => method.operation === "camera.save")
        .length,
      1
    );
    assert.ok(
      multipleMethods.some((method) => method.operation === "document.status")
    );
    assert.ok(
      createCadRuntime({
        sourceRoot: resolve(__dirname, "../.."),
        methods: multipleMethods,
      })
    );
  } finally {
    rmSync(moduleRoot, { recursive: true, force: true });
  }
});

const sourceRoot = mkdtempSync(join(tmpdir(), "camera-save-source-"));
for (const filename of [
  "src/cad/payload_definitions.py",
  "src/cad/methods/camera-save.py",
  "src/cad/methods/shared/document.py",
]) {
  const path = join(sourceRoot, filename);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(
    path,
    readFileSync(join(process.cwd(), filename), "utf8").replace(
      /\r?\n/g,
      "\r\n"
    )
  );
}
after(() => rmSync(sourceRoot, { recursive: true, force: true }));
const runtime = createCadRuntime({
  sourceRoot,
  methods,
});
const pin: DocumentPin = {
  name: "Camera compiler fixture",
  creationId: "camera-compiler-creation",
};

const prepared = runtime.prepare({
  operation: "camera.save",
  data: {},
  document: pin,
  requestId: "camera-compiler-read",
});

const runPython = (code: string, invalidDesign = false) =>
  spawnSync(
    "python3",
    [
      "-I",
      "-S",
      "-B",
      "-c",
      `
import json, sys, types
adsk = types.ModuleType("adsk")
adsk.__path__ = []
adsk.core = types.ModuleType("adsk.core")
adsk.fusion = types.ModuleType("adsk.fusion")
adsk.core.CameraTypes = types.SimpleNamespace(
    OrthographicCameraType=0,
    PerspectiveCameraType=1,
    PerspectiveWithOrthoFacesCameraType=2,
)
design = None if ${invalidDesign ? "True" : "False"} else object()
adsk.fusion.Design = types.SimpleNamespace(
    cast=lambda value: value if value is not None and design is not None else None
)
sys.modules.update({"adsk": adsk, "adsk.core": adsk.core, "adsk.fusion": adsk.fusion})

def point(x, y, z):
    return types.SimpleNamespace(x=x, y=y, z=z)

camera = types.SimpleNamespace(
    cameraType=0,
    eye=point(8, 6, 5),
    target=point(1, 0.6, 0.5),
    upVector=point(0, 0, 1),
    getExtents=lambda: (True, 30, 12),
)
save_calls = []
document = types.SimpleNamespace(
    name=${JSON.stringify(pin.name)},
    creationId=${JSON.stringify(pin.creationId)},
    dataFile=None,
    allDocumentReferences=types.SimpleNamespace(count=0),
    products=types.SimpleNamespace(
        itemByProductType=lambda name: (
            object() if name == "DesignProductType" else None
        )
    ),
    save=lambda: save_calls.append(True),
)
viewport = types.SimpleNamespace(parentDocument=document, camera=camera)
app = types.SimpleNamespace(
    documents=[document],
    activeDocument=document,
    activeViewport=viewport,
)
adsk.core.Application = types.SimpleNamespace(get=lambda: app)
camera_before = camera.__dict__.copy()
active_document_before = app.activeDocument
source = ${JSON.stringify(code)}
try:
    exec(compile(source, "<compiled-camera-save>", "exec"), {})
except Exception as error:
    print(json.dumps({"errorType": type(error).__name__, "error": str(error)}))
assert camera.__dict__ == camera_before
assert app.activeDocument is active_document_before
assert not save_calls
`,
    ],
    { encoding: "utf8" }
  );

test("camera.save compiles its exact source closure and retains the document pin", () => {
  const code = prepared.request.code;
  assert.deepEqual(prepared.request.document, pin);
  assert.equal(
    prepared.artifact.sha256,
    createHash("sha256").update(code).digest("hex")
  );
  for (const source of [
    "def camera_save(",
    "def _camera_active_viewport(",
    "def _camera_snapshot(",
    "def _cad_document_target(",
    "def _cad_document_design(",
    'itemByProductType("DesignProductType")',
    '"units": "cm"',
  ])
    assert.ok(code.includes(source), source);
  for (const unrelated of [
    "camera_restore",
    "camera_set",
    "_camera_apply",
    "DataFileFolderProject",
  ])
    assert.ok(!code.includes(unrelated), unrelated);

  const execution = runPython(code);
  assert.equal(execution.status, 0, execution.stderr);
  assert.deepEqual(JSON.parse(execution.stdout), {
    state: {
      document: {
        creationId: pin.creationId,
        name: pin.name,
        dataFileId: null,
      },
      eye: [8, 6, 5],
      target: [1, 0.6, 0.5],
      up: [0, 0, 1],
      cameraType: "OrthographicCameraType",
      units: "cm",
      extents: [30, 12],
    },
  });
});

test("camera.save enforces the DesignProductType and exact creationId guards", () => {
  const invalidDesign = runPython(prepared.request.code, true);
  assert.equal(invalidDesign.status, 0, invalidDesign.stderr);
  assert.deepEqual(JSON.parse(invalidDesign.stdout), {
    errorType: "ValueError",
    error: "Document has no Fusion Design product: " + pin.name,
  });

  const otherPin = { ...pin, creationId: "different-creation" };
  const mismatch = runtime.prepare({
    operation: "camera.save",
    data: {},
    document: otherPin,
    requestId: "camera-compiler-wrong-pin",
  });
  const invalidIdentity = runPython(mismatch.request.code);
  assert.equal(invalidIdentity.status, 0, invalidIdentity.stderr);
  assert.match(JSON.parse(invalidIdentity.stdout).error, /doc-id mismatch/);
});
