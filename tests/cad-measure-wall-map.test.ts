import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { spawnSync } from "node:child_process";
import test from "node:test";
import { createCadRuntime, loadCadMethodModules } from "../src/cad";
import type { DocumentPin, JsonValue } from "../src/contracts";
import { createPythonAdmission } from "../src/python";
import { preparePinnedPython } from "../src/runtime/python";

interface OracleCase {
  readonly input: JsonValue;
  readonly result: unknown;
}

interface WallMapOracle {
  readonly cases: Readonly<Record<string, OracleCase>>;
}

const sourceRoot = resolve(__dirname, "../..");
const oracle = JSON.parse(
  readFileSync(
    resolve(sourceRoot, "tests/fixtures/measure-wall-map/oracle.json"),
    "utf8"
  )
) as WallMapOracle;
const document: DocumentPin = {
  name: "Wall-map fixture",
  creationId: "wall-map-offline",
};
const runtime = createCadRuntime({
  sourceRoot,
  methods: loadCadMethodModules(resolve(sourceRoot, "dist/cad/methods")),
});

const prepare = (data: JsonValue, pin: DocumentPin = document) =>
  runtime.prepare({
    operation: "measure.wall-map",
    data,
    document: pin,
    requestId: "measure-wall-map-offline",
  });

const pythonHarness = () => String.raw`
import contextlib, io, json, math, re, sys, types

request = json.load(sys.stdin)
adsk = types.ModuleType("adsk")
adsk.__path__ = []
adsk.core = types.ModuleType("adsk.core")
adsk.fusion = types.ModuleType("adsk.fusion")

class UnitsManager:
    def isValidExpression(self, expression, units):
        parts = expression.strip().split()
        if len(parts) != 2:
            return False
        try:
            float(parts[0])
        except ValueError:
            return False
        return units == "cm" and parts[1] in ("mm", "cm", "m")
    def evaluateExpression(self, expression, units):
        value_text, unit = expression.strip().split()
        value = float(value_text)
        if unit == "mm":
            return value / 10.0
        if unit == "m":
            return value * 100.0
        return value

design = types.SimpleNamespace(unitsManager=UnitsManager())
design_cast_calls = []
class Design:
    @staticmethod
    def cast(value):
        design_cast_calls.append(value)
        return design if value is design else None
adsk.fusion.Design = Design

class Documents:
    def __init__(self, values):
        self.values, self.count = values, len(values)
    def item(self, index):
        return self.values[index]

class Document:
    def __init__(self, name, creation_id, products):
        self.name, self.creationId, self.products = name, creation_id, products
        self.isValid = True
        self.allDocumentReferences = types.SimpleNamespace(count=0)
        self.activate_calls = 0
    def activate(self):
        self.activate_calls += 1
        app.activeDocument = self
        return True

target = Document(
    request["document"]["name"],
    request["document"]["creationId"],
    types.SimpleNamespace(
        itemByProductType=lambda kind: design if kind == "DesignProductType" else None
    ),
)
peer = Document(
    "Peer",
    "peer-document",
    types.SimpleNamespace(itemByProductType=lambda kind: None),
)
app = types.SimpleNamespace(
    documents=Documents([peer, target]),
    activeDocument=peer,
)
adsk.core.Application = types.SimpleNamespace(get=lambda: app)
sys.modules.update({"adsk": adsk, "adsk.core": adsk.core, "adsk.fusion": adsk.fusion})

captured = io.StringIO()
outcome = {}
try:
    with contextlib.redirect_stdout(captured):
        exec(
            compile(request["code"], "<measure-wall-map>", "exec"),
            {"__name__": "__main__"},
        )
    outcome["result"] = json.loads(captured.getvalue())
except Exception as error:
    outcome["errorType"] = type(error).__name__
    outcome["error"] = str(error)
outcome["activeIsPeer"] = app.activeDocument is peer
outcome["targetActivationCalls"] = target.activate_calls
outcome["designCastCalls"] = len(design_cast_calls)
print(json.dumps(outcome))
`;

const runPinnedPayload = (data: JsonValue) => {
  const prepared = prepare(data);
  const native = preparePinnedPython(
    prepared.request.code,
    prepared.request.document,
    prepared.request.resultMode,
    prepared.request.activateDocument,
    prepared.request.documentBinding
  );
  const execution = spawnSync(
    process.env["PYTHON"] ?? "python3",
    ["-I", "-S", "-B", "-c", pythonHarness()],
    {
      input: JSON.stringify({
        code: native.code,
        document: prepared.request.document,
      }),
      encoding: "utf8",
      timeout: 15_000,
      maxBuffer: 1024 * 1024,
    }
  );
  assert.equal(execution.error, undefined, execution.error?.message);
  assert.equal(execution.status, 0, execution.stdout + execution.stderr);
  return {
    prepared,
    native,
    outcome: JSON.parse(execution.stdout) as Record<string, unknown>,
  };
};

