import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { resolve } from "node:path";
import test from "node:test";
import { createCadRuntime, loadCadMethodModules } from "../src/cad";
import type { BrokerPort, DocumentPin, JsonValue } from "../src/contracts";
import { createPythonAdmission } from "../src/python";
import { preparePinnedPython } from "../src/runtime/python";

const sourceRoot = resolve(__dirname, "../..");
const methods = loadCadMethodModules(resolve(__dirname, "../src/cad/methods"));
const method = methods.find(({ operation }) => operation === "pose.save");
assert.ok(method);
assert.equal(
  methods.filter(({ operation }) => operation === "pose.save").length,
  1
);

const runtime = createCadRuntime({ sourceRoot, methods });
const document: DocumentPin = {
  name: "Pose save fixture",
  creationId: "pose-save-creation",
};

const prepare = (data: JsonValue, pin: DocumentPin = document) =>
  runtime.prepare({
    operation: "pose.save",
    data,
    document: pin,
    requestId: "pose-save-offline",
  });

const pythonHarness = String.raw`
import contextlib, io, json, sys, types

request = json.load(sys.stdin)
document_item_calls = []

class Attribute:
    def __init__(self, value):
        self.value = value

class Attributes:
    def __init__(self, initial):
        self.values = {}
        if initial:
            self.values[("fmcad.pose", "__index__")] = json.dumps(initial)
        self.add_calls = []
    def itemByName(self, group, name):
        value = self.values.get((group, name))
        return Attribute(value) if value is not None else None
    def add(self, group, name, value):
        self.add_calls.append((group, name, value))
        self.values[(group, name)] = value
        return Attribute(value)

class Design:
    def __init__(self, document):
        self.parentDocument = document
        self.rootComponent = types.SimpleNamespace(attributes=Attributes(request.get("seedIndex")))
    @staticmethod
    def cast(value):
        return value if isinstance(value, Design) else None

class Document:
    def __init__(self, name, creation_id):
        self.name, self.creationId = name, creation_id
        self.isValid = True
        self.allDocumentReferences = types.SimpleNamespace(count=0)
        self.activate_calls = self.save_calls = 0
        self.design = Design(self)
        self.products = types.SimpleNamespace(
            itemByProductType=lambda product_type: self.design if product_type == "DesignProductType" else None
        )
    def activate(self):
        self.activate_calls += 1
        raise AssertionError("pose.save must not activate a document")
    def save(self, *args):
        self.save_calls += 1
        raise AssertionError("pose.save must not save the document")

peer = Document("Peer document", "peer-creation")
target = Document(request["document"]["name"], request["document"]["creationId"])
for key, value in request.get("targetOverrides", {}).items():
    setattr(target, key, value)
documents = [peer, target]
app = types.SimpleNamespace(
    documents=types.SimpleNamespace(
        count=len(documents),
        item=lambda index: (document_item_calls.append(index), documents[index])[1],
    )
)
adsk = types.ModuleType("adsk")
adsk.__path__ = []
adsk.core = types.ModuleType("adsk.core")
adsk.fusion = types.ModuleType("adsk.fusion")
adsk.core.Application = types.SimpleNamespace(get=lambda: app)
adsk.fusion.Design = Design
sys.modules.update({"adsk": adsk, "adsk.core": adsk.core, "adsk.fusion": adsk.fusion})

output = io.StringIO()
scope = {"__name__": "__main__", "__swarm_document__": target}
try:
    with contextlib.redirect_stdout(output):
        exec(compile(request["code"], "<pose-save-payload>", "exec"), scope)
    result = json.loads(output.getvalue())
    execution = {"result": result}
except Exception as error:
    execution = {"errorType": type(error).__name__, "error": str(error)}

attributes = target.design.rootComponent.attributes
raw_index = attributes.values.get(("fmcad.pose", "__index__"))
print(json.dumps({
    "execution": execution,
    "index": json.loads(raw_index) if raw_index is not None else {},
    "addCalls": attributes.add_calls,
    "targetActivationCalls": target.activate_calls,
    "targetSaveCalls": target.save_calls,
    "peerActivationCalls": peer.activate_calls,
    "peerSaveCalls": peer.save_calls,
    "boundDocumentIsTarget": scope.get("doc") is target,
    "documentItemCalls": document_item_calls,
}))
`;

