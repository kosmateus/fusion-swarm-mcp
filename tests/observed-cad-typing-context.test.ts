import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import * as fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import test from "node:test";
import {
  decodeExecuteRequest,
  hostOperationRequestId,
  type BrokerPort,
  type BrokerSnapshot,
  type ExecuteRequest,
  type JobView,
  type OperationRequest,
} from "../src/contracts";
import { cadObservedChildRequestId } from "../src/cad/observed-advance";
import { assertRawCadAdmissionRequest } from "../src/cad/admission-context";
import type { CadObservationJournal } from "../src/cad/observed-advance";
import { createCadObservationJournal } from "../src/cad/observed-journal";
import { cadMethod as curveInspectMethod } from "../src/cad/methods/curve-inspect";
import type { CadMethodModule } from "../src/cad/types";
import { createBrokerIpcClient } from "../src/ipc/client";
import { listenBrokerIpc } from "../src/ipc/server";
import { createMcpDispatcher } from "../src/mcp/dispatcher";
import { createObservedCadAdmission } from "../src/runtime/observed-cad-admission";
import { createPythonAdmission } from "../src/python";
import { preparePinnedPython } from "../src/runtime/python";

const hash = (value: string): string =>
  createHash("sha256").update(value).digest("hex");

const operation: OperationRequest = {
  requestId: "document-status-host-typing",
  operation: "document.status",
  data: {},
  document: { name: "Owned", creationId: "owned" },
  timeoutMs: 4_321,
};

const code = `def read_status(document: "_SyntheticDocumentStatus") -> str:
    return document.status
`;
const typeCheckPrelude = `from typing import Protocol

class _SyntheticDocumentStatus(Protocol):
    status: str
`;
const buildId = hash("observed-cad-typing-context-build");
const clientId = "observed-cad-typing-context-client";

type ObservedAdmission = ReturnType<typeof createObservedCadAdmission>;
type AdmissionContext = NonNullable<
  Awaited<ReturnType<ObservedAdmission["resolveAdmissionContext"]>>
>;
type Mutation = "source" | "context" | "document" | "resultMode" | "timeout";

interface AdmissionEvidence {
  readonly context: AdmissionContext;
  readonly nativeCode: string;
  readonly admissionCode: string;
  readonly wireHash: string;
  readonly status: string;
  readonly diagnostics: readonly unknown[];
}

const syntheticMethod: CadMethodModule = {
  operation: "document.status",
  roots: [],
  conditions: {},
  definitions: [],
  sources: [],
  buildWrapper: () => code,
  createObservedPlanner: ({ build }) => ({
    currentBuildId: () => build.currentBuildId(),
    withBuild: (expected, admit) => build.withBuild(expected, admit),
    next: (root, observations) => {
      assert.deepEqual(observations, []);
      const request: ExecuteRequest = {
        requestId: cadObservedChildRequestId(root, 0),
        document: root.input.document,
        code,
        ...(root.input.timeoutMs === undefined
          ? {}
          : { timeoutMs: root.input.timeoutMs }),
        resultMode: "capture",
        activateDocument: false,
      };
      return {
        kind: "execute",
        prepared: {
          request,
          sourceHash: hash(code),
          typeCheckPrelude,
        },
      };
    },
  }),
};

const changedRequest = (
  request: ExecuteRequest,
  mutation: Mutation
): ExecuteRequest => {
  switch (mutation) {
    case "source":
      return { ...request, code: `${request.code}\n# changed` };
    case "document":
      return { ...request, document: { name: "Other", creationId: "other" } };
    case "resultMode":
      return {
        ...request,
        resultMode: request.resultMode === "none" ? "capture" : "none",
      };
    case "timeout":
      return { ...request, timeoutMs: (request.timeoutMs ?? 0) + 1 };
    case "context":
      return request;
  }
};

class FakeBroker implements BrokerPort {
  readonly sent: {
    readonly raw: ExecuteRequest;
    readonly decoded: ExecuteRequest;
  }[] = [];
  readonly accepted: ExecuteRequest[] = [];
  readonly evidence: AdmissionEvidence[] = [];
  readonly admissionFailures: unknown[] = [];
  readonly jobs = new Map<string, JobView>();
  submitAttempts = 0;
  sdkDispatches = 0;

