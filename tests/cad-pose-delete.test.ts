import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import path from "node:path";
import test from "node:test";
import { createCadRuntime, loadCadMethodModules } from "../src/cad";
import { cadMethod } from "../src/cad/methods/pose-delete";
import type { BrokerPort, DocumentPin, JsonValue } from "../src/contracts";
import { createPythonAdmission } from "../src/python";
import { preparePinnedPython } from "../src/runtime/python";

const sourceRoot = path.resolve(__dirname, "../..");
const methods = loadCadMethodModules(
  path.resolve(__dirname, "../src/cad/methods")
);
const runtime = createCadRuntime({ sourceRoot, methods: [cadMethod] });
const data = {
  schemaVersion: 1,
  frame: "component",
  name: "TargetPose",
  confirm: true,
};
const document: DocumentPin = {
  name: "Pose fixture",
  creationId: "pose-owned",
};

const prepare = (
  input: JsonValue = data,
  pin: DocumentPin = document,
  requestId = "pose-delete-offline"
) =>
  runtime.prepare({
    operation: "pose.delete",
    data: input,
    document: pin,
    requestId,
  });

const pythonHarness = (
  code: string,
  initialIndex?: string,
  addResult: "attribute" | "none" | "false" = "attribute",
  rootAttributes: "value" | "none" | "missing" = "value"
) => String.raw`
import contextlib, io, json, sys, types

adsk = types.ModuleType("adsk")
adsk.__path__ = []
adsk.core = types.ModuleType("adsk.core")
adsk.fusion = types.ModuleType("adsk.fusion")
sys.modules.update({"adsk": adsk, "adsk.core": adsk.core, "adsk.fusion": adsk.fusion})

class Attribute:
    def __init__(self, value):
        self.value = value

class Attributes:
    def __init__(self, initial, add_result):
        self.values = {}
        self.add_result = add_result
        self.reads = []
        self.writes = []
        if initial is not None:
            self.values[("fmcad.pose", "__index__")] = Attribute(initial)
    def itemByName(self, group, name):
        self.reads.append((group, name))
        return self.values.get((group, name))
    def add(self, group, name, value):
        self.writes.append((group, name, value))
        self.values[(group, name)] = Attribute(value)
        if self.add_result == "none":
            return None
        if self.add_result == "false":
            return False
        return self.values[(group, name)]

raw_index = ${initialIndex === undefined ? "None" : JSON.stringify(initialIndex)}
attributes = Attributes(raw_index, ${JSON.stringify(addResult)})
class Root:
    def __init__(self, value, mode):
        self.value = value
        self.mode = mode
        self.attribute_reads = 0
    @property
    def attributes(self):
        self.attribute_reads += 1
        if self.mode == "missing":
            raise AttributeError("attributes")
        if self.mode == "none":
            return None
        return self.value

root = Root(attributes, ${JSON.stringify(rootAttributes)})
design = types.SimpleNamespace(rootComponent=root)
adsk.fusion.Design = types.SimpleNamespace(
    cast=lambda value: value if value is design else None
)

class Items:
    def __init__(self, values):
        self.values = values
        self.count = len(values)
        self.reads = 0
    def item(self, index):
        self.reads += 1
        return self.values[index]

class Document:
    def __init__(self, name, creation_id, product):
        self.name = name
        self.creationId = creation_id
        self.allDocumentReferences = types.SimpleNamespace(count=0)
        self.products = types.SimpleNamespace(
            itemByProductType=lambda kind: product if kind == "DesignProductType" else None
        )

target = Document("Pose fixture", "pose-owned", design)
peer = Document("Peer", "peer-owned", types.SimpleNamespace())
documents = Items([peer, target])
app = types.SimpleNamespace(
    documents=documents,
    activeDocument=peer,
)
adsk.core.Application = types.SimpleNamespace(get=lambda: app)

joint_state = {"rotation": 0.25, "slide": 4.0}
joint_before = json.dumps(joint_state, sort_keys=True)
captured = io.StringIO()
caller_globals = {"__swarm_document__": target}
try:
    with contextlib.redirect_stdout(captured):
        exec(compile(${JSON.stringify(code)}, "<pose-delete>", "exec"), caller_globals)
    outcome = {"result": json.loads(captured.getvalue())}
except Exception as error:
    outcome = {"errorType": type(error).__name__, "error": str(error)}
outcome["rootAttributeReads"] = root.attribute_reads
outcome["indexReads"] = attributes.reads
outcome["indexWrites"] = attributes.writes
outcome["docIsBoundTarget"] = caller_globals.get("doc") is target
outcome["documentReads"] = documents.reads
outcome["storedIndex"] = (
    attributes.values[("fmcad.pose", "__index__")].value
    if ("fmcad.pose", "__index__") in attributes.values
    else None
)
outcome["activeIsPeer"] = app.activeDocument is peer
outcome["jointStateUnchanged"] = json.dumps(joint_state, sort_keys=True) == joint_before
print(json.dumps(outcome))
`;

