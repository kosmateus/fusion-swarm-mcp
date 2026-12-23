import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { execFile, execFileSync, spawnSync } from "node:child_process";
import * as fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { promisify } from "node:util";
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

const curveInspectOracle = JSON.parse(
  fs.readFileSync(
    path.resolve("tests/fixtures/curve-inspect-oracle.json"),
    "utf8"
  )
) as { readonly expected: unknown };
const curveInspectPublicVectors = JSON.parse(
  fs.readFileSync(
    path.resolve("tests/fixtures/curve-inspect-public-vectors.json"),
    "utf8"
  )
) as {
  readonly candidateCommit: string;
  readonly vectors: readonly {
    readonly name: string;
    readonly publicCallerSha256: string;
    readonly publicNativeSha256: string;
    readonly input: OperationRequest["data"];
    readonly aliases: Readonly<Record<string, string | null>>;
  }[];
};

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
    directory,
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

const parseJobStdout = (result: NonNullable<JobView["result"]>) => {
  if (
    typeof result !== "object" ||
    result === null ||
    Array.isArray(result) ||
    !("stdout" in result) ||
    typeof result["stdout"] !== "string"
  )
    throw new Error("Expected JSON stdout from the observed child");
  return JSON.parse(result["stdout"]) as unknown;
};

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
      /result = curve_inspect\(ctx, data, expected_slots, tolerance, maximum, deadline\)/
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

