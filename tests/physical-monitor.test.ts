import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import test from "node:test";
import { createBroker } from "../src/broker";
import {
  createBrokerEvidenceStore,
  createSnapshotStore,
} from "../src/broker/adapters/fs-store";
import { monitorPhysicalTurn } from "../src/runtime/physical-monitor";

test("host release observation resumes an independent queued target without settling or replaying UNKNOWN", async (t) => {
  const directory = fs.mkdtempSync(
    path.join(os.tmpdir(), "swarm-physical-monitor-")
  );
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  let nativeActive = false;
  let pending = false;
  const dispatches: string[] = [];
  const broker = await createBroker({
    snapshotStore: createSnapshotStore(directory),
    evidenceStore: createBrokerEvidenceStore(directory),
    executor: {
      prepare: async ({ request }) => Buffer.from(request.code),
      execute: async ({ requestId }) => {
        dispatches.push(requestId);
        if (requestId === "unknown-a") {
          nativeActive = pending = true;
          return {
            kind: "unknown",
            reason: "Accepted handler outlived its response",
            turn: { kind: "held" },
          };
        }
        return {
          kind: "completed",
          result: { target: "b" },
          turn: { kind: "released" },
        };
      },
      recover: async () => {
        if (nativeActive) return { kind: "held" };
        pending = false;
        return { kind: "released" };
      },
      reconcile: async (input) => ({
        ...input,
        kind: "unresolved",
        turn: { kind: "released" },
      }),
    },
  });
  const monitor = monitorPhysicalTurn({
    pending: () => pending,
    refresh: () => broker.internal.refreshPhysicalTurn(),
    intervalMs: 10,
  });
  const waitFor = async (requestId: string, state: string) => {
    const deadline = Date.now() + 5000;
    while (Date.now() < deadline) {
      const view = await broker.get("host", requestId);
      if (view.state === state) return view;
      await delay(5);
    }
    assert.fail(`Expected ${requestId} to reach ${state}`);
  };
  await broker.submit("host", {
    requestId: "unknown-a",
    code: "pass\n",
    document: { name: "a", creationId: "a" },
  });
  await waitFor("unknown-a", "needs_reconciliation");
  await broker.submit("host", {
    requestId: "independent-b",
    code: "pass\n",
    document: { name: "b", creationId: "b" },
  });
  await delay(30);
  assert.deepEqual(
    dispatches,
    ["unknown-a"],
    "A live SDK turn still owns the physical slot"
  );
  nativeActive = false; // The injected physical port now has its real release proof.
  assert.deepEqual((await waitFor("independent-b", "succeeded")).result, {
    target: "b",
  });
  assert.equal(
    (await broker.get("host", "unknown-a")).state,
    "needs_reconciliation"
  );
  assert.deepEqual(dispatches, ["unknown-a", "independent-b"]);
  await Promise.all([broker.internal.shutdown(), monitor.close()]);
  const snapshot = fs.readFileSync(path.join(directory, "queue-state.json"));
  await delay(30);
  assert.deepEqual(
    fs.readFileSync(path.join(directory, "queue-state.json")),
    snapshot
  );
});
