import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import path from "node:path";
import test from "node:test";
import { createCadRuntime } from "../src/cad";
import { createPythonAdmission } from "../src/python";
import {
  cadEntityQueryDefinitions,
  cadEntityQuerySources,
  cadEntityQueryFacetTypingSources,
} from "../src/cad/methods/shared/entity-query";

const matrix = [0, -1, 0, 12, 1, 0, 0, -5, 0, 0, 1, 7, 0, 0, 0, 1];
const xyz = [2, 3, 4];
const prepare = (symbol: string, suffix = "") => {
  const runtime = createCadRuntime({
    sourceRoot: process.cwd(),
    methods: [
      {
        operation: "fixture.frame-transform",
        roots: [symbol],
        conditions: {},
        definitions: cadEntityQueryDefinitions,
        sources: cadEntityQuerySources,
        typingSources: cadEntityQueryFacetTypingSources,
        buildWrapper: () =>
          [
            "import json",
            `print(json.dumps(${symbol}(${JSON.stringify(matrix)}, ${JSON.stringify(xyz)}${suffix})))`,
            "",
          ].join("\n"),
      },
    ],
  });
  return runtime.prepare({
    operation: "fixture.frame-transform",
    data: {},
    document: { name: "Owned", creationId: "offline-frame" },
  }).request.code;
};

for (const [kind, expected] of [
  ["point", [9, -3, 11]],
  ["vector", [-3, 2, 4]],
] as const) {
  test(`${kind} transform emits only its arithmetic, not a runtime mode dispatcher`, async () => {
    const code = prepare(`_entity_${kind}_xyz`);
    assert.match(code, /def _entity_linear_row\(/);
    assert.match(code, new RegExp(`def _entity_${kind}_xyz\\(`));
    assert.doesNotMatch(
      code,
      /def _entity_xyz\(|if vector|bool|adsk|CadContext/
    );
    assert.doesNotMatch(
      code,
      kind === "point" ? /def _entity_vector_xyz\(/ : /def _entity_point_xyz\(/
    );
    if (kind === "vector") assert.doesNotMatch(code, /4 \* r \+ 3/);
    const run = spawnSync("python3", ["-I", "-S", "-B", "-c", code], {
      encoding: "utf8",
      timeout: 5000,
    });
    assert.equal(run.status, 0, run.stderr);
    assert.deepEqual(JSON.parse(run.stdout), expected);
    const admission = createPythonAdmission({
      typingRoot: path.resolve("runtime/python/typing"),
    });
    await admission.check(admission.prepare(code));
  });
}

test("legacy transform preserves arithmetic and Sequence read ordering", () => {
  const code = prepare("_entity_xyz");
  const probe = [
    code,
    "class Reads:",
    "    def __init__(self, values, label, trace):",
    "        self.values, self.label, self.trace = values, label, trace",
    "    def __getitem__(self, index):",
    "        self.trace.append([self.label, index])",
    "        return self.values[index]",
    "def historical(m, xyz, vector=False):",
    "    return [sum(m[4 * r + c] * xyz[c] for c in range(3)) + (0 if vector else m[4 * r + 3]) for r in range(3)]",
    "for vector in (False, True):",
    "    for scale in (0, 1, -2, 1.125):",
    `        matrix = [x * scale for x in ${JSON.stringify(matrix)}]`,
    `        xyz = ${JSON.stringify(xyz)}`,
    "        expected_trace, actual_trace = [], []",
    "        expected = historical(Reads(matrix, 'm', expected_trace), Reads(xyz, 'xyz', expected_trace), vector)",
    "        actual = _entity_xyz(Reads(matrix, 'm', actual_trace), Reads(xyz, 'xyz', actual_trace), vector)",
    "        assert actual == expected, (actual, expected)",
    "        assert actual_trace == expected_trace, (actual_trace, expected_trace)",
    "print('historical and access-order PASS')",
  ].join("\n");
  const run = spawnSync("python3", ["-I", "-S", "-B", "-c", probe], {
    encoding: "utf8",
    timeout: 5000,
  });
  assert.equal(run.status, 0, run.stderr);
  assert.match(run.stdout, /historical and access-order PASS/);
});
