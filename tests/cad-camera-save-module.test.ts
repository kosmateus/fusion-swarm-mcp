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
import { createPythonAdmission } from "../src/python";
import { preparePinnedPython } from "../src/runtime/python";

const methods = loadCadMethodModules(resolve(__dirname, "../src/cad/methods"));
assert.equal(
  methods.filter((method) => method.operation === "camera.save").length,
  1
);
const cameraSaveMethod = methods.find(
  (method) => method.operation === "camera.save"
);
assert.ok(cameraSaveMethod);
assert.equal(
  new Set(cameraSaveMethod.definitions.map(({ symbol }) => symbol)).size,
  cameraSaveMethod.definitions.length
);
assert.ok(
  !cameraSaveMethod.definitions.some(
    ({ symbol }) => symbol === "_cad_document_target"
  )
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

const prepare = (document: DocumentPin, requestId = "camera-compiler-read") =>
  runtime.prepare({
    operation: "camera.save",
    data: {},
    document,
    requestId,
  });
const prepared = prepare(pin);
const admission = createPythonAdmission({
  typingRoot: resolve("runtime/python/typing"),
});

test("camera.save selects Native no-result mode without changing its envelope or guards", async () => {
  assert.equal(prepared.request.resultMode, "none");

  const native = preparePinnedPython(
    prepared.request.code,
    prepared.request.document,
    prepared.request.resultMode
  );
  assert.doesNotMatch(native.code, /_swarm_scope\.(?:get)|_swarm_scope\[/);
  assert.doesNotMatch(native.code, /str\(_swarm_scope/);
  assert.match(native.code, /"returnValue": None/);
  assert.match(native.code, /_mcp_result = _swarm_json\.dumps/);
  assert.match(native.code, /DOCUMENT_IDENTITY_MISMATCH/);
  assert.match(native.code, /DOCUMENT_ACTIVATION_MISMATCH/);
  await admission.check(admission.prepare(native.code));
});

const runPython = (
  code: string,
  invalidDesign = false,
  dataFileId: string | null = null,
  dataFileVersionNumber = 7,
  documentPin: DocumentPin = pin
) =>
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
    name=${JSON.stringify(documentPin.name)},
    creationId=${JSON.stringify(documentPin.creationId)},
    dataFile=${
      dataFileId === null
        ? "None"
        : `types.SimpleNamespace(id=${JSON.stringify(dataFileId)}, versionNumber=${dataFileVersionNumber})`
    },
    allDocumentReferences=types.SimpleNamespace(count=0),
    products=types.SimpleNamespace(
        itemByProductType=lambda name: (
            object() if name == "DesignProductType" else None
        )
    ),
    save=lambda: save_calls.append(True),
)
viewport = types.SimpleNamespace(parentDocument=document, camera=camera)
documents = [document]
app = types.SimpleNamespace(
    documents=types.SimpleNamespace(
        count=len(documents),
        item=lambda index: documents[index],
    ),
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

test("camera.save compiles a minimal name and creationId pin", async () => {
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
    "def _cad_document_pin_fields(",
    "def _cad_document_target_identity(",
    "def _cad_document_design(",
    'itemByProductType("DesignProductType")',
    '"units": "cm"',
    `cad_document_name, cad_document_creation_id = _cad_document_pin_fields(${JSON.stringify(pin)})`,
    "doc = _cad_document_target_identity([app.documents.item(index) for index in range(app.documents.count)], cad_document_name, cad_document_creation_id)",
  ])
    assert.ok(code.includes(source), source);
  for (const unrelated of [
    "camera_restore",
    "camera_set",
    "_camera_apply",
    "_cad_document_pin_names",
    "_cad_document_pin_identity",
    "request = ",
    "json.loads(",
    'cast("dict[str, object]"',
    "isinstance(pin, dict)",
    "DataFileFolderProject",
    "_cad_document_target(",
    "cad_document_pin, cad_document_name, cad_document_creation_id",
    "_CadApplication",
    "_CadPinFileIdDocument",
    "_CadPinVersionDocument",
    "_CadPinFileDataFile",
    "_CadPinVersionDataFile",
    "_CadDataFile",
    "_cad_document_pin_validate_file_id",
    "_cad_document_pin_validate_version",
    "_cad_document_pin_verify_file_id",
    "_cad_document_pin_verify_version",
    "versionNumber",
    "document.version",
    "Generic",
    "TypeVar",
    "_CAD_GENERIC",
    "_CAD_TYPEVAR",
    "_CadPinDocumentT",
    "_CadPinApplicationT",
    "class _CadPinDocuments",
    "class _CadPinApplication",
    "_CadPinDocuments[",
    "_CadPinApplication[",
  ])
    assert.ok(!code.includes(unrelated), unrelated);
  assert.doesNotMatch(code, /^from typing import cast$/m);
  assert.match(code, /^from typing import cast as _cad_document_cast$/m);
  assert.doesNotMatch(code, /\bcast\(/);
  assert.ok(code.includes("app = adsk.core.Application.get()"));
  assert.ok(code.includes(JSON.stringify(pin)));
  assert.ok(code.includes('_cad_document_cast("adsk.core.Document", doc)'));
  assert.ok(code.includes("camera_save(app, _cad_document_cast("));
  await admission.check(admission.prepare(code));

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

test("camera.save embeds an escaped host pin as an executable Python literal", async () => {
  const escapedPin: DocumentPin = {
    name: 'Camera "Ω" \\\nline',
    creationId: 'camera-Ω-\\-quote"',
  };
  const code = prepare(escapedPin, "camera-compiler-escaped-pin").request.code;

  assert.ok(
    code.includes(`_cad_document_pin_fields(${JSON.stringify(escapedPin)})`)
  );
  assert.doesNotMatch(
    code,
    /json\.loads\(|request\s*=|cast\("dict\[str, object\]"/
  );
  await admission.check(admission.prepare(code));

  const execution = runPython(code, false, null, 7, escapedPin);
  assert.equal(execution.status, 0, execution.stderr);
  assert.deepEqual(JSON.parse(execution.stdout).state.document, {
    creationId: escapedPin.creationId,
    name: escapedPin.name,
    dataFileId: null,
  });
});

test("camera.save fileId pin emits only file identity guards", async () => {
  const filePin = { ...pin, fileId: "camera-file" };
  const code = prepare(filePin, "camera-compiler-file-pin").request.code;

  assert.match(code, /document\.fileId must be an exact identity/);
  assert.match(code, /doc-file-id mismatch/);
  assert.match(code, /_CadPinFileDataFile/);
  assert.match(code, /^app = adsk\.core\.Application\.get\(\)$/m);
  assert.match(code, /camera_save\(app, doc\)/);
  assert.ok(
    code.includes(
      "app.documents.item(index) for index in range(app.documents.count)"
    )
  );
  assert.doesNotMatch(code, /_cad_document_cast\("_CadPinApplication\[/);
  assert.doesNotMatch(
    code,
    /_cad_document_cast\("adsk\.core\.(?:Application|Document)",/
  );
  assert.doesNotMatch(
    code,
    /_CAD_GENERIC|class _CadPinDocuments|class _CadPinApplication/
  );
  assert.match(code, /_CadPinApplicationT = _CAD_TYPEVAR/);
  assert.match(code, /documents: "list\[_CadPinApplicationT\]"/);
  assert.doesNotMatch(code, /^from typing import cast$/m);
  assert.match(code, /^from typing import cast as _cad_document_cast$/m);
  assert.doesNotMatch(code, /\bcast\(/);
  assert.match(code, /pin: dict\[str, object\] = \{/);
  assert.ok(code.includes(JSON.stringify(filePin)));
  assert.doesNotMatch(
    code,
    /json\.loads\(|request\s*=|cast\("dict\[str, object\]"/
  );
  assert.doesNotMatch(
    code,
    /_cad_document_cast\("adsk\.core\.Document", doc\)/
  );
  assert.match(code, /_cad_document_pin_fields\(pin\)/);
  assert.doesNotMatch(
    code,
    /_cad_document_pin_names|_cad_document_pin_identity/
  );
  assert.doesNotMatch(code, /isinstance\(pin, dict\)/);
  for (const unrelated of [
    "_cad_document_target(",
    "_CadApplication",
    "_CadPinVersionDocument",
    "_CadPinVersionDataFile",
    "_CadDataFile",
    "_cad_document_pin_validate_version",
    "_cad_document_pin_verify_version",
    "versionNumber",
    "document.version",
  ])
    assert.ok(!code.includes(unrelated), unrelated);
  await admission.check(admission.prepare(code));

  const execution = runPython(code, false, "camera-file");
  assert.equal(execution.status, 0, execution.stderr);
  assert.deepEqual(JSON.parse(execution.stdout), {
    state: {
      document: {
        creationId: pin.creationId,
        name: pin.name,
        dataFileId: "camera-file",
      },
      eye: [8, 6, 5],
      target: [1, 0.6, 0.5],
      up: [0, 0, 1],
      cameraType: "OrthographicCameraType",
      units: "cm",
      extents: [30, 12],
    },
  });

  const local = runPython(code);
  assert.equal(local.status, 0, local.stderr);
  assert.equal(
    JSON.parse(local.stdout).error,
    "doc-file-id cannot be verified for document Camera compiler fixture"
  );

  const mismatch = runPython(code, false, "another-file");
  assert.equal(mismatch.status, 0, mismatch.stderr);
  assert.match(
    JSON.parse(mismatch.stdout).error,
    /doc-file-id mismatch for document Camera compiler fixture/
  );
});

test("camera.save version pin retains exact file and version guards", async () => {
  const versionPin = { ...pin, fileId: "camera-file", version: 7 };
  const code = prepare(versionPin, "camera-compiler-version-pin").request.code;

  assert.match(
    code,
    /document\.version requires a file pin and positive integer/
  );
  assert.match(code, /doc-file-id mismatch/);
  assert.match(code, /document\.version mismatch/);
  assert.match(code, /_CadPinVersionDocument/);
  assert.match(code, /_CadPinVersionDataFile/);
  assert.match(code, /versionNumber/);
  assert.match(code, /^app = adsk\.core\.Application\.get\(\)$/m);
  assert.match(code, /camera_save\(app, doc\)/);
  assert.ok(
    code.includes(
      "app.documents.item(index) for index in range(app.documents.count)"
    )
  );
  assert.doesNotMatch(code, /_cad_document_cast\("_CadPinApplication\[/);
  assert.doesNotMatch(
    code,
    /_cad_document_cast\("adsk\.core\.(?:Application|Document)",/
  );
  assert.doesNotMatch(
    code,
    /_CAD_GENERIC|class _CadPinDocuments|class _CadPinApplication/
  );
  assert.match(code, /_CadPinApplicationT = _CAD_TYPEVAR/);
  assert.match(code, /documents: "list\[_CadPinApplicationT\]"/);
  assert.doesNotMatch(code, /^from typing import cast$/m);
  assert.match(code, /^from typing import cast as _cad_document_cast$/m);
  assert.doesNotMatch(code, /\bcast\(/);
  assert.match(code, /pin: dict\[str, object\] = \{/);
  assert.ok(code.includes(JSON.stringify(versionPin)));
  assert.doesNotMatch(
    code,
    /json\.loads\(|request\s*=|cast\("dict\[str, object\]"/
  );
  assert.doesNotMatch(
    code,
    /_cad_document_cast\("adsk\.core\.Document", doc\)/
  );
  assert.match(code, /_cad_document_pin_fields\(pin\)/);
  assert.doesNotMatch(
    code,
    /_cad_document_pin_names|_cad_document_pin_identity/
  );
  assert.doesNotMatch(code, /isinstance\(pin, dict\)/);
  assert.doesNotMatch(code, /_CadApplication/);
  assert.doesNotMatch(code, /_cad_document_target\(/);
  await admission.check(admission.prepare(code));

  const execution = runPython(code, false, "camera-file");
  assert.equal(execution.status, 0, execution.stderr);
  assert.deepEqual(JSON.parse(execution.stdout), {
    state: {
      document: {
        creationId: pin.creationId,
        name: pin.name,
        dataFileId: "camera-file",
      },
      eye: [8, 6, 5],
      target: [1, 0.6, 0.5],
      up: [0, 0, 1],
      cameraType: "OrthographicCameraType",
      units: "cm",
      extents: [30, 12],
    },
  });

  const mismatch = runtime.prepare({
    operation: "camera.save",
    data: {},
    document: versionPin,
    requestId: "camera-compiler-wrong-version",
  });
  const invalidVersion = runPython(
    mismatch.request.code,
    false,
    "camera-file",
    8
  );
  assert.equal(invalidVersion.status, 0, invalidVersion.stderr);
  assert.match(
    JSON.parse(invalidVersion.stdout).error,
    /document.version mismatch for document Camera compiler fixture/
  );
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
