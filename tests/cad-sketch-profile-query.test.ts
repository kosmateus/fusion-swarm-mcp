import assert from "node:assert/strict";
import { resolve } from "node:path";
import { spawnSync } from "node:child_process";
import test from "node:test";
import { createCadRuntime } from "../src/cad";
import { cadMethod } from "../src/cad/methods/sketch-profile-query";
import { createPythonAdmission } from "../src/python";
import { preparePinnedPython } from "../src/runtime/python";
import type { DocumentPin, JsonValue } from "../src/contracts";

const sourceRoot = resolve(__dirname, "../..");
const document = {
  name: "Sketch profile query offline fixture",
  creationId: "sketch-profile-query-offline",
} satisfies DocumentPin;
const runtime = createCadRuntime({ sourceRoot, methods: [cadMethod] });

const prepare = (data: JsonValue) =>
  runtime.prepare({
    operation: "sketch.profile-query",
    data,
    document,
    requestId: "sketch-profile-query-offline-request",
  });

test("profile-query emits only the query checks required by concrete input", () => {
  const index = prepare({
    schemaVersion: 1,
    sketch: "Section",
    query: { index: 0 },
  }).request.code;
  assert.ok(index.includes("def _spq_query_match_0("));
  assert.ok(!index.includes("def _spq_compare_number("));
  assert.ok(!index.includes("def _spq_compare_point("));
  assert.ok(!index.includes("def _spq_contains("));
  assert.ok(!index.includes("def _spq_point("));

  const area = prepare({
    schemaVersion: 1,
    sketch: "Section",
    query: { area: 15 },
  }).request.code;
  assert.ok(area.includes("def _spq_compare_number("));
  assert.ok(!area.includes("def _spq_compare_point("));
  assert.ok(!area.includes("def _spq_contains("));
  assert.ok(!area.includes("def _spq_point("));
  assert.ok(area.includes("def _area("));
  assert.ok(!area.includes('"contains" in query'));
  assert.ok(!area.includes('"centroid" in query'));

  const centroid = prepare({
    schemaVersion: 1,
    sketch: "Section",
    query: { centroid: ["2 cm", "2 cm", "0 cm"] },
  }).request.code;
  assert.ok(centroid.includes("def _spq_compare_point("));
  assert.ok(centroid.includes("def _spq_point("));
  assert.ok(!centroid.includes("def _spq_compare_number("));
  assert.ok(!centroid.includes("def _spq_contains("));

  const contains = prepare({
    schemaVersion: 1,
    sketch: "Section",
    query: { contains: ["3 cm", "2 cm", "0 cm"] },
  }).request.code;
  assert.ok(contains.includes("def _spq_contains("));
  assert.ok(contains.includes("def _spq_contains_match("));
  assert.ok(contains.includes("def _spq_point("));
  assert.ok(!contains.includes("def _spq_compare_number("));
  assert.ok(!contains.includes("def _spq_compare_point("));
  assert.ok(!contains.includes('"area" in query'));
  assert.ok(!contains.includes('"centroid" in query'));

  const expected = prepare({
    schemaVersion: 1,
    sketch: "Section",
    expected: { profiles: 1 },
  }).request.code;
  assert.ok(expected.includes("def _spq_compare_number("));
  assert.ok(!expected.includes("def _spq_compare_point("));
  assert.ok(!expected.includes("def _spq_contains("));
  assert.ok(!expected.includes("def _spq_point("));
});

test("profile-query validates its public input before compiling", () => {
  for (const data of [
    { schemaVersion: 2, sketch: "Section" },
    { schemaVersion: 1, sketch: "Section", unexpected: true },
    { schemaVersion: 1, sketch: "Section", query: { radius: 2 } },
    {
      schemaVersion: 1,
      sketch: "Section",
      query: { centroid: ["2 cm", "0 cm"] },
    },
    { schemaVersion: 1, sketch: "Section", query: { area: true } },
    { schemaVersion: 1, sketch: "Section", expected: { profiles: -1 } },
  ])
    assert.throws(() => prepare(data), Error);
});

test("profile-query admits minimal and comprehensive Native payloads", async () => {
  const admission = createPythonAdmission({
    typingRoot: resolve(sourceRoot, "runtime/python/typing"),
  });
  const inputs: JsonValue[] = [
    { schemaVersion: 1, sketch: "Section" },
    {
      schemaVersion: 1,
      sketch: "Section",
      query: {
        index: 0,
        area: 15,
        centroid: ["2 cm", "2 cm", "0 cm"],
        contains: ["3 cm", "2 cm", "0 cm"],
        outerLoops: 1,
        innerLoops: 1,
      },
      expected: {
        profiles: 1,
        loops: 2,
        outerLoops: 1,
        innerLoops: 1,
      },
      tolerance: "0.001 mm",
      areaTolerance: 0.000001,
      maxSamples: 2000,
      budgetMs: 10000,
    },
  ];
  for (const data of inputs) {
    const prepared = prepare(data);
    const native = preparePinnedPython(
      prepared.request.code,
      prepared.request.document,
      prepared.request.resultMode,
      prepared.request.activateDocument,
      prepared.request.documentBinding
    );
    await admission.check(admission.prepare(native.code));
  }
});