  constructor(
    private readonly admit: (
      request: ExecuteRequest
    ) => Promise<AdmissionEvidence>,
    private readonly mutation?: Mutation,
    private readonly loseReplyAfterAccept = false
  ) {}

  async submit(client: string, raw: ExecuteRequest): Promise<JobView> {
    this.submitAttempts += 1;
    const decoded = decodeExecuteRequest(raw);
    this.sent.push({ raw, decoded });
    const request = this.mutation
      ? changedRequest(decoded, this.mutation)
      : decoded;
    let evidence: AdmissionEvidence;
    try {
      evidence = await this.admit(request);
    } catch (error) {
      this.admissionFailures.push(error);
      throw error;
    }
    this.evidence.push(evidence);
    this.sdkDispatches += 1;
    this.accepted.push(request);
    const job: JobView = {
      id: `job-${this.submitAttempts}`,
      requestId: request.requestId,
      state: "queued",
      sourceHash: hash(request.code),
    };
    this.jobs.set(JSON.stringify([client, request.requestId]), job);
    if (this.loseReplyAfterAccept)
      throw new Error("Accepted child reply lost; outcome is UNKNOWN");
    return job;
  }

  async get(client: string, requestId: string): Promise<JobView> {
    const job = this.jobs.get(JSON.stringify([client, requestId]));
    if (!job)
      throw Object.assign(new Error("NOT_FOUND"), { code: "NOT_FOUND" });
    return job;
  }

  async cancel(client: string, requestId: string): Promise<JobView> {
    const job = await this.get(client, requestId);
    const cancelled = { ...job, state: "cancelled" as const };
    this.jobs.set(JSON.stringify([client, requestId]), cancelled);
    return cancelled;
  }

  setSucceeded(
    client: string,
    requestId: string,
    result: NonNullable<JobView["result"]>
  ): void {
    const key = JSON.stringify([client, requestId]);
    const job = this.jobs.get(key);
    assert.ok(job);
    this.jobs.set(key, { ...job, state: "succeeded", result });
  }

  async status(): Promise<BrokerSnapshot> {
    return {
      instanceId: "synthetic",
      generation: 1,
      paused: false,
      active: null,
      unresolved: 0,
    };
  }

  async control(): Promise<BrokerSnapshot> {
    return this.status();
  }
}

