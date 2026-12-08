import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";
import { createCadRuntime, loadCadMethodModules } from "../src/cad";
import { cadMethod } from "../src/cad/methods/sheet-form";
import type { DocumentPin, JsonValue } from "../src/contracts";
import { createPythonAdmission } from "../src/python";
import { preparePinnedPython } from "../src/runtime/python";

const sourceRoot = path.resolve(__dirname, "../..");
const oracle = JSON.parse(
  readFileSync(
    path.resolve(sourceRoot, "tests/fixtures/cad-sheet-form-oracle.json"),
    "utf8"
  )
) as {
  readonly expectedEnvelope: Readonly<Record<string, unknown>>;
  readonly legalCases: readonly {
    readonly name: string;
    readonly input: JsonValue;
    readonly expected: Readonly<Record<string, unknown>>;
  }[];
  readonly invalidCases: readonly {
    readonly name: string;
    readonly input: JsonValue;
    readonly errorContains: string;
  }[];
  readonly blockedCase: {
    readonly name: string;
    readonly input: JsonValue;
    readonly expected: Readonly<Record<string, unknown>>;
  };
};

const mixedRecipe = JSON.parse(
  readFileSync(
    path.resolve(sourceRoot, "tests/fixtures/sheet-recipe/oracle.json"),
    "utf8"
  )
) as {
  readonly cases: {
    readonly mixed: {
      readonly input: JsonValue;
      readonly bendTable: readonly Record<string, unknown>[];
      readonly totalDevelopedLength: number;
      readonly geometry: Readonly<Record<string, unknown>>;
    };
  };
};

const document: DocumentPin = {
  name: "Sheet form fixture",
  creationId: "sheet-form-target",
};
const runtime = createCadRuntime({ sourceRoot, methods: [cadMethod] });
const detachedRuntime = createCadRuntime({
  sourceRoot,
  methods: [cadMethod],
  detachTypeCheckSources: true,
});

const prepare = (data: JsonValue) =>
  runtime.prepare({
    operation: "sheet.form",
    data,
    document,
    requestId: "sheet-form-offline",
  });

const prepareDetached = (data: JsonValue) =>
  detachedRuntime.prepare({
    operation: "sheet.form",
    data,
    document,
    requestId: "sheet-form-detached-offline",
  });

const pythonHarness = String.raw`
import contextlib, io, json, math, re, sys, types

request = json.load(sys.stdin)
adsk = types.ModuleType("adsk")
adsk.__path__ = []
core = types.ModuleType("adsk.core")
fusion = types.ModuleType("adsk.fusion")

class UnitsManager:
    def isValidExpression(self, expression, units):
        if not isinstance(expression, str):
            return False
        match = re.fullmatch(
            r"([+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?)\s*([A-Za-zµμ][A-Za-z0-9µμ]*)",
            expression.strip(),
        )
        if match is None:
            return False
        try:
            float(match.group(1))
        except ValueError:
            return False
        unit = match.group(2).lower()
        if units == "cm":
            return unit in ("cm", "mm")
        if units == "rad":
            return unit in ("rad", "deg")
        return False
    def evaluateExpression(self, expression, units):
        match = re.fullmatch(
            r"([+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?)\s*([A-Za-zµμ][A-Za-z0-9µμ]*)",
            expression.strip(),
        )
        value, unit = float(match.group(1)), match.group(2).lower()
        if unit == "mm":
            return value * 0.1
        if unit == "deg":
            return value * math.pi / 180.0
        return value

component = types.SimpleNamespace(entityToken="1", name="Selected")
design = types.SimpleNamespace(
    rootComponent=component,
    unitsManager=UnitsManager(),
)
product = design
fusion.Design = types.SimpleNamespace(
    cast=lambda value: design if value is product else None
)

class Documents:
    def __init__(self, values):
        self.values, self.count = values, len(values)
    def item(self, index):
        return self.values[index]

class Document:
    def __init__(self, name, creation_id, selected_design=None):
        self.name, self.creationId = name, creation_id
        self.allDocumentReferences = types.SimpleNamespace(count=0)
        self.products = types.SimpleNamespace(
            itemByProductType=lambda kind: selected_design if kind == "DesignProductType" else None
        )

target = Document("Sheet form fixture", "sheet-form-target", design)
peer = Document("Peer", "peer-document", types.SimpleNamespace())
app = types.SimpleNamespace(
    documents=Documents([peer, target]),
    activeDocument=peer,
)
core.Application = types.SimpleNamespace(get=lambda: app)
adsk.core, adsk.fusion = core, fusion
sys.modules.update({"adsk": adsk, "adsk.core": core, "adsk.fusion": fusion})

captured = io.StringIO()
try:
    with contextlib.redirect_stdout(captured):
        exec(compile(request["code"], "<sheet-form>", "exec"), {})
    outcome = {"result": json.loads(captured.getvalue())}
except Exception as error:
    outcome = {"errorType": type(error).__name__, "error": str(error)}
outcome["activeIsPeer"] = app.activeDocument is peer
print(json.dumps(outcome))
`;

