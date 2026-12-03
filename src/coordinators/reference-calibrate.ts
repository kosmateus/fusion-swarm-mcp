import { decodeCoordinatorJsonValue } from "../contracts";
import type { JsonValue } from "../contracts";

type ReferenceCalibrationPort = (input: unknown) => Promise<unknown>;

/** Runs canonical local calibration; it never compiles or submits CAD code. */
export const executeReferenceCalibration = (
  input: unknown,
  runPipeline: ReferenceCalibrationPort
): Promise<JsonValue> => {
  if (input === null || typeof input !== "object" || Array.isArray(input))
    throw new TypeError("Reference request must be a JSON object");
  if ((input as Record<string, unknown>)["schemaVersion"] !== 1)
    throw new TypeError("reference schemaVersion must be 1");

  return runPipeline(input).then(decodeCoordinatorJsonValue);
};
