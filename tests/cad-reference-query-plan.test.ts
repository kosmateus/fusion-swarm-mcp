import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import path from "node:path";
import test from "node:test";
import { createCadRuntime } from "../src/cad";
import {
  cadObservedReferenceQueryPlans,
  cadReferenceQueryPlan,
  cadReferenceQueryResolverSource,
  type CadReferenceQueryPlan,
} from "../src/cad/methods/shared/reference-query-plan";
import type { CadMethodModule } from "../src/cad/types";
import { createPythonAdmission } from "../src/python";

const sourceRoot = path.resolve(__dirname, "../..");
const document = { name: "Reference query plan", creationId: "rq-plan-test" };

const preparePlan = (
  plan: CadReferenceQueryPlan,
  extraRoots: readonly string[] = [],
  includeReferenceResolver = true
) => {
  const method: CadMethodModule = {
    operation: "fixture.reference-query-plan",
    roots: [...plan.roots, ...extraRoots],
    conditions: {},
    definitions: plan.definitions,
    sources: plan.sources,
    typingSources: plan.typingSources,
    buildWrapper: () =>
      `${cadReferenceQueryResolverSource(plan, includeReferenceResolver)}pass\n`,
  };
  return createCadRuntime({ sourceRoot, methods: [method] }).prepare({
    operation: method.operation,
    data: {},
    document,
    requestId: "reference-query-plan-test",
  });
};

const prepare = (query: unknown, extraRoots: readonly string[] = []) =>
  preparePlan(cadReferenceQueryPlan(query), extraRoots);

const runPayload = (code: string, harness: string) => {
  const result = spawnSync(
    "python3",
    ["-I", "-S", "-B", "-c", `${code}\nimport json\n${harness}\n`],
    { encoding: "utf8" }
  );
  assert.equal(result.status, 0, result.stderr);
  return JSON.parse(result.stdout) as unknown;
};

const admission = createPythonAdmission({
  typingRoot: path.resolve(sourceRoot, "runtime/python/typing"),
});

const assertPayload = (
  code: string,
  required: readonly string[],
  excluded: readonly string[]
) => {
  for (const symbol of required)
    assert.ok(code.includes(symbol), `missing payload source: ${symbol}`);
  for (const symbol of excluded)
    if (code.includes(symbol))
      throw new Error(`unexpected payload source: ${symbol}`);
};

test("name reference query prepares only the name filter closure and passes strict admission", async () => {
  const query = { kind: "body", filters: { name: "Bracket" } };
  const prepared = prepare(query);
  const required = [
    "def _entity_resolve_reference_impl",
    "def _reference_query_query_for_plan",
    "def _reference_query_resolve_for_plan",
    "def _reference_query_filter_values_for_plan",
    "def _entity_name_filter",
    "def _entity_name_reasons",
    "def _entity_input_keys",
  ];
  const excluded = [
    "def _entity_resolve_reference(",
    "def _entity_filters",
    "def _entity_reasons",
    "def _entity_query",
    "def _entity_candidates",
    "def _entity_describe",
    "def _entity_stats",
    "def _entity_group_rows",
    "def _reference_query_filter_fields",
    "def _reference_query_filter_radius_reasons",
    "def _reference_query_filter_adjacency_reasons",
    "def _reference_query_filter_name(",
    "def _reference_query_filter_name_reasons(",
    "def _entity_fields(",
    "for key in ('confirm', 'overwrite', 'unique', 'replace', 'includeModel')",
  ];
  assertPayload(prepared.request.code, required, excluded);

  const result = runPayload(
    prepared.request.code,
    `
print(json.dumps([
    _entity_name_reasons("Bracket", "Bracket"),
    _entity_name_reasons("Other", "Bracket"),
]))
`
  );
  assert.deepEqual(result, [[], ["name"]]);
  await admission.check(admission.prepare(prepared.request.code));

  const widened = prepare(query, ["_entity_query"]);
  assert.throws(
    () => assertPayload(widened.request.code, required, excluded),
    /unexpected payload source: def _entity_/
  );
});

test("the selected resolver preserves kind, cardinality, recursion and identity behavior", () => {
  const plan = cadReferenceQueryPlan({
    kind: "body",
    filters: { name: "Bracket" },
  });
  assert.equal(plan.resolverSymbol, "_entity_resolve_reference_impl");
  assert.equal(plan.roots.includes(plan.resolverSymbol), true);
  const prepared = preparePlan(plan);
  assert.equal(
    prepared.request.code.includes("def _entity_resolve_reference_impl"),
    true
  );
  assert.equal(
    prepared.request.code.includes("def _entity_resolve_reference("),
    false
  );
  assert.equal(prepared.request.code.includes("def _entity_query"), false);

  assert.deepEqual(
    runPayload(
      prepared.request.code,
      `
class Context:
    _entity_reference_depth = 3
target = object()
def resolve(ctx, query):
    assert query["kind"] == "body"
    assert query["expect"] == 1
    return [target], {"success": True}
ctx = Context()
result = _entity_resolve_reference_impl(
    ctx, {"kind": "body", "query": {"kind": "body"}}, "body", resolve)
print(json.dumps([result is target, ctx._entity_reference_depth]))
`
    ),
    [true, 3]
  );

  assert.equal(
    runPayload(
      prepared.request.code,
      `
class Context:
    _entity_reference_depth = 16
try:
    _entity_resolve_reference_impl(
        Context(), {"query": {"kind": "body"}}, None,
        lambda _ctx, _query: ([], {"success": True}))
except ValueError as error:
    print(json.dumps(str(error)))
`
    ),
    "Reference query nesting exceeds 16 levels"
  );
});

