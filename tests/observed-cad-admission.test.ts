import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import test from "node:test";
import {
  hostOperationRequestId,
  type BrokerPort,
  type BrokerSnapshot,
  type ExecuteRequest,
  type JobView,
  type OperationRequest,
} from "../src/contracts";
import { assertRawCadAdmissionRequest } from "../src/cad/admission-context";
import { cadObservedChildRequestId } from "../src/cad/observed-advance";
import { createCadObservationJournal } from "../src/cad/observed-journal";
import type { CadObservedRoot } from "../src/cad/observed-advance";
import type { CadMethodModule } from "../src/cad/types";
import { createBrokerIpcClient } from "../src/ipc/client";
import { listenBrokerIpc } from "../src/ipc/server";
import { createObservedCadAdmission } from "../src/runtime/observed-cad-admission";

const hash = (value: string): string =>
  createHash("sha256").update(value).digest("hex");

const operation: OperationRequest = {
  requestId: "joint-evaluate",
  operation: "fixture.observed-continuation",
  data: { joint: "Owned Joint", motionType: "forged-client-value" },
  document: { name: "Owned", creationId: "owned-cid" },
};

const motionValue = { motionType: "accepted-child-rotation" };
const motionObservation = {
  stdout: JSON.stringify(motionValue),
  stderr: "",
  returnValue: null,
};
const buildId = hash("observed-cad-admission-build");

const prepared = (
  root: CadObservedRoot,
  index: number,
  code: string
): { readonly request: ExecuteRequest; readonly sourceHash: string } => ({
  request: {
    requestId: cadObservedChildRequestId(root, index),
    document: root.input.document,
    code,
  },
  sourceHash: hash(code),
});

const method: CadMethodModule = {
  operation: operation.operation,
  roots: [],
  conditions: {},
  definitions: [],
  sources: [],
  buildWrapper: () => "pass\n",
  createObservedPlanner: ({ build }) => ({
    currentBuildId: () => build.currentBuildId(),
    withBuild: (expected, admit) => build.withBuild(expected, admit),
    next: (root, observations) => {
      assert.equal(root.input.operation, operation.operation);
      if (observations.length === 0)
        return {
          kind: "observe",
          prepared: prepared(root, 0, "# observe method-owned joint state"),
        };
      assert.deepEqual(observations, [motionObservation]);
      return {
        kind: "execute",
        prepared: prepared(
          root,
          1,
          `# verify ${JSON.stringify(observations[0])} before execution`
        ),
      };
    },
  }),
};

class FakeBroker implements BrokerPort {
  readonly requests: ExecuteRequest[] = [];
  readonly jobs = new Map<string, JobView>();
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

  async submit(_clientId: string, request: ExecuteRequest): Promise<JobView> {
    this.requests.push(request);
    const job: JobView = {
      id: `job-${this.requests.length}`,
      requestId: request.requestId,
      state: "queued",
      sourceHash: hash(request.code),
    };
    this.jobs.set(request.requestId, job);
    if (this.loseNextSubmitReply) {
      this.loseNextSubmitReply = false;
      throw new Error("Submit reply lost after acceptance");
    }
    return job;
  }

  async get(_clientId: string, requestId: string): Promise<JobView> {
    this.getRequests.push(requestId);
    const barrier = this.getBarrier;
    if (barrier?.requestId === requestId) {
      this.getBarrier = undefined;
      barrier.enter();
      await barrier.wait;
    }
    const job = this.jobs.get(requestId);
    if (!job)
      throw Object.assign(new Error("NOT_FOUND"), { code: "NOT_FOUND" });
    return job;
  }

  async cancel(_clientId: string, requestId: string): Promise<JobView> {
    this.cancelRequests.push(requestId);
    const job = await this.get("", requestId);
    if (job.state !== "preparing" && job.state !== "queued") return job;
    const cancelled = { ...job, state: "cancelled" as const };
    this.jobs.set(requestId, cancelled);
    return cancelled;
  }

  async status(): Promise<BrokerSnapshot> {
    return {
      instanceId: "fixture",
      generation: 1,
      paused: false,
      active: null,
      unresolved: 0,
    };
  }

  async control(): Promise<BrokerSnapshot> {
    return this.status();
  }

  succeed(requestId: string, result: NonNullable<JobView["result"]>): void {
    const current = this.jobs.get(requestId);
    assert.ok(current);
    this.jobs.set(requestId, { ...current, state: "succeeded", result });
  }

