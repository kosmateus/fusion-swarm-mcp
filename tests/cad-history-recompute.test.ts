import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import test from "node:test";
import { createCadRuntime, loadCadMethodModules } from "../src/cad/compiler";
import type { DocumentPin, JsonValue } from "../src/contracts";
import { createPythonAdmission } from "../src/python";
import { preparePinnedPython } from "../src/runtime/python";

const sourceRoot = resolve(__dirname, "../..");
const methodDirectory = resolve(__dirname, "../src/cad/methods");
const document: DocumentPin = {
  name: "History recompute offline fixture",
  creationId: "history-recompute-offline",
};

const runtime = () => {
  const method = loadCadMethodModules(methodDirectory).find(
    ({ operation }) => operation === "history.recompute"
  );
  if (!method) throw new Error("history.recompute is not registered");
  return createCadRuntime({ sourceRoot, methods: [method] });
};

const prepare = (data: JsonValue = {}) =>
  runtime().prepare({
    operation: "history.recompute",
    data,
    document,
    requestId: "history-recompute-offline-request",
  });

const prepareWire = () => {
  const prepared = prepare();
  const wire = preparePinnedPython(
    prepared.request.code,
    prepared.request.document,
    prepared.request.resultMode,
    prepared.request.activateDocument,
    prepared.request.documentBinding
  );
  return { prepared, wire };
};

test("history.recompute is registered as a public CAD method", () => {
  const methods = loadCadMethodModules(methodDirectory);
  const method = methods.find(
    ({ operation }) => operation === "history.recompute"
  );
  assert.ok(method);
  assert.equal(method.resultMode, "none");
  assert.equal(method.activateDocument, false);
  assert.equal(method.documentBinding, "__swarm_document__");
});

test("history.recompute rejects every input not declared by its empty contract", () => {
  for (const data of [
    null,
    [],
    false,
    { scope: "root" },
  ] satisfies JsonValue[]) {
    assert.throws(
      () => prepare(data),
      /history\.recompute data must be an empty object/
    );
  }
});

test("prepared public caller contains only the exact recompute and root-health closure", () => {
  const { prepared, wire } = prepareWire();
  assert.equal(prepared.request.resultMode, "none");
  assert.equal(prepared.request.activateDocument, false);
  assert.equal(prepared.request.documentBinding, "__swarm_document__");
  assert.equal(wire.sourceHash, prepared.sourceHash);
  assert.match(prepared.request.code, /design\.computeAll\(\)/);
  assert.match(
    prepared.request.code,
    /_cad_root_history_health_report\(design, True\)/
  );
  assert.doesNotMatch(prepared.request.code, /_assembly_history/);

  const shape = spawnSync(
    "python3",
    [
      "-I",
      "-c",
      `import ast, json, sys
tree = ast.parse(sys.stdin.read())
functions = sorted(
    node.name for node in ast.walk(tree)
    if isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef))
)
classes = sorted(
    node.name for node in ast.walk(tree)
    if isinstance(node, ast.ClassDef)
)
imports = sorted(
    ast.unparse(node) for node in tree.body
    if isinstance(node, (ast.Import, ast.ImportFrom))
)
print(json.dumps({"functions": functions, "classes": classes, "imports": imports}))
`,
    ],
    { encoding: "utf8", input: prepared.request.code }
  );
  assert.equal(shape.status, 0, shape.stderr);
  assert.deepEqual(JSON.parse(shape.stdout), {
    functions: [
      "_cad_document_design",
      "_cad_root_history_health_items",
      "_cad_root_history_health_key",
      "_cad_root_history_health_kind",
      "_cad_root_history_health_measure",
      "_cad_root_history_health_owner",
      "_cad_root_history_health_passed",
      "_cad_root_history_health_ref",
      "_cad_root_history_health_report",
      "_cad_root_history_health_state_name",
      "_history_recompute",
      "itemByProductType",
      "walk",
    ],
    classes: ["_CadProducts"],
    imports: [
      "from typing import TYPE_CHECKING",
      "from typing import cast as _cad_document_cast",
      "import adsk.fusion as _cad_document_fusion",
      "import json",
    ].sort(),
  });
});

