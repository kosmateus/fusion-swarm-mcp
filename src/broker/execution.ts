import { randomUUID } from "node:crypto";
import type { ExecuteRequest, JsonValue } from "../contracts";
import type { ExecutorPort } from "./contracts/executor";
import type { BrokerGrant, BrokerHold } from "./session";
import {
  fail,
  hash,
  safeError,
  validateOutcome,
  validateTerminal,
  type BrokerState,
  type JobContext,
  type PreparedJob,
  type StoredJob,
} from "./state";
import type { DispatchEvidence, ResponseEvidence } from "./persistence";

type Grant = BrokerGrant<JobContext>;
type Hold = BrokerHold<JobContext>;

export interface BrokerExecutionServices {
  readonly executor: ExecutorPort;
  readonly requests: Map<string, ExecuteRequest>;
  readonly prepared: Map<string, PreparedJob>;
  getJob(id: string): StoredJob;
  updateJob(id: string, change: Partial<StoredJob>): BrokerState;
  commit(next: BrokerState): void;
  acquireTurn(jobId: string): Grant;
  isActiveTurn(jobId: string): boolean;
  holdPhysical(
    owner: Grant | Hold | null,
    reason: string,
    commitState?: BrokerState
  ): Hold;
  releasePhysical(owner: Grant | Hold, commitState: BrokerState): void;
  isQuarantined(document: StoredJob["document"]): boolean;
  quarantineCreationIds(document: StoredJob["document"]): readonly string[];
  denyQuarantined(job: StoredJob): BrokerState;
  recordNotStarted(job: StoredJob, outcome: JsonValue): Partial<StoredJob>;
  persistResponse(
    job: StoredJob,
    sequence: number,
    attemptId: string | null,
    outcome: ResponseEvidence["outcome"]
  ): void;
  createDispatch(
    jobId: string,
    sequence: number,
    value: DispatchEvidence
  ): void;
  quarantine(job: StoredJob): void;
  isHeld(): boolean;
  wakeScheduler(): void;
}

