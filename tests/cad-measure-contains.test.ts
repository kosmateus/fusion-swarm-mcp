import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { resolve } from "node:path";
import test from "node:test";
import { createCadRuntime } from "../src/cad";
import { planPayloadDependencies } from "../src/cad/source-registry";
import { cadMethod } from "../src/cad/methods/measure-contains";
import type {
  BrokerPort,
  DocumentPin,
  JobView,
  JsonValue,
  OperationPort,
} from "../src/contracts";
import { loadPackagedCadMethodModules } from "../src/cad/compiler";
import { createCadObservedBuildFence } from "../src/cad/observed-build";
import { createPythonAdmission } from "../src/python";
import { preparePinnedPython } from "../src/runtime/python";
import { createMcpDispatcher } from "../src/mcp/dispatcher";

const sourceRoot = resolve(__dirname, "../..");
const sha256 = (value: string): string =>
  createHash("sha256").update(value, "utf8").digest("hex");
const document: DocumentPin = {
  name: "Containment target",
  creationId: "containment-target",
};
const runtime = createCadRuntime({ sourceRoot, methods: [cadMethod] });

const prepare = (data: JsonValue) =>
  runtime.prepare({
    operation: "measure.contains",
    data,
    document,
    requestId: "measure-contains-cylinder",
  });

