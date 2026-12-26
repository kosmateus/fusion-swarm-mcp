import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import path from "node:path";
import test from "node:test";
import type { JsonValue } from "../src/contracts";
import { createCadRuntime } from "../src/cad";
import { createCadObservedBuildFence } from "../src/cad/observed-build";
import {
  createCadMeasureWitnessCheckMethod,
  createCadObservedMeasureWitnessCheckPlanner,
} from "../src/cad/methods/measure-witness-check";
import type { CadObservedRoot } from "../src/cad/observed-advance";
import type { CadAliasSnapshot } from "../src/cad/routing/alias-observations";
import { createPythonAdmission } from "../src/python";
import { preparePinnedPython } from "../src/runtime/python";

type JsonObject = { readonly [key: string]: JsonValue };

const sourceRoot = path.resolve(__dirname, "../..");
const document = { name: "Offline witness", creationId: "OFFLINE-WITNESS" };

const prepare = (data: JsonValue, snapshot: CadAliasSnapshot = {}) => {
  const method = createCadMeasureWitnessCheckMethod(snapshot);
  const runtime = createCadRuntime({
    sourceRoot,
    methods: [method],
    detachTypeCheckSources: true,
  });
  return runtime.prepare({
    operation: "measure.witness-check",
    data,
    document,
    requestId: "OFFLINE-WITNESS-NOT-SUBMITTED",
  });
};

type PreparedCaller = Pick<
  ReturnType<typeof prepare>,
  "request" | "typeCheckPrelude"
>;

const nativePayload = (prepared: PreparedCaller) =>
  preparePinnedPython(
    prepared.request.code,
    prepared.request.document,
    prepared.request.resultMode,
    prepared.request.activateDocument,
    prepared.request.documentBinding,
    [],
    prepared.typeCheckPrelude
  );

const runPayload = (
  code: string,
  residual: number,
  booleanFailure = false,
  aliases: Readonly<Record<string, string>> = {}
) => {
  const environment = `
import copy
import sys
import types

adsk = types.ModuleType("adsk")
core = types.ModuleType("adsk.core")
fusion = types.ModuleType("adsk.fusion")

class Collection:
    def __init__(self, values):
        self.values = values
        self.count = len(values)
    def item(self, index):
        return self.values[index]

class Attributes:
    def __init__(self, values):
        self.values = values
    def itemByName(self, group, name):
        value = self.values.get(name)
        return None if value is None else types.SimpleNamespace(value=value)

class Manager:
    residual = ${JSON.stringify(residual)}
    failure = ${booleanFailure ? "True" : "False"}
    operation = None
    def copy(self, body):
        return copy.copy(body)
    def transform(self, body, transform):
        return True
    def booleanOperation(self, target, tool, operation):
        self.operation = operation
        if self.failure:
            return False
        target.volume = self.residual
        return True

manager = Manager()
fusion.BooleanTypes = types.SimpleNamespace(
    DifferenceBooleanType="difference",
    IntersectionBooleanType="intersection",
)
fusion.TemporaryBRepManager = types.SimpleNamespace(get=lambda: manager)

class UnitsManager:
    def isValidExpression(self, expression, units):
        return units == "cm^3" and expression.endswith("mm^3")
    def evaluateExpression(self, expression, units):
        return float(expression.split()[0]) / 1000.0

class Design:
    unitsManager = UnitsManager()
    @staticmethod
    def cast(value):
        return value

fusion.Design = Design

class Application:
    def __init__(self, document):
        self.documents = Collection([document])
    @staticmethod
    def get():
        return app

core.Application = Application
core.Base = object
core.Document = object
adsk.core = core
adsk.fusion = fusion
sys.modules["adsk"] = adsk
sys.modules["adsk.core"] = core
sys.modules["adsk.fusion"] = fusion

root = types.SimpleNamespace(
    name="root",
    objectType="adsk::fusion::Component",
    entityToken="root-token",
    nativeObject=None,
    attributes=Attributes(${JSON.stringify(aliases)}),
    allOccurrences=Collection([]),
)

class Body:
    def __init__(self, name, volume):
        self.name = name
        self.volume = volume
        self.isValid = True
        self.isSolid = True
        self.parentComponent = root
        self.assemblyContext = None
        self.nativeObject = None
        self.entityToken = name + "-token"
        self.objectType = "adsk::fusion::BRepBody"

body = Body("Body", 100.0)
witness = Body("Witness", 5.0)
root.bRepBodies = Collection([body, witness])
design = types.SimpleNamespace(
    rootComponent=root,
    unitsManager=UnitsManager(),
    allComponents=Collection([root]),
)
document = types.SimpleNamespace(
    name="Offline witness",
    creationId="OFFLINE-WITNESS",
    isValid=True,
    allDocumentReferences=types.SimpleNamespace(count=0),
    products=types.SimpleNamespace(itemByProductType=lambda kind: design),
)
design.parentDocument = document
app = Application(document)

${code}

assert witness.volume == 5.0
assert result["kernelCalls"] == 3
assert result["operation"] == "measure.witness-check"
print(result["status"] + "|" + str(result["passed"]) + "|" + manager.operation)
`;
  return spawnSync("python3", ["-I", "-S", "-B", "-c", environment], {
    encoding: "utf8",
  });
};

