import { createHash } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import {
  decodeExecuteRequest,
  isHostOperationRequestId,
  type DocumentPin,
  type JobView,
  type JobState,
  type JsonValue,
} from "../contracts";
import type {
  BrokerHashes,
  ExecutionOutcome,
  ExecutorPort,
  PhysicalTurn,
  Reconciliation,
  TerminalExecution,
} from "./contracts/executor";
import type { RequestEvidence, ResponseEvidence } from "./persistence";

export type {
  DispatchEvidence,
  EventEvidence,
  ReconciliationEvidence,
  RequestEvidence,
  ResponseEvidence,
} from "./persistence";

export interface StoredJob {
  readonly id: string;
  readonly clientId: string;
  readonly requestId: string;
  readonly document: DocumentPin;
  readonly hashes: BrokerHashes;
  readonly state: JobState;
  readonly acceptedAt: number;
  readonly queueOrder: number;
  readonly attempt: number;
  readonly attemptId: string | null;
  readonly reconciliationSequence: number;
  readonly resolvedCreationId?: string;
  readonly result?: JsonValue | undefined;
  readonly error?:
    { readonly code: string; readonly message: string } | undefined;
}

export interface StoredApplicationOperation {
  readonly id: string;
  readonly clientId: string;
  readonly requestId: string;
  readonly queueOrder: number;
  readonly inputHash: string;
  readonly sourceHash: string;
  readonly contextHash: string;
  readonly buildId: string;
  readonly state: JobState;
  readonly attemptId?: string;
  readonly brokerInstanceId?: string;
  readonly result?: JsonValue;
  readonly error?: { readonly code: string; readonly message: string };
}

export interface BrokerState {
  readonly version: 1;
  readonly instanceId: string;
  readonly generation: number;
  readonly nextQueueOrder: number;
  readonly paused: boolean;
  readonly controls: Readonly<Record<string, "pause" | "resume">>;
  readonly jobs: Readonly<Record<string, StoredJob>>;
  readonly applicationOperations?: Readonly<
    Record<string, StoredApplicationOperation>
  >;
}

export interface PreparedJob {
  readonly sourceBytes: Uint8Array;
}

export interface JobContext {
  readonly job: { readonly id: string };
}

export const hash = (value: string | Uint8Array) =>
  createHash("sha256").update(value).digest("hex");

export const fail = (code: string, message: string): never => {
  throw Object.assign(new Error(message), { code });
};

const freezeJson = <T extends JsonValue>(value: T): T => {
  if (value !== null && typeof value === "object") {
    for (const child of Object.values(value)) freezeJson(child as JsonValue);
    Object.freeze(value);
  }
  return value;
};

const isAttemptId = (value: unknown): value is string =>
  typeof value === "string" &&
  /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(value);

export const copyJson = (value: unknown): JsonValue => {
  const serialized = JSON.stringify(value);
  if (serialized === undefined)
    fail("INVALID_EXECUTOR_RESULT", "Executor returned a non-JSON result");
  return JSON.parse(serialized) as JsonValue;
};

export const safeError = (
  code: string,
  message: string
): { readonly code: string; readonly message: string } => {
  return Object.freeze({ code, message });
};

export const sameTarget = (
  left: DocumentPin,
  right: DocumentPin,
  leftResolvedCreationId?: string,
  rightResolvedCreationId?: string
): boolean => {
  if (
    left.fileId !== undefined &&
    right.fileId !== undefined &&
    left.fileId === right.fileId
  )
    return true;
  const leftCreationId = left.creationId ?? leftResolvedCreationId;
  const rightCreationId = right.creationId ?? rightResolvedCreationId;
  if (leftCreationId !== undefined && rightCreationId !== undefined)
    return leftCreationId === rightCreationId;

  // Without a verified alias, a cross-kind UNKNOWN must block conservatively.
  // An unresolved attempt may have changed its file pin (for example SaveAs),
  // so a different file ID cannot establish a different creation identity.
  return true;
};

export const assertRequestEvidence = (
  value: unknown,
  job: StoredJob
): RequestEvidence => {
  if (!value || typeof value !== "object" || Array.isArray(value))
    fail("CORRUPT_STATE", "Accepted request evidence is invalid");
  const evidence = value as RequestEvidence;
  if (
    evidence.version !== 1 ||
    typeof evidence.clientId !== "string" ||
    typeof evidence.requestId !== "string" ||
    !evidence.hashes ||
    typeof evidence.hashes !== "object"
  )
    fail("CORRUPT_STATE", "Accepted request evidence is incomplete");
  const request = decodeExecuteRequest(evidence.request);
  if (
    evidence.requestId !== job.requestId ||
    evidence.clientId !== job.clientId ||
    evidence.hashes.inputHash !== job.hashes.inputHash ||
    evidence.hashes.sourceHash !== job.hashes.sourceHash ||
    !isDeepStrictEqual(request.document, job.document) ||
    hash(JSON.stringify(request)) !== job.hashes.inputHash ||
    hash(request.code) !== job.hashes.sourceHash
  )
    fail(
      "CORRUPT_STATE",
      "Accepted request evidence does not match its snapshot"
    );
  return { ...evidence, request };
};