/** Prepares jobs concurrently and serializes all physical dispatches. */
export const createBrokerExecution = (
  services: BrokerExecutionServices,
  prepareConcurrency: number
) => {
  let prepareSlots = 0;
  const prepareWaiters: (() => void)[] = [];

  const acquirePrepareSlot = async (): Promise<void> => {
    if (prepareSlots < prepareConcurrency) {
      prepareSlots++;
      return;
    }
    await new Promise<void>((resolve) => prepareWaiters.push(resolve));
  };

  const releasePrepareSlot = (): void => {
    const next = prepareWaiters.shift();
    if (next) next();
    else prepareSlots--;
  };

  const prepareJob = async (job: StoredJob): Promise<void> => {
    const request = services.requests.get(job.id);
    if (!request || services.getJob(job.id).state !== "preparing") return;
    await acquirePrepareSlot();
    let bytes: Uint8Array | undefined;
    let preparationFailed = false;
    try {
      bytes = await services.executor.prepare({
        jobId: job.id,
        request,
        hashes: job.hashes,
      });
    } catch {
      preparationFailed = true;
    } finally {
      releasePrepareSlot();
    }

    const current = services.getJob(job.id);
    if (current.state !== "preparing") return;
    if (preparationFailed || !(bytes instanceof Uint8Array)) {
      const error = safeError(
        "PREPARATION_FAILED",
        "The accepted source could not be prepared; no physical execution was started."
      );
      const evidenceChange = services.recordNotStarted(current, {
        kind: "not-started",
        error,
      });
      services.commit(
        services.updateJob(job.id, {
          state: "failed",
          error,
          ...evidenceChange,
        })
      );
      return;
    }
    const sourceBytes = Uint8Array.from(bytes);
    if (hash(sourceBytes) !== current.hashes.sourceHash) {
      const error = safeError(
        "SOURCE_HASH_MISMATCH",
        "Prepared source differs from the accepted source; execution was not started."
      );
      const evidenceChange = services.recordNotStarted(current, {
        kind: "not-started",
        error,
      });
      services.commit(
        services.updateJob(job.id, {
          state: "failed",
          error,
          ...evidenceChange,
        })
      );
      return;
    }
    services.prepared.set(job.id, { sourceBytes });
    if (services.isQuarantined(current.document)) {
      services.commit(services.denyQuarantined(current));
      return;
    }
    services.commit(services.updateJob(job.id, { state: "queued" }));
    services.wakeScheduler();
  };

  const execute = async (jobId: string): Promise<void> => {
    const original = services.getJob(jobId);
    if (original.state !== "queued") return;
    const preparedProgram = services.prepared.get(jobId);
    const request = services.requests.get(jobId);
    if (!preparedProgram || !request) {
      const error = safeError(
        "PREPARATION_FAILED",
        "Prepared source is unavailable; execution was not started."
      );
      const evidenceChange = services.recordNotStarted(original, {
        kind: "not-started",
        error,
      });
      services.commit(
        services.updateJob(jobId, {
          state: "failed",
          error,
          ...evidenceChange,
        })
      );
      return;
    }
    if (services.isQuarantined(original.document)) {
      services.commit(services.denyQuarantined(original));
      return;
    }
    const sequence = original.attempt + 1;
    const attemptId = randomUUID();
    const grant = services.acquireTurn(jobId);
    try {
      const running = services.updateJob(jobId, {
        state: "running",
        attempt: sequence,
        attemptId,
        error: undefined,
      });
      const dispatchJob = running.jobs[jobId];
      if (!dispatchJob)
        return fail("CORRUPT_STATE", "Dispatch job disappeared");
      services.commit(running);
      if (
        hash(preparedProgram.sourceBytes) !== original.hashes.sourceHash ||
        hash(JSON.stringify(request)) !== original.hashes.inputHash
      )
        fail("SOURCE_HASH_MISMATCH", "Accepted source changed before dispatch");
      const quarantinedCreationIds = services.quarantineCreationIds(
        original.document
      );
      const exclusions =
        quarantinedCreationIds.length === 0 ? {} : { quarantinedCreationIds };
      services.createDispatch(jobId, sequence, {
        version: 1,
        jobId,
        requestId: original.requestId,
        attempt: sequence,
        attemptId,
        document: original.document,
        hashes: original.hashes,
        at: Date.now(),
        ...exclusions,
      });
      services.commit(services.updateJob(jobId, { state: "sending" }));
      const raw = await services.executor.execute({
        jobId,
        requestId: original.requestId,
        attempt: sequence,
        attemptId,
        document: original.document,
        sourceBytes: Uint8Array.from(preparedProgram.sourceBytes),
        hashes: original.hashes,
        ...exclusions,
        ...(request.timeoutMs === undefined
          ? {}
          : { timeoutMs: request.timeoutMs }),
      });
      const outcome = validateOutcome(raw, original.document);
      services.persistResponse(dispatchJob, sequence, attemptId, outcome);
      if (outcome.kind === "unknown") {
        const error = safeError(
          "RECONCILIATION_REQUIRED",
          "Execution outcome is unknown; the broker will not replay it."
        );
        const next = services.updateJob(jobId, {
          state: "needs_reconciliation",
          ...(outcome.resolvedCreationId === undefined
            ? {}
            : { resolvedCreationId: outcome.resolvedCreationId }),
          error,
        });
        services.quarantine(next.jobs[jobId]!);
        if (outcome.turn.kind === "released")
          services.releasePhysical(grant, next);
        else
          services.holdPhysical(
            grant,
            outcome.turn.reason ?? outcome.reason,
            next
          );
      } else {
        const terminal = validateTerminal(outcome, original.document);
        const next =
          terminal.kind === "completed"
            ? services.updateJob(jobId, {
                state: "succeeded",
                ...(terminal.resolvedCreationId === undefined
                  ? {}
                  : { resolvedCreationId: terminal.resolvedCreationId }),
                ...(terminal.result === undefined
                  ? {}
                  : { result: terminal.result }),
                error: undefined,
              })
            : services.updateJob(jobId, {
                state: "failed",
                error: terminal.error,
              });
        services.releasePhysical(grant, next);
      }
      services.prepared.delete(jobId);
    } catch {
      const current = services.getJob(jobId);
      const error = safeError(
        "RECONCILIATION_REQUIRED",
        "The executor stopped before a trusted release was observed; no replay is allowed."
      );
      const sequenceNow = current.attempt;
      try {
        services.persistResponse(current, sequenceNow, current.attemptId, {
          kind: "unknown",
          reason: "The executor response was not observed.",
          turn: { kind: "unknown", reason: "The release was not observed." },
        });
      } catch {
        // A missing response remains UNKNOWN on restart; never infer settlement.
      }
      const next = services.updateJob(jobId, {
        state: "needs_reconciliation",
        error,
      });
      services.quarantine(current);
      if (services.isActiveTurn(jobId))
        services.holdPhysical(
          grant,
          "The executor release was not observed.",
          next
        );
      else if (services.isHeld()) services.commit(next);
      services.prepared.delete(jobId);
    }
  };

  return Object.freeze({ prepareJob, execute });
};
