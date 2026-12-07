import test, { type TestContext } from "node:test";
import assert from "node:assert/strict";
import * as fs from "node:fs";
import * as net from "node:net";
import * as os from "node:os";
import * as path from "node:path";
import { fork, type ChildProcess } from "node:child_process";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { setTimeout as delay } from "node:timers/promises";
import { createBrokerIpcClient } from "../src/ipc/client";
import { listenBrokerIpc, MAX_BROKER_IPC_BYTES } from "../src/ipc/server";
import { claimBrokerLifetime } from "../src/lifecycle/broker-lifetime";
import { processBirth } from "../src/lifecycle/process-identity";
import { lifecycleStore } from "./ipc-lifecycle-support";

const childFixture = path.join(__dirname, "ipc-lifecycle-child.js");

const directory: (t: TestContext) => string = () => {
  return fs.mkdtempSync(path.join(os.tmpdir(), "fusion-swarm-ipc-"));
};

const startChild = (
  t: TestContext,
  mode: string,
  target: string
): { readonly child: ChildProcess; readonly exited: Promise<unknown[]> } => {
  const child = fork(childFixture, [mode, target], {
    stdio: ["ignore", "ignore", "pipe", "ipc"],
  });
  const exited = once(child, "exit");
  t.after(async () => {
    if (child.exitCode === null && child.signalCode === null) {
      child.kill("SIGKILL");
      await exited;
    }
  });
  return { child, exited };
};

const nextMessage = async (child: ChildProcess): Promise<unknown> => {
  const [message] = await once(child, "message");
  return message;
};

const sendFrame = (endpoint: string, frame: Buffer): Promise<Buffer> => {
  return new Promise<Buffer>((resolve, reject) => {
    const socket = net.createConnection(endpoint);
    let output = Buffer.alloc(0);
    socket.on("data", (chunk) => (output = Buffer.concat([output, chunk])));
    socket.once("error", reject);
    socket.once("end", () => resolve(output));
    socket.once("connect", () => socket.end(frame));
  });
};

const listenForFrame = async (endpoint: string, reply: string) => {
  let resolveFrame!: (frame: Buffer) => void;
  const frame = new Promise<Buffer>((resolve) => {
    resolveFrame = resolve;
  });
  const server = net.createServer({ allowHalfOpen: true }, (socket) => {
    let output = Buffer.alloc(0);
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      resolveFrame(output);
    };
    socket.on("data", (chunk: Buffer) => {
      output = Buffer.concat([output, chunk]);
    });
    socket.once("end", () => {
      finish();
      socket.end(reply);
    });
    socket.once("close", finish);
  });
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(endpoint, resolve);
  });
  return { frame, server };
};

const receiveCommand = (
  child: ChildProcess,
  command: string
): Promise<Record<string, unknown>> => {
  const result = nextMessage(child).then((message) => {
    assert.ok(message && typeof message === "object");
    return message as Record<string, unknown>;
  });
  child.send({ command });
  return result;
};

test("the IPC frame observer sees exact bytes and cannot mutate the send", async (t) => {
  const dir = directory(t);
  const endpoint = path.join(dir, "broker.sock");
  const requestId = "capture-π";
  const expected = Buffer.from(
    `{"version":1,"method":"discover-open-documents","clientId":"capture-client","input":{"requestId":"${requestId}"}}\n`,
    "utf8"
  );
  const listener = await listenForFrame(
    endpoint,
    `${JSON.stringify({ ok: true, result: { requestId, documents: [] } })}\n`
  );
  t.after(() => listener.server.close());
  let observed: Buffer | undefined;
  const result = await createBrokerIpcClient(endpoint, {
    captureRequestFrame: (frame) => {
      observed = Buffer.from(frame);
      frame.fill(0);
    },
  }).discoverOpenDocuments("capture-client", requestId);
  assert.deepEqual(observed, expected);
  assert.deepEqual(await listener.frame, expected);
  assert.deepEqual(result, { requestId, documents: [] });
});

test("a failing IPC frame observer refuses the request without sending or retrying", async (t) => {
  const dir = directory(t);
  const endpoint = path.join(dir, "broker.sock");
  const server = net.createServer((socket) => socket.on("error", () => {}));
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(endpoint, resolve);
  });
  t.after(() => server.close());
  let connections = 0;
  let bytes = Buffer.alloc(0);
  server.on("connection", (socket) => {
    connections++;
    socket.on("data", (chunk: Buffer) => {
      bytes = Buffer.concat([bytes, chunk]);
    });
  });
  let observations = 0;
  await assert.rejects(
    createBrokerIpcClient(endpoint, {
      captureRequestFrame: () => {
        observations++;
        throw new Error("capture disk full");
      },
    }).submitOperation("capture-client", {
      requestId: "capture-fails",
      operation: "document.status",
      data: {},
      document: { name: "Open design", creationId: "creation-1" },
    }),
    { code: "IPC_FRAME_CAPTURE_FAILED" }
  );
  assert.equal(observations, 1);
  assert.equal(connections, 1);
  assert.deepEqual(bytes, Buffer.alloc(0));
});