test("a non-face expected kind is the default runtime kind when omitted", async () => {
  const prepared = preparePlan(
    cadReferenceQueryPlan({ filters: { name: "Expected sketch" } }, "sketch")
  );
  await admission.check(admission.prepare(prepared.request.code));

  assert.deepEqual(
    runPayload(
      prepared.request.code,
      `
class Collection:
    def __init__(self, values):
        self.values = values
        self.count = len(values)
    def item(self, index):
        return self.values[index]
class Component:
    sketches = Collection([
        type("Sketch", (), {"name": "Expected sketch", "isValid": True})(),
    ])
component = Component()
class Context:
    component = component
    occurrence = None
    def assert_identity(self):
        return None
    def _proxy(self, entity, _occurrence):
        return entity
ctx = Context()
_, result = _reference_query_query_for_plan(
    ctx, {"filters": {"name": "Expected sketch"}})
print(json.dumps([result["success"], result["count"], result["candidateCount"]]))
`
    ),
    [true, 1, 1]
  );
});

test("a planned unique field retains its boolean validation without the generic field loop", async () => {
  const prepared = prepare({
    kind: "body",
    filters: { name: "Target body" },
    unique: "invalid",
  });
  assert.ok(
    prepared.request.code.includes(
      "if 'unique' in data and type(data['unique']) is not bool:"
    )
  );
  assert.equal(
    prepared.request.code.includes(
      "for key in ('confirm', 'overwrite', 'unique', 'replace', 'includeModel')"
    ),
    false
  );
  await admission.check(admission.prepare(prepared.request.code));
  assert.equal(
    runPayload(
      prepared.request.code,
      `
try:
    _reference_query_query_for_plan(
        None, {"kind": "body", "filters": {"name": "Target body"}, "unique": "invalid"})
except ValueError as error:
    print(json.dumps(str(error)))
`
    ),
    "unique must be boolean"
  );
});

test("a body name query selects only its body candidate and query scope path", () => {
  const plan = cadReferenceQueryPlan({
    kind: "body",
    filters: { name: "Housing" },
  });
  assert.equal(plan.candidateSymbol, "_reference_query_candidates_body");
  assert.equal(plan.scopeSymbol, "_reference_query_scope_root");
  assert.equal(plan.frameValue, undefined);
  assert.equal(
    plan.candidateRunnerSymbol,
    "_reference_query_candidates_single"
  );
  assert.ok(plan.roots.includes(plan.candidateSymbol));
  assert.ok(plan.roots.includes(plan.scopeSymbol));

  const prepared = preparePlan(plan);
  assertPayload(
    prepared.request.code,
    [
      "def _reference_query_candidates_body",
      "def _reference_query_scope_root",
      "def _reference_query_candidates_single",
      "def _reference_query_candidates_for_plan",
    ],
    [
      "def _reference_query_scope(",
      "def _cad_context_scope",
      "def _entity_candidates",
      "def _entity_query",
      "def _entity_describe",
      "def _entity_neighbors",
      "def _reference_query_candidates_face",
      "def _reference_query_candidates_feature",
      "def _entity_frame(",
      "def _entity_frame_target(",
      "def _reference_query_frame_matrix_for_plan(",
      "allOccurrences",
      "component.features",
      "component.sketches",
    ]
  );
  assert.deepEqual(
    runPayload(
      prepared.request.code,
      `
class Collection:
    def __init__(self, values):
        self.values = values
        self.count = len(values)
    def item(self, index):
        return self.values[index]
class Component:
    def __init__(self):
        self.bRepBodies = Collection([
            type("Body", (), {"name": "Housing"})(),
            type("Body", (), {"name": "Bracket"})(),
        ])
component = Component()
class Context:
    component = component
    occurrence = None
    def _scope(self, _data):
        return component, None
    def _proxy(self, entity, _occurrence):
        return entity
ctx = Context()
candidates = _reference_query_candidates_for_plan(ctx)
print(json.dumps([item.name for item in candidates]))
`
    ),
    ["Housing", "Bracket"]
  );
});

