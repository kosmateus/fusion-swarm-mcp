import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import test from "node:test";
import type { JsonValue, OperationRequest } from "../src/contracts";
import {
  createCadObservedBuildFence,
  loadPackagedCadMethodModules,
} from "../src/cad";
import type {
  CadObservedRoot,
  CadObservedStep,
} from "../src/cad/observed-advance";
import { decodeBrokerIpcRequest } from "../src/ipc/protocol";
import { createNativeMcpClient } from "../src/native/mcp-client";
import { createPythonAdmission } from "../src/python";
import { preparePinnedPython } from "../src/runtime/python";
import type {
  ObjectValue,
  RequestOptions,
  Response,
  Server,
} from "../src/transport/contracts";

const sourceRoot = process.cwd();
const readJson = <T>(relativePath: string): T =>
  JSON.parse(readFileSync(resolve(sourceRoot, relativePath), "utf8")) as T;
type FixtureDocumentIdentity = {
  readonly name: string;
  readonly creationId: string;
};

const kit = readJson<{
  schemaVersion: number;
  operation: string;
  qualification: string;
  pending: boolean;
  executionBoundary: string;
  offlineEvidence: Record<string, string>;
  ownedFixture: {
    modelOnly: boolean;
    ownerId: string;
    document: FixtureDocumentIdentity;
    rootProduct: string;
    nativeGeometryRequired: boolean;
    saved: boolean;
    isLiveFusionDocument: boolean;
  };
  offlineLifecycle: Record<string, string | string[]>;
  liveLifecycle: Record<string, string>;
  publicCapture: {
    mode: string;
    operationFrameMethod: string;
    executeFrameMethod: string;
    nativeRpcMethod: string;
    nativeTool: string;
    persistent: boolean;
    hashAlgorithm: string;
  };
  futureLiveBinding: Record<string, string>;
  unknownOutcome: Record<string, string>;
  liveFusionExecution: string;
  exactTargetReadback: string;
  fixtureCleanup: string;
}>("tests/fixtures/measure-thickness-qualification-kit.json");

const input = readJson<{
  document: FixtureDocumentIdentity;
  data: JsonValue;
  aliases: Record<string, string | null>;
  offlineFixture: {
    ownerId: string;
    rootProduct: string;
    saved: boolean;
    isLiveFusionDocument: boolean;
    body: string;
    faces: readonly {
      name: string;
      originCm: readonly [number, number, number];
      normal: readonly [number, number, number];
    }[];
  };
  expectedOfflineMeasurement: Record<string, JsonValue>;
}>("tests/fixtures/measure-thickness-input.json");

const payloadEvidence = readJson<{
  qualification: string;
  baseCommit: string;
  methodSourceBlobs: Record<string, string>;
  sourceSelection: Record<string, number | string>;
  sdkDefinitions: {
    repositoryCommit: string;
    snapshotSha256: string;
  };
  offlineFixture: {
    path: string;
    documentName: string;
    creationId: string;
    isLiveFusionDocument: boolean;
  };
  variants: {
    named_faces_alias_absent: {
      callerSha256: string;
      callerBytes: number;
      decodedExecutableSha256: string;
      decodedExecutableBytes: number;
      nativeWireSha256: string;
      nativeBytes: number;
      typePreludeSha256: string;
      strictAdmission: string;
      checkerElapsedMsRecorded: number | string;
      publicIpc: Record<string, number | string>;
    };
  };
  rootGrant: {
    status: string;
    privateGrantWasNotProvidedOffline: boolean;
  };
  liveFusionExecution: string;
  exactTargetReadback: string;
  fixtureCleanup: string;
  beforeAfterComparison: string;
}>("tests/fixtures/measure-thickness-payload-evidence.json");

const method = loadPackagedCadMethodModules().find(
  ({ operation }) => operation === kit.operation
);
assert.ok(method);
assert.equal(typeof method.createObservedPlanner, "function");

const sha256 = (value: string | Buffer) =>
  createHash("sha256").update(value).digest("hex");

const planner = method.createObservedPlanner!({
  sourceRoot,
  build: createCadObservedBuildFence("measure-thickness-offline-build"),
});
const root: CadObservedRoot = {
  clientId: "measure-thickness-offline-client",
  requestId: "measure-thickness-offline-root",
  buildId: "measure-thickness-offline-build",
  input: {
    operation: kit.operation,
    document: input.document,
    data: input.data,
  },
};

