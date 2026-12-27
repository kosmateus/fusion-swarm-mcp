import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import path from "node:path";
import test from "node:test";
import { createCadRuntime, loadCadMethodModules } from "../src/cad/compiler";
import type { DocumentPin, JsonValue } from "../src/contracts";
import { createCadObservedBuildFence } from "../src/cad/observed-build";
import type { CadObservedRoot } from "../src/cad/observed-advance";
import { createPythonAdmission } from "../src/python";
import { preparePinnedPython } from "../src/runtime/python";

const sourceRoot = path.resolve(__dirname, "../..");
const methodDirectory = path.resolve(__dirname, "../src/cad/methods");
const document: DocumentPin = {
  name: "Visibility finalize offline fixture",
  creationId: "visibility-finalize-offline",
};

const method = () => {
  const found = loadCadMethodModules(methodDirectory).find(
    ({ operation }) => operation === "visibility.finalize"
  );
  if (!found) throw new Error("visibility.finalize is not registered");
  return found;
};

const admission = () =>
  createPythonAdmission({
    typingRoot: path.resolve(sourceRoot, "runtime/python/typing"),
    ...(process.env["FUSION_SWARM_PYTHON_DEFINITIONS_ROOT"]
      ? {
          definitionsRoot: process.env["FUSION_SWARM_PYTHON_DEFINITIONS_ROOT"],
        }
      : {}),
  });

const prepareDirect = (data: JsonValue) =>
  createCadRuntime({ sourceRoot, methods: [method()] }).prepare({
    operation: "visibility.finalize",
    data,
    document,
    requestId: "visibility-finalize-offline-request",
  });

test("visibility.finalize is registered on the pinned public document path", () => {
  const registered = method();
  assert.equal(registered.resultMode, "none");
  assert.equal(registered.activateDocument, false);
  assert.equal(registered.documentBinding, "__swarm_document__");
});

test("visibility.finalize rejects input outside the declared fields", () => {
  assert.throws(() => prepareDirect(null), /data must be an object/);
  assert.throws(() => prepareDirect([]), /data must be an object/);
  assert.throws(
    () => prepareDirect({ hide: [], show: [] }),
    /requires hide and\/or show refs/
  );
  assert.throws(
    () => prepareDirect({ hide: ["Sketch1"], unrelated: true }),
    /unknown field/
  );
});

