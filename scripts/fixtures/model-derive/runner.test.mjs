import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import {
  buildDeriveCases,
  createRuntimeSnapshotGuard,
  renderFixtureTemplate,
  runAcceptedCad,
  verifyActualWireCapture,
} from "./runner.mjs";

const digest = (value) => createHash("sha256").update(value).digest("hex");
const clientId = `fs-cli:${typeof process.getuid === "function" ? process.getuid() : "local"}`;
const hostRequestId = (requestId) =>
  `cad-checked:${digest(JSON.stringify([clientId, requestId]))}`;

const source = {
  name: "source-from-provision",
  creationId: "source-created-by-setup",
  fileId: "source-file-from-setup",
  version: 12,
};

const targets = {
  geometryEnd: {
    name: "geometry-end-from-setup",
    creationId: "target-geometry-end-created",
    fileId: "target-geometry-end-file",
    version: 3,
  },
  favoriteParameters: {
    name: "favorites-from-setup",
    creationId: "target-favorites-created",
    fileId: "target-favorites-file",
    version: 4,
  },
  componentParameters: {
    name: "component-params-from-setup",
    creationId: "target-component-created",
    fileId: "target-component-file",
    version: 5,
  },
  geometryBeforeFeature: {
    name: "before-feature-from-setup",
    creationId: "target-before-created",
    fileId: "target-before-file",
    version: 6,
  },
};

test("the four public requests retain actual setup pins and distinct Derive inputs", () => {
  const cases = buildDeriveCases({
    runId: "run-id-from-grant",
    source,
    targets,
    bodyToken: "body-token-from-setup",
    anchorFeature: {
      kind: "feature",
      token: "anchor-token-from-setup",
      name: "Owned Anchor Feature",
    },
  });

  assert.equal(cases.length, 4);
  assert.deepEqual(
    cases.map(({ variant }) => variant),
    [
      "geometry-end",
      "favorite-parameters",
      "component-parameters",
      "geometry-before-feature",
    ]
  );
  assert.deepEqual(
    cases.map(({ request }) => request.document),
    [
      targets.geometryEnd,
      targets.favoriteParameters,
      targets.componentParameters,
      targets.geometryBeforeFeature,
    ]
  );
  assert.ok(cases.every(({ request }) => request.data.source.version === 12));
  assert.deepEqual(cases[0].request.data.sourceEntities, [
    {
      kind: "body",
      token: "body-token-from-setup",
      name: "Owned Fixture Body",
    },
  ]);
  assert.deepEqual(cases[1].request.data.sourceEntities, [
    { kind: "component", name: "root" },
  ]);
  assert.equal(cases[1].request.data.includeFavoriteParameters, true);
  assert.equal(cases[1].request.data.includeComponentParameters, undefined);
  assert.deepEqual(cases[2].request.data.sourceEntities, [
    { kind: "component", name: "root" },
  ]);
  assert.equal(cases[2].request.data.includeFavoriteParameters, undefined);
  assert.equal(cases[2].request.data.includeComponentParameters, true);
  assert.deepEqual(cases[3].request.data.insertion, {
    beforeFeature: {
      kind: "feature",
      token: "anchor-token-from-setup",
      name: "Owned Anchor Feature",
    },
  });
  assert.ok(cases.every(({ request }) => request.requestId.length > 0));
});