const observationResult = (
  aliases: Record<string, string | null>
): JsonValue => ({
  stdout: JSON.stringify({
    version: 1,
    document: input.document,
    aliases,
  }),
  stderr: "",
  returnValue: null,
});

const offlinePost =
  (
    methods: string[],
    failExecute = false
  ): ((
    server: Server,
    payload: ObjectValue,
    options: RequestOptions
  ) => Promise<Response>) =>
  async (_server, payload, options) => {
    const rpcMethod = String(payload["method"]);
    methods.push(rpcMethod);
    if (rpcMethod === "initialize") {
      assert.equal(options.sessionId, undefined);
      return {
        status: 200,
        sessionId: "measure-thickness-offline-session",
        raw: JSON.stringify({
          jsonrpc: "2.0",
          id: payload["id"],
          result: { protocolVersion: "2025-03-26" },
        }),
      };
    }
    assert.equal(options.sessionId, "measure-thickness-offline-session");
    assert.equal(options.protocolVersion, "2025-03-26");
    if (rpcMethod === "notifications/initialized")
      return { status: 202, raw: "" };
    if (rpcMethod !== "tools/call")
      throw new Error(`Unexpected offline Native method: ${rpcMethod}`);
    if (failExecute) throw new Error("offline-only simulated lost response");
    return {
      status: 200,
      raw: JSON.stringify({
        jsonrpc: "2.0",
        id: payload["id"],
        result: {
          content: [{ type: "text", text: "offline-only response stub" }],
        },
      }),
    };
  };

const qualifyStep = async (step: CadObservedStep) => {
  const { request } = step.prepared;
  const typePrelude = step.prepared.typeCheckPrelude;
  const caller = request.code;
  const callerSha256 = sha256(caller);
  assert.equal(callerSha256, step.prepared.sourceHash);
  const native = preparePinnedPython(
    caller,
    request.document,
    request.resultMode,
    request.activateDocument,
    request.documentBinding,
    [],
    typePrelude
  );
  assert.equal(native.sourceHash, callerSha256);
  assert.equal(native.wireHash, sha256(native.code));
  assert.ok(native.code.includes(JSON.stringify(caller)));

  const admission = createPythonAdmission({
    typingRoot: resolve(sourceRoot, "runtime/python/typing"),
  });
  const started = performance.now();
  const checked = await admission.check(
    admission.prepare(native.admissionCode)
  );
  const checkerElapsedMs = performance.now() - started;
  assert.equal(checked.report.status, "passed");
  assert.deepEqual(checked.report.diagnostics, []);

  return {
    caller,
    callerSha256,
    callerBytes: Buffer.byteLength(caller, "utf8"),
    typePrelude: typePrelude ?? "",
    typePreludeSha256: sha256(typePrelude ?? ""),
    native,
    checkerElapsedMs,
  };
};

const captureNativeRpc = async (
  requestId: string,
  nativeCode: string
): Promise<{ rpc: Record<string, unknown>; methods: string[] }> => {
  const captured: Record<string, unknown>[] = [];
  const methods: string[] = [];
  const client = createNativeMcpClient(
    {
      endpoint: "http://127.0.0.1:8765/mcp",
      transport: "node",
      authorize: () => ({}),
      assertOwner: () => {},
      capture: (payload) => captured.push(structuredClone(payload)),
    },
    { post: offlinePost(methods) }
  );
  await client.execute(requestId, nativeCode, 1_000, () => undefined);
  assert.deepEqual(methods, [
    "initialize",
    "notifications/initialized",
    kit.publicCapture.nativeRpcMethod,
  ]);
  assert.equal(captured.length, 1);
  return { rpc: captured[0]!, methods };
};

interface FixtureDocumentModel {
  ownerId: string;
  name: string;
  creationId: string;
  rootProduct: string;
  saved: boolean;
  closeCalls: boolean[];
}

const sameIdentity = (
  left: Pick<FixtureDocumentModel, "name" | "creationId">,
  right: Pick<FixtureDocumentModel, "name" | "creationId">
): boolean => left.name === right.name && left.creationId === right.creationId;

