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
  cadEntityQueryTypingSources,
} from "../src/cad/methods/shared/entity-query";
import { createPythonAdmission } from "../src/python";

const cases = [
  {
    name: "plane",
    roots: ["_entity_position_delta", "_entity_plane_position_distance"],
    code: [
      "delta = _entity_position_delta([5, 6, 3], [0, 0, 1])",
      "assert _entity_plane_position_distance(delta, [0, 0, 2]) == 2",
      "assert _entity_plane_position_distance(delta, [0, 0, -2]) == 2",
      "try:",
      "    _entity_plane_position_distance(delta, None)",
      "except ValueError as error:",
      "    assert str(error) == 'Plane geometry is missing its normal'",
      "else:",
      "    raise AssertionError('Missing normal was accepted')",
    ],
    absent: [
      "_entity_axis_position_distance",
      "_entity_point_position_distance",
    ],
  },
  {
    name: "axis",
    roots: ["_entity_axis_position_distance"],
    code: [
      "assert _entity_axis_position_distance([3, 4, 9], [0, 0, 2]) == 5",
      "assert _entity_axis_position_distance([3, 4, 9], [0, 0, -2]) == 5",
      "try:",
      "    _entity_axis_position_distance([0, 0, 0], None)",
      "except ValueError as error:",
      "    assert str(error) == 'Linear geometry is missing its direction'",
      "else:",
      "    raise AssertionError('Missing direction was accepted')",
    ],
    absent: [
      "_entity_plane_position_distance",
      "_entity_point_position_distance",
    ],
  },
  {
    name: "point",
    roots: ["_entity_point_position_distance"],
    code: ["assert _entity_point_position_distance([3, 4, 0]) == 5"],
    absent: [
      "_entity_plane_position_distance",
      "_entity_axis_position_distance",
      "_cad_direction_values",
    ],
  },
  {
    name: "bbox-inside",
    roots: ["_entity_bbox_inside"],
    code: [
      "assert _entity_bbox_inside([0, 0, 0], [1, 2, 3], [0, 0, 0], [1, 2, 3], 0)",
      "assert _entity_bbox_inside([-0.5, 0, 0], [1.5, 2, 3], [0, 0, 0], [1, 2, 3], 0.5)",
      "assert not _entity_bbox_inside([-0.5001, 0, 0], [1, 2, 3], [0, 0, 0], [1, 2, 3], 0.5)",
    ],
    absent: ["_entity_bbox_intersects", "math", "_cad_direction_values"],
  },
  {
    name: "bbox-intersects",
    roots: ["_entity_bbox_intersects"],
    code: [
      "assert _entity_bbox_intersects([0, 0, 0], [1, 2, 3], [1, 2, 3], [2, 3, 4], 0)",
      "assert _entity_bbox_intersects([0, 0, 0], [1, 2, 3], [1.5, 0, 0], [2, 3, 4], 0.5)",
      "assert not _entity_bbox_intersects([0, 0, 0], [1, 2, 3], [1.5001, 0, 0], [2, 3, 4], 0.5)",
    ],
    absent: ["_entity_bbox_inside", "math", "_cad_direction_values"],
  },
  ...(["min", "max", "center"] as const).map((at) => ({
    name: `level-${at}`,
    roots: [
      at === "center" ? "_entity_level_center" : "_entity_level_endpoint",
    ],
    code: [
      at === "center"
        ? "assert _entity_level_center([1, 2, 3], [3, 4, 5], 2) == 4"
        : "assert _entity_level_endpoint([1, 2, 3], 2) == 3",
    ],
    absent: [
      at === "center" ? "_entity_level_endpoint" : "_entity_level_center",
      "math",
      "_cad_direction_values",
    ],
  })),
];

test("historical spatial reasons retain missing-data and tolerance behavior", () => {
  const result = spawnSync(
    "python3",
    ["-I", "-S", "-B", "tests/fixtures/query-spatial-predicates-test.py"],
    { encoding: "utf8" }
  );
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stderr, /Ran 8 tests/);
});

for (const scenario of cases) {
  test(`selected ${scenario.name} spatial predicate omits other capabilities`, async () => {
    const runtime = createCadRuntime({
      sourceRoot: process.cwd(),
      methods: [
        {
          operation: `fixture.spatial.${scenario.name}`,
          roots: scenario.roots,
          conditions: {},
          definitions: [
            ...cadEntityQueryDefinitions,
            ...cadEntityContextDefinitions,
            ...cadEntityQueryContextDefinitions,
          ],
          sources: [
            ...cadEntityQuerySources,
            ...cadEntityContextSources,
            ...cadEntityQueryContextSources,
          ],
          typingSources: [
            ...cadEntityQueryTypingSources,
            ...cadEntityContextTypingSources,
          ],
          buildWrapper: () => scenario.code.join("\n") + "\n",
        },
      ],
    });
    const prepared = runtime.prepare({
      operation: `fixture.spatial.${scenario.name}`,
      data: {},
      document: { name: "Owned", creationId: "spatial-owned-offline" },
    });
    for (const unused of [
      ...scenario.absent,
      "CadContext",
      "adsk",
      "_entity_query",
      "_entity_reasons",
      "_entity_frame",
      "_entity_neighbors",
      "_EntityGeometry",
      "_EntityBox",
      "radius",
      "adjacency",
      "import json",
      "_cad_cast",
    ])
      assert.ok(!prepared.request.code.includes(unused), unused);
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
  });
}
