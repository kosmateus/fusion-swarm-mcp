import { createHash } from "node:crypto";
import { createCadRuntime } from "../cad/compiler";
import { cadMethod } from "../cad/private/document-save-native";
import { decodeExecuteRequest } from "../contracts";
import type { BrokerPort } from "../contracts";
import { preparePinnedPython } from "../runtime/python";
import {
  decodeDocumentSaveOnceInvocation,
  executeDocumentSaveOnce,
  saveChildRequestIdFor,
} from "../coordinators/document-save-once";
import type {
  DocumentSaveOnceContext,
  DocumentSaveOncePorts,
  DocumentSaveOnceRequest,
  SaveChildExecution,
  SaveChildEvidence,
} from "../coordinators/document-save-once";
import { createDocumentStatusReadbackPort } from "./document-status-readback";
import { openDocumentSaveOnceJournal } from "./document-save-journal";

const SAVE_TIMEOUT_MS = 125_000;
const isObject = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === "object" && !Array.isArray(value);

const hash = (value: string): string =>
  createHash("sha256").update(value, "utf8").digest("hex");

const nativeRpcHash = (id: string, code: string): string =>
  hash(
    JSON.stringify({
      jsonrpc: "2.0",
      id,
      method: "tools/call",
      params: {
        name: "execute_python",
        arguments: { code, persistent: false },
      },
    })
  );

const payloadFor = (
  runtime: ReturnType<typeof createCadRuntime>,
  request: DocumentSaveOnceRequest,
  context: DocumentSaveOnceContext
) => {
  if (
    !context.doc ||
    !context.docId ||
    !context.docFileId ||
    !context.projectId
  )
    throw new Error("document.save.once requires an exact document context");
  const prepared = runtime.prepare({
    operation: cadMethod.operation,
    data: {
      requestId: request.requestId,
      operationId: request.operationId,
      projectId: request.projectId,
      fileId: request.fileId,
      creationId: request.creationId,
      version: request.expectedVersion,
      description:
        request.description ?? "Authorized fmcad save " + request.operationId,
    },
    document: {
      name: context.doc,
      creationId: context.docId,
      fileId: context.docFileId,
      version: request.expectedVersion,
    },
    requestId: saveChildRequestIdFor(request, "mutation"),
    timeoutMs: SAVE_TIMEOUT_MS,
  });
  const decoded = decodeExecuteRequest(prepared.request);
  const native = preparePinnedPython(
    decoded.code,
    decoded.document,
    decoded.resultMode,
    decoded.activateDocument,
    decoded.documentBinding
  );
  return { prepared, decoded, native };
};

const asChildEvidence = (
  requestId: string,
  state: string,
  values: {
    readonly sourceHash?: string;
    readonly nativePayloadHash?: string;
    readonly nativeRpcHash?: string;
    readonly reason?: string;
  } = {}
): SaveChildEvidence => ({
  requestId,
  state,
  ...(values.sourceHash ? { sourceHash: values.sourceHash } : {}),
  ...(values.nativePayloadHash
    ? { nativePayloadHash: values.nativePayloadHash }
    : {}),
  ...(values.nativeRpcHash ? { nativeRpcHash: values.nativeRpcHash } : {}),
  ...(values.reason ? { reason: values.reason } : {}),
});

const childResult = (
  status: SaveChildExecution["status"],
  accepted: boolean | null,
  changed: boolean | null,
  evidence: SaveChildEvidence,
  extra: {
    readonly resultingVersion?: number | null;
    readonly cloudComplete?: boolean | null;
    readonly reason?: string;
  } = {}
): SaveChildExecution => ({
  status,
  accepted,
  changed,
  ...extra,
  evidence,
});

