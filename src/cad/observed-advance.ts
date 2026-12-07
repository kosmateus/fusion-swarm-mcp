import { createHash } from "node:crypto";
import { decodeExecuteRequest } from "../contracts";
import type {
  BrokerPort,
  ExecuteRequest,
  JobView,
  JsonValue,
} from "../contracts";
import type { CadOperationInput } from "./operation-input";
import type { CadObservedBuildFence } from "./observed-build";

/** Immutable records: an interrupted claim is deliberately not a retry permit. */
export interface CadObservationJournal {
  read(key: string): Promise<JsonValue | undefined>;
  create(key: string, value: JsonValue): Promise<boolean>;
}

export interface CadObservedRoot {
  readonly clientId: string;
  readonly requestId: string;
  readonly buildId: string;
  readonly input: CadOperationInput;
}

export interface CadObservedStep {
  readonly kind: "observe" | "execute";
  readonly prepared: {
    readonly request: ExecuteRequest;
    readonly sourceHash: string;
    /** Host-only typing context; never added to the public wire request. */
    readonly typeCheckPrelude?: string;
  };
}

export type CadObservedAdvance =
  | { readonly state: "pending"; readonly job: JobView }
  | { readonly state: "observed"; readonly job: JobView }
  | { readonly state: "finished"; readonly job: JobView }
  | {
      readonly state: "needs_reconciliation";
      readonly requestId: string;
      readonly sourceHash: string;
    };

export interface CadObservedPlanner extends Pick<
  CadObservedBuildFence,
  "currentBuildId" | "withBuild"
> {
  /** Host-owned compiler/catalog identity, never a client-supplied assertion. */
  currentBuildId(): string;
  /** Must be deterministic for a bound build, input and accepted observations. */
  next(
    root: CadObservedRoot,
    observations: readonly JsonValue[]
  ): CadObservedStep;
}

const conflict = (message: string): never => {
  throw Object.assign(new Error(message), { code: "CAD_OBSERVATION_CONFLICT" });
};

// Canonical keys bind values, not object insertion order. Undefined fields are
// rejected rather than silently changing the durable input after serialization.
const canonical = (value: unknown): string => {
  if (value === null || typeof value === "string" || typeof value === "boolean")
    return JSON.stringify(value);
  if (typeof value === "number" && Number.isFinite(value))
    return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  if (typeof value === "object" && value !== null) {
    const object = value as Record<string, unknown>;
    return `{${Object.keys(object)
      .sort()
      .map((key) => `${JSON.stringify(key)}:${canonical(object[key])}`)
      .join(",")}}`;
  }
  return conflict("Observation binding must contain only finite JSON values.");
};

const same = (left: unknown, right: unknown): boolean =>
  canonical(left) === canonical(right);

const freeze = <T>(value: T): T => {
  if (value !== null && typeof value === "object") {
    for (const nested of Object.values(value)) freeze(nested);
    Object.freeze(value);
  }
  return value;
};

export const cadObservedChildRequestId = (
  root: Pick<CadObservedRoot, "clientId" | "requestId">,
  index: number
): string =>
  `cad-observed:${createHash("sha256")
    .update(canonical([root.clientId, root.requestId, index]))
    .digest("hex")}`;

export const cadObservedAdmissionContextKey = (requestId: string): string =>
  `admission-context/${requestId}`;

export const cadObservedRootCancellationKey = (
  root: Pick<CadObservedRoot, "clientId" | "requestId">
): string => `${canonical([root.clientId, root.requestId])}/cancelled`;

const assertNotCancelled = async (
  journal: CadObservationJournal,
  root: Pick<CadObservedRoot, "clientId" | "requestId">
): Promise<void> => {
  if ((await journal.read(cadObservedRootCancellationKey(root))) !== undefined)
    conflict("Observed root continuation has been cancelled.");
};

const checkJob = (
  job: JobView,
  prepared: CadObservedStep["prepared"],
  accepted?: JsonValue
): void => {
  if (
    job.requestId !== prepared.request.requestId ||
    job.sourceHash !== prepared.sourceHash ||
    (accepted !== undefined &&
      (!Array.isArray(accepted) ||
        accepted[0] !== job.id ||
        accepted[1] !== job.requestId ||
        accepted[2] !== job.sourceHash))
  )
    conflict(
      "Broker child identity or source differs from its durable intent."
    );
};