test("measure.wall-map returns the historical declared-sample result through its pinned caller", () => {
  const expected = oracle.cases["uniform_thickness_only"];
  assert.ok(expected);
  const { prepared, native, outcome } = runPinnedPayload(expected.input);

  assert.equal(prepared.operation, "measure.wall-map");
  assert.deepEqual(prepared.request.document, document);
  assert.equal(prepared.request.activateDocument, false);
  assert.equal(prepared.request.documentBinding, "__swarm_document__");
  assert.equal(
    prepared.sourceHash,
    createHash("sha256").update(prepared.request.code, "utf8").digest("hex")
  );
  assert.equal(
    native.wireHash,
    createHash("sha256").update(native.code, "utf8").digest("hex")
  );
  assert.match(native.code, /DOCUMENT_IDENTITY_MISMATCH/);
  assert.match(native.code, /_swarm_assert_target\(\)/);
  assert.deepEqual(outcome["result"], expected.result);
  assert.equal(outcome["activeIsPeer"], true);
  assert.equal(outcome["targetActivationCalls"], 0);
  assert.equal(outcome["designCastCalls"], 1);
  assert.doesNotMatch(prepared.request.code, /def _wall_map_distance\(/);
  assert.doesNotMatch(prepared.request.code, /_wall_map_distance\(/);
  assert.doesNotMatch(
    prepared.request.code,
    /def _measure_draft|def _undercut_check/
  );
  assert.match(prepared.request.code, /class _CadProducts/);
  assert.doesNotMatch(prepared.request.code, /class _CadDocument|_CadDataFile/);
});

test("measure.wall-map preserves opposite-point distance, bounds, and void continuity without other DFM code", () => {
  const expected = oracle.cases["mixed_continuity_and_bounds"];
  assert.ok(expected);
  const { prepared, native, outcome } = runPinnedPayload(expected.input);
  const caller = prepared.request.code;

  assert.deepEqual(outcome["result"], expected.result);
  assert.equal(outcome["activeIsPeer"], true);
  assert.equal(outcome["targetActivationCalls"], 0);
  assert.equal(
    prepared.sourceHash,
    createHash("sha256").update(caller, "utf8").digest("hex")
  );
  assert.match(caller, /def _wall_map_distance\(/);
  assert.match(caller, /_wall_map_distance\(point_0, opposite_0\)/);
  assert.match(
    caller,
    /"thinWall": min_thickness > 0 and thickness_1 < min_thickness/
  );
  assert.match(caller, /"thickWall": thickness_2 > max_thickness/);
  assert.match(caller, /"voidBacked": True/);
  assert.match(caller, /"thinWall": False,[\s\S]*"thickWall": False/);
  assert.match(caller, /"accuracy": \{"method": "declared", "samples": 4\}/);
  assert.doesNotMatch(
    caller,
    /_measure_draft|_undercut_check|_manufacturing_check|CAD_HANDLERS|ctx\.call/
  );
  assert.equal(
    native.wireHash,
    createHash("sha256").update(native.code, "utf8").digest("hex")
  );
});

test("measure.wall-map keeps native sampling blocked without parsing or loading declared helpers", () => {
  const expected = oracle.cases["native_blocked"];
  assert.ok(expected);
  const { native, outcome } = runPinnedPayload(expected.input);

  assert.deepEqual(outcome["result"], expected.result);
  assert.equal(outcome["activeIsPeer"], true);
  assert.equal(outcome["targetActivationCalls"], 0);
  assert.equal(outcome["designCastCalls"], 0);
  assert.match(native.code, /DOCUMENT_IDENTITY_MISMATCH/);
  assert.equal(
    native.wireHash,
    createHash("sha256").update(native.code, "utf8").digest("hex")
  );
  assert.doesNotMatch(native.code, /_wall_map_length|_wall_map_distance/);
  assert.doesNotMatch(native.code, /class _CadProducts|_CAD_PROTOCOL/);
  assert.doesNotMatch(native.code, /import adsk\.fusion/);
  assert.doesNotMatch(native.code, /_measure_draft|_undercut_check/);
});

test("measure.wall-map preserves limit-before-sample validation order", () => {
  assert.throws(
    () => prepare({ unsupported: true }),
    /Missing inputs: \['samples'\]; unsupported inputs: \['unsupported'\]/
  );

  const invalidSample = {
    samples: [{ point: "invalid point", continuity: "unknown" }],
    minThickness: "invalid length",
  };
  const invalidLimits = runPinnedPayload(invalidSample).outcome;
  assert.equal(
    invalidLimits["errorType"],
    "ValueError",
    JSON.stringify(invalidLimits)
  );
  assert.equal(
    invalidLimits["error"],
    "Invalid or incompatible expression 'invalid length' for units 'cm'"
  );
  assert.match(
    prepare(invalidSample).request.code,
    /_wall_map_length\(design, ['"]invalid length['"]\)/
  );

  const invalidContinuity = runPinnedPayload({
    samples: [
      {
        point: ["0 mm", "0 mm", "0 mm"],
        continuity: "unknown",
        thickness: "2 mm",
      },
    ],
  }).outcome;
  assert.equal(invalidContinuity["errorType"], "ValueError");
  assert.equal(
    invalidContinuity["error"],
    "wall sample 0 continuity must be solid or void"
  );
});

test("measure.wall-map caller and Native payloads pass strict SDK admission", async () => {
  const admission = createPythonAdmission({
    typingRoot: resolve(sourceRoot, "runtime/python/typing"),
  });
  for (const data of [
    oracle.cases["uniform_thickness_only"]?.input,
    oracle.cases["mixed_continuity_and_bounds"]?.input,
    oracle.cases["native_blocked"]?.input,
  ]) {
    assert.ok(data);
    const prepared = prepare(data);
    const native = preparePinnedPython(
      prepared.request.code,
      prepared.request.document,
      prepared.request.resultMode,
      prepared.request.activateDocument,
      prepared.request.documentBinding
    );
    await admission.check(admission.prepare(prepared.request.code));
    await admission.check(admission.prepare(native.code));
  }
});
