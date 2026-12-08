import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path, { resolve } from "node:path";
import { execFile, spawnSync } from "node:child_process";
import test from "node:test";
import { promisify } from "node:util";
import { createCadRuntime, loadPackagedCadMethodModules } from "../src/cad";
import { createCadAdmissionContext } from "../src/cad/admission-context";
import { createCadObservationJournal } from "../src/cad/observed-journal";
import type {
  BrokerSnapshot,
  DocumentPin,
  JobView,
  JsonValue,
} from "../src/contracts";
import { createBrokerIpcClient } from "../src/ipc/client";
import { listenBrokerIpc, resolveBrokerIpcEndpoint } from "../src/ipc";
import { createNativeMcpClient } from "../src/native/mcp-client";
import { createPythonAdmission } from "../src/python";
import { preparePinnedPython } from "../src/runtime/python";
import { createSourceFence } from "../src/runtime/source";
import { createWireCapture } from "../src/runtime/wire-capture";

const sourceRoot = resolve(__dirname, "../..");
const document: DocumentPin = {
  name: "Curvature samples fixture",
  creationId: "curvature-samples-creation",
};
const method = loadPackagedCadMethodModules().find(
  (candidate) => candidate.operation === "measure.curvature-samples"
);
const admission = createPythonAdmission({
  typingRoot: resolve(sourceRoot, "runtime/python/typing"),
});

const prepare = (data: JsonValue) => {
  assert.ok(method, "measure.curvature-samples must be registered");
  return createCadRuntime({ sourceRoot, methods: [method] }).prepare({
    operation: "measure.curvature-samples",
    data,
    document,
  });
};

test("prepares each source kind with a branch-specific minimal payload", () => {
  const edge = prepare({
    source: { ref: { kind: "edge", token: "edge-token" } },
    samples: { fractions: [0, 0.5, 1] },
  }).request.code;
  assert.match(edge, /_curvature_edge_reference/);
  assert.match(edge, /findEntityByToken/);
  assert.match(edge, /BRepEdge/);
  assert.doesNotMatch(
    edge,
    /SketchCurve|NurbsCurve3D|createNonRational|Point3D\.create/
  );
  assert.doesNotMatch(
    edge,
    /_curvature_(?:sketch|nurbs)|_cad_basic_reference_input|_cad_items|class CadContext/
  );

  const sketchCurve = prepare({
    source: { ref: { kind: "SketchLine", token: "sketch-curve-token" } },
    samples: { fractions: [0, 0.5, 1] },
  }).request.code;
  assert.match(sketchCurve, /_curvature_sketch_reference/);
  assert.match(sketchCurve, /findEntityByToken/);
  assert.match(sketchCurve, /SketchCurve/);
  assert.doesNotMatch(
    sketchCurve,
    /BRepEdge|NurbsCurve3D|createNonRational|Point3D\.create/
  );
  assert.doesNotMatch(
    sketchCurve,
    /_curvature_(?:edge|nurbs)|_cad_basic_reference_input|_cad_items|class CadContext/
  );

  const descriptor = prepare({
    source: {
      nurbs: {
        degree: 1,
        controlPoints: [
          ["0 mm", "0 mm", "0 mm"],
          ["10 mm", "0 mm", "0 mm"],
        ],
        knots: [0, 0, 1, 1],
        periodic: false,
      },
    },
    samples: { fractions: [0, 0.5, 1] },
  }).request.code;
  assert.match(descriptor, /NurbsCurve3D\.createNonRational/);
  assert.match(descriptor, /Point3D\.create/);
  assert.doesNotMatch(
    descriptor,
    /_curvature_(?:edge|sketch)|_cad_basic_reference_input|BRepEdge|SketchCurve|class CadContext|_CadQueryContext/
  );

  const componentScope = prepare({
    source: {
      ref: {
        kind: "edge",
        token: "edge-token",
        component: { kind: "component", token: "component-token" },
      },
    },
    samples: { fractions: [0, 0.5, 1] },
  }).request.code;
  assert.match(componentScope, /def _resolve_curvature_reference/);
  assert.match(componentScope, /Component token/);
  assert.doesNotMatch(
    componentScope,
    /Occurrence|allOccurrences|_cad_items|_cad_basic_reference_input|createForAssemblyContext/
  );

  const occurrenceScope = prepare({
    source: {
      ref: {
        kind: "edge",
        token: "edge-token",
        occurrence: { kind: "occurrence", token: "occurrence-token" },
      },
    },
    samples: { fractions: [0, 0.5, 1] },
  }).request.code;
  assert.match(occurrenceScope, /Occurrence token/);
  assert.match(occurrenceScope, /createForAssemblyContext/);
  assert.doesNotMatch(occurrenceScope, /allOccurrences|path_candidates/);

  const occurrencePathScope = prepare({
    source: {
      ref: {
        kind: "edge",
        token: "edge-token",
        occurrence: {
          kind: "occurrence",
          token: "occurrence-token",
          path: "Root+Occurrence",
        },
      },
    },
    samples: { fractions: [0, 0.5, 1] },
  }).request.code;
  assert.match(occurrencePathScope, /path_candidates/);
});