test("fixture grant values render as valid Python literals without losing their JSON types", () => {
  const rendered = renderFixtureTemplate("absence.py", {
    grant: "exact pin with 'quotes' and \\ slashes",
    enabled: true,
    absent: null,
    values: [1, false, "token"],
  });
  const parsed = spawnSync(
    "python3",
    ["-c", "import ast,sys; ast.parse(sys.stdin.read())"],
    { encoding: "utf8", input: rendered }
  );
  assert.equal(parsed.status, 0, `${parsed.stdout}\n${parsed.stderr}`);
  assert.match(rendered, /config: dict\[str, object\] = \{"grant":/);
  assert.match(rendered, /"enabled": True/);
  assert.match(rendered, /"absent": None/);
  assert.doesNotMatch(rendered, /__MODEL_DERIVE_FIXTURE_CONFIG__/);
});

test("public CAD submit is one-shot and only reads the accepted request afterward", async () => {
  const calls = [];
  const requestId = "run-derive-request";
  const job = {
    id: "accepted-job-id",
    requestId: hostRequestId(requestId),
    sourceHash: "a".repeat(64),
    state: "queued",
  };
  const runCli = async (args) => {
    calls.push(args);
    if (args[0] === "cad") return job;
    if (args[0] === "get")
      return { ...job, state: "succeeded", result: { stdout: "{}" } };
    throw new Error(`unexpected command ${args[0]}`);
  };

  const result = await runAcceptedCad({
    requestPath: "/private/evidence/cad-request.json",
    requestId,
    runCli,
    delay: async () => {},
  });

  assert.equal(result.id, job.id);
  assert.equal(result.state, "succeeded");
  assert.deepEqual(calls, [
    ["cad", "/private/evidence/cad-request.json"],
    ["get", job.requestId],
  ]);
});

test("an unknown accepted CAD job is never resubmitted", async () => {
  const calls = [];
  const requestId = "run-derive-request";
  const runCli = async (args) => {
    calls.push(args);
    return {
      id: "accepted-job-id",
      requestId: hostRequestId(requestId),
      sourceHash: "a".repeat(64),
      state: "needs_reconciliation",
    };
  };

  await assert.rejects(
    runAcceptedCad({
      requestPath: "/private/evidence/cad-request.json",
      requestId,
      runCli,
      delay: async () => {},
    }),
    /unknown|reconcil/i
  );
  assert.deepEqual(calls, [["cad", "/private/evidence/cad-request.json"]]);
});

test("runtime snapshot guard pins the initial generation and accepts only monotonic revisions", () => {
  const guard = createRuntimeSnapshotGuard("pinned-instance", 17);
  guard({
    instanceId: "pinned-instance",
    generation: 17,
    paused: false,
    active: null,
    unresolved: 0,
  });
  guard({
    instanceId: "pinned-instance",
    generation: 42,
    paused: false,
    active: null,
    unresolved: 0,
  });
  assert.throws(
    () =>
      guard({
        instanceId: "pinned-instance",
        generation: 41,
        paused: false,
        active: null,
        unresolved: 0,
      }),
    /instance|generation/i
  );
  assert.throws(
    () =>
      createRuntimeSnapshotGuard(
        "pinned-instance",
        17
      )({
        instanceId: "restarted-instance",
        generation: 17,
        paused: false,
        active: null,
        unresolved: 0,
      }),
    /instance|generation/i
  );
});

test("wire verification binds source-free caller IPC and exact Native RPC bytes to accepted job ID", (t) => {
  const directory = fs.mkdtempSync(
    path.join(os.tmpdir(), "model-derive-wire-")
  );
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  const request = {
    requestId: "derive-request-from-grant",
    operation: "model.derive",
    data: {
      schemaVersion: 1,
      source,
      sourceEntities: [
        {
          kind: "body",
          token: "actual-setup-token",
          name: "Owned Fixture Body",
        },
      ],
    },
    document: targets.geometryEnd,
  };
  const code = "print('exact admitted Native Python')";
  const acceptedJob = {
    id: "accepted-job-uuid",
    requestId: hostRequestId(request.requestId),
    sourceHash: digest(code),
    state: "succeeded",
  };
  const caller = {
    version: 1,
    method: "cad-submit",
    clientId,
    input: request,
  };
  const callerBytes = Buffer.from(`${JSON.stringify(caller)}\n`);
  const callerHash = digest(callerBytes);
  fs.writeFileSync(
    path.join(
      directory,
      `${callerHash}-01234567-89ab-cdef-0123-456789abcdef.caller-ipc`
    ),
    callerBytes,
    { mode: 0o600 }
  );
  const rpc = {
    jsonrpc: "2.0",
    id: acceptedJob.id,
    method: "tools/call",
    params: {
      name: "execute_python",
      arguments: { code, persistent: false },
    },
  };
  const rpcBytes = Buffer.from(JSON.stringify(rpc));
  const rpcHash = digest(rpcBytes);
  fs.writeFileSync(path.join(directory, `${rpcHash}.rpc.json`), rpcBytes, {
    mode: 0o600,
  });
  fs.writeFileSync(path.join(directory, `${rpcHash}.py`), code, {
    mode: 0o600,
  });

  const proof = verifyActualWireCapture({
    directory,
    request,
    acceptedJob,
  });

  assert.deepEqual(proof, {
    callerIpcFilename: `${callerHash}-01234567-89ab-cdef-0123-456789abcdef.caller-ipc`,
    callerIpcSha256: callerHash,
    nativeRpcFilename: `${rpcHash}.rpc.json`,
    nativeRpcSha256: rpcHash,
    nativePythonFilename: `${rpcHash}.py`,
    nativePythonSha256: digest(code),
    acceptedJobId: acceptedJob.id,
    acceptedRequestId: acceptedJob.requestId,
    acceptedSourceHash: acceptedJob.sourceHash,
  });
  assert.throws(
    () =>
      verifyActualWireCapture({
        directory,
        request,
        acceptedJob: { ...acceptedJob, sourceHash: "b".repeat(64) },
      }),
    /source hash/i
  );
});

test("wire verification refuses a Native RPC that is not for the accepted job", (t) => {
  const directory = fs.mkdtempSync(
    path.join(os.tmpdir(), "model-derive-wire-mismatch-")
  );
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  const request = {
    requestId: "derive-request-from-grant",
    operation: "model.derive",
    data: { schemaVersion: 1 },
    document: targets.geometryEnd,
  };
  const acceptedJob = {
    id: "accepted-job-uuid",
    requestId: hostRequestId(request.requestId),
    sourceHash: "b".repeat(64),
    state: "succeeded",
  };
  const caller = {
    version: 1,
    method: "cad-submit",
    clientId,
    input: request,
  };
  const callerBytes = Buffer.from(`${JSON.stringify(caller)}\n`);
  fs.writeFileSync(
    path.join(
      directory,
      `${digest(callerBytes)}-01234567-89ab-cdef-0123-456789abcdef.caller-ipc`
    ),
    callerBytes,
    { mode: 0o600 }
  );
  const rpc = {
    jsonrpc: "2.0",
    id: "different-job",
    method: "tools/call",
    params: {
      name: "execute_python",
      arguments: { code: "native code", persistent: false },
    },
  };
  const rpcBytes = Buffer.from(JSON.stringify(rpc));
  const rpcHash = digest(rpcBytes);
  fs.writeFileSync(path.join(directory, `${rpcHash}.rpc.json`), rpcBytes, {
    mode: 0o600,
  });
  fs.writeFileSync(path.join(directory, `${rpcHash}.py`), "native code", {
    mode: 0o600,
  });

  assert.throws(
    () => verifyActualWireCapture({ directory, request, acceptedJob }),
    /job|accepted/i
  );
});
