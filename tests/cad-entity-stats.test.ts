import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import path from "node:path";
import test from "node:test";
import type { JsonValue } from "../src/contracts";
import { createCadRuntime } from "../src/cad";
import { cadMethod } from "../src/cad/methods/entity-stats";
import { createPythonAdmission } from "../src/python";

const runtime = createCadRuntime({
  sourceRoot: process.cwd(),
  methods: [cadMethod],
});

const prepare = (data: JsonValue) =>
  runtime.prepare({
    operation: "entity.stats",
    data,
    document: {
      creationId: "owned-offline-entity-stats",
      name: "Entity stats",
    },
  });

const runStatisticsUnits = (
  prepared: ReturnType<typeof prepare>,
  rows: readonly Record<string, unknown>[],
  omittedSourceId?: string
) => {
  const statisticSourceIds = new Set([
    "shared.entity-context._cad_cast",
    "shared.entity-context.math",
    "shared.entity-query.input-keys",
    "shared.entity-query.entity-json-object",
    "shared.entity-query.entity-stats",
    "shared.entity-query.object",
  ]);
  const sources = prepared.artifact.units
    .filter(
      ({ id }) =>
        (statisticSourceIds.has(id) ||
          id.startsWith("shared.query-statistics.")) &&
        id !== omittedSourceId
    )
    .map(({ source }) => source);
  const code = [
    "import json",
    ...sources,
    `rows = json.loads(${JSON.stringify(JSON.stringify(rows))})`,
    "print(json.dumps(_entity_stats(rows), allow_nan=False))",
    "",
  ].join("\n");
  const result = spawnSync("python3", ["-I", "-S", "-B", "-c", code], {
    encoding: "utf8",
  });
  assert.equal(result.status, 0, result.stderr);
  return JSON.parse(result.stdout) as Record<
    string,
    {
      count: number;
      missing: number;
      units: string;
      min: number | null;
      max: number | null;
      sum: number | null;
      mean: number | null;
    }
  >;
};

test("entity.stats prepares only statistics extractors for the requested kind", () => {
  const cases: readonly {
    readonly data: JsonValue;
    readonly present: readonly string[];
    readonly absent: readonly string[];
  }[] = [
    {
      data: { kind: "body" },
      present: ["area", "volume"],
      absent: ["radius_known", "length"],
    },
    {
      data: { kind: "face" },
      present: ["radius_known", "area"],
      absent: ["length", "volume"],
    },
    {
      data: { kind: "edge" },
      present: ["radius_known", "length"],
      absent: ["area", "volume"],
    },
    {
      data: { kind: "profile" },
      present: ["area"],
      absent: ["radius_known", "length", "volume"],
    },
    {
      data: {},
      present: ["radius_known", "area"],
      absent: ["length", "volume"],
    },
    {
      data: { kind: "component" },
      present: [],
      absent: ["radius_known", "length", "area", "volume"],
    },
    {
      data: { kind: "not-a-query-kind" },
      present: [],
      absent: ["radius_known", "length", "area", "volume"],
    },
  ];

  for (const { data, present, absent } of cases) {
    const prepared = prepare(data);
    for (const metric of present)
      assert.ok(
        prepared.request.code.includes(`def _entity_stat_${metric}`),
        `${JSON.stringify(data)} should include ${metric}`
      );
    for (const metric of absent)
      assert.equal(
        prepared.request.code.includes(`def _entity_stat_${metric}`),
        false,
        `${JSON.stringify(data)} should exclude ${metric}`
      );
    assert.match(prepared.request.code, /def _entity_statistics\(/);
    assert.match(prepared.request.code, /def _entity_stats\(/);
    for (const unrelated of [
      "def _entity_find(",
      "def _entity_inspect(",
      "CAD_HANDLERS.update",
    ])
      assert.equal(
        prepared.request.code.includes(unrelated),
        false,
        `${JSON.stringify(data)} should exclude ${unrelated}`
      );
  }
});

test("selected statistic sources produce exact-kind aggregates and fail when a required source is removed", () => {
  const rows = [
    {
      geometry: { type: "Circle3D", radius: 0.2 },
      length: { value: 0.01, units: "cm" },
    },
  ];
  const edge = prepare({ kind: "edge" });
  const edgeStats = runStatisticsUnits(edge, rows);
  assert.deepEqual(edgeStats["radius"], {
    count: 1,
    missing: 0,
    units: "cm",
    min: 0.2,
    max: 0.2,
    sum: 0.2,
    mean: 0.2,
  });
  assert.deepEqual(edgeStats["length"], {
    count: 1,
    missing: 0,
    units: "cm",
    min: 0.01,
    max: 0.01,
    sum: 0.01,
    mean: 0.01,
  });

  const withoutLength = runStatisticsUnits(
    edge,
    rows,
    "shared.query-statistics.length"
  );
  assert.equal(withoutLength["length"]?.count, 0);
  assert.equal(withoutLength["length"]?.missing, 1);
  assert.notDeepEqual(withoutLength["length"], edgeStats["length"]);

  const component = runStatisticsUnits(prepare({ kind: "component" }), rows);
  for (const [metric, units] of [
    ["radius", "cm"],
    ["length", "cm"],
    ["area", "cm^2"],
    ["volume", "cm^3"],
  ] as const) {
    assert.deepEqual(component[metric], {
      count: 0,
      missing: 1,
      units,
      min: null,
      max: null,
      sum: null,
      mean: null,
    });
  }
});

test("query-reference resolver is selected only when the input can resolve a reference", () => {
  const noReference = prepare({
    kind: "edge",
    filters: { length: { max: "1 mm" } },
    groupBy: ["body", "geometry"],
  });
  assert.equal(
    noReference.request.code.includes("def _entity_resolve_reference("),
    false
  );
  assert.match(
    noReference.request.code,
    /_cad_entity_query_context\([^]*_entity_stats_without_query_references\)/
  );

  const scopedReference = prepare({
    kind: "edge",
    scope: { component: { kind: "component", name: "root" } },
  });
  assert.match(scopedReference.request.code, /def _entity_resolve_reference\(/);
  assert.match(
    scopedReference.request.code,
    /_cad_entity_query_context\([^]*_entity_resolve_reference\)/
  );
});

test("the public handler preserves filter, scope, grouping, aggregate and identity behavior", () => {
  const result = spawnSync(
    "python3",
    ["-I", "-S", "-B", path.resolve("tests/fixtures/entity-stats-test.py")],
    { encoding: "utf8" }
  );
  assert.equal(result.status, 0, result.stderr);
});

test("the default edge example passes strict Python admission", async () => {
  const prepared = prepare({
    kind: "edge",
    filters: { length: { max: "1 mm" } },
    expect: { min: 0 },
    groupBy: ["body", "geometry"],
  });
  const admission = createPythonAdmission({
    typingRoot: path.resolve("runtime/python/typing"),
  });
  await admission.check(admission.prepare(prepared.request.code));
});
