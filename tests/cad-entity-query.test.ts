import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import path from "node:path";
import test from "node:test";
import { createCadRuntime } from "../src/cad";
import {
  cadEntityContextDefinitions,
  cadEntityContextSources,
  cadEntityContextTypingSources,
  cadEntityQueryContextDefinitions,
  cadEntityQueryContextSources,
} from "../src/cad/methods/shared/entity-context";
import {
  cadEntityQueryDefinitions,
  cadEntityQuerySources,
  cadEntityQueryStatisticsPlan,
  cadEntityQueryTypingSources,
} from "../src/cad/methods/shared/entity-query";
import { createPythonAdmission } from "../src/python";

test("full query source plan stays narrow and the resolver closure passes strict Python", async () => {
  const definitions = [
    ...cadEntityContextDefinitions,
    ...cadEntityQueryContextDefinitions,
    ...cadEntityQueryDefinitions,
  ];
  const sources = [
    ...cadEntityContextSources,
    ...cadEntityQueryContextSources,
    ...cadEntityQuerySources,
  ];
  const typingSources = [
    ...cadEntityContextTypingSources,
    ...cadEntityQueryTypingSources,
  ];
  const buildWrapper = () =>
    'import adsk.core\nprint("ENTITY_QUERY_COMPILED")\n';
  const runtime = createCadRuntime({
    sourceRoot: process.cwd(),
    methods: [
      {
        operation: "fixture.entity-query",
        roots: ["_cad_entity_query_context", "_entity_resolve_reference"],
        conditions: {},
        definitions,
        sources,
        typingSources,
        buildWrapper,
      },
      {
        operation: "fixture.entity-query.strict",
        roots: ["_cad_entity_context", "_entity_resolve_reference"],
        conditions: {},
        definitions,
        sources,
        typingSources,
        buildWrapper,
      },
    ],
  });
  const prepared = runtime.prepare({
    operation: "fixture.entity-query",
    data: {},
    document: { creationId: "owned-offline-query", name: "Query" },
  });

  for (const required of [
    "def _entity_resolve_reference",
    "def _entity_query",
    "def _entity_filters",
    "def _entity_stats",
    "def _entity_describe",
    "def _cad_parameter_info",
    "class _CadQueryContext",
  ]) {
    assert.ok(prepared.request.code.includes(required), required);
  }
  for (const excluded of [
    "def _entity_find",
    "def _entity_inspect",
    "CAD_HANDLERS.update",
  ]) {
    assert.equal(prepared.request.code.includes(excluded), false, excluded);
  }

  const resolver = runtime.prepare({
    operation: "fixture.entity-query.strict",
    data: {},
    document: { creationId: "owned-offline-query", name: "Query" },
  });
  assert.match(resolver.request.code, /def _entity_resolve_reference/);
  assert.equal(resolver.request.code.includes("class _CadQueryContext"), false);
  const admission = createPythonAdmission({
    typingRoot: path.resolve("runtime/python/typing"),
  });
  await admission.check(admission.prepare(resolver.request.code));
  await admission.check(admission.prepare(prepared.request.code));
});

test("historical query-reference edge cases pass offline", () => {
  const result = spawnSync(
    "python3",
    ["-I", "-S", "-B", path.resolve("tests/fixtures/entity-query-test.py")],
    { encoding: "utf8" }
  );
  assert.equal(result.status, 0, result.stderr);
});

