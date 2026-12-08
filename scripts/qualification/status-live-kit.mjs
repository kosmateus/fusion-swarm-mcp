#!/usr/bin/env node
import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const root = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../.."
);
const require = createRequire(import.meta.url);
const { createCadRuntime, loadCadMethodModules } = require(
  path.join(root, "dist/cad/compiler.js")
);
const { preparePinnedPython } = require(
  path.join(root, "dist/runtime/python.js")
);
const { createPythonAdmission } = require(
  path.join(root, "dist/python/index.js")
);

const setupSource = String.raw`
import adsk.core as core
import json

def identity(document: core.Document | None) -> dict[str, str] | None:
    if document is None:
        return None
    return {"name": document.name, "creationId": document.creationId}

app = core.Application.get()
active_before = identity(app.activeDocument)
fixture = app.documents.add(core.DocumentTypes.FusionDesignDocumentType)
if not fixture.isValid or not fixture.name or not fixture.creationId:
    raise RuntimeError("Owned status fixture has no exact document identity")
print(json.dumps({
    "fixture": identity(fixture),
    "fixtureModified": fixture.isModified,
    "activeBefore": active_before,
    "activeAfter": identity(app.activeDocument),
}, allow_nan=False))
`;

const oracleSource = String.raw`
from collections.abc import Callable
from typing import cast
import adsk.core as core
import adsk.fusion as fusion
import json

def _identity(document: core.Document | None) -> dict[str, str] | None:
    if document is None:
        return None
    return {"name": document.name, "creationId": document.creationId}

document = cast(core.Document, globals()["__swarm_document__"])
design_cast = cast(
    Callable[[object], fusion.Design | None],
    getattr(fusion.Design, "cast"),
)
design = design_cast(
    document.products.itemByProductType("DesignProductType")
)
if design is None:
    raise ValueError("Pinned fixture has no Fusion Design product")
if design.parentDocument != document:
    raise RuntimeError("SDK oracle design no longer belongs to its exact target")
root = design.rootComponent
components = design.allComponents
body_count = 0
sketch_count = 0
feature_count = 0
for index in range(components.count):
    component = components.item(index)
    body_count += component.bRepBodies.count
    sketch_count += component.sketches.count
    feature_count += component.features.count
timeline = design.timeline
if timeline.count != 0:
    raise RuntimeError("Owned empty fixture unexpectedly has timeline items")
parameters = design.allParameters
app = core.Application.get()
if design.parentDocument != document:
    raise RuntimeError("SDK oracle design target changed during readback")
print(json.dumps({
    "documentIdentity": {
        "name": document.name,
        "creationId": document.creationId,
    },
    "document": {"name": document.name, "isModified": document.isModified},
    "counts": {
        "componentDefinitions": components.count,
        "occurrences": root.allOccurrences.count,
        "bodyDefinitions": body_count,
        "sketchDefinitions": sketch_count,
        "featureDefinitions": feature_count,
        "parameters": parameters.count,
        "timelineItems": 0,
    },
    "issues": [],
    "observedHealth": "noReportedIssues",
    "active": _identity(app.activeDocument),
}, allow_nan=False))
`;

const renderCleanup = (fixture, expectedModified, expectedActive) => {
  const literals = {
    EXPECTED_NAME: JSON.stringify(fixture.name),
    EXPECTED_CREATION_ID: JSON.stringify(fixture.creationId),
    EXPECTED_MODIFIED: expectedModified ? "True" : "False",
    EXPECTED_ACTIVE: pythonLiteral(expectedActive),
  };
  return cleanupSource.replace(
    /\bEXPECTED_(?:NAME|CREATION_ID|MODIFIED|ACTIVE)\b/g,
    (placeholder) => literals[placeholder]
  );
};