const runPython = (code: string) => {
  const result = spawnSync(
    process.env["PYTHON"] ?? "python3",
    ["-I", "-S", "-B", "-c", pythonHarness],
    {
      input: JSON.stringify({ code }),
      encoding: "utf8",
      timeout: 15_000,
      maxBuffer: 1024 * 1024,
    }
  );
  assert.equal(result.error, undefined, result.error?.message);
  assert.equal(result.status, 0, result.stdout + result.stderr);
  return JSON.parse(result.stdout) as {
    readonly result?: Record<string, unknown>;
    readonly error?: string;
    readonly errorType?: string;
    readonly activeIsPeer: boolean;
  };
};

const inspectNativeCaller = (nativeCode: string): string => {
  const inspected = spawnSync(
    process.env["PYTHON"] ?? "python3",
    [
      "-I",
      "-S",
      "-B",
      "-c",
      String.raw`
import ast, json, sys
tree = ast.parse(sys.stdin.read())
calls = [
    node for node in ast.walk(tree)
    if isinstance(node, ast.Call)
    and isinstance(node.func, ast.Name)
    and node.func.id == "exec"
    and node.args
    and isinstance(node.args[0], ast.Call)
    and isinstance(node.args[0].func, ast.Name)
    and node.args[0].func.id == "compile"
]
if len(calls) != 1 or not calls[0].args:
    raise ValueError("Expected one literal-compiled Native caller")
caller = ast.literal_eval(calls[0].args[0].args[0])
if not isinstance(caller, str):
    raise ValueError("Native caller compile input must be a literal string")
print(json.dumps(caller))
`,
    ],
    { encoding: "utf8", input: nativeCode }
  );
  assert.equal(inspected.status, 0, inspected.stderr);
  return JSON.parse(inspected.stdout) as string;
};

