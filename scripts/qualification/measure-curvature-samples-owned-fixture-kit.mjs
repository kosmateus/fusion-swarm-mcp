#!/usr/bin/env node
import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath, pathToFileURL } from "node:url";

const FUTURE_HOST_COMMIT = "b5b8119bef91b456870a006c1285a0825be1e70b";
const PROTECTED_ANCHOR = Object.freeze({
  name: "Bez nazwy",
  creationId: "4d9949ef-2099-4c32-9b6d-49ae83c2776e",
});
const METHOD_TS_SHA256 =
  "d1b2307fb8f61d34bf9ad0173bd136eaee7647a38c50fe20031f015f9ee65b34";
const METHOD_PY_SHA256 =
  "b49514d66397dadfb5f283da7122af33190f47abf58c3edaccbfe2862f5a88ca";
const KIT_DIRECTORY = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  "../../tests/fixtures/cad-methods/curvature-samples-owned-fixture-kit"
);
const OWNER_PREFIX = "FMCAD-CURVATURE-SAMPLES-OWNED-";
const SCOPE = [
  "owned-design.create-curvature-fixture",
  "measure.curvature-samples",
  "owned-fixture.exact-target-readback",
  "owned-design.guarded-close-unsaved",
  "public-document-discovery",
  "broker.status",
];
const CASES = [
  {
    id: "circle",
    data: {
      source: { ref: { kind: "SketchCircle", token: "" } },
      samples: { fractions: [0, 0.25, 0.5, 0.5, 1] },
      units: "mm",
    },
  },
  {
    id: "line",
    data: {
      source: { ref: { kind: "SketchLine", token: "" } },
      samples: { fractions: [0, 0.5, 1] },
      units: "mm",
    },
  },
  {
    id: "spline",
    data: {
      source: { ref: { kind: "SketchControlPointSpline", token: "" } },
      samples: { fractions: [0, 0.2, 0.5, 0.8, 1] },
      units: "mm",
    },
  },
  {
    id: "descriptor",
    data: {
      source: {
        nurbs: {
          degree: 2,
          controlPoints: [
            ["0 mm", "0 mm", "0 mm"],
            ["10 mm", "10 mm", "0 mm"],
            ["20 mm", "-10 mm", "0 mm"],
          ],
          knots: [0, 0, 0, 1, 1, 1],
          periodic: false,
        },
      },
      samples: { fractions: [0, 0.25, 0.5, 0.75, 1] },
      units: "mm",
    },
  },
];
const sha256 = (value) =>
  createHash("sha256")
    .update(Buffer.isBuffer(value) ? value : String(value), "utf8")
    .digest("hex");
const isRecord = (value) =>
  value !== null && typeof value === "object" && !Array.isArray(value);
const fail = (message) => {
  throw new Error(message);
};
const readJson = (file) => JSON.parse(fs.readFileSync(file, "utf8"));
const writeJson = (file, value) =>
  fs.writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`, {
    flag: "w",
    mode: 0o600,
  });
const writeNewJson = (file, value) =>
  fs.writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`, {
    flag: "wx",
    mode: 0o600,
  });

const parseArgs = (argv) => {
  const result = {};
  for (let index = 0; index < argv.length; index += 1) {
    const flag = argv[index];
    if (!flag.startsWith("--")) fail(`Unexpected argument: ${flag}`);
    if (!["--source-pin", "--root-grant", "--confirm-grant"].includes(flag))
      fail(`Unsupported argument: ${flag}`);
    if (Object.hasOwn(result, flag)) fail(`Duplicate argument: ${flag}`);
    const value = argv[index + 1];
    if (!value || value.startsWith("--")) fail(`Missing value for ${flag}`);
    result[flag] = value;
    index += 1;
  }
  return result;
};

const assertPrivateFile = (file) => {
  const stat = fs.lstatSync(file);
  if (
    !stat.isFile() ||
    stat.isSymbolicLink() ||
    stat.uid !== process.getuid() ||
    stat.nlink !== 1 ||
    (stat.mode & 0o077) !== 0
  )
    fail(`Root-grant input must be a private regular file: ${file}`);
};

