import type { LocalWorkerPort } from "./reference-worker";
import { runReferencePipeline } from "./reference-worker";

const keys = [
  "schemaVersion",
  "original",
  "frame",
  "views",
  "conflicts",
  "out",
  "python",
];
const required = ["schemaVersion", "original", "frame", "views", "out"];

/** Canonical public outer validation; image/schema validation belongs to the worker. */
export const executeReferenceLayout = (
  input: unknown,
  worker: LocalWorkerPort
): Promise<unknown> => {
  if (!input || typeof input !== "object" || Array.isArray(input))
    throw new TypeError("CAD data must be an object");
  const data = input as Record<string, unknown>;
  const missing = required.filter((key) => !Object.hasOwn(data, key));
  if (missing.length)
    throw new TypeError("Missing CAD inputs: " + missing.join(", "));
  const unknown = Object.keys(data).filter((key) => !keys.includes(key));
  if (unknown.length)
    throw new TypeError("Unknown CAD inputs: " + unknown.join(", "));
  if (data["schemaVersion"] !== 1)
    throw new TypeError("reference schemaVersion must be 1");
  return runReferencePipeline("reference.layout", data, worker);
};
