import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import path from "node:path";
import test from "node:test";
import { createCadRuntime } from "../src/cad";
import {
  cadEntityBodyCandidatesPlan,
  cadEntityBodySnapshotPlan,
  cadEntityContextDefinitions,
  cadEntityContextSources,
} from "../src/cad/methods/shared/entity-context";
import {
  cadEntityQueryFacetDefinitions,
  cadEntityQueryFacetSources,
  cadEntityQueryFacetTypingSources,
  entityGeometrySourceSymbol,
} from "../src/cad/methods/shared/entity-query";
import {
  cadEntityStatisticsDefinitions,
  cadEntityStatisticsSources,
  cadEntityStatisticsTypingSources,
} from "../src/cad/methods/shared/query-statistics";
import { createPythonAdmission } from "../src/python";

test("name-filter preparation emits no unrelated query or context capabilities", async () => {
  const runtime = createCadRuntime({
    sourceRoot: process.cwd(),
    methods: [
      {
        operation: "fixture.query-name-filter",
        roots: ["_entity_name_filter", "_entity_name_reasons"],
        conditions: {},
        definitions: cadEntityQueryFacetDefinitions,
        sources: cadEntityQueryFacetSources,
        buildWrapper: () =>
          [
            'name = _entity_name_filter("OwnedBody")',
            'assert _entity_name_reasons("OwnedBody", name) == []',
            'assert _entity_name_reasons("DifferentBody", name) == ["name"]',
            'print("NAME_FILTER_PASS")',
            "",
          ].join("\n"),
      },
    ],
  });
  const prepared = runtime.prepare({
    operation: "fixture.query-name-filter",
    data: { filters: { name: "OwnedBody" } },
    document: { name: "Owned", creationId: "offline-owned-query" },
  });
  for (const unused of [
    "CadContext",
    "_entity_query(",
    "_entity_candidate_bodies",
    "_entity_neighbors",
    "_entity_frame",
    "_entity_group_rows",
    "_entity_stats",
    "radius",
    "adjacency",
    "groupBy",
    "adsk",
    "TYPE_CHECKING",
  ]) {
    assert.equal(prepared.request.code.includes(unused), false, unused);
  }
  const admission = createPythonAdmission({
    typingRoot: path.resolve("runtime/python/typing"),
  });
  await admission.check(admission.prepare(prepared.request.code));
  const result = spawnSync(
    "python3",
    ["-I", "-S", "-B", "-c", prepared.request.code],
    {
      encoding: "utf8",
    }
  );
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /NAME_FILTER_PASS/);
});

test("one metric aggregates known and missing values without geometry or query code", async () => {
  const runtime = createCadRuntime({
    sourceRoot: process.cwd(),
    methods: [
      {
        operation: "fixture.query-metric",
        roots: ["_entity_metric_stats"],
        conditions: {},
        definitions: cadEntityStatisticsDefinitions,
        sources: cadEntityStatisticsSources,
        typingSources: [
          ...cadEntityQueryFacetTypingSources,
          ...cadEntityStatisticsTypingSources,
        ],
        buildWrapper: () =>
          [
            'assert _entity_metric_stats([2, None, 4.0], "cm") == {"count": 2, "missing": 1, "units": "cm", "min": 2, "max": 4, "sum": 6, "mean": 3}',
            'assert _entity_metric_stats([None], "cm") == {"count": 0, "missing": 1, "units": "cm", "min": None, "max": None, "sum": None, "mean": None}',
            'assert _entity_metric_stats([], "cm")["missing"] == 0',
            'print("METRIC_STATS_PASS")',
            "",
          ].join("\n"),
      },
    ],
  });
  const prepared = runtime.prepare({
    operation: "fixture.query-metric",
    data: {},
    document: { name: "Owned", creationId: "offline-owned-query" },
  });
  assert.doesNotMatch(
    prepared.request.code,
    /CadContext|JsonValue|JsonRecord|Mapping|adsk|_entity_geometry|_entity_quantity|_entity_group_rows|_entity_stats\(/
  );
  const admission = createPythonAdmission({
    typingRoot: path.resolve("runtime/python/typing"),
  });
  await admission.check(admission.prepare(prepared.request.code));
  const result = spawnSync(
    "python3",
    ["-I", "-S", "-B", "-c", prepared.request.code],
    { encoding: "utf8" }
  );
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /METRIC_STATS_PASS/);
});

test("name matching without rejection diagnostics emits only its canonical predicate", async () => {
  const runtime = createCadRuntime({
    sourceRoot: process.cwd(),
    methods: [
      {
        operation: "fixture.query-name-match",
        roots: ["_entity_name_matches"],
        conditions: {},
        definitions: cadEntityQueryFacetDefinitions,
        sources: cadEntityQueryFacetSources,
        buildWrapper: () =>
          [
            'assert _entity_name_matches("OwnedBody", "OwnedBody") is True',
            'assert _entity_name_matches("OtherBody", "OwnedBody") is False',
            'print("NAME_MATCH_PASS")',
            "",
          ].join("\n"),
      },
    ],
  });
  const prepared = runtime.prepare({
    operation: "fixture.query-name-match",
    data: { filters: { name: "OwnedBody" } },
    document: { name: "Owned", creationId: "offline-owned-query" },
  });
  assert.doesNotMatch(
    prepared.request.code,
    /_entity_name_reasons|_entity_name_filter|CadContext|adsk|typing|Sequence|Mapping|return \[\]/
  );
  const admission = createPythonAdmission({
    typingRoot: path.resolve("runtime/python/typing"),
  });
  await admission.check(admission.prepare(prepared.request.code));
  const result = spawnSync(
    "python3",
    ["-I", "-S", "-B", "-c", prepared.request.code],
    { encoding: "utf8" }
  );
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /NAME_MATCH_PASS/);
});