test("a root sketch name query enumerates the selected member without forwarding layers", async () => {
  const plan = cadReferenceQueryPlan(
    { filters: { name: "Target sketch" } },
    "sketch"
  );
  const prepared = preparePlan(plan);
  assertPayload(
    prepared.request.code,
    [
      "def _reference_query_scope_root",
      "sketches = component.sketches",
      "for index in range(sketches.count)",
      "sketches.item(index)",
      "_cad_context_proxy(ctx, sketches.item(index), occurrence)",
      'def _reference_query_candidates_for_plan(ctx: object) -> "list[adsk.core.Base]":',
      'def _reference_query_filter_values_for_plan(data: "JsonObject")',
      'def _reference_query_reasons_for_plan(entity: "adsk.core.Base", filters: "JsonObject")',
      "_reference_query_candidates_for_plan(ctx)",
      "_reference_query_filter_values_for_plan(data)",
      "_reference_query_reasons_for_plan(entity, filters)",
      "data.get('kind', \"sketch\")",
    ],
    [
      "def _reference_query_select",
      "def _reference_query_candidates_single",
      "def _reference_query_candidates_member",
      "def _cad_items(",
      "_CadItemCollection(Protocol",
      "_CadItemCo = TypeVar(",
      "list[_CadItem] | tuple[_CadItem, ...]",
      "def _reference_query_candidates_for_plan(ctx: object, data:",
      "def _reference_query_filter_values_for_plan(ctx:",
      "def _reference_query_reasons_for_plan(ctx:",
      "_reference_query_candidates_for_plan(ctx, data)",
      "_reference_query_filter_values_for_plan(ctx, data)",
      "_reference_query_reasons_for_plan(ctx, entity, filters)",
      "_target:",
    ]
  );
  await admission.check(admission.prepare(prepared.request.code));

  assert.deepEqual(
    runPayload(
      prepared.request.code,
      `
class Collection:
    def __init__(self, values):
        self.values = values
        self.count = len(values)
    def item(self, index):
        return self.values[index]
sketch = type("Sketch", (), {"name": "Target sketch", "isValid": True})()
component = type("Component", (), {
    "sketches": Collection([sketch]),
})()
class Context:
    component = component
    occurrence = None
    def assert_identity(self):
        return None
    def _proxy(self, entity, _occurrence):
        return entity
ctx = Context()
matches, result = _reference_query_query_for_plan(
    ctx, {"filters": {"name": "Target sketch"}})
resolved = _reference_query_resolve_for_plan(
    ctx, {"query": {"filters": {"name": "Target sketch"}}})
print(json.dumps([
    matches[0].name,
    resolved.name,
    result["success"],
    result["count"],
]))
`
    ),
    ["Target sketch", "Target sketch", true, 1]
  );
});

test("the generated resolver runs its selected candidates and predicates end to end", async () => {
  const prepared = prepare({
    kind: "body",
    filters: { name: "Housing" },
  });
  await admission.check(admission.prepare(prepared.request.code));
  assertPayload(
    prepared.request.code,
    [
      "def _reference_query_query_for_plan",
      "def _reference_query_resolve_for_plan",
      "def _reference_query_candidates_for_plan",
      "def _reference_query_filter_values_for_plan",
      "def _reference_query_reasons_for_plan",
    ],
    [
      "def _entity_query",
      "def _entity_candidates",
      "def _entity_describe",
      "def _entity_stats",
      "def _entity_group_rows",
      "def _reference_query_filter_radius_reasons",
      "def _entity_frame",
    ]
  );
  assert.deepEqual(
    runPayload(
      prepared.request.code,
      `
class Collection:
    def __init__(self, values):
        self.values = values
        self.count = len(values)
    def item(self, index):
        return self.values[index]
class Component:
    def __init__(self):
        self.bRepBodies = Collection([
            type("Body", (), {"name": "Housing", "isValid": True})(),
            type("Body", (), {"name": "Bracket", "isValid": True})(),
        ])
component = Component()
class Context:
    _entity_reference_depth = 0
    component = component
    occurrence = None
    def _scope(self, _data):
        return component, None
    def _proxy(self, entity, _occurrence):
        return entity
    def assert_identity(self):
        return None
ctx = Context()
resolved = _reference_query_resolve_for_plan(
    ctx, {"query": {"kind": "body", "filters": {"name": "Housing"}}})
print(json.dumps([resolved.name, ctx._entity_reference_depth]))
`
    ),
    ["Housing", 0]
  );
});

test("a query-only payload omits the unused reference-resolver wrapper", async () => {
  const plan = cadReferenceQueryPlan(
    {
      kind: "body",
      filters: { name: "Housing" },
    },
    undefined,
    false
  );
  assert.ok(!plan.roots.includes(plan.resolverSymbol));
  const method: CadMethodModule = {
    operation: "fixture.reference-query-plan",
    roots: plan.roots,
    conditions: {},
    definitions: plan.definitions,
    sources: plan.sources,
    typingSources: plan.typingSources,
    buildWrapper: () => `${cadReferenceQueryResolverSource(plan, false)}pass\n`,
  };
  const prepared = createCadRuntime({ sourceRoot, methods: [method] }).prepare({
    operation: method.operation,
    data: {},
    document,
    requestId: "reference-query-plan-query-only",
  });

  assertPayload(
    prepared.request.code,
    [
      "def _reference_query_query_for_plan",
      "def _reference_query_candidates_for_plan",
      "def _reference_query_reasons_for_plan",
    ],
    [
      "def _reference_query_resolve_for_plan",
      "def _entity_resolve_reference_impl",
    ]
  );
  await admission.check(admission.prepare(prepared.request.code));
  assert.deepEqual(
    runPayload(
      prepared.request.code,
      `
class Collection:
    def __init__(self, values):
        self.values = values
        self.count = len(values)
    def item(self, index):
        return self.values[index]
class Component:
    def __init__(self):
        self.bRepBodies = Collection([
            type("Body", (), {"name": "Housing", "isValid": True})(),
            type("Body", (), {"name": "Bracket", "isValid": True})(),
        ])
component = Component()
class Context:
    component = component
    occurrence = None
    def _scope(self, _data):
        return component, None
    def _proxy(self, entity, _occurrence):
        return entity
    def assert_identity(self):
        return None
ctx = Context()
matches, result = _reference_query_query_for_plan(
    ctx, {"kind": "body", "filters": {"name": "Housing"}})
print(json.dumps([matches[0].name, result["count"], result["success"]]))
`
    ),
    ["Housing", 1, true]
  );
});

