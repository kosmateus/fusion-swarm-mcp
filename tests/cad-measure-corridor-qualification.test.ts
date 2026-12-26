import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import test from "node:test";
import { createCadRuntime } from "../src/cad";
import { cadMethod } from "../src/cad/methods/measure-corridor";
import type { DocumentPin, JsonValue } from "../src/contracts";
import { decodeExecuteRequest } from "../src/contracts";
import { decodeBrokerIpcRequest } from "../src/ipc/protocol";
import { createPythonAdmission } from "../src/python";
import { preparePinnedPython } from "../src/runtime/python";

const sourceRoot = process.cwd();
const document: DocumentPin = {
  name: "Measure corridor offline fixture",
  creationId: "measure-corridor-offline",
};
const offlineOwnerId = "offline-test-only:measure-corridor-176";
const sha256 = (value: string): string =>
  createHash("sha256").update(value, "utf8").digest("hex");
const gitBlob = (path: string): string => {
  const contents = readFileSync(resolve(sourceRoot, path));
  return createHash("sha1")
    .update(`blob ${contents.length}\0`)
    .update(contents)
    .digest("hex");
};
const oracle = JSON.parse(
  readFileSync(
    resolve(sourceRoot, "tests/fixtures/measure-corridor/oracle.json"),
    "utf8"
  )
) as {
  readonly sourceCommit: string;
  readonly sourceContract: {
    readonly sourceDerivedMinimalExample: { readonly input: JsonValue };
  };
  readonly cases: Readonly<Record<string, { readonly input: JsonValue }>>;
};
const payloadEvidence = JSON.parse(
  readFileSync(
    resolve(
      sourceRoot,
      "tests/fixtures/measure-corridor/payload-evidence.json"
    ),
    "utf8"
  )
) as {
  readonly qualification: string;
  readonly baseCommit: string;
  readonly methodSourceBlobs: Readonly<Record<string, string | null>>;
  readonly offlineFixture: {
    readonly name: string;
    readonly creationId: string;
    readonly ownerId: string;
    readonly saved: boolean;
    readonly fileId: string | null;
    readonly isLiveFusionDocument: boolean;
  };
  readonly sdkDefinitions: {
    readonly repositoryCommit: string;
    readonly snapshotSha256: string;
  };
  readonly variants: Readonly<
    Record<
      string,
      {
        readonly callerSha256: string;
        readonly callerBytes: number;
        readonly typePreludeSha256: string;
        readonly nativeWireSha256: string;
        readonly nativeBytes: number;
        readonly rpcFrameSha256: string;
        readonly rpcFrameBytes: number;
        readonly strictAdmission: string;
      } | null
    >
  >;
  readonly rootGrant: {
    readonly status: string;
    readonly pending: boolean;
    readonly issued: boolean;
    readonly binding: unknown;
    readonly grantDigest: unknown;
    readonly requiredFor: readonly string[];
  };
  readonly liveFusionExecution: {
    readonly status: string;
    readonly pending: boolean;
    readonly performed: boolean;
    readonly requestId: unknown;
    readonly receipt: unknown;
    readonly sourceHash: unknown;
    readonly runtimeHash: unknown;
    readonly payloadHash: unknown;
  };
  readonly liveExactTargetReadback: {
    readonly status: string;
    readonly pending: boolean;
    readonly performed: boolean;
    readonly targetIdentity: unknown;
    readonly readback: unknown;
  };
  readonly liveFixtureCleanup: {
    readonly status: string;
    readonly pending: boolean;
    readonly performed: boolean;
    readonly targetIdentity: unknown;
    readonly cleanupReceipt: unknown;
  };
};