const bindRoot = async (
  journal: CadObservationJournal,
  supplied: CadObservedRoot,
  currentBuildId: () => string,
  createIfMissing = true
) => {
  const binding = canonical(supplied);
  const root = freeze(JSON.parse(binding) as CadObservedRoot);
  if (
    [root.clientId, root.requestId, root.buildId].some(
      (value) =>
        typeof value !== "string" || !value.trim() || value.length > 256
    )
  )
    conflict(
      "Observed execution requires host client, root and build identity."
    );
  if (currentBuildId() !== root.buildId)
    conflict(
      "Observed execution differs from the current host compiler build."
    );
  const prefix = canonical([root.clientId, root.requestId]);
  const rootKey = `${prefix}/root`;
  const previous = await journal.read(rootKey);
  if (previous === undefined) {
    if (!createIfMissing)
      conflict("Observed root has no durable child binding.");
    if (!(await journal.create(rootKey, binding))) {
      if ((await journal.read(rootKey)) !== binding)
        conflict("Root request already has another binding.");
    }
  } else if (previous !== binding) {
    conflict("Root request already has another binding.");
  }
  return { root, prefix };
};

const prepareStep = (
  planner: CadObservedPlanner,
  root: CadObservedRoot,
  observations: readonly JsonValue[],
  index: number
) => {
  const planned = planner.next(root, Object.freeze([...observations]));
  // The planner cannot change a request while durable intent I/O is pending.
  const step = freeze(
    JSON.parse(
      canonical({
        kind: planned.kind,
        prepared: {
          request: planned.prepared.request,
          sourceHash: planned.prepared.sourceHash,
          ...(planned.prepared.typeCheckPrelude === undefined
            ? {}
            : { typeCheckPrelude: planned.prepared.typeCheckPrelude }),
        },
      })
    ) as CadObservedStep
  );
  if (step.kind !== "observe" && step.kind !== "execute")
    conflict("Planner emitted an unknown observation step kind.");
  const prepared = step.prepared;
  const childId = cadObservedChildRequestId(root, index);
  if (
    prepared.request.requestId !== childId ||
    !same(prepared.request.document, root.input.document) ||
    createHash("sha256").update(prepared.request.code).digest("hex") !==
      prepared.sourceHash ||
    (prepared.typeCheckPrelude !== undefined &&
      (typeof prepared.typeCheckPrelude !== "string" ||
        !prepared.typeCheckPrelude.trim()))
  )
    conflict(
      "Planner changed the child identity, target, source hash or typing context."
    );
  return {
    step,
    intent: canonical({
      kind: step.kind,
      request: prepared.request,
      sourceHash: prepared.sourceHash,
      ...(prepared.typeCheckPrelude === undefined
        ? {}
        : { typeCheckPrelude: prepared.typeCheckPrelude }),
    }),
  };
};

/**
 * One explicit advance performs at most one new submit. No get failure,
 * interrupted submit, UNKNOWN state or absent receipt ever authorizes replay.
 * The journal must durably and exclusively create records across processes.
 */
