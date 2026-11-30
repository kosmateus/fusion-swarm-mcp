import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import * as fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import type {
  BrokerPort,
  BrokerSnapshot,
  ExecuteRequest,
  JobState,
  JobView,
} from "../src/contracts";
import { createCoordinatorPort } from "../src/composition/coordinators";
import { openDocumentSaveOnceJournal } from "../src/composition/document-save-journal";
import { createMcpDispatcher } from "../src/mcp/dispatcher";
import { preparePinnedPython } from "../src/runtime/python";
import type {
  DocumentSaveOnceContext,
  DocumentSaveOncePorts,
  DocumentSaveOnceRequest,
  SaveJournal,
  SaveRecord,
} from "../src/coordinators/document-save-once";
import {
  executeDocumentSaveOnce,
  saveBindingFor,
} from "../src/coordinators/document-save-once";

const hash = (value: string): string =>
  createHash("sha256").update(value, "utf8").digest("hex");

const reportPath = path.join(os.tmpdir(), "document-save-once-" + randomUUID());
const ownedDirectories = [reportPath];

const request: DocumentSaveOnceRequest = {
  requestId: "save-request-42",
  operationId: "save-operation-42",
  projectId: "project-42",
  fileId: "file-42",
  creationId: "creation-42",
  expectedVersion: 7,
  reportPath,
  confirm: true,
  description: "Authorized fmcad save save-operation-42",
  timeBudgetMs: 1000,
};

const context: DocumentSaveOnceContext = {
  doc: "Owned Save Fixture",
  docId: request.creationId,
  docFileId: request.fileId,
  projectId: request.projectId,
};

const snapshot = (
  patch: Partial<{
    version: number | null;
    saved: boolean;
    modified: boolean;
    isComplete: boolean | null;
  }> = {}
) => ({
  creationId: request.creationId,
  fileId: request.fileId,
  projectId: request.projectId,
  version: 7,
  saved: true,
  modified: true,
  isComplete: true,
  ...patch,
});

const memoryPorts = (
  options: {
    readonly saveStatus?: "accepted" | "unknown" | "blocked";
    readonly initialModified?: boolean;
    readonly after?: ReturnType<typeof snapshot>;
    readonly failClaim?: boolean;
  } = {}
) => {
  const records: SaveRecord[] = [];
  const calls = { status: 0, save: 0 };
  let locked = false;
  const journal: SaveJournal = {
    load: async () => ({
      records,
      binding: saveBindingFor(request),
    }),
    acquireSubmission: async () => {
      if (locked) return null;
      locked = true;
      return async () => {
        locked = false;
      };
    },
    submissionExists: async () => locked,
    append: async (_binding, current, evidence) => {
      if (options.failClaim && evidence.status === "submit_uncertain")
        throw new Error("claim write failed");
      current.push({ result: evidence });
    },
  };
  const ports: DocumentSaveOncePorts = {
    openJournal: async () => journal,
    status: async (_context, requestId) => {
      const index = calls.status++;
      const value =
        index === 0
          ? snapshot({
              modified: options.initialModified ?? true,
            })
          : (options.after ??
            snapshot({ version: 8, modified: false, isComplete: true }));
      return {
        status: "read",
        requestId,
        document: {
          name: context.doc!,
          creationId: request.creationId,
          fileId: request.fileId,
        },
        sourceHash: hash("status-source-" + String(index)),
        nativePayloadHash: hash("status-native-" + String(index)),
        nativeRpcHash: hash("status-rpc-" + String(index)),
        snapshot: value,
      };
    },
    save: async () => {
      calls.save++;
      const status = options.saveStatus ?? "accepted";
      return {
        status,
        accepted: status === "accepted" ? true : null,
        changed: true,
        ...(status === "unknown" ? { reason: "response was lost" } : {}),
        evidence: {
          requestId: "save-child-42",
          state: status,
          sourceHash: hash("caller"),
          nativePayloadHash: hash("native"),
          nativeRpcHash: hash("rpc"),
        },
      };
    },
    now: () => 0,
    sleep: async () => {},
  };
  return { calls, journal, ports, records };
};

