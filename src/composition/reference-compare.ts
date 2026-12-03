import type { JsonValue } from "../contracts";
import { runReferencePipeline } from "../coordinators/reference-worker";
import type { LocalWorkerPort } from "../coordinators/reference-worker";

/** Binds the public compare method to the canonical local reference worker. */
export const createReferenceCompareHandler =
  (worker: LocalWorkerPort) =>
  (input: JsonValue): Promise<unknown> => {
    if (input !== null && typeof input === "object" && !Array.isArray(input)) {
      const request = input as { readonly [key: string]: JsonValue };
      if (request["schemaVersion"] !== 1)
        throw new Error("reference schemaVersion must be 1");
    }
    return runReferencePipeline("reference.compare", input, worker);
  };
