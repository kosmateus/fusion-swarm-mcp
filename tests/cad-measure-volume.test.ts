import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import path from "node:path";
import test from "node:test";
import type { ExecuteRequest, JobView, JsonValue } from "../src/contracts";
import { createCadRuntime } from "../src/cad/compiler";
import {
  cadObservedMeasureVolumeOperation,
  createCadMeasureVolumeObservedPlanner,
  cadMeasureVolumeSourcePlan,
} from "../src/cad/measure-volume";
import { createCadObservedAdmission } from "../src/cad/observed-admission";
import {
  cadObservedChildRequestId,
  type CadObservationJournal,
  type CadObservedRoot,
} from "../src/cad/observed-advance";
import { createCadObservedBuildFence } from "../src/cad/observed-build";
import { createPythonAdmission } from "../src/python";
import { preparePinnedPython } from "../src/runtime/python";

const sourcePath = path.resolve("src/cad/measure-volume.py");
const typingRoot = path.resolve("runtime/python/typing");
const admission = createPythonAdmission({ typingRoot });
const checkNativeAdmission = async (request: ExecuteRequest) => {
  const native = preparePinnedPython(
    request.code,
    request.document,
    request.resultMode,
    request.activateDocument,
    request.documentBinding
  );
  const certificate = await admission.check(
    admission.prepare(native.admissionCode)
  );
  assert.equal(certificate.report.status, "passed");
  certificate.fence(native.admissionCode);
  assert.equal(
    native.sourceHash,
    createHash("sha256").update(request.code).digest("hex")
  );
  assert.equal(
    native.wireHash,
    createHash("sha256").update(native.code).digest("hex")
  );
  return native;
};

const runHandler = (
  data: unknown,
  options: {
    readonly kind?: string;
    readonly physicalVolume?: number | string;
    readonly componentLocal?: boolean;
  } = {}
): Record<string, unknown> => {
  const harness = [
    "import json, sys, types",
    "from pathlib import Path",
    "adsk = types.ModuleType('adsk')",
    "adsk.core = types.ModuleType('adsk.core')",
    "adsk.fusion = types.ModuleType('adsk.fusion')",
    "adsk.fusion.CalculationAccuracy = types.SimpleNamespace(HighCalculationAccuracy='high')",
    "sys.modules['adsk'] = adsk",
    "sys.modules['adsk.core'] = adsk.core",
    "sys.modules['adsk.fusion'] = adsk.fusion",
    "def _cad_kind(entity):",
    "    return {'BRepBody': 'body', 'BRepFace': 'face', 'Component': 'component', 'Occurrence': 'occurrence'}.get(entity.objectType.split('::')[-1], entity.objectType)",
    "def _cad_owner(entity):",
    "    kind = _cad_kind(entity)",
    "    return entity if kind == 'component' else getattr(entity, 'component', getattr(entity, 'parentComponent', None))",
    "class CadContext: pass",
    "class _CadDocumentContext: pass",
    "namespace = {'CadContext': CadContext, '_CadDocumentContext': _CadDocumentContext, '_cad_kind': _cad_kind, '_cad_owner': _cad_owner}",
    "source = Path(sys.argv[1]).read_text()",
    "exec(compile(source, sys.argv[1], 'exec'), namespace)",
    "case = json.loads(sys.stdin.read())",
    "events = []",
    "class Collection:",
    "    def __init__(self, values=()):",
    "        self.values = list(values)",
    "    @property",
    "    def count(self):",
    "        return len(self.values)",
    "    def item(self, index):",
    "        return self.values[index]",
    "class Root:",
    "    objectType = 'adsk::fusion::Component'",
    "    entityToken = 'root-token'",
    "    name = 'root'",
    "    assemblyContext = None",
    "    def getPhysicalProperties(self, accuracy):",
    "        events.append('physical-properties-' + str(accuracy))",
    "        return types.SimpleNamespace(volume=case['physicalVolume'])",
    "root = Root()",
    "class Child:",
    "    objectType = 'adsk::fusion::Component'",
    "    entityToken = 'component-1'",
    "    name = 'Part'",
    "    def getPhysicalProperties(self, accuracy):",
    "        events.append('physical-properties-' + str(accuracy))",
    "        return types.SimpleNamespace(volume=case['physicalVolume'])",
    "child = Child()",
    "class Entity:",
    "    objectType = 'adsk::fusion::' + case.get('kind', 'BRepBody')",
    "    entityToken = 'body-1'",
    "    name = 'BodyA'",
    "    def __init__(self, parent):",
    "        self.parentComponent = parent",
    "        self.component = parent",
    "        self.assemblyContext = None",
    "        self.fullPathName = 'Part:1'",
    "    def getPhysicalProperties(self, accuracy):",
    "        events.append('physical-properties-' + str(accuracy))",
    "        return types.SimpleNamespace(volume=case['physicalVolume'])",
    "parent = child if case.get('componentLocal') else root",
    "entity = root if case.get('kind') == 'Component' else Entity(parent)",
    "if case.get('kind') == 'Occurrence':",
    "    root.allOccurrences = Collection([entity])",
    "else:",
    "    root.allOccurrences = Collection()",
    "class Context:",
    "    def __init__(self):",
    "        self.root = root",
    "    def resolve(self, ref):",
    "        events.append('resolve')",
    "        return entity",
    "    def ref(self, value):",
    "        if value == self.root: return {'kind': 'component', 'name': 'root'}",
    "        kind = _cad_kind(value)",
    "        result = {'token': getattr(value, 'entityToken', None), 'kind': kind, 'name': getattr(value, 'name', None)}",
    "        owner = _cad_owner(value)",
    "        if owner is not None and owner != value: result['component'] = self.ref(owner)",
    "        occurrence = getattr(value, 'assemblyContext', None)",
    "        if occurrence is not None and kind != 'occurrence': result['occurrence'] = self.ref(occurrence)",
    "        if kind == 'occurrence': result['path'] = value.fullPathName",
    "        return result",
    "try:",
    "    result = namespace['_measure_volume'](Context(), case['data'])",
    "    print(json.dumps({'result': result, 'events': events}, allow_nan=False))",
    "except Exception as error:",
    "    print(json.dumps({'error': type(error).__name__, 'message': str(error), 'events': events}))",
    "",
  ].join("\n");
  const result = spawnSync(
    process.env["PYTHON"] ?? "python3",
    ["-I", "-S", "-B", "-c", harness, sourcePath],
    {
      input: JSON.stringify({
        data,
        kind: options.kind ?? "BRepBody",
        physicalVolume: options.physicalVolume ?? 1.25,
        componentLocal: options.componentLocal ?? false,
      }),
      encoding: "utf8",
      timeout: 15_000,
      maxBuffer: 1024 * 1024,
    }
  );
  assert.equal(result.status, 0, result.stderr);
  return JSON.parse(result.stdout) as Record<string, unknown>;
};