test("one-shot save publishes a durable claim first and never replays its request", async () => {
  const fake = memoryPorts();
  const first = await executeDocumentSaveOnce(request, context, fake.ports);
  assert.equal(first.status, "complete");
  assert.equal(first.success, true);
  assert.equal(first.replayedReceipt, false);
  assert.deepEqual(
    fake.records.map((record) => record.result["status"]),
    ["submit_uncertain", "accepted", "complete"]
  );
  assert.equal(fake.calls.status, 2);
  assert.equal(fake.calls.save, 1);

  const replay = await executeDocumentSaveOnce(request, context, fake.ports);
  assert.equal(replay.status, "complete");
  assert.equal(replay.replayedReceipt, true);
  assert.equal(fake.calls.save, 1);
  assert.equal(fake.calls.status, 2);
});

test("an uncertain save result stays UNKNOWN and the same identity is never resubmitted", async () => {
  const fake = memoryPorts({ saveStatus: "unknown" });
  const first = await executeDocumentSaveOnce(request, context, fake.ports);
  assert.equal(first.status, "unknown");
  assert.equal(fake.calls.save, 1);
  const replay = await executeDocumentSaveOnce(request, context, fake.ports);
  assert.equal(replay.status, "unknown");
  assert.equal(replay.replayedReceipt, true);
  assert.equal(fake.calls.save, 1);
  assert.equal(fake.calls.status, 1);
});

test("clean saved target is a no-op and claim persistence failure prevents save", async () => {
  const clean = memoryPorts({ initialModified: false });
  const noop = await executeDocumentSaveOnce(
    { ...request, requestId: "save-clean-42" },
    context,
    clean.ports
  );
  assert.equal(noop.status, "noop");
  assert.equal(noop.success, true);
  assert.equal(clean.calls.save, 0);

  const failedClaim = memoryPorts({ failClaim: true });
  const blocked = await executeDocumentSaveOnce(
    { ...request, requestId: "save-claim-fail-42" },
    context,
    failedClaim.ports
  );
  assert.equal(blocked.status, "blocked");
  assert.equal(failedClaim.calls.save, 0);
});

test("input and context guards reject changes before opening a journal", async () => {
  let opened = 0;
  const fake = memoryPorts();
  const ports = {
    ...fake.ports,
    openJournal: async (
      ...args: Parameters<DocumentSaveOncePorts["openJournal"]>
    ) => {
      opened++;
      return fake.ports.openJournal(...args);
    },
  };
  await assert.rejects(validateBadInput(), /confirm must be boolean true/);
  const result = await executeDocumentSaveOnce(
    request,
    { ...context, projectId: "another-project" },
    ports
  );
  assert.equal(result.status, "blocked");
  assert.equal(opened, 0);
});

const validateBadInput = () =>
  executeDocumentSaveOnce(
    { ...request, confirm: "true" } as unknown,
    context,
    memoryPorts().ports
  );

test("filesystem receipt is observer-compatible and binds its exact target", async () => {
  await fs.mkdir(reportPath);
  const uniqueRequest = { ...request, requestId: "save-durable-42" };
  const binding = saveBindingFor(uniqueRequest);
  const journal = await openDocumentSaveOnceJournal(
    uniqueRequest,
    binding,
    true
  );
  const records: SaveRecord[] = [];
  const claim = {
    status: "submit_uncertain" as const,
    accepted: null,
    changed: true,
    baselineVersion: uniqueRequest.expectedVersion,
  };
  await journal.append(binding, records, claim);
  const loaded = await journal.load();
  assert.equal(loaded.records.length, 1);
  assert.equal(loaded.binding.requestHash, binding.requestHash);
  assert.equal(loaded.records[0]?.result.status, "submit_uncertain");
  assert.equal(await journal.submissionExists(), false);
});

const brokerSnapshot: BrokerSnapshot = {
  instanceId: "document-save-once-test",
  generation: 1,
  paused: false,
  active: null,
  unresolved: 0,
};