test("a query-only component payload omits both resolver wrapper and root", async () => {
  const query = {
    kind: "component",
    filters: { name: "Fixture component" },
  };
  const plan = cadReferenceQueryPlan(query, undefined, false);
  const prepared = preparePlan(plan, [], false);

  assert.ok(!plan.roots.includes(plan.resolverSymbol));
  assertPayload(
    prepared.request.code,
    [
      "def _reference_query_query_for_plan",
      "def _component_global_candidates",
      "_component_query_identity(context)",
    ],
    [
      "def _reference_query_resolve_for_plan",
      "def _entity_resolve_reference_impl",
    ]
  );
  await admission.check(admission.prepare(prepared.request.code));
});

test("a query-only component scope keeps its required resolver root", async () => {
  const query = {
    kind: "component",
    scope: { component: { name: "Parent" } },
    filters: { name: "Parent" },
    expect: 1,
  };
  const plan = cadReferenceQueryPlan(query, undefined, false);

  assert.equal(plan.requiresReferenceResolution, true);
  assert.ok(plan.roots.includes(plan.resolverSymbol));
  const prepared = preparePlan(plan, [], false);

  assertPayload(
    prepared.request.code,
    [
      "def _entity_resolve_reference_impl",
      "def _component_scope(",
      "def _reference_query_query_for_plan",
    ],
    ["def _reference_query_resolve_for_plan"]
  );
  await admission.check(admission.prepare(prepared.request.code));
  assert.deepEqual(
    runPayload(
      prepared.request.code,
      `
class Component:
    def __init__(self, name):
        self.name = name
parent = Component("Parent")
class Context:
    root = parent
    design = object()
    def _scope(self, _scope):
        return parent, None
    def assert_identity(self):
        return None
ctx = Context()
matches, result = _reference_query_query_for_plan(
    ctx, {"kind": "component", "scope": {"component": {"name": "Parent"}},
          "filters": {"name": "Parent"}, "expect": 1})
print(json.dumps([matches[0].name, result["count"], result["success"]]))
`
    ),
    ["Parent", 1, true]
  );
});

test("each filter key selects its validators and predicates without the full query engine", async () => {
  const cases = [
    {
      key: "attributes",
      value: [{ group: "fixture", name: "tag", value: "one", owner: "native" }],
      present: [
        "_reference_query_filter_attributes",
        "_reference_query_filter_attributes_reasons",
      ],
      absent: [
        "_reference_query_filter_axis_reasons",
        "_reference_query_filter_bbox_reasons",
      ],
    },
    {
      key: "geometry",
      value: "cylinder",
      present: [
        "_reference_query_filter_geometry",
        "_reference_query_filter_geometry_reasons",
        "_ENTITY_GEOMETRY_CYLINDER",
      ],
      absent: ["_ENTITY_GEOMETRY_PLANE", "_ENTITY_GEOMETRY_SPHERE"],
    },
    {
      key: "radius",
      value: { min: "1 mm", max: "3 mm" },
      present: [
        "_reference_query_filter_nonnegative_interval",
        "_reference_query_filter_radius_reasons",
      ],
      absent: [
        "_reference_query_filter_length_reasons",
        "_reference_query_filter_axis_reasons",
      ],
    },
    {
      key: "length",
      value: { max: "5 mm" },
      present: [
        "_reference_query_filter_nonnegative_interval",
        "_reference_query_filter_length_reasons",
      ],
      absent: [
        "_reference_query_filter_radius_reasons",
        "_reference_query_filter_bbox_reasons",
      ],
    },
    {
      key: "axis",
      value: [0, 0, 1],
      present: [
        "_reference_query_filter_axis",
        "_reference_query_filter_axis_reasons",
      ],
      absent: [
        "_reference_query_filter_position_reasons",
        "_reference_query_filter_bbox_reasons",
        "def _entity_frame(",
        "def _entity_frame_target(",
        "def _entity_sketch_model_point(",
      ],
    },
    {
      key: "position",
      value: [0, 0, 0],
      present: [
        "_reference_query_filter_position",
        "_reference_query_filter_position_reasons",
      ],
      absent: [
        "_reference_query_filter_axis_reasons",
        "_reference_query_filter_adjacency_reasons",
      ],
    },
    {
      key: "bbox",
      value: { min: [0, 0, 0], max: [1, 1, 1] },
      present: [
        "_reference_query_filter_bbox",
        "_reference_query_filter_bbox_reasons",
      ],
      absent: [
        "_reference_query_filter_axis_reasons",
        "_reference_query_filter_level_reasons",
      ],
    },
    {
      key: "level",
      value: { axis: "z", value: { min: "1 mm", max: "3 mm" } },
      present: [
        "_reference_query_filter_level",
        "_reference_query_filter_level_reasons",
      ],
      absent: [
        "_reference_query_filter_axis_reasons",
        "_reference_query_filter_bbox_reasons",
      ],
    },
    {
      key: "adjacency",
      value: { kind: "face", filters: { name: "Inner" } },
      present: [
        "_reference_query_filter_adjacency_fields",
        "_reference_query_filter_adjacency_reasons",
        "_entity_neighbors",
        "_entity_name_reasons",
      ],
      absent: [
        "_entity_query",
        "_entity_describe",
        "_entity_candidates",
        "_entity_stats",
      ],
    },
  ] as const;

  for (const { key, value, present, absent } of cases) {
    const prepared = prepare({ kind: "edge", filters: { [key]: value } });
    for (const symbol of present)
      assert.ok(prepared.request.code.includes(symbol), `${key}: ${symbol}`);
    for (const symbol of absent)
      assert.equal(
        prepared.request.code.includes(symbol),
        false,
        `${key}: ${symbol}`
      );
    await admission.check(admission.prepare(prepared.request.code));
  }

  const axis = cadReferenceQueryPlan({
    kind: "edge",
    filters: { axis: [0, 0, 1] },
  });
  assert.equal(axis.defaultAngleTolerance, 0.00017453292519943296);
  assert.equal(
    axis.roots.includes("_reference_query_filter_angle_tolerance"),
    false
  );
  assert.equal(
    axis.roots.includes("_reference_query_filter_validate_tolerances"),
    false
  );

  const explicit = prepare({
    kind: "edge",
    filters: { name: "Edge", tolerance: "0 mm", angleTolerance: "0 deg" },
  });
  assert.ok(
    explicit.request.code.includes("def _reference_query_filter_tolerance")
  );
  assert.ok(
    explicit.request.code.includes(
      "def _reference_query_filter_angle_tolerance"
    )
  );
  assert.ok(
    explicit.request.code.includes(
      "def _reference_query_filter_validate_tolerances"
    )
  );
  await admission.check(admission.prepare(explicit.request.code));
});