const cleanupSource = String.raw`
import adsk.core as core
import json

def identity(document: core.Document | None) -> dict[str, str] | None:
    if document is None:
        return None
    return {"name": document.name, "creationId": document.creationId}

app = core.Application.get()
documents = app.documents
matches = [
    documents.item(index)
    for index in range(documents.count)
    if documents.item(index).isValid
    and documents.item(index).name == EXPECTED_NAME
    and documents.item(index).creationId == EXPECTED_CREATION_ID
]
if len(matches) != 1:
    raise RuntimeError("Owned status fixture identity is not unique")
fixture = matches[0]
if fixture.isModified != EXPECTED_MODIFIED:
    raise RuntimeError("Owned status fixture changed; refusing cleanup")
if identity(app.activeDocument) != EXPECTED_ACTIVE:
    raise RuntimeError("Active document changed; refusing fixture cleanup")
if not fixture.close(False):
    raise RuntimeError("Fusion refused to close the owned status fixture")
print(json.dumps({
    "closed": True,
    "fixture": {"name": EXPECTED_NAME, "creationId": EXPECTED_CREATION_ID},
    "activeAfterClose": identity(app.activeDocument),
}, allow_nan=False))
`;

const parseArgs = (args) => {
  const parsed = {};
  for (let index = 0; index < args.length; index += 1) {
    const argument = args[index];
    if (argument === "--check-only" || argument === "--confirm-live-status")
      parsed[argument.slice(2)] = true;
    else if (argument === "--directory" || argument === "--seed-creation-id") {
      const value = args[++index];
      if (!value || value.startsWith("--"))
        throw new Error(`${argument} requires a value`);
      parsed[argument.slice(2)] = value;
    } else if (argument === "--help") {
      parsed.help = true;
    } else {
      throw new Error(`Unknown argument: ${argument}`);
    }
  }
  return parsed;
};

const sha256 = (value) =>
  createHash("sha256").update(value, "utf8").digest("hex");
const sha256Bytes = (value) => createHash("sha256").update(value).digest("hex");
const pythonLiteral = (value) => {
  if (value === null) return "None";
  if (typeof value === "string") return JSON.stringify(value);
  if (typeof value === "boolean") return value ? "True" : "False";
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  if (Array.isArray(value)) return `[${value.map(pythonLiteral).join(", ")}]`;
  if (typeof value === "object")
    return `{${Object.entries(value)
      .map(([key, item]) => `${JSON.stringify(key)}: ${pythonLiteral(item)}`)
      .join(", ")}}`;
  throw new TypeError("Unsupported Python literal in guarded cleanup");
};

const makeStatusCandidate = (document) => {
  const methods = loadCadMethodModules(path.join(root, "dist/cad/methods"));
  const prepared = createCadRuntime({ sourceRoot: root, methods }).prepare({
    operation: "status",
    data: {},
    document,
    requestId: "status-live-payload-proof",
  });
  const wire = preparePinnedPython(
    prepared.request.code,
    prepared.request.document,
    prepared.request.resultMode,
    prepared.request.activateDocument,
    prepared.request.documentBinding
  );
  return { prepared, wire };
};

const makeDirectWire = (
  code,
  document,
  activateDocument = false,
  bindDocument = true
) =>
  preparePinnedPython(
    code,
    document,
    "capture",
    activateDocument,
    bindDocument ? "__swarm_document__" : undefined
  );

const admit = async (admission, code, label) => {
  try {
    await admission.check(admission.prepare(code));
  } catch (error) {
    const report = error?.pythonCheck ?? error?.report;
    throw new Error(
      `Strict admission failed for ${label}: ${JSON.stringify({
        status: report?.status,
        reasons: report?.reasons,
        diagnostics: report?.diagnostics,
      })}`,
      { cause: error }
    );
  }
};

