import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { resolve } from "node:path";
import test from "node:test";
import { createCadRuntime, loadCadMethodModules } from "../src/cad";
import type { DocumentPin, JsonValue } from "../src/contracts";
import { createPythonAdmission } from "../src/python";

const sourceRoot = resolve(__dirname, "../..");
const document: DocumentPin = {
  name: "Planar joint fixture",
  creationId: "planar-joint-creation",
};
const methods = loadCadMethodModules(resolve(__dirname, "../src/cad/methods"));
const method = methods.find(({ operation }) => operation === "joint.planar");
assert.ok(method, "joint.planar method module must be registered");
const runtime = createCadRuntime({ sourceRoot, methods: [method] });
const admission = createPythonAdmission({
  typingRoot: resolve(sourceRoot, "runtime/python/typing"),
});
const fixturePath = resolve(sourceRoot, "tests/fixtures/cad-joint-planar.py");

const prepare = (data: JsonValue) =>
  runtime.prepare({
    operation: "joint.planar",
    requestId: "planar-joint-fixture",
    document,
    data,
  });

const input = (
  pointKind: "point" | "vertex" = "point",
  normalAxisKind: "axis" | "edge" = "axis",
  primarySlideAxisKind: "axis" | "edge" = normalAxisKind
) => ({
  name: "Planar",
  occurrenceOne: { token: "base-occurrence", kind: "occurrence" },
  occurrenceTwo: { token: "carriage-occurrence", kind: "occurrence" },
  point: { token: "joint-point", kind: pointKind },
  normalAxis: { token: "normal-axis", kind: normalAxisKind },
  primarySlideAxis: { token: "primary-axis", kind: primarySlideAxisKind },
});

interface JointPlanarResult {
  readonly status?: string;
  readonly created: boolean;
  readonly atomic: boolean;
  readonly joint: {
    readonly token: string;
    readonly kind: string;
    readonly name?: string;
  };
  readonly type?: string;
  readonly axes?: {
    readonly normal: {
      readonly vector: number[];
      readonly orientation: string;
    };
    readonly primary: {
      readonly vector: number[];
      readonly orientation: string;
    };
    readonly secondary: {
      readonly vector: number[];
      readonly orientation: string;
    };
  };
  readonly occurrencePaths?: string[];
  readonly motion?: {
    readonly rotationRad: number;
    readonly primarySlideMm: number;
    readonly secondarySlideMm: number;
  };
  readonly partialFailure?: {
    readonly stage: string;
    readonly error: string;
    readonly cleanupErrors: string[];
    readonly restoreErrors: string[];
  };
}

interface JointPlanarExecution {
  readonly result?: JointPlanarResult;
  readonly errorType?: string;
  readonly error?: string;
  readonly addCalls: number;
  readonly createdTokens: string[];
  readonly jointNames: string[];
  readonly motionInputs: Array<[number, string, string]>;
}

const executePython = (code: string, setup = ""): JointPlanarExecution => {
  const execution = spawnSync(
    process.env["PYTHON"] ?? "python3",
    ["-I", "-S", "-B", fixturePath],
    {
      encoding: "utf8",
      input: JSON.stringify({ code, setup }),
      timeout: 15_000,
      maxBuffer: 1024 * 1024,
    }
  );
  assert.equal(execution.status, 0, execution.stdout + execution.stderr);
  return JSON.parse(execution.stdout) as JointPlanarExecution;
};

test("joint.planar prepares and executes a minimal root-axis planar payload", async () => {
  const prepared = prepare(input());
  assert.equal(prepared.request.documentBinding, "__swarm_document__");
  assert.equal(prepared.request.activateDocument, false);
  assert.match(prepared.request.code, /setAsPlanarJointMotion/);
  for (const required of [
    "def _joint_planar_create(",
    "def _joint_planar_axis(",
    "def _joint_planar_point_construction(",
    "def _joint_planar_axis_construction(",
    "def _joint_planar_readback(",
    "_cad_document_fusion.JointGeometry",
    "_cad_document_fusion.JointGeometry.createByPoint(",
    "def _joint_planar_direction_infinite(",
    "primarySlideDirectionVector",
    "secondarySlideDirectionVector",
  ])
    assert.ok(prepared.request.code.includes(required), required);
  for (const unused of [
    "def _joint_planar_point_vertex(",
    "def _joint_planar_axis_edge(",
    "def _joint_planar_owner_body(",
    "_JointPlanarBodyEntity",
    "def _joint_planar_direction_segment(",
    "BRepVertex",
    "BRepEdge",
    "SketchLine",
    "joint.limits",
    "joint.drive",
    "_cad_joint_motion_drive_",
    "_cad_joint_motion_inspect_",
    "JointLimits",
    "Collision",
    "allOccurrences",
    "deleteMe",
    ".save(",
    "asBuiltJoints.delete",
  ])
    assert.ok(!prepared.request.code.includes(unused), unused);
  await admission.check(admission.prepare(prepared.request.code));

  const execution = executePython(prepared.request.code);
  assert.equal(execution.error, undefined);
  assert.ok(execution.result);
  assert.deepEqual(execution.result.joint, {
    token: "created-planar-token",
    kind: "asBuiltJoint",
    name: "Planar",
  });
  assert.equal(execution.result.type, "planar");
  assert.deepEqual(execution.result.axes?.normal.vector, [1, 0, 0]);
  assert.deepEqual(execution.result.axes?.primary.vector, [0, 0, 1]);
  assert.deepEqual(execution.result.occurrencePaths, ["Root:1", "Root:2"]);
  assert.deepEqual(execution.result.motion, {
    rotationRad: 0.1,
    primarySlideMm: 2,
    secondarySlideMm: 3,
  });
  assert.equal(execution.result.created, true);
  assert.equal(execution.result.atomic, false);
  assert.equal(execution.addCalls, 1);
  assert.deepEqual(execution.motionInputs, [
    [7, "normal-axis", "primary-axis"],
  ]);
});