const variants: Readonly<Record<string, JsonValue>> = {
  noObstacles: {
    path: [
      ["0 mm", "0 mm", "0 mm"],
      ["20 mm", "0 mm", "0 mm"],
    ],
    radius: "2 mm",
  },
  obstacles: oracle.cases["clearance"]!.input,
  sectionsOnly: {
    path: [
      ["0 mm", "0 mm", "0 mm"],
      ["20 mm", "0 mm", "0 mm"],
    ],
    radius: "2 mm",
    sections: [{ station: "10 mm" }],
  },
  minimumWithoutObstacles: {
    path: [
      ["0 mm", "0 mm", "0 mm"],
      ["20 mm", "0 mm", "0 mm"],
    ],
    radius: "2 mm",
    minimumClearance: "1.5 mm",
  },
  obstaclesAndSections: oracle.cases["sections"]!.input,
  sourceConflictMinimal:
    oracle.sourceContract.sourceDerivedMinimalExample.input,
};

test("offline qualification evidence is pinned and leaves every live proof pending", () => {
  assert.equal(oracle.sourceCommit, "d4d5b6d127a89b9b05b325f235b4a56e478176ab");
  assert.equal(payloadEvidence.qualification, "NOT_QUALIFIED");
  assert.equal(
    payloadEvidence.baseCommit,
    "13a03f82cf8d9f67c7569f8292488accfc98b34a"
  );
  assert.deepEqual(payloadEvidence.offlineFixture, {
    name: document.name,
    creationId: document.creationId,
    ownerId: offlineOwnerId,
    saved: false,
    fileId: null,
    isLiveFusionDocument: false,
  });
  assert.equal(
    payloadEvidence.sdkDefinitions.repositoryCommit,
    "07814d19ac63bb3ff0d55e3d35517cf3a71bad8c"
  );
  for (const [path, expected] of Object.entries(
    payloadEvidence.methodSourceBlobs
  )) {
    assert.ok(expected);
    assert.equal(gitBlob(path), expected);
  }
  assert.deepEqual(payloadEvidence.rootGrant, {
    status: "pending",
    pending: true,
    issued: false,
    binding: null,
    grantDigest: null,
    requiredFor: [
      "liveFusionExecution",
      "liveExactTargetReadback",
      "liveFixtureCleanup",
      "sequentialReviews",
      "masterIntegration",
    ],
  });
  assert.deepEqual(payloadEvidence.liveFusionExecution, {
    status: "not-run",
    pending: true,
    performed: false,
    requestId: null,
    receipt: null,
    sourceHash: null,
    runtimeHash: null,
    payloadHash: null,
  });
  assert.deepEqual(payloadEvidence.liveExactTargetReadback, {
    status: "not-run",
    pending: true,
    performed: false,
    targetIdentity: null,
    readback: null,
  });
  assert.deepEqual(payloadEvidence.liveFixtureCleanup, {
    status: "not-run",
    pending: true,
    performed: false,
    targetIdentity: null,
    cleanupReceipt: null,
  });
});

