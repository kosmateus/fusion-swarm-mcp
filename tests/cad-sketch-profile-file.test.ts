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

interface FakeFusionOptions {
  readonly failClosedSetter?: boolean;
  readonly failCreationAfterFirst?: boolean;
  readonly failDelete?: boolean;
  readonly failStrokes?: boolean;
  readonly catchErrors?: boolean;
}

const runPython = (code: string, options: FakeFusionOptions = {}) => {
  const encoded = Buffer.from(code, "utf8").toString("base64");
  return spawnSync(
    "python3",
    ["-I", "-S", "-B", "-c", fakeFusionHarness(encoded, options)],
    { encoding: "utf8" }
  );
};

const fakeFusionHarness = (
  encoded: string,
  options: FakeFusionOptions = {}
) => `
import base64, json, math, sys, types

FAIL_CLOSED_SETTER = ${options.failClosedSetter === true ? "True" : "False"}
FAIL_CREATION_AFTER_FIRST = ${options.failCreationAfterFirst === true ? "True" : "False"}
FAIL_DELETE = ${options.failDelete === true ? "True" : "False"}
FAIL_STROKES = ${options.failStrokes === true ? "True" : "False"}
created_curves = []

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
        if FAIL_STROKES:
            return False, self.points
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
        self._isClosed = False
        self.isValid = True
        created_curves.append(self)
    @property
    def isClosed(self):
        return self._isClosed
    @isClosed.setter
    def isClosed(self, value):
        if value and FAIL_CLOSED_SETTER:
            raise RuntimeError("closed setter failed")
        self._isClosed = value
    def deleteMe(self):
        if FAIL_DELETE:
            return False
        self.isValid = False
        created_curves.remove(self)
        return True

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
        if FAIL_CREATION_AFTER_FIRST and created_curves:
            raise RuntimeError("second creation failed")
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
source = compile(base64.b64decode(${JSON.stringify(encoded)}), "<sketch-profile-file>", "exec")
${
  options.catchErrors === true
    ? `try:
    exec(source, {"__swarm_document__": doc})