export const validSnapshot = (value: unknown): BrokerState => {
  if (
    !value ||
    typeof value !== "object" ||
    Array.isArray(value) ||
    (value as { version?: unknown }).version !== 1
  )
    fail("CORRUPT_STATE", "Broker snapshot has an unsupported shape");
  const snapshot = value as BrokerState;
  if (
    typeof snapshot.instanceId !== "string" ||
    !Number.isSafeInteger(snapshot.generation) ||
    snapshot.generation < 0 ||
    !Number.isSafeInteger(snapshot.nextQueueOrder) ||
    snapshot.nextQueueOrder < 0 ||
    typeof snapshot.paused !== "boolean" ||
    !snapshot.controls ||
    typeof snapshot.controls !== "object" ||
    Array.isArray(snapshot.controls) ||
    !snapshot.jobs ||
    typeof snapshot.jobs !== "object" ||
    Array.isArray(snapshot.jobs)
  )
    fail("CORRUPT_STATE", "Broker snapshot is incomplete");
  const jobs: Record<string, StoredJob> = {};
  for (const [id, rawJob] of Object.entries(snapshot.jobs)) {
    if (!rawJob || typeof rawJob !== "object" || Array.isArray(rawJob))
      return fail("CORRUPT_STATE", "Broker snapshot contains an invalid job");
    const job = rawJob as StoredJob & { readonly attemptId?: unknown };
    const attemptId = job.attemptId === undefined ? null : job.attemptId;
    if (
      job.id !== id ||
      typeof job.clientId !== "string" ||
      typeof job.requestId !== "string" ||
      !job.document ||
      typeof job.document !== "object" ||
      (job.resolvedCreationId !== undefined &&
        (!exactIdentity(job.resolvedCreationId) ||
          (job.document.creationId !== undefined &&
            job.resolvedCreationId !== job.document.creationId))) ||
      !/^[a-f0-9]{64}$/.test(job.hashes?.inputHash ?? "") ||
      !/^[a-f0-9]{64}$/.test(job.hashes?.sourceHash ?? "") ||
      !Number.isSafeInteger(job.acceptedAt) ||
      !Number.isSafeInteger(job.queueOrder) ||
      job.queueOrder < 0 ||
      !Number.isSafeInteger(job.attempt) ||
      job.attempt < 0 ||
      (attemptId !== null && !isAttemptId(attemptId)) ||
      !Number.isSafeInteger(job.reconciliationSequence) ||
      job.reconciliationSequence < 0 ||
      ![
        "preparing",
        "queued",
        "running",
        "sending",
        "needs_reconciliation",
        "succeeded",
        "failed",
        "cancelled",
        "expired",
      ].includes(job.state)
    )
      fail("CORRUPT_STATE", "Broker snapshot contains an invalid job");
    jobs[id] = { ...job, attemptId };
  }
  const rawApplicationOperations =
    snapshot.applicationOperations === undefined
      ? {}
      : snapshot.applicationOperations;
  if (
    !rawApplicationOperations ||
    typeof rawApplicationOperations !== "object" ||
    Array.isArray(rawApplicationOperations)
  )
    fail(
      "CORRUPT_STATE",
      "Broker snapshot contains invalid application operations"
    );
  const applicationOperations: Record<string, StoredApplicationOperation> = {};
  const applicationRequestKeys = new Set<string>();
  for (const [id, rawOperation] of Object.entries(rawApplicationOperations)) {
    if (
      !rawOperation ||
      typeof rawOperation !== "object" ||
      Array.isArray(rawOperation)
    )
      fail(
        "CORRUPT_STATE",
        "Broker snapshot contains an invalid application operation"
      );
    const operation = rawOperation as StoredApplicationOperation;
    const requestKey = JSON.stringify([
      operation.clientId,
      operation.requestId,
    ]);
    const expectedId = `system:application-operation:${hash(requestKey)}`;
    if (
      id !== operation.id ||
      id !== expectedId ||
      typeof operation.clientId !== "string" ||
      !operation.clientId.trim() ||
      operation.clientId.length > 256 ||
      typeof operation.requestId !== "string" ||
      !operation.requestId.trim() ||
      operation.requestId.length > 256 ||
      !isHostOperationRequestId(operation.requestId) ||
      applicationRequestKeys.has(requestKey) ||
      Object.values(jobs).some(
        (job) =>
          job.clientId === operation.clientId &&
          job.requestId === operation.requestId
      ) ||
      !Number.isSafeInteger(operation.queueOrder) ||
      operation.queueOrder < 0 ||
      !/^[a-f0-9]{64}$/.test(operation.inputHash) ||
      !/^[a-f0-9]{64}$/.test(operation.sourceHash) ||
      !/^[a-f0-9]{64}$/.test(operation.contextHash) ||
      !/^[a-f0-9]{64}$/.test(operation.buildId) ||
      ![
        "preparing",
        "queued",
        "running",
        "needs_reconciliation",
        "succeeded",
        "failed",
        "cancelled",
      ].includes(operation.state) ||
      (operation.attemptId !== undefined &&
        !isAttemptId(operation.attemptId)) ||
      (operation.brokerInstanceId !== undefined &&
        !isAttemptId(operation.brokerInstanceId)) ||
      ((operation.state === "running" ||
        operation.state === "needs_reconciliation") &&
        (operation.attemptId === undefined ||
          operation.brokerInstanceId === undefined))
    )
      fail(
        "CORRUPT_STATE",
        "Broker snapshot contains an invalid application operation"
      );
    applicationRequestKeys.add(requestKey);
    applicationOperations[id] = operation;
  }
  return { ...snapshot, jobs, applicationOperations };
};

