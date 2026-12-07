import assert from "node:assert/strict";
import { execFile, spawn, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { once } from "node:events";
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
import { decodeExecuteRequest, hostOperationRequestId } from "../src/contracts";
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
  assert.match(result.stdout, /serve \[--start-paused\]/);
  assert.match(result.stdout, /execute REQUEST.json/);
  assert.match(result.stdout, /discover-open-documents REQUEST_ID/);
  assert.match(result.stdout, /cloud-file-inspect REQUEST\.json/);
  assert.equal(result.stderr, "");
});

test("public fs-cli serve forwards startup pause without loading the Native runtime", (t) => {
  const root = fs.mkdtempSync(
    path.join(os.tmpdir(), "swarm-cli-start-paused-")
  );
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const directory = path.join(root, "queue");
  const project = path.resolve(__dirname, "../..");
  const entrypoint = path.resolve(project, "dist/cli/index.js");
  const runtimeStub = path.resolve(
    project,
    "tests/cli-fixtures/stub-runtime.cjs"
  );
  const run = (args: readonly string[]) =>
    spawnSync(
      process.execPath,
      ["--require", runtimeStub, entrypoint, ...args, "--directory", directory],
      { cwd: project, encoding: "utf8", timeout: 5000 }
    );

  const paused = run(["serve", "--start-paused"]);
  assert.equal(paused.status, 0, paused.stderr);
  assert.deepEqual(JSON.parse(paused.stdout), {
    directory,
    startPaused: true,
  });
  assert.equal(fs.existsSync(directory), false);

  const normal = run(["serve"]);
  assert.equal(normal.status, 0, normal.stderr);
  assert.deepEqual(JSON.parse(normal.stdout), {
    directory,
    startPaused: false,
  });
  assert.equal(fs.existsSync(directory), false);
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

test("public fs-cli MCP initialize and tools/list run to EOF without broker startup", (t) => {
  const project = path.resolve(__dirname, "../..");
  const dependencies = fs.realpathSync(path.join(project, "node_modules"));
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "swarm-cli-mcp-lazy-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const directory = path.join(root, "empty-queue");
  const input = [
    JSON.stringify({
      jsonrpc: "2.0",
      id: 1,
      method: "initialize",
      params: {
        protocolVersion: "2025-06-18",
        capabilities: {},
        clientInfo: { name: "test", version: "1" },
      },
    }),
    JSON.stringify({ jsonrpc: "2.0", id: 2, method: "tools/list" }),
    "",
  ].join("\n");
  const result = spawnSync(
    process.execPath,
    [
      "--permission",
      `--allow-fs-read=${project}`,
      `--allow-fs-read=${dependencies}`,
      path.resolve(__dirname, "../../dist/cli/index.js"),
      "mcp",
      "--directory",
      directory,
    ],
    { cwd: project, encoding: "utf8", input, timeout: 5000 }
  );
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stderr, "");
  const frames = result.stdout
    .trim()
    .split("\n")
    .map((line) => JSON.parse(line) as Record<string, unknown>);
  assert.equal(frames.length, 2);
  assert.equal(frames[0]?.["id"], 1);
  assert.equal(
    (frames[0]?.["result"] as Record<string, unknown>)["protocolVersion"],
    "2025-06-18"
  );
  assert.equal(frames[1]?.["id"], 2);
  assert.ok(
    Array.isArray((frames[1]?.["result"] as Record<string, unknown>)["tools"])
  );
  assert.equal(
    fs.existsSync(directory),
    false,
    "MCP initialization and catalog requests must not create a broker queue"
  );
});

test("separate fs-cli processes use the shared typed IPC and durable broker without resubmitting get", async (t) => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "swarm-cli-ipc-"));
  const captureDirectory = fs.mkdtempSync(
    path.join(os.tmpdir(), "swarm-cli-wire-")
  );
  const lifetime = claimBrokerLifetime({ dir: directory, store: records });
  let dispatches = 0;
  let discoveries = 0;
  let cloudInspections = 0;
  let cadSubmissions = 0;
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
    applicationDocumentsDiscovery: {
      execute: async ({ requestId }) => {
        discoveries++;
        return {
          kind: "completed",
          result: {
            requestId,
            documents: [
              {
                name: "Open design",
                creationId: "creation-1",
                fileId: "file-1",
                version: 3,
              },
            ],
          },
          turn: { kind: "released" },
        };
      },
    },
    applicationCloudFileInspect: {
      execute: async ({ input }) => {
        cloudInspections++;
        const base = {
          fileId: input.fileId,
          projectId: input.projectId,
          version: input.version ?? 2,
          versionId: `version-${input.version ?? 2}`,
          name: "Cloud fixture",
          isComplete: true,
          folderId: "folder-1",
          versionSelection: input.version === undefined ? "observed" : "exact",
          observedAt: "2026-12-08T01:00:00+00:00",
          complete: true,
          errors: [],
        };
        return {
          kind: "completed",
          result: {
            ...base,
            ...(input.fields.includes("latest")
              ? {
                  latest: {
                    status: "available",
                    value: {
                      fileId: base.fileId,
                      projectId: base.projectId,
                      version: 3,
                      versionId: "version-3",
                      name: base.name,
                      isComplete: true,
                      folderId: base.folderId,
                    },
                  },
                }
              : {}),
          },
          turn: { kind: "released" },
        };
      },
    },
  });
  const server = await listenBrokerIpc(
    resolveBrokerIpcEndpoint(directory),
    async (message) => {
      switch (message.method) {
        case "cad-submit":
          cadSubmissions++;
          return {
            id: `cad-job-${cadSubmissions}`,
            requestId: hostOperationRequestId(
              message.clientId,
              message.input.requestId
            ),
            state: "succeeded",
            sourceHash: "fixture-source",
            result: { operation: message.input.operation },
          };
        case "status":
          return broker.status();
        case "submit":
          return broker.submit(
            message.clientId,
            decodeExecuteRequest(message.input)
          );
        case "discover-open-documents":
          return broker.discoverOpenDocuments(
            message.clientId,
            message.input.requestId
          );
        case "cloud-file-inspect":
          return broker.inspectCloudFile(message.clientId, message.input);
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
    fs.rmSync(captureDirectory, { recursive: true, force: true });
  });
  const env = {
    ...process.env,
    FS_CLI_TEST_WIRE_DIRECTORY: captureDirectory,
  };
  const run = async (...args: string[]) => {
    const result = await promisify(execFile)(
      process.execPath,
      [
        path.resolve(__dirname, "../../dist/cli/index.js"),
        ...args,
        "--directory",
        directory,
      ],
      { encoding: "utf8", timeout: 8000, env }
    );
    assert.equal(result.stderr, "");
    return JSON.parse(result.stdout) as Record<string, unknown>;
  };
  assert.equal((await run("status"))["unresolved"], 0);
  assert.deepEqual(await run("discover-open-documents", "cli-discovery"), {
    requestId: "cli-discovery",
    documents: [
      {
        name: "Open design",
        creationId: "creation-1",
        fileId: "file-1",
        version: 3,
      },
    ],
  });
  assert.equal(discoveries, 1);
  const cloudRequestPath = path.join(directory, "cloud-inspection.json");
  fs.writeFileSync(
    cloudRequestPath,
    JSON.stringify({
      requestId: "cli-cloud-inspection",
      fileId: "file-1",
      projectId: "project-1",
      fields: ["latest"],
    })
  );
  const cliCloudResult = await run("cloud-file-inspect", cloudRequestPath);
  assert.equal(cliCloudResult["fileId"], "file-1");
  assert.equal(cliCloudResult["versionSelection"], "observed");
  assert.equal(cloudInspections, 1);
  const operationPath = path.join(directory, "cad-request.json");
  fs.writeFileSync(
    operationPath,
    JSON.stringify({
      requestId: "cli-cad",
      operation: "document.status",
      data: {},
      document: { name: "Open design", creationId: "creation-1" },
    })
  );
  const cliCadResult = await run("cad", operationPath);
  assert.equal(cliCadResult["state"], "succeeded");
  assert.equal(cadSubmissions, 1);
  const mcp = spawn(
    process.execPath,
    [
      path.resolve(__dirname, "../../dist/cli/index.js"),
      "mcp",
      "--directory",
      directory,
    ],
    { stdio: ["pipe", "pipe", "pipe"], env }
  );
  const mcpOutput: Buffer[] = [];
  const mcpDiagnostics: Buffer[] = [];
  mcp.stdout.on("data", (chunk: Buffer) => mcpOutput.push(Buffer.from(chunk)));
  mcp.stderr.on("data", (chunk: Buffer) =>
    mcpDiagnostics.push(Buffer.from(chunk))
  );
  const mcpClosed = once(mcp, "close");
  const mcpCadRequest = {
    requestId: "mcp-cad",
    operation: "document.status",
    data: {},
    document: { name: "Open design", creationId: "creation-1" },
  };
  mcp.stdin.end(
    [
      JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "tools/call",
        params: {
          name: "discover_open_documents",
          arguments: { requestId: "cli-mcp-discovery" },
        },
      }),
      JSON.stringify({
        jsonrpc: "2.0",
        id: 2,
        method: "tools/call",
        params: {
          name: "execute_cad",
          arguments: mcpCadRequest,
        },
      }),
      JSON.stringify({
        jsonrpc: "2.0",
        id: 3,
        method: "tools/call",
        params: {
          name: "cloud_file_inspect",
          arguments: {
            requestId: "cli-mcp-cloud-inspection",
            fileId: "file-1",
            projectId: "project-1",
            fields: ["latest"],
          },
        },
      }),
      "",
    ].join("\n")
  );
  const [mcpCode] = (await mcpClosed) as [number | null, NodeJS.Signals | null];
  const mcpStdout = Buffer.concat(mcpOutput).toString("utf8");
  const mcpStderr = Buffer.concat(mcpDiagnostics).toString("utf8");
  assert.equal(mcpCode, 0, mcpStderr);
  assert.equal(mcpStderr, "");
  const mcpReplies = mcpStdout
    .trim()
    .split("\n")
    .map(
      (line) =>
        JSON.parse(line) as {
          id: number;
          result: { structuredContent: Record<string, unknown> };
        }
    );
  assert.equal(mcpReplies.length, 3);
  const mcpReply = mcpReplies.find(({ id }) => id === 1);
  assert.ok(mcpReply);
  assert.equal(
    mcpReply.result.structuredContent["requestId"],
    "cli-mcp-discovery"
  );
  const mcpDocuments = mcpReply.result.structuredContent["documents"];
  assert.ok(Array.isArray(mcpDocuments));
  assert.equal(mcpDocuments.length, 1);
  const mcpCadReply = mcpReplies.find(({ id }) => id === 2);
  assert.ok(mcpCadReply);
  assert.equal(mcpCadReply.result.structuredContent["state"], "succeeded");
  const mcpCloudReply = mcpReplies.find(({ id }) => id === 3);
  assert.ok(mcpCloudReply);
  assert.equal(mcpCloudReply.result.structuredContent["fileId"], "file-1");
  assert.equal(discoveries, 2);
  assert.equal(cloudInspections, 2);
  assert.equal(cadSubmissions, 2);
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
  await run("pause", "capture-pause");
  await run("resume", "capture-resume");
  assert.equal(dispatches, 1, "Reading a request never executes it again");
  const callerFrames = fs
    .readdirSync(captureDirectory)
    .filter((name) => name.endsWith(".caller-ipc"));
  assert.equal(callerFrames.length, 6);
  const capturedFrames = callerFrames.map((name) => {
    const bytes = fs.readFileSync(path.join(captureDirectory, name));
    const mode = fs.statSync(path.join(captureDirectory, name)).mode;
    const digest = createHash("sha256").update(bytes).digest("hex");
    assert.ok(name.startsWith(`${digest}-`));
    assert.equal(mode & 0o077, 0, "Caller IPC captures must be private");
    assert.equal(bytes.at(-1), 10, "Caller frames include their newline");
    const frame = JSON.parse(bytes.toString("utf8")) as {
      version: number;
      method: string;
      clientId: string;
      input: Record<string, unknown> & { requestId: string };
    };
    assert.deepEqual(Object.keys(frame).sort(), [
      "clientId",
      "input",
      "method",
      "version",
    ]);
    assert.equal(frame.version, 1);
    assert.ok(frame.clientId.length > 0);
    assert.deepEqual(Buffer.from(`${JSON.stringify(frame)}\n`), bytes);
    if (frame.method === "discover-open-documents") {
      assert.deepEqual(Object.keys(frame.input), ["requestId"]);
      return { method: frame.method, requestId: frame.input.requestId };
    }
    if (frame.method === "cloud-file-inspect") {
      assert.deepEqual(Object.keys(frame.input), [
        "requestId",
        "fileId",
        "projectId",
        "fields",
        "maxReferences",
      ]);
      assert.equal(frame.input["fileId"], "file-1");
      assert.equal(frame.input["projectId"], "project-1");
      assert.deepEqual(frame.input["fields"], ["latest"]);
      assert.equal(frame.input["maxReferences"], 256);
      return { method: frame.method, requestId: frame.input.requestId };
    }
    assert.equal(frame.method, "cad-submit");
    assert.deepEqual(Object.keys(frame.input), [
      "requestId",
      "operation",
      "data",
      "document",
    ]);
    assert.equal(frame.input["operation"], "document.status");
    assert.deepEqual(frame.input["data"], {});
    assert.deepEqual(frame.input["document"], {
      name: "Open design",
      creationId: "creation-1",
    });
    assert.equal("code" in frame.input, false);
    return { method: frame.method, requestId: frame.input.requestId };
  });
  assert.deepEqual(
    capturedFrames
      .map(({ method, requestId }) => `${method}:${requestId}`)
      .sort(),
    [
      "cad-submit:cli-cad",
      "cad-submit:mcp-cad",
      "cloud-file-inspect:cli-cloud-inspection",
      "cloud-file-inspect:cli-mcp-cloud-inspection",
      "discover-open-documents:cli-discovery",
      "discover-open-documents:cli-mcp-discovery",
    ]
  );
  assert.ok(
    callerFrames.every((name) =>
      /^[a-f0-9]{64}-[a-f0-9-]{36}\.caller-ipc$/.test(name)
    )
  );
  assert.equal(
    fs.existsSync(path.join(directory, "daemon.log")),
    false,
    "An available daemon is not restarted"
  );
});
