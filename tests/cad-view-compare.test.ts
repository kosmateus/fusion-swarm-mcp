import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { join, resolve } from "node:path";
import { tmpdir } from "node:os";
import test, { after } from "node:test";
import type { DocumentPin, JsonValue } from "../src/contracts";
import { createCadRuntime, loadCadMethodModules } from "../src/cad";
import { createPythonAdmission } from "../src/python";
import { preparePinnedPython } from "../src/runtime/python";

const root = process.cwd();
const source = readFileSync(
  resolve(root, "src/cad/methods/view-compare.py"),
  "utf8"
);
const method = loadCadMethodModules(
  resolve(__dirname, "../src/cad/methods")
).find((candidate) => candidate.operation === "view.compare");
assert.ok(method);

const pin: DocumentPin = {
  name: "View compare offline fixture",
  creationId: "view-compare-offline-creation",
};
const runtime = createCadRuntime({
  sourceRoot: root,
  methods: [method],
});
const prepareForPin = (data: JsonValue, document: DocumentPin = pin) =>
  runtime.prepare({
    operation: "view.compare",
    data,
    document,
    requestId: "view-compare-offline",
  });
const prepare = (data: JsonValue) => prepareForPin(data);

const fixtureDirectory = mkdtempSync(join(tmpdir(), "cad-view-compare-"));
after(() => rmSync(fixtureDirectory, { recursive: true, force: true }));

const imagePath = (name: string, bytes = "image fixture") => {
  const path = join(fixtureDirectory, name);
  writeFileSync(path, bytes);
  return path;
};

const pythonHarness = (code: string, nativeEnvelope = false) => `
import contextlib, io, json, sys, types

adsk = types.ModuleType("adsk")
adsk.__path__ = []
adsk.core = types.ModuleType("adsk.core")

class Document:
    name = ${JSON.stringify(pin.name)}
    creationId = ${JSON.stringify(pin.creationId)}
    isValid = True
    dataFile = None
    allDocumentReferences = types.SimpleNamespace(count=0)
    def activate(self):
        app.activeDocument = self
        return True

document = Document()
class Documents:
    count = 1
    def item(self, index):
        if index != 0:
            raise IndexError(index)
        return document

app = types.SimpleNamespace(documents=Documents(), activeDocument=None)
adsk.core.Application = types.SimpleNamespace(get=lambda: app)
sys.modules.update({"adsk": adsk, "adsk.core": adsk.core})

captured = io.StringIO()
scope = {}
try:
    with contextlib.redirect_stdout(captured):
        exec(compile(${JSON.stringify(code)}, "<view-compare>", "exec"), scope)
    outcome = {"result": json.loads(captured.getvalue())}
    ${
      nativeEnvelope
        ? 'outcome["nativeResult"] = json.loads(scope["_mcp_result"])'
        : ""
    }
except Exception as error:
    outcome = {"errorType": type(error).__name__, "error": str(error)}
print(json.dumps(outcome, allow_nan=False))
`;

const runPython = (code: string, nativeEnvelope = false) =>
  spawnSync(
    "python3",
    ["-I", "-S", "-B", "-c", pythonHarness(code, nativeEnvelope)],
    { encoding: "utf8" }
  );

const runInput = (data: JsonValue) => {
  const prepared = prepare(data);
  const execution = runPython(prepared.request.code);
  assert.equal(execution.status, 0, execution.stderr);
  return {
    prepared,
    outcome: JSON.parse(execution.stdout) as {
      result?: Record<string, unknown>;
      errorType?: string;
      error?: string;
    },
  };
};

