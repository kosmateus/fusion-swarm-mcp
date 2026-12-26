import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import path from "node:path";
import test from "node:test";
import { createCadRuntime, loadCadMethodModules } from "../src/cad";
import type { DocumentPin, JsonValue } from "../src/contracts";
import type { CadObservedRoot } from "../src/cad/observed-advance";
import { createPythonAdmission } from "../src/python";
import { preparePinnedPython } from "../src/runtime/python";

const sourceRoot = path.resolve(__dirname, "../..");
const methods = loadCadMethodModules(
  path.resolve(__dirname, "../src/cad/methods")
);
const explodeMethods = methods.filter(
  (method) => method.operation === "explode.plan"
);
const document: DocumentPin = {
  name: "Explode plan fixture",
  creationId: "explode-plan-offline",
};
const runtime = createCadRuntime({ sourceRoot, methods: explodeMethods });
const admission = createPythonAdmission({
  typingRoot: path.resolve(sourceRoot, "runtime/python/typing"),
});

const prepare = (data: JsonValue) =>
  runtime.prepare({
    operation: "explode.plan",
    data,
    document,
    requestId: "explode-plan-offline",
  });

const prepareObserved = (
  data: JsonValue,
  aliases: Readonly<Record<string, string | null>>
) => {
  const method = explodeMethods[0]!;
  const planner = method.createObservedPlanner!({
    sourceRoot,
    build: {
      currentBuildId: () => "explode-plan-test-build",
      withBuild: (_expected, admit) => admit(),
      replaceBuild: async () => {},
    },
  });
  const root = {
    clientId: "explode-plan-test-client",
    requestId: "explode-plan-observed",
    buildId: "explode-plan-test-build",
    input: {
      operation: "explode.plan",
      data,
      document,
      requestId: "explode-plan-observed",
    },
  } satisfies CadObservedRoot;
  const next = planner.next(root, []);
  if (next.kind === "execute") return next.prepared;
  const observed = planner.next(root, [
    {
      stdout: JSON.stringify({
        version: 1,
        document,
        aliases,
      }),
      stderr: "",
      returnValue: null,
    },
  ]);
  assert.equal(observed.kind, "execute");
  return observed.prepared;
};

const checkObserved = async (prepared: ReturnType<typeof prepareObserved>) => {
  const caller = `${prepared.typeCheckPrelude ?? ""}\n${prepared.request.code}`;
  await admission.check(admission.prepare(caller));
  const native = preparePinnedPython(
    prepared.request.code,
    prepared.request.document,
    prepared.request.resultMode,
    prepared.request.activateDocument,
    prepared.request.documentBinding,
    [],
    prepared.typeCheckPrelude
  );
  assert.equal(native.sourceHash, prepared.sourceHash);
  assert.equal(
    native.wireHash,
    createHash("sha256").update(native.code, "utf8").digest("hex")
  );
  await admission.check(admission.prepare(native.admissionCode));
  return native;
};