test("visibility.finalize preserves success ordering and visibility-only rollback offline", () => {
  const script = String.raw`
import ast
import pathlib
import sys
from types import SimpleNamespace

source = pathlib.Path(sys.argv[1]).read_text()
tree = ast.parse(source)
selected = []
needed = {
    "_visibility_identity",
    "_visibility_contract",
    "_visibility_health_name",
    "_visibility_health_check",
    "_visibility_chain",
    "_visibility_snapshot",
    "_visibility_restore",
    "_VisibilityUnhealthyHistory",
    "visibility_finalize",
}
for node in tree.body:
    if isinstance(node, (ast.FunctionDef, ast.ClassDef)) and node.name in needed:
        selected.append(node)
    if isinstance(node, ast.Assign) and any(
        isinstance(target, ast.Name) and target.id == "_VISIBILITY_LIMITATIONS"
        for target in node.targets
    ):
        selected.append(node)
namespace = {"_cad_cast": lambda _type, value: value}
exec(compile(ast.Module(body=selected, type_ignores=[]), "<visibility-finalize>", "exec"), namespace)

events = []
class Target:
    def __init__(self, name, visible=True, parent=None):
        self.name = name
        self._visible = visible
        self.assemblyContext = parent

    @property
    def isLightBulbOn(self):
        return self._visible

    @isLightBulbOn.setter
    def isLightBulbOn(self, value):
        events.append((self.name, value))
        self._visible = value

class Timeline:
    count = 1
    def __init__(self, state):
        self.row = SimpleNamespace(
            name="Feature1",
            healthState=state,
            errorOrWarningMessage="fixture health",
        )
    def item(self, _index):
        return self.row

class Design:
    def __init__(self, compute_result, health_state):
        self.compute_result = compute_result
        self.timeline = Timeline(health_state)
    def computeAll(self):
        events.append(("compute", self.compute_result))
        return self.compute_result

states = SimpleNamespace(
    HealthyFeatureHealthState=0,
    WarningFeatureHealthState=1,
    ErrorFeatureHealthState=2,
    SuppressedFeatureHealthState=3,
)
parent = Target("Occurrence", True)
target = Target("Body", True, parent)
component = Target("Root")
def context(design):
    doc = SimpleNamespace(name="Fixture", creationId="offline", isValid=True)
    return SimpleNamespace(
        doc=doc,
        design=design,
        root=component,
        component=component,
        occurrence=None,
        assert_identity=lambda: None,
        ref=lambda entity: {"name": entity.name},
    )

result = namespace["visibility_finalize"](
    context(Design(True, states.WarningFeatureHealthState)),
    {"hide": ["Body"], "show": ["Body"]},
    states,
    [target],
    [target],
)
assert result["status"] == "pass"
assert target.isLightBulbOn is True
assert events == [("Body", False), ("Body", True), ("compute", True)]
assert result["recomputed"] is True
assert result["health"]["warningItems"][0]["name"] == "Feature1"

events.clear()
target = Target("Body", True, parent)
result = namespace["visibility_finalize"](
    context(Design(False, states.HealthyFeatureHealthState)),
    {"hide": ["Body"]},
    states,
    [target],
    [],
)
assert result["status"] == "fail"
assert result["restored"] is True
assert target.isLightBulbOn is True
assert events == [
    ("Body", False),
    ("compute", False),
    ("Body", True),
    ("Occurrence", True),
]
print("VISIBILITY_SEMANTICS_PASS")
`;
  const result = spawnSync(
    "python3",
    [
      "-I",
      "-S",
      "-B",
      "-c",
      script,
      path.resolve(sourceRoot, "src/cad/methods/visibility-finalize.py"),
    ],
    { encoding: "utf8" }
  );
  assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`);
  assert.match(result.stdout, /VISIBILITY_SEMANTICS_PASS/);
});

test("visibility.finalize compiles an identity-checked observed name payload", async () => {
  const registered = method();
  assert.ok(registered.createObservedPlanner);
  const buildId = "visibility-finalize-offline-build";
  const root: CadObservedRoot = {
    clientId: "fs-cli:1000",
    requestId: "visibility-finalize-offline-root",
    buildId,
    input: {
      requestId: "visibility-finalize-offline-request",
      operation: "visibility.finalize",
      data: {
        hide: ["Sketch1"],
        show: ["Body"],
        recompute: true,
        checkHealth: true,
      },
      document,
    },
  };
  const planner = registered.createObservedPlanner({
    sourceRoot,
    build: createCadObservedBuildFence(buildId),
  });
  const observation = planner.next(root, []);
  assert.equal(observation.kind, "observe");
  assert.equal(observation.prepared.request.activateDocument, false);
  assert.equal(
    observation.prepared.request.documentBinding,
    "__swarm_document__"
  );
  const observed: JsonValue = {
    stdout: JSON.stringify({
      version: 1,
      document,
      aliases: { Body: null, Sketch1: null },
    }),
    stderr: "",
    returnValue: null,
  };
  const final = planner.next(root, [observed]);
  assert.equal(final.kind, "execute");
  assert.equal(final.prepared.request.activateDocument, false);
  assert.equal(final.prepared.request.documentBinding, "__swarm_document__");
  assert.equal(
    final.prepared.sourceHash,
    createHash("sha256").update(final.prepared.request.code).digest("hex")
  );
  assert.match(final.prepared.request.code, /visibility_finalize\(ctx,/);
  assert.match(final.prepared.request.code, /_cad_alias_assert_absent/);
  assert.match(final.prepared.request.code, /isLightBulbOn/);
  assert.match(final.prepared.request.code, /computeAll\(\)/);
  assert.match(final.prepared.request.code, /"recompute": True/);
  assert.match(final.prepared.request.code, /"checkHealth": True/);
  assert.doesNotMatch(
    final.prepared.request.code,
    /_section_collection|_camera_/
  );
  assert.doesNotMatch(
    final.prepared.request.code,
    /_reference_query_|_visibility_resolve_reference|_cad_basic_reference_scope|CadContextScopeInterface|_cad_basic_reference_name_candidates_profiles/
  );

  const wire = preparePinnedPython(
    final.prepared.request.code,
    final.prepared.request.document,
    final.prepared.request.resultMode,
    final.prepared.request.activateDocument,
    final.prepared.request.documentBinding
  );
  assert.equal(wire.sourceHash, final.prepared.sourceHash);
  const checker = admission();
  await checker.check(checker.prepare(final.prepared.request.code));
  await checker.check(checker.prepare(wire.code));
});

test("visibility.finalize compiles only the closure for an observed query alias", async () => {
  const registered = method();
  assert.ok(registered.createObservedPlanner);
  const buildId = "visibility-finalize-query-alias-build";
  const root: CadObservedRoot = {
    clientId: "fs-cli:1000",
    requestId: "visibility-finalize-query-alias-root",
    buildId,
    input: {
      requestId: "visibility-finalize-query-alias-request",
      operation: "visibility.finalize",
      data: { hide: ["HiddenTarget"] },
      document,
    },
  };
  const planner = registered.createObservedPlanner({
    sourceRoot,
    build: createCadObservedBuildFence(buildId),
  });
  const first = planner.next(root, []);
  assert.equal(first.kind, "observe");
  const observed: JsonValue = {
    stdout: JSON.stringify({
      version: 1,
      document,
      aliases: {
        HiddenTarget: JSON.stringify({
          query: {
            kind: "body",
            scope: { component: { name: "Component1" } },
            filters: { name: "Body" },
          },
        }),
      },
    }),
    stderr: "",
    returnValue: null,
  };
  const nested = planner.next(root, [observed]);
  assert.equal(nested.kind, "observe");
  const nestedObserved: JsonValue = {
    stdout: JSON.stringify({
      version: 1,
      document,
      aliases: { Component1: null },
    }),
    stderr: "",
    returnValue: null,
  };
  const final = planner.next(root, [observed, nestedObserved]);
  assert.equal(final.kind, "execute");
  assert.match(
    final.prepared.request.code,
    /def _reference_query_resolve_for_plan_0/
  );
  assert.match(
    final.prepared.request.code,
    /def _reference_query_candidates_body/
  );
  assert.match(
    final.prepared.request.code,
    /def _reference_query_filter_values_for_plan_0/
  );
  assert.doesNotMatch(
    final.prepared.request.code,
    /def _entity_query\(|def _reference_query_filter_adjacency_for_plan_0|def _reference_query_candidates_topology/
  );
  assert.match(final.prepared.request.code, /_cad_basic_reference_scope/);
  assert.match(final.prepared.request.code, /CadContextScopeInterface/);
  assert.equal(
    final.prepared.sourceHash,
    createHash("sha256").update(final.prepared.request.code).digest("hex")
  );
  const checker = admission();
  await checker.check(checker.prepare(final.prepared.request.code));
  const wire = preparePinnedPython(
    final.prepared.request.code,
    final.prepared.request.document,
    final.prepared.request.resultMode,
    final.prepared.request.activateDocument,
    final.prepared.request.documentBinding
  );
  assert.equal(wire.sourceHash, final.prepared.sourceHash);
  await checker.check(checker.prepare(wire.code));
});

test("visibility.finalize compiles the exact closure for a component name query alias", async () => {
  const registered = method();
  assert.ok(registered.createObservedPlanner);
  const buildId = "visibility-finalize-component-query-build";
  const root: CadObservedRoot = {
    clientId: "fs-cli:1000",
    requestId: "visibility-finalize-component-query-root",
    buildId,
    input: {
      requestId: "visibility-finalize-component-query-request",
      operation: "visibility.finalize",
      data: { hide: ["HiddenGlobal", "HiddenScoped"] },
      document,
    },
  };
  const planner = registered.createObservedPlanner({
    sourceRoot,
    build: createCadObservedBuildFence(buildId),
  });
  planner.next(root, []);
  const observed: JsonValue = {
    stdout: JSON.stringify({
      version: 1,
      document,
      aliases: {
        HiddenGlobal: JSON.stringify({
          query: { kind: "component", filters: { name: "Component1" } },
        }),
        HiddenScoped: JSON.stringify({
          query: {
            kind: "component",
            scope: { component: { name: "OwnerComponent" } },
            filters: { name: "NestedComponent" },
          },
        }),
      },
    }),
    stderr: "",
    returnValue: null,
  };
  const nested = planner.next(root, [observed]);
  assert.equal(nested.kind, "observe");
  const nestedObserved: JsonValue = {
    stdout: JSON.stringify({
      version: 1,
      document,
      aliases: { OwnerComponent: null },
    }),
    stderr: "",
    returnValue: null,
  };
  const final = planner.next(root, [observed, nestedObserved]);
  assert.equal(final.kind, "execute");
  assert.match(final.prepared.request.code, /def _component_global_candidates/);
  assert.match(final.prepared.request.code, /def _component_scoped_candidate/);
  assert.match(
    final.prepared.request.code,
    /def _reference_query_candidates_for_plan_0/
  );
  assert.match(
    final.prepared.request.code,
    /def _reference_query_candidates_for_plan_1/
  );
  assert.match(
    final.prepared.request.code,
    /def _reference_query_query_for_plan_0/
  );
  assert.match(
    final.prepared.request.code,
    /def _reference_query_query_for_plan_1/
  );
  assert.match(
    final.prepared.request.code,
    /def _reference_query_resolve_for_plan_0/
  );
  assert.match(
    final.prepared.request.code,
    /def _reference_query_resolve_for_plan_1/
  );
  assert.match(final.prepared.request.code, /def _visibility_scope/);
  assert.match(final.prepared.request.code, /_cad_basic_reference_scope/);
  const unnecessary = [
    /def _entity_query\(/,
    /def _component_matches/,
    /def _component_bounds/,
    /def _component_query_fields/,
    /_COMPONENT_FILTER_FIELDS/,
    /def _component_filter_fields/,
  ].filter((pattern) => pattern.test(final.prepared.request.code));
  assert.deepEqual(unnecessary, []);
  assert.equal(
    final.prepared.sourceHash,
    createHash("sha256").update(final.prepared.request.code).digest("hex")
  );
  const checker = admission();
  await checker.check(checker.prepare(final.prepared.request.code));
  const wire = preparePinnedPython(
    final.prepared.request.code,
    final.prepared.request.document,
    final.prepared.request.resultMode,
    final.prepared.request.activateDocument,
    final.prepared.request.documentBinding
  );
  assert.equal(wire.sourceHash, final.prepared.sourceHash);
  await checker.check(checker.prepare(wire.code));
});

test("visibility.finalize applies exact component name query cardinality offline", () => {
  const registered = method();
  assert.ok(registered.createObservedPlanner);
  const buildId = "visibility-finalize-component-query-semantics-build";
  const root: CadObservedRoot = {
    clientId: "fs-cli:1000",
    requestId: "visibility-finalize-component-query-semantics-root",
    buildId,
    input: {
      requestId: "visibility-finalize-component-query-semantics-request",
      operation: "visibility.finalize",
      data: { hide: ["HiddenTarget"] },
      document,
    },
  };
  const planner = registered.createObservedPlanner({
    sourceRoot,
    build: createCadObservedBuildFence(buildId),
  });
  planner.next(root, []);
  const observed: JsonValue = {
    stdout: JSON.stringify({
      version: 1,
      document,
      aliases: {
        HiddenTarget: JSON.stringify({
          query: { kind: "component", filters: { name: "Component1" } },
        }),
      },
    }),
    stderr: "",
    returnValue: null,
  };
  const final = planner.next(root, [observed]);
  assert.equal(final.kind, "execute");
  const script = String.raw`
import ast
import sys
from types import SimpleNamespace

tree = ast.parse(sys.stdin.read())
selected_names = {
    "_component_scope_root",
    "_component_global_candidates",
    "_component_query_identity",
    "_reference_query_candidates_for_plan_0",
    "_reference_query_query_for_plan_0",
}
selected = [
    node for node in tree.body
    if isinstance(node, ast.FunctionDef) and node.name in selected_names
]

def input_keys(data, required=(), optional=()):
    missing = set(required) - data.keys()
    unknown = data.keys() - set(required) - set(optional)
    if missing or unknown:
        raise ValueError("invalid query fields")

def count_interval(value, _label):
    if type(value) is int:
        return value, value
    if isinstance(value, dict):
        return value.get("min"), value.get("max")
    raise ValueError("invalid expectation")

def entity_in(value, interval):
    return (interval[0] is None or value >= interval[0]) and (
        interval[1] is None or value <= interval[1]
    )

def json_object(value, _label):
    if not isinstance(value, dict):
        raise ValueError("expected object")
    return value

def name_filter(value):
    if not isinstance(value, str):
        raise ValueError("expected name")
    return value

class Collection:
    def __init__(self, items):
        self.items = items
        self.count = len(items)
    def item(self, index):
        return self.items[index]

component = SimpleNamespace(name="Component1")
context = SimpleNamespace(
    root=component,
    design=SimpleNamespace(allComponents=Collection([component])),
    assert_identity=lambda: None,
)
namespace = {
    "_cad_cast": lambda _type, value: value,
    "_entity_input_keys": input_keys,
    "_entity_count_interval": count_interval,
    "_entity_count_interval_exact": count_interval,
    "_entity_in": entity_in,
    "_entity_json_object": json_object,
    "_entity_name_filter": name_filter,
}
exec(compile(ast.Module(body=selected, type_ignores=[]), "<component-query>", "exec"), namespace)

matches, result = namespace["_reference_query_query_for_plan_0"](
    context,
    {"kind": "component", "filters": {"name": "Component1"}, "expect": 1},
)
assert matches == [component]
assert result["success"] is True
assert result["candidateCount"] == 1
matches, result = namespace["_reference_query_query_for_plan_0"](
    context,
    {"kind": "component", "filters": {"name": "Missing"}, "expect": 1},
)
assert matches == []
assert result["success"] is False
try:
    namespace["_reference_query_query_for_plan_0"](
        context,
        {"kind": "component", "filters": {"name": "Component1", "radius": 2}, "expect": 1},
    )
except ValueError:
    pass
else:
    raise AssertionError("unexpected filter must be rejected")
print("COMPONENT_QUERY_SEMANTICS_PASS")
`;
  const result = spawnSync("python3", ["-I", "-S", "-B", "-c", script], {
    encoding: "utf8",
    input: final.prepared.request.code,
  });
  assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`);
  assert.match(result.stdout, /COMPONENT_QUERY_SEMANTICS_PASS/);
});

test("visibility.finalize fails closed for unsupported component query alias filters", () => {
  const registered = method();
  assert.ok(registered.createObservedPlanner);
  const buildId = "visibility-finalize-unsupported-component-query-build";
  const root: CadObservedRoot = {
    clientId: "fs-cli:1000",
    requestId: "visibility-finalize-unsupported-component-query-root",
    buildId,
    input: {
      requestId: "visibility-finalize-unsupported-component-query-request",
      operation: "visibility.finalize",
      data: { hide: ["HiddenTarget"] },
      document,
    },
  };
  const planner = registered.createObservedPlanner({
    sourceRoot,
    build: createCadObservedBuildFence(buildId),
  });
  planner.next(root, []);
  const observed: JsonValue = {
    stdout: JSON.stringify({
      version: 1,
      document,
      aliases: {
        HiddenTarget: JSON.stringify({
          query: {
            kind: "component",
            filters: { name: "Component1", tolerance: "0.1 mm" },
          },
        }),
      },
    }),
    stderr: "",
    returnValue: null,
  };
  assert.throws(
    () => planner.next(root, [observed]),
    /supports only exact component name query aliases/
  );
});