test("adjacency references use the observed context resolver only when selected", async () => {
  const withoutRefs = prepare({
    kind: "edge",
    filters: {
      adjacency: { kind: "face", filters: { name: "Inner" } },
    },
  });
  assert.equal(
    withoutRefs.request.code.includes("def _reference_query_context_resolve"),
    false
  );
  assert.equal(withoutRefs.request.code.includes("result['refs'] ="), false);
  await admission.check(admission.prepare(withoutRefs.request.code));

  const withRefs = prepare({
    kind: "edge",
    filters: {
      adjacency: {
        kind: "face",
        filters: { name: "Inner" },
        refs: [{ name: "Front face" }],
      },
    },
  });
  assert.ok(
    withRefs.request.code.includes("def _reference_query_context_resolve")
  );
  assert.ok(
    withRefs.request.code.includes(
      "result['refs'] = [_reference_query_context_resolve"
    )
  );
  assert.equal(withRefs.request.code.includes("def _entity_query"), false);
  await admission.check(admission.prepare(withRefs.request.code));
  assert.deepEqual(
    runPayload(
      withRefs.request.code,
      `
target = object()
class Context:
    def resolve(self, ref, kind):
        assert ref == {"name": "Front face"}
        assert kind == "face"
        return target
normalized = _reference_query_filter_adjacency_for_plan(
    Context(), {
        "kind": "face",
        "filters": {"name": "Inner"},
        "refs": [{"name": "Front face"}],
    })
print(json.dumps([
    normalized["kind"],
    normalized["filters"]["name"],
    len(normalized["refs"]),
    normalized["refs"][0] is target,
]))
`
    ),
    ["face", "Inner", 1, true]
  );
});

test("an adjacency edge query ref inherits its kind during alias planning", async () => {
  const plans = cadObservedReferenceQueryPlans(
    {
      query: {
        kind: "edge",
        filters: {
          adjacency: {
            kind: "edge",
            filters: { name: "Adjacent" },
            refs: [{ query: { filters: { name: "Target edge" } } }],
          },
        },
      },
    },
    {}
  );
  const edgePlan = plans[1]!;
  assert.equal(edgePlan.queryKind, "edge");
  assert.equal(
    edgePlan.candidateSymbol,
    "_reference_query_topology_candidates"
  );

  const prepared = preparePlan(edgePlan);
  await admission.check(admission.prepare(prepared.request.code));
  assert.deepEqual(
    runPayload(
      prepared.request.code,
      `
class Collection:
    def __init__(self, values):
        self.values = values
        self.count = len(values)
    def item(self, index):
        return self.values[index]
edge = type("Edge", (), {"name": "Target edge", "isValid": True})()
body = type("Body", (), {"edges": Collection([edge])})()
component = type("Component", (), {
    "bRepBodies": Collection([body]),
})()
class Context:
    component = component
    occurrence = None
    def assert_identity(self):
        return None
    def _proxy(self, entity, _occurrence):
        return entity
ctx = Context()
_, result = _reference_query_query_for_plan(
    ctx, {"filters": {"name": "Target edge"}})
print(json.dumps([result["success"], result["count"], result["candidateCount"]]))
`
    ),
    [true, 1, 1]
  );
});

