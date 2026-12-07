import assert from "node:assert/strict";
import { spawn, type ChildProcess } from "node:child_process";
import { once } from "node:events";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import test, { type TestContext } from "node:test";
import type {
  DispatchRequest,
  ExecutionOutcome,
  ExecutorPort,
  PhysicalTurn,
  PrepareRequest,
  Reconciliation,
  RecoveryRequest,
  SnapshotStorePort,
} from "../src/broker";
import { createBroker } from "../src/broker";
import {
  createBrokerEvidenceStore,
  createSnapshotStore,
} from "../src/broker/store";
import type { ExecuteRequest, JobView, JsonValue } from "../src/contracts";

const directory = (t: TestContext): string => {
  const value = fs.mkdtempSync(path.join(os.tmpdir(), "broker-core-"));
  t.after(() => fs.rmSync(value, { recursive: true, force: true }));
  return value;
};

const fileBackedBroker = (
  dir: string,
  executor: ExecutorPort,
  snapshotStore: SnapshotStorePort = createSnapshotStore(dir),
  startPaused = false
) => {
  return createBroker({
    snapshotStore,
    evidenceStore: createBrokerEvidenceStore(dir),
    executor,
    startPaused,
  });
};

const failBeforeSnapshotCommit = (
  dir: string,
  shouldFail: (snapshot: {
    jobs: Record<
      string,
      { state: string; reconciliationSequence: number; attempt: number }
    >;
  }) => boolean
): SnapshotStorePort => {
  const store = createSnapshotStore(dir);
  let injected = false;
  return {
    restore: () => store.restore(),
    commit: (serialized) => {
      const snapshot = JSON.parse(serialized) as {
        jobs: Record<
          string,
          { state: string; reconciliationSequence: number; attempt: number }
        >;
      };
      if (!injected && shouldFail(snapshot)) {
        injected = true;
        throw Object.assign(new Error("Injected crash boundary"), {
          code: "STORAGE_UNAVAILABLE",
        });
      }
      store.commit(serialized);
    },
  };
};

const request = (
  requestId: string,
  creationId = `creation-${requestId}`,
  code = `print("${requestId}")`
): ExecuteRequest => {
  return {
    requestId,
    code,
    document: { name: creationId, creationId },
  };
};

const completed = (result: JsonValue = { ok: true }): ExecutionOutcome => {
  return {
    kind: "completed",
    result,
    turn: { kind: "released" },
  };
};

const waitFor = <T>(
  read: () => Promise<T>,
  predicate: (value: T) => boolean,
  label: string
): Promise<T> => {
  return (async () => {
    for (let attempt = 0; attempt < 500; attempt++) {
      const value = await read();
      if (predicate(value)) return value;
      await new Promise<void>((resolve) => setImmediate(resolve));
    }
    assert.fail(`Timed out waiting for ${label}`);
  })();
};

const fakeExecutor = (
  options: {
    targetExclusionGuard?: "creation-id-v1";
    prepare?: (input: PrepareRequest) => Promise<Uint8Array>;
    execute?: (input: DispatchRequest) => Promise<ExecutionOutcome>;
    recover?: () => Promise<PhysicalTurn>;
    reconcile?: (input: RecoveryRequest) => Promise<Reconciliation>;
  } = {}
): ExecutorPort & {
  readonly dispatches: DispatchRequest[];
  readonly maximumActive: () => number;
} => {
  const dispatches: DispatchRequest[] = [];
  let active = 0;
  let maximumActive = 0;
  return {
    ...(options.targetExclusionGuard === undefined
      ? {}
      : { targetExclusionGuard: options.targetExclusionGuard }),
    prepare: async (input) =>
      options.prepare
        ? options.prepare(input)
        : new TextEncoder().encode(input.request.code),
    execute: async (input) => {
      active++;
      maximumActive = Math.max(maximumActive, active);
      dispatches.push(input);
      try {
        return options.execute ? await options.execute(input) : completed();
      } finally {
        active--;
      }
    },
    recover: async () =>
      options.recover ? options.recover() : { kind: "released" },
    reconcile: async (input) =>
      options.reconcile
        ? options.reconcile(input)
        : {
            kind: "unresolved",
            jobId: input.jobId,
            requestId: input.requestId,
            attempt: input.attempt,
            attemptId: input.attemptId,
            document: input.document,
            hashes: input.hashes,
            turn: { kind: "unknown", reason: "No fixture evidence" },
          },
    dispatches,
    maximumActive: () => maximumActive,
  };
};

const waitState = async (
  broker: Awaited<ReturnType<typeof createBroker>>,
  clientId: string,
  requestId: string,
  state: JobView["state"]
): Promise<JobView> => {
  return waitFor(
    () => broker.get(clientId, requestId),
    (job) => job.state === state,
    `${requestId} to reach ${state}`
  );
};

test("request IDs are owner-scoped, immutable, and public views omit source code", async (t) => {
  const executor = fakeExecutor({
    execute: async (input) =>
      completed({ sourceHash: input.hashes.sourceHash }),
  });
  const broker = await fileBackedBroker(directory(t), executor);
  const originalRequest = request("same", "doc-a", "print('secret source')");
  const [first, duplicate] = await Promise.all([
    broker.submit("client-a", originalRequest),
    broker.submit("client-a", originalRequest),
  ]);
  assert.equal(duplicate.id, first.id);
  await waitState(broker, "client-a", "same", "succeeded");
  assert.equal(executor.dispatches.length, 1);
  assert.doesNotMatch(
    JSON.stringify(await broker.get("client-a", "same")),
    /secret source/
  );

  await assert.rejects(
    broker.submit("client-a", {
      ...originalRequest,
      code: "print('changed')",
    }),
    { code: "REQUEST_CONFLICT" }
  );
  await assert.rejects(broker.get("client-b", "same"), {
    code: "JOB_NOT_FOUND",
  });
  await assert.rejects(broker.cancel("client-b", "same"), {
    code: "JOB_NOT_FOUND",
  });

  const peer = await broker.submit(
    "client-b",
    request("same", "doc-b", "print('peer secret')")
  );
  assert.notEqual(peer.id, first.id);
  await waitState(broker, "client-b", "same", "succeeded");
  assert.equal(executor.dispatches.length, 2);
  assert.notDeepEqual(
    (await broker.get("client-a", "same")).result,
    (await broker.get("client-b", "same")).result
  );
  assert.doesNotMatch(
    JSON.stringify(await broker.get("client-b", "same")),
    /peer secret/
  );
});

