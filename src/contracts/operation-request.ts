import { decodeDocumentPin } from "./execute-request";
import { createHash } from "node:crypto";
import type { DocumentPin, JobView, JsonValue } from "./types";

const hostPrefix = "cad-checked:";
export const hostOperationRequestId = (
  clientId: string,
  requestId: string
): string =>
  hostPrefix +
  createHash("sha256")
    .update(JSON.stringify([clientId, requestId]))
    .digest("hex");
export const isHostOperationRequestId = (requestId: string): boolean =>
  requestId.startsWith(hostPrefix);

/** Public source-free input. The host chooses implementation and typing context. */
export interface OperationRequest {
  readonly requestId: string;
  readonly operation: string;
  readonly data: JsonValue;
  readonly document: DocumentPin;
  readonly timeoutMs?: number;
}

export interface OperationPort {
  submitOperation(
    clientId: string,
    request: OperationRequest
  ): Promise<JobView>;
}

export type ObservedOperationView =
  | {
      readonly state: "pending" | "observed" | "finished";
      readonly job: JobView;
    }
  | {
      readonly state: "needs_reconciliation";
      readonly requestId: string;
    };

/** One call advances a host-owned plan by at most one newly submitted child. */
export interface ObservedOperationPort {
  advanceOperation(
    clientId: string,
    request: OperationRequest
  ): Promise<ObservedOperationView>;
}

const fail = (): never => {
  throw new TypeError("Invalid source-free operation request");
};
const json = (value: unknown): JsonValue => {
  if (value === null || typeof value === "string" || typeof value === "boolean")
    return value;
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (Array.isArray(value)) return Object.freeze(value.map(json));
  if (
    typeof value === "object" &&
    value !== null &&
    (Object.getPrototypeOf(value) === Object.prototype ||
      Object.getPrototypeOf(value) === null)
  )
    return Object.freeze(
      Object.fromEntries(
        Object.entries(value).map(([key, item]) => [key, json(item)])
      )
    );
  return fail();
};

export const decodeOperationRequest = (input: unknown): OperationRequest => {
  if (input === null || typeof input !== "object" || Array.isArray(input))
    return fail();
  const value = input as Record<string, unknown>;
  const keys = ["requestId", "operation", "data", "document", "timeoutMs"];
  if (Object.keys(value).some((key) => !keys.includes(key))) return fail();
  const requestId = value["requestId"];
  const operation = value["operation"];
  const timeoutMs = value["timeoutMs"];
  if (
    typeof requestId !== "string" ||
    !requestId.trim() ||
    requestId.length > 256 ||
    typeof operation !== "string" ||
    !operation.trim() ||
    operation.length > 256 ||
    !Object.hasOwn(value, "data") ||
    (timeoutMs !== undefined &&
      (typeof timeoutMs !== "number" ||
        !Number.isSafeInteger(timeoutMs) ||
        timeoutMs < 1 ||
        timeoutMs > 2_147_483_647))
  )
    return fail();
  return Object.freeze({
    requestId,
    operation,
    data: json(value["data"]),
    document: decodeDocumentPin(value["document"]),
    ...(typeof timeoutMs === "number" ? { timeoutMs } : {}),
  });
};
