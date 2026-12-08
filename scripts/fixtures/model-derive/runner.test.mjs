import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import {
  assertRuntimeSourceBuildId,
  buildDeriveCases,
  createRuntimeSnapshotGuard,
  renderFixtureTemplate,
  runAcceptedCad,
  verifyActualWireCapture,
  verifySourceInventory,
} from "./runner.mjs";

const digest = (value) => createHash("sha256").update(value).digest("hex");
const projectRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../../.."
);
const sourceInventoryAlgorithm =
  "SHA256 compact JSON UTF8 ordered [{path,sha256}] tracked files plus built dist and pinned typing";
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

test("source inventory and admission build pins use separate canonical producers", (t) => {
  const parent = fs.mkdtempSync(
    path.join(os.tmpdir(), "model-derive-source-identities-")
  );
  t.after(() => fs.rmSync(parent, { recursive: true, force: true }));
  const root = path.join(parent, "runtime");
  for (const directory of [
    "dist/cli",
    "dist/runtime",
    "runtime/python/typing",
    "src/cad",
    "scripts/sdk",
    "docs",
  ])
    fs.mkdirSync(path.join(root, directory), { recursive: true });
  for (const [filename, contents] of [
    ["package.json", "{}\n"],
    ["package-lock.json", "{}\n"],
    ["dist/cli/index.js", "process.exit(0);\n"],
    ["dist/runtime/source.js", "fixture runtime source module\n"],
    ["runtime/python/typing/README.md", "pinned typing input\n"],
    ["src/cad/method.py", "print('runtime CAD source')\n"],
    ["scripts/sdk/api-lock.json", "{}\n"],
    ["docs/source-inventory-entry.md", "external inventory entry\n"],
  ]) {
    const destination = path.join(root, filename);
    fs.mkdirSync(path.dirname(destination), { recursive: true });
    fs.writeFileSync(destination, contents);
  }
  const runGit = (args) => {
    const result = spawnSync("git", ["-C", root, ...args], {
      encoding: "utf8",
      timeout: 5000,
    });
    assert.equal(result.status, 0, result.stderr);
    return result.stdout.trim();
  };
  runGit(["init", "--quiet"]);
  runGit(["config", "user.name", "model-derive fixture"]);
  runGit(["config", "user.email", "model-derive-fixture@example.invalid"]);
  runGit(["config", "commit.gpgsign", "false"]);
  runGit(["add", "--all"]);
  runGit(["commit", "--quiet", "-m", "fixture source inventory"]);
  const commit = runGit(["rev-parse", "HEAD"]);
  const entries = [
    {
      path: "docs/source-inventory-entry.md",
      sha256: digest(
        fs.readFileSync(path.join(root, "docs/source-inventory-entry.md"))
      ),
    },
  ];
  const inventorySha256 = digest(JSON.stringify(entries));
  const manifestPath = path.join(parent, "candidate-source-fence.json");
  const manifest = {
    createdAt: "2026-12-08T00:00:00.000Z",
    root,
    commit,
    sourceFence: inventorySha256,
    algorithm: sourceInventoryAlgorithm,
    entries,
    state: "OFFLINE_FIXTURE",
    verification: { capturedBy: "offline test" },
  };
  const manifestBytes = Buffer.from(JSON.stringify(manifest));
  fs.writeFileSync(manifestPath, manifestBytes);
  const inventoryPin = {
    sha256: inventorySha256,
    commit,
    manifestPath,
    manifestSha256: digest(manifestBytes),
    entryCount: entries.length,
  };

  const inventory = verifySourceInventory({
    root,
    pin: inventoryPin,
    expectedCommit: commit,
  });
  const { createSourceFence } = createRequire(import.meta.url)(
    path.join(projectRoot, "dist/runtime/source.js")
  );
  const runtimeSource = createSourceFence(root);
  runtimeSource.assert();
  assert.notEqual(inventory.sha256, runtimeSource.hash);
  assert.equal(
    assertRuntimeSourceBuildId(runtimeSource.hash, runtimeSource.hash),
    runtimeSource.hash
  );
  assert.throws(
    () => assertRuntimeSourceBuildId(runtimeSource.hash, "b".repeat(64)),
    /sourceBuildId/
  );
  const brokerSource = fs.readFileSync(
    path.join(projectRoot, "src/runtime/broker.ts"),
    "utf8"
  );
  assert.match(
    brokerSource,
    /createCadAdmissionContext\(\{\s*buildId: source\.hash/s
  );
  assert.match(
    brokerSource,
    /createObservedCadAdmission\(\{\s*sourceRoot: root,\s*buildId: source\.hash/s
  );
  const observedAdmission = fs.readFileSync(
    path.join(projectRoot, "src/runtime/observed-cad-admission.ts"),
    "utf8"
  );
  assert.match(
    observedAdmission,
    /createCadObservedBuildFence\(options\.buildId\)/
  );
  assert.match(
    observedAdmission,
    /currentBuildId:\s*\(\)\s*=>\s*build\.currentBuildId\(\)/
  );
  assert.throws(
    () =>
      verifySourceInventory({
        root,
        pin: { ...inventoryPin, manifestSha256: "e".repeat(64) },
        expectedCommit: commit,
      }),
    /manifest byte hash/
  );
  assert.throws(
    () =>
      verifySourceInventory({
        root,
        pin: { ...inventoryPin, sha256: "c".repeat(64) },
        expectedCommit: commit,
      }),
    /canonical pin/
  );
  assert.throws(
    () =>
      verifySourceInventory({
        root,
        pin: { ...inventoryPin, commit: "d".repeat(40) },
        expectedCommit: commit,
      }),
    /commit/
  );
  const staleCommit = "f".repeat(40);
  const staleManifestBytes = Buffer.from(
    JSON.stringify({ ...manifest, commit: staleCommit })
  );
  const staleManifestPath = path.join(parent, "stale-source-fence.json");
  fs.writeFileSync(staleManifestPath, staleManifestBytes);
  assert.throws(
    () =>
      verifySourceInventory({
        root,
        pin: {
          ...inventoryPin,
          commit: staleCommit,
          manifestPath: staleManifestPath,
          manifestSha256: digest(staleManifestBytes),
        },
        expectedCommit: staleCommit,
      }),
    /Git HEAD/
  );
  assert.throws(
    () =>
      verifySourceInventory({
        root,
        pin: {
          ...inventoryPin,
          manifestPath: staleManifestPath,
          manifestSha256: digest(staleManifestBytes),
        },
        expectedCommit: commit,
      }),
    /canonical pin/
  );
  fs.writeFileSync(
    path.join(root, "docs/source-inventory-entry.md"),
    "changed after inventory capture\n"
  );
  assert.throws(
    () =>
      verifySourceInventory({
        root,
        pin: inventoryPin,
        expectedCommit: commit,
      }),
    /file changed/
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