test("volume measurement matches the independent historical unit oracle", () => {
  const expected: ReadonlyArray<{
    readonly units?: string;
    readonly value: number;
  }> = [
    { value: 1250 },
    { units: "mm3", value: 1250 },
    { units: "cm3", value: 1.25 },
    { units: "m3", value: 0.0000012499999999999999 },
  ];

  for (const row of expected) {
    const { units, value } = row;
    const run = runHandler({
      ref: "BodyA",
      ...(units === undefined ? {} : { units }),
    });
    assert.deepEqual(run, {
      result: {
        value,
        units: units ?? "mm3",
        dimension: "volume",
        ref: {
          token: "body-1",
          kind: "body",
          name: "BodyA",
          component: { kind: "component", name: "root" },
        },
        method: "physical properties, high calculation accuracy",
        context: {
          space: "assembly",
          component: { kind: "component", name: "root" },
        },
      },
      events: ["resolve", "physical-properties-high"],
    });
  }
});

test("root component and root occurrence keep historical reference and frame values", () => {
  const component = runHandler({ ref: "root" }, { kind: "Component" });
  assert.deepEqual((component["result"] as Record<string, unknown>)["ref"], {
    kind: "component",
    name: "root",
  });

  const occurrence = runHandler({ ref: "Part:1" }, { kind: "Occurrence" });
  const result = occurrence["result"] as Record<string, unknown>;
  assert.deepEqual(result["ref"], {
    token: "body-1",
    kind: "occurrence",
    name: "BodyA",
    component: { kind: "component", name: "root" },
    path: "Part:1",
  });
  assert.deepEqual(result["context"], {
    space: "assembly",
    component: { kind: "component", name: "root" },
  });

  const localBody = runHandler({ ref: "BodyA" }, { componentLocal: true })[
    "result"
  ] as Record<string, unknown>;
  const childReference = {
    token: "component-1",
    kind: "component",
    name: "Part",
  };
  assert.deepEqual(localBody["context"], {
    space: "component local",
    component: childReference,
  });
  assert.deepEqual(
    (localBody["ref"] as Record<string, unknown>)["component"],
    childReference
  );
});

test("invalid units fail before the physical-properties SDK call", () => {
  assert.deepEqual(runHandler({ ref: "BodyA", units: "mm" }), {
    error: "ValueError",
    message: "Unsupported volume units: mm",
    events: ["resolve"],
  });
});

