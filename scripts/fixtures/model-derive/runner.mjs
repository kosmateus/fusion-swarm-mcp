#!/usr/bin/env node
import { createHash } from "node:crypto";
import { spawn, spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const digest = (value) => createHash("sha256").update(value).digest("hex");
const object = (value) =>
  value !== null && typeof value === "object" && !Array.isArray(value);
const stable = (value) => {
  if (Array.isArray(value)) return value.map(stable);
  if (!object(value)) return value;
  return Object.fromEntries(
    Object.keys(value)
      .sort()
      .map((key) => [key, stable(value[key])])
  );
};
const sameJson = (left, right) =>
  JSON.stringify(stable(left)) === JSON.stringify(stable(right));
const hasExactKeys = (value, keys) =>
  object(value) &&
  Object.keys(value).sort().join(",") === [...keys].sort().join(",");
const exactText = (value, label) => {
  if (
    typeof value !== "string" ||
    !value.trim() ||
    value.length > 4096 ||
    value.includes(String.fromCharCode(0))
  )
    throw new TypeError(`${label} must be an explicit nonempty string`);
  return value;
};
const exactIdentity = (value, label) => {
  const result = exactText(value, label);
  if (/\s/.test(result) || result.startsWith("-"))
    throw new TypeError(`${label} must be an exact identity`);
  return result;
};
const exactSha256 = (value, label) => {
  const result = exactIdentity(value, label);
  if (!/^[a-f0-9]{64}$/.test(result))
    throw new TypeError(`${label} must be a lowercase SHA-256`);
  return result;
};
const exactPin = (value, label) => {
  if (!object(value)) throw new TypeError(`${label} must be an exact file pin`);
  const pin = {
    name: exactText(value.name, `${label}.name`),
    creationId: exactIdentity(value.creationId, `${label}.creationId`),
    fileId: exactIdentity(value.fileId, `${label}.fileId`),
    version: value.version,
  };
  if (!Number.isSafeInteger(pin.version) || pin.version < 1)
    throw new TypeError(`${label}.version must be a positive integer`);
  return pin;
};
const sourceInventoryAlgorithm =
  "SHA256 compact JSON UTF8 ordered [{path,sha256}] tracked files plus built dist and pinned typing";

/** Verify the canonical full-source inventory; this reads, never generates, it. */
export const verifySourceInventory = ({ root, pin, expectedCommit }) => {
  if (
    !hasExactKeys(pin, [
      "sha256",
      "commit",
      "manifestPath",
      "manifestSha256",
      "entryCount",
    ])
  )
    throw new Error("Source inventory pin has an invalid shape");
  if (path.resolve(exactText(root, "sourceInventory.root")) !== root)
    throw new Error("Source inventory root must be canonical");
  if (fs.realpathSync(root) !== root)
    throw new Error("Source inventory root must be canonical");
  const inventorySha256 = exactSha256(pin.sha256, "sourceInventory.sha256");
  const commit = exactIdentity(pin.commit, "sourceInventory.commit");
  if (!/^[a-f0-9]{40}$/.test(commit) || commit !== expectedCommit)
    throw new Error("Source inventory commit differs from the pinned Git head");
  const git = spawnSync("git", ["-C", root, "rev-parse", "HEAD"], {
    encoding: "utf8",
    timeout: 5000,
  });
  if (git.status !== 0 || git.stdout.trim() !== commit)
    throw new Error(
      "Source inventory commit differs from runtime.root Git HEAD"
    );
  const manifestPath = path.resolve(
    exactText(pin.manifestPath, "sourceInventory.manifestPath")
  );
  const manifestStat = fs.lstatSync(manifestPath);
  if (
    !manifestStat.isFile() ||
    manifestStat.isSymbolicLink() ||
    manifestStat.size > 16 * 1024 * 1024 ||
    fs.realpathSync(manifestPath) !== manifestPath
  )
    throw new Error(
      "Source inventory manifest must be a canonical regular file"
    );
  const manifestBytes = fs.readFileSync(manifestPath);
  const manifestSha256 = exactSha256(
    pin.manifestSha256,
    "sourceInventory.manifestSha256"
  );
  if (digest(manifestBytes) !== manifestSha256)
    throw new Error("Source inventory manifest byte hash changed");
  let manifest;
  try {
    manifest = JSON.parse(manifestBytes.toString("utf8"));
  } catch {
    throw new Error("Source inventory manifest is not valid JSON");
  }
  if (
    !object(manifest) ||
    ![
      "createdAt",
      "root",
      "commit",
      "sourceFence",
      "algorithm",
      "entries",
    ].every((key) => Object.hasOwn(manifest, key)) ||
    typeof manifest.createdAt !== "string" ||
    manifest.root !== root ||
    manifest.commit !== commit ||
    manifest.sourceFence !== inventorySha256 ||
    manifest.algorithm !== sourceInventoryAlgorithm ||
    !Array.isArray(manifest.entries) ||
    !Number.isSafeInteger(pin.entryCount) ||
    pin.entryCount < 1 ||
    pin.entryCount > 8192 ||
    manifest.entries.length !== pin.entryCount ||
    digest(JSON.stringify(manifest.entries)) !== inventorySha256
  )
    throw new Error("Source inventory manifest differs from its canonical pin");
  const paths = new Set();
  let inventoryBytes = 0;
  for (const entry of manifest.entries) {
    if (
      !hasExactKeys(entry, ["path", "sha256"]) ||
      typeof entry.path !== "string" ||
      !entry.path ||
      entry.path.length > 4096 ||
      entry.path.includes("\\") ||
      path.isAbsolute(entry.path) ||
      paths.has(entry.path)
    )
      throw new Error("Source inventory contains an invalid or duplicate path");
    const filePath = path.resolve(root, entry.path);
    const relative = path.relative(root, filePath);
    if (
      !relative ||
      relative === ".." ||
      relative.startsWith(`..${path.sep}`) ||
      path.isAbsolute(relative) ||
      relative.split(path.sep).join("/") !== entry.path
    )
      throw new Error("Source inventory path escapes or aliases its root");
    const stat = fs.lstatSync(filePath);
    if (
      !stat.isFile() ||
      stat.isSymbolicLink() ||
      stat.size > 32 * 1024 * 1024 ||
      (inventoryBytes += stat.size) > 256 * 1024 * 1024 ||
      fs.realpathSync(filePath) !== filePath
    )
      throw new Error("Source inventory entries must be regular files");
    const expectedFileSha256 = exactSha256(
      entry.sha256,
      `sourceInventory.entries.${entry.path}.sha256`
    );
    if (digest(fs.readFileSync(filePath)) !== expectedFileSha256)
      throw new Error(`Source inventory file changed: ${entry.path}`);
    paths.add(entry.path);
  }
  return {
    sha256: inventorySha256,
    commit,
    manifestPath,
    manifestSha256,
    entryCount: manifest.entries.length,
  };
};

export const assertRuntimeSourceBuildId = (expected, actual) => {
  const sourceBuildId = exactSha256(expected, "runtime.sourceBuildId");
  if (actual !== sourceBuildId)
    throw new Error(
      "Runtime sourceBuildId differs from createSourceFence(root).hash"
    );
  return sourceBuildId;
};
const hostOperationRequestId = (clientId, requestId) =>
  `cad-checked:${digest(JSON.stringify([clientId, requestId]))}`;
const defaultClientId = () =>
  `fs-cli:${typeof process.getuid === "function" ? process.getuid() : "local"}`;
const pythonLiteral = (value) => {
  if (value === null) return "None";
  if (value === true) return "True";
  if (value === false) return "False";
  if (typeof value === "string") return JSON.stringify(value);
  if (typeof value === "number" && Number.isFinite(value))
    return JSON.stringify(value);
  if (Array.isArray(value))
    return `[${value.map((item) => pythonLiteral(item)).join(", ")}]`;
  if (object(value))
    return `{${Object.entries(value)
      .map(([key, item]) => `${JSON.stringify(key)}: ${pythonLiteral(item)}`)
      .join(", ")}}`;
  throw new TypeError("Fixture configuration must contain only JSON values");
};

/** Build the four concrete source-free requests from the SDK setup readback. */
export const buildDeriveCases = ({
  runId,
  source,
  targets,
  bodyToken,
  anchorFeature,
}) => {
  if (!/^[A-Za-z0-9._-]{1,128}$/.test(runId ?? ""))
    throw new TypeError("runId must be a safe grant-provided identifier");
  const sourcePin = exactPin(source, "source");
  exactIdentity(bodyToken, "bodyToken");
  if (!object(targets)) throw new TypeError("targets must be an object");
  const definitions = [
    {
      variant: "geometry-end",
      targetKey: "geometryEnd",
      sourceEntities: [
        { kind: "body", token: bodyToken, name: "Owned Fixture Body" },
      ],
      insertion: { at: "end" },
    },
    {
      variant: "favorite-parameters",
      targetKey: "favoriteParameters",
      sourceEntities: [{ kind: "component", name: "root" }],
      includeFavoriteParameters: true,
      insertion: { at: "end" },
    },
    {
      variant: "component-parameters",
      targetKey: "componentParameters",
      sourceEntities: [{ kind: "component", name: "root" }],
      includeComponentParameters: true,
      insertion: { at: "end" },
    },
    {
      variant: "geometry-before-feature",
      targetKey: "geometryBeforeFeature",
      sourceEntities: [
        { kind: "body", token: bodyToken, name: "Owned Fixture Body" },
      ],
      insertion: { beforeFeature: anchorFeature },
    },
  ];
  if (!object(anchorFeature) || anchorFeature.kind !== "feature")
    throw new TypeError("anchorFeature must be the exact setup readback");
  exactIdentity(anchorFeature.token, "anchorFeature.token");
  exactText(anchorFeature.name, "anchorFeature.name");

  return definitions.map((definition) => {
    const target = exactPin(
      targets[definition.targetKey],
      `targets.${definition.targetKey}`
    );
    if (sourcePin.fileId === target.fileId)
      throw new Error("Source and target must be separate saved files");
    const data = {
      schemaVersion: 1,
      source: sourcePin,
      sourceEntities: definition.sourceEntities,
      insertion: definition.insertion,
      ...(definition.includeFavoriteParameters
        ? { includeFavoriteParameters: true }
        : {}),
      ...(definition.includeComponentParameters
        ? { includeComponentParameters: true }
        : {}),
      name: `Owned Derive ${runId} ${definition.variant}`,
    };
    return {
      variant: definition.variant,
      targetKey: definition.targetKey,
      request: {
        requestId: `derive-${runId}-${definition.variant}`,
        operation: "model.derive",
        data,
        document: target,
      },
    };
  });
};

const validateJob = (value, expectedRequestId, label) => {
  if (
    !object(value) ||
    typeof value.id !== "string" ||
    !value.id.trim() ||
    value.id.length > 256 ||
    value.requestId !== expectedRequestId ||
    typeof value.state !== "string" ||
    typeof value.sourceHash !== "string" ||
    !/^[a-f0-9]{64}$/.test(value.sourceHash)
  )
    throw new Error(`${label} did not return an exact accepted job`);
  return value;
};

const runAccepted = async ({
  command,
  requestPath,
  requestId,
  expectedRequestId,
  runCli,
  delay = (milliseconds) =>
    new Promise((resolve) => setTimeout(resolve, milliseconds)),
  pollIntervalMs = 1000,
  maxPolls = 300,
}) => {
  exactText(requestPath, "requestPath");
  exactIdentity(requestId, "requestId");
  let submitResult;
  try {
    submitResult = await runCli([command, requestPath]);
  } catch (error) {
    if (error instanceof Error) {
      error.submissionOutcome = "unknown";
      error.submissionRequestId = requestId;
    }
    throw error;
  }
  let accepted;
  try {
    accepted = validateJob(submitResult, expectedRequestId, "CLI submit");
  } catch (error) {
    if (error instanceof Error) {
      error.submissionOutcome = "unknown";
      error.submissionRequestId = requestId;
      error.submissionResponse = submitResult;
    }
    throw error;
  }
  const terminal = new Set(["succeeded", "failed", "cancelled", "expired"]);
  const unresolved = new Set(["preparing", "queued", "running", "sending"]);
  let current = accepted;
  for (let poll = 0; !terminal.has(current.state); poll++) {
    if (current.state === "needs_reconciliation") {
      const error = new Error(
        `Accepted job ${current.id} needs reconciliation; it will not be resubmitted`
      );
      error.acceptedJob = current;
      throw error;
    }
    if (!unresolved.has(current.state)) {
      const error = new Error(
        `Accepted job ${current.id} has unknown state ${current.state}`
      );
      error.acceptedJob = current;
      throw error;
    }
    if (poll >= maxPolls) {
      const error = new Error(
        `Accepted job ${current.id} is unresolved; it will not be resubmitted`
      );
      error.acceptedJob = current;
      throw error;
    }
    await delay(pollIntervalMs);
    let response;
    try {
      response = await runCli(["get", accepted.requestId]);
    } catch (error) {
      if (error instanceof Error) error.acceptedJob = current;
      throw error;
    }
    try {
      current = validateJob(response, accepted.requestId, "CLI get");
    } catch (error) {
      if (error instanceof Error) {
        error.acceptedJob = current;
        error.getResponse = response;
      }
      throw error;
    }
    if (
      current.id !== accepted.id ||
      current.sourceHash !== accepted.sourceHash
    ) {
      const error = new Error(
        "CLI get changed the accepted job identity or source hash"
      );
      error.acceptedJob = current;
      throw error;
    }
  }
  if (current.state !== "succeeded") {
    const message =
      object(current.error) && typeof current.error.message === "string"
        ? `: ${current.error.message}`
        : "";
    const error = new Error(
      `Accepted job ${current.id} ended ${current.state}${message}; it will not be resubmitted`
    );
    error.acceptedJob = current;
    throw error;
  }
  return current;
};

/** Submit exactly once through the public fs-cli cad command; only `get` polls. */
export const runAcceptedCad = ({
  requestPath,
  requestId,
  runCli,
  clientId = defaultClientId(),
  ...options
}) =>
  runAccepted({
    command: "cad",
    requestPath,
    requestId,
    expectedRequestId: hostOperationRequestId(clientId, requestId),
    runCli,
    ...options,
  });

/** Submit an SDK fixture template exactly once through the public CLI. */
export const runAcceptedExecute = ({
  requestPath,
  requestId,
  runCli,
  ...options
}) =>
  runAccepted({
    command: "execute",
    requestPath,
    requestId,
    expectedRequestId: requestId,
    runCli,
    ...options,
  });

const hasEmbeddedSource = (value) => {
  if (Array.isArray(value)) return value.some(hasEmbeddedSource);
  if (!object(value)) return false;
  return Object.entries(value).some(
    ([key, child]) =>
      /^(code|python|sourcecode|sourcebytes)$/i.test(key) ||
      hasEmbeddedSource(child)
  );
};

/** Prove the exact source-free caller frame and actual Native RPC for one job. */
export const verifyActualWireCapture = ({
  directory,
  request,
  acceptedJob,
}) => {
  const root = path.resolve(exactText(directory, "wire directory"));
  const sourceFreeRequest = request;
  if (
    !object(sourceFreeRequest) ||
    sourceFreeRequest.operation !== "model.derive" ||
    hasEmbeddedSource(sourceFreeRequest)
  )
    throw new Error("Expected source-free model.derive Caller input");
  if (
    !object(acceptedJob) ||
    typeof acceptedJob.id !== "string" ||
    !acceptedJob.id.trim() ||
    acceptedJob.state !== "succeeded" ||
    typeof acceptedJob.requestId !== "string" ||
    !acceptedJob.requestId.startsWith("cad-checked:") ||
    typeof acceptedJob.sourceHash !== "string" ||
    !/^[a-f0-9]{64}$/.test(acceptedJob.sourceHash)
  )
    throw new Error("Expected a succeeded accepted model.derive job");
  const names = fs.readdirSync(root);
  const callerMatches = [];
  const rpcMatches = [];
  for (const name of names) {
    if (name.endsWith(".caller-ipc")) {
      const bytes = fs.readFileSync(path.join(root, name));
      const hash = digest(bytes);
      if (
        !name.startsWith(`${hash}-`) ||
        !bytes.toString("utf8").endsWith("\n")
      )
        throw new Error("Caller IPC evidence filename or frame hash changed");
      let frame;
      try {
        frame = JSON.parse(bytes.toString("utf8"));
      } catch {
        throw new Error("Caller IPC evidence is not a JSON frame");
      }
      if (
        hasExactKeys(frame, ["version", "method", "clientId", "input"]) &&
        frame.version === 1 &&
        frame.method === "cad-submit" &&
        sameJson(frame.input, sourceFreeRequest)
      ) {
        if (hasEmbeddedSource(frame))
          throw new Error(
            "Captured Caller IPC contains embedded Python source"
          );
        if (typeof frame.clientId !== "string" || !frame.clientId.trim())
          throw new Error("Captured Caller IPC has no client identity");
        callerMatches.push({
          filename: name,
          sha256: hash,
          clientId: frame.clientId,
        });
      }
    } else if (name.endsWith(".rpc.json")) {
      const bytes = fs.readFileSync(path.join(root, name));
      const hash = digest(bytes);
      if (name !== `${hash}.rpc.json`)
        throw new Error("Native RPC evidence filename or hash changed");
      let rpc;
      try {
        rpc = JSON.parse(bytes.toString("utf8"));
      } catch {
        throw new Error("Native RPC evidence is not JSON");
      }
      if (object(rpc) && rpc.id === acceptedJob.id) {
        if (
          !hasExactKeys(rpc, ["jsonrpc", "id", "method", "params"]) ||
          rpc.jsonrpc !== "2.0" ||
          rpc.method !== "tools/call" ||
          !hasExactKeys(rpc.params, ["name", "arguments"]) ||
          rpc.params.name !== "execute_python" ||
          !hasExactKeys(rpc.params.arguments, ["code", "persistent"]) ||
          typeof rpc.params.arguments.code !== "string" ||
          rpc.params.arguments.persistent !== false
        )
          throw new Error("Accepted job RPC is not execute_python");
        const code = rpc.params.arguments.code;
        if (!code.trim() || code.includes("__MODEL_DERIVE_FIXTURE_CONFIG__"))
          throw new Error(
            "Native RPC does not contain executable admitted code"
          );
        const pythonHash = digest(code);
        const pythonFilename = `${hash}.py`;
        const pythonPath = path.join(root, pythonFilename);
        if (!fs.existsSync(pythonPath))
          throw new Error("Native RPC has no paired actual Python capture");
        const pythonBytes = fs.readFileSync(pythonPath);
        if (
          pythonBytes.toString("utf8") !== code ||
          digest(pythonBytes) !== pythonHash
        )
          throw new Error("Captured Native Python bytes differ from the RPC");
        if (pythonHash !== acceptedJob.sourceHash)
          throw new Error(
            "Captured Native Python hash differs from the accepted job source hash"
          );
        rpcMatches.push({
          filename: name,
          pythonFilename,
          sha256: hash,
          pythonSha256: pythonHash,
        });
      }
    }
  }
  if (callerMatches.length !== 1)
    throw new Error(
      `Expected one exact Caller IPC frame for the request, found ${callerMatches.length}`
    );
  if (
    acceptedJob.requestId !==
    hostOperationRequestId(callerMatches[0].clientId, request.requestId)
  )
    throw new Error(
      "Accepted job request ID is not bound to the captured caller"
    );
  if (rpcMatches.length !== 1)
    throw new Error(
      `Expected one actual Native RPC for accepted job ${acceptedJob.id}, found ${rpcMatches.length}`
    );
  return {
    callerIpcFilename: callerMatches[0].filename,
    callerIpcSha256: callerMatches[0].sha256,
    nativeRpcFilename: rpcMatches[0].filename,
    nativeRpcSha256: rpcMatches[0].sha256,
    nativePythonFilename: rpcMatches[0].pythonFilename,
    nativePythonSha256: rpcMatches[0].pythonSha256,
    acceptedJobId: acceptedJob.id,
    acceptedRequestId: acceptedJob.requestId,
    acceptedSourceHash: acceptedJob.sourceHash,
  };
};

export const renderFixtureTemplate = (filename, config) => {
  const source = fs.readFileSync(path.join(here, filename), "utf8");
  const marker = "__MODEL_DERIVE_FIXTURE_CONFIG__";
  if (source.split(marker).length !== 2)
    throw new Error(`${filename} must contain exactly one config marker`);
  if (!object(config))
    throw new TypeError("Fixture template configuration must be an object");
  return source.replace(marker, pythonLiteral(config));
};

const writeNew = (filename, value) => {
  fs.writeFileSync(filename, `${JSON.stringify(value, null, 2)}\n`, {
    flag: "wx",
    mode: 0o600,
  });
  return filename;
};

const writePythonRequest = (evidenceRoot, requestId, code, document) => {
  const filename = path.join(evidenceRoot, `${requestId}.execute.json`);
  return writeNew(filename, {
    requestId,
    code,
    document,
    resultMode: "capture",
    activateDocument: false,
    documentBinding: "__swarm_document__",
  });
};

const writeCadRequest = (evidenceRoot, request) => {
  const filename = path.join(evidenceRoot, `${request.requestId}.cad.json`);
  return writeNew(filename, request);
};

const parseJobReceipt = (job, label) => {
  if (
    !object(job.result) ||
    job.result.kind !== "completed" ||
    !object(job.result.result) ||
    typeof job.result.result.stdout !== "string" ||
    typeof job.result.result.stderr !== "string"
  )
    throw new Error(`${label} has no completed captured stdout`);
  const text = job.result.result.stdout.trim();
  if (!text) throw new Error(`${label} printed no fixture receipt`);
  let value;
  try {
    value = JSON.parse(text);
  } catch {
    throw new Error(`${label} stdout is not one JSON fixture receipt`);
  }
  if (!object(value)) throw new Error(`${label} receipt must be an object`);
  return value;
};

const createPublicCli = ({
  runtimeRoot,
  cliPath,
  queueDirectory,
  wireDirectory,
}) => {
  const expectedCli = path.join(runtimeRoot, "dist/cli/index.js");
  if (fs.realpathSync(cliPath) !== fs.realpathSync(expectedCli))
    throw new Error(
      "CLI path must be the public entrypoint inside runtimeRoot"
    );
  return async (args) => {
    const child = spawn(
      process.execPath,
      [cliPath, ...args, "--directory", queueDirectory],
      {
        env: {
          ...process.env,
          FS_CLI_NO_AUTOSTART: "1",
          FS_CLI_TEST_WIRE_DIRECTORY: wireDirectory,
        },
        stdio: ["ignore", "pipe", "pipe"],
      }
    );
    const maxBytes = 16 * 1024 * 1024;
    let outputError;
    const collect = (target, chunk) => {
      if (Buffer.byteLength(target.value) + chunk.length > maxBytes) {
        outputError = new Error(
          "Public CLI output exceeded its evidence limit"
        );
        child.kill("SIGTERM");
        return;
      }
      target.value += chunk.toString("utf8");
    };
    const out = { value: "" };
    const err = { value: "" };
    child.stdout.on("data", (chunk) => collect(out, chunk));
    child.stderr.on("data", (chunk) => collect(err, chunk));
    const code = await new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        child.kill("SIGTERM");
        reject(
          new Error(
            "Public CLI timed out; an accepted request will not be resubmitted"
          )
        );
      }, 180_000);
      child.once("error", (error) => {
        clearTimeout(timer);
        reject(error);
      });
      child.once("close", (status, signal) => {
        clearTimeout(timer);
        if (signal)
          reject(
            new Error(
              `Public CLI stopped by ${signal}; an accepted request will not be resubmitted`
            )
          );
        else resolve(status);
      });
    });
    const stdout = out.value;
    const stderr = err.value;
    if (outputError) throw outputError;
    if (code !== 0)
      throw new Error(
        `Public CLI ${args[0]} failed (${code}): ${stderr.trim() || stdout.trim()}`
      );
    try {
      return JSON.parse(stdout);
    } catch {
      throw new Error(`Public CLI ${args[0]} did not return one JSON value`);
    }
  };
};