test("the default IPC client sends the unchanged status frame", async (t) => {
  const dir = directory(t);
  const endpoint = path.join(dir, "broker.sock");
  const snapshot = {
    instanceId: "capture-default",
    generation: 1,
    paused: false,
    active: null,
    unresolved: 0,
  };
  const listener = await listenForFrame(
    endpoint,
    `${JSON.stringify({ ok: true, result: snapshot })}\n`
  );
  t.after(() => listener.server.close());
  assert.deepEqual(await createBrokerIpcClient(endpoint).status(), snapshot);
  assert.deepEqual(
    await listener.frame,
    Buffer.from('{"version":1,"method":"status"}\n', "utf8")
  );
});

test(
  "lifetime elects one process, fences lock replacement, and reclaims only a dead PID+birth",
  { skip: process.platform === "win32", timeout: 15_000 },
  async (t) => {
    const dir = directory(t);
    const lock = path.join(dir, "broker.lock");
    const holderProcess = startChild(t, "claim", dir);
    const holder = holderProcess.child;
    const ready = (await nextMessage(holder)) as Record<string, unknown>;
    assert.equal(ready["event"], "ready");
    const original = fs.readFileSync(lock, "utf8");

    assert.throws(() => claimBrokerLifetime({ dir, store: lifecycleStore }), {
      code: "BROKER_ALREADY_RUNNING",
    });
    assert.equal(fs.readFileSync(lock, "utf8"), original);
    assert.deepEqual(await receiveCommand(holder, "assert"), {
      command: "assert",
      ok: true,
    });

    const replacement = {
      pid: process.pid,
      birth: processBirth(),
      nonce: "12345678-1234-4234-8234-123456789abc",
      protocol: 2,
    };
    const replacementPath = `${lock}.replacement`;
    fs.writeFileSync(replacementPath, JSON.stringify(replacement), {
      mode: 0o600,
    });
    fs.renameSync(replacementPath, lock);
    assert.deepEqual(await receiveCommand(holder, "assert"), {
      command: "assert",
      ok: false,
      code: "LOCK_CHANGED",
    });
    assert.deepEqual(await receiveCommand(holder, "release"), {
      command: "release",
      ok: false,
      code: "LOCK_CHANGED",
    });
    assert.equal(fs.readFileSync(lock, "utf8"), JSON.stringify(replacement));
    holder.send({ command: "exit" });
    await holderProcess.exited;
    fs.unlinkSync(lock);
    lifecycleStore.syncDirectory(dir);

    // A real former process left its lock behind; its exact PID+birth can be reclaimed.
    const abandoned = startChild(t, "claim-exit", dir);
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
    assert.deepEqual(await abandoned.exited, [0, null]);
    const reclaimed = claimBrokerLifetime({ dir, store: lifecycleStore });
    assert.deepEqual(
      JSON.parse(fs.readFileSync(lock, "utf8")),
      reclaimed.owner
    );
    reclaimed.assertOwned();
    reclaimed.release();
    assert.equal(fs.existsSync(lock), false);

    const currentBirth = processBirth();
    const [bootId, ticks] = currentBirth.split(":");
    assert.ok(bootId && ticks);
    lifecycleStore.durable(
      lock,
      {
        pid: process.pid,
        birth: `${bootId}:${BigInt(ticks) + 1n}`,
        nonce: randomUUID(),
        protocol: 2,
      },
      true
    );
    const reusedPid = claimBrokerLifetime({ dir, store: lifecycleStore });
    reusedPid.assertOwned();
    reusedPid.release();
  }
);