const exactOfflineReadback = (
  documents: readonly FixtureDocumentModel[],
  ownerId: string,
  pin: FixtureDocumentIdentity
): FixtureDocumentModel | undefined => {
  const matches = documents.filter((candidate) => sameIdentity(candidate, pin));
  if (matches.length > 1)
    throw new Error("exact offline target identity is ambiguous");
  const target = matches[0];
  if (target !== undefined && target.ownerId !== ownerId)
    throw new Error("exact offline target owner changed");
  return target;
};

const openOfflineFixture = (
  documents: FixtureDocumentModel[],
  fixture: typeof kit.ownedFixture
): FixtureDocumentModel => {
  if (exactOfflineReadback(documents, fixture.ownerId, fixture.document))
    throw new Error("owned offline fixture identity was already present");
  const target: FixtureDocumentModel = {
    ownerId: fixture.ownerId,
    name: fixture.document.name,
    creationId: fixture.document.creationId,
    rootProduct: fixture.rootProduct,
    saved: false,
    closeCalls: [],
  };
  documents.push(target);
  return target;
};

const closeOfflineFixture = (
  documents: FixtureDocumentModel[],
  fixture: typeof kit.ownedFixture,
  anchorBefore: readonly Pick<FixtureDocumentModel, "name" | "creationId">[]
): void => {
  const target = exactOfflineReadback(
    documents,
    fixture.ownerId,
    fixture.document
  );
  if (target === undefined)
    throw new Error("owned offline fixture identity is not present");
  if (target.saved)
    throw new Error("owned offline fixture must remain unsaved");
  target.closeCalls.push(false);
  documents.splice(documents.indexOf(target), 1);
  if (exactOfflineReadback(documents, fixture.ownerId, fixture.document))
    throw new Error("owned offline fixture remains after close(False)");
  const anchorAfter = documents.map(({ name, creationId }) => ({
    name,
    creationId,
  }));
  if (JSON.stringify(anchorAfter) !== JSON.stringify(anchorBefore))
    throw new Error("offline document anchor changed during fixture cleanup");
};

test("measure.thickness qualification kit is offline-only and leaves live proof as placeholders", () => {
  assert.equal(kit.schemaVersion, 1);
  assert.equal(kit.operation, "measure.thickness");
  assert.equal(kit.qualification, "NOT_QUALIFIED");
  assert.equal(kit.pending, false);
  assert.equal(kit.executionBoundary, "offline-only");
  assert.deepEqual(kit.offlineEvidence, {
    inputFixture: "tests/fixtures/measure-thickness-input.json",
    payloadAndPublicHashEvidence:
      "tests/fixtures/measure-thickness-payload-evidence.json",
    methodTests: "tests/cad-measure-thickness-planner.test.ts",
    qualificationKitTests:
      "tests/cad-measure-thickness-qualification-kit.test.ts",
  });
  assert.equal(kit.ownedFixture.modelOnly, true);
  assert.equal(kit.ownedFixture.ownerId, input.offlineFixture.ownerId);
  assert.deepEqual(kit.ownedFixture.document, input.document);
  assert.equal(kit.ownedFixture.rootProduct, "DesignProductType");
  assert.equal(kit.ownedFixture.nativeGeometryRequired, true);
  assert.equal(kit.ownedFixture.saved, false);
  assert.equal(kit.ownedFixture.isLiveFusionDocument, false);
  assert.equal(kit.publicCapture.mode, "in-memory-only");
  assert.equal(kit.publicCapture.hashAlgorithm, "sha256");
  assert.equal(kit.publicCapture.persistent, false);
  assert.equal(kit.liveFusionExecution, "not-run; offline-only stage");
  assert.equal(
    kit.exactTargetReadback,
    "not-run; no live document was created or read"
  );
  assert.equal(
    kit.fixtureCleanup,
    "not-applicable; no live fixture was created"
  );
  for (const value of [
    ...Object.values(kit.liveLifecycle),
    ...Object.values(kit.futureLiveBinding),
    kit.unknownOutcome["liveEvidence"],
  ])
    assert.equal(value, "PENDING");
  assert.equal(kit.unknownOutcome["offlineClientBehavior"], "no-replay-test");
  assert.deepEqual(payloadEvidence.rootGrant, {
    status: "pending",
    requiredFor: [
      "liveFusionExecution",
      "exactTargetReadback",
      "fixtureCleanup",
    ],
    privateGrantWasNotProvidedOffline: true,
  });
  assert.equal(payloadEvidence.liveFusionExecution, kit.liveFusionExecution);
  assert.equal(payloadEvidence.exactTargetReadback, kit.exactTargetReadback);
  assert.equal(payloadEvidence.fixtureCleanup, kit.fixtureCleanup);
  assert.match(payloadEvidence.beforeAfterComparison, /^not-claimed;/);
});

