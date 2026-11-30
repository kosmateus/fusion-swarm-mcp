import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import test from "node:test";
import { createCadRuntime, loadCadMethodModules } from "../src/cad";
import type { DocumentPin, JsonValue } from "../src/contracts";
import type { CadMethodModule } from "../src/cad/types";
import {
  cadDocumentDefinitions,
  cadDocumentSources,
  cadDocumentTypingSources,
} from "../src/cad/methods/shared/document";
import { cadRootHistoryHealthPlan } from "../src/cad/methods/shared/root-history-health";
import { createPythonAdmission } from "../src/python";

const sourceRoot = resolve(__dirname, "../..");
const oracleSource = readFileSync(
  resolve(sourceRoot, "tests/fixtures/cad-root-history-health-oracle.py"),
  "utf8"
);
const document: DocumentPin = {
  name: "Root history health offline fixture",
  creationId: "root-history-health-offline",
};

const harnessMethod: CadMethodModule = {
  operation: "test.root-history-health",
  roots: cadRootHistoryHealthPlan.roots,
  conditions: {},
  definitions: [
    ...cadDocumentDefinitions,
    ...cadRootHistoryHealthPlan.definitions,
  ],
  sources: [...cadDocumentSources, ...cadRootHistoryHealthPlan.sources],
  typingSources: cadRootHistoryHealthPlan.typingSources,
  buildWrapper: ({ data }) => {
    if (typeof data !== "boolean")
      throw new Error("recomputed test input must be boolean");
    return [
      "def _cad_root_history_health_test(design: object) -> dict[str, object]:",
      `    return _cad_root_history_health_report(design, ${data ? "True" : "False"})`,
    ].join("\n");
  },
};

const backgroundHarnessMethod: CadMethodModule = {
  operation: "test.root-history-health.background",
  resultMode: "none",
  activateDocument: false,
  documentBinding: "__swarm_document__",
  roots: ["_cad_document_design", ...cadRootHistoryHealthPlan.roots],
  conditions: {},
  definitions: [
    ...cadDocumentDefinitions,
    ...cadRootHistoryHealthPlan.definitions,
  ],
  sources: [...cadDocumentSources, ...cadRootHistoryHealthPlan.sources],
  typingSources: [
    ...cadDocumentTypingSources.filter(({ symbol }) =>
      ["_CAD_PROTOCOL", "_CadProducts"].includes(symbol)
    ),
    ...cadRootHistoryHealthPlan.typingSources,
  ],
  buildWrapper: () =>
    [
      "import json",
      'design = _cad_document_design(_cad_document_cast(object, globals()["__swarm_document__"]))',
      "_report = _cad_root_history_health_report(design, False)",
      "print(json.dumps(_report, allow_nan=False))",
    ].join("\n"),
};

const runtime = createCadRuntime({
  sourceRoot,
  methods: [harnessMethod],
});
const backgroundRuntime = createCadRuntime({
  sourceRoot,
  methods: [backgroundHarnessMethod],
});

const prepare = (recomputed = false) =>
  runtime.prepare({
    operation: harnessMethod.operation,
    data: recomputed,
    document,
    requestId: "root-history-health-offline-request",
  });

const prepareBackgroundReport = () =>
  backgroundRuntime.prepare({
    operation: backgroundHarnessMethod.operation,
    data: {},
    document,
    requestId: "root-history-health-background-offline-request",
  });

const runPython = (code: string, fixture: JsonValue, recomputed = false) =>
  spawnSync(
    process.env["PYTHON"] ?? "python3",
    ["-I", "-S", "-B", "-c", pythonHarness],
    {
      encoding: "utf8",
      input: JSON.stringify({
        source: code,
        fixture,
        oracle: oracleSource,
        recomputed,
      }),
      timeout: 15_000,
      maxBuffer: 1024 * 1024,
    }
  );