export const outcomeResponse = (
  job: StoredJob,
  attempt: number,
  attemptId: string | null,
  outcome: unknown
): ResponseEvidence => {
  return {
    version: 1,
    jobId: job.id,
    requestId: job.requestId,
    attempt,
    attemptId,
    hashes: job.hashes,
    outcome: copyJson(outcome),
  };
};

export const validateResponseEvidence = (
  value: unknown,
  job: StoredJob,
  sequence: number,
  attemptId: string | null
): ResponseEvidence => {
  if (!value || typeof value !== "object" || Array.isArray(value))
    fail("RECEIPT_MISMATCH", "Execution response evidence is invalid");
  const evidence = value as Partial<ResponseEvidence>;
  const legacyInitialResponse =
    sequence === 0 &&
    evidence.attempt === undefined &&
    evidence.attemptId === undefined;
  const outcomeKind =
    evidence.outcome && typeof evidence.outcome === "object"
      ? (evidence.outcome as { readonly kind?: unknown }).kind
      : undefined;
  const preDispatchOutcome =
    outcomeKind === "cancelled" || outcomeKind === "not-started";
  if (
    evidence.version !== 1 ||
    evidence.jobId !== job.id ||
    evidence.requestId !== job.requestId ||
    !isDeepStrictEqual(evidence.hashes, job.hashes) ||
    (!legacyInitialResponse &&
      (evidence.attempt !== sequence || evidence.attemptId !== attemptId)) ||
    (sequence > 0 &&
      (legacyInitialResponse || (attemptId === null && !preDispatchOutcome))) ||
    !evidence.outcome ||
    typeof evidence.outcome !== "object"
  )
    fail(
      "RECEIPT_MISMATCH",
      "Execution response does not match its request attempt"
    );
  const outcome =
    outcomeKind === "completed" ||
    outcomeKind === "failed" ||
    outcomeKind === "unknown"
      ? validateOutcome(evidence.outcome, job.document)
      : (evidence.outcome as JsonValue);
  return {
    version: 1,
    jobId: job.id,
    requestId: job.requestId,
    attempt: sequence,
    attemptId,
    hashes: job.hashes,
    outcome: outcome as JsonValue,
  };
};

export const validateTurn = (value: unknown): PhysicalTurn => {
  if (!value || typeof value !== "object")
    fail("INVALID_EXECUTOR_RESULT", "Executor returned an invalid turn state");
  switch ((value as { kind?: unknown }).kind) {
    case "released":
      return { kind: "released" };
    case "held":
      return {
        kind: "held",
        reason: "The executor has not confirmed physical-turn release.",
      };
    case "unknown":
      return {
        kind: "unknown",
        reason: "The physical-turn state could not be verified.",
      };
    default:
      return fail(
        "INVALID_EXECUTOR_RESULT",
        "Executor returned an invalid turn state"
      );
  }
};

const exactIdentity = (value: unknown): value is string =>
  typeof value === "string" &&
  value.trim().length > 0 &&
  value.length <= 256 &&
  !/\s/.test(value) &&
  !value.startsWith("-");

const resolvedCreationIdFor = (
  value: unknown,
  document?: DocumentPin
): string | undefined => {
  if (value === undefined) return undefined;
  if (!exactIdentity(value))
    return fail(
      "INVALID_EXECUTOR_RESULT",
      "Executor returned an invalid resolved document identity"
    );
  if (document?.creationId !== undefined && value !== document.creationId)
    fail(
      "INVALID_EXECUTOR_RESULT",
      "Executor resolved a different creation identity than requested"
    );
  return value;
};

