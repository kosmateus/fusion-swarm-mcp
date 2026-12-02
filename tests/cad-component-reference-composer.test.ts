import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import path from "node:path";
import test from "node:test";
import { createCadRuntime } from "../src/cad";
import type { JsonValue } from "../src/contracts";
import {
  cadReferenceQueryPlan,
  cadReferenceQueryResolverSource,
} from "../src/cad/methods/shared/reference-query-plan";
import { createPythonAdmission } from "../src/python";
import { preparePinnedPython } from "../src/runtime/python";

const sourceRoot = path.resolve(__dirname, "../..");
const document = { name: "Owned component fixture", creationId: "owned-cid" };

const prepare = (query: JsonValue, expectedKind?: string) => {
  const plan = cadReferenceQueryPlan(query, expectedKind);
  const runtime = createCadRuntime({
    sourceRoot,
    detachTypeCheckSources: true,
    methods: [
      {
        operation: "fixture.component-reference-composer",
        roots: plan.roots,
        conditions: {},
        definitions: plan.definitions,
        sources: plan.sources,
        typeCheckSources: plan.typingSources,
        resultMode: "none",
        activateDocument: false,
        buildWrapper: () => cadReferenceQueryResolverSource(plan),
      },
    ],
  });
  return runtime.prepare({
    operation: "fixture.component-reference-composer",
    data: {},
    document,
  });
};

