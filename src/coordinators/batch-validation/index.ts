import { decodeCoordinatorJsonValue } from "../../contracts";
import type { JsonValue } from "../../contracts";
import { batchCatalog, localBatchOperations } from "./catalog";
import { record } from "./json";
import { validateBatchData } from "./plan";

const executeBatchMode = (
  input: unknown,
  operation: "batch.validate" | "batch.preview",
  mode: "validate" | "preview"
): JsonValue => {
  if (!record(input)) throw new Error("CAD data must be an object");
  const specification = batchCatalog[operation]!;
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

  // The historical dispatcher fixes local operation modes before validation.
  const validation = validateBatchData(
    { ...input, mode },
    batchCatalog,
    (operation) => localBatchOperations.has(operation)
  );
  const result = {
    ...validation,
    operation,
    mode,
    mutated: false,
    atomicCapability: { addin: true, mcp: false },
  };
  // Preserve the public JSON boundary's omission of undefined atomic.requested.
  return decodeCoordinatorJsonValue(
    JSON.parse(JSON.stringify(result)) as unknown
  );
};

/** Validate an ordered CAD batch locally without executing its estimated plan. */
export const executeBatchValidation = (input: unknown): JsonValue =>
  executeBatchMode(input, "batch.validate", "validate");

/** Return the validated, expanded batch locally without executing or writing. */
export const executeBatchPreview = (input: unknown): JsonValue =>
  executeBatchMode(input, "batch.preview", "preview");
