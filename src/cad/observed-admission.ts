import { isDeepStrictEqual } from "node:util";
import {
  decodeExecuteRequest,
  decodeOperationRequest,
  hostOperationRequestId,
} from "../contracts";
import type { BrokerPort, JobView } from "../contracts";
import { createCadAdmissionContext } from "./admission-context";
import {
  advanceObservedCad,
  type CadObservationJournal,
  type CadObservedPlanner,
} from "./observed-advance";
import type { PreparedCadOperation } from "./types";

const conflict = (): never => {
  throw Object.assign(new Error("Trusted observed CAD child mismatch."), {
    code: "CAD_OBSERVATION_CONFLICT",
  });
};

/** Compose existing durable advance and admission; all planners belong to the host. */
export const createCadObservedAdmission = (options: {
  readonly buildId: string;
  readonly journal: CadObservationJournal;
  readonly contexts: CadObservationJournal;
  readonly broker: Pick<BrokerPort, "submit" | "get">;
  readonly planners: ReadonlyMap<string, CadObservedPlanner>;
  readonly assertOwner: () => void;
}) => {
  const planners = new Map(options.planners);
  const ownedJournal = (
    journal: CadObservationJournal
  ): CadObservationJournal => ({
    read: async (key) => {
      options.assertOwner();
      const value = await journal.read(key);
      options.assertOwner();
      return value;
    },
    create: async (key, value) => {
      options.assertOwner();
      const created = await journal.create(key, value);
      options.assertOwner();
      return created;
    },
  });
  const observations = ownedJournal(options.journal);
  const contexts = ownedJournal(options.contexts);
  return {
    advance: async (clientId: string, supplied: unknown) => {
      options.assertOwner();
      const input = decodeOperationRequest(supplied);
      const planner = planners.get(input.operation);
      if (!planner) throw new TypeError("Unknown observed CAD operation.");
      const children = new Map<
        string,
        Pick<
          PreparedCadOperation,
          "request" | "sourceHash" | "typeCheckPrelude"
        >
      >();
      const checkedId = (id: string) => hostOperationRequestId(clientId, id);
      const logicalJob = (job: JobView, childId: string): JobView => {
        options.assertOwner();
        if (job.requestId !== checkedId(childId)) conflict();
        return { ...job, requestId: childId };
      };
      const broker: Pick<BrokerPort, "submit" | "get"> = {
        submit: async (client, request) => {
          options.assertOwner();
          const prepared = children.get(request.requestId);
          if (
            client !== clientId ||
            !prepared ||
            !isDeepStrictEqual(prepared.request, request)
          )
            return conflict();
          const admission = createCadAdmissionContext({
            buildId: options.buildId,
            journal: contexts,
            broker: options.broker,
            assertOwner: options.assertOwner,
            compile: () => prepared,
          });
          const job = await admission.submit(clientId, {
            ...input,
            requestId: request.requestId,
          });
          return logicalJob(job, request.requestId);
        },
        get: async (client, childId) => {
          options.assertOwner();
          if (client !== clientId || !children.has(childId)) return conflict();
          return logicalJob(
            await options.broker.get(clientId, checkedId(childId)),
            childId
          );
        },
      };
      const result = await advanceObservedCad(
        observations,
        broker,
        {
          currentBuildId: () => planner.currentBuildId(),
          withBuild: (buildId, submit) => planner.withBuild(buildId, submit),
          next: (root, observations) => {
            options.assertOwner();
            const planned = planner.next(root, observations);
            const request = decodeExecuteRequest(planned.prepared.request);
            const prepared = Object.freeze({
              request,
              sourceHash: planned.prepared.sourceHash,
              ...(planned.prepared.typeCheckPrelude === undefined
                ? {}
                : { typeCheckPrelude: planned.prepared.typeCheckPrelude }),
            });
            children.set(request.requestId, prepared);
            return { kind: planned.kind, prepared };
          },
        },
        {
          clientId,
          requestId: input.requestId,
          buildId: options.buildId,
          input,
        }
      );
      // The advance journal uses stable logical child IDs internally. Public
      // results expose the actual broker identity, never a fabricated raw job.
      return result.state === "needs_reconciliation"
        ? { ...result, requestId: checkedId(result.requestId) }
        : {
            ...result,
            job: {
              ...result.job,
              requestId: checkedId(result.job.requestId),
            },
          };
    },
  };
};
