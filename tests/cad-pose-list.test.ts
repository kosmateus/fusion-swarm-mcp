import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { resolve } from "node:path";
import test from "node:test";
import { createCadRuntime } from "../src/cad";
import { cadMethod } from "../src/cad/methods/pose-list";
import type { DocumentPin, JsonValue } from "../src/contracts";
import { createPythonAdmission } from "../src/python";
import { preparePinnedPython } from "../src/runtime/python";

const sourceRoot = resolve(__dirname, "../..");
const document: DocumentPin = {
  name: "Pose list target",
  creationId: "pose-list-target-creation",
};
const runtime = createCadRuntime({ sourceRoot, methods: [cadMethod] });
const admission = createPythonAdmission({
  typingRoot: resolve(sourceRoot, "runtime/python/typing"),
});

const prepare = (
  data: JsonValue,
  target: DocumentPin = document,
  requestId = "pose-list"
) => {
  const prepared = runtime.prepare({
    operation: "pose.list",
    data,
    document: target,
    requestId,
  });
  return prepared;
};

const validInput = { schemaVersion: 1, frame: "component" };
const topLevelFunctions = (source: string) =>
  [...source.matchAll(/^def ([A-Za-z_]\w*)\(/gm)].map((match) => match[1]);
const typingClasses = (source: string) =>
  [...source.matchAll(/^\s+class ([A-Za-z_]\w*)\(/gm)].map((match) => match[1]);

test("pose.list prepares only its pinned read-only caller for the exact input", () => {
  const prepared = prepare(validInput, document, "pose-list-public-caller");
  const { code } = prepared.request;

  assert.equal(prepared.operation, "pose.list");
  assert.equal(prepared.request.requestId, "pose-list-public-caller");
  assert.deepEqual(prepared.request.document, document);
  assert.equal(prepared.request.resultMode, "none");
  assert.equal(prepared.request.activateDocument, false);
  assert.equal(prepared.request.documentBinding, "__swarm_document__");
  assert.equal(
    prepared.sourceHash,
    createHash("sha256").update(code).digest("hex")
  );
  assert.match(code, /def pose_list\(/);
  assert.match(code, /Pose manifest requires root-component attributes/);
  assert.match(code, /attributes\.itemByName\("fmcad\.pose", "__index__"\)/);
  assert.match(code, /json\.loads\(attribute\.value\)/);
  assert.match(code, /poses\.sort\(key=lambda pose: str\(pose\["name"\]\)\)/);
  assert.match(code, /"revision": manifest_record\.get\("revision"\)/);
  assert.match(code, /"savedAt": manifest_record\.get\("savedAt"\)/);
  assert.match(code, /"document": manifest_record\.get\("document"\)/);
  assert.match(
    code,
    /doc = _pose_list_cast\("adsk\.core\.Document", globals\(\)\["__swarm_document__"\]\)/
  );
  assert.match(code, /_cad_document_design\(doc\)/);
  assert.match(code, /print\(json\.dumps\(pose_list\(/);
  assert.doesNotMatch(code, /_cad_document_pin_|_cad_document_target_identity/);
  assert.doesNotMatch(code, /\.documents\.item\(/);
  assert.doesNotMatch(code, /class _CadPin/);
  assert.equal([...code.matchAll(/^import json$/gm)].length, 1);
  assert.equal([...code.matchAll(/^import adsk\.core$/gm)].length, 1);
  assert.doesNotMatch(
    code,
    /CAD_HANDLERS|pose_apply|pose_save|pose_delete|pose_evaluate|CadContext|ctx\.resolve|def _cad_document_target\(/
  );
  assert.doesNotMatch(code, /\.activate\(|\.save\(|\.add\(/);
  assert.deepEqual(topLevelFunctions(code), [
    "_cad_document_design",
    "pose_list",
  ]);
  assert.deepEqual(typingClasses(code), ["_CadProducts"]);
});

test("pose.list rejects missing, invalid, and undeclared inputs before compilation", () => {
  assert.throws(
    () => prepare({ frame: "component" }),
    /schemaVersion:1 and frame:component/
  );
  assert.throws(
    () => prepare({ schemaVersion: 2, frame: "component" }),
    /schemaVersion:1 and frame:component/
  );
  assert.throws(
    () => prepare({ schemaVersion: 1, frame: "root" }),
    /schemaVersion:1 and frame:component/
  );
  assert.throws(
    () => prepare({ ...validInput, name: "not declared" }),
    /pose\.list does not support inputs: name/
  );
});

test("pose.list consumes the checked handle and leaves pin guards to Native", async () => {
  const nameDocument = document;
  const fileDocument = { ...document, fileId: "file-1" };
  const versionDocument = { ...document, fileId: "file-1", version: 7 };
  const namePin = prepare(validInput, nameDocument);
  const filePin = prepare(validInput, fileDocument);
  const versionPin = prepare(validInput, versionDocument);
  const nameCode = namePin.request.code;
  const fileCode = filePin.request.code;
  const versionCode = versionPin.request.code;

  assert.equal(fileCode, nameCode);
  assert.equal(versionCode, nameCode);
  assert.deepEqual(topLevelFunctions(nameCode), [
    "_cad_document_design",
    "pose_list",
  ]);
  assert.deepEqual(typingClasses(nameCode), ["_CadProducts"]);
  assert.doesNotMatch(
    nameCode,
    /_cad_document_pin_|_cad_document_target_identity|class _CadPin|\.documents\.item\(/
  );

  const nativeFor = (target: DocumentPin, code: string) =>
    preparePinnedPython(code, target, "none", false, "__swarm_document__");
  const nameNative = nativeFor(nameDocument, nameCode);
  const fileNative = nativeFor(fileDocument, fileCode);
  const versionNative = nativeFor(versionDocument, versionCode);
  assert.doesNotMatch(
    nameNative.code,
    /_swarm_assert_file|dataFile|versionNumber/
  );
  assert.match(fileNative.code, /_swarm_assert_file/);
  assert.match(fileNative.code, /DOCUMENT_FILE_MISMATCH/);
  assert.doesNotMatch(
    fileNative.code,
    /versionNumber|DOCUMENT_VERSION_MISMATCH/
  );
  assert.match(versionNative.code, /_swarm_assert_file/);
  assert.match(versionNative.code, /versionNumber/);
  assert.match(versionNative.code, /DOCUMENT_VERSION_MISMATCH/);
  assert.equal(
    [...nameNative.code.matchAll(/_swarm_documents\.item\(i\)/g)].length,
    1
  );

  await Promise.all(
    [nameNative, fileNative, versionNative].map(async (native) => {
      await admission.check(admission.prepare(native.code));
    })
  );
});

test("pose.list reads and sorts the exact target's local index without model mutation", async () => {
  const prepared = prepare(validInput, document, "pose-list-no-result");
  const native = preparePinnedPython(
    prepared.request.code,
    prepared.request.document,
    prepared.request.resultMode,
    prepared.request.activateDocument,
    prepared.request.documentBinding
  );

  assert.equal(
    native.sourceHash,
    createHash("sha256").update(prepared.request.code).digest("hex")
  );
  assert.equal(
    native.wireHash,
    createHash("sha256").update(native.code).digest("hex")
  );
  assert.match(native.code, /DOCUMENT_IDENTITY_MISMATCH/);
  assert.match(native.code, /_swarm_assert_target\(\)/);
  assert.match(native.code, /"returnValue": None/);
  assert.match(native.code, /_swarm_candidate := _swarm_documents\.item\(i\)/);
  assert.equal(
    [...native.code.matchAll(/_swarm_documents\.item\(i\)/g)].length,
    1
  );
  assert.match(native.code, /"__swarm_document__": _swarm_document/);
  assert.doesNotMatch(native.code, /_swarm_scope|activeDocument|\.activate\(/);
  await admission.check(admission.prepare(native.code));

  const index = {
    Zulu: {
      revision: 3,
      savedAt: "2026-11-29T18:00:00Z",
      document: { creationId: document.creationId, name: document.name },
    },
    Alpha: {
      revision: 1,
      savedAt: "2026-11-28T18:00:00Z",
      document: { creationId: document.creationId, name: document.name },
    },
    malformed: ["ignored"],
  };
  const harness = String.raw`
import contextlib, io, json, sys, types
adsk = types.ModuleType("adsk")
adsk.__path__ = []
core = types.ModuleType("adsk.core")
fusion = types.ModuleType("adsk.fusion")
class Application:
    @staticmethod
    def get():
        return app
core.Application = Application
class Design:
    @staticmethod
    def cast(value):
        return value
fusion.Design = Design
adsk.core, adsk.fusion = core, fusion
sys.modules.update({"adsk": adsk, "adsk.core": core, "adsk.fusion": fusion})

class Attributes:
    def __init__(self, value):
        self.value = value
        self.lookups = []
    def itemByName(self, group, name):
        self.lookups.append((group, name))
        if group != "fmcad.pose" or name != "__index__":
            raise AssertionError("pose.list read an unexpected attribute")
        return types.SimpleNamespace(value=self.value) if self.value is not None else None

class Documents:
    def __init__(self, values):
        self.values, self.count = values, len(values)
        self.itemCalls = []
    def item(self, index):
        self.itemCalls.append(index)
        return self.values[index]

class Document:
    def __init__(self, name, creation_id, index_value):
        self.name, self.creationId = name, creation_id
        self.isValid = True
        self.allDocumentReferences = types.SimpleNamespace(count=0)
        self.attributes = Attributes(index_value)
        self.rootComponent = types.SimpleNamespace(attributes=self.attributes)
        self.products = types.SimpleNamespace(
            itemByProductType=lambda product_type: self
            if product_type == "DesignProductType" else None,
            rootComponent=self.rootComponent,
        )
        self.activateCalls = 0
    def activate(self):
        self.activateCalls += 1
        app.activeDocument = self
        return True

peer = Document("Peer", "peer-creation", None)
target = Document(
    "Pose list target",
    "pose-list-target-creation",
    ${JSON.stringify(JSON.stringify(index))},
)
app = types.SimpleNamespace(documents=Documents([peer, target]), activeDocument=peer)
caller_stdout = io.StringIO()
scope = {}
with contextlib.redirect_stdout(caller_stdout):
    exec(compile(${JSON.stringify(native.code)}, "<native-pose-list>", "exec"), scope)
populated_stdout = caller_stdout.getvalue()
populated_item_calls = list(app.documents.itemCalls)
active_is_peer_after_populated = app.activeDocument is peer
target.attributes.value = None
caller_stdout = io.StringIO()
with contextlib.redirect_stdout(caller_stdout):
    exec(compile(${JSON.stringify(native.code)}, "<native-pose-list-empty>", "exec"), scope)
print(json.dumps({
    "callerStdout": populated_stdout,
    "emptyStdout": caller_stdout.getvalue(),
    "nativeResult": json.loads(scope["_mcp_result"]),
    "activeIsPeer": app.activeDocument is peer,
    "activeIsPeerAfterPopulated": active_is_peer_after_populated,
    "populatedItemCalls": populated_item_calls,
    "emptyItemCalls": list(app.documents.itemCalls),
    "peerLookups": peer.attributes.lookups,
    "targetLookups": target.attributes.lookups,
    "activationCalls": target.activateCalls,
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
    emptyStdout: string;
    nativeResult: {
      swarmSourceHash: string;
      document: DocumentPin;
      returnValue: unknown;
    };
    activeIsPeer: boolean;
    activeIsPeerAfterPopulated: boolean;
    populatedItemCalls: number[];
    emptyItemCalls: number[];
    peerLookups: unknown[];
    targetLookups: unknown[];
    activationCalls: number;
  };
  assert.deepEqual(JSON.parse(result.callerStdout), {
    schemaVersion: 1,
    operation: "pose.list",
    status: "pass",
    success: true,
    documentIdentity: {
      creationId: document.creationId,
      name: document.name,
    },
    units: { length: "cm", angle: "rad" },
    frame: {
      space: "component",
      component: { kind: "component", name: "root" },
    },
    associativity: "snapshot",
    method:
      "GM18 named product states; local manifest, not a native ConfigurationTable",
    provenance: { requirement: "GM18", source: "docs/POSES.md" },
    warnings: [],
    limitations: [
      "Local attribute manifest, not a native Fusion ConfigurationTable.",
      "Fill/spring/route/service states are manifest-carried; their mass/force effect is resolved by GM12/GM23, not recomputed here.",
    ],
    affected: [],
    poses: [
      {
        name: "Alpha",
        revision: 1,
        savedAt: "2026-11-28T18:00:00Z",
        document: { creationId: document.creationId, name: document.name },
      },
      {
        name: "Zulu",
        revision: 3,
        savedAt: "2026-11-29T18:00:00Z",
        document: { creationId: document.creationId, name: document.name },
      },
    ],
    count: 2,
  });
  assert.equal(result.nativeResult.swarmSourceHash, prepared.sourceHash);
  assert.deepEqual(result.nativeResult.document, document);
  assert.equal(result.nativeResult.returnValue, null);
  assert.deepEqual(
    {
      activeIsPeer: result.activeIsPeer,
      activeIsPeerAfterPopulated: result.activeIsPeerAfterPopulated,
      populatedItemCalls: result.populatedItemCalls,
      emptyItemCalls: result.emptyItemCalls,
      peerLookups: result.peerLookups,
      targetLookups: result.targetLookups,
      activationCalls: result.activationCalls,
    },
    {
      activeIsPeer: true,
      activeIsPeerAfterPopulated: true,
      populatedItemCalls: [0, 1],
      emptyItemCalls: [0, 1, 0, 1],
      peerLookups: [],
      targetLookups: [
        ["fmcad.pose", "__index__"],
        ["fmcad.pose", "__index__"],
      ],
      activationCalls: 0,
    }
  );
  const empty = JSON.parse(result.emptyStdout) as {
    count: number;
    poses: unknown[];
  };
  assert.equal(empty.count, 0);
  assert.deepEqual(empty.poses, []);
});