const admission = createPythonAdmission({
  typingRoot: path.join(sourceRoot, "runtime/python/typing"),
});

const checkAdmission = async (prepared: PreparedCaller) => {
  const native = nativePayload(prepared);
  const checked = await admission.check(
    admission.prepare(native.admissionCode)
  );
  assert.equal(checked.report.status, "passed");
};

test("the prepared body-token payload specializes the material assembly path", async () => {
  const prepared = prepare({
    body: { kind: "body", token: "body-token" },
    witness: { kind: "body", token: "witness-token" },
    frame: { space: "assembly", component: "root" },
    expect: "material",
    volumeTolerance: "0.001 mm^3",
  });
  const code = prepared.request.code;
  assert.match(code, /def _witness_frame_assembly/);
  assert.match(code, /def _witness_boolean_material/);
  assert.doesNotMatch(code, /def _witness_frame_component_local/);
  assert.doesNotMatch(code, /def _witness_boolean_void/);
  assert.doesNotMatch(
    code,
    /planeIntersection|_witness_station|_witness_area|_entity_query\(/
  );
  assert.doesNotMatch(code, /stations|edges/);
  assert.equal(prepared.request.activateDocument, false);
  assert.equal(prepared.request.resultMode, "none");
  assert.equal(prepared.request.documentBinding, "__swarm_document__");
  assert.match(nativePayload(prepared).code, /DOCUMENT_IDENTITY_MISMATCH/);
  await checkAdmission(prepared);
});

test("the component-local path is emitted without the assembly-only validator", async () => {
  const prepared = prepare(
    {
      body: { kind: "body", name: "Body", component: "Part" },
      witness: { kind: "body", name: "Witness", component: "Part" },
      frame: { space: "component local", component: "Part" },
      expect: "material",
      volumeTolerance: "0.001 mm^3",
    },
    { Body: null, Witness: null, Part: null }
  );
  assert.match(prepared.request.code, /def _witness_frame_component_local/);
  assert.doesNotMatch(prepared.request.code, /def _witness_frame_assembly/);
  assert.match(prepared.request.code, /def _witness_owner/);
  await checkAdmission(prepared);
});

test("the component-local void payload keeps only the component and void helpers", async () => {
  const prepared = prepare(
    {
      body: { kind: "body", name: "Body", component: "Part" },
      witness: { kind: "body", name: "Witness", component: "Part" },
      frame: { space: "component local", component: "Part" },
      expect: "void",
      volumeTolerance: "0.001 mm^3",
    },
    { Body: null, Witness: null, Part: null }
  );
  const code = prepared.request.code;
  assert.match(code, /def _witness_frame_component_local/);
  assert.match(code, /def _witness_boolean_void/);
  assert.doesNotMatch(code, /def _witness_frame_assembly/);
  assert.doesNotMatch(code, /def _witness_boolean_material/);
  await checkAdmission(prepared);
});

test("runtime aliases in three independent slots compose only their observed queries", async () => {
  const bodyQuery = {
    kind: "body",
    filters: { name: "Material body" },
  };
  const witnessQuery = {
    kind: "body",
    filters: { name: "Witness body" },
  };
  const componentQuery = {
    kind: "component",
    filters: { name: "Frame component" },
  };
  const snapshot = {
    "Body alias": JSON.stringify({ query: bodyQuery }),
    "Frame alias": JSON.stringify({ query: componentQuery }),
  };
  const prepared = prepare(
    {
      body: "Body alias",
      witness: { query: witnessQuery },
      frame: { space: "assembly", component: "Frame alias" },
      expect: "void",
      volumeTolerance: "0 mm^3",
    },
    snapshot
  );
  const code = prepared.request.code;
  assert.match(code, /def _reference_query_variant_0/);
  assert.match(code, /def _reference_query_variant_1/);
  assert.doesNotMatch(code, /def _reference_query_variant_2/);
  assert.match(code, /def _witness_reference_resolver/);
  assert.match(code, /_cad_alias_assert_current/);
  assert.match(code, /Reference query changed after observed planning/);
  assert.match(code, /def _witness_boolean_void/);
  assert.doesNotMatch(code, /def _witness_boolean_material/);
  assert.doesNotMatch(code, /def _witness_frame_component_local/);
  assert.doesNotMatch(code, /_reference_query_filter_radius_reasons/);
  const native = nativePayload(prepared);
  assert.match(native.code, /DOCUMENT_IDENTITY_MISMATCH/);
  assert.doesNotMatch(native.code, /DOCUMENT_ACTIVATION_FAILED/);
  await checkAdmission(prepared);
});

test("the actual prepared material payload classifies exact residuals and preserves source bodies", () => {
  const prepared = prepare(
    {
      body: { kind: "body", name: "Body" },
      witness: { kind: "body", name: "Witness" },
      frame: { space: "assembly", component: "root" },
      expect: "material",
      volumeTolerance: "0.001 mm^3",
    },
    { Body: null, Witness: null }
  );
  const passed = runPayload(prepared.request.code, 0);
  assert.equal(passed.status, 0, passed.stderr);
  assert.equal(passed.stdout.trim().split("\n").at(-1), "pass|True|difference");
  const failed = runPayload(prepared.request.code, 0.01);
  assert.equal(failed.status, 0, failed.stderr);
  assert.equal(
    failed.stdout.trim().split("\n").at(-1),
    "fail|False|difference"
  );
  const unknown = runPayload(prepared.request.code, 0, true);
  assert.equal(unknown.status, 0, unknown.stderr);
  assert.equal(
    unknown.stdout.trim().split("\n").at(-1),
    "unknown|None|difference"
  );

  const voidPrepared = prepare(
    {
      body: { kind: "body", name: "Body" },
      witness: { kind: "body", name: "Witness" },
      frame: { space: "assembly", component: "root" },
      expect: "void",
      volumeTolerance: "0.001 mm^3",
    },
    { Body: null, Witness: null }
  );
  const voidResult = runPayload(voidPrepared.request.code, 0);
  assert.equal(voidResult.status, 0, voidResult.stderr);
  assert.equal(
    voidResult.stdout.trim().split("\n").at(-1),
    "pass|True|intersection"
  );
});

test("alias bytes are checked before the Boolean and observed query dispatch stays exact", () => {
  const aliases = {
    "Body alias": JSON.stringify({
      query: { kind: "body", filters: { name: "Body" } },
    }),
    "Frame alias": JSON.stringify({
      query: { kind: "component", filters: { name: "root" } },
    }),
  };
  const prepared = prepare(
    {
      body: "Body alias",
      witness: { query: { kind: "body", filters: { name: "Witness" } } },
      frame: { space: "assembly", component: "Frame alias" },
      expect: "void",
      volumeTolerance: "0 mm^3",
    },
    aliases
  );
  const passed = runPayload(prepared.request.code, 0, false, aliases);
  assert.equal(passed.status, 0, passed.stderr);
  assert.equal(
    passed.stdout.trim().split("\n").at(-1),
    "pass|True|intersection"
  );
  const changed = runPayload(prepared.request.code, 0, false, {
    ...aliases,
    "Body alias": JSON.stringify({
      query: { kind: "body", filters: { name: "Witness" } },
    }),
  });
  assert.notEqual(changed.status, 0);
  assert.match(
    changed.stderr,
    /Entity alias changed after its reference snapshot/
  );
});

test("an alias observed absent is rejected if it appears before Boolean dispatch", () => {
  const prepared = prepare(
    {
      body: { kind: "body", name: "Body" },
      witness: { kind: "body", name: "Witness" },
      frame: { space: "assembly", component: "root" },
      expect: "material",
      volumeTolerance: "0 mm^3",
    },
    { Body: null, Witness: null }
  );
  assert.match(prepared.request.code, /_cad_alias_assert_absent/);
  const unchanged = runPayload(prepared.request.code, 0);
  assert.equal(unchanged.status, 0, unchanged.stderr);
  const changed = runPayload(prepared.request.code, 0, false, {
    Body: JSON.stringify({ kind: "body", name: "Witness" }),
  });
  assert.notEqual(changed.status, 0);
  assert.match(
    changed.stderr,
    /Entity alias changed after its reference snapshot/
  );
});

test("the observed planner collects alias slots before preparing the final query payload", async () => {
  const buildId = "witness-check-test-build";
  const root: CadObservedRoot = {
    clientId: "fs-cli:1000",
    requestId: "witness-check-root",
    buildId,
    input: {
      requestId: "witness-check-input",
      operation: "measure.witness-check",
      data: {
        body: "Body alias",
        witness: {
          query: { kind: "body", filters: { name: "Witness" } },
        },
        frame: { space: "assembly", component: "Frame alias" },
        expect: "void",
        volumeTolerance: "0 mm^3",
      },
      document,
    },
  };
  const planner = createCadObservedMeasureWitnessCheckPlanner({
    sourceRoot,
    build: createCadObservedBuildFence(buildId),
  });
  const observation = planner.next(root, []);
  assert.equal(observation.kind, "observe");
  assert.match(observation.prepared.request.code, /"Body alias"/);
  assert.match(observation.prepared.request.code, /"Frame alias"/);
  const observed: JsonValue = {
    stdout: JSON.stringify({
      version: 1,
      document,
      aliases: {
        "Body alias": JSON.stringify({
          query: { kind: "body", filters: { name: "Body" } },
        }),
        "Frame alias": JSON.stringify({
          query: { kind: "component", filters: { name: "root" } },
        }),
      },
    }),
    stderr: "",
    returnValue: null,
  };
  const final = planner.next(root, [observed]);
  assert.equal(final.kind, "execute");
  assert.match(final.prepared.request.code, /_reference_query_query_composed/);
  assert.match(final.prepared.request.code, /_cad_alias_assert_current/);
  await checkAdmission(final.prepared);
});

test("invalid inputs and unsupported limit keys fail before payload preparation", () => {
  const base: JsonObject = {
    body: "Body",
    witness: "Witness",
    frame: { space: "assembly", component: "root" },
    expect: "material",
    volumeTolerance: "0 mm^3",
  };
  assert.throws(
    () => prepare({ ...base, points: [] }, { Body: null, Witness: null }),
    /unsupported inputs.*points/
  );
  assert.throws(
    () =>
      prepare(
        { ...base, limits: { stations: 1 } },
        { Body: null, Witness: null }
      ),
    /Unsupported witness limits/
  );
});
