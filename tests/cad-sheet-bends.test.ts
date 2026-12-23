import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import test from "node:test";
import { createCadRuntime, planPayloadDependencies } from "../src/cad";
import { cadMethod } from "../src/cad/methods/sheet-bends";
import type { CadMethodBuildInput, CadMethodModule } from "../src/cad/types";
import type { DocumentPin, JsonValue } from "../src/contracts";
import { createPythonAdmission } from "../src/python";
import { preparePinnedPython } from "../src/runtime/python";

interface OracleCase {
  readonly input: JsonValue;
  readonly result: Record<string, unknown>;
}

const sourceRoot = resolve(__dirname, "../..");
const oracle = JSON.parse(
  readFileSync(
    resolve(sourceRoot, "tests/fixtures/sheet-bends/oracle.json"),
    "utf8"
  )
) as { readonly cases: Readonly<Record<string, OracleCase>> };
const document: DocumentPin = {
  name: "Bend oracle fixture",
  creationId: "bend-oracle",
};
const runtime = createCadRuntime({ sourceRoot, methods: [cadMethod] });
const admission = createPythonAdmission({
  typingRoot: resolve(sourceRoot, "runtime/python/typing"),
});

const pythonHarness = String.raw`
import json, re, sys, types

request = json.load(sys.stdin)
parameters = request.get("parameters", {})
adsk = types.ModuleType("adsk")
adsk.__path__ = []
core = types.ModuleType("adsk.core")
fusion = types.ModuleType("adsk.fusion")

class UnitsManager:
    def __init__(self, parameters):
        self.parameters = parameters
    def isValidExpression(self, expression, units):
        if expression in self.parameters:
            return units == "cm"
        match = re.fullmatch(r"\s*([+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?)\s*([A-Za-z]+)\s*", expression)
        if match is None:
            return False
        unit = match.group(2)
        return (units == "cm" and unit in ("mm", "cm", "m")) or (units == "rad" and unit in ("deg", "rad"))
    def evaluateExpression(self, expression, units):
        if expression in self.parameters:
            return self.parameters[expression]
        match = re.fullmatch(r"\s*([+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?)\s*([A-Za-z]+)\s*", expression)
        if match is None:
            raise ValueError(expression)
        value, unit = float(match.group(1)), match.group(2)
        if unit == "mm":
            return value * 0.1
        if unit == "m":
            return value * 100.0
        if unit == "deg":
            import math
            return value * math.pi / 180.0
        return value

class Design:
    def __init__(self, parameters):
        self.unitsManager = UnitsManager(parameters)
    @staticmethod
    def cast(value):
        return value if isinstance(value, Design) else None

class Products:
    def __init__(self, design):
        self.design = design
    def itemByProductType(self, product_type):
        return self.design if product_type == "DesignProductType" else None

class Document:
    def __init__(self, name, creation_id, design):
        self.name, self.creationId, self.isValid = name, creation_id, True
        self.products = Products(design)

class Documents:
    def __init__(self, values):
        self.values, self.count = values, len(values)
    def item(self, index):
        return self.values[index]

design = Design(parameters)
target = Document("Bend oracle fixture", "bend-oracle", design)
app = types.SimpleNamespace(documents=Documents([target]), activeDocument=target)
class Application:
    @staticmethod
    def get():
        return app
core.Application = Application
fusion.Design = Design
adsk.core, adsk.fusion = core, fusion
sys.modules.update({"adsk": adsk, "adsk.core": core, "adsk.fusion": fusion})
exec(compile(request["code"], "<sheet-bends-native>", "exec"), {"__name__": "__main__"})
`;

const prepare = (data: JsonValue, requestId = "sheet-bends-offline") =>
  runtime.prepare({
    operation: "sheet.bends",
    data,
    document,
    requestId,
  });

const runPython = (
  code: string,
  parameters: Readonly<Record<string, number>> = {}
): Record<string, unknown> => {
  const result = spawnSync(
    process.env["REFERENCE_TEST_PYTHON"] ??
      process.env["FMCAD_PYTHON"] ??
      "python3",
    ["-I", "-S", "-B", "-c", pythonHarness],
    {
      input: JSON.stringify({ code, parameters }),
      encoding: "utf8",
      timeout: 15_000,
    }
  );
  assert.equal(result.error, undefined, result.error?.message);
  assert.equal(result.status, 0, result.stdout + result.stderr);
  return JSON.parse(result.stdout) as Record<string, unknown>;
};