test(
  "IPC removes only a stale socket under a current owner and preserves a replaced endpoint",
  { skip: process.platform === "win32", timeout: 15_000 },
  async (t) => {
    const dir = directory(t);
    const endpoint = path.join(dir, "broker.sock");
    const staleProcess = startChild(t, "stale-socket", dir);
    const stale = staleProcess.child;
    assert.equal(
      ((await nextMessage(stale)) as Record<string, unknown>)["event"],
      "ready"
    );
    stale.kill("SIGKILL");
    await staleProcess.exited;
    assert.ok(fs.lstatSync(endpoint).isSymbolicLink());

    const staleIdentity = fs.lstatSync(endpoint);
    await assert.rejects(
      listenBrokerIpc(endpoint, async () => undefined, {
        assertOwner: () => {
          throw Object.assign(new Error("not owner"), { code: "LOCK_CHANGED" });
        },
      }),
      { code: "LOCK_CHANGED" }
    );
    const untouched = fs.lstatSync(endpoint);
    assert.equal(untouched.dev, staleIdentity.dev);
    assert.equal(untouched.ino, staleIdentity.ino);

    const lifetime = claimBrokerLifetime({ dir, store: lifecycleStore });
    const ipc = await listenBrokerIpc(endpoint, async () => ({ ready: true }), {
      assertOwner: lifetime.assertOwned,
    });
    let endpointClosed = false;
    t.after(async () => {
      if (!endpointClosed) await ipc.close().catch(() => {});
      try {
        lifetime.release();
      } catch {
        // The replacement lock is deliberately not ours to remove.
      }
    });
    assert.ok(fs.lstatSync(endpoint).isSymbolicLink());
    assert.equal(fs.statSync(endpoint).mode & 0o777, 0o600);

    fs.unlinkSync(endpoint);
    const foreign = net.createServer();
    await new Promise<void>((resolve) => foreign.listen(endpoint, resolve));
    t.after(async () => {
      if (!foreign.listening) return;
      await new Promise<void>((resolve) => foreign.close(() => resolve()));
    });
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
    const foreignIdentity = fs.lstatSync(endpoint);
    await ipc.close();
    endpointClosed = true;
    const afterClose = fs.lstatSync(endpoint);
    assert.ok(afterClose.isSocket());
    assert.equal(afterClose.dev, foreignIdentity.dev);
    assert.equal(afterClose.ino, foreignIdentity.ino);
    await new Promise<void>((resolve, reject) =>
      foreign.close((cause) => (cause ? reject(cause) : resolve()))
    );
    lifetime.release();
  }
);

test(
  "long endpoint restart atomically replaces a dangling public link",
  { skip: process.platform === "win32", timeout: 10_000 },
  async (t) => {
    const dir = directory(t);
    const socketDirectory = path.join(dir, "x".repeat(58));
    fs.mkdirSync(socketDirectory, { mode: 0o700 });
    const endpoint = path.join(socketDirectory, "broker.sock");
    assert.ok(Buffer.byteLength(endpoint, "utf8") <= 103);

    const lifetime = claimBrokerLifetime({ dir, store: lifecycleStore });
    const expected = {
      instanceId: "long-endpoint",
      generation: 1,
      paused: false,
      active: null,
      unresolved: 0,
    };
    const ipc = await listenBrokerIpc(endpoint, async () => expected, {
      assertOwner: lifetime.assertOwned,
    });
    const cleanup: {
      lifetime?: ReturnType<typeof claimBrokerLifetime>;
      ipc?: Awaited<ReturnType<typeof listenBrokerIpc>>;
    } = {};
    t.after(async () => {
      await ipc.close().catch(() => {});
      await cleanup.ipc?.close().catch(() => {});
      try {
        lifetime.release();
      } catch {
        // Preserve any replacement owner marker.
      }
      try {
        cleanup.lifetime?.release();
      } catch {
        // Preserve any replacement owner marker.
      }
      fs.rmSync(dir, { recursive: true, force: true });
    });

    const backing = fs.readlinkSync(endpoint);
    assert.ok(Buffer.byteLength(backing, "utf8") <= 103);
    assert.notEqual(path.dirname(backing), socketDirectory);
    assert.deepEqual(
      await createBrokerIpcClient(endpoint, { rpcTimeoutMs: 1_000 }).status(),
      expected
    );
    await ipc.close();
    assert.ok(fs.lstatSync(endpoint).isSymbolicLink());
    assert.equal(fs.existsSync(backing), false);
    lifetime.release();
    await assert.rejects(
      createBrokerIpcClient(endpoint, { rpcTimeoutMs: 1_000 }).status(),
      { code: "IPC_UNAVAILABLE" }
    );

    const nextLifetime = (cleanup.lifetime = claimBrokerLifetime({
      dir,
      store: lifecycleStore,
    }));
    const nextSnapshot = {
      ...expected,
      instanceId: "restarted",
      generation: 2,
    };
    const nextIpc = (cleanup.ipc = await listenBrokerIpc(
      endpoint,
      async () => nextSnapshot,
      {
        assertOwner: nextLifetime.assertOwned,
      }
    ));
    const nextBacking = fs.readlinkSync(endpoint);
    assert.notEqual(nextBacking, backing);
    assert.deepEqual(
      await createBrokerIpcClient(endpoint, { rpcTimeoutMs: 1_000 }).status(),
      nextSnapshot
    );
    await nextIpc.close();
    nextLifetime.release();
    assert.ok(fs.lstatSync(endpoint).isSymbolicLink());
    assert.equal(fs.existsSync(nextBacking), false);
  }
);

