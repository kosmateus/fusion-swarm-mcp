import { randomUUID } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import {
  decodeApplicationDocumentsDiscoveryInput,
  decodeApplicationDocumentsDiscoveryResult,
  decodeExecuteRequest,
  decodeOperationRequest,
  isHostOperationRequestId,
  type ApplicationDocumentsDiscoveryPort,
  type ApplicationDocumentsDiscoveryResult,
  type BrokerPort,
  type BrokerSnapshot,
  type DocumentPin,
  type ExecuteRequest,
  type JobView,
  type JsonValue,
} from "../contracts";
import {
  createBrokerSession,
  createTurnIdentity,
  type BrokerGrant,
  type BrokerHold,
} from "./session";
import { createBrokerExecution } from "./execution";
import { createBrokerScheduler } from "./scheduler";
import { matchAdmittedRequest } from "./request-identity";
import type {
  ApplicationOperationDispatch,
  ApplicationOperationExecutor,
  ApplicationOperationInput,
  ApplicationOperationInvocation,
  ApplicationOperationPort,
  PreparedApplicationOperation,
} from "./contracts/application-operation";
import type {
  ApplicationDocumentsDiscoveryExecutor,
  ApplicationDocumentsDiscoveryInvocation,
  BrokerHashes,
  ExecutionOutcome,
  ExecutorPort,
  Reconciliation,
  RecoveryRequest,
} from "./contracts/executor";
import {
  assertRequestEvidence,
  fail,
  freezeView,
  hash,
  outcomeResponse,
  recoverPhysicalTurn,
  safeError,
  sameTarget,
  type BrokerState,
  type JobContext,
  type PreparedJob,
  type StoredApplicationOperation,
  type StoredJob,
  validSnapshot,
  validateReconciliation,
  validateResponseEvidence,
  validateTerminal,
  validateOutcome,
} from "./state";
import type {
  BrokerEvidenceStore,
  ApplicationOperationRequestEvidence,
  ReconciliationEvidence,
  RequestEvidence,
  ResponseEvidence,
  SnapshotStorePort,
} from "./persistence";

type Grant = BrokerGrant<JobContext>;
type Hold = BrokerHold<JobContext>;

interface ApplicationDiscoveryTask {
  readonly id: string;
  readonly clientId: string;
  readonly requestId: string;
  readonly queueOrder: number;
  readonly attemptId: string;
  readonly resolve: (value: ApplicationDocumentsDiscoveryResult) => void;
  readonly reject: (reason: unknown) => void;
}

interface ApplicationOperationTask {
  readonly id: string;
  readonly clientId: string;
  readonly queueOrder: number;
  readonly input: ApplicationOperationInvocation;
  sourceBytes: Uint8Array;
  state: JobView["state"];
  attemptId?: string;
  brokerInstanceId?: string;
  result: JsonValue | undefined;
  error: JobView["error"] | undefined;
}

type ScheduledTurn =
  | { readonly kind: "job"; readonly job: StoredJob }
  | {
      readonly kind: "application-discovery";
      readonly task: ApplicationDiscoveryTask;
    }
  | {
      readonly kind: "application-operation";
      readonly task: ApplicationOperationTask;
    };

export interface BrokerInternalPort {
  /** Fixed read-only host command; the request contains no source or scope. */
  discoverOpenDocuments(
    clientId: string,
    requestId: string
  ): Promise<ApplicationDocumentsDiscoveryResult>;
  /** Reconciliation is host-only; the executor supplies the evidence. */
  reconcile(jobId: string): Promise<JobView>;
  /** Re-checks the host's real runtime evidence before releasing a hold. */
  refreshPhysicalTurn(): Promise<BrokerSnapshot>;
  /** Closes admission and the queue pump, then waits for started callbacks. */
  shutdown(): Promise<void>;
}

export interface BrokerEngine
  extends
    BrokerPort,
    ApplicationDocumentsDiscoveryPort,
    ApplicationOperationPort {
  readonly internal: BrokerInternalPort;
}

export interface BrokerOptions {
  readonly snapshotStore: SnapshotStorePort;
  readonly evidenceStore: BrokerEvidenceStore;
  readonly executor: ExecutorPort;
  readonly applicationDocumentsDiscovery?: ApplicationDocumentsDiscoveryExecutor;
  readonly applicationOperation?: ApplicationOperationExecutor;
  readonly prepareConcurrency?: number;
  /** Hold dispatch and restored-job admission until an explicit resume. */
  readonly startPaused?: boolean;
}