const executionResult = (
  value: unknown,
  evidence: SaveChildEvidence
): SaveChildExecution => {
  if (!isObject(value) || typeof value["status"] !== "string")
    return childResult(
      "unknown",
      null,
      true,
      asChildEvidence(evidence.requestId, "unknown", {
        ...evidence,
        reason: "successful native child returned no structured save result",
      }),
      { reason: "successful native child returned no structured save result" }
    );
  const status = value["status"];
  if (status === "noop")
    return childResult(
      "noop",
      false,
      false,
      asChildEvidence(evidence.requestId, status, evidence),
      {
        resultingVersion:
          typeof value["resultingVersion"] === "number"
            ? value["resultingVersion"]
            : null,
        cloudComplete:
          typeof value["cloudComplete"] === "boolean"
            ? value["cloudComplete"]
            : null,
      }
    );
  if (status === "blocked")
    return childResult(
      "blocked",
      false,
      false,
      asChildEvidence(evidence.requestId, status, {
        ...evidence,
        ...(typeof value["reason"] === "string"
          ? { reason: value["reason"] }
          : {}),
      }),
      {
        reason:
          typeof value["reason"] === "string"
            ? value["reason"]
            : "native pre-save guard refused the target",
      }
    );
  if (status === "failed" && value["accepted"] === false)
    return childResult(
      "failed",
      false,
      true,
      asChildEvidence(evidence.requestId, status, {
        ...evidence,
        ...(typeof value["reason"] === "string"
          ? { reason: value["reason"] }
          : {}),
      }),
      {
        reason:
          typeof value["reason"] === "string"
            ? value["reason"]
            : "Fusion did not accept the save",
      }
    );
  if (status === "accepted" && value["accepted"] === true)
    return childResult(
      "accepted",
      true,
      true,
      asChildEvidence(evidence.requestId, status, evidence)
    );
  return childResult(
    "unknown",
    value["accepted"] === false || value["accepted"] === true
      ? value["accepted"]
      : null,
    true,
    asChildEvidence(evidence.requestId, "unknown", {
      ...evidence,
      reason:
        typeof value["reason"] === "string"
          ? value["reason"]
          : "native save outcome is unknown",
    }),
    {
      reason:
        typeof value["reason"] === "string"
          ? value["reason"]
          : "native save outcome is unknown",
    }
  );
};