test("result mode is immutable request identity across queue persistence and restore", async (t) => {
  const dir = directory(t);
  const preparedRequests: ExecuteRequest[] = [];
  const executor = fakeExecutor({
    prepare: async (input) => {
      preparedRequests.push(input.request);
      return new TextEncoder().encode(input.request.code);
    },
  });
  const broker = await fileBackedBroker(dir, executor);
  const original = {
    ...request("mode-bound"),
    resultMode: "none" as "capture" | "none",
  };
  const acceptedPromise = broker.submit("owner", original);
  original.resultMode = "capture";
  const accepted = await acceptedPromise;
  await waitState(broker, "owner", "mode-bound", "succeeded");

  const admittedRequest = preparedRequests[0];
  assert.ok(admittedRequest);
  assert.equal(Reflect.get(admittedRequest, "resultMode"), "none");
  assert.ok(Object.isFrozen(admittedRequest));
  const stored = JSON.parse(
    fs.readFileSync(path.join(dir, "jobs", accepted.id, "request.json"), "utf8")
  ) as { request: ExecuteRequest };
  assert.equal(Reflect.get(stored.request, "resultMode"), "none");

  const changed = { ...request("mode-bound"), resultMode: "capture" as const };
  await assert.rejects(broker.submit("owner", changed), {
    code: "REQUEST_CONFLICT",
  });
  await broker.internal.shutdown();

  const restored = await fileBackedBroker(dir, fakeExecutor());
  assert.equal((await restored.get("owner", "mode-bound")).state, "succeeded");
  const unchanged = { ...request("mode-bound"), resultMode: "none" as const };
  assert.equal((await restored.submit("owner", unchanged)).id, accepted.id);
  await assert.rejects(restored.submit("owner", changed), {
    code: "REQUEST_CONFLICT",
  });
  await restored.internal.shutdown();
});

test("background activation policy is immutable and survives queue restore", async (t) => {
  const dir = directory(t);
  const seen: ExecuteRequest[] = [];
  const broker = await fileBackedBroker(
    dir,
    fakeExecutor({
      prepare: async ({ request: input }) => {
        seen.push(input);
        return new TextEncoder().encode(input.code);
      },
    })
  );
  const original = {
    ...request("background"),
    activateDocument: false,
    documentBinding: "__swarm_document__" as const,
  };
  const pending = broker.submit("owner", original);
  original.activateDocument = true;
  const accepted = await pending;
  await waitState(broker, "owner", "background", "succeeded");
  assert.equal(seen[0]?.activateDocument, false);
  assert.equal(seen[0]?.documentBinding, "__swarm_document__");
  assert.ok(Object.isFrozen(seen[0]));
  const stored: unknown = JSON.parse(
    fs.readFileSync(path.join(dir, "jobs", accepted.id, "request.json"), "utf8")
  );
  assert.ok(stored && typeof stored === "object" && "request" in stored);
  assert.deepEqual(stored.request, {
    ...request("background"),
    activateDocument: false,
    documentBinding: "__swarm_document__",
  });
  for (const changed of [
    request("background"),
    { ...request("background"), activateDocument: true },
    { ...request("background"), activateDocument: false },
  ]) {
    await assert.rejects(broker.submit("owner", changed), {
      code: "REQUEST_CONFLICT",
    });
  }
  await broker.internal.shutdown();
  const restored = await fileBackedBroker(dir, fakeExecutor());
  assert.equal(
    (
      await restored.submit("owner", {
        ...request("background"),
        activateDocument: false,
        documentBinding: "__swarm_document__",
      })
    ).id,
    accepted.id
  );
  await assert.rejects(
    restored.submit("owner", {
      ...request("background"),
      activateDocument: false,
    }),
    {
      code: "REQUEST_CONFLICT",
    }
  );
  await restored.internal.shutdown();
});

test("preparation is bounded at ten while physical execution remains single-turn", async (t) => {
  let preparing = 0;
  let maximumPreparing = 0;
  let releasePreparation!: () => void;
  let tenPrepared!: () => void;
  const preparationGate = new Promise<void>((resolve) => {
    releasePreparation = resolve;
  });
  const tenStarted = new Promise<void>((resolve) => {
    tenPrepared = resolve;
  });
  let releaseExecution!: () => void;
  let executionStarted!: () => void;
  const executionGate = new Promise<void>((resolve) => {
    releaseExecution = resolve;
  });
  const firstExecution = new Promise<void>((resolve) => {
    executionStarted = resolve;
  });
  const executor = fakeExecutor({
    prepare: async (input) => {
      preparing++;
      maximumPreparing = Math.max(maximumPreparing, preparing);
      if (preparing === 10) tenPrepared();
      await preparationGate;
      preparing--;
      return new TextEncoder().encode(input.request.code);
    },
    execute: async () => {
      executionStarted();
      await executionGate;
      return completed();
    },
  });
  const broker = await fileBackedBroker(directory(t), executor);
  const submitted = Array.from({ length: 12 }, (_, index) =>
    broker.submit("parallel-client", request(`parallel-${index}`))
  );
  await tenStarted;
  assert.equal(maximumPreparing, 10);
  releasePreparation();
  const jobs = await Promise.all(submitted);
  await firstExecution;
  await new Promise<void>((resolve) => setImmediate(resolve));
  assert.equal(executor.maximumActive(), 1);
  assert.equal(executor.dispatches.length, 1);
  const activeRequestId = executor.dispatches[0]!.requestId;
  assert.equal(
    (await broker.cancel("parallel-client", activeRequestId)).state,
    "sending"
  );
  releaseExecution();
  for (const job of jobs)
    await waitState(broker, "parallel-client", job.requestId, "succeeded");
  assert.equal(executor.maximumActive(), 1);
  assert.equal(executor.dispatches.length, 12);
});

test("released UNKNOWN quarantines only its document; verified evidence clears it", async (t) => {
  const executor = fakeExecutor({
    execute: async (input) => {
      if (input.requestId === "uncertain")
        return {
          kind: "unknown",
          reason: "Reply was lost",
          turn: { kind: "released" },
        };
      return completed({ requestId: input.requestId });
    },
    reconcile: async (input) => ({
      kind: "verified-settled",
      jobId: input.jobId,
      requestId: input.requestId,
      attempt: input.attempt,
      attemptId: input.attemptId,
      document: input.document,
      hashes: input.hashes,
      outcome: { kind: "completed", result: { reconciled: true } },
      turn: { kind: "released" },
    }),
  });
  const broker = await fileBackedBroker(directory(t), executor);
  const uncertain = await broker.submit(
    "owner-a",
    request("uncertain", "shared-document")
  );
  await waitState(broker, "owner-a", "uncertain", "needs_reconciliation");

  const conflict = await broker.submit(
    "owner-b",
    request("conflict", "shared-document")
  );
  assert.equal(conflict.state, "failed");
  assert.equal(conflict.error?.code, "DOCUMENT_REQUIRES_UNLOCK");
  assert.equal(executor.dispatches.length, 1);

  await broker.submit("owner-b", request("independent", "other-document"));
  await waitState(broker, "owner-b", "independent", "succeeded");
  assert.equal(executor.dispatches.length, 2);

  const resolved = await broker.internal.reconcile(uncertain.id);
  assert.equal(resolved.state, "succeeded");
  assert.deepEqual(resolved.result, { reconciled: true });
  const readmitted = await broker.submit(
    "owner-c",
    request("after-reconcile", "shared-document")
  );
  await waitState(broker, "owner-c", "after-reconcile", "succeeded");
  assert.equal(readmitted.state, "queued");
  assert.equal(executor.dispatches.length, 3);
});