test("prepared recompute health predicate omits unreachable suppressed acceptance", () => {
  const { prepared } = prepareWire();
  const body = spawnSync(
    "python3",
    [
      "-I",
      "-c",
      `import ast, sys
tree = ast.parse(sys.stdin.read())
predicate = next(
    node for node in ast.walk(tree)
    if isinstance(node, ast.FunctionDef)
    and node.name == "_cad_root_history_health_passed"
)
print("\\n".join(ast.unparse(statement) for statement in predicate.body))
`,
    ],
    { encoding: "utf8", input: prepared.request.code }
  );
  assert.equal(body.status, 0, body.stderr);
  assert.doesNotMatch(
    body.stdout,
    /SuppressedFeatureHealthState|suppressedAllowed/
  );
  assert.match(body.stdout, /HealthyFeatureHealthState/);
  assert.match(body.stdout, /rolledBack/);
  assert.match(prepared.request.code, /row\["suppressedAllowed"\] = False/);
});

test("historical recompute oracle retains the exact frozen function sources", () => {
  const run = spawnSync(
    "python3",
    [
      "-I",
      "-c",
      `import ast, hashlib
from pathlib import Path
source = Path("tests/fixtures/cad-history-recompute-oracle.py").read_text()
expected = {
    "_assembly_history": "641267113560ae91bb7d63f6452176aab4c38388f6d86339470cae3b91055984",
    "_cad_fields": "10fa5ff6c5bfa11323d0199c4ab6d04135ee7dd2bc1175f123ae9195cbe3cf9e",
    "_cad_require_result": "94bd3bd291688a8830a0334bd4c8e87394cfcadd5c9225c47a5250dc114dace7",
}
for node in ast.parse(source).body:
    if isinstance(node, ast.FunctionDef):
        text = ast.get_source_segment(source, node)
        assert hashlib.sha256(text.encode()).hexdigest() == expected.pop(node.name), node.name
assert not expected
`,
    ],
    { encoding: "utf8" }
  );
  assert.equal(run.status, 0, run.stderr);
});

test("prepared public operation passes strict SDK admission", async () => {
  const { prepared, wire } = prepareWire();
  const admission = createPythonAdmission({
    typingRoot: resolve(sourceRoot, "runtime/python/typing"),
  });
  await admission.check(admission.prepare(prepared.request.code));
  await admission.check(admission.prepare(wire.code));
});

test("recompute preserves historical exact failure semantics and precedes health readback", () => {
  const oracle = readFileSync(
    "tests/fixtures/cad-history-recompute-oracle.py",
    "utf8"
  );
  const source = readFileSync(
    resolve(sourceRoot, "src/cad/methods/history-recompute.py"),
    "utf8"
  );
  const run = spawnSync(
    "python3",
    [
      "-I",
      "-c",
      `import types
historical = {}
exec(${JSON.stringify(oracle)}, historical)
candidate = {"_cad_document_cast": lambda _type, value: value}
exec(${JSON.stringify(source)}, candidate)
for returned in [True, False, None, 0, "", []]:
    results = []
    for old in [True, False]:
        trace = []
        class Design:
            def computeAll(self):
                trace.append("compute")
                return returned
        design = Design()
        def report(ctx, data, recomputed=False):
            trace.append("health")
            assert data == {}
            return {"recomputed": recomputed}
        historical["_assembly_history_check"] = report
        try:
            if old:
                result = historical["_assembly_history"](types.SimpleNamespace(design=design), {}, "recompute")
            else:
                candidate["_history_recompute"](design)
                result = report(None, {}, recomputed=True)
            results.append(("ok", result, trace))
        except Exception as error:
            results.append((type(error).__name__, str(error), trace))
    assert results[0] == results[1], (returned, results)
    assert results[0][2] == (["compute"] if returned is False or returned is None else ["compute", "health"])
trace = []
class BrokenDesign:
    def computeAll(self):
        trace.append("compute")
        raise RuntimeError("SDK refused recompute")
try:
    candidate["_history_recompute"](BrokenDesign())
except RuntimeError as error:
    assert str(error) == "SDK refused recompute"
else:
    raise AssertionError("SDK failure was swallowed")
assert trace == ["compute"]
`,
    ],
    { encoding: "utf8" }
  );
  assert.equal(run.status, 0, run.stderr);
});

