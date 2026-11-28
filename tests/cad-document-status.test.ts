import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { resolve } from "node:path";
import test from "node:test";
import { createCadRuntime } from "../src/cad";
import { cadMethod } from "../src/cad/methods/document-status";
import type { DocumentPin } from "../src/contracts";

const sourceRoot = resolve(__dirname, "../..");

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
  assert.match(source, /def _cad_document_target\(/);
  assert.match(source, /def _document_data_file\(/);
  assert.match(source, /def _document_snapshot\(/);
  assert.match(source, /def _document_status\(/);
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