test("file-ID UNKNOWN binds its resolved creation ID for quarantine and clearing", async (t) => {
  const executor = fakeExecutor({
    execute: async (input) =>
      input.requestId === "uncertain-file"
        ? {
            kind: "unknown",
            reason: "Reply was lost",
            turn: { kind: "released" },
            resolvedCreationId: "actual-creation",
          }
        : completed({ requestId: input.requestId }),
    reconcile: async (input) => ({
      kind: "verified-settled",
      jobId: input.jobId,
      requestId: input.requestId,
      attempt: input.attempt,
      attemptId: input.attemptId,
      document: input.document,
      hashes: input.hashes,
      outcome: {
        kind: "completed",
        result: { reconciled: true },
        resolvedCreationId: "actual-creation",
      },
      turn: { kind: "released" },
    }),
  });
  const broker = await fileBackedBroker(directory(t), executor);
  const uncertain = await broker.submit("owner-a", {
    requestId: "uncertain-file",
    code: "print('uncertain')",
    document: { name: "Cloud target", fileId: "cloud-file" },
  });
  await waitState(broker, "owner-a", "uncertain-file", "needs_reconciliation");

  const alias = await broker.submit(
    "owner-b",
    request("alias-conflict", "actual-creation")
  );
  assert.equal(alias.state, "failed");
  assert.equal(alias.error?.code, "DOCUMENT_REQUIRES_UNLOCK");
  await broker.submit("owner-b", request("unrelated", "other-creation"));
  await waitState(broker, "owner-b", "unrelated", "succeeded");
  assert.equal(executor.dispatches.length, 2);

  assert.equal(
    (await broker.internal.reconcile(uncertain.id)).state,
    "succeeded"
  );
  await broker.submit(
    "owner-c",
    request("alias-after-reconcile", "actual-creation")
  );
  await waitState(broker, "owner-c", "alias-after-reconcile", "succeeded");
  assert.equal(executor.dispatches.length, 3);
});

test("file-only exclusions use quarantine from the acquired turn, not preparation", async (t) => {
  let releasePreparation!: () => void;
  let beganPreparation!: () => void;
  const preparing = new Promise<void>((resolve) => {
    beganPreparation = resolve;
  });
  const gate = new Promise<void>((resolve) => {
    releasePreparation = resolve;
  });
  const executor = fakeExecutor({
    targetExclusionGuard: "creation-id-v1",
    prepare: async (input) => {
      if (input.request.requestId === "file-after-save") {
        beganPreparation();
        await gate;
      }
      return new TextEncoder().encode(input.request.code);
    },
    execute: async (input) => {
      if (input.requestId === "uncertain-before-save")
        return {
          kind: "unknown",
          reason: "Reply lost after possible SaveAs",
          turn: { kind: "released" },
        };
      const uncertain = await broker.get("owner", "uncertain-before-save");
      await assert.rejects(broker.internal.reconcile(uncertain.id), {
        code: "BROKER_SESSION_BUSY",
      });
      return {
        ...completed(),
        resolvedCreationId: "independent-creation",
      };
    },
  });
  const dir = directory(t);
  const broker = await fileBackedBroker(dir, executor);
  const pending = broker.submit("owner", {
    requestId: "file-after-save",
    code: "print('read only')",
    document: { name: "New name", fileId: "new-file" },
  });
  await preparing;
  await broker.submit("owner", {
    ...request("uncertain-before-save", "uncertain-creation"),
    document: {
      name: "Old name",
      creationId: "uncertain-creation",
      fileId: "old-file",
    },
  });
  await waitState(
    broker,
    "owner",
    "uncertain-before-save",
    "needs_reconciliation"
  );
  releasePreparation();
  await pending;
  await waitState(broker, "owner", "file-after-save", "succeeded");
  const dispatch = executor.dispatches.find(
    (item) => item.requestId === "file-after-save"
  );
  assert.deepEqual(dispatch?.quarantinedCreationIds, ["uncertain-creation"]);
  assert.ok(Object.isFrozen(dispatch?.quarantinedCreationIds));
  assert.equal(
    (await broker.get("owner", "uncertain-before-save")).state,
    "needs_reconciliation"
  );
});

test("file-only quarantine stays closed without capability or a known UNKNOWN CID", async (t) => {
  for (const kind of ["no-capability", "unknown-file", "same-file"] as const) {
    const executor = fakeExecutor({
      ...(kind === "no-capability"
        ? {}
        : { targetExclusionGuard: "creation-id-v1" as const }),
      execute: async () => ({
        kind: "unknown",
        reason: "Reply lost",
        turn: { kind: "released" },
      }),
    });
    const broker = await fileBackedBroker(directory(t), executor);
    await broker.submit("owner", {
      ...request("uncertain"),
      document:
        kind === "unknown-file"
          ? { name: "Old name", fileId: "old-file" }
          : {
              name: "Old name",
              creationId: "uncertain-creation",
              fileId: kind === "same-file" ? "new-file" : "old-file",
            },
    });
    await waitState(broker, "owner", "uncertain", "needs_reconciliation");
    const denied = await broker.submit("owner", {
      requestId: "file-target",
      code: "print('must not dispatch')",
      document: { name: "New name", fileId: "new-file" },
    });
    assert.equal(denied.state, "failed", kind);
    assert.equal(denied.error?.code, "DOCUMENT_REQUIRES_UNLOCK", kind);
    assert.equal(executor.dispatches.length, 1, kind);
  }
});

