import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { resolve } from "node:path";
import test from "node:test";
import { createCadRuntime } from "../src/cad";
import { cadMethod } from "../src/cad/methods/param-dependencies";
import type { DocumentPin, JsonValue } from "../src/contracts";
import { createPythonAdmission } from "../src/python";
import { preparePinnedPython } from "../src/runtime/python";

const sourceRoot = resolve(__dirname, "../..");
const pin: DocumentPin = {
  name: "Parameter dependency fixture",
  creationId: "parameter-dependency-creation",
};
const runtime = createCadRuntime({ sourceRoot, methods: [cadMethod] });

const prepare = (data: JsonValue = {}) =>
  runtime.prepare({
    operation: "param.dependencies",
    data,
    document: pin,
    requestId: "param-dependencies-offline",
  });

const pythonHarness = (code: string, setup = "") => `
import contextlib, io, json, sys, types

adsk = types.ModuleType("adsk")
adsk.__path__ = []
adsk.core = types.ModuleType("adsk.core")
adsk.fusion = types.ModuleType("adsk.fusion")
sys.modules.update({"adsk": adsk, "adsk.core": adsk.core, "adsk.fusion": adsk.fusion})

class Items:
    def __init__(self, values):
        self.values = values
        self.count = len(values)
    def item(self, index):
        return self.values[index]

class Parameter:
    def __init__(self, name, expression):
        self.name = name
        self.expression = expression

base = Parameter("base", "2 mm")
double = Parameter("double", "base * 2")
base.dependencyParameters = Items([])
base.dependentParameters = Items([double])
double.dependencyParameters = Items([base])
double.dependentParameters = Items([])
legacy = Parameter("legacy", "5 mm")

class Design:
    def __init__(self, parameters):
        self.allParameters = parameters

target_design = Design(Items([base, double, legacy]))
adsk.fusion.Design = types.SimpleNamespace(cast=lambda value: value)

class Products:
    def itemByProductType(self, product_type):
        return target_design if product_type == "DesignProductType" else None

class Document:
    def __init__(self, name, creation_id):
        self.name = name
        self.creationId = creation_id
        self.products = Products()
        self.activateCalls = 0
        self.isValid = True
    def activate(self):
        self.activateCalls += 1
        raise AssertionError("param.dependencies must not activate a document")

target = Document(${JSON.stringify(pin.name)}, ${JSON.stringify(pin.creationId)})
peer = Document("Peer document", "peer-creation")
app = types.SimpleNamespace(activeDocument=target, documents=Items([target]))
adsk.core.Application = types.SimpleNamespace(get=lambda: app)

${setup}

captured = io.StringIO()
try:
    scope = {}
    with contextlib.redirect_stdout(captured):
        exec(compile(${JSON.stringify(code)}, "<param-dependencies>", "exec"), scope)
    outcome = {"result": json.loads(captured.getvalue())}
    if "_mcp_result" in scope:
        outcome["mcpResult"] = json.loads(scope["_mcp_result"])
except Exception as error:
    outcome = {"errorType": type(error).__name__, "error": str(error)}
outcome["activeIsPeer"] = app.activeDocument is peer
outcome["activeIsTarget"] = app.activeDocument is target
outcome["activateCalls"] = target.activateCalls
print(json.dumps(outcome, allow_nan=False))
`;

const runPython = (code: string, setup = "") =>
  spawnSync(
    process.env["PYTHON"] ?? "python3",
    ["-I", "-S", "-B", "-c", pythonHarness(code, setup)],
    { encoding: "utf8", timeout: 15_000, maxBuffer: 1024 * 1024 }
  );

