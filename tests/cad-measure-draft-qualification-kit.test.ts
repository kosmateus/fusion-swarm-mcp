import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import test from "node:test";
import type { JsonValue, OperationRequest } from "../src/contracts";
import { createCadRuntime } from "../src/cad";
import { cadMethod } from "../src/cad/methods/measure-draft";
import { decodeBrokerIpcRequest } from "../src/ipc/protocol";
import { createNativeMcpClient } from "../src/native/mcp-client";
import { preparePinnedPython } from "../src/runtime/python";
import type {
  ObjectValue,
  RequestOptions,
  Response,
  Server,
} from "../src/transport/contracts";

const sourceRoot = process.cwd();
const kit = JSON.parse(
  readFileSync(
    resolve(sourceRoot, "tests/fixtures/measure-draft-qualification-kit.json"),
    "utf8"
  )
) as {
  schemaVersion: number;
  operation: string;
  qualification: string;
  executionBoundary: string;
  offlineEvidence: {
    casesFixture: string;
    payloadAndPublicHashEvidence: string;
    methodTests: string;
    qualificationKitTests: string;
  };
  variants: Record<
    "analytic" | "native",
    {
      inputFixture: string;
      method: string;
      expectedStatus: string;
    }
  >;
  ownedFixture: {
    modelOnly: boolean;
    ownerId: string;
    document: {
      name: string;
      creationId: string;
    };
    rootProduct: string;
    nativeGeometryRequired: boolean;
    saved: boolean;
    isLiveFusionDocument: boolean;
  };
  lifecycle: {
    targetAbsentBeforeCreate: string;
    identityFields: string[];
    closeCall: string;
    targetAbsentAfterClose: string;
    anchorBefore: string;
    anchorAfterClose: string;
  };
  publicCapture: {
    mode: string;
    operationFrameMethod: string;
    executeFrameMethod: string;
    nativeRpcMethod: string;
    nativeTool: string;
    hashAlgorithm: string;
  };
  futureLiveBinding: Record<string, string>;
  unknownOutcome: {
    offlineClientBehavior: string;
    liveEvidence: string;
  };
};
const input = JSON.parse(
  readFileSync(
    resolve(sourceRoot, "tests/fixtures/measure-draft-input.json"),
    "utf8"
  )
) as { document: OperationRequest["document"]; data: JsonValue };
const payloadEvidence = JSON.parse(
  readFileSync(
    resolve(sourceRoot, "tests/fixtures/measure-draft-payload-evidence.json"),
    "utf8"
  )
) as {
  variants: Record<
    "analytic" | "native",
    {
      callerSha256: string;
      callerBytes: number;
      nativeWireSha256: string;
      nativeBytes: number;
      publicIpc: {
        operationFrameSha256: string;
        operationFrameBytes: number;
        executeFrameSha256: string;
        executeFrameBytes: number;
        rpcSha256: string;
        rpcBytes: number;
      };
    }
  >;
};
const runtime = createCadRuntime({
  sourceRoot,
  methods: [cadMethod],
  detachTypeCheckSources: true,
});

const sha256 = (value: string | Buffer) =>
  createHash("sha256").update(value).digest("hex");