/** One durable queue and one physical execution slot; preparation is parallel. */
export const createBroker = async (
  options: BrokerOptions
): Promise<BrokerEngine> => {
  const prepareConcurrency = options.prepareConcurrency ?? 10;
  if (!Number.isSafeInteger(prepareConcurrency) || prepareConcurrency < 1)
    fail(
      "INVALID_CONFIGURATION",
      "prepareConcurrency must be a positive integer"
    );
  const snapshots = options.snapshotStore;
  const evidence = options.evidenceStore;
  const initial: BrokerState = {
    version: 1,
    instanceId: randomUUID(),
    generation: 0,
    nextQueueOrder: 0,
    paused: options.startPaused ?? false,
    controls: {},
    jobs: {},
    applicationOperations: {},
  };
  const restored = snapshots.restore();
  let state =
    restored === null
      ? initial
      : validSnapshot(JSON.parse(restored) as unknown);
  if (restored !== null)
    state = {
      ...state,
      instanceId: randomUUID(),
      generation: state.generation + 1,
    };
  if (options.startPaused) state = { ...state, paused: true };
  const requests = new Map<string, ExecuteRequest>();
  const prepared = new Map<string, PreparedJob>();
  const applicationDiscoveryTasks: ApplicationDiscoveryTask[] = [];
  const applicationDiscoveryReplies = new Map<
    string,
    Promise<ApplicationDocumentsDiscoveryResult>
  >();
  const applicationOperationKey = (clientId: string, requestId: string) =>
    JSON.stringify([clientId, requestId]);
  const applicationOperationTasks = new Map<string, ApplicationOperationTask>();
  const quarantined = new Map<
    string,
    {
      readonly document: DocumentPin;
      readonly resolvedCreationId?: string;
    }
  >();
  let fatalStorage = false;
  let reconciling = false;
  let pendingHold: Hold | null = null;
  let shuttingDown = false;
  let shutdownPromise: Promise<void> | null = null;
  const inFlight = new Set<Promise<unknown>>();

  const assertOpen = (): void => {
    if (shuttingDown)
      fail("BROKER_SHUTTING_DOWN", "The broker is shutting down");
  };

  const trackOperation = <T>(start: () => Promise<T>): Promise<T> => {
    let resolveOperation!: (value: T | PromiseLike<T>) => void;
    let rejectOperation!: (reason?: unknown) => void;
    const operation = new Promise<T>((resolve, reject) => {
      resolveOperation = resolve;
      rejectOperation = reject;
    });
    const tracked = operation.finally(() => inFlight.delete(tracked));
    inFlight.add(tracked);
    try {
      Promise.resolve(start()).then(resolveOperation, rejectOperation);
    } catch (error) {
      rejectOperation(error);
    }
    return tracked;
  };

  const shutdown = (): Promise<void> => {
    if (shutdownPromise) return shutdownPromise;
    shuttingDown = true;
    shutdownPromise = (async () => {
      for (const task of applicationDiscoveryTasks.splice(0)) {
        task.reject(
          Object.assign(
            new Error("The broker is shutting down before discovery started"),
            { code: "BROKER_SHUTTING_DOWN" }
          )
        );
      }
      while (inFlight.size > 0) await Promise.allSettled([...inFlight]);
    })();
    return shutdownPromise;
  };

  const commit = (next: BrokerState): void => {
    if (fatalStorage)
      fail("STORAGE_UNAVAILABLE", "Broker storage is unavailable");
    try {
      snapshots.commit(JSON.stringify(next));
      state = next;
    } catch (error) {
      fatalStorage = true;
      throw error;
    }
  };
  const storedApplicationOperation = (
    task: ApplicationOperationTask
  ): StoredApplicationOperation => ({
    id: task.id,
    clientId: task.clientId,
    requestId: task.input.request.requestId,
    queueOrder: task.queueOrder,
    inputHash: task.input.inputHash,
    sourceHash: task.input.sourceHash,
    contextHash: task.input.contextHash,
    buildId: task.input.buildId,
    state: task.state,
    ...(task.attemptId === undefined ? {} : { attemptId: task.attemptId }),
    ...(task.brokerInstanceId === undefined
      ? {}
      : { brokerInstanceId: task.brokerInstanceId }),
    ...(task.result === undefined ? {} : { result: task.result }),
    ...(task.error === undefined ? {} : { error: task.error }),
  });
  const applicationOperationState = (
    base: BrokerState,
    task: ApplicationOperationTask
  ): BrokerState => ({
    ...base,
    applicationOperations: {
      ...(base.applicationOperations ?? {}),
      [task.id]: storedApplicationOperation(task),
    },
  });
  const nextApplicationOperationState = (
    base: BrokerState,
    task: ApplicationOperationTask
  ): BrokerState =>
    applicationOperationState(
      { ...base, generation: base.generation + 1 },
      task
    );
  const persistApplicationOperation = (task: ApplicationOperationTask): void =>
    commit(nextApplicationOperationState(state, task));

  const applicationOperationEvidenceId = (jobId: string) => hash(jobId);
  const restoredApplicationOperation = (
    value: unknown,
    saved: StoredApplicationOperation
  ): ApplicationOperationInvocation => {
    if (!value || typeof value !== "object" || Array.isArray(value))
      fail(
        "CORRUPT_STATE",
        "Application operation request evidence is invalid"
      );
    const receipt = value as ApplicationOperationRequestEvidence;
    const input = receipt.input;
    if (!input || typeof input !== "object" || Array.isArray(input))
      fail(
        "CORRUPT_STATE",
        "Application operation request evidence is incomplete"
      );
    let request: ReturnType<typeof decodeOperationRequest>;
    try {
      request = decodeOperationRequest(input.request);
    } catch {
      return fail(
        "CORRUPT_STATE",
        "Application operation request evidence is invalid"
      );
    }
    const validPrelude =
      input.typeCheckPrelude === undefined ||
      (typeof input.typeCheckPrelude === "string" &&
        !!input.typeCheckPrelude.trim());
    if (
      receipt.version !== 1 ||
      receipt.kind !== "application-operation" ||
      receipt.jobId !== saved.id ||
      receipt.clientId !== saved.clientId ||
      receipt.requestId !== saved.requestId ||
      input.jobId !== saved.id ||
      input.clientId !== saved.clientId ||
      request.requestId !== saved.requestId ||
      request.document !== undefined ||
      !isHostOperationRequestId(request.requestId) ||
      !isDeepStrictEqual(request, input.request) ||
      typeof input.code !== "string" ||
      !input.code.trim() ||
      Buffer.byteLength(input.code, "utf8") > 8 * 1024 * 1024 ||
      !/^[a-f0-9]{64}$/.test(input.buildId) ||
      input.buildId !== saved.buildId ||
      input.inputHash !== saved.inputHash ||
      input.sourceHash !== saved.sourceHash ||
      input.contextHash !== saved.contextHash ||
      hash(JSON.stringify(request)) !== input.inputHash ||
      hash(input.code) !== input.sourceHash ||
      !validPrelude ||
      hash(input.typeCheckPrelude ?? "") !== input.contextHash
    )
      fail(
        "RECEIPT_MISMATCH",
        "Application operation request evidence does not match its task"
      );
    return Object.freeze({
      ...input,
      request: request as ApplicationOperationInput,
    });
  };

  for (const saved of Object.values(state.applicationOperations ?? {})) {
    const requestEvidence = evidence.readApplicationOperationRequest<unknown>(
      applicationOperationEvidenceId(saved.id)
    );
    if (requestEvidence === null)
      fail(
        "CORRUPT_STATE",
        "Accepted application operation request evidence is missing"
      );
    const input = restoredApplicationOperation(requestEvidence, saved);
    const sourceBytes = Buffer.from(input.code, "utf8");
    if (hash(sourceBytes) !== input.sourceHash)
      fail(
        "RECEIPT_MISMATCH",
        "Application operation source bytes do not match their receipt"
      );
    const task: ApplicationOperationTask = {
      ...saved,
      input,
      sourceBytes,
      result: saved.result,
      error: saved.error,
    };
    applicationOperationTasks.set(
      applicationOperationKey(saved.clientId, saved.requestId),
      task
    );
  }
  let restoredApplicationOperationChanged = false;
  for (const task of applicationOperationTasks.values()) {
    if (task.state === "running") {
      task.state = "needs_reconciliation";
      task.error = safeError(
        "APPLICATION_OPERATION_UNKNOWN",
        "The application operation was active when the broker restarted; its outcome must be reconciled."
      );
      restoredApplicationOperationChanged = true;
    } else if (task.state === "queued") {
      task.state = "preparing";
      task.error = undefined;
      restoredApplicationOperationChanged = true;
    }
  }
  if (restoredApplicationOperationChanged) {
    const applicationOperations = Object.fromEntries(
      [...applicationOperationTasks.values()].map((task) => [
        task.id,
        storedApplicationOperation(task),
      ])
    );
    commit({
      ...state,
      generation: state.generation + 1,
      applicationOperations,
    });
  }
  if (restored === null && options.startPaused) commit(state);

  const updateJob = (id: string, change: Partial<StoredJob>): BrokerState => {
    const job = state.jobs[id];
    if (!job) return fail("CORRUPT_STATE", "Broker job is missing");
    return {
      ...state,
      generation: state.generation + 1,
      jobs: { ...state.jobs, [id]: { ...job, ...change } },
    };
  };

  const getJob = (id: string): StoredJob => {
    const job = state.jobs[id];
    if (!job) return fail("JOB_NOT_FOUND", "Job was not found");
    return job;
  };

  const view = (job: StoredJob): JobView => {
    return freezeView(job);
  };

  const applicationOperationView = (task: ApplicationOperationTask): JobView =>
    Object.freeze({
      id: task.id,
      requestId: task.input.request.requestId,
      state: task.state,
      sourceHash: task.input.sourceHash,
      ...(task.result === undefined
        ? {}
        : { result: structuredClone(task.result) }),
      ...(task.error === undefined ? {} : { error: { ...task.error } }),
    });

  const findApplicationOperation = (
    clientId: string,
    requestId: string
  ): ApplicationOperationTask | undefined =>
    applicationOperationTasks.get(applicationOperationKey(clientId, requestId));
  const findApplicationOperationById = (
    jobId: string
  ): ApplicationOperationTask | undefined =>
    [...applicationOperationTasks.values()].find((task) => task.id === jobId);

  const makeSnapshot = (): BrokerSnapshot => {
    const sessionView = session.snapshot();
    const snapshot: BrokerSnapshot = {
      instanceId: state.instanceId,
      generation: state.generation,
      paused: state.paused,
      active: sessionView.active?.jobId ?? null,
      unresolved:
        Object.values(state.jobs).filter(
          (job) => job.state === "needs_reconciliation"
        ).length +
        [...applicationOperationTasks.values()].filter(
          (task) => task.state === "needs_reconciliation"
        ).length,
    };
    return Object.freeze(snapshot);
  };

  const session = createBrokerSession<JobContext>();

  const quarantine = (job: StoredJob): void => {
    quarantined.set(job.id, {
      document: job.document,
      ...(job.resolvedCreationId === undefined
        ? {}
        : { resolvedCreationId: job.resolvedCreationId }),
    });
  };

  const isQuarantined = (document: DocumentPin): boolean => {
    return [...quarantined.values()].some((entry) => {
      if (!sameTarget(entry.document, document, entry.resolvedCreationId))
        return false;
      // Only an opt-in executor may resolve an uncertain file/CID pair.
      // Definite file matches and UNKNOWNs without a known CID still fail closed.
      return !(
        options.executor.targetExclusionGuard === "creation-id-v1" &&
        document.creationId === undefined &&
        (entry.document.creationId ?? entry.resolvedCreationId) !== undefined &&
        entry.document.fileId !== document.fileId
      );
    });
  };
  const quarantineCreationIds = (document: DocumentPin): readonly string[] =>
    Object.freeze(
      document.creationId !== undefined ||
        options.executor.targetExclusionGuard !== "creation-id-v1"
        ? []
        : [
            ...new Set(
              [...quarantined.values()]
                .map(
                  (entry) =>
                    entry.document.creationId ?? entry.resolvedCreationId
                )
                .filter((id): id is string => id !== undefined)
            ),
          ].sort()
    );

  const clearQuarantine = (jobId: string): void => {
    quarantined.delete(jobId);
  };

  const persistResponse = (
    job: StoredJob,
    sequence: number,
    attemptId: string | null,
    outcome: ResponseEvidence["outcome"]
  ): void => {
    evidence.createResponse(
      job.id,
      sequence,
      outcomeResponse(job, sequence, attemptId, outcome)
    );
  };

  const recordNotStarted = (
    job: StoredJob,
    outcome: JsonValue
  ): Partial<StoredJob> => {
    const sequence =
      job.attempt === 0 && job.reconciliationSequence === 0
        ? 0
        : job.attempt + 1;
    if (sequence > 0 && evidence.hasDispatch(job.id, sequence))
      fail(
        "RECEIPT_MISMATCH",
        "A not-started outcome conflicts with durable dispatch evidence"
      );
    persistResponse(job, sequence, null, outcome);
    return {};
  };

  const denyQuarantined = (job: StoredJob): BrokerState => {
    const error = safeError(
      "DOCUMENT_REQUIRES_UNLOCK",
      "The target document has unresolved execution evidence; unlock or reconcile it before retrying."
    );
    const evidenceChange = recordNotStarted(job, {
      kind: "not-started",
      error,
    });
    return updateJob(job.id, {
      state: "failed",
      error,
      ...evidenceChange,
    });
  };

  const holdPhysical = (
    owner: Grant | Hold | null,
    reason: string,
    commitState?: BrokerState
  ): Hold => {
    const nextHold = session.hold(owner, reason, () => {
      if (commitState) commit(commitState);
    });
    pendingHold = nextHold;
    return nextHold;
  };

  const releasePhysical = (
    owner: Grant | Hold,
    commitState: BrokerState
  ): void => {
    session.settle(owner, () => commit(commitState));
    if (owner === pendingHold) pendingHold = null;
  };

  let wakeScheduler = () => {};
  const execution = createBrokerExecution(
    {
      executor: options.executor,
      requests,
      prepared,
      getJob,
      updateJob,
      commit,
      acquireTurn: (jobId) =>
        session.acquire({ job: { id: jobId } }, createTurnIdentity(jobId)),
      isActiveTurn: (jobId) => session.snapshot().active?.jobId === jobId,
      holdPhysical,
      releasePhysical,
      isQuarantined,
      quarantineCreationIds,
      denyQuarantined,
      recordNotStarted,
      persistResponse,
      createDispatch: (jobId, sequence, value) =>
        evidence.createDispatch(jobId, sequence, value),
      quarantine,
      isHeld: () => session.snapshot().held !== null,
      wakeScheduler: () => wakeScheduler(),
    },
    prepareConcurrency
  );

  const createAdmittedJob = (
    clientId: string,
    request: ExecuteRequest
  ): StoredJob => {
    const id = randomUUID();
    const hashes: BrokerHashes = Object.freeze({
      inputHash: hash(JSON.stringify(request)),
      sourceHash: hash(request.code),
    });
    const job: StoredJob = Object.freeze({
      id,
      clientId,
      requestId: request.requestId,
      document: request.document,
      hashes,
      state: "preparing",
      acceptedAt: Date.now(),
      queueOrder: state.nextQueueOrder,
      attempt: 0,
      attemptId: null,
      reconciliationSequence: 0,
    });
    evidence.createRequest(id, {
      version: 1,
      request,
      clientId,
      requestId: request.requestId,
      hashes,
    } satisfies RequestEvidence);
    requests.set(id, request);
    const next: BrokerState = {
      ...state,
      generation: state.generation + 1,
      nextQueueOrder: state.nextQueueOrder + 1,
      jobs: { ...state.jobs, [id]: job },
    };
    commit(next);
    return job;
  };

  const applyReconciliation = (
    job: StoredJob,
    result: Reconciliation,
    sequence: number
  ): StoredJob => {
    if (result.kind === "unresolved")
      return {
        ...job,
        ...(result.resolvedCreationId === undefined
          ? {}
          : { resolvedCreationId: result.resolvedCreationId }),
        reconciliationSequence: sequence,
      };
    if (result.kind === "verified-settled") {
      const terminal = validateTerminal(result.outcome, job.document);
      return {
        ...job,
        state: terminal.kind === "completed" ? "succeeded" : "failed",
        ...(terminal.kind === "completed" &&
        terminal.resolvedCreationId !== undefined
          ? { resolvedCreationId: terminal.resolvedCreationId }
          : {}),
        ...(terminal.kind === "completed" && terminal.result !== undefined
          ? { result: terminal.result }
          : {}),
        ...(terminal.kind === "failed" ? { error: terminal.error } : {}),
        ...(terminal.kind === "completed" ? { error: undefined } : {}),
        reconciliationSequence: sequence,
      };
    }
    if (result.kind === "verified-not-dispatched")
      return {
        ...job,
        state: "preparing",
        attemptId: null,
        error: undefined,
        reconciliationSequence: sequence,
      };
    return { ...job, reconciliationSequence: sequence };
  };

  const restoreReconciliationEvidence = (job: StoredJob): StoredJob => {
    const records = evidence.listReconciliations(job.id);
    if (records.length < job.reconciliationSequence)
      fail(
        "CORRUPT_STATE",
        "Snapshot refers to missing reconciliation evidence"
      );
    let restoredJob = job;
    for (let index = 0; index < records.length; index++) {
      const record = records[index]!;
      const expectedSequence = index + 1;
      if (record.sequence !== expectedSequence)
        fail("CORRUPT_STATE", "Reconciliation evidence sequence has a gap");
      if (!record.value || typeof record.value !== "object")
        fail("CORRUPT_STATE", "Reconciliation evidence is invalid");
      const saved = record.value as Partial<ReconciliationEvidence>;
      const result = saved.result as Reconciliation | undefined;
      if (!result)
        return fail("CORRUPT_STATE", "Reconciliation evidence has no result");
      if (
        saved.version !== 1 ||
        (saved.jobId !== undefined && saved.jobId !== job.id) ||
        (saved.sequence !== undefined && saved.sequence !== record.sequence) ||
        saved.requestId !== job.requestId ||
        !isDeepStrictEqual(saved.hashes, job.hashes) ||
        result.jobId !== job.id ||
        result.requestId !== job.requestId ||
        !isDeepStrictEqual(result.hashes, job.hashes)
      )
        fail(
          "RECEIPT_MISMATCH",
          "Reconciliation evidence does not match its request"
        );
      if (record.sequence <= job.reconciliationSequence) continue;
      if (restoredJob.state !== "needs_reconciliation")
        fail(
          "RECEIPT_MISMATCH",
          "A reconciliation checkpoint follows already-resolved evidence"
        );
      if (
        saved.jobId !== job.id ||
        saved.sequence !== record.sequence ||
        saved.attempt !== result.attempt ||
        saved.attemptId !== result.attemptId
      )
        fail(
          "RECEIPT_MISMATCH",
          "Uncommitted reconciliation evidence lacks attempt-bound identity"
        );
      const validated = validateReconciliation(result, restoredJob);
      restoredJob = applyReconciliation(
        restoredJob,
        validated,
        record.sequence
      );
      if (
        validated.kind === "verified-settled" ||
        validated.kind === "verified-not-dispatched"
      )
        clearQuarantine(job.id);
    }
    return restoredJob;
  };

  const errorFromResponse = (
    value: JsonValue
  ): {
    readonly code: string;
    readonly message: string;
  } => {
    if (!value || typeof value !== "object" || Array.isArray(value))
      fail("RECEIPT_MISMATCH", "Not-started response has no error evidence");
    const error = (value as { error?: unknown }).error;
    if (
      !error ||
      typeof error !== "object" ||
      typeof (error as { code?: unknown }).code !== "string" ||
      !/^[A-Z][A-Z0-9_]{0,63}$/.test((error as { code: string }).code) ||
      typeof (error as { message?: unknown }).message !== "string"
    )
      fail("RECEIPT_MISMATCH", "Not-started response error is invalid");
    return safeError(
      (error as { code: string }).code,
      (error as { message: string }).message
    );
  };

  const verifyLoadedJobs = (): void => {
    const jobs = { ...state.jobs };
    let changed = restored !== null;
    for (const original of Object.values(state.jobs)) {
      const request = assertRequestEvidence(
        evidence.readRequest<unknown>(original.id),
        original
      ).request;
      requests.set(original.id, request);
      let job = restoreReconciliationEvidence(original);
      if (job !== original) changed = true;

      if (job.state === "running" || job.state === "sending") {
        const stored = evidence.readResponse<unknown>(job.id, job.attempt);
        const response =
          stored === null || job.attemptId === null
            ? null
            : validateResponseEvidence(stored, job, job.attempt, job.attemptId);
        if (response) {
          const result = response.outcome as ExecutionOutcome;
          if (result.kind === "completed" || result.kind === "failed") {
            if (result.turn?.kind !== "released")
              fail(
                "RECEIPT_MISMATCH",
                "Terminal response evidence lacks a confirmed turn release"
              );
            const terminal = validateTerminal(result, job.document);
            job = {
              ...job,
              state: terminal.kind === "completed" ? "succeeded" : "failed",
              ...(terminal.kind === "completed" &&
              terminal.resolvedCreationId !== undefined
                ? { resolvedCreationId: terminal.resolvedCreationId }
                : {}),
              ...(terminal.kind === "completed" && terminal.result !== undefined
                ? { result: terminal.result }
                : {}),
              ...(terminal.kind === "failed" ? { error: terminal.error } : {}),
            };
          } else if (result.kind === "unknown") {
            job = {
              ...job,
              state: "needs_reconciliation",
              ...(result.resolvedCreationId === undefined
                ? {}
                : { resolvedCreationId: result.resolvedCreationId }),
              error: safeError(
                "RECONCILIATION_REQUIRED",
                "Execution outcome is unknown; the broker will not replay it."
              ),
            };
          } else {
            fail("RECEIPT_MISMATCH", "Execution response outcome is invalid");
          }
        } else {
          job = {
            ...job,
            state: "needs_reconciliation",
            error: safeError(
              "RECONCILIATION_REQUIRED",
              "The process stopped during execution; no automatic replay is allowed."
            ),
          };
        }
        changed = true;
      } else if (job.state === "preparing" || job.state === "queued") {
        const initialResponse =
          job.attempt === 0 ? evidence.readResponse<unknown>(job.id, 0) : null;
        const nextAttempt = job.attempt + 1;
        const nextResponse = evidence.readResponse<unknown>(
          job.id,
          nextAttempt
        );
        if (initialResponse !== null && nextResponse !== null)
          fail(
            "RECEIPT_MISMATCH",
            "Queued job has conflicting response evidence"
          );
        const stored = initialResponse ?? nextResponse;
        if (
          initialResponse !== null &&
          evidence.hasDispatch(job.id, nextAttempt)
        )
          fail(
            "RECEIPT_MISMATCH",
            "Initial response conflicts with durable dispatch evidence"
          );
        if (stored !== null) {
          const sequence = initialResponse === null ? nextAttempt : 0;
          const response = validateResponseEvidence(
            stored,
            job,
            sequence,
            null
          );
          const outcome = response.outcome as {
            readonly kind?: unknown;
          };
          if (sequence > 0 && evidence.hasDispatch(job.id, sequence))
            fail(
              "RECEIPT_MISMATCH",
              "Pre-dispatch response conflicts with durable dispatch evidence"
            );
          if (outcome.kind === "unknown") {
            job = {
              ...job,
              state: "needs_reconciliation",
              error: safeError(
                "RECONCILIATION_REQUIRED",
                "Execution outcome is unknown; the broker will not replay it."
              ),
            };
          } else if (
            outcome.kind === "cancelled" ||
            outcome.kind === "not-started"
          ) {
            const error = errorFromResponse(response.outcome);
            job = {
              ...job,
              state: outcome.kind === "cancelled" ? "cancelled" : "failed",
              error,
            };
          } else {
            fail("RECEIPT_MISMATCH", "Initial response evidence is invalid");
          }
        } else if (job.attemptId !== null) {
          job = {
            ...job,
            state: "needs_reconciliation",
            error: safeError(
              "RECONCILIATION_REQUIRED",
              "A persisted dispatch attempt must be reconciled before retry."
            ),
          };
        } else {
          if (evidence.hasDispatch(job.id, nextAttempt))
            fail(
              "RECEIPT_MISMATCH",
              "Queued snapshot is missing its dispatch-attempt state"
            );
          job = { ...job, state: "preparing" };
        }
        changed = true;
      } else if (
        job.state === "needs_reconciliation" &&
        job.attemptId !== null
      ) {
        const stored = evidence.readResponse<unknown>(job.id, job.attempt);
        if (stored !== null) {
          const response = validateResponseEvidence(
            stored,
            job,
            job.attempt,
            job.attemptId
          );
          const outcome = response.outcome as ExecutionOutcome;
          if (outcome.kind !== "unknown")
            fail(
              "RECEIPT_MISMATCH",
              "Unresolved job has terminal response evidence"
            );
          const resolvedCreationId =
            outcome.kind === "unknown" ? outcome.resolvedCreationId : undefined;
          if (
            job.resolvedCreationId !== undefined &&
            resolvedCreationId !== undefined &&
            job.resolvedCreationId !== resolvedCreationId
          )
            fail(
              "RECEIPT_MISMATCH",
              "Unresolved job has conflicting resolved document identities"
            );
          if (
            job.resolvedCreationId === undefined &&
            resolvedCreationId !== undefined
          ) {
            job = {
              ...job,
              resolvedCreationId,
            };
            changed = true;
          }
        }
      }
      if (job.state === "needs_reconciliation") quarantine(job);
      jobs[job.id] = job;
    }
    if (changed) commit({ ...state, generation: state.generation + 1, jobs });
  };

  verifyLoadedJobs();
  const startupTurn = await trackOperation(() =>
    recoverPhysicalTurn(options.executor)
  );
  if (startupTurn.kind !== "released")
    holdPhysical(
      null,
      startupTurn.reason ?? "Startup runtime state is unknown"
    );

  const maintain = (): void => {
    if (fatalStorage || shuttingDown) return;
    for (const job of Object.values(state.jobs)) {
      if (job.state === "queued" && isQuarantined(job.document)) {
        commit(denyQuarantined(job));
      }
    }
  };

  const executeApplicationDiscovery = async (
    task: ApplicationDiscoveryTask
  ): Promise<void> => {
    const port = options.applicationDocumentsDiscovery;
    if (!port) {
      task.reject(
        Object.assign(
          new Error("Application document discovery is unavailable"),
          { code: "APPLICATION_DISCOVERY_UNAVAILABLE" }
        )
      );
      return;
    }
    let grant: Grant;
    try {
      grant = session.acquire(
        { job: { id: task.id } },
        createTurnIdentity(task.id)
      );
    } catch (error) {
      task.reject(error);
      return;
    }
    const settledState = (): BrokerState => ({
      ...state,
      generation: state.generation + 1,
    });
    const rejectUnknown = () =>
      task.reject(
        Object.assign(
          new Error(
            "Application document discovery outcome is unknown; no retry was attempted"
          ),
          { code: "APPLICATION_DISCOVERY_UNKNOWN" }
        )
      );
    try {
      const invocation: ApplicationDocumentsDiscoveryInvocation = {
        jobId: task.id,
        clientId: task.clientId,
        requestId: task.requestId,
        brokerInstanceId: state.instanceId,
        attemptId: task.attemptId,
      };
      const outcome = validateOutcome(await port.execute(invocation));
      if (outcome.turn.kind !== "released") {
        holdPhysical(
          grant,
          outcome.turn.reason ??
            "Application discovery physical-turn release is unverified",
          settledState()
        );
        rejectUnknown();
        return;
      }
      releasePhysical(grant, settledState());
      if (outcome.kind === "unknown") {
        rejectUnknown();
        return;
      }
      if (outcome.kind === "failed") {
        task.reject(
          Object.assign(new Error(outcome.error.message), {
            code: outcome.error.code,
          })
        );
        return;
      }
      try {
        task.resolve(
          decodeApplicationDocumentsDiscoveryResult(
            outcome.result,
            task.requestId
          )
        );
      } catch {
        task.reject(
          Object.assign(
            new Error("Application document discovery receipt is invalid"),
            { code: "APPLICATION_DISCOVERY_RECEIPT_INVALID" }
          )
        );
      }
    } catch (error) {
      if (
        error &&
        typeof error === "object" &&
        "notStarted" in error &&
        error.notStarted === true
      ) {
        try {
          releasePhysical(grant, settledState());
        } catch {
          rejectUnknown();
          return;
        }
        task.reject(
          Object.assign(
            new Error("Application document discovery was not started"),
            { code: "APPLICATION_DISCOVERY_NOT_STARTED" }
          )
        );
        return;
      }
      try {
        if (session.snapshot().active?.jobId === task.id)
          holdPhysical(
            grant,
            "Application discovery did not prove the physical turn outcome",
            settledState()
          );
      } catch {
        // A failed state commit leaves the broker closed rather than unguarded.
      }
      rejectUnknown();
    }
  };

  const prepareApplicationOperation = async (
    task: ApplicationOperationTask
  ): Promise<void> => {
    const port = options.applicationOperation;
    if (!port || task.state !== "preparing") return;
    let sourceBytes: Uint8Array;
    try {
      const prepared = await trackOperation(() => port.prepare(task.input));
      if (
        !(prepared instanceof Uint8Array) ||
        hash(prepared) !== task.input.sourceHash
      )
        throw new Error("Prepared application source hash changed");
      sourceBytes = Uint8Array.from(prepared);
    } catch {
      if (task.state !== "preparing") return;
      task.state = "failed";
      task.error = safeError(
        "APPLICATION_PREPARATION_FAILED",
        "The application source could not be admitted; execution was not started."
      );
      persistApplicationOperation(task);
      return;
    }
    if (task.state !== "preparing") return;
    task.sourceBytes = sourceBytes;
    task.state = "queued";
    task.error = undefined;
    persistApplicationOperation(task);
    scheduler.wakeup();
  };

  const executeApplicationOperation = async (
    task: ApplicationOperationTask
  ): Promise<void> => {
    const port = options.applicationOperation;
    if (!port || task.state !== "queued") return;
    let grant: Grant;
    try {
      grant = session.acquire(
        { job: { id: task.id } },
        createTurnIdentity(task.id)
      );
    } catch (error) {
      task.state = "failed";
      task.error = safeError(
        "APPLICATION_OPERATION_NOT_STARTED",
        error instanceof Error
          ? error.message
          : "The operation was not started."
      );
      persistApplicationOperation(task);
      return;
    }

    const attemptId = randomUUID();
    task.attemptId = attemptId;
    task.brokerInstanceId = state.instanceId;
    task.state = "running";
    const dispatch: ApplicationOperationDispatch = {
      ...task.input,
      attemptId,
      brokerInstanceId: task.brokerInstanceId,
      sourceBytes: Uint8Array.from(task.sourceBytes),
    };
    try {
      commit(nextApplicationOperationState(state, task));
    } catch (error) {
      try {
        holdPhysical(
          grant,
          "The application operation dispatch identity could not be durably recorded"
        );
      } catch {
        // A failed state commit leaves the broker closed rather than unguarded.
      }
      throw error;
    }
    try {
      const outcome = validateOutcome(await port.execute(dispatch));
      if (outcome.turn.kind !== "released") {
        task.state = "needs_reconciliation";
        task.error = safeError(
          "APPLICATION_OPERATION_UNKNOWN",
          "The application operation outcome is unknown; it will not be replayed."
        );
        holdPhysical(
          grant,
          outcome.turn.reason ??
            "Application operation physical-turn release is unverified",
          nextApplicationOperationState(state, task)
        );
        return;
      }

      if (outcome.kind === "unknown") {
        task.state = "needs_reconciliation";
        task.error = safeError(
          "APPLICATION_OPERATION_UNKNOWN",
          "The application operation has no verified terminal receipt; it will not be replayed."
        );
      } else if (outcome.kind === "failed") {
        task.state = "failed";
        task.error = outcome.error;
      } else {
        task.state = "succeeded";
        task.result = outcome.result;
        task.error = undefined;
      }
      releasePhysical(grant, nextApplicationOperationState(state, task));
    } catch (error) {
      if (
        error &&
        typeof error === "object" &&
        "notStarted" in error &&
        error.notStarted === true
      ) {
        task.state = "failed";
        task.error = safeError(
          "APPLICATION_OPERATION_NOT_STARTED",
          "Application operation admission or dispatch failed before submission."
        );
        releasePhysical(grant, nextApplicationOperationState(state, task));
        return;
      }
      task.state = "needs_reconciliation";
      task.error = safeError(
        "APPLICATION_OPERATION_UNKNOWN",
        "The application operation outcome is unknown; it will not be replayed."
      );
      try {
        if (session.snapshot().active?.jobId === task.id)
          holdPhysical(
            grant,
            "Application operation did not prove the physical-turn outcome",
            nextApplicationOperationState(state, task)
          );
      } catch {
        // A failed state commit leaves the broker closed rather than unguarded.
      }
    }
  };

  const scheduler = createBrokerScheduler<ScheduledTurn>({
    maintain,
    canSelect: () =>
      !fatalStorage &&
      !shuttingDown &&
      !state.paused &&
      !reconciling &&
      session.snapshot().active === null &&
      session.snapshot().held === null,
    select: () => {
      const job = Object.values(state.jobs)
        .filter((job) => job.state === "queued")
        .sort((left, right) => left.queueOrder - right.queueOrder)[0];
      const task = applicationDiscoveryTasks
        .slice()
        .sort((left, right) => left.queueOrder - right.queueOrder)[0];
      const applicationOperation = [...applicationOperationTasks.values()]
        .filter((candidate) => candidate.state === "queued")
        .sort((left, right) => left.queueOrder - right.queueOrder)[0];
      const candidates: ScheduledTurn[] = [
        ...(job ? [{ kind: "job" as const, job }] : []),
        ...(task ? [{ kind: "application-discovery" as const, task }] : []),
        ...(applicationOperation
          ? [
              {
                kind: "application-operation" as const,
                task: applicationOperation,
              },
            ]
          : []),
      ];
      return (
        candidates.sort((left, right) => {
          const leftOrder =
            left.kind === "job" ? left.job.queueOrder : left.task.queueOrder;
          const rightOrder =
            right.kind === "job" ? right.job.queueOrder : right.task.queueOrder;
          return leftOrder - rightOrder;
        })[0] ?? null
      );
    },
    start: (selection) => {
      if (selection.kind === "job")
        return trackOperation(() => execution.execute(selection.job.id));
      if (selection.kind === "application-discovery") {
        const index = applicationDiscoveryTasks.indexOf(selection.task);
        if (index < 0) return Promise.resolve();
        applicationDiscoveryTasks.splice(index, 1);
        return trackOperation(() =>
          executeApplicationDiscovery(selection.task)
        );
      }
      return trackOperation(() => executeApplicationOperation(selection.task));
    },
    defer: (wake) => {
      setImmediate(wake);
    },
    onFailure: () => {
      fatalStorage = true;
    },
  });
  wakeScheduler = () => scheduler.wakeup();

  const deferredRestoredPreparations = new Set<string>();
  const startPreparation = (job: StoredJob): void => {
    void trackOperation(() => execution.prepareJob(job)).catch(() => {});
  };
  for (const job of Object.values(state.jobs)) {
    if (job.state !== "preparing") continue;
    if (options.startPaused && restored !== null)
      deferredRestoredPreparations.add(job.id);
    else startPreparation(job);
  }
  for (const task of applicationOperationTasks.values()) {
    if (task.state !== "preparing") continue;
    void prepareApplicationOperation(task).catch(() => {});
  }
  const resumeRestoredPreparations = (): void => {
    for (const id of deferredRestoredPreparations) {
      deferredRestoredPreparations.delete(id);
      const job = getJob(id);
      if (job.state === "preparing") startPreparation(job);
    }
  };

  const findOwned = (clientId: string, requestId: string): StoredJob => {
    const job = Object.values(state.jobs).find(
      (candidate) =>
        candidate.requestId === requestId && candidate.clientId === clientId
    );
    if (!job) return fail("JOB_NOT_FOUND", "Job was not found");
    return job;
  };

  const reconcileApplicationOperation = async (
    task: ApplicationOperationTask
  ): Promise<JobView> => {
    if (task.state !== "needs_reconciliation")
      fail("INVALID_STATE", "Only unresolved operations can be reconciled");
    const port = options.applicationOperation;
    if (!port)
      return fail(
        "APPLICATION_OPERATION_UNAVAILABLE",
        "Application-target CAD operations are unavailable"
      );
    const attemptId =
      task.attemptId ??
      fail(
        "ATTEMPT_ID_UNAVAILABLE",
        "This application operation has no trustworthy dispatch identity"
      );
    const brokerInstanceId =
      task.brokerInstanceId ??
      fail(
        "ATTEMPT_ID_UNAVAILABLE",
        "This application operation has no trustworthy dispatch identity"
      );
    if (session.snapshot().active)
      fail("BROKER_SESSION_BUSY", "A physical turn is active");
    if (reconciling)
      fail("BROKER_SESSION_BUSY", "Reconciliation is already active");

    reconciling = true;
    let durableTurnRelease = false;
    try {
      const outcome = validateOutcome(
        await port.reconcile({
          ...task.input,
          attemptId,
          brokerInstanceId,
          sourceBytes: Uint8Array.from(task.sourceBytes),
        })
      );
      if (outcome.turn.kind !== "released") {
        const next = nextApplicationOperationState(state, task);
        if (pendingHold?.jobId === task.id)
          holdPhysical(
            pendingHold,
            outcome.turn.reason ??
              "Application operation release remains unverified",
            next
          );
        else if (session.snapshot().active === null)
          holdPhysical(
            null,
            outcome.turn.reason ??
              "Application operation release remains unverified",
            next
          );
        return applicationOperationView(task);
      }

      durableTurnRelease = true;
      if (outcome.kind === "completed") {
        task.state = "succeeded";
        task.result = outcome.result;
        task.error = undefined;
      } else if (outcome.kind === "failed") {
        task.state = "failed";
        task.result = undefined;
        task.error = outcome.error;
      } else {
        task.error = safeError(
          "APPLICATION_OPERATION_UNKNOWN",
          "The application operation outcome remains unknown; it will not be replayed."
        );
      }
      const next = nextApplicationOperationState(state, task);
      if (pendingHold?.jobId === task.id) releasePhysical(pendingHold, next);
      else commit(next);
      return applicationOperationView(task);
    } catch (error) {
      if (!durableTurnRelease && pendingHold === null && !fatalStorage)
        holdPhysical(
          null,
          "Application operation reconciliation did not confirm physical-turn release.",
          { ...state, generation: state.generation + 1 }
        );
      throw error;
    } finally {
      reconciling = false;
      scheduler.wakeup();
    }
  };

  const reconcile = async (jobId: string): Promise<JobView> => {
    const applicationOperation = findApplicationOperationById(jobId);
    if (applicationOperation)
      return await reconcileApplicationOperation(applicationOperation);
    if (session.snapshot().active)
      fail("BROKER_SESSION_BUSY", "A physical turn is active");
    if (reconciling)
      fail("BROKER_SESSION_BUSY", "Reconciliation is already active");
    const job = getJob(jobId);
    if (job.state !== "needs_reconciliation")
      fail("INVALID_STATE", "Only unresolved jobs can be reconciled");
    const request = requests.get(jobId);
    if (!request) fail("CORRUPT_STATE", "Accepted request is missing");
    if (job.attemptId === null)
      return fail(
        "ATTEMPT_ID_UNAVAILABLE",
        "This unresolved job has no trustworthy dispatch-attempt identity"
      );
    const recoveryRequest: RecoveryRequest = {
      jobId,
      requestId: job.requestId,
      attempt: job.attempt,
      attemptId: job.attemptId,
      document: job.document,
      hashes: job.hashes,
    };
    reconciling = true;
    let durableTurnRelease = false;
    try {
      const evidenceResult = validateReconciliation(
        await options.executor.reconcile(recoveryRequest),
        job
      );
      const sequence = job.reconciliationSequence + 1;
      const reconciliationEvidence: ReconciliationEvidence = {
        version: 1,
        jobId,
        requestId: job.requestId,
        attempt: job.attempt,
        attemptId: job.attemptId,
        sequence,
        hashes: job.hashes,
        result: evidenceResult,
      };
      evidence.createReconciliation(jobId, sequence, reconciliationEvidence);
      durableTurnRelease = evidenceResult.turn.kind === "released";
      const next = updateJob(
        jobId,
        applyReconciliation(job, evidenceResult, sequence)
      );
      if (evidenceResult.kind === "unresolved") quarantine(next.jobs[jobId]!);
      if (
        evidenceResult.kind === "verified-settled" ||
        evidenceResult.kind === "verified-not-dispatched"
      )
        clearQuarantine(job.id);

      const turn = evidenceResult.turn;
      if (
        pendingHold &&
        pendingHold.jobId === job.id &&
        turn.kind === "released"
      ) {
        releasePhysical(pendingHold, next);
      } else if (
        pendingHold === null &&
        turn.kind !== "released" &&
        session.snapshot().active === null
      ) {
        holdPhysical(
          null,
          turn.reason ?? "Reconciliation did not prove physical-turn release",
          next
        );
      } else {
        commit(next);
      }

      if (evidenceResult.kind === "verified-not-dispatched") {
        await execution.prepareJob(getJob(jobId));
      } else {
        scheduler.wakeup();
      }
      return view(getJob(jobId));
    } catch (error) {
      if (!durableTurnRelease && pendingHold === null && !fatalStorage)
        holdPhysical(
          null,
          "Reconciliation did not confirm physical-turn release.",
          { ...state, generation: state.generation + 1 }
        );
      throw error;
    } finally {
      reconciling = false;
      scheduler.wakeup();
    }
  };

  const refreshPhysicalTurn = async (): Promise<BrokerSnapshot> => {
    if (session.snapshot().active)
      fail("BROKER_SESSION_BUSY", "A physical turn is active");
    if (reconciling)
      fail("BROKER_SESSION_BUSY", "Runtime recovery is already active");
    reconciling = true;
    try {
      const turn = await recoverPhysicalTurn(options.executor);
      if (turn.kind === "released" && pendingHold) {
        const hold = pendingHold;
        const next = { ...state, generation: state.generation + 1 };
        releasePhysical(hold, next);
      } else if (turn.kind !== "released" && pendingHold === null) {
        holdPhysical(
          null,
          turn.reason ?? "Executor runtime state is unresolved"
        );
      }
      return makeSnapshot();
    } finally {
      reconciling = false;
      scheduler.wakeup();
    }
  };

  const discoverOpenDocuments = async (
    clientId: string,
    requestId: string
  ): Promise<ApplicationDocumentsDiscoveryResult> => {
    assertOpen();
    if (fatalStorage)
      fail("STORAGE_UNAVAILABLE", "Broker storage is unavailable");
    if (
      typeof clientId !== "string" ||
      !clientId.trim() ||
      clientId.length > 256
    )
      fail(
        "INVALID_CLIENT",
        "Client identity must be a bounded nonempty string"
      );
    const input = decodeApplicationDocumentsDiscoveryInput({ requestId });
    if (!options.applicationDocumentsDiscovery)
      fail(
        "APPLICATION_DISCOVERY_UNAVAILABLE",
        "Application document discovery is unavailable"
      );
    const key = JSON.stringify([clientId, input.requestId]);
    const prior = applicationDiscoveryReplies.get(key);
    if (prior) return await prior;
    let resolve!: (value: ApplicationDocumentsDiscoveryResult) => void;
    let reject!: (reason: unknown) => void;
    const reply = new Promise<ApplicationDocumentsDiscoveryResult>(
      (resolveReply, rejectReply) => {
        resolve = resolveReply;
        reject = rejectReply;
      }
    );
    const queueOrder = state.nextQueueOrder;
    commit({
      ...state,
      generation: state.generation + 1,
      nextQueueOrder: queueOrder + 1,
    });
    const task: ApplicationDiscoveryTask = {
      id: `system:application-documents:${hash(key)}`,
      clientId,
      requestId: input.requestId,
      queueOrder,
      attemptId: randomUUID(),
      resolve,
      reject,
    };
    applicationDiscoveryReplies.set(key, reply);
    applicationDiscoveryTasks.push(task);
    wakeScheduler();
    return await reply;
  };

  const submitApplication = async (
    clientId: string,
    input: PreparedApplicationOperation
  ): Promise<JobView> => {
    assertOpen();
    if (fatalStorage)
      fail("STORAGE_UNAVAILABLE", "Broker storage is unavailable");
    if (!options.applicationOperation)
      fail(
        "APPLICATION_OPERATION_UNAVAILABLE",
        "Application-target CAD operations are unavailable"
      );
    if (
      typeof clientId !== "string" ||
      !clientId.trim() ||
      clientId.length > 256
    )
      fail(
        "INVALID_CLIENT",
        "Client identity must be a bounded nonempty string"
      );

    const decoded = decodeOperationRequest(input.request);
    if (decoded.document !== undefined)
      fail(
        "INVALID_APPLICATION_TARGET",
        "Application-target CAD operations cannot include a document pin"
      );
    if (!isHostOperationRequestId(decoded.requestId))
      fail(
        "INVALID_REQUEST",
        "Application-target CAD operations require a host-bound request ID"
      );
    if (
      typeof input.code !== "string" ||
      !input.code.trim() ||
      Buffer.byteLength(input.code, "utf8") > 8 * 1024 * 1024 ||
      !/^[a-f0-9]{64}$/.test(input.buildId) ||
      input.sourceHash !== hash(input.code) ||
      (input.typeCheckPrelude !== undefined &&
        (typeof input.typeCheckPrelude !== "string" ||
          !input.typeCheckPrelude.trim()))
    )
      fail(
        "INVALID_APPLICATION_SOURCE",
        "The host-compiled application source or its hash is invalid"
      );

    const request: ApplicationOperationInput = {
      requestId: decoded.requestId,
      operation: decoded.operation,
      data: decoded.data,
      ...(decoded.timeoutMs === undefined
        ? {}
        : { timeoutMs: decoded.timeoutMs }),
    };
    const inputHash = hash(JSON.stringify(request));
    const contextHash = hash(input.typeCheckPrelude ?? "");
    const key = applicationOperationKey(clientId, request.requestId);
    const existing = applicationOperationTasks.get(key);
    if (existing) {
      if (
        existing.input.inputHash !== inputHash ||
        existing.input.buildId !== input.buildId ||
        existing.input.sourceHash !== input.sourceHash ||
        existing.input.contextHash !== contextHash ||
        existing.input.typeCheckPrelude !== input.typeCheckPrelude
      )
        fail(
          "REQUEST_CONFLICT",
          "Request ID was already used with other input"
        );
      return applicationOperationView(existing);
    }
    if (
      Object.values(state.jobs).some(
        (job) =>
          job.clientId === clientId && job.requestId === request.requestId
      )
    )
      fail("REQUEST_CONFLICT", "Request ID was already used by another route");

    const jobId = `system:application-operation:${hash(key)}`;
    const queueOrder = state.nextQueueOrder;
    const invocation = Object.freeze({
      jobId,
      clientId,
      buildId: input.buildId,
      request,
      code: input.code,
      sourceHash: input.sourceHash,
      inputHash,
      contextHash,
      ...(input.typeCheckPrelude === undefined
        ? {}
        : { typeCheckPrelude: input.typeCheckPrelude }),
    }) satisfies ApplicationOperationInvocation;
    const task: ApplicationOperationTask = {
      id: jobId,
      clientId,
      queueOrder,
      input: invocation,
      sourceBytes: new Uint8Array(),
      state: "preparing",
      result: undefined,
      error: undefined,
    };
    const requestEvidence: ApplicationOperationRequestEvidence = {
      version: 1,
      kind: "application-operation",
      jobId,
      clientId,
      requestId: request.requestId,
      input: invocation,
    };
    const evidenceId = applicationOperationEvidenceId(jobId);
    const existingEvidence =
      evidence.readApplicationOperationRequest<unknown>(evidenceId);
    if (existingEvidence === null)
      evidence.createApplicationOperationRequest(evidenceId, requestEvidence);
    else {
      if (!existingEvidence || typeof existingEvidence !== "object")
        fail(
          "CORRUPT_STATE",
          "Application operation request evidence is invalid"
        );
      const previous =
        existingEvidence as Partial<ApplicationOperationRequestEvidence>;
      if (
        previous.jobId !== jobId ||
        previous.clientId !== clientId ||
        previous.requestId !== request.requestId
      )
        fail(
          "RECEIPT_MISMATCH",
          "Application operation request evidence does not match its task"
        );
      if (!isDeepStrictEqual(previous.input, invocation))
        fail(
          "REQUEST_CONFLICT",
          "Request ID was already used with other input"
        );
      restoredApplicationOperation(
        existingEvidence,
        storedApplicationOperation(task)
      );
    }
    commit(
      applicationOperationState(
        {
          ...state,
          generation: state.generation + 1,
          nextQueueOrder: queueOrder + 1,
        },
        task
      )
    );
    applicationOperationTasks.set(key, task);

    await prepareApplicationOperation(task);
    return applicationOperationView(task);
  };

  const internal: BrokerInternalPort = Object.freeze({
    discoverOpenDocuments,
    reconcile: async (jobId: string) => {
      assertOpen();
      return await trackOperation(() => reconcile(jobId));
    },
    refreshPhysicalTurn: async () => {
      assertOpen();
      return await trackOperation(() => refreshPhysicalTurn());
    },
    shutdown,
  });

  return Object.freeze({
    submit: async (
      clientId: string,
      input: ExecuteRequest
    ): Promise<JobView> => {
      assertOpen();
      if (fatalStorage)
        fail("STORAGE_UNAVAILABLE", "Broker storage is unavailable");
      if (
        typeof clientId !== "string" ||
        !clientId.trim() ||
        clientId.length > 256
      )
        fail(
          "INVALID_CLIENT",
          "Client identity must be a bounded nonempty string"
        );
      const request = decodeExecuteRequest(input);
      if (findApplicationOperation(clientId, request.requestId))
        fail(
          "REQUEST_CONFLICT",
          "Request ID was already used by another route"
        );
      const sameOwnerJobs = Object.values(state.jobs).map((job) => ({
        id: job.id,
        requestId: job.requestId,
        clientId: job.clientId,
        request: requests.get(job.id) as unknown as Record<string, unknown>,
      }));
      const matched = matchAdmittedRequest(
        sameOwnerJobs,
        clientId,
        request.requestId,
        request as unknown as Record<string, unknown>
      );
      if (matched) return view(getJob(matched));
      const job = createAdmittedJob(clientId, request);
      if (isQuarantined(job.document)) {
        commit(denyQuarantined(job));
        return view(getJob(job.id));
      }
      await trackOperation(() => execution.prepareJob(job));
      scheduler.wakeup();
      return view(getJob(job.id));
    },
    submitApplication,
    discoverOpenDocuments,
    get: async (clientId: string, requestId: string): Promise<JobView> => {
      const applicationOperation = findApplicationOperation(
        clientId,
        requestId
      );
      if (applicationOperation)
        return applicationOperationView(applicationOperation);
      const job = findOwned(clientId, requestId);
      return view(job);
    },
    cancel: async (clientId: string, requestId: string): Promise<JobView> => {
      assertOpen();
      const applicationOperation = findApplicationOperation(
        clientId,
        requestId
      );
      if (applicationOperation) {
        if (
          applicationOperation.state === "preparing" ||
          applicationOperation.state === "queued"
        ) {
          applicationOperation.state = "cancelled";
          applicationOperation.error = safeError(
            "CANCELLED",
            "The queued application operation was cancelled before dispatch."
          );
          persistApplicationOperation(applicationOperation);
        }
        return applicationOperationView(applicationOperation);
      }
      const job = findOwned(clientId, requestId);
      if (job.state !== "preparing" && job.state !== "queued") return view(job);
      const error = safeError(
        "CANCELLED",
        "The queued request was cancelled before dispatch."
      );
      const evidenceChange = recordNotStarted(job, {
        kind: "cancelled",
        error,
      });
      prepared.delete(job.id);
      commit(
        updateJob(job.id, {
          state: "cancelled",
          error,
          ...evidenceChange,
        })
      );
      return view(getJob(job.id));
    },
    status: async (): Promise<BrokerSnapshot> => makeSnapshot(),
    control: async (
      action: "pause" | "resume",
      requestId: string
    ): Promise<BrokerSnapshot> => {
      assertOpen();
      if (!requestId.trim() || requestId.length > 256)
        fail(
          "INVALID_REQUEST",
          "Control request ID must be bounded and nonempty"
        );
      const previous = state.controls[requestId];
      if (previous && previous !== action)
        fail("REQUEST_CONFLICT", "Control request ID was already used");
      if (previous === action) return makeSnapshot();
      const controls = previous
        ? state.controls
        : { ...state.controls, [requestId]: action };
      const next: BrokerState = {
        ...state,
        generation: state.generation + 1,
        paused: action === "pause",
        controls,
      };
      commit(next);
      if (action === "resume") resumeRestoredPreparations();
      scheduler.wakeup();
      return makeSnapshot();
    },
    internal,
  });
};