test("file-ID UNKNOWN retains its creation-ID alias across broker restart", async (t) => {
  const dir = directory(t);
  const executor = fakeExecutor({
    execute: async (input) =>
      input.requestId === "uncertain-file"
        ? {
            kind: "unknown",
            reason: "Reply was lost",
            turn: { kind: "released" },
            resolvedCreationId: "actual-creation",
          }
        : completed({ requestId: input.requestId }),
  });
  const first = await fileBackedBroker(dir, executor);
  await first.submit("owner-a", {
    requestId: "uncertain-file",
    code: "print('uncertain')",
    document: { name: "Cloud target", fileId: "cloud-file" },
  });
  await waitState(first, "owner-a", "uncertain-file", "needs_reconciliation");
  await first.internal.shutdown();

  const restored = await fileBackedBroker(dir, executor);
  await restored.submit("owner-b", request("unrelated", "other-creation"));
  await waitState(restored, "owner-b", "unrelated", "succeeded");
  const alias = await restored.submit(
    "owner-c",
    request("same-target", "actual-creation")
  );
  assert.equal(alias.state, "failed");
  assert.equal(alias.error?.code, "DOCUMENT_REQUIRES_UNLOCK");
  assert.equal(executor.dispatches.length, 2);
});

test("only verified not-dispatched evidence can re-admit an unresolved request", async (t) => {
  let attempts = 0;
  const executor = fakeExecutor({
    execute: async () => {
      attempts++;
      return attempts === 1
        ? {
            kind: "unknown",
            reason: "The first reply was lost",
            turn: { kind: "released" },
          }
        : completed({ attempt: attempts });
    },
    reconcile: async (input) => ({
      kind: "verified-not-dispatched",
      jobId: input.jobId,
      requestId: input.requestId,
      attempt: input.attempt,
      attemptId: input.attemptId,
      document: input.document,
      hashes: input.hashes,
      turn: { kind: "released" },
    }),
  });
  const broker = await fileBackedBroker(directory(t), executor);
  const original = await broker.submit("owner", request("verified-retry"));
  await waitState(broker, "owner", "verified-retry", "needs_reconciliation");
  const resumed = await broker.internal.reconcile(original.id);
  assert.equal(resumed.state, "queued");
  await waitState(broker, "owner", "verified-retry", "succeeded");
  assert.equal(attempts, 2);
});

test("a verified not-dispatched checkpoint cannot authorize a later dispatch attempt", async (t) => {
  let attempts = 0;
  let firstProof: Reconciliation | undefined;
  const executor = fakeExecutor({
    execute: async () => {
      attempts++;
      return {
        kind: "unknown",
        reason: "The fixture loses each reply",
        turn: { kind: "released" },
      };
    },
    reconcile: async (input) => {
      firstProof ??= {
        kind: "verified-not-dispatched",
        jobId: input.jobId,
        requestId: input.requestId,
        attempt: input.attempt,
        attemptId: input.attemptId,
        document: input.document,
        hashes: input.hashes,
        turn: { kind: "released" },
      };
      return firstProof;
    },
  });
  const broker = await fileBackedBroker(directory(t), executor);
  const admitted = await broker.submit("owner", request("stale-proof"));
  await waitState(broker, "owner", "stale-proof", "needs_reconciliation");
  await broker.internal.reconcile(admitted.id);
  await waitState(broker, "owner", "stale-proof", "needs_reconciliation");

  let staleProofError: unknown;
  try {
    await broker.internal.reconcile(admitted.id);
  } catch (error) {
    staleProofError = error;
  }
  await new Promise<void>((resolve) => setImmediate(resolve));
  assert.equal(
    (staleProofError as { code?: string } | undefined)?.code,
    "RECEIPT_MISMATCH"
  );
  assert.equal(attempts, 2);
  assert.equal(executor.dispatches.length, 2);
  assert.deepEqual(
    executor.dispatches.map(({ attempt }) => attempt),
    [1, 2]
  );
  assert.match(executor.dispatches[0]!.attemptId, /^[a-f0-9-]{36}$/);
  assert.notEqual(
    executor.dispatches[0]!.attemptId,
    executor.dispatches[1]!.attemptId
  );
});

test("unconfirmed physical release blocks all dispatch until the executor confirms release", async (t) => {
  let runtimeTurn: PhysicalTurn = { kind: "released" };
  const executor = fakeExecutor({
    execute: async (input) => {
      if (input.requestId === "held")
        return {
          kind: "unknown",
          reason: "The host turn remains active",
          turn: { kind: "held", reason: "Await host release evidence" },
        };
      return completed({ requestId: input.requestId });
    },
    recover: async () => runtimeTurn,
  });
  const broker = await fileBackedBroker(directory(t), executor);
  await broker.submit("client-a", request("held", "doc-held"));
  await waitState(broker, "client-a", "held", "needs_reconciliation");
  const other = await broker.submit("client-b", request("other", "doc-other"));
  await new Promise<void>((resolve) => setImmediate(resolve));
  assert.equal((await broker.get("client-b", "other")).state, "queued");
  assert.equal(executor.dispatches.length, 1);

  runtimeTurn = { kind: "released" };
  await broker.internal.refreshPhysicalTurn();
  await waitState(broker, "client-b", "other", "succeeded");
  assert.equal(executor.dispatches.length, 2);
  assert.equal(other.state, "queued");
});

test("reconciling one released job cannot release another job's held turn", async (t) => {
  const executor = fakeExecutor({
    execute: async (input) => ({
      kind: "unknown",
      reason: "Fixture lost observation",
      turn:
        input.requestId === "second-held"
          ? { kind: "held" }
          : { kind: "released" },
    }),
    reconcile: async (input) => ({
      kind: "verified-settled",
      jobId: input.jobId,
      requestId: input.requestId,
      attempt: input.attempt,
      attemptId: input.attemptId,
      document: input.document,
      hashes: input.hashes,
      outcome: { kind: "completed", result: { reconciled: true } },
      turn: { kind: "released" },
    }),
  });
  const broker = await fileBackedBroker(directory(t), executor);
  const first = await broker.submit(
    "owner",
    request("first-released", "doc-first")
  );
  await waitState(broker, "owner", "first-released", "needs_reconciliation");
  await broker.submit("owner", request("second-held", "doc-second"));
  await waitState(broker, "owner", "second-held", "needs_reconciliation");

  await broker.internal.reconcile(first.id);
  const queued = await broker.submit("owner", request("third", "doc-third"));
  await new Promise<void>((resolve) => setImmediate(resolve));
  assert.equal((await broker.get("owner", "third")).state, "queued");
  assert.equal(executor.dispatches.length, 2);

  await broker.internal.refreshPhysicalTurn();
  await waitState(broker, "owner", "third", "needs_reconciliation");
  assert.equal(executor.dispatches.length, 3);
  assert.equal(queued.state, "queued");
});