test("param.dependencies compiles a minimal exact-document payload and reports partial edges", () => {
  const prepared = prepare();
  const code = prepared.request.code;
  assert.deepEqual(prepared.request.document, pin);
  assert.equal(
    prepared.artifact.sha256,
    createHash("sha256").update(code).digest("hex")
  );
  for (const expected of [
    "def _param_dependencies(",
    "def _param_dependencies_items(",
    "def _param_dependencies_parameter(",
    "def _param_dependencies_response(",
    "app.activeDocument",
    "Active Fusion document does not match the exact pin",
    'getattr(adsk.fusion.Design, "cast")',
  ])
    assert.ok(code.includes(expected), expected);
  for (const unrelated of [
    "class CadContext",
    "_cad_entity_query",
    "_cad_entity_context",
    "param_inspect",
    "_cad_document_target",
    "_cad_document_design",
    "_CadDocuments",
    "_CadProducts",
    "def _param_dependencies_named(",
    "def _param_dependencies_unique(",
    'if "name" in data',
    "isinstance(collection, list)",
    "isinstance(collection, tuple)",
    "from fmcad",
    ".dataFile",
  ])
    assert.ok(!code.includes(unrelated), unrelated);

  const execution = runPython(code);
  assert.equal(execution.error, undefined, execution.error?.message);
  assert.equal(execution.status, 0, execution.stdout + execution.stderr);
  assert.deepEqual(JSON.parse(execution.stdout), {
    result: {
      parameters: [
        {
          name: "base",
          expression: "2 mm",
          dependsOn: [],
          usedByParameters: ["double"],
        },
        {
          name: "double",
          expression: "base * 2",
          dependsOn: ["base"],
          usedByParameters: [],
        },
        {
          name: "legacy",
          expression: "5 mm",
          dependsOn: null,
          usedByParameters: null,
        },
      ],
      coverage: "partial",
      limitations: [
        "Reports parameter equation dependencies exposed by Fusion, not every feature, geometry, script, or external design consumer.",
        "Null dependency lists mean the installed API does not expose that direction of dependency.",
      ],
    },
    activeIsPeer: false,
    activeIsTarget: true,
    activateCalls: 0,
  });
});

test("param.dependencies filters one exact name and rejects missing or ambiguous matches", () => {
  const named = prepare({ name: "double" });
  for (const expected of [
    "def _param_dependencies_named(",
    "def _param_dependencies_unique(",
    '_param_dependencies_named(design, "double")',
  ])
    assert.ok(named.request.code.includes(expected), expected);
  for (const unrelated of [
    "def _param_dependencies(design:",
    "parameters = _param_dependencies_items(",
    'if "name" in data',
    "json.loads",
  ])
    assert.ok(!named.request.code.includes(unrelated), unrelated);

  const namedExecution = runPython(named.request.code);
  assert.equal(
    namedExecution.status,
    0,
    namedExecution.stdout + namedExecution.stderr
  );
  const namedResult = JSON.parse(namedExecution.stdout) as {
    result: { parameters: unknown[] };
  };
  assert.deepEqual(namedResult.result.parameters, [
    {
      name: "double",
      expression: "base * 2",
      dependsOn: ["base"],
      usedByParameters: [],
    },
  ]);

  const missing = prepare({ name: "missing" });
  const missingExecution = runPython(missing.request.code);
  assert.equal(missingExecution.status, 0, missingExecution.stderr);
  assert.deepEqual(JSON.parse(missingExecution.stdout), {
    errorType: "ValueError",
    error: "Parameter missing: expected one match, found 0",
    activeIsPeer: false,
    activeIsTarget: true,
    activateCalls: 0,
  });

  const ambiguous = prepare({ name: "double" });
  const ambiguousExecution = runPython(
    ambiguous.request.code,
    'target_design.allParameters = Items([Parameter("double", "1 mm"), Parameter("double", "2 mm")])'
  );
  assert.equal(ambiguousExecution.status, 0, ambiguousExecution.stderr);
  assert.deepEqual(JSON.parse(ambiguousExecution.stdout), {
    errorType: "ValueError",
    error: "Parameter double: expected one match, found 2",
    activeIsPeer: false,
    activeIsTarget: true,
    activateCalls: 0,
  });
});