test("component query references compose a complete name-only resolver with strict Native admission", async () => {
  const prepared = prepare({
    kind: "component",
    filters: { name: "Fixture component" },
  });
  assert.match(prepared.request.code, /def _reference_query_query_for_plan\(/);
  assert.match(
    prepared.request.code,
    /def _reference_query_resolve_for_plan\(/
  );
  assert.match(prepared.request.code, /def _component_global_candidates\(/);
  assert.doesNotMatch(
    prepared.request.code,
    /TYPE_CHECKING|def _entity_query\(|def _component_query_fields\(|def _component_bounds|def _component_adjacency|def _entity_name_reasons|def _entity_in\(/
  );
  const native = preparePinnedPython(
    prepared.request.code,
    document,
    "none",
    false,
    undefined,
    [],
    prepared.typeCheckPrelude
  );
  const admission = createPythonAdmission({
    typingRoot: path.join(sourceRoot, "runtime/python/typing"),
  });
  await admission.check(admission.prepare(native.admissionCode));
});

test("the enclosing component-reference kind selects the component composer without a redundant query kind", () => {
  const plan = cadReferenceQueryPlan(
    { filters: { name: "Fixture component" } },
    "component"
  );
  assert.ok(plan.componentSelection);
  const prepared = prepare(
    { filters: { name: "Fixture component" } },
    "component"
  );
  assert.match(prepared.request.code, /def _component_global_candidates\(/);
  assert.doesNotMatch(
    prepared.request.code,
    /def _reference_query_candidates_invalid_kind\(/
  );
});

test("composed component query preserves matching, exact/interval count and identity guards", () => {
  for (const query of [
    { kind: "component", filters: { name: "Fixture component" } },
    { kind: "component", filters: { name: "Absent" } },
    {
      kind: "component",
      filters: { name: "Fixture component" },
      expect: { min: 1 },
    },
  ]) {
    const prepared = prepare(query);
    const result = spawnSync(
      "python3",
      [
        "-I",
        "-S",
        "-B",
        "-c",
        `
import json
from types import SimpleNamespace
scope = {}
exec(${JSON.stringify(prepared.request.code)}, scope)
class Collection:
    def __init__(self, items): self.items = items
    @property
    def count(self): return len(self.items)
    def item(self, index): return self.items[index]
class Context:
    def __init__(self):
        self.root = SimpleNamespace(name="Root")
        self.items = [self.root, SimpleNamespace(name="Fixture component"), SimpleNamespace(name="Other")]
        self.design = SimpleNamespace(allComponents=Collection(self.items))
        self.checks = 0
    def assert_identity(self): self.checks += 1
ctx = Context()
matches, result = scope["_reference_query_query_for_plan"](ctx, json.loads(${JSON.stringify(JSON.stringify(query))}))
assert ctx.checks == 2
assert matches == [item for item in ctx.items if item.name == ${JSON.stringify(query.filters.name)}]
print(json.dumps(result))
`,
      ],
      { encoding: "utf8" }
    );
    assert.equal(result.status, 0, result.stderr);
    const expectedCount = query.filters.name === "Absent" ? 0 : 1;
    assert.deepEqual(JSON.parse(result.stdout), {
      success: expectedCount === 1,
      status: expectedCount === 1 ? "pass" : "fail",
      count: expectedCount,
      candidateCount: 3,
      expect: {
        min: 1,
        max: "expect" in query ? null : 1,
        passed: expectedCount === 1,
      },
    });
  }
});

test("component query result agrees with the unchanged historical full query engine", () => {
  const queries: readonly JsonValue[] = [
    { kind: "component", filters: { name: "Fixture component" } },
    { kind: "component", filters: {} },
    { kind: "component", filters: { geometry: "circle" } },
    { kind: "component", filters: { radius: { min: "1 mm" } } },
    { kind: "component", filters: { axis: [0, 0, 1] } },
    {
      kind: "component",
      filters: {
        name: "Fixture component",
        attributes: [
          { group: "test", name: "key", value: "yes", owner: "native" },
        ],
      },
    },
  ];
  for (const query of queries) {
    const prepared = prepare(query);
    const oraclePath = path.join(
      sourceRoot,
      "tests/fixtures/entity-query-test.py"
    );
    const result = spawnSync(
      "python3",
      [
        "-I",
        "-S",
        "-B",
        "-c",
        `
import importlib.util, json, types
spec = importlib.util.spec_from_file_location("historical_oracle", ${JSON.stringify(oraclePath)})
oracle = importlib.util.module_from_spec(spec)
spec.loader.exec_module(oracle)
context = oracle.Context()
selected = oracle.Entity("Component", "Fixture component", context.root)
other = oracle.Entity("Component", "Other", context.root)
for entity in (selected, other):
    entity.attributes = oracle.Attributes()
selected.attributes.values[("test", "key")] = oracle.Attribute("test", "key", "yes")
components = [context.root, selected, other]
class Collection:
    count = len(components)
    def item(self, index): return components[index]
context.design = types.SimpleNamespace(allComponents=Collection())
context._entities = lambda kind, *args: components if kind == "component" else []
raw = json.loads(${JSON.stringify(JSON.stringify(query))})
expected_input = dict(raw)
expected_input.setdefault("expect", 1)
expected_matches, expected = oracle.MODULE["_entity_query"](context, expected_input)
scope = {}
exec(${JSON.stringify(prepared.request.code)}, scope)
actual_matches, actual = scope["_reference_query_query_for_plan"](context, raw)
assert actual_matches == expected_matches
assert actual == {key: expected[key] for key in ("success", "status", "count", "candidateCount", "expect")}
print("CANONICAL_COMPONENT_QUERY_PASS")
`,
      ],
      { encoding: "utf8" }
    );
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stdout.trim(), "CANONICAL_COMPONENT_QUERY_PASS");
  }
});

test("component scopes, intervals, attributes, spatial filters and adjacency pass strict Native admission", async () => {
  const queries: readonly JsonValue[] = [
    { kind: "component", scope: { component: { name: "Child" } } },
    { kind: "component", instances: true },
    { kind: "component", scope: { body: { name: "Body" } }, instances: true },
    { kind: "component", filters: { geometry: "circle" }, expect: { min: 0 } },
    {
      kind: "component",
      filters: {
        attributes: [
          { group: "test", name: "key", value: "yes", owner: "native" },
        ],
        name: "Fixture component",
      },
    },
    {
      kind: "component",
      frame: "root",
      filters: {
        position: ["0 mm", "0 mm", "0 mm"],
        bbox: { min: ["0 mm", "0 mm", "0 mm"], max: ["1 mm", "1 mm", "1 mm"] },
        level: { axis: "z", value: "1 mm" },
      },
    },
    {
      kind: "component",
      filters: {
        adjacency: { kind: "face", filters: { name: "Face" }, expect: 0 },
      },
    },
    {
      kind: "component",
      filters: { adjacency: { kind: "face", refs: [{ name: "Face" }] } },
    },
    { kind: "component", frame: { component: { name: "Frame component" } } },
  ];
  const admission = createPythonAdmission({
    typingRoot: path.join(sourceRoot, "runtime/python/typing"),
  });
  for (const query of queries) {
    const prepared = prepare(query);
    const native = preparePinnedPython(
      prepared.request.code,
      document,
      "none",
      false,
      undefined,
      [],
      prepared.typeCheckPrelude
    );
    await admission
      .check(admission.prepare(native.admissionCode))
      .catch((error: unknown) => {
        throw new Error(JSON.stringify({ query, error }), { cause: error });
      });
    for (const code of [prepared.request.code, native.code])
      assert.doesNotMatch(
        code,
        /TYPE_CHECKING|def _entity_query\(|class CadContext|def _entity_describe\(|def _entity_stats\(/
      );
  }
});

test("component validation failures retain the historical error and precedence", () => {
  const queries: readonly JsonValue[] = [
    { kind: "component", filters: { name: 7 } },
    { kind: "component", unique: 1, schemaVersion: 9 },
    { kind: "component", schemaVersion: 9 },
    { kind: "component", instances: "yes" },
    { kind: "component", frame: 7 },
    { kind: "component", filters: [] },
    { kind: "component", filters: { unsupported: true } },
    { kind: "component", filters: { geometry: "not-a-geometry" } },
  ];
  const oraclePath = path.join(
    sourceRoot,
    "tests/fixtures/entity-query-test.py"
  );
  for (const query of queries) {
    const prepared = prepare(query);
    const result = spawnSync(
      "python3",
      [
        "-I",
        "-S",
        "-B",
        "-c",
        `
import importlib.util, json
spec = importlib.util.spec_from_file_location("historical_oracle", ${JSON.stringify(oraclePath)})
oracle = importlib.util.module_from_spec(spec)
spec.loader.exec_module(oracle)
context = oracle.Context()
data = json.loads(${JSON.stringify(JSON.stringify(query))})
scope = {}
exec(${JSON.stringify(prepared.request.code)}, scope)
def error(call, value):
    try:
        call(context, value)
    except Exception as caught:
        return type(caught).__name__, str(caught)
    raise AssertionError("Invalid input was accepted")
actual_error = error(scope["_reference_query_query_for_plan"], data)
expected_error = error(oracle.MODULE["_entity_query"], data)
assert actual_error == expected_error, (data, actual_error, expected_error)
print("CANONICAL_COMPONENT_ERROR_PASS")
`,
      ],
      { encoding: "utf8" }
    );
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stdout.trim(), "CANONICAL_COMPONENT_ERROR_PASS");
  }
});