test("unsupported resolved kinds fail before physical properties", () => {
  assert.deepEqual(runHandler({ ref: "FaceA" }, { kind: "BRepFace" }), {
    error: "ValueError",
    message: "volume requires a body, component, or occurrence",
    events: ["resolve"],
  });
});

test("non-finite physical volume is rejected after the SDK result is read", () => {
  assert.deepEqual(runHandler({ ref: "BodyA" }, { physicalVolume: "nan" }), {
    error: "ValueError",
    message: "Measurement is non-finite",
    events: ["resolve", "physical-properties-high"],
  });
});

const observedRoot = (
  data: JsonValue,
  requestId = "measure-volume-root"
): CadObservedRoot => ({
  clientId: "test-client",
  requestId,
  buildId: "measure-volume-build",
  input: {
    operation: "measure.volume",
    data,
    document: { name: "Owned", creationId: "owned-cid" },
  },
});

const aliasObservation = (
  root: CadObservedRoot,
  aliases: JsonValue
): JsonValue => ({
  stdout: JSON.stringify({
    version: 1,
    document: root.input.document,
    aliases,
  }),
  stderr: "",
  returnValue: null,
});

const runPreparedHandler = (
  input: {
    readonly data: JsonValue;
    readonly document: { readonly name: string; readonly creationId: string };
  },
  options: {
    readonly kind?: string;
    readonly physicalVolume?: number;
    readonly snapshot?: Readonly<Record<string, string | null>>;
    readonly liveAliases?: Readonly<Record<string, string | null>>;
    readonly mutateAliasAfterPhysical?: Readonly<Record<string, string | null>>;
  } = {}
): Record<string, unknown> => {
  const snapshot = options.snapshot ?? {};
  const method = cadMeasureVolumeSourcePlan(input, snapshot);
  const prepared = createCadRuntime({
    sourceRoot: process.cwd(),
    methods: [method],
  }).prepare({ operation: "measure.volume", ...input });
  const harness = [
    "import json, sys, types",
    "case = json.loads(sys.stdin.read())",
    "events = []",
    "class Collection:",
    "    def __init__(self, values=()): self.values = list(values)",
    "    @property",
    "    def count(self): return len(self.values)",
    "    def item(self, index): return self.values[index]",
    "class Root:",
    "    objectType = 'adsk::fusion::Component'",
    "    entityToken = 'root-token'",
    "    name = 'root'",
    "    assemblyContext = None",
    "    def getPhysicalProperties(self, accuracy):",
    "        events.append('root-' + str(accuracy))",
    "        return types.SimpleNamespace(volume=case['physicalVolume'])",
    "root = Root()",
    "class Entity:",
    "    objectType = 'adsk::fusion::' + case.get('kind', 'BRepBody')",
    "    def __init__(self, parent, name='BodyA', token='body-1', kind=None):",
    "        self.objectType = 'adsk::fusion::' + (kind or case.get('kind', 'BRepBody'))",
    "        self.entityToken = token",
    "        self.name = name",
    "        self.parentComponent = parent",
    "        self.component = parent",
    "        self.assemblyContext = None",
    "        self.fullPathName = name if (kind or case.get('kind')) == 'Occurrence' else 'Part:1'",
    "    def getPhysicalProperties(self, accuracy):",
    "        events.append('entity-' + str(accuracy))",
    "        case['aliases'].update(case.get('mutateAliasAfterPhysical', {}))",
    "        return types.SimpleNamespace(volume=case['physicalVolume'])",
    "    def createForAssemblyContext(self, occurrence):",
    "        proxy = Entity(self.parentComponent, self.name, self.entityToken, 'BRepBody')",
    "        proxy.assemblyContext = occurrence",
    "        return proxy",
    "entity = root if case.get('kind') == 'Component' else Entity(root, kind=case.get('kind', 'BRepBody'))",
    "aliasEntity = Entity(root, 'BodyB', 'body-2', 'BRepBody')",
    "occurrence = Entity(root, 'Part:1', 'occ-1', 'Occurrence')",
    "root.allOccurrences = Collection([occurrence])",
    "root.bRepBodies = Collection([entity, aliasEntity] if case.get('kind', 'BRepBody') == 'BRepBody' else [])",
    "root.sketches = Collection()",
    "root.features = Collection()",
    "root.constructionPlanes = Collection()",
    "root.constructionAxes = Collection()",
    "root.constructionPoints = Collection()",
    "class Attributes:",
    "    def itemByName(self, group, name):",
    "        value = case['aliases'].get(name)",
    "        return types.SimpleNamespace(value=value) if value is not None else None",
    "root.attributes = Attributes()",
    "class Design:",
    "    def __init__(self, doc):",
    "        self.parentDocument = doc",
    "        self.rootComponent = root",
    "        self.allComponents = Collection([root])",
    "        self.allParameters = Collection()",
    "    @staticmethod",
    "    def cast(value): return value",
    "    def findEntityByToken(self, token): return [candidate for candidate in (root, entity, aliasEntity, occurrence) if token == candidate.entityToken]",
    "class Document:",
    "    name = case['document']['name']",
    "    creationId = case['document']['creationId']",
    "    isValid = True",
    "    def __init__(self): self.products = Products(self)",
    "class Products:",
    "    def __init__(self, doc): self.design = Design(doc)",
    "    def itemByProductType(self, product_type): return self.design",
    "doc = Document()",
    "class Documents(Collection): pass",
    "app = types.SimpleNamespace(documents=Documents([doc]))",
    "adsk = types.ModuleType('adsk')",
    "adsk.core = types.ModuleType('adsk.core')",
    "adsk.fusion = types.ModuleType('adsk.fusion')",
    "adsk.core.Application = type('Application', (), {'get': staticmethod(lambda: app)})",
    "adsk.fusion.Design = Design",
    "adsk.fusion.CalculationAccuracy = types.SimpleNamespace(HighCalculationAccuracy='high')",
    "sys.modules['adsk'] = adsk",
    "sys.modules['adsk.core'] = adsk.core",
    "sys.modules['adsk.fusion'] = adsk.fusion",
    "try:",
    "    exec(compile(case['code'], '<prepared-measure-volume>', 'exec'), {})",
    "except Exception as error:",
    "    print(json.dumps({'error': type(error).__name__, 'message': str(error), 'events': events}))",
    "else:",
    "    print(json.dumps({'events': events}))",
    "",
  ].join("\n");
  const result = spawnSync(
    process.env["PYTHON"] ?? "python3",
    ["-I", "-S", "-B", "-c", harness],
    {
      input: JSON.stringify({
        code: prepared.request.code,
        kind: options.kind ?? "BRepBody",
        physicalVolume: options.physicalVolume ?? 1.25,
        aliases: options.liveAliases ?? snapshot,
        mutateAliasAfterPhysical: options.mutateAliasAfterPhysical ?? {},
        document: input.document,
      }),
      encoding: "utf8",
      timeout: 15_000,
      maxBuffer: 1024 * 1024,
    }
  );
  assert.equal(result.status, 0, result.stderr);
  const lines = result.stdout.trim().split("\n");
  const first = JSON.parse(lines[0] ?? "null") as Record<string, unknown>;
  if (Object.hasOwn(first, "error")) return first;
  return {
    result: first,
    events: (JSON.parse(lines.at(-1) ?? "null") as { events: string[] }).events,
  };
};