except Exception as error:
    print(json.dumps({"error": str(error), "created": len(created_curves)}))`
    : `exec(source, {"__swarm_document__": doc})`
}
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

    const bomPath = join(directory, "points-bom.json");
    const bomBytes = Buffer.concat([
      Buffer.from([0xef, 0xbb, 0xbf]),
      Buffer.from(
        JSON.stringify({
          data: {
            points: [
              { x: 0, y: 0 },
              { x: 2, y: 3 },
            ],
          },
        }),
        "utf8"
      ),
    ]);
    writeFileSync(bomPath, bomBytes);
    const bomInput: ProfileData = {
      ...base,
      source: "points-bom.json",
      baseDir: directory,
      recordsPath: "data.points",
    };
    delete bomInput["records"];
    const bomPayload = profilePayload(prepare(bomInput).request.code);
    const bomProvenance = bomPayload["provenance"] as Record<string, unknown>;
    assert.equal(
      bomProvenance["sha256"],
      createHash("sha256").update(bomBytes).digest("hex")
    );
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

  let maximumBytes = 0;
  const changedDuringRead = createSketchProfileFileMethod({
    fileSize: () => 1,
    readFile: (_filename, maximum) => {
      maximumBytes = maximum;
      return new Uint8Array(maximum + 1);
    },
  });
  const changedRuntime = createCadRuntime({
    sourceRoot,
    methods: [changedDuringRead],
  });
  assert.throws(
    () =>
      changedRuntime.prepare({
        operation: "sketch.profile-file",
        document,
        data: input,
      }),
    /Source exceeds 16 MiB budget/
  );
  assert.equal(maximumBytes, 16 * 1024 * 1024);
});

test("concrete inputs emit only the selected geometry constructors", () => {
  const lineCode = prepare(base).request.code;
  assert.match(lineCode, /def _sketch_profile_create_lines/);
  assert.match(lineCode, /def _sketch_profile_inspection_line/);
  for (const unnecessary of [
    "def _sketch_profile_create_splines_open",
    "def _sketch_profile_create_splines_closed",
    "def _sketch_profile_inspection(",
    "def _sketch_profile_inspection_spline_single",
    "SketchFittedSplines",
    "isClosed = True",
    "getCurvature",
    "getFirstDerivative",
    "for sample in range(65)",
    "groups: list[list[int]]",
    "_sketch_profile_intersections(input_lines",
  ])
    assert.ok(!lineCode.includes(unnecessary), unnecessary);

  const openSplineCode = prepare({
    ...base,
    interpolation: "spline",
  }).request.code;
  assert.match(openSplineCode, /def _sketch_profile_create_splines_open/);
  assert.match(openSplineCode, /def _sketch_profile_inspection_spline_single/);
  assert.match(openSplineCode, /def _sketch_profile_single_intersections/);
  for (const unnecessary of [
    "def _sketch_profile_create_lines",
    "def _sketch_profile_create_splines_closed",
    "def _sketch_profile_inspection(",
    "def _sketch_profile_inspection_line",
    "SketchLines",
    "isClosed = True",
    "groups: list[list[int]]",
    "_sketch_profile_intersections(input_lines",
    "def _sketch_profile_intersections(",
    "other_curve",
    "shared =",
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
  assert.match(
    closedSplineCode,
    /def _sketch_profile_inspection_spline_single/
  );
  assert.match(closedSplineCode, /def _sketch_profile_single_intersections/);
  for (const unnecessary of [
    "def _sketch_profile_create_lines",
    "def _sketch_profile_create_splines_open",
    "def _sketch_profile_inspection(",
    "def _sketch_profile_inspection_line",
    "SketchLines",
    "groups: list[list[int]]",
    "_sketch_profile_intersections(input_lines",
    "def _sketch_profile_intersections(",
    "other_curve",
    "shared =",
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

test("retrace of adjacent line segments is rejected before geometry creation", () => {
  const prepared = prepare({
    ...base,
    records: [
      { x: 0, y: 0 },
      { x: 10, y: 0 },
      { x: 0, y: 0 },
    ],
  });
  const execution = runPython(prepared.request.code, { catchErrors: true });
  assert.equal(execution.status, 0, execution.stderr);
  assert.deepEqual(JSON.parse(execution.stdout), {
    error: "Input polyline contains self-intersections or near contacts",
    created: 0,
  });
});

test("failed creation and inspection remove every partial curve", () => {
  const partialLines = prepare({
    ...base,
    records: [
      { x: 0, y: 0 },
      { x: 10, y: 0 },
      { x: 10, y: 5 },
    ],
  });
  const creationFailure = runPython(partialLines.request.code, {
    failCreationAfterFirst: true,
    catchErrors: true,
  });
  assert.equal(creationFailure.status, 0, creationFailure.stderr);
  assert.deepEqual(JSON.parse(creationFailure.stdout), {
    error: "second creation failed",
    created: 0,
  });

  const inspectionFailure = runPython(prepare(base).request.code, {
    failStrokes: true,
    catchErrors: true,
  });
  assert.equal(inspectionFailure.status, 0, inspectionFailure.stderr);
  assert.deepEqual(JSON.parse(inspectionFailure.stdout), {
    error: "Curve stroke evaluation failed",
    created: 0,
  });

  const cleanupFailure = runPython(prepare(base).request.code, {
    failDelete: true,
    failStrokes: true,
    catchErrors: true,
  });
  assert.equal(cleanupFailure.status, 0, cleanupFailure.stderr);
  assert.deepEqual(JSON.parse(cleanupFailure.stdout), {
    error: "Could not remove all partially created sketch curves",
    created: 1,
  });

  const closed = prepare({
    ...base,
    closed: true,
    interpolation: "spline",
    records: [
      { x: 0, y: 0 },
      { x: 10, y: 0 },
      { x: 10, y: 10 },
      { x: 0, y: 0 },
    ],
  });
  const setterFailure = runPython(closed.request.code, {
    failClosedSetter: true,
    catchErrors: true,
  });
  assert.equal(setterFailure.status, 0, setterFailure.stderr);
  assert.deepEqual(JSON.parse(setterFailure.stdout), {
    error: "closed setter failed",
    created: 0,
  });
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