const pythonHarness = (
  code: string,
  aliases: Readonly<Record<string, string>> = {}
) => String.raw`
import contextlib, io, json, re, sys, types

adsk = types.ModuleType("adsk")
adsk.__path__ = []
adsk.core = types.ModuleType("adsk.core")
adsk.fusion = types.ModuleType("adsk.fusion")
sys.modules.update({"adsk": adsk, "adsk.core": adsk.core, "adsk.fusion": adsk.fusion})

class Items:
    def __init__(self, values):
        self.values = values
        self.count = len(values)
    def item(self, index):
        return self.values[index]

class Matrix:
    def __init__(self, origin):
        self.values = [1, 0, 0, origin[0], 0, 1, 0, origin[1],
                       0, 0, 1, origin[2], 0, 0, 0, 1]
    def asArray(self):
        return list(self.values)

class Component:
    def __init__(self, token, name):
        self.entityToken, self.name = token, name
        self.objectType = "adsk::fusion::Component"
        self.allOccurrences = Items([])
        self.attributes = types.SimpleNamespace(
            itemByName=lambda group, alias: (
                types.SimpleNamespace(value=${JSON.stringify(aliases)}.get(alias))
                if alias in ${JSON.stringify(aliases)}
                else None
            )
        )

class Occurrence:
    def __init__(self, token, name, component, origin):
        self.entityToken, self.name = token, name
        self.component = component
        self.fullPathName = name
        self.objectType = "adsk::fusion::Occurrence"
        self._transform = Matrix(origin)
        self.transformWrites = 0
    @property
    def transform2(self):
        return self._transform
    @transform2.setter
    def transform2(self, value):
        self.transformWrites += 1
        self._transform = value

class Units:
    def isValidExpression(self, expression, units):
        if units == "cm/cm":
            return False
        return bool(re.fullmatch(r"\s*[+-]?(?:\d+(?:\.\d*)?|\.\d+)\s*(?:mm|cm|m|in)\s*", expression))
    def evaluateExpression(self, expression, units):
        number, unit = expression.split()
        return float(number) * {"mm": 0.1, "cm": 1.0, "m": 100.0, "in": 2.54}[unit]

class Design:
    def __init__(self):
        self.rootComponent = Component("component-root", "Root")
        self.unitsManager = Units()
        self.parentDocument = None
        self.occurrences = []
    def findEntityByToken(self, token):
        return [item for item in self.occurrences if item.entityToken == token]

design = Design()
cover_component = Component("component-cover", "Cover")
pcb_component = Component("component-pcb", "Pcb")
cover = Occurrence("occ-cover", "Cover:1", cover_component, (0, 0, 0))
pcb = Occurrence("occ-pcb", "Pcb:1", pcb_component, (1, 2, 3))
design.occurrences = [cover, pcb]
design.rootComponent.allOccurrences = Items(design.occurrences)

class Document:
    def __init__(self):
        self.name = "Explode plan fixture"
        self.creationId = "explode-plan-offline"
        self.isValid = True
        self.allDocumentReferences = types.SimpleNamespace(count=0)
        self.products = types.SimpleNamespace(
            itemByProductType=lambda kind: design if kind == "DesignProductType" else None)

doc = Document()
design.parentDocument = doc
adsk.fusion.Design = types.SimpleNamespace(cast=lambda value: value if value is design else None)
app = types.SimpleNamespace(documents=Items([doc]), activeDocument=doc)
adsk.core.Application = types.SimpleNamespace(get=lambda: app)

captured = io.StringIO()
try:
    with contextlib.redirect_stdout(captured):
        exec(compile(${JSON.stringify(code)}, "<explode-plan>", "exec"), {})
    outcome = {"result": json.loads(captured.getvalue())}
except Exception as error:
    outcome = {"errorType": type(error).__name__, "error": str(error)}
outcome["activeIsTarget"] = app.activeDocument is doc
outcome["occurrenceTransforms"] = [
    cover.transform2.asArray(), pcb.transform2.asArray()]
outcome["transformWrites"] = cover.transformWrites + pcb.transformWrites
print(json.dumps(outcome))
`;

const runPython = (
  code: string,
  aliases: Readonly<Record<string, string>> = {}
) => {
  const result = spawnSync(
    process.env["PYTHON"] ?? "python3",
    ["-I", "-S", "-B", "-c", pythonHarness(code, aliases)],
    { encoding: "utf8", timeout: 15_000, maxBuffer: 2 * 1024 * 1024 }
  );
  assert.equal(result.status, 0, result.stderr);
  return JSON.parse(result.stdout) as {
    readonly result?: Record<string, unknown>;
    readonly errorType?: string;
    readonly error?: string;
    readonly activeIsTarget: boolean;
    readonly occurrenceTransforms: readonly (readonly number[])[];
    readonly transformWrites: number;
  };
};

const sample = {
  schemaVersion: 1,
  occurrences: [
    {
      ref: {
        token: "occ-cover",
        kind: "occurrence",
        name: "Cover:1",
        component: {
          token: "component-cover",
          kind: "component",
          name: "Cover",
        },
        path: "Cover:1",
      },
      axis: [0, 0, 1],
      distance: "30 mm",
      phase: "release",
      label: "cover",
    },
    {
      ref: {
        token: "occ-pcb",
        kind: "occurrence",
        name: "Pcb:1",
        component: { token: "component-pcb", kind: "component", name: "Pcb" },
        path: "Pcb:1",
      },
      axis: [0, 0, 1],
      distance: "15 mm",
      phase: "return",
      label: "pcb",
    },
  ],
  phases: ["cock", "release", "return"],
  disconnections: [
    {
      name: "clip",
      from: {
        token: "occ-cover",
        kind: "occurrence",
        component: {
          token: "component-cover",
          kind: "component",
          name: "Cover",
        },
        path: "Cover:1",
      },
      to: {
        token: "occ-pcb",
        kind: "occurrence",
        component: { token: "component-pcb", kind: "component", name: "Pcb" },
        path: "Pcb:1",
      },
    },
  ],
  duration: "2 s",
  fps: 30,
} satisfies JsonValue;