test("public recompute executes before health readback and fails closed on unsafe results", () => {
  const { prepared } = prepareWire();
  const run = (
    computeResult: boolean | null,
    wrongParent = false,
    suppressed = false
  ) => {
    const result = spawnSync(
      "python3",
      [
        "-I",
        "-c",
        `import contextlib, io, json, sys, types
request = json.load(sys.stdin)
trace = []
adsk = types.ModuleType("adsk")
adsk.__path__ = []
fusion = types.ModuleType("adsk.fusion")
fusion.FeatureHealthStates = types.SimpleNamespace(
    HealthyFeatureHealthState=0,
    WarningFeatureHealthState=1,
    ErrorFeatureHealthState=2,
    SuppressedFeatureHealthState=3,
)
sys.modules["adsk"] = adsk
sys.modules["adsk.fusion"] = fusion
adsk.fusion = fusion

class Root:
    objectType = "adsk::fusion::Component"
    name = "root"
    entityToken = "root-token"
    nativeObject = None
    assemblyContext = None

root_component = Root()

class Timeline:
    markerPosition = 4
    count = 1 if request["suppressed"] else 0
    def item(self, index):
        assert index == 0
        return TimelineEntry()

class Feature:
    objectType = "adsk::fusion::Feature"
    name = "SuppressedFeature"
    entityToken = "suppressed-feature-token"
    nativeObject = None
    assemblyContext = None
    parentComponent = root_component

class TimelineEntry:
    name = "SuppressedFeature"
    entity = Feature()
    healthState = 3
    isSuppressed = True
    isRolledBack = False
    errorOrWarningMessage = ""

class Design:
    rootComponent = root_component
    def __init__(self):
        self.parentDocument = object() if request["wrongParent"] else doc
        self._timeline = Timeline()
    @property
    def timeline(self):
        if trace != ["compute"]:
            raise AssertionError("health was read before recompute")
        trace.append("health-read")
        return self._timeline
    def computeAll(self):
        trace.append("compute")
        return request["computeResult"]

class DesignApi:
    @staticmethod
    def cast(value):
        return value if value is design else None
fusion.Design = DesignApi

class Products:
    def itemByProductType(self, product_type):
        assert product_type == "DesignProductType"
        return design

class Document:
    name = "History recompute offline fixture"
    creationId = "history-recompute-offline"
    products = Products()

doc = Document()
design = Design()
namespace = {"__swarm_document__": doc}
stdout = io.StringIO()
failure = None
try:
    with contextlib.redirect_stdout(stdout):
        exec(request["code"], namespace)
except Exception as error:
    failure = {"type": type(error).__name__, "message": str(error)}
json.dump(
    {"error": failure, "stdout": stdout.getvalue(), "trace": trace},
    sys.stdout,
)
`,
      ],
      {
        encoding: "utf8",
        input: JSON.stringify({
          code: prepared.request.code,
          computeResult,
          wrongParent,
          suppressed,
        }),
      }
    );
    assert.equal(result.status, 0, result.stderr);
    return JSON.parse(result.stdout) as {
      error: { type: string; message: string } | null;
      stdout: string;
      trace: string[];
    };
  };

  const success = run(true);
  assert.equal(success.error, null);
  assert.deepEqual(success.trace, ["compute", "health-read"]);
  const report = JSON.parse(success.stdout) as Record<string, unknown>;
  assert.equal(report["recomputed"], true);
  assert.equal(report["healthy"], true);
  assert.equal(report["status"], "pass");
  assert.deepEqual(report, {
    timeline: [],
    markerPosition: 4,
    recomputed: true,
    healthy: true,
    status: "pass",
    recursive: true,
    scope: { root: { kind: "component", name: "root" } },
    allowSuppressed: [],
    coverage: { visitedLeaves: 0, unknownLeaves: 0, unvisitedChildren: 0 },
  });

  for (const computeResult of [false, null]) {
    const failure = run(computeResult);
    assert.deepEqual(failure.trace, ["compute"]);
    assert.equal(failure.stdout, "");
    assert.deepEqual(failure.error, {
      type: "RuntimeError",
      message:
        "Recompute design failed; inspect the document for partial changes",
    });
  }

  const wrongOwner = run(true, true);
  assert.deepEqual(wrongOwner.trace, []);
  assert.equal(wrongOwner.stdout, "");
  assert.deepEqual(wrongOwner.error, {
    type: "RuntimeError",
    message: "Design no longer belongs to the pinned document",
  });

  const suppressed = run(true, false, true);
  assert.equal(suppressed.error, null);
  assert.deepEqual(suppressed.trace, ["compute", "health-read"]);
  assert.deepEqual(JSON.parse(suppressed.stdout).timeline[0], {
    index: 0,
    path: "0",
    name: "SuppressedFeature",
    healthState: 3,
    state: "SuppressedFeatureHealthState",
    ownerUnknown: false,
    message: "",
    suppressed: true,
    rolledBack: false,
    ref: {
      token: "suppressed-feature-token",
      kind: "feature",
      name: "SuppressedFeature",
      component: { kind: "component", name: "root" },
    },
    suppressedAllowed: false,
  });
  const suppressedReport = JSON.parse(suppressed.stdout) as Record<
    string,
    unknown
  >;
  assert.equal(suppressedReport["healthy"], false);
  assert.equal(suppressedReport["status"], "fail");
});
