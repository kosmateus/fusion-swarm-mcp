import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import path from "node:path";
import test from "node:test";
import { createCadRuntime } from "../src/cad";
import { createPythonAdmission } from "../src/python";
import {
  cadEntityContextDefinitions,
  cadEntityContextSources,
} from "../src/cad/methods/shared/entity-context";
import {
  cadEntityQueryFacetDefinitions,
  cadEntityQueryFacetSources,
  cadEntityQueryFacetTypingSources,
  entityCountIntervalSourceSymbol,
} from "../src/cad/methods/shared/entity-query";

const examples = [
  { value: 4, expected: [4, 4], shape: "exact" },
  { value: { min: 2 }, expected: [2, null], shape: "min" },
  { value: { max: 9 }, expected: [null, 9], shape: "max" },
  { value: { min: 2, max: 9 }, expected: [2, 9], shape: "bounds" },
] as const;

const admission = createPythonAdmission({
  typingRoot: path.resolve("runtime/python/typing"),
});

for (const { value, expected, shape } of examples) {
  test(`count ${shape} emits no unused scalar/map or opposite bound capability`, async () => {
    const symbol = entityCountIntervalSourceSymbol(value);
    const runtime = createCadRuntime({
      sourceRoot: process.cwd(),
      methods: [
        {
          operation: "fixture.count-shape",
          roots: [symbol],
          conditions: {},
          definitions: [
            ...cadEntityQueryFacetDefinitions,
            ...cadEntityContextDefinitions,
          ],
          sources: [...cadEntityQueryFacetSources, ...cadEntityContextSources],
          typingSources: cadEntityQueryFacetTypingSources,
          buildWrapper: () =>
            [
              "import json",
              `print(json.dumps(${symbol}(${JSON.stringify(value)}, "expect")))`,
              "",
            ].join("\n"),
        },
      ],
    });
    const code = runtime.prepare({
      operation: "fixture.count-shape",
      data: {},
      document: { name: "Owned", creationId: "offline-count-shape" },
    }).request.code;
    assert.doesNotMatch(code, /float|Callable|CadContext|adsk/);
    assert.doesNotMatch(code, /def _entity_interval_limits\(/);
    if (shape === "exact")
      assert.doesNotMatch(code, /Mapping|_entity_object|_entity_input_keys/);
    if (shape === "min") assert.doesNotMatch(code, /["']max["']/);
    if (shape === "max") assert.doesNotMatch(code, /["']min["']/);
    assert.doesNotMatch(code, /if ['"](?:min|max)['"] in/);
    const run = spawnSync("python3", ["-I", "-S", "-B", "-c", code], {
      encoding: "utf8",
      timeout: 5000,
    });
    assert.equal(run.status, 0, run.stderr);
    assert.deepEqual(JSON.parse(run.stdout), expected);
    await admission.check(admission.prepare(code));
  });
}

test("invalid interval shapes fail before a broad payload can be selected", () => {
  for (const value of [{}, { unexpected: 1 }, { min: 1, unexpected: 2 }])
    assert.throws(
      () => entityCountIntervalSourceSymbol(value),
      /only min and\/or max/
    );
});

test("legacy count dispatch preserves the historical generic scalar oracle and errors", () => {
  const cases = [
    0,
    4,
    true,
    false,
    -1,
    1.5,
    null,
    "3",
    [],
    {},
    { unexpected: 1 },
    { min: 0 },
    { max: 8 },
    { min: 2, max: 8 },
    { min: 8, max: 2 },
    { min: true },
    { max: -1 },
    { min: "bad", max: -1 },
    { min: 0, unexpected: 1 },
    { min: 0, max: 2, unexpected: 1 },
  ];
  const runtime = createCadRuntime({
    sourceRoot: process.cwd(),
    methods: [
      {
        operation: "fixture.count-oracle",
        roots: ["_entity_count_interval", "_entity_interval_limits"],
        conditions: {},
        definitions: [
          ...cadEntityQueryFacetDefinitions,
          ...cadEntityContextDefinitions,
        ],
        sources: [...cadEntityQueryFacetSources, ...cadEntityContextSources],
        typingSources: cadEntityQueryFacetTypingSources,
        buildWrapper: () =>
          [
            "import json",
            `cases = json.loads(${JSON.stringify(JSON.stringify(cases))})`,
            "def historical(value, label):",
            "    return _entity_interval_limits(value, label, lambda item: _entity_count(item, label))",
            "def outcome(function, value):",
            "    try:",
            "        return ['value', function(value, 'expect')]",
            "    except Exception as error:",
            "        return ['error', type(error).__name__, str(error)]",
            "for value in cases:",
            "    assert outcome(_entity_count_interval, value) == outcome(historical, value), repr(value)",
            'print("COUNT_ORACLE_PASS")',
            "",
          ].join("\n"),
      },
    ],
  });
  const code = runtime.prepare({
    operation: "fixture.count-oracle",
    data: {},
    document: { name: "Owned", creationId: "offline-count-oracle" },
  }).request.code;
  const run = spawnSync("python3", ["-I", "-S", "-B", "-c", code], {
    encoding: "utf8",
    timeout: 5000,
  });
  assert.equal(run.status, 0, run.stderr);
  assert.match(run.stdout, /COUNT_ORACLE_PASS/);
});
