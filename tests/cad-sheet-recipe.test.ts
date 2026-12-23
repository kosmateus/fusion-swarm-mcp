import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import test from "node:test";
import { createCadRuntime, planPayloadDependencies } from "../src/cad";
import type { CadMethodModule } from "../src/cad/types";
import type { DocumentPin, JsonValue } from "../src/contracts";
import {
  sheetRecipeDefinitions,
  sheetRecipeSources,
  sheetRecipeTypingSources,
} from "../src/cad/methods/shared/sheet-recipe";
import { createPythonAdmission } from "../src/python";
import { preparePinnedPython } from "../src/runtime/python";

const sourceRoot = resolve(__dirname, "../..");
const oracle = JSON.parse(
  readFileSync(
    resolve(sourceRoot, "tests/fixtures/sheet-recipe/oracle.json"),
    "utf8"
  )
) as {
  readonly cases: Readonly<
    Record<
      string,
      {
        readonly input: JsonValue;
        readonly bendTable: readonly Record<string, unknown>[];
        readonly totalDevelopedLength: number;
        readonly geometry?: Readonly<Record<string, unknown>>;
      }
    >
  >;
};
const document: DocumentPin = {
  name: "Sheet recipe offline fixture",
  creationId: "sheet-recipe-offline",
};

const pythonHarness = String.raw`
import json, sys, types

request = json.load(sys.stdin)
adsk = types.ModuleType("adsk")
adsk.__path__ = []
core = types.ModuleType("adsk.core")

class Documents:
    def __init__(self, values):
        self.values, self.count = values, len(values)
    def item(self, index):
        return self.values[index]

class Document:
    def __init__(self, name, creation_id):
        self.name, self.creationId, self.isValid = name, creation_id, True

target = Document("Sheet recipe offline fixture", "sheet-recipe-offline")
app = types.SimpleNamespace(documents=Documents([target]))
class Application:
    @staticmethod
    def get():
        return app

core.Application = Application
adsk.core = core
sys.modules.update({"adsk": adsk, "adsk.core": core})
exec(compile(request["code"], "<sheet-recipe-payload>", "exec"), {"__name__": "__main__"})
`;

const runPython = (code: string): Record<string, unknown> => {
  const result = spawnSync(
    process.env["PYTHON"] ?? "python3",
    ["-I", "-S", "-B", "-c", pythonHarness],
    { input: JSON.stringify({ code }), encoding: "utf8", timeout: 15_000 }
  );
  assert.equal(result.error, undefined, result.error?.message);
  assert.equal(result.status, 0, result.stdout + result.stderr);
  return JSON.parse(result.stdout) as Record<string, unknown>;
};

