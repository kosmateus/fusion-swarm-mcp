import { createHash } from "node:crypto";
import { decodeCoordinatorJsonValue } from "../contracts";
import type { JsonValue } from "../contracts";
import {
  atomicInfo,
  errorMessage,
  limitations,
  validateBatchData,
  validateBatchMode,
} from "./batch-validation/plan";
import { batchCatalog, localBatchOperations } from "./batch-validation/catalog";
import { canonical, record } from "./batch-validation/json";

const sourceHash = (value: unknown): string =>
  createHash("sha256").update(canonical(value), "utf8").digest("hex");

/** Compiles definitions offline through the existing batch validator. */
export const executeDefinitionExpand = (input: unknown): JsonValue => {
  if (!record(input)) throw new Error("CAD data must be an object");
  const specification = batchCatalog["definition.expand"]!;
  const missing = specification.required!.filter(
    (key) => !Object.hasOwn(input, key)
  );
  if (missing.length)
    throw new Error("Missing CAD inputs: " + missing.join(", "));
  const unknown = Object.keys(input).filter(
    (key) => !specification.inputKeys!.includes(key)
  );
  if (unknown.length)
    throw new Error("Unknown CAD inputs: " + unknown.join(", "));

  let validation;
  try {
    validateBatchMode(input);
    validation = validateBatchData(
      { runId: "inspection", ...input },
      batchCatalog,
      (operation) => localBatchOperations.has(operation)
    );
  } catch (error) {
    validation = {
      success: false,
      errors: [errorMessage(error)],
      limitations: [...limitations],
      atomic: atomicInfo(input),
    };
  }
  const result = {
    ...validation,
    operation: "definition.expand",
    status: validation.success ? "pass" : "fail",
    mutated: false,
    documentIdentity: null,
    associativity: input["recipe"] ? "recipeRegeneration" : "snapshot",
    units: "inherited from leaf operations",
    frame: "per-step component/sketch",
    provenance: {
      sourceHash: sourceHash(input),
      formatVersion: input["formatVersion"] ?? "legacy",
    },
    definitions: Object.keys(input["definitions"] ?? {}),
    warnings: ["Offline expansion is not native model acceptance."],
  };
  // Match the shared JSON boundary's omission of undefined atomic.requested.
  return decodeCoordinatorJsonValue(
    JSON.parse(JSON.stringify(result)) as unknown
  );
};