test("a durable reconciliation checkpoint is restored after a pre-snapshot crash", async (t) => {
  const dir = directory(t);
  let reconcileCalls = 0;
  let settledProof: Reconciliation | undefined;
  const firstExecutor = fakeExecutor({
    execute: async () => ({
      kind: "unknown",
      reason: "The result is initially unknown",
      turn: { kind: "released" },
    }),
    reconcile: async (input) => {
      reconcileCalls++;
      settledProof = {
        kind: "verified-settled",
        jobId: input.jobId,
        requestId: input.requestId,
        attempt: input.attempt,
        attemptId: input.attemptId,
        document: input.document,
        hashes: input.hashes,
        outcome: { kind: "completed", result: { recovered: true } },
        turn: { kind: "released" },
      };
      return settledProof;
    },
  });
  const broker = await fileBackedBroker(
    dir,
    firstExecutor,
    failBeforeSnapshotCommit(dir, (snapshot) =>
      Object.values(snapshot.jobs).some(
        (job) => job.state === "succeeded" && job.reconciliationSequence === 1
      )
    )
  );
  const admitted = await broker.submit("owner", request("reconcile-crash"));
  await waitState(broker, "owner", "reconcile-crash", "needs_reconciliation");
  await assert.rejects(broker.internal.reconcile(admitted.id), {
    code: "STORAGE_UNAVAILABLE",
  });

  const recoveredExecutor = fakeExecutor({
    reconcile: async () => {
      reconcileCalls++;
      return settledProof!;
    },
  });
  const reopened = await fileBackedBroker(dir, recoveredExecutor);
  let retryError: unknown;
  try {
    await reopened.internal.reconcile(admitted.id);
  } catch (error) {
    retryError = error;
  }
  const restored = await reopened.get("owner", "reconcile-crash");
  assert.equal(restored.state, "succeeded");
  assert.deepEqual(restored.result, { recovered: true });
  assert.equal(
    (retryError as { code?: string } | undefined)?.code,
    "INVALID_STATE"
  );
  assert.equal(reconcileCalls, 1);
  await reopened.submit(
    "another-owner",
    request("after-reconcile-crash", "creation-reconcile-crash")
  );
  await waitState(
    reopened,
    "another-owner",
    "after-reconcile-crash",
    "succeeded"
  );
  assert.equal(recoveredExecutor.dispatches.length, 1);
});

test("cancel only settles work that has not crossed dispatch", async (t) => {
  const executor = fakeExecutor();
  const broker = await fileBackedBroker(directory(t), executor);
  await broker.control("pause", "pause-request");
  const submitted = await broker.submit("client", request("cancel-me"));
  assert.equal(submitted.state, "queued");
  const cancelled = await broker.cancel("client", "cancel-me");
  assert.equal(cancelled.state, "cancelled");
  await broker.control("resume", "resume-request");
  await new Promise<void>((resolve) => setImmediate(resolve));
  assert.equal(executor.dispatches.length, 0);
  assert.equal(
    (await broker.submit("client", request("cancel-me"))).state,
    "cancelled"
  );
});

test("cancel leaves a succeeded job and its result unchanged", async (t) => {
  const broker = await fileBackedBroker(directory(t), fakeExecutor());
  await broker.submit("client", request("cancel-succeeded"));
  const succeeded = await waitState(
    broker,
    "client",
    "cancel-succeeded",
    "succeeded"
  );

  const afterCancel = await broker.cancel("client", "cancel-succeeded");

  assert.equal(afterCancel.state, "succeeded");
  assert.deepEqual(afterCancel.result, succeeded.result);
});

test("startPaused gates fresh preparing and queued jobs until explicit resume", async (t) => {
  const dir = directory(t);
  const snapshotStore = createSnapshotStore(dir);
  let releasePreparation!: () => void;
  let preparationStarted!: () => void;
  const preparationGate = new Promise<void>((resolve) => {
    releasePreparation = resolve;
  });
  const started = new Promise<void>((resolve) => {
    preparationStarted = resolve;
  });
  const executor = fakeExecutor({
    prepare: async (input) => {
      preparationStarted();
      await preparationGate;
      return new TextEncoder().encode(input.request.code);
    },
  });
  const broker = await fileBackedBroker(dir, executor, snapshotStore, true);
  assert.equal((await broker.status()).paused, true);
  assert.equal(
    JSON.parse(snapshotStore.restore() ?? "null").paused,
    true,
    "the fresh startup gate is persisted before scheduling"
  );

  const submitted = broker.submit("owner", request("fresh-start-paused"));
  await started;
  assert.equal(
    (await broker.get("owner", "fresh-start-paused")).state,
    "preparing"
  );
  assert.equal(executor.dispatches.length, 0);

  releasePreparation();
  assert.equal((await submitted).state, "queued");
  assert.equal((await broker.status()).paused, true);
  assert.equal(JSON.parse(snapshotStore.restore() ?? "null").paused, true);
  assert.equal(executor.dispatches.length, 0);

  await broker.control("resume", "resume-fresh-start-paused");
  await waitState(broker, "owner", "fresh-start-paused", "succeeded");
  assert.equal(executor.dispatches.length, 1);
});

