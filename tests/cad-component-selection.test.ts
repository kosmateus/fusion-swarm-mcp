import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import path from "node:path";
import test from "node:test";
import { createCadRuntime } from "../src/cad";
import type { JsonValue } from "../src/contracts";
import { cadComponentSelectionPlan } from "../src/cad/methods/shared/component-selection";
import { createPythonAdmission } from "../src/python";

const document = {
  creationId: "offline-component-selection",
  name: "Component selection",
};

const preparedCode = (
  query: JsonValue,
  body:
    | readonly string[]
    | ((
        plan: ReturnType<typeof cadComponentSelectionPlan>
      ) => readonly string[]),
  extraRoots: readonly string[] = []
) => {
  const plan = cadComponentSelectionPlan(query);
  const statements = typeof body === "function" ? body(plan) : body;
  const runtime = createCadRuntime({
    sourceRoot: process.cwd(),
    methods: [
      {
        operation: "fixture.component-selection",
        roots: [...plan.roots, ...extraRoots],
        conditions: {},
        definitions: plan.definitions,
        sources: plan.sources,
        typingSources: plan.typingSources,
        buildWrapper: () => [...statements, ""].join("\n"),
      },
    ],
  });
  return {
    plan,
    code: runtime.prepare({
      operation: "fixture.component-selection",
      data: query,
      document,
    }).request.code,
  };
};

const toleranceStatementsFor = (
  plan: ReturnType<typeof cadComponentSelectionPlan>,
  context = "context",
  filters = "filters"
): readonly string[] => {
  switch (plan.toleranceMode) {
    case "linear":
      return [
        `tolerance = _component_linear_tolerance(${context}, ${filters})`,
      ];
    case "angular":
      return [
        `angle_tolerance = _component_angular_tolerance(${context}, ${filters})`,
      ];
    case "both":
      return [
        `tolerance, angle_tolerance = _component_tolerance_values(${context}, ${filters})`,
      ];
    default:
      return [];
  }
};

const runPython = (code: string) =>
  spawnSync(
    "python3",
    [
      "-I",
      "-S",
      "-B",
      "-c",
      [
        "import sys, types",
        "adsk = types.ModuleType('adsk')",
        "adsk.__path__ = []",
        "adsk.core = types.ModuleType('adsk.core')",
        "adsk.fusion = types.ModuleType('adsk.fusion')",
        "sys.modules['adsk'] = adsk",
        "sys.modules['adsk.core'] = adsk.core",
        "sys.modules['adsk.fusion'] = adsk.fusion",
        code,
      ].join("\n"),
    ],
    { encoding: "utf8" }
  );