const requireDirectory = (directory, label, empty = false) => {
  const resolved = path.resolve(exactText(directory, label));
  const stat = fs.lstatSync(resolved);
  if (!stat.isDirectory() || stat.isSymbolicLink())
    throw new Error(`${label} must be an existing real directory`);
  if (stat.mode & 0o077)
    throw new Error(`${label} must not be accessible to group or other users`);
  if (empty && fs.readdirSync(resolved).length !== 0)
    throw new Error(`${label} must be empty for a unique capture run`);
  return resolved;
};

export const createRuntimeSnapshotGuard = (instanceId, generation) => {
  let lastObservedGeneration;
  return (snapshot) => {
    if (
      !object(snapshot) ||
      snapshot.instanceId !== instanceId ||
      !Number.isSafeInteger(snapshot.generation) ||
      (lastObservedGeneration === undefined
        ? snapshot.generation !== generation
        : snapshot.generation < lastObservedGeneration)
    )
      throw new Error(
        "Public broker instance or pinned generation sequence changed"
      );
    lastObservedGeneration = snapshot.generation;
  };
};

const validateRuntime = (grant) => {
  const runtime = grant.runtime;
  if (
    !hasExactKeys(runtime, [
      "root",
      "sourceBuildId",
      "instanceId",
      "generation",
      "queueDirectory",
    ])
  )
    throw new TypeError("grant.runtime has an invalid shape");
  const root = path.resolve(exactText(runtime.root, "runtime.root"));
  if (fs.realpathSync(root) !== root)
    throw new Error("runtime.root must be canonical");
  const expectedSourceBuildId = exactSha256(
    runtime.sourceBuildId,
    "runtime.sourceBuildId"
  );
  const sourceInventoryPin = grant.sourceInventory;
  if (!object(sourceInventoryPin))
    throw new TypeError("grant.sourceInventory is required");
  const expectedCommit = exactIdentity(
    sourceInventoryPin.commit,
    "sourceInventory.commit"
  );
  if (!/^[a-f0-9]{40}$/.test(expectedCommit))
    throw new TypeError("sourceInventory.commit must be a Git commit SHA");
  const sourceInventory = verifySourceInventory({
    root,
    pin: sourceInventoryPin,
    expectedCommit,
  });
  const require = createRequire(import.meta.url);
  const sourceModule = require(path.join(root, "dist/runtime/source.js"));
  const source = sourceModule.createSourceFence(root);
  source.assert();
  assertRuntimeSourceBuildId(expectedSourceBuildId, source.hash);
  const queueDirectory = path.resolve(
    exactText(runtime.queueDirectory, "runtime.queueDirectory")
  );
  const instanceId = exactIdentity(runtime.instanceId, "runtime.instanceId");
  const generation = runtime.generation;
  if (!Number.isSafeInteger(generation) || generation < 0)
    throw new TypeError("runtime.generation must be explicitly pinned");
  const assertSnapshot = createRuntimeSnapshotGuard(instanceId, generation);
  const assertSourcePin = () => {
    source.assert();
    if (source.hash !== expectedSourceBuildId)
      throw new Error(
        "Pinned runtime sourceBuildId changed during fixture run"
      );
    verifySourceInventory({
      root,
      pin: sourceInventoryPin,
      expectedCommit,
    });
  };
  return {
    root,
    sourceInventory,
    sourceBuildId: expectedSourceBuildId,
    instanceId,
    generation,
    queueDirectory,
    cliPath: path.join(root, "dist/cli/index.js"),
    assertSourcePin,
    assertSnapshot,
  };
};

