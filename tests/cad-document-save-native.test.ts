import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import path from "node:path";
import test from "node:test";
import { createCadRuntime } from "../src/cad/compiler";
import { cadMethod } from "../src/cad/private/document-save-native";
import { createPythonAdmission } from "../src/python";
import { preparePinnedPython } from "../src/runtime/python";

const document = {
  name: "Owned Save Fixture",
  creationId: "creation-42",
  fileId: "file-42",
  version: 7,
} as const;

const data = {
  projectId: "project-42",
  fileId: document.fileId,
  creationId: document.creationId,
  version: document.version,
  description: "Authorized save save-operation-42",
};

const nativeCode = (): string => {
  const runtime = createCadRuntime({
    sourceRoot: process.cwd(),
    methods: [cadMethod],
  });
  const prepared = runtime.prepare({
    operation: "document.save_native",
    data,
    document,
    requestId: "child-save-request-42",
  });
  return preparePinnedPython(
    prepared.request.code,
    document,
    "none",
    false,
    "__swarm_document__"
  ).code;
};

const runNative = (
  patch: Record<string, unknown> = {}
): Record<string, unknown> => {
  const scenario = Buffer.from(JSON.stringify(patch)).toString("base64");
  const payload = Buffer.from(nativeCode()).toString("base64");
  const script = `
import base64, json, sys, types
scenario = json.loads(base64.b64decode("${scenario}"))
payload = base64.b64decode("${payload}").decode("utf-8")
adsk = types.ModuleType("adsk")
adsk.__path__ = []
core = types.ModuleType("adsk.core")
sys.modules["adsk"] = adsk
sys.modules["adsk.core"] = core
adsk.core = core
core.DataFile = type("DataFile", (), {})
core.Document = type("Document", (), {})
calls = []
project = types.SimpleNamespace(id=scenario.get("projectId", "project-42"))
file = types.SimpleNamespace(
    id=scenario.get("fileId", "file-42"),
    versionNumber=scenario.get("version", 7),
    parentProject=project,
    isReadOnly=scenario.get("isReadOnly", False),
    isComplete=scenario.get("isComplete", True),
)
class Document:
    name = "Owned Save Fixture"
    creationId = "creation-42"
    isValid = True
    isSaved = True
    isModified = scenario.get("modified", True)
    dataFile = file
    def save(self, description):
        calls.append(description)
        if scenario.get("saveRaises"):
            raise RuntimeError("reply lost after save entry")
        return scenario.get("accepted", True)
doc = Document()
class Documents:
    count = 1
    def item(self, index):
        return doc
app = types.SimpleNamespace(
    documents=Documents(),
    activeDocument=None if scenario.get("inactive") else doc,
    userInterface=types.SimpleNamespace(
        activeCommand=scenario.get("activeCommand", "")
    ),
)
class Application:
    @staticmethod
    def get():
        return app
core.Application = Application
exec(compile(payload, "<native-save-payload>", "exec"), {"__name__": "__main__"})
print(json.dumps({"calls": calls}))
`;
  const execution = spawnSync("python3", ["-I", "-S", "-B", "-c", script], {
    encoding: "utf8",
  });
  assert.equal(execution.status, 0, execution.stderr);
  const lines = execution.stdout.trim().split("\n");
  const result = JSON.parse(lines.at(-2)!) as Record<string, unknown>;
  result["calls"] = (JSON.parse(lines.at(-1)!) as Record<string, unknown>)[
    "calls"
  ];
  return result;
};

