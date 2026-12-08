import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import test from "node:test";
import { createCadRuntime, loadCadMethodModules } from "../src/cad/compiler";
import type { DocumentPin, JsonValue } from "../src/contracts";
import { createPythonAdmission } from "../src/python";
import { preparePinnedPython } from "../src/runtime/python";

const sourceRoot = resolve(__dirname, "../..");
const methodDirectory = resolve(sourceRoot, "dist/cad/methods");
const methods = loadCadMethodModules(methodDirectory);
const historicalOracle = readFileSync(
  resolve(sourceRoot, "tests/fixtures/cad-root-history-health-oracle.py"),
  "utf8"
);
const document: DocumentPin = {
  name: "Status offline fixture",
  creationId: "status-offline-target",
};

const runtime = () => createCadRuntime({ sourceRoot, methods });

const prepare = (data: JsonValue = {}, target: DocumentPin = document) =>
  runtime().prepare({
    operation: "status",
    data,
    document: target,
    requestId: "status-offline-request",
  });

const prepareWire = (target: DocumentPin = document) => {
  const prepared = prepare({}, target);
  const wire = preparePinnedPython(
    prepared.request.code,
    prepared.request.document,
    prepared.request.resultMode,
    prepared.request.activateDocument,
    prepared.request.documentBinding
  );
  return { prepared, wire };
};

const inspectPayloadShape = (code: string) => {
  const run = spawnSync(
    process.env["REFERENCE_TEST_PYTHON"] ?? process.env["PYTHON"] ?? "python3",
    [
      "-I",
      "-S",
      "-B",
      "-c",
      String.raw`
import ast, json, sys
tree = ast.parse(sys.stdin.read())
wrapper = tree
exec_compile = next((
    node.args[0]
    for node in ast.walk(wrapper)
    if isinstance(node, ast.Call)
    and isinstance(node.func, ast.Name)
    and node.func.id == "exec"
    and node.args
    and isinstance(node.args[0], ast.Call)
    and isinstance(node.args[0].func, ast.Name)
    and node.args[0].func.id == "compile"
), None)
caller = ast.parse(ast.literal_eval(exec_compile.args[0])) if exec_compile else wrapper
def shape(tree):
    nodes = list(ast.walk(tree))
    return {
        "imports": sorted(
            ast.unparse(node)
            for node in nodes
            if isinstance(node, (ast.Import, ast.ImportFrom))
        ),
        "functions": sorted(
            node.name
            for node in nodes
            if isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef))
        ),
        "classes": sorted(node.name for node in nodes if isinstance(node, ast.ClassDef)),
    }
print(json.dumps({"wrapper": shape(wrapper), "caller": shape(caller)}))
`,
    ],
    { encoding: "utf8", input: code, timeout: 15_000 }
  );
  assert.equal(run.error, undefined, run.error?.message);
  assert.equal(run.status, 0, run.stderr);
  return JSON.parse(run.stdout) as {
    wrapper: { imports: string[]; functions: string[]; classes: string[] };
    caller: { imports: string[]; functions: string[]; classes: string[] };
  };
};

