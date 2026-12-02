import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import type { BrokerSnapshot, JobView, JsonValue } from "../src/contracts";
import { createCadObservedAdmission } from "../src/cad/observed-admission";
import { createCadObservedBuildFence } from "../src/cad/observed-build";
import { createCadMeasureVolumeObservedPlanner } from "../src/cad/measure-volume";
import { listenBrokerIpc, resolveBrokerIpcEndpoint } from "../src/ipc";

const hash = (value: string): string =>
  createHash("sha256").update(value).digest("hex");

const journal = () => {
  const values = new Map<string, JsonValue>();
  return {
    read: async (key: string) => values.get(key),
    create: async (key: string, value: JsonValue) => {
      if (values.has(key)) return false;
      values.set(key, value);
      return true;
    },
  };
};

const fixture = () => {
  const buildId = hash("measure-volume-public-frontdoors");
  const submitted: Array<{
    readonly clientId: string;
    readonly requestId: string;
    readonly document: unknown;
    readonly code: string;
    readonly sourceHash: string;
  }> = [];
  const jobs = new Map<string, JobView>();
  const document = { name: "Owned", creationId: "owned-cid" };
  const broker = {
    submit: async (
      clientId: string,
      request: {
        readonly requestId: string;
        readonly document: unknown;
        readonly code: string;
      }
    ): Promise<JobView> => {
      const sourceHash = hash(request.code);
      submitted.push({ clientId, ...request, sourceHash });
      const stdout = request.code.includes("_cad_alias_snapshot")
        ? JSON.stringify({
            version: 1,
            document,
            aliases: {
              Part: JSON.stringify({
                query: { kind: "body", filters: { name: "Body1" } },
              }),
            },
          })
        : JSON.stringify({ value: 9361, units: "mm3" });
      const job: JobView = {
        id: `job-${jobs.size}`,
        requestId: request.requestId,
        state: "succeeded",
        sourceHash,
        result: { stdout, stderr: "", returnValue: null },
      };
      jobs.set(job.requestId, job);
      return job;
    },
    get: async (_clientId: string, requestId: string): Promise<JobView> => {
      const job = jobs.get(requestId);
      if (!job) throw new Error("NOT_FOUND");
      return job;
    },
  };
  const planner = createCadMeasureVolumeObservedPlanner({
    sourceRoot: process.cwd(),
    build: createCadObservedBuildFence(buildId),
  });
  const host = createCadObservedAdmission({
    buildId,
    journal: journal(),
    contexts: journal(),
    broker,
    planners: new Map([["measure.volume", planner]]),
    assertOwner: () => {},
  });
  return { document, host, submitted };
};

const snapshot: BrokerSnapshot = {
  instanceId: "measure-volume-frontdoors",
  generation: 1,
  paused: false,
  active: null,
  unresolved: 0,
};

const runPublicCli = (
  project: string,
  args: readonly string[],
  input = ""
): Promise<{
  readonly status: number | null;
  readonly stdout: string;
  readonly stderr: string;
}> =>
  new Promise((resolve, reject) => {
    const child = spawn(process.execPath, args, {
      cwd: project,
      stdio: ["pipe", "pipe", "pipe"],
    });
    const stdout: Buffer[] = [];
    const stderr: Buffer[] = [];
    const timer = setTimeout(() => child.kill("SIGTERM"), 15_000);
    child.stdout.on("data", (chunk: Buffer) => stdout.push(Buffer.from(chunk)));
    child.stderr.on("data", (chunk: Buffer) => stderr.push(Buffer.from(chunk)));
    child.once("error", (error) => {
      clearTimeout(timer);
      reject(error);
    });
    child.once("close", (status) => {
      clearTimeout(timer);
      resolve({
        status,
        stdout: Buffer.concat(stdout).toString("utf8"),
        stderr: Buffer.concat(stderr).toString("utf8"),
      });
    });
    child.stdin.end(input);
  });

