import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { performance } from "node:perf_hooks";
import test from "node:test";
import { createBroker } from "../src/broker";
import type {
  ExecutionOutcome,
  ExecutorPort,
  Reconciliation,
} from "../src/broker";
import {
  createBrokerEvidenceStore,
  createSnapshotStore,
} from "../src/broker/store";
import type {
  ApplicationDocumentsDiscoveryResult,
  JsonValue,
} from "../src/contracts";
import { hostOperationRequestId } from "../src/contracts";

const completed = (result: unknown): ExecutionOutcome => ({
  kind: "completed",
  result: result as JsonValue,
  turn: { kind: "released" },
});

const waitFor = async <T>(
  read: () => Promise<T>,
  predicate: (value: T) => boolean,
  label: string
): Promise<T> => {
  const deadline = performance.now() + 5_000;
  while (performance.now() < deadline) {
    const value = await read();
    if (predicate(value)) return value;
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
  throw new Error(`Timed out waiting for ${label}`);
};

test("application document discovery shares queue order and the physical turn lock", async (t) => {
  const directory = fs.mkdtempSync(
    path.join(os.tmpdir(), "application-discovery-")
  );
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  const firstStarted: { resolve?: () => void } = {};
  const firstGate: { resolve?: (value: ExecutionOutcome) => void } = {};
  const firstWait = new Promise<void>((resolve) => {
    firstStarted.resolve = resolve;
  });
  const firstOutcome = new Promise<ExecutionOutcome>((resolve) => {
    firstGate.resolve = resolve;
  });
  const calls: string[] = [];
  const executor: ExecutorPort = {
    targetExclusionGuard: "creation-id-v1",
    prepare: async ({ request }) => Buffer.from(request.code, "utf8"),
    execute: async ({ requestId }) => {
      calls.push(`cad:${requestId}`);
      if (requestId === "cad-first") {
        firstStarted.resolve?.();
        return await firstOutcome;
      }
      return completed({ requestId });
    },
    recover: async () => ({ kind: "released" }),
    reconcile: async (): Promise<Reconciliation> => {
      throw new Error("No execution should require reconciliation");
    },
  };
  const discoveryResult: ApplicationDocumentsDiscoveryResult = {
    requestId: "discover-1",
    documents: [
      { name: "Open design", creationId: "creation-1", fileId: "file-1" },
    ],
  };
  const broker = await createBroker({
    snapshotStore: createSnapshotStore(directory),
    evidenceStore: createBrokerEvidenceStore(directory),
    executor,
    applicationDocumentsDiscovery: {
      execute: async (input) => {
        assert.deepEqual(Object.keys(input).sort(), [
          "attemptId",
          "brokerInstanceId",
          "clientId",
          "jobId",
          "requestId",
        ]);
        assert.equal(input.clientId, "cli-client");
        assert.equal(input.requestId, "discover-1");
        assert.ok(input.brokerInstanceId);
        calls.push(`discover:${input.requestId}`);
        return completed(discoveryResult);
      },
    },
  });
  t.after(() => broker.internal.shutdown());

  await broker.submit("cli-client", {
    requestId: "cad-first",
    code: 'print("first")',
    document: { name: "First", creationId: "first" },
  });
  await firstWait;
  const discovery = broker.discoverOpenDocuments("cli-client", "discover-1");
  const duplicateDiscovery = broker.discoverOpenDocuments(
    "cli-client",
    "discover-1"
  );
  await broker.submit("cli-client", {
    requestId: "cad-second",
    code: 'print("second")',
    document: { name: "Second", creationId: "second" },
  });
  assert.deepEqual(calls, ["cad:cad-first"]);

  firstGate.resolve?.(completed({ requestId: "cad-first" }));
  assert.deepEqual(await discovery, discoveryResult);
  assert.deepEqual(await duplicateDiscovery, discoveryResult);
  await waitFor(
    () => broker.get("cli-client", "cad-second"),
    (job) => job.state === "succeeded",
    "the later pinned CAD job"
  );
  assert.deepEqual(calls, [
    "cad:cad-first",
    "discover:discover-1",
    "cad:cad-second",
  ]);
  assert.equal((await broker.status()).active, null);
});

test("application-target CAD operations use the same queue and physical turn lock", async (t) => {
  const directory = fs.mkdtempSync(
    path.join(os.tmpdir(), "application-operation-")
  );
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  const firstStarted: { resolve?: () => void } = {};
  const firstGate: { resolve?: (value: ExecutionOutcome) => void } = {};
  const firstWait = new Promise<void>((resolve) => {
    firstStarted.resolve = resolve;
  });
  const firstOutcome = new Promise<ExecutionOutcome>((resolve) => {
    firstGate.resolve = resolve;
  });
  const calls: string[] = [];
  const executor: ExecutorPort = {
    targetExclusionGuard: "creation-id-v1",
    prepare: async ({ request }) => Buffer.from(request.code, "utf8"),
    execute: async ({ requestId }) => {
      calls.push(`cad:${requestId}`);
      if (requestId === "cad-first") {
        firstStarted.resolve?.();
        return await firstOutcome;
      }
      return completed({ requestId });
    },
    recover: async () => ({ kind: "released" }),
    reconcile: async (): Promise<Reconciliation> => {
      throw new Error("No execution should require reconciliation");
    },
  };
  const code = 'print("application")';
  const buildId = createHash("sha256")
    .update("application-build")
    .digest("hex");
  const request = {
    requestId: hostOperationRequestId("cli-client", "application-1"),
    operation: "fixture.application",
    data: { value: "application fixture" },
  };
  const broker = await createBroker({
    snapshotStore: createSnapshotStore(directory),
    evidenceStore: createBrokerEvidenceStore(directory),
    executor,
    applicationOperation: {
      prepare: async (input) => {
        assert.ok(input.request.requestId);
        assert.equal(Object.hasOwn(input.request, "document"), false);
        return Buffer.from(input.code, "utf8");
      },
      execute: async (input) => {
        assert.ok(input.request.requestId);
        assert.equal(Object.hasOwn(input.request, "document"), false);
        calls.push(`app:${input.request.requestId}`);
        if (input.request.operation === "fixture.application.unknown")
          return {
            kind: "unknown",
            reason: "fixture lost the operation receipt",
            turn: { kind: "released" },
          };
        return completed({
          operation: input.request.operation,
          requestId: input.request.requestId,
        });
      },
      reconcile: async (input): Promise<ExecutionOutcome> =>
        completed({
          operation: input.request.operation,
          requestId: input.request.requestId,
        }),
    },
  });
  t.after(() => broker.internal.shutdown());

  await broker.submit("cli-client", {
    requestId: "cad-first",
    code: 'print("first")',
    document: { name: "First", creationId: "first" },
  });
  await firstWait;
  const application = await broker.submitApplication("cli-client", {
    buildId,
    request,
    code,
    sourceHash: createHash("sha256").update(code).digest("hex"),
    typeCheckPrelude: "_application_value: str",
  });
  assert.equal(application.state, "queued");
  assert.deepEqual(
    await broker.submitApplication("cli-client", {
      buildId,
      request,
      code,
      sourceHash: createHash("sha256").update(code).digest("hex"),
      typeCheckPrelude: "_application_value: str",
    }),
    application
  );
  await assert.rejects(
    broker.submitApplication("cli-client", {
      buildId,
      request,
      code: `${code}\nprint("changed")`,
      sourceHash: createHash("sha256")
        .update(`${code}\nprint("changed")`)
        .digest("hex"),
      typeCheckPrelude: "_application_value: str",
    }),
    { code: "REQUEST_CONFLICT" }
  );
  await broker.submit("cli-client", {
    requestId: "cad-second",
    code: 'print("second")',
    document: { name: "Second", creationId: "second" },
  });
  assert.deepEqual(calls, ["cad:cad-first"]);

  firstGate.resolve?.(completed({ requestId: "cad-first" }));
  const completedApplication = await waitFor(
    () => broker.get("cli-client", request.requestId),
    (job) => job.state === "succeeded",
    "the queued application-target CAD operation"
  );
  await waitFor(
    () => broker.get("cli-client", "cad-second"),
    (job) => job.state === "succeeded",
    "the later pinned CAD job"
  );
  assert.equal(completedApplication.id, application.id);
  assert.deepEqual(completedApplication.result, {
    operation: request.operation,
    requestId: request.requestId,
  });
  assert.deepEqual(calls, [
    "cad:cad-first",
    `app:${request.requestId}`,
    "cad:cad-second",
  ]);
  assert.equal((await broker.status()).active, null);

  const unresolvedRequest = {
    requestId: hostOperationRequestId(
      "cli-client",
      "application-operation-unknown"
    ),
    operation: "fixture.application.unknown",
    data: {},
  };
  await broker.submitApplication("cli-client", {
    buildId,
    request: unresolvedRequest,
    code: 'print("unknown application operation")',
    sourceHash: createHash("sha256")
      .update('print("unknown application operation")')
      .digest("hex"),
  });
  const unresolvedApplication = await waitFor(
    () => broker.get("cli-client", unresolvedRequest.requestId),
    (job) => job.state === "needs_reconciliation",
    "the unresolved application-target operation"
  );
  assert.equal((await broker.status()).unresolved, 1);
  const reconciledApplication = await broker.internal.reconcile(
    unresolvedApplication.id
  );
  assert.equal(reconciledApplication.state, "succeeded");
  assert.equal((await broker.status()).unresolved, 0);
});

test("application discovery is unavailable unless the host wires its fixed executor", async (t) => {
  const directory = fs.mkdtempSync(
    path.join(os.tmpdir(), "application-discovery-off-")
  );
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  const executor: ExecutorPort = {
    prepare: async ({ request }) => Buffer.from(request.code, "utf8"),
    execute: async () => completed({}),
    recover: async () => ({ kind: "released" }),
    reconcile: async (): Promise<Reconciliation> => {
      throw new Error("No execution should require reconciliation");
    },
  };
  const broker = await createBroker({
    snapshotStore: createSnapshotStore(directory),
    evidenceStore: createBrokerEvidenceStore(directory),
    executor,
  });
  t.after(() => broker.internal.shutdown());

  await assert.rejects(
    broker.discoverOpenDocuments("cli-client", "discovery-1"),
    { code: "APPLICATION_DISCOVERY_UNAVAILABLE" }
  );
  assert.equal((await broker.status()).active, null);
});

test("application discovery rejects invalid client and request identities before queue admission", async (t) => {
  const directory = fs.mkdtempSync(
    path.join(os.tmpdir(), "application-discovery-invalid-")
  );
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  const executor: ExecutorPort = {
    prepare: async ({ request }) => Buffer.from(request.code, "utf8"),
    execute: async () => completed({}),
    recover: async () => ({ kind: "released" }),
    reconcile: async (): Promise<Reconciliation> => {
      throw new Error("No execution should require reconciliation");
    },
  };
  const broker = await createBroker({
    snapshotStore: createSnapshotStore(directory),
    evidenceStore: createBrokerEvidenceStore(directory),
    executor,
    applicationDocumentsDiscovery: {
      execute: async () => completed({ requestId: "valid", documents: [] }),
    },
  });
  t.after(() => broker.internal.shutdown());

  await assert.rejects(broker.discoverOpenDocuments("", "request-1"), {
    code: "INVALID_CLIENT",
  });
  await assert.rejects(
    broker.discoverOpenDocuments("cli-client", ""),
    TypeError
  );
  assert.equal((await broker.status()).active, null);
});
