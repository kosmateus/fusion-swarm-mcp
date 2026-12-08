import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import test from "node:test";
import { createCadRuntime, loadCadMethodModules } from "../src/cad";
import type {
  DocumentPin,
  ExecuteRequest,
  JobView,
  JsonValue,
} from "../src/contracts";
import { createBrokerIpcClient } from "../src/ipc/client";
import { listenBrokerIpc } from "../src/ipc/server";
import { createNativeMcpClient } from "../src/native/mcp-client";
import { createPythonAdmission } from "../src/python";
import { decodeNativeExecution } from "../src/runtime/execution-result";
import { preparePinnedPython } from "../src/runtime/python";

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
  readonly stdout: string;
  readonly pythonPid: number;
  readonly receipt: string | null;
  readonly addCalls: number;
  readonly createdTokens: string[];
  readonly jointNames: string[];
  readonly motionInputs: Array<[number, string, string]>;
  readonly tokenLookups: Record<string, number>;
  readonly jointEvidence: Array<{
    readonly type: string;
    readonly anchorToken: string;
    readonly occurrenceTokens: string[];
    readonly pointOwner: string | null;
    readonly normalAxisToken: string;
    readonly normalAxisOwner: string | null;
    readonly primaryAxisToken: string;
    readonly primaryAxisOwner: string | null;
    readonly poses: number[][];
  }>;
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

test("joint.planar executes all eight minimal point/axis-kind variants", async () => {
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
        await admission.check(admission.prepare(code));

        const setup = [
          pointKind === "vertex"
            ? 'design.entities["joint-point"] = BRepVertex("joint-point", root)'
            : "",
          normalAxisKind === "edge"
            ? 'design.entities["normal-axis"] = BRepEdge("normal-axis", root, Vector(1, 0, 0))'
            : "",
          primarySlideAxisKind === "edge"
            ? 'design.entities["primary-axis"] = BRepEdge("primary-axis", root, Vector(0, 0, 1))'
            : "",
        ]
          .filter(Boolean)
          .join("\n");
        const execution = executePython(code, setup);
        assert.equal(execution.error, undefined);
        assert.equal(execution.addCalls, 1);
        assert.deepEqual(execution.createdTokens, ["created-planar-token"]);
        assert.equal(execution.result?.type, "planar");
        assert.deepEqual(execution.result?.axes?.normal.vector, [1, 0, 0]);
        assert.deepEqual(execution.result?.axes?.primary.vector, [0, 0, 1]);
        assert.deepEqual(execution.result?.axes?.secondary.vector, [0, 1, 0]);
        assert.equal(
          execution.result?.axes?.normal.orientation,
          normalAxisKind === "axis" ? "entity" : "sdk"
        );
        assert.equal(
          execution.result?.axes?.primary.orientation,
          primarySlideAxisKind === "axis" ? "entity" : "sdk"
        );
        assert.deepEqual(execution.result?.motion, {
          rotationRad: 0.1,
          primarySlideMm: 2,
          secondarySlideMm: 3,
        });
        assert.deepEqual(execution.tokenLookups, {
          "base-occurrence": 2,
          "carriage-occurrence": 2,
          "joint-point": 2,
          "normal-axis": 2,
          "primary-axis": 2,
        });
        assert.deepEqual(execution.jointEvidence, [
          {
            type: "adsk::fusion::PlanarJointMotion",
            anchorToken: "joint-point",
            occurrenceTokens: ["base-occurrence", "carriage-occurrence"],
            pointOwner: "Root",
            normalAxisToken: "normal-axis",
            normalAxisOwner: "Root",
            primaryAxisToken: "primary-axis",
            primaryAxisOwner: "Root",
            poses: [
              [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 2, 3, 4, 1],
              [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 2, 3, 4, 1],
            ],
          },
        ]);
      }
    }
  }
});