const pythonHarness = String.raw`
import contextlib, io, json, math, re, sys, types

payloads = json.load(sys.stdin)
adsk = types.ModuleType("adsk")
adsk.__path__ = []
core = types.ModuleType("adsk.core")
fusion = types.ModuleType("adsk.fusion")

active_app = None
active_case = None

class Documents:
    def __init__(self, values):
        self.values, self.count = values, len(values)
    def item(self, index):
        return self.values[index]

class UnitsManager:
    def isValidExpression(self, expression, units):
        has_length = bool(re.search(r"\b(?:mm|cm|m|in)\b", expression))
        if units == "cm/cm":
            return not has_length
        return bool(re.fullmatch(r"\s*[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:\s*(?:mm|cm|m|in))?\s*", expression))
    def evaluateExpression(self, expression, units):
        match = re.fullmatch(r"\s*([+-]?(?:\d+(?:\.\d*)?|\.\d+))\s*(mm|cm|m|in)\s*", expression)
        if match is None:
            raise ValueError("invalid test length expression")
        value = float(match.group(1))
        unit = match.group(2)
        to_cm = {"mm": 0.1, "cm": 1.0, "m": 100.0, "in": 2.54}
        return value * to_cm[unit]

class Design:
    def __init__(self, document, case):
        self.parentDocument = document
        self.rootComponent = Component("root-token")
        self.unitsManager = UnitsManager()
        self.case = case
        self.sampled = False
        self.entity = None
        self.replacement = None
        self.entities = [self.rootComponent]
    @staticmethod
    def cast(value):
        return value
    def findEntityByToken(self, token):
        if self.case.get("stale") and self.sampled and self.replacement is not None:
            return [self.replacement] if self.replacement.entityToken == token else []
        return [entity for entity in self.entities if entity.entityToken == token]

class Document:
    def __init__(self, name, creation_id):
        self.name, self.creationId = name, creation_id
        self.isValid = True
        self.isModified = False
        self.allDocumentReferences = types.SimpleNamespace(count=0)
        self.activateCalls = self.saveCalls = 0
        self.design = None
    def activate(self):
        self.activateCalls += 1
        raise AssertionError("curvature sampling must not activate a document")
    def save(self):
        self.saveCalls += 1
        raise AssertionError("curvature sampling must not save a document")

class Evaluator:
    def __init__(self, design, case):
        self.design, self.case = design, case
        self.parameters = []
    def getParameterExtents(self):
        return tuple(self.case.get("extents", (True, 2.0, 6.0)))
    def getCurvature(self, parameter):
        self.parameters.append(parameter)
        self.design.sampled = True
        if parameter == self.case.get("failureAt"):
            return (False, None, 0.0)
        if parameter == self.case.get("nonfiniteAt"):
            return (True, None, float("inf"))
        return (True, None, self.case.get("curvature", 0.5))

class Curve:
    def __init__(self, design, case, token):
        self.entityToken = token
        self.identity = token
        self.evaluator = Evaluator(design, case)
        self.assemblyContext = None
        self.parentComponent = types.SimpleNamespace()
        self.body = types.SimpleNamespace(parentComponent=self.parentComponent)
        self.nativeObject = self
        self.objectType = "adsk::fusion::BRepEdge"
    def __eq__(self, other):
        return (
            type(self) is type(other)
            and self.identity == other.identity
            and self.assemblyContext is other.assemblyContext
        )

class BRepEdge(Curve):
    def createForAssemblyContext(self, occurrence):
        proxy = BRepEdge(self.evaluator.design, self.evaluator.case, self.entityToken)
        proxy.evaluator = self.evaluator
        proxy.body = self.body
        proxy.parentComponent = self.parentComponent
        proxy.identity = self.identity
        proxy.nativeObject = self
        proxy.assemblyContext = occurrence
        return proxy

class Component:
    def __init__(self, token):
        self.entityToken = token
        self.objectType = "adsk::fusion::Component"
        self.nativeObject = self
    def __eq__(self, other):
        return isinstance(other, Component) and self.entityToken == other.entityToken

class Occurrence:
    def __init__(self, token, component, path):
        self.entityToken = token
        self.component = component
        self.fullPathName = path
        self.nativeObject = self
        self.objectType = "adsk::fusion::Occurrence"
    def __eq__(self, other):
        return (
            isinstance(other, Occurrence)
            and self.entityToken == other.entityToken
            and self.fullPathName == other.fullPathName
        )

class SketchCurve(Curve):
    def __init__(self, design, case, token):
        super().__init__(design, case, token)
        self.objectType = "adsk::fusion::SketchLine"
        self.parentSketch = types.SimpleNamespace(parentComponent=self.parentComponent)
        self.worldGeometry = types.SimpleNamespace(evaluator=self.evaluator)

class Point3D:
    def __init__(self, x, y, z):
        self.coordinates = (x, y, z)
    @staticmethod
    def create(x, y, z):
        return Point3D(x, y, z)

class NurbsCurve3D:
    @staticmethod
    def createNonRational(points, degree, knots, periodic):
        active_case["createdNurbs"] = {
            "points": [point.coordinates for point in points],
            "degree": degree,
            "knots": list(knots),
            "periodic": periodic,
        }
        design = active_case["design"]
        return types.SimpleNamespace(evaluator=Evaluator(design, active_case))

class Application:
    @staticmethod
    def get():
        return active_app

core.Application = Application
core.Point3D = Point3D
core.NurbsCurve3D = NurbsCurve3D
fusion.Design = Design
fusion.Component = Component
fusion.Occurrence = Occurrence
fusion.BRepEdge = BRepEdge
fusion.SketchCurve = SketchCurve
adsk.core, adsk.fusion = core, fusion
sys.modules.update({"adsk": adsk, "adsk.core": core, "adsk.fusion": fusion})

results = []
for payload in payloads:
    active_case = payload
    target = Document("Curvature samples fixture", "curvature-samples-creation")
    peer = Document("Offline peer", "offline-peer")
    design = Design(target, payload)
    target.design = design
    payload["design"] = design
    if payload.get("curve") == "edge":
        design.entity = BRepEdge(design, payload, payload.get("token", "edge-token"))
    elif payload.get("curve") == "sketch":
        design.entity = SketchCurve(design, payload, payload.get("token", "sketch-token"))
    if design.entity is not None:
        design.entity.parentComponent = design.rootComponent
        design.entity.body.parentComponent = design.rootComponent
        if payload.get("curve") == "sketch":
            design.entity.parentSketch.parentComponent = design.rootComponent
        design.entities.append(design.entity)
        if payload.get("scope") in ("component", "occurrence"):
            design.scopedComponent = Component(
                payload.get("componentToken", "component-token")
            )
            design.entity.parentComponent = design.scopedComponent
            design.entity.body.parentComponent = design.scopedComponent
            if payload.get("curve") == "sketch":
                design.entity.parentSketch.parentComponent = design.scopedComponent
            design.entities.append(design.scopedComponent)
        if payload.get("scope") == "occurrence":
            design.occurrence = Occurrence(
                payload.get("occurrenceToken", "occurrence-token"),
                design.scopedComponent,
                "Root+Occ",
            )
            design.rootComponent.allOccurrences = Documents([design.occurrence])
            design.entities.append(design.occurrence)
        if payload.get("stale"):
            design.replacement = BRepEdge(
                design, payload, payload.get("token", "edge-token")
            )
            design.replacement.identity = "replacement"
            design.replacement.parentComponent = design.entity.parentComponent
            design.replacement.body.parentComponent = design.entity.parentComponent
    active_app = types.SimpleNamespace(
        documents=Documents([target]),
        activeDocument=peer,
    )
    entity_count = len(design.entities)
    target.products = types.SimpleNamespace(
        itemByProductType=lambda product_type: design,
    )
    output = io.StringIO()
    try:
        with contextlib.redirect_stdout(output):
            exec(compile(payload["code"], "<curvature-samples>", "exec"), {"__name__": "__main__"})
        results.append({
            "result": json.loads(output.getvalue()),
            "createdNurbs": payload.get("createdNurbs"),
            "parameters": design.entity.evaluator.parameters if design.entity is not None else [],
            "documentCalls": [target.activateCalls, target.saveCalls],
            "entityCounts": [entity_count, len(design.entities)],
            "documentModified": target.isModified,
            "activeDocumentUnchanged": active_app.activeDocument is peer,
        })
    except Exception as error:
        results.append({"error": str(error), "type": type(error).__name__})
print(json.dumps(results, allow_nan=False))
`;