test("public CLI and MCP map four curve.inspect inputs to the frozen oracle and payload hashes", async () => {
  assert.equal(
    curveInspectPublicVectors.candidateCommit,
    "eba9f10b4c2241ca718e91daab17477271c25994"
  );
  const fixture = await createFixture({ methods: [curveInspectMethod] });
  const mcpClientId = "curve-inspect-public-mcp";
  let mcpCallId = 0;
  const dispatch = createMcpDispatcher(
    fixture.client,
    mcpClientId,
    { execute: async () => assert.fail("Unexpected coordinator request") },
    fixture.client
  );
  const callMcp = async (name: string, args: object): Promise<JobView> => {
    const response = await dispatch({
      jsonrpc: "2.0",
      id: ++mcpCallId,
      method: "tools/call",
      params: { name, arguments: args },
    });
    const result = (
      response as
        | { readonly result?: { readonly structuredContent?: unknown } }
        | undefined
    )?.result?.structuredContent;
    assert.ok(
      result && typeof result === "object",
      `${name}: ${JSON.stringify(response)}`
    );
    return result as JobView;
  };
  const runCli = async (...args: readonly string[]): Promise<JobView> => {
    const result = await promisify(execFile)(
      process.execPath,
      [
        path.resolve(__dirname, "../../dist/cli/index.js"),
        ...args,
        "--directory",
        fixture.directory,
      ],
      { encoding: "utf8", timeout: 60_000 }
    );
    assert.equal(result.stderr, "");
    return JSON.parse(result.stdout) as JobView;
  };
  const inspectPayload = (
    source: string,
    input: OperationRequest["data"],
    aliases: Readonly<Record<string, string | null>>
  ) => {
    const result = spawnSync(
      process.env["FMCAD_PYTHON"] ?? "python3",
      [
        "-I",
        "-S",
        "-B",
        path.resolve("tests/fixtures/curve-inspect-payload-oracle.py"),
      ],
      {
        input: JSON.stringify({
          fixture: curveInspectOracle,
          source,
          input,
          aliases,
        }),
        encoding: "utf8",
        timeout: 5_000,
      }
    );
    assert.equal(result.error, undefined, result.error?.message);
    assert.equal(result.status, 0, result.stderr || result.stdout);
    return JSON.parse(result.stdout) as {
      readonly status: string;
      readonly strokeCalls: number;
      readonly curvatureCalls: number;
      readonly derivativeCalls: number;
      readonly result: unknown;
    };
  };
  const actualPayloadMap: {
    readonly name: string;
    readonly surface: "cli" | "mcp";
    readonly callerSha256: string;
    readonly nativeSha256: string;
  }[] = [];
  const preparedPayloads: {
    readonly variant: string;
    readonly stage: string;
    readonly surface: "cli" | "mcp";
    readonly request: ExecuteRequest;
    readonly admissionStatus: string;
    readonly diagnostics: readonly unknown[];
    readonly inputHash: string;
    readonly sourceHash: string;
    readonly contextHash: string;
    readonly typeCheckPrelude: string;
    readonly nativeCode: string;
    readonly admissionCode: string;
    readonly wireHash: string;
  }[] = [];
  const captureNativeAdmission = (
    index: number,
    variant: string,
    stage: string,
    surface: "cli" | "mcp"
  ): ExecuteRequest => {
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
    assert.equal(evidence.status, "passed");
    assert.deepEqual(evidence.diagnostics, []);
    assert.equal(evidence.wireHash, hash(evidence.nativeCode));
    assert.equal(sent.raw.code, sent.decoded.code);
    assert.equal(Object.hasOwn(sent.raw, "typeCheckPrelude"), false);
    assert.equal(Object.hasOwn(sent.decoded, "typeCheckPrelude"), false);
    assert.equal(
      evidence.nativeCode.includes(evidence.context.typeCheckPrelude),
      false
    );
    preparedPayloads.push({
      variant,
      stage,
      surface,
      request: sent.decoded,
      admissionStatus: evidence.status,
      diagnostics: evidence.diagnostics,
      inputHash: evidence.context.inputHash,
      sourceHash: evidence.context.sourceHash,
      contextHash: evidence.context.contextHash,
      typeCheckPrelude: evidence.context.typeCheckPrelude,
      nativeCode: evidence.nativeCode,
      admissionCode: evidence.admissionCode,
      wireHash: evidence.wireHash,
    });
    return sent.decoded;
  };
  const preparedVariants: {
    readonly name: string;
    readonly surface: "cli" | "mcp";
    readonly clientId: string;
    readonly rootRequestId: string;
    readonly operationRequest: OperationRequest;
    readonly aliasObservations: {
      readonly childRequestId: string;
      readonly alias: string;
      readonly raw: string | null;
    }[];
    readonly kindObservation: {
      readonly childRequestId: string;
      readonly facts: unknown;
    };
    readonly result: unknown;
  }[] = [];

  try {
    for (const [index, vector] of curveInspectPublicVectors.vectors.entries()) {
      const surface = index === 0 ? "cli" : "mcp";
      const clientId =
        surface === "cli"
          ? `fs-cli:${process.getuid?.() ?? "local"}`
          : mcpClientId;
      const input: OperationRequest = {
        requestId: `curve-inspect-public-${vector.name}`,
        operation: "curve.inspect",
        data: vector.input,
        document: {
          name: "Curve inspect oracle",
          creationId: "curve-inspect-oracle",
        },
      };
      const firstSend = fixture.broker.sent.length;
      let submitted: JobView;
      if (surface === "cli") {
        const operationPath = path.join(
          fixture.directory,
          `${vector.name}-operation.json`
        );
        fs.writeFileSync(operationPath, JSON.stringify(input));
        submitted = await runCli("cad", operationPath);
      } else {
        submitted = await callMcp("execute_cad", input);
      }
      const rootRequestId = hostOperationRequestId(clientId, input.requestId);
      assert.equal(submitted.requestId, rootRequestId);
      const aliasNames = Object.keys(vector.aliases);
      const kindChildIndex = firstSend + aliasNames.length;
      const aliasObservations: {
        readonly childRequestId: string;
        readonly alias: string;
        readonly raw: string | null;
      }[] = [];

      const getRoot = async (): Promise<JobView> =>
        surface === "cli"
          ? runCli("get", rootRequestId)
          : callMcp("get_request", { requestId: rootRequestId });
      for (const [aliasIndex, name] of aliasNames.entries()) {
        const childIndex = firstSend + aliasIndex;
        assert.equal(fixture.broker.sent.length, childIndex + 1);
        const aliasChild = captureNativeAdmission(
          childIndex,
          vector.name,
          `alias-observation-${aliasIndex}`,
          surface
        );
        assert.ok(aliasChild.code.includes(JSON.stringify(name)), name);
        const aliasValue = vector.aliases[name];
        if (aliasValue === undefined)
          throw new Error(`Missing alias observation for ${name}`);
        const aliasResult = curveAliasResult(input, { [name]: aliasValue });
        const aliasFacts = parseJobStdout(aliasResult) as {
          readonly aliases: Readonly<Record<string, string | null>>;
        };
        const observedRaw = aliasFacts.aliases[name];
        if (observedRaw === undefined)
          throw new Error(`Alias observation did not return ${name}`);
        aliasObservations.push({
          childRequestId: aliasChild.requestId,
          alias: name,
          raw: observedRaw,
        });
        fixture.broker.setSucceeded(
          clientId,
          aliasChild.requestId,
          aliasResult
        );
        await getRoot();
      }

      const kindChild = captureNativeAdmission(
        kindChildIndex,
        vector.name,
        "kind-observation",
        surface
      );
      assert.match(kindChild.code, /slots: list\[JsonRecord\]/);
      const kindResult = runCurveKindObservation(
        kindChild,
        input,
        vector.aliases
      );
      const kindFacts = parseJobStdout(kindResult);
      fixture.broker.setSucceeded(clientId, kindChild.requestId, kindResult);
      await getRoot();
      const executeChildIndex = kindChildIndex + 1;
      assert.equal(fixture.broker.sent.length, executeChildIndex + 1);

      const executeChild = captureNativeAdmission(
        executeChildIndex,
        vector.name,
        "execute",
        surface
      );
      assert.match(
        executeChild.code,
        /result = curve_inspect\(ctx, data, expected_slots, tolerance, maximum, deadline\)/
      );
      actualPayloadMap.push({
        name: vector.name,
        surface,
        callerSha256: hash(executeChild.code),
        nativeSha256: fixture.broker.evidence[executeChildIndex]!.wireHash,
      });
      const oracle = inspectPayload(
        executeChild.code,
        vector.input,
        vector.aliases
      );
      assert.equal(oracle.status, "pass", vector.name);
      assert.equal(oracle.strokeCalls, 1, vector.name);
      assert.equal(oracle.curvatureCalls, 65, vector.name);
      assert.equal(oracle.derivativeCalls, 65, vector.name);
      assert.deepEqual(oracle.result, curveInspectOracle.expected, vector.name);
      fixture.broker.setSucceeded(clientId, executeChild.requestId, {
        stdout: JSON.stringify(oracle.result),
        stderr: "",
        returnValue: null,
      });

      const completed = await getRoot();
      assert.equal(completed.state, "succeeded", vector.name);
      const completedResult = completed.result as
        { readonly stdout?: string } | undefined;
      assert.deepEqual(
        JSON.parse(completedResult?.stdout ?? "null"),
        curveInspectOracle.expected,
        vector.name
      );
      preparedVariants.push({
        name: vector.name,
        surface,
        clientId,
        rootRequestId,
        operationRequest: input,
        aliasObservations,
        kindObservation: {
          childRequestId: kindChild.requestId,
          facts: kindFacts,
        },
        result: oracle.result,
      });
    }
    assert.equal(fixture.broker.sent.length, 11);
    assert.deepEqual(
      actualPayloadMap,
      curveInspectPublicVectors.vectors.map((vector, index) => ({
        name: vector.name,
        surface: index === 0 ? "cli" : "mcp",
        callerSha256: vector.publicCallerSha256,
        nativeSha256: vector.publicNativeSha256,
      }))
    );
    assert.ok(
      fixture.publicFrames.every(
        (frame) => !/typeCheckPrelude|CadContext\w*Protocol/.test(frame)
      )
    );
    const manifestDirectory =
      process.env["FMCAD_CURVE_INSPECT_PREPARED_MANIFEST_DIR"];
    if (manifestDirectory !== undefined) {
      const outputDirectory = path.resolve(manifestDirectory);
      fs.mkdirSync(outputDirectory, { recursive: true, mode: 0o700 });
      assert.equal(fs.statSync(outputDirectory).mode & 0o077, 0);
      assert.deepEqual(
        fs.readdirSync(outputDirectory),
        [],
        "Prepared manifest output directory must be empty"
      );
      const sourceFiles = [
        "src/cad/alias-observation-preparer.ts",
        "src/cad/compiler.ts",
        "src/cad/methods/curve-inspect.py",
        "src/cad/methods/curve-inspect.ts",
        "src/cad/observed-advance.ts",
        "src/cad/source-registry.ts",
        "src/runtime/observed-cad-admission.ts",
        "tests/fixtures/curve-inspect-kind-observation-oracle.py",
        "tests/fixtures/curve-inspect-oracle.json",
        "tests/fixtures/curve-inspect-payload-oracle.py",
        "tests/observed-cad-typing-context.test.ts",
      ];
      const manifestPayloads = preparedPayloads.map((payload) => {
        const stem = `${payload.variant}.${payload.stage}`;
        const files = {
          caller: `${stem}.caller.py`,
          native: `${stem}.native.py`,
          admission: `${stem}.admission.py`,
          typeCheckPrelude: `${stem}.type-check-prelude.py`,
        };
        for (const [kind, contents] of [
          ["caller", payload.request.code],
          ["native", payload.nativeCode],
          ["admission", payload.admissionCode],
          ["typeCheckPrelude", payload.typeCheckPrelude],
        ] as const)
          fs.writeFileSync(path.join(outputDirectory, files[kind]), contents, {
            encoding: "utf8",
            flag: "wx",
            mode: 0o600,
          });
        return {
          variant: payload.variant,
          stage: payload.stage,
          surface: payload.surface,
          request: {
            requestId: payload.request.requestId,
            document: payload.request.document,
            timeoutMs: payload.request.timeoutMs,
            resultMode: payload.request.resultMode,
            activateDocument: payload.request.activateDocument,
            documentBinding: payload.request.documentBinding,
          },
          files,
          callerUtf8Bytes: Buffer.byteLength(payload.request.code, "utf8"),
          callerSha256: hash(payload.request.code),
          nativeUtf8Bytes: Buffer.byteLength(payload.nativeCode, "utf8"),
          nativeSha256: hash(payload.nativeCode),
          nativeWireHash: payload.wireHash,
          admissionUtf8Bytes: Buffer.byteLength(payload.admissionCode, "utf8"),
          admissionSha256: hash(payload.admissionCode),
          typeCheckPreludeUtf8Bytes: Buffer.byteLength(
            payload.typeCheckPrelude,
            "utf8"
          ),
          typeCheckPreludeSha256: hash(payload.typeCheckPrelude),
          admissionStatus: payload.admissionStatus,
          diagnostics: payload.diagnostics,
          binding: {
            inputHash: payload.inputHash,
            sourceHash: payload.sourceHash,
            contextHash: payload.contextHash,
          },
        };
      });
      const sourceSha256 = Object.fromEntries(
        sourceFiles.map((sourceFile) => [
          sourceFile,
          hash(fs.readFileSync(path.resolve(sourceFile), "utf8")),
        ])
      );
      const manifest = {
        stage:
          "Offline public CLI/MCP IPC prepared runtime evidence; not RPC, live Fusion, or physical validation",
        payloadSourceCommit: curveInspectPublicVectors.candidateCommit,
        verificationCommit: execFileSync("git", ["rev-parse", "HEAD"], {
          encoding: "utf8",
        }).trim(),
        verificationBranch: execFileSync("git", ["branch", "--show-current"], {
          encoding: "utf8",
        }).trim(),
        verificationWorktreeStatus: execFileSync(
          "git",
          ["status", "--porcelain"],
          { encoding: "utf8" }
        ).trim(),
        nodeVersion: process.version,
        pythonExecutable: process.env["FMCAD_PYTHON"] ?? "python3",
        sourceSha256,
        variants: preparedVariants,
        preparedPayloads: manifestPayloads,
        publicRpcCapture: null,
        liveFusion: null,
      };
      fs.writeFileSync(
        path.join(outputDirectory, "manifest.json"),
        `${JSON.stringify(manifest, null, 2)}\n`,
        { encoding: "utf8", flag: "wx", mode: 0o600 }
      );
    }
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