const runPython = (
  code: string,
  initialIndex?: string,
  addResult: "attribute" | "none" | "false" = "attribute",
  rootAttributes: "value" | "none" | "missing" = "value"
) => {
  const result = spawnSync(
    process.env["PYTHON"] ?? "python3",
    [
      "-I",
      "-S",
      "-B",
      "-c",
      pythonHarness(code, initialIndex, addResult, rootAttributes),
    ],
    { encoding: "utf8", timeout: 15_000, maxBuffer: 1024 * 1024 }
  );
  assert.equal(result.error, undefined, result.error?.message);
  assert.equal(result.status, 0, result.stdout + result.stderr);
  return JSON.parse(result.stdout) as {
    readonly result?: Record<string, unknown>;
    readonly errorType?: string;
    readonly error?: string;
    readonly rootAttributeReads: number;
    readonly docIsBoundTarget: boolean;
    readonly documentReads: number;
    readonly indexReads: readonly (readonly string[])[];
    readonly indexWrites: readonly (readonly string[])[];
    readonly storedIndex: string | null;
    readonly activeIsPeer: boolean;
    readonly jointStateUnchanged: boolean;
  };
};

test("pose.delete is discovered as one public CAD method", () => {
  assert.equal(
    methods.filter((method) => method.operation === "pose.delete").length,
    1
  );
  assert.equal(cadMethod.resultMode, "none");
  assert.equal(cadMethod.activateDocument, false);
  assert.equal(cadMethod.documentBinding, "__swarm_document__");
});