  setState(requestId: string, state: JobView["state"]): void {
    const current = this.jobs.get(requestId);
    assert.ok(current);
    this.jobs.set(requestId, { ...current, state });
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
  const journalDirectory = path.join(directory, "journal");
  const journal = createCadObservationJournal(journalDirectory);
  const broker = new FakeBroker();
  const createAdmission = () =>
    createObservedCadAdmission({
      sourceRoot: directory,
      buildId,
      methods,
      journal,
      broker,
      fallback: async (clientId, input) => ({
        id: "fallback",
        requestId: hostOperationRequestId(clientId, input.requestId),
        state: "queued",
        sourceHash: hash("fallback"),
      }),
      assertOwner: () => {},
    });
  let admission = createAdmission();
  const endpoint = path.join(directory, "broker.sock");
  const server = await listenBrokerIpc(
    endpoint,
    async (message) => {
      switch (message.method) {
        case "cad-submit":
          return admission.submitOperation(message.clientId, message.input);
        case "get":
          return admission.get(message.clientId, message.input.requestId);
        case "cancel":
          return admission.cancel(message.clientId, message.input.requestId);
        case "submit":
          assertRawCadAdmissionRequest(message.input);
          return broker.submit(message.clientId, message.input);
        case "discover-open-documents":
          throw new Error(`Unexpected ${message.method} request`);
        case "cloud-file-inspect":
          throw new Error(`Unexpected ${message.method} request`);
        case "status":
          return broker.status();
        case "control":
          return broker.control();
      }
    },
    { assertOwner: () => {} }
  );
  const frames: Buffer[] = [];
  return {
    broker,
    client: createBrokerIpcClient(endpoint, {
      captureRequestFrame: (frame) => frames.push(frame),
    }),
    directory,
    frames,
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
      admission = createAdmission();
    },
    close: async () => {
      await server.close();
      fs.rmSync(directory, { recursive: true });
    },
  };
};

const rootRequestId = (clientId: string, input = operation): string =>
  hostOperationRequestId(clientId, input.requestId);

