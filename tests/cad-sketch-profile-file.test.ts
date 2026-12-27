import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import test from "node:test";
import { createCadRuntime, loadCadMethodModules } from "../src/cad";
import type { DocumentPin, JsonValue } from "../src/contracts";
import { createSketchProfileFileMethod } from "../src/cad/methods/sketch-profile-file";
import { createPythonAdmission } from "../src/python";
import { preparePinnedPython } from "../src/runtime/python";

type ProfileData = Record<string, JsonValue>;

const sourceRoot = process.cwd();
const methodDirectory = resolve(__dirname, "../src/cad/methods");
const methods = loadCadMethodModules(methodDirectory);
const matches = methods.filter(
  (candidate) => candidate.operation === "sketch.profile-file"
);
assert.equal(matches.length, 1);
const method = matches[0]!;
const runtime = createCadRuntime({ sourceRoot, methods: [method] });
const document: DocumentPin = {
  name: "Profile fixture",
  creationId: "sketch-profile-file-creation",
};
const admission = createPythonAdmission({
  typingRoot: resolve(sourceRoot, "runtime/python/typing"),
});

const prepare = (data: ProfileData, pin: DocumentPin = document) =>
  runtime.prepare({
    operation: "sketch.profile-file",
    data,
    document: pin,
    requestId: "sketch-profile-file-test",
  });

const base: ProfileData = {
  schemaVersion: 1,
  sketch: "Profile",
  frame: "sketch",
  plane: "sketchXY",
  columns: { x: "x", y: "y" },
  units: { length: "mm" },
  closed: false,
  records: [
    { x: 0, y: 0 },
    { x: 10, y: 5 },
  ],
};

const nativeCode = (code: string, pin: DocumentPin = document) =>
  preparePinnedPython(code, pin, "none", false, "__swarm_document__");

