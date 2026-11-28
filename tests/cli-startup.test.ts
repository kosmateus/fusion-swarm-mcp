import assert from "node:assert/strict";
import { execFile, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { promisify } from "node:util";
import { createBroker } from "../src/broker";
import {
  createBrokerEvidenceStore,
  createSnapshotStore,
} from "../src/broker/adapters/fs-store";
import * as records from "../src/broker/adapters/records";
import { decodeExecuteRequest } from "../src/contracts";
import { claimBrokerLifetime } from "../src/lifecycle";
import { listenBrokerIpc, resolveBrokerIpcEndpoint } from "../src/ipc";

test("public fs-cli help is available without a broker, SDK execution or queue creation", () => {
  const result = spawnSync(
    process.execPath,
    [path.resolve(__dirname, "../../dist/cli/index.js"), "--help"],
    { encoding: "utf8", timeout: 5000 }
  );
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /Usage: fs-cli/);
  assert.match(result.stdout, /execute REQUEST.json/);
  assert.equal(result.stderr, "");
});

test("public CLI rejects invalid execution input before autostart or creating a queue", (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "swarm-cli-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const request = path.join(root, "request.json");
  const directory = path.join(root, "queue");
  fs.writeFileSync(
    request,
    JSON.stringify({
      requestId: "invalid",
      code: "print('must not run')",
      document: { name: "target" },
    })
  );
  const result = spawnSync(
    process.execPath,
    [
      path.resolve(__dirname, "../../dist/cli/index.js"),
      "execute",
      request,
      "--directory",
      directory,
    ],
    { encoding: "utf8", timeout: 5000 }
  );
  assert.equal(result.status, 1);
  assert.equal(result.stdout, "");
  assert.match(result.stderr, /creationId/);
  assert.equal(fs.existsSync(directory), false);
});

test("separate fs-cli processes use the shared typed IPC and durable broker without resubmitting get", async (t) => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "swarm-cli-ipc-"));
  const lifetime = claimBrokerLifetime({ dir: directory, store: records });
  let dispatches = 0;
  const broker = await createBroker({
    snapshotStore: createSnapshotStore(directory),
    evidenceStore: createBrokerEvidenceStore(directory),
    executor: {
      prepare: async ({ request }) => Buffer.from(request.code),
      execute: async () => {
        dispatches++;
        return {
          kind: "completed",
          result: { stdout: "fixture-result" },
          turn: { kind: "released" },
        };
      },
      recover: async () => ({ kind: "released" }),
      reconcile: async (input) => ({
        ...input,
        kind: "unresolved",
        turn: { kind: "released" },
      }),
    },
  });
  const server = await listenBrokerIpc(
    resolveBrokerIpcEndpoint(directory),
    async (message) => {
      switch (message.method) {
        case "status":
          return broker.status();
        case "submit":
          return broker.submit(
            message.clientId,
            decodeExecuteRequest(message.input)
          );
        case "get":
          return broker.get(message.clientId, message.input.requestId);
        case "cancel":
          return broker.cancel(message.clientId, message.input.requestId);
        case "control":
          return broker.control(message.input.action, message.input.requestId);
      }
    },
    { assertOwner: lifetime.assertOwned }
  );
  t.after(async () => {
    await broker.internal.shutdown();
    await server.close();
    lifetime.release();
    fs.rmSync(directory, { recursive: true, force: true });
  });
  const run = async (...args: string[]) => {
    const result = await promisify(execFile)(
      process.execPath,
      [
        path.resolve(__dirname, "../../dist/cli/index.js"),
        ...args,
        "--directory",
        directory,
      ],
      { encoding: "utf8", timeout: 8000 }
    );
    assert.equal(result.stderr, "");
    return JSON.parse(result.stdout) as Record<string, unknown>;
  };
  assert.equal((await run("status"))["unresolved"], 0);
  const request = path.join(directory, "request.json");
  fs.writeFileSync(
    request,
    JSON.stringify({
      requestId: "cli-pipeline",
      code: "print('fixture')",
      document: { name: "fixture", creationId: "fixture" },
    })
  );
  assert.equal((await run("execute", request))["requestId"], "cli-pipeline");
  const result = await run("get", "cli-pipeline");
  assert.equal(result["state"], "succeeded");
  assert.deepEqual(result["result"], { stdout: "fixture-result" });
  await run("get", "cli-pipeline");
  assert.equal(dispatches, 1, "Reading a request never executes it again");
  assert.equal(
    fs.existsSync(path.join(directory, "daemon.log")),
    false,
    "An available daemon is not restarted"
  );
});
