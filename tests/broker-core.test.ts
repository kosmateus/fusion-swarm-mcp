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
} from "../src/broker";
import { createBroker } from "../src/broker";
import {
  createBrokerEvidenceStore,
  createSnapshotStore,
} from "../src/broker/store";
import type { ExecuteRequest, JobView, JsonValue } from "../src/contracts";

function directory(t: TestContext): string {
  const value = fs.mkdtempSync(path.join(os.tmpdir(), "broker-core-"));
  t.after(() => fs.rmSync(value, { recursive: true, force: true }));
  return value;
}

function fileBackedBroker(dir: string, executor: ExecutorPort) {
  return createBroker({
    snapshotStore: createSnapshotStore(dir),
    evidenceStore: createBrokerEvidenceStore(dir),
    executor,
  });
}

function request(
  requestId: string,
  creationId = `creation-${requestId}`,
  code = `print("${requestId}")`,
): ExecuteRequest {
  return {
    requestId,
    code,
    document: { name: creationId, creationId },
  };
}

function completed(result: JsonValue = { ok: true }): ExecutionOutcome {
  return {
    kind: "completed",
    result,
    turn: { kind: "released" },
  };
}

function waitFor<T>(
  read: () => Promise<T>,
  predicate: (value: T) => boolean,
  label: string,
): Promise<T> {
  return (async () => {
    for (let attempt = 0; attempt < 500; attempt++) {
      const value = await read();
      if (predicate(value)) return value;
      await new Promise<void>((resolve) => setImmediate(resolve));
    }
    assert.fail(`Timed out waiting for ${label}`);
  })();
}

function fakeExecutor(
  options: {
    prepare?: (input: PrepareRequest) => Promise<Uint8Array>;
    execute?: (input: DispatchRequest) => Promise<ExecutionOutcome>;
    recover?: () => Promise<PhysicalTurn>;
    reconcile?: (input: RecoveryRequest) => Promise<Reconciliation>;
  } = {},
): ExecutorPort & {
  readonly dispatches: DispatchRequest[];
  readonly maximumActive: () => number;
} {
  const dispatches: DispatchRequest[] = [];
  let active = 0;
  let maximumActive = 0;
  return {
    async prepare(input) {
      return options.prepare
        ? options.prepare(input)
        : new TextEncoder().encode(input.request.code);
    },
    async execute(input) {
      active++;
      maximumActive = Math.max(maximumActive, active);
      dispatches.push(input);
      try {
        return options.execute ? await options.execute(input) : completed();
      } finally {
        active--;
      }
    },
    async recover() {
      return options.recover ? options.recover() : { kind: "released" };
    },
    async reconcile(input) {
      return options.reconcile
      ? options.reconcile(input)
        : {
            kind: "unresolved",
            jobId: input.jobId,
            requestId: input.requestId,
            document: input.document,
            hashes: input.hashes,
            turn: { kind: "unknown", reason: "No fixture evidence" },
          };
    },
    dispatches,
    maximumActive: () => maximumActive,
  };
}

async function waitState(
  broker: Awaited<ReturnType<typeof createBroker>>,
  clientId: string,
  requestId: string,
  state: JobView["state"],
): Promise<JobView> {
  return waitFor(
    () => broker.get(clientId, requestId),
    (job) => job.state === state,
    `${requestId} to reach ${state}`,
  );
}