const makeMethod = (
  roots: readonly string[],
  data: JsonValue,
  calculator: string | null
): CadMethodModule => ({
  operation: "test.sheet-recipe",
  resultMode: "none",
  activateDocument: false,
  documentBinding: "__swarm_document__",
  roots,
  conditions: {},
  definitions: sheetRecipeDefinitions,
  sources: sheetRecipeSources,
  typingSources: sheetRecipeTypingSources,
  buildWrapper: () => {
    const lines = [
      "import json",
      `data = _sheet_recipe_cast("dict[str, object]", json.loads(${JSON.stringify(JSON.stringify(data))}))`,
      "class TestUnitsManager:",
      "    def isValidExpression(self, expression: str, units: str) -> bool:",
      "        parts = expression.strip().split()",
      "        if len(parts) not in (1, 2):",
      "            return False",
      "        try:",
      "            float(parts[0])",
      "        except ValueError:",
      "            return False",
      "        if len(parts) == 1:",
      "            return True",
      "        return (units == 'cm' and parts[1] in ('cm', 'mm')) or (units == 'rad' and parts[1] in ('rad', 'deg'))",
      "    def evaluateExpression(self, expression: str, units: str) -> float:",
      "        parts = expression.strip().split()",
      "        value = float(parts[0])",
      "        unit = parts[1] if len(parts) == 2 else None",
      "        if unit == 'mm':",
      "            return value * 0.1",
      "        if unit == 'deg':",
      "            return value * _sheet_recipe_math.pi / 180.0",
      "        return value",
      "manager = TestUnitsManager()",
      "def length(expression: object) -> float:",
      "    return _sheet_recipe_length(manager, expression)",
      "def angle(expression: object) -> float:",
      "    return _sheet_recipe_angle(manager, expression)",
      "thickness = length(data['thickness'])",
      "segments = _sheet_recipe_parse_segments(data['segments'], length, angle)",
    ];
    if (calculator === null) {
      lines.push(
        "neutral_radii = _sheet_recipe_neutral_radii(length, thickness, segments)",
        "developed = _sheet_recipe_developed_lengths(length, thickness, segments)",
        "formed_points, formed_mapping = _sheet_recipe_formed_walk(segments, neutral_radii)",
        "flat_points, flat_mapping = _sheet_recipe_flat_walk(segments, developed)",
        "print(json.dumps({'formedCenterline': formed_points, 'formedMapping': formed_mapping, 'flatCenterline': flat_points, 'flatMapping': flat_mapping}, allow_nan=False))"
      );
    } else {
      lines.push(
        "def calculate_allowance(segment: dict[str, object]) -> tuple[float, float]:",
        calculator === "_sheet_recipe_bend_k"
          ? "    return _sheet_recipe_bend_k(thickness, segment)"
          : calculator === "_sheet_recipe_bend_explicit_allowance"
            ? "    return _sheet_recipe_bend_explicit_allowance(length, segment)"
            : "    return _sheet_recipe_bend_allowance(length, thickness, segment)",
        "rows, total = _sheet_recipe_bend_table(segments, calculate_allowance)",
        "print(json.dumps({'bendTable': rows, 'totalDevelopedLength': total}, allow_nan=False))"
      );
    }
    return [...lines, ""].join("\n");
  },
});

const recipeRoots = (calculator: string): readonly string[] => [
  "_sheet_recipe_length",
  "_sheet_recipe_angle",
  "_sheet_recipe_parse_segments",
  "_sheet_recipe_bend_table",
  calculator,
];

const prepare = (method: CadMethodModule) =>
  createCadRuntime({ sourceRoot, methods: [method] }).prepare({
    operation: method.operation,
    data: {},
    document,
    requestId: "sheet-recipe-offline",
  });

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