test("filter fragments preserve unit intervals, geometry, axis and spatial predicate behavior", () => {
  const radius = prepare({ filters: { radius: { min: "1 mm", max: "3 mm" } } });
  assert.deepEqual(
    runPayload(
      radius.request.code,
      `
from types import SimpleNamespace
ctx = SimpleNamespace(length=lambda value: float(value))
interval = _reference_query_filter_nonnegative_interval(
    ctx, {"min": "1", "max": "3"}, "radius")
print(json.dumps([
    interval,
    _reference_query_filter_radius_reasons(2, interval, 0),
    _reference_query_filter_radius_reasons(4, interval, 0),
]))
`
    ),
    [[1, 3], [], ["radius"]]
  );

  const geometry = prepare({ filters: { geometry: "cylinder" } });
  assert.ok(
    geometry.request.code.includes(
      "def _reference_query_filter_geometry_expected"
    )
  );
  assert.equal(
    geometry.request.code.includes("def _entity_geometry_filter"),
    false
  );
  assert.deepEqual(
    runPayload(
      geometry.request.code,
      `
allowed = _ENTITY_GEOMETRY_CYLINDER
normalized = _reference_query_filter_values_for_plan(
    {"filters": {"geometry": "cylinder"}})
print(json.dumps([
    normalized["geometry"],
    _reference_query_filter_geometry_reasons("Cylinder", allowed),
    _reference_query_filter_geometry_reasons("Plane", allowed),
]))
`
    ),
    ["cylinder", [], ["geometry"]]
  );
  assert.equal(
    runPayload(
      geometry.request.code,
      `
try:
    _reference_query_filter_values_for_plan(
        {"filters": {"geometry": "plane"}})
except ValueError as error:
    print(json.dumps(str(error)))
else:
    raise AssertionError("changed geometry capability was accepted")
`
    ),
    "Unsupported geometry type"
  );

  const axis = prepare({ filters: { axis: [0, 0, 2] } });
  assert.deepEqual(
    runPayload(
      axis.request.code,
      `
expected = _reference_query_filter_axis([0, 0, 2])
print(json.dumps([
    expected,
    _reference_query_filter_axis_reasons([0, 0, -4], expected, 0.001),
    _reference_query_filter_axis_reasons([1, 0, 0], expected, 0.001),
]))
`
    ),
    [[0, 0, 1], [], ["axis"]]
  );

  const spatial = prepare({
    filters: {
      position: [0, 0, 0],
      bbox: { min: [0, 0, 0], max: [2, 2, 2] },
      level: { axis: "z", value: 1 },
    },
  });
  assert.deepEqual(
    runPayload(
      spatial.request.code,
      `
box = {"min": [0, 0, 0], "max": [2, 2, 2]}
level = {"axis": "z", "value": (1, 1)}
print(json.dumps([
    _reference_query_filter_position_reasons(
        [0, 0, 0], [0, 0, 0], "Point3D", None, None, 0),
    _reference_query_filter_bbox_reasons(box, box, 0),
    _reference_query_filter_level_reasons(box, level, 0),
]))
`
    ),
    [[], [], []]
  );
});

test("a concrete edge spatial query uses only the context-frame bounds path", async () => {
  const plan = cadReferenceQueryPlan({
    kind: "edge",
    filters: {
      position: [1, 1, 1],
      bbox: { min: [0, 0, 0], max: [2, 2, 2] },
      level: { axis: "z", value: 1 },
    },
  });
  assert.equal(plan.frameValue, "context");
  const prepared = preparePlan(plan);
  assertPayload(
    prepared.request.code,
    [
      "def _reference_query_frame_matrix_for_plan",
      "def _reference_query_entity_bounds(",
      "def _reference_query_entity_position(",
    ],
    [
      "def _entity_frame(",
      "def _entity_frame_target(",
      "def _entity_sketch_model_point(",
      "def _reference_query_entity_bounds_sketch(",
      "def _reference_query_entity_bounds_profile(",
    ]
  );
  await admission.check(admission.prepare(prepared.request.code));
  assert.deepEqual(
    runPayload(
      prepared.request.code,
      `
from types import SimpleNamespace
entity = SimpleNamespace(
    objectType="adsk::fusion::BRepEdge",
    assemblyContext=None,
    isValid=True,
    boundingBox=SimpleNamespace(
        minPoint=SimpleNamespace(x=0, y=0, z=0),
        maxPoint=SimpleNamespace(x=2, y=2, z=2)),
    geometry=None,
)
ctx = object()
filters = {
    "position": [1, 1, 1],
    "bbox": {"min": [0, 0, 0], "max": [2, 2, 2]},
    "level": {"axis": "z", "at": "center", "value": (1, 1)},
}
print(json.dumps(_reference_query_reasons_for_plan(ctx, entity, filters)))
`
    ),
    []
  );
});