const execute = (
  code: string,
  seedIndex?: Readonly<Record<string, unknown>>,
  pin: DocumentPin = document,
  targetOverrides: Readonly<Record<string, unknown>> = {}
) => {
  const result = spawnSync(
    process.env["PYTHON"] ?? "python3",
    ["-I", "-S", "-B", "-c", pythonHarness],
    {
      input: JSON.stringify({
        code,
        document: pin,
        seedIndex,
        targetOverrides,
      }),
      encoding: "utf8",
      timeout: 15_000,
    }
  );
  assert.equal(result.error, undefined, result.error?.message);
  assert.equal(result.status, 0, result.stdout + result.stderr);
  return JSON.parse(result.stdout) as {
    execution: Record<string, unknown>;
    index: Record<string, unknown>;
    addCalls: readonly (readonly unknown[])[];
    targetActivationCalls: number;
    targetSaveCalls: number;
    peerActivationCalls: number;
    peerSaveCalls: number;
    boundDocumentIsTarget: boolean;
    documentItemCalls: readonly number[];
  };
};

const success = (execution: Record<string, unknown>) => {
  assert.equal(execution["errorType"], undefined, JSON.stringify(execution));
  return execution["result"] as Record<string, unknown>;
};

const expectedContract = (
  name: string,
  revision: number,
  manifest: Record<string, unknown>
) => ({
  schemaVersion: 1,
  operation: "pose.save",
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
  name,
  revision,
  manifest,
  identity: {
    creationId: document.creationId,
    name: document.name,
  },
  changed: true,
});

const expectedManifest = (
  name: string,
  revision: number,
  data: Record<string, unknown>,
  identity = { creationId: document.creationId, name: document.name }
) => ({
  schema: "fmcad.pose.manifest.v1",
  name,
  revision,
  document: identity,
  savedAt: "<dynamic>",
  joints: data["joints"] ?? [],
  parameters: data["parameters"] ?? [],
  visibility: data["visibility"] ?? [],
  fillState: data["fillState"] ?? null,
  springState: data["springState"] ?? null,
  routeVariant: data["routeVariant"] ?? null,
  service: data["service"] ?? null,
});

const assertContract = (
  actual: Record<string, unknown>,
  name: string,
  revision: number,
  data: Record<string, unknown>
) => {
  const manifest = actual["manifest"] as Record<string, unknown>;
  const savedAt = manifest["savedAt"];
  assert.equal(typeof savedAt, "string");
  assert.match(savedAt as string, /^\d{4}-\d\d-\d\dT.*\+00:00$/);
  assert.ok(Number.isFinite(Date.parse(savedAt as string)));
  assert.deepEqual(
    { ...actual, manifest: { ...manifest, savedAt: "<dynamic>" } },
    expectedContract(name, revision, expectedManifest(name, revision, data))
  );
};

const minimalData = {
  schemaVersion: 1,
  frame: "component",
  name: "Minimal",
} as const;

