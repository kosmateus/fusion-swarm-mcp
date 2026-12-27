import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import test from "node:test";
import { createCadRuntime, loadCadMethodModules } from "../src/cad";
import type { DocumentPin, JsonValue } from "../src/contracts";
import { cadMethod } from "../src/cad/methods/route-motion-states";
import { createPythonAdmission } from "../src/python";
import { preparePinnedPython } from "../src/runtime/python";

const sourceRoot = resolve(__dirname, "../..");
const oracle = JSON.parse(
  readFileSync(
    resolve(sourceRoot, "tests/fixtures/route-motion-states/oracle.json"),
    "utf8"
  )
) as {
  readonly cases: Readonly<
    Record<
      string,
      {
        readonly input: JsonValue;
        readonly expected: {
          readonly length: number;
          readonly minBendRadius: number | null;
          readonly declaredState: string;
          readonly lengthPreserved: boolean;
          readonly extremeCoverage: string;
          readonly states: readonly Record<string, unknown>[];
        };
      }
    >
  >;
};

const document: DocumentPin = {
  name: "Route motion states offline fixture",
  creationId: "route-motion-states-offline",
};

const runtime = createCadRuntime({ sourceRoot, methods: [cadMethod] });

const prepare = (data: JsonValue) =>
  runtime.prepare({
    operation: "route.motion-states",
    data,
    document,
    requestId: "route-motion-states-offline",
  });

const pythonHarness = (code: string, creationId = document.creationId) =>
  String.raw`
import contextlib, io, json, math, re, sys, types

adsk = types.ModuleType("adsk")
adsk.__path__ = []
adsk.core = types.ModuleType("adsk.core")
adsk.fusion = types.ModuleType("adsk.fusion")
sys.modules.update({"adsk": adsk, "adsk.core": adsk.core, "adsk.fusion": adsk.fusion})

class UnitsManager:
    def isValidExpression(self, expression, units):
        if not isinstance(expression, str):
            return False
        parts = expression.strip().split()
        if len(parts) == 1:
            try:
                float(parts[0])
            except ValueError:
                return False
            return units in ("cm", "rad", "cm/cm")
        if len(parts) != 2:
            return False
        try:
            float(parts[0])
        except ValueError:
            return False
        if units == "cm":
            return parts[1] in ("cm", "mm", "m")
        if units == "rad":
            return parts[1] in ("rad", "deg")
        if units == "cm/cm":
            return False
        return False

    def evaluateExpression(self, expression, units):
        parts = expression.strip().split()
        value = float(parts[0])
        unit = parts[1] if len(parts) == 2 else None
        if unit == "mm":
            return value * 0.1
        if unit == "m":
            return value * 100.0
        if unit == "deg":
            return value * math.pi / 180.0
        return value

design = types.SimpleNamespace(unitsManager=UnitsManager())
class Design:
    @staticmethod
    def cast(value):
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
        self.allDocumentReferences = types.SimpleNamespace(count=0)
        self.isValid = True

target = Document(
    "Route motion states offline fixture",
    ${JSON.stringify(creationId)},
    types.SimpleNamespace(itemByProductType=lambda kind: design if kind == "DesignProductType" else None),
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

captured = io.StringIO()
try:
    with contextlib.redirect_stdout(captured):
        exec(compile(${JSON.stringify(code)}, "<route-motion-states-payload>", "exec"), {})
    outcome = {"result": json.loads(captured.getvalue())}
except Exception as error:
    outcome = {"errorType": type(error).__name__, "error": str(error)}
outcome["activeIsPeer"] = app.activeDocument is peer
print(json.dumps(outcome))
`;

const runPython = (
  code: string,
  creationId = document.creationId
): Record<string, unknown> => {
  const result = spawnSync(
    process.env["PYTHON"] ?? "python3",
    ["-I", "-S", "-B", "-c", pythonHarness(code, creationId)],
    { encoding: "utf8", timeout: 15_000, maxBuffer: 1024 * 1024 }
  );
  assert.equal(result.error, undefined, result.error?.message);
  assert.equal(result.status, 0, result.stdout + result.stderr);
  return JSON.parse(result.stdout) as Record<string, unknown>;
};