const emittedRecipeFunctions = (source: string): string[] =>
  [...source.matchAll(/^def (_sheet_recipe_[A-Za-z_0-9]+)\(/gm)]
    .map((match) => match[1] ?? "")
    .sort();

const compareOracle = (
  expected: unknown,
  actual: unknown,
  location = "$"
): void => {
  if (Array.isArray(expected)) {
    assert.ok(Array.isArray(actual), `${location}: expected an array`);
    assert.equal(actual.length, expected.length, `${location}: array length`);
    expected.forEach((value, index) =>
      compareOracle(value, actual[index], `${location}[${index}]`)
    );
    return;
  }
  if (
    expected !== null &&
    typeof expected === "object" &&
    !Array.isArray(expected)
  ) {
    assert.ok(
      actual !== null && typeof actual === "object" && !Array.isArray(actual),
      `${location}: expected an object`
    );
    const expectedRecord = expected as Record<string, unknown>;
    const actualRecord = actual as Record<string, unknown>;
    assert.deepEqual(
      Object.keys(actualRecord).sort(),
      Object.keys(expectedRecord).sort(),
      `${location}: object keys`
    );
    for (const [key, value] of Object.entries(expectedRecord))
      compareOracle(value, actualRecord[key], `${location}.${key}`);
    return;
  }
  if (typeof expected === "number") {
    assert.equal(typeof actual, "number", `${location}: expected a number`);
    const actualNumber = actual as number;
    assert.ok(
      Math.abs(expected - actualNumber) <=
        Math.max(1e-10, Math.abs(expected) * 1e-10),
      `${location}: ${expected} != ${actualNumber}`
    );
    return;
  }
  assert.equal(actual, expected, location);
};

const checkAdmission = async (code: string) => {
  const admission = createPythonAdmission({
    typingRoot: path.resolve(sourceRoot, "runtime/python/typing"),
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

test("sheet.form is discovered as one public CAD method", () => {
  const methods = loadCadMethodModules(
    path.resolve(__dirname, "../src/cad/methods")
  );
  assert.equal(
    methods.filter((method) => method.operation === "sheet.form").length,
    1
  );
});

test("sheet.form preserves the frozen legal geometry oracle through the public compiler", () => {
  for (const oracleCase of oracle.legalCases) {
    const prepared = prepare(oracleCase.input);
    const caller = prepared.request.code;
    const native = preparePinnedPython(
      caller,
      prepared.request.document,
      prepared.request.resultMode
    );

    assert.equal(
      prepared.sourceHash,
      createHash("sha256").update(caller).digest("hex"),
      oracleCase.name
    );
    assert.equal(native.sourceHash, prepared.sourceHash, oracleCase.name);
    assert.equal(inspectNativeCaller(native.code), caller, oracleCase.name);
    assert.equal(
      native.wireHash,
      createHash("sha256").update(native.code).digest("hex"),
      oracleCase.name
    );
    assert.doesNotMatch(caller, /ctx\.call\(["']sheet\.bends/);
    assert.doesNotMatch(native.code, /ctx\.call\(["']sheet\.bends/);

    const outcome = runPython(caller);
    assert.equal(outcome.activeIsPeer, true, oracleCase.name);
    assert.ok(
      outcome.result,
      `${oracleCase.name}: ${outcome.errorType}: ${outcome.error}`
    );
    compareOracle(
      { ...oracle.expectedEnvelope, ...oracleCase.expected },
      outcome.result,
      oracleCase.name
    );
  }
});

test("sheet.form emits only recipe and geometry code required by each legal input", () => {
  const flatPrepared = prepare(oracle.legalCases[0]!.input);
  const flat = flatPrepared.request.code;
  const flatNative = preparePinnedPython(
    flat,
    flatPrepared.request.document,
    flatPrepared.request.resultMode
  );
  const flatNativeCaller = inspectNativeCaller(flatNative.code);
  assert.deepEqual(emittedRecipeFunctions(flat), [
    "_sheet_recipe_flat_segment",
    "_sheet_recipe_vadd",
    "_sheet_recipe_vscale",
  ]);
  assert.deepEqual(
    emittedRecipeFunctions(flatNativeCaller),
    emittedRecipeFunctions(flat)
  );
  assert.match(flat, /units_manager\.isValidExpression/);
  assert.match(flat, /import math as _sheet_recipe_math/);
  assert.doesNotMatch(flat, /_sheet_recipe_(?:expression|length|re)\b/);
  assert.doesNotMatch(
    flat,
    /_sheet_recipe_(?:angle|bend_|degrees|formed_walk|flat_walk|parse_segments|rotate|vcross|vdot|vnorm|vunit|neutral_radii|developed_lengths)/
  );
  assert.doesNotMatch(
    flatNativeCaller,
    /_sheet_recipe_(?:angle|bend_|degrees|formed_walk|flat_walk|parse_segments|rotate|vcross|vdot|vnorm|vunit|neutral_radii|developed_lengths)/
  );
  assert.doesNotMatch(flat, /_SHEET_RECIPE_AXES|_SHEET_RECIPE_AXIS_NAMES/);
  assert.doesNotMatch(
    flatNativeCaller,
    /_SHEET_RECIPE_AXES|_SHEET_RECIPE_AXIS_NAMES/
  );
  assert.doesNotMatch(flat, /if .*segment.*(?:flat|bend)|def _sheet_form/);

  const formedPrepared = prepare(oracle.legalCases[1]!.input);
  const formed = formedPrepared.request.code;
  const formedNative = preparePinnedPython(
    formed,
    formedPrepared.request.document,
    formedPrepared.request.resultMode
  );
  const formedNativeCaller = inspectNativeCaller(formedNative.code);
  assert.deepEqual(emittedRecipeFunctions(formed), [
    "_sheet_recipe_bend_k",
    "_sheet_recipe_bend_segment",
    "_sheet_recipe_degrees",
    "_sheet_recipe_flat_segment",
    "_sheet_recipe_rotate",
    "_sheet_recipe_vadd",
    "_sheet_recipe_vcross",
    "_sheet_recipe_vdot",
    "_sheet_recipe_vnorm",
    "_sheet_recipe_vscale",
    "_sheet_recipe_vunit",
  ]);
  assert.deepEqual(
    emittedRecipeFunctions(formedNativeCaller),
    emittedRecipeFunctions(formed)
  );
  assert.match(formed, /units_manager\.isValidExpression/);
  assert.match(formed, /import math as _sheet_recipe_math/);
  assert.doesNotMatch(formed, /_sheet_recipe_(?:expression|length|angle|re)\b/);
  assert.doesNotMatch(
    formed,
    /_sheet_recipe_(?:bend_allowance|bend_explicit_allowance|bend_table|developed_lengths|flat_walk|formed_walk|neutral_radii|parse_segments)/
  );
  assert.doesNotMatch(
    formedNativeCaller,
    /_sheet_recipe_(?:bend_allowance|bend_explicit_allowance|bend_table|developed_lengths|flat_walk|formed_walk|neutral_radii|parse_segments)/
  );
  assert.doesNotMatch(formed, /_SHEET_RECIPE_AXES/);
  assert.doesNotMatch(formedNativeCaller, /_SHEET_RECIPE_AXES/);
  assert.doesNotMatch(formed, /ctx\.call\(["']sheet\.bends/);

  const allowancePrepared = prepare(oracle.legalCases[2]!.input);
  const allowance = allowancePrepared.request.code;
  const allowanceNative = preparePinnedPython(
    allowance,
    allowancePrepared.request.document,
    allowancePrepared.request.resultMode
  );
  const allowanceNativeCaller = inspectNativeCaller(allowanceNative.code);
  assert.doesNotMatch(allowance, /_sheet_recipe_(?:expression|length|angle)\(/);
  assert.doesNotMatch(
    allowanceNativeCaller,
    /_sheet_recipe_(?:expression|length|angle)\(/
  );
  assert.match(allowance, /def _sheet_recipe_bend_explicit_allowance\(/);
  assert.match(
    allowanceNativeCaller,
    /def _sheet_recipe_bend_explicit_allowance\(/
  );
  assert.doesNotMatch(allowance, /def _sheet_recipe_bend_k\(/);
  assert.doesNotMatch(allowance, /def _sheet_recipe_bend_allowance\(/);
  assert.doesNotMatch(allowanceNativeCaller, /def _sheet_recipe_bend_k\(/);
  assert.doesNotMatch(
    allowanceNativeCaller,
    /def _sheet_recipe_bend_allowance\(/
  );
  assert.doesNotMatch(
    allowance,
    /_sheet_recipe_(?:expression|length|angle|re)\b/
  );
  assert.doesNotMatch(
    allowanceNativeCaller,
    /_sheet_recipe_(?:expression|length|angle|re)\b/
  );
});

test("sheet.form qualified Caller and Native payloads omit code unreachable for each fixed input", () => {
  const missingAllowance = oracle.invalidCases.find(
    (oracleCase) => oracleCase.name === "bend-allowance-not-guessed"
  );
  assert.ok(missingAllowance);

  const cases = [
    ...oracle.legalCases.map((oracleCase) => ({
      name: oracleCase.name,
      input: oracleCase.input,
    })),
    {
      name: "mixed-k-factor-and-explicit-allowance",
      input: mixedRecipe.cases.mixed.input,
    },
    { name: missingAllowance.name, input: missingAllowance.input },
    { name: oracle.blockedCase.name, input: oracle.blockedCase.input },
    {
      name: "zero-thickness",
      input: {
        thickness: "0 mm",
        segments: [{ type: "flat", length: "30 mm" }],
      } as JsonValue,
    },
    {
      name: "negative-thickness",
      input: {
        thickness: "-1 mm",
        segments: [{ type: "flat", length: "30 mm" }],
      } as JsonValue,
    },
    {
      name: "nonliteral-dimensional-expression",
      input: {
        thickness: "SheetGauge",
        segments: [{ type: "flat", length: "30 mm" }],
      } as JsonValue,
    },
  ];
  assert.equal(cases.length, 9);

  const violations: string[] = [];
  for (const { name, input } of cases) {
    const prepared = prepare(input);
    const caller = prepared.request.code;
    const native = preparePinnedPython(
      caller,
      prepared.request.document,
      prepared.request.resultMode
    );
    const nativeCaller = inspectNativeCaller(native.code);
    assert.equal(nativeCaller, caller, name);
    assert.equal(
      prepared.sourceHash,
      createHash("sha256").update(caller).digest("hex"),
      `${name} Caller`
    );
    assert.equal(
      native.sourceHash,
      prepared.sourceHash,
      `${name} Native source`
    );
    assert.equal(
      native.wireHash,
      createHash("sha256").update(native.code).digest("hex"),
      `${name} Native wire`
    );

    for (const [payloadName, payload] of [
      ["Caller", caller],
      ["Native", native.code],
    ] as const) {
      if (
        /def _sheet_recipe_expression\(|_sheet_recipe_re|_SHEET_RECIPE_UNITLESS|constants = \{/.test(
          payload
        )
      )
        violations.push(`${name} ${payloadName}: generic expression parser`);

      if (
        name !==
          "native-representation-reports-blocked-without-faking-geometry" &&
        /not isinstance\(expression, str\)|not expression\.strip\(\)|expression = expression\.strip\(\)/.test(
          payload
        )
      )
        violations.push(`${name} ${payloadName}: runtime literal checks`);

      if (
        name === "mixed-k-factor-and-explicit-allowance" &&
        /_sheet_recipe_bend_allowance\(/.test(payload)
      )
        violations.push(`${name} ${payloadName}: runtime allowance dispatcher`);

      if (
        name === "nonliteral-dimensional-expression" &&
        /def _sheet_recipe_expression\(|_sheet_recipe_re|_SHEET_RECIPE_UNITLESS|constants = \{|_sheet_recipe_length/.test(
          payload
        )
      )
        violations.push(`${name} ${payloadName}: generic parameter parser`);

      if (
        (name === "zero-thickness" || name === "negative-thickness") &&
        /units_manager|def (?:length|angle)\(|isValidExpression|evaluateExpression|_sheet_recipe_/.test(
          payload
        )
      )
        violations.push(
          `${name} ${payloadName}: dimension parser or recipe code`
        );

      if (
        name === "bend-allowance-not-guessed" &&
        /def _sheet_recipe_(?:degrees|vadd|vscale|vdot|vcross|vnorm|vunit|rotate|formed_walk|flat_walk|bend_table|neutral_radii|developed_lengths)\(/.test(
          payload
        )
      )
        violations.push(`${name} ${payloadName}: unreachable geometry helper`);
    }
  }

  assert.deepEqual(violations, []);

  for (const { name, input } of cases.filter(
    ({ name }) => name === "zero-thickness" || name === "negative-thickness"
  )) {
    const caller = prepare(input).request.code;
    const designGuard = caller.indexOf("design = _cad_document_design(doc)");
    const thicknessError = caller.indexOf(
      'raise ValueError("thickness must be positive")'
    );
    assert.ok(designGuard >= 0 && designGuard < thicknessError, name);
  }

  const missingPrepared = prepare(missingAllowance.input);
  const missingAllowanceCaller = missingPrepared.request.code;
  const missingAllowanceNative = preparePinnedPython(
    missingAllowanceCaller,
    missingPrepared.request.document,
    missingPrepared.request.resultMode
  );
  const missingAllowanceNativeCaller = inspectNativeCaller(
    missingAllowanceNative.code
  );
  for (const payload of [
    missingAllowanceCaller,
    missingAllowanceNativeCaller,
  ]) {
    assert.match(
      payload,
      /requires exactly one of K \(K-factor\) or allowance/
    );
    assert.match(payload, /bend segment 0 radius must be positive/);
    assert.doesNotMatch(
      payload,
      /segments: list|angle_0|formed_position|formed_points|flat_position|flat_points|bend_table|total_developed_length|"status": "pass"|"success": True|_sheet_recipe_(?:degrees|vadd|vscale|vdot|vcross|vnorm|vunit|rotate|formed_walk|flat_walk|bend_table|neutral_radii|developed_lengths)\(/
    );
  }
  assert.deepEqual(emittedRecipeFunctions(missingAllowanceCaller), []);
  assert.deepEqual(emittedRecipeFunctions(missingAllowanceNativeCaller), []);
  const missingOutcome = runPython(missingAllowanceCaller);
  assert.equal(missingOutcome.errorType, "ValueError");
  assert.ok(
    missingOutcome.error?.includes(
      "bend segment 0 requires exactly one of K (K-factor) or allowance; neither may be guessed"
    )
  );

  const invalidPrecedenceCases = [
    {
      input: {
        thickness: "1 mm",
        segments: [{ type: "bend", radius: "0 mm", angle: "90 deg" }],
      } as JsonValue,
      error: "bend segment 0 radius must be positive",
    },
    {
      input: {
        thickness: "1 mm",
        segments: [{ type: "bend", radius: "2 mm", angle: "0 deg" }],
      } as JsonValue,
      error: "bend segment 0 angle must be nonzero",
    },
    {
      input: {
        thickness: "1 mm",
        segments: [
          {
            type: "bend",
            radius: "2 mm",
            angle: "90 deg",
            axis: "q",
          },
        ],
      } as JsonValue,
      error: "bend segment 0 axis must be x, y or z",
    },
  ];
  for (const precedenceCase of invalidPrecedenceCases) {
    const outcome = runPython(prepare(precedenceCase.input).request.code);
    assert.equal(outcome.errorType, "ValueError");
    assert.ok(outcome.error?.includes(precedenceCase.error), outcome.error);
  }
});

test("sheet.form rejects literal nonpositive thickness before emitting recipe geometry", () => {
  for (const thickness of ["0 mm", "-1 mm"]) {
    const prepared = prepare({
      thickness,
      segments: [{ type: "flat", length: "30 mm" }],
    });
    const caller = prepared.request.code;
    const native = preparePinnedPython(
      caller,
      prepared.request.document,
      prepared.request.resultMode
    );
    const nativeCaller = inspectNativeCaller(native.code);
    assert.equal(nativeCaller, caller, thickness);
    for (const payload of [caller, nativeCaller]) {
      assert.match(payload, /thickness must be positive/);
      assert.doesNotMatch(
        payload,
        /_sheet_recipe_|units_manager|isValidExpression|evaluateExpression|import math/
      );
      assert.doesNotMatch(
        payload,
        /segments: list|formed_position|formed_points|flat_position|flat_points|bend_table|total_developed_length|correspondence/
      );
    }
    assert.deepEqual(emittedRecipeFunctions(caller), []);
    const outcome = runPython(caller);
    assert.equal(outcome.activeIsPeer, true, thickness);
    assert.equal(outcome.errorType, "ValueError", thickness);
    assert.equal(outcome.error, "thickness must be positive", thickness);
  }
});

test("sheet.form emits a narrow parameter-reference path for SheetGauge", () => {
  const prepared = prepare({
    thickness: "SheetGauge",
    segments: [{ type: "flat", length: "30 mm" }],
  });
  const caller = prepared.request.code;
  const native = preparePinnedPython(
    caller,
    prepared.request.document,
    prepared.request.resultMode
  );
  const nativeCaller = inspectNativeCaller(native.code);

  for (const payload of [caller, nativeCaller]) {
    assert.doesNotMatch(
      payload,
      /def _sheet_recipe_expression\(|_sheet_recipe_re|_SHEET_RECIPE_UNITLESS|constants = \{|_sheet_recipe_length/
    );
    assert.doesNotMatch(
      payload,
      /not isinstance\(expression, str\)|not expression\.strip\(\)|expression = expression\.strip\(\)/
    );
    assert.match(
      payload,
      /units_manager\.isValidExpression\(expression, "cm"\)/
    );
    assert.match(
      payload,
      /units_manager\.isValidExpression\(expression, "cm\/cm"\)/
    );
    assert.match(
      payload,
      /units_manager\.evaluateExpression\(expression, "cm"\)/
    );
    assert.match(payload, /_sheet_recipe_math\.isfinite\(value\)/);
    assert.match(
      payload,
      /Dimensionless expression cannot implicitly acquire units/
    );
  }
  assert.equal(nativeCaller, caller);
});

test("sheet.form does not statically classify a parameter expression as nonpositive", () => {
  const prepared = prepare({
    thickness: "-1 SheetGauge",
    segments: [{ type: "flat", length: "30 mm" }],
  });
  const native = preparePinnedPython(
    prepared.request.code,
    prepared.request.document,
    prepared.request.resultMode
  );
  const nativeCaller = inspectNativeCaller(native.code);
  for (const payload of [prepared.request.code, nativeCaller]) {
    assert.match(payload, /def _sheet_recipe_expression\(/);
    assert.match(payload, /_sheet_recipe_length/);
    assert.match(payload, /segments: list\[dict\[str, object\]\] = \[\]/);
    assert.match(payload, /formedCenterline/);
  }
});

test("sheet.form omits the general parser for compact and case-insensitive literal units", async () => {
  const legalCase = oracle.legalCases[0]!;
  const prepared = prepare({
    thickness: "1MM",
    segments: [{ type: "flat", length: "30mm" }],
  });
  const native = preparePinnedPython(
    prepared.request.code,
    prepared.request.document,
    prepared.request.resultMode
  );
  const nativeCaller = inspectNativeCaller(native.code);

  for (const payload of [prepared.request.code, nativeCaller]) {
    assert.doesNotMatch(payload, /_sheet_recipe_(?:expression|length|re)\b/);
    assert.match(payload, /units_manager\.isValidExpression/);
  }
  assert.equal(nativeCaller, prepared.request.code);
  await checkAdmission(prepared.request.code);
  await checkAdmission(native.code);

  const outcome = runPython(prepared.request.code);
  assert.ok(outcome.result, `${outcome.errorType}: ${outcome.error}`);
  compareOracle(
    { ...oracle.expectedEnvelope, ...legalCase.expected },
    outcome.result,
    "compact literal units"
  );
});

test("sheet.form statically selects each mixed K-factor and explicit-allowance bend", () => {
  const expected = mixedRecipe.cases.mixed;
  const prepared = prepare(expected.input);
  const caller = prepared.request.code;
  const native = preparePinnedPython(
    caller,
    prepared.request.document,
    prepared.request.resultMode
  );
  const nativeCaller = inspectNativeCaller(native.code);
  assert.equal(
    prepared.sourceHash,
    createHash("sha256").update(caller).digest("hex")
  );
  assert.equal(native.sourceHash, prepared.sourceHash);
  assert.equal(
    native.wireHash,
    createHash("sha256").update(native.code).digest("hex")
  );
  assert.equal(nativeCaller, caller);
  assert.doesNotMatch(caller, /def _sheet_recipe_bend_allowance\(/);
  assert.match(caller, /def _sheet_recipe_bend_k\(/);
  assert.match(caller, /def _sheet_recipe_bend_explicit_allowance\(/);
  assert.match(
    caller,
    /neutral_radius_1, developed_length_1 = _sheet_recipe_bend_k\(thickness, segments\[1\]\)/
  );
  assert.match(
    caller,
    /neutral_radius_2, developed_length_2 = _sheet_recipe_bend_explicit_allowance\(length, segments\[2\]\)/
  );
  assert.doesNotMatch(
    caller,
    /inward_1 = _sheet_recipe_vscale\(inward_1, -1\.0\)/
  );
  assert.match(caller, /inward_2 = _sheet_recipe_vscale\(inward_2, -1\.0\)/);
  assert.doesNotMatch(caller, /if angle_2 < 0:/);
  assert.doesNotMatch(
    caller,
    /def _sheet_recipe_(?:bend_table|developed_lengths|flat_walk|formed_walk|neutral_radii|parse_segments)\(/
  );
  assert.deepEqual(
    emittedRecipeFunctions(nativeCaller),
    emittedRecipeFunctions(caller)
  );

  const outcome = runPython(caller);
  assert.equal(outcome.activeIsPeer, true);
  compareOracle(
    expected.bendTable,
    outcome.result?.["bendTable"],
    "$.bendTable"
  );
  compareOracle(
    expected.totalDevelopedLength,
    outcome.result?.["totalDevelopedLength"],
    "$.totalDevelopedLength"
  );
  for (const [key, value] of Object.entries(expected.geometry))
    compareOracle(value, outcome.result?.[key], `$.${key}`);
});

test("sheet.form keeps a runtime sign guard for an unresolved bend angle", () => {
  const prepared = prepare({
    thickness: "1 mm",
    segments: [
      { type: "flat", length: "20 mm" },
      { type: "bend", radius: "2 mm", angle: "SheetAngle", K: 0.5 },
    ],
  });
  assert.match(
    prepared.request.code,
    /if angle_1 < 0:\n {4}inward_1 = _sheet_recipe_vscale\(inward_1, -1\.0\)/
  );
});

test("sheet.form keeps historical validation errors and blocks native before recipe work", () => {
  for (const oracleCase of oracle.invalidCases) {
    let outcome: ReturnType<typeof runPython>;
    try {
      outcome = runPython(prepare(oracleCase.input).request.code);
    } catch (error: unknown) {
      assert.ok(error instanceof Error);
      assert.match(error.message, new RegExp(oracleCase.errorContains));
      continue;
    }
    assert.equal(outcome.errorType, "ValueError", oracleCase.name);
    assert.ok(
      outcome.error?.includes(oracleCase.errorContains),
      `${oracleCase.name}: ${outcome.error}`
    );
  }

  const blocked = prepare(oracle.blockedCase.input);
  const native = preparePinnedPython(
    blocked.request.code,
    blocked.request.document,
    blocked.request.resultMode
  );
  assert.doesNotMatch(blocked.request.code, /_sheet_recipe_/);
  assert.doesNotMatch(native.code, /_sheet_recipe_/);
  assert.equal(native.sourceHash, blocked.sourceHash);
  assert.equal(
    native.wireHash,
    createHash("sha256").update(native.code).digest("hex")
  );

  const outcome = runPython(blocked.request.code);
  assert.equal(outcome.activeIsPeer, true);
  assert.equal(outcome.result?.["status"], "blocked");
  assert.equal(outcome.result?.["success"], false);
  for (const [key, value] of Object.entries(oracle.blockedCase.expected))
    assert.deepEqual(outcome.result?.[key], value, key);
});

test("sheet.form all nine qualification caller/Native payloads pass strict Python admission", async () => {
  const missingAllowance = oracle.invalidCases.find(
    (oracleCase) => oracleCase.name === "bend-allowance-not-guessed"
  );
  assert.ok(missingAllowance);
  const qualificationInputs: readonly JsonValue[] = [
    ...oracle.legalCases.map((oracleCase) => oracleCase.input),
    mixedRecipe.cases.mixed.input,
    oracle.blockedCase.input,
    missingAllowance.input,
    {
      thickness: "0 mm",
      segments: [{ type: "flat", length: "30 mm" }],
    },
    {
      thickness: "-1 mm",
      segments: [{ type: "flat", length: "30 mm" }],
    },
    {
      thickness: "SheetGauge",
      segments: [{ type: "flat", length: "30 mm" }],
    },
  ];
  assert.equal(qualificationInputs.length, 9);
  for (const input of qualificationInputs) {
    const prepared = prepare(input);
    const native = preparePinnedPython(
      prepared.request.code,
      prepared.request.document,
      prepared.request.resultMode
    );
    await checkAdmission(prepared.request.code);
    await checkAdmission(native.code);
  }
});

test("detached sheet.form caller and Native payload keep typing declarations host-only", async () => {
  const admission = createPythonAdmission({
    typingRoot: path.resolve(sourceRoot, "runtime/python/typing"),
  });
  for (const input of [
    ...oracle.legalCases.map((oracleCase) => oracleCase.input),
    mixedRecipe.cases.mixed.input,
    oracle.blockedCase.input,
  ]) {
    const prepared = prepareDetached(input);
    const caller = prepared.request.code;
    const typeCheckPrelude = prepared.typeCheckPrelude;
    if (input !== oracle.blockedCase.input) {
      assert.ok(typeCheckPrelude);
      assert.doesNotMatch(typeCheckPrelude, /class _SheetRecipeUnitsManager/);
      assert.match(typeCheckPrelude, /Protocol/);
      assert.match(typeCheckPrelude, /Callable/);
    }

    const native = preparePinnedPython(
      caller,
      prepared.request.document,
      prepared.request.resultMode,
      true,
      undefined,
      [],
      typeCheckPrelude
    );
    const typingOnlyDeclarations =
      /class _SheetRecipeUnitsManager|class _CadProducts\b|from typing import (?:TYPE_CHECKING|Protocol)|from collections\.abc import Callable/;
    assert.doesNotMatch(caller, typingOnlyDeclarations);
    assert.doesNotMatch(native.code, typingOnlyDeclarations);
    assert.equal(inspectNativeCaller(native.code), caller);
    await admission.check(admission.prepare(native.admissionCode));
  }
});