const pythonHarness = `
import json, sys, types

request = json.load(sys.stdin)
fixture = request["fixture"]

adsk = types.ModuleType("adsk")
adsk.__path__ = []
fusion = types.ModuleType("adsk.fusion")
fusion.FeatureHealthStates = types.SimpleNamespace(
    HealthyFeatureHealthState=0,
    WarningFeatureHealthState=1,
    ErrorFeatureHealthState=2,
    SuppressedFeatureHealthState=3,
)
adsk.fusion = fusion
sys.modules["adsk"] = adsk
sys.modules["adsk.fusion"] = fusion

class Entity:
    def __init__(self, entity_type, name, token, parent_component=None):
        self.objectType = "adsk::fusion::" + entity_type
        self.name = name
        self.entityToken = token
        self.parentComponent = parent_component
        self.nativeObject = None
        self.assemblyContext = None

class TimelineItem:
    def __init__(self, name, entity=None, state=None, message="", suppressed=False,
                 rolled_back=False, children=None):
        self.name = name
        self.entity = entity
        self.healthState = state
        self.errorOrWarningMessage = message
        self.isSuppressed = suppressed
        self.isRolledBack = rolled_back
        self.isGroup = children is not None
        self.children = children or []
        self.count = len(self.children)
    def item(self, index):
        return self.children[index]

class Collection:
    def __init__(self, values):
        self.values = values
        self.count = len(values)
    def item(self, index):
        return self.values[index]

root = Entity("Component", "root", "root-token")
child = Entity("Component", "Child", "child-token")
occurrence = Entity("Occurrence", "Child occurrence", "occurrence-token")
occurrence.component = child
occurrence.fullPathName = "Child:1"
entities = {}

def build_item(spec):
    if spec.get("isGroup"):
        children = [build_item(child_spec) for child_spec in spec.get("children", [])]
        return TimelineItem(
            spec["name"], state=spec.get("healthState"), message=spec.get("message", ""),
            suppressed=spec.get("suppressed", False),
            rolled_back=spec.get("rolledBack", False), children=children
        )
    identity = spec.get("identity")
    entity = entities.get(identity) if identity is not None else None
    if entity is None:
        owner = {"root": root, "child": child}.get(spec.get("owner"))
        entity = Entity(
            spec.get("entityType", "ExtrudeFeature"),
            spec.get("entityName", spec["name"]),
            spec.get("token"),
            owner,
        )
        if spec.get("occurrence"):
            entity.assemblyContext = occurrence
        if identity is not None:
            entities[identity] = entity
    return TimelineItem(
        spec["name"], entity=entity, state=spec.get("healthState"),
        message=spec.get("message", ""), suppressed=spec.get("suppressed", False),
        rolled_back=spec.get("rolledBack", False)
    )

class Timeline(Collection):
    def __init__(self, values, marker):
        super().__init__(values)
        self._marker = marker
    @property
    def markerPosition(self):
        return self._marker
    @markerPosition.setter
    def markerPosition(self, value):
        raise AssertionError("history reporter must not move the timeline marker")

design = types.SimpleNamespace(
    rootComponent=root,
    timeline=Timeline(
        [build_item(spec) for spec in fixture["timeline"]],
        fixture.get("marker", 0),
    ),
)
oracle = {}
oracle["adsk"] = adsk
exec(compile(request["oracle"], "frozen root history health oracle", "exec"), oracle)
historical_context = oracle["_CadRootHistoryHealthFrozenContext"](root, design)
historical_report = oracle["_assembly_history_check"](
    historical_context, {}, recomputed=request["recomputed"]
)
candidate = {}
exec(compile(request["source"], "prepared root history health", "exec"), candidate)
candidate_report = candidate["_cad_root_history_health_test"](design)
assert candidate_report == historical_report, (candidate_report, historical_report)
print(json.dumps(candidate_report, allow_nan=False))
`;

const nestedDuplicateFixture: JsonValue = {
  marker: 7,
  timeline: [
    {
      name: "RootFeature",
      token: "root-feature-token",
      owner: "root",
      healthState: 0,
    },
    {
      name: "DuplicateFeature",
      token: "root-feature-token",
      owner: "root",
      healthState: 2,
      message: "ignored duplicate health",
    },
    {
      name: "Ownerless",
      token: null,
      healthState: 0,
    },
    {
      isGroup: true,
      name: "Outer",
      healthState: 0,
      children: [
        {
          name: "Nested",
          token: "nested-token",
          owner: "child",
          occurrence: true,
          healthState: 0,
        },
        {
          isGroup: true,
          name: "EmptyUnknown",
          healthState: 5,
          children: [],
        },
      ],
    },
  ],
};

