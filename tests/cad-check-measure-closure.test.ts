import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { resolve } from "node:path";
import test from "node:test";
import { createCadRuntime } from "../src/cad/compiler";
import {
  cadMeasureCheckPlan,
  type CadMeasureCheckPlan,
} from "../src/cad/methods/shared/check-measure-plan";
import type {
  CadMethodBuildInput,
  CadMethodModule,
  CadSourceDefinition,
  CadSourceReference,
} from "../src/cad/types";
import type { DocumentPin, JsonValue } from "../src/contracts";
import { createPythonAdmission } from "../src/python";
import { preparePinnedPython } from "../src/runtime/python";
import { createWireCapture } from "../src/runtime/wire-capture";

const sourceRoot = resolve(__dirname, "../..");
const oracle = JSON.parse(
  fs.readFileSync(
    resolve(sourceRoot, "tests/fixtures/check-measure-oracle.json"),
    "utf8"
  )
) as {
  readonly pinnedCommit: string;
  readonly test: string;
  readonly check: JsonValue;
  readonly actual: Record<string, unknown>;
  readonly expectedResult: Record<string, unknown>;
};

const document: DocumentPin = {
  name: "Check/measure oracle fixture",
  creationId: "check-measure-oracle",
};

const record = (
  value: JsonValue
): value is Readonly<Record<string, JsonValue>> =>
  value !== null && typeof value === "object" && !Array.isArray(value);

const checksFrom = (data: JsonValue): JsonValue => {
  if (!record(data) || !Array.isArray(data["checks"]))
    throw new TypeError("test consumer data requires a checks array");
  return data["checks"];
};

const pythonLiteral = (value: JsonValue): string =>
  `_cad_cast("JsonObject", json.loads(${JSON.stringify(JSON.stringify(value))}))`;

const buildWrapper = (
  plan: ReturnType<typeof cadMeasureCheckPlan>,
  fixtureMeasure = false
): string => {
  if (plan.entries.length === 0) return 'print("[]")\n';
  const lines = [
    ...(plan.queryPlans.length ? [] : ["import json"]),
    'ctx: "_MeasureContext" = _measure_check_fixture_context',
    '_cad_cast("Callable[[], None]", getattr(ctx, "assert_identity"))()',
    ...plan.aliasGuards,
    ...(fixtureMeasure
      ? [
          'def _measure_check_fixture_measure(ctx: "_MeasureContext", data: "JsonObject", convert: "Callable[[float], JsonObject]") -> "JsonObject":',
          '    measure = _cad_cast("Callable[[JsonObject], JsonObject]", getattr(ctx, "measure"))',
          "    return measure(data)",
        ]
      : []),
    'results: list["JsonObject"] = []',
    ...plan.entries.map((entry) => {
      if (entry.checkSymbol === undefined)
        return `results.append(${entry.symbol}(ctx, ${pythonLiteral(entry.data)}))`;
      const measure = fixtureMeasure
        ? "_measure_check_fixture_measure"
        : entry.symbol;
      const converter = `(lambda value: _measure_check_value(value, ${entry.outputFactor}, ${JSON.stringify(entry.outputUnit)}, ${JSON.stringify(entry.dimension)}))`;
      return `results.append(${entry.checkSymbol}(ctx, ${pythonLiteral(entry.check)}, ${JSON.stringify(entry.operation)}, ${JSON.stringify(entry.dimension)}, ${measure}, ${converter}, ${JSON.stringify(entry.internalUnits)}))`;
    }),
    ...plan.aliasGuards,
    '_cad_cast("Callable[[], None]", getattr(ctx, "assert_identity"))()',
    "print(json.dumps(results, allow_nan=False))",
    "",
  ];
  return lines.join("\n");
};

const consumerMethod = (
  aliases: Readonly<Record<string, string | null>> = {},
  fixtureMeasure = false,
  mutatePlan?: (plan: CadMeasureCheckPlan) => CadMeasureCheckPlan
): CadMethodModule => {
  const planFor = ({ data }: CadMethodBuildInput) => {
    const plan = cadMeasureCheckPlan(checksFrom(data), aliases);
    return mutatePlan?.(plan) ?? plan;
  };
  return {
    operation: "test.measure.check",
    resultMode: "none",
    activateDocument: false,
    documentBinding: "__swarm_document__",
    roots: (input) => planFor(input).roots,
    conditions: {},
    definitions: [],
    sources: [],
    typingSources: (input) => planFor(input).typingSources,
    typeCheckSources: (input) => planFor(input).typeCheckSources,
    selectSourcePlan: (
      input
    ): {
      readonly definitions: readonly CadSourceDefinition[];
      readonly sources: readonly CadSourceReference[];
    } => {
      const plan = planFor(input);
      return { definitions: plan.definitions, sources: plan.sources };
    },
    buildWrapper: (input) => buildWrapper(planFor(input), fixtureMeasure),
  };
};

