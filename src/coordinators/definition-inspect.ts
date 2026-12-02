import { createHash } from "node:crypto";
import type { JsonValue } from "../contracts";
import { batchCatalog, localBatchOperations } from "./batch-validation/catalog";
import { canonical, record } from "./batch-validation/json";
import { validateBatchData } from "./batch-validation/plan";

const operation = "definition.inspect";
const specification = batchCatalog[operation]!;

const inputHash = (data: unknown): string =>
  createHash("sha256").update(canonical(data), "utf8").digest("hex");

/** Validates and inspects a definition invocation locally; it never runs the plan. */
export const executeDefinitionInspection = (input: unknown): JsonValue => {
  if (!record(input)) throw new Error("CAD data must be an object");
  const missing = (specification.required ?? []).filter(
    (key) => !Object.hasOwn(input, key)
  );
  if (missing.length)
    throw new Error("Missing CAD inputs: " + missing.join(", "));
  const unknown = Object.keys(input).filter(
    (key) => !specification.inputKeys?.includes(key)
  );
  if (unknown.length)
    throw new Error("Unknown CAD inputs: " + unknown.join(", "));

  const data = input as Record<string, unknown>;
  const mode = data["mode"];
  const invalidMode =
    Object.hasOwn(data, "mode") &&
    mode !== "validate" &&
    mode !== "preview" &&
    mode !== "run";
  const validation = validateBatchData(
    invalidMode ? { runId: "inspection" } : { runId: "inspection", ...data },
    batchCatalog,
    (leafOperation) => localBatchOperations.has(leafOperation)
  );
  const result = invalidMode
    ? {
        success: false,
        errors: ["mode must be validate, preview, or run"],
        limitations: validation.limitations,
        atomic: validation.atomic,
      }
    : validation;

  return JSON.parse(
    JSON.stringify({
      ...result,
      operation,
      status: result.success ? "pass" : "fail",
      mutated: false,
      documentIdentity: null,
      associativity: data["recipe"] ? "recipeRegeneration" : "snapshot",
      units: "inherited from leaf operations",
      frame: "per-step component/sketch",
      provenance: {
        sourceHash: inputHash(data),
        formatVersion: data["formatVersion"] ?? "legacy",
      },
      definitions: Object.keys((data["definitions"] ?? {}) as object),
      warnings: ["Offline expansion is not native model acceptance."],
    })
  ) as JsonValue;
};
