import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import test from "node:test";
import { createBroker } from "../src/broker";
import {
  createBrokerEvidenceStore,
  createSnapshotStore,
} from "../src/broker/adapters/fs-store";
import * as records from "../src/broker/adapters/records";
import { decodeExecuteRequest, type DocumentPin } from "../src/contracts";
import { listenBrokerIpc, resolveBrokerIpcEndpoint } from "../src/ipc";
import { claimBrokerLifetime } from "../src/lifecycle";

const runProcess = promisify(execFile);

test("isolated public CLI sends exact source and pin without access to another checkout", async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "swarm-cli-portable-"));
  const artifact = path.join(root, "standalone");
  const queue = path.join(root, "queue");
  const legacy = path.join(root, "legacy-checkout");
  fs.mkdirSync(artifact);
  fs.mkdirSync(queue, { mode: 0o700 });
  fs.mkdirSync(legacy);
  const project = path.resolve(__dirname, "../..");

  for (const name of [
    "package.json",
    "package-lock.json",
    "dist",
    "scripts/sdk",
  ]) {
    fs.cpSync(path.join(project, name), path.join(artifact, name), {
      recursive: true,
    });
  }
  const typing = path.join(project, "runtime/python/typing");
  fs.cpSync(path.join(project, "runtime"), path.join(artifact, "runtime"), {
    recursive: true,
    filter: (file) =>
      !["current.json", "snapshots", "__pycache__"].some(
        (name) =>
          file === path.join(typing, name) ||
          file.startsWith(path.join(typing, name) + path.sep)
      ),
  });
  const dependencies = fs.realpathSync(path.join(project, "node_modules"));
  fs.symlinkSync(dependencies, path.join(artifact, "node_modules"), "dir");

  const document = {
    name: "Portable",
    creationId: "portable-document",
    fileId: "portable-file",
    version: 3,
  };
  const fileOnlyDocument = {
    name: "Portable file-only",
    fileId: "portable-file-only",
    version: 4,
  };
  const requests = [
    {
      requestId: "portable-request",
      document,
      code: "print('PORTABLE_ONLY')\n",
    },
    {
      requestId: "portable-file-only-request",
      document: fileOnlyDocument,
      code: "print('PORTABLE_FILE_ONLY')\n",
    },
  ];
  const expectedDocuments = new Map(
    requests.map(({ requestId, document }) => [requestId, document])
  );
  const seen: { code: string; document: DocumentPin }[] = [];
  const lifetime = claimBrokerLifetime({ dir: queue, store: records });
  const broker = await createBroker({
    snapshotStore: createSnapshotStore(queue),
    evidenceStore: createBrokerEvidenceStore(queue),
    executor: {
      prepare: async ({ request }) => Buffer.from(request.code),
      execute: async (input) => {
        assert.deepEqual(
          input.document,
          expectedDocuments.get(input.requestId)
        );
        seen.push({
          code: Buffer.from(input.sourceBytes).toString("utf8"),
          document: structuredClone(input.document),
        });
        return {
          kind: "completed",
          result: { stdout: "PORTABLE_RESULT" },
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
    resolveBrokerIpcEndpoint(queue),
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
        default:
          throw new Error("Unexpected operation in the portability fixture");
      }
    },
    { assertOwner: lifetime.assertOwned }
  );
  t.after(async () => {
    await broker.internal.shutdown();
    await server.close();
    lifetime.release();
    fs.rmSync(root, { recursive: true, force: true });
  });

  const run = (...args: string[]) =>
    runProcess(
      process.execPath,
      [
        "--permission",
        `--allow-fs-read=${artifact}`,
        `--allow-fs-read=${dependencies}`,
        `--allow-fs-read=${queue}`,
        `--allow-fs-write=${queue}`,
        path.join(artifact, "dist/cli/index.js"),
        ...args,
        "--directory",
        queue,
      ],
      {
        cwd: artifact,
        env: { ...process.env, NODE_OPTIONS: "" },
        timeout: 10000,
      }
    );

  const help = await run("--help");
  assert.match(help.stdout, /Usage: fs-cli/);
  const input = path.join(artifact, "request.json");
  for (const request of requests) {
    fs.writeFileSync(input, JSON.stringify(request));
    const receipt = JSON.parse((await run("execute", input)).stdout) as {
      id: string;
      requestId: string;
      sourceHash: string;
    };
    assert.ok(receipt.id);
    assert.equal(receipt.requestId, request.requestId);
    assert.equal(
      receipt.sourceHash,
      createHash("sha256").update(request.code).digest("hex")
    );
    const result = JSON.parse((await run("get", request.requestId)).stdout) as {
      id: string;
      state: string;
      result: { stdout: string };
    };
    assert.equal(result.id, receipt.id);
    assert.equal(result.state, "succeeded");
    assert.equal(result.result.stdout, "PORTABLE_RESULT");
  }
  assert.deepEqual(
    seen,
    requests.map(({ code, document }) => ({ code, document }))
  );

  // This exists on the same machine, but it is deliberately outside the
  // artifact's filesystem permissions. A hidden legacy source read must fail.
  const oldSource = path.join(legacy, "helper.py");
  fs.writeFileSync(
    oldSource,
    "raise RuntimeError('legacy source was loaded')\n"
  );
  const main = path.join(artifact, "dist/cli/main.js");
  fs.writeFileSync(
    main,
    `require("node:fs").readFileSync(${JSON.stringify(oldSource)});\n` +
      fs.readFileSync(main, "utf8")
  );
  await assert.rejects(run("--help"), (error: unknown) => {
    assert.ok(error && typeof error === "object" && "stderr" in error);
    assert.match(
      String(error.stderr),
      /Access to this API has been restricted/
    );
    return true;
  });
  assert.equal(
    seen.length,
    requests.length,
    "Isolation probes never dispatch another SDK job"
  );
});
