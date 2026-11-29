import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { resolve } from "node:path";
import test from "node:test";
import { createCadRuntime } from "../src/cad";
import { cadMethod } from "../src/cad/methods/document-status";
import type { DocumentPin } from "../src/contracts";
import { createPythonAdmission } from "../src/python";
import { preparePinnedPython } from "../src/runtime/python";

const sourceRoot = resolve(__dirname, "../..");
const admission = createPythonAdmission({
  typingRoot: resolve(sourceRoot, "runtime/python/typing"),
});

test("document.status source behavior stays read-only", () => {
  const result = spawnSync(
    process.env["PYTHON"] ?? "python3",
    [
      "-I",
      "-S",
      "-B",
      resolve(sourceRoot, "tests/cad-document-status.py"),
      resolve(sourceRoot, "src/cad/methods/document-status.py"),
    ],
    {
      encoding: "utf8",
      timeout: 15_000,
      maxBuffer: 1024 * 1024,
    }
  );
  assert.equal(result.error, undefined, result.error?.message);
  assert.equal(result.status, 0, result.stdout + result.stderr);
});

test("public CAD compilation reads only the exactly pinned document", () => {
  const runtime = createCadRuntime({ sourceRoot, methods: [cadMethod] });
  const document: DocumentPin = {
    name: "Exact target",
    creationId: "target-creation",
  };
  const input = {
    operation: "document.status",
    data: {},
    document,
    requestId: "document-status-offline",
  };
  const prepared = runtime.prepare(input);
  const source = prepared.request.code;

  assert.throws(
    () => runtime.prepare({ ...input, data: { unexpected: true } }),
    /document\.status accepts no inputs/
  );
  assert.deepEqual(prepared.request.document, document);
  assert.equal(prepared.request.requestId, input.requestId);
  assert.equal(
    prepared.sourceHash,
    createHash("sha256").update(source).digest("hex")
  );
  assert.match(source, /def _cad_document_target_identity\(/);
  assert.match(source, /def _document_data_file\(/);
  assert.match(source, /def _document_snapshot\(/);
  assert.match(source, /def _document_status\(/);
  assert.doesNotMatch(source, /def _cad_document_target\(/);
  assert.doesNotMatch(source, /_cad_document_design|DesignProductType/);
  assert.doesNotMatch(source, /import adsk\.fusion|_CadProducts|\bproducts\b/);
  assert.match(source, /if document\.creationId != creation_id:/);
  assert.doesNotMatch(source, /\.activate\(|\.save\(/);

  const harness = String.raw`
import sys, types
adsk = types.ModuleType("adsk")
adsk.__path__ = []
core = types.ModuleType("adsk.core")
app = None
class Application:
    @staticmethod
    def get():
        return app
core.Application = Application
adsk.core = core
sys.modules.update({"adsk": adsk, "adsk.core": core})

class Documents:
    def __init__(self, values):
        self.values, self.count = values, len(values)
    def item(self, index):
        return self.values[index]

class Document:
    def __init__(self, name, creation_id, data_file):
        self.name, self.creationId = name, creation_id
        self.isSaved, self.isModified = True, False
        self.allDocumentReferences = types.SimpleNamespace(count=0)
        self._data_file = data_file
        self.dataFileReads = self.activateCalls = self.saveCalls = 0
    @property
    def dataFile(self):
        self.dataFileReads += 1
        return self._data_file
    def activate(self):
        self.activateCalls += 1
        raise AssertionError("document.status must not activate")
    def save(self):
        self.saveCalls += 1
        raise AssertionError("document.status must not save")

project = types.SimpleNamespace(id="project-1")
folder = types.SimpleNamespace(id="folder-1", parentProject=project)
file = types.SimpleNamespace(
    id="file-1", name="Exact target", versionNumber=7,
    versionId="file-1?version=7", isComplete=True, isReadOnly=False,
    parentFolder=folder,
)
peer = Document("Peer", "peer-creation", file)
target = Document("Exact target", "target-creation", file)
app = types.SimpleNamespace(
    documents=Documents([peer, target]),
    activeDocument=peer,
)
`;
  const execution = spawnSync(
    process.env["PYTHON"] ?? "python3",
    [
      "-I",
      "-S",
      "-B",
      "-c",
      `${harness}\n${source}\nassert app.activeDocument is peer\nassert target.dataFileReads == 1\nassert (target.activateCalls, target.saveCalls) == (0, 0)\nassert (target.isSaved, target.isModified) == (True, False)\n`,
    ],
    { encoding: "utf8", timeout: 15_000, maxBuffer: 1024 * 1024 }
  );
  assert.equal(execution.error, undefined, execution.error?.message);
  assert.equal(execution.status, 0, execution.stdout + execution.stderr);
  assert.deepEqual(JSON.parse(execution.stdout), {
    name: "Exact target",
    creationId: "target-creation",
    saved: true,
    modified: false,
    fileId: "file-1",
    fileName: "Exact target",
    version: 7,
    versionId: "file-1?version=7",
    isComplete: true,
    isReadOnly: false,
    folderId: "folder-1",
    projectId: "project-1",
  });
});

test("document.status prepares a no-result Native payload with the same status output", async () => {
  const runtime = createCadRuntime({ sourceRoot, methods: [cadMethod] });
  const document: DocumentPin = {
    name: "Exact target",
    creationId: "target-creation",
  };
  const prepared = runtime.prepare({
    operation: "document.status",
    data: {},
    document,
    requestId: "document-status-no-result",
  });

  assert.equal(prepared.request.resultMode, "none");
  const native = preparePinnedPython(
    prepared.request.code,
    prepared.request.document,
    prepared.request.resultMode
  );
  assert.equal(
    native.sourceHash,
    createHash("sha256").update(prepared.request.code).digest("hex")
  );
  assert.equal(
    native.wireHash,
    createHash("sha256").update(native.code).digest("hex")
  );
  assert.doesNotMatch(
    native.code,
    /_swarm_scope(?:\.get|\["_mcp_result"\])|str\(_swarm_scope/
  );
  assert.match(native.code, /"returnValue": None/);
  assert.match(native.code, /DOCUMENT_IDENTITY_MISMATCH/);
  assert.match(native.code, /_swarm_assert_target\(\)/);
  await admission.check(admission.prepare(native.code));

  const harness = String.raw`
import contextlib, io, json, sys, types
adsk = types.ModuleType("adsk")
adsk.__path__ = []
core = types.ModuleType("adsk.core")
class Application:
    @staticmethod
    def get():
        return app
core.Application = Application
adsk.core = core
sys.modules.update({"adsk": adsk, "adsk.core": core})

project = types.SimpleNamespace(id="project-1")
folder = types.SimpleNamespace(id="folder-1", parentProject=project)
file = types.SimpleNamespace(
    id="file-1", name="Exact target", versionNumber=7,
    versionId="file-1?version=7", isComplete=True, isReadOnly=False,
    parentFolder=folder,
)
class Document:
    def __init__(self, name, creation_id):
        self.name, self.creationId = name, creation_id
        self.isSaved, self.isModified, self.isValid = True, False, True
        self.allDocumentReferences = types.SimpleNamespace(count=0)
        self.dataFileReads = self.activateCalls = 0
    @property
    def dataFile(self):
        self.dataFileReads += 1
        return file
    def activate(self):
        self.activateCalls += 1
        app.activeDocument = self
        return True
class Documents:
    def __init__(self, values):
        self.values, self.count = values, len(values)
    def item(self, index):
        return self.values[index]

peer = Document("Peer", "peer-creation")
target = Document("Exact target", "target-creation")
app = types.SimpleNamespace(
    documents=Documents([peer, target]),
    activeDocument=peer,
)
caller_stdout = io.StringIO()
namespace = {}
with contextlib.redirect_stdout(caller_stdout):
    exec(compile(${JSON.stringify(native.code)}, "<native-document-status>", "exec"), namespace)
print(json.dumps({
    "callerStdout": caller_stdout.getvalue(),
    "nativeResult": json.loads(namespace["_mcp_result"]),
    "targetDataFileReads": target.dataFileReads,
    "targetActivateCalls": target.activateCalls,
    "peerDataFileReads": peer.dataFileReads,
}))
`;
  const execution = spawnSync(
    process.env["PYTHON"] ?? "python3",
    ["-I", "-S", "-B", "-c", harness],
    { encoding: "utf8", timeout: 15_000, maxBuffer: 1024 * 1024 }
  );
  assert.equal(execution.error, undefined, execution.error?.message);
  assert.equal(execution.status, 0, execution.stdout + execution.stderr);
  const result = JSON.parse(execution.stdout) as {
    callerStdout: string;
    nativeResult: {
      swarmSourceHash: string;
      document: { name: string; creationId: string };
      returnValue: unknown;
    };
    targetDataFileReads: number;
    targetActivateCalls: number;
    peerDataFileReads: number;
  };
  assert.deepEqual(JSON.parse(result.callerStdout), {
    name: "Exact target",
    creationId: "target-creation",
    saved: true,
    modified: false,
    fileId: "file-1",
    fileName: "Exact target",
    version: 7,
    versionId: "file-1?version=7",
    isComplete: true,
    isReadOnly: false,
    folderId: "folder-1",
    projectId: "project-1",
  });
  assert.equal(result.nativeResult.swarmSourceHash, prepared.sourceHash);
  assert.deepEqual(result.nativeResult.document, document);
  assert.equal(result.nativeResult.returnValue, null);
  assert.deepEqual(
    {
      targetDataFileReads: result.targetDataFileReads,
      targetActivateCalls: result.targetActivateCalls,
      peerDataFileReads: result.peerDataFileReads,
    },
    { targetDataFileReads: 1, targetActivateCalls: 1, peerDataFileReads: 0 }
  );
});

test("public compilation selects only pin guards while retaining status metadata", async () => {
  const runtime = createCadRuntime({ sourceRoot, methods: [cadMethod] });
  const prepare = (document: DocumentPin) =>
    runtime.prepare({
      operation: "document.status",
      data: {},
      document,
      requestId: "document-status-pin-minimum",
    }).request.code;
  const namePin = { name: "Exact target", creationId: "target-creation" };
  const nameCode = prepare(namePin);
  const fileIdCode = prepare({ ...namePin, fileId: "file-1" });
  const versionCode = prepare({ ...namePin, fileId: "file-1", version: 7 });

  assert.match(nameCode, /def _cad_document_pin_fields\(/);
  assert.doesNotMatch(
    nameCode,
    /_cad_document_pin_names|_cad_document_pin_identity/
  );
  assert.doesNotMatch(
    nameCode,
    /_CAD_GENERIC|_CAD_TYPEVAR|_CadPinDocumentT|_CadPinApplicationT|class _CadPinDocuments|class _CadPinApplication/
  );
  assert.match(nameCode, /def _cad_document_target_identity\(/);
  assert.match(
    nameCode,
    /_cad_document_target_identity\(\[app\.documents\.item\(index\) for index in range\(app\.documents\.count\)\]/
  );
  assert.match(nameCode, /doc-id mismatch/);
  assert.doesNotMatch(nameCode, /def _cad_document_target\(/);
  assert.doesNotMatch(
    nameCode,
    /_cad_document_pin_(?:validate_file_id|validate_version|verify_file_id|verify_version|file_id_data_file|version_data_file)\(|_CadPin(?:FileId|Version)Document|_CadPin(?:File|Version)DataFile|\b_Cad(?:Document|DataFile|Application|Products)\b|doc-file-id mismatch|document\.version mismatch|isinstance\(collection, \(list, tuple\)\)|\|\s*list\[_CadPinApplicationT\]|\|\s*tuple\[_CadPinApplicationT/
  );
  assert.match(nameCode, /def _document_data_file\(/);
  assert.match(nameCode, /adsk\.core\.DataFile \| None/);
  assert.match(nameCode, /getattr\(file, "versionNumber", None\)/);
  assert.match(nameCode, /dataFileError/);
  assert.doesNotMatch(
    nameCode,
    /pin = _cad_document_cast\(object, json\.loads\(/
  );
  assert.doesNotMatch(
    nameCode,
    /def _cad_document_pin_names\(|if not isinstance\(pin, dict\)|pin = _cad_document_cast\("dict\[str, object\]", pin\)/
  );
  assert.match(
    nameCode,
    /def _cad_document_pin_fields\(pin: "dict\[str, object\]"\)/
  );
  assert.match(
    nameCode,
    /cad_document_name, cad_document_creation_id = _cad_document_pin_fields\(\{"name":"Exact target","creationId":"target-creation"\}\)/
  );
  assert.doesNotMatch(nameCode, /^pin: dict\[str, object\]/m);
  assert.match(
    nameCode,
    /doc = _cad_document_cast\(adsk\.core\.Document, doc\)/
  );
  assert.equal(
    [...nameCode.matchAll(/^from typing import cast as _cad_document_cast$/gm)]
      .length,
    1
  );
  assert.doesNotMatch(nameCode, /^from typing import cast as _cad_cast$/m);

  assert.match(fileIdCode, /document\.fileId must be an exact identity/);
  assert.match(fileIdCode, /_cad_document_pin_verify_file_id\(/);
  assert.match(fileIdCode, /_CadPinFileIdDocument/);
  assert.match(
    fileIdCode,
    /pin: dict\[str, object\] = \{"name":"Exact target","creationId":"target-creation","fileId":"file-1"\}/
  );
  assert.doesNotMatch(fileIdCode, /json\.loads\(|_cad_document_cast\(object,/);
  assert.match(fileIdCode, /app = adsk\.core\.Application\.get\(\)/);
  assert.doesNotMatch(
    fileIdCode,
    /_cad_document_cast|_CadPinApplication\[|doc = adsk\.core\.Document/
  );
  assert.doesNotMatch(
    fileIdCode,
    /_cad_document_pin_(?:validate_version|verify_version|version_data_file)\(|_CadPinVersion(?:Document|DataFile)|document\.version requires/
  );

  assert.match(versionCode, /document\.version requires a file pin/);
  assert.match(versionCode, /_cad_document_pin_verify_version\(/);
  assert.match(versionCode, /_CadPinVersionDocument/);
  assert.match(versionCode, /document\.version mismatch/);
  assert.match(
    versionCode,
    /pin: dict\[str, object\] = \{"name":"Exact target","creationId":"target-creation","fileId":"file-1","version":7\}/
  );
  assert.doesNotMatch(versionCode, /json\.loads\(|_cad_document_cast\(object,/);
  assert.match(versionCode, /app = adsk\.core\.Application\.get\(\)/);
  assert.doesNotMatch(
    versionCode,
    /_cad_document_cast|_CadPinApplication\[|doc = adsk\.core\.Document/
  );
  assert.doesNotMatch(
    versionCode,
    /_cad_document_pin_(?:file_id_data_file|verify_file_id)\(|_CadPinFileIdDocument|\b_Cad(?:Document|DataFile|Application|Products)\b/
  );

  for (const code of [nameCode, fileIdCode, versionCode])
    await admission.check(admission.prepare(code));

  const literalPin = {
    name: 'Target "quoted"\\\n',
    creationId: "exact-id",
  };
  const literalCode = prepare(literalPin);
  assert.ok(
    literalCode.includes(
      `_cad_document_pin_fields(${JSON.stringify(literalPin)})`
    )
  );
  assert.doesNotMatch(literalCode, /json\.loads\(/);
  const syntaxCheck = spawnSync(
    process.env["PYTHON"] ?? "python3",
    ["-I", "-S", "-B", "-c", "import ast, sys; ast.parse(sys.stdin.read())"],
    {
      encoding: "utf8",
      input: literalCode,
      timeout: 15_000,
      maxBuffer: 1024 * 1024,
    }
  );
  assert.equal(syntaxCheck.error, undefined, syntaxCheck.error?.message);
  assert.equal(syntaxCheck.status, 0, syntaxCheck.stdout + syntaxCheck.stderr);
  await admission.check(admission.prepare(literalCode));
});