export const advanceObservedCad = async (
  journal: CadObservationJournal,
  broker: Pick<BrokerPort, "submit" | "get">,
  planner: CadObservedPlanner,
  supplied: CadObservedRoot
): Promise<CadObservedAdvance> => {
  const { root, prefix } = await bindRoot(journal, supplied, () =>
    planner.currentBuildId()
  );
  const assertBuild = (): void => {
    if (planner.currentBuildId() !== root.buildId)
      conflict(
        "Observed execution differs from the current host compiler build."
      );
  };
  await assertNotCancelled(journal, root);
  assertBuild();
  const observations: JsonValue[] = [];
  for (let index = 0; ; index += 1) {
    await assertNotCancelled(journal, root);
    assertBuild();
    const { step, intent } = prepareStep(planner, root, observations, index);
    const prepared = step.prepared;
    const childId = prepared.request.requestId;
    const key = `${prefix}/${index}`;
    const stored = await journal.read(`${key}/intent`);
    if (stored !== undefined && stored !== intent)
      conflict("The bound planner emitted a different child.");
    if (prepared.typeCheckPrelude !== undefined) {
      const admissionContext: JsonValue = canonical({
        version: 1,
        buildId: root.buildId,
        clientId: root.clientId,
        rootRequestId: root.requestId,
        index,
        requestId: childId,
        kind: step.kind,
        inputHash: createHash("sha256")
          .update(JSON.stringify(decodeExecuteRequest(prepared.request)))
          .digest("hex"),
        sourceHash: prepared.sourceHash,
        contextHash: createHash("sha256")
          .update(prepared.typeCheckPrelude)
          .digest("hex"),
        typeCheckPrelude: prepared.typeCheckPrelude,
      });
      const contextKey = cadObservedAdmissionContextKey(childId);
      const existingContext = await journal.read(contextKey);
      if (existingContext === undefined) {
        if (
          !(await journal.create(contextKey, admissionContext)) &&
          (await journal.read(contextKey)) !== admissionContext
        )
          conflict(
            "Observed child typing context already has another binding."
          );
      } else if (existingContext !== admissionContext) {
        conflict("Observed child typing context already has another binding.");
      }
    }
    if (
      stored === undefined &&
      (await journal.create(`${key}/intent`, intent))
    ) {
      let job: JobView;
      await assertNotCancelled(journal, root);
      assertBuild();
      try {
        job = await planner.withBuild(root.buildId, () =>
          broker.submit(root.clientId, prepared.request)
        );
      } catch {
        return {
          state: "needs_reconciliation",
          requestId: childId,
          sourceHash: prepared.sourceHash,
        };
      }
      checkJob(job, prepared);
      const receipt: JsonValue = [job.id, job.requestId, job.sourceHash];
      if (!(await journal.create(`${key}/receipt`, receipt)))
        conflict("Child receipt already exists after exclusive submission.");
      return { state: "pending", job };
    }
    const receipt = await journal.read(`${key}/receipt`);
    if (receipt === undefined)
      return {
        state: "needs_reconciliation",
        requestId: childId,
        sourceHash: prepared.sourceHash,
      };
    // Errors propagate. In particular NOT_FOUND is not a submit permission.
    const job = await broker.get(root.clientId, childId);
    checkJob(job, prepared, receipt);
    if (job.state === "needs_reconciliation")
      return {
        state: "needs_reconciliation",
        requestId: childId,
        sourceHash: prepared.sourceHash,
      };
    if (job.state !== "succeeded" || step.kind === "execute")
      return {
        state:
          job.state === "failed" ||
          job.state === "cancelled" ||
          job.state === "expired" ||
          job.state === "succeeded"
            ? "finished"
            : "pending",
        job,
      };
    if (job.result === undefined)
      conflict("A successful observation has no result.");
    const result = job.result as JsonValue;
    const accepted = await journal.read(`${key}/observation`);
    if (accepted === undefined) {
      if (!(await journal.create(`${key}/observation`, result))) {
        if (!same(await journal.read(`${key}/observation`), result))
          conflict("Concurrent observation differs from the broker result.");
      }
      return { state: "observed", job };
    }
    if (!same(accepted, result))
      conflict("Accepted observation differs from the broker result.");
    observations.push(freeze(JSON.parse(canonical(accepted)) as JsonValue));
  }
};

/** Resolves an already-admitted child for cancellation without advancing it. */
export const resolveObservedCurrentChild = async (
  journal: CadObservationJournal,
  broker: Pick<BrokerPort, "get">,
  planner: CadObservedPlanner,
  supplied: CadObservedRoot
): Promise<
  { readonly requestId: string; readonly job: JobView } | undefined
> => {
  const { root, prefix } = await bindRoot(journal, supplied, () =>
    planner.currentBuildId()
  );
  const observations: JsonValue[] = [];
  let lastObserved:
    { readonly requestId: string; readonly job: JobView } | undefined;
  for (let index = 0; ; index += 1) {
    await assertNotCancelled(journal, root);
    if (planner.currentBuildId() !== root.buildId)
      conflict(
        "Observed execution differs from the current host compiler build."
      );
    const { step, intent } = prepareStep(planner, root, observations, index);
    const key = `${prefix}/${index}`;
    const stored = await journal.read(`${key}/intent`);
    const accepted = await journal.read(`${key}/observation`);
    if (stored === undefined) {
      if (accepted !== undefined)
        conflict("Accepted observation has no durable child intent.");
      return lastObserved;
    }
    if (stored !== intent)
      conflict("The bound planner emitted a different child.");
    const receipt = await journal.read(`${key}/receipt`);
    if (accepted !== undefined) {
      if (step.kind !== "observe" || receipt === undefined)
        conflict("Accepted observation has no matching child receipt.");
      const observedJob = await broker.get(
        root.clientId,
        step.prepared.request.requestId
      );
      checkJob(observedJob, step.prepared, receipt);
      if (
        observedJob.state !== "succeeded" ||
        observedJob.result === undefined ||
        !same(accepted, observedJob.result)
      )
        conflict("Accepted observation differs from the broker result.");
      lastObserved = {
        requestId: observedJob.requestId,
        job: observedJob,
      };
      observations.push(freeze(JSON.parse(canonical(accepted)) as JsonValue));
      continue;
    }
    const job = await broker.get(
      root.clientId,
      step.prepared.request.requestId
    );
    checkJob(job, step.prepared, receipt);
    return { requestId: step.prepared.request.requestId, job };
  }
};
