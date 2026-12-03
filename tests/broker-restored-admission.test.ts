import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { setImmediate } from "node:timers/promises";
import { createBroker } from "../src/broker";
import { validSnapshot } from "../src/broker/state";
import type { ExecutorPort } from "../src/broker";
import {
  createSnapshotStore,
  createBrokerEvidenceStore,
} from "../src/broker/store";
import { createCadAdmissionContext } from "../src/cad/admission-context";
import { createCadObservationJournal } from "../src/cad/observed-journal";

test("startup-paused restored host request can be cancelled before missing admission context is read", async (t) => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "paused-admission-"));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  const snapshots = createSnapshotStore(directory);
  const evidence = createBrokerEvidenceStore(directory);
  const executor: ExecutorPort = {
    prepare: async (input) => Buffer.from(input.request.code),
    execute: async () => {
      throw new Error("Dispatch prohibited");
    },
    recover: async () => ({ kind: "released" }),
    reconcile: async () => {
      throw new Error("Reconciliation prohibited");
    },
  };
  const request = {
    requestId: "cad-checked:" + "a".repeat(64),
    code: "pass\n",
    document: { name: "Owned", creationId: "owned-cid" },
  };
  const original = await createBroker({
    snapshotStore: snapshots,
    evidenceStore: evidence,
    executor,
    startPaused: true,
  });
  assert.equal((await original.submit("owner", request)).state, "queued");
  await original.internal.shutdown();
  const context = createCadAdmissionContext({
    buildId: "b".repeat(64),
    journal: createCadObservationJournal(
      path.join(directory, "missing-intent")
    ),
    compile: () => {
      throw new Error("Cannot fabricate an intent");
    },
    broker: {
      submit: async () => {
        throw new Error("Cannot submit new work");
      },
    },
    assertOwner: () => {},
  });
  let preparations = 0;
  const restored = await createBroker({
    snapshotStore: snapshots,
    evidenceStore: evidence,
    startPaused: true,
    executor: {
      ...executor,
      prepare: async (input) => {
        preparations++;
        await context.resolve(input);
        return Buffer.from(input.request.code);
      },
    },
  });
  t.after(() => restored.internal.shutdown());
  await setImmediate();
  assert.equal((await restored.status()).paused, true);
  assert.equal(preparations, 0);
  assert.equal(
    (await restored.get("owner", request.requestId)).state,
    "preparing"
  );
  const cancelled = await restored.cancel("owner", request.requestId);
  assert.equal(cancelled.state, "cancelled");
  const persisted = validSnapshot(JSON.parse(snapshots.restore()!));
  assert.equal(persisted.jobs[cancelled.id]!.attempt, 0);
  assert.equal(persisted.jobs[cancelled.id]!.attemptId, null);
  assert.equal(evidence.hasDispatch(cancelled.id, 1), false);
  await restored.control("resume", "resume-after-cancel");
  await restored.control("resume", "resume-after-cancel");
  await setImmediate();
  assert.equal(preparations, 0);
  assert.equal(
    (await restored.get("owner", request.requestId)).state,
    "cancelled"
  );
});