test(
  "a replacement listener remains reachable while the previous listener drains",
  { skip: process.platform === "win32", timeout: 15_000 },
  async (t) => {
    const dir = directory(t);
    const lifetime = claimBrokerLifetime({ dir, store: lifecycleStore });
    const endpoint = path.join(dir, "broker.sock");
    let enter!: () => void;
    let finish!: () => void;
    const entered = new Promise<void>((resolve) => (enter = resolve));
    const released = new Promise<void>((resolve) => (finish = resolve));
    const snapshot = {
      instanceId: "old-listener",
      generation: 1,
      paused: false,
      active: null,
      unresolved: 0,
    };
    const ipc = await listenBrokerIpc(
      endpoint,
      async () => {
        enter();
        await released;
        return snapshot;
      },
      { assertOwner: lifetime.assertOwned }
    );
    t.after(async () => {
      finish();
      await ipc.close().catch(() => {});
      try {
        lifetime.release();
      } catch {
        // Preserve any replacement owner marker.
      }
    });
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }));

    const pending = createBrokerIpcClient(endpoint, {
      rpcTimeoutMs: 2_000,
    }).status();
    await entered;
    fs.unlinkSync(endpoint);
    const replacement = net.createServer((socket) => socket.end("replacement"));
    await new Promise<void>((resolve) => replacement.listen(endpoint, resolve));
    const replacementIdentity = fs.lstatSync(endpoint);
    t.after(async () => {
      if (replacement.listening)
        await new Promise<void>((resolve) =>
          replacement.close(() => resolve())
        );
    });

    let closeFinished = false;
    const closing = ipc.close().then(
      () => {
        closeFinished = true;
        return undefined;
      },
      (cause: NodeJS.ErrnoException) => {
        closeFinished = true;
        return cause.code;
      }
    );
    const replacementSocket = net.createConnection(endpoint);
    const replacementReply = once(replacementSocket, "data").then(([data]) =>
      (data as Buffer).toString("utf8")
    );
    await once(replacementSocket, "connect");
    assert.equal(await replacementReply, "replacement");
    assert.ok(replacementIdentity.isSocket());
    assert.equal(
      closeFinished,
      false,
      "the old accepted request is still draining"
    );
    finish();
    assert.deepEqual(await pending, snapshot);
    assert.equal(await closing, undefined);
    const afterClose = fs.lstatSync(endpoint);
    assert.ok(afterClose.isSocket());
    assert.equal(afterClose.dev, replacementIdentity.dev);
    assert.equal(afterClose.ino, replacementIdentity.ino);

    replacementSocket.destroy();
    await new Promise<void>((resolve, reject) =>
      replacement.close((cause) => (cause ? reject(cause) : resolve()))
    );
    lifetime.release();
  }
);

test(
  "closing an old listener cannot unlink a replacement listener's backing socket",
  { skip: process.platform === "win32", timeout: 15_000 },
  async (t) => {
    const dir = directory(t);
    const endpoint = path.join(dir, "broker.sock");
    const oldLifetime = claimBrokerLifetime({ dir, store: lifecycleStore });
    const oldSnapshot = {
      instanceId: "old-listener",
      generation: 1,
      paused: false,
      active: null,
      unresolved: 0,
    };
    const oldServer = await listenBrokerIpc(endpoint, async () => oldSnapshot, {
      assertOwner: oldLifetime.assertOwned,
    });
    const cleanup: {
      lifetime?: ReturnType<typeof claimBrokerLifetime>;
      ipc?: Awaited<ReturnType<typeof listenBrokerIpc>>;
    } = {};
    t.after(async () => {
      await oldServer.close().catch(() => {});
      await cleanup.ipc?.close().catch(() => {});
      try {
        oldLifetime.release();
      } catch {
        // Preserve any replacement owner marker.
      }
      try {
        cleanup.lifetime?.release();
      } catch {
        // Preserve any replacement owner marker.
      }
      fs.rmSync(dir, { recursive: true, force: true });
    });

    const oldBacking = path.resolve(dir, fs.readlinkSync(endpoint));
    assert.ok(fs.lstatSync(oldBacking).isSocket());
    oldLifetime.release();
    fs.renameSync(oldBacking, `${oldBacking}.moved`);

    const newLifetime = (cleanup.lifetime = claimBrokerLifetime({
      dir,
      store: lifecycleStore,
    }));
    const newSnapshot = {
      instanceId: "new-listener",
      generation: 2,
      paused: false,
      active: null,
      unresolved: 0,
    };
    const newServer = (cleanup.ipc = await listenBrokerIpc(
      endpoint,
      async () => newSnapshot,
      {
        assertOwner: newLifetime.assertOwned,
      }
    ));
    const newBacking = path.resolve(dir, fs.readlinkSync(endpoint));
    const newBackingIdentity = fs.lstatSync(newBacking);
    assert.ok(newBackingIdentity.isSocket());
    assert.notEqual(newBacking, oldBacking);
    assert.deepEqual(
      await createBrokerIpcClient(endpoint, { rpcTimeoutMs: 1_000 }).status(),
      newSnapshot
    );

    await assert.rejects(oldServer.close(), { code: "LOCK_RELEASED" });
    const afterOldClose = fs.lstatSync(newBacking);
    assert.equal(afterOldClose.dev, newBackingIdentity.dev);
    assert.equal(afterOldClose.ino, newBackingIdentity.ino);
    assert.deepEqual(
      await createBrokerIpcClient(endpoint, { rpcTimeoutMs: 1_000 }).status(),
      newSnapshot
    );

    await newServer.close();
    newLifetime.release();
    assert.ok(fs.lstatSync(endpoint).isSymbolicLink());
    assert.equal(fs.existsSync(newBacking), false);
  }
);