test("startPaused restores a preparing job without dispatch until explicit resume", async (t) => {
  const dir = directory(t);
  const diskSnapshot = createSnapshotStore(dir);
  let preparingSnapshot: string | null = null;
  const snapshotStore: SnapshotStorePort = {
    restore: () => diskSnapshot.restore(),
    commit: (serialized) => {
      const snapshot = JSON.parse(serialized) as {
        jobs: Record<string, { state: string }>;
      };
      if (
        preparingSnapshot === null &&
        Object.values(snapshot.jobs).some((job) => job.state === "preparing")
      )
        preparingSnapshot = serialized;
      diskSnapshot.commit(serialized);
    },
  };
  let releasePreparation!: () => void;
  let preparationStarted!: () => void;
  const preparationGate = new Promise<void>((resolve) => {
    releasePreparation = resolve;
  });
  const started = new Promise<void>((resolve) => {
    preparationStarted = resolve;
  });
  const firstExecutor = fakeExecutor({
    prepare: async (input) => {
      preparationStarted();
      await preparationGate;
      return new TextEncoder().encode(input.request.code);
    },
  });
  const firstBroker = await createBroker({
    snapshotStore,
    evidenceStore: createBrokerEvidenceStore(dir),
    executor: firstExecutor,
  });
  const submitted = firstBroker.submit("owner", request("restored-preparing"));
  await started;
  assert.equal(
    (await firstBroker.get("owner", "restored-preparing")).state,
    "preparing"
  );
  assert.ok(preparingSnapshot);
  const draining = firstBroker.internal.shutdown();
  releasePreparation();
  await submitted;
  await draining;
  assert.equal(firstExecutor.dispatches.length, 0);

  const restoredSnapshot = JSON.parse(preparingSnapshot!) as {
    paused: boolean;
    jobs: Record<string, { state: string }>;
  };
  assert.equal(restoredSnapshot.paused, false);
  assert.ok(
    Object.values(restoredSnapshot.jobs).some(
      (job) => job.state === "preparing"
    )
  );
  diskSnapshot.commit(preparingSnapshot!);

  let releaseRestoredPreparation!: () => void;
  let restoredPreparationStarted!: () => void;
  let restoredPreparationCount = 0;
  const restoredPreparationGate = new Promise<void>((resolve) => {
    releaseRestoredPreparation = resolve;
  });
  const restoredStarted = new Promise<void>((resolve) => {
    restoredPreparationStarted = resolve;
  });
  const restoredExecutor = fakeExecutor({
    prepare: async (input) => {
      restoredPreparationCount++;
      restoredPreparationStarted();
      await restoredPreparationGate;
      return new TextEncoder().encode(input.request.code);
    },
  });
  const restored = await fileBackedBroker(
    dir,
    restoredExecutor,
    diskSnapshot,
    true
  );
  await new Promise<void>((resolve) => setImmediate(resolve));
  assert.equal(restoredPreparationCount, 0);
  assert.equal((await restored.status()).paused, true);
  assert.equal(
    (await restored.get("owner", "restored-preparing")).state,
    "preparing"
  );
  assert.equal(JSON.parse(diskSnapshot.restore() ?? "null").paused, true);
  assert.equal(restoredExecutor.dispatches.length, 0);

  await restored.control("resume", "resume-restored-preparing");
  await restoredStarted;
  releaseRestoredPreparation();
  await waitState(restored, "owner", "restored-preparing", "succeeded");
  await restored.control("resume", "resume-restored-preparing");
  await restored.control("resume", "resume-restored-preparing-again");
  assert.equal(restoredPreparationCount, 1);
  assert.equal(restoredExecutor.dispatches.length, 1);
});

test("startPaused overrides an unpaused restored queued snapshot", async (t) => {
  const dir = directory(t);
  const snapshotStore = createSnapshotStore(dir);
  const firstExecutor = fakeExecutor();
  const first = await fileBackedBroker(dir, firstExecutor, snapshotStore);
  await first.control("pause", "pause-before-restore");
  await first.submit("owner", request("restored-queued"));
  await waitState(first, "owner", "restored-queued", "queued");
  await first.internal.shutdown();
  assert.equal(firstExecutor.dispatches.length, 0);

  const stored = JSON.parse(snapshotStore.restore() ?? "null") as {
    paused: boolean;
  };
  assert.equal(stored.paused, true);
  snapshotStore.commit(JSON.stringify({ ...stored, paused: false }));

  const restoredExecutor = fakeExecutor();
  const restored = await fileBackedBroker(
    dir,
    restoredExecutor,
    snapshotStore,
    true
  );
  assert.equal((await restored.status()).paused, true);
  assert.equal(
    (await restored.get("owner", "restored-queued")).state,
    "preparing"
  );
  assert.equal(restoredExecutor.dispatches.length, 0);
  assert.equal(JSON.parse(snapshotStore.restore() ?? "null").paused, true);

  await restored.control("resume", "resume-restored-queued");
  await waitState(restored, "owner", "restored-queued", "succeeded");
  assert.equal(restoredExecutor.dispatches.length, 1);
});

test("startup pause preserves exact cancellation and its restored terminal state", async (t) => {
  const dir = directory(t);
  const snapshotStore = createSnapshotStore(dir);
  const firstExecutor = fakeExecutor();
  const first = await fileBackedBroker(dir, firstExecutor, snapshotStore, true);
  await first.submit("owner", request("cancel-after-start-pause"));
  await first.submit("owner", request("keep-after-start-pause"));
  await waitState(first, "owner", "cancel-after-start-pause", "queued");
  await waitState(first, "owner", "keep-after-start-pause", "queued");
  assert.equal((await first.status()).paused, true);
  assert.equal(firstExecutor.dispatches.length, 0);

  assert.equal(
    (await first.cancel("owner", "cancel-after-start-pause")).state,
    "cancelled"
  );
  assert.equal(
    (await first.get("owner", "keep-after-start-pause")).state,
    "queued"
  );
  await first.internal.shutdown();

  const restartedExecutor = fakeExecutor();
  const restarted = await fileBackedBroker(
    dir,
    restartedExecutor,
    snapshotStore
  );
  assert.equal((await restarted.status()).paused, true);
  assert.equal(
    (await restarted.get("owner", "cancel-after-start-pause")).state,
    "cancelled"
  );
  await waitState(restarted, "owner", "keep-after-start-pause", "queued");
  assert.equal(restartedExecutor.dispatches.length, 0);

  await restarted.control("resume", "resume-after-start-pause-cancel");
  await waitState(restarted, "owner", "keep-after-start-pause", "succeeded");
  assert.equal(
    (await restarted.get("owner", "cancel-after-start-pause")).state,
    "cancelled"
  );
  assert.deepEqual(
    restartedExecutor.dispatches.map((dispatch) => dispatch.requestId),
    ["keep-after-start-pause"]
  );
});

test("startup pause preserves UNKNOWN quarantine without replay or reconciliation", async (t) => {
  const dir = directory(t);
  let reconcileCalls = 0;
  const firstExecutor = fakeExecutor({
    execute: async () => ({
      kind: "unknown",
      reason: "The execution reply was lost",
      turn: { kind: "released" },
    }),
    reconcile: async () => {
      reconcileCalls++;
      throw new Error("UNKNOWN must not be reconciled automatically");
    },
  });
  const first = await fileBackedBroker(dir, firstExecutor);
  await first.submit("owner", request("unknown-start-pause", "unknown-target"));
  await waitState(
    first,
    "owner",
    "unknown-start-pause",
    "needs_reconciliation"
  );
  await first.internal.shutdown();

  const restartedExecutor = fakeExecutor({
    reconcile: async () => {
      reconcileCalls++;
      throw new Error("UNKNOWN must not be reconciled automatically");
    },
  });
  const restarted = await fileBackedBroker(
    dir,
    restartedExecutor,
    createSnapshotStore(dir),
    true
  );
  assert.equal((await restarted.status()).paused, true);
  assert.equal(
    (await restarted.get("owner", "unknown-start-pause")).state,
    "needs_reconciliation"
  );
  const denied = await restarted.submit(
    "owner",
    request("retry-unknown-start-pause", "unknown-target")
  );
  assert.equal(denied.state, "failed");
  assert.equal(denied.error?.code, "DOCUMENT_REQUIRES_UNLOCK");
  assert.equal(restartedExecutor.dispatches.length, 0);
  assert.equal(reconcileCalls, 0);
});