test("param.dependencies selects the matching static payload plan for each input", () => {
  const all = prepare();
  const named = prepare({ name: "double" });
  const allAgain = prepare();

  assert.ok(!all.request.code.includes("def _param_dependencies_named("));
  assert.ok(named.request.code.includes("def _param_dependencies_named("));
  assert.ok(!named.request.code.includes("def _param_dependencies(design:"));
  assert.equal(allAgain.request.code, all.request.code);
});

test("param.dependencies omits Native caller-result lookup for all and named inputs", async () => {
  const admission = createPythonAdmission({
    typingRoot: resolve(sourceRoot, "runtime/python/typing"),
  });
  for (const input of [{}, { name: "double" }]) {
    const prepared = prepare(input);
    assert.equal(prepared.request.resultMode, "none");

    const native = preparePinnedPython(
      prepared.request.code,
      prepared.request.document,
      prepared.request.resultMode
    );
    assert.doesNotMatch(native.code, /_swarm_scope\["_mcp_result"\]/);
    assert.doesNotMatch(native.code, /_swarm_scope\.get\("_mcp_result"\)/);
    assert.doesNotMatch(native.code, /str\(_swarm_scope/);
    assert.match(native.code, /"returnValue": None/);
    assert.match(native.code, /DOCUMENT_IDENTITY_MISMATCH/);
    await admission.check(admission.prepare(native.code));

    const callerExecution = runPython(prepared.request.code);
    assert.equal(
      callerExecution.status,
      0,
      callerExecution.stdout + callerExecution.stderr
    );
    const nativeExecution = runPython(native.code);
    assert.equal(
      nativeExecution.status,
      0,
      nativeExecution.stdout + nativeExecution.stderr
    );
    const nativeResult = JSON.parse(nativeExecution.stdout) as {
      result: unknown;
      mcpResult: {
        swarmSourceHash: string;
        pid: number;
        document: DocumentPin;
        returnValue: null;
      };
    };
    assert.deepEqual(
      nativeResult.result,
      JSON.parse(callerExecution.stdout).result
    );
    assert.equal(nativeResult.mcpResult.swarmSourceHash, native.sourceHash);
    assert.equal(typeof nativeResult.mcpResult.pid, "number");
    assert.ok(nativeResult.mcpResult.pid > 0);
    assert.deepEqual(nativeResult.mcpResult.document, pin);
    assert.equal(nativeResult.mcpResult.returnValue, null);
  }
});

test("param.dependencies refuses a switched active document without duplicating broker file-pin checks", () => {
  const switched = runPython(
    prepare({ name: "base" }).request.code,
    "app.activeDocument = peer"
  );
  assert.equal(switched.status, 0, switched.stderr);
  assert.deepEqual(JSON.parse(switched.stdout), {
    errorType: "ValueError",
    error: "Active Fusion document does not match the exact pin",
    activeIsPeer: true,
    activeIsTarget: false,
    activateCalls: 0,
  });

  const filePinned = runtime.prepare({
    operation: "param.dependencies",
    data: {},
    document: { ...pin, fileId: "fixture-file", version: 4 },
  });
  assert.doesNotMatch(filePinned.request.code, /doc\.dataFile/);
  assert.doesNotMatch(filePinned.request.code, /versionNumber/);
});

test("param.dependencies rejects unsupported input fields before compilation", () => {
  assert.throws(
    () => prepare({ name: "base", feature: "Extrude1" }),
    /param\.dependencies accepts only optional name/
  );
  assert.throws(
    () => prepare(["base"]),
    /param\.dependencies accepts only optional name/
  );
  assert.throws(
    () => prepare({ name: 42 }),
    /param\.dependencies name must be a string/
  );
});

test("param.dependencies static input payloads pass strict SDK admission", async () => {
  const admission = createPythonAdmission({
    typingRoot: resolve(sourceRoot, "runtime/python/typing"),
  });
  for (const input of [{}, { name: "base" }]) {
    const prepared = prepare(input);
    await admission.check(admission.prepare(prepared.request.code));
  }
});