const emittedRecipeFunctions = (source: string): string[] =>
  [...source.matchAll(/^def (_sheet_recipe_[A-Za-z_0-9]+)\(/gm)]
    .map((match) => match[1] ?? "")
    .sort();

test("sheet recipe dependency plans split recipe and geometry closures", () => {
  const kBend = planPayloadDependencies(
    sheetRecipeDefinitions,
    ["_sheet_recipe_bend_k"],
    {}
  );
  assert.deepEqual(kBend, ["_sheet_recipe_cast", "_sheet_recipe_bend_k"]);
  assert.ok(!kBend.includes("_sheet_recipe_bend_explicit_allowance"));

  const explicitAllowance = planPayloadDependencies(
    sheetRecipeDefinitions,
    ["_sheet_recipe_bend_explicit_allowance"],
    {}
  );
  assert.deepEqual(explicitAllowance, [
    "_sheet_recipe_cast",
    "_sheet_recipe_bend_explicit_allowance",
  ]);
  assert.ok(!explicitAllowance.includes("_sheet_recipe_bend_k"));

  const flatWalk = planPayloadDependencies(
    sheetRecipeDefinitions,
    ["_sheet_recipe_flat_walk"],
    {}
  );
  assert.deepEqual(flatWalk, [
    "_sheet_recipe_cast",
    "_sheet_recipe_vadd",
    "_sheet_recipe_vscale",
    "_sheet_recipe_flat_walk",
  ]);
  assert.ok(!flatWalk.includes("_sheet_recipe_vdot"));
  assert.ok(!flatWalk.includes("_sheet_recipe_vcross"));

  const bendsTable = planPayloadDependencies(
    sheetRecipeDefinitions,
    ["_sheet_recipe_parse_segments", "_sheet_recipe_bend_table"],
    {}
  );
  assert.ok(!bendsTable.includes("_sheet_recipe_bend_k"));
  assert.ok(!bendsTable.includes("_sheet_recipe_bend_explicit_allowance"));
  assert.ok(!bendsTable.includes("_sheet_recipe_formed_walk"));
  assert.ok(!bendsTable.includes("_sheet_recipe_flat_walk"));
});

test("prepared specialized and mixed recipes match the frozen canonical oracle", async () => {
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
      "_sheet_recipe_parse_segments",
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
      "_sheet_recipe_parse_segments",
    ],
    mixed: [
      "_sheet_recipe_angle",
      "_sheet_recipe_bend_allowance",
      "_sheet_recipe_bend_explicit_allowance",
      "_sheet_recipe_bend_k",
      "_sheet_recipe_bend_segment",
      "_sheet_recipe_bend_table",
      "_sheet_recipe_degrees",
      "_sheet_recipe_expression",
      "_sheet_recipe_flat_segment",
      "_sheet_recipe_length",
      "_sheet_recipe_parse_segments",
    ],
  };
  const calculators: Readonly<Record<string, string>> = {
    k_only_negative: "_sheet_recipe_bend_k",
    allowance_only_positive: "_sheet_recipe_bend_explicit_allowance",
    mixed: "_sheet_recipe_bend_allowance",
  };

  let mixedPrepared: ReturnType<typeof prepare> | undefined;
  for (const [name, oracleCase] of Object.entries(oracle.cases)) {
    const calculator = calculators[name];
    assert.ok(calculator, `missing calculator selection for ${name}`);
    const method = makeMethod(
      recipeRoots(calculator),
      oracleCase.input,
      calculator
    );
    const prepared = prepare(method);
    const callerFunctions = emittedRecipeFunctions(prepared.request.code);
    assert.deepEqual(callerFunctions, expectedFunctions[name], name);
    assert.doesNotMatch(
      prepared.request.code,
      /_sheet_recipe_(?:formed|flat)_walk/
    );
    assert.doesNotMatch(
      prepared.request.code,
      /_sheet_recipe_v(?:sub|add|scale|dot|cross|norm|unit)\(/
    );
    assert.deepEqual(
      runPython(prepared.request.code),
      {
        bendTable: oracleCase.bendTable,
        totalDevelopedLength: oracleCase.totalDevelopedLength,
      },
      name
    );
    await checkAdmission(prepared.request.code);
    if (name === "mixed") mixedPrepared = prepared;
  }

  assert.ok(mixedPrepared);
  const native = preparePinnedPython(
    mixedPrepared.request.code,
    mixedPrepared.request.document,
    mixedPrepared.request.resultMode,
    mixedPrepared.request.activateDocument,
    mixedPrepared.request.documentBinding,
    [],
    mixedPrepared.typeCheckPrelude
  );
  await checkAdmission(native.code);
  assert.equal(native.sourceHash, mixedPrepared.sourceHash);
  assert.match(native.code, /DOCUMENT_IDENTITY_MISMATCH/);
  const mixed = oracle.cases["mixed"];
  assert.ok(mixed);
  assert.deepEqual(runPython(native.code), {
    bendTable: mixed.bendTable,
    totalDevelopedLength: mixed.totalDevelopedLength,
  });
});

