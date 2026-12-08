import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { resolve } from "node:path";
import test from "node:test";
import { createCadRuntime, loadPackagedCadMethodModules } from "../src/cad";
import {
  decodeOperationRequest,
  type DocumentPin,
  type JsonValue,
} from "../src/contracts";
import { createPythonAdmission } from "../src/python";
import { preparePinnedPython } from "../src/runtime/python";

const sourceRoot = resolve(__dirname, "../..");
const document: DocumentPin = {
  name: "Ray intersections fixture",
  creationId: "ray-intersections-fixture",
  fileId: "ray-intersections-file",
  version: 3,
};
const runtime = createCadRuntime({
  sourceRoot,
  detachTypeCheckSources: true,
  methods: loadPackagedCadMethodModules(),
});
const admission = createPythonAdmission({
  typingRoot: resolve(sourceRoot, "runtime/python/typing"),
});
const python =
  process.env["REFERENCE_TEST_PYTHON"] ??
  process.env["FMCAD_PYTHON"] ??
  "python3";

const componentReference = (component: "root" | "part", named = true) =>
  component === "root"
    ? { kind: "component", name: "root" }
    : {
        kind: "component",
        token: "ray-part-token",
        ...(named ? { name: "Part" } : {}),
      };

const rayInput = (
  options: {
    readonly component?: "root" | "part";
    readonly componentName?: boolean;
    readonly bodyName?: string | false;
    readonly origin?: readonly string[];
    readonly direction?: readonly number[];
    readonly tolerance?: string;
    readonly maxDistance?: string;
    readonly maxHits?: number;
  } = {}
): JsonValue => {
  const component = componentReference(
    options.component ?? "root",
    options.componentName !== false
  );
  const data: Record<string, JsonValue> = {
    schemaVersion: 1,
    body: {
      kind: "body",
      token: "ray-body-token",
      ...(options.bodyName === false
        ? {}
        : { name: options.bodyName ?? "Target" }),
      component,
    },
    frame: { space: "component", component },
    origin: options.origin ?? ["0 mm", "0 mm", "0 mm"],
    direction: options.direction ?? [2, 0, 0],
    tolerance: options.tolerance ?? "0.01 mm",
  };
  if (options.maxDistance !== undefined)
    data["maxDistance"] = options.maxDistance;
  if (options.maxHits !== undefined) data["maxHits"] = options.maxHits;
  return data;
};

const prepare = (data: JsonValue, requestId = "ray-intersections-test") =>
  runtime.prepare({
    operation: "measure.ray-intersections",
    data,
    document,
    requestId,
  });

const selectedNative = (prepared: ReturnType<typeof prepare>) =>
  preparePinnedPython(
    prepared.request.code,
    prepared.request.document,
    prepared.request.resultMode,
    prepared.request.activateDocument,
    prepared.request.documentBinding,
    [],
    prepared.typeCheckPrelude
  );

