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

function directory(t: TestContext): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), "fusion-swarm-ipc-"));
}

function startChild(
  t: TestContext,
  mode: string,
  target: string,
): { readonly child: ChildProcess; readonly exited: Promise<unknown[]> } {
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
}

async function nextMessage(child: ChildProcess): Promise<unknown> {
  const [message] = await once(child, "message");
  return message;
}

function sendFrame(endpoint: string, frame: Buffer): Promise<Buffer> {
  return new Promise<Buffer>((resolve, reject) => {
    const socket = net.createConnection(endpoint);
    let output = Buffer.alloc(0);
    socket.on("data", (chunk) => (output = Buffer.concat([output, chunk])));
    socket.once("error", reject);
    socket.once("end", () => resolve(output));
    socket.once("connect", () => socket.end(frame));
  });
}

function receiveCommand(
  child: ChildProcess,
  command: string,
): Promise<Record<string, unknown>> {
  const result = nextMessage(child).then((message) => {
    assert.ok(message && typeof message === "object");
    return message as Record<string, unknown>;
  });
  child.send({ command });
  return result;
}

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

    assert.throws(
      () => claimBrokerLifetime({ dir, store: lifecycleStore }),
      { code: "BROKER_ALREADY_RUNNING" },
    );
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
    fs.writeFileSync(replacementPath, JSON.stringify(replacement), { mode: 0o600 });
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
    assert.deepEqual(JSON.parse(fs.readFileSync(lock, "utf8")), reclaimed.owner);
    reclaimed.assertOwned();
    reclaimed.release();
    assert.equal(fs.existsSync(lock), false);

    const currentBirth = processBirth();
    const [bootId, ticks] = currentBirth.split(":");
    assert.ok(bootId && ticks);
    lifecycleStore.durable(lock, {
      pid: process.pid,
      birth: `${bootId}:${BigInt(ticks) + 1n}`,
      nonce: randomUUID(),
      protocol: 2,
    }, true);
    const reusedPid = claimBrokerLifetime({ dir, store: lifecycleStore });
    reusedPid.assertOwned();
    reusedPid.release();
  },
);

test(
  "IPC removes only a stale socket under a current owner and preserves a replaced endpoint",
  { skip: process.platform === "win32", timeout: 15_000 },
  async (t) => {
    const dir = directory(t);
    const endpoint = path.join(dir, "broker.sock");
    const staleProcess = startChild(t, "stale-socket", endpoint);
    const stale = staleProcess.child;
    assert.equal((await nextMessage(stale) as Record<string, unknown>)["event"], "ready");
    stale.kill("SIGKILL");
    await staleProcess.exited;
    assert.ok(fs.lstatSync(endpoint).isSocket());

    const staleIdentity = fs.lstatSync(endpoint);
    await assert.rejects(
      listenBrokerIpc(endpoint, async () => undefined, {
        assertOwner() {
          throw Object.assign(new Error("not owner"), { code: "LOCK_CHANGED" });
        },
      }),
      { code: "LOCK_CHANGED" },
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
    assert.ok(fs.lstatSync(endpoint).isSocket());
    assert.equal(fs.statSync(endpoint).mode & 0o777, 0o600);

    fs.unlinkSync(endpoint);
    const foreign = net.createServer();
    await new Promise<void>((resolve) => foreign.listen(endpoint, resolve));
    t.after(async () => {
      if (!foreign.listening) return;
      await new Promise<void>((resolve) =>
        foreign.close(() => resolve()),
      );
    });
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
    await assert.rejects(ipc.close(), { code: "IPC_ENDPOINT_CHANGED" });
    endpointClosed = true;
    assert.ok(fs.lstatSync(endpoint).isSocket());
    await new Promise<void>((resolve, reject) =>
      foreign.close((cause) => (cause ? reject(cause) : resolve())),
    );
    lifetime.release();
  },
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
        { assertOwner: lifetime.assertOwned },
      );
      return ipc;
    })();
    const ipc = await handled;
    t.after(async () => {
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
      (cause: NodeJS.ErrnoException) => cause,
    );
    assert.equal(result.code, "IPC_OUTCOME_UNKNOWN");
    finish();
    await delay(20);
    assert.equal(count, 1);
    await ipc.close();
    lifetime.release();
  },
);

test(
  "client exposes only the typed broker operations and receives host client identity from its port call",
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
        return { instanceId: "offline", generation: 1, paused: false, active: null, unresolved: 0 };
      },
      { assertOwner: lifetime.assertOwned },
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
      "get",
      "status",
      "submit",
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

    const twoCalls = await sendFrame(
      endpoint,
      Buffer.from(
        '{"version":1,"method":"status"}\n{"version":1,"method":"status"}\n',
      ),
    );
    assert.equal(twoCalls.toString("utf8").split("\n").filter(Boolean).length, 1);
    assert.equal(received.length, 2, "the second frame on one socket is never dispatched");
  },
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
      { assertOwner: lifetime.assertOwned, socketTimeoutMs: 100 },
    );
    t.after(async () => {
      await ipc.close();
      lifetime.release();
    });
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }));

    const oversizedReply = await createBrokerIpcClient(endpoint).status().then(
      () => assert.fail("oversized response unexpectedly passed"),
      (cause: NodeJS.ErrnoException) => cause,
    );
    assert.equal(oversizedReply.code, "RESPONSE_TOO_LARGE");
    assert.equal(handled, 1);

    const oversizedInput = await sendFrame(
      endpoint,
      Buffer.alloc(MAX_BROKER_IPC_BYTES + 1, 0x78),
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
      Buffer.from('{"version":1,"method":"shell","input":"/tmp"}\n'),
    );
    const methodReply = JSON.parse(invalidMethod.toString("utf8")) as {
      ok: boolean;
      error?: { code?: string };
    };
    assert.equal(methodReply.ok, false);
    assert.equal(methodReply.error?.code, "INVALID_REQUEST");
    assert.equal(handled, 1);

    const incomplete = net.createConnection(endpoint);
    incomplete.write('{"method"');
    await once(incomplete, "connect");
    await once(incomplete, "close");
    assert.equal(handled, 1);
  },
);
