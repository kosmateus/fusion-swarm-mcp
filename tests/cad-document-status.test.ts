import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { resolve } from "node:path";
import test from "node:test";
import { createCadRuntime } from "../src/cad";
import { cadMethod } from "../src/cad/methods/document-status";
import type { DocumentPin } from "../src/contracts";
import { createPythonAdmission } from "../src/python";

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

  assert.match(nameCode, /def _cad_document_pin_names\(/);
  assert.doesNotMatch(nameCode, /_cad_document_pin_identity/);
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
  assert.match(
    nameCode,
    /_cad_document_pin_names\(\{"name":"Exact target","creationId":"target-creation"\}\)/
  );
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
  assert.match(fileIdCode, /pin = _cad_document_cast\(object, json\.loads\(/);
  assert.match(
    fileIdCode,
    /app = _cad_document_cast\(_CadPinApplication\[_CadPinFileIdDocument\], app\)/
  );
  assert.doesNotMatch(
    fileIdCode,
    /_cad_document_pin_(?:validate_version|verify_version|version_data_file)\(|_CadPinVersion(?:Document|DataFile)|document\.version requires/
  );

  assert.match(versionCode, /document\.version requires a file pin/);
  assert.match(versionCode, /_cad_document_pin_verify_version\(/);
  assert.match(versionCode, /_CadPinVersionDocument/);
  assert.match(versionCode, /document\.version mismatch/);
  assert.match(versionCode, /pin = _cad_document_cast\(object, json\.loads\(/);
  assert.match(
    versionCode,
    /app = _cad_document_cast\(_CadPinApplication\[_CadPinVersionDocument\], app\)/
  );
  assert.doesNotMatch(
    versionCode,
    /_cad_document_pin_(?:file_id_data_file|verify_file_id)\(|_CadPinFileIdDocument|\b_Cad(?:Document|DataFile|Application|Products)\b/
  );

  for (const code of [nameCode, fileIdCode, versionCode])
    await admission.check(admission.prepare(code));
});
