import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import path from "node:path";
import test from "node:test";
import { createCadRuntime } from "../src/cad";
import type { JsonValue } from "../src/contracts";
import type { CadMethodModule } from "../src/cad/types";
import { cadReferenceQueryPlan } from "../src/cad/methods/shared/reference-query-plan";
import { createPythonAdmission } from "../src/python";
import {
  cadComponentReferenceQueryRunnerPlan,
  cadComponentReferenceQueryRunnerSource,
} from "../src/cad/methods/shared/component-query-runner";
import { preparePinnedPython } from "../src/runtime/python";

const sourceRoot = path.resolve(__dirname, "../..");
const document = {
  creationId: "offline-component-query-runner",
  name: "Component query runner",
};
const operation = "fixture.component-query-runner";

const prepare = (query: JsonValue) => {
  const plan = cadComponentReferenceQueryRunnerPlan(
    cadReferenceQueryPlan(query)
  );
  assert.ok(plan.componentSelection);
  const runnerSource = cadComponentReferenceQueryRunnerSource(plan);
  const method: CadMethodModule = {
    operation,
    roots: plan.roots,
    conditions: {},
    definitions: plan.definitions,
    sources: plan.sources,
    typingSources: [],
    typeCheckSources: plan.typingSources,
    buildWrapper: () => `${runnerSource}pass\n`,
  };
  const runtime = createCadRuntime({
    sourceRoot,
    methods: [method],
    detachTypeCheckSources: true,
  });
  const prepared = runtime.prepare({
    operation,
    data: query,
    document,
    requestId: "component-query-runner-test",
  });
  assert.ok(prepared.typeCheckPrelude);
  assert.doesNotMatch(prepared.request.code, /TYPE_CHECKING|Protocol/);
  return {
    plan,
    runnerSource,
    code: prepared.request.code,
    typeCheckPrelude: prepared.typeCheckPrelude,
  };
};

const admission = createPythonAdmission({
  typingRoot: path.resolve(sourceRoot, "runtime/python/typing"),
});

const admitNative = async (
  prepared: ReturnType<typeof prepare>
): Promise<void> => {
  assert.match(prepared.typeCheckPrelude, /if TYPE_CHECKING:/);
  assert.match(
    prepared.typeCheckPrelude,
    /class _CadComponentSelectionContext\(Protocol\):/
  );
  const native = preparePinnedPython(
    prepared.code,
    document,
    "capture",
    true,
    undefined,
    [],
    prepared.typeCheckPrelude
  );
  assert.doesNotMatch(native.code, /TYPE_CHECKING|Protocol/);
  assert.doesNotMatch(native.code, /import adsk\.fusion/);
  assert.match(native.admissionCode, /if TYPE_CHECKING:/);
  const checked = await admission.check(
    admission.prepare(native.admissionCode)
  );
  assert.equal(checked.report.status, "passed");
  assert.deepEqual(checked.report.diagnostics, []);
};

const runPython = (code: string, harness: string): unknown => {
  const prelude = [
    "import json, sys, types",
    "adsk = types.ModuleType('adsk')",
    "adsk.__path__ = []",
    "adsk.core = types.ModuleType('adsk.core')",
    "adsk.fusion = types.ModuleType('adsk.fusion')",
    "sys.modules['adsk'] = adsk",
    "sys.modules['adsk.core'] = adsk.core",
    "sys.modules['adsk.fusion'] = adsk.fusion",
  ];
  const result = spawnSync(
    process.env["FMCAD_PYTHON"] ?? "python3",
    ["-I", "-S", "-B", "-c", [...prelude, code, harness].join("\n")],
    { encoding: "utf8" }
  );
  assert.equal(result.status, 0, result.stdout + result.stderr);
  return JSON.parse(result.stdout) as unknown;
};

