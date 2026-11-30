import { createHash } from "node:crypto";
import { createCadRuntime } from "../cad/compiler";
import { cadMethod } from "../cad/methods/document-status-readback";
import { decodeExecuteRequest } from "../contracts";
import type { BrokerPort, JsonValue } from "../contracts";
import { preparePinnedPython } from "../runtime/python";
import type {
  DocumentStatusReadbackPort,
  DocumentStatusReadbackRequest,
  DocumentStatusReadbackResult,
  DocumentStatusSnapshot,
} from "../coordinators/document-status-readback";
import { decodeDocumentStatusReadbackRequest } from "../coordinators/document-status-readback";

const READBACK_TIMEOUT_MS = 30_000;

const object = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === "object" && !Array.isArray(value);

const hash = (value: string): string =>
  createHash("sha256").update(value, "utf8").digest("hex");

const rpcHash = (id: string, code: string): string =>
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

const unknown = (
  request: DocumentStatusReadbackRequest,
  reason: string,
  evidence?: {
    sourceHash: string;
    nativePayloadHash: string;
    nativeRpcHash?: string;
  }
): DocumentStatusReadbackResult => ({
  status: "unknown",
  requestId: request.requestId,
  document: request.document,
  reason,
  ...(evidence
    ? {
        sourceHash: evidence.sourceHash,
        nativePayloadHash: evidence.nativePayloadHash,
        ...(evidence.nativeRpcHash
          ? { nativeRpcHash: evidence.nativeRpcHash }
          : {}),
      }
    : {}),
});

const jobResult = (
  value: JsonValue | undefined
): Record<string, unknown> | undefined => (object(value) ? value : undefined);

const snapshotFrom = (
  value: unknown,
  request: DocumentStatusReadbackRequest
): DocumentStatusSnapshot | undefined => {
  if (!object(value)) return undefined;
  const version = value["version"];
  const isComplete = value["isComplete"];
  const projectId = value["projectId"];
  if (
    value["creationId"] !== request.document.creationId ||
    value["fileId"] !== request.document.fileId ||
    projectId !== request.projectId ||
    (version !== null &&
      (typeof version !== "number" ||
        !Number.isSafeInteger(version) ||
        version < 1)) ||
    typeof value["saved"] !== "boolean" ||
    typeof value["modified"] !== "boolean" ||
    (isComplete !== null && typeof isComplete !== "boolean")
  )
    return undefined;
  return {
    creationId: request.document.creationId,
    fileId: request.document.fileId,
    projectId: request.projectId,
    version,
    saved: value["saved"],
    modified: value["modified"],
    isComplete,
  };
};

const statusPayload = (
  runtime: ReturnType<typeof createCadRuntime>,
  request: DocumentStatusReadbackRequest,
  timeoutMs: number
) => {
  const prepared = runtime.prepare({
    operation: cadMethod.operation,
    data: {},
    document: request.document,
    requestId: request.requestId,
    timeoutMs,
  });
  const decoded = decodeExecuteRequest(prepared.request);
  const native = preparePinnedPython(
    decoded.code,
    decoded.document,
    decoded.resultMode,
    decoded.activateDocument,
    decoded.documentBinding
  );
  return {
    prepared,
    decoded,
    native,
  };
};

export const createDocumentStatusReadbackPort = (options: {
  readonly broker: BrokerPort;
  readonly clientId: string;
  readonly sourceRoot: string;
  readonly now?: () => number;
  readonly sleep?: (ms: number) => Promise<void>;
}): DocumentStatusReadbackPort => {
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

  return {
    read: async (input, timeoutBudget = READBACK_TIMEOUT_MS) => {
      const request = decodeDocumentStatusReadbackRequest(input);
      if (
        !Number.isSafeInteger(timeoutBudget) ||
        timeoutBudget < 1 ||
        timeoutBudget > 120000
      )
        throw new TypeError("timeoutMs must be an integer in 1..120000");
      let candidate: ReturnType<typeof statusPayload>;
      try {
        candidate = statusPayload(runtime, request, timeoutBudget);
      } catch (error) {
        return {
          status: "blocked",
          requestId: request.requestId,
          document: request.document,
          reason:
            "readback was rejected before broker submission: " +
            (error instanceof Error ? error.message : "invalid pinned input"),
        };
      }
      const { prepared, decoded, native } = candidate;
      const evidence = {
        sourceHash: prepared.sourceHash,
        nativePayloadHash: native.wireHash,
      };
      let existing;
      try {
        existing = await options.broker.get(
          options.clientId,
          request.requestId
        );
      } catch (error) {
        if (!(
          error !== null &&
          typeof error === "object" &&
          "code" in error &&
          error.code === "JOB_NOT_FOUND"
        ))
          return unknown(
            request,
            "pre-submit request lookup failed; no child request was sent"
          );
      }
      if (existing)
        return unknown(
          request,
          "requestId already exists; this readback does not replay a child request"
        );

      const deadline = now() + timeoutBudget;
      let job;
      try {
        job = await options.broker.submit(options.clientId, decoded);
      } catch {
        return unknown(
          request,
          "child submission outcome is uncertain; inspect the same requestId and do not resubmit",
          evidence
        );
      }
      if (
        job.requestId !== request.requestId ||
        job.sourceHash !== prepared.sourceHash
      )
        return unknown(
          request,
          "broker job identity or caller-source hash differs from the prepared readback",
          evidence
        );
      const nativeEvidence = {
        ...evidence,
        nativeRpcHash: rpcHash(job.id, native.code),
      };
      let current = job;
      while (
        ["preparing", "queued", "running", "sending"].includes(current.state)
      ) {
        if (now() >= deadline)
          return unknown(
            request,
            "readback exceeded its bounded wait; inspect the same requestId and do not resubmit",
            nativeEvidence
          );
        await sleep(Math.min(50, Math.max(1, deadline - now())));
        try {
          current = await options.broker.get(
            options.clientId,
            request.requestId
          );
        } catch {
          return unknown(
            request,
            "child status lookup failed after submission; inspect the same requestId and do not resubmit",
            nativeEvidence
          );
        }
        if (
          current.requestId !== request.requestId ||
          current.sourceHash !== prepared.sourceHash
        )
          return unknown(
            request,
            "child job identity or source hash changed during readback",
            nativeEvidence
          );
      }
      if (current.state !== "succeeded")
        return unknown(
          request,
          current.state === "needs_reconciliation"
            ? "child execution outcome is unknown; no retry was issued"
            : "child readback did not succeed: " + current.state,
          nativeEvidence
        );
      const result = jobResult(current.result);
      if (typeof result?.["stdout"] !== "string")
        return unknown(
          request,
          "successful child response did not contain the status snapshot",
          nativeEvidence
        );
      let parsed: unknown;
      try {
        parsed = JSON.parse(result["stdout"]);
      } catch {
        return unknown(
          request,
          "child status output was not valid JSON",
          nativeEvidence
        );
      }
      const snapshot = snapshotFrom(parsed, request);
      if (!snapshot)
        return unknown(
          request,
          "child status fields or exact document/file/project identity did not match",
          nativeEvidence
        );
      return {
        status: "read",
        requestId: request.requestId,
        document: request.document,
        sourceHash: prepared.sourceHash,
        nativePayloadHash: native.wireHash,
        nativeRpcHash: nativeEvidence.nativeRpcHash,
        snapshot,
      };
    },
  };
};