test("shutdown drains preparation and prevents writes after store ownership release", async (t) => {
  const dir = directory(t);
  const store = createSnapshotStore(dir);
  let commits = 0;
  const snapshotStore: SnapshotStorePort = {
    restore: () => store.restore(),
    commit: (serialized) => {
      commits++;
      store.commit(serialized);
    },
  };
  let releasePreparation!: () => void;
  let preparationStarted!: () => void;
  const preparationGate = new Promise<void>((resolve) => {
    releasePreparation = resolve;
  });
  const started = new Promise<void>((resolve) => {
    preparationStarted = resolve;
  });
  const executor = fakeExecutor({
    prepare: async (input) => {
      preparationStarted();
      await preparationGate;
      return new TextEncoder().encode(input.request.code);
    },
  });
  const broker = await fileBackedBroker(dir, executor, snapshotStore);
  const submitted = broker.submit("owner", request("shutdown-during-prepare"));
  await started;

  const draining = broker.internal.shutdown();
  await assert.rejects(
    broker.submit("owner", request("rejected-during-shutdown")),
    { code: "BROKER_SHUTTING_DOWN" }
  );
  releasePreparation();
  await Promise.all([submitted, draining]);
  const committedAtDrain = commits;
  await new Promise<void>((resolve) => setImmediate(resolve));

  assert.equal(
    (await broker.get("owner", "shutdown-during-prepare")).state,
    "queued"
  );
  assert.equal(executor.dispatches.length, 0);
  assert.equal(commits, committedAtDrain);
});

test("shutdown drains a reentrant dispatch callback before returning", async (t) => {
  const dir = directory(t);
  const store = createSnapshotStore(dir);
  let commits = 0;
  const snapshotStore: SnapshotStorePort = {
    restore: () => store.restore(),
    commit: (serialized) => {
      commits++;
      store.commit(serialized);
    },
  };
  let reconcileCalls = 0;
  let releaseExecution!: () => void;
  let executionStarted!: () => void;
  const executionGate = new Promise<void>((resolve) => {
    releaseExecution = resolve;
  });
  const started = new Promise<void>((resolve) => {
    executionStarted = resolve;
  });
  let shutdownPromise: Promise<void> | undefined;
  let shutdownFinished = false;
  const executor = fakeExecutor({
    execute: async () => {
      shutdownPromise = broker.internal.shutdown().then(() => {
        shutdownFinished = true;
      });
      executionStarted();
      await executionGate;
      return {
        kind: "unknown",
        reason: "The reply was lost",
        turn: { kind: "released" },
      };
    },
    reconcile: async () => {
      reconcileCalls++;
      throw new Error("shutdown must not reconcile");
    },
  });
  const broker = await fileBackedBroker(dir, executor, snapshotStore);
  await broker.submit("owner", request("unknown-before-shutdown"));
  await started;

  assert.ok(shutdownPromise);
  await Promise.resolve();
  assert.equal(shutdownFinished, false);
  releaseExecution();
  await shutdownPromise;
  const commitsAtShutdown = commits;
  await new Promise<void>((resolve) => setImmediate(resolve));

  const unresolved = await broker.get("owner", "unknown-before-shutdown");
  assert.equal(unresolved.state, "needs_reconciliation");
  assert.equal(executor.dispatches.length, 1);
  assert.equal(reconcileCalls, 0);
  assert.equal(commits, commitsAtShutdown);
  await assert.rejects(broker.internal.reconcile(unresolved.id), {
    code: "BROKER_SHUTTING_DOWN",
  });
});

test("shutdown preserves UNKNOWN without reconciling or replaying it", async (t) => {
  let reconcileCalls = 0;
  let releaseExecution!: () => void;
  let executionStarted!: () => void;
  const executionGate = new Promise<void>((resolve) => {
    releaseExecution = resolve;
  });
  const started = new Promise<void>((resolve) => {
    executionStarted = resolve;
  });
  const executor = fakeExecutor({
    execute: async () => {
      executionStarted();
      await executionGate;
      return {
        kind: "unknown",
        reason: "The reply was lost",
        turn: { kind: "released" },
      };
    },
    reconcile: async () => {
      reconcileCalls++;
      throw new Error("shutdown must not reconcile");
    },
  });
  const broker = await fileBackedBroker(directory(t), executor);
  await broker.submit("owner", request("unknown-before-shutdown"));
  await started;

  let shutdownFinished = false;
  const draining = broker.internal.shutdown().then(() => {
    shutdownFinished = true;
  });
  await Promise.resolve();
  assert.equal(shutdownFinished, false);
  releaseExecution();
  await draining;

  const unresolved = await broker.get("owner", "unknown-before-shutdown");
  assert.equal(unresolved.state, "needs_reconciliation");
  assert.equal(executor.dispatches.length, 1);
  assert.equal(reconcileCalls, 0);
  await assert.rejects(broker.internal.reconcile(unresolved.id), {
    code: "BROKER_SHUTTING_DOWN",
  });
});

test("a durable cancellation response is restored before a queued job can resume", async (t) => {
  const dir = directory(t);
  const firstExecutor = fakeExecutor();
  const broker = await fileBackedBroker(
    dir,
    firstExecutor,
    failBeforeSnapshotCommit(dir, (snapshot) =>
      Object.values(snapshot.jobs).some((job) => job.state === "cancelled")
    )
  );
  await broker.control("pause", "pause-before-cancel-crash");
  await broker.submit("owner", request("cancel-crash"));
  await waitState(broker, "owner", "cancel-crash", "queued");
  await assert.rejects(broker.cancel("owner", "cancel-crash"), {
    code: "STORAGE_UNAVAILABLE",
  });

  const resumedExecutor = fakeExecutor();
  const reopened = await fileBackedBroker(dir, resumedExecutor);
  await reopened.control("resume", "resume-after-cancel-crash");
  const restored = await waitFor(
    () => reopened.get("owner", "cancel-crash"),
    (job) => ["succeeded", "cancelled"].includes(job.state),
    "cancel recovery"
  );
  assert.equal(restored.state, "cancelled");
  assert.equal(resumedExecutor.dispatches.length, 0);
});

