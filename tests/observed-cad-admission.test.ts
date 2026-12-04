import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import * as fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFile, spawnSync } from "node:child_process";
import { promisify } from "node:util";
import test from "node:test";
import {
  decodeExecuteRequest,
  hostOperationRequestId,
  type BrokerPort,
  type BrokerSnapshot,
  type ExecuteRequest,
  type JobView,
  type OperationRequest,
} from "../src/contracts";
import {
  createCadRuntime,
  loadPackagedCadMethodModules,
} from "../src/cad/compiler";
import { cadObservedChildRequestId } from "../src/cad/observed-advance";
import { createCadObservationJournal } from "../src/cad/observed-journal";
import type { CadObservedRoot } from "../src/cad/observed-advance";
import { cadMethod as entityAttributeGetMethod } from "../src/cad/methods/entity-attribute-get";
import { createCadObservedAliasPlanner } from "../src/cad/observed-alias-planner";
import { cadMethod as entityStatsMethod } from "../src/cad/methods/entity-stats";
import type { CadMethodModule } from "../src/cad/types";
import { createBrokerIpcClient } from "../src/ipc/client";
import { listenBrokerIpc } from "../src/ipc/server";
import { createMcpDispatcher } from "../src/mcp/dispatcher";
import { createObservedCadAdmission } from "../src/runtime/observed-cad-admission";
import { createPythonAdmission } from "../src/python";
import { preparePinnedPython } from "../src/runtime/python";

const hash = (value: string): string =>
  createHash("sha256").update(value).digest("hex");
const python =
  process.env["REFERENCE_TEST_PYTHON"] ??
  process.env["FMCAD_REFERENCE_PYTHON"] ??
  process.env["FMCAD_PYTHON"] ??
  "python3";
const entityStatsFixture = path.resolve(
  "tests/fixtures/cad-entity-stats-observed-fake-sdk.py"
);
const executeEntityStatsFixture = (
  code: string
): NonNullable<JobView["result"]> => {
  const result = spawnSync(python, ["-I", "-S", "-B", entityStatsFixture], {
    encoding: "utf8",
    input: `{}\n${code}`,
  });
  assert.ifError(result.error);
  assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`);
  return { stdout: result.stdout.trim(), stderr: "", returnValue: null };
};

const operation: OperationRequest = {
  requestId: "section-view-create",
  operation: "section-view.create",
  data: {
    mode: "create",
    name: "Cut",
    plane: { kind: "plane", name: "Custom Plane" },
    offset: "0 mm",
  },
  document: {
    name: "Owned",
    creationId: "owned",
    fileId: "owned-file",
  },
};

const attributeGetOperation: OperationRequest = {
  ...operation,
  requestId: "attribute-get-body",
  operation: "entity.attribute.get",
  data: {
    ref: { kind: "body", name: "Body" },
    group: "coverage",
    name: "source",
  },
};

const buildId = hash("observed-cad-admission-fixture-build");

interface ActualJointInputCase {
  readonly jointKey: string;
  readonly actualInput: OperationRequest & {
    readonly operation: "joint.inspect";
    readonly data: {
      readonly joint: {
        readonly token: string;
        readonly kind: string;
      };
    };
  };
}

interface ActualJointInputFixture {
  readonly cases: readonly ActualJointInputCase[];
}

const actualJointInputs = JSON.parse(
  fs.readFileSync(
    path.resolve("tests/fixtures/joint-inspect-actual-motion-shapes.json"),
    "utf8"
  )
) as ActualJointInputFixture;

type ObservedAdmission = ReturnType<typeof createObservedCadAdmission>;
type ObservedAdmissionContext = Awaited<
  ReturnType<ObservedAdmission["resolveAdmissionContext"]>
>;

const prepared = (
  root: CadObservedRoot,
  index: number,
  kind: string
): { readonly request: ExecuteRequest; readonly sourceHash: string } => {
  const code = `# ${kind} ${index}\nprint(${JSON.stringify(kind)})\n`;
  return {
    request: {
      requestId: cadObservedChildRequestId(root, index),
      code,
      document: root.input.document,
      resultMode: "capture",
    },
    sourceHash: hash(code),
  };
};

const method: CadMethodModule = {
  operation: "section-view.create",
  roots: [],
  conditions: {},
  definitions: [],
  sources: [],
  buildWrapper: () => "pass\n",
  createObservedPlanner: ({ build }) =>
    createCadObservedAliasPlanner({
      build,
      reference: (root) => {
        assert.deepEqual(root.input.data, operation.data);
        return (root.input.data as { plane: OperationRequest["data"] }).plane;
      },
      expectedKind: () => "plane",
      observation: (root, names, previous, index) => {
        assert.deepEqual(names, ["Custom Plane"]);
        assert.deepEqual(previous, {});
        return prepared(root, index, "alias-observation");
      },
      execution: (root, snapshot, queries, index) => {
        assert.deepEqual(snapshot, { "Custom Plane": null });
        assert.deepEqual(queries, []);
        return prepared(root, index, "section-view-execution");
      },
    }),
};

const methodOwnedOperation: OperationRequest = {
  ...operation,
  requestId: "method-owned-continuation",
  operation: "fixture.method-owned-continuation",
  data: { motionType: "rotate" },
};

const methodOwnedObservation: NonNullable<JobView["result"]> = {
  stdout: JSON.stringify({ motionType: "rotate" }),
  stderr: "",
  returnValue: null,
};

const methodOwnedMethod: CadMethodModule = {
  operation: methodOwnedOperation.operation,
  roots: [],
  conditions: {},
  definitions: [],
  sources: [],
  buildWrapper: () => "pass\n",
  createObservedPlanner: ({ build }) => ({
    currentBuildId: () => build.currentBuildId(),
    withBuild: (expected, admit) => build.withBuild(expected, admit),
    next: (root, observations) => {
      assert.equal(root.input.operation, methodOwnedOperation.operation);
      if (observations.length === 0)
        return {
          kind: "observe",
          prepared: prepared(root, 0, "method-owned-observation"),
        };
      assert.deepEqual(observations, [methodOwnedObservation]);
      return {
        kind: "execute",
        prepared: prepared(root, 1, "method-owned-execution"),
      };
    },
  }),
};

