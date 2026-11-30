import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import type { BrokerPort, JobView, JsonValue } from "../src/contracts";
import { createCadObservedAdmission } from "../src/cad/observed-admission";
import { cadObservedChildRequestId } from "../src/cad/observed-advance";
import type { CadObservationJournal } from "../src/cad/observed-advance";
import { createCadObservedBuildFence } from "../src/cad/observed-build";
import { createBrokerIpcClient, listenBrokerIpc } from "../src/ipc";
import { decodeBrokerIpcRequest } from "../src/ipc/protocol";
import { createMcpDispatcher } from "../src/mcp/dispatcher";

const hash = (value: string) =>
  createHash("sha256").update(value).digest("hex");
const journal = (): CadObservationJournal => {
  const records = new Map<string, JsonValue>();
  return {
    read: async (key) => records.get(key),
    create: async (key, value) => {
      if (records.has(key)) return false;
      records.set(key, value);
      return true;
    },
  };
};
const input = {
  requestId: "root",
  operation: "fixture.observed",
  document: { name: "Owned", creationId: "owned" },
  data: {},
};
const fixture = () => {
  const jobs = new Map<string, JobView>();
  const unexpected = async (): Promise<never> => {
    throw new Error("Unexpected broker operation");
  };
  const broker: BrokerPort = {
    submit: async (_client, request) => {
      const job: JobView = {
        id: `job-${jobs.size}`,
        requestId: request.requestId,
        state: "succeeded",
        sourceHash: hash(request.code),
        result: { stdout: "observed", stderr: "", returnValue: null },
      };
      jobs.set(job.requestId, job);
      return job;
    },
    get: async (_client, id) => {
      const job = jobs.get(id);
      if (!job) throw new Error("NOT_FOUND");
      return job;
    },
    cancel: unexpected,
    status: unexpected,
    control: unexpected,
  };
  const buildId = hash("host-build");
  const host = createCadObservedAdmission({
    buildId,
    journal: journal(),
    contexts: journal(),
    broker,
    assertOwner: () => {},
    planners: new Map([
      [
        input.operation,
        {
          ...createCadObservedBuildFence(buildId),
          next: (root, observations) => {
            const code = observations.length
              ? "print('final')\n"
              : "print('observe')\n";
            return {
              kind: observations.length ? "execute" : "observe",
              prepared: {
                request: {
                  requestId: cadObservedChildRequestId(
                    root,
                    observations.length
                  ),
                  document: root.input.document,
                  code,
                },
                sourceHash: hash(code),
                typeCheckPrelude: "class HostPrivateTyping: pass\n",
              },
            };
          },
        },
      ],
    ]),
  });
  return { broker, host, jobs };
};

test("typed IPC observed ingress uses the host planner and returns actual checked jobs", async (t) => {
  const f = fixture();
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "obs-port-"));
  const endpoint = path.join(directory, "broker.sock");
  const server = await listenBrokerIpc(
    endpoint,
    async (message) => {
      if (message.method !== "cad-advance")
        throw new Error("Unexpected public ingress");
      return f.host.advance(message.clientId, message.input);
    },
    { assertOwner: () => {} }
  );
  t.after(async () => {
    await server.close();
    fs.rmSync(directory, { recursive: true, force: true });
  });
  const client = createBrokerIpcClient(endpoint);
  const pending = await client.advanceOperation("client", input);
  assert.equal(pending.state, "pending");
  assert.ok("job" in pending && f.jobs.has(pending.job.requestId));
  assert.doesNotMatch(
    JSON.stringify(pending),
    /HostPrivateTyping|typeCheckPrelude/
  );
  assert.equal(
    (await client.advanceOperation("client", input)).state,
    "observed"
  );
  assert.equal(f.jobs.size, 1);
  assert.equal(
    (await client.advanceOperation("client", input)).state,
    "pending"
  );
  assert.equal(
    (await client.advanceOperation("client", input)).state,
    "finished"
  );
  assert.equal(f.jobs.size, 2);
});

test("observed MCP and raw IPC reject client context before the host planner runs", async () => {
  const f = fixture();
  const dispatcher = createMcpDispatcher(
    f.broker,
    "mcp-client",
    {
      execute: async () => {
        throw new Error("Unexpected coordinator");
      },
    },
    undefined,
    { observedOperations: { advanceOperation: f.host.advance } }
  );
  for (const extra of [
    { typeCheckPrelude: "untrusted" },
    { observations: [] },
    { prepared: {} },
    { buildId: hash("forged") },
  ]) {
    assert.throws(() =>
      decodeBrokerIpcRequest({
        version: 1,
        method: "cad-advance",
        clientId: "client",
        input: { ...input, ...extra },
      })
    );
    const reply = await dispatcher({
      jsonrpc: "2.0",
      id: 1,
      method: "tools/call",
      params: { name: "advance_cad", arguments: { ...input, ...extra } },
    });
    assert.ok(reply && "error" in reply && reply.error.code === -32602);
  }
  assert.equal(f.jobs.size, 0);
  const reply = await dispatcher({
    jsonrpc: "2.0",
    id: 2,
    method: "tools/call",
    params: { name: "advance_cad", arguments: input },
  });
  assert.ok(reply && "result" in reply);
  assert.equal(f.jobs.size, 1);
  assert.doesNotMatch(
    JSON.stringify(reply),
    /HostPrivateTyping|typeCheckPrelude/
  );
});

test("typed observed replies cannot masquerade as raw or malformed broker requests", async (t) => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "obs-reply-"));
  const endpoint = path.join(directory, "broker.sock");
  let response: unknown;
  const server = await listenBrokerIpc(endpoint, async () => response, {
    assertOwner: () => {},
  });
  t.after(async () => {
    await server.close();
    fs.rmSync(directory, { recursive: true, force: true });
  });
  const client = createBrokerIpcClient(endpoint);
  for (const requestId of ["raw-request", "cad-checked:unbound"]) {
    response = { state: "needs_reconciliation", requestId };
    await assert.rejects(client.advanceOperation("client", input), {
      code: "IPC_OUTCOME_UNKNOWN",
    });
    response = {
      state: "pending",
      job: {
        id: "job",
        state: "succeeded",
        requestId,
        sourceHash: hash("source"),
      },
    };
    await assert.rejects(client.advanceOperation("client", input), {
      code: "IPC_OUTCOME_UNKNOWN",
    });
  }
});