const assertQueue = async (cli, runtime) => {
  runtime.assertSourcePin();
  const snapshot = await cli(["status"]);
  if (!object(snapshot))
    throw new Error(
      "Public broker status differs from the explicit runtime pin"
    );
  runtime.assertSnapshot(snapshot);
  if (
    snapshot.paused !== false ||
    snapshot.active !== null ||
    snapshot.unresolved !== 0
  )
    throw new Error("Pinned broker queue is not idle and dispatchable");
  return snapshot;
};

const recordEvent = (eventsPath, event) => {
  fs.appendFileSync(eventsPath, `${JSON.stringify(event)}\n`, { mode: 0o600 });
};

const runTracked = async ({ eventsPath, stage, variant, requestId, run }) => {
  try {
    const job = await run();
    recordEvent(eventsPath, { stage, variant, job });
    return job;
  } catch (error) {
    recordEvent(eventsPath, {
      stage: `${stage}-outcome-unknown`,
      variant,
      requestId,
      acceptedJob:
        object(error) && object(error.acceptedJob) ? error.acceptedJob : null,
      submissionResponse:
        object(error) && object(error.submissionResponse)
          ? error.submissionResponse
          : null,
      outcome:
        object(error) && typeof error.submissionOutcome === "string"
          ? error.submissionOutcome
          : "unresolved",
      message: error instanceof Error ? error.message : "Unknown CLI outcome",
    });
    throw error;
  }
};