const profilePayload = (code: string): Record<string, unknown> => {
  const encoded = code.match(/json\.loads\(("(?:\\.|[^"\\])*")\)/)?.[1];
  assert.ok(encoded, "caller should embed its prepared profile payload");
  return JSON.parse(JSON.parse(encoded)) as Record<string, unknown>;
};

const runPython = (code: string) => {
  const encoded = Buffer.from(code, "utf8").toString("base64");
  return spawnSync(
    "python3",
    ["-I", "-S", "-B", "-c", fakeFusionHarness(encoded)],
    { encoding: "utf8" }
  );
};

const fakeFusionHarness = (encoded: string) => `
import base64, json, math, sys, types

class Vector:
    def __init__(self, x, y, z=0.0):
        self.x, self.y, self.z = x, y, z

class Point3D(Vector):
    @staticmethod
    def create(x, y, z):
        return Point3D(x, y, z)

class Evaluator:
    def __init__(self, points):
        self.points = points
    def getParameterExtents(self):
        return True, 0.0, 1.0
    def getStrokes(self, start, end, tolerance):
        return True, self.points
    def getCurvature(self, parameter):
        return True, Vector(1.0, 0.0), 0.0
    def getFirstDerivative(self, parameter):
        return True, Vector(1.0, 0.0)

class Curve3D:
    def __init__(self, points):
        self.evaluator = Evaluator(points)

class SketchCurve:
    next_token = 0
    def __init__(self, points, object_type):
        SketchCurve.next_token += 1
        self.entityToken = "curve-" + str(SketchCurve.next_token)
        self.objectType = object_type
        self.geometry = Curve3D(points)
        self.isClosed = False

class ObjectCollection:
    @staticmethod
    def create():
        return ObjectCollection()
    def __init__(self):
        self.items = []
    def add(self, value):
        self.items.append(value)

class SketchLines:
    def __init__(self):
        self.created = []
    def addByTwoPoints(self, start, end):
        curve = SketchCurve([start, end], "adsk::fusion::SketchLine")
        self.created.append(curve)
        return curve

class SketchFittedSplines:
    def __init__(self):
        self.created = []
    def add(self, points):
        curve = SketchCurve(points.items, "adsk::fusion::SketchFittedSpline")
        self.created.append(curve)
        return curve

class SketchCurves:
    def __init__(self):
        self.sketchLines = SketchLines()
        self.sketchFittedSplines = SketchFittedSplines()

class Profiles:
    count = 0

class Sketch:
    def __init__(self, component):
        self.name = "Profile"
        self.entityToken = "sketch-profile-token"
        self.isValid = True
        self.parentComponent = component
        self.sketchCurves = SketchCurves()
        self.profiles = Profiles()

class Sketches:
    def __init__(self, component):
        self.items = [Sketch(component)]
    def __len__(self):
        return len(self.items)
    def item(self, index):
        return self.items[index]

class Component:
    def __init__(self):
        self.sketches = Sketches(self)

class Design:
    def __init__(self):
        self.rootComponent = Component()
    @staticmethod
    def cast(value):
        return value if isinstance(value, Design) else None

class References:
    count = 0

class Products:
    def __init__(self, design):
        self.design = design
    def itemByProductType(self, product_type):
        return self.design

class Document:
    name = ${JSON.stringify(document.name)}
    creationId = ${JSON.stringify(document.creationId)}
    allDocumentReferences = References()
    def __init__(self, design):
        self.products = Products(design)

class Documents:
    def __init__(self, document):
        self.items = [document]
    @property
    def count(self):
        return len(self.items)
    def item(self, index):
        return self.items[index]

class Application:
    def __init__(self, documents):
        self.documents = documents
    @staticmethod
    def get():
        return application

adsk = types.ModuleType("adsk")
adsk.__path__ = []
adsk.core = types.ModuleType("adsk.core")
adsk.core.Application = Application
adsk.core.Point3D = Point3D
adsk.core.ObjectCollection = ObjectCollection
adsk.core.Curve3D = Curve3D
adsk.fusion = types.ModuleType("adsk.fusion")
adsk.fusion.Design = Design
adsk.fusion.Sketch = Sketch
adsk.fusion.SketchCurve = SketchCurve
sys.modules.update({"adsk": adsk, "adsk.core": adsk.core, "adsk.fusion": adsk.fusion})
design = Design()
doc = Document(design)
application = Application(Documents(doc))
exec(compile(base64.b64decode(${JSON.stringify(encoded)}), "<sketch-profile-file>", "exec"), {"__swarm_document__": doc})
`;

test("sketch.profile-file preserves contract preflight order and accepted aliases", () => {
  assert.throws(
    () => prepare({ ...base, schemaVersion: 2, maxSamples: 1 }),
    /schemaVersion:1 and frame:sketch/
  );
  assert.throws(
    () => prepare({ ...base, maxSamples: 1, tolerance: "not a length" }),
    /Invalid curve tolerance\/work budget/
  );
  assert.throws(
    () => prepare({ ...base, source: "points.csv", plane: "XY" }),
    /Supply source or records exclusively/
  );
  assert.throws(
    () =>
      prepare({
        ...base,
        plane: "XY",
        closed: "no",
        columns: null,
      }),
    /Declare plane:sketchXY/
  );
  assert.throws(
    () =>
      prepare({
        ...base,
        closed: true,
        records: [
          { x: 0, y: 0 },
          { x: 10, y: 0 },
          { x: 10, y: 10 },
          { x: 0, y: 10 },
        ],
      }),
    /missing endpoints/
  );
  assert.throws(
    () =>
      prepare({
        ...base,
        columns: { x: "x", y: "y", z: "z" },
        records: [
          { x: 0, y: 0, z: 1 },
          { x: 1, y: 2, z: 0 },
        ],
      }),
    /not on declared sketchXY plane/
  );
  assert.throws(
    () =>
      prepare({
        ...base,
        records: [
          { x: 0, y: 0 },
          { x: 0, y: 0 },
        ],
      }),
    /Consecutive duplicate samples/
  );

  const acceptedUnknown = prepare({ ...base, ignoredLegacyField: "ignored" });
  assert.ok(!acceptedUnknown.request.code.includes("ignoredLegacyField"));
  const optionalUnusedAngle = prepare({
    ...base,
    units: { length: "mm", angle: "unused legacy value" },
  });
  assert.ok(optionalUnusedAngle.request.code.includes('"units"'));
});

test("source files stay host-side and keep exact row and hash provenance", () => {
  const directory = mkdtempSync(join(tmpdir(), "sketch-profile-file-"));
  try {
    const csvPath = join(directory, "points.csv");
    const csvSource =
      "x;y;loop;status\n0;0;outline;ESTIMATED\n10;5;outline;CONFIRMED\n";
    writeFileSync(csvPath, csvSource);
    const csvInput: ProfileData = {
      ...base,
      source: "points.csv",
      baseDir: directory,
      delimiter: ";",
      columns: { x: "x", y: "y", loop: "loop", status: "status" },
    };
    delete csvInput["records"];
    const csvPrepared = prepare(csvInput);
    const csvPayload = profilePayload(csvPrepared.request.code);
    const csvProvenance = csvPayload["provenance"] as Record<string, unknown>;
    assert.equal(csvProvenance["path"], csvPath);
    assert.match(
      String(csvProvenance["sha256"]),
      new RegExp(createHash("sha256").update(csvSource).digest("hex"))
    );
    const csvSamples = csvPayload["sampleMap"] as Array<
      Record<string, unknown>
    >;
    assert.deepEqual(
      csvSamples.map((sample) => sample["line"]),
      [2, 3]
    );
    assert.deepEqual(
      csvSamples.map((sample) => sample["status"]),
      ["ESTIMATED", "CONFIRMED"]
    );
    assert.ok(!csvPrepared.request.code.includes(csvSource));

    const jsonPath = join(directory, "points.json");
    writeFileSync(
      jsonPath,
      JSON.stringify({
        data: {
          points: [
            { x: 0, y: 0 },
            { x: 2, y: 3 },
          ],
        },
      })
    );
    const jsonInput: ProfileData = {
      ...base,
      source: "points.json",
      baseDir: directory,
      recordsPath: "data.points",
    };
    delete jsonInput["records"];
    const jsonPrepared = prepare(jsonInput);
    const jsonPayload = profilePayload(jsonPrepared.request.code);
    const jsonProvenance = jsonPayload["provenance"] as Record<string, unknown>;
    assert.equal(jsonProvenance["path"], jsonPath);
    const jsonSamples = jsonPayload["sampleMap"] as Array<
      Record<string, unknown>
    >;
    assert.deepEqual(
      jsonSamples.map((sample) => sample["index"]),
      [0, 1]
    );
    assert.ok(!jsonPrepared.request.code.includes('"points":[{"x":0'));
  } finally {
    rmSync(directory, { recursive: true });
  }
});

test("CSV source size is checked before host file reads", () => {
  let readAttempted = false;
  const bounded = createSketchProfileFileMethod({
    fileSize: () => 16 * 1024 * 1024 + 1,
    readFile: () => {
      readAttempted = true;
      return new Uint8Array();
    },
  });
  const boundedRuntime = createCadRuntime({ sourceRoot, methods: [bounded] });
  const input: ProfileData = {
    ...base,
    source: "large.csv",
    baseDir: "/tmp",
  };
  delete input["records"];
  assert.throws(
    () =>
      boundedRuntime.prepare({
        operation: "sketch.profile-file",
        document,
        data: input,
      }),
    /Source exceeds 16 MiB budget/
  );
  assert.equal(readAttempted, false);
});

test("concrete inputs emit only the selected geometry constructors", () => {
  const lineCode = prepare(base).request.code;
  assert.match(lineCode, /def _sketch_profile_create_lines/);
  for (const unnecessary of [
    "def _sketch_profile_create_splines_open",
    "def _sketch_profile_create_splines_closed",
    "SketchFittedSplines",
    "isClosed = True",
  ])
    assert.ok(!lineCode.includes(unnecessary), unnecessary);

  const openSplineCode = prepare({
    ...base,
    interpolation: "spline",
  }).request.code;
  assert.match(openSplineCode, /def _sketch_profile_create_splines_open/);
  for (const unnecessary of [
    "def _sketch_profile_create_lines",
    "def _sketch_profile_create_splines_closed",
    "SketchLines",
    "isClosed = True",
  ])
    assert.ok(!openSplineCode.includes(unnecessary), unnecessary);

  const closedSplineCode = prepare({
    ...base,
    closed: true,
    interpolation: "spline",
    records: [
      { x: 0, y: 0 },
      { x: 10, y: 0 },
      { x: 10, y: 10 },
      { x: 0, y: 0 },
    ],
  }).request.code;
  assert.match(closedSplineCode, /def _sketch_profile_create_splines_closed/);
  for (const unnecessary of [
    "def _sketch_profile_create_lines",
    "def _sketch_profile_create_splines_open",
    "SketchLines",
  ])
    assert.ok(!closedSplineCode.includes(unnecessary), unnecessary);
  assert.match(closedSplineCode, /entity\.isClosed = True/);

  const byToken = prepare({
    ...base,
    sketch: {
      token: "sketch-profile-token",
      name: "Profile",
      kind: "sketch",
      component: { kind: "component", name: "root" },
    },
  }).request.code;
  assert.match(
    byToken,
    /candidate\.entityToken == "sketch-profile-token" and candidate\.name == "Profile"/
  );
});

test("caller and Native payload preserve hashes and pass pinned SDK admission", async () => {
  const variants = [
    base,
    { ...base, interpolation: "spline" },
    {
      ...base,
      closed: true,
      interpolation: "spline",
      records: [
        { x: 0, y: 0 },
        { x: 10, y: 0 },
        { x: 10, y: 10 },
        { x: 0, y: 0 },
      ],
    },
  ];
  for (const data of variants) {
    const prepared = prepare(data);
    const callerHash = createHash("sha256")
      .update(prepared.request.code)
      .digest("hex");
    assert.equal(prepared.sourceHash, callerHash);
    assert.equal(prepared.artifact.sha256, callerHash);

    const native = nativeCode(prepared.request.code, prepared.request.document);
    assert.ok(native.code.includes(JSON.stringify(prepared.request.code)));
    assert.equal(
      createHash("sha256").update(native.code).digest("hex"),
      native.wireHash
    );
    const certificate = await admission.check(admission.prepare(native.code));
    assert.equal(certificate.report.status, "passed");
    assert.equal(certificate.report.provenance.wireHash, native.wireHash);
  }
});

test("fake Fusion execution returns native references and sample fit evidence", () => {
  const prepared = prepare(base);
  const execution = runPython(prepared.request.code);
  assert.equal(execution.status, 0, execution.stderr);
  const result = JSON.parse(execution.stdout) as {
    operation: string;
    status: string;
    documentIdentity: { name: string; creationId: string };
    associativity: string;
    entities: Array<{ token: string; kind: string }>;
    sampleMap: Array<{ strokeDistance: number; status: string }>;
    fitError: { status: string; upperBound: number; tolerance: number };
    inspection: { strokeCount: number; selfIntersections: unknown[] };
  };
  assert.equal(result.operation, "sketch.profile-file");
  assert.equal(result.status, "pass");
  assert.deepEqual(result.documentIdentity, {
    name: document.name,
    creationId: document.creationId,
  });
  assert.equal(result.associativity, "importedReference");
  assert.equal(result.entities.length, 1);
  assert.equal(result.entities[0]!.kind, "SketchLine");
  assert.equal(result.sampleMap.length, 2);
  assert.equal(result.sampleMap[0]!.strokeDistance, 0);
  assert.equal(result.fitError.status, "pass");
  assert.ok(result.fitError.upperBound <= result.fitError.tolerance);
  assert.equal(result.inspection.strokeCount, 2);
  assert.deepEqual(result.inspection.selfIntersections, []);
});

test("fake Fusion executes open and closed native fitted splines", () => {
  const variants = [
    {
      data: { ...base, interpolation: "spline" },
      closed: false,
    },
    {
      data: {
        ...base,
        closed: true,
        interpolation: "spline",
        records: [
          { x: 0, y: 0 },
          { x: 10, y: 0 },
          { x: 10, y: 10 },
          { x: 0, y: 0 },
        ],
      },
      closed: true,
    },
  ];
  for (const variant of variants) {
    const prepared = prepare(variant.data);
    const execution = runPython(prepared.request.code);
    assert.equal(execution.status, 0, execution.stderr);
    const result = JSON.parse(execution.stdout) as {
      status: string;
      entities: Array<{ kind: string }>;
      inspection: {
        curves: Array<{ closed: boolean }>;
      };
    };
    assert.equal(result.status, "pass");
    assert.equal(result.entities[0]!.kind, "SketchFittedSpline");
    assert.equal(result.inspection.curves[0]!.closed, variant.closed);
  }
});