test(
  "two reclaiming processes elect one live owner for an abandoned broker lock",
  { skip: process.platform === "win32", timeout: 15_000 },
  async (t) => {
    const dir = directory(t);
    const lock = path.join(dir, "broker.lock");
    const [bootId, ticks] = processBirth().split(":");
    assert.ok(bootId && ticks);
    lifecycleStore.durable(
      lock,
      {
        pid: process.pid,
        birth: `${bootId}:${BigInt(ticks) + 1n}`,
        nonce: randomUUID(),
        protocol: 2,
      },
      true
    );

    const first = startChild(t, "claim-wait", dir);
    const second = startChild(t, "claim-wait", dir);
    assert.equal(
      ((await nextMessage(first.child)) as Record<string, unknown>)["event"],
      "ready"
    );
    assert.equal(
      ((await nextMessage(second.child)) as Record<string, unknown>)["event"],
      "ready"
    );
    const outcomes = await Promise.all([
      receiveCommand(first.child, "claim"),
      receiveCommand(second.child, "claim"),
    ]);
    const winnerIndex = outcomes.findIndex((outcome) => outcome["ok"] === true);
    assert.notEqual(
      winnerIndex,
      -1,
      "one process must reclaim the exact dead owner"
    );
    assert.equal(
      outcomes.filter((outcome) => outcome["ok"] === true).length,
      1
    );
    const winner = winnerIndex === 0 ? first : second;
    const loser = winnerIndex === 0 ? second : first;
    const winningOutcome = outcomes[winnerIndex];
    assert.ok(winningOutcome);
    assert.deepEqual(
      JSON.parse(fs.readFileSync(lock, "utf8")),
      winningOutcome["owner"]
    );
    assert.deepEqual(await receiveCommand(winner.child, "assert"), {
      command: "assert",
      ok: true,
    });
    assert.deepEqual(await receiveCommand(winner.child, "release"), {
      command: "release",
      ok: true,
    });
    winner.child.send({ command: "exit" });
    loser.child.send({ command: "exit" });
    await Promise.all([winner.exited, loser.exited]);
    assert.equal(fs.existsSync(lock), false);
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  }
);