test("a retry cancellation is restored from its pre-dispatch response after a crash", async (t) => {
  const dir = directory(t);
  let reconcileCalls = 0;
  const firstExecutor = fakeExecutor({
    execute: async () => ({
      kind: "unknown",
      reason: "The first dispatch reply was lost",
      turn: { kind: "released" },
    }),
    reconcile: async (input) => {
      reconcileCalls++;
      return {
        kind: "verified-not-dispatched",
        jobId: input.jobId,
        requestId: input.requestId,
        attempt: input.attempt,
        attemptId: input.attemptId,
        document: input.document,
        hashes: input.hashes,
        turn: { kind: "released" },
      };
    },
  });
  const broker = await fileBackedBroker(
    dir,
    firstExecutor,
    failBeforeSnapshotCommit(dir, (snapshot) =>
      Object.values(snapshot.jobs).some(
        (job) => job.state === "cancelled" && job.attempt === 1
      )
    )
  );
  await broker.control("pause", "pause-before-first-attempt");
  await broker.submit("owner", request("retry-cancel-crash"));
  await broker.control("resume", "resume-first-attempt");
  await waitState(
    broker,
    "owner",
    "retry-cancel-crash",
    "needs_reconciliation"
  );
  await broker.control("pause", "pause-before-reconciliation");
  const unresolved = await broker.get("owner", "retry-cancel-crash");
  const readmitted = await broker.internal.reconcile(unresolved.id);
  assert.equal(readmitted.state, "queued");
  await assert.rejects(broker.cancel("owner", "retry-cancel-crash"), {
    code: "STORAGE_UNAVAILABLE",
  });

  const resumedExecutor = fakeExecutor();
  const reopened = await fileBackedBroker(dir, resumedExecutor);
  const restored = await reopened.get("owner", "retry-cancel-crash");
  const response = JSON.parse(
    fs.readFileSync(
      path.join(dir, "jobs", unresolved.id, "response-2.json"),
      "utf8"
    )
  ) as { attempt: number; attemptId: string | null; outcome: { kind: string } };
  assert.equal(restored.state, "cancelled");
  assert.equal(response.attempt, 2);
  assert.equal(response.attemptId, null);
  assert.equal(response.outcome.kind, "cancelled");
  assert.equal(reconcileCalls, 1);
  assert.equal(resumedExecutor.dispatches.length, 0);
});

test(
  "restart converts an observed in-flight send to UNKNOWN and never replays it",
  { timeout: 20_000 },
  async (t) => {
    const dir = directory(t);
    const workerPath = path.join(
      process.cwd(),
      "tests/broker-fixtures/in-flight-worker.cjs"
    );
    const worker: ChildProcess = spawn(process.execPath, [workerPath, dir], {
      cwd: process.cwd(),
      stdio: ["ignore", "pipe", "pipe"],
    });
    let output = "";
    const dispatched = new Promise<void>((resolve, reject) => {
      worker.stdout?.on("data", (chunk: Buffer) => {
        output += chunk.toString("utf8");
        if (output.includes("PHYSICAL_DISPATCH")) resolve();
      });
      worker.once("error", reject);
      worker.once("exit", (code) => {
        if (!output.includes("PHYSICAL_DISPATCH"))
          reject(new Error(`worker exited before dispatch (${code})`));
      });
    });
    try {
      await dispatched;
    } catch (error) {
      const exit = once(worker, "exit");
      worker.kill("SIGKILL");
      await exit;
      throw error;
    }
    const exit = once(worker, "exit");
    worker.kill("SIGKILL");
    await exit;

    let dispatchCount = 0;
    const executor = fakeExecutor({
      execute: async () => {
        dispatchCount++;
        return completed();
      },
    });
    const broker = await fileBackedBroker(dir, executor);
    const recovered = await broker.get("restart-owner", "restart-request");
    assert.equal(recovered.state, "needs_reconciliation");
    assert.equal(dispatchCount, 0);
    const duplicate = await broker.submit(
      "restart-owner",
      request("restart-request", "restart-document", "print('restart-request')")
    );
    assert.equal(duplicate.id, recovered.id);
    assert.equal(duplicate.state, "needs_reconciliation");
    assert.equal(dispatchCount, 0);

    await broker.submit(
      "restart-owner",
      request("new-document", "other-document")
    );
    await waitState(broker, "restart-owner", "new-document", "succeeded");
    assert.equal(dispatchCount, 1);
  }
);

test("terminal response evidence is durable and restored for its owner only", async (t) => {
  const dir = directory(t);
  const executor = fakeExecutor({
    execute: async () => completed({ durable: true }),
  });
  const broker = await fileBackedBroker(dir, executor);
  const accepted = await broker.submit("owner", request("durable"));
  await waitState(broker, "owner", "durable", "succeeded");
  const responsePath = path.join(dir, "jobs", accepted.id, "response-1.json");
  const response = JSON.parse(fs.readFileSync(responsePath, "utf8")) as {
    attempt: number;
    attemptId: string | null;
    hashes: { inputHash: string; sourceHash: string };
    outcome: { kind: string };
  };
  const dispatch = JSON.parse(
    fs.readFileSync(
      path.join(dir, "jobs", accepted.id, "dispatch-1.json"),
      "utf8"
    )
  ) as {
    attempt: number;
    attemptId: string;
    hashes: { inputHash: string; sourceHash: string };
  };
  const requestEvidence = JSON.parse(
    fs.readFileSync(path.join(dir, "jobs", accepted.id, "request.json"), "utf8")
  ) as {
    hashes: { inputHash: string; sourceHash: string };
  };
  assert.match(response.hashes.inputHash, /^[a-f0-9]{64}$/);
  assert.match(response.hashes.sourceHash, /^[a-f0-9]{64}$/);
  assert.deepEqual(dispatch.hashes, requestEvidence.hashes);
  assert.deepEqual(response.hashes, requestEvidence.hashes);
  assert.equal(response.attempt, dispatch.attempt);
  assert.equal(response.attemptId, dispatch.attemptId);
  assert.equal(
    new TextDecoder().decode(executor.dispatches[0]!.sourceBytes),
    'print("durable")'
  );
  assert.equal(response.outcome.kind, "completed");

  const reopened = await fileBackedBroker(dir, fakeExecutor());
  assert.deepEqual(
    await reopened.get("owner", "durable"),
    await broker.get("owner", "durable")
  );
  await assert.rejects(reopened.get("not-owner", "durable"), {
    code: "JOB_NOT_FOUND",
  });
});

test("an unresolved snapshot journal prevents startup recovery and SDK calls", async (t) => {
  const dir = directory(t);
  const broker = await fileBackedBroker(dir, fakeExecutor());
  await broker.control("pause", "pause-before-storage-fault");
  fs.writeFileSync(
    path.join(dir, "queue-state.pending.json"),
    '{"recoveryRequired":true}',
    { mode: 0o600 }
  );
  let recoverCalls = 0;
  await assert.rejects(
    fileBackedBroker(
      dir,
      fakeExecutor({
        recover: async () => {
          recoverCalls++;
          return { kind: "released" };
        },
      })
    ),
    { code: "STORAGE_UNAVAILABLE" }
  );
  assert.equal(recoverCalls, 0);
});