const checkOnly = async () => {
  const admission = createPythonAdmission({
    typingRoot: path.join(root, "runtime/python/typing"),
  });
  const pin = {
    name: "Status qualification check fixture",
    creationId: "status-qualification-check-only",
  };
  const { prepared, wire } = makeStatusCandidate(pin);
  for (const unnecessary of [
    "_cad_root_history_health_passed",
    "_cad_root_history_health_report",
    "_history_recompute",
    "_assembly_history",
    "_cad_document_target",
    "_cad_document_pin_",
    "_CadPin",
    "Design.computeAll",
    "_cad_parameter_info",
    "boundingBox",
    "transform2",
    "unvisitedChildren",
  ]) {
    assert.ok(
      !prepared.request.code.includes(unnecessary),
      `Unexpected status caller code: ${unnecessary}`
    );
  }
  await admit(admission, prepared.request.code, "status caller");
  await admit(admission, wire.code, "status Native wire");
  await admit(
    admission,
    makeDirectWire(setupSource, pin).code,
    "fixture setup"
  );
  await admit(admission, makeDirectWire(oracleSource, pin).code, "SDK oracle");
  const cleanup = renderCleanup(pin, false, null);
  await admit(
    admission,
    makeDirectWire(cleanup, pin, false, false).code,
    "fixture cleanup"
  );
  process.stdout.write(
    JSON.stringify(
      {
        statusSourceHash: prepared.sourceHash,
        statusWireHash: wire.wireHash,
        statusCallerBytes: Buffer.byteLength(prepared.request.code),
        statusWireBytes: Buffer.byteLength(wire.code),
        strictAdmission: "pass",
        hostCalls: 0,
      },
      null,
      2
    ) + "\n"
  );
};

const usage = `Usage:
  node scripts/qualification/status-live-kit.mjs --check-only
  FMCAD_LIVE_STATUS_GRANT=1 node scripts/qualification/status-live-kit.mjs \\
    --confirm-live-status --directory PATH --seed-creation-id ID

The live route requires an approved SDK grant, explicit consent, and an
already-running canonical queue. It never starts or creates a broker/queue.
UNKNOWN is never replayed; an unresolved request leaves the owned fixture open
for manual reconciliation.`;

const isTerminal = (state) =>
  ["succeeded", "failed", "cancelled", "expired"].includes(state);

const waitForJob = async (client, clientId, lookupRequestId, submit) => {
  let job;
  try {
    job = await submit();
  } catch (error) {
    if (error?.code !== "IPC_OUTCOME_UNKNOWN") throw error;
    // The submit may have reached the broker. Read by its bound ID; never resubmit.
  }
  const requestId = job?.requestId ?? lookupRequestId;
  const deadline = Date.now() + 180_000;
  while (Date.now() < deadline) {
    if (job?.state === "needs_reconciliation")
      return { job, unknown: true, requestId };
    if (job && isTerminal(job.state)) return { job, unknown: false, requestId };
    await new Promise((resolve) => setTimeout(resolve, 750));
    try {
      job = await client.get(clientId, requestId);
    } catch {
      job = undefined;
    }
  }
  return { job, unknown: true, requestId };
};

const outputOf = (job) => {
  if (!job || job.state !== "succeeded")
    throw new Error(`Request did not succeed: ${job?.state ?? "UNKNOWN"}`);
  if (
    job.result === null ||
    typeof job.result !== "object" ||
    Array.isArray(job.result) ||
    typeof job.result.stdout !== "string" ||
    typeof job.result.stderr !== "string"
  )
    throw new Error("Successful request has no decoded output");
  if (job.result.stderr)
    throw new Error("Successful request unexpectedly wrote stderr");
  return job.result.stdout;
};

const writeJson = (filename, value) =>
  fs.writeFileSync(filename, JSON.stringify(value, null, 2) + "\n", {
    flag: "wx",
    mode: 0o600,
  });

const executePython = async ({
  admission,
  client,
  clientId,
  evidenceDirectory,
  requestId,
  code,
  document,
  activateDocument = false,
  bindDocument = true,
}) => {
  const wire = makeDirectWire(code, document, activateDocument, bindDocument);
  await admit(admission, wire.code, `direct execute_python ${requestId}`);
  const request = {
    requestId,
    code,
    document,
    resultMode: "capture",
    activateDocument,
    ...(bindDocument ? { documentBinding: "__swarm_document__" } : {}),
  };
  const requestPath = path.join(evidenceDirectory, `${requestId}.request.json`);
  writeJson(requestPath, request);
  const {
    job,
    unknown,
    requestId: lookupRequestId,
  } = await waitForJob(client, clientId, requestId, () =>
    client.submit(clientId, request)
  );
  if (unknown) return { job, unknown, requestId: lookupRequestId, wire };
  return {
    job,
    unknown: false,
    requestId: lookupRequestId,
    wire,
    stdout: outputOf(job),
  };
};

