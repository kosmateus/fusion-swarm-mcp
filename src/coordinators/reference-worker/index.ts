import type { LocalWorkerPlan, LocalWorkerPort } from "./contracts";
export type {
  LocalWorkerPlan,
  LocalWorkerPort,
  LocalWorkerResult,
} from "./contracts";

// Selected unchanged reference behavior from fmcad d4d5b6d local-pipeline.
const operations = [
  "reference.layout",
  "reference.calibrate",
  "reference.compare",
];

export const planReference = (
  operation: string,
  data: unknown
): LocalWorkerPlan => {
  if (!operations.includes(operation))
    throw new Error(`Unknown local reference operation: ${operation}`);
  if (!data || typeof data !== "object" || Array.isArray(data))
    throw new Error("Reference request must be a JSON object");
  const { python, ...request } = data as Record<string, unknown>;
  if (python !== undefined && (typeof python !== "string" || !python.trim()))
    throw new Error("python must be a local executable");
  return { worker: "reference", python, args: [operation], request };
};

export const runReferencePipeline = (
  operation: string,
  data: unknown,
  worker: LocalWorkerPort
): Promise<unknown> => {
  // Interpreter and request preflight must remain synchronous.
  return worker.run(planReference(operation, data)).then((result) => {
    if (result.code !== 0)
      throw new Error(
        `Local reference worker failed: ${result.stderr.trim()}. Requires Pillow, NumPy and SciPy in --python environment.`
      );
    try {
      return JSON.parse(result.stdout) as unknown;
    } catch (error) {
      throw new Error(
        `Invalid reference worker output: ${error instanceof Error ? error.message : String(error)}`,
        { cause: error }
      );
    }
  });
};

/** Successful local computation does not establish confidence or CAD acceptance. */
export const successfulReferenceComputation = (
  operation: string | undefined,
  result: unknown
): boolean => {
  if (
    !operation ||
    !operations.includes(operation) ||
    result === null ||
    typeof result !== "object" ||
    Array.isArray(result)
  )
    return false;
  const value = result as Record<string, unknown>;
  return (
    value["schemaVersion"] === 1 &&
    value["operation"] === operation &&
    value["success"] === true &&
    value["documentIdentity"] === null &&
    value["nativeAcceptance"] === "notEvaluated" &&
    ["pass", "unknown", "notEvaluated"].includes(String(value["status"])) &&
    value["outcome"] !== "unknown" &&
    value["executionOutcome"] !== "unknown"
  );
};