export const validateTerminal = (
  value: unknown,
  document?: DocumentPin
): TerminalExecution => {
  if (!value || typeof value !== "object")
    fail("INVALID_EXECUTOR_RESULT", "Executor returned an invalid outcome");
  const outcome = value as TerminalExecution;
  if (outcome.kind === "completed") {
    const resolvedCreationId = resolvedCreationIdFor(
      outcome.resolvedCreationId,
      document
    );
    if ("result" in outcome)
      return {
        kind: "completed",
        result: copyJson(outcome.result),
        ...(resolvedCreationId === undefined ? {} : { resolvedCreationId }),
      };
    return {
      kind: "completed",
      ...(resolvedCreationId === undefined ? {} : { resolvedCreationId }),
    };
  }
  if (outcome.kind === "failed")
    return {
      kind: "failed",
      error: safeError(
        /^[A-Z][A-Z0-9_]{0,63}$/.test(outcome.error?.code ?? "")
          ? outcome.error.code
          : "EXECUTION_FAILED",
        "The executor reported that the operation failed."
      ),
    };
  return fail(
    "INVALID_EXECUTOR_RESULT",
    "Executor returned an invalid outcome"
  );
};

export const validateOutcome = (
  value: unknown,
  document?: DocumentPin
): ExecutionOutcome => {
  if (!value || typeof value !== "object")
    fail("INVALID_EXECUTOR_RESULT", "Executor returned an invalid outcome");
  const outcome = value as ExecutionOutcome;
  if (outcome.kind === "unknown") {
    const turn = validateTurn(outcome.turn);
    const resolvedCreationId = resolvedCreationIdFor(
      outcome.resolvedCreationId,
      document
    );
    return {
      kind: "unknown",
      reason:
        "The execution outcome is unknown; explicit reconciliation is required.",
      turn,
      ...(resolvedCreationId === undefined ? {} : { resolvedCreationId }),
    };
  }
  const terminal = validateTerminal(outcome, document);
  if (outcome.turn?.kind !== "released")
    fail(
      "INVALID_EXECUTOR_RESULT",
      "A terminal result requires a confirmed physical-turn release"
    );
  return { ...terminal, turn: { kind: "released" } };
};

export const validateReconciliation = (
  value: unknown,
  job: StoredJob
): Reconciliation => {
  if (!value || typeof value !== "object")
    fail(
      "INVALID_EXECUTOR_RESULT",
      "Executor returned invalid reconciliation evidence"
    );
  const result = value as Reconciliation;
  if (
    result.jobId !== job.id ||
    result.requestId !== job.requestId ||
    result.attempt !== job.attempt ||
    result.attemptId !== job.attemptId ||
    job.attemptId === null ||
    !isDeepStrictEqual(result.document, job.document) ||
    !isDeepStrictEqual(result.hashes, job.hashes)
  )
    fail(
      "RECEIPT_MISMATCH",
      "Reconciliation evidence does not match the admitted request"
    );
  if (result.kind === "unresolved") {
    const resolvedCreationId = resolvedCreationIdFor(
      result.resolvedCreationId,
      job.document
    );
    return {
      ...result,
      turn: validateTurn(result.turn),
      ...(resolvedCreationId === undefined ? {} : { resolvedCreationId }),
    };
  }
  if (result.turn.kind !== "released")
    fail(
      "RECEIPT_MISMATCH",
      "Reconciliation evidence does not match the admitted request"
    );
  if (result.kind === "verified-settled")
    return {
      ...result,
      outcome: validateTerminal(result.outcome, job.document),
      turn: { kind: "released" },
    };
  if (result.kind === "verified-not-dispatched")
    return { ...result, turn: { kind: "released" } };
  return fail(
    "INVALID_EXECUTOR_RESULT",
    "Executor returned invalid reconciliation evidence"
  );
};

export const freezeView = (job: StoredJob): JobView => {
  const view: JobView = {
    id: job.id,
    requestId: job.requestId,
    state: job.state,
    sourceHash: job.hashes.sourceHash,
    ...(job.result === undefined ? {} : { result: copyJson(job.result) }),
    ...(job.error === undefined ? {} : { error: { ...job.error } }),
  };
  return freezeJson(view as JobView & JsonValue) as JobView;
};

export const recoverPhysicalTurn = async (
  executor: ExecutorPort
): Promise<PhysicalTurn> => {
  try {
    return validateTurn(await executor.recover());
  } catch {
    return {
      kind: "unknown",
      reason: "The executor runtime state could not be verified.",
    };
  }
};