test(
  "two processes supersede a crashed recovery marker and elect one owner",
  { skip: process.platform === "win32", timeout: 15_000 },
  async (t) => {
    const dir = directory(t);
    const lock = path.join(dir, "broker.lock");
    const [bootId, ticks] = processBirth().split(":");
    assert.ok(bootId && ticks);
    const abandonedOwner = {
      pid: process.pid,
      birth: `${bootId}:${BigInt(ticks) + 1n}`,
      nonce: randomUUID(),
      protocol: 2,
    };
    const abandonedRecovery = {
      ...abandonedOwner,
      birth: `${bootId}:${BigInt(ticks) + 2n}`,
      nonce: randomUUID(),
    };
    const recoveryLock = path.join(
      dir,
      `broker-recovery-${abandonedOwner.nonce}.lock`
    );
    lifecycleStore.durable(lock, abandonedOwner, true);
    lifecycleStore.durable(recoveryLock, abandonedRecovery, true);
    const recoveryBytes = fs.readFileSync(recoveryLock);

    const first = startChild(t, "claim-wait", dir);
    const second = startChild(t, "claim-wait", dir);
    assert.equal(
      ((await nextMessage(first.child)) as Record<string, unknown>)["event"],
      "ready"
    );
    assert.equal(
      ((await nextMessage(second.child)) as Record<string, unknown>)["event"],
      "ready"
    );
    const outcomes = await Promise.all([
      receiveCommand(first.child, "claim"),
      receiveCommand(second.child, "claim"),
    ]);
    const winnerIndex = outcomes.findIndex((outcome) => outcome["ok"] === true);
    assert.notEqual(
      winnerIndex,
      -1,
      "one process must supersede the dead recovery owner"
    );
    assert.equal(
      outcomes.filter((outcome) => outcome["ok"] === true).length,
      1
    );
    const winner = winnerIndex === 0 ? first : second;
    const loser = winnerIndex === 0 ? second : first;
    const winningOutcome = outcomes[winnerIndex];
    assert.ok(winningOutcome);
    assert.deepEqual(
      JSON.parse(fs.readFileSync(lock, "utf8")),
      winningOutcome["owner"]
    );
    assert.deepEqual(fs.readFileSync(recoveryLock), recoveryBytes);
    assert.equal(
      fs.existsSync(
        path.join(dir, `broker-recovery-${abandonedRecovery.nonce}.lock`)
      ),
      false,
      "the live winner removes only its own recovery marker after claiming"
    );

    assert.deepEqual(await receiveCommand(winner.child, "assert"), {
      command: "assert",
      ok: true,
    });
    assert.deepEqual(await receiveCommand(winner.child, "release"), {
      command: "release",
      ok: true,
    });
    winner.child.send({ command: "exit" });
    loser.child.send({ command: "exit" });
    await Promise.all([winner.exited, loser.exited]);
    assert.equal(fs.existsSync(lock), false);
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  }
);

test(
  "a successor claims after its predecessor crashes immediately after recovery-marker creation",
  { skip: process.platform === "win32", timeout: 15_000 },
  async (t) => {
    const dir = directory(t);
    const lock = path.join(dir, "broker.lock");
    const [bootId, ticks] = processBirth().split(":");
    assert.ok(bootId && ticks);
    const abandonedOwner = {
      pid: process.pid,
      birth: `${bootId}:${BigInt(ticks) + 1n}`,
      nonce: randomUUID(),
      protocol: 2,
    };
    lifecycleStore.durable(lock, abandonedOwner, true);
    const recoveryLock = path.join(
      dir,
      `broker-recovery-${abandonedOwner.nonce}.lock`
    );

    const crashed = startChild(t, "claim-crash-recovery", dir);
    assert.deepEqual(await crashed.exited, [73, null]);
    const abandonedRecoveryBytes = fs.readFileSync(recoveryLock);

    const successor = claimBrokerLifetime({ dir, store: lifecycleStore });
    assert.deepEqual(
      JSON.parse(fs.readFileSync(lock, "utf8")),
      successor.owner
    );
    assert.deepEqual(fs.readFileSync(recoveryLock), abandonedRecoveryBytes);
    successor.assertOwned();
    successor.release();
    assert.equal(fs.existsSync(lock), false);
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  }
);

test(
  "a disconnected or timed-out client is not replayed and accepted work keeps running",
  { skip: process.platform === "win32", timeout: 15_000 },
  async (t) => {
    const dir = directory(t);
    const lifetime = claimBrokerLifetime({ dir, store: lifecycleStore });
    const endpoint = path.join(dir, "broker.sock");
    let count = 0;
    let enter!: () => void;
    let finish!: () => void;
    const entered = new Promise<void>((resolve) => (enter = resolve));
    const released = new Promise<void>((resolve) => (finish = resolve));
    const handled = (async () => {
      const ipc = await listenBrokerIpc(
        endpoint,
        async () => {
          count++;
          enter();
          await released;
          return { done: true };
        },
        { assertOwner: lifetime.assertOwned }
      );
      return ipc;
    })();
    const ipc = await handled;
    t.after(async () => {
      finish();
      await ipc.close().catch(() => {});
      try {
        lifetime.release();
      } catch {
        // Preserve any replacement owner marker.
      }
    });
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
    const client = createBrokerIpcClient(endpoint, { rpcTimeoutMs: 100 });
    const call = client.status();
    await entered;
    const result = await call.then(
      () => assert.fail("timed out request unexpectedly received a reply"),
      (cause: NodeJS.ErrnoException) => cause
    );
    assert.equal(result.code, "IPC_OUTCOME_UNKNOWN");
    finish();
    await delay(20);
    assert.equal(count, 1);
    await ipc.close();
    lifetime.release();
  }
);