test("combined reference predicates match the historical offline query oracle", async () => {
  const filters = {
    name: "short",
    attributes: [
      {
        group: "coverage",
        name: "source",
        value: "query-readback",
        owner: "native",
      },
    ],
    geometry: "circle",
    radius: { min: "2 mm", max: "2 mm" },
    length: { min: "0.09 mm", max: "0.11 mm" },
    axis: [0, 0, 1],
    position: ["10 mm", "0 mm", "0 mm"],
    bbox: {
      min: ["0 mm", "0 mm", "0 mm"],
      max: ["20 mm", "10 mm", "10 mm"],
    },
    level: { axis: "z", value: "5 mm" },
    tolerance: "0 mm",
    angleTolerance: "0 deg",
  };
  const prepared = prepare({ kind: "edge", filters });
  await admission.check(admission.prepare(prepared.request.code));
  const oraclePath = JSON.stringify(
    path.resolve(sourceRoot, "tests/fixtures/entity-query-test.py")
  );
  const result = runPayload(
    prepared.request.code,
    `
import importlib.util
spec = importlib.util.spec_from_file_location("historical_oracle", ${oraclePath})
oracle = importlib.util.module_from_spec(spec)
spec.loader.exec_module(oracle)
context = oracle.Context()
context.short.attributes = oracle.Attributes()
context.short.attributes.values[("coverage", "source")] = oracle.Attribute(
    "coverage", "source", "query-readback")
row = context.describe(context.short)
row["boundingBox"] = {
    "min": [0, 0, 0], "max": [2, 1, 1], "units": "cm"}
raw = ${JSON.stringify(filters)}
planned = json.loads(json.dumps(raw))
historical = oracle.MODULE["_entity_filters"](context, raw)
expected = oracle.MODULE["_entity_reasons"](
    context, context.short, row, historical, "context")
actual = {
    "name": _entity_name_filter(planned["name"]),
    "attributes": _reference_query_filter_attributes(planned["attributes"]),
    "geometry": _reference_query_filter_geometry_expected(
        planned["geometry"], planned["geometry"]),
    "radius": _reference_query_filter_nonnegative_interval(
        context, planned["radius"], "radius"),
    "length": _reference_query_filter_nonnegative_interval(
        context, planned["length"], "length"),
    "axis": _reference_query_filter_axis(planned["axis"]),
    "position": _reference_query_filter_position(context, planned["position"]),
    "bbox": _reference_query_filter_bbox(context, planned["bbox"]),
    "level": _reference_query_filter_level(context, planned["level"]),
    "tolerance": _reference_query_filter_tolerance(context, planned["tolerance"]),
    "angleTolerance": _reference_query_filter_angle_tolerance(
        context, planned["angleTolerance"]),
}
geometry = row["geometry"]
box = row["boundingBox"]
actual_reasons = []
actual_reasons.extend(
    _entity_name_reasons(row.get("name"), actual["name"]))
actual_reasons.extend(
    _reference_query_filter_attributes_reasons(
        context.short, actual["attributes"]))
actual_reasons.extend(
    _reference_query_filter_geometry_reasons(
        geometry["type"], _ENTITY_GEOMETRY_CIRCLE))
actual_reasons.extend(
    _reference_query_filter_radius_reasons(
        geometry.get("radius"), actual["radius"], actual["tolerance"]))
actual_reasons.extend(
    _reference_query_filter_length_reasons(
        row.get("length"), actual["length"], actual["tolerance"]))
actual_reasons.extend(
    _reference_query_filter_axis_reasons(
        geometry.get("axis", geometry.get("normal", geometry.get("direction"))),
        actual["axis"], actual["angleTolerance"]))
actual_position = geometry.get(
    "origin", geometry.get("center", geometry.get(
        "xyz", geometry.get("startPoint"))))
actual_reasons.extend(
    _reference_query_filter_position_reasons(
        actual["position"], actual_position, geometry.get("type"),
        geometry.get("normal"), geometry.get("axis", geometry.get("direction")),
        actual["tolerance"]))
actual_reasons.extend(
    _reference_query_filter_bbox_reasons(
        box, actual["bbox"], actual["tolerance"]))
actual_reasons.extend(
    _reference_query_filter_level_reasons(
        box, actual["level"], actual["tolerance"]))
print(json.dumps({"historical": expected, "planned": actual_reasons}))
`
  );
  assert.deepEqual(result, { historical: [], planned: [] });

  const changedName = runPayload(
    prepared.request.code,
    `
actual = _entity_name_filter("missing")
print(json.dumps(_entity_name_reasons("short", actual)))
`
  );
  assert.deepEqual(changedName, ["name"]);
});

test("reference cardinality selects the exact count helper and filters stay separate from selection", () => {
  const exact = prepare({
    kind: "body",
    filters: { name: "Housing" },
    expect: 1,
    component: "Housing component",
  });
  const bounded = prepare({
    kind: "body",
    filters: { name: "Housing" },
    expect: { min: 1, max: 2 },
    scope: { feature: "Extrude1" },
  });
  assert.ok(exact.request.code.includes("def _entity_count_interval_exact"));
  assert.equal(
    exact.request.code.includes("def _entity_count_interval_bounds"),
    false
  );
  assert.ok(bounded.request.code.includes("def _entity_count_interval_bounds"));
  assert.equal(
    bounded.request.code.includes("def _entity_count_interval_exact"),
    false
  );
  assert.equal(exact.request.code.includes("def _entity_candidates"), false);
  assert.equal(exact.request.code.includes("def _entity_query"), false);
  assert.equal(
    cadReferenceQueryPlan({
      component: "Housing component",
      filters: { name: "Housing" },
    }).requiresReferenceResolution,
    true
  );
  assert.equal(
    cadReferenceQueryPlan({
      filters: { name: "Housing" },
    }).requiresReferenceResolution,
    false
  );
  assert.equal(
    cadReferenceQueryPlan({ frame: { datum: "Fixture datum" } })
      .requiresReferenceResolution,
    true
  );
  assert.equal(
    cadReferenceQueryPlan({ frame: "context" }).requiresReferenceResolution,
    false
  );

  const ordered = cadReferenceQueryPlan({
    filters: {
      adjacency: { kind: "face", filters: { name: "Inner" } },
      axis: [0, 0, 1],
      name: "Housing",
      attributes: [],
      tolerance: "0 mm",
    },
  });
  assert.deepEqual(ordered.filterKeys, [
    "attributes",
    "name",
    "tolerance",
    "axis",
    "adjacency",
  ]);
  assert.deepEqual(
    ordered.preFilterSteps.map(({ key }) => key),
    ["attributes", "name"]
  );
  assert.deepEqual(
    ordered.postFilterSteps.map(({ key }) => key),
    ["axis", "adjacency"]
  );
  assert.deepEqual(ordered.validationOrder, [
    "attributes",
    "name",
    "tolerance",
    "angleTolerance",
    "axis",
    "adjacency",
  ]);
  assert.deepEqual(ordered.predicateOrder, [
    "name",
    "attributes",
    "axis",
    "adjacency",
  ]);
});