const pythonHarness = String.raw`
import contextlib, io, json, sys, types
request = json.load(sys.stdin)
events = []
adsk = types.ModuleType("adsk")
adsk.__path__ = []
core = types.ModuleType("adsk.core")
fusion = types.ModuleType("adsk.fusion")
core.DataFile = type("DataFile", (), {})
fusion.FeatureHealthStates = types.SimpleNamespace(
    HealthyFeatureHealthState=0,
    WarningFeatureHealthState=1,
    ErrorFeatureHealthState=2,
    SuppressedFeatureHealthState=3,
)
sys.modules.update({"adsk": adsk, "adsk.core": core, "adsk.fusion": fusion})
adsk.core = core
adsk.fusion = fusion

class Application:
    @staticmethod
    def get():
        return app
core.Application = Application

class Collection:
    def __init__(self, values):
        self.values = list(values)
        self.count = len(self.values)
    def item(self, index):
        return self.values[index]

class Entity:
    def __init__(self, entity_type, name, token, parent_component=None):
        self.objectType = "adsk::fusion::" + entity_type
        self.name = name
        self.entityToken = token
        self.parentComponent = parent_component
        self.nativeObject = None
        self.assemblyContext = None

class Component(Entity):
    def __init__(self, name, token, bodies, sketches, features):
        super().__init__("Component", name, token)
        self._bRepBodies = Collection([object() for _ in range(bodies)])
        self._sketches = Collection([object() for _ in range(sketches)])
        self._features = Collection([object() for _ in range(features)])
        self._allOccurrences = Collection([object()])
    @property
    def bRepBodies(self):
        events.append(self.name + ".bRepBodies")
        return self._bRepBodies
    @property
    def sketches(self):
        events.append(self.name + ".sketches")
        return self._sketches
    @property
    def features(self):
        events.append(self.name + ".features")
        return self._features
    @property
    def allOccurrences(self):
        events.append(self.name + ".allOccurrences")
        return self._allOccurrences

class TimelineItem:
    def __init__(self, name, entity=None, state=None, message="", suppressed=False,
                 rolled_back=False, children=None):
        self.name = name
        self.entity = entity
        self.healthState = state
        self.errorOrWarningMessage = message
        self.isSuppressed = suppressed
        self.isRolledBack = rolled_back
        self.isGroup = children is not None
        self.children = children or []
        self.count = len(self.children)
    def item(self, index):
        return self.children[index]

root = Component("root", "root-token", 2, 1, 4)
child = Component("Child", "child-token", 1, 3, 2)

def feature(name, token, state, owner=root, rolled_back=False, message=""):
    entity = Entity("ExtrudeFeature", name, token, owner)
    return TimelineItem(name, entity, state, message, rolled_back=rolled_back)

timeline = Collection([
    feature("Healthy", "healthy-token", 0),
    feature("Duplicate", "healthy-token", 2, message="duplicate ignored"),
    feature("Warning", "warning-token", 1, message="warning"),
    feature("RolledBack", "rolled-token", 0, rolled_back=True),
    feature("Unknown", "unknown-token", 99),
    TimelineItem(
        "Group",
        state=1,
        message="group warning",
        children=[feature("NestedHealthy", "nested-token", 0, owner=child)],
    ),
])

class Design:
    def __init__(self):
        self.parentDocument = doc
        self._rootComponent = root
        self.timelineReads = 0
        self._timeline = timeline
        self._allComponents = Collection([root, child])
        self._allParameters = Collection([object(), object()])
        self.driftOwner = False
    @property
    def rootComponent(self):
        events.append("design.rootComponent")
        return self._rootComponent
    @property
    def allComponents(self):
        events.append("design.allComponents")
        return self._allComponents
    @property
    def allParameters(self):
        events.append("design.allParameters")
        return self._allParameters
    @property
    def timeline(self):
        events.append("design.timeline")
        self.timelineReads += 1
        if self.driftOwner:
            self.parentDocument = peer
        return self._timeline
    def computeAll(self):
        raise AssertionError("status must not recompute")

class Products:
    def itemByProductType(self, product_type):
        assert product_type == "DesignProductType"
        return design

class Document:
    def __init__(self, name, creation_id, file_id=None, version=None):
        self.name = name
        self.creationId = creation_id
        self.dataFile = (
            types.SimpleNamespace(id=file_id, versionNumber=version)
            if file_id is not None else None
        )
        self.isModified = True
        self.isValid = True
        self.products = Products()
        self.activateCalls = self.saveCalls = 0
    def activate(self):
        self.activateCalls += 1
        return True
    def save(self):
        self.saveCalls += 1

target = request["document"]
doc = Document(
    target["name"],
    target.get("creationId", "status-offline-target"),
    target.get("fileId"),
    target.get("version"),
)
peer = Document("Peer", "peer-document")
design = Design()
class DesignApi:
    @staticmethod
    def cast(value):
        return value if value is design else None
fusion.Design = DesignApi
root._allOccurrences = Collection([object()])
app = types.SimpleNamespace(
    documents=Collection([peer, doc]),
    activeDocument=peer,
)

historical = {"adsk": adsk}
exec(compile(request["oracle"], "<frozen-status-history-oracle>", "exec"), historical)
historical_context = historical["_CadRootHistoryHealthFrozenContext"](root, design)
health = historical["_measure_health"](historical_context)
issues = [
    row for row in health
    if not row.get("duplicate")
    and (row["state"] != "HealthyFeatureHealthState" or row["rolledBack"])
]
expected = {
    "document": {"name": doc.name, "isModified": doc.isModified},
    "counts": {
        "componentDefinitions": design._allComponents.count,
        "occurrences": root._allOccurrences.count,
        "bodyDefinitions": sum(component._bRepBodies.count for component in design._allComponents.values),
        "sketchDefinitions": sum(component._sketches.count for component in design._allComponents.values),
        "featureDefinitions": sum(component._features.count for component in design._allComponents.values),
        "parameters": design._allParameters.count,
        "timelineItems": len(health),
    },
    "issues": issues,
    "observedHealth": "issues" if issues else "noReportedIssues",
    "acceptance": "notEvaluated",
    "limitations": [
        "Pure observation; no activation or recompute. Cached health may be stale.",
        "Definition counts are not assembly instance quantities. Snapshot is not full topology or a geometry equivalence proof.",
    ],
}
events.clear()
design.timelineReads = 0

if request["wrongOwner"]:
    design.parentDocument = peer
if request["driftOwner"]:
    design.driftOwner = True
namespace = {}
if request["mode"] == "caller":
    namespace["__swarm_document__"] = doc
source = io.StringIO()
failure = None
try:
    with contextlib.redirect_stdout(source):
        exec(compile(request["code"], "<prepared-status>", "exec"), namespace)
except Exception as error:
    failure = {"type": type(error).__name__, "message": str(error)}
json.dump({
    "error": failure,
    "stdout": source.getvalue(),
    "expected": expected,
    "activeDocumentUnchanged": app.activeDocument is peer,
    "targetEffects": [doc.activateCalls, doc.saveCalls],
    "timelineReads": design.timelineReads,
    "events": events,
    "nativeReceipt": namespace.get("_mcp_result"),
}, sys.stdout)
`;