const runPython = (
  code: string,
  aliasValues: Readonly<Record<string, string>> = {}
): Record<string, unknown> => {
  const harness = String.raw`
import contextlib, io, json, math, sys, types

alias_values = json.loads(${JSON.stringify(JSON.stringify(aliasValues))})
adsk = types.ModuleType("adsk")
adsk.__path__ = []
adsk.core = types.ModuleType("adsk.core")
adsk.fusion = types.ModuleType("adsk.fusion")

class Collection:
    def __init__(self, values):
        self.values, self.count = values, len(values)
    def item(self, index):
        return self.values[index]

class Attributes:
    def itemByName(self, group, name):
        value = alias_values.get(name)
        return types.SimpleNamespace(value=value) if value is not None else None

class Point3D:
    @staticmethod
    def create(x, y, z):
        return types.SimpleNamespace(x=x, y=y, z=z)

class UnitsManager:
    def isValidExpression(self, expression, units):
        pieces = expression.strip().split()
        if len(pieces) not in (1, 2):
            return False
        try:
            float(pieces[0])
        except ValueError:
            return False
        if len(pieces) == 1:
            return True
        return units == "cm" and pieces[1] in ("cm", "mm", "m")

    def evaluateExpression(self, expression, units):
        pieces = expression.strip().split()
        value = float(pieces[0])
        unit = pieces[1] if len(pieces) == 2 else None
        return value / 10 if unit == "mm" else value * 100 if unit == "m" else value

design = types.SimpleNamespace(unitsManager=UnitsManager())
class Design:
    @staticmethod
    def cast(value):
        return design if value is design else None
adsk.fusion.Design = Design

class Face:
    def __init__(self, body, axis, side):
        self.body, self.axis, self.side = body, axis, side
    def distance_to(self, point):
        coordinates = (point.x, point.y, point.z)
        closest = list(coordinates)
        closest[self.axis] = self.body.bounds[self.side][self.axis]
        for axis in range(3):
            if axis != self.axis:
                closest[axis] = min(max(closest[axis], self.body.bounds["min"][axis]),
                                    self.body.bounds["max"][axis])
        return math.sqrt(sum((coordinates[axis] - closest[axis]) ** 2 for axis in range(3)))

class Body:
    def __init__(self, lower=(0.0, 0.0, 0.0), upper=(1.0, 1.0, 1.0)):
        self.bounds = {"min": list(lower), "max": list(upper)}
        self.name, self.entityToken = "Body", "token-body"
        self.objectType, self.isValid = "adsk::fusion::BRepBody", True
        self.nativeObject, self.assemblyContext = None, None
        self.parentComponent = root
        self.faces = Collection([Face(self, axis, side)
                                 for axis in range(3) for side in ("min", "max")])
    def pointContainment(self, point):
        values = (point.x, point.y, point.z)
        if any(values[axis] < self.bounds["min"][axis] or values[axis] > self.bounds["max"][axis]
               for axis in range(3)):
            return adsk.fusion.PointContainment.PointOutsidePointContainment
        if any(values[axis] == self.bounds["min"][axis] or values[axis] == self.bounds["max"][axis]
               for axis in range(3)):
            return adsk.fusion.PointContainment.PointOnPointContainment
        return adsk.fusion.PointContainment.PointInsidePointContainment

root = types.SimpleNamespace(
    name="root", objectType="adsk::fusion::Component",
    allOccurrences=[], attributes=Attributes(),
)
body = Body()
body.parentComponent = root
root.bRepBodies = Collection([body])
design.rootComponent = root
design.allComponents = Collection([root])
design.allParameters = Collection([])
design.findEntityByToken = lambda token: [body] if token == body.entityToken else []
body.parentComponent = root

class TemporaryBRepManager:
    active = None
    @classmethod
    def get(cls):
        return cls.active
    def copy(self, source):
        target = Body(tuple(source.bounds["min"]), tuple(source.bounds["max"]))
        target.parentComponent = source.parentComponent
        return target
    def transform(self, target, transform):
        return True

class MeasureManager:
    def measureMinimumDistance(self, face, point):
        return types.SimpleNamespace(value=face.distance_to(point))

adsk.core.Point3D = Point3D
adsk.fusion.TemporaryBRepManager = TemporaryBRepManager
adsk.fusion.PointContainment = types.SimpleNamespace(
    PointInsidePointContainment=0,
    PointOnPointContainment=1,
    PointOutsidePointContainment=2,
    UnknownPointContainment=3,
)
TemporaryBRepManager.active = TemporaryBRepManager()

class Document:
    def __init__(self, name, creation_id, product):
        self.name, self.creationId, self.isValid = name, creation_id, True
        self.products = types.SimpleNamespace(
            itemByProductType=lambda kind: product if kind == "DesignProductType" else None
        )

class Documents:
    def __init__(self, values):
        self.values, self.count = values, len(values)
    def item(self, index):
        return self.values[index]

peer = Document("Peer", "peer", None)
target = Document("Containment target", "containment-target", design)
design.parentDocument = target
app = types.SimpleNamespace(
    documents=Documents([peer, target]),
    activeDocument=peer,
    measureManager=MeasureManager(),
)
adsk.core.Application = types.SimpleNamespace(get=lambda: app)
sys.modules.update({"adsk": adsk, "adsk.core": adsk.core, "adsk.fusion": adsk.fusion})

captured = io.StringIO()
try:
    with contextlib.redirect_stdout(captured):
        scope = {}
        exec(compile(${JSON.stringify(code)}, "<measure-contains>", "exec"), scope)
    outcome = {
        "result": json.loads(captured.getvalue()),
        "activeIsPeer": app.activeDocument is peer,
        "receipt": scope.get("_mcp_result"),
    }
except Exception as error:
    outcome = {"errorType": type(error).__name__, "error": str(error)}
print(json.dumps(outcome, allow_nan=False))
`;
  const result = spawnSync(
    process.env["PYTHON"] ?? "python3",
    ["-I", "-S", "-B", "-c", harness],
    { encoding: "utf8", timeout: 15_000, maxBuffer: 1024 * 1024 }
  );
  assert.equal(result.error, undefined, result.error?.message);
  assert.equal(result.status, 0, result.stdout + result.stderr);
  return JSON.parse(result.stdout) as Record<string, unknown>;
};