test("offline owned unsaved fixture exact-readback and guarded cleanup preserve absence and anchor", () => {
  const anchor: FixtureDocumentModel = {
    ownerId: "offline-test-only:anchor",
    name: "Untouched offline anchor",
    creationId: "measure-thickness-anchor-186",
    rootProduct: "DesignProductType",
    saved: false,
    closeCalls: [],
  };
  const documents = [anchor];
  const anchorBefore = documents.map(({ name, creationId }) => ({
    name,
    creationId,
  }));
  assert.equal(
    exactOfflineReadback(
      documents,
      kit.ownedFixture.ownerId,
      kit.ownedFixture.document
    ),
    undefined
  );

  const fixture = openOfflineFixture(documents, kit.ownedFixture);
  const readback = exactOfflineReadback(
    documents,
    kit.ownedFixture.ownerId,
    kit.ownedFixture.document
  );
  assert.equal(readback, fixture);
  assert.equal(readback?.rootProduct, kit.ownedFixture.rootProduct);
  assert.equal(readback?.saved, false);
  assert.equal(input.offlineFixture.saved, false);
  assert.equal(input.offlineFixture.isLiveFusionDocument, false);
  assert.deepEqual(
    input.offlineFixture.faces.map((face) => face.name),
    ["Front face", "Back face"]
  );

  closeOfflineFixture(documents, kit.ownedFixture, anchorBefore);
  assert.deepEqual(fixture.closeCalls, [false]);
  assert.equal(
    exactOfflineReadback(
      documents,
      kit.ownedFixture.ownerId,
      kit.ownedFixture.document
    ),
    undefined
  );
  assert.deepEqual(
    documents.map(({ name, creationId }) => ({ name, creationId })),
    anchorBefore
  );
});

test("offline fixture cleanup refuses foreign, ambiguous, or saved targets before close", () => {
  const makeFixture = (
    changes: Partial<FixtureDocumentModel> = {}
  ): FixtureDocumentModel => ({
    ownerId: kit.ownedFixture.ownerId,
    name: kit.ownedFixture.document.name,
    creationId: kit.ownedFixture.document.creationId,
    rootProduct: kit.ownedFixture.rootProduct,
    saved: false,
    closeCalls: [],
    ...changes,
  });
  const anchorBefore: Array<{ name: string; creationId: string }> = [];
  const foreign = makeFixture({ ownerId: "offline-test-only:foreign" });
  assert.throws(
    () => closeOfflineFixture([foreign], kit.ownedFixture, anchorBefore),
    /owner changed/
  );
  assert.deepEqual(foreign.closeCalls, []);

  const first = makeFixture();
  const duplicate = makeFixture();
  assert.throws(
    () =>
      closeOfflineFixture([first, duplicate], kit.ownedFixture, anchorBefore),
    /identity is ambiguous/
  );
  assert.deepEqual(first.closeCalls, []);
  assert.deepEqual(duplicate.closeCalls, []);

  const saved = makeFixture({ saved: true });
  assert.throws(
    () => closeOfflineFixture([saved], kit.ownedFixture, anchorBefore),
    /must remain unsaved/
  );
  assert.deepEqual(saved.closeCalls, []);

  const different = makeFixture({
    creationId: "different-offline-document",
  });
  assert.equal(
    exactOfflineReadback(
      [different],
      kit.ownedFixture.ownerId,
      kit.ownedFixture.document
    ),
    undefined
  );
  assert.deepEqual(different.closeCalls, []);
});