test("public fs-cli cad-advance handles root and an alias that reveals a query", async (t) => {
  const project = path.resolve(__dirname, "../..");
  const temporary = fs.mkdtempSync(
    path.join(os.tmpdir(), "measure-volume-cli-")
  );
  const directory = path.join(temporary, "queue");
  fs.mkdirSync(directory, { mode: 0o700 });
  const requestPath = path.join(temporary, "request.json");
  const f = fixture();
  const server = await listenBrokerIpc(
    resolveBrokerIpcEndpoint(directory),
    async (message) => {
      if (message.method === "status") return snapshot;
      if (message.method === "cad-advance")
        return f.host.advance(message.clientId, message.input);
      throw new Error("Unexpected public CLI broker method");
    },
    { assertOwner: () => {} }
  );
  t.after(async () => {
    await server.close();
    fs.rmSync(temporary, { recursive: true, force: true });
  });

  const advance = async (input: {
    readonly requestId: string;
    readonly data: JsonValue;
  }): Promise<{ readonly state: string; readonly job?: JobView }> => {
    fs.writeFileSync(
      requestPath,
      JSON.stringify({
        ...input,
        operation: "measure.volume",
        document: f.document,
      })
    );
    const result = await runPublicCli(project, [
      path.join(project, "dist/cli/index.js"),
      "cad-advance",
      requestPath,
      "--directory",
      directory,
    ]);
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stderr, "");
    return JSON.parse(result.stdout) as {
      readonly state: string;
      readonly job?: JobView;
    };
  };

  assert.equal(
    (await advance({ requestId: "cli-volume-root", data: { ref: "root" } }))
      .state,
    "pending"
  );
  assert.equal(
    (await advance({ requestId: "cli-volume-root", data: { ref: "root" } }))
      .state,
    "finished"
  );
  for (let index = 0; index < 4; index += 1) {
    const step = await advance({
      requestId: "cli-volume-alias",
      data: { ref: "Part" },
    });
    assert.equal(
      step.state,
      ["pending", "observed", "pending", "finished"][index]
    );
  }

  const root = f.submitted.find(({ code }) =>
    code.includes("_measure_volume_root")
  );
  assert.ok(root);
  assert.deepEqual(root.document, f.document);
  assert.equal(root.sourceHash, hash(root.code));
  assert.doesNotMatch(
    root.code,
    /class CadContext|_measure_volume_resolve_query/
  );

  const aliasObservation = f.submitted.find(({ code }) =>
    code.includes("_cad_alias_snapshot")
  );
  assert.ok(aliasObservation);
  assert.equal(aliasObservation.sourceHash, hash(aliasObservation.code));
  assert.doesNotMatch(
    aliasObservation.code,
    /_reference_query_candidates_for_plan/
  );

  const aliasExecution = f.submitted.find(
    ({ code }) =>
      code.includes("_measure_volume_resolve_query") &&
      code.includes("_cad_alias_assert_current")
  );
  assert.ok(aliasExecution);
  assert.deepEqual(aliasExecution.document, f.document);
  assert.equal(aliasExecution.sourceHash, hash(aliasExecution.code));
  assert.match(aliasExecution.code, /_reference_query_candidates_for_plan_0/);
  assert.doesNotMatch(aliasExecution.code, /def _entity_query\(/);
});

test("public fs-cli MCP advances a direct query reference through observed admission", async (t) => {
  const project = path.resolve(__dirname, "../..");
  const temporary = fs.mkdtempSync(
    path.join(os.tmpdir(), "measure-volume-mcp-")
  );
  const directory = path.join(temporary, "queue");
  fs.mkdirSync(directory, { mode: 0o700 });
  const f = fixture();
  const server = await listenBrokerIpc(
    resolveBrokerIpcEndpoint(directory),
    async (message) => {
      if (message.method === "status") return snapshot;
      if (message.method === "cad-advance")
        return f.host.advance(message.clientId, message.input);
      throw new Error("Unexpected public MCP broker method");
    },
    { assertOwner: () => {} }
  );
  t.after(async () => {
    await server.close();
    fs.rmSync(temporary, { recursive: true, force: true });
  });

  const input = {
    requestId: "mcp-volume-query",
    operation: "measure.volume",
    data: {
      ref: { query: { kind: "body", filters: { name: "Body1" } } },
    },
    document: f.document,
  };
  const frames = [
    {
      jsonrpc: "2.0",
      id: 1,
      method: "initialize",
      params: {
        protocolVersion: "2025-06-18",
        capabilities: {},
        clientInfo: { name: "measure-volume-test", version: "1" },
      },
    },
    { jsonrpc: "2.0", method: "notifications/initialized" },
    {
      jsonrpc: "2.0",
      id: 2,
      method: "tools/call",
      params: { name: "advance_cad", arguments: input },
    },
    {
      jsonrpc: "2.0",
      id: 3,
      method: "tools/call",
      params: { name: "advance_cad", arguments: input },
    },
    "",
  ].map((frame) => (typeof frame === "string" ? frame : JSON.stringify(frame)));
  const result = await runPublicCli(
    project,
    [path.join(project, "dist/cli/index.js"), "mcp", "--directory", directory],
    frames.join("\n")
  );
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stderr, "");
  const replies = result.stdout
    .trim()
    .split("\n")
    .map((line) => JSON.parse(line) as Record<string, unknown>);
  assert.equal(replies.length, 3);
  assert.equal(replies[0]?.["id"], 1);
  const pending = replies[1]?.["result"] as {
    readonly structuredContent: { readonly state: string };
  };
  const finished = replies[2]?.["result"] as {
    readonly structuredContent: { readonly state: string };
  };
  assert.equal(pending.structuredContent.state, "pending");
  assert.equal(finished.structuredContent.state, "finished");

  assert.equal(f.submitted.length, 1);
  const query = f.submitted[0]!;
  assert.deepEqual(query.document, f.document);
  assert.equal(query.sourceHash, hash(query.code));
  assert.match(query.code, /_measure_volume_resolve_query/);
  assert.match(query.code, /_reference_query_candidates_for_plan_0/);
  assert.doesNotMatch(query.code, /def _entity_query\(/);
});
