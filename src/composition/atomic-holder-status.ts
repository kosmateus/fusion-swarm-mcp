import { createHash } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import { createCadRuntime } from "../cad/compiler";
import { cadMethod } from "../cad/methods/atomic-holder-status";
import { decodeExecuteRequest } from "../contracts";
import type { BrokerPort, JobView, JsonValue } from "../contracts";
import { decodeCoordinatorJsonValue } from "../contracts";
import type {
  AtomicHolderStatusPort,
  AtomicHolderStatusRequest,
  AtomicHolderStatusResult,
} from "../coordinators/atomic-holder-status";
import { decodeAtomicHolderStatusRequest } from "../coordinators/atomic-holder-status";
import { preparePinnedPython } from "../runtime/python";

const STATUS_TIMEOUT_MS = 30_000;
const MAX_STATUS_BYTES = 65_536;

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

const object = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === "object" && !Array.isArray(value);

const errorCode = (error: unknown): unknown =>
  object(error) ? error["code"] : undefined;

const jobResult = (
  value: JsonValue | undefined
): Record<string, JsonValue> | undefined =>
  object(value) ? (value as Record<string, JsonValue>) : undefined;

const unknown = (
  request: AtomicHolderStatusRequest,
  reason: string,
  evidence?: {
    readonly sourceHash: string;
    readonly nativePayloadHash: string;
    readonly nativeRpcHash?: string;
  },
  observation?: JsonValue
): AtomicHolderStatusResult => ({
  status: "unknown",
  requestId: request.requestId,
  document: request.document,
  reason,
  ...(evidence ?? {}),
  ...(observation === undefined ? {} : { observation }),
});

const statusPayload = (
  runtime: ReturnType<typeof createCadRuntime>,
  request: AtomicHolderStatusRequest
) => {
  const prepared = runtime.prepare({
    operation: cadMethod.operation,
    data: decodeCoordinatorJsonValue(request.identity),
    document: request.document,
    requestId: request.requestId,
    timeoutMs: STATUS_TIMEOUT_MS,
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

const activeStates = new Set<JobView["state"]>([
  "preparing",
  "queued",
  "running",
  "sending",
]);

export const createAtomicHolderStatusPort = (options: {
  readonly broker: BrokerPort;
  readonly clientId: string;
  readonly sourceRoot: string;
  readonly now?: () => number;
  readonly sleep?: (ms: number) => Promise<void>;
}): AtomicHolderStatusPort => {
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
    read: async (input) => {
      const request = decodeAtomicHolderStatusRequest(input);
      let candidate: ReturnType<typeof statusPayload>;
      try {
        candidate = statusPayload(runtime, request);
      } catch (error) {
        return {
          status: "blocked",
          requestId: request.requestId,
          document: request.document,
          reason:
            "atomic holder status was rejected before broker submission: " +
            (error instanceof Error ? error.message : "invalid pinned input"),
        };
      }

      const { prepared, decoded, native } = candidate;
      const evidence = {
        sourceHash: prepared.sourceHash,
        nativePayloadHash: native.wireHash,
      };
      try {
        await options.broker.get(options.clientId, request.requestId);
        return unknown(
          request,
          "child request already exists; status does not replay or reuse it",
          evidence
        );
      } catch (error) {
        if (errorCode(error) !== "JOB_NOT_FOUND")
          return unknown(
            request,
            "pre-submit child lookup failed; no new child request was sent",
            evidence
          );
      }

      let job: JobView;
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
        !object(job) ||
        typeof job.id !== "string" ||
        !job.id ||
        job.requestId !== request.requestId ||
        job.sourceHash !== prepared.sourceHash
      )
        return unknown(
          request,
          "submitted child identity or caller-source hash differs from the prepared status request",
          evidence
        );
      const nativeEvidence = {
        ...evidence,
        nativeRpcHash: rpcHash(job.id, native.code),
      };

      const deadline = now() + STATUS_TIMEOUT_MS;
      let current: JobView = job;
      while (activeStates.has(current.state)) {
        if (now() >= deadline)
          return unknown(
            request,
            "child status exceeded its bounded wait; inspect the same requestId and do not resubmit",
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
          current.id !== job.id ||
          current.requestId !== request.requestId ||
          current.sourceHash !== prepared.sourceHash
        )
          return unknown(
            request,
            "child job identity or caller-source hash changed during status read",
            nativeEvidence
          );
      }
      if (current.state !== "succeeded")
        return unknown(
          request,
          current.state === "needs_reconciliation"
            ? "child execution outcome is unknown; no retry was issued"
            : "child status read did not succeed: " + current.state,
          nativeEvidence
        );

      const result = jobResult(current.result);
      if (typeof result?.["stdout"] !== "string")
        return unknown(
          request,
          "successful child response did not contain the holder status",
          nativeEvidence
        );
      if (Buffer.byteLength(result["stdout"], "utf8") > MAX_STATUS_BYTES)
        return unknown(
          request,
          "holder status exceeded the bounded response size",
          nativeEvidence
        );

      let parsed: unknown;
      try {
        parsed = JSON.parse(result["stdout"]);
      } catch {
        return unknown(
          request,
          "holder status output was not valid JSON",
          nativeEvidence
        );
      }
      if (!object(parsed))
        return unknown(
          request,
          "holder status output was not a JSON object",
          nativeEvidence
        );
      let observation: JsonValue;
      try {
        observation = decodeCoordinatorJsonValue(parsed);
      } catch {
        return unknown(
          request,
          "holder status output was outside the JSON value contract",
          nativeEvidence
        );
      }

      const status = parsed["status"];
      const expectedIdentity = {
        ...request.identity,
        resolvedIdentity: request.identity.documentIdentity.resolved,
      };
      const hasIdentity = Object.hasOwn(parsed, "identity");
      if (
        hasIdentity &&
        !isDeepStrictEqual(parsed["identity"], expectedIdentity)
      )
        return {
          status: "identity_mismatch",
          requestId: request.requestId,
          document: request.document,
          ...nativeEvidence,
          observation,
        };
      if (status === "identity_mismatch")
        return {
          status: "identity_mismatch",
          requestId: request.requestId,
          document: request.document,
          ...nativeEvidence,
          observation,
        };
      if (status === "unavailable")
        return {
          status: "unavailable",
          requestId: request.requestId,
          document: request.document,
          ...nativeEvidence,
          observation,
        };
      if (!hasIdentity)
        return unknown(
          request,
          "holder status has no exact identity evidence",
          nativeEvidence,
          observation
        );
      return {
        status: "observed",
        requestId: request.requestId,
        document: request.document,
        ...nativeEvidence,
        observation,
      };
    },
  };
};