test("explode.plan is registered exactly once", () => {
  assert.equal(explodeMethods.length, 1);
});

test("explode.plan prepares a read-only minimal plan payload", async () => {
  const prepared = prepare(sample);
  const code = prepared.request.code;

  assert.deepEqual(prepared.request.document, document);
  assert.equal(prepared.request.resultMode, "none");
  assert.equal(
    prepared.sourceHash,
    createHash("sha256").update(code).digest("hex")
  );
  assert.match(code, /def explode_plan\(/);
  assert.match(code, /def _explode_plan_model\(/);
  assert.match(code, /def _explode_resolve_token_path_component\(/);
  assert.doesNotMatch(code, /def _explode_resolve_token_path\(/);
  assert.doesNotMatch(code, /def _explode_resolve_name|_cad_alias_snapshot/);
  assert.doesNotMatch(code, /def explode_render\(/);
  assert.doesNotMatch(code, /def _explode_frame_paths\(/);
  assert.doesNotMatch(
    code,
    /def _cad_basic_reference_name|def entities\(|def proxy\(/
  );
  assert.doesNotMatch(code, /saveAsImageFile|Matrix3D|Path\(/);

  await admission.check(admission.prepare(code));
  const native = preparePinnedPython(
    code,
    prepared.request.document,
    prepared.request.resultMode
  );
  assert.match(native.code, /returnValue/);
  assert.doesNotMatch(
    native.code,
    /saveAsImageFile|Matrix3D|_explode_frame_paths/
  );
  await admission.check(admission.prepare(native.code));

  const execution = runPython(code);
  assert.equal(execution.error, undefined);
  assert.equal(execution.activeIsTarget, true);
  assert.equal(execution.transformWrites, 0);
  const result = execution.result!;
  assert.equal(result["status"], "pass");
  assert.equal(result["success"], true);
  assert.equal(result["frameCount"], 61);
  assert.equal(result["durationSeconds"], 2);
  assert.equal(result["fps"], 30);
  assert.deepEqual(
    (result["phaseSchedule"] as { name: string }[]).map(({ name }) => name),
    ["cock", "release", "return"]
  );
  assert.deepEqual(
    (result["order"] as { label: string }[]).map(({ label }) => label),
    ["cover", "pcb"]
  );
  assert.deepEqual(result["blockers"], []);
  assert.deepEqual(result["cycles"], []);
  assert.equal(result["nativeStoryboardActionsCreated"], false);
  assert.equal(result["explodeIsNotServicePath"], true);

  const poses = result["poses"] as {
    readonly timeSeconds: number;
    readonly occurrences: readonly {
      readonly origin: readonly number[];
      readonly fraction: number;
    }[];
  }[];
  assert.equal(poses.length, 61);
  for (let frame = 0; frame < poses.length; frame += 1) {
    const time = frame / 30;
    const coverFraction = Math.max(0, Math.min(1, (time - 2 / 3) / (2 / 3)));
    const pcbFraction = Math.max(0, Math.min(1, (time - 4 / 3) / (2 / 3)));
    assert.ok(Math.abs(poses[frame]!.timeSeconds - time) < 1e-8);
    for (const [actual, start, distance, fraction] of [
      [poses[frame]!.occurrences[0]!, [0, 0, 0], 3, coverFraction],
      [poses[frame]!.occurrences[1]!, [1, 2, 3], 1.5, pcbFraction],
    ] as const) {
      assert.ok(Math.abs(actual.fraction - fraction) < 1e-8);
      for (let axis = 0; axis < 3; axis += 1)
        assert.ok(
          Math.abs(
            actual.origin[axis]! -
              (start[axis]! + (axis === 2 ? distance * fraction : 0))
          ) < 1e-8
        );
    }
  }
  assert.equal(
    (result["trails"] as { points: readonly unknown[] }[])[0]!.points.length,
    61
  );
  assert.equal((result["balloons"] as unknown[]).length, 2);
});

test("explode.plan observes absent occurrence aliases and emits only name lookup code", async () => {
  const namedData: JsonValue = {
    ...sample,
    occurrences: [
      {
        ...(sample.occurrences[0] as Record<string, JsonValue>),
        ref: "Cover:1",
      },
      { ...(sample.occurrences[1] as Record<string, JsonValue>), ref: "Pcb:1" },
    ],
    disconnections: [{ name: "clip", from: "Cover:1", to: "Pcb:1" }],
  };
  const prepared = prepareObserved(namedData, {
    "Cover:1": null,
    "Pcb:1": null,
  });
  const code = prepared.request.code;
  assert.match(code, /def _explode_resolve_name_absent\(/);
  assert.doesNotMatch(code, /def _explode_resolve_name_present\(/);
  assert.doesNotMatch(code, /def _explode_resolve_token\(/);
  assert.match(code, /_cad_alias_assert_absent/);
  const native = await checkObserved(prepared);
  assert.match(native.code, /def _explode_resolve_name_absent\(/);
  assert.doesNotMatch(
    native.code,
    /def _explode_resolve_name_present|def _explode_resolve_token\(|_reference_query_resolve_for_plan/
  );

  const execution = runPython(code);
  assert.equal(execution.error, undefined);
  assert.equal(execution.activeIsTarget, true);
  assert.equal(execution.transformWrites, 0);
  assert.equal(execution.result?.["status"], "pass");
});

test("explode.plan preserves observed alias targets and guards their raw snapshots", async () => {
  const aliases = {
    "Cover alias": JSON.stringify({
      token: "occ-cover",
      kind: "occurrence",
    }),
    "Pcb alias": JSON.stringify({
      token: "occ-pcb",
      kind: "occurrence",
    }),
  };
  const namedData: JsonValue = {
    ...sample,
    occurrences: [
      {
        ...(sample.occurrences[0] as Record<string, JsonValue>),
        ref: "Cover alias",
      },
      {
        ...(sample.occurrences[1] as Record<string, JsonValue>),
        ref: "Pcb alias",
      },
    ],
    disconnections: [{ name: "clip", from: "Cover alias", to: "Pcb alias" }],
  };
  const prepared = prepareObserved(namedData, aliases);
  const code = prepared.request.code;
  assert.match(code, /def _explode_resolve_name_present\(/);
  assert.match(code, /def _explode_resolve_token\(/);
  assert.match(code, /_cad_alias_assert_current/);
  assert.doesNotMatch(code, /_explode_resolve_token_path_component/);
  const native = await checkObserved(prepared);
  assert.match(native.code, /def _explode_resolve_name_present\(/);
  assert.match(native.code, /def _explode_resolve_token\(/);
  assert.doesNotMatch(native.code, /def _explode_resolve_token_path_component/);

  const execution = runPython(code, aliases);
  assert.equal(execution.error, undefined);
  assert.equal(execution.activeIsTarget, true);
  assert.equal(execution.transformWrites, 0);
  assert.equal(execution.result?.["status"], "pass");
});

test("explode.plan query references compile one exact occurrence-query profile", async () => {
  const queryData: JsonValue = {
    ...sample,
    occurrences: [
      {
        ...(sample.occurrences[0] as Record<string, JsonValue>),
        ref: {
          kind: "occurrence",
          query: {
            kind: "occurrence",
            filters: { name: "Cover:1" },
          },
        },
      },
      {
        ...(sample.occurrences[1] as Record<string, JsonValue>),
        ref: {
          kind: "occurrence",
          query: {
            kind: "occurrence",
            filters: { name: "Pcb:1" },
          },
        },
      },
    ],
    disconnections: [],
  };
  const prepared = prepareObserved(queryData, {});
  const code = prepared.request.code;
  assert.match(code, /def _reference_query_resolve_for_plan\(/);
  assert.match(code, /def _reference_query_candidates_occurrence_scoped\(/);
  assert.doesNotMatch(code, /def _reference_query_filter_adjacency_reasons\(/);
  assert.doesNotMatch(code, /def _explode_resolve_name_absent\(/);
  const native = await checkObserved(prepared);
  assert.match(native.code, /def _reference_query_resolve_for_plan\(/);
  assert.match(
    native.code,
    /def _reference_query_candidates_occurrence_scoped\(/
  );
  assert.doesNotMatch(native.code, /def _explode_resolve_name_absent\(/);

  const execution = runPython(code);
  assert.equal(execution.error, undefined);
  assert.equal(execution.activeIsTarget, true);
  assert.equal(execution.transformWrites, 0);
  assert.equal(execution.result?.["status"], "pass");
});

test("explode.plan resolves an observed alias whose exact target is an occurrence query", async () => {
  const aliases = {
    "Cover query": JSON.stringify({
      kind: "occurrence",
      query: {
        kind: "occurrence",
        filters: { name: "Cover:1" },
      },
    }),
    "Pcb query": JSON.stringify({
      kind: "occurrence",
      query: {
        kind: "occurrence",
        filters: { name: "Pcb:1" },
      },
    }),
  };
  const queryData: JsonValue = {
    ...sample,
    occurrences: [
      {
        ...(sample.occurrences[0] as Record<string, JsonValue>),
        ref: "Cover query",
      },
      {
        ...(sample.occurrences[1] as Record<string, JsonValue>),
        ref: "Pcb query",
      },
    ],
    disconnections: [],
  };
  const prepared = prepareObserved(queryData, aliases);
  const code = prepared.request.code;
  assert.match(code, /def _explode_resolve_name_present\(/);
  assert.match(code, /def _reference_query_resolve_for_plan\(/);
  assert.doesNotMatch(code, /def _explode_resolve_token\(/);
  assert.doesNotMatch(code, /def _reference_query_filter_adjacency_reasons\(/);
  const native = await checkObserved(prepared);
  assert.match(native.code, /def _explode_resolve_name_present\(/);
  assert.match(native.code, /def _reference_query_resolve_for_plan\(/);
  assert.doesNotMatch(native.code, /def _explode_resolve_token\(/);

  const execution = runPython(code, aliases);
  assert.equal(execution.error, undefined);
  assert.equal(execution.activeIsTarget, true);
  assert.equal(execution.transformWrites, 0);
  assert.equal(execution.result?.["status"], "pass");
});

test("explode.plan keeps physical occurrence matches when an alias also resolves", async () => {
  const aliases = {
    "Cover:1": JSON.stringify({
      token: "occ-pcb",
      kind: "occurrence",
    }),
  };
  const collisionData: JsonValue = {
    ...sample,
    occurrences: [
      {
        ...(sample.occurrences[0] as Record<string, JsonValue>),
        ref: "Cover:1",
      },
      {
        ...(sample.occurrences[1] as Record<string, JsonValue>),
        ref: { token: "occ-pcb", kind: "occurrence" },
      },
    ],
    disconnections: [],
  };
  const prepared = prepareObserved(collisionData, aliases);
  const execution = runPython(prepared.request.code, aliases);
  assert.equal(execution.errorType, "ValueError");
  assert.match(execution.error ?? "", /expected one match, found 2/);
  assert.equal(execution.transformWrites, 0);
});

test("explode.plan rejects query closures that need unresolved references or multiple profiles", () => {
  const nestedQuery: JsonValue = {
    ...sample,
    occurrences: [
      {
        ...(sample.occurrences[0] as Record<string, JsonValue>),
        ref: {
          kind: "occurrence",
          query: {
            kind: "occurrence",
            scope: {
              component: { token: "component-root", kind: "component" },
            },
          },
        },
      },
    ],
    disconnections: [],
  };
  assert.throws(
    () => prepareObserved(nestedQuery, {}),
    /without nested reference resolution/
  );

  const mixedProfiles: JsonValue = {
    ...sample,
    occurrences: [
      {
        ...(sample.occurrences[0] as Record<string, JsonValue>),
        ref: {
          kind: "occurrence",
          query: { kind: "occurrence" },
        },
      },
      {
        ...(sample.occurrences[1] as Record<string, JsonValue>),
        ref: {
          kind: "occurrence",
          query: { kind: "occurrence", instances: true },
        },
      },
    ],
    disconnections: [],
  };
  assert.throws(
    () => prepareObserved(mixedProfiles, {}),
    /one exact query-reference capability profile/
  );
});