const validateRootGrantBinding = (sourcePin, rootGrant, options) => {
  if (
    !isRecord(sourcePin) ||
    sourcePin.schema !==
      "fusion-swarm.measure-curvature-samples-source-pin.v1" ||
    sourcePin.state !== "FROZEN_ACTIVE_CANDIDATE" ||
    sourcePin.approved !== true ||
    sourcePin.commit !== FUTURE_HOST_COMMIT ||
    typeof sourcePin.root !== "string" ||
    !path.isAbsolute(sourcePin.root) ||
    typeof sourcePin.runtimeSourceBuildId !== "string" ||
    !/^[a-f0-9]{64}$/.test(sourcePin.runtimeSourceBuildId) ||
    sourcePin.methodTsSha256 !== METHOD_TS_SHA256 ||
    sourcePin.methodPythonSha256 !== METHOD_PY_SHA256 ||
    !isRecord(sourcePin.queue) ||
    typeof sourcePin.queue.directory !== "string" ||
    !sourcePin.queue.directory.trim() ||
    !path.isAbsolute(sourcePin.queue.directory) ||
    typeof sourcePin.queue.wireCaptureDirectory !== "string" ||
    !sourcePin.queue.wireCaptureDirectory.trim() ||
    !path.isAbsolute(sourcePin.queue.wireCaptureDirectory) ||
    typeof sourcePin.queue.instanceId !== "string" ||
    !sourcePin.queue.instanceId.trim() ||
    !Number.isSafeInteger(sourcePin.queue.generationFloor) ||
    sourcePin.queue.generationFloor < 0 ||
    !isRecord(sourcePin.protectedAnchor) ||
    sourcePin.protectedAnchor.name !== PROTECTED_ANCHOR.name ||
    sourcePin.protectedAnchor.creationId !== PROTECTED_ANCHOR.creationId
  )
    fail("Source pin does not match the frozen curvature host contract");

  if (
    !isRecord(rootGrant) ||
    rootGrant.schema !==
      "fusion-swarm.measure-curvature-samples-root-grant.v1" ||
    rootGrant.approved !== true ||
    rootGrant.state !== "GRANTED" ||
    typeof rootGrant.grantId !== "string" ||
    !rootGrant.grantId.trim() ||
    rootGrant.grantId.length > 200 ||
    rootGrant.assignee !== "luna-new-curvature-samples" ||
    typeof rootGrant.sessionID !== "string" ||
    !rootGrant.sessionID.trim() ||
    typeof options.sessionID !== "string" ||
    !options.sessionID.trim() ||
    rootGrant.sessionID !== options.sessionID ||
    rootGrant.sourcePinSha256 !== options.sourcePinSha256 ||
    rootGrant.sourceCommit !== sourcePin.commit ||
    rootGrant.sourceRoot !== sourcePin.root ||
    rootGrant.runtimeSourceBuildId !== sourcePin.runtimeSourceBuildId ||
    rootGrant.queueDirectory !== sourcePin.queue.directory ||
    rootGrant.wireCaptureDirectory !== sourcePin.queue.wireCaptureDirectory ||
    rootGrant.instanceId !== sourcePin.queue.instanceId ||
    rootGrant.generationFloor !== sourcePin.queue.generationFloor ||
    !isRecord(rootGrant.protectedAnchor) ||
    rootGrant.protectedAnchor.name !== sourcePin.protectedAnchor.name ||
    rootGrant.protectedAnchor.creationId !==
      sourcePin.protectedAnchor.creationId ||
    !Array.isArray(rootGrant.scope) ||
    rootGrant.scope.length !== SCOPE.length ||
    new Set(rootGrant.scope).size !== SCOPE.length ||
    !SCOPE.every((item) => rootGrant.scope.includes(item)) ||
    typeof rootGrant.outputDirectory !== "string" ||
    !path.isAbsolute(rootGrant.outputDirectory) ||
    typeof rootGrant.expiresAt !== "string" ||
    !Number.isFinite(Date.parse(rootGrant.expiresAt)) ||
    Date.parse(rootGrant.expiresAt) <= Date.now() ||
    rootGrant.grantId !== options.confirmedGrantId
  )
    fail("Root grant is absent, stale, mismatched, or out of scope");

  return Object.freeze({ sourcePin, rootGrant });
};

const renderFixtureTemplate = (name, bindings) => {
  const source = fs.readFileSync(path.join(KIT_DIRECTORY, name), "utf8");
  let rendered = source;
  for (const [token, value] of Object.entries(bindings)) {
    if (typeof value !== "string") fail(`Template value is not text: ${token}`);
    rendered = rendered.replaceAll(token, JSON.stringify(value).slice(1, -1));
  }
  if (/__[A-Z][A-Z0-9_]*__/.test(rendered))
    fail(`Unbound fixture template placeholder remains in ${name}`);
  return rendered;
};

const decodeSdkReturnValue = (job, expectedPhase) => {
  if (
    !isRecord(job) ||
    job.state !== "succeeded" ||
    !isRecord(job.result) ||
    Object.keys(job.result).sort().join(",") !== "returnValue,stderr,stdout" ||
    typeof job.result.stdout !== "string" ||
    typeof job.result.stderr !== "string" ||
    typeof job.result.returnValue !== "string"
  )
    fail(
      `Public SDK job has no successful result.returnValue for ${expectedPhase}`
    );
  let value;
  try {
    value = JSON.parse(job.result.returnValue);
  } catch {
    fail(`Public SDK result.returnValue is not JSON for ${expectedPhase}`);
  }
  if (!isRecord(value) || value.phase !== expectedPhase)
    fail(`Public SDK result.returnValue phase mismatch for ${expectedPhase}`);
  return value;
};

const makeExecuteRequest = (requestId, code, document) => ({
  requestId,
  code,
  document,
  timeoutMs: 30_000,
  resultMode: "capture",
  activateDocument: false,
  documentBinding: "__swarm_document__",
});

const makeGuardedCloseRequest = (
  requestId,
  code,
  ownedFixture,
  protectedAnchor
) => {
  // Keep the post-check target open; the caller closes only the distinct fixture.
  if (
    ownedFixture.creationId === protectedAnchor.creationId ||
    ownedFixture.name === protectedAnchor.name
  )
    fail(
      "Refusing cleanup whose owned-fixture pin identifies the protected anchor"
    );
  return makeExecuteRequest(requestId, code, protectedAnchor);
};

const assertBrokerIdentity = (snapshot, expected, priorGeneration) => {
  if (
    !isRecord(snapshot) ||
    snapshot.instanceId !== expected.instanceId ||
    !Number.isSafeInteger(snapshot.generation) ||
    snapshot.generation < expected.generationFloor ||
    (priorGeneration !== undefined && snapshot.generation < priorGeneration)
  )
    fail("Broker instance or generation does not match the root grant");
  return snapshot;
};

const assertPublicInventory = (documents, expected) => {
  const normalized = documents
    .map(({ name, creationId }) => ({ name, creationId }))
    .sort((left, right) =>
      `${left.name}\0${left.creationId}`.localeCompare(
        `${right.name}\0${right.creationId}`
      )
    );
  assert.deepEqual(normalized, expected);
};

