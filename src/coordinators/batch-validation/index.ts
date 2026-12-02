import { decodeCoordinatorJsonValue } from "../../contracts";
import type { JsonValue } from "../../contracts";
import { batchCatalog, localBatchOperations } from "./catalog";
import { record } from "./json";
import { validateBatchData } from "./plan";

/** One local public method; validation never executes its estimated CAD plan. */
export const executeBatchValidation = (input: unknown): JsonValue => {
  if (!record(input)) throw new Error("CAD data must be an object");
  const specification = batchCatalog["batch.validate"]!;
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

  // The historical dispatcher fixes this operation's mode before validation.
  const validation = validateBatchData(
    { ...input, mode: "validate" },
    batchCatalog,
    (operation) => localBatchOperations.has(operation)
  );
  const result = {
    ...validation,
    operation: "batch.validate",
    mode: "validate",
    mutated: false,
    atomicCapability: { addin: true, mcp: false },
  };
  // Preserve the public JSON boundary's omission of undefined atomic.requested.
  return decodeCoordinatorJsonValue(
    JSON.parse(JSON.stringify(result)) as unknown
  );
};
