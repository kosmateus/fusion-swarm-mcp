import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { spawn } from "node:child_process";
import { once } from "node:events";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { createNativeExecutor } from "../src/runtime/native-executor";
import { createNativeMcpClient } from "../src/native/mcp-client";
import { prepareBrokerPhysicalGeneration } from "../src/native/physical-generation-broker";
import { createPhysicalGenerationAuthorization } from "../src/native/physical-generation";
import { createPythonAdmission } from "../src/python";
import { postHttp } from "../src/transport";

test("real checker → private journal → Native protocol → Python → bound result; lost reply does not block an independent target", async (t) => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "swarm-executor-"));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  const grantFile = path.join(directory, "grant.json");
  const child = spawn(
    "python3",
    [
      "-I",
      "-u",
      path.resolve(__dirname, "../../tests/native-fixtures/server.py"),
      grantFile,
    ],
    {
      stdio: ["ignore", "pipe", "pipe"],
    }
  );
  t.after(async () => {
    child.kill();
    await once(child, "exit");
  });
  let errors = "";
  child.stderr.on("data", (value: Buffer) => {
    errors += value.toString();
  });
  const port = await new Promise<number>((resolve, reject) => {
    let output = "";
    child.stdout.on("data", (value: Buffer) => {
      output += value.toString();
      if (output.includes("\n")) resolve(Number(output.trim()));
    });
    child.once("error", reject);
    child.once("exit", () =>
      reject(new Error(errors || "Fixture did not start"))
    );
  });
  assert.ok(child.pid);
  const info = {
    kind: "fmcad-physical-grant" as const,
    version: 1 as const,
    handoffId: "fixture",
    generation: { instance: "fixture-instance", epoch: "fixture-epoch" },
    endpointURL: "http://127.0.0.1:8765/mcp",
    physicalRuntime: {
      pid: child.pid,
      birth: "fixture",
      source: "fixture-source",
      build: "fixture-build",
      version: "fixture",
    },
  };
  const physical = prepareBrokerPhysicalGeneration({
    runtime: info,
    clientId: "fixture-owner",
    transport: "node",
    provision: async (descriptor) => {
      const bytes = Buffer.from(
        JSON.stringify({
          ...descriptor,
          token: "private-fixture-token-".repeat(4),
        })
      );
      fs.writeFileSync(grantFile, bytes, { flag: "wx", mode: 0o600 });
      return {
        grantFile,
        grantDigest: createHash("sha256").update(bytes).digest("hex"),
      };
    },
  });
  await physical.preparePhysicalGeneration({
    directory,
    owner: { pid: process.pid, birth: "fixture", nonce: "fixture" },
    buildHash: "a".repeat(64),
    configHash: "b".repeat(64),
    assertBrokerOwner: () => {},
  });
  // Only the private test transport changes the destination to its ephemeral server.
  const authorization = physical.authorization();
  const grant = createHash("sha256")
    .update(fs.readFileSync(grantFile))
    .digest("hex");
  const scoped = createPhysicalGenerationAuthorization(
    {
      grantFile,
      grantDigest: grant,
      expected: {
        ...info,
        brokerOwner: {
          pid: process.pid,
          birth: "fixture",
          nonce: "fixture",
          clientId: "fixture-owner",
          queueDirectory: directory,
        },
      },
      assertBrokerOwner: () => {},
      transport: "node",
    },
    {
      request: async (request) => {
        const response = await fetch(
          `http://127.0.0.1:${port}/physical/v1/turn-status`,
          {
            method: "POST",
            headers: request.headers,
            body: Buffer.from(request.body),
          }
        );
        return {
          status: response.status,
          body: new Uint8Array(await response.arrayBuffer()),
        };
      },
    }
  );
  assert.ok(authorization);
  const runtime = {
    info: () => structuredClone(info),
    transport: "node" as const,
    physical: {
      ...physical,
      bindPhysicalTurn: scoped.bindPhysicalTurn,
      withPhysicalTurn: scoped.withPhysicalTurn,
      authorizePhysicalRequest: scoped.headers,
      physicalTurnQuiescence: scoped.physicalTurnQuiescence,
    },
  };
  let loseReply = true;
  let failInitialization = false;
  let calls = 0;
  const client = createNativeMcpClient(
    {
      endpoint: info.endpointURL,
      transport: "node",
      authorize: scoped.headers,
      assertOwner: () => {},
    },
    {
      post: async (settings, payload, options) => {
        if (failInitialization && payload["method"] === "initialize")
          throw new Error(
            "Fixture initialization failed before any SDK submission"
          );
        const response = await postHttp(
          { ...settings, url: `http://127.0.0.1:${port}/mcp` },
          payload,
          options
        );
        if (payload["method"] === "tools/call") {
          calls++;
          if (loseReply)
            throw new Error("Fixture drops an already executed response");
        }
        return response;
      },
    }
  );
  const admission = createPythonAdmission({
    typingRoot: path.resolve(__dirname, "../../runtime/python/typing"),
  });
  const executor = createNativeExecutor({
    directory,
    runtime,
    admission,
    client,
    assertOwner: () => {},
  });
  const code =
    'import adsk.core\nprint(adsk.core.Application.get().activeDocument.name)\n_mcp_result = "caller-value"\n';
  const input = (id: string, target: string) => {
    const request = {
      requestId: id,
      code,
      document: { name: target, creationId: target },
    };
    const hashes = {
      sourceHash: createHash("sha256").update(code).digest("hex"),
      inputHash: createHash("sha256")
        .update(JSON.stringify(request))
        .digest("hex"),
    };
    return { jobId: id, request, hashes };
  };
  const a = input("a", "target-a");
  const attemptA = { attempt: 1, attemptId: randomUUID() };
  const bytesA = await executor.prepare(a);
  const outcomeA = await executor.execute({
    jobId: a.jobId,
    requestId: a.request.requestId,
    document: a.request.document,
    sourceBytes: bytesA,
    hashes: a.hashes,
    ...attemptA,
  });
  assert.equal(outcomeA.kind, "unknown");
  assert.equal(outcomeA.turn.kind, "released", errors);
  loseReply = false;
  const b = input("b", "target-b");
  const attemptB = { attempt: 1, attemptId: randomUUID() };
  const bytesB = await executor.prepare(b);
  const outcomeB = await executor.execute({
    jobId: b.jobId,
    requestId: b.request.requestId,
    document: b.request.document,
    sourceBytes: bytesB,
    hashes: b.hashes,
    ...attemptB,
  });
  assert.equal(outcomeB.kind, "completed", errors);
  if (outcomeB.kind === "completed")
    assert.deepEqual(outcomeB.result, {
      stdout: "target-b\n",
      stderr: "",
      returnValue: "caller-value",
    });
  assert.equal(calls, 2);
  failInitialization = true;
  const c = input("initialization-failure", "target-b");
  const bytesC = await executor.prepare(c);
  const outcomeC = await executor.execute({
    jobId: c.jobId,
    requestId: c.request.requestId,
    document: c.request.document,
    sourceBytes: bytesC,
    hashes: c.hashes,
    ...{ attempt: 1, attemptId: randomUUID() },
  });
  assert.equal(outcomeC.kind, "failed");
  assert.equal(
    outcomeC.turn.kind,
    "released",
    "Failure before SDK submission does not occupy a turn"
  );
  assert.equal(calls, 2);
  const restarted = createNativeExecutor({
    directory,
    runtime: {
      ...runtime,
      physical: {
        ...runtime.physical,
        physicalTurnQuiescence: async () => {
          assert.fail("A verified durable release must survive grant rotation");
        },
      },
    },
    admission,
    client,
    assertOwner: () => {},
  });
  assert.equal((await restarted.recover()).kind, "released");
  assert.equal(
    (
      await restarted.reconcile({
        jobId: "a",
        requestId: "a",
        document: a.request.document,
        hashes: a.hashes,
        ...attemptA,
      })
    ).kind,
    "unresolved"
  );
  assert.equal(
    calls,
    2,
    "Neither restart nor reconciliation retransmits UNKNOWN"
  );
  const active = JSON.parse(
    fs.readFileSync(
      path.join(directory, "native-execution/active.json"),
      "utf8"
    )
  ) as { jobId: string };
  const activeRecord = path.join(
    directory,
    "native-execution",
    createHash("sha256").update(active.jobId).digest("hex") + ".json"
  );
  const record = JSON.parse(fs.readFileSync(activeRecord, "utf8"));
  delete record.released; // Legacy evidence has no durable release assertion.
  fs.writeFileSync(activeRecord, JSON.stringify(record));
  const withoutProof = createNativeExecutor({
    directory,
    runtime: {
      ...runtime,
      physical: {
        ...runtime.physical,
        physicalTurnQuiescence: async (binding) => ({
          state: "unknown",
          binding,
        }),
      },
    },
    admission,
    client,
    assertOwner: () => {},
  });
  assert.equal(
    (await withoutProof.recover()).kind,
    "unknown",
    "A stored terminal result alone is not proof of Native SDK release"
  );
  assert.equal(calls, 2);
});