const assertProvisioned = (
  provisioned,
  runId,
  { projectId, parentFolderId, parentFolderName }
) => {
  if (
    provisioned.schema !== "model-derive.fixture.provision.v1" ||
    provisioned.status !== "provisioned" ||
    !object(provisioned.folder) ||
    !object(provisioned.source) ||
    !object(provisioned.targets) ||
    !Array.isArray(provisioned.createdAssets) ||
    provisioned.createdAssets.length !== 5
  )
    throw new Error(
      `Fixture provisioning was not complete for ${runId}; no CAD method was submitted`
    );
  if (
    provisioned.folder.projectId !== projectId ||
    provisioned.folder.parentFolderId !== parentFolderId ||
    provisioned.folder.parentFolderName !== parentFolderName ||
    provisioned.folder.folderName !== `model-derive-${runId}` ||
    typeof provisioned.folder.folderId !== "string" ||
    !provisioned.folder.folderId
  )
    throw new Error("Provisioned fixture folder differs from the grant pins");
  const source = exactPin(provisioned.source, "provisioned source");
  if (
    typeof provisioned.source.bodyToken !== "string" ||
    !provisioned.source.bodyToken ||
    typeof provisioned.source.sourceExtrudeToken !== "string" ||
    !provisioned.source.sourceExtrudeToken ||
    !object(provisioned.source.geometryOracle) ||
    !object(provisioned.source.parameterOracle)
  )
    throw new Error("Provisioned source lacks actual SDK setup readback");
  const targetDefinitions = [
    ["geometryEnd", "target-geometry-end"],
    ["favoriteParameters", "target-favorite"],
    ["componentParameters", "target-component"],
    ["geometryBeforeFeature", "target-before"],
  ];
  const targetFileIds = new Set([source.fileId]);
  for (const [key, kind] of targetDefinitions) {
    const target = provisioned.targets[key];
    const pin = exactPin(target, `provisioned target ${key}`);
    if (targetFileIds.has(pin.fileId))
      throw new Error("Provisioning reused a source or target file");
    targetFileIds.add(pin.fileId);
    if (
      pin.name !== `${runId}-${kind}` ||
      !Number.isSafeInteger(target.timelineCountBefore) ||
      target.timelineCountBefore < 0
    )
      throw new Error(`${key} does not match the setup-owned target baseline`);
    if (key === "geometryBeforeFeature") {
      if (
        !object(target.anchorFeature) ||
        target.anchorFeature.kind !== "feature" ||
        typeof target.anchorFeature.token !== "string" ||
        !target.anchorFeature.token ||
        typeof target.anchorFeature.name !== "string" ||
        !target.anchorFeature.name
      )
        throw new Error(
          "Before-feature target lacks its actual protected anchor"
        );
    }
  }
  const expectedAssets = new Map([
    ["source", `${runId}-source`],
    ["target-geometry-end", `${runId}-target-geometry-end`],
    ["target-favorite", `${runId}-target-favorite`],
    ["target-component", `${runId}-target-component`],
    ["target-before", `${runId}-target-before`],
  ]);
  const assetFileIds = new Set();
  for (const asset of provisioned.createdAssets) {
    if (
      !object(asset) ||
      expectedAssets.get(asset.kind) !== asset.name ||
      typeof asset.creationId !== "string" ||
      !asset.creationId ||
      typeof asset.fileId !== "string" ||
      !asset.fileId ||
      !Number.isSafeInteger(asset.version) ||
      asset.version < 1
    )
      throw new Error("Provisioned asset ownership receipt is incomplete");
    assetFileIds.add(asset.fileId);
    expectedAssets.delete(asset.kind);
  }
  if (
    expectedAssets.size !== 0 ||
    targetFileIds.size !== 5 ||
    assetFileIds.size !== 5 ||
    [...targetFileIds].some((fileId) => !assetFileIds.has(fileId))
  )
    throw new Error(
      "Provisioned asset inventory does not contain five unique files"
    );
};