const assertMethodResult = (result, fractions, oracleSamples, caseId) => {
  if (
    !isRecord(result) ||
    result.schemaVersion !== 1 ||
    result.frame !== "component-local" ||
    result.units !== "mm" ||
    result.parameterization !== "normalizedParameter" ||
    result.coverage !== "samplesOnly" ||
    result.continuousVerified !== false ||
    result.complete !== true ||
    !Array.isArray(result.parameterRange) ||
    result.parameterRange.length !== 2 ||
    typeof result.parameterRange[0] !== "number" ||
    typeof result.parameterRange[1] !== "number" ||
    !Array.isArray(result.samples) ||
    result.samples.length !== fractions.length ||
    result.samples.length !== oracleSamples.length
  )
    fail(`Method result is incomplete or malformed for ${caseId}`);
  const sampledRadii = [];
  for (let index = 0; index < fractions.length; index += 1) {
    const actual = result.samples[index];
    const expected = oracleSamples[index];
    if (
      !isRecord(actual) ||
      !isRecord(expected) ||
      actual.fraction !== fractions[index] ||
      expected.fraction !== fractions[index] ||
      actual.status !== "ok" ||
      typeof actual.parameter !== "number" ||
      !Number.isFinite(actual.parameter) ||
      typeof expected.parameter !== "number" ||
      !Number.isFinite(expected.parameter) ||
      Math.abs(actual.parameter - expected.parameter) >
        1e-10 * Math.max(1, Math.abs(expected.parameter)) ||
      typeof actual.curvature !== "number" ||
      !Number.isFinite(actual.curvature) ||
      typeof expected.curvaturePerMm !== "number" ||
      !Number.isFinite(expected.curvaturePerMm) ||
      Math.abs(actual.curvature - expected.curvaturePerMm) >
        1e-8 * Math.max(1, Math.abs(expected.curvaturePerMm))
    )
      fail(`Independent evaluator oracle mismatch for ${caseId}[${index}]`);
    if (expected.curvaturePerMm === 0) {
      if (actual.straight !== true || actual.radius !== null)
        fail(`Straight-curve result mismatch for ${caseId}[${index}]`);
    } else if (
      typeof actual.radius !== "number" ||
      !Number.isFinite(actual.radius) ||
      actual.straight === true ||
      Math.abs(actual.radius - 1 / expected.curvaturePerMm) >
        1e-7 * Math.max(1, Math.abs(1 / expected.curvaturePerMm))
    ) {
      fail(`Radius result mismatch for ${caseId}[${index}]`);
    } else {
      sampledRadii.push(actual.radius);
    }
  }
  const expectedMinimum =
    sampledRadii.length === 0 ? null : Math.min(...sampledRadii);
  if (
    expectedMinimum === null
      ? result.minimumSampledRadius !== null
      : typeof result.minimumSampledRadius !== "number" ||
        !Number.isFinite(result.minimumSampledRadius) ||
        Math.abs(result.minimumSampledRadius - expectedMinimum) >
          1e-7 * Math.max(1, Math.abs(expectedMinimum))
  )
    fail(`Sampled minimum radius mismatch for ${caseId}`);
  if (
    !Number.isFinite(result.parameterRange[0]) ||
    !Number.isFinite(result.parameterRange[1]) ||
    fractions[0] !== 0 ||
    fractions[fractions.length - 1] !== 1 ||
    Math.abs(result.parameterRange[0] - oracleSamples[0].parameter) >
      1e-10 * Math.max(1, Math.abs(oracleSamples[0].parameter)) ||
    Math.abs(
      result.parameterRange[1] -
        oracleSamples[oracleSamples.length - 1].parameter
    ) >
      1e-10 *
        Math.max(1, Math.abs(oracleSamples[oracleSamples.length - 1].parameter))
  )
    fail(`Parameter range mismatch for ${caseId}`);
};

const findExactRecord = (directory, predicate) => {
  const matches = [];
  const pending = [directory];
  let inspected = 0;
  while (pending.length > 0) {
    const current = pending.pop();
    for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
      const file = path.join(current, entry.name);
      if (entry.isSymbolicLink()) continue;
      if (entry.isDirectory()) {
        pending.push(file);
        continue;
      }
      if (!entry.isFile() || !entry.name.endsWith(".json")) continue;
      if (++inspected > 50_000)
        fail(`Evidence scan limit exceeded: ${directory}`);
      let value;
      try {
        value = readJson(file);
      } catch {
        continue;
      }
      if (predicate(value)) matches.push({ file, value });
    }
  }
  if (matches.length !== 1)
    fail(
      `Expected one exact evidence record under ${directory}; found ${matches.length}`
    );
  return matches[0];
};