test("joint.planar binds Caller IPC and Native RPC to the exact job without result capture or replay", async (t) => {
  const directory = mkdtempSync(join(tmpdir(), "cad-joint-planar-wire-"));
  const endpoint = join(directory, "broker.sock");
  const callerFrames: Buffer[] = [];
  const callerRequests: ExecuteRequest[] = [];
  const jobIds = new Map([
    ["planar-wire-success", "joint-planar-job-success"],
    ["planar-wire-unknown", "joint-planar-job-unknown"],
  ]);
  const hash = (value: string | Uint8Array) =>
    createHash("sha256").update(value).digest("hex");
  const server = await listenBrokerIpc(
    endpoint,
    async (message) => {
      if (message.method !== "submit")
        throw new Error(`Unexpected offline broker method: ${message.method}`);
      callerRequests.push(message.input);
      const id = jobIds.get(message.input.requestId);
      if (!id) throw new Error("Unexpected planar request ID");
      const job: JobView = {
        id,
        requestId: message.input.requestId,
        state: "queued",
        sourceHash: hash(message.input.code),
      };
      return job;
    },
    { assertOwner: () => {} }
  );
  t.after(async () => {
    await server.close();
    rmSync(directory, { recursive: true, force: true });
  });

  const broker = createBrokerIpcClient(endpoint, {
    captureRequestFrame: (frame) => callerFrames.push(Buffer.from(frame)),
  });
  const execute = (requestId: string) =>
    runtime.execute(broker, "planar-offline-client", {
      operation: "joint.planar",
      requestId,
      document,
      data: input(),
    });

  const first = await execute("planar-wire-success");
  assert.equal(first.job.id, "joint-planar-job-success");
  assert.equal(first.job.requestId, "planar-wire-success");
  assert.equal(callerFrames.length, 1);
  assert.equal(callerRequests.length, 1);
  const callerFrame = callerFrames[0]!;
  const callerMessage = JSON.parse(callerFrame.toString("utf8").trimEnd()) as {
    readonly version: number;
    readonly method: string;
    readonly clientId: string;
    readonly input: ExecuteRequest;
  };
  assert.equal(callerMessage.version, 1);
  assert.equal(callerMessage.method, "submit");
  assert.equal(callerMessage.clientId, "planar-offline-client");
  assert.deepEqual(callerMessage.input, first.request);
  assert.deepEqual(callerRequests[0], first.request);
  assert.equal(hash(callerMessage.input.code), first.sourceHash);
  assert.equal(first.request.resultMode, "none");
  assert.equal(first.request.activateDocument, false);
  assert.equal(first.request.documentBinding, "__swarm_document__");
  assert.equal(first.sourceHash, hash(first.request.code));

  const native = preparePinnedPython(
    first.request.code,
    first.request.document,
    first.request.resultMode,
    first.request.activateDocument,
    first.request.documentBinding,
    [],
    first.typeCheckPrelude
  );
  assert.equal(native.sourceHash, hash(first.request.code));
  assert.equal(native.wireHash, hash(native.code));
  assert.doesNotMatch(native.code, /_swarm_scope/);
  assert.match(native.code, /"returnValue": None/);
  await admission.check(admission.prepare(native.admissionCode));

  const runNativeRpc = async (
    jobId: string,
    code: string,
    dropReply = false
  ) => {
    const rpcFrames: Buffer[] = [];
    const executions: JointPlanarExecution[] = [];
    const client = createNativeMcpClient(
      {
        endpoint: "http://127.0.0.1:8765/mcp",
        transport: "node",
        authorize: () => ({}),
        assertOwner: () => {},
      },
      {
        post: async (_server, payload) => {
          const method = payload["method"];
          if (method === "initialize")
            return {
              status: 200,
              sessionId: "joint-planar-offline",
              raw: JSON.stringify({
                jsonrpc: "2.0",
                id: payload["id"],
                result: {
                  protocolVersion: "2025-03-26",
                  capabilities: {},
                  serverInfo: {},
                },
              }),
            };
          if (method === "notifications/initialized")
            return {
              status: 202,
              sessionId: "joint-planar-offline",
              raw: "",
            };
          if (method !== "tools/call")
            throw new Error(`Unexpected offline Native method: ${method}`);

          rpcFrames.push(Buffer.from(JSON.stringify(payload), "utf8"));
          const params = payload["params"];
          assert.ok(params && typeof params === "object");
          const argumentsValue = Reflect.get(params, "arguments");
          assert.ok(argumentsValue && typeof argumentsValue === "object");
          const nativeCode = Reflect.get(argumentsValue, "code");
          assert.equal(typeof nativeCode, "string");
          assert.equal(Reflect.get(argumentsValue, "persistent"), false);
          const execution = executePython(nativeCode);
          executions.push(execution);
          assert.equal(execution.error, undefined);
          assert.equal(typeof execution.receipt, "string");
          if (dropReply)
            throw new Error(
              "Offline Native fixture dropped the executed reply"
            );

          const responsePayload = {
            success: true,
            stdout: execution.stdout,
            stderr: "",
            return_value: execution.receipt,
          };
          return {
            status: 200,
            sessionId: "joint-planar-offline",
            raw: JSON.stringify({
              jsonrpc: "2.0",
              id: payload["id"],
              result: {
                content: [
                  {
                    type: "text",
                    text: JSON.stringify(responsePayload),
                  },
                ],
                isError: false,
              },
            }),
          };
        },
      }
    );

    let response: Record<string, unknown> | undefined;
    let failure: (Error & { notStarted?: boolean }) | undefined;
    try {
      response = await client.execute(jobId, code, 15_000, () => {});
    } catch (error: unknown) {
      assert.ok(error instanceof Error);
      failure = error as Error & { notStarted?: boolean };
    }
    return { response, failure, rpcFrames, executions };
  };

  const successfulNative = await runNativeRpc(first.job.id, native.code);
  assert.equal(successfulNative.failure, undefined);
  assert.equal(successfulNative.rpcFrames.length, 1);
  assert.equal(successfulNative.executions.length, 1);
  const successfulRpc = JSON.parse(
    successfulNative.rpcFrames[0]!.toString("utf8")
  ) as {
    readonly id: string;
    readonly method: string;
    readonly params: {
      readonly name: string;
      readonly arguments: {
        readonly code: string;
        readonly persistent: boolean;
      };
    };
  };
  assert.equal(successfulRpc.id, first.job.id);
  assert.equal(successfulRpc.method, "tools/call");
  assert.equal(successfulRpc.params.name, "execute_python");
  assert.equal(successfulRpc.params.arguments.code, native.code);
  assert.equal(successfulRpc.params.arguments.persistent, false);
  assert.equal(hash(successfulRpc.params.arguments.code), native.wireHash);
  const decoded = decodeNativeExecution(successfulNative.response!, {
    sourceHash: native.sourceHash,
    pid: successfulNative.executions[0]!.pythonPid,
    document,
  });
  assert.equal(decoded.kind, "completed");
  if (decoded.kind !== "completed")
    assert.fail("Native fixture did not complete");
  const decodedResult = decoded.result;
  if (
    decodedResult === null ||
    typeof decodedResult !== "object" ||
    Array.isArray(decodedResult)
  )
    assert.fail("Native fixture did not return its execution receipt");
  if (!("returnValue" in decodedResult) || !("stdout" in decodedResult))
    assert.fail("Native fixture receipt omitted execution fields");
  assert.equal(decodedResult["returnValue"], null);
  const nativeStdout = decodedResult["stdout"];
  if (typeof nativeStdout !== "string")
    assert.fail("Native fixture receipt omitted stdout");
  const nativeResult = JSON.parse(nativeStdout) as JointPlanarResult;
  assert.equal(nativeResult.type, "planar");
  assert.deepEqual(nativeResult.occurrencePaths, ["Root:1", "Root:2"]);
  assert.deepEqual(nativeResult.motion, {
    rotationRad: 0.1,
    primarySlideMm: 2,
    secondarySlideMm: 3,
  });
  assert.deepEqual(successfulNative.executions[0]!.jointEvidence[0], {
    type: "adsk::fusion::PlanarJointMotion",
    anchorToken: "joint-point",
    occurrenceTokens: ["base-occurrence", "carriage-occurrence"],
    pointOwner: "Root",
    normalAxisToken: "normal-axis",
    normalAxisOwner: "Root",
    primaryAxisToken: "primary-axis",
    primaryAxisOwner: "Root",
    poses: [
      [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 2, 3, 4, 1],
      [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 2, 3, 4, 1],
    ],
  });

  const second = await execute("planar-wire-unknown");
  assert.equal(second.job.id, "joint-planar-job-unknown");
  assert.equal(callerFrames.length, 2);
  assert.equal(callerRequests.length, 2);
  const secondNative = preparePinnedPython(
    second.request.code,
    second.request.document,
    second.request.resultMode,
    second.request.activateDocument,
    second.request.documentBinding,
    [],
    second.typeCheckPrelude
  );
  const unknownNative = await runNativeRpc(
    second.job.id,
    secondNative.code,
    true
  );
  assert.equal(unknownNative.failure?.notStarted, false);
  assert.equal(unknownNative.rpcFrames.length, 1);
  assert.equal(unknownNative.executions.length, 1);
  assert.equal(
    (
      JSON.parse(unknownNative.rpcFrames[0]!.toString("utf8")) as {
        readonly id: string;
      }
    ).id,
    second.job.id
  );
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