const runtimeFor = (
  aliases: Readonly<Record<string, string | null>> = {},
  fixtureMeasure = false,
  mutatePlan?: (plan: CadMeasureCheckPlan) => CadMeasureCheckPlan
) =>
  createCadRuntime({
    sourceRoot,
    detachTypeCheckSources: true,
    methods: [consumerMethod(aliases, fixtureMeasure, mutatePlan)],
  });

const check = (
  operation: string,
  data: JsonValue,
  bounds: Record<string, JsonValue> = { min: "0 mm" }
): JsonValue =>
  ({
    measurement: { operation, data },
    ...bounds,
  }) satisfies JsonValue;

const prepare = (
  checks: JsonValue,
  aliases: Readonly<Record<string, string | null>> = {},
  requestId = "check-measure-closure",
  mutatePlan?: (plan: CadMeasureCheckPlan) => CadMeasureCheckPlan
) =>
  runtimeFor(aliases, false, mutatePlan).prepare({
    operation: "test.measure.check",
    data: { checks },
    document,
    requestId,
  });

const fixtureTypePrelude = (prepared: ReturnType<typeof prepare>): string => {
  if (!prepared.typeCheckPrelude)
    throw new Error("measurement plan needs its type-check prelude");
  return [
    prepared.typeCheckPrelude,
    "from typing import cast as _measure_check_fixture_cast",
    "_measure_check_fixture_context: _MeasureContext = _measure_check_fixture_cast(_MeasureContext, None)",
  ].join("\n");
};