test("the root health source plan compiles only its reporter closure and is not a public method", () => {
  const code = prepare().request.code;
  const topLevelFunctions = [
    ...code.matchAll(/^def ([A-Za-z_][A-Za-z_0-9]*)\(/gm),
  ]
    .map((match) => match[1])
    .sort();
  assert.deepEqual(
    topLevelFunctions,
    [
      "_cad_root_history_health_test",
      "_cad_root_history_health_items",
      "_cad_root_history_health_kind",
      "_cad_root_history_health_owner",
      "_cad_root_history_health_ref",
      "_cad_root_history_health_key",
      "_cad_root_history_health_state_name",
      "_cad_root_history_health_measure",
      "_cad_root_history_health_passed",
      "_cad_root_history_health_report",
    ].sort()
  );
  assert.equal(
    (code.match(/^from typing import cast as _cad_document_cast$/gm) ?? [])
      .length,
    1
  );
  assert.equal(
    (code.match(/^import adsk\.fusion as _cad_document_fusion$/gm) ?? [])
      .length,
    1
  );
  assert.equal(
    (code.match(/^from collections\.abc import Callable$/gm) ?? []).length,
    0
  );
  assert.equal(
    (code.match(/^ {4}from collections\.abc import Callable$/gm) ?? []).length,
    1
  );
  assert.doesNotMatch(code, /_cad_root_history_health_(?:cast|fusion)/);
  assert.match(code, /def walk\(item: object, path: str\) -> bool:/);
  assert.doesNotMatch(
    code,
    /_history_check_|allow_suppressed|component_by_|group_scope|scope\.group|computeAll|resolve_query/
  );
  assert.deepEqual(
    loadCadMethodModules(resolve(sourceRoot, "dist/cad/methods"))
      .map(({ operation }) => operation)
      .includes("test.root-history-health"),
    false
  );
});

test("a background report consumes the Native document binding without reselection or pin types", async () => {
  const prepared = prepareBackgroundReport();
  const code = prepared.request.code;
  assert.equal(prepared.request.resultMode, "none");
  assert.equal(prepared.request.activateDocument, false);
  assert.equal(prepared.request.documentBinding, "__swarm_document__");
  assert.doesNotMatch(
    code,
    /^from collections\.abc import Callable$/m,
    "the actual background report payload must not import Callable at runtime"
  );
  assert.equal(
    (code.match(/^ {4}from collections\.abc import Callable$/gm) ?? []).length,
    1
  );
  assert.equal(
    (code.match(/^from typing import cast as _cad_document_cast$/gm) ?? [])
      .length,
    1
  );
  assert.equal(
    (code.match(/_cad_document_cast\(\s*"Callable\[\[int\], object\]"/g) ?? [])
      .length,
    2
  );
  assert.match(
    code,
    /_cad_document_design\(_cad_document_cast\(object, globals\(\)\["__swarm_document__"\]\)\)/
  );
  assert.doesNotMatch(
    code,
    /app\.documents|_cad_document_(?:pin|target)|_CadPin|_CadDocument|_CAD_(?:GENERIC|TYPEVAR)/
  );
  const functions = [...code.matchAll(/^def ([A-Za-z_][A-Za-z_0-9]*)\(/gm)]
    .map((match) => match[1])
    .sort();
  assert.deepEqual(
    functions,
    [
      "_cad_document_design",
      "_cad_root_history_health_items",
      "_cad_root_history_health_kind",
      "_cad_root_history_health_owner",
      "_cad_root_history_health_ref",
      "_cad_root_history_health_key",
      "_cad_root_history_health_state_name",
      "_cad_root_history_health_measure",
      "_cad_root_history_health_passed",
      "_cad_root_history_health_report",
    ].sort()
  );
  const admission = createPythonAdmission({
    typingRoot: resolve(sourceRoot, "runtime/python/typing"),
  });
  const checked = await admission.check(admission.prepare(code));
  assert.equal(
    checked.report.status,
    "passed",
    JSON.stringify(checked.report, null, 2)
  );
  assert.deepEqual(
    checked.report.diagnostics,
    [],
    JSON.stringify(checked.report.diagnostics, null, 2)
  );
});

test("the offline oracle pins the exact frozen health and reference functions", () => {
  const check = spawnSync(
    process.env["PYTHON"] ?? "python3",
    [
      "-I",
      "-S",
      "-B",
      "-c",
      `
import ast, hashlib
source = ${JSON.stringify(oracleSource)}
source = source.replace("\\r\\n", "\\n")
expected = {
    "_CAD_KINDS": "e9b2153f67742901d791b8c08f0d0cfc34f94a2303d953086a6203ce5eec021e",
    "_cad_items": "2520c2036fd110088f99ecdb56c2d8559f83eaa4777652ad1d84a2df2264cdf4",
    "_cad_type": "f81d12114f5ca95c22014189a07666aee8ffe58ecf435d2803dde826cf7cba22",
    "_cad_kind": "5887b3a0031c71b5d210e37049ea320ca6e43fc2b0357668bc5e8967c28b0726",
    "_cad_owner": "b8d95a988aee75295a45602e3fe148e8b6356f1be08f3c11001260fe4616177d",
    "_cad_fields": "10fa5ff6c5bfa11323d0199c4ab6d04135ee7dd2bc1175f123ae9195cbe3cf9e",
    "CadContext.ref": "26c596ac295fda67389ef462b997ffad1b85f2ea7793dbbe4a100bca0ad66af0",
    "_measure_history_key": "4666ee3593dafb4bca452c6b99c2d8f52a18837fdac20ae2946db46f85fce0f4",
    "_measure_health": "2772bfa480fc10e23864012633785eecdcf2e8c1af8498175e57b5118d0575fd",
    "_measure_health_passed": "d529d7d517b49a9bdc181508fb1575bfc9a8173d8e96ba91f5e1e486fa00b65d",
    "_assembly_history_check": "856272bf8b7c8ddee48c2ec8c1be8f20d3b12f772310f30a36d8db7719307e8b",
}
for node in ast.walk(ast.parse(source)):
    if isinstance(node, ast.FunctionDef):
        name = "CadContext.ref" if node.name == "ref" else node.name
        if name in expected:
            text = ast.get_source_segment(source, node)
            assert hashlib.sha256(text.encode()).hexdigest() == expected.pop(name), name
    if isinstance(node, ast.Assign) and any(
        isinstance(target, ast.Name) and target.id == "_CAD_KINDS"
        for target in node.targets
    ):
        text = ast.get_source_segment(source, node)
        assert hashlib.sha256(text.encode()).hexdigest() == expected.pop("_CAD_KINDS")
assert not expected, expected
assert "d4d5b6d127a89b9b05b325f235b4a56e478176ab" in source.splitlines()[0]
`,
    ],
    { encoding: "utf8", timeout: 15_000 }
  );
  assert.equal(check.error, undefined, check.error?.message);
  assert.equal(check.status, 0, check.stdout + check.stderr);
});

test("the prepared reporter matches the frozen recursive root-history golden", () => {
  const prepared = prepare();
  const execution = runPython(prepared.request.code, nestedDuplicateFixture);
  assert.equal(execution.error, undefined, execution.error?.message);
  assert.equal(execution.status, 0, execution.stdout + execution.stderr);
  assert.deepEqual(JSON.parse(execution.stdout), {
    timeline: [
      {
        index: 0,
        path: "0",
        name: "RootFeature",
        healthState: 0,
        state: "HealthyFeatureHealthState",
        ownerUnknown: false,
        message: "",
        suppressed: false,
        rolledBack: false,
        ref: {
          token: "root-feature-token",
          kind: "feature",
          name: "RootFeature",
          component: { kind: "component", name: "root" },
        },
        suppressedAllowed: false,
      },
      {
        index: 1,
        path: "1",
        name: "DuplicateFeature",
        duplicate: true,
        duplicateOf: "0",
      },
      {
        index: 2,
        path: "2",
        name: "Ownerless",
        healthState: 0,
        state: "HealthyFeatureHealthState",
        ownerUnknown: true,
        message: "",
        suppressed: false,
        rolledBack: false,
        ref: {
          token: null,
          kind: "feature",
          name: "Ownerless",
        },
        suppressedAllowed: false,
      },
      {
        index: 3,
        path: "3",
        name: "Outer",
        isGroup: true,
        healthState: 0,
        state: "HealthyFeatureHealthState",
        message: "",
        suppressed: false,
        rolledBack: false,
        visitedChildren: ["3/0"],
        childCount: 2,
      },
      {
        index: 0,
        path: "3/0",
        name: "Nested",
        healthState: 0,
        state: "HealthyFeatureHealthState",
        ownerUnknown: false,
        message: "",
        suppressed: false,
        rolledBack: false,
        ref: {
          token: "nested-token",
          kind: "feature",
          name: "Nested",
          component: {
            token: "child-token",
            kind: "component",
            name: "Child",
          },
          occurrence: {
            token: "occurrence-token",
            kind: "occurrence",
            name: "Child occurrence",
            component: {
              token: "child-token",
              kind: "component",
              name: "Child",
            },
            path: "Child:1",
          },
        },
        suppressedAllowed: false,
      },
      {
        index: 1,
        path: "3/1",
        name: "EmptyUnknown",
        isGroup: true,
        healthState: 5,
        state: "unknown",
        message: "",
        suppressed: false,
        rolledBack: false,
        visitedChildren: [],
        childCount: 0,
      },
    ],
    markerPosition: 7,
    recomputed: false,
    healthy: true,
    status: "pass",
    recursive: true,
    scope: { root: { kind: "component", name: "root" } },
    allowSuppressed: [],
    coverage: { visitedLeaves: 3, unknownLeaves: 0, unvisitedChildren: 0 },
  });
});

test("unknown leaves, suppressed containers, and identity fallback retain legacy health semantics", () => {
  const unknownLeaf = runPython(prepare().request.code, {
    timeline: [
      {
        name: "Unknown",
        token: "unknown-token",
        owner: "root",
        healthState: 9,
      },
    ],
  });
  assert.equal(unknownLeaf.status, 0, unknownLeaf.stdout + unknownLeaf.stderr);
  const unknownReport = JSON.parse(unknownLeaf.stdout) as {
    healthy: boolean;
    status: string;
    coverage: { visitedLeaves: number; unknownLeaves: number };
    timeline: Array<Record<string, unknown>>;
  };
  assert.equal(unknownReport.healthy, false);
  assert.equal(unknownReport.status, "unknown");
  assert.deepEqual(unknownReport.coverage, {
    visitedLeaves: 1,
    unknownLeaves: 1,
    unvisitedChildren: 0,
  });
  assert.equal(unknownReport.timeline[0]?.["ownerUnknown"], false);

  const suppressedGroup = runPython(prepare().request.code, {
    timeline: [
      {
        isGroup: true,
        name: "SuppressedGroup",
        healthState: 3,
        suppressed: true,
        children: [
          {
            name: "HealthyChild",
            token: "healthy-child",
            owner: "root",
            healthState: 0,
          },
        ],
      },
    ],
  });
  assert.equal(
    suppressedGroup.status,
    0,
    suppressedGroup.stdout + suppressedGroup.stderr
  );
  const suppressedReport = JSON.parse(suppressedGroup.stdout) as {
    healthy: boolean;
    status: string;
    timeline: Array<Record<string, unknown>>;
  };
  assert.equal(suppressedReport.healthy, false);
  assert.equal(suppressedReport.status, "fail");
  assert.equal(suppressedReport.timeline[0]?.["suppressed"], true);

  const identityFallback = runPython(
    prepare(true).request.code,
    {
      timeline: [
        {
          name: "First",
          identity: "shared-object",
          healthState: 0,
        },
        {
          name: "SameObject",
          identity: "shared-object",
          healthState: 2,
        },
        {
          name: "OtherObject",
          identity: "other-object",
          healthState: 0,
        },
      ],
    },
    true
  );
  assert.equal(
    identityFallback.status,
    0,
    identityFallback.stdout + identityFallback.stderr
  );
  const identityReport = JSON.parse(identityFallback.stdout) as {
    recomputed: boolean;
    healthy: boolean;
    timeline: Array<Record<string, unknown>>;
    coverage: { visitedLeaves: number };
  };
  assert.equal(identityReport.recomputed, true);
  assert.equal(identityReport.healthy, true);
  assert.equal(identityReport.timeline[1]?.["duplicateOf"], "0");
  assert.equal(identityReport.coverage.visitedLeaves, 2);
});

test("the exact prepared root-health payload passes strict Python SDK admission", async () => {
  const code = prepare().request.code;
  const admission = createPythonAdmission({
    typingRoot: resolve(sourceRoot, "runtime/python/typing"),
  });
  const checked = await admission.check(admission.prepare(code));
  assert.equal(
    checked.report.status,
    "passed",
    JSON.stringify(checked.report, null, 2)
  );
  assert.deepEqual(
    checked.report.diagnostics,
    [],
    JSON.stringify(checked.report.diagnostics, null, 2)
  );
});