/** Future-grant E2E. This function is intentionally never invoked by offline tests. */
export const runFixture = async ({
  grant,
  evidenceDirectory,
  wireDirectory,
}) => {
  if (
    !object(grant) ||
    grant.schema !== "model-derive.fixture-grant.v2" ||
    grant.cleanupAuthorized !== true
  )
    throw new Error(
      "An explicit model-derive fixture grant with cleanupAuthorized=true is required"
    );
  const runtime = validateRuntime(grant);
  const evidenceRoot = path.resolve(
    exactText(evidenceDirectory, "evidenceDirectory")
  );
  fs.mkdirSync(evidenceRoot, { mode: 0o700 });
  if (fs.realpathSync(evidenceRoot) !== evidenceRoot)
    throw new Error("evidenceDirectory must be canonical");
  const captureRoot = requireDirectory(wireDirectory, "wireDirectory", true);
  if (captureRoot === evidenceRoot)
    throw new Error("wireDirectory and evidenceDirectory must be separate");
  const eventsPath = path.join(evidenceRoot, "events.jsonl");
  fs.writeFileSync(eventsPath, "", { flag: "wx", mode: 0o600 });
  const cli = createPublicCli({
    runtimeRoot: runtime.root,
    cliPath: runtime.cliPath,
    queueDirectory: runtime.queueDirectory,
    wireDirectory: captureRoot,
  });
  const runId = exactIdentity(grant.runId, "grant.runId");
  if (!/^[A-Za-z0-9._-]{1,128}$/.test(runId))
    throw new TypeError("grant.runId must be a safe unique identifier");
  const control = exactPin(grant.control, "grant.control");
  const provisionGrant = grant.provision;
  if (!object(provisionGrant))
    throw new TypeError("grant.provision is required");
  const projectId = exactIdentity(provisionGrant.projectId, "projectId");
  const parentFolderId = exactIdentity(
    provisionGrant.parentFolderId,
    "parentFolderId"
  );
  const parentFolderName = exactText(
    provisionGrant.parentFolderName,
    "parentFolderName"
  );
  const provisionConfig = {
    schemaVersion: 1,
    runId,
    projectId,
    parentFolderId,
    parentFolderName,
    control,
  };
  recordEvent(eventsPath, {
    stage: "source-identities-verified",
    sourceInventory: runtime.sourceInventory,
    sourceBuildId: runtime.sourceBuildId,
  });
  const initialSnapshot = await assertQueue(cli, runtime);
  recordEvent(eventsPath, {
    stage: "broker-runtime-initial",
    snapshot: initialSnapshot,
  });
  const provisionPath = writePythonRequest(
    evidenceRoot,
    `fixture-${runId}-provision`,
    renderFixtureTemplate("provision.py", provisionConfig),
    control
  );
  const provisionJob = await runTracked({
    eventsPath,
    stage: "provision",
    requestId: `fixture-${runId}-provision`,
    run: () =>
      runAcceptedExecute({
        requestPath: provisionPath,
        requestId: `fixture-${runId}-provision`,
        runCli: cli,
      }),
  });
  const provisioned = parseJobReceipt(provisionJob, "provision");
  assertProvisioned(provisioned, runId, {
    projectId,
    parentFolderId,
    parentFolderName,
  });
  recordEvent(eventsPath, { stage: "provision-receipt", receipt: provisioned });

  const targets = provisioned.targets;
  const source = provisioned.source;
  const targetPins = Object.fromEntries(
    Object.entries(targets).map(([key, target]) => [
      key,
      {
        ...exactPin(target, `targets.${key}`),
        timelineCountBefore: target.timelineCountBefore,
        ...(target.anchorFeature === null || target.anchorFeature === undefined
          ? {}
          : { anchorFeature: target.anchorFeature }),
      },
    ])
  );
  const cases = buildDeriveCases({
    runId,
    source,
    targets,
    bodyToken: source.bodyToken,
    anchorFeature: targets.geometryBeforeFeature.anchorFeature,
  });
  const featureRefs = {};
  const methodEvidence = [];

  for (const item of cases) {
    await assertQueue(cli, runtime);
    const target = targets[item.targetKey];
    const anchorFeature =
      item.variant === "geometry-before-feature" ? target.anchorFeature : null;
    const preflightConfig = {
      control,
      folder: provisioned.folder,
      source: exactPin(source, "source"),
      target: {
        ...exactPin(target, item.variant),
        timelineCountBefore: target.timelineCountBefore,
      },
      ...(anchorFeature === null ? {} : { anchorFeature }),
    };
    const preflightPath = writePythonRequest(
      evidenceRoot,
      `fixture-${runId}-${item.variant}-preflight`,
      renderFixtureTemplate("preflight.py", preflightConfig),
      control
    );
    const preflightJob = await runTracked({
      eventsPath,
      stage: "preflight",
      variant: item.variant,
      requestId: `fixture-${runId}-${item.variant}-preflight`,
      run: () =>
        runAcceptedExecute({
          requestPath: preflightPath,
          requestId: `fixture-${runId}-${item.variant}-preflight`,
          runCli: cli,
        }),
    });
    const preflight = parseJobReceipt(
      preflightJob,
      `${item.variant} preflight`
    );
    if (
      preflight.schema !== "model-derive.fixture.preflight.v1" ||
      preflight.status !== "ready"
    )
      throw new Error(`${item.variant} read-only preflight did not pass`);
    recordEvent(eventsPath, {
      stage: "preflight-receipt",
      variant: item.variant,
      receipt: preflight,
    });

    await assertQueue(cli, runtime);
    const requestPath = writeCadRequest(evidenceRoot, item.request);
    const job = await runTracked({
      eventsPath,
      stage: "derive",
      variant: item.variant,
      requestId: item.request.requestId,
      run: () =>
        runAcceptedCad({
          requestPath,
          requestId: item.request.requestId,
          runCli: cli,
        }),
    });
    let wire;
    try {
      wire = verifyActualWireCapture({
        directory: captureRoot,
        request: item.request,
        acceptedJob: job,
      });
    } catch (error) {
      recordEvent(eventsPath, {
        stage: "wire-capture-verification-failed",
        variant: item.variant,
        acceptedJob: job,
        message: error instanceof Error ? error.message : "Wire capture failed",
      });
      throw error;
    }
    const methodReceipt = parseJobReceipt(job, item.variant);
    if (
      methodReceipt.status !== "created" ||
      methodReceipt.featureRef === null ||
      !object(methodReceipt.featureRef) ||
      methodReceipt.featureRef.kind !== "feature" ||
      typeof methodReceipt.featureRef.token !== "string" ||
      typeof methodReceipt.featureRef.name !== "string"
    )
      throw new Error(`${item.variant} model.derive result is not complete`);
    featureRefs[item.targetKey] = {
      kind: "feature",
      token: methodReceipt.featureRef.token,
      name: methodReceipt.featureRef.name,
    };
    recordEvent(eventsPath, {
      stage: "derive-receipt",
      variant: item.variant,
      methodReceipt,
      wire,
    });

    const expected = {
      geometryOracle: source.geometryOracle,
      parameterOracle: source.parameterOracle,
      targetTimelineCountBefore: target.timelineCountBefore,
    };
    const readbackConfig = {
      control,
      source: exactPin(source, "source"),
      target: {
        ...exactPin(target, item.variant),
        timelineCountBefore: target.timelineCountBefore,
      },
      bodyToken: source.bodyToken,
      sourceExtrudeToken: source.sourceExtrudeToken,
      featureRef: featureRefs[item.targetKey],
      variant: item.variant,
      expected,
      ...(anchorFeature === null ? {} : { anchorFeature }),
    };
    await assertQueue(cli, runtime);
    const readbackPath = writePythonRequest(
      evidenceRoot,
      `fixture-${runId}-${item.variant}-readback`,
      renderFixtureTemplate("readback.py", readbackConfig),
      control
    );
    const readbackJob = await runTracked({
      eventsPath,
      stage: "readback",
      variant: item.variant,
      requestId: `fixture-${runId}-${item.variant}-readback`,
      run: () =>
        runAcceptedExecute({
          requestPath: readbackPath,
          requestId: `fixture-${runId}-${item.variant}-readback`,
          runCli: cli,
        }),
    });
    const readback = parseJobReceipt(readbackJob, `${item.variant} readback`);
    if (
      readback.schema !== "model-derive.fixture.readback.v1" ||
      readback.status !== "verified" ||
      readback.variant !== item.variant
    )
      throw new Error(`${item.variant} independent readback did not pass`);
    recordEvent(eventsPath, {
      stage: "readback-receipt",
      variant: item.variant,
      receipt: readback,
    });
    methodEvidence.push({ variant: item.variant, job, wire, readback });
  }

  if (Object.keys(featureRefs).length !== 4)
    throw new Error(
      "Fixture feature readback is incomplete; cleanup was withheld"
    );
  await assertQueue(cli, runtime);
  const cleanupConfig = {
    control,
    folder: provisioned.folder,
    source: exactPin(source, "source"),
    targets: targetPins,
    featureRefs,
  };
  const cleanupPath = writePythonRequest(
    evidenceRoot,
    `fixture-${runId}-cleanup`,
    renderFixtureTemplate("cleanup.py", cleanupConfig),
    control
  );
  const cleanupJob = await runTracked({
    eventsPath,
    stage: "cleanup",
    requestId: `fixture-${runId}-cleanup`,
    run: () =>
      runAcceptedExecute({
        requestPath: cleanupPath,
        requestId: `fixture-${runId}-cleanup`,
        runCli: cli,
      }),
  });
  const cleanupReceipt = parseJobReceipt(cleanupJob, "cleanup");
  if (
    cleanupReceipt.schema !== "model-derive.fixture.cleanup.v1" ||
    cleanupReceipt.status !== "cleaned"
  )
    throw new Error("Owned fixture cleanup did not verify completion");
  recordEvent(eventsPath, {
    stage: "cleanup-receipt",
    receipt: cleanupReceipt,
  });

  const absenceConfig = {
    control,
    folder: provisioned.folder,
    source: exactPin(source, "source"),
    targets: targetPins,
  };
  await assertQueue(cli, runtime);
  const absencePath = writePythonRequest(
    evidenceRoot,
    `fixture-${runId}-absence`,
    renderFixtureTemplate("absence.py", absenceConfig),
    control
  );
  const absenceJob = await runTracked({
    eventsPath,
    stage: "absence",
    requestId: `fixture-${runId}-absence`,
    run: () =>
      runAcceptedExecute({
        requestPath: absencePath,
        requestId: `fixture-${runId}-absence`,
        runCli: cli,
      }),
  });
  const absenceReceipt = parseJobReceipt(
    absenceJob,
    "cleanup absence readback"
  );
  if (
    absenceReceipt.schema !== "model-derive.fixture.absence.v1" ||
    absenceReceipt.status !== "absent"
  )
    throw new Error("Owned fixture cleanup absence readback did not pass");
  const finalSnapshot = await assertQueue(cli, runtime);
  const summary = {
    schema: "model-derive.fixture-run.v1",
    status: "verified-and-cleaned",
    runId,
    runtime: {
      root: runtime.root,
      sourceBuildId: runtime.sourceBuildId,
      instanceId: runtime.instanceId,
      generation: runtime.generation,
      queueDirectory: runtime.queueDirectory,
    },
    sourceInventory: runtime.sourceInventory,
    evidenceDirectory: evidenceRoot,
    wireDirectory: captureRoot,
    provision: provisioned,
    methods: methodEvidence,
    cleanup: cleanupReceipt,
    absence: absenceReceipt,
    brokerInitial: initialSnapshot,
    brokerFinal: finalSnapshot,
  };
  recordEvent(eventsPath, {
    stage: "absence-receipt",
    job: absenceJob,
    receipt: absenceReceipt,
  });
  recordEvent(eventsPath, {
    stage: "broker-runtime-final",
    snapshot: finalSnapshot,
  });
  const summaryPath = path.join(evidenceRoot, "summary.json");
  fs.writeFileSync(summaryPath, `${JSON.stringify(summary, null, 2)}\n`, {
    flag: "wx",
    mode: 0o600,
  });
  return summary;
};