const collectMethodEvidence = ({
  host,
  binding,
  job,
  request,
  callerIpcPath,
  caseId,
  evidenceRoot,
}) => {
  const queue = binding.sourcePin.queue.directory;
  const jobDirectory = path.join(queue, "jobs", job.id);
  const storedRequest = readJson(path.join(jobDirectory, "request.json"));
  const dispatch = readJson(path.join(jobDirectory, "dispatch-1.json"));
  const response = readJson(path.join(jobDirectory, "response-1.json"));
  const caller = storedRequest.request?.code;
  if (
    typeof caller !== "string" ||
    storedRequest.request?.operation !== undefined ||
    storedRequest.request?.document?.name !== request.document.name ||
    storedRequest.request?.document?.creationId !== request.document.creationId
  )
    fail(
      `Accepted job does not contain the exact compiled Caller for ${caseId}`
    );

  const callerBytes = fs.readFileSync(callerIpcPath);
  const callerFrame = callerBytes.toString("utf8");
  if (!callerFrame.endsWith("\n"))
    fail(`Caller IPC frame is incomplete for ${caseId}`);
  const callerIpc = JSON.parse(callerFrame.slice(0, -1));
  if (
    callerIpc.version !== 1 ||
    callerIpc.method !== "cad-submit" ||
    callerIpc.input?.requestId !== request.requestId ||
    callerIpc.input?.operation !== "measure.curvature-samples" ||
    callerIpc.input?.document?.name !== request.document.name ||
    callerIpc.input?.document?.creationId !== request.document.creationId ||
    JSON.stringify(callerIpc.input?.data) !== JSON.stringify(request.data)
  )
    fail(`Caller IPC frame differs from the submitted operation for ${caseId}`);
  const callerHash = sha256(Buffer.from(caller, "utf8"));
  if (
    storedRequest.hashes?.sourceHash !== callerHash ||
    dispatch.hashes?.sourceHash !== callerHash ||
    response.hashes?.sourceHash !== callerHash ||
    dispatch.jobId !== job.id ||
    response.jobId !== job.id ||
    dispatch.requestId !== job.requestId ||
    response.requestId !== job.requestId
  )
    fail(`Caller source hash or accepted-job identity mismatch for ${caseId}`);

  const nativeRecord = findExactRecord(
    path.join(queue, "native-execution"),
    (value) => value.jobId === job.id
  ).value;
  if (
    nativeRecord.requestId !== job.requestId ||
    nativeRecord.hashes?.sourceHash !== callerHash ||
    typeof nativeRecord.wireHash !== "string"
  )
    fail(`Native execution record mismatch for ${caseId}`);
  const contextRecord = findExactRecord(
    path.join(queue, "cad-admission-context"),
    (value) => value.key === job.requestId
  ).value;
  const context = contextRecord.value;
  if (
    !isRecord(context) ||
    typeof context.typeCheckPrelude !== "string" ||
    !context.typeCheckPrelude.trim()
  )
    fail(`Host admission prelude is missing for ${caseId}`);

  const native = host.preparePinnedPython(
    caller,
    storedRequest.request.document,
    storedRequest.request.resultMode,
    storedRequest.request.activateDocument,
    storedRequest.request.documentBinding,
    [],
    context.typeCheckPrelude
  );
  if (
    native.sourceHash !== callerHash ||
    native.wireHash !== nativeRecord.wireHash ||
    sha256(Buffer.from(native.admissionCode, "utf8")) !==
      nativeRecord.admissionHash
  )
    fail(
      `Prepared Native or admission bytes differ from the accepted record for ${caseId}`
    );
  const rpcCapture = findExactRecord(
    binding.sourcePin.queue.wireCaptureDirectory,
    (value) =>
      value.id === job.id &&
      value.method === "tools/call" &&
      value.params?.name === "execute_python" &&
      typeof value.params?.arguments?.code === "string"
  );
  const rpcCode = rpcCapture.value.params.arguments.code;
  if (
    rpcCapture.value.id !== job.id ||
    rpcCode !== native.code ||
    sha256(Buffer.from(rpcCode, "utf8")) !== nativeRecord.wireHash
  )
    fail(`Exact Native RPC payload mismatch for ${caseId}`);

  const directory = path.join(evidenceRoot, caseId);
  fs.mkdirSync(directory, { recursive: false, mode: 0o700 });
  fs.writeFileSync(path.join(directory, "actual-caller.py"), caller, {
    flag: "wx",
    mode: 0o600,
  });
  fs.writeFileSync(path.join(directory, "actual-native.py"), native.code, {
    flag: "wx",
    mode: 0o600,
  });
  fs.writeFileSync(
    path.join(directory, "actual-admission.py"),
    native.admissionCode,
    { flag: "wx", mode: 0o600 }
  );
  fs.writeFileSync(
    path.join(directory, "actual-type-check-prelude.py"),
    context.typeCheckPrelude,
    { flag: "wx", mode: 0o600 }
  );
  fs.writeFileSync(path.join(directory, "caller-ipc.frame"), callerBytes, {
    flag: "wx",
    mode: 0o600,
  });
  writeNewJson(path.join(directory, "accepted-job.json"), job);
  writeNewJson(path.join(directory, "dispatch.json"), dispatch);
  writeNewJson(path.join(directory, "response.json"), response);
  writeNewJson(
    path.join(directory, "native-execution-record.json"),
    nativeRecord
  );
  writeNewJson(
    path.join(directory, "admission-context.json"),
    contextRecord.value
  );
  writeNewJson(path.join(directory, "native-rpc.json"), rpcCapture.value);
  return {
    caseId,
    jobId: job.id,
    requestId: job.requestId,
    artifacts: {
      callerSha256: callerHash,
      nativeSha256: native.wireHash,
      admissionSha256: nativeRecord.admissionHash,
      preludeSha256: sha256(context.typeCheckPrelude),
      callerIpcSha256: sha256(callerBytes),
      rpcSha256: sha256(fs.readFileSync(rpcCapture.file)),
    },
    directory,
  };
};

