import { createHash } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import { decodeOperationRequest, hostOperationRequestId } from "../contracts";
import type {
  BrokerPort,
  JobView,
  JsonValue,
  OperationPort,
  OperationRequest,
} from "../contracts";
import type { PrepareRequest } from "../broker/executor";
import {
  cadObservedRootCancellationKey,
  advanceObservedCad,
  cadObservedAdmissionContextKey,
  cadObservedChildRequestId,
  resolveObservedCurrentChild,
} from "../cad/observed-advance";
import type {
  CadObservationJournal,
  CadObservedPlanner,
  CadObservedRoot,
} from "../cad/observed-advance";
import { createCadObservedBuildFence } from "../cad/observed-build";
import type { CadObservedBuildFence } from "../cad/observed-build";
import type { CadMethodModule } from "../cad/types";

interface ObservedRootRecord {
  readonly version: 1;
  readonly buildId: string;
  readonly clientId: string;
  readonly requestId: string;
  readonly input: OperationRequest;
}

interface ObservedRootCancellationRecord {
  readonly version: 1;
  readonly buildId: string;
  readonly clientId: string;
  readonly requestId: string;
  readonly childId: string | null;
  readonly childRequestId: string | null;
  readonly sourceHash: string | null;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === "object" && !Array.isArray(value);

const conflict = (message: string): never => {
  throw Object.assign(new Error(message), {
    code: "CAD_OBSERVATION_CONFLICT",
  });
};

const hash = (value: string): string =>
  createHash("sha256").update(value).digest("hex");

const publicRootKey = (clientId: string, requestId: string): string =>
  `public/${JSON.stringify([clientId, requestId])}`;

const rootRequestId = (clientId: string, input: OperationRequest): string =>
  hostOperationRequestId(clientId, input.requestId);

const isObservedChildRequestId = (requestId: string): boolean =>
  requestId.startsWith("cad-observed:");

// JobView requires a source hash even when cancellation precedes every child.
const NO_CHILD_SOURCE_HASH = createHash("sha256").update("").digest("hex");

const toObservedRoot = (record: ObservedRootRecord): CadObservedRoot => {
  if (!record.input.document)
    return conflict("Observed continuation requires a document target.");
  return {
    clientId: record.clientId,
    requestId: record.requestId,
    buildId: record.buildId,
    input: { ...record.input, document: record.input.document },
  };
};

const publicJob = (job: JobView, requestId: string): JobView => ({
  ...job,
  requestId,
});

const isCancellationRecord = (
  value: unknown,
  root: ObservedRootRecord,
  buildId: string
): value is ObservedRootCancellationRecord => {
  if (
    !isRecord(value) ||
    Object.keys(value).length !== 7 ||
    ![
      "version",
      "buildId",
      "clientId",
      "requestId",
      "childId",
      "childRequestId",
      "sourceHash",
    ].every((key) => Object.hasOwn(value, key)) ||
    value["version"] !== 1 ||
    value["buildId"] !== buildId ||
    value["clientId"] !== root.clientId ||
    value["requestId"] !== root.requestId
  )
    return false;
  const noChild =
    value["childId"] === null &&
    value["childRequestId"] === null &&
    value["sourceHash"] === null;
  const hasChild =
    typeof value["childId"] === "string" &&
    !!value["childId"].trim() &&
    value["childId"].length <= 256 &&
    typeof value["childRequestId"] === "string" &&
    value["childRequestId"].length <= 256 &&
    value["childRequestId"].startsWith("cad-observed:") &&
    typeof value["sourceHash"] === "string" &&
    /^[a-f0-9]{64}$/.test(value["sourceHash"]);
  return noChild || hasChild;
};

/** Host-only source-free continuation routing over existing broker requests. */
export const createObservedCadAdmission = (options: {
  readonly sourceRoot: string;
  readonly buildId: string;
  readonly methods: readonly CadMethodModule[];
  readonly journal: CadObservationJournal;
  readonly broker: Pick<BrokerPort, "submit" | "get" | "cancel">;
  readonly fallback: OperationPort["submitOperation"];
  readonly assertOwner: () => void;
}) => {
  const methods = new Map(
    options.methods.map((method) => [method.operation, method])
  );
  const build = createCadObservedBuildFence(options.buildId);
  const hostBuild: CadObservedBuildFence = Object.freeze({
    currentBuildId: () => build.currentBuildId(),
    withBuild: <T>(expected: string, admit: () => Promise<T>): Promise<T> =>
      build.withBuild(expected, admit),
    replaceBuild: async (next: string): Promise<void> => {
      if (next !== build.currentBuildId())
        return conflict("Method factories cannot replace the host build.");
    },
  });
  const rootLocks = new Map<string, Promise<void>>();

  /** Serialize root calls so the durable cancellation marker linearizes them. */
  const withRootLock = async <T>(
    clientId: string,
    requestId: string,
    work: () => Promise<T>
  ): Promise<T> => {
    const key = publicRootKey(clientId, requestId);
    const previous = rootLocks.get(key) ?? Promise.resolve();
    let release!: () => void;
    const current = new Promise<void>((resolve) => {
      release = resolve;
    });
    rootLocks.set(key, current);
    await previous;
    try {
      return await work();
    } finally {
      release();
      if (rootLocks.get(key) === current) rootLocks.delete(key);
    }
  };

  const readRoot = async (
    clientId: string,
    requestId: string
  ): Promise<ObservedRootRecord | undefined> => {
    const value = await options.journal.read(
      publicRootKey(clientId, requestId)
    );
    options.assertOwner();
    if (value === undefined) return undefined;
    if (
      !isRecord(value) ||
      Object.keys(value).length !== 5 ||
      !["version", "buildId", "clientId", "requestId", "input"].every((key) =>
        Object.hasOwn(value, key)
      )
    )
      return conflict("Observed public root record has an invalid shape.");
    let input: OperationRequest;
    try {
      input = decodeOperationRequest(value["input"]);
    } catch {
      return conflict("Observed public root record has invalid input.");
    }
    if (
      value["version"] !== 1 ||
      value["buildId"] !== options.buildId ||
      value["clientId"] !== clientId ||
      value["requestId"] !== requestId ||
      requestId !== rootRequestId(clientId, input)
    )
      return conflict("Observed public root identity or build changed.");
    return {
      version: 1,
      buildId: options.buildId,
      clientId,
      requestId,
      input,
    };
  };

  const bindRoot = async (
    clientId: string,
    supplied: OperationRequest
  ): Promise<ObservedRootRecord> => {
    options.assertOwner();
    if (!clientId.trim() || clientId.length > 256)
      return conflict("Observed execution requires a host client identity.");
    const input = decodeOperationRequest(supplied);
    const requestId = rootRequestId(clientId, input);
    const record: ObservedRootRecord = {
      version: 1,
      buildId: options.buildId,
      clientId,
      requestId,
      input,
    };
    const key = publicRootKey(clientId, requestId);
    let existing = await options.journal.read(key);
    options.assertOwner();
    if (existing === undefined) {
      await options.journal.create(
        key,
        JSON.parse(JSON.stringify(record)) as JsonValue
      );
      options.assertOwner();
      existing = await options.journal.read(key);
      options.assertOwner();
    }
    if (!isDeepStrictEqual(existing, record))
      return conflict("Public root request already has another binding.");
    const checked = await readRoot(clientId, requestId);
    if (!checked || !isDeepStrictEqual(checked, record))
      return conflict("Public root request could not be durably bound.");
    return checked;
  };

  const plannerFor = (method: CadMethodModule): CadObservedPlanner => {
    const factory = method.createObservedPlanner;
    if (!factory)
      return conflict("Observed continuation factory is no longer available.");
    const implementation = factory({
      sourceRoot: options.sourceRoot,
      build: hostBuild,
    });
    const planner: CadObservedPlanner = {
      currentBuildId: () => build.currentBuildId(),
      withBuild: (expected, admit) => build.withBuild(expected, admit),
      next: (root, observations) => implementation.next(root, observations),
    };
    return planner;
  };

  const advance = async (
    record: ObservedRootRecord,
    method: CadMethodModule
  ): Promise<{ readonly childRequestId: string; readonly job: JobView }> => {
    const planner = plannerFor(method);
    const root = toObservedRoot(record);
    for (;;) {
      options.assertOwner();
      const state = await advanceObservedCad(
        options.journal,
        options.broker,
        planner,
        root
      );
      options.assertOwner();
      if (state.state === "observed") continue;
      if (state.state === "needs_reconciliation") {
        const job = await options.broker.get(record.clientId, state.requestId);
        options.assertOwner();
        if (
          job.requestId !== state.requestId ||
          job.sourceHash !== state.sourceHash
        )
          return conflict(
            "Reconciliation readback differs from its durable child intent."
          );
        return {
          childRequestId: state.requestId,
          job: {
            id: job.id,
            requestId: record.requestId,
            state: "needs_reconciliation",
            sourceHash: state.sourceHash,
          },
        };
      }
      return {
        childRequestId: state.job.requestId,
        job: publicJob(state.job, record.requestId),
      };
    }
  };

  const methodFor = (record: ObservedRootRecord): CadMethodModule => {
    const method = methods.get(record.input.operation);
    if (!method?.createObservedPlanner)
      return conflict("Bound CAD operation has no observed planner factory.");
    return method;
  };

  const readCancellation = async (
    record: ObservedRootRecord
  ): Promise<ObservedRootCancellationRecord | undefined> => {
    const value = await options.journal.read(
      cadObservedRootCancellationKey(toObservedRoot(record))
    );
    options.assertOwner();
    if (value === undefined) return undefined;
    if (!isCancellationRecord(value, record, options.buildId))
      return conflict("Observed root cancellation record is invalid.");
    return value;
  };

  /** Expose root cancellation only; never project a child's private result. */
  const cancelledRootView = (
    record: ObservedRootRecord,
    cancellation: ObservedRootCancellationRecord,
    child: JobView
  ): JobView => {
    if (
      cancellation.childId === null ||
      cancellation.childRequestId === null ||
      cancellation.sourceHash === null ||
      child.id !== cancellation.childId ||
      child.requestId !== cancellation.childRequestId ||
      child.sourceHash !== cancellation.sourceHash
    )
      return conflict(
        "Cancelled child identity differs from its durable intent."
      );
    let message: string;
    if (child.state === "succeeded") {
      message =
        "The child has completed. Root cancellation prevents any further child steps; its result is not included.";
    } else if (child.state === "failed" || child.state === "expired") {
      message = `The child is already ${child.state}. Root cancellation prevents any further child steps.`;
    } else if (child.state === "cancelled") {
      message =
        "The child is cancelled. Root cancellation prevents any further child steps.";
    } else if (child.state === "running" || child.state === "sending") {
      message = `The child remains ${child.state}. Root cancellation prevents further child admission but does not stop already-dispatched CAD work.`;
    } else if (child.state === "needs_reconciliation") {
      message =
        "The child outcome needs reconciliation. Root cancellation prevents further child admission; the child was not replayed.";
    } else {
      message = `The child remains ${child.state}. Root cancellation prevents further child admission; this does not claim that the child was cancelled.`;
    }
    return {
      id: child.id,
      requestId: record.requestId,
      state: "cancelled",
      sourceHash: cancellation.sourceHash,
      error: { code: "CANCELLED", message },
    };
  };

  const cancelledRootWithoutChild = (record: ObservedRootRecord): JobView => ({
    id: record.requestId,
    requestId: record.requestId,
    state: "cancelled",
    sourceHash: NO_CHILD_SOURCE_HASH,
    error: {
      code: "CANCELLED",
      message:
        "Root continuation was cancelled before a child was admitted; no CAD work was stopped.",
    },
  });

  const cancellationViewFromBroker = async (
    record: ObservedRootRecord,
    cancellation: ObservedRootCancellationRecord,
    action: "get" | "cancel"
  ): Promise<JobView> => {
    if (cancellation.childRequestId === null)
      return cancelledRootWithoutChild(record);
    options.assertOwner();
    const child =
      action === "cancel"
        ? await options.broker.cancel(
            record.clientId,
            cancellation.childRequestId
          )
        : await options.broker.get(
            record.clientId,
            cancellation.childRequestId
          );
    options.assertOwner();
    return cancelledRootView(record, cancellation, child);
  };

  /** Tombstone the root before best-effort child cancellation; this stops the workflow, not active SDK work. */
  const persistCancellation = async (
    record: ObservedRootRecord,
    child?: JobView
  ): Promise<ObservedRootCancellationRecord> => {
    const cancellation: ObservedRootCancellationRecord = {
      version: 1,
      buildId: options.buildId,
      clientId: record.clientId,
      requestId: record.requestId,
      childId: child?.id ?? null,
      childRequestId: child?.requestId ?? null,
      sourceHash: child?.sourceHash ?? null,
    };
    const key = cadObservedRootCancellationKey(toObservedRoot(record));
    await options.journal.create(
      key,
      JSON.parse(JSON.stringify(cancellation)) as JsonValue
    );
    options.assertOwner();
    const stored = await readCancellation(record);
    if (!stored || !isDeepStrictEqual(stored, cancellation))
      return conflict("Observed root cancellation could not be durably bound.");
    return stored;
  };

  return Object.freeze({
    resolveAdmissionContext: async (input: PrepareRequest) => {
      options.assertOwner();
      const requestId = input.request.requestId;
      const value = await options.journal.read(
        cadObservedAdmissionContextKey(requestId)
      );
      options.assertOwner();
      if (value === undefined) return undefined;
      if (typeof value !== "string")
        return conflict("Observed typing context has an invalid record.");

      let context: Record<string, unknown>;
      try {
        const decoded: unknown = JSON.parse(value);
        if (!isRecord(decoded))
          return conflict("Observed typing context is invalid.");
        context = decoded;
      } catch {
        return conflict("Observed typing context is invalid.");
      }

      const contextKeys = [
        "version",
        "buildId",
        "clientId",
        "rootRequestId",
        "index",
        "requestId",
        "kind",
        "inputHash",
        "sourceHash",
        "contextHash",
        "typeCheckPrelude",
      ];
      if (
        Object.keys(context).length !== contextKeys.length ||
        contextKeys.some((key) => !Object.hasOwn(context, key)) ||
        context["version"] !== 1 ||
        context["buildId"] !== options.buildId ||
        typeof context["clientId"] !== "string" ||
        typeof context["rootRequestId"] !== "string" ||
        typeof context["index"] !== "number" ||
        !Number.isSafeInteger(context["index"]) ||
        context["index"] < 0 ||
        context["requestId"] !== requestId ||
        (context["kind"] !== "observe" && context["kind"] !== "execute") ||
        typeof context["inputHash"] !== "string" ||
        typeof context["sourceHash"] !== "string" ||
        typeof context["contextHash"] !== "string" ||
        typeof context["typeCheckPrelude"] !== "string" ||
        !context["typeCheckPrelude"].trim()
      )
        return conflict("Observed typing context has an invalid binding.");

      const clientId = context["clientId"];
      const rootRequestId = context["rootRequestId"];
      const index = context["index"];
      const typeCheckPrelude = context["typeCheckPrelude"];
      const sourceHash = context["sourceHash"];
      const contextHash = context["contextHash"];
      const inputHash = context["inputHash"];
      const prefix = JSON.stringify([clientId, rootRequestId]);
      if (
        requestId !==
          cadObservedChildRequestId(
            { clientId, requestId: rootRequestId },
            index
          ) ||
        sourceHash !== input.hashes.sourceHash ||
        sourceHash !== hash(input.request.code) ||
        inputHash !== hash(JSON.stringify(input.request)) ||
        contextHash !== hash(typeCheckPrelude)
      )
        return conflict(
          "Observed typing context does not match the child request."
        );

      const rootValue = await options.journal.read(`${prefix}/root`);
      options.assertOwner();
      if (typeof rootValue !== "string")
        return conflict("Observed typing context has no durable root binding.");
      let rootBinding: unknown;
      try {
        rootBinding = JSON.parse(rootValue);
      } catch {
        return conflict("Observed typing context root binding is invalid.");
      }
      if (
        !isRecord(rootBinding) ||
        Object.keys(rootBinding).length !== 4 ||
        rootBinding["clientId"] !== clientId ||
        rootBinding["requestId"] !== rootRequestId ||
        rootBinding["buildId"] !== options.buildId
      )
        return conflict("Observed typing context root identity changed.");
      let rootInput: OperationRequest;
      try {
        rootInput = decodeOperationRequest(rootBinding["input"]);
      } catch {
        return conflict("Observed typing context root input is invalid.");
      }
      if (!isDeepStrictEqual(rootInput.document, input.request.document))
        return conflict("Observed typing context target changed.");

      const intentValue = await options.journal.read(
        `${prefix}/${index}/intent`
      );
      options.assertOwner();
      if (typeof intentValue !== "string")
        return conflict("Observed typing context has no durable child intent.");
      let intent: unknown;
      try {
        intent = JSON.parse(intentValue);
      } catch {
        return conflict("Observed typing context child intent is invalid.");
      }
      if (
        !isDeepStrictEqual(intent, {
          kind: context["kind"],
          request: input.request,
          sourceHash,
          typeCheckPrelude,
        })
      )
        return conflict(
          "Observed typing context differs from its child intent."
        );

      return Object.freeze({
        buildId: options.buildId,
        inputHash,
        sourceHash,
        contextHash,
        typeCheckPrelude,
      });
    },
    submitOperation: async (clientId: string, supplied: OperationRequest) => {
      options.assertOwner();
      const input = decodeOperationRequest(supplied);
      const method = methods.get(input.operation);
      if (!method?.createObservedPlanner)
        return options.fallback(clientId, input);
      const requestId = rootRequestId(clientId, input);
      return withRootLock(clientId, requestId, async () => {
        const record = await bindRoot(clientId, input);
        const cancellation = await readCancellation(record);
        if (cancellation)
          return await cancellationViewFromBroker(record, cancellation, "get");
        return (await advance(record, method)).job;
      });
    },
    get: async (clientId: string, requestId: string): Promise<JobView> => {
      return withRootLock(clientId, requestId, async () => {
        options.assertOwner();
        const record = await readRoot(clientId, requestId);
        if (!record) {
          if (isObservedChildRequestId(requestId))
            return conflict("Raw observed child IDs are not public requests.");
          const job = await options.broker.get(clientId, requestId);
          options.assertOwner();
          return job;
        }
        const cancellation = await readCancellation(record);
        if (cancellation)
          return await cancellationViewFromBroker(record, cancellation, "get");
        return (await advance(record, methodFor(record))).job;
      });
    },
    cancel: async (clientId: string, requestId: string): Promise<JobView> => {
      return withRootLock(clientId, requestId, async () => {
        options.assertOwner();
        const record = await readRoot(clientId, requestId);
        if (!record) {
          if (isObservedChildRequestId(requestId))
            return conflict("Raw observed child IDs are not public requests.");
          const job = await options.broker.cancel(clientId, requestId);
          options.assertOwner();
          return job;
        }
        const cancellation = await readCancellation(record);
        if (cancellation)
          return await cancellationViewFromBroker(
            record,
            cancellation,
            "cancel"
          );
        const current = await resolveObservedCurrentChild(
          options.journal,
          {
            get: async (owner, childId) => {
              options.assertOwner();
              const job = await options.broker.get(owner, childId);
              options.assertOwner();
              return job;
            },
          },
          plannerFor(methodFor(record)),
          toObservedRoot(record)
        );
        options.assertOwner();
        const durable = await persistCancellation(record, current?.job);
        return await cancellationViewFromBroker(record, durable, "cancel");
      });
    },
  });
};