const runSaveChild = async (
  options: {
    readonly broker: BrokerPort;
    readonly clientId: string;
    readonly now: () => number;
    readonly sleep: (ms: number) => Promise<void>;
  },
  runtime: ReturnType<typeof createCadRuntime>,
  request: DocumentSaveOnceRequest,
  context: DocumentSaveOnceContext
): Promise<SaveChildExecution> => {
  const requestId = saveChildRequestIdFor(request, "mutation");
  let candidate: ReturnType<typeof payloadFor>;
  try {
    candidate = payloadFor(runtime, request, context);
  } catch (error) {
    const reason =
      error instanceof Error ? error.message : "invalid pinned save input";
    return childResult(
      "blocked",
      false,
      false,
      asChildEvidence(requestId, "blocked", { reason }),
      { reason }
    );
  }
  const { prepared, decoded, native } = candidate;
  let existing;
  try {
    existing = await options.broker.get(options.clientId, requestId);
  } catch (error) {
    if (!(
      error !== null &&
      typeof error === "object" &&
      "code" in error &&
      error.code === "JOB_NOT_FOUND"
    )) {
      const reason =
        "pre-submit child request lookup failed; no save request was sent";
      return childResult(
        "unknown",
        null,
        true,
        asChildEvidence(requestId, "unknown", { reason }),
        { reason }
      );
    }
  }
  if (existing) {
    const reason =
      "save child requestId already exists; this coordinator never replays it";
    return childResult(
      "unknown",
      null,
      true,
      asChildEvidence(requestId, existing.state, {
        sourceHash: prepared.sourceHash,
        nativePayloadHash: native.wireHash,
        reason,
      }),
      { reason }
    );
  }

  const evidence = {
    sourceHash: prepared.sourceHash,
    nativePayloadHash: native.wireHash,
  };
  let current;
  try {
    current = await options.broker.submit(options.clientId, decoded);
  } catch {
    const reason =
      "save child submission outcome is uncertain; do not submit again";
    return childResult(
      "unknown",
      null,
      true,
      asChildEvidence(requestId, "unknown", { ...evidence, reason }),
      { reason }
    );
  }
  if (
    current.requestId !== requestId ||
    current.sourceHash !== prepared.sourceHash
  ) {
    const reason =
      "broker save-child identity or caller-source hash differs from the prepared payload";
    return childResult(
      "unknown",
      null,
      true,
      asChildEvidence(requestId, current.state, { ...evidence, reason }),
      { reason }
    );
  }
  const childEvidence = {
    ...evidence,
    nativeRpcHash: nativeRpcHash(current.id, native.code),
  };
  const deadline = options.now() + SAVE_TIMEOUT_MS;
  while (
    ["preparing", "queued", "running", "sending"].includes(current.state)
  ) {
    if (options.now() >= deadline) {
      const reason =
        "save child exceeded its bounded wait; inspect the same requestId and never resubmit";
      return childResult(
        "unknown",
        null,
        true,
        asChildEvidence(requestId, current.state, {
          ...childEvidence,
          reason,
        }),
        { reason }
      );
    }
    await options.sleep(Math.min(50, Math.max(1, deadline - options.now())));
    try {
      current = await options.broker.get(options.clientId, requestId);
    } catch {
      const reason =
        "save child status lookup failed after submission; inspect the same requestId and never resubmit";
      return childResult(
        "unknown",
        null,
        true,
        asChildEvidence(requestId, current.state, {
          ...childEvidence,
          reason,
        }),
        { reason }
      );
    }
    if (
      current.requestId !== requestId ||
      current.sourceHash !== prepared.sourceHash
    ) {
      const reason =
        "save child job identity or source hash changed during execution";
      return childResult(
        "unknown",
        null,
        true,
        asChildEvidence(requestId, current.state, {
          ...childEvidence,
          reason,
        }),
        { reason }
      );
    }
  }
  if (current.state !== "succeeded") {
    const reason =
      current.state === "needs_reconciliation"
        ? "save child execution outcome is unknown; no retry was issued"
        : "save child did not succeed: " + current.state;
    return childResult(
      "unknown",
      null,
      true,
      asChildEvidence(requestId, current.state, { ...childEvidence, reason }),
      { reason }
    );
  }
  const output = current.result;
  if (!isObject(output) || typeof output["stdout"] !== "string")
    return childResult(
      "unknown",
      null,
      true,
      asChildEvidence(requestId, "unknown", {
        ...childEvidence,
        reason: "successful save child response did not contain stdout",
      }),
      { reason: "successful save child response did not contain stdout" }
    );
  let parsed: unknown;
  try {
    parsed = JSON.parse(output["stdout"]);
  } catch {
    return childResult(
      "unknown",
      null,
      true,
      asChildEvidence(requestId, "unknown", {
        ...childEvidence,
        reason: "save child stdout was not valid JSON",
      }),
      { reason: "save child stdout was not valid JSON" }
    );
  }
  return executionResult(parsed, {
    requestId,
    state: current.state,
    ...childEvidence,
  });
};

export const createDocumentSaveOncePort = (options: {
  readonly broker: BrokerPort;
  readonly clientId: string;
  readonly sourceRoot: string;
  readonly now?: () => number;
  readonly sleep?: (ms: number) => Promise<void>;
}) => {
  if (!options.clientId.trim())
    throw new TypeError("clientId must be nonempty");
  const runtime = createCadRuntime({
    sourceRoot: options.sourceRoot,
    methods: [cadMethod],
  });
  const now = options.now ?? (() => performance.now());
  const sleep =
    options.sleep ??
    ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
  const status = createDocumentStatusReadbackPort({
    broker: options.broker,
    clientId: options.clientId,
    sourceRoot: options.sourceRoot,
    now,
    sleep,
  });
  const ports: DocumentSaveOncePorts = {
    openJournal: openDocumentSaveOnceJournal,
    status: (context, requestId, timeoutMs) => {
      if (
        !context.doc ||
        !context.docId ||
        !context.docFileId ||
        !context.projectId
      )
        throw new Error(
          "document.save.once requires an exact document context"
        );
      return status.read(
        {
          requestId,
          document: {
            name: context.doc,
            creationId: context.docId,
            fileId: context.docFileId,
          },
          projectId: context.projectId,
        },
        timeoutMs
      );
    },
    save: (request, context) =>
      runSaveChild(
        {
          broker: options.broker,
          clientId: options.clientId,
          now,
          sleep,
        },
        runtime,
        request,
        context
      ),
    now,
    sleep,
  };
  return {
    execute: (input: unknown) => {
      const { data, context } = decodeDocumentSaveOnceInvocation(input);
      return executeDocumentSaveOnce(data, context, ports);
    },
  };
};