const measureFunctions = (source: string): string[] =>
  [
    ...source.matchAll(
      /^def (_measure[A-Za-z_0-9]*|_(?:volume|mass)[A-Za-z_0-9]*)\(/gm
    ),
  ]
    .map((match) => match[1] ?? "")
    .sort();

const functionBody = (source: string, name: string): string => {
  const start = source.search(new RegExp(`^def ${name}\\(`, "m"));
  assert.notEqual(start, -1, `missing ${name}`);
  const next = source
    .slice(start + 1)
    .search(/^(?:def |class |_[A-Z][A-Z_0-9]*\s*=)/m);
  return source.slice(start, next < 0 ? undefined : start + next + 1);
};

const assertLineOrder = (
  source: string,
  name: string,
  patterns: readonly RegExp[]
): void => {
  const body = functionBody(source, name);
  const indices = patterns.map((pattern) => {
    const index = body.search(pattern);
    assert.notEqual(index, -1, `${name} is missing ${pattern}`);
    return index;
  });
  assert.deepEqual(
    indices,
    [...indices].sort((a, b) => a - b),
    name
  );
};

const fixtureHarness = String.raw`
import json, sys, types

request = json.load(sys.stdin)
adsk = types.ModuleType("adsk")
adsk.__path__ = []
fusion = types.ModuleType("adsk.fusion")
fusion.CalculationAccuracy = types.SimpleNamespace(HighCalculationAccuracy=1)
adsk.fusion = fusion
sys.modules.update({"adsk": adsk, "adsk.fusion": fusion})

class FixtureContext:
    def __init__(self, value_map, actual):
        self.value_map = value_map
        self.actual = actual
        self.events = []
        self.root = types.SimpleNamespace(
            attributes=types.SimpleNamespace(itemByName=lambda group, name: None)
        )
    def assert_identity(self):
        self.events.append("identity")
    def _expression(self, expression, units, unitless=False):
        self.events.append(("expression", expression, units))
        return expression, self.value_map[expression]
    def measure(self, data):
        self.events.append(("measure", data))
        return self.actual

ctx = FixtureContext(request["valueMap"], request["actual"])
scope = {"__name__": "__main__", "_measure_check_fixture_context": ctx}
exec(compile(request["code"], "<check-measure-fixture>", "exec"), scope)
print(json.dumps(ctx.events, allow_nan=False))
`;

const runFixture = (
  code: string,
  actual: Record<string, unknown>,
  valueMap: Readonly<Record<string, number>>
): { readonly result: unknown; readonly events: unknown[] } => {
  const execution = spawnSync(
    process.env["REFERENCE_TEST_PYTHON"] ??
      process.env["FMCAD_PYTHON"] ??
      "python3",
    ["-I", "-S", "-B", "-c", fixtureHarness],
    {
      input: JSON.stringify({ code, actual, valueMap }),
      encoding: "utf8",
      timeout: 15_000,
    }
  );
  assert.equal(execution.error, undefined, execution.error?.message);
  assert.equal(execution.status, 0, execution.stdout + execution.stderr);
  const lines = execution.stdout.trim().split("\n");
  return {
    result: JSON.parse(lines[0] ?? "null") as unknown,
    events: JSON.parse(lines[1] ?? "[]") as unknown[],
  };
};

const checkAdmission = async (
  admission: ReturnType<typeof createPythonAdmission>,
  source: string
): Promise<void> => {
  try {
    await admission.check(admission.prepare(source));
  } catch (error) {
    const details =
      error instanceof Error && "pythonCheck" in error
        ? error["pythonCheck"]
        : error;
    const diagnostics = (
      details as {
        readonly diagnostics?: readonly {
          readonly line: number;
          readonly message: string;
        }[];
      }
    ).diagnostics;
    const sourceLines = source.split(/\r?\n/);
    const lines = diagnostics?.map(
      ({ line, message }) =>
        `${line}: ${sourceLines[line - 1] ?? "<line unavailable>"} — ${message}`
    );
    assert.fail(
      `strict Python admission failed: ${JSON.stringify(lines ?? details, null, 2)}`
    );
  }
};

test("check/measure closure is the exact union of concrete operation variants", async () => {
  const empty = prepare([]);
  assert.deepEqual(measureFunctions(empty.request.code), []);
  assert.doesNotMatch(
    empty.request.code,
    /measure_check|measure_(?:diameter|radius)/
  );

  const cases: ReadonlyArray<{
    readonly name: string;
    readonly check: JsonValue;
    readonly required: readonly string[];
    readonly forbidden: readonly string[];
  }> = [
    {
      name: "diameter",
      check: check("measure.diameter", {
        ref: { kind: "face", token: "face-token" },
      }),
      required: [
        "_measure_check_min",
        "_measure_check_value",
        "_measure_diameter",
        "_measure_geometry",
      ],
      forbidden: [
        "_measure_check_max",
        "_measure_check_min_max",
        "_measure_check_expected",
        "_measure_check_expected_tolerance",
        "_measure_radius",
        "_measure_area_by_entity_kind",
        "_measure_volume",
      ],
    },
    {
      name: "radius",
      check: check("measure.radius", {
        ref: { kind: "edge", token: "edge-token" },
      }),
      required: ["_measure_radius", "_measure_geometry"],
      forbidden: ["_measure_diameter", "_measure_length"],
    },
    {
      name: "distance minimum",
      check: check("measure.distance", {
        a: { kind: "face", token: "a" },
        b: { kind: "face", token: "b" },
      }),
      required: ["_measure_distance_minimum", "_measure_manager_arguments"],
      forbidden: [
        "_measure_projected_common",
        "_measure_point_coordinates",
        "_measure_distance_axial",
      ],
    },
    {
      name: "distance projected coordinate/reference",
      check: check("measure.distance", {
        mode: "projected",
        a: ["0 mm", "0 mm", "0 mm"],
        b: { kind: "point", token: "point-token" },
        direction: [1, 0, 0],
        space: "assembly",
      }),
      required: [
        "_measure_distance_projected_coordinates_reference_assembly",
        "_measure_distance_projected",
        "_measure_point_coordinates",
        "_measure_point_reference",
        "_measure_projected_context_one_assembly",
        "_measure_space_one",
      ],
      forbidden: [
        "_measure_distance_minimum",
        "_measure_distance_axial",
        "_measure_distance_projected_coordinates_coordinates_assembly",
        "_measure_projected_context_two_assembly",
        "_measure_projected_context_coordinates_assembly",
        "_measure_space",
      ],
    },
    {
      name: "distance projected reference/coordinates component local",
      check: check("measure.distance", {
        mode: "projected",
        a: { kind: "point", token: "point-token" },
        b: ["0 mm", "0 mm", "0 mm"],
        direction: [1, 0, 0],
        space: "component local",
      }),
      required: [
        "_measure_distance_projected_reference_coordinates_component_local",
        "_measure_projected_context_one_component_local",
        "_measure_space_one",
      ],
      forbidden: [
        "_measure_space",
        "_measure_projected_context_two_component_local",
      ],
    },
    {
      name: "distance axial references",
      check: check("measure.distance", {
        mode: "axial",
        a: { kind: "point", token: "point-a" },
        b: { kind: "point", token: "point-b" },
        direction: [0, 0, 1],
        space: "component local",
      }),
      required: [
        "_measure_distance_axial_reference_reference_component_local",
        "_measure_distance_axial",
        "_measure_point_reference",
        "_measure_projected_context_two_component_local",
      ],
      forbidden: [
        "_measure_distance_projected",
        "_measure_distance_minimum",
        "_measure_projected_context_one_component_local",
        "_measure_projected_context_coordinates_component_local",
      ],
    },
    {
      name: "angle without c",
      check: check("measure.angle", {
        a: { kind: "edge", token: "edge-a" },
        b: { kind: "edge", token: "edge-b" },
      }),
      required: ["_measure_angle_two_points"],
      forbidden: ["_measure_angle_three_points"],
    },
    {
      name: "angle with c",
      check: check("measure.angle", {
        a: { kind: "point", token: "point-a" },
        b: { kind: "point", token: "point-b" },
        c: { kind: "point", token: "point-c" },
      }),
      required: ["_measure_angle_three_points"],
      forbidden: ["_measure_angle_two_points"],
    },
    {
      name: "finite edge length",
      check: check("measure.length", {
        ref: { kind: "edge", token: "edge-token" },
      }),
      required: ["_measure_length_edge"],
      forbidden: ["_measure_area_by_entity_kind", "_measure_volume"],
    },
    {
      name: "face area",
      check: check("measure.area", {
        ref: { kind: "face", token: "face-token" },
      }),
      required: ["_measure_area_face"],
      forbidden: [
        "_measure_area_profile",
        "_measure_area_physical",
        "_measure_area_by_entity_kind",
      ],
    },
    {
      name: "profile area",
      check: check("measure.area", {
        ref: { kind: "profile", token: "profile-token" },
      }),
      required: ["_measure_area_profile"],
      forbidden: [
        "_measure_area_face",
        "_measure_area_physical",
        "_measure_area_by_entity_kind",
      ],
    },
    {
      name: "untyped area",
      check: check("measure.area", { ref: { token: "unknown-token" } }),
      required: ["_measure_area_by_entity_kind"],
      forbidden: ["_measure_area_face", "_measure_area_profile"],
    },
    {
      name: "volume body",
      check: check("measure.volume", {
        ref: { kind: "body", token: "body-token" },
      }),
      required: ["_measure_volume"],
      forbidden: ["_volume_by_entity_kind", "_measure_mass"],
    },
    {
      name: "untyped mass",
      check: check("measure.mass", { ref: { token: "unknown-token" } }),
      required: ["_mass_by_entity_kind"],
      forbidden: ["_measure_mass", "_volume_by_entity_kind"],
    },
    {
      name: "thickness",
      check: check("measure.thickness", {
        a: { kind: "face", token: "face-a" },
        b: { kind: "face", token: "face-b" },
      }),
      required: ["_measure_thickness_parallel_planes"],
      forbidden: ["_measure_thickness_unsupported_mode"],
    },
    {
      name: "unsupported thickness mode",
      check: check("measure.thickness", {
        a: { kind: "face", token: "face-a" },
        b: { kind: "face", token: "face-b" },
        mode: "globalMinimum",
      }),
      required: ["_measure_thickness_unsupported_mode"],
      forbidden: [
        "_measure_thickness_parallel_planes",
        "_measure_manager_arguments",
        "_measure_geometry",
      ],
    },
  ];

  const admission = createPythonAdmission({
    typingRoot: resolve(sourceRoot, "runtime/python/typing"),
  });
  for (const candidate of cases) {
    const prepared = prepare([candidate.check]);
    const names = measureFunctions(prepared.request.code);
    for (const name of candidate.required)
      assert.ok(names.includes(name), `${candidate.name}: missing ${name}`);
    for (const name of candidate.forbidden)
      assert.ok(!names.includes(name), `${candidate.name}: leaked ${name}`);
  }

  const oneReferenceSpace = prepare([cases[3]!.check]);
  const oneSpaceBody = functionBody(
    oneReferenceSpace.request.code,
    "_measure_space_one"
  );
  const pointOwnerBody = functionBody(
    oneReferenceSpace.request.code,
    "_measure_point_owner"
  );
  assert.match(oneSpaceBody, /_measure_point_owner\(entity\)/);
  assert.match(
    oneSpaceBody,
    /occurrence not in _cad_items\(root\.allOccurrences\)/
  );
  assert.match(oneSpaceBody, /getattr\(entity, "assemblyContext", None\)/);
  assert.doesNotMatch(oneSpaceBody, /_cad_kind\(entity\)/);
  assert.match(oneSpaceBody, /owner == root/);
  assert.doesNotMatch(oneSpaceBody, /len\(owners\) > 1/);
  assert.doesNotMatch(
    oneReferenceSpace.request.code,
    /def _cad_owner|_CAD_KINDS|def _cad_kind/
  );
  assert.match(pointOwnerBody, /nativeObject/);
  assert.match(pointOwnerBody, /ConstructionPoint.*SketchPoint/s);
  assert.match(pointOwnerBody, /parentComponent/);
  assert.match(pointOwnerBody, /getattr\(native, "body"\)/);
  assert.match(pointOwnerBody, /parentSketch/);
  const ownerBehavior = spawnSync(
    process.env["REFERENCE_TEST_PYTHON"] ??
      process.env["FMCAD_PYTHON"] ??
      "python3",
    ["-I", "-S", "-B", "-"],
    {
      input: [
        "import json",
        "from types import SimpleNamespace",
        "from typing import cast as _cad_cast",
        pointOwnerBody,
        "construction_owner = object()",
        'construction = SimpleNamespace(objectType="adsk::fusion::ConstructionPoint", component=construction_owner)',
        "vertex_owner = object()",
        'vertex = SimpleNamespace(objectType="adsk::fusion::BRepVertex", body=SimpleNamespace(parentComponent=vertex_owner))',
        "sketch_owner = object()",
        "sketch = SimpleNamespace(parentComponent=sketch_owner)",
        'sketch_point = SimpleNamespace(objectType="adsk::fusion::SketchPoint", parentSketch=sketch)',
        "proxy = SimpleNamespace(nativeObject=construction)",
        "print(json.dumps([",
        "_measure_point_owner(construction) is construction_owner,",
        "_measure_point_owner(vertex) is vertex_owner,",
        "_measure_point_owner(sketch_point) is sketch_owner,",
        "_measure_point_owner(proxy) is construction_owner,",
        "]))",
      ].join("\n"),
      encoding: "utf8",
      timeout: 15_000,
    }
  );
  assert.equal(ownerBehavior.error, undefined, ownerBehavior.error?.message);
  assert.equal(
    ownerBehavior.status,
    0,
    ownerBehavior.stdout + ownerBehavior.stderr
  );
  assert.deepEqual(JSON.parse(ownerBehavior.stdout), [true, true, true, true]);
  const oneReferenceLocal = prepare([cases[4]!.check]);
  assert.match(
    functionBody(
      oneReferenceLocal.request.code,
      "_measure_projected_context_one_component_local"
    ),
    /_measure_point_owner\(entity\) != component/
  );

  const noConverterCases = [
    {
      symbol: "_measure_distance_minimum_invalid_options",
      check: check("measure.distance", {
        a: { kind: "face", token: "face-a" },
        b: { kind: "face", token: "face-b" },
        direction: "x",
      }),
    },
    {
      symbol: "_measure_distance_projected_invalid_space",
      check: check("measure.distance", {
        a: [0, 0, 0],
        b: [1, 0, 0],
        mode: "projected",
        space: "assembly",
      }),
    },
    {
      symbol: "_measure_distance_unsupported_mode",
      check: check("measure.distance", {
        a: { kind: "face", token: "face-a" },
        b: { kind: "face", token: "face-b" },
        mode: "globalMinimum",
      }),
    },
    {
      symbol: "_measure_area_unsupported_kind",
      check: check("measure.area", {
        ref: { kind: "sketch", token: "sketch-token" },
      }),
    },
    {
      symbol: "_volume_unsupported_kind",
      check: check("measure.volume", {
        ref: { kind: "face", token: "face-token" },
      }),
    },
    {
      symbol: "_mass_unsupported_kind",
      check: check("measure.mass", {
        ref: { kind: "face", token: "face-token" },
      }),
    },
    {
      symbol: "_measure_thickness_unsupported_mode",
      check: check("measure.thickness", {
        a: { kind: "face", token: "face-a" },
        b: { kind: "face", token: "face-b" },
        mode: "globalMinimum",
      }),
    },
  ] as const;
  const acceptanceHelpers = [
    "_measure_check_min",
    "_measure_check_max",
    "_measure_check_min_max",
    "_measure_check_expected",
    "_measure_check_expected_tolerance",
  ];
  for (const { symbol, check: candidate } of noConverterCases) {
    const prepared = prepare([candidate]);
    const names = measureFunctions(prepared.request.code);
    assert.ok(names.includes(symbol), `missing ${symbol}`);
    assert.ok(!names.includes("_measure_check_value"));
    assert.ok(!names.some((name) => acceptanceHelpers.includes(name)));
    assert.doesNotMatch(
      prepared.request.code,
      /^import math as _measure_check_math$/m
    );
    assert.doesNotMatch(prepared.request.code, /convert\(0\)/);
    assert.ok(
      prepared.request.code.includes(
        `results.append(${symbol}(ctx, _cad_cast("JsonObject"`
      )
    );
    await checkAdmission(
      admission,
      `${fixtureTypePrelude(prepared)}\n${prepared.request.code}`
    );
  }

  const expectedOnly = prepare([
    check(
      "measure.length",
      { ref: { kind: "edge", token: "edge-token" } },
      {
        expected: "4 mm",
      }
    ),
  ]);
  const expectedOnlyNames = measureFunctions(expectedOnly.request.code);
  assert.ok(expectedOnlyNames.includes("_measure_check_expected"));
  assert.ok(!expectedOnlyNames.includes("_measure_check_min"));
  assert.ok(!expectedOnlyNames.includes("_measure_check_expected_tolerance"));

  const expectedTolerance = prepare([
    check(
      "measure.length",
      { ref: { kind: "edge", token: "edge-token" } },
      {
        expected: "4 mm",
        tolerance: "0.1 mm",
      }
    ),
  ]);
  const expectedToleranceNames = measureFunctions(
    expectedTolerance.request.code
  );
  assert.ok(
    expectedToleranceNames.includes("_measure_check_expected_tolerance")
  );
  assert.ok(!expectedToleranceNames.includes("_measure_check_expected"));
  assert.ok(!expectedToleranceNames.includes("_measure_check_min_max"));

  const checkShapes = [
    check(
      "measure.length",
      { ref: { kind: "edge", token: "edge-token" } },
      { min: "0.4 cm" }
    ),
    check(
      "measure.length",
      { ref: { kind: "edge", token: "edge-token" } },
      { max: "0.6 cm" }
    ),
    check(
      "measure.length",
      { ref: { kind: "edge", token: "edge-token" } },
      { min: "0.4 cm", max: "0.6 cm" }
    ),
    check(
      "measure.length",
      { ref: { kind: "edge", token: "edge-token" } },
      { expected: "0.5 cm" }
    ),
    check(
      "measure.length",
      { ref: { kind: "edge", token: "edge-token" } },
      { expected: "0.5 cm", tolerance: "0.1 cm" }
    ),
  ];
  const allCheckShapes = prepare(checkShapes);
  await checkAdmission(
    admission,
    `${fixtureTypePrelude(allCheckShapes)}\n${allCheckShapes.request.code}`
  );
  const fixtureCheckShapes = runtimeFor({}, true).prepare({
    operation: "test.measure.check",
    data: { checks: checkShapes },
    document,
    requestId: "check-shape-behavior",
  });
  const shapeResults = runFixture(
    fixtureCheckShapes.request.code,
    { value: 5, units: "mm", dimension: "length" },
    { "0.4 cm": 0.4, "0.5 cm": 0.5, "0.6 cm": 0.6, "0.1 cm": 0.1 }
  ).result as Array<{
    readonly acceptance: {
      readonly min: number | null;
      readonly max: number | null;
      readonly units: string;
    };
    readonly status: string;
  }>;
  assert.deepEqual(
    shapeResults.map(({ acceptance, status }) => [acceptance, status]),
    [
      [{ min: 4, max: null, units: "mm" }, "pass"],
      [{ min: null, max: 6, units: "mm" }, "pass"],
      [{ min: 4, max: 6, units: "mm" }, "pass"],
      [{ min: 5, max: 5, units: "mm" }, "pass"],
      [{ min: 4, max: 6, units: "mm" }, "pass"],
    ]
  );

  for (const [dimension, units, factor] of [
    ["length", "cm", 1],
    ["length", "mm", 10],
    ["angle", "rad", 1],
    ["area", "m2", 0.0001],
    ["volume", "mm3", 1000],
    ["mass", "g", 1000],
  ] as const) {
    const operation = {
      length: "measure.length",
      angle: "measure.angle",
      area: "measure.area",
      volume: "measure.volume",
      mass: "measure.mass",
    }[dimension];
    const data =
      operation === "measure.angle"
        ? {
            a: { kind: "edge", token: "a" },
            b: { kind: "edge", token: "b" },
            units,
          }
        : {
            ref: {
              kind: dimension === "length" ? "edge" : "body",
              token: "ref",
            },
            units,
          };
    const code = prepare([check(operation, data)]).request.code;
    assert.match(
      code,
      new RegExp(
        `_measure_check_value\\(value, ${JSON.stringify(factor)}, ${JSON.stringify(units)}, ${JSON.stringify(dimension)}\\)`
      )
    );
    assert.doesNotMatch(
      code,
      /_MEASURE_CHECK_.*UNITS|_measure_check_value_(?:length|angle|area|volume|mass)/
    );
  }

  const explicitNullDistance = prepare([
    check("measure.distance", {
      a: { kind: "face", token: "a" },
      b: { kind: "face", token: "b" },
      mode: null,
    }),
  ]);
  assert.ok(
    measureFunctions(explicitNullDistance.request.code).includes(
      "_measure_distance_unsupported_mode"
    )
  );
  assert.ok(
    !measureFunctions(explicitNullDistance.request.code).includes(
      "_measure_distance_minimum"
    )
  );
  const explicitNullThickness = prepare([
    check("measure.thickness", {
      a: { kind: "face", token: "a" },
      b: { kind: "face", token: "b" },
      mode: null,
    }),
  ]);
  assert.ok(
    measureFunctions(explicitNullThickness.request.code).includes(
      "_measure_thickness_unsupported_mode"
    )
  );

  const allVariants = prepare(cases.map(({ check: candidate }) => candidate));
  assert.doesNotMatch(allVariants.request.code, /convert\(0\)/);
  await checkAdmission(
    admission,
    `${fixtureTypePrelude(allVariants)}\n${allVariants.request.code}`
  );

  const diameterCode = prepare([cases[0]!.check]).request.code;
  const diameterBody = functionBody(diameterCode, "_measure_diameter");
  assert.match(diameterBody, /_measure_geometry\(entity\)/);
  assert.match(diameterBody, /getattr\(geometry, "radius"\).*\* 2/);
  assert.doesNotMatch(diameterBody, /measureManager|getPhysicalProperties/);

  const faceAreaCode = prepare([cases[9]!.check]).request.code;
  const faceAreaBody = functionBody(faceAreaCode, "_measure_area_face");
  assert.match(faceAreaBody, /getattr\(entity, "area"\)/);
  assert.doesNotMatch(
    faceAreaBody,
    /areaProperties|getPhysicalProperties|_cad_kind/
  );
  assert.doesNotMatch(faceAreaCode, /^import adsk(?:\.|$)/m);

  const volumeCode = prepare([cases[12]!.check]).request.code;
  const volumeBody = functionBody(volumeCode, "_measure_volume");
  assert.match(volumeBody, /getPhysicalProperties/);
  assert.match(volumeBody, /properties\.volume/);
  assert.doesNotMatch(volumeBody, /properties\.(?:area|mass)|_cad_kind/);
  assert.match(volumeCode, /^import adsk\.fusion$/m);

  const mixed = prepare([cases[0]!.check, cases[9]!.check, cases[13]!.check]);
  const mixedFunctions = measureFunctions(mixed.request.code);
  assert.ok(mixedFunctions.includes("_measure_diameter"));
  assert.ok(mixedFunctions.includes("_measure_area_face"));
  assert.ok(mixedFunctions.includes("_mass_by_entity_kind"));
  assert.ok(!mixedFunctions.includes("_measure_radius"));
  assert.ok(!mixedFunctions.includes("_measure_volume"));
});

test("unknown nested operations and unobserved aliases fail without widening", async () => {
  assert.throws(
    () => cadMeasureCheckPlan([check("measure.section", { body: "BodyA" })]),
    /nine scalar measure operations/
  );
  assert.throws(
    () => cadMeasureCheckPlan([check("measure.volume", { ref: "body-alias" })]),
    /requires observed aliases: body-alias/
  );

  const aliases = {
    "body-alias": JSON.stringify({ kind: "body", token: "body-token" }),
  };
  const prepared = prepare(
    [check("measure.volume", { ref: "body-alias" })],
    aliases
  );
  assert.ok(
    measureFunctions(prepared.request.code).includes("_measure_volume")
  );
  assert.ok(
    !measureFunctions(prepared.request.code).includes("_volume_by_entity_kind")
  );
  assert.deepEqual(
    prepared.request.code.match(/_cad_alias_assert_current\([^\n]+/g),
    [
      '_cad_alias_assert_current(ctx.root, "body-alias", "{\\"kind\\":\\"body\\",\\"token\\":\\"body-token\\"}")',
      '_cad_alias_assert_current(ctx.root, "body-alias", "{\\"kind\\":\\"body\\",\\"token\\":\\"body-token\\"}")',
    ]
  );
  const admission = createPythonAdmission({
    typingRoot: resolve(sourceRoot, "runtime/python/typing"),
  });
  assert.ok(prepared.typeCheckPrelude);
  await checkAdmission(
    admission,
    `${fixtureTypePrelude(prepared)}\n${prepared.request.code}`
  );
});

test("negative dependency mutations expose missing code instead of widening", async () => {
  const volumeCheck = check("measure.volume", {
    ref: { kind: "body", token: "body-token" },
  });
  const withoutDependency =
    (symbol: string, dependency: string) =>
    (plan: CadMeasureCheckPlan): CadMeasureCheckPlan => ({
      ...plan,
      definitions: plan.definitions.map((definition) =>
        definition.symbol === symbol
          ? {
              ...definition,
              dependencies: definition.dependencies.filter(
                (candidate) => candidate.symbol !== dependency
              ),
            }
          : definition
      ),
    });
  const admission = createPythonAdmission({
    typingRoot: resolve(sourceRoot, "runtime/python/typing"),
  });
  for (const [symbol, dependency, missing] of [
    ["_measure_volume", "_measure_space", /def _measure_space\(/],
    [
      "_measure_check_value",
      "_measure_check_math",
      /^import math as _measure_check_math$/m,
    ],
  ] as const) {
    const prepared = prepare(
      [volumeCheck],
      {},
      `check-measure-missing-${dependency}`,
      withoutDependency(symbol, dependency)
    );
    assert.doesNotMatch(prepared.request.code, missing);
    const source = [
      prepared.typeCheckPrelude,
      "from typing import cast as _measure_check_fixture_cast",
      "_measure_check_fixture_context: _MeasureContext = _measure_check_fixture_cast(_MeasureContext, None)",
      prepared.request.code,
    ].join("\n");
    await assert.rejects(admission.check(admission.prepare(source)));
  }
});

test("query references merge only their observed query source plan", async () => {
  const query = {
    query: {
      kind: "body",
    },
  } satisfies JsonValue;
  const prepared = prepare([check("measure.volume", { ref: query })]);
  assert.match(prepared.request.code, /def _reference_query_candidates_body\(/);
  assert.match(prepared.request.code, /def _entity_resolve_reference_impl\(/);
  assert.doesNotMatch(
    prepared.request.code,
    /def _reference_query_candidates_(?:member|profile|point)\(/
  );
  assert.doesNotMatch(prepared.request.code, /def _entity_query\(/);
  assert.doesNotMatch(prepared.request.code, /def _entity_stats\(/);
  const admission = createPythonAdmission({
    typingRoot: resolve(sourceRoot, "runtime/python/typing"),
  });
  await checkAdmission(
    admission,
    `${fixtureTypePrelude(prepared)}\n${prepared.request.code}`
  );

  const aliasQuery = JSON.stringify({ query: { kind: "body" } });
  const aliased = prepare([check("measure.volume", { ref: "body-query" })], {
    "body-query": aliasQuery,
  });
  assert.match(aliased.request.code, /def _reference_query_candidates_body\(/);
  assert.doesNotMatch(
    aliased.request.code,
    /def _reference_query_candidates_(?:member|profile|point)\(/
  );
  assert.match(
    aliased.request.code,
    /_cad_alias_assert_current\(ctx\.root, "body-query",/
  );
});

test("pinned check oracle and validation/measurement ordering are preserved", () => {
  assert.equal(oracle.pinnedCommit, "d4d5b6d127a89b9b05b325f235b4a56e478176ab");
  assert.equal(
    oracle.test,
    "tests/measure_test.py#test_check_uses_external_dimensional_limits"
  );
  const prepared = runtimeFor({ BodyA: null }, true).prepare({
    operation: "test.measure.check",
    data: { checks: [oracle.check] },
    document,
    requestId: "check-measure-oracle",
  });
  const result = runFixture(prepared.request.code, oracle.actual, {
    "1 cm^3": 1,
    "1 mm^3": 0.001,
  });
  assert.deepEqual((result.result as unknown[])[0], oracle.expectedResult);
  assert.deepEqual(
    result.events.filter(
      (event) => Array.isArray(event) && event[0] === "measure"
    ).length,
    1
  );
  const measureEvent = result.events.findIndex(
    (event) => Array.isArray(event) && event[0] === "measure"
  );
  const expressionEvent = result.events.findIndex(
    (event) => Array.isArray(event) && event[0] === "expression"
  );
  assert.ok(measureEvent >= 0 && expressionEvent > measureEvent);

  const code = fs.readFileSync(
    resolve(sourceRoot, "src/cad/methods/shared/check-measure.py"),
    "utf8"
  );
  assertLineOrder(code, "_measure_check_actual", [
    /_measure_check_fields\(/,
    /if spec\["operation"\] != operation:/,
    /actual = measure\(ctx, _cad_cast\("JsonObject", spec\["data"\]\), convert\)/,
    /if _cad_cast\("str", actual\["dimension"\]\) != dimension:/,
  ]);
  assertLineOrder(code, "_measure_check_expected_tolerance", [
    /actual, units, actual_value = _measure_check_actual/,
    /data\["expected"\]/,
    /data\["tolerance"\]/,
    /if tolerance < 0:/,
  ]);
  assertLineOrder(code, "_measure_check_min_max", [
    /actual, units, actual_value = _measure_check_actual/,
    /data\["min"\]/,
    /data\["max"\]/,
    /if minimum > maximum:/,
  ]);
  assertLineOrder(code, "_measure_distance_minimum", [
    /_measure_check_fields\(/,
    /ctx\.resolve\(data\[key\]\)/,
    /app\.measureManager\.measureMinimumDistance/,
  ]);
  assertLineOrder(code, "_measure_thickness_parallel_planes", [
    /_measure_check_fields\(/,
    /ctx\.resolve\(data\[key\], "face"\)/,
    /measureMinimumDistance/,
    /result = convert\(value\)/,
  ]);
});

test("prepared caller, Native wrapper, RPC code and SHA-256 evidence match", async () => {
  const prepared = prepare(
    [check("measure.volume", { ref: { kind: "body", token: "body-token" } })],
    {},
    "check-measure-wire"
  );
  const caller = prepared.request.code;
  const callerHash = createHash("sha256").update(caller, "utf8").digest("hex");
  assert.equal(prepared.artifact.sha256, callerHash);
  assert.equal(prepared.sourceHash, callerHash);
  assert.ok(prepared.typeCheckPrelude);
  const typeCheckPrelude = fixtureTypePrelude(prepared);

  const native = preparePinnedPython(
    caller,
    prepared.request.document,
    prepared.request.resultMode,
    prepared.request.activateDocument,
    prepared.request.documentBinding,
    [],
    typeCheckPrelude
  );
  assert.equal(native.sourceHash, callerHash);
  assert.equal(
    native.wireHash,
    createHash("sha256").update(native.code, "utf8").digest("hex")
  );
  assert.match(native.code, /DOCUMENT_IDENTITY_MISMATCH/);
  assert.match(native.code, /_swarm_assert_target\(\)/);
  assert.ok(native.code.includes(JSON.stringify(caller)));
  assert.ok(native.code.includes(JSON.stringify(callerHash)));

  const directory = fs.mkdtempSync(
    path.join(os.tmpdir(), "check-measure-wire-")
  );
  try {
    const capture = createWireCapture(directory);
    assert.ok(capture);
    capture({
      jsonrpc: "2.0",
      id: "check-measure-wire",
      method: "tools/call",
      params: {
        name: "execute_python",
        arguments: { code: native.code, persistent: false },
      },
    });
    const files = fs.readdirSync(directory);
    assert.equal(files.length, 2);
    const rpcFile = files.find((name) => name.endsWith(".rpc.json"));
    const codeFile = files.find((name) => name.endsWith(".py"));
    assert.ok(rpcFile && codeFile);
    const rpcBytes = fs.readFileSync(path.join(directory, rpcFile));
    const codeBytes = fs.readFileSync(path.join(directory, codeFile));
    assert.equal(codeBytes.toString("utf8"), native.code);
    assert.equal(
      createHash("sha256").update(codeBytes).digest("hex"),
      native.wireHash
    );
    assert.equal(
      path.basename(rpcFile, ".rpc.json"),
      createHash("sha256").update(rpcBytes).digest("hex")
    );
    assert.equal(
      JSON.parse(rpcBytes.toString("utf8")).params.arguments.code,
      native.code
    );
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }

  const admission = createPythonAdmission({
    typingRoot: resolve(sourceRoot, "runtime/python/typing"),
  });
  await checkAdmission(admission, `${typeCheckPrelude}\n${caller}`);
  await checkAdmission(admission, native.admissionCode);
});