test("count intervals preserve exact integer validation without unit evaluation or context", async () => {
  const runtime = createCadRuntime({
    sourceRoot: process.cwd(),
    methods: [
      {
        operation: "fixture.query-count",
        roots: ["_entity_count_interval"],
        conditions: {},
        definitions: [
          ...cadEntityContextDefinitions,
          ...cadEntityQueryFacetDefinitions,
        ],
        sources: [...cadEntityContextSources, ...cadEntityQueryFacetSources],
        typingSources: cadEntityQueryFacetTypingSources,
        buildWrapper: () =>
          [
            'assert _entity_count_interval(1, "expect") == (1, 1)',
            'assert _entity_count_interval({"min": 0}, "expect") == (0, None)',
            'assert _entity_count_interval({"max": 2}, "expect") == (None, 2)',
            'assert _entity_count_interval({"min": 1, "max": 3}, "expect") == (1, 3)',
            "bad_counts: list[object] = [True, 1.0, -1, '1', None]",
            "for bad in bad_counts:",
            "    try:",
            '        _entity_count_interval(bad, "expect")',
            "    except ValueError as error:",
            '        assert str(error) == "expect requires nonnegative integer counts"',
            "    else:",
            "        raise AssertionError('Invalid count accepted')",
            "bad_intervals: list[object] = [{}, {'other': 1}, {'min': 3, 'max': 1}, {'min': None}, {1: 2}]",
            "for bad_interval in bad_intervals:",
            "    try:",
            '        _entity_count_interval(bad_interval, "expect")',
            "    except ValueError:",
            "        pass",
            "    else:",
            "        raise AssertionError('Invalid interval accepted')",
            'print("COUNT_INTERVAL_PASS")',
            "",
          ].join("\n"),
      },
    ],
  });
  const prepared = runtime.prepare({
    operation: "fixture.query-count",
    data: { expect: { min: 0 } },
    document: { name: "Owned", creationId: "offline-owned-query" },
  });
  assert.doesNotMatch(
    prepared.request.code,
    /CadContext|JsonValue|JsonObject|adsk|unitsManager|\.length\(|_entity_fields\(|_entity_interval\(|confirm|overwrite/
  );
  const admission = createPythonAdmission({
    typingRoot: path.resolve("runtime/python/typing"),
  });
  await admission.check(admission.prepare(prepared.request.code));
  const result = spawnSync(
    "python3",
    ["-I", "-S", "-B", "-c", prepared.request.code],
    { encoding: "utf8" }
  );
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /COUNT_INTERVAL_PASS/);
});

test("wrapper casts use the selected typing closure without duplicate manual imports", async () => {
  const runtime = createCadRuntime({
    sourceRoot: process.cwd(),
    methods: [
      {
        operation: "fixture.query-wrapper-typing",
        roots: ["_entity_name_matches"],
        conditions: {},
        definitions: cadEntityQueryFacetDefinitions,
        sources: cadEntityQueryFacetSources,
        typingSources: cadEntityQueryFacetTypingSources,
        buildWrapper: () =>
          [
            "from typing import cast",
            "def _fixture_echo(value: str) -> str:",
            "    return value",
            'predicate_input = cast("Callable[[str], str]", _fixture_echo)("OwnedBody")',
            'assert _entity_name_matches(predicate_input, "OwnedBody")',
            'print("WRAPPER_TYPING_PASS")',
            "",
          ].join("\n"),
      },
    ],
  });
  const prepared = runtime.prepare({
    operation: "fixture.query-wrapper-typing",
    data: {},
    document: { name: "Owned", creationId: "offline-owned-query" },
  });
  assert.equal(
    [
      ...prepared.request.code.matchAll(
        /from collections\.abc import Callable/g
      ),
    ].length,
    1
  );
  const admission = createPythonAdmission({
    typingRoot: path.resolve("runtime/python/typing"),
  });
  await admission.check(admission.prepare(prepared.request.code));
  const result = spawnSync(
    "python3",
    ["-I", "-S", "-B", "-c", prepared.request.code],
    { encoding: "utf8" }
  );
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /WRAPPER_TYPING_PASS/);
});

test("native body enumeration does not emit other entity collections or filters", async () => {
  const runtime = createCadRuntime({
    sourceRoot: process.cwd(),
    methods: [
      {
        operation: "fixture.query-body-candidates",
        ...cadEntityBodyCandidatesPlan,
        conditions: {},
        buildWrapper: () => 'print("BODY_CANDIDATES_COMPILED")\n',
      },
    ],
  });
  const prepared = runtime.prepare({
    operation: "fixture.query-body-candidates",
    data: { kind: "body" },
    document: { name: "Owned", creationId: "offline-owned-query" },
  });
  assert.match(prepared.request.code, /component.bRepBodies/);
  for (const unused of [
    "CadContext",
    "allOccurrences",
    "sketches",
    "features",
    "_entity_name_filter",
    "_entity_filters",
    "_entity_neighbors",
    "_entity_frame",
    "radius",
    "adjacency",
    "groupBy",
  ]) {
    assert.equal(prepared.request.code.includes(unused), false, unused);
  }
  const admission = createPythonAdmission({
    typingRoot: path.resolve("runtime/python/typing"),
  });
  await admission.check(admission.prepare(prepared.request.code));
});

test("body snapshot keeps historical output without general geometry and context code", async () => {
  const runtime = createCadRuntime({
    sourceRoot: process.cwd(),
    methods: [
      {
        operation: "fixture.query-body-snapshot",
        ...cadEntityBodySnapshotPlan,
        conditions: {},
        buildWrapper: () => 'print("BODY_SNAPSHOT_COMPILED")\n',
      },
    ],
  });
  const prepared = runtime.prepare({
    operation: "fixture.query-body-snapshot",
    data: { kind: "body" },
    document: { name: "Owned", creationId: "offline-owned-query" },
  });
  for (const unused of [
    "CadContext",
    "FeatureHealthStates",
    "Sketch",
    "Profile",
    "worldGeometry",
    "radius",
    "_entity_geometry",
    "_entity_frame",
    "_entity_neighbors",
    "occurrence",
    "groupBy",
  ]) {
    assert.equal(prepared.request.code.includes(unused), false, unused);
  }
  const admission = createPythonAdmission({
    typingRoot: path.resolve("runtime/python/typing"),
  });
  await admission.check(admission.prepare(prepared.request.code));
  const behavior = spawnSync(
    "python3",
    ["-I", "-S", "-B", "tests/fixtures/query-body-snapshot-test.py"],
    { encoding: "utf8" }
  );
  assert.equal(behavior.status, 0, behavior.stderr);
  assert.match(behavior.stdout, /BODY_SNAPSHOT_PASS/);
});

test("geometry selection emits one canonical type tuple instead of the entire catalog", async () => {
  const runtime = createCadRuntime({
    sourceRoot: process.cwd(),
    methods: [
      {
        operation: "fixture.geometry-kind",
        roots: ({ data }) => [
          "_entity_geometry_type_reasons",
          "_entity_geometry_filter",
          entityGeometrySourceSymbol(data),
        ],
        conditions: {},
        definitions: cadEntityQueryFacetDefinitions,
        sources: cadEntityQueryFacetSources,
        typingSources: cadEntityQueryFacetTypingSources,
        buildWrapper: ({ data }) =>
          [
            `allowed = ${entityGeometrySourceSymbol(data)}`,
            `assert _entity_geometry_filter(${JSON.stringify(data)}, (${JSON.stringify(data)},)) == ${JSON.stringify(data)}`,
            "for invalid in (None, False, 7, 'unsupported'):",
            "    try:",
            `        _entity_geometry_filter(invalid, (${JSON.stringify(data)},))`,
            "    except ValueError:",
            "        pass",
            "    else:",
            "        raise AssertionError('invalid geometry was accepted')",
            `assert _entity_geometry_type_reasons(${JSON.stringify(data === "circle" ? "Circle3D" : "Plane")}, allowed) == []`,
            'assert _entity_geometry_type_reasons("NotGeometry", allowed) == ["geometry"]',
            'print("GEOMETRY_KIND_PASS")',
            "",
          ].join("\n"),
      },
    ],
  });
  const admission = createPythonAdmission({
    typingRoot: path.resolve("runtime/python/typing"),
  });
  for (const data of ["circle", "plane"]) {
    const prepared = runtime.prepare({
      operation: "fixture.geometry-kind",
      data,
      document: { name: "Owned", creationId: "offline-owned-query" },
    });
    assert.doesNotMatch(
      prepared.request.code,
      /_ENTITY_TYPES|NurbsSurface|Cylinder|CadContext|_entity_neighbors/
    );
    assert.equal(
      prepared.request.code.includes("_ENTITY_GEOMETRY_CIRCLE"),
      data === "circle"
    );
    assert.equal(
      prepared.request.code.includes("_ENTITY_GEOMETRY_PLANE"),
      data === "plane"
    );
    await admission.check(admission.prepare(prepared.request.code));
    const result = spawnSync(
      "python3",
      ["-I", "-S", "-B", "-c", prepared.request.code],
      { encoding: "utf8" }
    );
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /GEOMETRY_KIND_PASS/);
  }
  for (const data of [null, false, {}, "not-a-kind", "circle; injected()"]) {
    assert.throws(
      () =>
        runtime.prepare({
          operation: "fixture.geometry-kind",
          data,
          document: { name: "Owned", creationId: "offline-owned-query" },
        }),
      /Unsupported geometry type/
    );
  }
});