const createFixture = async (
  options: {
    readonly mutation?: Mutation;
    readonly loseReplyAfterAccept?: boolean;
    readonly methods?: readonly CadMethodModule[];
  } = {}
) => {
  const directory = fs.mkdtempSync(
    path.join(os.tmpdir(), "observed-cad-typing-context-")
  );
  const journalDirectory = path.join(directory, "journal");
  const openJournal = (): CadObservationJournal => {
    const diskJournal = createCadObservationJournal(journalDirectory);
    return {
      read: async (key) => {
        const value = await diskJournal.read(key);
        if (
          options.mutation !== "context" ||
          !key.startsWith("admission-context/") ||
          typeof value !== "string"
        )
          return value;
        const context = JSON.parse(value) as Record<string, unknown>;
        if (typeof context["typeCheckPrelude"] !== "string") return value;
        const changedPrelude = `${context["typeCheckPrelude"]}# changed\n`;
        context["typeCheckPrelude"] = changedPrelude;
        context["contextHash"] = hash(changedPrelude);
        return JSON.stringify(context);
      },
      create: (key, value) => diskJournal.create(key, value),
    };
  };
  let journal = openJournal();
  const admission = createPythonAdmission({
    typingRoot: path.join(process.cwd(), "runtime/python/typing"),
    pythonExecutable: process.env["FMCAD_PYTHON"] ?? "python3",
  });
  let observed: ObservedAdmission | undefined;
  const broker = new FakeBroker(
    async (request) => {
      if (!observed) throw new Error("Observed admission is not initialized");
      const context = await observed.resolveAdmissionContext({
        jobId: "synthetic-document-status",
        request,
        hashes: {
          inputHash: hash(JSON.stringify(request)),
          sourceHash: hash(request.code),
        },
      });
      if (!context?.typeCheckPrelude)
        throw new Error("Expected host-only typing context");
      const native = preparePinnedPython(
        request.code,
        request.document,
        request.resultMode,
        request.activateDocument,
        request.documentBinding,
        [],
        context.typeCheckPrelude
      );
      const prepared = admission.prepare(native.admissionCode);
      const checked = await admission.check(prepared);
      checked.fence(native.admissionCode);
      return {
        context,
        nativeCode: native.code,
        admissionCode: native.admissionCode,
        wireHash: native.wireHash,
        status: checked.report.status,
        diagnostics: checked.report.diagnostics,
      };
    },
    options.mutation,
    options.loseReplyAfterAccept
  );
  const createObserved = () =>
    createObservedCadAdmission({
      sourceRoot: process.cwd(),
      buildId,
      methods: options.methods ?? [syntheticMethod],
      journal,
      broker,
      fallback: async () =>
        assert.fail("Synthetic method must use observation"),
      assertOwner: () => {},
    });
  observed = createObserved();
  const endpoint = path.join(directory, "broker.sock");
  const server = await listenBrokerIpc(
    endpoint,
    async (message) => {
      if (!observed) throw new Error("Observed admission is not initialized");
      switch (message.method) {
        case "cad-submit":
          return observed.submitOperation(message.clientId, message.input);
        case "get":
          return observed.get(message.clientId, message.input.requestId);
        case "cancel":
          return observed.cancel(message.clientId, message.input.requestId);
        case "submit":
          assertRawCadAdmissionRequest(message.input);
          return broker.submit(message.clientId, message.input);
        case "status":
          return broker.status();
        case "control":
          return broker.control();
        case "discover-open-documents":
          return assert.fail("Unexpected document discovery");
      }
    },
    { assertOwner: () => {} }
  );
  const publicFrames: string[] = [];
  const clientPort = createBrokerIpcClient(endpoint, {
    captureRequestFrame: (frame) => publicFrames.push(frame.toString("utf8")),
  });
  return {
    admission,
    broker,
    client: clientPort,
    publicFrames,
    observed: (): ObservedAdmission => {
      if (!observed) throw new Error("Observed admission is not initialized");
      return observed;
    },
    reopen: () => {
      journal = openJournal();
      observed = createObserved();
    },
    close: async () => {
      await server.close();
      fs.rmSync(directory, { recursive: true, force: true });
    },
  };
};

test("private typing context remains bound when cancelling the persisted child after restart", async () => {
  for (const loseReplyAfterAccept of [false, true]) {
    const fixture = await createFixture({ loseReplyAfterAccept });
    try {
      const submitted = await fixture.client.submitOperation(
        clientId,
        operation
      );
      const childId = fixture.broker.accepted[0]!.requestId;
      fixture.reopen();
      const cancelled = await fixture.client.cancel(
        clientId,
        submitted.requestId
      );
      assert.equal(cancelled.requestId, submitted.requestId);
      assert.equal(cancelled.state, "cancelled");
      assert.equal(cancelled.result, undefined);
      fixture.reopen();
      assert.equal(
        (await fixture.client.get(clientId, submitted.requestId)).state,
        "cancelled"
      );
      assert.equal(
        (await fixture.client.submitOperation(clientId, operation)).state,
        "cancelled"
      );
      assert.equal(fixture.broker.submitAttempts, 1);
      assert.equal(fixture.broker.sdkDispatches, 1);
      assert.equal(
        fixture.broker.evidence[0]!.context.typeCheckPrelude,
        typeCheckPrelude
      );
      await assert.rejects(fixture.client.get(clientId, childId), {
        code: "CAD_OBSERVATION_CONFLICT",
      });
      await assert.rejects(fixture.client.cancel(clientId, childId), {
        code: "CAD_OBSERVATION_CONFLICT",
      });
      assert.equal(fixture.broker.submitAttempts, 1);
    } finally {
      await fixture.close();
    }
  }
});