test("joint.planar reports normalized directions for rotated root axes", () => {
  const execution = executePython(
    prepare(input()).request.code,
    [
      'design.entities["normal-axis"] = ConstructionAxis("normal-axis", root, Vector(0, 4, 0))',
      'design.entities["primary-axis"] = ConstructionAxis("primary-axis", root, Vector(0, 0, 3))',
    ].join("\n")
  );
  assert.equal(execution.error, undefined);
  assert.deepEqual(execution.result?.axes?.normal.vector, [0, 1, 0]);
  assert.deepEqual(execution.result?.axes?.primary.vector, [0, 0, 1]);
});

test("joint.planar emits only the resolvers and types selected by each input", () => {
  for (const pointKind of ["point", "vertex"] as const) {
    for (const normalAxisKind of ["axis", "edge"] as const) {
      for (const primarySlideAxisKind of ["axis", "edge"] as const) {
        const code = prepare(
          input(pointKind, normalAxisKind, primarySlideAxisKind)
        ).request.code;
        const axisKinds = [normalAxisKind, primarySlideAxisKind];
        const hasConstructionAxis = axisKinds.includes("axis");
        const hasEdge = axisKinds.includes("edge");
        const hasConstructionPoint = pointKind === "point";
        const hasVertex = pointKind === "vertex";

        assert.ok(
          code.includes(
            hasConstructionPoint
              ? "def _joint_planar_point_construction("
              : "def _joint_planar_point_vertex("
          )
        );
        assert.equal(
          code.includes("def _joint_planar_point_construction("),
          hasConstructionPoint
        );
        assert.equal(
          code.includes("def _joint_planar_point_vertex("),
          hasVertex
        );
        assert.equal(
          code.includes("def _joint_planar_axis_construction("),
          hasConstructionAxis
        );
        assert.equal(code.includes("def _joint_planar_axis_edge("), hasEdge);
        assert.equal(
          code.includes("def _joint_planar_owner_component("),
          hasConstructionPoint || hasConstructionAxis
        );
        assert.equal(
          code.includes("def _joint_planar_owner_body("),
          hasVertex || hasEdge
        );
        assert.equal(
          code.includes("def _joint_planar_direction_infinite("),
          hasConstructionAxis
        );
        assert.equal(
          code.includes("def _joint_planar_direction_segment("),
          hasEdge
        );
        assert.equal(
          code.includes("_JointPlanarComponentEntity"),
          hasConstructionPoint || hasConstructionAxis
        );
        assert.equal(
          code.includes("_JointPlanarBodyEntity"),
          hasVertex || hasEdge
        );
        assert.equal(
          code.includes('"_cad_document_fusion.core.InfiniteLine3D"'),
          hasConstructionAxis
        );
        assert.equal(
          code.includes('"_cad_document_fusion.core.Line3D"'),
          hasEdge
        );
      }
    }
  }
});

test("joint.planar selects body/edge types only for vertex and edge references", async () => {
  const prepared = prepare(input("vertex", "edge"));
  const code = prepared.request.code;
  for (const required of [
    "def _joint_planar_point_vertex(",
    "def _joint_planar_axis_edge(",
    "def _joint_planar_owner_body(",
    "_JointPlanarBodyEntity",
  ])
    assert.ok(code.includes(required), required);
  for (const unused of [
    "def _joint_planar_point_construction(",
    "def _joint_planar_axis_construction(",
    "def _joint_planar_owner_component(",
    "_JointPlanarComponentEntity",
    "def _joint_planar_direction_infinite(",
    "ConstructionPoint",
    "ConstructionAxis",
    "SketchLine",
  ])
    assert.ok(!code.includes(unused), unused);
  await admission.check(admission.prepare(code));

  const execution = executePython(
    code,
    [
      'design.entities["joint-point"] = BRepVertex("joint-point", root)',
      'design.entities["normal-axis"] = BRepEdge("normal-axis", root, Vector(1, 0, 0))',
      'design.entities["primary-axis"] = BRepEdge("primary-axis", root, Vector(0, 0, 1))',
    ].join("\n")
  );
  assert.equal(execution.error, undefined);
  assert.deepEqual(execution.result?.axes?.primary.vector, [0, 0, 1]);
  assert.equal(execution.addCalls, 1);
});

