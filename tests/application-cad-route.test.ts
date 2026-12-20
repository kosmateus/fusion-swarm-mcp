import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { createBroker } from "../src/broker";
import type {
  ApplicationOperationInvocation,
  ApplicationOperationDispatch,
  ExecutionOutcome,
  ExecutorPort,
  Reconciliation,
} from "../src/broker";
import {
  createBrokerEvidenceStore,
  createSnapshotStore,
} from "../src/broker/store";
import {
  createCadApplicationRuntime,
  isCadApplicationMethodModule,
  loadRegisteredCadMethodModules,
} from "../src/cad";
import {
  hostOperationRequestId,
  type BrokerPort,
  type CoordinatorPort,
  type JsonValue,
} from "../src/contracts";
import { createBrokerIpcClient } from "../src/ipc/client";
import { listenBrokerIpc } from "../src/ipc/server";
import { createMcpDispatcher } from "../src/mcp/dispatcher";
import { createPythonAdmission } from "../src/python";
import type { PythonAdmissionCertificate } from "../src/python";
import { prepareApplicationPython } from "../src/runtime/python";
import { createApplicationCadAdmission } from "../src/runtime/application-cad-admission";

const hash = (value: string | Uint8Array) =>
  createHash("sha256").update(value).digest("hex");

