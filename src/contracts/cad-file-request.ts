import { decodeDocumentPin } from "./execute-request";
import type { CadFileSubmission } from "./types";

const record = (input: unknown): Record<string, unknown> => {
  if (
    input === null ||
    typeof input !== "object" ||
    Array.isArray(input) ||
    Object.keys(input).some(
      (key) =>
        !["requestId", "source", "filename", "document", "timeoutMs"].includes(
          key
        )
    )
  )
    throw new TypeError("Invalid CAD file submission");
  return input as Record<string, unknown>;
};

const text = (value: unknown, name: string, maximum: number): string => {
  if (typeof value !== "string" || !value.trim() || value.length > maximum)
    throw new TypeError(
      `${name} must be a nonempty string of at most ${maximum} characters`
    );
  return value;
};

export const decodeCadFileSubmission = (input: unknown): CadFileSubmission => {
  const value = record(input);
  const requestId = text(value["requestId"], "requestId", 256);
  const source = text(value["source"], "source", 1_048_576);
  const filename = text(value["filename"], "filename", 4096);
  const timeoutMs = value["timeoutMs"];
  if (
    timeoutMs !== undefined &&
    (typeof timeoutMs !== "number" ||
      !Number.isSafeInteger(timeoutMs) ||
      timeoutMs < 1 ||
      timeoutMs > 2_147_483_647)
  )
    throw new TypeError("timeoutMs must be a bounded positive integer");
  return Object.freeze({
    requestId,
    source,
    filename,
    document: decodeDocumentPin(value["document"]),
    ...(typeof timeoutMs === "number" ? { timeoutMs } : {}),
  });
};
