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
import {
  decodeExecuteRequest,
  hostOperationRequestId,
  type JsonValue,
  type ExecuteRequest,
} from "../src/contracts";
import {
  createCadRuntime,
  loadPackagedCadMethodModules,
} from "../src/cad/compiler";
import { createCadAdmissionContext } from "../src/cad/admission-context";
import { claimBrokerLifetime } from "../src/lifecycle";
import { listenBrokerIpc, resolveBrokerIpcEndpoint } from "../src/ipc";
import { createPythonAdmission } from "../src/python";
import { preparePinnedPython } from "../src/runtime/python";

const hash = (value: string) =>
  createHash("sha256").update(value).digest("hex");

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
  assert.match(result.stdout, /cad-file REQUEST.json/);
  assert.match(result.stdout, /discover-open-documents REQUEST_ID/);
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

test("public CLI rejects unregistered CAD file operations before broker startup", (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "swarm-cli-cad-file-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const sourceFile = path.join(root, "unsupported.py");
  const request = path.join(root, "request.json");
  const directory = path.join(root, "queue");
  fs.writeFileSync(
    sourceFile,
    'def run(context):\n    FMCAD.call("history.check", {})\n'
  );
  fs.writeFileSync(
    request,
    JSON.stringify({
      requestId: "unsupported-cad-file",
      sourceFile,
      document: { name: "target", creationId: "creation-1" },
    })
  );
  const result = spawnSync(
    process.execPath,
    [
      path.resolve(__dirname, "../../dist/cli/index.js"),
      "cad-file",
      request,
      "--directory",
      directory,
    ],
    { encoding: "utf8", timeout: 5000 }
  );
  assert.equal(result.status, 1);
  assert.equal(result.stdout, "");
  assert.match(result.stderr, /Unknown CAD file operation: history\.check/);
  assert.equal(fs.existsSync(directory), false);
});