const runPythonFailure = (
  code: string,
  message: RegExp,
  parameters: Readonly<Record<string, number>> = {}
): void => {
  const result = spawnSync(
    process.env["REFERENCE_TEST_PYTHON"] ??
      process.env["FMCAD_PYTHON"] ??
      "python3",
    ["-I", "-S", "-B", "-c", pythonHarness],
    {
      input: JSON.stringify({ code, parameters }),
      encoding: "utf8",
      timeout: 15_000,
    }
  );
  assert.equal(result.error, undefined, result.error?.message);
  assert.notEqual(result.status, 0, result.stdout);
  assert.match(result.stderr, message);
};

const recipeFunctions = (source: string): string[] =>
  [...source.matchAll(/^def (_sheet_recipe_[A-Za-z_0-9]+)\(/gm)]
    .map((match) => match[1] ?? "")
    .sort();

const selectedNative = (prepared: ReturnType<typeof prepare>) =>
  preparePinnedPython(
    prepared.request.code,
    prepared.request.document,
    prepared.request.resultMode,
    prepared.request.activateDocument,
    prepared.request.documentBinding,
    [],
    prepared.typeCheckPrelude
  );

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

test("sheet.bends selects and executes only the concrete recipe closure", async () => {
  const expectedFunctions: Readonly<Record<string, readonly string[]>> = {
    k_only_negative: [
      "_sheet_recipe_angle",
      "_sheet_recipe_bend_k",
      "_sheet_recipe_bend_segment",
      "_sheet_recipe_bend_table",
      "_sheet_recipe_degrees",
      "_sheet_recipe_expression",
      "_sheet_recipe_flat_segment",
      "_sheet_recipe_length",
    ],
    allowance_only_positive: [
      "_sheet_recipe_angle",
      "_sheet_recipe_bend_explicit_allowance",
      "_sheet_recipe_bend_segment",
      "_sheet_recipe_bend_table",
      "_sheet_recipe_degrees",
      "_sheet_recipe_expression",
      "_sheet_recipe_flat_segment",
      "_sheet_recipe_length",
    ],
    mixed: [
      "_sheet_recipe_angle",
      "_sheet_recipe_bend_explicit_allowance",
      "_sheet_recipe_bend_k",
      "_sheet_recipe_bend_segment",
      "_sheet_recipe_bend_table",
      "_sheet_recipe_degrees",
      "_sheet_recipe_expression",
      "_sheet_recipe_flat_segment",
      "_sheet_recipe_length",
    ],
    flat_only: ["_sheet_recipe_expression", "_sheet_recipe_length"],
    bend_only_k: [
      "_sheet_recipe_angle",
      "_sheet_recipe_bend_k",
      "_sheet_recipe_bend_segment",
      "_sheet_recipe_degrees",
      "_sheet_recipe_expression",
      "_sheet_recipe_length",
    ],
    bend_only_mixed: [
      "_sheet_recipe_angle",
      "_sheet_recipe_bend_explicit_allowance",
      "_sheet_recipe_bend_k",
      "_sheet_recipe_bend_segment",
      "_sheet_recipe_degrees",
      "_sheet_recipe_expression",
      "_sheet_recipe_length",
    ],
  };

  for (const [name, oracleCase] of Object.entries(oracle.cases)) {
    const prepared = prepare(oracleCase.input, `sheet-bends-${name}`);
    const caller = prepared.request.code;
    assert.deepEqual(recipeFunctions(caller), expectedFunctions[name], name);
    assert.doesNotMatch(
      caller,
      /_sheet_recipe_(?:parse_segments|bend_allowance|neutral_radii|developed_lengths|formed_walk|flat_walk|rotate|v(?:add|scale|dot|cross|norm|unit))\b/
    );
    assert.doesNotMatch(caller, /adsk\.core|adsk\.fusion\.(?:BRep|Occurrence)/);
    assert.equal(prepared.request.resultMode, "none");
    assert.equal(prepared.request.activateDocument, false);
    assert.equal(prepared.request.documentBinding, "__swarm_document__");
    assert.deepEqual(
      runPython(selectedNative(prepared).code),
      oracleCase.result
    );

    await checkAdmission(caller);
    const native = selectedNative(prepared);
    await checkAdmission(native.admissionCode);
    assert.equal(
      native.sourceHash,
      createHash("sha256").update(caller, "utf8").digest("hex")
    );
    assert.equal(
      native.wireHash,
      createHash("sha256").update(native.code, "utf8").digest("hex")
    );
    assert.match(native.code, /DOCUMENT_IDENTITY_MISMATCH/);
    assert.match(native.code, /_swarm_assert_target\(\)/);
    assert.match(native.code, /"returnValue": None/);
    assert.doesNotMatch(native.code, /_swarm_scope(?:\.get|\["_mcp_result"\])/);
  }
});

test("sheet.bends defaults to external and blocks native with a minimal payload", async () => {
  const externalInput = {
    thickness: "1 mm",
    segments: [{ type: "bend", radius: "2 mm", angle: "90 deg", K: 0.5 }],
  } satisfies JsonValue;
  const defaultRepresentation = prepare(externalInput);
  const explicitExternal = prepare({
    ...externalInput,
    representation: "external",
  });
  const defaultResult = runPython(selectedNative(defaultRepresentation).code);
  assert.deepEqual(
    recipeFunctions(explicitExternal.request.code),
    recipeFunctions(defaultRepresentation.request.code)
  );
  assert.deepEqual(
    defaultResult,
    runPython(selectedNative(explicitExternal).code)
  );
  assert.equal(defaultResult["status"], "pass");
  assert.equal(defaultResult["success"], true);
  await checkAdmission(explicitExternal.request.code);
  await checkAdmission(selectedNative(explicitExternal).admissionCode);

  const nativeInput = {
    ...externalInput,
    representation: "native",
  } satisfies JsonValue;
  const nativePrepared = prepare(nativeInput);
  const caller = nativePrepared.request.code;
  const native = selectedNative(nativePrepared);
  const nativeResult = runPython(native.code);
  assert.deepEqual(nativeResult, {
    status: "blocked",
    success: false,
    representation: "native",
    blocked: true,
    nativeFlatPattern: {
      available: false,
      reason:
        "The public native flat-pattern API is a gated availability; it is not faked as a static solid or guessed. Use representation: external for the local recipe.",
    },
  });
  assert.deepEqual(recipeFunctions(caller), []);
  assert.doesNotMatch(
    caller,
    /_cad_document_design|_sheet_recipe_|unitsManager|thickness =|segments =/
  );
  assert.doesNotMatch(
    native.code,
    /_cad_document_design|_sheet_recipe_|unitsManager|thickness =|segments =/
  );
  assert.match(native.code, /DOCUMENT_IDENTITY_MISMATCH/);
  await checkAdmission(caller);
  await checkAdmission(native.admissionCode);

  assert.throws(
    () => prepare({ ...externalInput, representation: "recipe" }),
    /representation must be external or native/
  );
});

test("sheet.bends rejects nonpositive evaluated thickness before segment parsing", () => {
  const detachedRuntime = createCadRuntime({
    sourceRoot,
    methods: [cadMethod],
    detachTypeCheckSources: true,
  });
  const cases: ReadonlyArray<{
    readonly name: string;
    readonly input: JsonValue;
    readonly parameters?: Readonly<Record<string, number>>;
  }> = [
    {
      name: "zero thickness in flat-only recipe",
      input: {
        thickness: "0 mm",
        segments: [{ type: "flat", length: "1 mm" }],
      },
    },
    {
      name: "negative thickness in K-factor bend",
      input: {
        thickness: "-10 mm",
        segments: [{ type: "bend", radius: "1 mm", angle: "90 deg", K: 0.5 }],
      },
    },
    {
      name: "negative document parameter",
      input: {
        thickness: "sheetThickness",
        segments: [{ type: "flat", length: "1 mm" }],
      },
      parameters: { sheetThickness: -0.1 },
    },
    {
      name: "thickness validation precedes segment dimensions",
      input: {
        thickness: "0 mm",
        segments: [{ type: "flat", length: "not a length" }],
      },
    },
  ];

  for (const { name, input, parameters } of cases) {
    const prepared = detachedRuntime.prepare({
      operation: "sheet.bends",
      data: input,
      document,
      requestId: `sheet-bends-negative-thickness-${name}`,
    });
    const caller = prepared.request.code;
    const native = selectedNative(prepared);
    assert.match(caller, /if thickness <= 0:/);
    assert.match(native.code, /thickness <= 0/);
    assert.doesNotMatch(caller, /\b(?:TYPE_CHECKING|Protocol)\b/);
    assert.doesNotMatch(native.code, /\b(?:TYPE_CHECKING|Protocol)\b/);
    assert.ok(native.code.includes(JSON.stringify(caller)));
    runPythonFailure(native.code, /thickness must be positive/, parameters);
  }
});

test("sheet.bends preserves the indexed positive flat-length error", () => {
  const prepared = prepare({
    thickness: "1 mm",
    segments: [{ type: "flat", length: "0 mm" }],
  });
  runPythonFailure(
    selectedNative(prepared).code,
    /flat segment 0 length must be positive/
  );
});

test("sheet.bends detaches recipe typing sources from Caller and Native", async () => {
  const detachedRuntime = createCadRuntime({
    sourceRoot,
    methods: [cadMethod],
    detachTypeCheckSources: true,
  });
  const typingOnlyDeclarations = [
    /class _SheetRecipeUnitsManager\b/,
    /from typing import Protocol as _sheet_recipe_Protocol\b/,
  ];
  const recipeCallableDeclaration =
    /from collections\.abc import Callable as _sheet_recipe_Callable\b/;
  const hostOnlyWireDeclarations = [
    /\bTYPE_CHECKING\b/,
    /\bProtocol\b/,
    /\b_SheetBendsDocument\b/,
    /\b_sheet_bends_typing\b/,
  ];

  for (const [name, oracleCase] of Object.entries(oracle.cases)) {
    const prepared = detachedRuntime.prepare({
      operation: "sheet.bends",
      data: oracleCase.input,
      document,
      requestId: `sheet-bends-detached-${name}`,
    });
    const caller = prepared.request.code;
    const native = selectedNative(prepared);
    const typeCheckPrelude = prepared.typeCheckPrelude;

    assert.match(caller, /__swarm_document__/);
    assert.match(native.code, /DOCUMENT_IDENTITY_MISMATCH/);
    assert.match(native.code, /_swarm_assert_target\(\)/);
    assert.match(native.code, /__swarm_document__/);
    assert.match(caller, /"status": "pass"/);
    assert.match(caller, /"success": True/);
    assert.doesNotMatch(
      caller,
      /result\.setdefault|result\["success"\] = result\["status"\]/
    );
    assert.ok(native.code.includes(JSON.stringify(caller)));
    for (const declaration of hostOnlyWireDeclarations) {
      assert.doesNotMatch(
        caller,
        declaration,
        `${name}: Caller excludes host-only declarations`
      );
      assert.doesNotMatch(
        native.code,
        declaration,
        `${name}: Native excludes host-only declarations`
      );
    }
    if (name === "flat_only") {
      for (const payload of [caller, native.code]) {
        assert.doesNotMatch(payload, /_sheet_recipe_flat_segment/);
        assert.doesNotMatch(payload, /segments: list\[dict\[str, object\]\]/);
        assert.doesNotMatch(payload, /"index":/);
      }
    }
    if (name === "bend_only_mixed") {
      const indexAssignment =
        'index = _sheet_recipe_cast(int, segment["index"])';
      assert.equal(caller.split(indexAssignment).length - 1, 1);
    }

    for (const declaration of typingOnlyDeclarations) {
      assert.doesNotMatch(caller, declaration, `${name}: Caller stays lean`);
      assert.doesNotMatch(
        native.code,
        declaration,
        `${name}: Native stays lean`
      );
    }

    assert.ok(typeCheckPrelude, `${name}: host type-check prelude is present`);
    for (const declaration of typingOnlyDeclarations) {
      assert.match(
        typeCheckPrelude,
        declaration,
        `${name}: host keeps declarations`
      );
    }
    if (name === "flat_only") {
      assert.doesNotMatch(typeCheckPrelude, recipeCallableDeclaration);
    } else {
      assert.match(typeCheckPrelude, recipeCallableDeclaration);
    }

    await checkAdmission(`${typeCheckPrelude}\n${caller}`);
    await checkAdmission(native.admissionCode);
  }
});

test("sheet.bends keeps required handlers and rejects overbuilt recipe roots", () => {
  const kCase = oracle.cases["k_only_negative"];
  assert.ok(kCase);
  const missingCalculator: CadMethodModule = {
    ...cadMethod,
    definitions: cadMethod.definitions.filter(
      ({ symbol }) => symbol !== "_sheet_recipe_bend_k"
    ),
  };
  assert.throws(
    () =>
      createCadRuntime({ sourceRoot, methods: [missingCalculator] }).prepare({
        operation: "sheet.bends",
        data: kCase.input,
        document,
      }),
    /definition|dependency|source/i
  );

  const originalRoots = cadMethod.roots;
  if (typeof originalRoots !== "function")
    throw new Error("sheet.bends requires input-specific roots");
  const overbuilt: CadMethodModule = {
    ...cadMethod,
    roots: (input: CadMethodBuildInput) => [
      ...originalRoots(input),
      "_sheet_recipe_formed_walk",
    ],
  };
  const overbuiltPayload = createCadRuntime({
    sourceRoot,
    methods: [overbuilt],
  }).prepare({
    operation: "sheet.bends",
    data: kCase.input,
    document,
  }).request.code;
  assert.match(overbuiltPayload, /_sheet_recipe_formed_walk/);
});

test("sheet.bends rejects unsupported or malformed input before compilation", () => {
  assert.throws(() => prepare(null), /Operation data must be an object/);
  assert.throws(
    () => prepare({ thickness: "1 mm" }),
    /Missing inputs: \['segments'\]/
  );
  assert.throws(
    () =>
      prepare({
        thickness: "1 mm",
        segments: [{ type: "flat", length: "1 mm" }],
        unexpected: true,
      }),
    /unsupported inputs.*unexpected/
  );
  assert.throws(
    () =>
      prepare({
        schemaVersion: 2,
        thickness: "1 mm",
        segments: [{ type: "flat", length: "1 mm" }],
      }),
    /requires schemaVersion 1/
  );
  assert.throws(
    () => prepare({ thickness: "1 mm", segments: [] }),
    /segments must be a nonempty array/
  );
  assert.throws(
    () =>
      prepare({
        thickness: "1 mm",
        segments: [{ type: "bend", radius: "1 mm", angle: "90 deg" }],
        reliefs: "not-an-array",
      }),
    /reliefs must be an array/
  );
});

test("recipe root plans distinguish flat-only, bend-only and mixed segments", () => {
  const flat = oracle.cases["flat_only"];
  const bend = oracle.cases["bend_only_k"];
  const mixed = oracle.cases["mixed"];
  assert.ok(flat && bend && mixed);
  const roots = (data: JsonValue) => {
    const methodRoots = cadMethod.roots;
    assert.equal(typeof methodRoots, "function");
    return (
      methodRoots as (input: {
        readonly data: JsonValue;
        readonly document: DocumentPin;
      }) => readonly string[]
    )({ data, document });
  };
  const flatRoots = planPayloadDependencies(
    cadMethod.definitions,
    roots(flat.input),
    {}
  );
  assert.ok(!flatRoots.includes("_sheet_recipe_flat_segment"));
  assert.ok(!flatRoots.includes("_sheet_recipe_bend_segment"));
  assert.ok(!flatRoots.includes("_sheet_recipe_angle"));
  assert.ok(!flatRoots.includes("_sheet_recipe_bend_table"));

  const bendRoots = planPayloadDependencies(
    cadMethod.definitions,
    roots(bend.input),
    {}
  );
  assert.ok(bendRoots.includes("_sheet_recipe_bend_k"));
  assert.ok(!bendRoots.includes("_sheet_recipe_flat_segment"));
  assert.ok(!bendRoots.includes("_sheet_recipe_bend_table"));

  const mixedRoots = planPayloadDependencies(
    cadMethod.definitions,
    roots(mixed.input),
    {}
  );
  assert.ok(mixedRoots.includes("_sheet_recipe_bend_table"));
  assert.ok(
    !mixedRoots.includes("_sheet_recipe_bend_allowance"),
    "per-input K/allowance selection must not ship the generic dispatcher"
  );
});

test("sheet.bends rejects missing or duplicate allowance without a fallback", () => {
  for (const segment of [
    { type: "bend", radius: "1 mm", angle: "90 deg" },
    {
      type: "bend",
      radius: "1 mm",
      angle: "90 deg",
      K: 0.5,
      allowance: "1 mm",
    },
  ]) {
    const prepared = prepare({
      thickness: "1 mm",
      segments: [segment],
    });
    runPythonFailure(
      selectedNative(prepared).code,
      /bend segment 0 requires exactly one of K \(K-factor\) or allowance; neither may be guessed/
    );
  }
});