const main = async (args) => {
  const [nodeMajor, nodeMinor] = process.versions.node.split(".").map(Number);
  if (nodeMajor < 24 || (nodeMajor === 24 && nodeMinor < 15))
    fail("The pinned fixture runner requires Node.js 24.15 or newer");
  for (const required of ["--source-pin", "--root-grant", "--confirm-grant"]) {
    if (!args[required]) fail(`Required argument: ${required}`);
  }
  const pinPath = path.resolve(args["--source-pin"]);
  const grantPath = path.resolve(args["--root-grant"]);
  assertPrivateFile(pinPath);
  assertPrivateFile(grantPath);
  const pinBytes = fs.readFileSync(pinPath);
  const pin = JSON.parse(pinBytes.toString("utf8"));
  const grant = readJson(grantPath);
  const binding = validateRootGrantBinding(pin, grant, {
    sourcePinSha256: sha256(pinBytes),
    sessionID: process.env.OPENCODE_SESSION_ID,
    confirmedGrantId: args["--confirm-grant"],
  });

  const sourceRoot = fs.realpathSync(pin.root);
  if (sourceRoot !== pin.root)
    fail("Pinned host root must be a canonical path");
  const head = execFileSync("git", ["-C", sourceRoot, "rev-parse", "HEAD"], {
    encoding: "utf8",
  }).trim();
  if (head !== FUTURE_HOST_COMMIT)
    fail("Pinned host worktree does not contain the exact b5b8119 source");
  const status = execFileSync(
    "git",
    ["-C", sourceRoot, "status", "--porcelain", "--untracked-files=normal"],
    { encoding: "utf8" }
  );
  if (status !== "") fail("Pinned host worktree must be clean and frozen");
  const actualTsHash = sha256(
    fs.readFileSync(
      path.join(sourceRoot, "src/cad/methods/measure-curvature-samples.ts")
    )
  );
  const actualPythonHash = sha256(
    fs.readFileSync(
      path.join(sourceRoot, "src/cad/methods/measure-curvature-samples.py")
    )
  );
  if (
    actualTsHash !== METHOD_TS_SHA256 ||
    actualPythonHash !== METHOD_PY_SHA256
  )
    fail("Pinned curvature method source bytes changed");

  const hostRequire = createRequire(path.join(sourceRoot, "package.json"));
  const host = {
    ...hostRequire(path.join(sourceRoot, "dist/runtime/source.js")),
    ...hostRequire(path.join(sourceRoot, "dist/runtime/python.js")),
    ...hostRequire(path.join(sourceRoot, "dist/ipc/client.js")),
    ...hostRequire(path.join(sourceRoot, "dist/ipc/server.js")),
    ...hostRequire(
      path.join(sourceRoot, "dist/contracts/operation-request.js")
    ),
  };
  const fence = host.createSourceFence(sourceRoot);
  if (fence.hash !== pin.runtimeSourceBuildId)
    fail("Pinned host runtime build ID does not match its source fence");
  fence.assert();
  for (const name of [
    "createBrokerIpcClient",
    "resolveBrokerIpcEndpoint",
    "hostOperationRequestId",
    "preparePinnedPython",
  ]) {
    if (typeof host[name] !== "function")
      fail(`Pinned host is missing typed public IPC support: ${name}`);
  }

  const output = path.resolve(grant.outputDirectory);
  if (output !== grant.outputDirectory || fs.existsSync(output))
    fail("Root-granted output directory must be canonical and new");
  const outputParent = fs.realpathSync(path.dirname(output));
  if (path.join(outputParent, path.basename(output)) !== output)
    fail("Root-granted output path must not traverse a symlink");
  fs.mkdirSync(output, { recursive: false, mode: 0o700 });
  fs.mkdirSync(path.join(output, "requests"), { mode: 0o700 });
  fs.mkdirSync(path.join(output, "caller-ipc"), { mode: 0o700 });
  fs.mkdirSync(path.join(output, "jobs"), { mode: 0o700 });
  fs.mkdirSync(path.join(output, "evidence"), { mode: 0o700 });

  const runId = randomUUID();
  const fixtureName = `${OWNER_PREFIX}${new Date()
    .toISOString()
    .replaceAll(/[-:.TZ]/g, "")}-${runId}`;
  const ownerValue = `${grant.grantId}:${randomUUID()}`;
  const clientId = `curvature-samples:${grant.grantId}`;
  const initialInventoryPath = path.join(output, "initial-inventory.json");
  const reportPath = path.join(output, "run-report.json");
  const report = {
    schema: "fusion-swarm.measure-curvature-samples-owned-run.v1",
    status: "running",
    startedAtUtc: new Date().toISOString(),
    grantId: grant.grantId,
    source: {
      root: sourceRoot,
      commit: head,
      runtimeSourceBuildId: fence.hash,
      methodTsSha256: actualTsHash,
      methodPythonSha256: actualPythonHash,
    },
    fixture: {
      name: fixtureName,
      ownerValue,
      creationId: null,
      rootToken: null,
    },
    steps: [],
    cases: [],
    noReplay: true,
    publicSubmissionAttempted: false,
    sdkExecutionObserved: false,
  };
  writeJson(reportPath, report);
  const callerCaptureDirectory = path.join(output, "caller-ipc");
  let activeCallerCapturePath;
  const captureRequestFrame = (frame) => {
    if (!activeCallerCapturePath)
      fail("Unexpected public IPC frame outside a one-shot request");
    fs.writeFileSync(activeCallerCapturePath, frame, {
      flag: "wx",
      mode: 0o600,
    });
  };
  const endpoint = host.resolveBrokerIpcEndpoint(pin.queue.directory);
  const client = host.createBrokerIpcClient(endpoint, {
    rpcTimeoutMs: 120_000,
    captureRequestFrame,
  });
  const captureCounts = new Map();
  const captureCall = async (label, action) => {
    const count = captureCounts.get(label) ?? 0;
    captureCounts.set(label, count + 1);
    const suffix = count === 0 ? "" : `-${count + 1}`;
    const file = path.join(
      callerCaptureDirectory,
      `${label}${suffix}.caller-ipc`
    );
    activeCallerCapturePath = file;
    try {
      return await action();
    } finally {
      activeCallerCapturePath = undefined;
    }
  };
  const captureJob = (label, job) => {
    const file = path.join(output, "jobs", `${label}.json`);
    writeNewJson(file, job);
    return file;
  };
  const getJob = (requestId) =>
    captureCall(`get-${sha256(requestId).slice(0, 12)}`, () =>
      client.get(clientId, requestId)
    ).catch((error) => {
      acceptedWorkReconciled = false;
      throw error;
    });
  const waitTerminal = async (initialJob, requestId, label) => {
    let job = initialJob;
    const acceptedJobId = initialJob.id;
    const assertAcceptedJobIdentity = (candidate) => {
      if (candidate.id !== acceptedJobId || candidate.requestId !== requestId) {
        acceptedWorkReconciled = false;
        fail(`Accepted job identity changed while reconciling ${label}`);
      }
    };
    assertAcceptedJobIdentity(job);
    const started = Date.now();
    while (
      job.state !== "succeeded" &&
      job.state !== "failed" &&
      job.state !== "cancelled" &&
      job.state !== "expired"
    ) {
      if (Date.now() - started > 300_000) {
        acceptedWorkReconciled = false;
        fail(
          `Accepted job remains nonterminal; reconcile ${requestId} without replay`
        );
      }
      await new Promise((resolve) => setTimeout(resolve, 750));
      job = await getJob(requestId);
      assertAcceptedJobIdentity(job);
    }
    captureJob(label, job);
    return job;
  };
  const submitExecute = async (request, label) => {
    writeNewJson(path.join(output, "requests", `${label}.json`), request);
    const requestId = request.requestId;
    let initialJob;
    try {
      report.publicSubmissionAttempted = true;
      writeJson(reportPath, report);
      initialJob = await captureCall(label, () =>
        client.submit(clientId, request)
      );
    } catch (error) {
      if (error?.code !== "IPC_OUTCOME_UNKNOWN") throw error;
      report.steps.push({
        label,
        requestId,
        state: "outcome-unknown",
        replayed: false,
      });
      writeJson(reportPath, report);
      initialJob = await getJob(requestId);
    }
    const job = await waitTerminal(initialJob, requestId, label);
    report.steps.push({
      label,
      requestId,
      jobId: job.id,
      state: job.state,
      replayed: false,
    });
    writeJson(reportPath, report);
    if (job.state !== "succeeded")
      fail(
        `Public execute job failed at ${label}: ${job.error?.code ?? job.state}`
      );
    report.sdkExecutionObserved = true;
    writeJson(reportPath, report);
    return job;
  };
  const submitOperation = async (request, label) => {
    writeNewJson(path.join(output, "requests", `${label}.json`), request);
    const brokerRequestId = host.hostOperationRequestId(
      clientId,
      request.requestId
    );
    let initialJob;
    try {
      report.publicSubmissionAttempted = true;
      writeJson(reportPath, report);
      initialJob = await captureCall(label, () =>
        client.submitOperation(clientId, request)
      );
    } catch (error) {
      if (error?.code !== "IPC_OUTCOME_UNKNOWN") throw error;
      report.steps.push({
        label,
        requestId: request.requestId,
        brokerRequestId,
        state: "outcome-unknown",
        replayed: false,
      });
      writeJson(reportPath, report);
      initialJob = await getJob(brokerRequestId);
    }
    const job = await waitTerminal(initialJob, brokerRequestId, label);
    report.steps.push({
      label,
      requestId: request.requestId,
      brokerRequestId,
      jobId: job.id,
      state: job.state,
      replayed: false,
    });
    writeJson(reportPath, report);
    if (job.state !== "succeeded")
      fail(`CAD job failed at ${label}: ${job.error?.code ?? job.state}`);
    report.sdkExecutionObserved = true;
    writeJson(reportPath, report);
    return job;
  };
  const discover = async (label) => {
    const requestId = randomUUID();
    const result = await captureCall(label, () =>
      client.discoverOpenDocuments(clientId, requestId)
    );
    const file = path.join(output, "jobs", `${label}.json`);
    writeNewJson(file, result);
    return result;
  };
  const requireStableStatus = async (label, previousGeneration) => {
    const snapshot = await captureCall(label, () => client.status());
    assertBrokerIdentity(
      snapshot,
      {
        instanceId: pin.queue.instanceId,
        generationFloor: pin.queue.generationFloor,
      },
      previousGeneration
    );
    if (snapshot.paused)
      fail(`Broker is paused at ${label}; refusing fixture execution`);
    writeNewJson(path.join(output, "jobs", `${label}.json`), snapshot);
    return snapshot;
  };

  let fixturePin;
  let setupAttempted = false;
  let baselineInventory;
  let baselineStates;
  let setupReceipt;
  let preflight;
  let postflight;
  let targetReadbackCode;
  let lastGeneration;
  let acceptedWorkReconciled = true;
  let primaryFailure;
  try {
    const initialStatus = await requireStableStatus("00-status-before");
    if (initialStatus.active !== null || initialStatus.unresolved !== 0)
      fail("Broker queue is not idle before owned-fixture execution");
    lastGeneration = initialStatus.generation;
    const inventory = await discover("01-public-inventory-before");
    baselineInventory = inventory.documents
      .map(({ name, creationId }) => ({ name, creationId }))
      .sort((left, right) =>
        `${left.name}\0${left.creationId}`.localeCompare(
          `${right.name}\0${right.creationId}`
        )
      );
    const anchor = pin.protectedAnchor;
    if (
      !baselineInventory.some(
        (item) =>
          item.name === anchor.name && item.creationId === anchor.creationId
      ) ||
      baselineInventory.some((item) => item.name.startsWith(OWNER_PREFIX))
    )
      fail(
        "Exact protected anchor is missing or a prior owned fixture is open"
      );
    writeNewJson(initialInventoryPath, {
      requestId: inventory.requestId,
      documents: baselineInventory,
    });
    const anchorPin = {
      name: anchor.name,
      creationId: anchor.creationId,
    };
    const setupBindings = {
      __EXPECTED_INVENTORY_JSON__: JSON.stringify(baselineInventory),
      __ANCHOR_NAME__: anchor.name,
      __ANCHOR_CREATION_ID__: anchor.creationId,
      __FIXTURE_NAME__: fixtureName,
      __OWNER_VALUE__: ownerValue,
    };
    const setupCode = renderFixtureTemplate(
      "setup-owned-design.py.template",
      setupBindings
    );
    const setupRequest = makeExecuteRequest(randomUUID(), setupCode, anchorPin);
    setupAttempted = true;
    const setupJob = await submitExecute(setupRequest, "02-owned-design-setup");
    setupReceipt = decodeSdkReturnValue(setupJob, "owned-design-setup");
    const fixture = setupReceipt.fixture;
    if (
      !isRecord(fixture) ||
      fixture.name !== fixtureName ||
      fixture.ownerValue !== ownerValue ||
      fixture.isSaved !== false ||
      fixture.isModified !== true ||
      typeof fixture.creationId !== "string" ||
      typeof fixture.rootToken !== "string"
    )
      fail("Owned setup receipt does not bind the exact unsaved fixture");
    fixturePin = { name: fixture.name, creationId: fixture.creationId };
    report.fixture.creationId = fixture.creationId;
    report.fixture.rootToken = fixture.rootToken;
    baselineStates = setupReceipt.baselineStates;
    if (!Array.isArray(baselineStates))
      fail("Owned setup receipt omitted protected baseline document states");
    if (
      !isRecord(fixture.curveTokens) ||
      typeof fixture.curveTokens.line !== "string" ||
      !fixture.curveTokens.line ||
      typeof fixture.curveTokens.circle !== "string" ||
      !fixture.curveTokens.circle ||
      typeof fixture.curveTokens.spline !== "string" ||
      !fixture.curveTokens.spline
    )
      fail("Owned setup receipt omitted exact sketch curve identities");
    targetReadbackCode = (phase) =>
      renderFixtureTemplate("exact-target-readback.py.template", {
        __FIXTURE_NAME__: fixturePin.name,
        __FIXTURE_CREATION_ID__: fixturePin.creationId,
        __OWNER_VALUE__: ownerValue,
        __ROOT_TOKEN__: fixture.rootToken,
        __ANCHOR_NAME__: anchor.name,
        __ANCHOR_CREATION_ID__: anchor.creationId,
        __EXPECTED_INVENTORY_JSON__: JSON.stringify(baselineInventory),
        __EXPECTED_BASELINE_JSON__: JSON.stringify(baselineStates),
        __READBACK_PHASE__: phase,
        __LINE_TOKEN__: fixture.curveTokens.line,
        __CIRCLE_TOKEN__: fixture.curveTokens.circle,
        __SPLINE_TOKEN__: fixture.curveTokens.spline,
        __CIRCLE_FRACTIONS_JSON__: JSON.stringify(
          CASES.find((item) => item.id === "circle").data.samples.fractions
        ),
        __LINE_FRACTIONS_JSON__: JSON.stringify(
          CASES.find((item) => item.id === "line").data.samples.fractions
        ),
        __SPLINE_FRACTIONS_JSON__: JSON.stringify(
          CASES.find((item) => item.id === "spline").data.samples.fractions
        ),
        __DESCRIPTOR_FRACTIONS_JSON__: JSON.stringify(
          CASES.find((item) => item.id === "descriptor").data.samples.fractions
        ),
      });
    const expectedInventory = [
      ...baselineInventory,
      { name: fixturePin.name, creationId: fixturePin.creationId },
    ].sort((left, right) =>
      `${left.name}\0${left.creationId}`.localeCompare(
        `${right.name}\0${right.creationId}`
      )
    );
    const afterSetup = await discover("03-public-inventory-after-setup");
    assertPublicInventory(afterSetup.documents, expectedInventory);

    const preflightJob = await submitExecute(
      makeExecuteRequest(
        randomUUID(),
        targetReadbackCode("preflight"),
        fixturePin
      ),
      "04-exact-target-preflight"
    );
    preflight = decodeSdkReturnValue(preflightJob, "preflight");
    if (!isRecord(preflight.targetState) || !isRecord(preflight.oracle))
      fail(
        "Independent exact-target preflight omitted state or evaluator oracle"
      );
    report.preflight = preflight;
    writeJson(reportPath, report);

    for (const item of CASES) {
      const token =
        item.id === "circle"
          ? fixture.curveTokens.circle
          : item.id === "line"
            ? fixture.curveTokens.line
            : fixture.curveTokens.spline;
      const data = structuredClone(item.data);
      if (item.id !== "descriptor") data.source.ref.token = token;
      const request = {
        requestId: randomUUID(),
        operation: "measure.curvature-samples",
        data,
        document: fixturePin,
        timeoutMs: 30_000,
      };
      const label = `05-cad-${item.id}`;
      const job = await submitOperation(request, label);
      const receipt = decodeSdkReturnValue(job, "measure.curvature-samples");
      assert.deepEqual(receipt.source, data.source);
      const oracleSamples = preflight.oracle[item.id]?.samples;
      const evidence = collectMethodEvidence({
        host,
        binding,
        job,
        request,
        callerIpcPath: path.join(callerCaptureDirectory, `${label}.caller-ipc`),
        caseId: item.id,
        evidenceRoot: path.join(output, "evidence"),
      });
      assertMethodResult(
        receipt,
        data.samples.fractions,
        oracleSamples,
        item.id
      );
      report.cases.push({
        caseId: item.id,
        requestId: request.requestId,
        jobId: job.id,
        result: receipt,
        oracleMatched: true,
        evidence,
      });
      writeJson(reportPath, report);
    }

    const postflightJob = await submitExecute(
      makeExecuteRequest(
        randomUUID(),
        targetReadbackCode("postflight"),
        fixturePin
      ),
      "06-exact-target-postflight"
    );
    postflight = decodeSdkReturnValue(postflightJob, "postflight");
    if (
      JSON.stringify(postflight.targetState) !==
        JSON.stringify(preflight.targetState) ||
      JSON.stringify(postflight.oracle) !== JSON.stringify(preflight.oracle)
    )
      fail(
        "Exact-target geometry, owner, identity, or evaluator state changed"
      );
    report.postflight = postflight;
    writeJson(reportPath, report);
  } catch (error) {
    primaryFailure = error;
  }

  if (
    fixturePin &&
    baselineInventory &&
    baselineStates &&
    typeof targetReadbackCode === "function" &&
    acceptedWorkReconciled
  ) {
    try {
      const anchor = pin.protectedAnchor;
      const anchorPin = { name: anchor.name, creationId: anchor.creationId };
      if (!preflight) {
        const preflightJob = await submitExecute(
          makeExecuteRequest(
            randomUUID(),
            targetReadbackCode("preflight"),
            fixturePin
          ),
          "04-exact-target-recovery-preflight"
        );
        preflight = decodeSdkReturnValue(preflightJob, "preflight");
        if (!isRecord(preflight.targetState) || !isRecord(preflight.oracle))
          fail("Recovery preflight omitted state or evaluator oracle");
        report.preflight = preflight;
        writeJson(reportPath, report);
      }
      if (!postflight) {
        const postflightJob = await submitExecute(
          makeExecuteRequest(
            randomUUID(),
            targetReadbackCode("postflight"),
            fixturePin
          ),
          "06-exact-target-postflight"
        );
        postflight = decodeSdkReturnValue(postflightJob, "postflight");
      }
      if (
        JSON.stringify(postflight.targetState) !==
          JSON.stringify(preflight.targetState) ||
        JSON.stringify(postflight.oracle) !== JSON.stringify(preflight.oracle)
      )
        fail(
          "Exact-target geometry, owner, identity, or evaluator state changed"
        );
      const closeCode = renderFixtureTemplate(
        "guarded-close-owned-design.py.template",
        {
          __ANCHOR_NAME__: anchor.name,
          __ANCHOR_CREATION_ID__: anchor.creationId,
          __FIXTURE_NAME__: fixturePin.name,
          __FIXTURE_CREATION_ID__: fixturePin.creationId,
          __OWNER_VALUE__: ownerValue,
          __ROOT_TOKEN__: setupReceipt.fixture.rootToken,
          __EXPECTED_INVENTORY_JSON__: JSON.stringify(baselineInventory),
          __EXPECTED_BASELINE_JSON__: JSON.stringify(baselineStates),
          __EXPECTED_TARGET_STATE_JSON__: JSON.stringify(preflight.targetState),
        }
      );
      const closeJob = await submitExecute(
        makeGuardedCloseRequest(randomUUID(), closeCode, fixturePin, anchorPin),
        "07-owner-guarded-close-false"
      );
      const closeReceipt = decodeSdkReturnValue(
        closeJob,
        "guarded-owned-design-close"
      );
      if (
        closeReceipt.closedWithoutSaving !== true ||
        closeReceipt.ownedDocument?.name !== fixturePin.name ||
        closeReceipt.ownedDocument?.creationId !== fixturePin.creationId ||
        closeReceipt.ownedDocument?.ownerValue !== ownerValue
      )
        fail("Close receipt did not confirm the exact owned unsaved document");
      report.cleanup = { closeReceipt };
      const afterClose = await discover("08-public-inventory-after-close");
      assertPublicInventory(afterClose.documents, baselineInventory);
      const anchorReadback = renderFixtureTemplate(
        "protected-anchor-readback.py.template",
        {
          __ANCHOR_NAME__: anchor.name,
          __ANCHOR_CREATION_ID__: anchor.creationId,
          __FIXTURE_NAME__: fixturePin.name,
          __FIXTURE_CREATION_ID__: fixturePin.creationId,
          __EXPECTED_BASELINE_JSON__: JSON.stringify(baselineStates),
        }
      );
      const anchorJob = await submitExecute(
        makeExecuteRequest(randomUUID(), anchorReadback, anchorPin),
        "09-protected-anchor-readback"
      );
      const anchorReceipt = decodeSdkReturnValue(
        anchorJob,
        "protected-anchor-post-cleanup"
      );
      report.cleanup.anchorReadback = anchorReceipt;
      report.cleanup.fixtureAbsentByFreshPublicDiscovery = true;
      if (
        JSON.stringify(anchorReceipt.inventory) !==
        JSON.stringify(baselineInventory)
      )
        fail(
          "Protected-anchor readback found an unexpected document inventory"
        );
      writeJson(reportPath, report);
    } catch (error) {
      primaryFailure ??= error;
      report.cleanupError = String(error?.message ?? error);
    }
  } else if (fixturePin) {
    report.cleanupError =
      "Cleanup withheld because preflight or accepted-job reconciliation was incomplete";
  } else if (setupAttempted && baselineInventory && acceptedWorkReconciled) {
    try {
      const afterSetupFailure = await discover(
        "03-public-inventory-after-setup-failure"
      );
      assertPublicInventory(afterSetupFailure.documents, baselineInventory);
      report.cleanup = {
        setupRollbackVerifiedByFreshPublicDiscovery: true,
      };
      writeJson(reportPath, report);
    } catch (error) {
      primaryFailure ??= error;
      report.cleanupError = String(error?.message ?? error);
    }
  }

  try {
    const finalStatus = await requireStableStatus(
      "10-status-after",
      lastGeneration
    );
    report.finalBrokerStatus = finalStatus;
    report.queueIdle =
      finalStatus.active === null && finalStatus.unresolved === 0;
  } catch (error) {
    primaryFailure ??= error;
    report.finalBrokerStatusError = String(error?.message ?? error);
    report.queueIdle = false;
  }
  report.completedAtUtc = new Date().toISOString();
  report.status =
    primaryFailure === undefined &&
    report.cleanup?.fixtureAbsentByFreshPublicDiscovery === true &&
    report.queueIdle === true
      ? "fixture-run-complete"
      : "qualification-incomplete";
  report.failure =
    primaryFailure === undefined
      ? null
      : String(primaryFailure?.message ?? primaryFailure);
  writeJson(reportPath, report);
  if (primaryFailure !== undefined) throw primaryFailure;
  if (report.status !== "fixture-run-complete")
    fail("Owned-fixture run did not satisfy cleanup and idle-queue checks");
  process.stdout.write(
    `${JSON.stringify({
      status: report.status,
      grantId: grant.grantId,
      fixture: report.fixture,
      cases: report.cases.map(({ caseId, jobId, oracleMatched }) => ({
        caseId,
        jobId,
        oracleMatched,
      })),
      queueIdle: report.queueIdle,
      report: reportPath,
    })}\n`
  );
};

export {
  CASES,
  FUTURE_HOST_COMMIT,
  PROTECTED_ANCHOR,
  assertMethodResult,
  decodeSdkReturnValue,
  makeGuardedCloseRequest,
  makeExecuteRequest,
  renderFixtureTemplate,
  validateRootGrantBinding,
};

if (
  process.argv[1] &&
  pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url
) {
  const args = parseArgs(process.argv.slice(2));
  main(args).catch((error) => {
    process.stderr.write(
      `${error instanceof Error ? error.message : String(error)}\n`
    );
    process.exitCode = 1;
  });
}
