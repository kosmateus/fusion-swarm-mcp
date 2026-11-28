import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { prepareQueueNamespace } from "../src/runtime/queue-namespace";

test("namespace migration preserves old evidence and refuses dropping quarantine or a lost snapshot", (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "swarm-namespace-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const physicalDirectory = path.join(root, "physical");
  const a = path.join(root, "queue-a");
  const b = path.join(root, "queue-b");
  for (const directory of [physicalDirectory, a, b])
    fs.mkdirSync(directory, { mode: 0o700 });
  const legacy = {
    version: 1,
    active: null,
    lease: null,
    blocked: null,
    jobs: { old: { state: "succeeded" } },
  };
  const legacyFile = path.join(physicalDirectory, "queue-state.json");
  fs.writeFileSync(legacyFile, JSON.stringify(legacy));
  const legacyBytes = fs.readFileSync(legacyFile);
  const bind = (directory: string) =>
    prepareQueueNamespace({
      physicalDirectory,
      directory,
      assertOwned: () => {},
    });
  const first = bind(a);
  fs.writeFileSync(
    path.join(a, "queue-state.json"),
    JSON.stringify({
      version: 1,
      instanceId: "instance-a",
      jobs: { a: { state: "needs_reconciliation" } },
    })
  );
  first.ready("instance-a");
  assert.doesNotThrow(
    () => bind(a),
    "The same store can restart and retain its UNKNOWN"
  );
  bind(a).ready("instance-a");
  assert.throws(() => bind(b), {
    code: "BROKER_NAMESPACE_REQUIRES_RECONCILIATION",
  });
  assert.equal(
    JSON.parse(fs.readFileSync(path.join(a, "queue-state.json"), "utf8")).jobs.a
      .state,
    "needs_reconciliation"
  );
  fs.unlinkSync(path.join(a, "queue-state.json"));
  assert.throws(() => bind(a), {
    code: "BROKER_NAMESPACE_REQUIRES_RECONCILIATION",
  });
  assert.throws(() => bind(b), {
    code: "BROKER_NAMESPACE_REQUIRES_RECONCILIATION",
  });
  assert.deepEqual(fs.readFileSync(legacyFile), legacyBytes);
});

test("a failed initial startup without accepted evidence does not permanently block a fresh namespace", (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "swarm-namespace-empty-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const physicalDirectory = path.join(root, "physical");
  const a = path.join(root, "a");
  const b = path.join(root, "b");
  for (const directory of [physicalDirectory, a, b])
    fs.mkdirSync(directory, { mode: 0o700 });
  const bind = (directory: string) =>
    prepareQueueNamespace({
      physicalDirectory,
      directory,
      assertOwned: () => {},
    });
  bind(a);
  const next = bind(b);
  fs.writeFileSync(
    path.join(b, "queue-state.json"),
    JSON.stringify({
      version: 1,
      instanceId: "b",
      jobs: {},
    })
  );
  next.ready("b");
  assert.equal(
    JSON.parse(
      fs.readFileSync(path.join(physicalDirectory, "swarm-queue.json"), "utf8")
    ).directory,
    b
  );
});

test("an existing Native owner cannot be silently rebound when its logical state is unknown", (t) => {
  const root = fs.mkdtempSync(
    path.join(os.tmpdir(), "swarm-namespace-missing-")
  );
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const physicalDirectory = path.join(root, "physical");
  const directory = path.join(root, "logical");
  fs.mkdirSync(physicalDirectory, { mode: 0o700 });
  fs.mkdirSync(directory, { mode: 0o700 });
  assert.throws(
    () =>
      prepareQueueNamespace({
        physicalDirectory,
        directory,
        existingPhysicalOwner: true,
        assertOwned: () => {},
      }),
    { code: "BROKER_NAMESPACE_REQUIRES_RECONCILIATION" }
  );
  assert.equal(
    fs.existsSync(path.join(physicalDirectory, "swarm-queue.json")),
    false
  );
});