const pythonHarness = String.raw`
import contextlib, io, json, math, re, sys, types

request = json.load(sys.stdin)
fixture = request["fixture"]
adsk = types.ModuleType("adsk")
adsk.__path__ = []
core = types.ModuleType("adsk.core")
fusion = types.ModuleType("adsk.fusion")

class ObjectCollection:
    def __init__(self):
        self.values = []
    def __len__(self):
        return len(self.values)
    def __getitem__(self, index):
        return self.values[index]
    def add(self, value):
        self.values.append(value)
        return True
    @staticmethod
    def create():
        return None if fixture.get("collectionFailure") else ObjectCollection()

class Point3D:
    objectType = "adsk::core::Point3D"
    def __init__(self, x, y, z):
        self.x, self.y, self.z = x, y, z
    @staticmethod
    def create(x, y, z):
        return Point3D(x, y, z)
    @staticmethod
    def cast(value):
        return value if isinstance(value, Point3D) else None

class Vector3D:
    objectType = "adsk::core::Vector3D"
    def __init__(self, x, y, z):
        self.x, self.y, self.z = x, y, z
    @staticmethod
    def create(x, y, z):
        return Vector3D(x, y, z)

class UnitsManager:
    pattern = re.compile(r"\s*([+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?)\s*(mm|cm|m)\s*")
    number_pattern = re.compile(r"\s*[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?\s*")
    def isValidExpression(self, expression, units):
        if not isinstance(expression, str):
            return False
        if units == "cm/cm":
            return self.number_pattern.fullmatch(expression) is not None
        return units == "cm" and self.pattern.fullmatch(expression) is not None
    def evaluateExpression(self, expression, units):
        match = self.pattern.fullmatch(expression)
        if units != "cm" or match is None:
            raise ValueError(expression)
        value = float(match.group(1))
        unit = match.group(2)
        return value * (0.1 if unit == "mm" else 100.0 if unit == "m" else 1.0)

class Timeline:
    def __init__(self):
        self.markerPosition = fixture.get("markerPosition", 4)

class Product:
    def __init__(self, design):
        self.design = design
    def itemByProductType(self, product_type):
        return self.design if product_type == "DesignProductType" else None

class Document:
    def __init__(self):
        self.name = "Ray intersections fixture"
        self.creationId = "ray-intersections-fixture"
        self.isValid = True
        self.isModified = fixture.get("documentModified", False)
        self.dataFile = DataFile(
            fixture.get("documentFileId", "ray-intersections-file"),
            fixture.get("documentVersion", 3),
        )
        self.products = Product(design)

class DataFile:
    def __init__(self, file_id, version):
        self.id, self.versionNumber = file_id, version

class Component:
    objectType = "adsk::fusion::Component"
    def __init__(self, name, token):
        self.name, self.entityToken, self.isValid = name, token, True
        self.fixture = fixture
        self.bodies = {}
        self.queryCalls = 0
        self.queryArgs = None
    @staticmethod
    def cast(value):
        return value if isinstance(value, Component) else None
    def findBRepUsingRay(self, origin, direction, entity_type, tolerance, visible_only, hit_points):
        self.queryCalls += 1
        self.queryArgs = {
            "origin": [origin.x, origin.y, origin.z],
            "direction": [direction.x, direction.y, direction.z],
            "entityType": entity_type,
            "tolerance": tolerance,
            "visibleOnly": visible_only,
        }
        faces = ObjectCollection()
        for index, row in enumerate(fixture.get("hits", [])):
            body = self.bodies[row["body"]]
            face = BRepFace(
                row["token"],
                row.get("name", row["token"]),
                body,
                row.get("bodyGetterFailure", False),
            )
            if row.get("nonFace"):
                face.objectType = "adsk::fusion::BRepEdge"
            faces.add(face)
            if not fixture.get("mismatchedArrays") or index < len(fixture["hits"]) - 1:
                hit_points.add(
                    types.SimpleNamespace(objectType="adsk::core::Vector3D")
                    if row.get("nonPoint")
                    else Point3D(*row["point"])
                )
        if fixture.get("sdkException"):
            raise RuntimeError("Fusion SDK exploded")
        return None if fixture.get("sdkFailure") else faces

class BRepBody:
    objectType = "adsk::fusion::BRepBody"
    def __init__(self, token, name, parent):
        self.entityToken, self.name, self.parentComponent = token, name, parent
        self.isValid = not fixture.get("invalidBody", False)
        self.assemblyContext = object() if fixture.get("bodyProxy", False) else None
    @staticmethod
    def cast(value):
        return value if isinstance(value, BRepBody) else None

class BRepFace:
    objectType = "adsk::fusion::BRepFace"
    def __init__(self, token, name, body, body_getter_failure=False):
        self.entityToken, self.name = token, name
        self._body, self.bodyGetterFailure = body, body_getter_failure
        self.isValid = True
        self.assemblyContext = (
            object() if fixture.get("faceProxy", False) else None
        )
    @property
    def body(self):
        if self.bodyGetterFailure:
            raise RuntimeError("face body getter failed")
        return self._body
    @staticmethod
    def cast(value):
        return value if isinstance(value, BRepFace) else None

class BRepEntityTypes:
    BRepFaceEntityType = 1

class Design:
    objectType = "adsk::fusion::Design"
    def __init__(self, root, parent_document):
        self.rootComponent = root
        self.parentDocument = parent_document
        self.unitsManager = UnitsManager()
        self.timeline = Timeline()
        self.entities = {}
    def findEntityByToken(self, token):
        return self.entities.get(token, [])
    @staticmethod
    def cast(value):
        return value if isinstance(value, Design) else None

core.ObjectCollection = ObjectCollection
core.DataFile = DataFile
core.Point3D = Point3D
core.Vector3D = Vector3D
fusion.Component = Component
fusion.BRepBody = BRepBody
fusion.BRepFace = BRepFace
fusion.BRepEntityTypes = BRepEntityTypes
fusion.Design = Design
adsk.core, adsk.fusion = core, fusion
sys.modules.update({"adsk": adsk, "adsk.core": core, "adsk.fusion": fusion})

root = Component("root", "ray-root-token")
part = Component(fixture.get("partName", "Part"), "ray-part-token")
selected = part if fixture.get("component") == "part" else root
body_owner = part if fixture.get("bodyOwner") == "part" else selected
target_body = BRepBody(
    "ray-body-token", fixture.get("bodyName", "Target"), body_owner
)
other_body = BRepBody("other-body-token", "Other", selected)
root.bodies = {"target": target_body, "other": other_body}
part.bodies = root.bodies
design = Design(root, None)
document_object = Document()
design.parentDocument = document_object
document_object.products = Product(design)
design.entities = {
    "ray-body-token": [target_body],
    "other-body-token": [other_body],
    "ray-part-token": [part],
}
app = types.SimpleNamespace(
    documents=types.SimpleNamespace(count=1, item=lambda index: document_object)
)
class Application:
    @staticmethod
    def get():
        return app
core.Application = Application

stdout = io.StringIO()
namespace = {}
try:
    with contextlib.redirect_stdout(stdout):
        exec(compile(request["code"], "<ray-intersections-native>", "exec"), namespace)
except Exception as error:
    print(json.dumps({
        "errorType": type(error).__name__,
        "error": str(error),
        "queryCalls": selected.queryCalls,
        "queryArgs": selected.queryArgs,
        "documentModified": document_object.isModified,
        "markerPosition": design.timeline.markerPosition,
    }))
else:
    print(json.dumps({
        "caller": json.loads(stdout.getvalue()),
        "receipt": json.loads(namespace["_mcp_result"]),
        "queryCalls": selected.queryCalls,
        "queryArgs": selected.queryArgs,
        "documentModified": document_object.isModified,
        "markerPosition": design.timeline.markerPosition,
    }))
`;