test("request IDs are owner-scoped, immutable, and public views omit source code", async (t) => {
  const executor = fakeExecutor({
    async execute(input) {
      return completed({ sourceHash: input.hashes.sourceHash });
    },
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
  assert.doesNotMatch(JSON.stringify(await broker.get("client-a", "same")), /secret source/);

  await assert.rejects(
    broker.submit("client-a", {
      ...originalRequest,
      code: "print('changed')",
    }),
    { code: "REQUEST_CONFLICT" },
  );
  await assert.rejects(broker.get("client-b", "same"), {
    code: "JOB_NOT_FOUND",
  });
  await assert.rejects(broker.cancel("client-b", "same"), {
    code: "JOB_NOT_FOUND",
  });

  const peer = await broker.submit(
    "client-b",
    request("same", "doc-b", "print('peer secret')"),
  );
  assert.notEqual(peer.id, first.id);
  await waitState(broker, "client-b", "same", "succeeded");
  assert.equal(executor.dispatches.length, 2);
  assert.notDeepEqual(
    (await broker.get("client-a", "same")).result,
    (await broker.get("client-b", "same")).result,
  );
  assert.doesNotMatch(
    JSON.stringify(await broker.get("client-b", "same")),
    /peer secret/,
  );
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
    async prepare(input) {
      preparing++;
      maximumPreparing = Math.max(maximumPreparing, preparing);
      if (preparing === 10) tenPrepared();
      await preparationGate;
      preparing--;
      return new TextEncoder().encode(input.request.code);
    },
    async execute() {
      executionStarted();
      await executionGate;
      return completed();
    },
  });
  const broker = await fileBackedBroker(directory(t), executor);
  const submitted = Array.from({ length: 12 }, (_, index) =>
    broker.submit("parallel-client", request(`parallel-${index}`)),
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
    "sending",
  );
  releaseExecution();
  for (const job of jobs)
    await waitState(broker, "parallel-client", job.requestId, "succeeded");
  assert.equal(executor.maximumActive(), 1);
  assert.equal(executor.dispatches.length, 12);
});

test("released UNKNOWN quarantines only its document; verified evidence clears it", async (t) => {
  const executor = fakeExecutor({
    async execute(input) {
      if (input.requestId === "uncertain")
        return {
          kind: "unknown",
          reason: "Reply was lost",
          turn: { kind: "released" },
        };
      return completed({ requestId: input.requestId });
    },
    async reconcile(input) {
      return {
        kind: "verified-settled",
        jobId: input.jobId,
        requestId: input.requestId,
        document: input.document,
        hashes: input.hashes,
        outcome: { kind: "completed", result: { reconciled: true } },
        turn: { kind: "released" },
      };
    },
  });
  const broker = await fileBackedBroker(directory(t), executor);
  const uncertain = await broker.submit(
    "owner-a",
    request("uncertain", "shared-document"),
  );
  await waitState(broker, "owner-a", "uncertain", "needs_reconciliation");

  const conflict = await broker.submit(
    "owner-b",
    request("conflict", "shared-document"),
  );
  assert.equal(conflict.state, "failed");
  assert.equal(conflict.error?.code, "DOCUMENT_REQUIRES_UNLOCK");
  assert.equal(executor.dispatches.length, 1);

  const independent = await broker.submit(
    "owner-b",
    request("independent", "other-document"),
  );
  await waitState(broker, "owner-b", "independent", "succeeded");
  assert.equal(executor.dispatches.length, 2);

  const resolved = await broker.internal.reconcile(uncertain.id);
  assert.equal(resolved.state, "succeeded");
  assert.deepEqual(resolved.result, { reconciled: true });
  const readmitted = await broker.submit(
    "owner-c",
    request("after-reconcile", "shared-document"),
  );
  await waitState(broker, "owner-c", "after-reconcile", "succeeded");
  assert.equal(readmitted.state, "queued");
  assert.equal(executor.dispatches.length, 3);
});

test("only verified not-dispatched evidence can re-admit an unresolved request", async (t) => {
  let attempts = 0;
  const executor = fakeExecutor({
    async execute() {
      attempts++;
      return attempts === 1
        ? {
            kind: "unknown",
            reason: "The first reply was lost",
            turn: { kind: "released" },
          }
        : completed({ attempt: attempts });
    },
    async reconcile(input) {
      return {
        kind: "verified-not-dispatched",
        jobId: input.jobId,
        requestId: input.requestId,
        document: input.document,
        hashes: input.hashes,
        turn: { kind: "released" },
      };
    },
  });
  const broker = await fileBackedBroker(directory(t), executor);
  const original = await broker.submit("owner", request("verified-retry"));
  await waitState(broker, "owner", "verified-retry", "needs_reconciliation");
  const resumed = await broker.internal.reconcile(original.id);
  assert.equal(resumed.state, "queued");
  await waitState(broker, "owner", "verified-retry", "succeeded");
  assert.equal(attempts, 2);
});