test("formed and flat walks match the canonical mixed-recipe geometry", async () => {
  const mixed = oracle.cases["mixed"];
  assert.ok(mixed?.geometry);
  const roots = [
    "_sheet_recipe_length",
    "_sheet_recipe_angle",
    "_sheet_recipe_parse_segments",
    "_sheet_recipe_neutral_radii",
    "_sheet_recipe_developed_lengths",
    "_sheet_recipe_formed_walk",
    "_sheet_recipe_flat_walk",
  ];
  const prepared = prepare(makeMethod(roots, mixed.input, null));
  assert.deepEqual(emittedRecipeFunctions(prepared.request.code), [
    "_sheet_recipe_angle",
    "_sheet_recipe_bend_allowance",
    "_sheet_recipe_bend_explicit_allowance",
    "_sheet_recipe_bend_k",
    "_sheet_recipe_bend_segment",
    "_sheet_recipe_developed_lengths",
    "_sheet_recipe_expression",
    "_sheet_recipe_flat_segment",
    "_sheet_recipe_flat_walk",
    "_sheet_recipe_formed_walk",
    "_sheet_recipe_length",
    "_sheet_recipe_neutral_radii",
    "_sheet_recipe_parse_segments",
    "_sheet_recipe_rotate",
    "_sheet_recipe_vadd",
    "_sheet_recipe_vcross",
    "_sheet_recipe_vdot",
    "_sheet_recipe_vnorm",
    "_sheet_recipe_vscale",
    "_sheet_recipe_vunit",
  ]);
  assert.doesNotMatch(prepared.request.code, /_sheet_recipe_bend_table\(/);
  assert.deepEqual(runPython(prepared.request.code), mixed.geometry);
  await checkAdmission(prepared.request.code);
});

test("formed walk follows the signed analytic arc for positive and negative bends", () => {
  const roots = [
    "_sheet_recipe_length",
    "_sheet_recipe_angle",
    "_sheet_recipe_parse_segments",
    "_sheet_recipe_neutral_radii",
    "_sheet_recipe_developed_lengths",
    "_sheet_recipe_formed_walk",
    "_sheet_recipe_flat_walk",
  ];
  const startX = 3;
  const radius = 2.5;

  for (const degrees of [-135, -90, -30, 30, 90, 135]) {
    const angle = (degrees * Math.PI) / 180;
    const turn = Math.sign(angle);
    const center = [startX, 0, -turn * radius];
    const startRadial = [0, 0, turn * radius];
    const expectedEndpoint = [
      center[0]! + startRadial[2]! * Math.sin(angle),
      0,
      center[2]! + startRadial[2]! * Math.cos(angle),
    ];
    const expectedTangent = [Math.cos(angle), 0, -Math.sin(angle)];
    const expectedEndRadial = [
      expectedEndpoint[0]! - center[0]!,
      0,
      expectedEndpoint[2]! - center[2]!,
    ];
    assert.ok(
      Math.abs(
        Math.hypot(expectedEndRadial[0]!, expectedEndRadial[2]!) - radius
      ) < 1e-12
    );
    assert.ok(
      Math.abs(
        expectedEndRadial[0]! * expectedTangent[0]! +
          expectedEndRadial[2]! * expectedTangent[2]!
      ) < 1e-12
    );

    const prepared = prepare(
      makeMethod(
        roots,
        {
          thickness: "1 cm",
          segments: [
            { type: "flat", length: `${startX} cm` },
            {
              type: "bend",
              radius: "2 cm",
              angle: `${degrees} deg`,
              axis: "y",
              K: 0.5,
            },
          ],
        },
        null
      )
    );
    const result = runPython(prepared.request.code);
    assert.deepEqual(
      result["formedCenterline"],
      [[0, 0, 0], [startX, 0, 0], expectedEndpoint],
      `${degrees}° endpoint`
    );
    assert.deepEqual(
      (result["formedMapping"] as Record<string, unknown>[])[1]?.["tangent"],
      expectedTangent,
      `${degrees}° tangent`
    );
  }
});

test("recipe parsing keeps historical validation order and exact recipe errors", () => {
  const parse = (segments: JsonValue) => {
    const data = { thickness: "1 cm", segments } satisfies JsonValue;
    const calculator = "_sheet_recipe_bend_allowance";
    const prepared = prepare(
      makeMethod(recipeRoots(calculator), data, calculator)
    );
    return runPython(prepared.request.code);
  };

  assert.throws(
    () =>
      parse([
        { type: "bend", radius: "2 cm", angle: "1 rad", axis: "y" },
        { type: "flat", length: "0 cm" },
      ]),
    /flat segment 1 length must be positive/
  );
  assert.throws(
    () => parse([{ type: "bend", radius: "2 cm", angle: "1 rad", axis: "y" }]),
    /bend segment 0 requires exactly one of K \(K-factor\) or allowance; neither may be guessed/
  );
  assert.throws(
    () =>
      parse([
        {
          type: "bend",
          radius: "2 cm",
          angle: "1 rad",
          axis: "y",
          K: 0.5,
          allowance: "1 cm",
        },
      ]),
    /bend segment 0 requires exactly one of K \(K-factor\) or allowance; neither may be guessed/
  );
  assert.throws(
    () =>
      parse([
        { type: "bend", radius: "2 cm", angle: "1 rad", axis: "bad", K: 0.5 },
      ]),
    /bend segment 0 axis must be x, y or z/
  );
  assert.throws(
    () =>
      parse([
        { type: "bend", radius: "2 cm", angle: "1 rad", axis: "y", K: true },
      ]),
    /bend segment 0 K-factor must be a number within \[0,1\]/
  );
  assert.throws(
    () =>
      parse([
        {
          type: "bend",
          radius: "2 cm",
          angle: "1 rad",
          axis: "y",
          allowance: "0 cm",
        },
      ]),
    /bend segment 0 allowance must be positive/
  );
  assert.throws(
    () => parse([{ type: "flat", length: "2" }]),
    /Explicit units or a parameter reference are required: 2/
  );
  assert.throws(
    () => parse([{ type: "flat", length: "2 rad" }]),
    /Invalid or incompatible expression '2 rad' for units 'cm'/
  );
});

test("shared recipe source closure catches missing and unnecessary helpers", () => {
  const calculator = "_sheet_recipe_bend_k";
  const method = makeMethod(
    recipeRoots(calculator),
    {
      thickness: "1 cm",
      segments: [
        { type: "flat", length: "20 cm" },
        { type: "bend", radius: "2 cm", angle: "1 rad", axis: "y", K: 0.5 },
      ],
    },
    calculator
  );

  const missing: CadMethodModule = {
    ...method,
    definitions: sheetRecipeDefinitions.filter(
      ({ symbol }) => symbol !== "_sheet_recipe_bend_k"
    ),
  };
  assert.throws(
    () => prepare(missing),
    /Missing payload definition: _sheet_recipe_bend_k/
  );

  const expectedFunctions = [
    "_sheet_recipe_angle",
    "_sheet_recipe_bend_k",
    "_sheet_recipe_bend_segment",
    "_sheet_recipe_bend_table",
    "_sheet_recipe_degrees",
    "_sheet_recipe_expression",
    "_sheet_recipe_flat_segment",
    "_sheet_recipe_length",
    "_sheet_recipe_parse_segments",
  ];
  const extra: CadMethodModule = {
    ...method,
    roots: [
      ...(method.roots as readonly string[]),
      "_sheet_recipe_formed_walk",
    ],
  };
  const prepared = prepare(extra);
  assert.match(prepared.request.code, /def _sheet_recipe_formed_walk\(/);
  assert.throws(
    () =>
      assert.deepEqual(
        emittedRecipeFunctions(prepared.request.code),
        expectedFunctions
      ),
    { name: "AssertionError" }
  );
});
