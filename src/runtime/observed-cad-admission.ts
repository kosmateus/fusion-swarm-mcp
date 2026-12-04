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

const toObservedRoot = (record: ObservedRootRecord): CadObservedRoot => ({
  clientId: record.clientId,
  requestId: record.requestId,
  buildId: record.buildId,
  input: record.input,
});

const publicJob = (job: JobView, requestId: string): JobView => ({
  ...job,
  requestId,
});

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
      const record = await bindRoot(clientId, input);
      return (await advance(record, method)).job;
    },
    get: async (clientId: string, requestId: string): Promise<JobView> => {
      options.assertOwner();
      const record = await readRoot(clientId, requestId);
      if (!record) {
        if (isObservedChildRequestId(requestId))
          return conflict("Raw observed child IDs are not public requests.");
        const job = await options.broker.get(clientId, requestId);
        options.assertOwner();
        return job;
      }
      return (await advance(record, methodFor(record))).job;
    },
    cancel: async (clientId: string, requestId: string): Promise<JobView> => {
      options.assertOwner();
      const record = await readRoot(clientId, requestId);
      if (!record) {
        if (isObservedChildRequestId(requestId))
          return conflict("Raw observed child IDs are not public requests.");
        const job = await options.broker.cancel(clientId, requestId);
        options.assertOwner();
        return job;
      }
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
      if (!current)
        return conflict("Observed root has no admitted child to cancel.");
      const job = await options.broker.cancel(clientId, current.requestId);
      options.assertOwner();
      if (job.requestId !== current.requestId)
        return conflict(
          "Cancelled child identity differs from the public root."
        );
      if (job.sourceHash !== current.job.sourceHash)
        return conflict("Cancelled child source differs from the public root.");
      return publicJob(job, record.requestId);
    },
  });
};