test("public CLI rejects computed CAD file calls before broker or SDK startup", (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "swarm-cli-cad-file-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const sourceFile = path.join(root, "unsupported.py");
  const request = path.join(root, "request.json");
  const directory = path.join(root, "queue");
  fs.writeFileSync(
    request,
    JSON.stringify({
      requestId: "computed-cad-file",
      sourceFile,
      document: { name: "target", creationId: "creation-1" },
    })
  );
  const run = (source: string) => {
    fs.writeFileSync(sourceFile, source);
    return spawnSync(
      process.execPath,
      [
        path.resolve(__dirname, "../../dist/cli/index.js"),
        "cad-file",
        request,
        "--directory",
        directory,
      ],
      { encoding: "utf8", timeout: 5000 }
    );
  };

  const computedOperation = run(
    [
      "import adsk.core",
      "def run(context):",
      '    operation = "history.recompute"',
      "    FMCAD.call(operation, {})",
      "",
    ].join("\n")
  );
  assert.equal(computedOperation.status, 1);
  assert.equal(computedOperation.stdout, "");
  assert.match(computedOperation.stderr, /literal registered name/);
  assert.equal(fs.existsSync(directory), false);

  const computedData = run(
    [
      "import adsk.core",
      "def make_data():",
      '    return {"schemaVersion": 1, "frame": "component"}',
      "def run(context):",
      "    data = make_data()",
      '    FMCAD.call("pose.list", data)',
      "",
    ].join("\n")
  );
  assert.equal(computedData.status, 1);
  assert.equal(computedData.stdout, "");
  assert.match(computedData.stderr, /literal JSON/);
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
  let cadSubmissions = 0;
  const submittedRequests: ExecuteRequest[] = [];
  const broker = await createBroker({
    snapshotStore: createSnapshotStore(directory),
    evidenceStore: createBrokerEvidenceStore(directory),
    executor: {
      prepare: async ({ request }) => {
        submittedRequests.push(request);
        return Buffer.from(request.code);
      },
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
  });
  const project = path.resolve(__dirname, "../..");
  const cadRuntime = createCadRuntime({
    sourceRoot: project,
    methods: loadPackagedCadMethodModules(),
    detachTypeCheckSources: true,
  });
  const admissionIntents = new Map<string, JsonValue>();
  const cadAdmission = createCadAdmissionContext({
    buildId: hash("cli-startup-test-build"),
    journal: {
      read: async (key) => admissionIntents.get(key),
      create: async (key, value) => {
        if (admissionIntents.has(key)) return false;
        admissionIntents.set(key, value);
        return true;
      },
    },
    compile: cadRuntime.prepare,
    compileCadFile: cadRuntime.prepareScript,
    assertOwner: lifetime.assertOwned,
    broker: {
      submit: (clientId, request) => broker.submit(clientId, request),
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
        case "cad-file-submit":
          return cadAdmission.submitCadFile(message.clientId, message.input);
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
  assert.equal(mcpReplies.length, 2);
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
  assert.equal(discoveries, 2);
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
  assert.equal(callerFrames.length, 4);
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

  const recipe = path.join(directory, "recipe.py");
  const cadFileRequest = path.join(directory, "cad-file-request.json");
  fs.copyFileSync(
    path.resolve(project, "tests/fixtures/cad-file-offline-mixed.py"),
    recipe
  );
  fs.writeFileSync(
    cadFileRequest,
    JSON.stringify({
      requestId: "cli-file-offline-mixed",
      sourceFile: recipe,
      document: { name: "Open design", creationId: "creation-1" },
    })
  );
  const cadFileResult = await run("cad-file", cadFileRequest);
  assert.ok(
    ["queued", "running", "succeeded"].includes(String(cadFileResult["state"]))
  );
  assert.equal(
    cadFileResult["requestId"],
    hostOperationRequestId(
      `fs-cli:${process.getuid?.() ?? "local"}`,
      "cli-file-offline-mixed"
    )
  );
  const cadFileFrame = fs
    .readdirSync(captureDirectory)
    .filter((name) => name.endsWith(".caller-ipc"))
    .map(
      (name) =>
        JSON.parse(
          fs.readFileSync(path.join(captureDirectory, name), "utf8")
        ) as {
          method: string;
          input: Record<string, unknown> & { requestId?: string };
        }
    )
    .find(
      ({ method, input }) =>
        method === "cad-file-submit" &&
        input.requestId === "cli-file-offline-mixed"
    );
  assert.ok(
    cadFileFrame,
    `cad-file must use its typed host-compilation route; captured ${fs
      .readdirSync(captureDirectory)
      .filter((name) => name.endsWith(".caller-ipc"))
      .map((name) => {
        const frame = JSON.parse(
          fs.readFileSync(path.join(captureDirectory, name), "utf8")
        ) as { method: string; input?: { requestId?: string } };
        return `${frame.method}:${frame.input?.requestId ?? ""}`;
      })
      .join(", ")}`
  );
  assert.deepEqual(Object.keys(cadFileFrame.input), [
    "requestId",
    "source",
    "filename",
    "document",
  ]);
  assert.equal(
    cadFileFrame.input["source"],
    fs.readFileSync(recipe, "utf8"),
    "Caller sends only the literal source needed by the host compiler"
  );
  assert.match(String(cadFileFrame.input["source"]), /\bpose_data\s*=/);
  assert.equal(cadFileFrame.input["filename"], recipe);
  assert.doesNotMatch(
    JSON.stringify(cadFileFrame.input),
    /TYPE_CHECKING|_CAD_PROTOCOL|_history_recompute|pose_list/
  );
  const submittedFile = submittedRequests.at(-1);
  assert.ok(submittedFile);
  assert.equal(
    submittedFile.requestId,
    hostOperationRequestId(
      `fs-cli:${process.getuid?.() ?? "local"}`,
      "cli-file-offline-mixed"
    )
  );
  assert.deepEqual(submittedFile.document, {
    name: "Open design",
    creationId: "creation-1",
  });
  assert.equal(submittedFile.documentBinding, "__swarm_document__");
  assert.equal(submittedFile.activateDocument, false);
  assert.match(submittedFile.code, /import adsk\.core/);
  assert.match(submittedFile.code, /cad = FMCAD/);
  assert.match(submittedFile.code, /def run\(context: object\)/);
  assert.match(submittedFile.code, /run\(None\)\n$/);
  assert.match(submittedFile.code, /_swarm_file_call_0000\(\)/);
  assert.match(submittedFile.code, /_swarm_file_call_0001\(\)/);
  assert.match(submittedFile.code, /def _history_recompute\(/);
  assert.match(submittedFile.code, /def pose_list\(/);
  assert.match(submittedFile.code, /def _cad_file_root\(/);
  assert.doesNotMatch(submittedFile.code, /import fmcad/);
  assert.doesNotMatch(
    submittedFile.code,
    /\bTYPE_CHECKING\b|_CAD_PROTOCOL|class _CadProducts\b|from collections\.abc import Callable|import adsk\.core as _cad_file_core|import adsk\.fusion as _cad_file_type_fusion/
  );
  assert.doesNotMatch(submittedFile.code, /\bpose_data\b/);

  const admission = createPythonAdmission({
    typingRoot: path.resolve(project, "runtime/python/typing"),
    pythonExecutable: process.env["FMCAD_PYTHON"] ?? "python3",
  });
  const trustedContext = await cadAdmission.resolve({
    request: submittedFile,
    hashes: {
      inputHash: hash(JSON.stringify(submittedFile)),
      sourceHash: hash(submittedFile.code),
    },
  });
  assert.ok(trustedContext?.typeCheckPrelude);
  assert.match(trustedContext.typeCheckPrelude, /_CAD_PROTOCOL/);
  assert.match(trustedContext.typeCheckPrelude, /class _CadProducts\b/);
  assert.match(
    trustedContext.typeCheckPrelude,
    /from collections\.abc import Callable/
  );
  const nativePython = preparePinnedPython(
    submittedFile.code,
    submittedFile.document,
    submittedFile.resultMode,
    submittedFile.activateDocument,
    submittedFile.documentBinding,
    [],
    trustedContext.typeCheckPrelude
  );
  assert.doesNotMatch(
    nativePython.code,
    /\bTYPE_CHECKING\b|_CAD_PROTOCOL|class _CadProducts\b|from collections\.abc import Callable/
  );
  await admission.check(admission.prepare(nativePython.admissionCode));

  const payloadPath = path.join(directory, "prepared-cad-file.py");
  fs.writeFileSync(payloadPath, submittedFile.code);
  const readback = spawnSync(
    process.env["FMCAD_PYTHON"] ?? "python3",
    [
      "-I",
      "-S",
      "-B",
      path.resolve(project, "tests/fixtures/cad-file-offline-readback.py"),
      payloadPath,
    ],
    { cwd: project, encoding: "utf8", timeout: 10000 }
  );
  assert.equal(readback.status, 0, readback.stderr);
  const offlineResult = JSON.parse(readback.stdout) as {
    status: string;
    computeCount: number;
    payloadOutput: Record<string, unknown>[];
  };
  assert.equal(offlineResult.status, "offline-readback-passed");
  assert.equal(offlineResult.computeCount, 1);
  assert.equal(offlineResult.payloadOutput.length, 1);
  const callerResult = offlineResult.payloadOutput[0]!;
  const history = callerResult["history"] as Record<string, unknown>;
  const poses = callerResult["poses"] as {
    operation: string;
    poses: { name: string }[];
  };
  assert.deepEqual(history, {
    timeline: [],
    markerPosition: 7,
    recomputed: true,
    healthy: true,
    status: "pass",
    recursive: true,
    scope: { root: { kind: "component", name: "root" } },
    allowSuppressed: [],
    coverage: { visitedLeaves: 0, unknownLeaves: 0, unvisitedChildren: 0 },
  });
  assert.equal(poses.operation, "pose.list");
  assert.deepEqual(
    poses.poses.map(({ name }) => name),
    ["Alpha", "Zulu"]
  );
  assert.deepEqual(callerResult, {
    events: ["top-level", "run"],
    history,
    poses,
    documentName: "Open design",
    rootName: "root",
  });
});
