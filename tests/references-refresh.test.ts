import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import type {
  BrokerPort,
  BrokerSnapshot,
  JsonValue,
  JobView,
  OperationPort,
  OperationRequest,
} from "../src/contracts";
import { hostOperationRequestId } from "../src/contracts";
import { createCoordinatorPort } from "../src/composition/coordinators";
import { createMcpDispatcher } from "../src/mcp/dispatcher";
import { referenceRefreshHash } from "../src/coordinators/references-refresh";

const clientId = "references-refresh-test";
const root = {
  projectId: "project-reference-refresh",
  fileId: "root-file",
  version: 7,
};
const child = {
  projectId: "project-reference-refresh",
  fileId: "source-file",
  version: 3,
};

const tempRoot = (): string =>
  fs.mkdtempSync(
    path.join(
      fs.existsSync("/tmp/opencode") ? "/tmp/opencode" : os.tmpdir(),
      "references-refresh-"
    )
  );

const toRecord = (value: unknown): Record<string, unknown> => {
  assert.ok(value && typeof value === "object" && !Array.isArray(value));
  return value as Record<string, unknown>;
};

const toJson = (value: unknown): JsonValue =>
  JSON.parse(JSON.stringify(value)) as JsonValue;

const graph = (
  rootVersion = root.version,
  edgeVersion = 2
): Record<string, unknown> => ({
  graphComplete: true,
  documents: [
    {
      ...root,
      version: rootVersion,
      latestVersion: rootVersion,
      name: "Root assembly",
      creationId: "root-creation",
      available: true,
      dirty: false,
      modified: false,
      isComplete: true,
      readOnly: false,
      timelineAtEnd: true,
      pendingSnapshot: false,
      health: { healthy: true },
      parameters: [],
    },
    {
      ...child,
      latestVersion: child.version,
      name: "Source part",
      creationId: "source-creation",
      available: true,
      dirty: false,
      modified: false,
      isComplete: true,
      readOnly: false,
      timelineAtEnd: true,
      pendingSnapshot: false,
      health: { healthy: true },
      parameters: [],
    },
  ],
  edges: [
    {
      edgeId: "root-to-source",
      ownerFileId: root.fileId,
      ownerProjectId: root.projectId,
      sourceFileId: child.fileId,
      sourceProjectId: child.projectId,
      kind: "linked",
      baselineVersion: edgeVersion,
      latestVersion: child.version,
      status: edgeVersion === child.version ? "current" : "outdated",
      edgeIdentityUnique: true,
      isOccurrenceReference: true,
    },
  ],
  getterErrors: [],
  lifecycleEffects: [],
  coverage: { graph: "complete" },
  environment: { backend: "offline-fixture" },
});

const brokerFor = (
  get: (clientId: string, requestId: string) => Promise<JobView> = async () => {
    throw new Error("Unexpected broker.get");
  }
): BrokerPort => {
  const snapshot: BrokerSnapshot = {
    instanceId: "references-refresh-offline",
    generation: 1,
    paused: false,
    active: null,
    unresolved: 0,
  };
  const unexpected = async (): Promise<never> => {
    throw new Error("Unexpected direct broker operation");
  };
  return {
    submit: unexpected,
    get,
    cancel: unexpected,
    status: async () => snapshot,
    control: async () => snapshot,
  };
};

const makeImmediateOperations = (
  respond: (
    action: string,
    data: Record<string, unknown>,
    request: OperationRequest
  ) => Record<string, unknown> | Promise<Record<string, unknown>>,
  submitted: OperationRequest[] = []
): OperationPort => ({
  submitOperation: async (submittedBy, request) => {
    assert.equal(submittedBy, clientId);
    submitted.push(request);
    const envelope = request.data as Record<string, unknown>;
    const action = envelope["action"];
    const data = envelope["data"];
    assert.equal(typeof action, "string");
    assert.ok(data && typeof data === "object" && !Array.isArray(data));
    const result = await respond(
      action as string,
      data as Record<string, unknown>,
      request
    );
    return {
      id: `application-job-${submitted.length}`,
      requestId: hostOperationRequestId(submittedBy, request.requestId),
      state: "succeeded",
      sourceHash: referenceRefreshHash(request.data),
      result: toJson(result),
    };
  },
});

const coordinatorFor = (
  reportPath: string,
  operations?: OperationPort,
  broker = brokerFor()
) =>
  createCoordinatorPort({
    broker,
    ...(operations === undefined ? {} : { operations }),
    clientId,
    sourceRoot: process.cwd(),
  });

const planInput = (reportPath: string, requestId = "plan-refresh-1") => ({
  schemaVersion: 1,
  phase: "plan",
  root,
  policy: "latest",
  durability: "cloud",
  requestId,
  reportPath,
});