test("pose.delete emits the minimal input-specific closure and no-result Native payload", async () => {
  const pins: readonly DocumentPin[] = [
    document,
    { ...document, fileId: "pose-file" },
    { ...document, fileId: "pose-file", version: 7 },
  ];
  const admission = createPythonAdmission({
    typingRoot: path.resolve(sourceRoot, "runtime/python/typing"),
  });

  for (const pin of pins) {
    const prepared = prepare(data, pin);
    const code = prepared.request.code;
    assert.equal(prepared.request.resultMode, "none");
    assert.equal(prepared.request.activateDocument, false);
    assert.equal(prepared.request.documentBinding, "__swarm_document__");
    assert.deepEqual(prepared.request.document, pin);
    assert.equal(
      prepared.sourceHash,
      createHash("sha256").update(code).digest("hex")
    );

    assert.match(
      code,
      /doc = _cad_document_cast\("adsk\.core\.Document", globals\(\)\["__swarm_document__"\]\)/
    );
    assert.doesNotMatch(
      code,
      /application\.documents|_cad_document_pin|_cad_document_target|_CadPin/
    );
    assert.equal(
      (code.match(/from typing import Protocol as _CAD_PROTOCOL/g) ?? [])
        .length,
      1
    );
    assert.deepEqual(
      code.match(/^[ \t]*import json(?:[ \t]+as[ \t]+\w+)?[ \t]*$/gm),
      ["import json as _pose_delete_json"]
    );
    assert.match(
      code,
      /print\(_pose_delete_json\.dumps\(pose_delete\(attributes, "TargetPose", doc\.name, doc\.creationId\), allow_nan=False\)\)/
    );
    assert.doesNotMatch(code, /print\(json\.dumps\(/);

    assert.match(code, /def _pose_delete_read_index\(/);
    assert.match(code, /def _pose_delete_write_index\(/);
    assert.match(code, /def pose_delete\(/);
    assert.doesNotMatch(code, /\bconfirm\b/);
    assert.match(code, /No saved pose named /);
    assert.match(code, /Pose manifest requires root-component attributes/);
    assert.match(code, /design\.rootComponent/);
    assert.match(
      code,
      /root = _cad_document_cast\("object", design\.rootComponent\)/
    );
    assert.equal(
      (code.match(/getattr\(root, "attributes", None\)/g) ?? []).length,
      1
    );
    assert.doesNotMatch(code, /hasattr\(root, ['"]attributes['"]\)/);
    assert.doesNotMatch(code, /root_value|root = root_value/);
    assert.match(code, /attributes\.add\(/);
    assert.doesNotMatch(
      code,
      /pose_(?:save|list|apply|evaluate)\b|_pose_(?:apply_manifest|resolve_refs|restore|capture)\b|joint\.drive|param\.apply|ctx\.(?:resolve|call)|findEntityByToken|\.occurrences\b|\.bRepBodies\b/
    );
    assert.doesNotMatch(code, /datetime|_POSE_SCHEMA|_pose_manifest/);
    assert.doesNotMatch(code, /activeDocument\s*=|activate\(/);

    const native = preparePinnedPython(
      prepared.request.code,
      prepared.request.document,
      prepared.request.resultMode,
      prepared.request.activateDocument,
      prepared.request.documentBinding
    );
    assert.doesNotMatch(native.code, /_swarm_scope/);
    assert.match(native.code, /"__swarm_document__": _swarm_document/);
    assert.doesNotMatch(native.code, /activeDocument|\.activate\(\)/);
    assert.equal(
      native.code.includes("DOCUMENT_FILE_MISMATCH"),
      pin.fileId !== undefined
    );
    assert.equal(
      native.code.includes("DOCUMENT_VERSION_MISMATCH"),
      pin.version !== undefined
    );
    const callerPosition = native.code.indexOf("exec(compile(");
    assert.ok(callerPosition >= 0);
    assert.ok(
      native.code.lastIndexOf("_swarm_assert_target()", callerPosition) >= 0
    );
    assert.ok(
      native.code.indexOf("_swarm_assert_target()", callerPosition) >
        callerPosition
    );
    assert.doesNotMatch(native.code, /_swarm_scope\.get\("_mcp_result"\)/);
    assert.doesNotMatch(native.code, /_swarm_scope\["_mcp_result"\]/);
    assert.match(native.code, /"returnValue": None/);
    const certificate = await admission.check(admission.prepare(native.code));
    assert.equal(
      certificate.report.status,
      "passed",
      JSON.stringify(certificate.report)
    );
  }
});

test("pose.delete reads root attributes once and rejects missing or None attributes", () => {
  const code = prepare().request.code;
  const index = JSON.stringify({ TargetPose: { revision: 1 } });
  const present = runPython(code, index);
  assert.equal(present.error, undefined);
  assert.equal(present.rootAttributeReads, 1);

  for (const rootAttributes of ["none", "missing"] as const) {
    const absent = runPython(code, index, "attribute", rootAttributes);
    assert.equal(absent.errorType, "ValueError");
    assert.equal(
      absent.error,
      "Pose manifest requires root-component attributes"
    );
    assert.equal(absent.rootAttributeReads, 1);
    assert.deepEqual(absent.indexReads, []);
    assert.deepEqual(absent.indexWrites, []);
  }
});

test("pose.delete removes only the named record and preserves the GM18 envelope", () => {
  const index = {
    TargetPose: {
      schema: "fmcad.pose.manifest.v1",
      name: "TargetPose",
      revision: 4,
      joints: [{ joint: { token: "joint-secret" }, rotation: "30 deg" }],
    },
    KeepPose: {
      schema: "fmcad.pose.manifest.v1",
      name: "KeepPose",
      revision: 9,
      visibility: [{ ref: { token: "body-secret" }, visible: false }],
    },
  };
  const outcome = runPython(prepare().request.code, JSON.stringify(index));

  assert.equal(outcome.error, undefined);
  assert.deepEqual(outcome.result, {
    schemaVersion: 1,
    operation: "pose.delete",
    status: "pass",
    success: true,
    documentIdentity: { creationId: "pose-owned", name: "Pose fixture" },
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
    name: "TargetPose",
    deleted: true,
    revision: 4,
  });
  assert.deepEqual(JSON.parse(outcome.storedIndex ?? "null"), {
    KeepPose: index.KeepPose,
  });
  assert.deepEqual(outcome.indexReads, [["fmcad.pose", "__index__"]]);
  assert.equal(outcome.indexWrites.length, 1);
  assert.deepEqual(outcome.indexWrites[0]?.slice(0, 2), [
    "fmcad.pose",
    "__index__",
  ]);
  assert.equal(outcome.activeIsPeer, true);
  assert.equal(outcome.docIsBoundTarget, true);
  assert.equal(outcome.documentReads, 0);
  assert.equal(outcome.jointStateUnchanged, true);
});

test("pose.delete preserves missing, empty, malformed, and unknown-index failures", () => {
  const code = prepare().request.code;
  const missing = runPython(code);
  assert.equal(missing.errorType, "ValueError");
  assert.equal(missing.error, "No saved pose named TargetPose");
  assert.equal(missing.indexWrites.length, 0);

  const empty = runPython(code, "{}");
  assert.equal(empty.errorType, "ValueError");
  assert.equal(empty.error, "No saved pose named TargetPose");
  assert.equal(empty.indexWrites.length, 0);

  const nonObject = runPython(code, "[]");
  assert.equal(nonObject.errorType, "ValueError");
  assert.equal(nonObject.error, "No saved pose named TargetPose");
  assert.equal(nonObject.indexWrites.length, 0);

  const malformed = runPython(code, "{");
  assert.equal(malformed.errorType, "JSONDecodeError");
  assert.equal(malformed.indexWrites.length, 0);

  const unknown = runPython(
    code,
    JSON.stringify({ OtherPose: { revision: 1 } })
  );
  assert.equal(unknown.errorType, "ValueError");
  assert.equal(unknown.error, "No saved pose named TargetPose");
  assert.equal(unknown.indexWrites.length, 0);
});

test("pose.delete keeps legacy handling of malformed records and failed attribute writes", () => {
  const nonObjectRecord = runPython(
    prepare().request.code,
    JSON.stringify({ TargetPose: "legacy-record" })
  );
  assert.equal(nonObjectRecord.error, undefined);
  assert.equal(nonObjectRecord.result?.["revision"], null);
  assert.deepEqual(JSON.parse(nonObjectRecord.storedIndex ?? "null"), {});

  for (const addResult of ["none", "false"] as const) {
    const failedWrite = runPython(
      prepare().request.code,
      JSON.stringify({ TargetPose: { revision: 2 } }),
      addResult
    );
    assert.equal(failedWrite.errorType, "RuntimeError");
    assert.equal(
      failedWrite.error,
      "Store pose index failed; inspect the document for partial changes"
    );
  }
});

test("pose.delete rejects invalid inputs before submitting broker work", async () => {
  const invalidInputs: readonly JsonValue[] = [
    null,
    [],
    { schemaVersion: 1, frame: "component", name: "TargetPose" },
    {
      schemaVersion: 1,
      frame: "component",
      name: "TargetPose",
      confirm: false,
    },
    {
      schemaVersion: 1,
      frame: "component",
      name: "TargetPose",
      confirm: "true",
    },
    {
      schemaVersion: 2,
      frame: "component",
      name: "TargetPose",
      confirm: true,
    },
    {
      schemaVersion: 1,
      frame: "document",
      name: "TargetPose",
      confirm: true,
    },
    {
      schemaVersion: 1,
      frame: "component",
      name: "   ",
      confirm: true,
    },
    {
      schemaVersion: 1,
      frame: "component",
      name: "TargetPose",
      confirm: true,
      unexpected: true,
    },
  ];
  let submissions = 0;
  const broker: BrokerPort = {
    submit: async (_clientId, request) => {
      submissions += 1;
      return {
        id: "unexpected",
        requestId: request.requestId,
        state: "failed",
        sourceHash: "",
      };
    },
    get: async () => {
      throw new Error("unexpected broker get");
    },
    cancel: async () => {
      throw new Error("unexpected broker cancel");
    },
    status: async () => {
      throw new Error("unexpected broker status");
    },
    control: async () => {
      throw new Error("unexpected broker control");
    },
  };

  for (const input of invalidInputs) {
    await assert.rejects(
      runtime.execute(broker, "pose-delete-invalid-input", {
        operation: "pose.delete",
        data: input,
        document,
      })
    );
  }
  assert.equal(submissions, 0);
});
