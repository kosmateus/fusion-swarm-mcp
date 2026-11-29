import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import {
  mkdtempSync,
  mkdirSync,
  readFileSync,
  rmSync,
  statSync,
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
const checkpointMethods = methods.filter(
  (method) => method.operation === "checkpoint.inspect"
);
assert.equal(checkpointMethods.length, 1);

const sourceRoot = mkdtempSync(join(tmpdir(), "checkpoint-inspect-source-"));
for (const filename of [
  "src/cad/payload_definitions.py",
  "src/cad/methods/checkpoint-inspect.py",
  "src/cad/methods/shared/document.py",
  "src/cad/methods/shared/file-readonly.py",
  "src/cad/methods/shared/file-stat.py",
]) {
  const path = join(sourceRoot, filename);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(
    path,
    readFileSync(join(process.cwd(), filename), "utf8").replace(/\r?\n/g, "\n")
  );
}
after(() => rmSync(sourceRoot, { recursive: true, force: true }));

const runtime = createCadRuntime({
  sourceRoot,
  methods: checkpointMethods,
});
const document: DocumentPin = {
  name: "Checkpoint inspect fixture",
  creationId: "checkpoint-inspect-creation",
};
const prepare = (path: string, pin: DocumentPin = document) =>
  runtime.prepare({
    operation: "checkpoint.inspect",
    data: { path },
    document: pin,
    requestId: "checkpoint-inspect-offline",
  });

const pythonHarness = `
import contextlib, io, json, sys, types
payload = json.load(sys.stdin)
stat_calls = []
if payload.get("statProbe"):
    from pathlib import Path
    import stat
    def counted_stat(self, *args, **kwargs):
        stat_calls.append(str(self))
        call = len(stat_calls)
        return types.SimpleNamespace(
            st_mode=stat.S_IFREG | 0o644,
            st_size=38 + call,
            st_mtime=100.0 + call,
        )
    Path.stat = counted_stat

class Document:
    def __init__(self, values):
        self.name = values["name"]
        self.creationId = values["creationId"]
        self.references = types.SimpleNamespace(count=0)
        self.dataFileReads = 0
    @property
    def allDocumentReferences(self):
        return self.references
    @property
    def dataFile(self):
        self.dataFileReads += 1
        return None

doc = Document(payload["document"])
documents = types.SimpleNamespace(count=1, item=lambda index: doc)
adsk = types.ModuleType("adsk")
adsk.__path__ = []
adsk.core = types.ModuleType("adsk.core")
adsk.core.Application = types.SimpleNamespace(
    get=lambda: types.SimpleNamespace(documents=documents, activeDocument=object())
)
sys.modules.update({"adsk": adsk, "adsk.core": adsk.core})
captured = io.StringIO()
try:
    with contextlib.redirect_stdout(captured):
        exec(compile(payload["code"], "<checkpoint-inspect>", "exec"), {})
except Exception as error:
    result = {"errorType": type(error).__name__, "error": str(error)}
else:
    result = json.loads(captured.getvalue())
print(json.dumps({
    "result": result,
    "dataFileReads": doc.dataFileReads,
    "statCalls": len(stat_calls) if payload.get("statProbe") else None,
}))
`;

const runPython = (
  code: string,
  pin: DocumentPin = document,
  statProbe = false
) =>
  spawnSync("python3", ["-I", "-S", "-B", "-c", pythonHarness], {
    encoding: "utf8",
    input: JSON.stringify({ code, document: pin, statProbe }),
  });

const parseExecution = (
  code: string,
  pin: DocumentPin = document,
  statProbe = false
) => {
  const execution = runPython(code, pin, statProbe);
  assert.equal(execution.status, 0, execution.stderr);
  return JSON.parse(execution.stdout) as {
    result: Record<string, unknown>;
    dataFileReads: number;
    statCalls: number | null;
  };
};

const admission = createPythonAdmission({
  typingRoot: resolve("runtime/python/typing"),
});

const minimumCheck = [
  "import ast, json, sys",
  "tree = ast.parse(json.load(sys.stdin))",
  "functions = {node.name for node in tree.body if isinstance(node, ast.FunctionDef)}",
  "expected = {'checkpoint_inspect', '_cad_document_pin_fields', '_cad_document_target_identity', '_cad_readonly_input_path', '_cad_readonly_input_suffix_check', '_cad_regular_file_stat', '_cad_readonly_input_stat', '_cad_file_metadata_size'}",
  "assert functions == expected, functions",
  "handler = next(node for node in tree.body if isinstance(node, ast.FunctionDef) and node.name == 'checkpoint_inspect')",
  "calls = [node for node in ast.walk(handler) if isinstance(node, ast.Call)]",
  "assert {node.func.id for node in calls if isinstance(node.func, ast.Name)} >= {'_cad_readonly_input_path', '_cad_readonly_input_suffix_check', '_cad_readonly_input_stat', '_cad_file_metadata_size'}",
  "regular_file_stat = next(node for node in tree.body if isinstance(node, ast.FunctionDef) and node.name == '_cad_regular_file_stat')",
  "stat_calls = [node for node in ast.walk(regular_file_stat) if isinstance(node, ast.Call) and isinstance(node.func, ast.Attribute) and node.func.attr == 'stat']",
  "assert len(stat_calls) == 1, stat_calls",
  "handler_stat_calls = [node for node in calls if isinstance(node.func, ast.Attribute) and node.func.attr == 'stat']",
  "assert not handler_stat_calls, handler_stat_calls",
  "assert not any(isinstance(node.func, ast.Attribute) and node.func.attr in {'is_file', 'is_absolute'} for node in calls)",
  "assert not any(isinstance(node, ast.Attribute) and node.attr == 'suffix' for node in ast.walk(handler))",
  "assert not any(isinstance(node, ast.Call) and isinstance(node.func, ast.Name) and node.func.id in {'open', 'exec', 'eval'} for node in calls)",
].join("\n");

test("checkpoint.inspect emits only its metadata handler and the exact pin closure", async () => {
  const prepared = prepare("/tmp/checkpoint-inspect.f3d");
  const code = prepared.request.code;

  assert.deepEqual(prepared.request.document, document);
  assert.equal(prepared.request.resultMode, "none");
  assert.equal(
    prepared.artifact.sha256,
    createHash("sha256").update(code).digest("hex")
  );
  for (const required of [
    "def checkpoint_inspect(",
    "def _cad_document_pin_fields(",
    "def _cad_document_target_identity(",
    "def _cad_readonly_input_path(",
    "def _cad_readonly_input_suffix_check(",
    "def _cad_regular_file_stat(",
    "def _cad_readonly_input_stat(",
    "def _cad_file_metadata_size(",
    "from pathlib import Path",
    "path.is_absolute()",
    "path.suffix.lower() not in suffixes",
    '_cad_readonly_input_suffix_check(path, (".f3d",))',
    "file_stat = _cad_readonly_input_stat(path)",
    "_cad_file_metadata_size(path, file_stat.st_size)",
    'metadata["modifiedUnix"] = file_stat.st_mtime',
    "geometryVerified",
    "archive contents and geometry are not inspected",
  ])
    assert.ok(code.includes(required), required);

  for (const unnecessary of [
    "def _cad_document_pin_names(",
    "def _cad_document_pin_identity(",
    "def _cad_readonly_input_file(",
    "def _cad_file_metadata(",
    "_cad_document_cast",
    "json.loads(",
    "path.stat().st_mtime",
    "path.is_file()",
    "def _cad_readonly_input_suffix(",
    "if suffixes",
    "_CAD_GENERIC",
    "_CAD_TYPEVAR",
    "_CadPinDocumentT",
    "_CadPinApplicationT",
    "class _CadPinDocuments",
    "class _CadPinApplication",
    "def _cad_document_target(",
    "def _cad_document_design(",
    "def _io_path(",
    "def _io_file(",
    "def _io_checkpoint(",
    "def checkpoint_list(",
    "def checkpoint_open(",
    "def checkpoint_create(",
    "ImportManager",
    "DesignProductType",
    "adsk.fusion",
    "zipfile",
    "ZipFile",
    "read_bytes",
    "open(",
    "camera_save",
    "_CadDataFile",
    "_CadPinFileIdDocument",
    "_CadPinVersionDocument",
  ])
    assert.ok(!code.includes(unnecessary), unnecessary);
  assert.match(code, /^app = adsk\.core\.Application\.get\(\)$/m);
  assert.match(
    code,
    /^pin: dict\[str, object\] = \{"name":"Checkpoint inspect fixture","creationId":"checkpoint-inspect-creation"\}$/m
  );
  assert.doesNotMatch(code, /^from typing import cast$/m);
  assert.doesNotMatch(code, /^from typing import cast as _cad_document_cast$/m);
  assert.doesNotMatch(
    code,
    /^ {4}from typing import cast as _cad_document_cast$/m
  );
  assert.match(code, /app\.documents\.item\(index\)/);
  assert.match(code, /range\(app\.documents\.count\)/);
  assert.doesNotMatch(
    code,
    /cad_document_pin,\s*cad_document_name,\s*cad_document_creation_id\s*=/
  );

  const admitted = await admission.check(admission.prepare(code));
  assert.equal(admitted.report.status, "passed");

  const astCheck = spawnSync(
    "python3",
    ["-I", "-S", "-B", "-c", minimumCheck],
    { encoding: "utf8", input: JSON.stringify(code) }
  );
  assert.equal(astCheck.status, 0, astCheck.stderr);
});

test("checkpoint.inspect uses the minimal Native no-result envelope", async () => {
  const { request } = prepare("/tmp/checkpoint-inspect.f3d");
  const native = preparePinnedPython(
    request.code,
    request.document,
    request.resultMode
  );

  assert.match(native.code, /"returnValue": None/);
  for (const unnecessary of [
    '_swarm_scope.get("_mcp_result")',
    '_swarm_scope["_mcp_result"]',
    'str(_swarm_scope["_mcp_result"])',
  ])
    assert.ok(!native.code.includes(unnecessary), unnecessary);
  const admitted = await admission.check(admission.prepare(native.code));
  assert.equal(admitted.report.status, "passed");
});

test("name+creationId selection does not bind the unused raw pin", () => {
  const code = prepare("/tmp/checkpoint-inspect.f3d").request.code;
  assert.doesNotMatch(
    code,
    /cad_document_pin,\s*cad_document_name,\s*cad_document_creation_id\s*=/,
    "name+creationId selection must not bind the unused raw pin"
  );
  assert.match(
    code,
    /cad_document_name, cad_document_creation_id = _cad_document_pin_fields\(pin\)/
  );
  assert.doesNotMatch(code, /def _cad_document_pin_names|_cad_document_cast/);
  assert.doesNotMatch(code, /^from typing import cast$/m);
  assert.doesNotMatch(code, /cast\("_CadPinApplication/);
});

test("checkpoint.inspect derives bytes and modifiedUnix from one stat snapshot", () => {
  const execution = parseExecution(
    prepare("/tmp/checkpoint-inspect-stat-probe.f3d").request.code,
    document,
    true
  );
  assert.equal(
    execution.statCalls,
    1,
    "regular-file validation and metadata must share one Path.stat snapshot"
  );
  assert.equal(execution.result["bytes"], 39);
  assert.equal(execution.result["modifiedUnix"], 101);
});

test("checkpoint.inspect reports metadata for an existing absolute F3D path only", () => {
  const folder = mkdtempSync(join(tmpdir(), "checkpoint-inspect-file-"));
  try {
    const file = join(folder, "not-an-archive.f3d");
    writeFileSync(file, Buffer.from("not a valid F3D archive"));
    const before = statSync(file);
    const execution = parseExecution(prepare(file).request.code);
    const { modifiedUnix, ...metadata } = execution.result;
    assert.deepEqual(metadata, {
      path: file,
      exists: true,
      bytes: Buffer.byteLength("not a valid F3D archive"),
      pathHost: "machine running Fusion",
      geometryVerified: false,
      limitations: [
        "File metadata only; archive contents and geometry are not inspected.",
      ],
    });
    assert.equal(typeof modifiedUnix, "number");
    assert.ok(
      Math.abs((modifiedUnix as number) - before.mtimeMs / 1000) < 0.01
    );
    assert.equal(execution.dataFileReads, 0);

    const uppercase = join(folder, "uppercase.F3D");
    writeFileSync(uppercase, "case-insensitive suffix");
    assert.equal(
      parseExecution(prepare(uppercase).request.code).result["exists"],
      true
    );
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
});

test("checkpoint.inspect preserves absolute path, extension, and existing-file checks", () => {
  const folder = mkdtempSync(join(tmpdir(), "checkpoint-inspect-invalid-"));
  try {
    const directory = join(folder, "directory.f3d");
    mkdirSync(directory);
    const cases = [
      ["", "nonempty absolute"],
      ["relative.f3d", "absolute path"],
      [join(folder, "wrong.step"), "Expected extension: .f3d"],
      [join(folder, "missing.step"), "Expected extension: .f3d"],
      [join(folder, "missing.f3d"), "does not exist"],
      [directory, "does not exist"],
    ] as const;

    for (const [path, expected] of cases) {
      const execution = parseExecution(prepare(path).request.code);
      assert.equal(execution.result["errorType"], "ValueError", path);
      assert.match(
        String(execution.result["error"]),
        new RegExp(expected),
        path
      );
      assert.equal(execution.dataFileReads, 0);
    }
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
});

test("checkpoint.inspect requires the exact pin and does not require activation", () => {
  const folder = mkdtempSync(join(tmpdir(), "checkpoint-inspect-pin-"));
  try {
    const file = join(folder, "checkpoint.f3d");
    writeFileSync(file, "fixture");
    const code = prepare(file).request.code;
    const exact = parseExecution(code);
    assert.equal(exact.result["exists"], true);
    assert.equal(exact.dataFileReads, 0);

    const mismatch = parseExecution(code, {
      ...document,
      creationId: "different-document",
    });
    assert.match(String(mismatch.result["error"]), /doc-id mismatch/);
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
});

test("checkpoint.inspect rejects unsupported inputs before preparing Python", () => {
  for (const data of [
    {},
    { path: "/tmp/checkpoint.f3d", reimport: true },
    { path: 42 },
  ]) {
    assert.throws(
      () =>
        runtime.prepare({
          operation: "checkpoint.inspect",
          data,
          document,
          requestId: "checkpoint-inspect-invalid-input",
        }),
      /checkpoint\.inspect/
    );
  }
});

test("file and version pins retain only their conditional identity guards", async () => {
  const fileIdCode = prepare("/tmp/checkpoint.f3d", {
    ...document,
    fileId: "checkpoint-file",
  }).request.code;
  assert.match(fileIdCode, /document\.fileId must be an exact identity/);
  assert.match(fileIdCode, /doc-file-id mismatch/);
  assert.match(fileIdCode, /_CadPinFileIdDocument/);
  assert.doesNotMatch(fileIdCode, /document\.version|versionNumber/);
  assert.doesNotMatch(fileIdCode, /_CadPinVersionDocument|_CadDataFile/);
  assert.equal(
    (await admission.check(admission.prepare(fileIdCode))).report.status,
    "passed"
  );

  const versionCode = prepare("/tmp/checkpoint.f3d", {
    ...document,
    fileId: "checkpoint-file",
    version: 7,
  }).request.code;
  assert.match(versionCode, /document\.version requires a file pin/);
  assert.match(versionCode, /doc-file-id mismatch/);
  assert.match(versionCode, /document\.version mismatch/);
  assert.match(versionCode, /_CadPinVersionDocument/);
  assert.match(versionCode, /versionNumber/);
  assert.equal(
    (await admission.check(admission.prepare(versionCode))).report.status,
    "passed"
  );
});
