import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { spawn } from "node:child_process";
import { once } from "node:events";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { createCadRuntime } from "../src/cad";
import { prepareApplicationDocumentsDiscovery } from "../src/cad/application-documents-discovery";
import { createNativeExecutor } from "../src/runtime/native-executor";
import { createNativeMcpClient } from "../src/native/mcp-client";
import { prepareBrokerPhysicalGeneration } from "../src/native/physical-generation-broker";
import { createPhysicalGenerationAuthorization } from "../src/native/physical-generation";
import { createPythonAdmission } from "../src/python";
import { postHttp } from "../src/transport";
import { hostOperationRequestId } from "../src/contracts";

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
  const nativePayloads: string[] = [];
  const client = createNativeMcpClient(
    {
      endpoint: info.endpointURL,
      transport: "node",
      authorize: scoped.headers,
      assertOwner: () => {},
      capture: (payload) => {
        const params = payload["params"];
        assert.ok(params && typeof params === "object");
        const args = (params as Record<string, unknown>)["arguments"];
        assert.ok(args && typeof args === "object");
        const code = (args as Record<string, unknown>)["code"];
        assert.equal(typeof code, "string");
        nativePayloads.push(code as string);
      },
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
    brokerNonce: "fixture",
    prepareApplicationDocumentsDiscovery,
  });
  const code =
    'import adsk.core\nprint(adsk.core.Application.get().activeDocument.name)\nglobals()["_mcp_" + "result"] = "caller-value"\n';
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
  assert.deepEqual(
    JSON.parse(
      fs.readFileSync(
        path.join(directory, "native-execution/active.json"),
        "utf8"
      )
    ),
    { jobId: null },
    "A released SDK turn must not remain active even when its result is UNKNOWN"
  );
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

  failInitialization = false;
  const modeMethod = {
    operation: "result-mode-probe",
    roots: [],
    conditions: {},
    definitions: [],
    sources: [],
    resultMode: "none" as const,
    activateDocument: false,
    documentBinding: "__swarm_document__" as const,
    buildWrapper: () => 'print("CAD_RESULT_MODE_NONE")\n',
  };
  const cadRuntime = createCadRuntime({
    sourceRoot: path.resolve(__dirname, "../.."),
    methods: [modeMethod],
  });
  const cadPrepared = cadRuntime.prepare({
    operation: "result-mode-probe",
    requestId: "cad-result-mode-none",
    data: {},
    document: { name: "target-b", creationId: "target-b" },
  });
  assert.equal(Reflect.get(cadPrepared.request, "resultMode"), "none");
  assert.equal(cadPrepared.request.activateDocument, false);
  assert.equal(cadPrepared.request.documentBinding, "__swarm_document__");
  const noneInput = {
    jobId: "cad-result-mode-none",
    request: cadPrepared.request,
    hashes: {
      sourceHash: createHash("sha256")
        .update(cadPrepared.request.code)
        .digest("hex"),
      inputHash: createHash("sha256")
        .update(JSON.stringify(cadPrepared.request))
        .digest("hex"),
    },
  };
  const noneBytes = await executor.prepare(noneInput);
  const changedModeRequest = {
    ...cadPrepared.request,
    resultMode: "capture" as const,
  };
  const changedModeHash = createHash("sha256")
    .update(JSON.stringify(changedModeRequest))
    .digest("hex");
  await assert.rejects(
    executor.execute({
      jobId: noneInput.jobId,
      requestId: noneInput.request.requestId,
      document: noneInput.request.document,
      sourceBytes: noneBytes,
      hashes: {
        ...noneInput.hashes,
        inputHash: changedModeHash,
      },
      attempt: 1,
      attemptId: randomUUID(),
    }),
    /no exact checked source/
  );
  assert.equal(
    calls,
    2,
    "A changed result mode is fenced before Native dispatch"
  );
  const changedActivationHash = createHash("sha256")
    .update(JSON.stringify({ ...cadPrepared.request, activateDocument: true }))
    .digest("hex");
  await assert.rejects(
    executor.execute({
      jobId: noneInput.jobId,
      requestId: noneInput.request.requestId,
      document: noneInput.request.document,
      sourceBytes: noneBytes,
      hashes: { ...noneInput.hashes, inputHash: changedActivationHash },
      attempt: 1,
      attemptId: randomUUID(),
    }),
    /no exact checked source/
  );
  assert.equal(calls, 2, "A changed activation policy never reaches Native");
  const changedBindingHash = createHash("sha256")
    .update(
      JSON.stringify({ ...cadPrepared.request, documentBinding: undefined })
    )
    .digest("hex");
  await assert.rejects(
    executor.execute({
      jobId: noneInput.jobId,
      requestId: noneInput.request.requestId,
      document: noneInput.request.document,
      sourceBytes: noneBytes,
      hashes: { ...noneInput.hashes, inputHash: changedBindingHash },
      attempt: 1,
      attemptId: randomUUID(),
    }),
    /no exact checked source/
  );
  assert.equal(calls, 2, "A changed handle binding never reaches Native");

  const noneOutcome = await executor.execute({
    jobId: noneInput.jobId,
    requestId: noneInput.request.requestId,
    document: noneInput.request.document,
    sourceBytes: noneBytes,
    hashes: noneInput.hashes,
    attempt: 1,
    attemptId: randomUUID(),
  });
  assert.equal(noneOutcome.kind, "completed");
  if (noneOutcome.kind === "completed")
    assert.deepEqual(noneOutcome.result, {
      stdout: "CAD_RESULT_MODE_NONE\n",
      stderr: "",
      returnValue: null,
    });
  assert.equal(calls, 3);
  const noneWire = nativePayloads[2]!;
  assert.match(noneWire, /"__swarm_document__": _swarm_document/);
  assert.doesNotMatch(noneWire, /activeDocument|\.activate\(|_swarm_scope/);
  assert.doesNotMatch(noneWire, /_swarm_scope\["_mcp_result"\]/);
  assert.doesNotMatch(noneWire, /_swarm_scope\.get\("_mcp_result"\)/);
  assert.doesNotMatch(noneWire, /str\(_swarm_scope/);
  assert.match(noneWire, /"returnValue": None/);
  assert.match(noneWire, /_swarm_result = _swarm_json\.dumps/);
  assert.match(
    noneWire,
    /_swarm_assert_target\(\)\n_mcp_result = _swarm_result\n$/
  );
  const noneRecord = JSON.parse(
    fs.readFileSync(
      path.join(
        directory,
        "native-execution",
        `${createHash("sha256").update(noneInput.jobId).digest("hex")}.json`
      ),
      "utf8"
    )
  ) as { wireHash: string; hashes: { inputHash: string } };
  assert.equal(
    createHash("sha256").update(noneWire).digest("hex"),
    noneRecord.wireHash
  );
  assert.equal(noneRecord.hashes.inputHash, noneInput.hashes.inputHash);

  const restarted = createNativeExecutor({
    directory,
    runtime: {
      ...runtime,
      physical: {
        ...runtime.physical,
        physicalTurnQuiescence: async () => {
          assert.fail(
            "A restart must not recover an already released active turn"
          );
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
      await executor.reconcile({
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
    3,
    "Neither restart nor reconciliation retransmits UNKNOWN"
  );
  const activeFile = path.join(directory, "native-execution/active.json");
  const idle = fs.readFileSync(activeFile);
  fs.unlinkSync(activeFile);
  assert.equal((await restarted.recover()).kind, "unknown");
  assert.equal(restarted.needsPhysicalRefresh(), true);
  const missingMarker = input("missing-marker", "target-b");
  const missingBytes = await restarted.prepare(missingMarker);
  await assert.rejects(
    restarted.execute({
      jobId: missingMarker.jobId,
      requestId: missingMarker.request.requestId,
      document: missingMarker.request.document,
      sourceBytes: missingBytes,
      hashes: missingMarker.hashes,
      attempt: 1,
      attemptId: randomUUID(),
    }),
    /not proven the preceding SDK turn released/
  );
  assert.equal(calls, 3, "Losing the marker never authorizes another SDK turn");
  fs.writeFileSync(activeFile, idle);

  let failPublication = true;
  const flaky = createNativeExecutor({
    directory,
    runtime: {
      ...runtime,
      physical: {
        ...runtime.physical,
        physicalTurnQuiescence: async (binding) => {
          const proof = await runtime.physical.physicalTurnQuiescence(binding);
          if (failPublication && proof.state === "released")
            fs.chmodSync(path.dirname(activeFile), 0o500);
          return proof;
        },
      },
    },
    admission,
    client,
    assertOwner: () => {},
  });
  failInitialization = false;
  const retry = input("publication-failure", "target-b");
  const retryBytes = await flaky.prepare(retry);
  try {
    await assert.rejects(
      flaky.execute({
        jobId: retry.jobId,
        requestId: retry.request.requestId,
        document: retry.request.document,
        sourceBytes: retryBytes,
        hashes: retry.hashes,
        attempt: 1,
        attemptId: randomUUID(),
      }),
      { code: "EACCES" }
    );
    assert.equal(
      flaky.needsPhysicalRefresh(),
      true,
      "Failed durable release publication must remain observable by the host monitor"
    );
  } finally {
    fs.chmodSync(path.dirname(activeFile), 0o700);
    failPublication = false;
  }
  assert.equal((await flaky.recover()).kind, "released");
  assert.equal(flaky.needsPhysicalRefresh(), false);
  assert.deepEqual(JSON.parse(fs.readFileSync(activeFile, "utf8")), {
    jobId: null,
  });
  assert.equal(
    calls,
    4,
    "Retrying release publication does not retransmit Python"
  );
  let held = true;
  const holding = createNativeExecutor({
    directory,
    admission,
    client,
    assertOwner: () => {},
    runtime: {
      ...runtime,
      physical: {
        ...runtime.physical,
        physicalTurnQuiescence: async (binding) =>
          held
            ? { state: "active", binding }
            : runtime.physical.physicalTurnQuiescence(binding),
      },
    },
  });
  const heldJob = input("held-pointer-loss", "target-b");
  const heldBytes = await holding.prepare(heldJob);
  assert.equal(
    (
      await holding.execute({
        jobId: heldJob.jobId,
        requestId: heldJob.request.requestId,
        document: heldJob.request.document,
        sourceBytes: heldBytes,
        hashes: heldJob.hashes,
        attempt: 1,
        attemptId: randomUUID(),
      })
    ).kind,
    "unknown"
  );
  fs.unlinkSync(activeFile);
  assert.equal((await holding.recover()).kind, "held");
  assert.equal(holding.needsPhysicalRefresh(), true);
  assert.equal(calls, 5, "A missing pointer cannot release a held turn");
  held = false;
  assert.equal((await holding.recover()).kind, "released");
  assert.equal(holding.needsPhysicalRefresh(), false);
  assert.deepEqual(JSON.parse(fs.readFileSync(activeFile, "utf8")), {
    jobId: null,
  });
  assert.equal(calls, 5, "A fresh Native release proof does not retransmit A");

  const fsync = fs.fsyncSync;
  let eioRaised = false;
  let successfulDirectorySyncs = 0;
  fs.fsyncSync = (fd) => {
    if (
      fs.fstatSync(fd).isDirectory() &&
      calls === 6 &&
      JSON.parse(fs.readFileSync(activeFile, "utf8")).jobId === null
    ) {
      if (!eioRaised) {
        eioRaised = true;
        throw Object.assign(
          new Error("Injected directory fsync failure after rename"),
          { code: "EIO" }
        );
      }
      successfulDirectorySyncs++;
    }
    fsync(fd);
  };
  try {
    const job = input("directory-fsync-failure", "target-b");
    const bytes = await holding.prepare(job);
    await assert.rejects(
      holding.execute({
        jobId: job.jobId,
        requestId: job.request.requestId,
        document: job.request.document,
        sourceBytes: bytes,
        hashes: job.hashes,
        attempt: 1,
        attemptId: randomUUID(),
      }),
      { code: "EIO" }
    );
    assert.equal(holding.needsPhysicalRefresh(), true);
    assert.equal((await holding.recover()).kind, "released");
    assert.equal(
      successfulDirectorySyncs,
      1,
      "Visible idle still requires a successful directory fsync"
    );
    assert.equal(holding.needsPhysicalRefresh(), false);
    assert.equal(
      calls,
      6,
      "Durability retry does not retransmit the operation"
    );
  } finally {
    fs.fsyncSync = fsync;
  }

  assert.equal(executor.targetExclusionGuard, "creation-id-v1");
  for (const excludedCid of ["target-b", "target-a"]) {
    const fileRequest = {
      requestId: `file-exclusion-${excludedCid}`,
      code: 'print("FILE_CALLER_RAN")',
      document: { name: "target-b", fileId: "file-target-b" },
      activateDocument: false,
    };
    const fileInput = {
      jobId: fileRequest.requestId,
      request: fileRequest,
      hashes: {
        sourceHash: createHash("sha256").update(fileRequest.code).digest("hex"),
        inputHash: createHash("sha256")
          .update(JSON.stringify(fileRequest))
          .digest("hex"),
      },
    };
    const sourceBytes = await executor.prepare(fileInput);
    const outcome = await executor.execute({
      jobId: fileInput.jobId,
      requestId: fileRequest.requestId,
      document: fileRequest.document,
      hashes: fileInput.hashes,
      sourceBytes,
      attempt: 1,
      attemptId: randomUUID(),
      quarantinedCreationIds: [excludedCid],
    });
    const emitted = nativePayloads.at(-1)!;
    assert.match(emitted, /DOCUMENT_QUARANTINED/);
    const record = JSON.parse(
      fs.readFileSync(
        path.join(
          directory,
          "native-execution",
          `${createHash("sha256").update(fileInput.jobId).digest("hex")}.json`
        ),
        "utf8"
      )
    );
    assert.deepEqual(record.quarantinedCreationIds, [excludedCid]);
    assert.deepEqual(record.hashes, fileInput.hashes);
    assert.equal(
      record.wireHash,
      createHash("sha256").update(emitted).digest("hex")
    );
    if (excludedCid === "target-b") {
      assert.equal(outcome.kind, "failed");
      assert.doesNotMatch(JSON.stringify(outcome), /FILE_CALLER_RAN/);
    } else {
      assert.equal(outcome.kind, "completed", JSON.stringify(outcome));
      if (outcome.kind === "completed")
        assert.deepEqual(outcome.result, {
          stdout: "FILE_CALLER_RAN\n",
          stderr: "",
          returnValue: null,
        });
    }
  }

  const contextPrelude = [
    "from typing import TYPE_CHECKING, Protocol",
    "if TYPE_CHECKING:",
    "    import adsk.core",
    "    class HostSelectedType(Protocol):",
    "        @property",
    "        def name(self) -> str: ...",
    "",
  ].join("\n");
  const contextual = createNativeExecutor({
    directory,
    runtime,
    admission,
    client,
    assertOwner: () => {},
    resolveAdmissionContext: async () => ({
      buildId: "a".repeat(64),
      contextHash: createHash("sha256").update(contextPrelude).digest("hex"),
      operationInputHash: "c".repeat(64),
      typeCheckPrelude: contextPrelude,
    }),
  });
  const contextRequest = {
    requestId: "host-typing-context",
    document: { name: "target-b", fileId: "file-target-b" },
    activateDocument: false,
    documentBinding: "__swarm_document__" as const,
    resultMode: "none" as const,
    code: [
      '__swarm_document__: "adsk.core.Document"',
      'def selected_name(value: "HostSelectedType") -> str:',
      "    return value.name",
      "def run() -> None:",
      "    print(selected_name(__swarm_document__))",
      "run()",
      "",
    ].join("\n"),
  };
  const contextInput = {
    jobId: contextRequest.requestId,
    request: contextRequest,
    hashes: {
      inputHash: createHash("sha256")
        .update(JSON.stringify(contextRequest))
        .digest("hex"),
      sourceHash: createHash("sha256")
        .update(contextRequest.code)
        .digest("hex"),
    },
  };
  const contextBytes = await contextual.prepare(contextInput);
  const contextualOutcome = await contextual.execute({
    jobId: contextInput.jobId,
    requestId: contextRequest.requestId,
    document: contextRequest.document,
    sourceBytes: contextBytes,
    hashes: contextInput.hashes,
    attempt: 1,
    attemptId: randomUUID(),
    quarantinedCreationIds: ["target-a"],
  });
  assert.equal(
    contextualOutcome.kind,
    "completed",
    JSON.stringify(contextualOutcome)
  );
  if (contextualOutcome.kind === "completed")
    assert.deepEqual(contextualOutcome.result, {
      stdout: "target-b\n",
      stderr: "",
      returnValue: null,
    });
  const contextWire = nativePayloads.at(-1)!;
  assert.doesNotMatch(
    contextWire,
    /class HostSelectedType|import TYPE_CHECKING/
  );
  const contextRecord = JSON.parse(
    fs.readFileSync(
      path.join(
        directory,
        "native-execution",
        `${createHash("sha256").update(contextInput.jobId).digest("hex")}.json`
      ),
      "utf8"
    )
  );
  assert.equal(
    contextRecord.admissionContext.contextHash,
    createHash("sha256").update(contextPrelude).digest("hex")
  );
  assert.equal(
    contextRecord.admissionContext.operationInputHash,
    "c".repeat(64)
  );
  assert.equal(
    contextRecord.wireHash,
    createHash("sha256").update(contextWire).digest("hex")
  );
  assert.notEqual(contextRecord.admissionHash, contextRecord.wireHash);

  const discoveryRequestId = "application-documents-read";
  const discoveryOutcome = await executor.discoverOpenDocuments({
    jobId: `system:application-documents:${createHash("sha256")
      .update(JSON.stringify(["discovery-client", discoveryRequestId]))
      .digest("hex")}`,
    clientId: "discovery-client",
    requestId: discoveryRequestId,
    brokerInstanceId: randomUUID(),
    attemptId: randomUUID(),
  });
  assert.equal(discoveryOutcome.kind, "completed", errors);
  if (discoveryOutcome.kind === "completed")
    assert.deepEqual(discoveryOutcome.result, {
      requestId: discoveryRequestId,
      documents: [
        {
          name: "target-a",
          creationId: "target-a",
          fileId: "file-target-a",
          version: 1,
        },
        {
          name: "target-b",
          creationId: "target-b",
          fileId: "file-target-b",
          version: 1,
        },
      ],
    });
  const discoveryWire = nativePayloads.at(-1)!;
  assert.equal(
    discoveryWire,
    prepareApplicationDocumentsDiscovery({
      requestId: discoveryRequestId,
    }).code
  );
  assert.match(discoveryWire, /Application\.get\(\)/);
  assert.match(discoveryWire, /application-documents\.v1/);
  assert.doesNotMatch(
    discoveryWire,
    /\bexec\s*\(|\bcompile\s*\(|\.activate\s*\(|documents\.add|\.save\s*\(|\.close\s*\(/
  );

  const applicationClientId = "application-client";
  const applicationRequest = {
    requestId: hostOperationRequestId(
      applicationClientId,
      "application-operation"
    ),
    operation: "fixture.application",
    data: { value: "fixture" },
  };
  const applicationCode =
    'globals()["_mcp_result"] = "application-value"\nprint("APPLICATION_CALLER_RAN")\n';
  const applicationBuildId = "d".repeat(64);
  const applicationInputHash = createHash("sha256")
    .update(JSON.stringify(applicationRequest))
    .digest("hex");
  const applicationSourceHash = createHash("sha256")
    .update(applicationCode)
    .digest("hex");
  const applicationContextHash = createHash("sha256").digest("hex");
  const applicationJobId = `system:application-operation:${createHash("sha256")
    .update(JSON.stringify([applicationClientId, applicationRequest.requestId]))
    .digest("hex")}`;
  const applicationInvocation = {
    jobId: applicationJobId,
    clientId: applicationClientId,
    buildId: applicationBuildId,
    request: applicationRequest,
    code: applicationCode,
    sourceHash: applicationSourceHash,
    inputHash: applicationInputHash,
    contextHash: applicationContextHash,
  };
  const applicationBytes = await executor.applicationOperation.prepare(
    applicationInvocation
  );
  const applicationDispatch = {
    ...applicationInvocation,
    attemptId: randomUUID(),
    brokerInstanceId: randomUUID(),
    sourceBytes: applicationBytes,
  };
  const callsBeforeInvalidApplicationSource = calls;
  await assert.rejects(
    executor.applicationOperation.execute({
      ...applicationDispatch,
      sourceBytes: Buffer.from("changed source"),
    }),
    (error: unknown) =>
      error !== null &&
      typeof error === "object" &&
      "notStarted" in error &&
      error.notStarted === true
  );
  assert.equal(
    calls,
    callsBeforeInvalidApplicationSource,
    "Mismatched application caller bytes are fenced before Native dispatch"
  );
  const applicationOutcome =
    await executor.applicationOperation.execute(applicationDispatch);
  assert.equal(
    applicationOutcome.kind,
    "completed",
    JSON.stringify(applicationOutcome)
  );
  if (applicationOutcome.kind === "completed")
    assert.deepEqual(applicationOutcome.result, {
      stdout: "APPLICATION_CALLER_RAN\n",
      stderr: "",
      returnValue: "application-value",
    });
  assert.equal(applicationOutcome.turn.kind, "released");
  const applicationWire = nativePayloads.at(-1)!;
  assert.match(applicationWire, /Application\.get\(\)/);
  assert.doesNotMatch(
    applicationWire,
    /DocumentPin|creationId|activeDocument|\.documents/
  );
  const applicationRecord = JSON.parse(
    fs.readFileSync(
      path.join(
        directory,
        "native-execution",
        `${createHash("sha256").update(applicationJobId).digest("hex")}.json`
      ),
      "utf8"
    )
  );
  assert.equal(applicationRecord.kind, "application-operation");
  assert.equal(applicationRecord.buildId, applicationBuildId);
  assert.equal(applicationRecord.clientId, applicationClientId);
  assert.equal(applicationRecord.requestId, applicationRequest.requestId);
  assert.equal(applicationRecord.inputHash, applicationInputHash);
  assert.equal(applicationRecord.contextHash, applicationContextHash);
  assert.equal(
    applicationRecord.wireHash,
    createHash("sha256").update(applicationWire).digest("hex")
  );
  const applicationTarget = JSON.parse(applicationRecord.binding.target);
  assert.equal(applicationTarget.scope, "application");
  assert.equal(applicationTarget.command, "cad-operation-v1");
  assert.equal(applicationTarget.clientId, applicationClientId);
  assert.equal(applicationTarget.buildId, applicationBuildId);
  assert.equal(applicationTarget.requestId, applicationRequest.requestId);
  assert.equal(applicationTarget.inputHash, applicationInputHash);
  assert.equal(applicationTarget.sourceHash, applicationSourceHash);
  const callCountBeforeReconcile = calls;
  const reconciledApplication =
    await executor.applicationOperation.reconcile(applicationDispatch);
  assert.equal(reconciledApplication.kind, "completed");
  assert.deepEqual(reconciledApplication, applicationOutcome);
  assert.equal(
    calls,
    callCountBeforeReconcile,
    "Application reconciliation reads its receipt without replaying Native execution"
  );
  const reusedAttempt = await executor.applicationOperation.reconcile({
    ...applicationDispatch,
    attemptId: randomUUID(),
  });
  assert.equal(reusedAttempt.kind, "failed");
  if (reusedAttempt.kind === "failed")
    assert.equal(
      reusedAttempt.error.code,
      "APPLICATION_OPERATION_REQUEST_REUSED"
    );
  assert.equal(
    calls,
    callCountBeforeReconcile,
    "A mismatched reconciliation identity never retransmits Python"
  );

  const unknownApplicationRequest = {
    requestId: hostOperationRequestId(
      applicationClientId,
      "application-operation-lost-reply"
    ),
    operation: "fixture.application",
    data: { value: "unknown fixture" },
  };
  const unknownApplicationCode =
    'print("APPLICATION_UNKNOWN_RAN")\nglobals()["_mcp_result"] = "unknown-value"\n';
  const unknownApplicationInputHash = createHash("sha256")
    .update(JSON.stringify(unknownApplicationRequest))
    .digest("hex");
  const unknownApplicationSourceHash = createHash("sha256")
    .update(unknownApplicationCode)
    .digest("hex");
  const unknownApplicationJobId = `system:application-operation:${createHash(
    "sha256"
  )
    .update(
      JSON.stringify([applicationClientId, unknownApplicationRequest.requestId])
    )
    .digest("hex")}`;
  const unknownApplicationInvocation = {
    jobId: unknownApplicationJobId,
    clientId: applicationClientId,
    buildId: applicationBuildId,
    request: unknownApplicationRequest,
    code: unknownApplicationCode,
    sourceHash: unknownApplicationSourceHash,
    inputHash: unknownApplicationInputHash,
    contextHash: applicationContextHash,
  };
  const unknownApplicationBytes = await executor.applicationOperation.prepare(
    unknownApplicationInvocation
  );
  const unknownApplicationDispatch = {
    ...unknownApplicationInvocation,
    attemptId: randomUUID(),
    brokerInstanceId: randomUUID(),
    sourceBytes: unknownApplicationBytes,
  };
  const callCountBeforeLostReply = calls;
  loseReply = true;
  const unknownApplicationOutcome = await executor.applicationOperation.execute(
    unknownApplicationDispatch
  );
  loseReply = false;
  assert.equal(unknownApplicationOutcome.kind, "unknown");
  assert.equal(unknownApplicationOutcome.turn.kind, "released");
  assert.equal(calls, callCountBeforeLostReply + 1);
  const reconciledUnknownApplication =
    await executor.applicationOperation.reconcile(unknownApplicationDispatch);
  assert.equal(reconciledUnknownApplication.kind, "unknown");
  assert.equal(
    calls,
    callCountBeforeLostReply + 1,
    "An application operation with a lost Native reply is never replayed"
  );

  const restartedApplicationExecutor = createNativeExecutor({
    directory,
    runtime,
    admission,
    client,
    assertOwner: () => {},
    brokerNonce: "fixture",
    prepareApplicationDocumentsDiscovery,
  });
  const restartedApplicationBytes =
    await restartedApplicationExecutor.applicationOperation.prepare(
      unknownApplicationInvocation
    );
  const restartedApplicationOutcome =
    await restartedApplicationExecutor.applicationOperation.execute({
      ...unknownApplicationInvocation,
      attemptId: randomUUID(),
      brokerInstanceId: randomUUID(),
      sourceBytes: restartedApplicationBytes,
    });
  assert.equal(
    restartedApplicationOutcome.kind,
    "unknown",
    "A matching incomplete Native intent remains UNKNOWN after restart"
  );
  assert.equal(restartedApplicationOutcome.turn.kind, "released");
  assert.equal(
    calls,
    callCountBeforeLostReply + 1,
    "Restart reconciliation never retransmits an operation with an incomplete intent"
  );
  const restartedReconciliation =
    await restartedApplicationExecutor.applicationOperation.reconcile(
      unknownApplicationDispatch
    );
  assert.equal(restartedReconciliation.kind, "unknown");
  assert.equal(
    calls,
    callCountBeforeLostReply + 1,
    "Reconciliation retains the original dispatch identity without replay"
  );
});