test("unconfirmed physical release blocks all dispatch until the executor confirms release", async (t) => {
  let runtimeTurn: PhysicalTurn = { kind: "released" };
  const executor = fakeExecutor({
    async execute(input) {
      if (input.requestId === "held")
        return {
          kind: "unknown",
          reason: "The host turn remains active",
          turn: { kind: "held", reason: "Await host release evidence" },
        };
      return completed({ requestId: input.requestId });
    },
    async recover() {
      return runtimeTurn;
    },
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
    async execute(input) {
      return {
        kind: "unknown",
        reason: "Fixture lost observation",
        turn:
          input.requestId === "second-held"
            ? { kind: "held" }
            : { kind: "released" },
      };
    },
    async reconcile(input) {
      return {
        kind: "verified-settled",
        jobId: input.jobId,
        requestId: input.requestId,
        document: input.document,
        hashes: input.hashes,
        outcome: { kind: "completed", result: { reconciled: true } },
        turn: { kind: "released" },
      };
    },
  });
  const broker = await fileBackedBroker(directory(t), executor);
  const first = await broker.submit("owner", request("first-released", "doc-first"));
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
    "cancelled",
  );
});

test(
  "restart converts an observed in-flight send to UNKNOWN and never replays it",
  { timeout: 20_000 },
  async (t) => {
  const dir = directory(t);
  const workerPath = path.join(
    process.cwd(),
    "tests/broker-fixtures/in-flight-worker.cjs",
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
    async execute() {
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
    request("restart-request", "restart-document", "print('restart-request')"),
  );
  assert.equal(duplicate.id, recovered.id);
  assert.equal(duplicate.state, "needs_reconciliation");
  assert.equal(dispatchCount, 0);

  await broker.submit("restart-owner", request("new-document", "other-document"));
  await waitState(broker, "restart-owner", "new-document", "succeeded");
  assert.equal(dispatchCount, 1);
  },
);

test("terminal response evidence is durable and restored for its owner only", async (t) => {
  const dir = directory(t);
  const executor = fakeExecutor({
    async execute() {
      return completed({ durable: true });
    },
  });
  const broker = await fileBackedBroker(dir, executor);
  const accepted = await broker.submit("owner", request("durable"));
  await waitState(broker, "owner", "durable", "succeeded");
  const responsePath = path.join(dir, "jobs", accepted.id, "response-1.json");
  const response = JSON.parse(fs.readFileSync(responsePath, "utf8")) as {
    hashes: { inputHash: string; sourceHash: string };
    outcome: { kind: string };
  };
  const dispatch = JSON.parse(
    fs.readFileSync(path.join(dir, "jobs", accepted.id, "dispatch-1.json"), "utf8"),
  ) as {
    hashes: { inputHash: string; sourceHash: string };
  };
  const requestEvidence = JSON.parse(
    fs.readFileSync(path.join(dir, "jobs", accepted.id, "request.json"), "utf8"),
  ) as {
    hashes: { inputHash: string; sourceHash: string };
  };
  assert.match(response.hashes.inputHash, /^[a-f0-9]{64}$/);
  assert.match(response.hashes.sourceHash, /^[a-f0-9]{64}$/);
  assert.deepEqual(dispatch.hashes, requestEvidence.hashes);
  assert.deepEqual(response.hashes, requestEvidence.hashes);
  assert.equal(
    new TextDecoder().decode(executor.dispatches[0]!.sourceBytes),
    "print(\"durable\")",
  );
  assert.equal(response.outcome.kind, "completed");

  const reopened = await fileBackedBroker(dir, fakeExecutor());
  assert.deepEqual(await reopened.get("owner", "durable"), await broker.get("owner", "durable"));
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
    { mode: 0o600 },
  );
  let recoverCalls = 0;
  await assert.rejects(
    fileBackedBroker(
      dir,
      fakeExecutor({
        async recover() {
          recoverCalls++;
          return { kind: "released" };
        },
      }),
    ),
    { code: "STORAGE_UNAVAILABLE" },
  );
  assert.equal(recoverCalls, 0);
});