test("public joint.inspect dispatches through the registered observed planner", async () => {
  const jointInspectMethod = loadPackagedCadMethodModules().find(
    ({ operation: id }) => id === "joint.inspect"
  );
  assert.ok(jointInspectMethod?.createObservedPlanner);
  const input: OperationRequest = {
    requestId: "joint-inspect-public",
    operation: "joint.inspect",
    data: { joint: { token: "joint-revolute", kind: "Joint" } },
    document: {
      name: "Observed joint",
      creationId: "joint-inspect-owned",
    },
  };
  assert.throws(
    () =>
      createCadRuntime({
        sourceRoot: process.cwd(),
        methods: [jointInspectMethod],
      }).prepare({
        operation: input.operation,
        data: input.data,
        document: input.document,
      }),
    /joint\.inspect requires the observed public CAD admission path/
  );
  const f = await fixture([jointInspectMethod]);
  try {
    const clientId = "joint-inspect-public-client";
    const dispatch = createMcpDispatcher(
      f.client,
      clientId,
      { execute: async () => assert.fail("Unexpected coordinator request") },
      f.client
    );
    const rootId = rootRequestId(clientId, input);
    const submitted = await dispatch({
      jsonrpc: "2.0",
      id: 1,
      method: "tools/call",
      params: { name: "execute_cad", arguments: input },
    });
    assert.ok(submitted && "result" in submitted);
    assert.equal(f.broker.requests.length, 1);
    const observationRequest = f.broker.requests[0]!.request;
    assert.equal(
      observationRequest.requestId,
      cadObservedChildRequestId({ clientId, requestId: rootId }, 0)
    );
    assert.deepEqual(observationRequest.document, input.document);
    assert.equal(observationRequest.resultMode, "none");
    assert.equal(observationRequest.activateDocument, false);
    assert.equal(observationRequest.documentBinding, "__swarm_document__");
    assert.match(
      observationRequest.code,
      /def _joint_inspect_observe_motion_type\(/
    );
    assert.doesNotMatch(
      observationRequest.code,
      /def _joint_inspect_observe_rotation\(/
    );
    assert.doesNotMatch(
      observationRequest.code,
      /def _joint_inspect_observe_slide\(/
    );
    const nativeObservation = f.nativePayloads[0]!;
    assert.equal(nativeObservation.sourceHash, hash(observationRequest.code));
    assert.equal(nativeObservation.wireHash, hash(nativeObservation.code));
    assert.ok(
      nativeObservation.code.includes(JSON.stringify(observationRequest.code))
    );
    assert.ok(nativeObservation.code.includes('"swarmSourceHash":'));
    f.broker.setSucceeded(clientId, observationRequest.requestId, {
      stdout: JSON.stringify({
        document: input.document,
        observation: { motionType: "RigidJointMotion" },
      }),
      stderr: "",
      returnValue: null,
    });

    const continued = await dispatch({
      jsonrpc: "2.0",
      id: 2,
      method: "tools/call",
      params: { name: "get_request", arguments: { requestId: rootId } },
    });
    assert.ok(continued && "result" in continued);
    assert.equal(f.broker.requests.length, 2);
    const executionRequest = f.broker.requests[1]!.request;
    assert.equal(
      executionRequest.requestId,
      cadObservedChildRequestId({ clientId, requestId: rootId }, 1)
    );
    assert.match(executionRequest.code, /def _joint_inspect_base\(/);
    assert.doesNotMatch(
      executionRequest.code,
      /rotationValue|slideValue|rotationLimits|slideLimits/
    );
    const nativeExecution = f.nativePayloads[1]!;
    assert.equal(nativeExecution.sourceHash, hash(executionRequest.code));
    assert.equal(nativeExecution.wireHash, hash(nativeExecution.code));
    assert.ok(
      nativeExecution.code.includes(JSON.stringify(executionRequest.code))
    );
    f.broker.setSucceeded(clientId, executionRequest.requestId, {
      stdout: JSON.stringify({ result: { motionType: "RigidJointMotion" } }),
      stderr: "",
      returnValue: null,
    });
    const finished = await dispatch({
      jsonrpc: "2.0",
      id: 3,
      method: "tools/call",
      params: { name: "get_request", arguments: { requestId: rootId } },
    });
    assert.ok(finished && "result" in finished);
    assert.equal(f.broker.requests.length, 2);
    assert.equal((await f.client.get(clientId, rootId)).state, "succeeded");
  } finally {
    await f.close();
  }
});

test("public MCP→IPC joint.inspect admits the actual raw-readback input with host-only typing", async () => {
  const jointInspectMethod = loadPackagedCadMethodModules().find(
    ({ operation: id }) => id === "joint.inspect"
  );
  assert.ok(jointInspectMethod?.createObservedPlanner);
  const input = actualJointInputs.cases[0]!.actualInput;
  const f = await fixture([jointInspectMethod]);
  try {
    const clientId = "joint-inspect-actual-public-client";
    const rootId = rootRequestId(clientId, input);
    const dispatch = createMcpDispatcher(
      f.client,
      clientId,
      { execute: async () => assert.fail("Unexpected coordinator request") },
      f.client
    );
    const submitted = await dispatch({
      jsonrpc: "2.0",
      id: 1,
      method: "tools/call",
      params: { name: "execute_cad", arguments: input },
    });

    assert.ok(submitted && "result" in submitted);
    assert.equal(f.broker.requests.length, 1);
    assert.deepEqual(f.admissionOrder.slice(0, 2), [
      "decodeExecuteRequest",
      "resolveAdmissionContext",
    ]);
    const child = f.broker.requests[0]!.request;
    assert.equal(
      child.requestId,
      cadObservedChildRequestId({ clientId, requestId: rootId }, 0)
    );
    assert.deepEqual(child.document, input.document);
    assert.equal(child.resultMode, "none");
    assert.equal(child.activateDocument, false);
    assert.ok(child.code.includes(input.data.joint.token));
    assert.match(child.code, /def _joint_inspect_observe_motion_type\(/);
    assert.doesNotMatch(
      child.code,
      /Protocol|TYPE_CHECKING|class _CadJointInspect/
    );
    assert.equal(Object.hasOwn(child, "typeCheckPrelude"), false);

    const typeCheckPrelude = f.privateTypeCheckPreludes[0];
    assert.ok(typeCheckPrelude);
    assert.match(typeCheckPrelude, /TYPE_CHECKING/);
    const admissionContext = f.admissionContexts[0];
    assert.ok(admissionContext?.typeCheckPrelude);
    assert.equal(
      admissionContext.inputHash,
      hash(JSON.stringify(decodeExecuteRequest(child)))
    );
    assert.equal(admissionContext.sourceHash, hash(child.code));
    assert.equal(admissionContext.contextHash, hash(typeCheckPrelude));
    assert.equal(f.publicFrames.length, 1);
    assert.match(f.publicFrames[0]!, /"method":"cad-submit"/);
    assert.doesNotMatch(
      f.publicFrames[0]!,
      /Protocol|TYPE_CHECKING|typeCheckPrelude|_CadJointInspect/
    );
    assert.equal(f.nativeAdmissionStatuses[0], "passed");
    const native = f.nativePayloads[0]!;
    assert.equal(native.sourceHash, hash(child.code));
    assert.equal(native.wireHash, hash(native.code));
    assert.doesNotMatch(
      native.code,
      /Protocol|TYPE_CHECKING|_CadJointInspectContext|_CadJointInspectJoint/
    );
    assert.ok(native.code.includes(JSON.stringify(child.code)));
    assert.ok(native.code.includes('"swarmSourceHash":'));
  } finally {
    await f.close();
  }
});

class FakeBroker implements BrokerPort {
  readonly requests: {
    readonly clientId: string;
    readonly request: ExecuteRequest;
  }[] = [];
  readonly jobs = new Map<
    string,
    { readonly clientId: string; readonly job: JobView }
  >();
  readonly admissionContexts = new Map<string, string | undefined>();
  readonly admissionErrors: string[] = [];
  readonly getRequests: string[] = [];
  readonly cancelRequests: string[] = [];
  loseNextSubmitReply = false;
  private getBarrier:
    | {
        readonly requestId: string;
        readonly enter: () => void;
        readonly wait: Promise<void>;
      }
    | undefined;

  constructor(
    private readonly admit: (
      request: ExecuteRequest
    ) => Promise<string | undefined>
  ) {}

  private key = (clientId: string, requestId: string): string =>
    JSON.stringify([clientId, requestId]);

  async submit(clientId: string, request: ExecuteRequest): Promise<JobView> {
    try {
      this.admissionContexts.set(request.requestId, await this.admit(request));
    } catch (error) {
      this.admissionErrors.push(
        error instanceof Error
          ? JSON.stringify({
              message: error.message,
              pythonCheck: (error as Error & { pythonCheck?: unknown })
                .pythonCheck,
            })
          : String(error)
      );
      throw error;
    }
    this.requests.push({ clientId, request });
    const key = this.key(clientId, request.requestId);
    if (this.jobs.has(key))
      throw Object.assign(new Error("Duplicate child request"), {
        code: "DUPLICATE_REQUEST",
      });
    const job: JobView = {
      id: `job-${this.requests.length}`,
      requestId: request.requestId,
      state: "queued",
      sourceHash: hash(request.code),
    };
    this.jobs.set(key, { clientId, job });
    if (this.loseNextSubmitReply) {
      this.loseNextSubmitReply = false;
      throw new Error("Submit reply lost after acceptance");
    }
    return job;
  }

  async get(clientId: string, requestId: string): Promise<JobView> {
    this.getRequests.push(requestId);
    const barrier = this.getBarrier;
    if (barrier?.requestId === requestId) {
      this.getBarrier = undefined;
      barrier.enter();
      await barrier.wait;
    }
    const found = this.jobs.get(this.key(clientId, requestId));
    if (!found)
      throw Object.assign(new Error("NOT_FOUND"), { code: "NOT_FOUND" });
    return found.job;
  }

  async cancel(clientId: string, requestId: string): Promise<JobView> {
    this.cancelRequests.push(requestId);
    const job = await this.get(clientId, requestId);
    if (job.state !== "preparing" && job.state !== "queued") return job;
    const cancelled = { ...job, state: "cancelled" as const };
    this.jobs.set(this.key(clientId, requestId), {
      clientId,
      job: cancelled,
    });
    return cancelled;
  }

  async status(): Promise<BrokerSnapshot> {
    return {
      instanceId: "fake",
      generation: 1,
      paused: false,
      active: null,
      unresolved: 0,
    };
  }

  async control(): Promise<BrokerSnapshot> {
    return this.status();
  }

  setSucceeded(
    clientId: string,
    requestId: string,
    result: JobView["result"] = {
      stdout: JSON.stringify({
        version: 1,
        document: { name: operation.document.name, creationId: "owned" },
        aliases: { "Custom Plane": null },
      }),
      stderr: "",
      returnValue: null,
    }
  ): void {
    const key = this.key(clientId, requestId);
    const found = this.jobs.get(key);
    assert.ok(found);
    this.jobs.set(key, {
      clientId,
      job: { ...found.job, state: "succeeded", result },
    });
  }

  setState(clientId: string, requestId: string, state: JobView["state"]): void {
    const key = this.key(clientId, requestId);
    const current = this.jobs.get(key);
    assert.ok(current);
    this.jobs.set(key, { ...current, job: { ...current.job, state } });
  }

  pauseNextGet(requestId: string): {
    readonly entered: Promise<void>;
    readonly release: () => void;
  } {
    let enter!: () => void;
    let release!: () => void;
    const entered = new Promise<void>((resolve) => {
      enter = resolve;
    });
    const wait = new Promise<void>((resolve) => {
      release = resolve;
    });
    this.getBarrier = { requestId, enter, wait };
    return { entered, release };
  }
}

const fixture = async (methods: readonly CadMethodModule[] = [method]) => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "observed-cad-"));
  const journal = createCadObservationJournal(path.join(directory, "journal"));
  const nativePayloads: ReturnType<typeof preparePinnedPython>[] = [];
  const nativeAdmissionStatuses: string[] = [];
  const privateTypeCheckPreludes: (string | undefined)[] = [];
  const admissionContexts: ObservedAdmissionContext[] = [];
  const admissionContextByRequestId = new Map<
    string,
    ObservedAdmissionContext
  >();
  const admissionOrder: string[] = [];
  const admission = createPythonAdmission({
    typingRoot: path.join(process.cwd(), "runtime/python/typing"),
    pythonExecutable: process.env["FMCAD_PYTHON"] ?? "python3",
  });
  const nativeCodeByRequestId = new Map<string, string>();
  let observed: ObservedAdmission | undefined;
  const currentObserved = (): ObservedAdmission => {
    if (!observed) throw new Error("Observed admission is not initialized");
    return observed;
  };
  const broker = new FakeBroker(async (request) => {
    admissionOrder.push("decodeExecuteRequest");
    const decoded = decodeExecuteRequest(request);
    admissionOrder.push("resolveAdmissionContext");
    const context = await currentObserved().resolveAdmissionContext({
      jobId: "observed-cad-admission-native-test",
      request: decoded,
      hashes: {
        inputHash: hash(JSON.stringify(decoded)),
        sourceHash: hash(decoded.code),
      },
    });
    admissionContexts.push(context);
    admissionContextByRequestId.set(decoded.requestId, context);
    const wrapper = preparePinnedPython(
      decoded.code,
      decoded.document,
      decoded.resultMode,
      decoded.activateDocument,
      decoded.documentBinding,
      [],
      context?.typeCheckPrelude
    );
    nativeCodeByRequestId.set(decoded.requestId, wrapper.code);
    const certificate = await admission.check(
      admission.prepare(wrapper.admissionCode)
    );
    certificate.fence(wrapper.admissionCode);
    nativePayloads.push(wrapper);
    nativeAdmissionStatuses.push(certificate.report.status);
    privateTypeCheckPreludes.push(context?.typeCheckPrelude);
    return context?.typeCheckPrelude;
  });
  const createObserved = () =>
    createObservedCadAdmission({
      sourceRoot: process.cwd(),
      buildId,
      methods,
      journal,
      broker,
      fallback: async () => assert.fail("Unexpected alias-only fallback"),
      assertOwner: () => {},
    });
  observed = createObserved();
  const endpoint = path.join(directory, "broker.sock");
  const server = await listenBrokerIpc(
    endpoint,
    async (message) => {
      if (!observed) throw new Error("Observed admission is not initialized");
      switch (message.method) {
        case "cad-submit":
          return currentObserved().submitOperation(
            message.clientId,
            message.input
          );
        case "get":
          return currentObserved().get(
            message.clientId,
            message.input.requestId
          );
        case "cancel":
          return currentObserved().cancel(
            message.clientId,
            message.input.requestId
          );
        case "submit":
          return assert.fail("Source-free client attempted raw submit");
        case "discover-open-documents":
          return assert.fail("Unexpected application discovery in CAD fixture");
        case "status":
          return broker.status();
        case "control":
          return broker.control();
      }
    },
    { assertOwner: () => {} }
  );
  const publicFrames: string[] = [];
  return {
    broker,
    client: createBrokerIpcClient(endpoint, {
      captureRequestFrame: (frame) => publicFrames.push(frame.toString("utf8")),
    }),
    directory,
    nativeCodeByRequestId,
    publicFrames,
    nativePayloads,
    nativeAdmissionStatuses,
    privateTypeCheckPreludes,
    admissionContexts,
    admissionContextByRequestId,
    admissionOrder,
    journal,
    seedPublicRoot: async (clientId: string, input = operation) => {
      const requestId = rootRequestId(clientId, input);
      await journal.create(
        `public/${JSON.stringify([clientId, requestId])}`,
        JSON.parse(
          JSON.stringify({
            version: 1,
            buildId,
            clientId,
            requestId,
            input,
          })
        )
      );
    },
    reopen: () => {
      observed = createObserved();
    },
    close: async () => {
      await server.close();
      fs.rmSync(directory, { recursive: true });
    },
  };
};

const rootRequestId = (clientId: string, input = operation): string =>
  hostOperationRequestId(clientId, input.requestId);

const hostOnlyTyping =
  /\b(?:TYPE_CHECKING|Protocol|TypeAlias|TypeVar|Generic|TypedDict)\b|^[ \t]*class (?:_CadPinDocument(?:References)?|_CadPinFileDataFile|_CadPinVersionDataFile|_CadPinDocumentT|_CadPinApplicationT|_CadPinDocuments|_CadPinApplication|_CadPinFileIdDocument|_CadPinVersionDocument|_CadDataFile|_CadProducts|_CadDocument|_CadDocuments|_CadApplication|_CadItem(?:Co|Collection)?|_EntityQuantity|CadContext(?:Scope|Root|Design|Proxy|Entities|ProfileSelection|PhysicalName|ProxyName|Name|Token|Profile|Runtime)Interface)\b/m;

const assertNoShippedHostTyping = (
  source: string,
  layer: "Caller" | "Native" | "public IPC frame"
): void => {
  assert.doesNotMatch(source, hostOnlyTyping, `${layer} code`);
};

test("typed IPC advances host-owned observations and reuses the durable public root", async () => {
  const f = await fixture();
  try {
    const clientId = "typed-client";
    const rootId = rootRequestId(clientId);
    const first = await f.client.submitOperation(clientId, operation);
    assert.equal(first.requestId, rootId);
    assert.equal(first.state, "queued");
    assert.equal(f.broker.requests.length, 1);
    const firstRequest = f.broker.requests[0]!.request;
    assert.equal(
      firstRequest.requestId,
      cadObservedChildRequestId(
        {
          clientId,
          requestId: rootId,
        },
        0
      )
    );
    assert.deepEqual(firstRequest.document, operation.document);
    assert.equal(hash(firstRequest.code), first.sourceHash);

    f.broker.setSucceeded(clientId, firstRequest.requestId);
    f.reopen();
    const second = await f.client.get(clientId, rootId);
    assert.equal(second.requestId, rootId);
    assert.equal(second.state, "queued");
    assert.equal(f.broker.requests.length, 2);
    const secondRequest = f.broker.requests[1]!.request;
    assert.notEqual(secondRequest.requestId, firstRequest.requestId);
    assert.equal(hash(secondRequest.code), second.sourceHash);
    assert.equal(secondRequest.document.name, operation.document.name);
    assert.equal(secondRequest.document.creationId, "owned");

    f.broker.setSucceeded(clientId, secondRequest.requestId, {
      stdout: "created",
      stderr: "",
      returnValue: null,
    });
    assert.equal((await f.client.get(clientId, rootId)).state, "succeeded");
    assert.equal((await f.client.get(clientId, rootId)).state, "succeeded");
    assert.equal(f.broker.requests.length, 2);
  } finally {
    await f.close();
  }
});

test("host composition forwards method-owned observation suffixes to generic planners", async () => {
  const f = await fixture([methodOwnedMethod]);
  try {
    const clientId = "method-owned-client";
    const rootId = rootRequestId(clientId, methodOwnedOperation);
    const submitted = await f.client.submitOperation(
      clientId,
      methodOwnedOperation
    );
    assert.equal(submitted.requestId, rootId);
    assert.equal(f.broker.requests.length, 1);
    const observationRequest = f.broker.requests[0]!.request;
    f.broker.setSucceeded(
      clientId,
      observationRequest.requestId,
      methodOwnedObservation
    );

    const continued = await f.client.get(clientId, rootId);
    assert.equal(continued.requestId, rootId);
    assert.equal(continued.state, "queued");
    assert.equal(f.broker.requests.length, 2);
    const executionRequest = f.broker.requests[1]!.request;
    assert.notEqual(executionRequest.requestId, observationRequest.requestId);
    f.broker.setSucceeded(clientId, executionRequest.requestId, {
      stdout: "created",
      stderr: "",
      returnValue: null,
    });

    const finished = await f.client.get(clientId, rootId);
    assert.equal(finished.requestId, rootId);
    assert.equal(finished.state, "succeeded");
    assert.equal(f.broker.requests.length, 2);
  } finally {
    await f.close();
  }
});

test("public entity.stats submit/get/cancel advances only its registered CAD method plan", async () => {
  const f = await fixture([entityStatsMethod]);
  try {
    const clientId = "entity-stats-public-client";
    const coordinators = {
      execute: async () => assert.fail("Unexpected coordinator request"),
    };
    const dispatch = createMcpDispatcher(
      f.client,
      clientId,
      coordinators,
      f.client
    );
    const input: OperationRequest = {
      requestId: "entity-stats-public",
      operation: "entity.stats",
      data: {
        kind: "edge",
        filters: { length: { max: "1 mm" } },
        expect: { min: 0 },
        groupBy: ["body", "geometry"],
      },
      document: {
        name: "Observed entity stats",
        creationId: "fake-edge-document",
      },
    };
    const rootId = rootRequestId(clientId, input);
    const submitted = await dispatch({
      jsonrpc: "2.0",
      id: 1,
      method: "tools/call",
      params: { name: "execute_cad", arguments: input },
    });
    assert.ok(submitted && "result" in submitted);
    assert.equal(f.broker.requests.length, 1);
    assert.equal(f.publicFrames.length, 1);
    assert.doesNotMatch(
      f.publicFrames[0]!,
      /typeCheckPrelude|CadContextInterface|Protocol/
    );
    const queryRequest = f.broker.requests[0]!.request;
    const assertNoLeakedPrivatePrelude = (
      request: ExecuteRequest
    ): string | undefined => {
      assert.equal(f.broker.admissionContexts.has(request.requestId), true);
      const prelude = f.broker.admissionContexts.get(request.requestId);
      if (prelude !== undefined)
        assert.equal(request.code.includes(prelude), false);
      assert.equal(Object.hasOwn(request, "typeCheckPrelude"), false);
      return prelude;
    };
    assertNoLeakedPrivatePrelude(queryRequest);
    assert.equal(
      queryRequest.requestId,
      cadObservedChildRequestId({ clientId, requestId: rootId }, 0)
    );
    assert.deepEqual(queryRequest.document, input.document);
    assert.match(queryRequest.code, /_reference_query_query_for_plan/);
    assert.doesNotMatch(queryRequest.code, /def _entity_query\(/);
    assert.equal(
      f.broker.jobs.get(JSON.stringify([clientId, queryRequest.requestId]))?.job
        .sourceHash,
      hash(queryRequest.code)
    );
    f.broker.setSucceeded(
      clientId,
      queryRequest.requestId,
      executeEntityStatsFixture(queryRequest.code)
    );

    const continued = await dispatch({
      jsonrpc: "2.0",
      id: 2,
      method: "tools/call",
      params: { name: "get_request", arguments: { requestId: rootId } },
    });
    assert.ok(
      continued && "result" in continued,
      JSON.stringify({
        continued,
        admissionErrors: f.broker.admissionErrors,
      })
    );
    assert.equal(f.broker.requests.length, 2);
    const geometryRequest = f.broker.requests[1]!.request;
    assertNoLeakedPrivatePrelude(geometryRequest);
    assert.equal(
      geometryRequest.requestId,
      cadObservedChildRequestId({ clientId, requestId: rootId }, 1)
    );
    assert.match(
      geometryRequest.code,
      /def _cad_entity_arc_geometry_snapshot\(/
    );
    assert.doesNotMatch(
      geometryRequest.code,
      /def _cad_entity_line_geometry_snapshot\(/
    );
    assert.doesNotMatch(geometryRequest.code, /def _entity_statistics\(/);
    f.broker.setSucceeded(
      clientId,
      geometryRequest.requestId,
      executeEntityStatsFixture(geometryRequest.code)
    );

    const finalQueued = await dispatch({
      jsonrpc: "2.0",
      id: 3,
      method: "tools/call",
      params: { name: "get_request", arguments: { requestId: rootId } },
    });
    assert.ok(
      finalQueued && "result" in finalQueued,
      JSON.stringify({
        finalQueued,
        admissionErrors: f.broker.admissionErrors,
        requestIds: f.broker.requests.map(({ request }) => request.requestId),
      })
    );
    assert.equal(f.broker.requests.length, 3);
    const finalRequest = f.broker.requests[2]!.request;
    assert.ok(assertNoLeakedPrivatePrelude(finalRequest));
    assert.equal(
      finalRequest.requestId,
      cadObservedChildRequestId({ clientId, requestId: rootId }, 2)
    );
    assert.match(finalRequest.code, /_entity_stats_build_observed_edge_result/);
    assert.doesNotMatch(finalRequest.code, /def _entity_query\(/);
    f.broker.setSucceeded(
      clientId,
      finalRequest.requestId,
      executeEntityStatsFixture(finalRequest.code)
    );
    const finished = await dispatch({
      jsonrpc: "2.0",
      id: 4,
      method: "tools/call",
      params: { name: "get_request", arguments: { requestId: rootId } },
    });
    assert.ok(finished && "result" in finished);
    assert.equal(f.broker.requests.length, 3);
    assert.equal((await f.client.get(clientId, rootId)).state, "succeeded");
    for (const { request } of f.broker.requests.slice(0, 3)) {
      assertNoShippedHostTyping(request.code, "Caller");
      const nativeCode = f.nativeCodeByRequestId.get(request.requestId);
      assert.ok(nativeCode);
      assertNoShippedHostTyping(nativeCode, "Native");
    }
    for (const frame of f.publicFrames)
      assertNoShippedHostTyping(frame, "public IPC frame");

    const cancelInput = { ...input, requestId: "entity-stats-cancel" };
    const cancelRootId = rootRequestId(clientId, cancelInput);
    const cancelSubmitted = await f.client.submitOperation(
      clientId,
      cancelInput
    );
    assert.equal(cancelSubmitted.requestId, cancelRootId);
    assert.equal(f.broker.requests.length, 4);
    const cancelChild = f.broker.requests[3]!.request;
    const cancelled = await dispatch({
      jsonrpc: "2.0",
      id: 5,
      method: "tools/call",
      params: {
        name: "cancel_request",
        arguments: { requestId: cancelRootId },
      },
    });
    assert.ok(cancelled && "result" in cancelled);
    assert.equal(f.broker.requests.length, 4);
    assert.equal(
      f.broker.jobs.get(JSON.stringify([clientId, cancelChild.requestId]))?.job
        .state,
      "cancelled"
    );
  } finally {
    await f.close();
  }
});

test("public entity.stats body dispatch advances query, shape, and final plans", async () => {
  const f = await fixture([entityStatsMethod]);
  try {
    const clientId = "entity-stats-body-public-client";
    const input: OperationRequest = {
      requestId: "entity-stats-body-public",
      operation: "entity.stats",
      data: { kind: "body" },
      document: {
        name: "Observed entity stats",
        creationId: "fake-edge-document",
      },
    };
    const rootId = rootRequestId(clientId, input);
    const dispatch = createMcpDispatcher(
      f.client,
      clientId,
      { execute: async () => assert.fail("Unexpected coordinator request") },
      f.client
    );
    const submitted = await dispatch({
      jsonrpc: "2.0",
      id: 1,
      method: "tools/call",
      params: { name: "execute_cad", arguments: input },
    });
    assert.ok(submitted && "result" in submitted);
    assert.equal(f.broker.requests.length, 1);
    const queryRequest = f.broker.requests[0]!.request;
    assert.equal(
      queryRequest.requestId,
      cadObservedChildRequestId({ clientId, requestId: rootId }, 0)
    );
    assert.match(queryRequest.code, /def _reference_query_candidates_body\(/);
    assert.doesNotMatch(
      queryRequest.code,
      /def _cad_entity_native_body_snapshot\(/
    );
    assert.doesNotMatch(queryRequest.code, /def _entity_query\(/);
    assert.equal(
      f.broker.jobs.get(JSON.stringify([clientId, queryRequest.requestId]))?.job
        .sourceHash,
      hash(queryRequest.code)
    );
    f.broker.setSucceeded(
      clientId,
      queryRequest.requestId,
      executeEntityStatsFixture(queryRequest.code)
    );

    const shapeQueued = await dispatch({
      jsonrpc: "2.0",
      id: 2,
      method: "tools/call",
      params: { name: "get_request", arguments: { requestId: rootId } },
    });
    assert.ok(shapeQueued && "result" in shapeQueued);
    assert.equal(f.broker.requests.length, 2);
    const shapeRequest = f.broker.requests[1]!.request;
    assert.equal(
      shapeRequest.requestId,
      cadObservedChildRequestId({ clientId, requestId: rootId }, 1)
    );
    assert.match(shapeRequest.code, /def _cad_entity_native_body_snapshot\(/);
    assert.match(
      shapeRequest.code,
      /def _entity_stats_assert_observed_bodies\(/
    );
    assert.doesNotMatch(shapeRequest.code, /def _entity_query\(/);
    assert.equal(
      f.broker.jobs.get(JSON.stringify([clientId, shapeRequest.requestId]))?.job
        .sourceHash,
      hash(shapeRequest.code)
    );
    f.broker.setSucceeded(
      clientId,
      shapeRequest.requestId,
      executeEntityStatsFixture(shapeRequest.code)
    );

    const finalQueued = await dispatch({
      jsonrpc: "2.0",
      id: 3,
      method: "tools/call",
      params: { name: "get_request", arguments: { requestId: rootId } },
    });
    assert.ok(finalQueued && "result" in finalQueued);
    assert.equal(f.broker.requests.length, 3);
    const finalRequest = f.broker.requests[2]!.request;
    assert.equal(
      finalRequest.requestId,
      cadObservedChildRequestId({ clientId, requestId: rootId }, 2)
    );
    assert.match(finalRequest.code, /def _entity_stats_build_body_result\(/);
    assert.match(finalRequest.code, /def _entity_stat_area\(/);
    assert.match(finalRequest.code, /def _entity_stat_volume\(/);
    assert.doesNotMatch(finalRequest.code, /def _entity_query\(/);
    assert.equal(
      f.broker.jobs.get(JSON.stringify([clientId, finalRequest.requestId]))?.job
        .sourceHash,
      hash(finalRequest.code)
    );
    f.broker.setSucceeded(
      clientId,
      finalRequest.requestId,
      executeEntityStatsFixture(finalRequest.code)
    );
    const finished = await dispatch({
      jsonrpc: "2.0",
      id: 4,
      method: "tools/call",
      params: { name: "get_request", arguments: { requestId: rootId } },
    });
    assert.ok(finished && "result" in finished);
    assert.equal((await f.client.get(clientId, rootId)).state, "succeeded");
    assert.equal(f.broker.requests.length, 3);
  } finally {
    await f.close();
  }
});

test("public entity.stats UNKNOWN submit and changed root identity never replay", async () => {
  const f = await fixture([entityStatsMethod]);
  try {
    const clientId = "entity-stats-unknown-client";
    const input: OperationRequest = {
      requestId: "entity-stats-unknown",
      operation: "entity.stats",
      data: { kind: "edge", expect: { min: 0 } },
      document: {
        name: "Observed entity stats",
        creationId: "fake-edge-document",
      },
    };
    const rootId = rootRequestId(clientId, input);
    f.broker.loseNextSubmitReply = true;
    const first = await f.client.submitOperation(clientId, input);
    assert.equal(first.requestId, rootId);
    assert.equal(first.state, "needs_reconciliation");
    assert.equal(f.broker.requests.length, 1);
    const repeated = await f.client.submitOperation(clientId, input);
    assert.equal(repeated.state, "needs_reconciliation");
    assert.equal(f.broker.requests.length, 1);
    await assert.rejects(f.client.get("another-client", rootId), {
      code: "NOT_FOUND",
    });
    await assert.rejects(
      f.client.submitOperation(clientId, {
        ...input,
        document: { ...input.document, creationId: "changed-document" },
      }),
      { code: "CAD_OBSERVATION_CONFLICT" }
    );
    assert.equal(f.broker.requests.length, 1);
  } finally {
    await f.close();
  }
});

test("public entity.attribute.get submits, advances, and cancels its own alias observation", async () => {
  const f = await fixture([entityAttributeGetMethod]);
  try {
    const clientId = "attribute-get-client";
    const rootId = rootRequestId(clientId, attributeGetOperation);
    const submitted = await f.client.submitOperation(
      clientId,
      attributeGetOperation
    );
    assert.equal(submitted.requestId, rootId);
    assert.equal(f.broker.requests.length, 1);
    const observationRequest = f.broker.requests[0]!.request;
    assert.equal(
      observationRequest.requestId,
      cadObservedChildRequestId({ clientId, requestId: rootId }, 0)
    );
    assert.match(
      observationRequest.code,
      /_cad_alias_snapshot\(ctx\.root, "Body"\)/
    );

    f.broker.setSucceeded(clientId, observationRequest.requestId, {
      stdout: JSON.stringify({
        version: 1,
        document: {
          name: attributeGetOperation.document.name,
          creationId: attributeGetOperation.document.creationId,
        },
        aliases: { Body: null },
      }),
      stderr: "",
      returnValue: null,
    });
    const advanced = await f.client.get(clientId, rootId);
    assert.equal(advanced.requestId, rootId);
    assert.equal(advanced.state, "queued");
    assert.equal(f.broker.requests.length, 2);
    const executionRequest = f.broker.requests[1]!.request;
    assert.equal(
      executionRequest.requestId,
      cadObservedChildRequestId({ clientId, requestId: rootId }, 1)
    );
    assert.match(
      executionRequest.code,
      /def entity_attribute_get_body_named\(/
    );
    assert.match(
      executionRequest.code,
      /result = entity_attribute_get_body_named\(ctx, "Body", "coverage", "source"\)/
    );
    assert.match(
      executionRequest.code,
      /_cad_alias_assert_absent\(ctx\.root, "Body"\)/
    );
    const aliasGuard = '_cad_alias_assert_absent(ctx.root, "Body")';
    assert.equal(executionRequest.code.split(aliasGuard).length - 1, 2);
    assert.doesNotMatch(
      executionRequest.code,
      /class _CadQueryContext|def _entity_query\(|def entity_attribute_get\(|def _attr_operation_data\(|def _attr_get_result\(|def _attr_get_named\(|def _attr_get_group\(|def itemsByGroup\(|entity_attribute_set/
    );

    f.broker.setSucceeded(clientId, executionRequest.requestId, {
      stdout: JSON.stringify({ operation: "entity.attribute.get", count: 1 }),
      stderr: "",
      returnValue: null,
    });
    const finished = await f.client.get(clientId, rootId);
    assert.equal(finished.requestId, rootId);
    assert.equal(finished.state, "succeeded");

    const cancelInput = {
      ...attributeGetOperation,
      requestId: "attribute-get-cancel",
    };
    const cancelRootId = rootRequestId(clientId, cancelInput);
    await f.client.submitOperation(clientId, cancelInput);
    const cancelChild = f.broker.requests.at(-1)!.request;
    const cancelled = await f.client.cancel(clientId, cancelRootId);
    assert.equal(cancelled.requestId, cancelRootId);
    assert.equal(cancelled.state, "cancelled");
    assert.equal(cancelled.sourceHash, hash(cancelChild.code));
  } finally {
    await f.close();
  }
});

test("MCP IPC binds BODY type declarations to the observed admission context", async () => {
  const f = await fixture([entityAttributeGetMethod]);
  try {
    const clientId = "mcp-attribute-get-client";
    const input = {
      ...attributeGetOperation,
      requestId: "mcp-attribute-get-prelude",
    };
    const dispatch = createMcpDispatcher(
      f.client,
      clientId,
      { execute: async () => assert.fail("Unexpected coordinator request") },
      f.client
    );
    const submitted = await dispatch({
      jsonrpc: "2.0",
      id: 1,
      method: "tools/call",
      params: {
        name: "execute_cad",
        arguments: input,
      },
    });
    assert.ok(submitted && "result" in submitted, JSON.stringify(submitted));
    const rootId = rootRequestId(clientId, input);
    const observationRequest = f.broker.requests[0]!.request;
    f.broker.setSucceeded(clientId, observationRequest.requestId, {
      stdout: JSON.stringify({
        version: 1,
        document: {
          name: input.document.name,
          creationId: input.document.creationId,
        },
        aliases: { Body: null },
      }),
      stderr: "",
      returnValue: null,
    });
    const advanced = await dispatch({
      jsonrpc: "2.0",
      id: 2,
      method: "tools/call",
      params: {
        name: "get_request",
        arguments: { requestId: rootId },
      },
    });
    assert.ok(advanced && "result" in advanced);
    assert.equal(f.broker.requests.length, 2);

    const executionRequest = f.broker.requests[1]!.request;
    const context = f.admissionContextByRequestId.get(
      executionRequest.requestId
    );
    assert.ok(context?.typeCheckPrelude, JSON.stringify(context));
    assert.match(context.typeCheckPrelude, /_CadProducts/);
    assert.match(context.typeCheckPrelude, /_AttributeCollection/);
    assert.doesNotMatch(
      context.typeCheckPrelude,
      /_CadPinDocumentReferences|_CadPinDocument/
    );
    assert.equal(executionRequest.activateDocument, false);
    assert.equal(executionRequest.documentBinding, "__swarm_document__");
    assert.doesNotMatch(
      executionRequest.code,
      /from typing import TYPE_CHECKING|class _CadPinDocumentReferences|class _CadPinDocument|class _CadProducts|class _AttributeCollection/
    );
  } finally {
    await f.close();
  }
});

test("MCP and CLI continue the same source-free public operation through typed IPC", async () => {
  const f = await fixture();
  try {
    const coordinators = {
      execute: async () => assert.fail("Unexpected coordinator request"),
    };
    const clientId = "mcp-client";
    const dispatch = createMcpDispatcher(
      f.client,
      clientId,
      coordinators,
      f.client
    );
    const submitted = await dispatch({
      jsonrpc: "2.0",
      id: 1,
      method: "tools/call",
      params: {
        name: "execute_cad",
        arguments: { ...operation, requestId: "mcp-section-view" },
      },
    });
    assert.ok(submitted && "result" in submitted);
    const mcpRootId = rootRequestId(clientId, {
      ...operation,
      requestId: "mcp-section-view",
    });
    const mcpFirst = f.broker.requests.at(-1)!.request;
    assert.equal(
      mcpFirst.requestId,
      cadObservedChildRequestId(
        {
          clientId,
          requestId: mcpRootId,
        },
        0
      )
    );
    f.broker.setSucceeded(clientId, mcpFirst.requestId);
    const polled = await dispatch({
      jsonrpc: "2.0",
      id: 2,
      method: "tools/call",
      params: {
        name: "get_request",
        arguments: { requestId: mcpRootId },
      },
    });
    assert.ok(polled && "result" in polled);
    assert.equal(f.broker.requests.length, 2);

    const cliInput = { ...operation, requestId: "cli-section-view" };
    const inputFile = path.join(f.directory, "cli-operation.json");
    fs.writeFileSync(inputFile, JSON.stringify(cliInput));
    const cliPath = path.resolve(__dirname, "../../dist/cli/index.js");
    const exec = promisify(execFile);
    const cliClientId = `fs-cli:${process.getuid?.() ?? "local"}`;
    const cliSubmitted = await exec(
      process.execPath,
      [cliPath, "cad", inputFile, "--directory", f.directory],
      { encoding: "utf8", timeout: 8000 }
    );
    const cliRootId = rootRequestId(cliClientId, cliInput);
    assert.equal(JSON.parse(cliSubmitted.stdout).requestId, cliRootId);
    const cliFirst = f.broker.requests.at(-1)!.request;
    assert.equal(
      cliFirst.requestId,
      cadObservedChildRequestId(
        {
          clientId: cliClientId,
          requestId: cliRootId,
        },
        0
      )
    );
    f.broker.setSucceeded(cliClientId, cliFirst.requestId);
    const cliGet = await exec(
      process.execPath,
      [cliPath, "get", cliRootId, "--directory", f.directory],
      { encoding: "utf8", timeout: 8000 }
    );
    assert.equal(JSON.parse(cliGet.stdout).requestId, cliRootId);
    assert.equal(f.broker.requests.length, 4);
  } finally {
    await f.close();
  }
});

test("cancel maps a public root to its current child and preserves public identity", async () => {
  const f = await fixture();
  try {
    const clientId = "cancel-client";
    const rootId = rootRequestId(clientId);
    await f.client.submitOperation(clientId, operation);
    assert.equal(f.broker.requests.length, 1);
    const childRequest = f.broker.requests[0]!.request;

    const cancelled = await f.client.cancel(clientId, rootId);
    assert.equal(cancelled.requestId, rootId);
    assert.equal(cancelled.state, "cancelled");
    assert.equal(cancelled.sourceHash, hash(childRequest.code));
    assert.equal(f.broker.requests.length, 1);
    assert.equal((await f.client.get(clientId, rootId)).state, "cancelled");
  } finally {
    await f.close();
  }
});

test("lost child submit reply remains UNKNOWN and never resubmits; root ownership is scoped", async () => {
  const f = await fixture();
  try {
    const clientId = "owner-a";
    const rootId = rootRequestId(clientId);
    f.broker.loseNextSubmitReply = true;
    const first = await f.client.submitOperation(clientId, operation);
    assert.equal(first.requestId, rootId);
    assert.equal(first.state, "needs_reconciliation");
    assert.equal(f.broker.requests.length, 1);
    const childId = f.broker.requests[0]!.request.requestId;
    assert.equal(
      childId,
      cadObservedChildRequestId({ clientId, requestId: rootId }, 0)
    );

    const repeated = await f.client.submitOperation(clientId, operation);
    assert.equal(repeated.state, "needs_reconciliation");
    assert.equal(
      (await f.client.get(clientId, rootId)).state,
      "needs_reconciliation"
    );
    assert.equal(f.broker.requests.length, 1);
    await assert.rejects(f.client.get("owner-b", rootId), {
      code: "NOT_FOUND",
    });
    const stored = f.broker.jobs.get(JSON.stringify([clientId, childId]));
    assert.ok(stored);
    f.broker.jobs.set(JSON.stringify([clientId, childId]), {
      ...stored,
      job: { ...stored.job, sourceHash: hash("foreign-source") },
    });
    await assert.rejects(f.client.get(clientId, rootId), {
      code: "CAD_OBSERVATION_CONFLICT",
    });
    await assert.rejects(
      f.client.submitOperation(clientId, {
        ...operation,
        data: {
          mode: "create",
          name: "Cut",
          plane: { kind: "plane", name: "Custom Plane" },
          offset: "0 mm",
          snapshot: { "Custom Plane": null },
        },
      }),
      { code: "CAD_OBSERVATION_CONFLICT" }
    );
    assert.equal(f.broker.requests.length, 1);
    assert.throws(
      () =>
        f.client.submitOperation(clientId, {
          ...operation,
          typeCheckPrelude: "from typing import Any",
        } as unknown as OperationRequest),
      { name: "TypeError" }
    );
    assert.equal(f.broker.requests.length, 1);
  } finally {
    await f.close();
  }
});

test("root cancellation stays durable after a succeeded observation without exposing its result", async () => {
  const f = await fixture();
  try {
    const clientId = "cancel-observed-client";
    const rootId = rootRequestId(clientId);
    await f.client.submitOperation(clientId, operation);
    const observation = f.broker.requests[0]!.request;
    f.broker.setSucceeded(clientId, observation.requestId, {
      stdout: JSON.stringify({ privateAlias: "do-not-project" }),
      stderr: "",
      returnValue: null,
    });
    f.reopen();

    const cancelled = await f.client.cancel(clientId, rootId);

    assert.equal(cancelled.requestId, rootId);
    assert.equal(cancelled.state, "cancelled");
    assert.equal(cancelled.result, undefined);
    assert.match(cancelled.error?.message ?? "", /child has completed/i);
    assert.ok(!JSON.stringify(cancelled).includes("do-not-project"));
    assert.deepEqual(f.broker.cancelRequests, [observation.requestId]);
    assert.equal(f.broker.requests.length, 1);
    assert.equal(
      f.broker.jobs.get(JSON.stringify([clientId, observation.requestId]))?.job
        .state,
      "succeeded"
    );

    f.reopen();
    const afterRestart = await f.client.get(clientId, rootId);
    const repeatedSubmit = await f.client.submitOperation(clientId, operation);
    const repeatedCancel = await f.client.cancel(clientId, rootId);
    for (const result of [afterRestart, repeatedSubmit, repeatedCancel]) {
      assert.equal(result.requestId, rootId);
      assert.equal(result.state, "cancelled");
      assert.equal(result.result, undefined);
      assert.ok(!JSON.stringify(result).includes("do-not-project"));
    }
    assert.equal(f.broker.requests.length, 1);
    assert.equal(
      f.broker.jobs.has(
        JSON.stringify([
          clientId,
          cadObservedChildRequestId({ clientId, requestId: rootId }, 1),
        ])
      ),
      false
    );
  } finally {
    await f.close();
  }
});

test("root cancellation tombstone wins over concurrent get and repeated submit", async () => {
  const f = await fixture();
  try {
    const clientId = "cancel-race-client";
    const rootId = rootRequestId(clientId);
    await f.client.submitOperation(clientId, operation);
    const observation = f.broker.requests[0]!.request;
    f.broker.setSucceeded(clientId, observation.requestId, {
      stdout: JSON.stringify({ privateAlias: "race-secret" }),
      stderr: "",
      returnValue: null,
    });
    const gate = f.broker.pauseNextGet(observation.requestId);
    const cancelling = f.client.cancel(clientId, rootId);
    await gate.entered;
    const getting = f.client.get(clientId, rootId);
    const submitting = f.client.submitOperation(clientId, operation);
    gate.release();

    const cancelled = await cancelling;
    const [got, submitted] = await Promise.all([getting, submitting]);
    for (const result of [cancelled, got, submitted]) {
      assert.equal(result.requestId, rootId);
      assert.equal(result.state, "cancelled");
      assert.equal(result.result, undefined);
      assert.ok(!JSON.stringify(result).includes("race-secret"));
    }
    assert.equal(f.broker.requests.length, 1);
  } finally {
    await f.close();
  }
});

test("root cancellation before the first child is durably terminal", async () => {
  const f = await fixture();
  try {
    const clientId = "cancel-before-child-client";
    const rootId = rootRequestId(clientId);
    await f.seedPublicRoot(clientId);

    const cancelled = await f.client.cancel(clientId, rootId);

    assert.equal(cancelled.requestId, rootId);
    assert.equal(cancelled.state, "cancelled");
    assert.match(cancelled.sourceHash, /^[a-f0-9]{64}$/);
    assert.match(
      cancelled.error?.message ?? "",
      /before a child was admitted/i
    );
    assert.equal(f.broker.requests.length, 0);

    f.reopen();
    const [got, submitted, repeatedCancel] = await Promise.all([
      f.client.get(clientId, rootId),
      f.client.submitOperation(clientId, operation),
      f.client.cancel(clientId, rootId),
    ]);
    for (const result of [got, submitted, repeatedCancel]) {
      assert.equal(result.requestId, rootId);
      assert.equal(result.state, "cancelled");
      assert.equal(result.result, undefined);
    }
    assert.equal(f.broker.requests.length, 0);
  } finally {
    await f.close();
  }
});

test("root cancellation after an accepted observation but before the next child stays terminal", async () => {
  const f = await fixture();
  try {
    const clientId = "cancel-between-observation-and-child-client";
    const rootId = rootRequestId(clientId);
    await f.client.submitOperation(clientId, operation);
    const observation = f.broker.requests[0]!.request;
    f.broker.setSucceeded(clientId, observation.requestId);
    const acceptedObservation = f.broker.jobs.get(
      JSON.stringify([clientId, observation.requestId])
    )!.job.result;
    assert.ok(acceptedObservation);
    await f.journal.create(
      `${JSON.stringify([clientId, rootId])}/0/observation`,
      acceptedObservation
    );
    f.reopen();

    const cancelled = await f.client.cancel(clientId, rootId);

    assert.equal(cancelled.requestId, rootId);
    assert.equal(cancelled.state, "cancelled");
    assert.equal(
      cancelled.error?.message.includes("child has completed"),
      true
    );
    assert.equal(f.broker.requests.length, 1);
    f.reopen();
    assert.equal((await f.client.get(clientId, rootId)).state, "cancelled");
    assert.equal(f.broker.requests.length, 1);
  } finally {
    await f.close();
  }
});

test("cancelling a running observation blocks continuation without claiming the child stopped", async () => {
  const f = await fixture();
  try {
    const clientId = "cancel-running-client";
    const rootId = rootRequestId(clientId);
    await f.client.submitOperation(clientId, operation);
    const observation = f.broker.requests[0]!.request;
    f.broker.setState(clientId, observation.requestId, "running");

    const cancelled = await f.client.cancel(clientId, rootId);

    assert.equal(cancelled.state, "cancelled");
    assert.equal(
      f.broker.jobs.get(JSON.stringify([clientId, observation.requestId]))?.job
        .state,
      "running"
    );
    assert.match(cancelled.error?.message ?? "", /remains running/i);
    assert.match(
      cancelled.error?.message ?? "",
      /does not stop already-dispatched CAD work/i
    );
    assert.equal((await f.client.get(clientId, rootId)).state, "cancelled");
    assert.equal(f.broker.requests.length, 1);
  } finally {
    await f.close();
  }
});

test("the admission fake preserves succeeded, failed, and expired child states", async () => {
  for (const state of ["succeeded", "failed", "expired"] as const) {
    const f = await fixture();
    try {
      const clientId = `terminal-${state}-client`;
      await f.client.submitOperation(clientId, operation);
      const child = f.broker.requests[0]!.request;
      f.broker.setState(clientId, child.requestId, state);

      const cancelled = await f.broker.cancel(clientId, child.requestId);

      assert.equal(cancelled.state, state);
    } finally {
      await f.close();
    }
  }
});

test("cancel with an unknown child receipt after restart never replays the child", async () => {
  const f = await fixture();
  try {
    const clientId = "cancel-unknown-receipt-client";
    const rootId = rootRequestId(clientId);
    f.broker.loseNextSubmitReply = true;
    const submitted = await f.client.submitOperation(clientId, operation);
    assert.equal(submitted.state, "needs_reconciliation");
    assert.equal(f.broker.requests.length, 1);
    const childId = f.broker.requests[0]!.request.requestId;
    f.reopen();

    const cancelled = await f.client.cancel(clientId, rootId);

    assert.equal(cancelled.requestId, rootId);
    assert.equal(cancelled.state, "cancelled");
    assert.deepEqual(f.broker.cancelRequests, [childId]);
    assert.equal(f.broker.requests.length, 1);
  } finally {
    await f.close();
  }
});

test("raw observed child get and cancel are rejected without reaching the broker", async () => {
  const f = await fixture();
  try {
    const clientId = "observed-child-private-client";
    await f.client.submitOperation(clientId, operation);
    const child = f.broker.requests[0]!.request;
    f.broker.setSucceeded(clientId, child.requestId, {
      stdout: JSON.stringify({ privateAlias: "secret-observation" }),
      stderr: "",
      returnValue: null,
    });

    await assert.rejects(f.client.get(clientId, child.requestId), {
      code: "CAD_OBSERVATION_CONFLICT",
    });
    await assert.rejects(f.client.cancel(clientId, child.requestId), {
      code: "CAD_OBSERVATION_CONFLICT",
    });
    await assert.rejects(f.client.get("another-client", child.requestId), {
      code: "CAD_OBSERVATION_CONFLICT",
    });
    assert.deepEqual(f.broker.getRequests, []);
    assert.deepEqual(f.broker.cancelRequests, []);
    assert.equal(f.broker.requests.length, 1);
  } finally {
    await f.close();
  }
});