test("public IPC preserves host-only typing context through normalized admission and UNKNOWN restart", async () => {
  const fixture = await createFixture({ loseReplyAfterAccept: true });
  try {
    const rootRequestId = hostOperationRequestId(clientId, operation.requestId);
    const submitted = await fixture.client.submitOperation(clientId, operation);
    assert.equal(submitted.requestId, rootRequestId);
    assert.equal(submitted.state, "needs_reconciliation");
    assert.equal(fixture.broker.submitAttempts, 1);
    assert.equal(fixture.broker.accepted.length, 1);
    assert.equal(fixture.broker.sdkDispatches, 1);

    const sent = fixture.broker.sent[0]!;
    const evidence = fixture.broker.evidence[0]!;
    const normalizedInputHash = hash(JSON.stringify(sent.decoded));
    assert.notEqual(
      hash(JSON.stringify(sent.raw)),
      normalizedInputHash,
      "the pre-decode JSON hash reproduces the former property-order failure"
    );
    assert.equal(evidence.context.inputHash, normalizedInputHash);
    assert.equal(evidence.context.sourceHash, hash(sent.decoded.code));
    assert.equal(evidence.context.typeCheckPrelude, typeCheckPrelude);
    assert.equal(evidence.status, "passed");
    assert.deepEqual(evidence.diagnostics, []);
    assert.equal(Object.hasOwn(sent.raw, "typeCheckPrelude"), false);
    assert.equal(Object.hasOwn(sent.decoded, "typeCheckPrelude"), false);
    assert.equal(sent.decoded.code, code);
    assert.doesNotMatch(
      sent.decoded.code,
      /from typing import Protocol|class _SyntheticDocumentStatus|TYPE_CHECKING/
    );
    assert.doesNotMatch(
      evidence.nativeCode,
      /from typing import Protocol|class _SyntheticDocumentStatus|TYPE_CHECKING/
    );
    assert.equal(evidence.wireHash, hash(evidence.nativeCode));
    assert.match(
      evidence.admissionCode,
      /class _SyntheticDocumentStatus\(Protocol\)/
    );
    assert.equal(fixture.publicFrames.length, 1);
    assert.doesNotMatch(
      fixture.publicFrames[0]!,
      /typeCheckPrelude|_SyntheticDocumentStatus|Protocol/
    );

    const withoutContext = preparePinnedPython(
      sent.decoded.code,
      sent.decoded.document,
      sent.decoded.resultMode,
      sent.decoded.activateDocument,
      sent.decoded.documentBinding
    );
    await assert.rejects(
      () =>
        fixture.admission.check(
          fixture.admission.prepare(withoutContext.admissionCode)
        ),
      { code: "PYTHON_CHECK_REJECTED" }
    );

    fixture.reopen();
    const reopenedContext = await fixture.observed().resolveAdmissionContext({
      jobId: "synthetic-document-status-after-reopen",
      request: sent.decoded,
      hashes: {
        inputHash: normalizedInputHash,
        sourceHash: hash(sent.decoded.code),
      },
    });
    assert.equal(reopenedContext?.typeCheckPrelude, typeCheckPrelude);
    assert.equal(reopenedContext?.inputHash, normalizedInputHash);
    assert.equal(
      (await fixture.client.get(clientId, rootRequestId)).state,
      "needs_reconciliation"
    );
    assert.equal(
      (await fixture.client.submitOperation(clientId, operation)).state,
      "needs_reconciliation"
    );
    assert.equal(fixture.broker.submitAttempts, 1);
    assert.equal(fixture.broker.accepted.length, 1);
    assert.equal(fixture.broker.sdkDispatches, 1);
  } finally {
    await fixture.close();
  }
});

test("mutated source, context, document, result mode, and timeout fail before broker acceptance", async () => {
  for (const mutation of [
    "source",
    "context",
    "document",
    "resultMode",
    "timeout",
  ] satisfies readonly Mutation[]) {
    const fixture = await createFixture({ mutation });
    try {
      await assert.rejects(
        () => fixture.client.submitOperation(clientId, operation),
        { code: "NOT_FOUND" },
        mutation
      );
      assert.equal(fixture.broker.submitAttempts, 1, mutation);
      assert.equal(fixture.broker.accepted.length, 0, mutation);
      assert.equal(fixture.broker.evidence.length, 0, mutation);
      assert.equal(fixture.broker.admissionFailures.length, 1, mutation);
      const failure = fixture.broker.admissionFailures[0];
      assert.ok(failure instanceof Error, mutation);
      assert.equal(
        "code" in failure ? failure.code : undefined,
        "CAD_OBSERVATION_CONFLICT",
        mutation
      );
      assert.equal(fixture.broker.sdkDispatches, 0, mutation);
    } finally {
      await fixture.close();
    }
  }
});