const executePayloads = (cases: readonly Record<string, unknown>[]) => {
  const result = spawnSync(
    process.env["FMCAD_PYTHON"] ?? process.env["PYTHON"] ?? "python3",
    ["-I", "-S", "-B", "-c", pythonHarness],
    {
      input: JSON.stringify(cases),
      encoding: "utf8",
      timeout: 15_000,
    }
  );
  assert.equal(result.error, undefined, result.error?.message);
  assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`);
  return JSON.parse(result.stdout) as Array<Record<string, unknown>>;
};

const curvaturePayload = (
  data: JsonValue,
  options: Record<string, unknown> = {}
) => ({
  ...options,
  code: prepare(data).request.code,
});

test("samples exact reference parameters, preserves duplicates, and converts units", () => {
  const cases = [
    curvaturePayload(
      {
        source: { ref: { kind: "edge", token: "edge-token" } },
        samples: { fractions: [0.5, 0, 0.5, 1] },
      },
      { curve: "edge", token: "edge-token", curvature: 0.5 }
    ),
    ...(["cm", "m", "in"] as const).map((units) =>
      curvaturePayload(
        {
          source: { ref: { kind: "edge", token: "edge-token" } },
          samples: { fractions: [0.25] },
          units,
        },
        { curve: "edge", token: "edge-token", curvature: 0.5 }
      )
    ),
  ];
  const [mm, cm, meters, inches] = executePayloads(cases);
  const mmResult = mm?.["result"] as Record<string, unknown>;
  assert.deepEqual(mmResult["parameterRange"], [2, 6]);
  assert.deepEqual(
    (mmResult["samples"] as Array<Record<string, unknown>>).map((sample) => [
      sample["fraction"],
      sample["parameter"],
      sample["curvature"],
      sample["radius"],
    ]),
    [
      [0.5, 4, 0.05, 20],
      [0, 2, 0.05, 20],
      [0.5, 4, 0.05, 20],
      [1, 6, 0.05, 20],
    ]
  );
  assert.equal(mmResult["minimumSampledRadius"], 20);
  assert.equal(mmResult["complete"], true);
  assert.deepEqual(mm?.["documentCalls"], [0, 0]);
  assert.equal((cm?.["result"] as Record<string, unknown>)["units"], "cm");
  assert.equal(
    (
      (cm?.["result"] as Record<string, unknown>)["samples"] as Array<
        Record<string, unknown>
      >
    )[0]?.["radius"],
    2
  );
  assert.equal(
    (
      (meters?.["result"] as Record<string, unknown>)["samples"] as Array<
        Record<string, unknown>
      >
    )[0]?.["radius"],
    0.02
  );
  assert.equal(
    (
      (inches?.["result"] as Record<string, unknown>)["samples"] as Array<
        Record<string, unknown>
      >
    )[0]?.["curvature"],
    1.27
  );
});

test("reports straight curves and per-sample evaluator failures without treating them as zero", () => {
  const cases = [
    curvaturePayload(
      {
        source: { ref: { kind: "SketchLine", token: "sketch-token" } },
        samples: { fractions: [0, 0.5, 1] },
      },
      { curve: "sketch", token: "sketch-token", curvature: 0 }
    ),
    curvaturePayload(
      {
        source: { ref: { kind: "edge", token: "edge-token" } },
        samples: { fractions: [0, 0.5, 1] },
      },
      {
        curve: "edge",
        token: "edge-token",
        curvature: 0.5,
        failureAt: 4,
        nonfiniteAt: 6,
      }
    ),
  ];
  const [line, partial] = executePayloads(cases);
  const lineResult = line?.["result"] as Record<string, unknown>;
  const lineSample = (
    lineResult["samples"] as Array<Record<string, unknown>>
  )[0];
  assert.equal(lineSample?.["curvature"], 0);
  assert.equal(lineSample?.["radius"], null);
  assert.equal(lineSample?.["straight"], true);
  assert.equal(lineResult["complete"], true);
  assert.equal(lineResult["minimumSampledRadius"], null);

  const partialResult = partial?.["result"] as Record<string, unknown>;
  const partialSamples = partialResult["samples"] as Array<
    Record<string, unknown>
  >;
  assert.deepEqual(
    partialSamples.map((sample) => sample["status"]),
    ["ok", "error", "error"]
  );
  assert.equal(partialResult["complete"], false);
  assert.equal(partialResult["minimumSampledRadius"], 20);
  assert.equal(partialSamples[1]?.["curvature"], null);
  assert.equal(partialSamples[2]?.["radius"], null);
});

test("resolves exact component and occurrence ownership scopes for curves", () => {
  const cases = [
    curvaturePayload(
      {
        source: {
          ref: {
            kind: "edge",
            token: "edge-token",
            component: "root",
          },
        },
        samples: { fractions: [0.5] },
      },
      {
        curve: "edge",
        token: "edge-token",
        scope: "root",
      }
    ),
    curvaturePayload(
      {
        source: {
          ref: {
            kind: "edge",
            token: "edge-token",
            component: { kind: "component", token: "component-token" },
          },
        },
        samples: { fractions: [0.5] },
      },
      {
        curve: "edge",
        token: "edge-token",
        scope: "component",
      }
    ),
    curvaturePayload(
      {
        source: {
          ref: {
            kind: "edge",
            token: "edge-token",
            occurrence: {
              kind: "occurrence",
              token: "occurrence-token",
              path: "Root+Occ",
            },
          },
        },
        samples: { fractions: [0.5] },
      },
      {
        curve: "edge",
        token: "edge-token",
        scope: "occurrence",
      }
    ),
    curvaturePayload(
      {
        source: {
          ref: {
            kind: "SketchLine",
            token: "sketch-token",
            occurrence: {
              kind: "occurrence",
              token: "occurrence-token",
              path: "Root+Occ",
            },
          },
        },
        samples: { fractions: [0.5] },
      },
      {
        curve: "sketch",
        token: "sketch-token",
        scope: "occurrence",
      }
    ),
  ];
  const [rootEdge, componentEdge, occurrenceEdge, occurrenceSketch] =
    executePayloads(cases);
  for (const result of [
    rootEdge,
    componentEdge,
    occurrenceEdge,
    occurrenceSketch,
  ]) {
    assert.ok(result && !result["error"], JSON.stringify(result));
    assert.equal(
      (result["result"] as Record<string, unknown>)["complete"],
      true
    );
    assert.deepEqual(result["documentCalls"], [0, 0]);
  }
  assert.equal(
    (occurrenceEdge?.["result"] as Record<string, unknown>)["frame"],
    "assembly"
  );
  assert.equal(
    (occurrenceSketch?.["result"] as Record<string, unknown>)["frame"],
    "component-local"
  );
});

test("builds only a transient nonrational NURBS and evaluates explicit length points", () => {
  const payload = curvaturePayload(
    {
      source: {
        nurbs: {
          degree: 2,
          controlPoints: [
            ["0 mm", "0 mm", "0 mm"],
            ["10 mm", "0 mm", "0 mm"],
            ["20 mm", "10 mm", "0 mm"],
            ["30 mm", "10 mm", "0 mm"],
          ],
          knots: [0, 0, 0, 0.4, 1, 1, 1],
          periodic: false,
        },
      },
      samples: { fractions: [0, 0.5, 1] },
    },
    { curvature: 0.5 }
  );
  const [result] = executePayloads([payload]);
  assert.ok(result && !result["error"], JSON.stringify(result));
  const resultBody = result?.["result"] as Record<string, unknown>;
  assert.equal(resultBody["frame"], "component-local");
  assert.deepEqual(result?.["createdNurbs"], {
    degree: 2,
    knots: [0, 0, 0, 0.4, 1, 1, 1],
    periodic: false,
    points: [
      [0, 0, 0],
      [1, 0, 0],
      [2, 1, 0],
      [3, 1, 0],
    ],
  });
  assert.deepEqual(
    (resultBody["samples"] as Array<Record<string, unknown>>).map(
      (sample) => sample["parameter"]
    ),
    [2, 4, 6]
  );
});

test("rejects malformed descriptor/sample data before accessing Fusion and rechecks stale references", () => {
  const validSource = {
    source: {
      nurbs: {
        degree: 1,
        controlPoints: [
          ["0 mm", "0 mm", "0 mm"],
          ["10 mm", "0 mm", "0 mm"],
        ],
        knots: [0, 0, 1, 1],
        periodic: false,
      },
    },
    samples: { fractions: [0.5] },
  };
  const invalidCases: JsonValue[] = [
    {
      source: { nurbs: { ...validSource.source.nurbs, degree: 0 } },
      samples: validSource.samples,
    },
    {
      source: { nurbs: { ...validSource.source.nurbs, knots: [0, 1] } },
      samples: validSource.samples,
    },
    {
      source: { nurbs: { ...validSource.source.nurbs, knots: [0, 2, 1, 1] } },
      samples: validSource.samples,
    },
    {
      source: { nurbs: { ...validSource.source.nurbs, periodic: true } },
      samples: validSource.samples,
    },
    {
      source: {
        nurbs: { ...validSource.source.nurbs, weights: [1, 1] },
      },
      samples: validSource.samples,
    },
    {
      source: validSource.source,
      samples: { fractions: [] },
    },
    {
      source: { ref: { kind: "edge", token: "edge-token" } },
      samples: { fractions: [1.01] },
    },
  ];
  const failures = executePayloads(
    invalidCases.map((data) => curvaturePayload(data))
  );
  for (const failure of failures)
    assert.match(
      String(failure["error"]),
      /degree|knot|periodic|Rational|fraction/i
    );

  assert.throws(
    () =>
      prepare({
        source: { ref: { kind: "edge", token: "edge-token" } },
        samples: { fractions: [0] },
        units: "yd",
      }),
    /units must be one of/
  );
  assert.throws(
    () =>
      prepare({
        source: {
          ref: {
            kind: "edge",
            token: "edge-token",
            component: { kind: "component", token: "" },
          },
        },
        samples: { fractions: [0] },
      }),
    /component scope token must be nonempty/
  );
  assert.throws(
    () =>
      prepare({
        source: {
          ref: {
            kind: "edge",
            token: "edge-token",
            occurrence: {
              kind: "occurrence",
              token: "occurrence-token",
              path: 3,
            },
          },
        },
        samples: { fractions: [0] },
      }),
    /Only occurrence scopes accept an exact path/
  );
  const stale = executePayloads([
    curvaturePayload(
      {
        source: { ref: { kind: "edge", token: "edge-token" } },
        samples: { fractions: [0.5] },
      },
      { curve: "edge", token: "edge-token", stale: true }
    ),
  ])[0];
  assert.match(String(stale?.["error"]), /reference changed/);
});

test("prepared Native code retains exact source bytes and passes strict Python admission", async () => {
  const inputs: JsonValue[] = [
    {
      source: { ref: { kind: "edge", token: "edge-token" } },
      samples: { fractions: [0, 0.5, 1] },
    },
    {
      source: {
        ref: { kind: "edge", token: "edge-token", component: "root" },
      },
      samples: { fractions: [0, 0.5, 1] },
    },
    {
      source: { ref: { kind: "SketchLine", token: "sketch-token" } },
      samples: { fractions: [0, 0.5, 1] },
      units: "in",
    },
    {
      source: {
        nurbs: {
          degree: 1,
          controlPoints: [
            ["0 mm", "0 mm", "0 mm"],
            ["10 mm", "0 mm", "0 mm"],
          ],
          knots: [0, 0, 1, 1],
          periodic: false,
        },
      },
      samples: { fractions: [0, 0.5, 1] },
    },
    {
      source: {
        ref: {
          kind: "edge",
          token: "edge-token",
          component: { kind: "component", token: "component-token" },
        },
      },
      samples: { fractions: [0, 0.5, 1] },
    },
    {
      source: {
        ref: {
          kind: "edge",
          token: "edge-token",
          occurrence: { kind: "occurrence", token: "occurrence-token" },
        },
      },
      samples: { fractions: [0, 0.5, 1] },
    },
    {
      source: {
        ref: {
          kind: "edge",
          token: "edge-token",
          occurrence: {
            kind: "occurrence",
            token: "occurrence-token",
            path: "Root+Occ",
          },
        },
      },
      samples: { fractions: [0, 0.5, 1] },
    },
    {
      source: {
        ref: {
          kind: "SketchLine",
          token: "sketch-token",
          occurrence: {
            kind: "occurrence",
            token: "occurrence-token",
            path: "Root+Occ",
          },
        },
      },
      samples: { fractions: [0, 0.5, 1] },
    },
  ];
  for (const data of inputs) {
    const prepared = prepare(data);
    const native = preparePinnedPython(
      prepared.request.code,
      prepared.request.document,
      prepared.request.resultMode
    );
    const sha256 = createHash("sha256")
      .update(prepared.request.code)
      .digest("hex");
    assert.equal(prepared.sourceHash, sha256);
    assert.equal(native.sourceHash, sha256);
    assert.equal(
      native.wireHash,
      createHash("sha256").update(native.code).digest("hex")
    );
    await admission.check(admission.prepare(native.code));
  }
});

test("public CLI completes an owned offline fixture through Caller IPC and Native JSON-RPC", async () => {
  interface OfflineScenario {
    readonly requestId: string;
    readonly data: JsonValue;
    readonly fixture: Readonly<Record<string, JsonValue>>;
    readonly losesResponse?: boolean;
  }

  const scenarios: readonly OfflineScenario[] = [
    {
      requestId: "offline-circle",
      data: {
        source: { ref: { kind: "edge", token: "offline-circle-edge" } },
        samples: { fractions: [0, 0.25, 0.5, 0.5, 1] },
      },
      fixture: {
        curve: "edge",
        token: "offline-circle-edge",
        curvature: 0.4,
        extents: [true, 2, 6],
      },
    },
    {
      requestId: "offline-line",
      data: {
        source: { ref: { kind: "SketchLine", token: "offline-line" } },
        samples: { fractions: [0, 0.5, 1] },
      },
      fixture: {
        curve: "sketch",
        token: "offline-line",
        curvature: 0,
        extents: [true, -1, 3],
      },
    },
    {
      requestId: "offline-component-edge",
      data: {
        source: {
          ref: {
            kind: "edge",
            token: "offline-component-edge",
            component: { kind: "component", token: "offline-component" },
          },
        },
        samples: { fractions: [0, 0.5, 1] },
      },
      fixture: {
        curve: "edge",
        token: "offline-component-edge",
        scope: "component",
        componentToken: "offline-component",
        curvature: 0.25,
        extents: [true, 1, 5],
      },
    },
    {
      requestId: "offline-occurrence-edge",
      data: {
        source: {
          ref: {
            kind: "edge",
            token: "offline-occurrence-edge",
            occurrence: {
              kind: "occurrence",
              token: "offline-occurrence",
              path: "Root+Occ",
            },
          },
        },
        samples: { fractions: [0, 0.5, 1] },
      },
      fixture: {
        curve: "edge",
        token: "offline-occurrence-edge",
        scope: "occurrence",
        componentToken: "offline-occurrence",
        occurrenceToken: "offline-occurrence",
        curvature: 0.4,
        extents: [true, -3, 9],
      },
    },
    {
      requestId: "offline-occurrence-sketch",
      data: {
        source: {
          ref: {
            kind: "SketchLine",
            token: "offline-occurrence-sketch",
            occurrence: {
              kind: "occurrence",
              token: "offline-occurrence",
              path: "Root+Occ",
            },
          },
        },
        samples: { fractions: [0, 0.5, 1] },
      },
      fixture: {
        curve: "sketch",
        token: "offline-occurrence-sketch",
        scope: "occurrence",
        componentToken: "offline-occurrence",
        occurrenceToken: "offline-occurrence",
        curvature: 0,
        extents: [true, 2, 4],
      },
    },
    {
      requestId: "offline-nurbs",
      data: {
        source: {
          nurbs: {
            degree: 2,
            controlPoints: [
              ["0 mm", "0 mm", "0 mm"],
              ["10 mm", "0 mm", "0 mm"],
              ["20 mm", "10 mm", "0 mm"],
              ["30 mm", "10 mm", "0 mm"],
            ],
            knots: [0, 0, 0, 0.4, 1, 1, 1],
            periodic: false,
          },
        },
        samples: { fractions: [0, 0.5, 1] },
      },
      fixture: { curvature: 0.5, extents: [true, 0, 1] },
    },
    {
      requestId: "offline-circle-lost-reply",
      data: {
        source: { ref: { kind: "edge", token: "offline-circle-edge" } },
        samples: { fractions: [0, 0.25, 0.5, 0.5, 1] },
      },
      fixture: {
        curve: "edge",
        token: "offline-circle-edge",
        curvature: 0.4,
        extents: [true, 2, 6],
      },
      losesResponse: true,
    },
  ];

  const runId = randomUUID();
  const fixtureParent = fs.existsSync("/tmp/opencode")
    ? "/tmp/opencode"
    : os.tmpdir();
  const ownedRoot = fs.mkdtempSync(
    path.join(fixtureParent, "curvature-samples-offline-")
  );
  assert.equal(path.dirname(ownedRoot), fixtureParent);
  const markerPath = path.join(ownedRoot, ".owned-fixture.json");
  fs.writeFileSync(
    markerPath,
    JSON.stringify({ runId, ownerPid: process.pid }),
    { flag: "wx", mode: 0o600 }
  );
  const queueDirectory = path.join(ownedRoot, "queue");
  const callerCaptureDirectory = path.join(ownedRoot, "caller-ipc");
  const nativeCaptureDirectory = path.join(ownedRoot, "native-rpc");
  const readbackDirectory = path.join(ownedRoot, "readback");
  for (const directory of [
    queueDirectory,
    callerCaptureDirectory,
    nativeCaptureDirectory,
    readbackDirectory,
  ])
    fs.mkdirSync(directory, { mode: 0o700 });
  const endpoint = resolveBrokerIpcEndpoint(queueDirectory);
  const source = createSourceFence(sourceRoot);
  const runtime = createCadRuntime({
    sourceRoot,
    methods: [method!],
  });
  const admission = createPythonAdmission({
    typingRoot: resolve(sourceRoot, "runtime/python/typing"),
  });
  const acceptedJobs = new Map<string, JobView>();
  const jobsByScenario = new Map<string, JobView>();
  const scenarioByJobId = new Map<string, OfflineScenario>();
  const compiledByCode = new Map<
    string,
    { readonly scenario: OfflineScenario; readonly typeCheckPrelude?: string }
  >();
  const callerCodeByScenario = new Map<string, string>();
  const callerHashByScenario = new Map<string, string>();
  const wireHashByJobId = new Map<string, string>();
  const nativeCallIds: string[] = [];
  const offlineReadbacks = new Map<string, Record<string, unknown>>();
  const admittedNativeSources = new Set<string>();
  let offlineBrokerFailure: unknown;
  const scenarioByRequestId = new Map(
    scenarios.map((scenario) => [scenario.requestId, scenario])
  );
  const nativeCapture = createWireCapture(nativeCaptureDirectory)!;
  const snapshot: BrokerSnapshot = {
    instanceId: `offline-${runId}`,
    generation: 0,
    paused: false,
    active: null,
    unresolved: 0,
  };
  const cadAdmission = createCadAdmissionContext({
    buildId: source.hash,
    journal: createCadObservationJournal(
      path.join(queueDirectory, "admission-journal")
    ),
    assertOwner: source.assert,
    compile: (input) => {
      const prepared = runtime.prepare(input);
      const scenario = scenarioByRequestId.get(input.requestId ?? "");
      assert.ok(scenario, "offline setup must own every exact public request");
      compiledByCode.set(prepared.request.code, {
        scenario,
        ...(prepared.typeCheckPrelude === undefined
          ? {}
          : { typeCheckPrelude: prepared.typeCheckPrelude }),
      });
      callerCodeByScenario.set(scenario.requestId, prepared.request.code);
      callerHashByScenario.set(scenario.requestId, prepared.sourceHash);
      return prepared;
    },
    broker: {
      submit: async (_clientId, request) => {
        const existing = acceptedJobs.get(request.requestId);
        if (existing) return existing;

        const compiled = compiledByCode.get(request.code);
        assert.ok(compiled, "broker must receive the host-compiled caller");
        const { scenario, typeCheckPrelude } = compiled;
        const jobId =
          "offline-job-" +
          createHash("sha256")
            .update(request.requestId)
            .digest("hex")
            .slice(0, 24);
        const sourceHash = createHash("sha256")
          .update(request.code)
          .digest("hex");
        const native = preparePinnedPython(
          request.code,
          request.document,
          request.resultMode,
          request.activateDocument,
          request.documentBinding,
          [],
          typeCheckPrelude
        );
        assert.equal(native.sourceHash, sourceHash);
        const admissionKey = native.admissionCode;
        if (!admittedNativeSources.has(admissionKey)) {
          const certificate = await admission.check(
            admission.prepare(native.admissionCode)
          );
          certificate.fence(native.admissionCode);
          admittedNativeSources.add(admissionKey);
        }
        source.assert();
        const pending: JobView = {
          id: jobId,
          requestId: request.requestId,
          state: "sending",
          sourceHash,
        };
        acceptedJobs.set(request.requestId, pending);
        jobsByScenario.set(scenario.requestId, pending);
        scenarioByJobId.set(jobId, scenario);
        wireHashByJobId.set(jobId, native.wireHash);

        const nativeClient = createNativeMcpClient(
          {
            endpoint: "http://127.0.0.1:8765/mcp",
            transport: "node",
            authorize: () => ({}),
            assertOwner: source.assert,
            capture: nativeCapture,
          },
          {
            post: async (_server, payload) => {
              const payloadId = payload["id"];
              if (payload["method"] === "initialize") {
                return {
                  status: 200,
                  sessionId: `offline-${runId}`,
                  raw: JSON.stringify({
                    jsonrpc: "2.0",
                    id: payloadId,
                    result: {
                      protocolVersion: "2025-03-26",
                      capabilities: {},
                      serverInfo: {
                        name: "owned-offline-fixture",
                        version: "1",
                      },
                    },
                  }),
                };
              }
              if (payload["method"] === "notifications/initialized")
                return {
                  status: 202,
                  sessionId: `offline-${runId}`,
                  raw: "",
                };
              assert.equal(payload["method"], "tools/call");
              assert.equal(payloadId, jobId);
              const params = payload["params"];
              assert.ok(params && typeof params === "object");
              const args = (params as Record<string, unknown>)["arguments"];
              assert.ok(args && typeof args === "object");
              const arguments_ = args as Record<string, unknown>;
              assert.equal(
                (params as Record<string, unknown>)["name"],
                "execute_python"
              );
              assert.equal(arguments_["persistent"], false);
              const code = arguments_["code"];
              assert.equal(typeof code, "string");
              nativeCallIds.push(payloadId as string);
              const simulated = executePayloads([
                { ...scenario.fixture, code: code as string },
              ])[0];
              assert.ok(
                simulated && !simulated["error"],
                JSON.stringify(simulated)
              );
              offlineReadbacks.set(jobId, simulated);
              fs.writeFileSync(
                path.join(readbackDirectory, `${jobId}.json`),
                JSON.stringify({
                  mode: "offline-mock",
                  liveFusionExecuted: false,
                  requestId: scenario.requestId,
                  acceptedJobId: jobId,
                  result: simulated,
                }),
                { flag: "wx", mode: 0o600 }
              );
              if (scenario.losesResponse)
                throw new Error("Offline fixture drops the accepted RPC reply");
              return {
                status: 200,
                sessionId: `offline-${runId}`,
                raw: JSON.stringify({
                  jsonrpc: "2.0",
                  id: payloadId,
                  result: {
                    content: [
                      {
                        type: "text",
                        text: JSON.stringify(simulated["result"]),
                      },
                    ],
                  },
                }),
              };
            },
          }
        );

        let job: JobView;
        try {
          const nativeResult = await nativeClient.execute(
            jobId,
            native.code,
            request.timeoutMs ?? 30_000,
            source.assert
          );
          const content = nativeResult["content"];
          assert.ok(Array.isArray(content));
          const first = content[0];
          assert.ok(first && typeof first === "object");
          const text = (first as Record<string, unknown>)["text"];
          assert.equal(typeof text, "string");
          job = {
            ...pending,
            state: "succeeded",
            result: JSON.parse(text as string) as JsonValue,
          };
        } catch (error) {
          if (!scenario.losesResponse) throw error;
          assert.match(
            String(error),
            /Offline fixture drops the accepted RPC reply/
          );
          assert.ok(offlineReadbacks.has(jobId));
          job = { ...pending, state: "needs_reconciliation" };
        }
        acceptedJobs.set(request.requestId, job);
        jobsByScenario.set(scenario.requestId, job);
        return job;
      },
    },
  });

  let ipc: Awaited<ReturnType<typeof listenBrokerIpc>> | undefined;
  try {
    fs.writeFileSync(
      path.join(ownedRoot, "fixture.json"),
      JSON.stringify({
        schemaVersion: 1,
        mode: "offline-owned-fixture",
        liveFusionExecuted: false,
        pin: document,
        placeholders: {
          documentIdentity: "offline test pin; replace from future SDK setup",
          entityTokens: "offline-* tokens; replace from future exact readback",
          fractions:
            "fixture values only; derive from future SDK setup/readback",
          expectedCircle: {
            radius: "25 mm",
            nativeCurvature: "0.4 cm^-1",
          },
        },
        scenarios: scenarios.map(({ requestId, data, losesResponse }) => ({
          requestId,
          data,
          ...(losesResponse ? { losesResponse } : {}),
        })),
      }),
      { flag: "wx", mode: 0o600 }
    );
    ipc = await listenBrokerIpc(
      endpoint,
      async (message) => {
        source.assert();
        if (message.method === "status") return snapshot;
        if (message.method === "cad-submit") {
          try {
            return await cadAdmission.submit(message.clientId, message.input);
          } catch (error) {
            offlineBrokerFailure = error;
            throw error;
          }
        }
        throw new Error(`Unexpected offline IPC method: ${message.method}`);
      },
      { assertOwner: source.assert }
    );
    assert.deepEqual(await createBrokerIpcClient(endpoint).status(), snapshot);

    const invokeCli = async (scenario: OfflineScenario): Promise<JobView> => {
      const requestFile = path.join(
        ownedRoot,
        `${scenario.requestId}.request.json`
      );
      if (!fs.existsSync(requestFile))
        fs.writeFileSync(
          requestFile,
          JSON.stringify({
            requestId: scenario.requestId,
            operation: "measure.curvature-samples",
            data: scenario.data,
            document,
          }),
          { flag: "wx", mode: 0o600 }
        );
      const result = await promisify(execFile)(
        process.execPath,
        [
          resolve(sourceRoot, "dist/cli/index.js"),
          "cad",
          requestFile,
          "--directory",
          queueDirectory,
        ],
        {
          encoding: "utf8",
          env: {
            ...process.env,
            FS_CLI_TEST_WIRE_DIRECTORY: callerCaptureDirectory,
          },
          timeout: 120_000,
          maxBuffer: 2 * 1024 * 1024,
        }
      ).catch((error: unknown) => {
        throw new Error(
          `${String(error)}\nOffline broker failure: ${String(offlineBrokerFailure)}`,
          { cause: error }
        );
      });
      assert.equal(result.stderr, "");
      return JSON.parse(result.stdout) as JobView;
    };

    const jobs = new Map<string, JobView>();
    for (const scenario of scenarios) {
      const job = await invokeCli(scenario);
      assert.equal(job.id, jobsByScenario.get(scenario.requestId)?.id);
      assert.equal(
        job.requestId,
        `cad-checked:${createHash("sha256")
          .update(
            JSON.stringify([
              `fs-cli:${process.getuid?.() ?? "local"}`,
              scenario.requestId,
            ])
          )
          .digest("hex")}`
      );
      assert.equal(
        job.sourceHash,
        callerHashByScenario.get(scenario.requestId)
      );
      jobs.set(scenario.requestId, job);
    }

    const lostReply = scenarios.find(({ losesResponse }) => losesResponse);
    assert.ok(lostReply);
    const lostJobBeforeRetry = jobs.get(lostReply.requestId);
    assert.equal(lostJobBeforeRetry?.state, "needs_reconciliation");
    const repeated = await invokeCli(lostReply);
    assert.equal(repeated.id, lostJobBeforeRetry?.id);
    assert.equal(repeated.state, "needs_reconciliation");
    assert.equal(
      nativeCallIds.filter(
        (id) => id === jobsByScenario.get(lostReply.requestId)?.id
      ).length,
      1
    );
    assert.equal(nativeCallIds.length, scenarios.length);

    const circle = jobs.get("offline-circle")?.result as Record<
      string,
      unknown
    >;
    assert.deepEqual(circle["parameterRange"], [2, 6]);
    assert.equal(circle["parameterization"], "normalizedParameter");
    assert.equal(circle["coverage"], "samplesOnly");
    assert.equal(circle["continuousVerified"], false);
    const circleSamples = circle["samples"] as Array<Record<string, unknown>>;
    assert.deepEqual(
      circleSamples.map(({ fraction, parameter }) => [fraction, parameter]),
      [
        [0, 2],
        [0.25, 3],
        [0.5, 4],
        [0.5, 4],
        [1, 6],
      ]
    );
    for (const sample of circleSamples) {
      assert.ok(
        typeof sample["curvature"] === "number" &&
          Math.abs(sample["curvature"] - 1 / 25) < 1e-12
      );
      assert.ok(
        typeof sample["radius"] === "number" &&
          Math.abs(sample["radius"] - 25) < 1e-12
      );
    }
    const line = jobs.get("offline-line")?.result as Record<string, unknown>;
    const lineSamples = line["samples"] as Array<Record<string, unknown>>;
    assert.equal(lineSamples[0]?.["curvature"], 0);
    assert.equal(lineSamples[0]?.["radius"], null);
    assert.equal(lineSamples[0]?.["straight"], true);
    assert.equal(
      (jobs.get("offline-occurrence-edge")?.result as Record<string, unknown>)[
        "frame"
      ],
      "assembly"
    );
    assert.equal(
      (
        jobs.get("offline-occurrence-sketch")?.result as Record<string, unknown>
      )["frame"],
      "component-local"
    );
    assert.equal(
      (jobs.get("offline-nurbs")?.result as Record<string, unknown>)["frame"],
      "component-local"
    );

    const callerFrames = fs
      .readdirSync(callerCaptureDirectory)
      .filter((name) => name.endsWith(".caller-ipc"));
    assert.equal(callerFrames.length, scenarios.length + 1);
    const callerRequests = callerFrames.map((name) => {
      const bytes = fs.readFileSync(path.join(callerCaptureDirectory, name));
      const digest = createHash("sha256").update(bytes).digest("hex");
      assert.ok(name.startsWith(`${digest}-`));
      return JSON.parse(bytes.toString("utf8")) as Record<string, unknown>;
    });
    for (const scenario of scenarios) {
      const frames = callerRequests.filter(
        (frame) =>
          (frame["input"] as Record<string, unknown>)["requestId"] ===
          scenario.requestId
      );
      assert.equal(
        frames.length,
        scenario.requestId === lostReply.requestId ? 2 : 1
      );
      for (const frame of frames) {
        assert.equal(frame["version"], 1);
        assert.equal(frame["method"], "cad-submit");
        assert.equal(
          frame["clientId"],
          `fs-cli:${process.getuid?.() ?? "local"}`
        );
        assert.deepEqual(frame["input"], {
          requestId: scenario.requestId,
          operation: "measure.curvature-samples",
          data: scenario.data,
          document,
        });
      }
      const expectedCode = callerCodeByScenario.get(scenario.requestId);
      assert.ok(expectedCode);
      assert.equal(
        callerHashByScenario.get(scenario.requestId),
        createHash("sha256").update(expectedCode).digest("hex")
      );
    }

    const nativeFiles = fs.readdirSync(nativeCaptureDirectory);
    const rpcFiles = nativeFiles.filter((name) => name.endsWith(".rpc.json"));
    const pythonFiles = nativeFiles.filter((name) => name.endsWith(".py"));
    assert.equal(rpcFiles.length, scenarios.length);
    assert.equal(pythonFiles.length, scenarios.length);
    for (const rpcFile of rpcFiles) {
      const captureKey = rpcFile.slice(0, -".rpc.json".length);
      const rpcBytes = fs.readFileSync(
        path.join(nativeCaptureDirectory, rpcFile),
        "utf8"
      );
      assert.equal(
        createHash("sha256").update(rpcBytes).digest("hex"),
        captureKey
      );
      const rpc = JSON.parse(rpcBytes) as Record<string, unknown>;
      assert.equal(rpc["method"], "tools/call");
      const params = rpc["params"] as Record<string, unknown>;
      assert.equal(params["name"], "execute_python");
      const arguments_ = params["arguments"] as Record<string, unknown>;
      assert.equal(arguments_["persistent"], false);
      const jobId = rpc["id"];
      assert.equal(typeof jobId, "string");
      assert.ok(scenarioByJobId.has(jobId as string));
      const pythonFile = `${captureKey}.py`;
      const nativeCode = fs.readFileSync(
        path.join(nativeCaptureDirectory, pythonFile),
        "utf8"
      );
      assert.equal(arguments_["code"], nativeCode);
      assert.equal(
        createHash("sha256").update(nativeCode).digest("hex"),
        wireHashByJobId.get(jobId as string)
      );
      const scenario = scenarioByJobId.get(jobId as string)!;
      const callerCode = callerCodeByScenario.get(scenario.requestId)!;
      assert.ok(nativeCode.includes(JSON.stringify(callerCode)));
    }

    const readbackFiles = fs
      .readdirSync(readbackDirectory)
      .filter((name) => name.endsWith(".json"));
    assert.equal(readbackFiles.length, scenarios.length);
    for (const name of readbackFiles) {
      const captured = JSON.parse(
        fs.readFileSync(path.join(readbackDirectory, name), "utf8")
      ) as Record<string, unknown>;
      assert.equal(captured["mode"], "offline-mock");
      assert.equal(captured["liveFusionExecuted"], false);
      const output = captured["result"] as Record<string, unknown>;
      const entityCounts = output["entityCounts"];
      assert.ok(Array.isArray(entityCounts));
      assert.deepEqual(output["documentCalls"], [0, 0]);
      assert.equal(entityCounts[0], entityCounts[1]);
      assert.equal(output["documentModified"], false);
      assert.equal(output["activeDocumentUnchanged"], true);
    }
  } finally {
    await ipc?.close();
    assert.equal(fs.existsSync(endpoint), false);
    const marker = JSON.parse(fs.readFileSync(markerPath, "utf8")) as {
      runId: string;
      ownerPid: number;
    };
    assert.deepEqual(marker, { runId, ownerPid: process.pid });
    assert.equal(fs.realpathSync(ownedRoot), ownedRoot);
    fs.rmSync(ownedRoot, { recursive: true, force: false });
    assert.equal(fs.existsSync(ownedRoot), false);
  }
});