const summarizeIssue = (row) => ({
  index: row.index,
  path: row.path,
  name: row.name,
  healthState: row.healthState,
  state: row.state,
  message: row.message,
  rolledBack: row.rolledBack,
  ...(row.isGroup === true ? { isGroup: true } : {}),
});

const verifyCaptures = (
  captureDirectory,
  clientId,
  requestId,
  document,
  expectedWire,
  expectedSourceHash,
  expectedWireHash
) => {
  const callerFiles = fs
    .readdirSync(captureDirectory)
    .filter((name) => name.endsWith(".caller-ipc"));
  const frames = callerFiles.map((name) => ({
    name,
    frame: JSON.parse(
      fs.readFileSync(path.join(captureDirectory, name), "utf8")
    ),
  }));
  assert.ok(
    frames.every(({ frame }) =>
      ["discover-open-documents", "cad-submit"].includes(frame.method)
    ),
    "CallerIPC capture contains an unexpected method"
  );
  const statusFrames = frames.filter(
    ({ frame }) => frame.method === "cad-submit"
  );
  assert.equal(statusFrames.length, 1, "Expected exactly one cad-submit frame");
  const { name: callerFrame, frame } = statusFrames[0];
  const callerFrameBytes = fs.readFileSync(
    path.join(captureDirectory, callerFrame)
  );
  const callerIpcFrameHash = sha256Bytes(callerFrameBytes);
  assert.equal(
    callerFrame.slice(0, 64),
    callerIpcFrameHash,
    "CallerIPC filename digest does not match the captured frame"
  );
  assert.equal(frame.method, "cad-submit");
  assert.deepEqual(frame, {
    version: 1,
    method: "cad-submit",
    clientId,
    input: {
      requestId,
      operation: "status",
      data: {},
      document,
    },
  });
  assert.ok(
    !JSON.stringify(frame).includes(expectedWire),
    "CallerIPC must remain source-free"
  );

  const rpcFiles = fs
    .readdirSync(captureDirectory)
    .filter((name) => name.endsWith(".rpc.json"));
  const matches = rpcFiles.flatMap((name) => {
    const rpcBytes = fs.readFileSync(path.join(captureDirectory, name));
    const rpc = JSON.parse(rpcBytes.toString("utf8"));
    const args = rpc.params?.arguments;
    return rpc.params?.name === "execute_python" &&
      args?.persistent === false &&
      args?.code === expectedWire
      ? [{ name, rpc, rpcBytes }]
      : [];
  });
  assert.equal(matches.length, 1, "Expected one exact Native status RPC");
  const captureBase = matches[0].name.replace(/\.rpc\.json$/, "");
  const nativeCode = fs.readFileSync(
    path.join(captureDirectory, `${captureBase}.py`),
    "utf8"
  );
  assert.equal(nativeCode, expectedWire);
  const wireHash = sha256(nativeCode);
  assert.equal(wireHash, sha256(expectedWire));
  assert.equal(wireHash, expectedWireHash);
  assert.ok(nativeCode.includes(expectedSourceHash));
  return {
    callerFrame,
    callerIpcFrameHash,
    nativeRpc: `${captureBase}.rpc.json`,
    nativeRpcHash: sha256Bytes(matches[0].rpcBytes),
    nativePayload: `${captureBase}.py`,
    nativePayloadHash: wireHash,
  };
};