test("raw IPC cannot replay another client's observed child after journal restart", async () => {
  const fixture = await createFixture();
  try {
    await fixture.client.submitOperation(clientId, operation);
    assert.equal(fixture.broker.sdkDispatches, 1);
    const acceptedChild = fixture.broker.accepted[0]!;
    assert.match(acceptedChild.requestId, /^cad-observed:/);
    fixture.reopen();
    await assert.rejects(
      () => fixture.client.submit("different-client", acceptedChild),
      { code: "CAD_ADMISSION_CONFLICT" }
    );
    assert.equal(fixture.broker.submitAttempts, 1);
    assert.equal(fixture.broker.sdkDispatches, 1);
    await assert.rejects(() => fixture.client.submit(clientId, acceptedChild), {
      code: "CAD_ADMISSION_CONFLICT",
    });
    assert.equal(fixture.broker.submitAttempts, 1);
    assert.equal(fixture.broker.sdkDispatches, 1);
  } finally {
    await fixture.close();
  }
});

const curveInspectOperation: OperationRequest = {
  requestId: "curve-inspect-host-typing",
  operation: "curve.inspect",
  data: {
    schemaVersion: 1,
    sketch: "Profile",
    frame: "sketch",
    entities: [{ token: "curve-token" }],
  },
  document: {
    name: "Curve inspect",
    creationId: "curve-inspect-public",
  },
};

const runCurveKindObservation = (
  request: ExecuteRequest,
  input: OperationRequest,
  aliases: Readonly<Record<string, string | null>>
): NonNullable<JobView["result"]> => {
  const run = spawnSync(
    process.env["FMCAD_PYTHON"] ?? "python3",
    [
      "-I",
      "-S",
      "-B",
      path.resolve("tests/fixtures/curve-inspect-kind-observation-oracle.py"),
    ],
    {
      input: JSON.stringify({
        code: request.code,
        document: input.document,
        aliases,
      }),
      encoding: "utf8",
      timeout: 5000,
    }
  );
  assert.equal(run.error, undefined, run.error?.message);
  assert.equal(run.status, 0, run.stderr || run.stdout);
  return { stdout: run.stdout, stderr: "", returnValue: null };
};

const curveAliasResult = (
  input: OperationRequest,
  aliases: Readonly<Record<string, string | null>>
): NonNullable<JobView["result"]> => ({
  stdout: JSON.stringify({
    version: 1,
    document: {
      name: input.document.name,
      creationId: input.document.creationId,
    },
    aliases,
  }),
  stderr: "",
  returnValue: null,
});

