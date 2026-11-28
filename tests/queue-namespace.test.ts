import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { createSnapshotStore } from "../src/broker/adapters/fs-store";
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

test("an established swarm owner cannot be rebound after its namespace mapping is lost", (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "swarm-namespace-pin-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const physicalDirectory = path.join(root, "physical");
  const a = path.join(root, "queue-a");
  const b = path.join(root, "queue-b");
  for (const directory of [physicalDirectory, a, b])
    fs.mkdirSync(directory, { mode: 0o700 });
  fs.writeFileSync(
    path.join(physicalDirectory, "queue-state.json"),
    JSON.stringify({
      version: 1,
      jobs: { old: { state: "succeeded" } },
    })
  );
  const bind = (directory: string, existingPhysicalOwner = false) =>
    prepareQueueNamespace({
      physicalDirectory,
      directory,
      existingPhysicalOwner,
      assertOwned: () => {},
    });
  const first = bind(a);
  fs.writeFileSync(
    path.join(a, "queue-state.json"),
    JSON.stringify({
      version: 1,
      instanceId: "instance-a",
      jobs: { unknown: { state: "needs_reconciliation" } },
    })
  );
  first.ready("instance-a");
  fs.unlinkSync(path.join(physicalDirectory, "swarm-queue.json"));
  assert.throws(() => bind(b, true), {
    code: "BROKER_NAMESPACE_REQUIRES_RECONCILIATION",
  });
  assert.equal(
    fs.existsSync(path.join(physicalDirectory, "swarm-queue.json")),
    false
  );
  assert.equal(
    JSON.parse(fs.readFileSync(path.join(a, "queue-state.json"), "utf8")).jobs
      .unknown.state,
    "needs_reconciliation"
  );
});

test("an interrupted restart cannot move an established queue whose snapshot directory is missing", (t) => {
  const root = fs.mkdtempSync(
    path.join(os.tmpdir(), "swarm-namespace-interrupted-")
  );
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const physicalDirectory = path.join(root, "physical");
  const a = path.join(root, "queue-a");
  const moved = path.join(root, "queue-a-moved");
  const b = path.join(root, "queue-b");
  for (const directory of [physicalDirectory, a, b])
    fs.mkdirSync(directory, { mode: 0o700 });
  fs.writeFileSync(
    path.join(physicalDirectory, "queue-state.json"),
    JSON.stringify({
      version: 1,
      jobs: { old: { state: "succeeded" } },
    })
  );
  const bind = (directory: string) =>
    prepareQueueNamespace({
      physicalDirectory,
      directory,
      assertOwned: () => {},
    });
  const initial = bind(a);
  fs.writeFileSync(
    path.join(a, "queue-state.json"),
    JSON.stringify({
      version: 1,
      instanceId: "instance-a",
      jobs: { unknown: { state: "needs_reconciliation" } },
    })
  );
  initial.ready("instance-a");
  bind(a);
  fs.renameSync(a, moved);

  assert.throws(() => bind(b), {
    code: "BROKER_NAMESPACE_REQUIRES_RECONCILIATION",
  });
  assert.equal(
    fs.existsSync(a),
    false,
    "restoring a missing queue must not recreate it"
  );
  assert.deepEqual(
    JSON.parse(
      fs.readFileSync(path.join(physicalDirectory, "swarm-queue.json"), "utf8")
    ),
    {
      version: 1,
      directory: a,
      state: "initializing",
      instanceId: "instance-a",
    }
  );
  assert.deepEqual(
    JSON.parse(
      fs.readFileSync(
        path.join(physicalDirectory, "swarm-queue-established.json"),
        "utf8"
      )
    ),
    { version: 1, directory: a, instanceId: "instance-a" }
  );
  assert.equal(
    JSON.parse(fs.readFileSync(path.join(moved, "queue-state.json"), "utf8"))
      .jobs.unknown.state,
    "needs_reconciliation"
  );
});

test("namespace migration refuses a previous queue with an unresolved snapshot journal", (t) => {
  const root = fs.mkdtempSync(
    path.join(os.tmpdir(), "swarm-namespace-journal-")
  );
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const physicalDirectory = path.join(root, "physical");
  const previous = path.join(root, "queue-a");
  const next = path.join(root, "queue-b");
  fs.mkdirSync(physicalDirectory, { mode: 0o700 });
  fs.mkdirSync(previous, { mode: 0o700 });
  fs.mkdirSync(next, { mode: 0o700 });
  fs.writeFileSync(
    path.join(physicalDirectory, "queue-state.json"),
    JSON.stringify({
      version: 1,
      jobs: { old: { state: "succeeded" } },
    })
  );
  const initial = prepareQueueNamespace({
    physicalDirectory,
    directory: previous,
    assertOwned: () => {},
  });
  fs.writeFileSync(
    path.join(previous, "queue-state.json"),
    JSON.stringify({
      version: 1,
      instanceId: "instance-a",
      jobs: { old: { state: "succeeded" } },
    })
  );
  initial.ready("instance-a");
  fs.writeFileSync(
    path.join(previous, "queue-state.pending.json"),
    '{"recoveryRequired":true}'
  );
  assert.throws(() => createSnapshotStore(previous).restore(), {
    code: "STORAGE_UNAVAILABLE",
  });
  assert.throws(
    () =>
      prepareQueueNamespace({
        physicalDirectory,
        directory: next,
        assertOwned: () => {},
      }),
    { code: "STORAGE_UNAVAILABLE" }
  );
  assert.deepEqual(
    JSON.parse(
      fs.readFileSync(path.join(physicalDirectory, "swarm-queue.json"), "utf8")
    ),
    {
      version: 1,
      directory: previous,
      state: "ready",
      instanceId: "instance-a",
    }
  );
});

test("namespace migration accepts the snapshot store's 128 MiB snapshot limit", (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "swarm-namespace-large-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const physicalDirectory = path.join(root, "physical");
  const next = path.join(root, "queue");
  fs.mkdirSync(physicalDirectory, { mode: 0o700 });
  fs.mkdirSync(next, { mode: 0o700 });
  const serialized = JSON.stringify({
    version: 1,
    jobs: {
      first: { state: "succeeded", result: "a".repeat(9 * 1024 * 1024) },
      second: { state: "succeeded", result: "b".repeat(9 * 1024 * 1024) },
    },
  });
  assert.ok(Buffer.byteLength(serialized) > 16 * 1024 * 1024);
  fs.writeFileSync(
    path.join(physicalDirectory, "queue-state.json"),
    serialized
  );
  assert.equal(createSnapshotStore(physicalDirectory).restore(), serialized);
  assert.doesNotThrow(() =>
    prepareQueueNamespace({
      physicalDirectory,
      directory: next,
      assertOwned: () => {},
    })
  );
});