test("offline Caller, Native wrapper, and submit RPC captures bind exact bytes for each input shape", async () => {
  const runtime = createCadRuntime({
    sourceRoot,
    methods: [cadMethod],
    detachTypeCheckSources: true,
  });
  const admission = createPythonAdmission({
    typingRoot: resolve(sourceRoot, "runtime/python/typing"),
    pythonExecutable: process.env["FMCAD_PYTHON"] ?? "python3",
  });
  const clientId = "measure-corridor-offline-client";

  for (const [variant, data] of Object.entries(variants)) {
    const requestId = `measure-corridor-offline-${variant}`;
    const prepared = runtime.prepare({
      operation: "measure.corridor",
      data,
      document,
      requestId,
    });
    assert.ok(
      prepared.typeCheckPrelude,
      `${variant}: missing offline typing prelude`
    );
    assert.equal(prepared.request.documentBinding, "__swarm_document__");
    assert.equal(prepared.request.activateDocument, false);
    assert.equal(prepared.request.resultMode, "none");
    assert.equal(prepared.request.code, prepared.artifact.script);
    assert.equal(prepared.sourceHash, sha256(prepared.request.code));
    const dataObject: Readonly<Record<string, JsonValue>> =
      data !== null && typeof data === "object" && !Array.isArray(data)
        ? (data as Readonly<Record<string, JsonValue>>)
        : {};
    const hasObstacles =
      Array.isArray(dataObject["obstacles"]) &&
      dataObject["obstacles"].length > 0;
    const hasSections =
      Array.isArray(dataObject["sections"]) &&
      dataObject["sections"].length > 0;
    assert.equal(
      prepared.request.code.includes("for obstacle in "),
      hasObstacles,
      `${variant}: obstacle input must remain accepted and select its closure`
    );
    assert.equal(
      prepared.request.code.includes("for section_value in "),
      hasSections,
      `${variant}: sections select only their input-specific closure`
    );
    assert.doesNotMatch(
      prepared.request.code,
      /if TYPE_CHECKING:|class _MeasureCorridorUnitsManager|from collections\.abc import (?:Callable|Sequence) as _measure_corridor_/
    );

    const typedRequest = decodeExecuteRequest(prepared.request);
    assert.equal(typedRequest.requestId, requestId);
    assert.deepEqual(typedRequest.document, document);
    assert.equal(typedRequest.code, prepared.request.code);

    const native = preparePinnedPython(
      typedRequest.code,
      typedRequest.document,
      typedRequest.resultMode,
      typedRequest.activateDocument,
      typedRequest.documentBinding,
      [],
      prepared.typeCheckPrelude
    );
    assert.equal(native.sourceHash, prepared.sourceHash);
    assert.equal(native.wireHash, sha256(native.code));
    assert.ok(native.code.includes(JSON.stringify(typedRequest.code)));
    assert.match(native.code, /_swarm_assert_target\(\)/);
    assert.match(native.code, /"swarmSourceHash":/);
    assert.match(native.code, /"returnValue": None/);
    assert.doesNotMatch(
      native.code,
      /cloudSave|saveAs|documents\.(?:add|remove)|\.close\s*\(/
    );

    const rpcFrame = `${JSON.stringify({
      version: 1,
      method: "submit",
      clientId,
      input: typedRequest,
    })}\n`;
    const decodedRpc = decodeBrokerIpcRequest(JSON.parse(rpcFrame));
    assert.equal(decodedRpc.method, "submit");
    if (decodedRpc.method !== "submit")
      throw new Error("expected offline submit RPC capture");
    assert.equal(decodedRpc.clientId, clientId);
    assert.equal(decodedRpc.input.requestId, requestId);
    assert.deepEqual(decodedRpc.input.document, document);
    assert.equal(decodedRpc.input.code, typedRequest.code);
    assert.equal(sha256(decodedRpc.input.code), native.sourceHash);
    assert.equal("grantDigest" in decodedRpc, false);
    assert.equal(payloadEvidence.rootGrant.issued, false);

    const checked = await admission.check(
      admission.prepare(native.admissionCode)
    );
    assert.equal(
      checked.report.status,
      "passed",
      JSON.stringify(checked.report)
    );
    assert.equal(
      checked.report.provenance.definitionsHash,
      payloadEvidence.sdkDefinitions.snapshotSha256
    );
    const actual = {
      callerSha256: sha256(typedRequest.code),
      callerBytes: Buffer.byteLength(typedRequest.code, "utf8"),
      typePreludeSha256: sha256(prepared.typeCheckPrelude),
      nativeWireSha256: sha256(native.code),
      nativeBytes: Buffer.byteLength(native.code, "utf8"),
      rpcFrameSha256: sha256(rpcFrame),
      rpcFrameBytes: Buffer.byteLength(rpcFrame, "utf8"),
      strictAdmission: checked.report.status,
    };
    assert.deepEqual(actual, payloadEvidence.variants[variant], variant);
  }
});