test("name-only component plan uses direct equality and exact count, not snapshots", async () => {
  const query = {
    kind: "component",
    filters: { name: "Source" },
    expect: 1,
  };
  const { plan, code } = preparedCode(query, (selection) => [
    "class Component:",
    "    def __init__(self, name: str) -> None: self.name = name",
    "class Collection:",
    "    def __init__(self, items: 'Sequence[Component]') -> None: self.items = list(items)",
    "    @property",
    "    def count(self) -> int: return len(self.items)",
    "    def item(self, index: int) -> Component: return self.items[index]",
    "class Design:",
    "    def __init__(self) -> None:",
    "        root = Component('root')",
    "        self.allComponents = Collection([root, Component('Source'), Component('Other')])",
    "class Context:",
    "    def __init__(self) -> None:",
    "        self.design = Design()",
    "        self.root = _cad_cast('adsk.fusion.Component', self.design.allComponents.item(0))",
    "    def assert_identity(self) -> None: return None",
    "    def resolve(self, ref: object, kind: 'str | None' = None) -> 'CadEntity': raise AssertionError('unexpected resolution')",
    "context = _cad_cast('_CadComponentSelectionContext', Context())",
    "query = _cad_cast('JsonObject', {'kind': 'component', 'filters': {'name': 'Source'}, 'expect': 1})",
    `expected = _component_query_fields(query, ${selection.expectSymbol}, 1)`,
    "filters = _component_filter_fields(query.get('filters', {}))",
    "normalized = _component_filter_values(filters, [('name', _entity_name_filter)])",
    ...toleranceStatementsFor(selection),
    "scope, component, occurrence = _component_scope_root(context)",
    "assert scope == {} and component is context.root and occurrence is None",
    "_component_query_identity(context)",
    "candidates = _component_global_candidates(context, component, occurrence)",
    ...(selection.directNameMatch
      ? [
          "matches = [entity for entity in candidates if getattr(entity, 'name', None) == normalized['name']]",
        ]
      : [
          "matches = _component_matches(candidates, [lambda entity: _entity_name_reasons(getattr(entity, 'name', None), _cad_cast('str', normalized['name']))])",
        ]),
    ...(selection.expectSymbol === "_entity_count_interval_exact"
      ? ["assert len(matches) == expected[0]"]
      : ["assert _entity_in(len(matches), expected)"]),
    "assert len(matches) == 1 and getattr(matches[0], 'name', None) == 'Source'",
    "_component_query_identity(context)",
    "print('COMPONENT_NAME_SELECTION_PASS')",
  ]);

  assert.equal(plan.candidateSymbol, "_component_global_candidates");
  assert.equal(plan.scopeSymbol, "_component_scope_root");
  assert.equal(plan.frameSymbol, undefined);
  assert.equal(plan.frameValue, undefined);
  assert.equal(plan.directNameMatch, true);
  assert.equal(plan.expectSymbol, "_entity_count_interval_exact");
  assert.equal(plan.toleranceMode, undefined);
  assert.ok(code.includes("class _CadComponentSelectionContext(Protocol):"));
  assert.equal(code.includes("class CadContext(Protocol):"), false);
  assert.deepEqual(plan.filterKeys, ["name"]);
  assert.equal(plan.filterSteps[0]?.predicateSymbol, undefined);
  assert.equal(plan.roots.includes("_component_tolerance_values"), false);
  assert.equal(plan.roots.includes("_component_linear_tolerance"), false);
  assert.equal(plan.roots.includes("_component_angular_tolerance"), false);
  for (const required of [
    "def _component_scope_root(",
    "def _component_global_candidates(",
    "def _component_filter_fields(",
    "def _component_filter_values(",
    "def _component_query_fields(",
    "def _component_query_identity(",
    "def _entity_name_filter(",
    "def _entity_count_interval_exact(",
    "for index in range(collection.count)",
    "collection.item(index)",
    "getattr(entity, 'name', None) == normalized['name']",
    "assert len(matches) == expected[0]",
  ]) {
    assert.ok(code.includes(required), required);
  }
  for (const excluded of [
    "def _component_scope(",
    "def _cad_context_scope(",
    "def _cad_context_entities(",
    "def _cad_items(",
    "def _component_matches(",
    "def _entity_name_reasons(",
    "def _entity_name_matches(",
    "def _entity_in(",
    "def _component_tolerance_values(",
    "def _component_linear_tolerance(",
    "def _component_angular_tolerance(",
    "def _component_query_frame(",
    "_component_query_frame(",
    "_component_tolerance_values(",
    "_component_linear_tolerance(",
    "_component_angular_tolerance(",
    "def _entities(",
    "unitsManager",
    "def length(",
    "def angle(",
    "isinstance(collection, (list, tuple))",
    "as _ComponentProtocol",
  ]) {
    assert.equal(code.includes(excluded), false, excluded);
  }
  assert.equal((code.match(/from typing import Protocol/g) ?? []).length, 1);
  assert.doesNotMatch(code, /^\s+def _scope\(/m);
  assert.doesNotMatch(code, /getattr\(ctx, ['"]_scope['"]\)/);
  for (const excluded of [
    "def _entity_query(",
    "def _entity_describe(",
    "def _entity_reasons(",
    "def _entity_group_rows(",
    "def _entity_stats(",
    "def _entity_filters(",
    "class _CadQueryContext",
    "def _entity_frame(",
    "def _entity_neighbors(",
    "def _component_bounds(",
    "def _component_bounds_in_frame(",
    "def _component_instance_candidates(",
    "def _component_target_single_candidate(",
    "def _component_target_instance_candidates(",
    "def _component_attribute_reasons(",
    "def _entity_geometry_filter(",
    "def _entity_stat_radius(",
    "def point(",
    "def ref(",
  ]) {
    assert.equal(code.includes(excluded), false, excluded);
  }

  const admission = createPythonAdmission({
    typingRoot: path.resolve("runtime/python/typing"),
  });
  await admission.check(admission.prepare(code));
  const execution = runPython(code);
  assert.equal(execution.status, 0, execution.stderr);
  assert.match(execution.stdout, /COMPONENT_NAME_SELECTION_PASS/);
});

test("candidate plan selects only the scope and instance path used by the query", async () => {
  const global = cadComponentSelectionPlan({ kind: "component" });
  const instances = cadComponentSelectionPlan({
    kind: "component",
    instances: true,
  });
  const scoped = cadComponentSelectionPlan({
    kind: "component",
    scope: { component: { name: "Part" } },
  });
  const targeted = cadComponentSelectionPlan({
    kind: "component",
    scope: { body: { name: "Body" } },
  });
  const targetedInstances = cadComponentSelectionPlan({
    kind: "component",
    scope: { body: { name: "Body" } },
    instances: true,
  });

  assert.equal(global.candidateSymbol, "_component_global_candidates");
  assert.equal(global.scopeSymbol, "_component_scope_root");
  assert.equal(instances.candidateSymbol, "_component_instance_candidates");
  assert.equal(scoped.candidateSymbol, "_component_scoped_candidate");
  assert.equal(scoped.scopeSymbol, "_component_scope");
  assert.equal(targeted.scopeSymbol, "_component_scope_target");
  assert.equal(targeted.candidateSymbol, "_component_target_single_candidate");
  assert.equal(
    targetedInstances.candidateSymbol,
    "_component_target_instance_candidates"
  );
  const targetSingleCode = preparedCode(
    { kind: "component", scope: { body: { name: "Body" } } },
    ["print('COMPONENT_TARGET_SINGLE')"]
  ).code;
  assert.match(targetSingleCode, /def _component_target_single_candidate\(/);
  assert.doesNotMatch(
    targetSingleCode,
    /def _component_target_instance_candidates\(/
  );
  assert.doesNotMatch(targetSingleCode, /root\.allOccurrences/);
  const targetInstancesCode = preparedCode(
    {
      kind: "component",
      scope: { body: { name: "Body" } },
      instances: true,
    },
    ["print('COMPONENT_TARGET_INSTANCES')"]
  ).code;
  assert.match(
    targetInstancesCode,
    /def _component_target_instance_candidates\(/
  );
  assert.doesNotMatch(
    targetInstancesCode,
    /def _component_target_single_candidate\(/
  );

  const admission = createPythonAdmission({
    typingRoot: path.resolve("runtime/python/typing"),
  });
  for (const query of [
    { kind: "component", instances: true },
    {
      kind: "component",
      scope: { body: { name: "Body" } },
    },
    {
      kind: "component",
      scope: { body: { name: "Body" } },
      instances: true,
    },
  ]) {
    const { code } = preparedCode(query, ["print('COMPONENT_CANDIDATE_PLAN')"]);
    await admission.check(admission.prepare(code));
  }
});

test("multi-filter reasons and interval expectations retain their generic paths", async () => {
  const multiFilter = preparedCode(
    {
      kind: "component",
      filters: {
        name: "Source",
        attributes: [{ group: "g", name: "k", value: "yes", owner: "native" }],
      },
      expect: 1,
    },
    (plan) => [
      "class Component:",
      "    def __init__(self, name: str, value: str) -> None: self.name, self.attributes = name, Attributes(value)",
      "class Attribute:",
      "    def __init__(self, value: str) -> None: self.value = value",
      "class Attributes:",
      "    def __init__(self, value: str) -> None: self.value = value",
      "    def itemByName(self, group: str, name: str) -> Attribute | None: return Attribute(self.value) if (group, name) == ('g', 'k') else None",
      "class Collection:",
      "    def __init__(self, items: 'Sequence[adsk.core.Base]') -> None: self.items = list(items)",
      "    @property",
      "    def count(self) -> int: return len(self.items)",
      "    def item(self, index: int) -> 'adsk.core.Base': return self.items[index]",
      "class Design:",
      "    def __init__(self, items: 'Sequence[adsk.core.Base]') -> None: self.allComponents = Collection(items)",
      "class Context:",
      "    def __init__(self) -> None:",
      "        self.root = _cad_cast('adsk.fusion.Component', Component('root', 'unused'))",
      "        self.design = Design(_cad_cast('Sequence[adsk.core.Base]', [self.root, Component('Source', 'yes'), Component('Other', 'yes'), Component('Source', 'no')]))",
      "    def assert_identity(self) -> None: return None",
      "mock = Context()",
      "context = _cad_cast('_CadComponentSelectionContext', mock)",
      "query = _cad_cast('JsonObject', {'kind': 'component', 'filters': {'name': 'Source', 'attributes': [{'group': 'g', 'name': 'k', 'value': 'yes', 'owner': 'native'}]}, 'expect': 1})",
      "expected = _component_query_fields(query, _entity_count_interval_exact, 1)",
      "filters = _component_filter_fields(query.get('filters', {}))",
      "normalized = _component_filter_values(filters, [('attributes', lambda value: _entity_attribute_filters(_cad_cast('JsonValue', value))), ('name', _entity_name_filter)])",
      ...toleranceStatementsFor(plan, "context", "filters"),
      "scope, component, occurrence = _component_scope_root(context)",
      "candidates = _component_global_candidates(context, component, occurrence)",
      "matches = _component_matches(candidates, [lambda entity: _component_attribute_reasons(entity, _cad_cast('Sequence[_EntityAttributePredicate]', normalized['attributes'])), lambda entity: _entity_name_reasons(getattr(entity, 'name', None), _cad_cast('str', normalized['name']))])",
      "assert len(matches) == expected[0] and [getattr(entity, 'name', None) for entity in matches] == ['Source']",
      "print('COMPONENT_MULTI_FILTER')",
    ]
  );
  assert.equal(multiFilter.plan.directNameMatch, undefined);
  assert.equal(multiFilter.plan.toleranceMode, undefined);
  assert.equal(
    multiFilter.plan.roots.includes("_component_tolerance_values"),
    false
  );
  assert.ok(multiFilter.plan.roots.includes("_component_matches"));
  assert.match(multiFilter.code, /def _component_matches\(/);
  assert.match(multiFilter.code, /def _component_attribute_reasons\(/);
  assert.match(multiFilter.code, /def _entity_name_reasons\(/);
  assert.doesNotMatch(multiFilter.code, /def _entity_in\(/);
  assert.doesNotMatch(multiFilter.code, /_component_tolerance_values\(/);
  assert.doesNotMatch(multiFilter.code, /def length\(/);
  assert.doesNotMatch(multiFilter.code, /def angle\(/);
  const admission = createPythonAdmission({
    typingRoot: path.resolve("runtime/python/typing"),
  });
  await admission.check(admission.prepare(multiFilter.code));
  const multiFilterExecution = runPython(multiFilter.code);
  assert.equal(multiFilterExecution.status, 0, multiFilterExecution.stderr);
  assert.match(multiFilterExecution.stdout, /COMPONENT_MULTI_FILTER/);

  const interval = preparedCode(
    {
      kind: "component",
      filters: { name: "Source" },
      expect: { min: 1 },
    },
    (plan) => [
      "class Component:",
      "    def __init__(self, name: str) -> None: self.name = name",
      "query = _cad_cast('JsonObject', {'kind': 'component', 'filters': {'name': 'Source'}, 'expect': {'min': 1}})",
      `expected = _component_query_fields(query, ${plan.expectSymbol}, 1)`,
      "filters = _component_filter_fields(query.get('filters', {}))",
      "normalized = _component_filter_values(filters, [('name', _entity_name_filter)])",
      "candidates = [Component('Source'), Component('Other')]",
      "matches = [entity for entity in candidates if getattr(entity, 'name', None) == normalized['name']]",
      "assert _entity_in(len(matches), expected)",
      "print('COMPONENT_INTERVAL_EXPECTATION_PASS')",
    ]
  );
  assert.equal(interval.plan.expectSymbol, "_entity_count_interval_min");
  assert.equal(interval.plan.directNameMatch, true);
  assert.ok(interval.plan.roots.includes("_entity_in"));
  assert.match(interval.code, /def _entity_in\(/);
  assert.match(interval.code, /def _entity_count_interval_min\(/);
  await admission.check(admission.prepare(interval.code));
  const intervalExecution = runPython(interval.code);
  assert.equal(intervalExecution.status, 0, intervalExecution.stderr);
  assert.match(intervalExecution.stdout, /COMPONENT_INTERVAL_EXPECTATION_PASS/);
});

test("component tolerance plans emit and execute only needed unit conversions", async () => {
  const cases = [
    {
      label: "explicit linear tolerance",
      query: { kind: "component", filters: { tolerance: "0.1 mm" } },
      mode: "linear",
      expectedCalls: ["0.1 mm"],
      resultAssertion: "assert tolerance == 0.25",
    },
    {
      label: "explicit angular tolerance",
      query: { kind: "component", filters: { angleTolerance: "5 deg" } },
      mode: "angular",
      expectedCalls: ["5 deg"],
      resultAssertion: "assert angle_tolerance == 0.5",
    },
    {
      label: "linear predicate default",
      query: {
        kind: "component",
        filters: { radius: { min: "1 cm" } },
      },
      mode: "linear",
      expectedCalls: ["0.001 mm", "1 cm"],
      resultAssertion: "assert tolerance == 0.25 and radius == (0.25, None)",
    },
    {
      label: "angular predicate default",
      query: { kind: "component", filters: { axis: [0, 0, 1] } },
      mode: "angular",
      expectedCalls: ["0.01 deg"],
      resultAssertion:
        "assert angle_tolerance == 0.5 and axis == [0.0, 0.0, 1.0]",
    },
    {
      label: "both explicit tolerances",
      query: {
        kind: "component",
        filters: { tolerance: "0.1 mm", angleTolerance: "5 deg" },
      },
      mode: "both",
      expectedCalls: ["0.1 mm", "5 deg"],
      resultAssertion: "assert tolerance == 0.25 and angle_tolerance == 0.5",
    },
  ] as const;
  const admission = createPythonAdmission({
    typingRoot: path.resolve("runtime/python/typing"),
  });

  for (const item of cases) {
    const prepared = preparedCode(item.query, (plan) => [
      "class Context:",
      "    def __init__(self) -> None: self.calls: list[object] = []",
      ...(plan.toleranceMode === "linear" || plan.toleranceMode === "both"
        ? [
            "    def length(self, expression: object) -> float:",
            "        self.calls.append(expression)",
            "        return -1.0 if expression == '-1 mm' else 0.25",
          ]
        : []),
      ...(plan.toleranceMode === "angular" || plan.toleranceMode === "both"
        ? [
            "    def angle(self, expression: object) -> float:",
            "        self.calls.append(expression)",
            "        return 2.0 if expression == '120 deg' else 0.5",
          ]
        : []),
      "mock = Context()",
      "context = _cad_cast('_CadComponentSelectionContext', mock)",
      `query = _cad_cast('JsonObject', ${JSON.stringify(item.query)})`,
      "filters = _component_filter_fields(query.get('filters', {}))",
      ...toleranceStatementsFor(plan),
      ...(item.label === "linear predicate default"
        ? [
            "radius = _component_nonnegative_interval(context, filters['radius'], 'radius')",
          ]
        : []),
      ...(item.label === "angular predicate default"
        ? ["axis = _cad_direction(filters['axis'])"]
        : []),
      `${item.resultAssertion}`,
      `assert mock.calls == ${JSON.stringify(item.expectedCalls)}`,
      `print(${JSON.stringify(`${item.label} PASS`)})`,
    ]);

    assert.equal(prepared.plan.toleranceMode, item.mode, item.label);
    const hasLinear = item.mode === "linear" || item.mode === "both";
    const hasAngular = item.mode === "angular" || item.mode === "both";
    const hasCombined = item.mode === "both";
    assert.equal(
      prepared.plan.roots.includes("_component_linear_tolerance"),
      item.mode === "linear",
      item.label
    );
    assert.equal(
      prepared.plan.roots.includes("_component_angular_tolerance"),
      item.mode === "angular",
      item.label
    );
    assert.equal(
      prepared.plan.roots.includes("_component_tolerance_values"),
      hasCombined,
      item.label
    );
    assert.equal(prepared.code.includes("def length("), hasLinear, item.label);
    assert.equal(prepared.code.includes("def angle("), hasAngular, item.label);
    assert.equal(prepared.code.includes("unitsManager"), false, item.label);
    await admission.check(admission.prepare(prepared.code));
    const execution = runPython(prepared.code);
    assert.equal(execution.status, 0, `${item.label}: ${execution.stderr}`);
    assert.match(execution.stdout, new RegExp(`${item.label} PASS`));
  }

  const invalid = preparedCode(
    {
      kind: "component",
      filters: { tolerance: "-1 mm", angleTolerance: "120 deg" },
    },
    (plan) => [
      "class Context:",
      "    def __init__(self) -> None: self.calls: list[object] = []",
      "    def length(self, expression: object) -> float: self.calls.append(expression); return -1.0",
      "    def angle(self, expression: object) -> float: self.calls.append(expression); return 2.0",
      "mock = Context()",
      "context = _cad_cast('_CadComponentSelectionContext', mock)",
      "filters = _component_filter_fields({'tolerance': '-1 mm', 'angleTolerance': '120 deg'})",
      ...toleranceStatementsFor(plan),
      "raise AssertionError('invalid tolerance values were accepted')",
    ]
  );
  assert.equal(invalid.plan.toleranceMode, "both");
  await admission.check(admission.prepare(invalid.code));
  const invalidRun = runPython(
    [
      "try:",
      ...invalid.code.split("\n").map((line) => `    ${line}`),
      "except ValueError as error:",
      "    assert str(error) == 'Tolerances must be nonnegative; angleTolerance must be at most 90 deg'",
      "    assert mock.calls == ['-1 mm', '120 deg']",
      "    print('EXPLICIT_TOLERANCE_VALIDATION_PASS')",
      "",
    ].join("\n")
  );
  assert.equal(invalidRun.status, 0, invalidRun.stderr);
  assert.match(invalidRun.stdout, /EXPLICIT_TOLERANCE_VALIDATION_PASS/);

  for (const item of [
    {
      query: { kind: "component", filters: { tolerance: "-1 mm" } },
      expectedCalls: ["-1 mm"],
      expectedMode: "linear",
      method: "length",
    },
    {
      query: { kind: "component", filters: { angleTolerance: "120 deg" } },
      expectedCalls: ["120 deg"],
      expectedMode: "angular",
      method: "angle",
    },
  ] as const) {
    const invalidSingle = preparedCode(item.query, (plan) => [
      "class Context:",
      "    def __init__(self) -> None: self.calls: list[object] = []",
      `    def ${item.method}(self, expression: object) -> float: self.calls.append(expression); return ${item.method === "length" ? "-1.0" : "2.0"}`,
      "mock = Context()",
      "context = _cad_cast('_CadComponentSelectionContext', mock)",
      `filters = _component_filter_fields(${JSON.stringify(item.query.filters)})`,
      ...toleranceStatementsFor(plan),
      "raise AssertionError('invalid tolerance value was accepted')",
    ]);
    assert.equal(invalidSingle.plan.toleranceMode, item.expectedMode);
    await admission.check(admission.prepare(invalidSingle.code));
    const execution = runPython(
      [
        "try:",
        ...invalidSingle.code.split("\n").map((line) => `    ${line}`),
        "except ValueError as error:",
        "    assert str(error) == 'Tolerances must be nonnegative; angleTolerance must be at most 90 deg'",
        `    assert mock.calls == ${JSON.stringify(item.expectedCalls)}`,
        "    print('SINGLE_TOLERANCE_VALIDATION_PASS')",
        "",
      ].join("\n")
    );
    assert.equal(execution.status, 0, execution.stderr);
    assert.match(execution.stdout, /SINGLE_TOLERANCE_VALIDATION_PASS/);
  }
});

test("an explicit empty scope keeps its validator and scope resolver", async () => {
  const query = { kind: "component", scope: {} };
  const { plan, code } = preparedCode(query, [
    "class Component: pass",
    "component = Component()",
    "class Context:",
    "    root = component",
    "    def assert_identity(self) -> None: return None",
    "    def _scope(self, data: 'JsonObject'):",
    "        assert data == {}",
    "        return component, None",
    "    def length(self, expression: object) -> float: return 0.001",
    "    def angle(self, expression: object) -> float: return 0.01",
    "context = _cad_cast('_CadComponentSelectionContext', Context())",
    "query = _cad_cast('JsonObject', {'kind': 'component', 'scope': {}})",
    "scope, resolved, occurrence = _component_scope(context, query)",
    "assert scope == {} and resolved is component and occurrence is None",
    "print('EXPLICIT_EMPTY_SCOPE_VALIDATED')",
  ]);

  assert.equal(plan.scopeSymbol, "_component_scope");
  assert.match(code, /def _component_scope\(/);
  assert.match(code, /def _cad_context_scope\(/);
  const admission = createPythonAdmission({
    typingRoot: path.resolve("runtime/python/typing"),
  });
  await admission.check(admission.prepare(code));
  const execution = runPython(code);
  assert.equal(execution.status, 0, execution.stderr);
  assert.match(execution.stdout, /EXPLICIT_EMPTY_SCOPE_VALIDATED/);
});

test("frame and nested-adjacency plans select only concrete resolver capabilities", async () => {
  const defaultContextFrame = preparedCode(
    {
      kind: "component",
      filters: {
        bbox: {
          min: ["0 cm", "0 cm", "0 cm"],
          max: ["1 cm", "1 cm", "1 cm"],
        },
      },
    },
    ["print('DEFAULT_CONTEXT_FRAME')"]
  );
  assert.equal(defaultContextFrame.plan.frameSymbol, undefined);
  assert.equal(defaultContextFrame.plan.frameValue, "context");
  assert.equal(defaultContextFrame.plan.boundsSymbol, "_component_bounds");
  assert.match(defaultContextFrame.code, /def _component_bounds\(/);
  assert.doesNotMatch(defaultContextFrame.code, /def _component_query_frame\(/);

  const rootFrame = preparedCode(
    {
      kind: "component",
      frame: "root",
      filters: {
        bbox: {
          min: ["0 cm", "0 cm", "0 cm"],
          max: ["1 cm", "1 cm", "1 cm"],
        },
      },
    },
    ["print('ROOT_FRAME_PLAN')"]
  );
  assert.equal(rootFrame.plan.boundsSymbol, "_component_bounds_in_root_frame");
  assert.match(rootFrame.code, /def _component_bounds_in_root_frame\(/);
  assert.doesNotMatch(rootFrame.code, /def _entity_frame\(/);
  assert.doesNotMatch(rootFrame.code, /def _entity_describe\(/);

  const datumFrame = preparedCode(
    {
      kind: "component",
      frame: { component: { name: "Part" }, datum: "origin" },
      filters: {
        bbox: {
          min: ["0 cm", "0 cm", "0 cm"],
          max: ["1 cm", "1 cm", "1 cm"],
        },
      },
    },
    ["print('DATUM_FRAME_PLAN')"]
  );
  assert.equal(
    datumFrame.plan.frameTargetSymbol,
    "_component_frame_datum_target"
  );
  assert.equal(
    datumFrame.plan.boundsSymbol,
    "_component_bounds_in_target_frame"
  );
  assert.match(datumFrame.code, /def _component_bounds_in_target_frame\(/);
  assert.match(datumFrame.code, /def _component_frame_datum_target\(/);
  assert.doesNotMatch(datumFrame.code, /def _component_frame_sketch_target\(/);
  assert.doesNotMatch(datumFrame.code, /def _entity_frame_target\(/);

  const sketchFrame = preparedCode(
    { kind: "component", frame: { sketch: { name: "Sketch" } } },
    ["print('SKETCH_FRAME_PLAN')"]
  );
  assert.equal(
    sketchFrame.plan.frameTargetSymbol,
    "_component_frame_sketch_target"
  );
  assert.match(sketchFrame.code, /def _component_frame_sketch_target\(/);
  assert.doesNotMatch(sketchFrame.code, /def _component_frame_datum_target\(/);
  assert.doesNotMatch(sketchFrame.code, /def _entity_frame_target\(/);

  const invalidFrame = preparedCode(
    { kind: "component", frame: "unknown" },
    (plan) => [
      "query = _cad_cast('JsonObject', {'kind': 'component', 'frame': 'unknown'})",
      `frame = ${plan.frameSymbol}(query)`,
      "try:",
      "    _component_frame_invalid_name(_cad_cast('_CadComponentSelectionContext', object()), frame)",
      "except ValueError as error:",
      "    assert str(error) == 'frame must be context, component, root, or a frame descriptor'",
      "else:",
      "    raise AssertionError('invalid explicit frame accepted')",
      "print('INVALID_FRAME_REJECTED')",
    ]
  );
  assert.equal(
    invalidFrame.plan.frameTargetSymbol,
    "_component_frame_invalid_name"
  );
  assert.equal(invalidFrame.plan.frameSymbol, "_component_query_frame");
  assert.match(invalidFrame.code, /def _component_frame_invalid_name\(/);
  assert.match(invalidFrame.code, /def _component_query_frame\(/);
  assert.doesNotMatch(invalidFrame.code, /def _entity_frame_target\(/);

  const adjacencyWithoutRefs = preparedCode(
    {
      kind: "component",
      filters: { adjacency: { kind: "body", expect: 0 } },
    },
    ["print('ADJACENCY_WITHOUT_REFS_PLAN')"]
  );
  assert.equal(adjacencyWithoutRefs.plan.toleranceMode, undefined);
  assert.equal(
    adjacencyWithoutRefs.plan.roots.includes("_component_tolerance_values"),
    false
  );
  assert.match(adjacencyWithoutRefs.code, /def _component_tolerance_values\(/);
  assert.match(
    adjacencyWithoutRefs.code,
    /def length\(self, expression: object\)/
  );
  assert.match(
    adjacencyWithoutRefs.code,
    /def angle\(self, expression: object\)/
  );
  assert.doesNotMatch(
    adjacencyWithoutRefs.code,
    /_component_tolerance_values\(context, filters\)/
  );
  assert.match(
    adjacencyWithoutRefs.code,
    /def _component_adjacency_filter_without_refs\(/
  );
  assert.doesNotMatch(
    adjacencyWithoutRefs.code,
    /def _component_adjacency_filter\(/
  );
  assert.doesNotMatch(adjacencyWithoutRefs.code, /ctx\.resolve\(/);
  assert.doesNotMatch(
    adjacencyWithoutRefs.code,
    /def _component_attribute_context_validate\(/
  );
  assert.doesNotMatch(adjacencyWithoutRefs.code, /class _CadAttributes\(/);

  const adjacencyWithRefs = preparedCode(
    {
      kind: "component",
      filters: {
        adjacency: {
          kind: "body",
          refs: [{ name: "Body" }],
        },
      },
    },
    ["print('ADJACENCY_WITH_REFS_PLAN')"]
  );
  assert.match(adjacencyWithRefs.code, /def _component_adjacency_filter\(/);
  assert.doesNotMatch(
    adjacencyWithRefs.code,
    /def _component_adjacency_filter_without_refs\(/
  );
  assert.match(adjacencyWithRefs.code, /def resolve\(/);

  const admission = createPythonAdmission({
    typingRoot: path.resolve("runtime/python/typing"),
  });
  await admission.check(admission.prepare(defaultContextFrame.code));
  await admission.check(admission.prepare(rootFrame.code));
  await admission.check(admission.prepare(datumFrame.code));
  await admission.check(admission.prepare(sketchFrame.code));
  await admission.check(admission.prepare(invalidFrame.code));
  await admission.check(admission.prepare(adjacencyWithoutRefs.code));
  await admission.check(admission.prepare(adjacencyWithRefs.code));
  const invalidFrameExecution = runPython(invalidFrame.code);
  assert.equal(invalidFrameExecution.status, 0, invalidFrameExecution.stderr);
  assert.match(invalidFrameExecution.stdout, /INVALID_FRAME_REJECTED/);
});

test("specialized component frame targets match the frozen resolver", () => {
  const cases = [
    {
      query: {
        kind: "component",
        frame: { component: { name: "Part" } },
      },
      resolver: "_component_frame_scope_target",
    },
    {
      query: {
        kind: "component",
        frame: { component: { name: "Part" }, datum: "origin" },
      },
      resolver: "_component_frame_datum_target",
    },
    {
      query: {
        kind: "component",
        frame: { sketch: { name: "Sketch" } },
      },
      resolver: "_component_frame_sketch_target",
    },
  ] as const;

  for (const { query, resolver } of cases) {
    const { code } = preparedCode(
      query,
      [
        "import json",
        "class Point3D:",
        "    def __init__(self, x: float, y: float, z: float) -> None:",
        "        self.x, self.y, self.z = x, y, z",
        "    @staticmethod",
        "    def create(x: float, y: float, z: float): return Point3D(x, y, z)",
        "adsk.core.Point3D = Point3D",
        "class Attribute:",
        "    value = json.dumps({'matrix': [1, 0, 0, 2, 0, 1, 0, 3, 0, 0, 1, 4, 0, 0, 0, 1]})",
        "class Attributes:",
        "    def itemByName(self, _group: str, _name: str): return Attribute()",
        "class Component:",
        "    name = 'Part'",
        "    objectType = 'adsk::fusion::Component'",
        "    attributes = Attributes()",
        "component = Component()",
        "class Sketch:",
        "    name = 'Sketch'",
        "    objectType = 'adsk::fusion::Sketch'",
        "    nativeObject = None",
        "    parentComponent = component",
        "    def sketchToModelSpace(self, point: Point3D):",
        "        return Point3D(point.x + 1, point.y + 2, point.z + 3)",
        "sketch = Sketch()",
        "class Context:",
        "    root = component",
        "    def assert_identity(self) -> None: return None",
        "    def _scope(self, _data: 'JsonObject'): return component, None",
        "    def resolve(self, _ref: object, _kind: 'str | None' = None): return sketch",
        "    def ref(self, entity: object): return {'name': getattr(entity, 'name', 'Part')}",
        "context = _cad_cast('_CadComponentSelectionContext', Context())",
        `query = _cad_cast('JsonObject', json.loads(${JSON.stringify(JSON.stringify(query))}))`,
        "frame = _component_query_frame(query)",
        "_component_query_identity(context)",
        `selected = ${resolver}(context, frame)`,
        "frozen = _entity_frame_target(context, frame)",
        "assert selected == frozen[:3]",
        "print('COMPONENT_FRAME_MATCHES_FROZEN')",
      ],
      ["_entity_frame_target"]
    );
    const execution = runPython(code);
    assert.equal(execution.status, 0, execution.stderr);
    assert.match(execution.stdout, /COMPONENT_FRAME_MATCHES_FROZEN/);
  }
});

test("component candidates match frozen global, scoped, and instance paths", () => {
  const cases = [
    {
      query: { kind: "component" },
      selector: "_component_global_candidates",
      expected: ["root", "Part", "Other"],
    },
    {
      query: {
        kind: "component",
        scope: { component: { name: "Part" } },
      },
      selector: "_component_scoped_candidate",
      expected: ["Part"],
    },
    {
      query: {
        kind: "component",
        scope: { component: { name: "Part" } },
        instances: true,
      },
      selector: "_component_instance_candidates",
      expected: ["Part"],
    },
    {
      query: {
        kind: "component",
        scope: {
          component: { name: "Part" },
          occurrence: { name: "root+Part:1" },
        },
      },
      selector: "_component_scoped_candidate",
      expected: ["Part"],
    },
    {
      query: {
        kind: "component",
        scope: {
          component: { name: "Part" },
          occurrence: { name: "root+Part:1" },
        },
        instances: true,
      },
      selector: "_component_instance_candidates",
      expected: ["Part", "Sub"],
    },
  ] as const;

  for (const { query, selector, expected } of cases) {
    const input = JSON.stringify(query);
    const selection =
      selector === "_component_scoped_candidate"
        ? "_component_scoped_candidate(component)"
        : `${selector}(context, component, occurrence)`;
    const { plan, code } = preparedCode(
      query,
      (plan) => [
        "import json",
        "class Component:",
        "    def __init__(self, name: str) -> None:",
        "        self.name = name",
        "        self.objectType = 'adsk::fusion::Component'",
        "class Occurrence:",
        "    def __init__(self, path: str, component: Component) -> None:",
        "        self.fullPathName = path",
        "        self.component = component",
        "root = Component('root')",
        "part = Component('Part')",
        "other = Component('Other')",
        "sub = Component('Sub')",
        "partOccurrence = Occurrence('root+Part:1', part)",
        "subOccurrence = Occurrence('root+Part:1+Sub:1', sub)",
        "otherOccurrence = Occurrence('root+Part:2', part)",
        "root.allOccurrences = [partOccurrence, subOccurrence, otherOccurrence]",
        "class Collection:",
        "    def __init__(self, items: 'Sequence[Component]') -> None: self.items = items",
        "    @property",
        "    def count(self) -> int: return len(self.items)",
        "    def item(self, index: int) -> Component: return self.items[index]",
        "class Design:",
        "    def __init__(self, items: 'Sequence[Component]') -> None:",
        "        self.allComponents = Collection(items)",
        "class Context:",
        "    def __init__(self) -> None:",
        "        self.root = root",
        "        self.components = [root, part, other]",
        "        self.design = Design(self.components)",
        "    def _scope(self, data: 'JsonObject') -> 'tuple[adsk.fusion.Component, adsk.fusion.Occurrence | None]':",
        "        reference = data.get('component')",
        "        name = reference.get('name') if isinstance(reference, dict) else reference",
        "        occurrence_ref = data.get('occurrence')",
        "        path = occurrence_ref.get('name') if isinstance(occurrence_ref, dict) else occurrence_ref",
        "        occurrence = {'root+Part:1': partOccurrence}.get(path)",
        "        return ({'Part': part, 'Other': other}.get(name, root), occurrence)",
        "    def _entities(self, kind: 'str | None', component: 'adsk.fusion.Component | None' = None, occurrence: 'adsk.fusion.Occurrence | None' = None) -> 'Sequence[CadEntity]':",
        "        assert kind == 'component'",
        "        return self.components",
        "    def resolve(self, ref: object, kind: 'str | None' = None) -> 'CadEntity': raise AssertionError('unexpected resolution')",
        "context = _cad_cast('_CadComponentSelectionContext', Context())",
        `query = _cad_cast('JsonObject', json.loads(${JSON.stringify(input)}))`,
        plan.scopeSymbol === "_component_scope_root"
          ? `scope, component, occurrence = ${plan.scopeSymbol}(context)`
          : `scope, component, occurrence = ${plan.scopeSymbol}(context, query)`,
        `selected = ${selection}`,
        "frozen = _entity_candidates(context, query)",
        `assert [entity.name for entity in selected] == ${JSON.stringify(expected)}`,
        "assert selected == frozen",
        "print('COMPONENT_CANDIDATES_MATCH_FROZEN')",
      ],
      ["_entity_candidates"]
    );
    assert.equal(plan.candidateSymbol, selector);
    const execution = runPython(code);
    assert.equal(execution.status, 0, execution.stderr);
    assert.match(execution.stdout, /COMPONENT_CANDIDATES_MATCH_FROZEN/);
  }
});

test("component target scopes match frozen body and feature handling", () => {
  const cases = [
    {
      query: { kind: "component", scope: { body: { name: "Body" } } },
      selector: "_component_target_single_candidate",
    },
    {
      query: { kind: "component", scope: { feature: { name: "Feature" } } },
      selector: "_component_target_single_candidate",
    },
    {
      query: {
        kind: "component",
        scope: { body: { name: "Body" } },
        instances: true,
      },
      selector: "_component_target_instance_candidates",
    },
  ] as const;

  for (const { query, selector } of cases) {
    const input = JSON.stringify(query);
    const targetCandidate =
      selector === "_component_target_single_candidate"
        ? "_component_target_single_candidate(component, occurrence, target)"
        : "_component_target_instance_candidates(context, component, occurrence, target)";
    const { plan, code } = preparedCode(
      query,
      [
        "import json",
        "class Component:",
        "    name = 'Part'",
        "    objectType = 'adsk::fusion::Component'",
        "class Target:",
        "    def __init__(self, name: str, object_type: str, component: Component) -> None:",
        "        self.name = name",
        "        self.objectType = object_type",
        "        self.parentComponent = component",
        "        self.nativeObject = None",
        "        self.assemblyContext = None",
        "class Occurrence:",
        "    def __init__(self, path: str, component: Component) -> None:",
        "        self.fullPathName = path",
        "        self.component = component",
        "root = Component()",
        "root.name = 'root'",
        "part = Component()",
        "part.allOccurrences = []",
        "body = Target('Body', 'adsk::fusion::BRepBody', part)",
        "feature = Target('Feature', 'adsk::fusion::ExtrudeFeature', part)",
        "occurrences = [Occurrence('root+Part:1', part)]",
        "root.allOccurrences = occurrences",
        "class Context:",
        "    def __init__(self) -> None:",
        "        self.root = root",
        "    def _scope(self, _data: 'JsonObject'): return part, None",
        "    def resolve(self, _reference: object, kind: 'str | None' = None):",
        "        return body if kind == 'body' else feature",
        "context = _cad_cast('_CadComponentSelectionContext', Context())",
        `query = _cad_cast('JsonObject', json.loads(${JSON.stringify(input)}))`,
        "def capture(call):",
        "    try:",
        "        return ('ok', call())",
        "    except ValueError as error:",
        "        return ('ValueError', str(error))",
        "scope, component, occurrence, target = _component_scope_target(context, query)",
        `selected = capture(lambda: ${targetCandidate})`,
        "frozen = capture(lambda: _entity_candidates(context, query))",
        "assert selected == frozen",
        "print('COMPONENT_TARGET_MATCHES_FROZEN')",
      ],
      ["_entity_candidates"]
    );
    assert.equal(plan.candidateSymbol, selector);
    const execution = runPython(code);
    assert.equal(execution.status, 0, execution.stderr);
    assert.match(execution.stdout, /COMPONENT_TARGET_MATCHES_FROZEN/);
  }
});

test("component query prefix preserves frozen validation errors and ordering", () => {
  const cases = [
    {
      kind: "component",
      schemaVersion: 2,
      instances: "invalid",
      expect: -1,
    },
    {
      kind: "component",
      schemaVersion: 1,
      instances: "invalid",
      expect: -1,
    },
    { kind: "component", unique: true, expect: 0 },
    { kind: "component", unique: "invalid", expect: 0 },
    { kind: "component", unexpected: true },
    { kind: "component", expect: { min: 2, max: 1 } },
    { kind: "component", expect: {} },
  ];
  const { code } = preparedCode(
    { kind: "component", expect: { min: 0 } },
    [
      "import json",
      "def capture(call):",
      "    try:",
      "        return ('ok', call())",
      "    except Exception as error:",
      "        return (type(error).__name__, str(error))",
      "context = _cad_cast('_CadComponentSelectionContext', object())",
      `queries = json.loads(${JSON.stringify(JSON.stringify(cases))})`,
      "for query in queries:",
      "    selected = capture(lambda: _component_query_fields(query, _entity_count_interval, 1 if query.get('unique') else {'min': 0}))",
      "    frozen = capture(lambda: _entity_query(context, query))",
      "    assert selected == frozen, (query, selected, frozen)",
      "print('COMPONENT_QUERY_VALIDATION_MATCHES_FROZEN')",
    ],
    [
      "_entity_count_interval",
      "_entity_count_interval_exact",
      "_entity_count_interval_min",
      "_entity_count_interval_max",
      "_entity_count_interval_bounds",
      "_entity_query",
    ]
  );
  const execution = runPython(code);
  assert.equal(execution.status, 0, execution.stderr);
  assert.match(execution.stdout, /COMPONENT_QUERY_VALIDATION_MATCHES_FROZEN/);
});

test("selected component filter normalization and reasons match the frozen oracle", async () => {
  const query = {
    kind: "component",
    filters: {
      attributes: [
        { group: "fixture", name: "tag", value: "keep", owner: "native" },
      ],
      name: "Source",
      geometry: "plane",
      tolerance: "0.1 mm",
      angleTolerance: "10 deg",
      radius: { min: "1 cm", max: "3 cm" },
      length: "2 cm",
      axis: [0, 0, 2],
      position: ["0 cm", "0 cm", "0 cm"],
      bbox: {
        min: ["-2 cm", "-2 cm", "-2 cm"],
        max: ["2 cm", "2 cm", "2 cm"],
      },
      level: {
        axis: "z",
        value: { min: "-1 cm", max: "1 cm" },
        at: "center",
      },
      adjacency: {
        kind: "body",
        filters: { name: "Neighbor" },
        expect: { min: 0 },
      },
    },
  };
  const queryJson = JSON.stringify(query);
  const minimalPlan = preparedCode(query, [
    "print('COMPONENT_FILTER_MINIMUM')",
  ]);
  const geometryStep = minimalPlan.plan.filterSteps.find(
    ({ key }) => key === "geometry"
  );
  assert.deepEqual(geometryStep?.geometryAllowed, ["plane"]);
  assert.match(minimalPlan.code, /_ENTITY_GEOMETRY_PLANE =/);
  assert.doesNotMatch(minimalPlan.code, /_ENTITY_GEOMETRY_CYLINDER =/);
  const invalidGeometryPlan = cadComponentSelectionPlan({
    kind: "component",
    filters: { geometry: "unsupported" },
  });
  const invalidGeometryStep = invalidGeometryPlan.filterSteps.find(
    ({ key }) => key === "geometry"
  );
  assert.deepEqual(invalidGeometryStep?.geometryAllowed, []);
  assert.equal(
    invalidGeometryStep?.geometrySymbol,
    "_COMPONENT_GEOMETRY_INVALID"
  );
  const { code } = preparedCode(
    query,
    [
      "import json",
      "class Point:",
      "    def __init__(self, x: float, y: float, z: float) -> None:",
      "        self.x, self.y, self.z = x, y, z",
      "class BoundingBox:",
      "    minPoint = Point(-1.0, -1.0, -1.0)",
      "    maxPoint = Point(1.0, 1.0, 1.0)",
      "class Attribute:",
      "    value = 'keep'",
      "class Attributes:",
      "    def itemByName(self, group: str, name: str):",
      "        return Attribute() if (group, name) == ('fixture', 'tag') else None",
      "class Component:",
      "    name = 'Source'",
      "    objectType = 'adsk::fusion::Component'",
      "    boundingBox = BoundingBox()",
      "    attributes = Attributes()",
      "class Context:",
      "    def length(self, expression: object) -> float:",
      "        amount, units = str(expression).split()",
      "        return float(amount) * {'mm': 0.1, 'cm': 1.0}[units]",
      "    def angle(self, expression: object) -> float:",
      "        amount, units = str(expression).split()",
      "        return float(amount) * (0.017453292519943295 if units == 'deg' else 1.0)",
      "    def point(self, coordinates: object) -> Point:",
      "        values = _cad_cast('list[object]', coordinates)",
      "        return Point(*(self.length(value) for value in values))",
      "    def _proxy(self, entity: 'adsk.core.Base', occurrence: 'adsk.fusion.Occurrence | None'): return entity",
      "context = _cad_cast('_CadComponentSelectionContext', Context())",
      "component = _cad_cast('adsk.core.Base', Component())",
      `query = _cad_cast('JsonObject', json.loads(${JSON.stringify(queryJson)}))`,
      "raw = _component_filter_fields(query['filters'])",
      "pre = _component_filter_values(raw, [",
      "    ('attributes', _entity_attribute_filters),",
      "    ('name', _entity_name_filter),",
      `    ('geometry', lambda value: _entity_geometry_filter(value, ${JSON.stringify(geometryStep?.geometryAllowed)})),`,
      "])",
      "tolerance, angle_tolerance = _component_tolerance_values(context, raw)",
      "post = _component_filter_values(raw, [",
      "    ('radius', lambda value: _component_nonnegative_interval(context, value, 'radius')),",
      "    ('length', lambda value: _component_nonnegative_interval(context, value, 'length')),",
      "    ('axis', _cad_direction),",
      "    ('position', lambda value: _component_position_filter(context, value)),",
      "    ('bbox', lambda value: _component_bbox_filter(context, value)),",
      "    ('level', lambda value: _component_level_filter(context, value)),",
      "    ('adjacency', lambda value: _component_adjacency_filter(context, value, [('name', _entity_name_filter)], [], _entity_count_interval_min)),",
      "])",
      "selected_filters = {**pre, **post, 'tolerance': tolerance, 'angleTolerance': angle_tolerance}",
      "_component_attribute_context_validate(selected_filters)",
      "frozen_filters = _entity_filters(context, query['filters'])",
      "assert selected_filters == frozen_filters",
      "bounds = _component_bounds(component)",
      "selected_reasons = []",
      "selected_reasons.extend(_component_attribute_reasons(component, selected_filters['attributes']))",
      "selected_reasons.extend(_entity_name_reasons(component.name, selected_filters['name']))",
      "selected_reasons.extend(_component_reason(component, 'geometry'))",
      "selected_reasons.extend(_component_reason(component, 'radius'))",
      "selected_reasons.extend(_component_reason(component, 'length'))",
      "selected_reasons.extend(_component_reason(component, 'axis'))",
      "selected_reasons.extend(_component_position_reasons(selected_filters['position'], bounds, tolerance))",
      "selected_reasons.extend(_component_bbox_reasons(selected_filters['bbox'], bounds, tolerance))",
      "selected_reasons.extend(_component_level_reasons(selected_filters['level'], bounds, tolerance))",
      "selected_reasons.extend(_component_adjacency_reasons(component, selected_filters['adjacency']))",
      "row = {'name': component.name, 'boundingBox': {'min': [-1.0, -1.0, -1.0], 'max': [1.0, 1.0, 1.0], 'units': 'cm'}}",
      "frozen_reasons = _entity_reasons(context, component, row, frozen_filters, 'context')",
      "assert selected_reasons == frozen_reasons == ['geometry', 'radius', 'length', 'axis']",
      "print('COMPONENT_FILTERS_MATCH_FROZEN')",
    ],
    ["_component_adjacency_filter", "_entity_filters", "_entity_reasons"]
  );

  const admissionCode = preparedCode(query, [
    "print('COMPONENT_FILTER_PLAN_ADMISSION')",
  ]);
  const admission = createPythonAdmission({
    typingRoot: path.resolve("runtime/python/typing"),
  });
  await admission.check(admission.prepare(admissionCode.code));
  const execution = runPython(code);
  assert.equal(execution.status, 0, execution.stdout + execution.stderr);
  assert.match(execution.stdout, /COMPONENT_FILTERS_MATCH_FROZEN/);
});

test("component groupBy validation stays separate from grouped snapshot output", async () => {
  const { code } = preparedCode({ kind: "component", groupBy: ["component"] }, [
    "assert _component_group_by_validate(['component']) == ['component']",
    "for invalid in (None, ['name'], ['component', 'component']):",
    "    try:",
    "        _component_group_by_validate(invalid)",
    "    except ValueError as error:",
    "        assert str(error) == 'groupBy must be distinct supported grouping fields'",
    "    else:",
    "        raise AssertionError('invalid groupBy accepted')",
    "print('COMPONENT_GROUP_VALIDATION_PASS')",
  ]);

  assert.match(code, /def _component_group_by_validate\(/);
  assert.match(code, /_COMPONENT_GROUP_FIELDS/);
  assert.doesNotMatch(code, /def _entity_group_rows\(|def _entity_stats\(/);
  const admission = createPythonAdmission({
    typingRoot: path.resolve("runtime/python/typing"),
  });
  await admission.check(admission.prepare(code));
});