const runPayload = (
  code: string,
  mode: "caller" | "wire",
  wrongOwner = false,
  driftOwner = false,
  target: DocumentPin = document
) => {
  const run = spawnSync(
    process.env["REFERENCE_TEST_PYTHON"] ?? process.env["PYTHON"] ?? "python3",
    ["-I", "-S", "-B", "-c", pythonHarness],
    {
      encoding: "utf8",
      input: JSON.stringify({
        code,
        mode,
        document: target,
        oracle: historicalOracle,
        wrongOwner,
        driftOwner,
      }),
      timeout: 15_000,
      maxBuffer: 1024 * 1024,
    }
  );
  assert.equal(run.error, undefined, run.error?.message);
  assert.equal(run.status, 0, run.stdout + run.stderr);
  return JSON.parse(run.stdout) as {
    error: { type: string; message: string } | null;
    stdout: string;
    expected: Record<string, unknown>;
    activeDocumentUnchanged: boolean;
    targetEffects: number[];
    timelineReads: number;
    events: string[];
    nativeReceipt: string | null;
  };
};

test("status is additively registered as one empty-input public CAD method", () => {
  const registered = methods.filter(({ operation }) => operation === "status");
  assert.equal(registered.length, 1);
  const method = registered[0]!;
  assert.equal(method.resultMode, "none");
  assert.equal(method.activateDocument, false);
  assert.equal(method.documentBinding, "__swarm_document__");
  for (const data of [
    null,
    [],
    false,
    { scope: "root" },
  ] satisfies JsonValue[]) {
    assert.throws(() => prepare(data), /status accepts no inputs/);
  }
});

