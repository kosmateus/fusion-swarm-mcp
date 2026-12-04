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
import { cadMethod } from "../src/cad/methods/sheet-flat";
import type { DocumentPin, JsonValue } from "../src/contracts";
import { createPythonAdmission } from "../src/python";
import { preparePinnedPython } from "../src/runtime/python";

const sourceRoot = resolve(__dirname, "../..");
const oracle = JSON.parse(
  readFileSync(
    resolve(sourceRoot, "tests/fixtures/sheet-flat/oracle.json"),
    "utf8"
  )
) as {
  readonly cases: Readonly<Record<string, unknown>>;
};
const document: DocumentPin = {
  name: "Sheet flat offline fixture",
  creationId: "sheet-flat-offline",
};
const runtime = createCadRuntime({ sourceRoot, methods: [cadMethod] });

const prepare = (data: JsonValue) =>
  runtime.prepare({
    operation: "sheet.flat",
    data,
    document,
    requestId: "sheet-flat-offline",
  });

const pythonHarness = (code: string) => String.raw`
import contextlib, io, json, math, sys, types

adsk = types.ModuleType("adsk")
adsk.__path__ = []
adsk.core = types.ModuleType("adsk.core")
adsk.fusion = types.ModuleType("adsk.fusion")
sys.modules.update({"adsk": adsk, "adsk.core": adsk.core, "adsk.fusion": adsk.fusion})

class Documents:
    def __init__(self, values):
        self.values, self.count = values, len(values)
    def item(self, index):
        return self.values[index]

class UnitsManager:
    def isValidExpression(self, expression, units):
        parts = expression.strip().split()
        if len(parts) not in (1, 2):
            return False
        try:
            float(parts[0])
        except ValueError:
            return False
        if len(parts) == 1:
            return True
        return (units == "cm" and parts[1] in ("cm", "mm", "m")) or (units == "rad" and parts[1] in ("rad", "deg"))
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

class Document:
    def __init__(self, name, creation_id, products):
        self.name, self.creationId, self.products = name, creation_id, products
        self.isValid = True
        self.allDocumentReferences = types.SimpleNamespace(count=0)

target = Document(
    "Sheet flat offline fixture",
    "sheet-flat-offline",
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
        exec(compile(${JSON.stringify(code)}, "<sheet-flat-payload>", "exec"), {})
    outcome = {"result": json.loads(captured.getvalue())}
except Exception as error:
    outcome = {"errorType": type(error).__name__, "error": str(error)}
outcome["activeIsPeer"] = app.activeDocument is peer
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
      /^def (_(?:cad_document|sheet_(?:flat|recipe))_[A-Za-z_0-9]+)\(/gm
    ),
  ]
    .map((match) => match[1] ?? "")
    .sort();

const pythonFunction = (source: string, name: string): string => {
  const lines = source.split("\n");
  const start = lines.findIndex((line) =>
    line.trimStart().startsWith(`def ${name}(`)
  );
  if (start < 0) return "";
  const functionLine = lines[start];
  if (functionLine === undefined) return "";
  const indent = functionLine.length - functionLine.trimStart().length;
  const next = lines.findIndex(
    (line, index) =>
      index > start &&
      line.length - line.trimStart().length === indent &&
      line.trimStart().startsWith("def ")
  );
  return lines.slice(start, next < 0 ? undefined : next).join("\n");
};

const assertPointsClose = (
  actual: unknown,
  expected: readonly (readonly number[])[],
  message: string
): void => {
  assert.ok(Array.isArray(actual), `${message}: expected a point list`);
  assert.equal(actual.length, expected.length, `${message}: point count`);
  for (const [pointIndex, expectedPoint] of expected.entries()) {
    const point: unknown = (actual as unknown[])[pointIndex];
    assert.ok(Array.isArray(point), `${message}: point ${pointIndex}`);
    assert.equal(point.length, expectedPoint.length, `${message}: point width`);
    for (const [axisIndex, expectedCoordinate] of expectedPoint.entries()) {
      const coordinate: unknown = (point as unknown[])[axisIndex];
      assert.equal(typeof coordinate, "number", `${message}: coordinate type`);
      if (typeof coordinate !== "number") continue;
      assert.ok(
        Math.abs(coordinate - expectedCoordinate) <= 1e-12,
        `${message}: point ${pointIndex}, axis ${axisIndex}: ${coordinate}`
      );
    }
  }
};

const flatCase = (name: string) => {
  const value = oracle.cases[name];
  assert.ok(
    value !== null &&
      typeof value === "object" &&
      !Array.isArray(value) &&
      "input" in value &&
      "flat" in value,
    `missing flat oracle case ${name}`
  );
  return value as {
    readonly input: JsonValue;
    readonly flat: Record<string, unknown>;
  };
};

// The historical source oracle gets both negative-angle paths wrong.
const correctedFormedCenterlines: Readonly<
  Record<string, readonly (readonly number[])[]>
> = {
  k_negative_y: [
    [0, 0, 0],
    [2, 0, 0],
    [2.25, 0, 0.25],
    [2.25, 0, 2.25],
  ],
  mixed_k_and_allowance: [
    [0, 0, 0],
    [2, 0, 0],
    [2.25, 0, -0.25],
    [2.25, -0.06895465411977905, -0.37622064772118446],
  ],
};

const assertSheetFlatResult = (
  result: unknown,
  expectedFlat: Record<string, unknown>,
  caseName: string,
  subject: string
): void => {
  const correctedCenterline = correctedFormedCenterlines[caseName];
  if (correctedCenterline === undefined) {
    assert.deepEqual(result, expectedFlat, `${caseName} ${subject}`);
    return;
  }
  assert.ok(
    result !== null && typeof result === "object" && !Array.isArray(result)
  );
  const resultRecord = result as Record<string, unknown>;
  const actualOther = Object.fromEntries(
    Object.entries(resultRecord).filter(([key]) => key !== "formedCenterline")
  );
  const expectedOther = Object.fromEntries(
    Object.entries(expectedFlat).filter(([key]) => key !== "formedCenterline")
  );
  assert.deepEqual(actualOther, expectedOther, `${caseName} ${subject}`);
  assertPointsClose(
    resultRecord["formedCenterline"],
    correctedCenterline,
    `${caseName} ${subject} formed centerline`
  );
};

const plannedSymbols = (data: JsonValue): readonly string[] => {
  const methodInput = { data, document };
  const roots =
    typeof cadMethod.roots === "function"
      ? cadMethod.roots(methodInput)
      : cadMethod.roots;
  return planPayloadDependencies(
    cadMethod.definitions,
    roots,
    typeof cadMethod.conditions === "function"
      ? cadMethod.conditions(methodInput)
      : cadMethod.conditions
  );
};

test("sheet.flat is discovered as one public CAD method", () => {
  const methods = loadCadMethodModules(
    resolve(__dirname, "../src/cad/methods")
  );
  assert.equal(
    methods.filter((method) => method.operation === "sheet.flat").length,
    1
  );
});

test("sheet.flat selects the exact recipe closure for each input", () => {
  const flatOnly = flatCase("flat_only");
  const allowance = flatCase("allowance_positive_y");
  const kFactor = flatCase("k_negative_y");
  const native = flatCase("native_representation");

  const flatSymbols = plannedSymbols(flatOnly.input);
  assert.ok(flatSymbols.includes("_sheet_recipe_flat_segment"));
  assert.ok(flatSymbols.includes("_sheet_flat_result"));
  assert.ok(!flatSymbols.includes("_sheet_recipe_angle"));
  assert.ok(!flatSymbols.includes("_sheet_recipe_bend_segment"));
  assert.ok(!flatSymbols.includes("_sheet_recipe_bend_table"));
  assert.ok(!flatSymbols.includes("_sheet_recipe_flat_walk"));
  assert.ok(!flatSymbols.includes("_sheet_recipe_formed_walk"));
  assert.ok(!flatSymbols.includes("_sheet_recipe_vcross"));

  const allowanceSymbols = plannedSymbols(allowance.input);
  assert.ok(allowanceSymbols.includes("_sheet_recipe_bend_explicit_allowance"));
  assert.ok(!allowanceSymbols.includes("_sheet_recipe_bend_k"));
  assert.ok(!allowanceSymbols.includes("_sheet_recipe_bend_allowance"));
  assert.ok(allowanceSymbols.includes("_sheet_recipe_flat_walk"));
  assert.ok(allowanceSymbols.includes("_sheet_flat_positive_formed_walk"));
  assert.ok(!allowanceSymbols.includes("_sheet_flat_formed_walk"));
  assert.ok(!allowanceSymbols.includes("_sheet_recipe_formed_walk"));
  assert.ok(!allowanceSymbols.includes("_sheet_recipe_parse_segments"));
  assert.ok(!allowanceSymbols.includes("_sheet_recipe_developed_lengths"));
  assert.ok(!allowanceSymbols.includes("_sheet_recipe_neutral_radii"));

  const kSymbols = plannedSymbols(kFactor.input);
  assert.ok(kSymbols.includes("_sheet_recipe_bend_k"));
  assert.ok(!kSymbols.includes("_sheet_recipe_bend_explicit_allowance"));
  assert.ok(!kSymbols.includes("_sheet_recipe_bend_allowance"));

  const nativeSymbols = plannedSymbols(native.input);
  assert.deepEqual(nativeSymbols, [
    "_cad_document_pin_fields",
    "_cad_document_target_identity",
  ]);
});

test("sheet.flat specializes static bend signs and retains fallback for zero or unknown angles", () => {
  const signedCases = [
    ["allowance_positive_y", "_sheet_flat_positive_formed_walk"],
    ["k_positive_z", "_sheet_flat_positive_formed_walk"],
    ["k_negative_y", "_sheet_flat_negative_formed_walk"],
    ["mixed_k_and_allowance", "_sheet_flat_signed_formed_walk"],
  ] as const;
  for (const [name, helper] of signedCases) {
    const prepared = prepare(flatCase(name).input);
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
      assert.match(code, new RegExp(`def ${helper}\\(`), `${name} ${subject}`);
      assert.match(
        code,
        new RegExp(`${helper}\\(segments, neutral_radii, axis_vectors\\)`),
        `${name} selected ${subject} walk`
      );
      assert.doesNotMatch(code, /if angle < 0:/, `${name} ${subject} dead arm`);
    }
    if (name === "mixed_k_and_allowance") {
      assert.match(
        prepared.request.code,
        /segments\[1\]\["inwardSign"\] = 1\.0[\s\S]*segments\[2\]\["inwardSign"\] = -1\.0/
      );
      assert.match(
        pythonFunction(prepared.request.code, "_sheet_flat_signed_formed_walk"),
        /segment\["inwardSign"\]/
      );
    }
    if (name === "k_negative_y")
      assert.match(
        pythonFunction(
          prepared.request.code,
          "_sheet_flat_negative_formed_walk"
        ),
        /_sheet_recipe_vscale\(inward, -1\.0\)/
      );
    if (name === "allowance_positive_y")
      assert.doesNotMatch(
        pythonFunction(
          prepared.request.code,
          "_sheet_flat_positive_formed_walk"
        ),
        /inwardSign|inward = _sheet_recipe_vscale/
      );
  }

  const zeroInput = JSON.parse(
    JSON.stringify(flatCase("allowance_positive_y").input)
  ) as Record<string, JsonValue>;
  const zeroSegments = zeroInput["segments"];
  assert.ok(Array.isArray(zeroSegments));
  const zeroBend = zeroSegments[1];
  assert.ok(zeroBend !== null && typeof zeroBend === "object");
  (zeroBend as Record<string, JsonValue>)["angle"] = "0 deg";
  const zeroPrepared = prepare(zeroInput);
  const zeroNative = preparePinnedPython(
    zeroPrepared.request.code,
    zeroPrepared.request.document,
    zeroPrepared.request.resultMode,
    zeroPrepared.request.activateDocument,
    zeroPrepared.request.documentBinding,
    [],
    zeroPrepared.typeCheckPrelude
  );
  assert.match(zeroPrepared.request.code, /def _sheet_flat_formed_walk\(/);
  assert.match(zeroPrepared.request.code, /if angle < 0:/);
  const expectedZeroAngleError = {
    errorType: "ValueError",
    error: "bend segment 1 angle must be nonzero",
    activeIsPeer: true,
  };
  assert.deepEqual(
    runPython(zeroPrepared.request.code),
    expectedZeroAngleError
  );
  assert.deepEqual(runPython(zeroNative.code), expectedZeroAngleError);

  const unknownInput = JSON.parse(JSON.stringify(zeroInput)) as Record<
    string,
    JsonValue
  >;
  const unknownSegments = unknownInput["segments"];
  assert.ok(Array.isArray(unknownSegments));
  const unknownBend = unknownSegments[1];
  assert.ok(unknownBend !== null && typeof unknownBend === "object");
  (unknownBend as Record<string, JsonValue>)["angle"] = "bendAngle";
  const unknownPrepared = prepare(unknownInput);
  assert.match(unknownPrepared.request.code, /def _sheet_flat_formed_walk\(/);
  assert.match(unknownPrepared.request.code, /if angle < 0:/);
});

test("prepared Caller and Native payloads meet per-input minimum and behavior", async () => {
  const expectedFunctions: Readonly<Record<string, readonly string[]>> = {
    flat_only: [
      "_cad_document_design",
      "_cad_document_pin_fields",
      "_cad_document_target_identity",
      "_sheet_flat_result",
      "_sheet_recipe_expression",
      "_sheet_recipe_flat_segment",
      "_sheet_recipe_length",
    ],
    allowance_positive_y: [
      "_cad_document_design",
      "_cad_document_pin_fields",
      "_cad_document_target_identity",
      "_sheet_flat_positive_formed_walk",
      "_sheet_flat_result",
      "_sheet_recipe_angle",
      "_sheet_recipe_bend_explicit_allowance",
      "_sheet_recipe_bend_segment",
      "_sheet_recipe_bend_table",
      "_sheet_recipe_degrees",
      "_sheet_recipe_expression",
      "_sheet_recipe_flat_segment",
      "_sheet_recipe_flat_walk",
      "_sheet_recipe_length",
      "_sheet_recipe_rotate",
      "_sheet_recipe_vadd",
      "_sheet_recipe_vcross",
      "_sheet_recipe_vdot",
      "_sheet_recipe_vnorm",
      "_sheet_recipe_vscale",
      "_sheet_recipe_vunit",
    ],
    k_negative_y: [
      "_cad_document_design",
      "_cad_document_pin_fields",
      "_cad_document_target_identity",
      "_sheet_flat_negative_formed_walk",
      "_sheet_flat_result",
      "_sheet_recipe_angle",
      "_sheet_recipe_bend_k",
      "_sheet_recipe_bend_segment",
      "_sheet_recipe_bend_table",
      "_sheet_recipe_degrees",
      "_sheet_recipe_expression",
      "_sheet_recipe_flat_segment",
      "_sheet_recipe_flat_walk",
      "_sheet_recipe_length",
      "_sheet_recipe_rotate",
      "_sheet_recipe_vadd",
      "_sheet_recipe_vcross",
      "_sheet_recipe_vdot",
      "_sheet_recipe_vnorm",
      "_sheet_recipe_vscale",
      "_sheet_recipe_vunit",
    ],
    mixed_k_and_allowance: [
      "_cad_document_design",
      "_cad_document_pin_fields",
      "_cad_document_target_identity",
      "_sheet_flat_result",
      "_sheet_flat_signed_formed_walk",
      "_sheet_recipe_angle",
      "_sheet_recipe_bend_allowance",
      "_sheet_recipe_bend_explicit_allowance",
      "_sheet_recipe_bend_k",
      "_sheet_recipe_bend_segment",
      "_sheet_recipe_bend_table",
      "_sheet_recipe_degrees",
      "_sheet_recipe_expression",
      "_sheet_recipe_flat_segment",
      "_sheet_recipe_flat_walk",
      "_sheet_recipe_length",
      "_sheet_recipe_rotate",
      "_sheet_recipe_vadd",
      "_sheet_recipe_vcross",
      "_sheet_recipe_vdot",
      "_sheet_recipe_vnorm",
      "_sheet_recipe_vscale",
      "_sheet_recipe_vunit",
    ],
    k_positive_z: [
      "_cad_document_design",
      "_cad_document_pin_fields",
      "_cad_document_target_identity",
      "_sheet_flat_positive_formed_walk",
      "_sheet_flat_result",
      "_sheet_recipe_angle",
      "_sheet_recipe_bend_k",
      "_sheet_recipe_bend_segment",
      "_sheet_recipe_bend_table",
      "_sheet_recipe_degrees",
      "_sheet_recipe_expression",
      "_sheet_recipe_flat_segment",
      "_sheet_recipe_flat_walk",
      "_sheet_recipe_length",
      "_sheet_recipe_rotate",
      "_sheet_recipe_vadd",
      "_sheet_recipe_vcross",
      "_sheet_recipe_vdot",
      "_sheet_recipe_vnorm",
      "_sheet_recipe_vscale",
      "_sheet_recipe_vunit",
    ],
    native_representation: [
      "_cad_document_pin_fields",
      "_cad_document_target_identity",
    ],
  };
  const cases = [
    "flat_only",
    "allowance_positive_y",
    "k_negative_y",
    "k_positive_z",
    "mixed_k_and_allowance",
    "native_representation",
  ];
  const expectedAxisVectors: Readonly<
    Record<string, Readonly<Record<string, readonly number[]>>>
  > = {
    allowance_positive_y: { y: [0, 1, 0] },
    k_negative_y: { y: [0, 1, 0] },
    k_positive_z: { z: [0, 0, 1] },
    mixed_k_and_allowance: { y: [0, 1, 0], x: [1, 0, 0] },
  };
  for (const name of cases) {
    const oracleCase = flatCase(name);
    const prepared = prepare(oracleCase.input);
    const caller = prepared.request.code;
    assert.deepEqual(prepared.request.document, document);
    assert.equal(prepared.request.resultMode, "none");
    assert.equal(
      prepared.sourceHash,
      createHash("sha256").update(caller).digest("hex")
    );
    assert.deepEqual(sourceFunctions(caller), expectedFunctions[name], name);
    assert.doesNotMatch(caller, /ctx\.call|sheet\.bends|fmcad\.adapters/);

    if (name === "flat_only") {
      assert.doesNotMatch(
        caller,
        /_sheet_recipe_(?:angle|bend_segment|bend_table|bend_k|bend_explicit_allowance|bend_allowance|flat_walk|formed_walk|vadd|vscale|vcross|vdot|vnorm|vunit|rotate|parse_segments)/
      );
      assert.doesNotMatch(caller, /if segment_type/);
    } else if (name === "native_representation") {
      assert.doesNotMatch(
        caller,
        /_sheet_recipe_|_cad_document_design|unitsManager|import json/
      );
    } else {
      if (name === "mixed_k_and_allowance") {
        assert.match(caller, /def _sheet_recipe_bend_k\(/);
        assert.match(caller, /def _sheet_recipe_bend_explicit_allowance\(/);
        assert.match(caller, /def _sheet_recipe_bend_allowance\(/);
      } else {
        const includesK = name.startsWith("k_");
        assert.equal(caller.includes("def _sheet_recipe_bend_k("), includesK);
        assert.equal(
          caller.includes("def _sheet_recipe_bend_explicit_allowance("),
          !includesK
        );
        assert.doesNotMatch(caller, /_sheet_recipe_bend_allowance/);
      }
      assert.doesNotMatch(
        caller,
        /_sheet_recipe_(?:parse_segments|developed_lengths|neutral_radii)/
      );
      assert.doesNotMatch(caller, /_SHEET_RECIPE_AXES/);
      const formedWalkName = expectedFunctions[name]?.find(
        (symbol) =>
          symbol.startsWith("_sheet_flat_") && symbol.endsWith("_formed_walk")
      );
      assert.ok(formedWalkName, `${name} selected formed walk`);
      const formedWalk = pythonFunction(caller, formedWalkName);
      assert.notEqual(formedWalk, "", `${name} points-only formed walk`);
      assert.doesNotMatch(formedWalk, /mapping/);
      assert.doesNotMatch(formedWalk, /if angle < 0:/);
      if (name === "mixed_k_and_allowance")
        assert.match(formedWalk, /segment\["inwardSign"\]/);
      if (name === "k_negative_y")
        assert.match(formedWalk, /_sheet_recipe_vscale\(inward, -1\.0\)/);
      if (name === "allowance_positive_y")
        assert.doesNotMatch(
          formedWalk,
          /inwardSign|inward = _sheet_recipe_vscale/
        );
      const axisVectors = caller.match(
        /^axis_vectors: dict\[str, list\[float\]\] = (.*)$/m
      )?.[1];
      assert.equal(
        axisVectors,
        JSON.stringify(expectedAxisVectors[name]),
        `${name} exact axis selection`
      );
      assert.match(caller, /def calculate_allowance\(segment:/);
      assert.match(caller, /_sheet_recipe_flat_walk\(segments, developed\)/);
      assert.match(
        caller,
        new RegExp(
          `${formedWalkName}\\(segments, neutral_radii, axis_vectors\\)`
        )
      );
    }

    const native = preparePinnedPython(
      caller,
      prepared.request.document,
      prepared.request.resultMode,
      prepared.request.activateDocument,
      prepared.request.documentBinding,
      [],
      prepared.typeCheckPrelude
    );
    assert.equal(native.sourceHash, prepared.sourceHash, `${name} Native hash`);
    assert.equal(
      native.wireHash,
      createHash("sha256").update(native.code).digest("hex"),
      `${name} Native payload hash`
    );
    assert.match(native.code, /DOCUMENT_IDENTITY_MISMATCH/);
    if (name !== "flat_only" && name !== "native_representation") {
      assert.doesNotMatch(
        native.code,
        /_sheet_recipe_formed_walk|_SHEET_RECIPE_AXES/
      );
      const nativeWalkName = expectedFunctions[name]?.find(
        (symbol) =>
          symbol.startsWith("_sheet_flat_") && symbol.endsWith("_formed_walk")
      );
      assert.ok(nativeWalkName, `${name} Native selected formed walk`);
      const nativeWalkStart = native.code.indexOf(`def ${nativeWalkName}(`);
      const nativeResultStart = native.code.indexOf(
        "def _sheet_flat_result(",
        nativeWalkStart
      );
      assert.ok(nativeWalkStart >= 0, `${name} Native points-only walk`);
      assert.ok(nativeResultStart > nativeWalkStart, `${name} Native result`);
      const nativeFormedWalk = native.code.slice(
        nativeWalkStart,
        nativeResultStart
      );
      assert.doesNotMatch(nativeFormedWalk, /mapping/);
      assert.doesNotMatch(nativeFormedWalk, /if angle < 0:/);
      if (name === "mixed_k_and_allowance")
        assert.match(nativeFormedWalk, /segment\[(?:\\)?"inwardSign(?:\\)?"\]/);
      assert.ok(
        native.code.includes(
          JSON.stringify(
            `axis_vectors: dict[str, list[float]] = ${JSON.stringify(expectedAxisVectors[name])}`
          ).slice(1, -1)
        ),
        `${name} Native exact axis selection`
      );
    }
    await checkAdmission(caller);
    await checkAdmission(native.code);

    const callerResult = runPython(caller);
    assert.equal(
      callerResult["activeIsPeer"],
      true,
      `${name} Caller selection`
    );
    assertSheetFlatResult(
      callerResult["result"],
      oracleCase.flat,
      name,
      "Caller"
    );

    const nativeResult = runPython(native.code);
    assert.equal(
      nativeResult["activeIsPeer"],
      true,
      `${name} Native selection`
    );
    assertSheetFlatResult(
      nativeResult["result"],
      oracleCase.flat,
      name,
      "Native"
    );
  }
});

test("sheet.flat detaches typing-only sources from Caller and Native payloads", async () => {
  const detachedRuntime = createCadRuntime({
    sourceRoot,
    methods: [cadMethod],
    detachTypeCheckSources: true,
  });
  const cases = [
    "flat_only",
    "allowance_positive_y",
    "k_negative_y",
    "k_positive_z",
    "mixed_k_and_allowance",
    "native_representation",
  ];
  const typingOnlyDeclarations =
    /^\s*(?:from typing import Protocol|from collections\.abc import Callable|class _CadPinDocument\w*\(|class _CadProducts\(|class _SheetRecipeUnitsManager\()/m;

  for (const name of cases) {
    const oracleCase = flatCase(name);
    const prepared = detachedRuntime.prepare({
      operation: "sheet.flat",
      data: oracleCase.input,
      document,
      requestId: `sheet-flat-detached-${name}`,
    });
    const caller = prepared.request.code;
    assert.doesNotMatch(caller, typingOnlyDeclarations, `${name} Caller`);

    const typeCheckPrelude = prepared.typeCheckPrelude;
    assert.ok(typeCheckPrelude, `${name} host type-check prelude`);
    assert.match(typeCheckPrelude, /_CAD_PROTOCOL/, `${name} pin types`);
    assert.match(
      typeCheckPrelude,
      /class _CadPinDocument/,
      `${name} pin protocol`
    );
    if (name !== "native_representation") {
      assert.match(
        typeCheckPrelude,
        /class _SheetRecipeUnitsManager/,
        `${name} sheet recipe types`
      );
      assert.match(
        typeCheckPrelude,
        /_sheet_recipe_Callable/,
        `${name} typing-only Callable`
      );
    }

    const native = preparePinnedPython(
      caller,
      prepared.request.document,
      prepared.request.resultMode,
      prepared.request.activateDocument,
      prepared.request.documentBinding,
      [],
      typeCheckPrelude
    );
    assert.doesNotMatch(native.code, typingOnlyDeclarations, `${name} Native`);
    assert.match(
      native.admissionCode,
      /class _CadPinDocument/,
      `${name} Native admission context`
    );
    if (name !== "native_representation")
      assert.match(
        native.admissionCode,
        /class _SheetRecipeUnitsManager/,
        `${name} Native recipe admission context`
      );

    await checkAdmission(`${typeCheckPrelude}\n${caller}`);
    await checkAdmission(native.admissionCode);
    assertSheetFlatResult(
      runPython(caller)["result"],
      oracleCase.flat,
      name,
      "detached Caller"
    );
    assertSheetFlatResult(
      runPython(native.code)["result"],
      oracleCase.flat,
      name,
      "detached Native"
    );
  }
});

test("sheet.flat preserves canonical invalid input and nested bend errors", async () => {
  const invalidCases = oracle.cases["invalid"];
  assert.ok(Array.isArray(invalidCases));

  for (const invalid of invalidCases) {
    assert.ok(invalid !== null && typeof invalid === "object");
    const item = invalid as {
      readonly name: string;
      readonly input: JsonValue;
      readonly errorType: string;
      readonly error: string;
    };

    if (
      item.name === "unknown_representation" ||
      item.name === "wrong_schema" ||
      item.name === "unknown_field"
    ) {
      assert.throws(
        () => prepare(item.input),
        (error: unknown) =>
          error instanceof Error &&
          error.name === "Error" &&
          error.message === item.error,
        item.name
      );
      continue;
    }

    const prepared = prepare(item.input);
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
    assert.equal(native.sourceHash, prepared.sourceHash, item.name);
    await checkAdmission(caller);
    await checkAdmission(native.code);
    for (const code of [caller, native.code]) {
      const outcome = runPython(code);
      assert.equal(
        outcome["activeIsPeer"],
        true,
        `${item.name} target selection: ${JSON.stringify(outcome)}`
      );
      assert.equal(
        outcome["errorType"],
        item.errorType,
        `${item.name}: ${JSON.stringify(outcome)}`
      );
      assert.equal(
        outcome["error"],
        item.error,
        `${item.name}: ${JSON.stringify(outcome)}`
      );
    }
  }
});

test("sheet.flat keeps recipe parse order before nested bend and relief validation", async () => {
  const zeroThickness = prepare({
    schemaVersion: 1,
    thickness: "0 mm",
    segments: [{ type: "flat", length: "0 mm" }],
  });
  const zeroThicknessOutcome = runPython(zeroThickness.request.code);
  assert.equal(zeroThicknessOutcome["errorType"], "ValueError");
  assert.equal(
    zeroThicknessOutcome["error"],
    "flat segment 0 length must be positive"
  );

  const prepared = prepare({
    schemaVersion: 1,
    thickness: "1 mm",
    reliefs: null,
    segments: [
      { type: "bend", radius: "2 mm", angle: "90 deg", axis: "y" },
      { type: "flat", length: "0 mm" },
    ],
  });
  const outcome = runPython(prepared.request.code);
  assert.equal(outcome["errorType"], "ValueError");
  assert.equal(outcome["error"], "flat segment 1 length must be positive");
});
