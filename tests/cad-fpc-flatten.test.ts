import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import test from "node:test";
import {
  createCadRuntime,
  loadCadMethodModules,
  planPayloadDependencies,
} from "../src/cad";
import { cadMethod } from "../src/cad/methods/fpc-flatten";
import type { DocumentPin, JsonValue } from "../src/contracts";
import { createNativeMcpClient } from "../src/native/mcp-client";
import { createPythonAdmission } from "../src/python";
import { preparePinnedPython } from "../src/runtime/python";

const sourceRoot = resolve(__dirname, "../..");
const oracle = JSON.parse(
  readFileSync(
    resolve(sourceRoot, "tests/fixtures/fpc-flatten/oracle.json"),
    "utf8"
  )
) as {
  readonly source: { readonly checkoutCommit: string };
  readonly cases: Readonly<
    Record<
      string,
      {
        readonly input: JsonValue;
        readonly flatCenterline: readonly (readonly number[])[];
        readonly flatNeutralLength: number;
        readonly straightenedBendLengths: number;
      }
    >
  >;
};
const document: DocumentPin = {
  name: "FPC flatten offline fixture",
  creationId: "fpc-flatten-offline",
};
const runtime = createCadRuntime({ sourceRoot, methods: [cadMethod] });

const prepare = (data: JsonValue, pin: DocumentPin = document) =>
  runtime.prepare({
    operation: "fpc.flatten",
    data,
    document: pin,
    requestId: "fpc-flatten-offline",
  });

const sha256 = (value: string): string =>
  createHash("sha256").update(value, "utf8").digest("hex");

const nativeRpcFor = async (
  code: string,
  requestId: string
): Promise<string> => {
  const calls: Record<string, unknown>[] = [];
  const client = createNativeMcpClient(
    {
      endpoint: "http://127.0.0.1:8765/mcp",
      transport: "node",
      authorize: () => ({}),
      assertOwner: () => {},
      capture: (payload) => calls.push(payload),
    },
    {
      post: async (_server, payload) => {
        if (payload["method"] === "initialize")
          return {
            status: 200,
            sessionId: "fpc-flatten-offline",
            raw: JSON.stringify({
              jsonrpc: "2.0",
              id: payload["id"],
              result: {
                protocolVersion: "2025-03-26",
                capabilities: {},
                serverInfo: {},
              },
            }),
          };
        if (payload["method"] === "notifications/initialized")
          return { status: 202, raw: "" };
        return {
          status: 200,
          raw: JSON.stringify({
            jsonrpc: "2.0",
            id: payload["id"],
            result: { content: [{ type: "text", text: "offline fixture" }] },
          }),
        };
      },
    }
  );
  await client.execute(requestId, code, 1_000, () => {});
  const call = calls.find(({ method }) => method === "tools/call");
  assert.ok(call);
  return JSON.stringify(call);
};

const admission = createPythonAdmission({
  typingRoot: resolve(sourceRoot, "runtime/python/typing"),
});

const isRecord = (
  value: JsonValue
): value is { readonly [key: string]: JsonValue } =>
  value !== null && typeof value === "object" && !Array.isArray(value);

const pythonHarness = (code: string) => String.raw`
import contextlib, io, json, math, sys, types

TRACE = []
adsk = types.ModuleType("adsk")
adsk.__path__ = []
adsk.core = types.ModuleType("adsk.core")
adsk.fusion = types.ModuleType("adsk.fusion")
sys.modules.update({"adsk": adsk, "adsk.core": adsk.core, "adsk.fusion": adsk.fusion})

class Documents:
    def __init__(self, values):
        self.values, self.count = values, len(values)
    def item(self, index):
        TRACE.append(("document", self.values[index].name))
        return self.values[index]

class UnitsManager:
    def isValidExpression(self, expression, units):
        TRACE.append(("valid", expression, units))
        if expression == "FlexLength * 2":
            return units == "cm"
        parts = expression.strip().split()
        if len(parts) != 2:
            return False
        try:
            float(parts[0])
        except ValueError:
            return False
        return (units == "cm" and parts[1] in ("cm", "mm", "m", "in")) or (units == "rad" and parts[1] in ("rad", "deg"))
    def evaluateExpression(self, expression, units):
        TRACE.append(("evaluate", expression, units))
        if expression == "FlexLength * 2":
            return 2.5
        value, unit = expression.strip().split()
        value = float(value)
        if unit == "mm":
            return value * 0.1
        if unit == "m":
            return value * 100.0
        if unit == "in":
            return value * 2.54
        if unit == "deg":
            return value * math.pi / 180.0
        return value

design = types.SimpleNamespace(unitsManager=UnitsManager())
class Design:
    @staticmethod
    def cast(value):
        TRACE.append(("designCast",))
        return design if value is design else None
adsk.fusion.Design = Design

class Document:
    def __init__(self, name, creation_id, products):
        self.name, self.creationId, self.products = name, creation_id, products
        self.isValid = True
        self.allDocumentReferences = types.SimpleNamespace(count=0)

target = Document(
    "FPC flatten offline fixture",
    "fpc-flatten-offline",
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
        exec(compile(${JSON.stringify(code)}, "<fpc-flatten-payload>", "exec"), {})
    outcome = {"result": json.loads(captured.getvalue())}
except Exception as error:
    outcome = {"errorType": type(error).__name__, "error": str(error)}
outcome["activeIsPeer"] = app.activeDocument is peer
outcome["trace"] = TRACE
print(json.dumps(outcome))
`;

