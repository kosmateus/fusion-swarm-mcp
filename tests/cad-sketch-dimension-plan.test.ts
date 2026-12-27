import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import path from "node:path";
import test from "node:test";
import { createCadRuntime } from "../src/cad";
import { cadMethod } from "../src/cad/methods/sketch-dimension-plan";
import type { DocumentPin, JsonValue } from "../src/contracts";

const sourceRoot = path.resolve(__dirname, "../..");
const document: DocumentPin = {
  name: "Dimension plan",
  creationId: "dimension-plan-offline",
};
const runtime = createCadRuntime({ sourceRoot, methods: [cadMethod] });

const prepare = (data: JsonValue) =>
  runtime.prepare({
    operation: "sketch.dimension-plan",
    data,
    document,
    requestId: "sketch-dimension-plan-contract",
  });

const runPayload = (
  code: string,
  fixture: "circle" | "line" | "point" | "rectangle" = "circle",
  options: {
    readonly existingRadius?: boolean;
    readonly creationId?: string;
  } = {}
) => {
  const harness = String.raw`
import contextlib, io, json, re, sys, types

adsk = types.ModuleType("adsk")
adsk.__path__ = []
adsk.core = types.ModuleType("adsk.core")
adsk.fusion = types.ModuleType("adsk.fusion")
adsk.core.Base = object
adsk.core.Document = object
sys.modules.update({"adsk": adsk, "adsk.core": adsk.core, "adsk.fusion": adsk.fusion})

class Items:
    def __init__(self, values):
        self.values = values
        self.count = len(values)
    def item(self, index):
        return self.values[index]

def point(x, y, z, object_type="Point3D"):
    return types.SimpleNamespace(
        x=x, y=y, z=z, objectType="adsk::core." + object_type)

root = types.SimpleNamespace(
    objectType="adsk::fusion::Component",
    name="Root",
    entityToken="root-token",
    attributes=types.SimpleNamespace(itemByName=lambda *_: None))

if ${JSON.stringify(fixture)} == "circle":
    center = point(0, 0, 0)
    geometry = types.SimpleNamespace(
        objectType="adsk::core.Circle3D",
        center=center,
        normal=point(0, 0, 1, "Vector3D"),
        radius=2.0)
    center_sketch = types.SimpleNamespace(
        objectType="adsk::fusion::SketchPoint",
        name="Center",
        entityToken="center-token",
        geometry=center)
    curve = types.SimpleNamespace(
        objectType="adsk::fusion::SketchCircle",
        name="Circle A",
        entityToken="circle-token",
        isConstruction=False,
        radius=2.0,
        geometry=geometry,
        isFullyConstrained=False,
        isFixed=False,
        isReference=False)
    curves = [curve]
    points = [center_sketch]
elif ${JSON.stringify(fixture)} == "line":
    start = point(0, 0, 0, "Point3D")
    end = point(4, 0, 0, "Point3D")
    start_sketch = types.SimpleNamespace(
        objectType="adsk::fusion::SketchPoint",
        name="Start",
        entityToken="start-token",
        geometry=start)
    end_sketch = types.SimpleNamespace(
        objectType="adsk::fusion::SketchPoint",
        name="End",
        entityToken="end-token",
        geometry=end)
    geometry = types.SimpleNamespace(
        objectType="adsk::core.Line3D",
        startPoint=start,
        endPoint=end)
    curve = types.SimpleNamespace(
        objectType="adsk::fusion::SketchLine",
        name="Line A",
        entityToken="line-token",
        isConstruction=False,
        geometry=geometry,
        startSketchPoint=start_sketch,
        endSketchPoint=end_sketch,
        isFullyConstrained=False,
        isFixed=False,
        isReference=False)
    curves = [curve]
    points = [start_sketch, end_sketch]
elif ${JSON.stringify(fixture)} == "point":
    curves = []
    points = [
        types.SimpleNamespace(
            objectType="adsk::fusion::SketchPoint",
            name="Point A",
            entityToken="point-a-token",
            geometry=point(0, 0, 0)),
        types.SimpleNamespace(
            objectType="adsk::fusion::SketchPoint",
            name="Point B",
            entityToken="point-b-token",
            geometry=point(3, 0, 0)),
    ]
else:
    corners = [
        point(0, 0, 0), point(3, 0, 0),
        point(3, 2, 0), point(0, 2, 0)]
    sketch_points = [
        types.SimpleNamespace(
            objectType="adsk::fusion::SketchPoint",
            name="P" + str(index),
            entityToken="point-" + str(index),
            geometry=corner)
        for index, corner in enumerate(corners)
    ]
    curves = []
    for index in range(4):
        start = corners[index]
        end = corners[(index + 1) % 4]
        geometry = types.SimpleNamespace(
            objectType="adsk::core.Line3D",
            startPoint=start,
            endPoint=end)
        curves.append(types.SimpleNamespace(
            objectType="adsk::fusion::SketchLine",
            name="Edge " + str(index),
            entityToken="edge-" + str(index),
            isConstruction=False,
            geometry=geometry,
            startSketchPoint=sketch_points[index],
            endSketchPoint=sketch_points[(index + 1) % 4],
            isFullyConstrained=False,
            isFixed=False,
            isReference=False))
    points = sketch_points

sketch = types.SimpleNamespace(
    objectType="adsk::fusion::Sketch",
    name="Sketch A",
    entityToken="sketch-token",
    parentComponent=root,
    assemblyContext=None,
    sketchCurves=Items(curves),
    sketchPoints=Items(points),
    geometricConstraints=Items([]),
    sketchDimensions=Items([]),
    healthState=0,
    errorOrWarningMessage="")
root.sketches = Items([sketch])
for curve in curves:
    curve.parentSketch = sketch
for point in points:
    point.parentSketch = sketch

dimensions = []
if ${options.existingRadius ? "True" : "False"}:
    dimensions.append(types.SimpleNamespace(
        objectType="adsk::fusion::SketchRadialDimension",
        name="Radius",
        entityToken="radius-dimension-token",
        entity=curves[0],
        orientation=0,
        isDriving=True,
        parameter=types.SimpleNamespace(expression="2 cm")))
sketch.sketchDimensions = Items(dimensions)

units = types.SimpleNamespace(
    isValidExpression=lambda text, unit: (
        unit == "cm" and bool(re.search(r"[A-Za-z_]", text)) and text != "bad"),
    evaluateExpression=lambda text, _unit: float(text.split()[0]))
design = types.SimpleNamespace(
    rootComponent=root,
    parentDocument=None,
    allComponents=Items([root]),
    unitsManager=units)
document = types.SimpleNamespace(
    name=${JSON.stringify(document.name)},
    creationId=${JSON.stringify(options.creationId ?? document.creationId)},
    isValid=True,
    allDocumentReferences=types.SimpleNamespace(count=0),
    products=types.SimpleNamespace(
        itemByProductType=lambda kind: design if kind == "DesignProductType" else None))
design.parentDocument = document
peer = types.SimpleNamespace(name="Peer")
app = types.SimpleNamespace(
    documents=Items([peer, document]),
    activeDocument=peer)
adsk.core.Application = types.SimpleNamespace(get=lambda: app)
adsk.fusion.Design = types.SimpleNamespace(cast=lambda value: value)
adsk.fusion.DimensionOrientations = types.SimpleNamespace(
    AlignedDimensionOrientation=0,
    HorizontalDimensionOrientation=1,
    VerticalDimensionOrientation=2)

captured = io.StringIO()
try:
    with contextlib.redirect_stdout(captured):
        exec(compile(${JSON.stringify(code)}, "<sketch-dimension-plan>", "exec"), {})
    outcome = {"result": json.loads(captured.getvalue())}
except Exception as error:
    outcome = {"errorType": type(error).__name__, "error": str(error)}
outcome["activeIsPeer"] = app.activeDocument is peer
print(json.dumps(outcome))
`;
  const execution = spawnSync(
    process.env["PYTHON"] ?? "python3",
    ["-I", "-S", "-B", "-c", harness],
    { encoding: "utf8", timeout: 15_000, maxBuffer: 1024 * 1024 }
  );
  assert.equal(execution.status, 0, execution.stderr);
  return JSON.parse(execution.stdout) as {
    readonly result?: Record<string, unknown>;
    readonly error?: string;
    readonly errorType?: string;
    readonly activeIsPeer: boolean;
  };
};

