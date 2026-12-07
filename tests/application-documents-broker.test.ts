import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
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
  CloudFileInspectInput,
  JsonValue,
} from "../src/contracts";
import { decodeCloudFileInspectInput } from "../src/contracts";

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
  const deadline = Date.now() + 5_000;
  while (Date.now() < deadline) {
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

test("cloud file inspection shares queue order, verifies input identity and coalesces exact retries", async (t) => {
  const directory = fs.mkdtempSync(
    path.join(os.tmpdir(), "cloud-file-inspect-")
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
  const input: CloudFileInspectInput = decodeCloudFileInspectInput({
    requestId: "inspect-1",
    fileId: "urn:adsk.wipprod:dm.lineage:file-1",
    projectId: "project-1",
  });
  const result = {
    fileId: input.fileId,
    projectId: input.projectId,
    version: 2,
    versionId: "version-2",
    name: "Plate",
    isComplete: true,
    folderId: "folder-1",
    versionSelection: "observed",
    observedAt: "2026-12-07T22:00:00+00:00",
    complete: true,
    errors: [],
  };
  const broker = await createBroker({
    snapshotStore: createSnapshotStore(directory),
    evidenceStore: createBrokerEvidenceStore(directory),
    executor,
    applicationCloudFileInspect: {
      execute: async (invocation) => {
        assert.deepEqual(Object.keys(invocation).sort(), [
          "attemptId",
          "brokerInstanceId",
          "clientId",
          "input",
          "jobId",
        ]);
        assert.deepEqual(invocation.input, input);
        calls.push(`inspect:${invocation.input.requestId}`);
        return completed(result);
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
  const inspection = broker.inspectCloudFile("cli-client", input);
  const duplicate = broker.inspectCloudFile("cli-client", input);
  await assert.rejects(
    broker.inspectCloudFile("cli-client", {
      ...input,
      projectId: "other-project",
    }),
    { code: "APPLICATION_REQUEST_REUSED" }
  );
  await broker.submit("cli-client", {
    requestId: "cad-second",
    code: 'print("second")',
    document: { name: "Second", creationId: "second" },
  });
  assert.deepEqual(calls, ["cad:cad-first"]);

  firstGate.resolve?.(completed({ requestId: "cad-first" }));
  assert.deepEqual(await inspection, result);
  assert.deepEqual(await duplicate, result);
  await waitFor(
    () => broker.get("cli-client", "cad-second"),
    (job) => job.state === "succeeded",
    "the later pinned CAD job"
  );
  assert.deepEqual(calls, [
    "cad:cad-first",
    "inspect:inspect-1",
    "cad:cad-second",
  ]);
  assert.equal((await broker.status()).active, null);
});