const usage = `Usage:
  node runner.mjs run --grant PATH --evidence-dir PATH --wire-dir PATH

The v2 grant must explicitly pin a canonical source-inventory manifest SHA and
commit, the distinct runtime sourceBuildId, broker instance and initial
generation, queue path, control document, project and parent folder.
The Native broker must already have been launched with
FS_CLI_TEST_WIRE_DIRECTORY pointing at the same empty --wire-dir. The runner
never starts a broker, retries a submit, selects a default folder, or uses SDK
access outside the public fs-cli path.
`;

const readOptions = (args) => {
  const options = {};
  for (let index = 0; index < args.length; index++) {
    const flag = args[index];
    if (!["--grant", "--evidence-dir", "--wire-dir"].includes(flag))
      throw new Error(`Unknown runner argument: ${flag}`);
    if (options[flag]) throw new Error(`Duplicate runner argument: ${flag}`);
    const value = args[++index];
    if (!value || value.startsWith("--"))
      throw new Error(`${flag} requires a path`);
    options[flag] = value;
  }
  for (const flag of ["--grant", "--evidence-dir", "--wire-dir"])
    if (!options[flag]) throw new Error(`${flag} is required`);
  return options;
};

if (
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  try {
    if (process.argv[2] !== "run") {
      process.stdout.write(usage);
      process.exitCode = process.argv[2] ? 1 : 0;
    } else {
      const options = readOptions(process.argv.slice(3));
      const grant = JSON.parse(fs.readFileSync(options["--grant"], "utf8"));
      const result = await runFixture({
        grant,
        evidenceDirectory: options["--evidence-dir"],
        wireDirectory: options["--wire-dir"],
      });
      process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
    }
  } catch (error) {
    process.stderr.write(
      `${error instanceof Error ? error.message : "Fixture runner failed"}\n`
    );
    process.exitCode = 1;
  }
}