const executeNative = (
  prepared: ReturnType<typeof prepare>,
  fixture: Readonly<Record<string, unknown>>
): Record<string, unknown> => {
  const native = selectedNative(prepared);
  const execution = spawnSync(python, ["-I", "-S", "-B", "-c", pythonHarness], {
    input: JSON.stringify({
      code: native.code,
      fixture,
      document,
    }),
    encoding: "utf8",
    timeout: 15_000,
    maxBuffer: 1024 * 1024,
  });
  assert.equal(execution.error, undefined, execution.error?.message);
  assert.equal(execution.status, 0, execution.stdout + execution.stderr);
  return JSON.parse(execution.stdout) as Record<string, unknown>;
};

const checkAdmission = async (source: string): Promise<void> => {
  try {
    await admission.check(admission.prepare(source));
  } catch (error: unknown) {
    const detail =
      error instanceof Error && "pythonCheck" in error
        ? error.pythonCheck
        : error;
    throw new Error(JSON.stringify(detail, null, 2), { cause: error });
  }
};

const functionsIn = (source: string): string[] =>
  [...source.matchAll(/^def (_measure_ray_[A-Za-z_0-9]+)\(/gm)]
    .map((match) => match[1] ?? "")
    .sort();

test("the public CAD runtime registers measure.ray-intersections", () => {
  const publicRequest = decodeOperationRequest({
    requestId: "ray-intersections-public-operation",
    operation: "measure.ray-intersections",
    data: rayInput(),
    document,
  });
  const prepared = runtime.prepare(publicRequest);
  assert.equal(prepared.operation, "measure.ray-intersections");
});

test("root and token-frame inputs emit only their selected native dependencies", () => {
  const root = prepare(rayInput(), "ray-intersections-root-minimum");
  const tokenFrame = prepare(
    rayInput({ component: "part" }),
    "ray-intersections-token-minimum"
  );
  const rootCaller = root.request.code;
  const tokenCaller = tokenFrame.request.code;
  const commonFunctions = [
    "_measure_ray_body",
    "_measure_ray_body_ref",
    "_measure_ray_collect",
    "_measure_ray_component_ref",
    "_measure_ray_design",
    "_measure_ray_face_ref",
    "_measure_ray_group_hits",
    "_measure_ray_hits_for_body",
    "_measure_ray_length_cm",
    "_measure_ray_point",
    "_measure_ray_query_faces",
    "_measure_ray_root_component",
  ].sort();

  assert.deepEqual(functionsIn(rootCaller), commonFunctions);
  assert.deepEqual(
    functionsIn(tokenCaller),
    commonFunctions
      .filter((name) => name !== "_measure_ray_root_component")
      .concat("_measure_ray_token_component")
      .sort()
  );
  assert.doesNotMatch(rootCaller, /_measure_ray_token_component/);
  assert.doesNotMatch(tokenCaller, /_measure_ray_root_component/);
  assert.doesNotMatch(rootCaller, /max_distance_cm|maxDistance/);
  assert.doesNotMatch(rootCaller, /Matrix3D|transform|Boolean|TemporaryBRep/);
  assert.doesNotMatch(
    rootCaller,
    /_ray_fusion\.(BRepEdge|BRepVertex|Occurrence)/
  );
  assert.match(rootCaller, /import math as _ray_math/);
  assert.match(rootCaller, /import adsk\.core as _ray_core/);
  assert.match(rootCaller, /import adsk\.fusion as _ray_fusion/);
  assert.match(rootCaller, /from typing import cast as _ray_cast/);
  assert.match(rootCaller, /BRepEntityTypes\.BRepFaceEntityType/);
  assert.match(rootCaller, /ObjectCollection\.create/);
  assert.match(rootCaller, /Point3D\.create/);
  assert.match(rootCaller, /Vector3D\.create/);
  assert.match(rootCaller, /findBRepUsingRay/);
  assert.doesNotMatch(rootCaller, /_measure_ray_direction/);

  const unnamed = prepare(
    rayInput({
      component: "part",
      componentName: false,
      bodyName: false,
    }),
    "ray-intersections-no-name-guards"
  );
  assert.deepEqual(
    functionsIn(unnamed.request.code),
    commonFunctions
      .filter((name) => name !== "_measure_ray_root_component")
      .concat("_measure_ray_token_component")
      .sort()
  );
  assert.doesNotMatch(
    unnamed.request.code,
    /name is not None|Pinned body name changed|Pinned component name changed/
  );
});

test("the bounded input includes only the distance filter and truncates output after grouping", () => {
  const prepared = prepare(
    rayInput({
      maxDistance: "30 mm",
      maxHits: 1,
      tolerance: "0.1 mm",
    }),
    "ray-intersections-bounded"
  );
  const caller = prepared.request.code;
  assert.match(caller, /max_distance_cm/);
  assert.match(caller, /max_distance_cm \+ tolerance_cm/);
  assert.doesNotMatch(caller, /BRepEdge|BRepVertex|findBRepUsingPoint/);

  const execution = executeNative(prepared, {
    hits: [
      { body: "target", token: "face-31", point: [2.505, 0, 0] },
      { body: "target", token: "face-305", point: [2.5, 0, 0] },
      { body: "target", token: "face-20", point: [2, 0, 0] },
      { body: "other", token: "other-face", point: [1, 0, 0] },
    ],
  });
  assert.equal(execution["error"], undefined);
  const callerResult = execution["caller"] as {
    hits: Array<{ distanceMm: number; faceRefs: Array<{ token: string }> }>;
    complete: boolean;
    truncated: boolean;
    toleranceMm: number;
  };
  assert.deepEqual(
    callerResult.hits.map((hit) => [hit.distanceMm, hit.faceRefs[0]?.token]),
    [[20, "face-20"]]
  );
  assert.equal(callerResult.truncated, true);
  assert.equal(callerResult.complete, false);
  assert.ok(Math.abs(callerResult.toleranceMm - 0.1) < 1e-12);
  assert.equal(execution["queryCalls"], 1);
  const queryArgs = execution["queryArgs"] as {
    origin: number[];
    direction: number[];
    entityType: number;
    tolerance: number;
    visibleOnly: boolean;
  };
  assert.deepEqual(queryArgs.origin, [0, 0, 0]);
  assert.deepEqual(queryArgs.direction, [1, 0, 0]);
  assert.equal(queryArgs.entityType, 1);
  assert.ok(Math.abs(queryArgs.tolerance - 0.01) < 1e-12);
  assert.equal(queryArgs.visibleOnly, false);

  const boundary = prepare(
    rayInput({
      maxDistance: "30 mm",
      maxHits: 10,
      tolerance: "0.1 mm",
    }),
    "ray-intersections-distance-tolerance-boundary"
  );
  const boundaryExecution = executeNative(boundary, {
    hits: [
      { body: "target", token: "inclusive", point: [3.01, 0, 0] },
      { body: "target", token: "exclusive", point: [3.011, 0, 0] },
    ],
  });
  assert.equal(boundaryExecution["error"], undefined);
  const boundaryResult = boundaryExecution["caller"] as {
    hits: Array<{ distanceMm: number; faceRefs: Array<{ token: string }> }>;
  };
  assert.equal(boundaryResult.hits.length, 1);
  assert.equal(boundaryResult.hits[0]?.faceRefs[0]?.token, "inclusive");
  assert.ok(Math.abs((boundaryResult.hits[0]?.distanceMm ?? 0) - 30.1) < 1e-10);
});

test("native hits are sorted and target-scoped; grouping is anchored and preserves coincident faces", () => {
  const prepared = prepare(
    rayInput({ tolerance: "0.6 mm" }),
    "ray-intersections-sorted-grouped"
  );
  const execution = executeNative(prepared, {
    hits: [
      { body: "target", token: "face-110", point: [1.1, 0, 0] },
      { body: "other", token: "other-body-face", point: [0.5, 0, 0] },
      { body: "target", token: "face-100", point: [1, 0, 0] },
      { body: "target", token: "face-100-edge", point: [1, 0, 0] },
      { body: "target", token: "face-105", point: [1.05, 0, 0] },
    ],
  });
  assert.equal(execution["error"], undefined);
  const callerResult = execution["caller"] as {
    bodyRef: { token: string; component: { name: string } };
    frame: { component: { name: string } };
    hits: Array<{
      distanceMm: number;
      pointMm: number[];
      faceRefs: Array<{ token: string }>;
    }>;
    complete: boolean;
    truncated: boolean;
  };
  assert.equal(callerResult.bodyRef.token, "ray-body-token");
  assert.deepEqual(callerResult.bodyRef.component, {
    kind: "component",
    name: "root",
  });
  assert.deepEqual(callerResult.frame, {
    space: "component",
    component: { kind: "component", name: "root" },
  });
  assert.deepEqual(
    callerResult.hits.map((hit) => [
      hit.distanceMm,
      hit.faceRefs.map((face) => face.token),
    ]),
    [
      [10, ["face-100", "face-100-edge", "face-105"]],
      [11, ["face-110"]],
    ]
  );
  assert.equal(callerResult.complete, true);
  assert.equal(callerResult.truncated, false);
  assert.equal(execution["documentModified"], false);
  assert.equal(execution["markerPosition"], 4);
});

test("unit conversion, negative-origin contacts, and nonroot component frames stay explicit", () => {
  const contact = prepare(
    rayInput({
      origin: ["0.01 m", "0 cm", "0 cm"],
      direction: [0, 0, 8],
      tolerance: "2 mm",
    }),
    "ray-intersections-origin-contact"
  );
  const contactExecution = executeNative(contact, {
    hits: [
      { body: "target", token: "behind", point: [1, 0, 0] },
      { body: "target", token: "contact", point: [0.99, 0, 0] },
      { body: "target", token: "ahead", point: [1, 0, 0.5] },
    ],
  });
  assert.equal(contactExecution["error"], undefined);
  const contactResult = contactExecution["caller"] as {
    hits: Array<{
      distanceMm: number;
      pointMm: number[];
      faceRefs: Array<{ token: string }>;
    }>;
  };
  assert.deepEqual(
    contactResult.hits.map(({ distanceMm, pointMm, faceRefs }) => [
      distanceMm,
      pointMm,
      faceRefs.map((face) => face.token),
    ]),
    [
      [0, [10, 0, 0], ["behind", "contact"]],
      [5, [10, 0, 5], ["ahead"]],
    ]
  );
  assert.deepEqual(
    (contactExecution["queryArgs"] as { direction: number[] }).direction,
    [0, 0, 1]
  );

  const partInput = prepare(
    rayInput({ component: "part" }),
    "ray-intersections-part-frame"
  );
  const partExecution = executeNative(partInput, {
    component: "part",
    hits: [{ body: "target", token: "part-face", point: [2, 0, 0] }],
  });
  assert.equal(partExecution["error"], undefined);
  const partResult = partExecution["caller"] as {
    frame: { component: { token: string; name: string } };
  };
  assert.deepEqual(partResult.frame.component, {
    kind: "component",
    token: "ray-part-token",
    name: "Part",
  });
});

test("origin tolerance includes near-negative contacts while dropping farther negative hits", () => {
  const prepared = prepare(
    rayInput({
      origin: ["10 mm", "0 mm", "0 mm"],
      direction: [1, 0, 0],
      tolerance: "2 mm",
    }),
    "ray-intersections-negative-filter"
  );
  const execution = executeNative(prepared, {
    hits: [
      { body: "target", token: "too-far-behind", point: [0.5, 0, 0] },
      { body: "target", token: "near-behind", point: [0.9, 0, 0] },
      { body: "target", token: "ahead", point: [1.5, 0, 0] },
    ],
  });
  assert.equal(execution["error"], undefined);
  const result = execution["caller"] as {
    hits: Array<{
      distanceMm: number;
      pointMm: number[];
      faceRefs: Array<{ token: string }>;
    }>;
  };
  assert.deepEqual(
    result.hits.map(({ distanceMm, pointMm, faceRefs }) => [
      distanceMm,
      pointMm,
      faceRefs.map((face) => face.token),
    ]),
    [
      [0, [10, 0, 0], ["near-behind"]],
      [5, [15, 0, 0], ["ahead"]],
    ]
  );

  const inside = prepare(
    rayInput({
      origin: ["0 mm", "0 mm", "0 mm"],
      direction: [4, 0, 0],
    }),
    "ray-intersections-inside-origin"
  );
  const insideExecution = executeNative(inside, {
    hits: [{ body: "target", token: "inside-exit", point: [2, 0, 0] }],
  });
  assert.equal(insideExecution["error"], undefined);
  const insideResult = insideExecution["caller"] as {
    hits: Array<{ distanceMm: number; faceRefs: Array<{ token: string }> }>;
  };
  assert.deepEqual(
    insideResult.hits.map((hit) => [hit.distanceMm, hit.faceRefs[0]?.token]),
    [[20, "inside-exit"]]
  );
});

test("empty native result is a verified miss; failed or misaligned SDK results are errors", () => {
  const prepared = prepare(rayInput(), "ray-intersections-empty");
  const miss = executeNative(prepared, { hits: [] });
  assert.equal(miss["error"], undefined);
  assert.deepEqual((miss["caller"] as { hits: unknown[] }).hits, []);
  assert.equal((miss["caller"] as { complete: boolean }).complete, true);

  const sdkFailure = executeNative(prepared, {
    sdkFailure: true,
    hits: [],
  });
  assert.match(String(sdkFailure["error"]), /Fusion ray query failed/);

  const mismatch = executeNative(prepared, {
    mismatchedArrays: true,
    hits: [
      { body: "target", token: "face-one", point: [1, 0, 0] },
      { body: "target", token: "face-two", point: [2, 0, 0] },
    ],
  });
  assert.match(String(mismatch["error"]), /mismatched face and point arrays/);
  assert.equal(mismatch["queryCalls"], 1);

  const sdkException = executeNative(prepared, {
    sdkException: true,
    hits: [],
  });
  assert.match(String(sdkException["error"]), /Fusion SDK exploded/);
  assert.equal(sdkException["queryCalls"], 1);

  const collectionFailure = executeNative(prepared, {
    collectionFailure: true,
    hits: [],
  });
  assert.match(
    String(collectionFailure["error"]),
    /could not create the ray hit-point collection/
  );
  assert.equal(collectionFailure["queryCalls"], 0);

  const nonFace = executeNative(prepared, {
    hits: [
      {
        body: "target",
        token: "edge-instead-of-face",
        point: [1, 0, 0],
        nonFace: true,
      },
    ],
  });
  assert.match(String(nonFace["error"]), /non-face entity/);

  const nonPoint = executeNative(prepared, {
    hits: [
      {
        body: "target",
        token: "face-with-nonpoint-hit",
        point: [1, 0, 0],
        nonPoint: true,
      },
    ],
  });
  assert.match(String(nonPoint["error"]), /non-point hit/);
});

test("stale references, getter failures, and dirty source revisions fail before publishing hits", () => {
  const prepared = prepare(rayInput(), "ray-intersections-guard-errors");
  const invalidBody = executeNative(prepared, {
    invalidBody: true,
    hits: [{ body: "target", token: "face", point: [1, 0, 0] }],
  });
  assert.match(String(invalidBody["error"]), /body reference is invalid/);
  assert.equal(invalidBody["queryCalls"], 0);

  const getterFailure = executeNative(prepared, {
    hits: [
      {
        body: "target",
        token: "face",
        point: [1, 0, 0],
        bodyGetterFailure: true,
      },
    ],
  });
  assert.match(String(getterFailure["error"]), /face body getter failed/);
  assert.equal(getterFailure["queryCalls"], 1);

  const dirtyDocument = executeNative(prepared, {
    documentModified: true,
    hits: [{ body: "target", token: "face", point: [1, 0, 0] }],
  });
  assert.match(String(dirtyDocument["error"]), /unsaved changes/);
  assert.equal(dirtyDocument["queryCalls"], 0);

  const wrongRevision = executeNative(prepared, {
    documentVersion: 2,
    hits: [{ body: "target", token: "face", point: [1, 0, 0] }],
  });
  assert.match(String(wrongRevision["error"]), /DOCUMENT_VERSION_MISMATCH/);
  assert.equal(wrongRevision["queryCalls"], 0);

  const bodyProxy = executeNative(prepared, {
    bodyProxy: true,
    hits: [{ body: "target", token: "face", point: [1, 0, 0] }],
  });
  assert.match(
    String(bodyProxy["error"]),
    /Assembly body proxies are not supported/
  );
  assert.equal(bodyProxy["queryCalls"], 0);

  const faceProxy = executeNative(prepared, {
    faceProxy: true,
    hits: [{ body: "target", token: "face", point: [1, 0, 0] }],
  });
  assert.match(String(faceProxy["error"]), /face proxy/);
  assert.equal(faceProxy["queryCalls"], 1);

  const wrongOwner = executeNative(prepared, {
    bodyOwner: "part",
    hits: [{ body: "target", token: "face", point: [1, 0, 0] }],
  });
  assert.match(
    String(wrongOwner["error"]),
    /does not belong to frame\.component/
  );
  assert.equal(wrongOwner["queryCalls"], 0);

  const renamedBody = executeNative(prepared, {
    bodyName: "Renamed",
    hits: [{ body: "target", token: "face", point: [1, 0, 0] }],
  });
  assert.match(String(renamedBody["error"]), /Pinned body name changed/);
  assert.equal(renamedBody["queryCalls"], 0);

  const renamedComponent = executeNative(
    prepare(
      rayInput({ component: "part" }),
      "ray-intersections-stale-component-name"
    ),
    {
      component: "part",
      partName: "Renamed",
      hits: [{ body: "target", token: "face", point: [1, 0, 0] }],
    }
  );
  assert.match(
    String(renamedComponent["error"]),
    /Pinned component name changed/
  );
  assert.equal(renamedComponent["queryCalls"], 0);

  const staleBodyToken = prepare(
    {
      ...(rayInput() as object),
      body: {
        kind: "body",
        token: "missing-body-token",
        component: componentReference("root"),
      },
    } as JsonValue,
    "ray-intersections-stale-body-token"
  );
  const staleBody = executeNative(staleBodyToken, {
    hits: [{ body: "target", token: "face", point: [1, 0, 0] }],
  });
  assert.match(
    String(staleBody["error"]),
    /Body token: expected one native match, found 0/
  );
  assert.equal(staleBody["queryCalls"], 0);
});

test("nonpositive or unitless tolerance and maxDistance never dispatch the ray query", () => {
  for (const [tolerance, maxDistance, expected] of [
    ["-1 mm", undefined, /tolerance must be positive/],
    ["1", undefined, /dimensionless length expression/],
    ["0.1 mm", "0 mm", /maxDistance must be positive/],
  ] as const) {
    const prepared = prepare(
      rayInput({
        tolerance,
        ...(maxDistance === undefined ? {} : { maxDistance }),
      }),
      `ray-intersections-invalid-length-${tolerance}-${maxDistance ?? "none"}`
    );
    const execution = executeNative(prepared, {
      hits: [{ body: "target", token: "face", point: [1, 0, 0] }],
    });
    assert.match(String(execution["error"]), expected);
    assert.equal(execution["queryCalls"], 0);
  }
});

test("invalid inputs and owner mismatches are rejected before SDK dispatch", () => {
  for (const direction of [
    [0, 0, 0],
    [Number.NaN, 0, 1],
    [Number.POSITIVE_INFINITY, 0, 1],
    [true, 0, 1],
  ] as unknown[]) {
    assert.throws(
      () => prepare({ ...(rayInput() as object), direction } as JsonValue),
      /direction/
    );
  }
  assert.throws(
    () => prepare({ ...(rayInput() as object), maxHits: 0 } as JsonValue),
    /maxHits/
  );
  assert.throws(
    () =>
      prepare({
        ...(rayInput() as object),
        tolerance: "",
      } as JsonValue),
    /tolerance/
  );
  assert.throws(
    () =>
      prepare({
        ...(rayInput() as object),
        frame: {
          space: "component",
          component: { kind: "component", token: "foreign-component" },
        },
      } as JsonValue),
    /body\.component/
  );
  assert.throws(
    () =>
      runtime.prepare({
        operation: "measure.ray-intersections",
        data: rayInput(),
        document: { name: "Revisionless", creationId: "revisionless" },
      }),
    /exact saved document revision/
  );
});

test("caller and final Native/RPC payloads pass strict admission and retain exact hashes", async () => {
  for (const [name, data] of [
    ["unbounded-root", rayInput()],
    [
      "bounded-token",
      rayInput({ component: "part", maxDistance: "5 cm", maxHits: 2 }),
    ],
  ] as const) {
    const prepared = prepare(data, `ray-intersections-admission-${name}`);
    const caller = prepared.request.code;
    const native = selectedNative(prepared);
    assert.equal(
      prepared.sourceHash,
      createHash("sha256").update(caller, "utf8").digest("hex")
    );
    assert.equal(
      native.sourceHash,
      createHash("sha256").update(caller, "utf8").digest("hex")
    );
    assert.equal(
      native.wireHash,
      createHash("sha256").update(native.code, "utf8").digest("hex")
    );
    const embeddedCaller = JSON.stringify(caller);
    assert.equal(native.code.split(embeddedCaller).length - 1, 1);
    assert.doesNotMatch(
      native.code,
      /findBRepUsingPoint|BRepEdge|BRepVertex|TemporaryBRep/
    );
    if (name === "unbounded-root") {
      assert.doesNotMatch(
        native.code,
        /_measure_ray_token_component|max_distance_cm/
      );
      assert.match(native.code, /_measure_ray_root_component/);
    } else {
      assert.match(native.code, /_measure_ray_token_component/);
      assert.match(native.code, /max_distance_cm/);
      assert.doesNotMatch(native.code, /_measure_ray_root_component/);
    }
    assert.equal(prepared.request.resultMode, "none");
    assert.equal(prepared.request.activateDocument, false);
    assert.equal(prepared.request.documentBinding, "__swarm_document__");
    assert.match(native.code, /_swarm_assert_target\(\)/);
    assert.match(native.code, /DOCUMENT_VERSION_MISMATCH/);
    await checkAdmission(caller);
    await checkAdmission(native.admissionCode);
  }
});