const runPython = (code: string): Record<string, unknown> => {
  const result = spawnSync(
    process.env["PYTHON"] ?? "python3",
    ["-I", "-S", "-B", "-c", pythonHarness(code)],
    { encoding: "utf8", timeout: 15_000, maxBuffer: 1024 * 1024 }
  );
  assert.equal(result.error, undefined, result.error?.message);
  assert.equal(result.status, 0, result.stdout + result.stderr);
  return JSON.parse(result.stdout) as Record<string, unknown>;
};

const checkAdmission = async (code: string): Promise<void> => {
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

const assertOracleResult = (
  actual: unknown,
  expected: (typeof oracle.cases)[string],
  name: string
): void => {
  assert.ok(actual !== null && typeof actual === "object");
  const result = actual as Record<string, unknown>;
  assert.equal(result["status"], "pass", name);
  assert.equal(result["success"], true, name);
  assert.equal(result["operation"], "fpc.flatten", name);
  assert.equal(result["flatNeutralLength"], expected.flatNeutralLength, name);
  assert.equal(result["foldedNeutralLength"], expected.flatNeutralLength, name);
  assert.equal(
    result["straightenedBendLengths"],
    expected.straightenedBendLengths,
    name
  );
  assert.equal(result["neutralLengthPreserved"], true, name);
  assert.equal(result["scaled"], false, name);
  assert.deepEqual(result["flatCenterline"], expected.flatCenterline, name);
  assert.deepEqual(result["units"], { length: "cm", angle: "rad" }, name);
  assert.equal(result["associativity"], "snapshot", name);
  assert.equal(
    result["documentIdentity"] instanceof Object &&
      "name" in result["documentIdentity"] &&
      result["documentIdentity"]["name"] === document.name,
    true,
    name
  );
  assert.deepEqual(
    result["frame"],
    {
      space: "component",
      component: { kind: "component", name: "root" },
    },
    name
  );
  assert.deepEqual(result["warnings"], [], name);
  assert.deepEqual(result["affected"], [], name);
  assert.deepEqual(result["provenance"], {
    requirement: "GM26",
    source: "docs/FPC_PCB.md",
  });
};

const expectedClosure = (hasLine: boolean, hasBend: boolean): string[] =>
  [
    "_cad_document_cast",
    "_cad_document_design",
    "_cad_document_fusion",
    "_cad_document_pin_fields",
    "_cad_document_target_identity",
    "_fpc_flatten_contract",
    ...(hasLine || hasBend ? ["_fpc_flatten_literal_measure"] : []),
    ...(hasLine || hasBend ? ["_sheet_recipe_math"] : []),
  ].sort();

test("fpc.flatten matches the pinned historical oracle for declared chain shapes", async () => {
  assert.equal(
    oracle.source.checkoutCommit,
    "d4d5b6d127a89b9b05b325f235b4a56e478176ab"
  );

  for (const [name, expected] of Object.entries(oracle.cases)) {
    const prepared = prepare(expected.input);
    assert.equal(prepared.request.activateDocument, false, name);
    assert.equal(prepared.request.resultMode, "none", name);
    assert.equal(
      prepared.request.document?.creationId,
      document.creationId,
      name
    );
    assert.equal(
      prepared.sourceHash,
      sha256(prepared.request.code),
      `${name} caller UTF-8 payload hash`
    );
    await checkAdmission(prepared.request.code);

    const caller = runPython(prepared.request.code);
    assertOracleResult(caller["result"], expected, `${name} caller`);
    assert.equal(caller["activeIsPeer"], true, `${name} caller identity`);
    const trace = caller["trace"] as readonly (readonly unknown[])[];
    assert.ok(
      trace.findIndex(([kind]) => kind === "document") <
        trace.findIndex(([kind]) => kind === "designCast"),
      `${name}: exact document selection precedes design/unit access`
    );

    const native = preparePinnedPython(
      prepared.request.code,
      prepared.request.document,
      prepared.request.resultMode,
      prepared.request.activateDocument,
      prepared.request.documentBinding,
      [],
      prepared.typeCheckPrelude
    );
    await checkAdmission(native.admissionCode);
    assert.equal(
      native.sourceHash,
      prepared.sourceHash,
      `${name} payload hash`
    );
    assert.equal(
      sha256(native.code),
      native.wireHash,
      `${name} Native UTF-8 payload hash`
    );
    const nativeRpcPayload = await nativeRpcFor(
      native.code,
      `fpc-flatten-${name}`
    );
    const nativeRpc = JSON.parse(nativeRpcPayload) as {
      readonly params: {
        readonly name: string;
        readonly arguments: {
          readonly code: string;
          readonly persistent: boolean;
        };
      };
    };
    assert.equal(nativeRpc.params.name, "execute_python", `${name} RPC tool`);
    assert.equal(
      nativeRpc.params.arguments.code,
      native.code,
      `${name} RPC code`
    );
    assert.equal(
      nativeRpc.params.arguments.persistent,
      false,
      `${name} RPC persistence`
    );
    assert.match(
      sha256(nativeRpcPayload),
      /^[a-f0-9]{64}$/,
      `${name} RPC hash`
    );
    const nativeResult = runPython(native.code);
    assertOracleResult(nativeResult["result"], expected, `${name} Native`);
    assert.equal(nativeResult["activeIsPeer"], true, `${name} Native identity`);
  }
});

test("fpc.flatten is registered with the complete public CAD method registry", () => {
  const input = oracle.cases["mixed"]!.input;
  const direct = prepare(input);
  const registeredRuntime = createCadRuntime({
    sourceRoot,
    methods: loadCadMethodModules(resolve(__dirname, "../src/cad/methods")),
  });
  const registered = registeredRuntime.prepare({
    operation: "fpc.flatten",
    data: input,
    document,
    requestId: "fpc-flatten-packaged-public",
  });
  assert.equal(registered.operation, "fpc.flatten");
  assert.deepEqual(registered.request.document, document);
  assert.equal(registered.request.activateDocument, false);
  assert.equal(registered.request.resultMode, "none");
  assert.equal(registered.request.code, direct.request.code);
  assert.equal(registered.sourceHash, direct.sourceHash);
});

test("fpc.flatten retains exact file and version document identity guards", () => {
  const input = oracle.cases["line_only"]!.input;
  for (const pin of [
    {
      name: document.name,
      creationId: document.creationId,
      fileId: "flatten-file-id",
    },
    {
      name: document.name,
      creationId: document.creationId,
      fileId: "flatten-file-id",
      version: 12,
    },
  ] as const) {
    const prepared = prepare(input, pin);
    assert.equal(prepared.request.activateDocument, false);
    if ("version" in pin) {
      assert.match(prepared.request.code, /_cad_document_pin_validate_version/);
      assert.match(prepared.request.code, /_cad_document_pin_verify_version/);
      assert.match(prepared.request.code, /document.version mismatch/);
      assert.match(prepared.request.code, /doc-file-id mismatch/);
    } else {
      assert.match(prepared.request.code, /_cad_document_pin_validate_file_id/);
      assert.match(prepared.request.code, /_cad_document_pin_verify_file_id/);
      assert.match(prepared.request.code, /doc-file-id mismatch/);
      assert.doesNotMatch(prepared.request.code, /versionNumber/);
      assert.doesNotMatch(prepared.request.code, /document.version mismatch/);
    }

    const native = preparePinnedPython(
      prepared.request.code,
      prepared.request.document,
      prepared.request.resultMode,
      prepared.request.activateDocument,
      prepared.request.documentBinding,
      [],
      prepared.typeCheckPrelude
    );
    assert.match(native.code, /doc-file-id mismatch/);
    assert.equal(native.sourceHash, prepared.sourceHash);
    assert.equal(sha256(native.code), native.wireHash);
  }
});

test("fpc.flatten emits the exact input-specific geometry closure", () => {
  const methods = loadCadMethodModules(
    resolve(__dirname, "../src/cad/methods")
  );
  assert.equal(
    methods.filter(({ operation }) => operation === "fpc.flatten").length,
    1
  );

  const cases = [
    ["line_only", true, false],
    ["bend_only", false, true],
    ["mixed", true, true],
    ["zero_bend", false, true],
  ] as const;
  for (const [name, hasLine, hasBend] of cases) {
    const { input } = oracle.cases[name]!;
    const prepared = prepare(input);
    const { roots, conditions } = cadMethod;
    const selectedRoots =
      typeof roots === "function" ? roots({ data: input, document }) : roots;
    const selectedConditions =
      typeof conditions === "function"
        ? conditions({ data: input, document })
        : conditions;
    const closure = planPayloadDependencies(
      cadMethod.definitions,
      selectedRoots,
      selectedConditions
    );
    assert.deepEqual(
      [...closure].sort(),
      expectedClosure(hasLine, hasBend),
      name
    );
    assert.match(prepared.request.code, /_cad_document_target_identity/);
    assert.match(prepared.request.code, /_cad_document_design\(doc\)/);
    assert.match(prepared.request.code, /neutral_length =/);
    assert.match(
      prepared.request.code,
      /flat_centerline = \[\[0\.0, 0\.0, 0\.0\]\]/
    );
    assert.doesNotMatch(
      prepared.request.code,
      /_fpc_fold|_fpc_connector|_polygon/
    );
    const execution = prepared.request.code.slice(
      prepared.request.code.indexOf("manager = design.unitsManager")
    );
    assert.doesNotMatch(execution, /segments|for .* in/);
    if (hasLine) {
      assert.match(prepared.request.code, /line_length_\d+ =/);
      assert.match(prepared.request.code, /line length must be positive/);
    } else {
      assert.doesNotMatch(prepared.request.code, /line_length_\d+|line length/);
    }
    if (hasBend) {
      assert.match(prepared.request.code, /bend_radius_\d+ =/);
      assert.match(prepared.request.code, /bend_angle_\d+ =/);
      assert.match(prepared.request.code, /bend radius must be positive/);
    } else {
      assert.doesNotMatch(
        prepared.request.code,
        /bend_radius_\d+|bend_angle_\d+|bend radius/
      );
    }
    if (hasLine || hasBend)
      assert.match(prepared.request.code, /def _fpc_flatten_literal_measure\(/);
    else
      assert.doesNotMatch(
        prepared.request.code,
        /def _fpc_flatten_literal_measure\(/
      );
    if (!hasBend) {
      assert.doesNotMatch(prepared.request.code, /def _sheet_recipe_angle\(/);
    }
    assert.doesNotMatch(
      prepared.request.code,
      /def _sheet_recipe_(?:expression|bend_|flat_|formed_walk|rotate)|_SHEET_RECIPE_AXES/
    );
    assert.doesNotMatch(prepared.request.code, /_sheet_recipe_length/);
  }

  const lineInput = oracle.cases["line_only"]!.input;
  assert.ok(isRecord(lineInput));
  const optionalFields = {
    ...lineInput,
    outline: [
      ["0 mm", "0 mm"],
      ["1 mm", "0 mm"],
      ["0 mm", "1 mm"],
    ],
    stackup: { ignored: true },
    frame: "ignored label",
  };
  assert.equal(
    prepare(optionalFields).request.code,
    prepare(lineInput).request.code,
    "declared optional fields do not add flatten code"
  );
  const paddedExpression = {
    schemaVersion: 1,
    chain: [{ type: "line", length: " 10 mm " }],
  };
  const paddedExecution = runPython(prepare(paddedExpression).request.code);
  assert.equal(
    (paddedExecution["result"] as Record<string, unknown>)["flatNeutralLength"],
    1
  );
  assert.deepEqual(
    (paddedExecution["trace"] as readonly (readonly unknown[])[])
      .filter(([kind]) => kind === "valid" || kind === "evaluate")
      .map(([, expression]) => expression),
    ["10 mm", "10 mm"],
    "literal expressions preserve the historical whitespace normalization"
  );
  const noSchemaVersion = { ...lineInput };
  delete noSchemaVersion["schemaVersion"];
  assert.equal(
    prepare(noSchemaVersion).request.code,
    prepare(lineInput).request.code,
    "the historical default schema version is one"
  );
});

test("fpc.flatten dependency mutations expose missing work and overbuilt branches", () => {
  const bendInput = oracle.cases["bend_only"]!.input;
  const missingBendHelper = {
    ...cadMethod,
    definitions: cadMethod.definitions.filter(
      ({ symbol }) => symbol !== "_fpc_flatten_literal_measure"
    ),
  };
  const missingRuntime = createCadRuntime({
    sourceRoot,
    methods: [missingBendHelper],
  });
  assert.throws(
    () =>
      missingRuntime.prepare({
        operation: "fpc.flatten",
        data: bendInput,
        document,
        requestId: "fpc-flatten-missing-helper",
      }),
    /Missing payload definition: _fpc_flatten_literal_measure/
  );

  const missingMath = {
    ...cadMethod,
    definitions: cadMethod.definitions.map((definition) =>
      definition.symbol === "_fpc_flatten_literal_measure"
        ? {
            ...definition,
            dependencies: [],
          }
        : definition
    ),
  };
  const missingMathRuntime = createCadRuntime({
    sourceRoot,
    methods: [missingMath],
  });
  const missingMathPayload = missingMathRuntime.prepare({
    operation: "fpc.flatten",
    data: bendInput,
    document,
    requestId: "fpc-flatten-missing-math",
  });
  const missingMathResult = runPython(missingMathPayload.request.code);
  assert.equal(missingMathResult["errorType"], "NameError");
  assert.match(String(missingMathResult["error"]), /_sheet_recipe_math/);

  const baseRoots = cadMethod.roots;
  assert.equal(typeof baseRoots, "function");
  if (typeof baseRoots !== "function") return;
  const lineInput = oracle.cases["line_only"]!.input;
  const overbuiltMethod = {
    ...cadMethod,
    roots: (input: Parameters<typeof baseRoots>[0]) => [
      ...baseRoots(input),
      "_sheet_recipe_length",
    ],
  };
  const overbuiltRuntime = createCadRuntime({
    sourceRoot,
    methods: [overbuiltMethod],
  });
  const overbuiltPayload = overbuiltRuntime.prepare({
    operation: "fpc.flatten",
    data: lineInput,
    document,
    requestId: "fpc-flatten-overbuilt",
  });
  const conditions = cadMethod.conditions;
  const selectedConditions =
    typeof conditions === "function"
      ? conditions({ data: lineInput, document })
      : conditions;
  const overbuiltClosure = planPayloadDependencies(
    overbuiltMethod.definitions,
    overbuiltMethod.roots({ data: lineInput, document }),
    selectedConditions
  );
  assert.notDeepEqual(
    [...overbuiltClosure].sort(),
    expectedClosure(true, false),
    "an unnecessary expression parser violates the independent closure oracle"
  );
  assert.match(overbuiltPayload.request.code, /def _sheet_recipe_expression\(/);
});

test("fpc.flatten retains the dynamic unit-expression path only for parameter expressions", async () => {
  const input: JsonValue = {
    schemaVersion: 1,
    chain: [{ type: "line", length: "FlexLength * 2" }],
  };
  const prepared = prepare(input);
  const closure = planPayloadDependencies(
    cadMethod.definitions,
    typeof cadMethod.roots === "function"
      ? cadMethod.roots({ data: input, document })
      : cadMethod.roots,
    typeof cadMethod.conditions === "function"
      ? cadMethod.conditions({ data: input, document })
      : cadMethod.conditions
  );
  assert.deepEqual(
    [...closure].sort(),
    [
      "_cad_document_cast",
      "_cad_document_design",
      "_cad_document_fusion",
      "_cad_document_pin_fields",
      "_cad_document_target_identity",
      "_fpc_flatten_contract",
      "_sheet_recipe_cast",
      "_sheet_recipe_expression",
      "_sheet_recipe_length",
      "_sheet_recipe_math",
      "_sheet_recipe_re",
      "_SHEET_RECIPE_UNITLESS",
    ].sort()
  );
  assert.match(prepared.request.code, /def _sheet_recipe_expression\(/);
  assert.doesNotMatch(
    prepared.request.code,
    /def _fpc_flatten_literal_measure\(/
  );
  await checkAdmission(prepared.request.code);

  const caller = runPython(prepared.request.code);
  const result = caller["result"] as Record<string, unknown>;
  assert.equal(result["flatNeutralLength"], 2.5);
  assert.deepEqual(result["flatCenterline"], [
    [0, 0, 0],
    [2.5, 0, 0],
  ]);
  assert.equal(caller["activeIsPeer"], true);

  const native = preparePinnedPython(
    prepared.request.code,
    prepared.request.document,
    prepared.request.resultMode,
    prepared.request.activateDocument,
    prepared.request.documentBinding,
    [],
    prepared.typeCheckPrelude
  );
  await checkAdmission(native.admissionCode);
  const nativeResult = runPython(native.code);
  assert.equal(
    (nativeResult["result"] as Record<string, unknown>)["flatNeutralLength"],
    2.5
  );
});

test("fpc.flatten keeps type-only declarations out of detached Caller and Native payloads", async () => {
  const detachedRuntime = createCadRuntime({
    sourceRoot,
    methods: [cadMethod],
    detachTypeCheckSources: true,
  });
  const declarations =
    /class _CadPinDocument|class _SheetRecipeUnitsManager|_CAD_PROTOCOL/;
  for (const name of ["line_only", "mixed"] as const) {
    const expected = oracle.cases[name]!;
    const prepared = detachedRuntime.prepare({
      operation: "fpc.flatten",
      data: expected.input,
      document,
      requestId: `fpc-flatten-detached-${name}`,
    });
    const caller = prepared.request.code;
    assert.doesNotMatch(caller, declarations, `${name} Caller`);
    const typeCheckPrelude = prepared.typeCheckPrelude;
    assert.ok(typeCheckPrelude, `${name} host type-check prelude`);
    assert.match(typeCheckPrelude, /class _CadPinDocument/);
    assert.match(typeCheckPrelude, /class _SheetRecipeUnitsManager/);
    await checkAdmission(`${typeCheckPrelude}\n${caller}`);

    const native = preparePinnedPython(
      caller,
      prepared.request.document,
      prepared.request.resultMode,
      prepared.request.activateDocument,
      prepared.request.documentBinding,
      [],
      typeCheckPrelude
    );
    assert.doesNotMatch(native.code, declarations, `${name} Native`);
    await checkAdmission(native.admissionCode);
    assertOracleResult(
      runPython(native.code)["result"],
      expected,
      `${name} detached Native`
    );
  }
});

test("fpc.flatten keeps the legacy validation boundary and rejects unsupported input before payload", () => {
  const invalidCases: readonly [JsonValue, RegExp][] = [
    [{}, /Missing inputs: \['chain'\]; unsupported inputs: \[\]/],
    [{ schemaVersion: true, chain: [] }, /requires schemaVersion 1/],
    [{ schemaVersion: 2, chain: [] }, /requires schemaVersion 1/],
    [{ chain: [] }, /chain must be a nonempty array of line\/bend objects/],
    [{ chain: [null] }, /chain items require a type/],
    [{ chain: [{ type: "arc" }] }, /chain item type must be line or bend/],
    [{ chain: [{ type: "line" }] }, /'length'/],
    [{ chain: [{ type: "bend", radius: "2 mm" }] }, /'angle'/],
    [
      { chain: [{ type: "bend", radius: "2 mm", angle: "90 deg", axis: "q" }] },
      /bend axis must be x, y or z/,
    ],
    [
      { chain: [{ type: "line", length: "1 mm" }], confirm: true },
      /unsupported inputs: \['confirm'\]/,
    ],
  ];
  for (const [data, error] of invalidCases) {
    assert.throws(() => prepare(data), error, JSON.stringify(data));
  }
});

test("fpc.flatten allows zero-angle bends and retains runtime positive-length checks", () => {
  const invalid = prepare({
    schemaVersion: 1,
    chain: [{ type: "bend", radius: "0 mm", angle: "90 deg" }],
  });
  const outcome = runPython(invalid.request.code);
  assert.equal(outcome["errorType"], "ValueError");
  assert.equal(outcome["error"], "bend radius must be positive");
  assert.equal(outcome["activeIsPeer"], true);
  assert.equal(
    (
      runPython(prepare(oracle.cases["zero_bend"]!.input).request.code)[
        "result"
      ] as Record<string, unknown>
    )["flatNeutralLength"],
    0
  );
});