const runLive = async (options) => {
  if (process.env["FMCAD_LIVE_STATUS_GRANT"] !== "1")
    throw new Error("An explicit active SDK grant is required");
  if (!options["confirm-live-status"])
    throw new Error("Pass --confirm-live-status to create an owned fixture");
  if (!options.directory || !options["seed-creation-id"])
    throw new Error("--directory and --seed-creation-id are required");

  const directory = path.resolve(options.directory);
  const runId = randomUUID();
  const evidenceDirectory = fs.mkdtempSync(
    path.join("/tmp/opencode", `cad-status-live-${runId}-`)
  );
  liveEvidenceDirectory = evidenceDirectory;
  fs.chmodSync(evidenceDirectory, 0o700);
  const configuredCaptureDirectory = process.env["FS_CLI_TEST_WIRE_DIRECTORY"];
  if (!configuredCaptureDirectory)
    throw new Error(
      "Set FS_CLI_TEST_WIRE_DIRECTORY before starting the approved broker"
    );
  const captureDirectory = path.resolve(configuredCaptureDirectory);
  try {
    fs.mkdirSync(captureDirectory, { mode: 0o700 });
  } catch (error) {
    if (error?.code !== "EEXIST") throw error;
  }
  const captureStat = fs.lstatSync(captureDirectory);
  if (
    !captureStat.isDirectory() ||
    captureStat.isSymbolicLink() ||
    (captureStat.mode & 0o077) !== 0
  )
    throw new Error("Wire capture directory must be a private real directory");
  if (fs.readdirSync(captureDirectory).length !== 0)
    throw new Error(
      "Wire capture directory must be empty; it is never cleared"
    );
  const { createBrokerIpcClient, resolveBrokerIpcEndpoint } = require(
    path.join(root, "dist/ipc/index.js")
  );
  const { createCallerIpcCapture } = require(
    path.join(root, "dist/runtime/wire-capture.js")
  );
  const { hostOperationRequestId } = require(
    path.join(root, "dist/contracts.js")
  );
  const endpoint = resolveBrokerIpcEndpoint(directory);
  let endpointStat;
  try {
    endpointStat = fs.lstatSync(endpoint);
  } catch (error) {
    if (error?.code !== "ENOENT") throw error;
  }
  if (!endpointStat?.isSocket())
    throw new Error(
      "The supplied canonical queue has no existing broker socket; no broker will be started"
    );
  const client = createBrokerIpcClient(endpoint, {
    captureRequestFrame: createCallerIpcCapture(captureDirectory),
  });
  const clientId = `fs-cli:${process.getuid?.() ?? "local"}`;
  const admission = createPythonAdmission({
    typingRoot: path.join(root, "runtime/python/typing"),
  });
  let evidencePath = path.join(evidenceDirectory, "qualification.json");
  let fixture;
  let seedPin;
  let setupResult;
  let evidence;
  let mayCleanup = true;
  let cleanupResult;
  let cleanupAbsent = false;
  let unresolvedRequest;

  try {
    const discoveryId = `status-live-discovery-${runId}`;
    const discovered = await client.discoverOpenDocuments(
      clientId,
      discoveryId
    );
    writeJson(path.join(evidenceDirectory, "seed-discovery.json"), discovered);
    const documents = discovered?.documents;
    if (!Array.isArray(documents))
      throw new Error("Open-document discovery returned no document list");
    const seeds = documents.filter(
      (item) => item?.creationId === options["seed-creation-id"]
    );
    if (seeds.length !== 1)
      throw new Error("Seed document identity is missing or ambiguous");
    const seed = seeds[0];
    seedPin = { name: seed.name, creationId: seed.creationId };

    const setupId = `status-live-setup-${runId}`;
    const setup = await executePython({
      admission,
      client,
      clientId,
      evidenceDirectory,
      requestId: setupId,
      code: setupSource,
      document: seedPin,
    });
    if (setup.unknown) {
      mayCleanup = false;
      unresolvedRequest = setup.requestId;
      writeJson(path.join(evidenceDirectory, "unknown-setup.json"), {
        requestId: setup.requestId,
        inputRequestId: setupId,
        job: setup.job ?? null,
      });
      throw new Error("Fixture setup is UNKNOWN; it was not replayed");
    }
    setupResult = JSON.parse(setup.stdout);
    fixture = setupResult.fixture;
    if (
      !fixture ||
      typeof fixture.name !== "string" ||
      typeof fixture.creationId !== "string" ||
      !fixture.name ||
      !fixture.creationId
    )
      throw new Error("Fixture setup did not return an exact owned identity");
    writeJson(path.join(evidenceDirectory, "fixture.json"), {
      runId,
      seed: seedPin,
      fixture,
      fixtureModified: setupResult.fixtureModified,
      activeBefore: setupResult.activeBefore,
      activeAfter: setupResult.activeAfter,
      setupRequestId: setupId,
    });

    const { prepared, wire } = makeStatusCandidate(fixture);
    await admit(admission, prepared.request.code, "status caller");
    await admit(admission, wire.code, "status Native wire");
    writeJson(path.join(evidenceDirectory, "status-candidate.json"), {
      sourceHash: prepared.sourceHash,
      sourceBytes: Buffer.byteLength(prepared.request.code),
      wireHash: wire.wireHash,
      wireBytes: Buffer.byteLength(wire.code),
    });
    const statusId = `status-live-operation-${runId}`;
    const operation = {
      requestId: statusId,
      operation: "status",
      data: {},
      document: fixture,
    };
    const operationPath = path.join(
      evidenceDirectory,
      `${statusId}.operation.json`
    );
    writeJson(operationPath, operation);
    const statusJob = await waitForJob(
      client,
      clientId,
      hostOperationRequestId(clientId, statusId),
      () => client.submitOperation(clientId, operation)
    );
    if (statusJob.unknown) {
      mayCleanup = false;
      unresolvedRequest = statusJob.requestId;
      writeJson(path.join(evidenceDirectory, "unknown-status.json"), {
        requestId: statusJob.requestId,
        inputRequestId: statusId,
        job: statusJob.job ?? null,
      });
      throw new Error("status request is UNKNOWN; it was not replayed");
    }
    writeJson(path.join(evidenceDirectory, "status-job.json"), statusJob.job);
    if (statusJob.job?.state !== "succeeded")
      throw new Error(`status request failed: ${statusJob.job?.state}`);
    assert.equal(statusJob.job.sourceHash, prepared.sourceHash);
    const report = JSON.parse(outputOf(statusJob.job));
    writeJson(path.join(evidenceDirectory, "status-result.json"), report);

    const oracleId = `status-live-oracle-${runId}`;
    const oracle = await executePython({
      admission,
      client,
      clientId,
      evidenceDirectory,
      requestId: oracleId,
      code: oracleSource,
      document: fixture,
    });
    if (oracle.unknown) {
      mayCleanup = false;
      unresolvedRequest = oracle.requestId;
      writeJson(path.join(evidenceDirectory, "unknown-oracle.json"), {
        requestId: oracle.requestId,
        inputRequestId: oracleId,
        job: oracle.job ?? null,
      });
      throw new Error("SDK oracle is UNKNOWN; it was not replayed");
    }
    writeJson(path.join(evidenceDirectory, "oracle-job.json"), oracle.job);
    const expected = JSON.parse(oracle.stdout);
    writeJson(path.join(evidenceDirectory, "oracle-result.json"), expected);
    assert.deepEqual(expected.documentIdentity, fixture);
    assert.deepEqual(report.document, expected.document);
    assert.deepEqual(report.counts, expected.counts);
    assert.deepEqual(report.issues.map(summarizeIssue), expected.issues);
    assert.equal(report.observedHealth, expected.observedHealth);
    assert.equal(report.acceptance, "notEvaluated");
    assert.deepEqual(report.limitations, [
      "Pure observation; no activation or recompute. Cached health may be stale.",
      "Definition counts are not assembly instance quantities. Snapshot is not full topology or a geometry equivalence proof.",
    ]);
    assert.deepEqual(expected.active, setupResult.activeAfter);
    assert.equal(expected.document.isModified, setupResult.fixtureModified);

    const captureEvidence = verifyCaptures(
      captureDirectory,
      clientId,
      statusId,
      fixture,
      wire.code,
      prepared.sourceHash,
      wire.wireHash
    );
    evidence = {
      runId,
      seed: seedPin,
      fixture,
      captureDirectory,
      requestId: statusJob.requestId,
      inputRequestId: statusId,
      sourceHash: prepared.sourceHash,
      sourceBytes: Buffer.byteLength(prepared.request.code),
      callerIpcFrameHash: captureEvidence.callerIpcFrameHash,
      nativeRpcHash: captureEvidence.nativeRpcHash,
      nativePayloadHash: captureEvidence.nativePayloadHash,
      nativePayloadBytes: Buffer.byteLength(wire.code),
      result: report,
      independentOracle: expected,
      captures: captureEvidence,
      cleanup: "pending",
    };
    writeJson(evidencePath, evidence);
  } finally {
    if (fixture && mayCleanup) {
      const cleanupCode = renderCleanup(
        fixture,
        setupResult.fixtureModified,
        setupResult.activeAfter
      );
      try {
        const cleanupId = `status-live-cleanup-${runId}`;
        const cleanup = await executePython({
          admission,
          client,
          clientId,
          evidenceDirectory,
          requestId: cleanupId,
          code: cleanupCode,
          document: seedPin,
          bindDocument: false,
        });
        if (cleanup.unknown) {
          unresolvedRequest = cleanup.requestId;
          writeJson(path.join(evidenceDirectory, "unknown-cleanup.json"), {
            requestId: cleanup.requestId,
            inputRequestId: cleanupId,
            job: cleanup.job ?? null,
          });
        } else {
          writeJson(
            path.join(evidenceDirectory, "cleanup-job.json"),
            cleanup.job
          );
          cleanupResult = JSON.parse(cleanup.stdout);
          writeJson(
            path.join(evidenceDirectory, "cleanup-result.json"),
            cleanupResult
          );
          assert.equal(cleanupResult.closed, true);
          assert.deepEqual(
            cleanupResult.activeAfterClose,
            setupResult.activeBefore,
            "Cleanup did not restore the pre-fixture active document"
          );
          const absent = await client.discoverOpenDocuments(
            clientId,
            `status-live-absence-${runId}`
          );
          writeJson(
            path.join(evidenceDirectory, "absence-readback.json"),
            absent
          );
          assert.ok(
            !absent.documents?.some(
              (item) => item?.creationId === fixture.creationId
            ),
            "Owned fixture remains open after cleanup"
          );
          cleanupAbsent = true;
        }
      } catch (error) {
        process.stderr.write(
          `Guarded cleanup did not complete: ${
            error instanceof Error ? error.message : String(error)
          }\n`
        );
      }
    }
  }

  if (evidencePath && evidence) {
    evidence = {
      ...evidence,
      cleanup: cleanupResult ?? (mayCleanup ? "failed" : "deferred"),
      cleanupAbsent,
      unresolvedRequest,
    };
    fs.writeFileSync(evidencePath, JSON.stringify(evidence, null, 2) + "\n", {
      mode: 0o600,
    });
  }
  const livePass = Boolean(cleanupResult && cleanupAbsent);
  process.stdout.write(
    JSON.stringify(
      {
        evidenceDirectory,
        fixture,
        unresolvedRequest,
        cleanup: cleanupResult ?? (fixture && !mayCleanup ? "deferred" : null),
        status: unresolvedRequest
          ? "UNKNOWN"
          : livePass
            ? "live-readback-pass"
            : "live-check-failed",
      },
      null,
      2
    ) + "\n"
  );
  if (!livePass) process.exitCode = 1;
};

let liveEvidenceDirectory;
try {
  const options = parseArgs(process.argv.slice(2));
  if (options.help) {
    process.stdout.write(usage + "\n");
  } else if (options["check-only"]) {
    await checkOnly();
  } else {
    await runLive(options);
  }
} catch (error) {
  process.stderr.write(
    `${error instanceof Error ? error.message : String(error)}\n${usage}\n`
  );
  if (liveEvidenceDirectory)
    process.stderr.write(`Evidence: ${liveEvidenceDirectory}\n`);
  process.exitCode = 1;
}