const offlinePost =
  (failExecute = false, observedMethods: string[] = []) =>
  async (
    _server: Server,
    payload: ObjectValue,
    options: RequestOptions
  ): Promise<Response> => {
    const method = String(payload["method"]);
    observedMethods.push(method);
    if (method === "initialize") {
      assert.equal(options.sessionId, undefined);
      return {
        status: 200,
        sessionId: "offline-only-session",
        raw: JSON.stringify({
          jsonrpc: "2.0",
          id: payload["id"],
          result: { protocolVersion: "2025-03-26" },
        }),
      };
    }
    assert.equal(options.sessionId, "offline-only-session");
    assert.equal(options.protocolVersion, "2025-03-26");
    if (method === "notifications/initialized") return { status: 202, raw: "" };
    if (method !== "tools/call")
      throw new Error(`Unexpected offline Native method: ${method}`);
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

test("measure.draft qualification kit names both offline variants and keeps live pins pending", () => {
  assert.equal(kit.schemaVersion, 1);
  assert.equal(kit.operation, "measure.draft");
  assert.equal(kit.qualification, "NOTQUALIFIED");
  assert.equal(kit.executionBoundary, "offline-only");
  assert.deepEqual(kit.offlineEvidence, {
    casesFixture: "tests/fixtures/measure-draft-input.json",
    payloadAndPublicHashEvidence:
      "tests/fixtures/measure-draft-payload-evidence.json",
    methodTests: "tests/cad-measure-draft.test.ts",
    qualificationKitTests: "tests/cad-measure-draft-qualification-kit.test.ts",
  });
  assert.deepEqual(Object.keys(kit.variants).sort(), ["analytic", "native"]);
  assert.equal(
    kit.variants.analytic.inputFixture,
    "tests/fixtures/measure-draft-input.json"
  );
  assert.equal(kit.variants.analytic.method, "analytic");
  assert.equal(kit.variants.analytic.expectedStatus, "pass");
  assert.equal(
    kit.variants.native.inputFixture,
    "tests/fixtures/measure-draft-input.json"
  );
  assert.equal(kit.variants.native.method, "native");
  assert.equal(kit.variants.native.expectedStatus, "blocked");

  assert.equal(kit.ownedFixture.modelOnly, true);
  assert.match(kit.ownedFixture.ownerId, /^offline-test-only:/);
  assert.deepEqual(kit.ownedFixture.document, input.document);
  assert.equal(kit.ownedFixture.rootProduct, "DesignProductType");
  assert.equal(kit.ownedFixture.nativeGeometryRequired, false);
  assert.equal(kit.ownedFixture.saved, false);
  assert.equal(kit.ownedFixture.isLiveFusionDocument, false);
  assert.equal(kit.publicCapture.hashAlgorithm, "sha256");
  assert.deepEqual(kit.lifecycle.identityFields, ["name", "creationId"]);
  assert.equal(kit.lifecycle.closeCall, "close(False)");
  assert.equal(kit.unknownOutcome.offlineClientBehavior, "no-replay-test");
  assert.equal(kit.unknownOutcome.liveEvidence, "PENDING");
  for (const value of [
    kit.lifecycle.targetAbsentBeforeCreate,
    kit.lifecycle.targetAbsentAfterClose,
    kit.lifecycle.anchorBefore,
    kit.lifecycle.anchorAfterClose,
    ...Object.values(kit.futureLiveBinding),
  ])
    assert.equal(value, "PENDING");
});

interface FixtureDocumentModel {
  ownerId: string;
  name: string;
  creationId: string;
  saved: boolean;
  closeCalls: boolean[];
}

const sameIdentity = (
  left: Pick<FixtureDocumentModel, "name" | "creationId">,
  right: Pick<FixtureDocumentModel, "name" | "creationId">
) => left.name === right.name && left.creationId === right.creationId;

const openOfflineFixture = (
  documents: FixtureDocumentModel[],
  ownerId: string,
  identity: Pick<FixtureDocumentModel, "name" | "creationId">
): FixtureDocumentModel => {
  if (documents.some((document) => sameIdentity(document, identity)))
    throw new Error("owned fixture identity was already present");
  const document: FixtureDocumentModel = {
    ownerId,
    ...identity,
    saved: false,
    closeCalls: [],
  };
  documents.push(document);
  return document;
};

const closeOfflineFixture = (
  documents: FixtureDocumentModel[],
  ownerId: string,
  identity: Pick<FixtureDocumentModel, "name" | "creationId">,
  anchorBefore: readonly Pick<FixtureDocumentModel, "name" | "creationId">[]
): void => {
  const matches = documents.filter((document) =>
    sameIdentity(document, identity)
  );
  if (matches.length !== 1)
    throw new Error("owned fixture identity is not unique");
  const target = matches[0]!;
  if (target.ownerId !== ownerId)
    throw new Error("owned fixture owner changed");
  if (target.saved) throw new Error("owned fixture must remain unsaved");

  target.closeCalls.push(false);
  documents.splice(documents.indexOf(target), 1);
  if (documents.some((document) => sameIdentity(document, identity)))
    throw new Error("owned fixture remains after close(False)");
  if (
    JSON.stringify(
      documents.map(({ name, creationId }) => ({ name, creationId }))
    ) !== JSON.stringify(anchorBefore)
  )
    throw new Error("document anchor changed during fixture cleanup");
};

test("offline owned unsaved fixture closes only its exact owner and preserves anchor identities", () => {
  const identity = kit.ownedFixture.document;
  const anchor = {
    ownerId: "offline-test-only:anchor",
    name: "Untouched offline anchor",
    creationId: "offline-test-only-anchor-179",
    saved: false,
    closeCalls: [],
  } satisfies FixtureDocumentModel;
  const documents = [anchor];
  const anchorBefore = documents.map(({ name, creationId }) => ({
    name,
    creationId,
  }));
  assert.equal(
    documents.some((document) => sameIdentity(document, identity)),
    false
  );

  const fixture = openOfflineFixture(
    documents,
    kit.ownedFixture.ownerId,
    identity
  );
  closeOfflineFixture(
    documents,
    kit.ownedFixture.ownerId,
    identity,
    anchorBefore
  );

  assert.deepEqual(fixture.closeCalls, [false]);
  assert.equal(
    documents.some((document) => sameIdentity(document, identity)),
    false
  );
  assert.deepEqual(
    documents.map(({ name, creationId }) => ({ name, creationId })),
    anchorBefore
  );
});

test("offline cleanup refuses foreign, ambiguous, or saved fixture targets before close", () => {
  const identity = kit.ownedFixture.document;
  const anchorBefore: Array<{ name: string; creationId: string }> = [];
  const makeFixture = () =>
    ({
      ...identity,
      ownerId: kit.ownedFixture.ownerId,
      saved: false,
      closeCalls: [],
    }) satisfies FixtureDocumentModel;

  const foreign = makeFixture();
  assert.throws(
    () =>
      closeOfflineFixture(
        [{ ...foreign, ownerId: "offline-test-only:foreign" }],
        kit.ownedFixture.ownerId,
        identity,
        anchorBefore
      ),
    /owner changed/
  );
  assert.deepEqual(foreign.closeCalls, []);

  const wrongIdentity = makeFixture();
  assert.throws(
    () =>
      closeOfflineFixture(
        [wrongIdentity],
        kit.ownedFixture.ownerId,
        { ...identity, creationId: "offline-test-only-different" },
        anchorBefore
      ),
    /not unique/
  );
  assert.deepEqual(wrongIdentity.closeCalls, []);

  const saved = { ...makeFixture(), saved: true };
  assert.throws(
    () =>
      closeOfflineFixture(
        [saved],
        kit.ownedFixture.ownerId,
        identity,
        anchorBefore
      ),
    /must remain unsaved/
  );
  assert.deepEqual(saved.closeCalls, []);

  assert.throws(
    () =>
      openOfflineFixture([makeFixture()], kit.ownedFixture.ownerId, identity),
    /already present/
  );
});

test("offline cleanup detects an anchor identity change after close(False)", () => {
  const identity = kit.ownedFixture.document;
  const documents = [
    {
      ownerId: "offline-test-only:anchor",
      name: "Untouched offline anchor",
      creationId: "offline-test-only-anchor-179",
      saved: false,
      closeCalls: [],
    },
  ] satisfies FixtureDocumentModel[];
  const anchorBefore = documents.map(({ name, creationId }) => ({
    name,
    creationId,
  }));
  const fixture = openOfflineFixture(
    documents,
    kit.ownedFixture.ownerId,
    identity
  );
  documents[0]!.creationId = "offline-test-only-anchor-changed";

  assert.throws(
    () =>
      closeOfflineFixture(
        documents,
        kit.ownedFixture.ownerId,
        identity,
        anchorBefore
      ),
    /anchor changed/
  );
  assert.deepEqual(fixture.closeCalls, [false]);
});

test("typed public IPC and in-memory Native RPC capture bind both variant hashes", async () => {
  assert.equal(kit.publicCapture.mode, "in-memory-only");
  const clientId = "measure-draft-offline-only-client";
  for (const variant of ["analytic", "native"] as const) {
    const requestId = `measure-draft-offline-${variant}`;
    const data =
      variant === "native"
        ? { ...(input.data as Record<string, JsonValue>), method: "native" }
        : input.data;
    const operation: OperationRequest = {
      requestId,
      operation: "measure.draft",
      data,
      document: input.document,
    };
    const operationFrame = {
      version: 1,
      method: kit.publicCapture.operationFrameMethod,
      clientId,
      input: operation,
    };
    const operationFrameBytes = Buffer.from(
      JSON.stringify(operationFrame),
      "utf8"
    );
    const publicOperation = decodeBrokerIpcRequest(
      JSON.parse(operationFrameBytes.toString("utf8"))
    );
    assert.equal(publicOperation.method, "cad-submit");
    assert.deepEqual(publicOperation.input, operation);
    assert.equal(
      sha256(operationFrameBytes),
      payloadEvidence.variants[variant].publicIpc.operationFrameSha256
    );
    assert.equal(
      operationFrameBytes.byteLength,
      payloadEvidence.variants[variant].publicIpc.operationFrameBytes
    );

    const prepared = runtime.prepare({
      operation: operation.operation,
      data: operation.data,
      document: operation.document,
      requestId,
    });
    const caller = prepared.request.code;
    const callerHash = sha256(caller);
    assert.equal(callerHash, payloadEvidence.variants[variant].callerSha256);
    assert.equal(
      Buffer.byteLength(caller),
      payloadEvidence.variants[variant].callerBytes
    );

    const executeFrame = {
      version: 1,
      method: kit.publicCapture.executeFrameMethod,
      clientId,
      input: prepared.request,
    };
    const executeFrameBytes = Buffer.from(JSON.stringify(executeFrame), "utf8");
    const publicExecute = decodeBrokerIpcRequest(
      JSON.parse(executeFrameBytes.toString("utf8"))
    );
    assert.equal(publicExecute.method, "submit");
    assert.equal(publicExecute.input.requestId, requestId);
    assert.equal(publicExecute.input.code, caller);
    assert.equal(
      sha256(executeFrameBytes),
      payloadEvidence.variants[variant].publicIpc.executeFrameSha256
    );
    assert.equal(
      executeFrameBytes.byteLength,
      payloadEvidence.variants[variant].publicIpc.executeFrameBytes
    );

    const native = preparePinnedPython(
      publicExecute.input.code,
      publicExecute.input.document,
      publicExecute.input.resultMode,
      publicExecute.input.activateDocument,
      publicExecute.input.documentBinding,
      [],
      prepared.typeCheckPrelude
    );
    assert.equal(native.sourceHash, callerHash);
    assert.equal(native.wireHash, sha256(native.code));
    assert.equal(
      native.wireHash,
      payloadEvidence.variants[variant].nativeWireSha256
    );
    assert.equal(
      Buffer.byteLength(native.code),
      payloadEvidence.variants[variant].nativeBytes
    );

    const capturedRpc: Record<string, unknown>[] = [];
    const observedMethods: string[] = [];
    let fenceCalls = 0;
    const client = createNativeMcpClient(
      {
        endpoint: "http://127.0.0.1:8765/mcp",
        transport: "node",
        authorize: () => ({}),
        assertOwner: () => {},
        capture: (payload) => capturedRpc.push(structuredClone(payload)),
      },
      { post: offlinePost(false, observedMethods) }
    );
    await client.execute(requestId, native.code, 1_000, () => {
      fenceCalls++;
    });

    assert.deepEqual(observedMethods, [
      "initialize",
      "notifications/initialized",
      "tools/call",
    ]);
    assert.equal(fenceCalls, 1);
    assert.equal(capturedRpc.length, 1);
    const rpc = capturedRpc[0]!;
    assert.equal(rpc["method"], kit.publicCapture.nativeRpcMethod);
    assert.equal(rpc["id"], requestId);
    assert.deepEqual(rpc["params"], {
      name: kit.publicCapture.nativeTool,
      arguments: { code: native.code, persistent: false },
    });
    const rpcBytes = Buffer.from(JSON.stringify(rpc), "utf8");
    assert.equal(
      sha256(rpcBytes),
      payloadEvidence.variants[variant].publicIpc.rpcSha256
    );
    assert.equal(
      rpcBytes.byteLength,
      payloadEvidence.variants[variant].publicIpc.rpcBytes
    );

    assert.throws(() =>
      decodeBrokerIpcRequest({
        ...operationFrame,
        privateGrant: "never accepted on the public frame",
      })
    );
    assert.throws(() =>
      decodeBrokerIpcRequest({
        ...executeFrame,
        input: {
          ...prepared.request,
          nativeInstanceId: "never accepted on the public frame",
        },
      })
    );
  }
});

test("Native client does not replay a tools/call after an unknown offline response", async () => {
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
    { post: offlinePost(true, methods) }
  );

  await assert.rejects(
    client.execute(
      "measure-draft-offline-unknown",
      "pass\n",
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