const waitFor = async <T>(
  read: () => Promise<T>,
  predicate: (value: T) => boolean,
  label: string
): Promise<T> => {
  const deadline = Date.now() + 10_000;
  while (Date.now() < deadline) {
    const value = await read();
    if (predicate(value)) return value;
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
  throw new Error(`Timed out waiting for ${label}`);
};

const completed = (result: unknown): ExecutionOutcome => ({
  kind: "completed",
  result: result as JsonValue,
  turn: { kind: "released" },
});

test("execute_cad routes an application method through IPC, strict admission and the broker queue without a document pin", async (t) => {
  const directory = fs.mkdtempSync(
    path.join(os.tmpdir(), "application-cad-route-")
  );
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  const sourceRoot = process.cwd();
  const methods = loadRegisteredCadMethodModules(
    path.join(__dirname, "fixtures/cad-methods")
  );
  const method = methods
    .filter(isCadApplicationMethodModule)
    .find((candidate) => candidate.operation === "fixture.application.route");
  assert.ok(method);
  const runtime = createCadApplicationRuntime({
    sourceRoot,
    methods: [method],
    detachTypeCheckSources: true,
  });
  const typingRoot =
    process.env["FMCAD_TEST_TYPING_ROOT"] ??
    path.join(sourceRoot, "runtime/python/typing");
  const admission = createPythonAdmission({
    typingRoot,
    definitionsRoot: typingRoot,
  });
  const checked = new Map<
    string,
    {
      readonly admissionCode: string;
      readonly certificate: PythonAdmissionCertificate;
    }
  >();
  let admissionFailure: unknown;
  const underlyingExecutor: ExecutorPort = {
    prepare: async () => {
      throw new Error("Document execution was not expected");
    },
    execute: async () => {
      throw new Error("Document execution was not expected");
    },
    recover: async () => ({ kind: "released" }),
    reconcile: async (): Promise<Reconciliation> => {
      throw new Error("Document reconciliation was not expected");
    },
  };
  const broker = await createBroker({
    snapshotStore: createSnapshotStore(directory),
    evidenceStore: createBrokerEvidenceStore(directory),
    executor: underlyingExecutor,
    applicationOperation: {
      prepare: async (input: ApplicationOperationInvocation) => {
        const wrapper = prepareApplicationPython(
          input.code,
          input.request.operation,
          input.request.requestId,
          input.typeCheckPrelude
        );
        assert.equal(wrapper.sourceHash, input.sourceHash);
        assert.equal(hash(wrapper.code), wrapper.wireHash);
        assert.ok(
          wrapper.code.indexOf("APPLICATION_IDENTITY_MISMATCH") >
            wrapper.code.indexOf("str(_swarm_value)"),
          "the application identity is fenced after caller-controlled result coercion"
        );
        assert.doesNotMatch(
          wrapper.admissionCode,
          /DocumentPin|creationId|_swarm_document/
        );
        let certificate: PythonAdmissionCertificate;
        try {
          certificate = await admission.check(
            admission.prepare(wrapper.admissionCode)
          );
        } catch (error) {
          admissionFailure = error;
          throw error;
        }
        certificate.fence(wrapper.admissionCode);
        checked.set(input.jobId, {
          admissionCode: wrapper.admissionCode,
          certificate,
        });
        return Buffer.from(input.code, "utf8");
      },
      execute: async (input: ApplicationOperationDispatch) => {
        const checkedSource = checked.get(input.jobId);
        assert.ok(checkedSource, "the exact application source was admitted");
        assert.equal(hash(input.sourceBytes), input.sourceHash);
        checkedSource.certificate.fence(checkedSource.admissionCode);
        return completed({
          stdout: "application fixture",
          stderr: "",
          returnValue: null,
        });
      },
      reconcile: async (): Promise<ExecutionOutcome> => {
        throw new Error("No execution should require reconciliation");
      },
    },
  });
  t.after(() => broker.internal.shutdown());

  const applicationAdmission = createApplicationCadAdmission({
    buildId: hash("application-build"),
    runtime,
    broker,
    assertOwner: () => {},
  });
  await assert.rejects(
    applicationAdmission.submitOperation("mcp-application", {
      requestId: "unknown-application-method",
      operation: "fixture.unknown",
      data: {},
    }),
    /Unknown CAD operation: fixture\.unknown/
  );
  await assert.rejects(
    applicationAdmission.submitOperation("mcp-application", {
      requestId: "untrusted-application-source",
      operation: method.operation,
      data: {},
      code: 'print("untrusted")',
    }),
    /Invalid source-free operation request/
  );
  await assert.rejects(
    applicationAdmission.submitOperation("mcp-application", {
      requestId: "document-pinned-application-request",
      operation: method.operation,
      data: {},
      document: { name: "unbound", creationId: "unbound" },
    }),
    { code: "INVALID_APPLICATION_TARGET" }
  );
  const endpoint = path.join(directory, "broker.sock");
  const server = await listenBrokerIpc(
    endpoint,
    async (message) => {
      switch (message.method) {
        case "cad-submit":
          return applicationAdmission.submitOperation(
            message.clientId,
            message.input
          );
        case "get":
          return broker.get(message.clientId, message.input.requestId);
        case "cancel":
          return broker.cancel(message.clientId, message.input.requestId);
        case "status":
          return broker.status();
        case "control":
          return broker.control(message.input.action, message.input.requestId);
        case "submit":
        case "discover-open-documents":
          throw new Error("Unexpected IPC route");
      }
    },
    { assertOwner: () => {} }
  );
  t.after(() => server.close());

  const client = createBrokerIpcClient(endpoint);
  const brokerPort: BrokerPort = client;
  const coordinator: CoordinatorPort = {
    execute: async () => ({}),
  };
  const dispatcher = createMcpDispatcher(
    brokerPort,
    "mcp-application",
    coordinator,
    client
  );
  const listed = await dispatcher({
    jsonrpc: "2.0",
    id: 1,
    method: "tools/list",
  });
  assert.ok(listed && "result" in listed);
  const toolList = listed.result as {
    tools: Array<{
      name: string;
      inputSchema: { required: readonly string[] };
    }>;
  };
  const cadTool = toolList.tools.find((tool) => tool.name === "execute_cad");
  assert.ok(cadTool);
  assert.equal(cadTool.inputSchema.required.includes("document"), false);

  const input = {
    requestId: "application-public-call",
    operation: method.operation,
    data: { value: "application fixture" },
  };
  const response = await dispatcher({
    jsonrpc: "2.0",
    id: 2,
    method: "tools/call",
    params: { name: "execute_cad", arguments: input },
  });
  assert.ok(response && "result" in response);
  const structuredContent = (
    response.result as { readonly structuredContent?: unknown }
  ).structuredContent;
  assert.ok(structuredContent);
  const job = structuredContent as {
    id: string;
    requestId: string;
    state: string;
    sourceHash: string;
  };
  assert.equal(
    job.requestId,
    hostOperationRequestId("mcp-application", input.requestId)
  );
  assert.match(job.id, /^system:application-operation:/);
  assert.equal(job.sourceHash, hash(runtime.prepare(input).artifact.script));

  const settled = await waitFor(
    () => client.get("mcp-application", job.requestId),
    (view) =>
      view.state === "succeeded" ||
      view.state === "failed" ||
      view.state === "needs_reconciliation",
    "the application-target public job"
  );
  assert.equal(
    settled.state,
    "succeeded",
    `${JSON.stringify(settled)} ${JSON.stringify(admissionFailure)}`
  );
  assert.deepEqual(settled.result, {
    stdout: "application fixture",
    stderr: "",
    returnValue: null,
  });
  assert.ok(checked.has(job.id));
});

test("application operation receipts survive broker restart for get, cancel and reconcile", async (t) => {
  const directory = fs.mkdtempSync(
    path.join(os.tmpdir(), "application-operation-restart-")
  );
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));

  const dispatched: ApplicationOperationDispatch[] = [];
  const reconciled: ApplicationOperationDispatch[] = [];
  let preparations = 0;
  const blockedRequestId = hostOperationRequestId(
    "owner",
    "restart-while-running"
  );
  let releaseBlockedDispatch: (() => void) | undefined;
  const applicationOperation = {
    prepare: async (input: ApplicationOperationInvocation) => {
      preparations++;
      return Buffer.from(input.code, "utf8");
    },
    execute: async (input: ApplicationOperationDispatch) => {
      dispatched.push(input);
      if (input.request.requestId === blockedRequestId)
        return new Promise<ExecutionOutcome>((resolve) => {
          releaseBlockedDispatch = () =>
            resolve({
              kind: "unknown",
              reason: "The application reply was lost",
              turn: { kind: "released" },
            });
        });
      return {
        kind: "unknown" as const,
        reason: "The application reply was lost",
        turn: { kind: "released" as const },
      };
    },
    reconcile: async (input: ApplicationOperationDispatch) => {
      reconciled.push(input);
      return completed({ requestId: input.request.requestId });
    },
  };
  const documentExecutor: ExecutorPort = {
    prepare: async () => {
      throw new Error("Document preparation was not expected");
    },
    execute: async () => {
      throw new Error("Document execution was not expected");
    },
    recover: async () => ({ kind: "released" }),
    reconcile: async (): Promise<Reconciliation> => {
      throw new Error("Document reconciliation was not expected");
    },
  };
  const brokers: Array<Awaited<ReturnType<typeof createBroker>>> = [];
  const openBroker = async (
    storeDirectory = directory,
    startPaused = false
  ) => {
    const broker = await createBroker({
      snapshotStore: createSnapshotStore(storeDirectory),
      evidenceStore: createBrokerEvidenceStore(storeDirectory),
      executor: documentExecutor,
      applicationOperation,
      ...(startPaused ? { startPaused: true } : {}),
    });
    brokers.push(broker);
    return broker;
  };
  t.after(async () => {
    await Promise.all(brokers.map((broker) => broker.internal.shutdown()));
  });

  const makeInput = (clientId: string, localRequestId: string) => {
    const code = `print(${JSON.stringify(localRequestId)})\n`;
    return {
      buildId: hash("application-build"),
      request: {
        requestId: hostOperationRequestId(clientId, localRequestId),
        operation: "fixture.application.route",
        data: { value: localRequestId },
      },
      code,
      sourceHash: hash(code),
    };
  };

  const firstBroker = await openBroker();
  const original = makeInput("owner", "restart-reconcile");
  const accepted = await firstBroker.submitApplication("owner", original);
  const unresolved = await waitFor(
    () => firstBroker.get("owner", original.request.requestId),
    (view) => view.state === "needs_reconciliation",
    "the lost application reply"
  );
  assert.equal(unresolved.id, accepted.id);
  assert.equal(dispatched.length, 1);
  const originalDispatch = dispatched[0]!;

  const runningInput = makeInput("owner", "restart-while-running");
  const runningAccepted = await firstBroker.submitApplication(
    "owner",
    runningInput
  );
  const running = await waitFor(
    () => firstBroker.get("owner", runningInput.request.requestId),
    (view) => view.state === "running",
    "the durably identified in-flight application operation"
  );
  assert.equal(running.id, runningAccepted.id);
  const runningDispatch = dispatched[1]!;
  const restartedStoreRoot = fs.mkdtempSync(
    path.join(os.tmpdir(), "application-running-restart-")
  );
  t.after(() =>
    fs.rmSync(restartedStoreRoot, { recursive: true, force: true })
  );
  const restartedStore = path.join(restartedStoreRoot, "store");
  fs.cpSync(directory, restartedStore, { recursive: true });

  const restartedBroker = await openBroker(restartedStore, true);
  const restored = await restartedBroker.get(
    "owner",
    original.request.requestId
  );
  assert.equal(restored.id, accepted.id);
  assert.equal(restored.state, "needs_reconciliation");
  await assert.rejects(
    restartedBroker.get("another-client", original.request.requestId),
    { code: "JOB_NOT_FOUND" }
  );

  const settled = await restartedBroker.internal.reconcile(accepted.id);
  assert.equal(settled.state, "succeeded");
  assert.deepEqual(settled.result, {
    requestId: original.request.requestId,
  });
  const recoveredRunning = await restartedBroker.get(
    "owner",
    runningInput.request.requestId
  );
  assert.equal(recoveredRunning.id, runningAccepted.id);
  assert.equal(
    recoveredRunning.state,
    "needs_reconciliation",
    "A task persisted as running is restored as unresolved, never queued"
  );
  const runningSettled = await restartedBroker.internal.reconcile(
    runningAccepted.id
  );
  assert.equal(runningSettled.state, "succeeded");
  assert.equal(reconciled.length, 2);
  assert.equal(reconciled[0]!.clientId, "owner");
  assert.equal(reconciled[0]!.request.requestId, original.request.requestId);
  assert.equal(reconciled[0]!.inputHash, originalDispatch.inputHash);
  assert.equal(reconciled[0]!.sourceHash, originalDispatch.sourceHash);
  assert.equal(reconciled[0]!.attemptId, originalDispatch.attemptId);
  assert.equal(
    reconciled[0]!.brokerInstanceId,
    originalDispatch.brokerInstanceId
  );
  assert.equal(
    Buffer.from(reconciled[0]!.sourceBytes).toString("utf8"),
    original.code
  );
  assert.equal(reconciled[1]!.attemptId, runningDispatch.attemptId);
  assert.equal(
    reconciled[1]!.request.requestId,
    runningInput.request.requestId
  );
  assert.equal(reconciled[1]!.inputHash, runningDispatch.inputHash);
  assert.equal(
    reconciled[1]!.brokerInstanceId,
    runningDispatch.brokerInstanceId
  );
  assert.equal(
    Buffer.from(reconciled[1]!.sourceBytes).toString("utf8"),
    runningInput.code
  );
  assert.equal(dispatched.length, 2, "Restart must not resubmit accepted work");
  assert.ok(releaseBlockedDispatch);
  releaseBlockedDispatch();
  await firstBroker.internal.shutdown();

  await restartedBroker.control("pause", "pause-application-queue");
  const queuedInput = makeInput("owner", "restart-cancel");
  const queued = await restartedBroker.submitApplication("owner", queuedInput);
  assert.equal(queued.state, "queued");
  await restartedBroker.internal.shutdown();

  const cancelBroker = await openBroker(restartedStore, true);
  const restoredQueued = await waitFor(
    () => cancelBroker.get("owner", queuedInput.request.requestId),
    (view) => view.state === "queued",
    "re-admission of the durable queued source after restart"
  );
  assert.equal(restoredQueued.id, queued.id);
  assert.equal(restoredQueued.state, "queued");
  assert.equal(preparations, 4, "A restored queued task is re-admitted");
  const cancelled = await cancelBroker.cancel(
    "owner",
    queuedInput.request.requestId
  );
  assert.equal(cancelled.state, "cancelled");
  await cancelBroker.internal.shutdown();

  const finalBroker = await openBroker(restartedStore, true);
  const restoredCancelled = await finalBroker.get(
    "owner",
    queuedInput.request.requestId
  );
  assert.equal(restoredCancelled.state, "cancelled");
  assert.equal(
    preparations,
    4,
    "Terminal restored receipts do not re-prepare source"
  );
  assert.equal(
    dispatched.length,
    2,
    "Cancelled queued work is never dispatched"
  );
});