test(
  "a half-closed client receives a delayed handler reply without replay",
  { skip: process.platform === "win32", timeout: 10_000 },
  async (t) => {
    const dir = directory(t);
    const lifetime = claimBrokerLifetime({ dir, store: lifecycleStore });
    const endpoint = path.join(dir, "broker.sock");
    let handled = 0;
    const expected = {
      instanceId: "delayed",
      generation: 1,
      paused: false,
      active: null,
      unresolved: 0,
    };
    const ipc = await listenBrokerIpc(
      endpoint,
      async () => {
        handled++;
        await delay(40);
        return expected;
      },
      { assertOwner: lifetime.assertOwned }
    );
    t.after(async () => {
      await ipc.close();
      lifetime.release();
    });
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }));

    assert.deepEqual(
      await createBrokerIpcClient(endpoint, { rpcTimeoutMs: 500 }).status(),
      expected
    );
    assert.equal(handled, 1);
  }
);

test(
  "IPC transports the generic result mode through its typed request boundary",
  { skip: process.platform === "win32", timeout: 10_000 },
  async (t) => {
    const dir = directory(t);
    const lifetime = claimBrokerLifetime({ dir, store: lifecycleStore });
    const endpoint = path.join(dir, "broker.sock");
    const received: unknown[] = [];
    const ipc = await listenBrokerIpc(
      endpoint,
      async (message) => {
        received.push(message);
        return {
          id: "job-mode",
          requestId: "mode",
          state: "queued",
          sourceHash: "a".repeat(64),
        };
      },
      { assertOwner: lifetime.assertOwned }
    );
    t.after(async () => {
      await ipc.close();
      lifetime.release();
    });
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }));

    const request = {
      requestId: "mode",
      code: "pass",
      document: { name: "Target", creationId: "creation" },
      resultMode: "none" as const,
    };
    await createBrokerIpcClient(endpoint).submit("trusted-client", request);
    assert.deepEqual(received, [
      {
        version: 1,
        method: "submit",
        clientId: "trusted-client",
        input: request,
      },
    ]);
  }
);

test(
  "client exposes only typed broker and source-free operation ports with host client identity",
  { skip: process.platform === "win32", timeout: 10_000 },
  async (t) => {
    const dir = directory(t);
    const lifetime = claimBrokerLifetime({ dir, store: lifecycleStore });
    const endpoint = path.join(dir, "broker.sock");
    const received: unknown[] = [];
    const validJob = {
      id: "job-1",
      requestId: "request-1",
      state: "succeeded",
      sourceHash: "source-hash",
      result: { done: true },
    };
    let response: unknown = validJob;
    const ipc = await listenBrokerIpc(
      endpoint,
      async (message) => {
        received.push(message);
        return response;
      },
      { assertOwner: lifetime.assertOwned }
    );
    t.after(async () => {
      await ipc.close();
      lifetime.release();
    });
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
    const client = createBrokerIpcClient(endpoint);
    assert.deepEqual(Object.keys(client).sort(), [
      "cancel",
      "control",
      "discoverOpenDocuments",
      "get",
      "inspectCloudFile",
      "status",
      "submit",
      "submitOperation",
    ]);
    await client.get("trusted-host-client", "request-1");
    assert.deepEqual(received, [
      {
        version: 1,
        method: "get",
        clientId: "trusted-host-client",
        input: { requestId: "request-1" },
      },
    ]);
    response = { ...validJob, requestId: "other-request" };
    await assert.rejects(client.get("trusted-host-client", "request-1"), {
      code: "IPC_OUTCOME_UNKNOWN",
    });
    response = { id: "job-1", requestId: "request-1", state: "succeeded" };
    await assert.rejects(client.get("trusted-host-client", "request-1"), {
      code: "IPC_OUTCOME_UNKNOWN",
    });
    assert.equal(received.length, 3);
    response = {
      requestId: "discovery-1",
      documents: [
        {
          name: "Open design",
          creationId: "creation-1",
          fileId: "file-1",
          version: 3,
        },
      ],
    };
    assert.deepEqual(
      await client.discoverOpenDocuments("trusted-host-client", "discovery-1"),
      response
    );
    assert.deepEqual(received[3], {
      version: 1,
      method: "discover-open-documents",
      clientId: "trusted-host-client",
      input: { requestId: "discovery-1" },
    });
    response = { requestId: "foreign-request", documents: [] };
    await assert.rejects(
      client.discoverOpenDocuments("trusted-host-client", "discovery-1"),
      { code: "IPC_OUTCOME_UNKNOWN" }
    );
    assert.equal(received.length, 5);
    const cloudInput = {
      requestId: "cloud-inspection-1",
      fileId: "file-1",
      projectId: "project-1",
      fields: ["latest"] as const,
      maxReferences: 4,
    };
    const cloudResult = {
      fileId: "file-1",
      projectId: "project-1",
      version: 2,
      versionId: "version-2",
      name: "Plate",
      isComplete: true,
      folderId: "folder-1",
      versionSelection: "observed",
      observedAt: "2026-12-08T01:00:00+00:00",
      complete: true,
      errors: [],
      latest: {
        status: "available",
        value: {
          fileId: "file-1",
          projectId: "project-1",
          version: 3,
          versionId: "version-3",
          name: "Plate",
          isComplete: true,
          folderId: "folder-1",
        },
      },
    };
    response = cloudResult;
    assert.deepEqual(
      await client.inspectCloudFile("trusted-host-client", cloudInput),
      cloudResult
    );
    assert.deepEqual(received[5], {
      version: 1,
      method: "cloud-file-inspect",
      clientId: "trusted-host-client",
      input: cloudInput,
    });
    response = { ...cloudResult, fileId: "foreign-file" };
    await assert.rejects(
      client.inspectCloudFile("trusted-host-client", cloudInput),
      { code: "IPC_OUTCOME_UNKNOWN" }
    );
    assert.equal(received.length, 7);

    const twoCalls = await sendFrame(
      endpoint,
      Buffer.from(
        '{"version":1,"method":"status"}\n{"version":1,"method":"status"}\n'
      )
    );
    assert.equal(
      twoCalls.toString("utf8").split("\n").filter(Boolean).length,
      1
    );
    assert.equal(
      received.length,
      8,
      "the second frame on one socket is never dispatched"
    );
  }
);