test("view.compare disables Native caller-result capture without changing stdout", () => {
  const left = imagePath("no-result-left.png");
  const right = imagePath("no-result-right.png");
  const prepared = prepare({ left, right });
  assert.equal(prepared.request.resultMode, "none");

  const native = preparePinnedPython(
    prepared.request.code,
    prepared.request.document,
    prepared.request.resultMode ?? "capture"
  );
  assert.match(native.code, /"returnValue": None/);
  assert.doesNotMatch(native.code, /_swarm_scope\.(?:get)|_swarm_scope\[/);
  const execution = runPython(native.code, true);
  assert.equal(execution.status, 0, execution.stderr);
  const outcome = JSON.parse(execution.stdout) as {
    result: Record<string, unknown>;
    nativeResult: Record<string, unknown>;
  };
  assert.equal(outcome.result["mode"], "pair");
  assert.equal((outcome.result["images"] as unknown[]).length, 2);
  assert.deepEqual(Object.keys(outcome.nativeResult).sort(), [
    "document",
    "pid",
    "returnValue",
    "swarmSourceHash",
  ]);
  assert.equal(outcome.nativeResult["swarmSourceHash"], prepared.sourceHash);
  assert.deepEqual(outcome.nativeResult["document"], pin);
  assert.equal(outcome.nativeResult["returnValue"], null);
});

test("view.compare emits only its file-pair and exact document-pin payload", () => {
  const left = imagePath("before.png", "before image");
  const right = imagePath("after.jpeg", "after image");
  const { prepared, outcome } = runInput({ left, right });
  assert.deepEqual(prepared.request.document, pin);
  assert.equal(
    prepared.artifact.sha256,
    createHash("sha256").update(prepared.request.code).digest("hex")
  );
  assert.deepEqual(outcome.result, {
    mode: "pair",
    images: [
      {
        path: left,
        exists: true,
        bytes: Buffer.byteLength("before image"),
        pathHost: "machine running Fusion",
        geometryVerified: false,
      },
      {
        path: right,
        exists: true,
        bytes: Buffer.byteLength("after image"),
        pathHost: "machine running Fusion",
        geometryVerified: false,
      },
    ],
    metricVerification: false,
    limitations: [
      "Visual pairing only; no registration, pixel overlay, dimensions, or geometric comparison.",
    ],
  });
  assert.equal(readFileSync(left, "utf8"), "before image");
  assert.equal(readFileSync(right, "utf8"), "after image");

  const code = prepared.request.code;
  for (const required of [
    "def view_compare(",
    "def _cad_readonly_input_path(",
    "def _cad_readonly_input_suffix_check(",
    "def _cad_readonly_input_file(",
    "def _cad_file_metadata_size(",
    "def _cad_file_metadata(",
    "def _cad_document_pin_fields(",
    "def _cad_document_target_identity(",
    "from typing import cast as _cad_document_cast",
    '_cad_document_cast("dict[str, object]", json.loads(',
    `_cad_document_pin_fields(${JSON.stringify(pin)})`,
    '"geometryVerified": False',
  ])
    assert.ok(code.includes(required), required);
  assert.ok(code.includes("_cad_file_metadata_size(path, file_stat.st_size)"));
  for (const unnecessary of [
    "def _cad_readonly_input_suffix(",
    "_cad_readonly_input_suffix(",
    "if suffixes:",
    "paths: list[Path]",
    "paths.append(",
    "[_cad_file_metadata(path) for path in paths]",
    "def _cad_document_pin_names(",
    "_cad_document_pin_names(",
    "def _cad_document_pin_identity(",
    "isinstance(pin, dict)",
    '_cad_document_cast("object", json.loads(',
    '_cad_document_cast("dict[str, object]", pin)',
    `json.loads(${JSON.stringify(JSON.stringify(pin))})`,
  ])
    assert.ok(!code.includes(unnecessary), unnecessary);
  assert.ok(code.includes("images.append(_cad_file_metadata(path))"));
  assert.equal(
    code.split("from typing import cast as _cad_document_cast").length - 1,
    1
  );
  assert.ok(!code.includes("from typing import cast\n"));
  for (const unrelated of [
    "camera_save",
    "camera_restore",
    "_cad_document_design",
    "_cad_readonly_output_path",
    "Image.open",
    "Image.blend",
    "SSIM",
    "geometryEquivalent",
    "read_bytes(",
    "write_bytes(",
  ])
    assert.ok(!code.includes(unrelated), unrelated);

  assert.doesNotMatch(source, /^\s*(?:import|from)\s/m);
  assert.doesNotMatch(source, /^\s*class\s/m);

  const structure = spawnSync(
    "python3",
    [
      "-I",
      "-S",
      "-B",
      "-c",
      `
import ast
source_tree = ast.parse(${JSON.stringify(source)})
source_functions = {
    node.name for node in source_tree.body if isinstance(node, ast.FunctionDef)
}
assert source_functions == {"view_compare"}, source_functions

payload_tree = ast.parse(${JSON.stringify(code)})
payload_handlers = [
    node for node in payload_tree.body
    if isinstance(node, ast.FunctionDef) and node.name == "view_compare"
]
assert len(payload_handlers) == 1
handler = payload_handlers[0]
calls = {
    node.func.id for node in ast.walk(handler)
    if isinstance(node, ast.Call) and isinstance(node.func, ast.Name)
}
assert calls == {
    "ValueError",
    "sorted",
    "_cad_readonly_input_path",
    "_cad_readonly_input_suffix_check",
    "_cad_readonly_input_file",
    "_cad_file_metadata",
}, calls
assert sum(isinstance(node, ast.If) for node in ast.walk(handler)) == 2
assert sum(isinstance(node, ast.For) for node in ast.walk(handler)) == 1
assert not any(isinstance(node, ast.ListComp) for node in ast.walk(handler))
assert not any(
    isinstance(node, ast.Name) and node.id == "paths"
    for node in ast.walk(handler)
)
`,
    ],
    { encoding: "utf8" }
  );
  assert.equal(structure.status, 0, structure.stderr);
});

test("view.compare keeps pair validation and left/right error order", () => {
  const missingBeforeMode = runInput({
    left: "",
    mode: "overlay",
  }).outcome;
  assert.equal(missingBeforeMode.errorType, "ValueError");
  assert.equal(
    missingBeforeMode.error,
    "Missing inputs: ['right']; unsupported inputs: []"
  );

  const overlayBeforePaths = runInput({
    left: "",
    right: "",
    mode: "overlay",
  }).outcome;
  assert.equal(overlayBeforePaths.errorType, "ValueError");
  assert.equal(
    overlayBeforePaths.error,
    "Overlay compositing is not provided by the Fusion API; use mode pair and composite returned images externally"
  );

  const left = join(fixtureDirectory, "missing-left.png");
  const right = join(fixtureDirectory, "missing-right.png");
  const firstPathFailure = runInput({ left, right }).outcome;
  assert.equal(firstPathFailure.errorType, "ValueError");
  assert.equal(
    firstPathFailure.error,
    `Input file does not exist on the machine running Fusion: ${left}`
  );

  const relativePath = runInput({
    left: "relative.png",
    right,
  }).outcome;
  assert.equal(relativePath.errorType, "ValueError");
  assert.equal(
    relativePath.error,
    "Use an absolute path on the machine running Fusion; the integrator maps client paths"
  );

  const emptyPath = runInput({ left: "", right }).outcome;
  assert.equal(emptyPath.errorType, "ValueError");
  assert.equal(
    emptyPath.error,
    "left must be a nonempty absolute Fusion-machine path"
  );
});

test("view.compare accepts each documented image suffix case-insensitively", () => {
  const right = imagePath("suffix-right.png");
  for (const suffix of [
    ".png",
    ".jpg",
    ".jpeg",
    ".bmp",
    ".tif",
    ".tiff",
    ".PNG",
  ]) {
    const left = imagePath(`suffix-${suffix}`, "file");
    const { outcome } = runInput({ left, right, mode: "pair" });
    assert.ok(outcome.result, `${suffix}: ${outcome.error ?? "no result"}`);
    const images = outcome.result["images"] as Record<string, unknown>[];
    assert.equal(images[0]?.["path"], left);
    assert.equal(images[1]?.["path"], right);
  }
});

test("view.compare rejects wrong suffixes after required fields and mode", () => {
  const wrongSuffix = imagePath("not-an-image.txt");
  const right = imagePath("valid-image.png");
  const wrongLeft = runInput({ left: wrongSuffix, right }).outcome;
  assert.equal(wrongLeft.errorType, "ValueError");
  assert.equal(
    wrongLeft.error,
    "Expected extension: .png, .jpg, .jpeg, .bmp, .tif, .tiff"
  );

  const missingWrongSuffix = join(fixtureDirectory, "missing-image.gif");
  const extensionBeforeExistence = runInput({
    left: missingWrongSuffix,
    right,
  }).outcome;
  assert.equal(extensionBeforeExistence.errorType, "ValueError");
  assert.equal(
    extensionBeforeExistence.error,
    "Expected extension: .png, .jpg, .jpeg, .bmp, .tif, .tiff"
  );

  const unsupportedInput = runInput({
    left: wrongSuffix,
    right,
    unexpected: true,
  }).outcome;
  assert.equal(unsupportedInput.errorType, "ValueError");
  assert.equal(
    unsupportedInput.error,
    "Missing inputs: []; unsupported inputs: ['unexpected']"
  );
});

test("view.compare prepared payload passes strict Python admission", async () => {
  const prepared = prepare({
    left: imagePath("admission-left.png"),
    right: imagePath("admission-right.png"),
    mode: "pair",
  });
  const admission = createPythonAdmission({
    typingRoot: resolve(root, "runtime/python/typing"),
  });
  await admission.check(admission.prepare(prepared.request.code));
});

test("view.compare selects minimum exact-document helpers for each pin shape", async () => {
  const admission = createPythonAdmission({
    typingRoot: resolve(root, "runtime/python/typing"),
  });
  const cases: {
    pin: DocumentPin;
    present: readonly string[];
    absent: readonly string[];
  }[] = [
    {
      pin,
      present: [
        "_cad_file_metadata_size(",
        "_cad_document_pin_fields(",
        "_cad_document_target_identity(",
      ],
      absent: [
        "_cad_document_pin_names(",
        "_cad_document_pin_identity(",
        "isinstance(pin, dict)",
        '_cad_document_cast("dict[str, object]", pin)',
        "_cad_document_pin_validate_file_id(",
        "_cad_document_pin_validate_version(",
        "_cad_document_pin_verify_file_id(",
        "_cad_document_pin_verify_version(",
        "_CadPinApplicationT",
        "_CadPinDocumentT",
        "_CAD_GENERIC",
        "_CAD_TYPEVAR",
      ],
    },
    {
      pin: { ...pin, fileId: "offline-file-id" },
      present: [
        "_cad_document_pin_fields(",
        "_cad_file_metadata_size(",
        "_cad_document_pin_validate_file_id(",
        "_cad_document_pin_verify_file_id(",
        "_CadPinApplicationT",
      ],
      absent: [
        "_cad_document_pin_names(",
        "_cad_document_pin_identity(",
        "isinstance(pin, dict)",
        '_cad_document_cast("dict[str, object]", pin)',
        "_cad_document_pin_validate_version(",
        "_cad_document_pin_verify_version(",
      ],
    },
    {
      pin: { ...pin, fileId: "offline-file-id", version: 1 },
      present: [
        "_cad_document_pin_fields(",
        "_cad_file_metadata_size(",
        "_cad_document_pin_validate_version(",
        "_cad_document_pin_verify_version(",
        "_CadPinApplicationT",
      ],
      absent: [
        "_cad_document_pin_names(",
        "_cad_document_pin_identity(",
        "isinstance(pin, dict)",
        '_cad_document_cast("dict[str, object]", pin)',
        "_cad_document_pin_validate_file_id(",
        "_cad_document_pin_verify_file_id(",
      ],
    },
  ];

  for (const { pin: document, present, absent } of cases) {
    const prepared = prepareForPin(
      { left: "/tmp/left.png", right: "/tmp/right.png" },
      document
    );
    const literal = JSON.stringify(document);
    for (const marker of present)
      assert.ok(prepared.request.code.includes(marker), marker);
    for (const marker of absent)
      assert.ok(!prepared.request.code.includes(marker), marker);
    assert.ok(
      prepared.request.code.includes(
        `json.loads(${JSON.stringify(JSON.stringify({ left: "/tmp/left.png", right: "/tmp/right.png" }))})`
      )
    );
    assert.ok(
      !prepared.request.code.includes(`json.loads(${JSON.stringify(literal)})`)
    );
    if (document.fileId === undefined && document.version === undefined) {
      assert.ok(
        prepared.request.code.includes(`_cad_document_pin_fields(${literal})`)
      );
      assert.ok(
        !prepared.request.code.includes(`pin: dict[str, object] = ${literal}`)
      );
    } else {
      assert.ok(
        prepared.request.code.includes(`pin: dict[str, object] = ${literal}`)
      );
      assert.ok(
        prepared.request.code.includes("_cad_document_pin_fields(pin)")
      );
    }
    assert.equal(
      prepared.request.code.split(
        "from typing import cast as _cad_document_cast"
      ).length - 1,
      1
    );
    assert.ok(!prepared.request.code.includes("from typing import cast\n"));
    await admission.check(admission.prepare(prepared.request.code));
  }
});
