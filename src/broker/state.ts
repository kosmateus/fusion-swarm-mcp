import { createHash } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import {
  decodeExecuteRequest,
  type DocumentPin,
  type ExecuteRequest,
  type JobState,
  type JobView,
  type JsonValue,
} from "../contracts";
import type {
  BrokerHashes,
  ExecutionOutcome,
  ExecutorPort,
  PhysicalTurn,
  Reconciliation,
  TerminalExecution,
} from "./executor";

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
  readonly reconciliationSequence: number;
  readonly result?: JsonValue | undefined;
  readonly error?: { readonly code: string; readonly message: string } | undefined;
}

export interface BrokerState {
  readonly version: 1;
  readonly instanceId: string;
  readonly generation: number;
  readonly nextQueueOrder: number;
  readonly paused: boolean;
  readonly controls: Readonly<Record<string, "pause" | "resume">>;
  readonly jobs: Readonly<Record<string, StoredJob>>;
}

export interface RequestEvidence {
  readonly version: 1;
  readonly request: ExecuteRequest;
  readonly clientId: string;
  readonly requestId: string;
  readonly hashes: BrokerHashes;
}

export interface ResponseEvidence {
  readonly version: 1;
  readonly jobId: string;
  readonly requestId: string;
  readonly hashes: BrokerHashes;
  readonly outcome: JsonValue;
}

export interface PreparedJob {
  readonly sourceBytes: Uint8Array;
}

export interface JobContext {
  readonly job: { readonly id: string };
}

export const hash = (value: string | Uint8Array) =>
  createHash("sha256").update(value).digest("hex");

export function fail(code: string, message: string): never {
  throw Object.assign(new Error(message), { code });
}

function freezeJson<T extends JsonValue>(value: T): T {
  if (value !== null && typeof value === "object") {
    for (const child of Object.values(value))
      freezeJson(child as JsonValue);
    Object.freeze(value);
  }
  return value;
}

export function copyJson(value: unknown): JsonValue {
  const serialized = JSON.stringify(value);
  if (serialized === undefined)
    fail("INVALID_EXECUTOR_RESULT", "Executor returned a non-JSON result");
  return JSON.parse(serialized) as JsonValue;
}

export function safeError(
  code: string,
  message: string,
): { readonly code: string; readonly message: string } {
  return Object.freeze({ code, message });
}

export function sameTarget(left: DocumentPin, right: DocumentPin): boolean {
  return (
    left.creationId === right.creationId ||
    (left.fileId !== undefined &&
      right.fileId !== undefined &&
      left.fileId === right.fileId)
  );
}

export function assertRequestEvidence(
  value: unknown,
  job: StoredJob,
): RequestEvidence {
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
    fail("CORRUPT_STATE", "Accepted request evidence does not match its snapshot");
  return { ...evidence, request };
}

export function validSnapshot(value: unknown): BrokerState {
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
  for (const [id, job] of Object.entries(snapshot.jobs)) {
    if (
      !job ||
      typeof job !== "object" ||
      job.id !== id ||
      typeof job.clientId !== "string" ||
      typeof job.requestId !== "string" ||
      !job.document ||
      typeof job.document !== "object" ||
      !/^[a-f0-9]{64}$/.test(job.hashes?.inputHash ?? "") ||
      !/^[a-f0-9]{64}$/.test(job.hashes?.sourceHash ?? "") ||
      !Number.isSafeInteger(job.acceptedAt) ||
      !Number.isSafeInteger(job.queueOrder) ||
      job.queueOrder < 0 ||
      !Number.isSafeInteger(job.attempt) ||
      job.attempt < 0 ||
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
  }
  return snapshot;
}

export function outcomeResponse(
  job: StoredJob,
  outcome: unknown,
): ResponseEvidence {
  return {
    version: 1,
    jobId: job.id,
    requestId: job.requestId,
    hashes: job.hashes,
    outcome: copyJson(outcome),
  };
}

export function validateTurn(value: unknown): PhysicalTurn {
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
      return fail("INVALID_EXECUTOR_RESULT", "Executor returned an invalid turn state");
  }
}

export function validateTerminal(value: unknown): TerminalExecution {
  if (!value || typeof value !== "object")
    fail("INVALID_EXECUTOR_RESULT", "Executor returned an invalid outcome");
  const outcome = value as TerminalExecution;
  if (outcome.kind === "completed") {
    if ("result" in outcome)
      return { kind: "completed", result: copyJson(outcome.result) };
    return { kind: "completed" };
  }
  if (outcome.kind === "failed")
    return {
      kind: "failed",
      error: safeError(
        /^[A-Z][A-Z0-9_]{0,63}$/.test(outcome.error?.code ?? "")
          ? outcome.error.code
          : "EXECUTION_FAILED",
        "The executor reported that the operation failed.",
      ),
    };
  return fail("INVALID_EXECUTOR_RESULT", "Executor returned an invalid outcome");
}

export function validateOutcome(value: unknown): ExecutionOutcome {
  if (!value || typeof value !== "object")
    fail("INVALID_EXECUTOR_RESULT", "Executor returned an invalid outcome");
  const outcome = value as ExecutionOutcome;
  if (outcome.kind === "unknown") {
    const turn = validateTurn(outcome.turn);
    return {
      kind: "unknown",
      reason: "The execution outcome is unknown; explicit reconciliation is required.",
      turn,
    };
  }
  const terminal = validateTerminal(outcome);
  if (outcome.turn?.kind !== "released")
    fail(
      "INVALID_EXECUTOR_RESULT",
      "A terminal result requires a confirmed physical-turn release",
    );
  return { ...terminal, turn: { kind: "released" } };
}

export function validateReconciliation(
  value: unknown,
  job: StoredJob,
): Reconciliation {
  if (!value || typeof value !== "object")
    fail("INVALID_EXECUTOR_RESULT", "Executor returned invalid reconciliation evidence");
  const result = value as Reconciliation;
  if (
    result.jobId !== job.id ||
    result.requestId !== job.requestId ||
    !isDeepStrictEqual(result.document, job.document) ||
    !isDeepStrictEqual(result.hashes, job.hashes)
  )
    fail("RECEIPT_MISMATCH", "Reconciliation evidence does not match the admitted request");
  if (result.kind === "unresolved")
    return { ...result, turn: validateTurn(result.turn) };
  if (result.turn.kind !== "released")
    fail("RECEIPT_MISMATCH", "Reconciliation evidence does not match the admitted request");
  if (result.kind === "verified-settled")
    return {
      ...result,
      outcome: validateTerminal(result.outcome),
      turn: { kind: "released" },
    };
  if (result.kind === "verified-not-dispatched")
    return { ...result, turn: { kind: "released" } };
  return fail("INVALID_EXECUTOR_RESULT", "Executor returned invalid reconciliation evidence");
}

export function freezeView(job: StoredJob): JobView {
  const view: JobView = {
    id: job.id,
    requestId: job.requestId,
    state: job.state,
    sourceHash: job.hashes.sourceHash,
    ...(job.result === undefined ? {} : { result: copyJson(job.result) }),
    ...(job.error === undefined ? {} : { error: { ...job.error } }),
  };
  return freezeJson(view as JobView & JsonValue) as JobView;
}

export async function recoverPhysicalTurn(
  executor: ExecutorPort,
): Promise<PhysicalTurn> {
  try {
    return validateTurn(await executor.recover());
  } catch {
    return {
      kind: "unknown",
      reason: "The executor runtime state could not be verified.",
    };
  }
}