test("joint.planar rejects bad ownership, stale references, axes and duplicate names before add", () => {
  const foreignPoint = executePython(
    prepare(input()).request.code,
    [
      'foreign = Occurrence("foreign", "Root:3", Component("Foreign"))',
      'proxy = ConstructionPoint("joint-point", foreign.component)',
      "proxy.assemblyContext = foreign",
      'design.entities["joint-point"] = proxy',
    ].join("\n")
  );
  assert.match(foreignPoint.error ?? "", /one joint endpoint/);
  assert.equal(foreignPoint.addCalls, 0);

  const collinear = executePython(
    prepare(input()).request.code,
    'design.entities["primary-axis"] = ConstructionAxis("primary-axis", root, Vector(1, 0, 0))'
  );
  assert.match(collinear.error ?? "", /must be perpendicular/);
  assert.equal(collinear.addCalls, 0);

  const stale = executePython(
    prepare(input()).request.code,
    'changed_token = ("normal-axis", ConstructionAxis("normal-axis", root, Vector(0, 1, 0)))'
  );
  assert.match(stale.error ?? "", /changed after preflight/);
  assert.equal(stale.addCalls, 0);

  const duplicate = executePython(
    prepare(input()).request.code,
    [
      "existing = type('Existing', (), {'name': 'Planar'})()",
      "root.asBuiltJoints.append(existing)",
    ].join("\n")
  );
  assert.match(duplicate.error ?? "", /already uses this name/);
  assert.equal(duplicate.addCalls, 0);

  const typeMismatch = executePython(
    prepare(input("point", "edge")).request.code
  );
  assert.match(typeMismatch.error ?? "", /must resolve to BRepEdge/);
  assert.equal(typeMismatch.addCalls, 0);
});

test("joint.planar accepts an endpoint point proxy and guards the pinned document history", () => {
  const pointProxy = executePython(
    prepare(input()).request.code,
    [
      'native_point = ConstructionPoint("native-point", base.component)',
      'proxy = ConstructionPoint("joint-point", base.component)',
      "proxy.nativeObject = native_point",
      "proxy.assemblyContext = base",
      'design.entities["joint-point"] = proxy',
    ].join("\n")
  );
  assert.equal(pointProxy.error, undefined);
  assert.equal(pointProxy.addCalls, 1);

  const wrongDocument = executePython(
    prepare(input()).request.code,
    'document.creationId = "different-document"'
  );
  assert.match(wrongDocument.error ?? "", /Pinned document identity changed/);
  assert.equal(wrongDocument.addCalls, 0);

  const rolledBackHistory = executePython(
    prepare(input()).request.code,
    "design.timeline.markerPosition = 1"
  );
  assert.match(rolledBackHistory.error ?? "", /timeline marker to the end/);
  assert.equal(rolledBackHistory.addCalls, 0);

  const pendingSnapshot = executePython(
    prepare(input()).request.code,
    "design.snapshots.hasPendingSnapshot = True"
  );
  assert.match(pendingSnapshot.error ?? "", /pending assembly positions/);
  assert.equal(pendingSnapshot.addCalls, 0);
});

test("joint.planar retains a created reference after name or readback failures", () => {
  const prepared = prepare(input());
  for (const [setup, stage, expectedError] of [
    ['test_state["failName"] = True', "name", "fixture name setter failure"],
    [
      'test_state["failReadback"] = True',
      "readback",
      "direction readback does not match",
    ],
  ] as const) {
    const execution = executePython(prepared.request.code, setup);
    assert.equal(execution.result?.status, "partial");
    assert.equal(execution.result?.created, true);
    assert.equal(execution.result?.atomic, false);
    assert.equal(execution.result?.joint.token, "created-planar-token");
    assert.equal(execution.result?.partialFailure?.stage, stage);
    assert.match(
      execution.result?.partialFailure?.error ?? "",
      new RegExp(expectedError)
    );
    assert.deepEqual(execution.createdTokens, ["created-planar-token"]);
  }
});

test("joint.planar reports uncertain add outcomes without retry or cleanup", () => {
  const execution = executePython(
    prepare(input()).request.code,
    'test_state["raiseAdd"] = True'
  );
  assert.match(execution.error ?? "", /outcome is uncertain/);
  assert.equal(execution.addCalls, 1);
  assert.deepEqual(execution.createdTokens, ["created-planar-token"]);
  assert.deepEqual(execution.jointNames, ["AsBuiltJoint"]);
});

test("joint.planar rejects malformed references and unsupported data during preparation", () => {
  assert.throws(
    () => prepare({ ...input(), point: { token: "point" } }),
    /point\.kind is not supported/
  );
  assert.throws(
    () =>
      prepare({
        ...input(),
        normalAxis: { token: "axis", kind: "SketchLine" },
      }),
    /normalAxis\.kind is not supported/
  );
  assert.throws(
    () => prepare({ ...input(), ignored: true }),
    /unsupported inputs/
  );
});