test("public MCP curve.inspect binds alias, kind, and execute children before Native admission", async () => {
  const fixture = await createFixture({ methods: [curveInspectMethod] });
  try {
    const curveClientId = "curve-inspect-typing-context-client";
    const rootRequestId = hostOperationRequestId(
      curveClientId,
      curveInspectOperation.requestId
    );
    const dispatch = createMcpDispatcher(
      fixture.client,
      curveClientId,
      { execute: async () => assert.fail("Unexpected coordinator request") },
      fixture.client
    );
    const call = (id: number, name: string, args: object) =>
      dispatch({
        jsonrpc: "2.0",
        id,
        method: "tools/call",
        params: { name, arguments: args },
      });
    const assertNativeAdmission = (index: number): ExecuteRequest => {
      const sent = fixture.broker.sent[index]!;
      const evidence = fixture.broker.evidence[index]!;
      assert.equal(
        evidence.context.inputHash,
        hash(JSON.stringify(sent.decoded))
      );
      assert.equal(evidence.context.sourceHash, hash(sent.decoded.code));
      assert.equal(
        evidence.context.contextHash,
        hash(evidence.context.typeCheckPrelude)
      );
      assert.ok(evidence.context.typeCheckPrelude.trim());
      assert.ok(
        evidence.admissionCode.includes(
          JSON.stringify(evidence.context.typeCheckPrelude).slice(1, -1)
        )
      );
      assert.equal(evidence.status, "passed");
      assert.deepEqual(evidence.diagnostics, []);
      assert.equal(evidence.wireHash, hash(evidence.nativeCode));
      assert.equal(sent.raw.code, sent.decoded.code);
      assert.equal(sent.raw.requestId, sent.decoded.requestId);
      assert.equal(Object.hasOwn(sent.raw, "typeCheckPrelude"), false);
      assert.equal(Object.hasOwn(sent.decoded, "typeCheckPrelude"), false);
      assert.doesNotMatch(
        evidence.nativeCode,
        /from typing import Protocol|class CadContext\w*\(Protocol\)/
      );
      return sent.decoded;
    };

    const submitted = await call(1, "execute_cad", curveInspectOperation);
    assert.ok(submitted && "result" in submitted);
    assert.equal(fixture.broker.sent.length, 1);
    const aliasChild = assertNativeAdmission(0);
    assert.match(aliasChild.code, /'aliases': aliases/);
    fixture.broker.setSucceeded(
      curveClientId,
      aliasChild.requestId,
      curveAliasResult(curveInspectOperation, { Profile: null })
    );

    const kindQueued = await call(2, "get_request", {
      requestId: rootRequestId,
    });
    assert.ok(kindQueued && "result" in kindQueued);
    assert.equal(fixture.broker.sent.length, 2);
    const kindChild = assertNativeAdmission(1);
    assert.match(kindChild.code, /slots: list\[JsonRecord\]/);
    fixture.broker.setSucceeded(
      curveClientId,
      kindChild.requestId,
      runCurveKindObservation(kindChild, curveInspectOperation, {
        Profile: null,
      })
    );

    const executeQueued = await call(3, "get_request", {
      requestId: rootRequestId,
    });
    assert.ok(executeQueued && "result" in executeQueued);
    assert.equal(fixture.broker.sent.length, 3);
    const executeChild = assertNativeAdmission(2);
    assert.match(
      executeChild.code,
      /result = curve_inspect\(ctx, data, expected_slots\)/
    );
    fixture.broker.setSucceeded(curveClientId, executeChild.requestId, {
      stdout: "{}",
      stderr: "",
      returnValue: null,
    });
    const finished = await call(4, "get_request", {
      requestId: rootRequestId,
    });
    assert.ok(finished && "result" in finished);
    assert.equal(fixture.broker.sent.length, 3);
    assert.ok(
      fixture.publicFrames.every(
        (frame) => !/typeCheckPrelude|CadContext\w*Protocol/.test(frame)
      )
    );
  } finally {
    await fixture.close();
  }
});

test("public MCP curve.inspect fails closed on changed alias-child admission bindings", async () => {
  for (const mutation of [
    "source",
    "context",
    "document",
    "resultMode",
    "timeout",
  ] satisfies readonly Mutation[]) {
    const fixture = await createFixture({
      methods: [curveInspectMethod],
      mutation,
    });
    try {
      const curveClientId = `curve-inspect-mutated-${mutation}`;
      const dispatch = createMcpDispatcher(
        fixture.client,
        curveClientId,
        { execute: async () => assert.fail("Unexpected coordinator request") },
        fixture.client
      );
      const response = await dispatch({
        jsonrpc: "2.0",
        id: 1,
        method: "tools/call",
        params: { name: "execute_cad", arguments: curveInspectOperation },
      });
      assert.ok(response && "error" in response, mutation);
      assert.equal(fixture.broker.submitAttempts, 1, mutation);
      assert.equal(fixture.broker.accepted.length, 0, mutation);
      assert.equal(fixture.broker.evidence.length, 0, mutation);
      assert.equal(fixture.broker.admissionFailures.length, 1, mutation);
      const failure = fixture.broker.admissionFailures[0];
      assert.ok(failure instanceof Error, mutation);
      assert.equal(
        "code" in failure ? failure.code : undefined,
        "CAD_OBSERVATION_CONFLICT",
        mutation
      );
      assert.equal(fixture.broker.sdkDispatches, 0, mutation);
    } finally {
      await fixture.close();
    }
  }
});