test("source-free typed IPC resumes method-owned observations through the durable root", async () => {
  const f = await fixture();
  try {
    const clientId = "typed-client";
    const rootId = rootRequestId(clientId);
    const submitted = await f.client.submitOperation(clientId, operation);
    assert.equal(submitted.requestId, rootId);
    assert.equal(submitted.state, "queued");
    assert.equal(f.broker.requests.length, 1);
    const first = f.broker.requests[0]!;
    assert.equal(
      first.requestId,
      cadObservedChildRequestId({ clientId, requestId: rootId }, 0)
    );
    assert.deepEqual(first.document, operation.document);

    const ipcFrame = JSON.parse(f.frames[0]!.toString("utf8")) as {
      input: Record<string, unknown>;
    };
    assert.deepEqual(Object.keys(ipcFrame.input).sort(), [
      "data",
      "document",
      "operation",
      "requestId",
    ]);
    assert.equal("code" in ipcFrame.input, false);
    assert.equal("sourceHash" in ipcFrame.input, false);

    const records = fs
      .readdirSync(journalDirectory(f.directory))
      .map(
        (name) =>
          JSON.parse(
            fs.readFileSync(
              path.join(journalDirectory(f.directory), name),
              "utf8"
            )
          ) as { key: string; value: unknown }
      );
    const rootRecord = records.find(({ key }) => key.startsWith("public/"));
    assert.ok(rootRecord);
    assert.deepEqual(
      Object.keys(rootRecord.value as Record<string, unknown>).sort(),
      ["buildId", "clientId", "input", "requestId", "version"]
    );
    const boundInput = (rootRecord.value as { input: Record<string, unknown> })
      .input;
    assert.equal("code" in boundInput, false);
    assert.equal("sourceHash" in boundInput, false);

    f.broker.succeed(first.requestId, {
      ...motionObservation,
    });
    f.reopen();
    const continued = await f.client.get(clientId, rootId);
    assert.equal(continued.requestId, rootId);
    assert.equal(continued.state, "queued");
    assert.equal(f.broker.requests.length, 2);
    const final = f.broker.requests[1]!;
    assert.equal(
      final.requestId,
      cadObservedChildRequestId({ clientId, requestId: rootId }, 1)
    );
    assert.ok(final.code.includes("accepted-child-rotation"));
    assert.ok(!final.code.includes("forged-client-value"));
    assert.equal(
      hash(final.code),
      f.broker.jobs.get(final.requestId)?.sourceHash
    );

    f.broker.succeed(final.requestId, {
      stdout: '{"value":0.25}',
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

test("a lost child submit reply is reconciled by source identity and never replayed", async () => {
  const f = await fixture();
  try {
    const clientId = "lost-reply-client";
    const rootId = rootRequestId(clientId);
    f.broker.loseNextSubmitReply = true;
    const submitted = await f.client.submitOperation(clientId, operation);
    assert.equal(submitted.requestId, rootId);
    assert.equal(submitted.state, "needs_reconciliation");
    assert.equal(f.broker.requests.length, 1);

    const reconciled = await f.client.get(clientId, rootId);
    assert.equal(reconciled.requestId, rootId);
    assert.equal(reconciled.state, "needs_reconciliation");
    assert.equal(reconciled.sourceHash, hash(f.broker.requests[0]!.code));
    assert.equal(f.broker.requests.length, 1);
    await assert.rejects(f.client.get("other-client", rootId), {
      code: "NOT_FOUND",
    });
  } finally {
    await f.close();
  }
});

test("raw IPC cannot replay an observed child request after adapter restart", async () => {
  const f = await fixture();
  try {
    const clientId = "observed-child-owner";
    await f.client.submitOperation(clientId, operation);
    assert.equal(f.broker.requests.length, 1);
    const acceptedChild = f.broker.requests[0]!;
    assert.match(acceptedChild.requestId, /^cad-observed:/);
    f.reopen();

    await assert.rejects(f.client.submit("different-client", acceptedChild), {
      code: "CAD_ADMISSION_CONFLICT",
    });
    assert.equal(f.broker.requests.length, 1);
    await assert.rejects(f.client.submit(clientId, acceptedChild), {
      code: "CAD_ADMISSION_CONFLICT",
    });
    assert.equal(f.broker.requests.length, 1);
  } finally {
    await f.close();
  }
});

test("public cancel targets the current child, while non-planner methods keep the fallback", async () => {
  const f = await fixture();
  try {
    const clientId = "cancel-client";
    const rootId = rootRequestId(clientId);
    await f.client.submitOperation(clientId, operation);
    const child = f.broker.requests[0]!;
    const cancelled = await f.client.cancel(clientId, rootId);
    assert.equal(cancelled.requestId, rootId);
    assert.equal(cancelled.state, "cancelled");
    assert.equal(cancelled.sourceHash, hash(child.code));
    assert.equal(f.broker.requests.length, 1);
  } finally {
    await f.close();
  }

  const fallbackFixture = await fixture([
    {
      operation: operation.operation,
      roots: [],
      conditions: {},
      definitions: [],
      sources: [],
      buildWrapper: () => "pass\n",
    },
  ]);
  try {
    const result = await fallbackFixture.client.submitOperation(
      "fallback-client",
      operation
    );
    assert.equal(result.requestId, rootRequestId("fallback-client"));
    assert.equal(result.state, "queued");
    assert.equal(fallbackFixture.broker.requests.length, 0);
  } finally {
    await fallbackFixture.close();
  }
});

test("root cancellation stays durable after a succeeded observation without exposing its result", async () => {
  const f = await fixture();
  try {
    const clientId = "cancel-observed-client";
    const rootId = rootRequestId(clientId);
    await f.client.submitOperation(clientId, operation);
    const observation = f.broker.requests[0]!;
    f.broker.succeed(observation.requestId, {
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
    assert.equal(f.broker.jobs.get(observation.requestId)?.state, "succeeded");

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
        cadObservedChildRequestId({ clientId, requestId: rootId }, 1)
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
    const observation = f.broker.requests[0]!;
    f.broker.succeed(observation.requestId, {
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
    const observation = f.broker.requests[0]!;
    f.broker.succeed(observation.requestId, motionObservation);
    await f.journal.create(
      `${JSON.stringify([clientId, rootId])}/0/observation`,
      motionObservation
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
    const observation = f.broker.requests[0]!;
    f.broker.setState(observation.requestId, "running");

    const cancelled = await f.client.cancel(clientId, rootId);

    assert.equal(cancelled.state, "cancelled");
    assert.equal(f.broker.jobs.get(observation.requestId)?.state, "running");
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
      const child = f.broker.requests[0]!;
      f.broker.setState(child.requestId, state);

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
    const childId = f.broker.requests[0]!.requestId;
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
    const child = f.broker.requests[0]!;
    f.broker.succeed(child.requestId, {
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

const journalDirectory = (directory: string): string =>
  path.join(directory, "journal");