test("compiled profile-query preserves native integral and hole-aware selection semantics", () => {
  const prepared = prepare({
    schemaVersion: 1,
    sketch: { token: "profile-sketch-token", kind: "sketch" },
    query: {
      area: 15,
      centroid: ["2 cm", "2 cm", "0 cm"],
      contains: ["3 cm", "3 cm", "0 cm"],
      outerLoops: 1,
      innerLoops: 1,
    },
    expected: { profiles: 1, loops: 2 },
  });
  const result = spawnSync("python3", ["-c", pythonHarness], {
    encoding: "utf8",
    input: JSON.stringify({ code: prepared.request.code }),
  });
  assert.equal(result.status, 0, result.stderr);
  const evidence = JSON.parse(result.stdout) as {
    geometryStatus: string;
    profile: { index: number } | null;
    sketch: Record<string, unknown>;
    counts: { profiles: number; loops: number };
    selection: { status: string };
  };
  assert.equal(evidence.geometryStatus, "pass");
  assert.equal(evidence.selection.status, "pass");
  assert.deepEqual(evidence.profile, {
    kind: "profile",
    sketch: { token: "profile-sketch-token", kind: "sketch" },
    index: 0,
  });
  assert.deepEqual(evidence.sketch, {
    token: "profile-sketch-token",
    kind: "sketch",
    name: "Section",
    component: { kind: "component", name: "root" },
  });
  assert.deepEqual(evidence.counts, {
    profiles: 1,
    loops: 2,
    outerLoops: 1,
    innerLoops: 1,
  });
});

const pythonHarness = `
import contextlib, io, json, math, re, sys, types

request = json.load(sys.stdin)

class Point:
    def __init__(self, x, y, z=0.0):
        self.x, self.y, self.z = x, y, z

    @staticmethod
    def create(x, y, z):
        return Point(x, y, z)

class Units:
    def isValidExpression(self, expression, units):
        return bool(re.fullmatch(r"\\s*-?(?:\\d+(?:\\.\\d*)?|\\.\\d+)\\s+(?:mm|cm)\\s*", expression)) and units in ("cm", "rad", "kg", "s", "cm^2", "cm^3")

    def evaluateExpression(self, expression, units):
        value, unit = expression.split()
        return float(value) / 10 if unit == "mm" else float(value)

class Collection(list):
    @property
    def count(self):
        return len(self)

    def item(self, index):
        return self[index]

class Component:
    objectType = "adsk::fusion::Component"
    name = "Root"

    def __init__(self):
        self.sketches = Collection()

class Evaluator:
    def __init__(self, start, end):
        self.start, self.end = start, end

    def getParameterExtents(self):
        return True, 0.0, 1.0

    def getStrokes(self, start, end, tolerance):
        return True, [Point(*self.start), Point(*self.end)]

    def getCurvature(self, parameter):
        return True, Point(0, 0), 0.0

    def getFirstDerivative(self, parameter):
        return True, Point(*(right - left for left, right in zip(self.start, self.end)))

class Curve:
    def __init__(self, sketch, start, end):
        self.parentSketch = sketch
        self.geometry = types.SimpleNamespace(evaluator=Evaluator(start, end))
        self.isConstruction = False

def square(sketch, x, y, size):
    points = [[x, y, 0], [x + size, y, 0], [x + size, y + size, 0], [x, y + size, 0], [x, y, 0]]
    return [Curve(sketch, start, end) for start, end in zip(points, points[1:])]

class Sketch:
    objectType = "adsk::fusion::Sketch"
    name = "Section"
    entityToken = "profile-sketch-token"
    assemblyContext = None
    healthState = 0

    def __init__(self, component):
        self.parentComponent = component
        self.sketchCurves = Collection()
        self.profiles = Collection()

class Document:
    name = "Sketch profile query offline fixture"
    creationId = "sketch-profile-query-offline"
    isValid = True

    def __init__(self, design):
        self.products = types.SimpleNamespace(itemByProductType=lambda kind: design)

class Design:
    def __init__(self):
        self.rootComponent = Component()
        self.unitsManager = Units()
        self.parentDocument = None
        self.entities = {}

    def findEntityByToken(self, token):
        return [self.entities[token]] if token in self.entities else []

    @staticmethod
    def cast(product):
        return product

design = Design()
sketch = Sketch(design.rootComponent)
outer = square(sketch, 0, 0, 4)
hole = square(sketch, 1, 1, 1)
sketch.sketchCurves.extend(outer + hole)
loop_outer = types.SimpleNamespace(isOuter=True, profileCurves=Collection(outer))
loop_hole = types.SimpleNamespace(isOuter=False, profileCurves=Collection(hole))
profile = types.SimpleNamespace(
    areaProperties=lambda accuracy: types.SimpleNamespace(area=15.0, centroid=Point(2, 2, 0)),
    profileLoops=Collection([loop_outer, loop_hole]),
)
sketch.profiles.append(profile)
design.entities[sketch.entityToken] = sketch
design.parentDocument = Document(design)
document = design.parentDocument

core = types.ModuleType("adsk.core")
core.Base = object
core.Document = Document
core.Point3D = Point
fusion = types.ModuleType("adsk.fusion")
fusion.Design = Design
fusion.FeatureHealthStates = types.SimpleNamespace(HealthyFeatureHealthState=0)
fusion.CalculationAccuracy = types.SimpleNamespace(HighCalculationAccuracy=2)
adsk = types.ModuleType("adsk")
adsk.core, adsk.fusion = core, fusion
sys.modules.update({"adsk": adsk, "adsk.core": core, "adsk.fusion": fusion})

output = io.StringIO()
with contextlib.redirect_stdout(output):
    exec(
        compile(request["code"], "<sketch-profile-query>", "exec"),
        {"__name__": "__main__", "__swarm_document__": document},
    )
print(output.getvalue(), end="")
`;