test("prepared caller and Native wire contain the exact status-only closure", async () => {
  const { prepared, wire } = prepareWire();
  assert.equal(prepared.request.resultMode, "none");
  assert.equal(prepared.request.activateDocument, false);
  assert.equal(prepared.request.documentBinding, "__swarm_document__");
  assert.deepEqual(prepared.request.document, document);
  assert.equal(
    prepared.sourceHash,
    createHash("sha256").update(prepared.request.code, "utf8").digest("hex")
  );
  assert.equal(wire.sourceHash, prepared.sourceHash);
  assert.equal(
    wire.wireHash,
    createHash("sha256").update(wire.code, "utf8").digest("hex")
  );
  assert.match(wire.code, /DOCUMENT_IDENTITY_MISMATCH/);
  assert.match(wire.code, /_swarm_assert_target\(\)/);

  const code = prepared.request.code;
  const expectedCallerShape = {
    imports: [
      "from collections.abc import Callable",
      "from typing import Protocol as _CAD_PROTOCOL",
      "from typing import TYPE_CHECKING",
      "from typing import cast as _cad_document_cast",
      "import adsk.fusion as _cad_document_fusion",
      "import json",
    ],
    functions: [
      "_cad_document_design",
      "_cad_root_history_health_items",
      "_cad_root_history_health_key",
      "_cad_root_history_health_kind",
      "_cad_root_history_health_measure",
      "_cad_root_history_health_owner",
      "_cad_root_history_health_ref",
      "_cad_root_history_health_state_name",
      "_cad_status",
      "itemByProductType",
      "walk",
    ],
    classes: ["_CadProducts"],
  };
  assert.deepEqual(inspectPayloadShape(code).caller, expectedCallerShape);
  const wireShape = inspectPayloadShape(wire.code);
  assert.deepEqual(wireShape.caller, expectedCallerShape);
  assert.deepEqual(wireShape.wrapper, {
    imports: [
      "import adsk.core",
      "import json as _swarm_json",
      "import os as _swarm_os",
    ],
    functions: ["_swarm_assert_target"],
    classes: [],
  });

  for (const required of [
    "def _cad_status(",
    "def _cad_document_design(",
    "def _cad_root_history_health_measure(",
    "def _cad_root_history_health_key(",
    "def _cad_root_history_health_ref(",
    "def _cad_root_history_health_owner(",
    "def _cad_root_history_health_state_name(",
    "def _cad_root_history_health_items(",
    "HealthyFeatureHealthState",
    '"acceptance": "notEvaluated"',
    "design.parentDocument != doc",
  ])
    assert.ok(
      code.includes(required),
      `missing required status source: ${required}`
    );

  for (const unnecessary of [
    "_cad_root_history_health_passed",
    "_cad_root_history_health_report",
    "_history_recompute",
    "_assembly_history",
    "_cad_document_target",
    "_cad_document_pin_",
    "_CadPin",
    "Design.computeAll",
    "_cad_parameter_info",
    "boundingBox",
    "transform2",
    "measure.volume",
    "allow_suppressed",
    "unvisitedChildren",
  ])
    assert.ok(
      !code.includes(unnecessary),
      `unexpected status payload code: ${unnecessary}`
    );

  assert.equal((code.match(/design\.parentDocument != doc/g) ?? []).length, 2);
  assert.doesNotMatch(code, /^import adsk\.core$/m);
  assert.doesNotMatch(code, /def _cad_document_pin_/);
  assert.match(code, /def walk\(item: object, path: str\)/);
  assert.match(code, /row\["suppressedAllowed"\] = False/);

  const admission = createPythonAdmission({
    typingRoot: resolve(sourceRoot, "runtime/python/typing"),
  });
  await admission.check(admission.prepare(code));
  await admission.check(admission.prepare(wire.code));
});