test(
  "IPC bounds frames and responses and closes incomplete clients on timeout",
  { skip: process.platform === "win32", timeout: 15_000 },
  async (t) => {
    const dir = directory(t);
    const lifetime = claimBrokerLifetime({ dir, store: lifecycleStore });
    const endpoint = path.join(dir, "broker.sock");
    let handled = 0;
    const ipc = await listenBrokerIpc(
      endpoint,
      async () => {
        handled++;
        return "x".repeat(MAX_BROKER_IPC_BYTES + 1);
      },
      { assertOwner: lifetime.assertOwned, socketTimeoutMs: 100 }
    );
    t.after(async () => {
      await ipc.close();
      lifetime.release();
    });
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }));

    const oversizedReply = await createBrokerIpcClient(endpoint)
      .status()
      .then(
        () => assert.fail("oversized response unexpectedly passed"),
        (cause: NodeJS.ErrnoException) => cause
      );
    assert.equal(oversizedReply.code, "RESPONSE_TOO_LARGE");
    assert.equal(handled, 1);

    const oversizedInput = await sendFrame(
      endpoint,
      Buffer.alloc(MAX_BROKER_IPC_BYTES + 1, 0x78)
    );
    const inputReply = JSON.parse(oversizedInput.toString("utf8")) as {
      ok: boolean;
      error?: { code?: string };
    };
    assert.equal(inputReply.ok, false);
    assert.equal(inputReply.error?.code, "MESSAGE_TOO_LARGE");
    assert.equal(handled, 1);

    const invalidMethod = await sendFrame(
      endpoint,
      Buffer.from('{"version":1,"method":"shell","input":"/tmp"}\n')
    );
    const methodReply = JSON.parse(invalidMethod.toString("utf8")) as {
      ok: boolean;
      error?: { code?: string };
    };
    assert.equal(methodReply.ok, false);
    assert.equal(methodReply.error?.code, "INVALID_REQUEST");
    assert.equal(handled, 1);

    const invalidSubmit = await sendFrame(
      endpoint,
      Buffer.from(
        '{"version":1,"method":"submit","clientId":"client-1","input":{}}\n'
      )
    );
    const submitReply = JSON.parse(invalidSubmit.toString("utf8")) as {
      ok: boolean;
      error?: { code?: string };
    };
    assert.equal(submitReply.ok, false);
    assert.equal(submitReply.error?.code, "INVALID_REQUEST");
    assert.equal(handled, 1);

    const invalidDiscovery = await sendFrame(
      endpoint,
      Buffer.from(
        '{"version":1,"method":"discover-open-documents","clientId":"client-1","input":{"requestId":"x","code":"pass","scope":"application"}}\n'
      )
    );
    const discoveryReply = JSON.parse(invalidDiscovery.toString("utf8")) as {
      ok: boolean;
      error?: { code?: string };
    };
    assert.equal(discoveryReply.ok, false);
    assert.equal(discoveryReply.error?.code, "INVALID_REQUEST");
    assert.equal(handled, 1);

    const incomplete = net.createConnection(endpoint);
    incomplete.write('{"method"');
    await once(incomplete, "connect");
    await once(incomplete, "close");
    assert.equal(handled, 1);
  }
);