test("root input avoids unnecessary alias discovery and preserves the child identity", () => {
  const root = observedRoot({ ref: "root" });
  const planner = createCadMeasureVolumeObservedPlanner({
    sourceRoot: process.cwd(),
    build: createCadObservedBuildFence(root.buildId),
  });
  const step = planner.next(root, []);
  assert.equal(step.kind, "execute");
  assert.equal(
    step.prepared.request.requestId,
    cadObservedChildRequestId(root, 0)
  );
  assert.deepEqual(step.prepared.request.document, root.input.document);
  assert.match(step.prepared.request.code, /_measure_volume_root/);
  assert.doesNotMatch(step.prepared.request.code, /_cad_alias_snapshot/);
});

test("a name alias that reveals a query prepares only its planned resolver", async () => {
  const root = observedRoot({ ref: "Part" });
  const planner = createCadMeasureVolumeObservedPlanner({
    sourceRoot: process.cwd(),
    build: createCadObservedBuildFence(root.buildId),
  });
  const first = planner.next(root, []);
  assert.equal(first.kind, "observe");
  assert.match(first.prepared.request.code, /_cad_alias_snapshot/);
  const second = planner.next(root, [
    aliasObservation(root, {
      Part: JSON.stringify({
        query: { kind: "body", filters: { name: "BodyB" } },
      }),
    }),
  ]);
  assert.equal(second.kind, "execute");
  assert.match(second.prepared.request.code, /_measure_volume_resolve_query/);
  assert.match(
    second.prepared.request.code,
    /_reference_query_candidates_for_plan_0/
  );
  assert.doesNotMatch(second.prepared.request.code, /def _entity_query\(/);
  assert.doesNotMatch(second.prepared.request.code, /TemporaryBRepManager/);
  assert.deepEqual(
    runPreparedHandler(
      {
        data: root.input.data,
        document: { name: "Owned", creationId: "owned-cid" },
      },
      {
        snapshot: {
          Part: JSON.stringify({
            query: { kind: "body", filters: { name: "BodyB" } },
          }),
        },
      }
    ),
    {
      result: {
        value: 1250,
        units: "mm3",
        dimension: "volume",
        ref: {
          token: "body-2",
          kind: "body",
          name: "BodyB",
          component: { kind: "component", name: "root" },
        },
        method: "physical properties, high calculation accuracy",
        context: {
          space: "assembly",
          component: { kind: "component", name: "root" },
        },
      },
      events: ["entity-high"],
    }
  );
  await checkNativeAdmission(second.prepared.request);
});

test("root candidate payload contains only volume logic plus pinned document identity", async () => {
  const input = {
    data: { ref: "root" },
    document: { name: "Owned", creationId: "owned-cid" },
  };
  const method = cadMeasureVolumeSourcePlan(input);
  const prepared = createCadRuntime({
    sourceRoot: process.cwd(),
    methods: [method],
  }).prepare({ operation: "measure.volume", ...input });
  const code = prepared.request.code;
  assert.match(code, /_measure_volume_root/);
  assert.match(code, /CalculationAccuracy\.HighCalculationAccuracy/);
  assert.match(code, /identity\.assert_identity\(\)/);
  for (const unused of [
    "CadContext",
    "_cad_entity_context",
    "_entity_query",
    "_measure_volume_context",
    "_measure_volume_ref",
    "_MeasureVolumePropertiesProvider",
    "measureMinimumDistance",
    "TemporaryBRepManager",
  ])
    assert.doesNotMatch(code, new RegExp(unused), unused);

  const native = await checkNativeAdmission(prepared.request);
  assert.doesNotMatch(
    native.code,
    /class CadContext|_measure_volume_resolve_query/
  );
});

test("prepared candidates execute on the pinned document and return the physical volume", () => {
  const document = { name: "Owned", creationId: "owned-cid" };
  assert.deepEqual(
    runPreparedHandler(
      { data: { ref: "root" }, document },
      { kind: "Component" }
    ),
    {
      result: {
        value: 1250,
        units: "mm3",
        dimension: "volume",
        ref: { kind: "component", name: "root" },
        method: "physical properties, high calculation accuracy",
        context: {
          space: "assembly",
          component: { kind: "component", name: "root" },
        },
      },
      events: ["root-high"],
    }
  );
});

test("prepared query reference uses only its selected query plan", async () => {
  const input = {
    data: {
      ref: { query: { kind: "body", filters: { name: "BodyA" } } },
    },
    document: { name: "Owned", creationId: "owned-cid" },
  };
  const method = cadMeasureVolumeSourcePlan(input);
  const prepared = createCadRuntime({
    sourceRoot: process.cwd(),
    methods: [method],
  }).prepare({ operation: "measure.volume", ...input });
  const code = prepared.request.code;

  assert.match(code, /_reference_query_candidates_for_plan_0/);
  assert.match(code, /_measure_volume_resolve_query/);
  for (const unused of [
    "def _entity_query(",
    "def _entity_stats(",
    "def _entity_group_rows(",
    "TemporaryBRepManager",
    "measureMinimumDistance",
  ])
    assert.equal(code.includes(unused), false, unused);
  assert.deepEqual(runPreparedHandler(input), {
    result: {
      value: 1250,
      units: "mm3",
      dimension: "volume",
      ref: {
        token: "body-1",
        kind: "body",
        name: "BodyA",
        component: { kind: "component", name: "root" },
      },
      method: "physical properties, high calculation accuracy",
      context: {
        space: "assembly",
        component: { kind: "component", name: "root" },
      },
    },
    events: ["entity-high"],
  });
  const native = await checkNativeAdmission(prepared.request);
  assert.match(native.code, /_reference_query_candidates_for_plan_0/);
  assert.doesNotMatch(native.code, /def _entity_query\(/);
});

test("prepared nested query references compose separate observed plans", async () => {
  const input = {
    data: {
      ref: {
        query: {
          kind: "body",
          filters: {
            adjacency: {
              kind: "edge",
              filters: { name: "Adjacent" },
              refs: [{ query: { filters: { name: "Target edge" } } }],
            },
          },
        },
      },
    },
    document: { name: "Owned", creationId: "owned-cid" },
  };
  const method = cadMeasureVolumeSourcePlan(input);
  const prepared = createCadRuntime({
    sourceRoot: process.cwd(),
    methods: [method],
  }).prepare({ operation: "measure.volume", ...input });
  const code = prepared.request.code;

  assert.match(code, /_reference_query_candidates_for_plan_0/);
  assert.match(code, /_reference_query_candidates_for_plan_1/);
  assert.match(code, /_reference_query_resolve_for_plan_1/);
  assert.match(code, /"kind": "edge"/);
  assert.doesNotMatch(code, /def _entity_query\(/);
  const native = await checkNativeAdmission(prepared.request);
  assert.match(native.code, /_cad_resolve_basic_reference/);
  assert.doesNotMatch(native.code, /_measure_volume_root|def _entity_query\(/);
});

test("prepared body-name resolution uses the canonical basic-reference resolver", async () => {
  const input = {
    data: { ref: "BodyA" },
    document: { name: "Owned", creationId: "owned-cid" },
  };
  const method = cadMeasureVolumeSourcePlan(input, { BodyA: null });
  const prepared = createCadRuntime({
    sourceRoot: process.cwd(),
    methods: [method],
  }).prepare({ operation: "measure.volume", ...input });
  const code = prepared.request.code;

  assert.match(code, /class CadContext/);
  assert.match(code, /def _cad_entity_candidate_bodies/);
  assert.match(code, /def _cad_resolve_basic_reference/);
  assert.match(code, /_cad_alias_assert_absent/);
  assert.match(code, /_measure_volume_entity/);
  for (const unused of [
    "_CadQueryContext",
    "_entity_query",
    "_entity_stats",
    "_measure_volume_root",
    "_measure_volume_candidates_untyped",
    "measureMinimumDistance",
    "TemporaryBRepManager",
  ])
    assert.doesNotMatch(code, new RegExp(unused), unused);

  const result = runPreparedHandler(input, {
    snapshot: { BodyA: null },
  });
  assert.deepEqual(result, {
    result: {
      value: 1250,
      units: "mm3",
      dimension: "volume",
      ref: {
        token: "body-1",
        kind: "body",
        name: "BodyA",
        component: { kind: "component", name: "root" },
      },
      method: "physical properties, high calculation accuracy",
      context: {
        space: "assembly",
        component: { kind: "component", name: "root" },
      },
    },
    events: ["entity-high"],
  });
  const native = await checkNativeAdmission(prepared.request);
  assert.match(native.code, /_cad_alias_assert_absent/);
  assert.doesNotMatch(
    native.code,
    /_cad_alias_assert_current|def _entity_query\(/
  );
});

test("prepared ordinary aliases preserve canonical matches and guard raw snapshot bytes", async () => {
  const input = {
    data: { ref: "AliasBody" },
    document: { name: "Owned", creationId: "owned-cid" },
  };
  const snapshot = { AliasBody: '"BodyB"', BodyB: null };
  const method = cadMeasureVolumeSourcePlan(input, snapshot);
  const prepared = createCadRuntime({
    sourceRoot: process.cwd(),
    methods: [method],
  }).prepare({ operation: "measure.volume", ...input });
  const code = prepared.request.code;

  assert.match(code, /_cad_alias_assert_current/);
  assert.match(code, /_cad_alias_assert_absent/);
  assert.match(code, /matches\.append\(self\._proxy\(target, occurrence\)\)/);
  assert.equal(code.match(/_cad_alias_assert_current\(ctx\.root/g)?.length, 2);
  assert.equal(code.match(/_cad_alias_assert_absent\(ctx\.root/g)?.length, 2);
  assert.doesNotMatch(code, /_entity_query|TemporaryBRepManager/);
  assert.deepEqual(runPreparedHandler(input, { snapshot }), {
    result: {
      value: 1250,
      units: "mm3",
      dimension: "volume",
      ref: {
        token: "body-2",
        kind: "body",
        name: "BodyB",
        component: { kind: "component", name: "root" },
      },
      method: "physical properties, high calculation accuracy",
      context: {
        space: "assembly",
        component: { kind: "component", name: "root" },
      },
    },
    events: ["entity-high"],
  });

  assert.deepEqual(
    runPreparedHandler(input, {
      snapshot,
      liveAliases: { AliasBody: '"BodyA"', BodyB: null },
    }),
    {
      error: "RuntimeError",
      message: "Entity alias changed after its reference snapshot",
      events: [],
    }
  );
  assert.deepEqual(
    runPreparedHandler(input, {
      snapshot,
      mutateAliasAfterPhysical: { AliasBody: '"BodyA"' },
    }),
    {
      error: "RuntimeError",
      message: "Entity alias changed after its reference snapshot",
      events: ["entity-high"],
    }
  );

  const native = await checkNativeAdmission(prepared.request);
  assert.match(native.code, /Component and occurrence contexts disagree/);
  assert.doesNotMatch(native.code, /_measure_volume_candidates_untyped/);
});

test("prepared name aliases preserve physical matches and unique resolution", () => {
  const input = {
    data: { ref: "BodyA" },
    document: { name: "Owned", creationId: "owned-cid" },
  };
  const snapshot = { BodyA: '"BodyB"', BodyB: null };
  const result = runPreparedHandler(input, { snapshot });
  assert.deepEqual(result, {
    error: "ValueError",
    message: "Reference BodyA: expected one match, found 2",
    events: [],
  });
});

test("prepared named body references retain their component scope", async () => {
  const input = {
    data: {
      ref: {
        name: "BodyA",
        kind: "body",
        component: { token: "root-token", kind: "component" },
      },
    },
    document: { name: "Owned", creationId: "owned-cid" },
  };
  const snapshot = { BodyA: null };
  const method = cadMeasureVolumeSourcePlan(input, snapshot);
  const prepared = createCadRuntime({
    sourceRoot: process.cwd(),
    methods: [method],
  }).prepare({ operation: "measure.volume", ...input });
  const code = prepared.request.code;

  assert.match(code, /_cad_entity_candidate_bodies/);
  assert.match(code, /findEntityByToken/);
  assert.match(code, /Component and occurrence contexts disagree/);
  assert.doesNotMatch(code, /_measure_volume_candidates_untyped|_entity_query/);
  assert.deepEqual(runPreparedHandler(input, { snapshot }), {
    result: {
      value: 1250,
      units: "mm3",
      dimension: "volume",
      ref: {
        token: "body-1",
        kind: "body",
        name: "BodyA",
        component: { kind: "component", name: "root" },
      },
      method: "physical properties, high calculation accuracy",
      context: {
        space: "assembly",
        component: { kind: "component", name: "root" },
      },
    },
    events: ["entity-high"],
  });
  const native = await checkNativeAdmission(prepared.request);
  assert.match(native.code, /root\.allOccurrences/);
  assert.doesNotMatch(native.code, /_measure_volume_candidates_untyped/);
});

test("prepared occurrence-name reference selects only occurrences", async () => {
  const input = {
    data: { ref: { name: "Part:1", kind: "occurrence" } },
    document: { name: "Owned", creationId: "owned-cid" },
  };
  const snapshot = { "Part:1": null };
  const method = cadMeasureVolumeSourcePlan(input, snapshot);
  const prepared = createCadRuntime({
    sourceRoot: process.cwd(),
    methods: [method],
  }).prepare({ operation: "measure.volume", ...input });
  const code = prepared.request.code;

  assert.match(code, /root\.allOccurrences/);
  assert.match(code, /fullPathName/);
  assert.doesNotMatch(code, /_measure_volume_candidates_untyped|_entity_query/);
  assert.deepEqual(runPreparedHandler(input, { snapshot }), {
    result: {
      value: 1250,
      units: "mm3",
      dimension: "volume",
      ref: {
        token: "occ-1",
        kind: "occurrence",
        name: "Part:1",
        component: { kind: "component", name: "root" },
        path: "Part:1",
      },
      method: "physical properties, high calculation accuracy",
      context: {
        space: "assembly",
        component: { kind: "component", name: "root" },
      },
    },
    events: ["entity-high"],
  });
  const native = await checkNativeAdmission(prepared.request);
  assert.match(native.code, /findEntityByToken/);
  assert.doesNotMatch(native.code, /_reference_query|TemporaryBRepManager/);
});

test("prepared body-token reference ships only the token selection path", async () => {
  const input = {
    data: { ref: { token: "body-1", kind: "body" } },
    document: { name: "Owned", creationId: "owned-cid" },
  };
  const method = cadMeasureVolumeSourcePlan(input);
  const prepared = createCadRuntime({
    sourceRoot: process.cwd(),
    methods: [method],
  }).prepare({ operation: "measure.volume", ...input });
  const code = prepared.request.code;

  assert.match(code, /findEntityByToken/);
  assert.doesNotMatch(code, /_measure_volume_candidates_untyped/);
  assert.doesNotMatch(
    code,
    /_reference_query|_entity_query|TemporaryBRepManager/
  );
  assert.deepEqual(runPreparedHandler(input), {
    result: {
      value: 1250,
      units: "mm3",
      dimension: "volume",
      ref: {
        token: "body-1",
        kind: "body",
        name: "BodyA",
        component: { kind: "component", name: "root" },
      },
      method: "physical properties, high calculation accuracy",
      context: {
        space: "assembly",
        component: { kind: "component", name: "root" },
      },
    },
    events: ["entity-high"],
  });

  const native = await checkNativeAdmission(prepared.request);
  assert.match(native.code, /Component and occurrence contexts disagree/);
  assert.doesNotMatch(native.code, /_measure_volume_candidates_untyped/);
});

test("prepared token references resolve component and occurrence scopes", async () => {
  const input = {
    data: {
      ref: {
        token: "body-1",
        component: { token: "root-token", kind: "component" },
        occurrence: { token: "occ-1", kind: "occurrence" },
      },
    },
    document: { name: "Owned", creationId: "owned-cid" },
  };
  const method = cadMeasureVolumeSourcePlan(input);
  const prepared = createCadRuntime({
    sourceRoot: process.cwd(),
    methods: [method],
  }).prepare({ operation: "measure.volume", ...input });
  const code = prepared.request.code;
  assert.match(code, /Component and occurrence contexts disagree/);
  assert.match(code, /def _proxy\(/);
  assert.doesNotMatch(code, /_measure_volume_candidates_untyped|_entity_query/);
  assert.deepEqual(runPreparedHandler(input), {
    result: {
      value: 1250,
      units: "mm3",
      dimension: "volume",
      ref: {
        token: "body-1",
        kind: "body",
        name: "BodyA",
        component: { kind: "component", name: "root" },
        occurrence: {
          token: "occ-1",
          kind: "occurrence",
          name: "Part:1",
          component: { kind: "component", name: "root" },
          path: "Part:1",
        },
      },
      method: "physical properties, high calculation accuracy",
      context: {
        space: "assembly",
        component: { kind: "component", name: "root" },
      },
    },
    events: ["entity-high"],
  });

  const native = await checkNativeAdmission(prepared.request);
  assert.match(native.code, /Component and occurrence contexts disagree/);
  assert.doesNotMatch(native.code, /_measure_volume_candidates_untyped/);
});

test("measure.volume advances through host-owned observed admission by operation ID", async () => {
  const hash = (source: string): string =>
    createHash("sha256").update(source).digest("hex");
  const root = {
    ...observedRoot({ ref: "Part" }),
    buildId: hash("measure-volume-host-build"),
  };
  const build = createCadObservedBuildFence(root.buildId);
  const planner = createCadMeasureVolumeObservedPlanner({
    sourceRoot: process.cwd(),
    build,
  });
  const journal = (): CadObservationJournal => {
    const records = new Map<string, JsonValue>();
    return {
      read: async (key) => records.get(key),
      create: async (key, value) => {
        if (records.has(key)) return false;
        records.set(key, value);
        return true;
      },
    };
  };
  const jobs = new Map<string, JobView>();
  const submitted: ExecuteRequest[] = [];
  const alias = JSON.stringify({
    query: { kind: "body", filters: { name: "BodyB" } },
  });
  const broker = {
    submit: async (_clientId: string, request: ExecuteRequest) => {
      submitted.push(request);
      const result = request.code.includes("_cad_alias_snapshot")
        ? aliasObservation(root, { Part: alias })
        : {
            stdout: JSON.stringify({ value: 1.25 }),
            stderr: "",
            returnValue: null,
          };
      const job: JobView = {
        id: `job-${jobs.size}`,
        requestId: request.requestId,
        state: "succeeded",
        sourceHash: hash(request.code),
        result,
      };
      jobs.set(job.requestId, job);
      return job;
    },
    get: async (_clientId: string, requestId: string) => {
      const job = jobs.get(requestId);
      if (!job) throw new Error("NOT_FOUND");
      return job;
    },
  };
  const admission = createCadObservedAdmission({
    buildId: root.buildId,
    journal: journal(),
    contexts: journal(),
    broker,
    planners: new Map([[cadObservedMeasureVolumeOperation, planner]]),
    assertOwner: () => {},
  });
  const input = {
    requestId: root.requestId,
    ...root.input,
  };

  const observationStep = await admission.advance(root.clientId, input);
  assert.equal(observationStep.state, "pending");
  assert.equal(
    (await admission.advance(root.clientId, input)).state,
    "observed"
  );
  const execution = await admission.advance(root.clientId, input);
  assert.equal(execution.state, "pending");
  assert.equal(submitted.length, 2);

  const observation = submitted[0]!;
  assert.match(observation.code, /_cad_alias_snapshot/);
  assert.doesNotMatch(observation.code, /_reference_query_candidates_for_plan/);
  assert.deepEqual(observation.document, root.input.document);
  assert.equal(observation.resultMode, "none");
  assert.equal(observation.activateDocument, false);
  assert.equal(hash(observation.code), observationStep.job.sourceHash);

  const finalRequest = submitted[1]!;
  assert.equal(finalRequest.requestId, execution.job.requestId);
  assert.deepEqual(finalRequest.document, root.input.document);
  assert.equal(finalRequest.resultMode, "none");
  assert.equal(finalRequest.activateDocument, false);
  assert.match(finalRequest.code, /_reference_query_candidates_for_plan_0/);
  assert.doesNotMatch(finalRequest.code, /def _entity_query\(/);
  assert.equal(hash(finalRequest.code), execution.job.sourceHash);
  assert.equal(
    (await admission.advance(root.clientId, input)).state,
    "finished"
  );
});