const applyInput = (reportPath: string, planId: string) => ({
  schemaVersion: 1,
  phase: "apply",
  root,
  planId,
  requestId: "apply-refresh-1",
  confirm: true,
  reportPath,
});

test("references.refresh validates before submit and inspect is local-only through MCP", async (t) => {
  const directory = tempRoot();
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  const submitted: OperationRequest[] = [];
  const operations = makeImmediateOperations(() => graph(), submitted);
  const coordinators = coordinatorFor(directory, operations);
  const baseInput = {
    schemaVersion: 1,
    root,
    requestId: "inspect-refresh-1",
    reportPath: path.join(directory, "not-created"),
  };
  await assert.rejects(
    coordinators.execute({
      operationId: "references.refresh",
      input: { ...baseInput, phase: "unknown" },
    }),
    /phase must be audit, plan, apply or inspect/
  );
  assert.equal(submitted.length, 0);

  const dispatch = createMcpDispatcher(
    brokerFor(),
    clientId,
    coordinators,
    operations
  );
  const response = await dispatch({
    jsonrpc: "2.0",
    id: 1,
    method: "tools/call",
    params: {
      name: "run_coordinator",
      arguments: {
        operationId: "references.refresh",
        input: { ...baseInput, phase: "inspect" },
      },
    },
  });
  assert.ok(response && "result" in response, JSON.stringify(response));
  const result = response.result as {
    structuredContent: Record<string, unknown>;
  };
  assert.equal(result.structuredContent["phase"], "inspect");
  assert.equal(result.structuredContent["success"], true);
  assert.equal(submitted.length, 0);
  assert.equal(fs.existsSync(baseInput.reportPath), false);

  const cliSource = fs.readFileSync(path.resolve("src/cli/main.ts"), "utf8");
  assert.equal(
    (
      cliSource.match(/createCoordinatorPort\(\{\s*broker,\s*operations,/g) ??
      []
    ).length,
    2
  );
});

test("audit submits once through OperationPort and polls the exact application receipt", async (t) => {
  const directory = tempRoot();
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  const submitted: OperationRequest[] = [];
  let getCalls = 0;
  const operations: OperationPort = {
    submitOperation: async (_submittedBy, request) => {
      submitted.push(request);
      return {
        id: "graph-job",
        requestId: hostOperationRequestId(clientId, request.requestId),
        state: "queued",
        sourceHash: referenceRefreshHash(request.data),
      };
    },
  };
  const broker = brokerFor(async (_id, requestId) => {
    getCalls++;
    return {
      id: "graph-job",
      requestId,
      state: "succeeded",
      sourceHash: referenceRefreshHash(submitted[0]!.data),
      result: toJson(graph()),
    };
  });
  const result = toRecord(
    await coordinatorFor(directory, operations, broker).execute({
      operationId: "references.refresh",
      input: {
        schemaVersion: 1,
        root,
        requestId: "audit-refresh-1",
        reportPath: directory,
      },
    })
  );
  assert.equal(result["phase"], "audit");
  assert.equal(result["invocationStatus"], "complete");
  assert.equal(submitted.length, 1);
  assert.equal(getCalls, 1);
  const request = submitted[0]!;
  assert.equal(request.operation, "references.refresh");
  assert.equal(Object.hasOwn(request, "document"), false);
  const envelope = request.data as Record<string, unknown>;
  assert.deepEqual(Object.keys(envelope).sort(), ["action", "data"]);
  assert.equal(envelope["action"], "graph");
  assert.deepEqual((envelope["data"] as Record<string, unknown>)["root"], root);
});

test("plan is immutable and same-request replay does not repeat graph; apply rejects plan changes", async (t) => {
  const directory = tempRoot();
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  const submitted: OperationRequest[] = [];
  const operations = makeImmediateOperations(() => graph(), submitted);
  const coordinators = coordinatorFor(directory, operations);
  const input = planInput(directory);
  const first = toRecord(
    await coordinators.execute({
      operationId: "references.refresh",
      input,
    })
  );
  const replay = toRecord(
    await coordinators.execute({
      operationId: "references.refresh",
      input,
    })
  );
  assert.equal(first["phase"], "plan");
  assert.match(String(first["planId"]), /^[0-9a-f]{64}$/);
  assert.equal(replay["replayedReceipt"], true);
  assert.equal(submitted.length, 1);

  await assert.rejects(
    coordinators.execute({
      operationId: "references.refresh",
      input: { ...input, policy: "preserve" },
    }),
    /different immutable read\/plan request/
  );
  await assert.rejects(
    coordinators.execute({
      operationId: "references.refresh",
      input: {
        ...applyInput(directory, String(first["planId"])),
        policy: "preserve",
      },
    }),
    /apply policy differs from the immutable plan/
  );
  const planPath = path.join(
    directory,
    "plans",
    `${String(first["planId"])}.json`
  );
  const storedPlan = JSON.parse(fs.readFileSync(planPath, "utf8")) as Record<
    string,
    unknown
  >;
  fs.writeFileSync(
    planPath,
    JSON.stringify({ ...storedPlan, policy: "preserve" }, null, 2) + "\n"
  );
  const inspected = toRecord(
    await coordinators.execute({
      operationId: "references.refresh",
      input: {
        schemaVersion: 1,
        phase: "inspect",
        root,
        requestId: "inspect-corrupt-plan",
        planId: String(first["planId"]),
        reportPath: directory,
      },
    })
  );
  assert.equal(inspected["planStatus"], "unavailable");
  assert.match(
    String((inspected["errors"] as Record<string, unknown>[])[0]?.["message"]),
    /checksum mismatch/
  );
  assert.equal(submitted.length, 1);
});

test("apply orders graph/preflight/update/save/final graph and pins exact child identities", async (t) => {
  const directory = tempRoot();
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  const submitted: OperationRequest[] = [];
  const operations = makeImmediateOperations((action, data) => {
    if (action === "graph")
      return data["savedVersions"]
        ? graph(root.version + 1, child.version)
        : graph();
    if (action === "preflight")
      return {
        status: "ready",
        identity: {
          projectId: root.projectId,
          fileId: root.fileId,
          version: root.version,
          creationId: "root-creation",
        },
        document:
          graph()["documents"] &&
          (graph()["documents"] as Record<string, unknown>[])[0],
        documents: graph()["documents"],
        edges: graph()["edges"],
        openedByRequest: false,
      };
    if (action === "sdkUpdate")
      return {
        status: "complete",
        modified: true,
        checks: {
          bindingsPass: true,
          healthPass: true,
          scopePass: true,
          metadataPass: true,
          localParametersPreserved: true,
          consumedBodiesVerified: true,
          getterState: "known",
          health: { healthy: true },
        },
        after: {
          edges: [
            {
              ...(graph()["edges"] as Record<string, unknown>[])[0]!,
              baselineVersion: child.version,
            },
          ],
        },
      };
    if (action === "save")
      return {
        status: "complete",
        changed: true,
        resultingVersion: root.version + 1,
        identityAfter: {
          projectId: root.projectId,
          fileId: root.fileId,
          version: root.version + 1,
          creationId: "root-creation",
        },
        parameters: [],
      };
    throw new Error(`Unexpected child action ${action}`);
  }, submitted);
  const coordinators = coordinatorFor(directory, operations);
  const planned = toRecord(
    await coordinators.execute({
      operationId: "references.refresh",
      input: planInput(directory),
    })
  );
  const applied = toRecord(
    await coordinators.execute({
      operationId: "references.refresh",
      input: applyInput(directory, String(planned["planId"])),
    })
  );
  assert.equal(applied["invocationStatus"], "complete");
  assert.equal(applied["success"], true);
  assert.deepEqual(
    submitted.map((request) => {
      const envelope = request.data as Record<string, unknown>;
      return envelope["action"];
    }),
    ["graph", "graph", "preflight", "sdkUpdate", "save", "graph"]
  );
  for (const request of submitted) {
    assert.equal(request.operation, "references.refresh");
    assert.equal(Object.hasOwn(request, "document"), false);
    assert.match(request.requestId, /^references-refresh-[a-f0-9]{64}$/);
    const envelope = request.data as Record<string, unknown>;
    assert.deepEqual(Object.keys(envelope).sort(), ["action", "data"]);
    const actionData = envelope["data"] as Record<string, unknown>;
    assert.ok(actionData["root"] || actionData["fileId"]);
  }
  const preflightData = (
    submitted.find((request) => {
      const envelope = request.data as Record<string, unknown>;
      return envelope["action"] === "preflight";
    })!.data as Record<string, unknown>
  )["data"] as Record<string, unknown>;
  assert.equal(preflightData["fileId"], root.fileId);
  assert.equal(preflightData["projectId"], root.projectId);
  assert.equal(preflightData["version"], root.version);
});

test("unknown SDK update is journaled and never resubmitted for the same apply request", async (t) => {
  const directory = tempRoot();
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  const submitted: OperationRequest[] = [];
  const operations: OperationPort = {
    submitOperation: async (submittedBy, request) => {
      submitted.push(request);
      const envelope = request.data as Record<string, unknown>;
      if (envelope["action"] === "sdkUpdate")
        throw new Error("lost reply after update submit");
      const action = envelope["action"];
      const result =
        action === "preflight"
          ? {
              status: "ready",
              identity: {
                projectId: root.projectId,
                fileId: root.fileId,
                version: root.version,
                creationId: "root-creation",
              },
              document: (graph()["documents"] as Record<string, unknown>[])[0],
              documents: graph()["documents"],
              edges: graph()["edges"],
            }
          : graph();
      return {
        id: `job-${submitted.length}`,
        requestId: hostOperationRequestId(submittedBy, request.requestId),
        state: "succeeded",
        sourceHash: referenceRefreshHash(request.data),
        result: toJson(result),
      };
    },
  };
  const coordinators = coordinatorFor(directory, operations);
  const planned = toRecord(
    await coordinators.execute({
      operationId: "references.refresh",
      input: planInput(directory),
    })
  );
  const request = applyInput(directory, String(planned["planId"]));
  const unknown = toRecord(
    await coordinators.execute({
      operationId: "references.refresh",
      input: request,
    })
  );
  const replay = toRecord(
    await coordinators.execute({
      operationId: "references.refresh",
      input: request,
    })
  );
  assert.equal(unknown["invocationStatus"], "unknown");
  assert.equal(replay["invocationStatus"], "unknown");
  assert.equal(replay["replayedReceipt"], true);
  assert.deepEqual(
    submitted.map((row) => (row.data as Record<string, unknown>)["action"]),
    ["graph", "graph", "preflight", "sdkUpdate"]
  );
});

test("qualified native plans block without the shipped .11 watcher and never dispatch nativeUpdate", async (t) => {
  const directory = tempRoot();
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  const submitted: OperationRequest[] = [];
  const mixedGraph = (): Record<string, unknown> => ({
    ...graph(),
    documents: [
      {
        ...(graph()["documents"] as Record<string, unknown>[])[0]!,
        parameters: [{ name: "local_D", expression: "D", dependsOn: ["D"] }],
      },
      ...(graph()["documents"] as Record<string, unknown>[]).slice(1),
      {
        projectId: root.projectId,
        fileId: "linked-source",
        version: 4,
        latestVersion: 4,
        name: "Linked source",
        available: true,
        dirty: false,
        modified: false,
        isComplete: true,
        readOnly: false,
        timelineAtEnd: true,
        pendingSnapshot: false,
        health: { healthy: true },
        parameters: [],
      },
    ],
    edges: [
      {
        edgeId: "derive-edge",
        ownerFileId: root.fileId,
        ownerProjectId: root.projectId,
        sourceFileId: child.fileId,
        sourceProjectId: child.projectId,
        kind: "derive",
        baselineVersion: 2,
        latestVersion: child.version,
        status: "outdated",
        edgeIdentityUnique: true,
        derivedParameters: [
          { name: "D", internal_value: 1, internal_unit: "mm" },
        ],
        sourceParameters: [
          { name: "D", internal_value: 1, internal_unit: "mm" },
        ],
      },
      {
        edgeId: "linked-edge",
        ownerFileId: root.fileId,
        ownerProjectId: root.projectId,
        sourceFileId: "linked-source",
        sourceProjectId: root.projectId,
        kind: "linked",
        baselineVersion: 3,
        latestVersion: 4,
        status: "outdated",
        edgeIdentityUnique: true,
        isOccurrenceReference: true,
      },
    ],
  });
  const operations = makeImmediateOperations((action) => {
    assert.equal(action, "graph");
    return mixedGraph();
  }, submitted);
  const coordinators = coordinatorFor(directory, operations);
  const planned = toRecord(
    await coordinators.execute({
      operationId: "references.refresh",
      input: {
        ...planInput(directory, "native-plan-refresh"),
        nativeFallback: "qualifiedOnce",
        parameterBindings: [
          {
            edgeId: "derive-edge",
            sourceParameter: "D",
            consumerAlias: "local_D",
          },
        ],
      },
    })
  );
  const applied = toRecord(
    await coordinators.execute({
      operationId: "references.refresh",
      input: {
        ...applyInput(directory, String(planned["planId"])),
        requestId: "native-apply-refresh",
      },
    })
  );
  assert.equal(applied["invocationStatus"], "blocked");
  assert.deepEqual(
    (applied["blocked"] as Record<string, unknown>[]).map(
      (row) => row["reason"]
    ),
    ["shippedUiWatcherUnavailable"]
  );
  assert.deepEqual(
    submitted.map((row) => (row.data as Record<string, unknown>)["action"]),
    ["graph"]
  );
});