test("statistics source plans include only metrics supported by known kinds", async () => {
  const cases: readonly {
    readonly kind: string | undefined;
    readonly present: readonly string[];
    readonly absent: readonly string[];
  }[] = [
    {
      kind: "body",
      present: ["area", "volume"],
      absent: ["radius", "length"],
    },
    {
      kind: "face",
      present: ["radius", "area"],
      absent: ["length", "volume"],
    },
    {
      kind: undefined,
      present: ["radius", "area"],
      absent: ["length", "volume"],
    },
    {
      kind: "edge",
      present: ["radius", "length"],
      absent: ["area", "volume"],
    },
    {
      kind: "profile",
      present: ["area"],
      absent: ["radius", "length", "volume"],
    },
    {
      kind: "component",
      present: [],
      absent: ["radius", "length", "area", "volume"],
    },
    {
      kind: "occurrence",
      present: [],
      absent: ["radius", "length", "area", "volume"],
    },
    {
      kind: "vertex",
      present: [],
      absent: ["radius", "length", "area", "volume"],
    },
    {
      kind: "sketch",
      present: [],
      absent: ["radius", "length", "area", "volume"],
    },
    {
      kind: "plane",
      present: [],
      absent: ["radius", "length", "area", "volume"],
    },
    {
      kind: "axis",
      present: [],
      absent: ["radius", "length", "area", "volume"],
    },
    {
      kind: "point",
      present: [],
      absent: ["radius", "length", "area", "volume"],
    },
    {
      kind: "parameter",
      present: [],
      absent: ["radius", "length", "area", "volume"],
    },
    {
      kind: "feature",
      present: [],
      absent: ["radius", "length", "area", "volume"],
    },
    {
      kind: "unknown",
      present: ["radius", "length", "area", "volume"],
      absent: [],
    },
  ];
  const sampleRow = {
    geometry: { type: "Circle3D", radius: 2 },
    length: { value: 3, units: "cm" },
    area: { value: 4, units: "cm^2" },
    volume: { value: 5, units: "cm^3" },
  };
  const sampleRows = JSON.stringify([sampleRow]);
  const methods = cases.map(({ kind, present }) => {
    const plan = cadEntityQueryStatisticsPlan(kind);
    const statisticsSymbol = plan.roots[0]!;
    return {
      operation: `fixture.entity-stats.${kind ?? "default"}`,
      roots: plan.roots,
      conditions: {},
      definitions: plan.definitions,
      sources: plan.sources,
      typingSources: plan.typingSources,
      buildWrapper: () =>
        [
          "import json",
          present.length > 0
            ? `rows = _cad_cast("list[JsonRecord]", json.loads(${JSON.stringify(sampleRows)}))`
            : `rows: "list[JsonRecord]" = [${JSON.stringify(sampleRow)}]`,
          `print(json.dumps(${statisticsSymbol}(rows), allow_nan=False))`,
          "",
        ].join("\n"),
    };
  });
  const runtime = createCadRuntime({
    sourceRoot: process.cwd(),
    methods,
  });
  const admission = createPythonAdmission({
    typingRoot: path.resolve("runtime/python/typing"),
  });
  const strictKinds = new Set([
    "body",
    "face",
    "edge",
    "profile",
    "component",
    "unknown",
  ]);
  const values: Readonly<Record<string, number>> = {
    radius: 2,
    length: 3,
    area: 4,
    volume: 5,
  };

  for (const { kind, present, absent } of cases) {
    const sampleCount = 1;
    const plan = cadEntityQueryStatisticsPlan(kind);
    const prepared = runtime.prepare({
      operation: `fixture.entity-stats.${kind ?? "default"}`,
      data: {},
      document: { creationId: "owned-offline-query", name: "Query" },
    });
    for (const metric of present) {
      const symbol =
        metric === "radius" &&
        (kind === undefined || kind === "face" || kind === "edge")
          ? "_entity_stat_radius_known"
          : `_entity_stat_${metric}`;
      assert.ok(
        prepared.request.code.includes(`def ${symbol}`),
        `${kind} should include ${metric}`
      );
    }
    for (const metric of absent) {
      assert.equal(
        prepared.request.code.includes(`def _entity_stat_${metric}`),
        false,
        `${kind} should exclude ${metric}`
      );
    }
    assert.ok(
      prepared.request.code.includes(`def ${plan.roots[0]}`),
      `${kind} statistics entry point`
    );
    assert.equal(
      prepared.request.code.includes("def _entity_stats"),
      present.length > 0,
      `${kind} numeric statistics dispatcher`
    );
    assert.equal(
      prepared.request.code.includes("def _entity_metric_stats"),
      present.length > 0,
      `${kind} numeric aggregation`
    );
    assert.equal(
      prepared.request.code.includes("def _entity_statistics_missing"),
      present.length === 0,
      `${kind} missing-only statistics`
    );
    for (const unrelated of [
      "import adsk",
      "def _cad_entity_context",
      "class _CadQueryContext",
      "def _cad_entity_query_context",
      "def _entity_query",
      "def _entity_candidates",
      "def _entity_group_rows",
      "CAD_HANDLERS.update",
      "def _entity_fields",
      "includeModel must be boolean",
    ]) {
      assert.equal(
        prepared.request.code.includes(unrelated),
        false,
        `${kind ?? "default"} should exclude ${unrelated}`
      );
    }
    assert.equal(
      prepared.request.code.includes("def _entity_geometry"),
      kind === "unknown",
      `${kind} generic geometry validation`
    );
    assert.equal(
      prepared.request.code.includes("def _entity_quantity"),
      false,
      `${kind} shared quantity parser`
    );
    assert.equal(
      prepared.request.code.includes("class _EntityGeometry"),
      kind === "unknown",
      `${kind} geometry type`
    );
    let executionCode = prepared.request.code;
    if (present.length > 0) {
      const outputLine = `print(json.dumps(${plan.roots[0]}(rows), allow_nan=False))`;
      assert.ok(executionCode.includes(outputLine), `${kind} output wrapper`);
      executionCode = executionCode.replace(
        outputLine,
        [
          "metric_aggregation_calls = []",
          "_original_metric_stats = _entity_metric_stats",
          "def _entity_metric_stats(values, units):",
          "    metric_aggregation_calls.append(units)",
          "    return _original_metric_stats(values, units)",
          `statistics = ${plan.roots[0]}(rows)`,
          'print(json.dumps({"statistics": statistics, "aggregationCalls": metric_aggregation_calls}, allow_nan=False))',
        ].join("\n")
      );
    }
    const result = spawnSync(
      "python3",
      ["-I", "-S", "-B", "-c", executionCode],
      { encoding: "utf8" }
    );
    assert.equal(result.status, 0, result.stderr);
    const output = JSON.parse(result.stdout) as {
      statistics: Record<
        string,
        {
          count: number;
          missing: number;
          min: number | null;
          max: number | null;
          sum: number | null;
          mean: number | null;
        }
      >;
      aggregationCalls?: string[];
    };
    const stats =
      present.length > 0
        ? output.statistics
        : (output as unknown as typeof output.statistics);
    assert.equal(
      output.aggregationCalls?.length ?? 0,
      present.length,
      `${kind} only aggregates supported metrics`
    );
    for (const metric of ["radius", "length", "area", "volume"]) {
      if (present.includes(metric)) {
        assert.deepEqual(stats[metric], {
          count: 1,
          missing: 0,
          units:
            metric === "area" ? "cm^2" : metric === "volume" ? "cm^3" : "cm",
          min: values[metric],
          max: values[metric],
          sum: values[metric],
          mean: values[metric],
        });
      } else {
        assert.deepEqual(stats[metric], {
          count: 0,
          missing: sampleCount,
          units:
            metric === "area" ? "cm^2" : metric === "volume" ? "cm^3" : "cm",
          min: null,
          max: null,
          sum: null,
          mean: null,
        });
      }
    }
    if (kind === "unknown") {
      const malformedRows = JSON.stringify([
        {
          geometry: {
            type: "Circle3D",
            radius: 2,
            center: [0, 0],
          },
        },
      ]);
      const malformedCode = prepared.request.code.replace(
        `json.loads(${JSON.stringify(sampleRows)})`,
        `json.loads(${JSON.stringify(malformedRows)})`
      );
      assert.notEqual(malformedCode, prepared.request.code);
      const invalid = spawnSync(
        "python3",
        ["-I", "-S", "-B", "-c", malformedCode],
        { encoding: "utf8" }
      );
      assert.notEqual(invalid.status, 0);
      assert.match(
        invalid.stderr,
        /geometry center must contain three numeric values/
      );
    }
    if (strictKinds.has(kind ?? "face"))
      await admission.check(admission.prepare(prepared.request.code));
  }
});