test("offline prepared caller and Native wire match frozen historical status semantics", () => {
  const { prepared, wire } = prepareWire();
  for (const [mode, code] of [
    ["caller", prepared.request.code],
    ["wire", wire.code],
  ] as const) {
    const execution = runPayload(code, mode);
    assert.equal(execution.error, null);
    const report = JSON.parse(execution.stdout) as Record<string, unknown>;
    assert.deepEqual(report, execution.expected);
    assert.equal(execution.activeDocumentUnchanged, true);
    assert.deepEqual(execution.targetEffects, [0, 0]);
    assert.deepEqual(execution.events, [
      "design.rootComponent",
      "design.allComponents",
      "root.bRepBodies",
      "root.sketches",
      "root.features",
      "Child.bRepBodies",
      "Child.sketches",
      "Child.features",
      "root.allOccurrences",
      "design.timeline",
      "design.allParameters",
    ]);
    if (mode === "wire") {
      const receipt = JSON.parse(execution.nativeReceipt ?? "null") as {
        swarmSourceHash: string;
        document: Record<string, unknown>;
        returnValue: unknown;
      };
      assert.equal(receipt.swarmSourceHash, prepared.sourceHash);
      assert.deepEqual(receipt.document, document);
      assert.equal(receipt.returnValue, null);
    }
  }
});

test("status preserves bound-target guards for every supported document pin shape", async () => {
  const targets: DocumentPin[] = [
    document,
    {
      name: "Status offline fixture",
      creationId: "status-offline-target",
      fileId: "status-file",
      version: 7,
    },
    {
      name: "Status offline fixture",
      fileId: "status-file",
      version: 7,
    },
  ];
  const admission = createPythonAdmission({
    typingRoot: resolve(sourceRoot, "runtime/python/typing"),
  });

  for (const target of targets) {
    const { prepared, wire } = prepareWire(target);
    assert.deepEqual(prepared.request.document, target);
    assert.equal(prepared.request.activateDocument, false);
    assert.equal(prepared.request.documentBinding, "__swarm_document__");
    assert.doesNotMatch(wire.code, /\.activate\(\)/);
    assert.match(wire.code, /_swarm_assert_target\(\)/);
    if (target.fileId !== undefined) {
      assert.match(wire.code, /DOCUMENT_FILE_MISMATCH/);
      assert.match(
        wire.code,
        /_swarm_assert_file\(_swarm_document\.dataFile\)/
      );
    }
    if (target.version !== undefined)
      assert.match(wire.code, /DOCUMENT_VERSION_MISMATCH/);

    await admission.check(admission.prepare(wire.code));
    const execution = runPayload(wire.code, "wire", false, false, target);
    assert.equal(execution.error, null);
    assert.equal(execution.activeDocumentUnchanged, true);
    assert.deepEqual(execution.targetEffects, [0, 0]);
    assert.equal(execution.timelineReads, 1);
    const receipt = JSON.parse(execution.nativeReceipt ?? "null") as {
      document: Record<string, unknown>;
    };
    assert.deepEqual(receipt.document, {
      name: target.name,
      creationId: target.creationId ?? "status-offline-target",
      ...(target.creationId === undefined
        ? {
            fileId: target.fileId,
            ...(target.version === undefined
              ? {}
              : { version: target.version }),
          }
        : {}),
    });
  }
});

test("status rejects a changed document owner before or after readback", () => {
  const { prepared } = prepareWire();

  const wrongOwner = runPayload(prepared.request.code, "caller", true);
  assert.deepEqual(wrongOwner.error, {
    type: "RuntimeError",
    message: "Design no longer belongs to the pinned document",
  });
  assert.equal(wrongOwner.stdout, "");
  assert.equal(wrongOwner.timelineReads, 0);

  const ownerDrift = runPayload(prepared.request.code, "caller", false, true);
  assert.deepEqual(ownerDrift.error, {
    type: "RuntimeError",
    message: "Design no longer belongs to the pinned document",
  });
  assert.equal(ownerDrift.stdout, "");
  assert.equal(ownerDrift.timelineReads, 1);
});