test("typed public frames and Native RPC capture bind alias observation and measurement hashes", async () => {
  assert.equal(kit.publicCapture.mode, "in-memory-only");
  const operation: OperationRequest = {
    requestId: root.requestId,
    operation: kit.operation,
    data: input.data,
    document: input.document,
  };
  const operationFrame = {
    version: 1,
    method: kit.publicCapture.operationFrameMethod,
    clientId: root.clientId,
    input: operation,
  };
  const operationFrameBytes = Buffer.from(
    JSON.stringify(operationFrame),
    "utf8"
  );
  const decodedOperation = decodeBrokerIpcRequest(
    JSON.parse(operationFrameBytes.toString("utf8"))
  );
  assert.equal(decodedOperation.method, "cad-submit");
  assert.deepEqual(decodedOperation.input, operation);

  const observing = planner.next(root, []);
  assert.equal(observing.kind, "observe");
  const observation = await qualifyStep(observing);
  const executing = planner.next(root, [observationResult(input.aliases)]);
  assert.equal(executing.kind, "execute");
  const measurement = await qualifyStep(executing);

  const sourceTs = readFileSync(
    resolve(sourceRoot, "src/cad/methods/measure-thickness.ts")
  );
  const sourcePy = readFileSync(
    resolve(sourceRoot, "src/cad/methods/measure-thickness.py")
  );
  const captureStep = async (
    label: "aliasObservation" | "measurement",
    prepared: typeof observing
  ) => {
    const step = prepared as CadObservedStep;
    const executeFrame = {
      version: 1,
      method: kit.publicCapture.executeFrameMethod,
      clientId: root.clientId,
      input: step.prepared.request,
    };
    const executeFrameBytes = Buffer.from(JSON.stringify(executeFrame), "utf8");
    const decodedExecute = decodeBrokerIpcRequest(
      JSON.parse(executeFrameBytes.toString("utf8"))
    );
    assert.equal(decodedExecute.method, "submit");
    assert.equal(
      decodedExecute.input.requestId,
      step.prepared.request.requestId
    );
    assert.equal(decodedExecute.input.code, step.prepared.request.code);

    const qualified = label === "aliasObservation" ? observation : measurement;
    const { rpc } = await captureNativeRpc(
      step.prepared.request.requestId,
      qualified.native.code
    );
    assert.equal(rpc["method"], kit.publicCapture.nativeRpcMethod);
    assert.equal(rpc["id"], step.prepared.request.requestId);
    assert.deepEqual(rpc["params"], {
      name: kit.publicCapture.nativeTool,
      arguments: {
        code: qualified.native.code,
        persistent: kit.publicCapture.persistent,
      },
    });

    const publicIpc =
      payloadEvidence.variants.named_faces_alias_absent.publicIpc;
    const frameHashKey = `${label}ExecuteFrameSha256`;
    const frameBytesKey = `${label}ExecuteFrameBytes`;
    const rpcHashKey = `${label}RpcSha256`;
    const rpcBytesKey = `${label}RpcBytes`;
    assert.equal(publicIpc[frameHashKey], sha256(executeFrameBytes));
    assert.equal(publicIpc[frameBytesKey], executeFrameBytes.byteLength);
    const rpcBytes = Buffer.from(JSON.stringify(rpc), "utf8");
    assert.equal(publicIpc[rpcHashKey], sha256(rpcBytes));
    assert.equal(publicIpc[rpcBytesKey], rpcBytes.byteLength);
    return { executeFrameBytes, rpcBytes, rpc };
  };

  const aliasCapture = await captureStep("aliasObservation", observing);
  const measurementCapture = await captureStep("measurement", executing);
  const publicIpc = payloadEvidence.variants.named_faces_alias_absent.publicIpc;
  assert.equal(publicIpc["operationFrameSha256"], sha256(operationFrameBytes));
  assert.equal(
    publicIpc["operationFrameBytes"],
    operationFrameBytes.byteLength
  );

  const actualEvidence = {
    methodSourceBlobs: {
      "src/cad/methods/measure-thickness.ts": sha256(sourceTs),
      "src/cad/methods/measure-thickness.py": sha256(sourcePy),
    },
    sourceSelection: {
      methodTypeScriptUtf8Bytes: sourceTs.byteLength,
      methodPythonUtf8Bytes: sourcePy.byteLength,
      selectedCallerUtf8Bytes: measurement.callerBytes,
      decodedExecutableUtf8Bytes: measurement.callerBytes,
    },
    variant: {
      callerSha256: measurement.callerSha256,
      callerBytes: measurement.callerBytes,
      decodedExecutableSha256: measurement.native.sourceHash,
      decodedExecutableBytes: measurement.callerBytes,
      nativeWireSha256: measurement.native.wireHash,
      nativeBytes: Buffer.byteLength(measurement.native.code, "utf8"),
      typePreludeSha256: measurement.typePreludeSha256,
      checkerElapsedMsRecorded: measurement.checkerElapsedMs,
    },
    publicIpc: {
      operationFrameSha256: sha256(operationFrameBytes),
      operationFrameBytes: operationFrameBytes.byteLength,
      aliasObservationExecuteFrameSha256: sha256(
        aliasCapture.executeFrameBytes
      ),
      aliasObservationExecuteFrameBytes:
        aliasCapture.executeFrameBytes.byteLength,
      measurementExecuteFrameSha256: sha256(
        measurementCapture.executeFrameBytes
      ),
      measurementExecuteFrameBytes:
        measurementCapture.executeFrameBytes.byteLength,
      aliasObservationRpcSha256: sha256(aliasCapture.rpcBytes),
      aliasObservationRpcBytes: aliasCapture.rpcBytes.byteLength,
      measurementRpcSha256: sha256(measurementCapture.rpcBytes),
      measurementRpcBytes: measurementCapture.rpcBytes.byteLength,
    },
  };
  assert.equal(
    payloadEvidence.methodSourceBlobs["src/cad/methods/measure-thickness.ts"]!,
    actualEvidence.methodSourceBlobs["src/cad/methods/measure-thickness.ts"]
  );
  assert.equal(
    payloadEvidence.methodSourceBlobs["src/cad/methods/measure-thickness.py"]!,
    actualEvidence.methodSourceBlobs["src/cad/methods/measure-thickness.py"]
  );
  for (const [field, value] of Object.entries(actualEvidence.sourceSelection))
    assert.equal(payloadEvidence.sourceSelection[field], value);
  for (const [field, value] of Object.entries(actualEvidence.variant))
    if (field !== "checkerElapsedMsRecorded")
      assert.equal(
        payloadEvidence.variants.named_faces_alias_absent[
          field as keyof typeof payloadEvidence.variants.named_faces_alias_absent
        ] as string | number,
        value
      );
  assert.equal(
    payloadEvidence.variants.named_faces_alias_absent.strictAdmission,
    "passed"
  );
  assert.ok(
    typeof payloadEvidence.variants.named_faces_alias_absent
      .checkerElapsedMsRecorded === "number" &&
      payloadEvidence.variants.named_faces_alias_absent
        .checkerElapsedMsRecorded > 0
  );
  assert.ok(measurement.checkerElapsedMs > 0);
  assert.ok(observation.native.wireHash);
  assert.ok(aliasCapture.rpcBytes.byteLength > 0);
  assert.ok(measurementCapture.rpcBytes.byteLength > 0);

  assert.throws(() =>
    decodeBrokerIpcRequest({
      ...operationFrame,
      privateGrant: "not supplied to offline public frames",
    })
  );
  for (const captured of [aliasCapture.rpc, measurementCapture.rpc]) {
    assert.equal(Object.hasOwn(captured, "privateGrant"), false);
    assert.equal(
      JSON.stringify(captured).includes(
        "not supplied to offline public frames"
      ),
      false
    );
  }
});

test("Native client does not replay a tools/call after an unknown offline result", async () => {
  const methods: string[] = [];
  const captured: Record<string, unknown>[] = [];
  const client = createNativeMcpClient(
    {
      endpoint: "http://127.0.0.1:8765/mcp",
      transport: "node",
      authorize: () => ({}),
      assertOwner: () => {},
      capture: (payload) => captured.push(structuredClone(payload)),
    },
    { post: offlinePost(methods, true) }
  );
  await assert.rejects(
    client.execute(
      "measure-thickness-offline-unknown",
      "offline-only code\n",
      1_000,
      () => undefined
    ),
    (error: unknown) =>
      error instanceof Error &&
      "notStarted" in error &&
      error.notStarted === false
  );
  assert.deepEqual(methods, [
    "initialize",
    "notifications/initialized",
    "tools/call",
  ]);
  assert.equal(
    captured.filter((payload) => payload["method"] === "tools/call").length,
    1
  );
});