test("the prepared unfiltered and name-only runners emit only their selected closure", async () => {
  const unfiltered = prepare({ kind: "component", expect: { min: 0 } });
  assert.match(
    unfiltered.runnerSource,
    /def _reference_query_query_for_plan\(/
  );
  assert.match(
    unfiltered.runnerSource,
    /return _component_global_candidates\(ctx, component, occurrence\)/
  );
  assert.doesNotMatch(
    unfiltered.runnerSource,
    /\b(?:pre|post|normalized|tolerance|angle_tolerance|frame_target)\s*=/
  );
  assert.doesNotMatch(
    unfiltered.runnerSource,
    /TYPE_CHECKING|Protocol|import adsk/
  );
  assert.doesNotMatch(
    unfiltered.code,
    /def _component_(?:position|bbox|level|adjacency)_/
  );
  assert.doesNotMatch(unfiltered.code, /def _entity_query\(/);
  assert.doesNotMatch(unfiltered.code, /\b_ENTITY_QUERY_FIELDS\b/);
  assert.doesNotMatch(unfiltered.code, /\b_COMPONENT_FILTER_FIELDS\b/);
  assert.doesNotMatch(unfiltered.code, /'schemaVersion' in data/);
  assert.doesNotMatch(unfiltered.runnerSource, /\bfilters\s*=/);
  await admitNative(unfiltered);

  const named = prepare({
    kind: "component",
    filters: { name: "Source" },
    expect: 1,
  });
  assert.equal(named.plan.componentSelection?.directNameMatch, true);
  assert.match(
    named.runnerSource,
    /normalized = _component_filter_values\(filters, \[\("name", _entity_name_filter\)\]\)/
  );
  assert.match(
    named.runnerSource,
    /getattr\(entity, 'name', None\) == normalized\['name'\]/
  );
  assert.doesNotMatch(named.runnerSource, /\b(?:pre|post)\s*=/);
  assert.doesNotMatch(named.code, /\b_COMPONENT_FILTER_FIELDS\b/);
  assert.doesNotMatch(named.code, /\b_ENTITY_QUERY_FIELDS\b/);
  assert.doesNotMatch(
    named.runnerSource,
    /_component_matches|_entity_name_reasons/
  );
  assert.doesNotMatch(
    named.code,
    /def _component_(?:position|bbox|level|adjacency)_/
  );
  await admitNative(named);

  const contextType = named.plan.typingSources.find(
    ({ symbol }) => symbol === "_CadComponentSelectionContext"
  );
  assert.deepEqual(contextType?.members, ["assert_identity", "root", "design"]);
});

test("root and scoped component candidate callbacks execute with independent fake data", async () => {
  const rootQuery = { kind: "component", expect: { min: 0 } };
  const root = prepare(rootQuery);
  assert.match(root.runnerSource, /_component_scope_root\(ctx\)/);
  assert.match(
    root.runnerSource,
    /_component_global_candidates\(ctx, component, occurrence\)/
  );

  const scopedQuery = {
    kind: "component",
    scope: { component: "scoped-component" },
    filters: { name: "Scoped" },
    expect: 1,
  };
  const scoped = prepare(scopedQuery);
  assert.match(scoped.runnerSource, /_component_scope\(ctx, data\)/);
  assert.match(scoped.runnerSource, /_component_scoped_candidate\(component\)/);
  assert.doesNotMatch(scoped.runnerSource, /_component_global_candidates/);

  await admitNative(root);
  await admitNative(scoped);
  assert.deepEqual(
    runPython(
      root.code,
      `
class Collection:
    def __init__(self, values):
        self.values = list(values)
        self.count = len(self.values)
    def item(self, index):
        return self.values[index]
class Component:
    def __init__(self, name):
        self.name = name
root = Component("root")
class Design:
    allComponents = Collection([root, Component("Source"), Component("Elsewhere")])
class Context:
    design = Design()
    root = root
    identity_checks = 0
    def assert_identity(self):
        self.identity_checks += 1
ctx = Context()
matches, result = _reference_query_query_for_plan(
    ctx, {"kind": "component", "expect": {"min": 0}})
print(json.dumps([result["success"], result["count"], result["candidateCount"],
                  ctx.identity_checks]))
`
    ),
    [true, 3, 3, 2]
  );
  assert.deepEqual(
    runPython(
      scoped.code,
      `
class Collection:
    def __init__(self, values):
        self.values = list(values)
        self.count = len(self.values)
    def item(self, index):
        return self.values[index]
class Component:
    def __init__(self, name):
        self.name = name
root = Component("root")
scoped = Component("Scoped")
class Design:
    allComponents = Collection([root, scoped, Component("Elsewhere")])
class Context:
    design = Design()
    root = root
    identity_checks = 0
    def assert_identity(self):
        self.identity_checks += 1
    def _scope(self, value):
        assert value == {"component": "scoped-component"}
        return scoped, None
ctx = Context()
query = {"kind": "component", "scope": {"component": "scoped-component"},
         "filters": {"name": "Scoped"}, "expect": 1}
matches, result = _reference_query_query_for_plan(ctx, query)
print(json.dumps([result["success"], result["count"], result["candidateCount"],
                  matches[0].name, ctx.identity_checks]))
`
    ),
    [true, 1, 1, "Scoped", 2]
  );
});

test("selected position and units use only the planned spatial closure", async () => {
  const query = {
    kind: "component",
    filters: {
      position: ["0 cm", "0 cm", "0 cm"],
      tolerance: "0.1 cm",
    },
    frame: "context",
    expect: 1,
  };
  const prepared = prepare(query);
  const { plan, runnerSource, code } = prepared;
  assert.equal(plan.componentSelection?.boundsSymbol, "_component_bounds");
  assert.match(
    runnerSource,
    /tolerance = _component_linear_tolerance\(ctx, filters\)/
  );
  assert.match(runnerSource, /_component_query_frame\(data\)/);
  assert.match(runnerSource, /_component_position_reasons/);
  assert.doesNotMatch(
    code,
    /def _component_(?:bbox|level|adjacency)_|def _entity_frame_target\(/
  );
  await admitNative(prepared);

  assert.deepEqual(
    runPython(
      code,
      `
class Point:
    def __init__(self, x, y, z):
        self.x, self.y, self.z = x, y, z
class Box:
    def __init__(self, minimum, maximum):
        self.minPoint = minimum
        self.maxPoint = maximum
class Collection:
    def __init__(self, values):
        self.values = list(values)
        self.count = len(self.values)
    def item(self, index):
        return self.values[index]
class Component:
    def __init__(self, name, minimum, maximum):
        self.name = name
        self.boundingBox = Box(Point(*minimum), Point(*maximum))
root = Component("root", [-3, -3, -3], [-1, -1, -1])
source = Component("Source", [-1, -1, -1], [1, 1, 1])
other = Component("Other", [5, 5, 5], [7, 7, 7])
class Design:
    allComponents = Collection([root, source, other])
class Context:
    design = Design()
    root = root
    identity_checks = 0
    def assert_identity(self):
        self.identity_checks += 1
    def length(self, expression):
        amount, units = str(expression).split()
        return float(amount) * {"mm": 0.1, "cm": 1.0}[units]
    def point(self, coordinates):
        return Point(*(self.length(value) for value in coordinates))
ctx = Context()
query = {"kind": "component",
         "filters": {"position": ["0 cm", "0 cm", "0 cm"],
                     "tolerance": "0.1 cm"},
         "frame": "context", "expect": 1}
matches, result = _reference_query_query_for_plan(ctx, query)
print(json.dumps([result["success"], result["count"], result["candidateCount"],
                  matches[0].name, ctx.identity_checks]))
`
    ),
    [true, 1, 3, "Source", 2]
  );
});

test("target frame references are validated without an unused frame local", async () => {
  const query = {
    kind: "component",
    frame: { component: "frame-component" },
    filters: { name: "Source" },
    expect: 1,
  };
  const prepared = prepare(query);
  assert.match(
    prepared.runnerSource,
    /_component_frame_scope_target\(ctx, _cad_cast\("JsonValue", _component_query_frame\(data\)\)\)/
  );
  assert.doesNotMatch(prepared.runnerSource, /frame_target\s*=/);
  await admitNative(prepared);

  assert.deepEqual(
    runPython(
      prepared.code,
      `
class Collection:
    def __init__(self, values):
        self.values = list(values)
        self.count = len(self.values)
    def item(self, index):
        return self.values[index]
class Component:
    def __init__(self, name):
        self.name = name
root = Component("root")
frame_component = Component("Frame")
class Design:
    allComponents = Collection([root, Component("Source")])
class Context:
    design = Design()
    root = root
    identity_checks = 0
    scoped = []
    referenced = []
    def assert_identity(self):
        self.identity_checks += 1
    def _scope(self, value):
        self.scoped.append(value)
        return frame_component, None
    def ref(self, entity):
        self.referenced.append(entity.name)
        return {"kind": "component", "name": entity.name}
ctx = Context()
query = {"kind": "component", "frame": {"component": "frame-component"},
         "filters": {"name": "Source"}, "expect": 1}
matches, result = _reference_query_query_for_plan(ctx, query)
print(json.dumps([result["success"], matches[0].name, ctx.identity_checks,
                  ctx.scoped, ctx.referenced]))
`
    ),
    [true, "Source", 2, [{ component: "frame-component" }], ["Frame"]]
  );
});

test("adjacency on the post-filter stage is validated, resolves refs, and keeps nested filters", async () => {
  const query = {
    kind: "component",
    filters: {
      name: "Source",
      adjacency: {
        kind: "body",
        filters: {
          name: "Neighbor",
          radius: { min: "1 mm" },
        },
        refs: [{ name: "Neighbor body" }],
        expect: { min: 0 },
      },
    },
    expect: 1,
  };
  const prepared = prepare(query);
  const { plan, runnerSource, code } = prepared;
  assert.deepEqual(
    plan.componentSelection?.preFilterSteps.map(({ key }) => key),
    ["name"]
  );
  assert.deepEqual(
    plan.componentSelection?.postFilterSteps.map(({ key }) => key),
    ["adjacency"]
  );
  assert.match(
    runnerSource,
    /_component_filter_values\(filters, \[\("adjacency", lambda value: _component_adjacency_filter\(ctx, value, \[\("name", _entity_name_filter\)\], \[\("radius", lambda value: _component_nonnegative_interval\(ctx, value, "radius"\)\)\], _entity_count_interval_min\)\)\]\)/
  );
  assert.doesNotMatch(runnerSource, /normalized: dict\[str, object\] = \{\}/);
  assert.match(runnerSource, /_component_query_identity\(ctx\)/);
  assert.match(runnerSource, /_reference_query_candidates_for_plan\(ctx\)/);
  await admitNative(prepared);

  assert.deepEqual(
    runPython(
      code,
      `
class Collection:
    def __init__(self, values):
        self.values = list(values)
        self.count = len(self.values)
    def item(self, index):
        return self.values[index]
class Component:
    def __init__(self, name):
        self.name = name
root = Component("root")
source = Component("Source")
class Design:
    allComponents = Collection([root, source, Component("Elsewhere")])
class Context:
    design = Design()
    root = root
    identity_checks = 0
    resolved = []
    def assert_identity(self):
        self.identity_checks += 1
    def resolve(self, reference, kind=None):
        self.resolved.append([reference, kind])
        return Component("Neighbor body")
    def length(self, expression):
        amount, units = str(expression).split()
        return float(amount) * {"mm": 0.1, "cm": 1.0}[units]
    def angle(self, expression):
        amount, units = str(expression).split()
        return float(amount) * (0.017453292519943295 if units == "deg" else 1.0)
ctx = Context()
query = ${JSON.stringify(JSON.stringify(query))}
query = json.loads(query)
matches, result = _reference_query_query_for_plan(ctx, query)
print(json.dumps([result["success"], result["count"], result["candidateCount"],
                  matches[0].name, ctx.identity_checks, ctx.resolved]))
`
    ),
    [true, 1, 3, "Source", 2, [[{ name: "Neighbor body" }, "body"]]]
  );
});

test("reference callback guards wrong kinds, unknown fields, failed expectations, and identity changes", async () => {
  const query = {
    kind: "component",
    filters: { name: "Source" },
    expect: 1,
  };
  const prepared = prepare(query);
  const { code } = prepared;
  await admitNative(prepared);

  const outcomes = runPython(
    code,
    `
class Collection:
    def __init__(self, values):
        self.values = list(values)
        self.count = len(self.values)
    def item(self, index):
        return self.values[index]
class Component:
    def __init__(self, name):
        self.name = name
root = Component("root")
source = Component("Source")
class Design:
    allComponents = Collection([root, source])
class Context:
    design = Design()
    root = root
    def assert_identity(self):
        return None
ctx = Context()
query = {"kind": "component", "filters": {"name": "Source"}, "expect": 1}
def capture(call):
    try:
        call()
    except Exception as error:
        return str(error)
    raise AssertionError("invalid query was accepted")
wrong_ref_kind = capture(lambda: _entity_resolve_reference_impl(
    ctx, {"kind": "body", "query": query}, "component",
    _reference_query_query_for_plan))
changed_kind = capture(lambda: _entity_resolve_reference_impl(
    ctx, {"kind": "component", "query": {**query, "kind": "body"}},
    "component", _reference_query_query_for_plan))
unknown_query_field = capture(lambda: _reference_query_query_for_plan(
    ctx, {**query, "unexpected": True}))
unknown_filter_field = capture(lambda: _reference_query_query_for_plan(
    ctx, {**query, "filters": {"name": "Source", "unexpected": True}}))
changed_expectation = capture(lambda: _entity_resolve_reference_impl(
    ctx, {"kind": "component", "query": {**query, "expect": 2}},
    "component", _reference_query_query_for_plan))
print(json.dumps([wrong_ref_kind, changed_kind, unknown_query_field,
                  unknown_filter_field, changed_expectation]))
`
  ) as string[];

  assert.equal(outcomes[0], "Reference kind conflicts with required kind");
  assert.equal(
    outcomes[1],
    "Query kind conflicts with required reference kind"
  );
  assert.match(outcomes[2]!, /unsupported inputs: \['unexpected'\]/);
  assert.match(outcomes[3]!, /Unsupported geometry filters: unexpected/);
  assert.match(outcomes[4]!, /^Reference query expectation failed:/);

  const identity = prepare({ kind: "component", expect: { min: 0 } });
  const identityOutcome = runPython(
    identity.code,
    `
class Collection:
    count = 0
    def item(self, index):
        raise AssertionError("empty collection")
class Component:
    name = "root"
root = Component()
class Design:
    allComponents = Collection()
class Context:
    design = Design()
    root = root
    identity_checks = 0
    def assert_identity(self):
        self.identity_checks += 1
        if self.identity_checks == 2:
            raise RuntimeError("document identity changed")
ctx = Context()
try:
    _reference_query_query_for_plan(ctx, {"kind": "component", "expect": {"min": 0}})
except RuntimeError as error:
    print(json.dumps([str(error), ctx.identity_checks]))
`
  );
  assert.deepEqual(identityOutcome, ["document identity changed", 2]);
});