test("measure.contains compiles and executes the cylinder contract minimally", () => {
  const prepared = prepare({
    schemaVersion: 1,
    region: {
      type: "cylinder",
      origin: ["0 mm", "0 mm", "0 mm"],
      direction: [0, 0, 1],
      radius: "5 mm",
      height: "10 mm",
    },
    points: [
      ["0 mm", "0 mm", "5 mm"],
      ["6 mm", "0 mm", "5 mm"],
      ["4.999 mm", "0 mm", "5 mm"],
    ],
    boundaryTolerance: "0.01 mm",
  });
  const source = prepared.request.code;

  assert.equal(prepared.request.requestId, "measure-contains-cylinder");
  assert.deepEqual(prepared.request.document, document);
  assert.match(source, /def _contains_cylinder_distance\(/);
  assert.match(source, /def _contains_signed_cylinder\(/);
  assert.match(source, /def _contains_analytic\(/);
  assert.doesNotMatch(source, /def _contains_signed_(?:ring|box|sphere)\(/);
  assert.doesNotMatch(
    source,
    /def _contains_signed_(?:ring|box|sphere|native)|TemporaryBRepManager|measure\.corridor|measure\.region/
  );

  const outcome = runPython(source);
  assert.equal(outcome["activeIsPeer"], true, JSON.stringify(outcome));
  const result = outcome["result"] as {
    status: string;
    success: boolean;
    boundaryTolerance: number;
    counts: Record<string, number>;
    results: readonly {
      classification: string;
      signedDistance: number;
    }[];
  };
  assert.equal(result.status, "pass");
  assert.equal(result.success, true);
  assert.ok(Math.abs(result.boundaryTolerance - 0.001) < 1e-12);
  assert.deepEqual(result.counts, {
    inside: 1,
    outside: 1,
    boundary: 1,
    error: 0,
    unknown: 0,
  });
  assert.deepEqual(
    result.results.map(({ classification }) => classification),
    ["inside", "outside", "boundary"]
  );
  assert.ok(Math.abs(result.results[0]!.signedDistance - 0.5) < 1e-12);
  assert.ok(Math.abs(result.results[1]!.signedDistance + 0.1) < 1e-12);
});

test("measure.contains preserves the open channel of a ring", () => {
  const prepared = prepare({
    schemaVersion: 1,
    region: {
      type: "ring",
      origin: ["0 mm", "0 mm", "0 mm"],
      direction: [0, 0, 1],
      outerRadius: "8 mm",
      innerRadius: "3 mm",
      height: "5 mm",
    },
    points: [
      ["1 mm", "0 mm", "2.5 mm"],
      ["5 mm", "0 mm", "2.5 mm"],
    ],
  });
  const source = prepared.request.code;

  assert.match(source, /def _contains_signed_ring\(/);
  assert.doesNotMatch(source, /def _contains_signed_cylinder\(/);
  assert.doesNotMatch(source, /def _contains_signed_(?:box|sphere)\(/);
  const outcome = runPython(source);
  assert.equal(outcome["activeIsPeer"], true, JSON.stringify(outcome));
  const result = outcome["result"] as {
    results: readonly { classification: string }[];
  };
  assert.deepEqual(
    result.results.map(({ classification }) => classification),
    ["outside", "inside"]
  );
});

test("measure.contains uses the box signed distance without cylinder helpers", () => {
  const prepared = prepare({
    schemaVersion: 1,
    region: {
      type: "box",
      min: ["0 mm", "0 mm", "0 mm"],
      max: ["10 mm", "10 mm", "10 mm"],
    },
    points: [
      ["5 mm", "5 mm", "5 mm"],
      ["12 mm", "5 mm", "5 mm"],
    ],
  });
  const source = prepared.request.code;

  assert.match(source, /def _contains_signed_box\(/);
  assert.doesNotMatch(
    source,
    /def _contains_(?:direction|cylinder_distance)\(/
  );
  assert.doesNotMatch(
    source,
    /def _contains_signed_(?:cylinder|ring|sphere)\(/
  );
  const outcome = runPython(source);
  assert.equal(outcome["activeIsPeer"], true, JSON.stringify(outcome));
  const result = outcome["result"] as {
    results: readonly {
      classification: string;
      signedDistance: number;
    }[];
  };
  assert.deepEqual(
    result.results.map(({ classification }) => classification),
    ["inside", "outside"]
  );
  assert.ok(Math.abs(result.results[1]!.signedDistance + 0.2) < 1e-12);
});

test("measure.contains selects only the sphere signed-distance helper", () => {
  const prepared = prepare({
    schemaVersion: 1,
    region: {
      type: "sphere",
      center: ["0 mm", "0 mm", "0 mm"],
      radius: "10 mm",
    },
    points: [["0 mm", "0 mm", "0 mm"]],
  });
  const source = prepared.request.code;

  assert.match(source, /def _contains_signed_sphere\(/);
  assert.doesNotMatch(
    source,
    /def _contains_(?:direction|cylinder_distance|signed_cylinder|signed_ring|signed_box)\(/
  );
  const outcome = runPython(source);
  assert.equal(outcome["activeIsPeer"], true, JSON.stringify(outcome));
  const result = outcome["result"] as {
    results: readonly {
      classification: string;
      signedDistance: number;
    }[];
  };
  assert.equal(result.results[0]!.classification, "inside");
  assert.ok(Math.abs(result.results[0]!.signedDistance - 1) < 1e-12);
});

test("measure.contains composes a union from only its declared child shapes", () => {
  const prepared = prepare({
    schemaVersion: 1,
    region: {
      type: "union",
      regions: [
        {
          type: "sphere",
          center: ["0 mm", "0 mm", "0 mm"],
          radius: "5 mm",
        },
        {
          type: "sphere",
          center: ["10 mm", "0 mm", "0 mm"],
          radius: "5 mm",
        },
      ],
    },
    points: [["7 mm", "0 mm", "0 mm"]],
  });
  const source = prepared.request.code;

  assert.equal(
    (source.match(/def _contains_signed_sphere\(/g) ?? []).length,
    1
  );
  assert.doesNotMatch(
    source,
    /def _contains_signed_(?:cylinder|ring|box|union|native)\(/
  );
  const outcome = runPython(source);
  assert.equal(outcome["activeIsPeer"], true, JSON.stringify(outcome));
  const result = outcome["result"] as {
    results: readonly { classification: string }[];
  };
  assert.equal(result.results[0]!.classification, "inside");
});

test("measure.contains resolves a native body token and selects only native helpers", () => {
  const prepared = prepare({
    schemaVersion: 1,
    region: { type: "body", ref: { kind: "body", token: "token-body" } },
    points: [
      ["5 mm", "5 mm", "5 mm"],
      ["-0.005 mm", "5 mm", "5 mm"],
      ["12 mm", "5 mm", "5 mm"],
    ],
  });
  const source = prepared.request.code;

  assert.match(source, /def _contains_native\(/);
  assert.match(source, /def _contains_native_face_distance\(/);
  assert.match(source, /def _cad_basic_reference_token\(/);
  assert.doesNotMatch(
    source,
    /def _contains_signed_(?:cylinder|ring|box|sphere)\(/
  );
  assert.doesNotMatch(
    source,
    /def _entity_query\(|def _reference_query_|def _cad_basic_reference_name_candidates\(/
  );
  assert.doesNotMatch(source, /^\s+def (?:entities|proxy|ref)\(/m);

  const outcome = runPython(source);
  assert.equal(outcome["activeIsPeer"], true, JSON.stringify(outcome));
  const result = outcome["result"] as {
    status: string;
    method: string;
    samplingUsed: number;
    counts: Record<string, number>;
    results: readonly {
      classification: string;
      signedDistance: number | null;
    }[];
  };
  assert.equal(result.status, "pass");
  assert.equal(result.method, "analytic");
  assert.equal(result.samplingUsed, 3);
  assert.deepEqual(result.counts, {
    inside: 1,
    outside: 1,
    boundary: 1,
    error: 0,
    unknown: 0,
  });
  assert.deepEqual(
    result.results.map(({ classification }) => classification),
    ["inside", "boundary", "outside"]
  );
  assert.ok(Math.abs(result.results[0]!.signedDistance! - 0.5) < 1e-12);
  assert.ok(Math.abs(result.results[1]!.signedDistance! + 0.0005) < 1e-12);
});

test("measure.contains observes and guards native body aliases before resolution", () => {
  const data: JsonValue = {
    schemaVersion: 1,
    region: { type: "body", ref: { kind: "body", name: "Body" } },
    points: [["5 mm", "5 mm", "5 mm"]],
  };
  const createPlanner = cadMethod.createObservedPlanner;
  assert.ok(createPlanner);
  const planner = createPlanner({
    sourceRoot,
    build: createCadObservedBuildFence("measure-contains-test-build"),
  });
  const root = {
    clientId: "measure-contains-client",
    requestId: "measure-contains-alias",
    buildId: "measure-contains-test-build",
    input: {
      operation: "measure.contains",
      data,
      document,
      requestId: "measure-contains-alias",
    },
  };
  const observationRequest = planner.next(root, []);
  assert.equal(observationRequest.kind, "observe");
  assert.match(observationRequest.prepared.request.code, /"Body"/);

  const absentObservation: JsonValue = {
    stdout: JSON.stringify({
      version: 1,
      document: { name: document.name, creationId: document.creationId },
      aliases: { Body: null },
    }),
    stderr: "",
    returnValue: null,
  };
  const absentExecution = planner.next(root, [absentObservation]);
  assert.equal(absentExecution.kind, "execute");
  assert.match(
    absentExecution.prepared.request.code,
    /_cad_basic_reference_name_physical/
  );
  assert.doesNotMatch(
    absentExecution.prepared.request.code,
    /def _entity_query\(|def _reference_query_/
  );
  const absentOutcome = runPython(absentExecution.prepared.request.code);
  assert.equal(
    absentOutcome["activeIsPeer"],
    true,
    JSON.stringify(absentOutcome)
  );
  assert.equal(
    (
      absentOutcome["result"] as {
        results: readonly { classification: string }[];
      }
    ).results[0]!.classification,
    "inside"
  );

  const alias = JSON.stringify({ kind: "body", token: "token-body" });
  const presentObservation: JsonValue = {
    stdout: JSON.stringify({
      version: 1,
      document: { name: document.name, creationId: document.creationId },
      aliases: { Body: alias },
    }),
    stderr: "",
    returnValue: null,
  };
  const presentExecution = planner.next(root, [presentObservation]);
  assert.equal(presentExecution.kind, "execute");
  assert.match(
    presentExecution.prepared.request.code,
    /_cad_basic_reference_name_alias/
  );
  assert.match(
    presentExecution.prepared.request.code,
    /_cad_basic_reference_token/
  );
  const presentOutcome = runPython(presentExecution.prepared.request.code, {
    Body: alias,
  });
  assert.equal(
    presentOutcome["activeIsPeer"],
    true,
    JSON.stringify(presentOutcome)
  );
  assert.equal(
    (
      presentOutcome["result"] as {
        results: readonly { classification: string }[];
      }
    ).results[0]!.classification,
    "inside"
  );
});

test("measure.contains compiles only the exact query capability hidden by a body alias", async () => {
  const data: JsonValue = {
    schemaVersion: 1,
    region: { type: "body", ref: { kind: "body", name: "Body" } },
    points: [["5 mm", "5 mm", "5 mm"]],
  };
  const createPlanner = cadMethod.createObservedPlanner;
  assert.ok(createPlanner);
  const planner = createPlanner({
    sourceRoot,
    build: createCadObservedBuildFence("measure-contains-query-build"),
  });
  const root = {
    clientId: "measure-contains-client",
    requestId: "measure-contains-query-alias",
    buildId: "measure-contains-query-build",
    input: {
      operation: "measure.contains",
      data,
      document,
      requestId: "measure-contains-query-alias",
    },
  };
  const query = {
    kind: "body",
    filters: { name: "Body" },
  };
  const alias = JSON.stringify({ kind: "body", query });
  const observationRequest = planner.next(root, []);
  assert.equal(observationRequest.kind, "observe");
  const observed: JsonValue = {
    stdout: JSON.stringify({
      version: 1,
      document: { name: document.name, creationId: document.creationId },
      aliases: { Body: alias },
    }),
    stderr: "",
    returnValue: null,
  };
  const execution = planner.next(root, [observed]);
  assert.equal(execution.kind, "execute");
  const source = execution.prepared.request.code;
  assert.match(source, /_contains_query_0_7/);
  assert.match(source, /def _reference_query_candidates_body\(/);
  assert.doesNotMatch(source, /def _entity_query\(/);
  assert.equal((source.match(/^import json$/gm) ?? []).length, 1);
  assert.doesNotMatch(
    source,
    /def _contains_signed_(?:cylinder|ring|box|sphere)\(|def _entity_(?:describe|group_rows|stats)\(|def _reference_query_(?:candidates_(?:profile|point|member|instances|parameter|occurrence)|filter_(?:attributes|adjacency|axis|bbox|geometry|level|length|position|radius))\(/
  );
  const classStart = source.indexOf("class CadContext:\n");
  assert.notEqual(classStart, -1);
  const classEnd = source.indexOf(
    "\ndef _cad_basic_reference_data",
    classStart
  );
  assert.notEqual(classEnd, -1);
  const contextMethods = [
    ...source
      .slice(classStart, classEnd)
      .matchAll(/^ {4}def ([A-Za-z_]\w*)\(/gm),
  ].map(([, name]) => name);
  assert.deepEqual(contextMethods, [
    "__init__",
    "assert_identity",
    "proxy",
    "resolve",
    "_cad_resolve_basic_reference",
  ]);

  const admission = createPythonAdmission({
    typingRoot: resolve(sourceRoot, "runtime/python/typing"),
    definitionsRoot:
      process.env["FMCAD_PYTHON_DEFINITIONS_ROOT"] ??
      resolve(sourceRoot, "runtime/python/typing"),
  });
  const native = preparePinnedPython(
    execution.prepared.request.code,
    execution.prepared.request.document,
    execution.prepared.request.resultMode,
    false,
    execution.prepared.request.documentBinding,
    [],
    execution.prepared.typeCheckPrelude
  );
  assert.ok(execution.prepared.typeCheckPrelude);
  await admission.check(admission.prepare(native.admissionCode));

  const outcome = runPython(execution.prepared.request.code, { Body: alias });
  assert.equal(outcome["activeIsPeer"], true, JSON.stringify(outcome));
  const result = outcome["result"] as {
    results: readonly { classification: string }[];
  };
  assert.equal(result.results[0]!.classification, "inside");
});

test("measure.contains rejects invalid public inputs and invalid shape dimensions", () => {
  assert.throws(
    () =>
      prepare({
        region: {
          type: "sphere",
          center: ["0 mm", "0 mm", "0 mm"],
          radius: "1 mm",
        },
        points: [["0 mm", "0 mm", "0 mm"]],
      }),
    /schemaVersion must be 1/
  );
  assert.throws(
    () =>
      prepare({
        schemaVersion: 1,
        region: { type: "torus" },
        points: [["0 mm", "0 mm", "0 mm"]],
      }),
    /region type is unsupported/
  );

  const invalidSphere = prepare({
    schemaVersion: 1,
    region: {
      type: "sphere",
      center: ["0 mm", "0 mm", "0 mm"],
      radius: "-1 mm",
    },
    points: [["0 mm", "0 mm", "0 mm"]],
  });
  assert.match(
    runPython(invalidSphere.request.code)["error"] as string,
    /Sphere radius must be positive/
  );

  const negativeTolerance = prepare({
    schemaVersion: 1,
    region: {
      type: "sphere",
      center: ["0 mm", "0 mm", "0 mm"],
      radius: "1 mm",
    },
    points: [["0 mm", "0 mm", "0 mm"]],
    boundaryTolerance: "-1 mm",
  });
  assert.match(
    runPython(negativeTolerance.request.code)["error"] as string,
    /boundaryTolerance must be nonnegative/
  );
});

test("measure.contains dependency closure refuses a missing required helper", () => {
  const selectedDefinitions = cadMethod.definitions.filter(
    ({ symbol }) => symbol !== "_contains_point"
  );
  assert.throws(
    () =>
      planPayloadDependencies(selectedDefinitions, ["_contains_analytic"], {}),
    /Missing payload definition: _contains_point/
  );
});

test("measure.contains caller and Native payloads pass strict SDK admission", async () => {
  const admission = createPythonAdmission({
    typingRoot: resolve(sourceRoot, "runtime/python/typing"),
    definitionsRoot:
      process.env["FMCAD_PYTHON_DEFINITIONS_ROOT"] ??
      resolve(sourceRoot, "runtime/python/typing"),
  });
  const inputs: JsonValue[] = [
    {
      schemaVersion: 1,
      region: {
        type: "cylinder",
        origin: ["0 mm", "0 mm", "0 mm"],
        direction: [0, 0, 1],
        radius: "5 mm",
        height: "10 mm",
      },
      points: [["0 mm", "0 mm", "5 mm"]],
    },
    {
      schemaVersion: 1,
      region: {
        type: "ring",
        origin: ["0 mm", "0 mm", "0 mm"],
        direction: [0, 0, 1],
        outerRadius: "8 mm",
        innerRadius: "3 mm",
        height: "5 mm",
      },
      points: [["5 mm", "0 mm", "2.5 mm"]],
    },
    {
      schemaVersion: 1,
      region: {
        type: "box",
        min: ["0 mm", "0 mm", "0 mm"],
        max: ["10 mm", "10 mm", "10 mm"],
      },
      points: [["5 mm", "5 mm", "5 mm"]],
    },
    {
      schemaVersion: 1,
      region: {
        type: "sphere",
        center: ["0 mm", "0 mm", "0 mm"],
        radius: "10 mm",
      },
      points: [["0 mm", "0 mm", "0 mm"]],
    },
    {
      schemaVersion: 1,
      region: {
        type: "union",
        regions: [
          { type: "sphere", center: ["0 mm", "0 mm", "0 mm"], radius: "5 mm" },
          { type: "sphere", center: ["10 mm", "0 mm", "0 mm"], radius: "5 mm" },
        ],
      },
      points: [["7 mm", "0 mm", "0 mm"]],
    },
    {
      schemaVersion: 1,
      region: { type: "body", ref: { kind: "body", token: "token-body" } },
      points: [["5 mm", "5 mm", "5 mm"]],
    },
  ];

  for (const data of inputs) {
    const prepared = prepare(data);
    const native = preparePinnedPython(
      prepared.request.code,
      prepared.request.document,
      prepared.request.resultMode
    );
    await admission.check(admission.prepare(native.code));
  }
});

test("public MCP path captures the exact caller, Native wrapper, RPC bytes, and unsaved-target receipt", async () => {
  const request = {
    requestId: "measure-contains-offline-e2e",
    operation: "measure.contains",
    document,
    data: {
      schemaVersion: 1,
      region: {
        type: "sphere",
        center: ["0 mm", "0 mm", "0 mm"],
        radius: "10 mm",
      },
      points: [["0 mm", "0 mm", "0 mm"]],
    },
  };
  let capture:
    | {
        readonly callerCode: string;
        readonly callerHash: string;
        readonly nativeCode: string;
        readonly nativeHash: string;
        readonly rpcBytes: string;
        readonly rpcHash: string;
      }
    | undefined;
  const admission = createPythonAdmission({
    typingRoot: resolve(sourceRoot, "runtime/python/typing"),
    definitionsRoot:
      process.env["FMCAD_PYTHON_DEFINITIONS_ROOT"] ??
      resolve(sourceRoot, "runtime/python/typing"),
  });
  const packagedMethod = loadPackagedCadMethodModules().find(
    ({ operation }) => operation === "measure.contains"
  );
  assert.ok(packagedMethod);
  const runtime = createCadRuntime({
    sourceRoot,
    methods: [packagedMethod],
    detachTypeCheckSources: true,
  });
  const operations: OperationPort = {
    submitOperation: async (_clientId, operation): Promise<JobView> => {
      const prepared = runtime.prepare({
        operation: operation.operation,
        data: operation.data,
        document: operation.document,
        requestId: operation.requestId,
      });
      assert.ok(prepared.typeCheckPrelude);
      const native = preparePinnedPython(
        prepared.request.code,
        prepared.request.document,
        prepared.request.resultMode,
        prepared.request.activateDocument,
        prepared.request.documentBinding,
        [],
        prepared.typeCheckPrelude
      );
      await admission.check(admission.prepare(native.admissionCode));
      const rpcBytes = JSON.stringify({
        jsonrpc: "2.0",
        id: "measure-contains-native-rpc",
        method: "tools/call",
        params: {
          name: "execute_python",
          arguments: { code: native.code, persistent: false },
        },
      });
      capture = {
        callerCode: prepared.request.code,
        callerHash: prepared.sourceHash,
        nativeCode: native.code,
        nativeHash: native.wireHash,
        rpcBytes,
        rpcHash: sha256(rpcBytes),
      };
      return {
        id: "offline-e2e-job",
        requestId: operation.requestId,
        state: "queued",
        sourceHash: prepared.sourceHash,
      };
    },
  };
  const unexpected = async (): Promise<never> => {
    throw new Error("Offline public-path test must not reach a broker.");
  };
  const broker: BrokerPort = {
    submit: unexpected,
    get: unexpected,
    cancel: unexpected,
    status: unexpected,
    control: unexpected,
  };
  const dispatch = createMcpDispatcher(
    broker,
    "measure-contains-offline-client",
    { execute: unexpected },
    operations
  );
  const response = await dispatch({
    jsonrpc: "2.0",
    id: 1,
    method: "tools/call",
    params: {
      name: "execute_cad",
      arguments: request,
    },
  });

  assert.match(JSON.stringify(response), /offline-e2e-job/);
  assert.ok(capture);
  assert.equal(capture.callerHash, sha256(capture.callerCode));
  assert.equal(capture.nativeHash, sha256(capture.nativeCode));
  assert.equal(
    capture.nativeHash,
    sha256(JSON.parse(capture.rpcBytes).params.arguments.code)
  );
  assert.equal(capture.rpcHash, sha256(capture.rpcBytes));
  assert.doesNotMatch(
    capture.nativeCode,
    /TYPE_CHECKING|class _CadPinDocument/
  );
  assert.match(capture.nativeCode, /DOCUMENT_IDENTITY_MISMATCH/);
  assert.doesNotMatch(capture.nativeCode, /DOCUMENT_ACTIVATION_MISMATCH/);

  const outcome = runPython(capture.nativeCode);
  assert.equal(outcome["activeIsPeer"], true);
  const result = outcome["result"] as {
    results: readonly { classification: string }[];
  };
  assert.equal(result.results[0]!.classification, "inside");
  const receipt = JSON.parse(outcome["receipt"] as string) as {
    swarmSourceHash: string;
    document: { name: string; creationId: string };
    returnValue: string | null;
  };
  assert.equal(receipt.swarmSourceHash, capture.callerHash);
  assert.deepEqual(receipt.document, {
    name: document.name,
    creationId: document.creationId,
  });
  assert.equal(receipt.returnValue, null);
});