const emittedPoseFunctions = (source: string) =>
  [...source.matchAll(/^def (_pose_save_[A-Za-z_0-9]+)\(/gm)]
    .map((match) => match[1] ?? "")
    .sort();

test("pose.save stores the complete historical manifest without resolving carried refs", () => {
  const data = {
    schemaVersion: 1,
    frame: "component",
    name: "Service",
    revision: 3,
    joints: [
      {
        joint: { alias: "unknown-joint", query: { token: "opaque-joint" } },
        rotation: "30 deg",
      },
    ],
    parameters: [{ name: "wall", expression: "2 mm" }],
    visibility: [
      { ref: { alias: "unknown-body", token: "opaque-body" }, visible: false },
    ],
    fillState: "EMPTY",
    springState: "COCKED",
    routeVariant: "service-route",
    service: { disconnections: ["tank-dock"] },
  };
  const prepared = prepare(data);
  const run = execute(prepared.request.code);
  const result = success(run.execution);

  assertContract(result, "Service", 3, data);
  assert.deepEqual(run.index["Service"], result["manifest"]);
  assert.equal(run.addCalls.length, 1);
  assert.deepEqual(run.addCalls[0]?.slice(0, 2), ["fmcad.pose", "__index__"]);
  assert.equal(run.targetActivationCalls, 0);
  assert.equal(run.targetSaveCalls, 0);
  assert.equal(run.peerActivationCalls, 0);
  assert.equal(run.peerSaveCalls, 0);
  assert.equal(run.boundDocumentIsTarget, true);
  assert.deepEqual(run.documentItemCalls, []);
  assert.match(prepared.request.code, /not a native ConfigurationTable/);
  assert.doesNotMatch(
    prepared.request.code,
    /adsk\.(?:core|fusion)\.ConfigurationTable|\.configurationTable|ConfigurationTable\(|joint\.drive|param\.apply|ctx\.resolve/
  );
});

test("pose.save uses empty manifest defaults and only the minimal save closure", () => {
  const prepared = prepare(minimalData);
  const run = execute(prepared.request.code);
  const result = success(run.execution);

  assertContract(result, "Minimal", 1, minimalData);
  assert.deepEqual(run.index["Minimal"], result["manifest"]);
  assert.equal(run.boundDocumentIsTarget, true);
  assert.deepEqual(run.documentItemCalls, []);
  assert.deepEqual(emittedPoseFunctions(prepared.request.code), [
    "_pose_save_attributes",
    "_pose_save_commit",
    "_pose_save_identity",
    "_pose_save_index_read",
    "_pose_save_index_write",
    "_pose_save_manifest_data",
  ]);
  assert.doesNotMatch(
    prepared.request.code,
    /pose_apply|pose_evaluate|pose_delete|pose_list|_pose_capture|_pose_resolve_refs|_PoseVisibility|joint\.drive|param\.apply|adsk\.(?:core|fusion)\.ConfigurationTable|\.configurationTable|ConfigurationTable\(/
  );
  assert.doesNotMatch(
    prepared.request.code,
    /if .*?(?:joints|parameters|visibility|fillState|springState|routeVariant|service)/
  );
  assert.doesNotMatch(
    prepared.request.code,
    /CAD_HANDLERS|_cad_entity_context|_cad_entity_query_context/
  );
  assert.doesNotMatch(
    prepared.request.code,
    /_cad_document_pin_|_cad_document_target|class _CadPin|_CAD_TYPEVAR|allDocumentReferences|Application\.get\(\)|\.documents\.item/
  );
});

test("pose.save refuses an invalid or identity-changed bound document before writing", () => {
  const code = prepare(minimalData).request.code;
  for (const targetOverrides of [
    { isValid: false },
    { name: "Changed document" },
    { creationId: "changed-creation" },
  ]) {
    const run = execute(code, undefined, document, targetOverrides);
    assert.equal(run.execution["errorType"], "RuntimeError");
    assert.equal(
      run.execution["error"],
      "Pinned document identity changed before pose save"
    );
    assert.deepEqual(run.index, {});
    assert.equal(run.addCalls.length, 0);
  }
});

test("pose.save rejects duplicates and preserves update confirmation and revision rules", () => {
  const existing = {
    schema: "fmcad.pose.manifest.v1",
    name: "Service",
    revision: 7,
  };
  const duplicate = execute(
    prepare({ ...minimalData, name: "Service" }).request.code,
    { Service: existing }
  );
  assert.equal(duplicate.execution["errorType"], "ValueError");
  assert.equal(
    duplicate.execution["error"],
    "Pose already exists: Service; choose onExisting:update with confirm"
  );
  assert.deepEqual(duplicate.index["Service"], existing);
  assert.equal(duplicate.addCalls.length, 0);

  const updateInput = {
    ...minimalData,
    name: "Service",
    onExisting: "update",
    confirm: true,
  };
  const update = prepare(updateInput);
  assert.match(update.request.code, /_pose_save_next_revision/);
  const updated = execute(update.request.code, { Service: existing });
  const updatedResult = success(updated.execution);
  assertContract(updatedResult, "Service", 8, updateInput);
  assert.equal(
    (updated.index["Service"] as Record<string, unknown>)["revision"],
    8
  );

  const explicitInput = { ...updateInput, revision: 11 };
  const explicit = prepare(explicitInput);
  assert.doesNotMatch(explicit.request.code, /_pose_save_next_revision/);
  assert.doesNotMatch(explicit.request.code, /if name in _index/);
  const explicitUpdate = execute(explicit.request.code, { Service: existing });
  const explicitResult = success(explicitUpdate.execution);
  assertContract(explicitResult, "Service", 11, explicitInput);
  assert.equal(
    (explicitUpdate.index["Service"] as Record<string, unknown>)["revision"],
    11
  );

  const unconfirmedInput = {
    ...minimalData,
    name: "Service",
    onExisting: "update",
  };
  const unconfirmed = execute(prepare(unconfirmedInput).request.code, {
    Service: existing,
  });
  assert.equal(unconfirmed.execution["errorType"], "ValueError");
  assert.equal(
    unconfirmed.execution["error"],
    "This operation requires confirm: true"
  );
  assert.deepEqual(unconfirmed.index["Service"], existing);
  assert.equal(unconfirmed.addCalls.length, 0);

  const firstUpdate = execute(prepare(unconfirmedInput).request.code);
  assert.equal(
    (firstUpdate.index["Service"] as Record<string, unknown>)["revision"],
    1
  );
});

test("pose.save validates only the frozen input contract before producing a payload", () => {
  for (const data of [
    { frame: "component", name: "Missing schema" },
    { schemaVersion: 1, name: "Missing frame" },
    { ...minimalData, extra: true },
    { ...minimalData, name: "   " },
    { ...minimalData, revision: 0 },
    { ...minimalData, revision: 1.5 },
    { ...minimalData, revision: true },
    { ...minimalData, joints: {} },
    { ...minimalData, parameters: {} },
    { ...minimalData, visibility: {} },
    { ...minimalData, fillState: "LOW" },
    { ...minimalData, springState: "HELD" },
    { ...minimalData, routeVariant: 1 },
    { ...minimalData, service: {} },
    { ...minimalData, onExisting: "overwrite" },
  ] as unknown as JsonValue[]) {
    assert.throws(() => prepare(data));
  }

  assert.throws(() => prepare({ ...minimalData, name: "\u001c" }));
  assert.throws(() => prepare({ ...minimalData, name: "\u0085" }));
  assert.doesNotThrow(() => prepare({ ...minimalData, name: "\ufeff" }));
  assert.doesNotThrow(() =>
    prepare({
      schemaVersion: true,
      frame: "component",
      name: "Python equality",
    })
  );
  assert.doesNotThrow(() =>
    prepare({ ...minimalData, revision: Number.MAX_SAFE_INTEGER + 1 })
  );
  assert.throws(() => prepare({ ...minimalData, revision: 1e21 }));
});

test("pose.save rejects present non-boolean confirm before public broker submission", async () => {
  for (const confirm of ["yes", null, 1, {}, []] as const) {
    assert.throws(() => prepare({ ...minimalData, confirm }), {
      message: "confirm must be boolean",
    });
  }

  assert.doesNotThrow(() => prepare({ ...minimalData, confirm: false }));
  assert.throws(
    () => prepare({ ...minimalData, confirm: "yes", revision: 0 }),
    { message: "confirm must be boolean" }
  );

  let submissions = 0;
  const broker: BrokerPort = {
    submit: async () => {
      submissions += 1;
      throw new Error("invalid pose must not be submitted");
    },
    get: async () => {
      throw new Error("unexpected get");
    },
    cancel: async () => {
      throw new Error("unexpected cancel");
    },
    status: async () => {
      throw new Error("unexpected status");
    },
    control: async () => {
      throw new Error("unexpected control");
    },
  };

  await assert.rejects(
    runtime.execute(broker, "pose-save-confirm-validation", {
      operation: "pose.save",
      data: { ...minimalData, confirm: "yes" },
      document,
      requestId: "pose-save-invalid-confirm",
    }),
    { message: "confirm must be boolean" }
  );
  assert.equal(submissions, 0);
});

test("pose.save binds the Native-selected document and keeps exact pin guards in Native", () => {
  const filePin: DocumentPin = {
    ...document,
    fileId: "pose-save-file",
  };
  const versionPin: DocumentPin = {
    ...filePin,
    version: 4,
  };

  const byName = prepare(minimalData);
  const byFile = prepare(minimalData, filePin);
  const byVersion = prepare(minimalData, versionPin);

  for (const prepared of [byName, byFile, byVersion]) {
    assert.equal(prepared.request.activateDocument, false);
    assert.equal(prepared.request.documentBinding, "__swarm_document__");
    assert.match(prepared.request.code, /globals\(\)\["__swarm_document__"\]/);
    assert.doesNotMatch(
      prepared.request.code,
      /_cad_document_pin_|_cad_document_target|allDocumentReferences|Application\.get\(\)|\.documents\.item/
    );
    assert.doesNotMatch(prepared.request.code, /_swarm_documents/);
  }

  const native = (prepared: ReturnType<typeof prepare>) =>
    preparePinnedPython(
      prepared.request.code,
      prepared.request.document,
      prepared.request.resultMode,
      prepared.request.activateDocument,
      prepared.request.documentBinding
    ).code;
  const byNameNative = native(byName);
  const byFileNative = native(byFile);
  const byVersionNative = native(byVersion);

  for (const source of [byNameNative, byFileNative, byVersionNative]) {
    assert.equal(
      (source.match(/_swarm_documents\.item\(i\)/g) ?? []).length,
      1
    );
    assert.match(source, /"__swarm_document__": _swarm_document/);
    assert.match(source, /_swarm_assert_target\(\)/);
    assert.doesNotMatch(source, /_swarm_scope/);
  }
  assert.doesNotMatch(byNameNative, /_swarm_assert_file|versionNumber/);
  assert.match(byFileNative, /_swarm_assert_file/);
  assert.match(byFileNative, /\.id != "pose-save-file"/);
  assert.doesNotMatch(byFileNative, /versionNumber/);
  assert.match(byVersionNative, /_swarm_assert_file/);
  assert.match(byVersionNative, /versionNumber != 4/);
});

test("pose.save native caller retains its exact source and wire hashes and passes strict admission", async () => {
  const filePin: DocumentPin = { ...document, fileId: "pose-save-file" };
  const versionPin: DocumentPin = {
    ...filePin,
    version: 4,
  };
  const candidates: readonly {
    readonly data: JsonValue;
    readonly pin: DocumentPin;
  }[] = [
    { data: minimalData, pin: document },
    {
      data: {
        ...minimalData,
        joints: [{ joint: { token: "opaque-joint" }, rotation: "30 deg" }],
        visibility: [{ ref: { token: "opaque-body" }, visible: true }],
      },
      pin: document,
    },
    {
      data: { ...minimalData, onExisting: "update", confirm: true },
      pin: document,
    },
    { data: minimalData, pin: filePin },
    { data: minimalData, pin: versionPin },
  ];
  const admission = createPythonAdmission({
    typingRoot: resolve(sourceRoot, "runtime/python/typing"),
  });

  for (const { data, pin } of candidates) {
    const prepared = prepare(data, pin);
    const native = preparePinnedPython(
      prepared.request.code,
      prepared.request.document,
      prepared.request.resultMode,
      prepared.request.activateDocument,
      prepared.request.documentBinding
    );

    assert.equal(prepared.request.resultMode, "none");
    assert.equal(prepared.request.activateDocument, false);
    assert.equal(prepared.request.documentBinding, "__swarm_document__");
    assert.equal(
      prepared.sourceHash,
      createHash("sha256").update(prepared.request.code).digest("hex")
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
    assert.doesNotMatch(native.code, /DOCUMENT_ACTIVATION_MISMATCH/);
    assert.match(native.code, /"__swarm_document__": _swarm_document/);
    assert.doesNotMatch(native.code, /_swarm_scope\.get/);
    await admission.check(admission.prepare(native.code));
  }
});