test("public MCP coordinator submits exact status and one private save child with hash evidence", async () => {
  const publicReportPath = await fs.mkdtemp(
    path.join(os.tmpdir(), "document-save-mcp-")
  );
  ownedDirectories.push(publicReportPath);
  const submitted: ExecuteRequest[] = [];
  let readbacks = 0;
  let rpcId = 0;
  const broker: BrokerPort = {
    submit: async (_clientId, executeRequest) => {
      submitted.push(executeRequest);
      const currentId = "save-rpc-" + String(rpcId++);
      const isSave = executeRequest.code.includes("def _document_save_native(");
      const output = isSave
        ? {
            status: "accepted",
            accepted: true,
            saveAttempted: true,
            changed: true,
          }
        : {
            creationId: request.creationId,
            saved: true,
            modified: readbacks++ === 0,
            fileId: request.fileId,
            version: readbacks === 1 ? 7 : 8,
            isComplete: true,
            projectId: request.projectId,
          };
      const result: JobView = {
        id: currentId,
        requestId: executeRequest.requestId,
        state: "succeeded" satisfies JobState,
        sourceHash: hash(executeRequest.code),
        result: {
          stdout: JSON.stringify(output),
          stderr: "",
          returnValue: null,
        },
      };
      return result;
    },
    get: async () => {
      throw Object.assign(new Error("not found"), { code: "JOB_NOT_FOUND" });
    },
    cancel: async () => {
      throw new Error("Save coordinator must not cancel a child");
    },
    status: async () => brokerSnapshot,
    control: async () => brokerSnapshot,
  };
  const clientId = "save-once-public-test";
  const coordinators = createCoordinatorPort({
    broker,
    clientId,
    sourceRoot: process.cwd(),
  });
  const dispatch = createMcpDispatcher(broker, clientId, coordinators);
  const result = await dispatch({
    jsonrpc: "2.0",
    id: 22,
    method: "tools/call",
    params: {
      name: "run_coordinator",
      arguments: {
        operationId: "document.save.once",
        input: {
          data: { ...request, reportPath: publicReportPath },
          doc: context.doc,
          docId: context.docId,
          docFileId: context.docFileId,
          projectId: context.projectId,
        },
      },
    },
  });
  assert.ok(result && "result" in result);
  const envelope = result.result as Record<string, unknown>;
  const structured = envelope["structuredContent"] as Record<string, unknown>;
  assert.equal(structured["status"], "complete");
  assert.equal(structured["success"], true);
  assert.equal(submitted.length, 3);
  const save = submitted.find((item) =>
    item.code.includes("def _document_save_native(")
  );
  assert.ok(save);
  assert.equal(save.requestId, structuredChildRequestId(structured));
  assert.equal(save.document.name, context.doc);
  assert.equal(save.document.creationId, context.docId);
  assert.equal(save.document.fileId, context.docFileId);
  assert.equal(save.document.version, request.expectedVersion);
  assert.equal(save.activateDocument, false);
  assert.equal(save.documentBinding, "__swarm_document__");
  const child = structured["saveChild"] as Record<string, unknown>;
  assert.equal(child["sourceHash"], hash(save.code));
  const native = preparePinnedPython(
    save.code,
    save.document,
    save.resultMode,
    save.activateDocument,
    save.documentBinding
  );
  assert.equal(child["nativePayloadHash"], native.wireHash);
  assert.equal(
    child["nativeRpcHash"],
    hash(
      JSON.stringify({
        jsonrpc: "2.0",
        id: "save-rpc-1",
        method: "tools/call",
        params: {
          name: "execute_python",
          arguments: { code: native.code, persistent: false },
        },
      })
    )
  );
  assert.equal((structured["childReadbacks"] as unknown[]).length, 2);
});

const structuredChildRequestId = (result: Record<string, unknown>): string => {
  const child = result["saveChild"];
  assert.ok(child && typeof child === "object");
  return String((child as Record<string, unknown>)["requestId"]);
};

test.after(async () => {
  await Promise.all(
    ownedDirectories.map((directory) =>
      fs.rm(directory, { recursive: true, force: true })
    )
  );
});