test("component references reuse the component selector's concrete candidate and filter plan", async () => {
  const query = {
    kind: "component",
    instances: true,
    scope: { body: { query: { kind: "body", filters: { name: "Bracket" } } } },
    filters: { geometry: "cylinder", position: [0, 0, 0] },
  };
  const plan = cadReferenceQueryPlan(query);
  const selection = plan.componentSelection;
  assert.ok(selection);
  assert.equal(plan.roots.includes(selection.candidateSymbol), true);
  assert.equal(plan.roots.includes(selection.scopeSymbol), true);
  assert.equal(
    selection.candidateSymbol,
    "_component_target_instance_candidates"
  );
  assert.equal(selection.filterSteps[0]?.key, "geometry");
  assert.deepEqual(selection.filterSteps[0]?.geometryAllowed, ["cylinder"]);
  assert.equal(selection.filterSteps[1]?.key, "position");
  assert.equal(selection.requiresReferenceResolution, true);
  assert.deepEqual(plan.filterSteps, selection.filterSteps);
  assert.equal(plan.roots.includes("_entity_query"), false);
  assert.equal(
    plan.roots.includes("_reference_query_filter_adjacency_reasons"),
    false
  );

  const prepared = preparePlan(plan);
  assertPayload(
    prepared.request.code,
    [
      "def _component_target_instance_candidates",
      "def _component_scope_target",
      "def _component_position_reasons",
      "def _reference_query_query_for_plan",
      '_entity_geometry_filter(filters["geometry"], ("cylinder",))',
    ],
    [
      "def _entity_query",
      "def _entity_candidates",
      "def _entity_reasons",
      "def _reference_query_filter_adjacency_reasons",
      "_ENTITY_GEOMETRY_CYLINDER =",
    ]
  );
  await admission.check(admission.prepare(prepared.request.code));
});

test("observed alias queries add only discovered filter plans and missing snapshots fail closed", async () => {
  const reference = {
    query: {
      kind: "body",
      scope: { component: "bearingAlias" },
      filters: { name: "Bearing" },
    },
  };
  assert.throws(
    () => cadObservedReferenceQueryPlans(reference, {}),
    /requires observed aliases: bearingAlias/
  );

  const aliasTarget = {
    query: {
      kind: "body",
      filters: { radius: { min: "2 mm" } },
    },
  };
  const plans = cadObservedReferenceQueryPlans(reference, {
    bearingAlias: JSON.stringify(aliasTarget),
  });
  assert.deepEqual(
    plans.map(({ filterKeys }) => filterKeys),
    [["name"], ["radius"]]
  );
  assert.equal(
    plans[1]!.roots.includes("_reference_query_filter_radius_reasons"),
    true
  );
  assert.equal(
    plans[1]!.roots.includes("_reference_query_filter_adjacency_reasons"),
    false
  );
  const aliasPayload = preparePlan(plans[1]!);
  assert.ok(
    aliasPayload.request.code.includes(
      "def _reference_query_filter_radius_reasons"
    )
  );
  assert.equal(
    aliasPayload.request.code.includes(
      "def _reference_query_filter_adjacency_reasons"
    ),
    false
  );
  assert.equal(aliasPayload.request.code.includes("def _entity_query"), false);
  await admission.check(admission.prepare(aliasPayload.request.code));
});

test("unknown and nested-adjacency filters never widen to the full engine", () => {
  const unknown = prepare({
    filters: { name: "Housing", broadFallback: true },
  });
  assert.ok(
    unknown.request.code.includes("def _reference_query_filter_values_for_plan")
  );
  assert.equal(unknown.request.code.includes("def _entity_query"), false);
  assert.equal(
    runPayload(
      unknown.request.code,
      `
try:
    _reference_query_filter_values_for_plan(
        {"filters": {"name": "Housing", "broadFallback": True}})
except ValueError as error:
    print(json.dumps(str(error)))
else:
    raise AssertionError("unknown filter was accepted")
`
    ),
    "Missing inputs: []; unsupported inputs: ['broadFallback']"
  );

  const nested = prepare({
    filters: {
      adjacency: {
        kind: "face",
        filters: { adjacency: { kind: "edge" } },
      },
    },
  });
  assert.equal(nested.request.code.includes("def _entity_query"), false);
  assert.ok(
    nested.request.code.includes("def _reference_query_filter_adjacency_fields")
  );
});