test("the public read-only plan proposes circle radii without activating or saving", () => {
  const outcome = runPayload(prepare({ sketch: "Sketch A" }).request.code);
  assert.equal(outcome.error, undefined);
  assert.equal(outcome.activeIsPeer, true);
  const result = outcome.result;
  assert.ok(result);
  assert.equal(result["success"], true);
  assert.equal(result["operation"], "sketch.dimension-plan");
  assert.equal(result["mutation"], false);
  assert.deepEqual(result["documentIdentity"], {
    creationId: document.creationId,
    name: document.name,
  });
  assert.deepEqual(result["recognized"], [
    {
      type: "circle",
      entities: [
        {
          token: "circle-token",
          kind: "SketchCircle",
          name: "Circle A",
          component: { kind: "component", name: "root" },
        },
      ],
    },
  ]);
  const plan = result["plan"] as {
    readonly schemaVersion: number;
    readonly proposals: readonly {
      readonly operation: string;
      readonly data: { readonly type: string; readonly expression: string };
    }[];
  };
  assert.equal(plan.schemaVersion, 1);
  assert.equal(plan.proposals.length, 1);
  assert.equal(plan.proposals[0]?.operation, "sketch.dimension");
  assert.equal(plan.proposals[0]?.data.type, "radius");
  assert.equal(plan.proposals[0]?.data.expression, "2 cm");

  const selected = runPayload(
    prepare({
      sketch: "Sketch A",
      entities: [{ kind: "SketchCircle", name: "Circle A" }],
    }).request.code
  );
  assert.equal(selected.error, undefined);
  assert.deepEqual(selected.result?.["recognized"], result["recognized"]);
});