test("private save child compiles only the pinned one-save handler", () => {
  const runtime = createCadRuntime({
    sourceRoot: process.cwd(),
    methods: [cadMethod],
  });
  const prepared = runtime.prepare({
    operation: "document.save_native",
    data,
    document,
    requestId: "child-save-request-42",
  });
  const code = prepared.request.code;
  const native = preparePinnedPython(
    code,
    document,
    "none",
    false,
    "__swarm_document__"
  );

  assert.match(code, /def _document_save_native\(/);
  assert.match(code, /doc\.save\(description\)/);
  assert.equal((code.match(/\.save\(/g) ?? []).length, 1);
  assert.doesNotMatch(code, /["'](?:requestId|operationId)["']\s*:/);
  assert.doesNotMatch(code, /saveAs|\.open\(|\.close\(|activate\(/);
  assert.doesNotMatch(code, /document\.clear|document\.status|CAD_HANDLERS/);
  assert.equal(
    prepared.sourceHash,
    createHash("sha256").update(code).digest("hex")
  );
  assert.equal(
    native.wireHash,
    createHash("sha256").update(native.code).digest("hex")
  );
  // The pin wrapper and the isolated caller scope each need their own import.
  assert.equal((native.code.match(/import adsk\.core/g) ?? []).length, 2);
  assert.match(native.code, /creationId == "creation-42"/);
  assert.match(native.code, /file\.id != "file-42"/);
  assert.match(native.code, /versionNumber != 7/);
});

test("private save child rejects an unpinned target or altered child identity", () => {
  const runtime = createCadRuntime({
    sourceRoot: process.cwd(),
    methods: [cadMethod],
  });

  assert.throws(
    () =>
      runtime.prepare({
        operation: "document.save_native",
        data: { ...data, fileId: "different-file" },
        document,
        requestId: "child-save-request-42",
      }),
    /fileId|target/i
  );
  assert.throws(
    () =>
      runtime.prepare({
        operation: "document.save_native",
        data,
        document: { ...document, version: 8 },
        requestId: "child-save-request-42",
      }),
    /version|target/i
  );
});

test("exact prepared private save child passes strict Python admission", async () => {
  const runtime = createCadRuntime({
    sourceRoot: process.cwd(),
    methods: [cadMethod],
  });
  const prepared = runtime.prepare({
    operation: "document.save_native",
    data,
    document,
    requestId: "child-save-request-42",
  });
  const native = preparePinnedPython(
    prepared.request.code,
    document,
    "none",
    false,
    "__swarm_document__"
  );
  const admission = createPythonAdmission({
    typingRoot: path.join(process.cwd(), "runtime/python/typing"),
  });
  await admission.check(admission.prepare(native.admissionCode));
});

test("exact pinned dirty target makes one canonical Document.save call", () => {
  const result = runNative();
  assert.deepEqual(result["calls"], ["Authorized save save-operation-42"]);
  assert.match(String(result["status"]), /^accepted$/);
  assert.equal(result["accepted"], true);
  assert.equal(result["saveAttempted"], true);
});

test("clean target is a no-op even when it is inactive, read-only and cloud-incomplete", () => {
  const result = runNative({
    modified: false,
    inactive: true,
    isReadOnly: true,
    isComplete: false,
  });
  assert.equal(result["status"], "noop");
  assert.equal(result["changed"], false);
  assert.equal(result["cloudComplete"], false);
  assert.deepEqual(result["calls"], []);
});

test("native identity, activity, command and writability drift block before save", () => {
  for (const scenario of [
    { projectId: "other-project" },
    { inactive: true },
    { activeCommand: "ExtrudeCommand" },
    { isReadOnly: true },
    { isComplete: false },
  ]) {
    const result = runNative(scenario);
    assert.equal(result["status"], "blocked");
    assert.deepEqual(result["calls"], []);
  }
});

test("save exception remains unknown and a false SDK result remains failed", () => {
  const uncertain = runNative({ saveRaises: true });
  assert.equal(uncertain["status"], "unknown");
  assert.equal(uncertain["accepted"], null);
  assert.equal(uncertain["saveAttempted"], true);
  assert.deepEqual(uncertain["calls"], ["Authorized save save-operation-42"]);

  const rejected = runNative({ accepted: false });
  assert.equal(rejected["status"], "failed");
  assert.equal(rejected["accepted"], false);
  assert.equal(rejected["saveAttempted"], true);
  assert.deepEqual(rejected["calls"], ["Authorized save save-operation-42"]);
});