const checkAdmission = async (code: string): Promise<void> => {
  const admission = createPythonAdmission({
    typingRoot: resolve(sourceRoot, "runtime/python/typing"),
  });
  try {
    await admission.check(admission.prepare(code));
  } catch (error: unknown) {
    const detail =
      error instanceof Error && "pythonCheck" in error
        ? error.pythonCheck
        : error;
    throw new Error(JSON.stringify(detail, null, 2), { cause: error });
  }
};

const sourceFunctions = (source: string): string[] =>
  [
    ...source.matchAll(
      /^def (_(?:cad_document|route_motion_states|sheet_recipe)_[A-Za-z_0-9]+)\(/gm
    ),
  ]
    .map((match) => match[1] ?? "")
    .sort();

const assertClose = (actual: unknown, expected: number, label: string) => {
  assert.equal(typeof actual, "number", label);
  assert.ok(
    typeof actual === "number" && Math.abs(actual - expected) < 1e-12,
    `${label}: got ${String(actual)}, expected ${expected}`
  );
};

const assertMatchesOracle = (
  actualValue: unknown,
  expected: {
    readonly length: number;
    readonly minBendRadius: number | null;
    readonly declaredState: string;
    readonly lengthPreserved: boolean;
    readonly extremeCoverage: string;
    readonly states: readonly Record<string, unknown>[];
  }
) => {
  assert.ok(
    actualValue !== null &&
      typeof actualValue === "object" &&
      !Array.isArray(actualValue)
  );
  const actual = actualValue as Record<string, unknown>;
  assert.equal(actual["operation"], "route.motion-states");
  assert.equal(actual["status"], "pass");
  assert.equal(actual["success"], true);
  assertClose(actual["length"], expected.length, "length");
  if (expected.minBendRadius === null)
    assert.equal(actual["minBendRadius"], null);
  else
    assertClose(
      actual["minBendRadius"],
      expected.minBendRadius,
      "minBendRadius"
    );
  assert.equal(actual["declaredState"], expected.declaredState);
  assert.equal(actual["lengthPreserved"], expected.lengthPreserved);
  assert.equal(actual["extremeCoverage"], expected.extremeCoverage);

  const states = actual["states"];
  assert.ok(Array.isArray(states));
  assert.equal(states.length, expected.states.length);
  for (const [index, expectedState] of expected.states.entries()) {
    const actualState = states[index];
    assert.ok(
      actualState !== null &&
        typeof actualState === "object" &&
        !Array.isArray(actualState)
    );
    const actualRecord = actualState as Record<string, unknown>;
    for (const key of [
      "pan",
      "tilt",
      "length",
      "requiredBendRadius",
    ] as const) {
      const expectedNumber = expectedState[key];
      if (expectedNumber === null) assert.equal(actualRecord[key], null, key);
      else if (typeof expectedNumber === "number")
        assertClose(actualRecord[key], expectedNumber, `${index}.${key}`);
    }
    for (const key of ["lengthPreserved", "fits", "state"] as const)
      assert.equal(actualRecord[key], expectedState[key], `${index}.${key}`);
  }
};

test("route.motion-states is discovered exactly once", () => {
  const methods = loadCadMethodModules(
    resolve(__dirname, "../src/cad/methods")
  );
  assert.equal(
    methods.filter((method) => method.operation === "route.motion-states")
      .length,
    1
  );
});

test("prepared Caller and Native payloads preserve independent route-state oracles and exact closures", async () => {
  const cases = [
    ["cartesian_extremes", true],
    ["explicit_set", false],
    ["numeric_native_dependent", true],
    ["zero_motion", true],
  ] as const;
  const expectedFunctions: Readonly<Record<string, readonly string[]>> = {
    cartesian_extremes: [
      "_cad_document_design",
      "_cad_document_pin_fields",
      "_cad_document_target_identity",
      "_route_motion_states_required_radius",
      "_sheet_recipe_expression",
    ],
    explicit_set: [
      "_cad_document_design",
      "_cad_document_pin_fields",
      "_cad_document_target_identity",
      "_sheet_recipe_expression",
    ],
    numeric_native_dependent: [
      "_cad_document_design",
      "_cad_document_pin_fields",
      "_cad_document_target_identity",
      "_route_motion_states_required_radius",
      "_sheet_recipe_expression",
    ],
    zero_motion: [
      "_cad_document_design",
      "_cad_document_pin_fields",
      "_cad_document_target_identity",
      "_route_motion_states_required_radius",
      "_sheet_recipe_expression",
    ],
  };

  for (const [name, needsRadiusSolver] of cases) {
    const testCase = oracle.cases[name];
    assert.ok(testCase, name);
    const prepared = prepare(testCase.input);
    const caller = prepared.request.code;
    const native = preparePinnedPython(
      caller,
      prepared.request.document,
      prepared.request.resultMode,
      prepared.request.activateDocument,
      prepared.request.documentBinding,
      [],
      prepared.typeCheckPrelude
    );
    const embeddedCaller = native.code.match(
      /exec\(compile\(("(?:\\.|[^"\\])*"),\s*"[^"]+",\s*"exec"\)/
    )?.[1];
    assert.ok(embeddedCaller, `${name} Native embedded caller`);
    assert.equal(JSON.parse(embeddedCaller), caller, `${name} Native caller`);

    assert.equal(prepared.request.resultMode, "none", name);
    assert.equal(prepared.request.activateDocument, false, name);
    assert.deepEqual(prepared.request.document, document, name);
    assert.equal(
      prepared.sourceHash,
      createHash("sha256").update(caller).digest("hex"),
      `${name} caller hash`
    );
    assert.equal(
      native.sourceHash,
      prepared.sourceHash,
      `${name} Native source`
    );
    assert.equal(
      native.wireHash,
      createHash("sha256").update(native.code).digest("hex"),
      `${name} Native payload hash`
    );
    assert.deepEqual(sourceFunctions(caller), expectedFunctions[name], name);
    assert.doesNotMatch(
      caller,
      /route_create3d|route_inspect|route_cut_list|_sample_centerline|CAD_HANDLERS|ctx\.call/
    );
    assert.doesNotMatch(
      caller,
      /_sheet_recipe_(?:flat_segment|bend_segment|bend_table|bend_k|flat_walk|rotate|vadd|vscale|vcross)/
    );
    assert.match(caller, /class _CadPinDocumentReferences\(/);
    assert.match(caller, /class _CadPinDocument\(/);
    assert.match(caller, /class _CadProducts\(/);
    assert.match(caller, /class _SheetRecipeUnitsManager\(/);
    assert.doesNotMatch(
      caller,
      /class _CadPinFileDataFile\(|class _CadPinVersionDataFile\(|class _CadDataFile\(|class _sheet_recipe_Callable\(/
    );
    assert.equal(
      caller.includes("def _route_motion_states_required_radius("),
      needsRadiusSolver,
      `${name} required-radius closure`
    );
    if (name === "explicit_set") {
      assert.doesNotMatch(caller, /sweep|pan_values|tilt_values/);
      assert.doesNotMatch(caller, /_route_motion_states_required_radius/);
      assert.doesNotMatch(caller, /offline-only-ignored|"recipe"/);
    }
    if (name === "cartesian_extremes") {
      assert.match(caller, /pan_values: list\[float\]/);
      assert.match(
        caller,
        /for pan in pan_values:[\s\S]*for tilt in tilt_values:/
      );
      assert.doesNotMatch(caller, /data\["poses"\]|bendRadius/);
    }
    if (needsRadiusSolver) {
      const radiusSolver = caller.slice(
        caller.indexOf("def _route_motion_states_required_radius("),
        caller.indexOf("def _cad_document_design(")
      );
      assert.match(radiusSolver, /sweep = abs\(pan\) \+ abs\(tilt\)/);
      assert.match(radiusSolver, /if sweep < 1e-9:/);
      assert.match(radiusSolver, /return length \/ sweep/);
    }
    assert.match(native.code, /DOCUMENT_IDENTITY_MISMATCH/);
    assert.deepEqual(
      sourceFunctions(JSON.parse(embeddedCaller)),
      expectedFunctions[name],
      `${name} Native closure`
    );

    await checkAdmission(caller);
    await checkAdmission(native.admissionCode);

    const callerResult = runPython(caller);
    assert.equal(
      callerResult["activeIsPeer"],
      true,
      `${name} Caller selection`
    );
    assertMatchesOracle(callerResult["result"], testCase.expected);

    const nativeResult = runPython(native.code);
    assert.equal(
      nativeResult["activeIsPeer"],
      true,
      `${name} Native selection`
    );
    assertMatchesOracle(nativeResult["result"], testCase.expected);
  }
});

test("route.motion-states preserves error order and rejects undeclared input shapes", () => {
  const cases: readonly {
    readonly name: string;
    readonly input: JsonValue;
    readonly error: string;
  }[] = [
    {
      name: "missing length",
      input: { schemaVersion: 1 },
      error: "Missing inputs: ['length']; unsupported inputs: []",
    },
    {
      name: "unknown field",
      input: { schemaVersion: 1, length: "100 mm", extra: true },
      error: "Missing inputs: []; unsupported inputs: ['extra']",
    },
    {
      name: "wrong schema",
      input: { schemaVersion: 2, length: "100 mm" },
      error: "motion-states requires schemaVersion 1",
    },
  ];
  for (const item of cases)
    assert.throws(
      () => prepare(item.input),
      (error: unknown) =>
        error instanceof Error && error.message === item.error,
      item.name
    );

  const invalidExecutionCases: readonly {
    readonly name: string;
    readonly input: JsonValue;
    readonly error: string;
  }[] = [
    {
      name: "length before invalid declared state",
      input: { length: "0 mm", state: "unknown", poses: [{}] },
      error: "length must be positive",
    },
    {
      name: "minimum radius before invalid declared state",
      input: {
        length: "100 mm",
        minBendRadius: "100",
        state: "unknown",
        poses: [{}],
      },
      error: "Explicit units or a parameter reference are required: 100",
    },
    {
      name: "invalid state before empty poses",
      input: { length: "100 mm", state: "unknown", poses: [] },
      error: "state must be set, numerically-solved or native-dependent",
    },
    {
      name: "empty poses",
      input: { length: "100 mm", poses: [] },
      error: "poses must be a nonempty array",
    },
    {
      name: "missing range pair",
      input: { length: "100 mm", pan: { min: "0 deg" } },
      error: "motion-states requires poses or pan/tilt range objects",
    },
    {
      name: "poses are exclusive with ranges",
      input: {
        length: "100 mm",
        pan: { min: "0 deg", max: "1 deg" },
        poses: [{ bendRadius: "8 mm" }],
      },
      error: "poses is exclusive with pan/tilt ranges",
    },
  ];
  for (const item of invalidExecutionCases) {
    const prepared = prepare(item.input);
    const outcome = runPython(prepared.request.code);
    assert.equal(outcome["activeIsPeer"], true, item.name);
    assert.equal(outcome["errorType"], "ValueError", item.name);
    assert.equal(outcome["error"], item.error, item.name);
  }
});

test("route.motion-states caller and Native both reject a document identity mismatch", () => {
  const prepared = prepare(oracle.cases["cartesian_extremes"]!.input);
  const native = preparePinnedPython(
    prepared.request.code,
    prepared.request.document,
    prepared.request.resultMode,
    prepared.request.activateDocument,
    prepared.request.documentBinding,
    [],
    prepared.typeCheckPrelude
  );
  for (const [subject, code] of [
    ["Caller", prepared.request.code],
    ["Native", native.code],
  ] as const) {
    const outcome = runPython(code, "wrong-route-motion-document");
    assert.equal(outcome["errorType"], "ValueError", subject);
    assert.match(
      String(outcome["error"]),
      subject === "Caller" ? /doc-id mismatch/ : /^DOCUMENT_IDENTITY_MISMATCH$/
    );
    assert.equal(outcome["activeIsPeer"], true, subject);
  }
});