test("existing radial dimensions are identified and are not proposed again", () => {
  const outcome = runPayload(
    prepare({ sketch: "Sketch A" }).request.code,
    "circle",
    { existingRadius: true }
  );
  assert.equal(outcome.error, undefined);
  const result = outcome.result;
  assert.ok(result);
  const plan = result["plan"] as {
    readonly proposals: readonly unknown[];
  };
  assert.equal(plan.proposals.length, 0);
  assert.equal((result["existing"] as readonly unknown[]).length, 1);
  assert.equal((result["skipped"] as readonly unknown[]).length, 1);
});

test("closed four-line rectangles and only explicit relations are recognized", () => {
  const rectangle = runPayload(
    prepare({ sketch: "Sketch A" }).request.code,
    "rectangle"
  );
  assert.equal(rectangle.error, undefined);
  assert.equal(rectangle.activeIsPeer, true);
  const rectangleResult = rectangle.result;
  assert.ok(rectangleResult);
  assert.equal(
    (rectangleResult["recognized"] as readonly { type: string }[])[0]?.type,
    "rectangle"
  );
  assert.equal(
    (
      rectangleResult["plan"] as {
        readonly proposals: readonly unknown[];
      }
    ).proposals.length,
    2
  );

  const relation = runPayload(
    prepare({
      sketch: "Sketch A",
      entities: [{ kind: "SketchLine", name: "Line A" }],
      relations: [
        {
          type: "horizontal",
          entities: [{ kind: "SketchLine", name: "Line A" }],
        },
      ],
    }).request.code,
    "line"
  );
  assert.equal(relation.error, undefined);
  const relationResult = relation.result;
  assert.ok(relationResult);
  const relationPlan = relationResult["plan"] as {
    readonly proposals: readonly {
      readonly operation: string;
      readonly data: { readonly type: string };
    }[];
  };
  assert.equal(relationPlan.proposals.length, 1);
  assert.equal(relationPlan.proposals[0]?.operation, "sketch.constrain");
  assert.equal(relationPlan.proposals[0]?.data.type, "horizontal");

  const points = [
    { kind: "SketchPoint", name: "Point A" },
    { kind: "SketchPoint", name: "Point B" },
  ];
  const pointRelations = runPayload(
    prepare({
      sketch: "Sketch A",
      entities: points,
      relations: [
        { type: "horizontalPoints", entities: points },
        { type: "coincident", entities: points },
      ],
    }).request.code,
    "point"
  );
  assert.equal(pointRelations.error, undefined);
  const pointPlan = pointRelations.result?.["plan"] as {
    readonly proposals: readonly {
      readonly operation: string;
      readonly data: { readonly type: string };
    }[];
  };
  assert.deepEqual(
    pointPlan.proposals.map(({ operation, data }) => [operation, data.type]),
    [
      ["sketch.constrain", "horizontalPoints"],
      ["sketch.constrain", "coincident"],
    ]
  );
});

test("invalid inputs and a mismatched document fail without activating the target", () => {
  const invalid = runPayload(
    prepare({ sketch: "Sketch A", tolerance: "bad" }).request.code
  );
  assert.equal(invalid.errorType, "ValueError");
  assert.match(invalid.error ?? "", /Invalid or incompatible expression/);
  assert.equal(invalid.activeIsPeer, true);

  const mismatch = runPayload(
    prepare({ sketch: "Sketch A" }).request.code,
    "circle",
    { creationId: "different-document" }
  );
  assert.equal(mismatch.errorType, "ValueError");
  assert.match(mismatch.error ?? "", /doc-id mismatch/);
  assert.equal(mismatch.activeIsPeer, true);
});
