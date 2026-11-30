import type { CoordinatorRequest, JsonValue } from "./types";

const record = (
  value: unknown,
  keys: readonly string[]
): Record<string, unknown> => {
  if (
    value === null ||
    typeof value !== "object" ||
    Array.isArray(value) ||
    Object.getPrototypeOf(value) !== Object.prototype ||
    Object.keys(value).some((key) => !keys.includes(key))
  )
    throw new TypeError("Coordinator request contains an invalid object");
  return value as Record<string, unknown>;
};

const copyJsonValue = (
  value: unknown,
  stack = new Set<object>()
): JsonValue => {
  if (value === null || typeof value === "string" || typeof value === "boolean")
    return value;
  if (typeof value === "number") {
    if (!Number.isFinite(value)) throw new TypeError("Value is not JSON");
    return value;
  }
  if (typeof value !== "object" || stack.has(value))
    throw new TypeError("Value is not JSON");
  if (
    !Array.isArray(value) &&
    Object.getPrototypeOf(value) !== Object.prototype
  )
    throw new TypeError("Value is not a plain JSON object");
  stack.add(value);
  const copied = Array.isArray(value)
    ? Object.freeze(Array.from(value, (item) => copyJsonValue(item, stack)))
    : Object.freeze(
        Object.fromEntries(
          Object.entries(value).map(([key, item]) => [
            key,
            copyJsonValue(item, stack),
          ])
        )
      );
  stack.delete(value);
  return copied;
};

export const decodeCoordinatorJsonValue = (value: unknown): JsonValue =>
  copyJsonValue(value);

/** Validates the same immutable coordinator envelope at MCP and CLI boundaries. */
export const decodeCoordinatorRequest = (
  input: unknown
): CoordinatorRequest => {
  const value = record(input, ["operationId", "input"]);
  const operationId = value["operationId"];
  const requestInput = decodeCoordinatorJsonValue(value["input"]);
  if (
    typeof operationId !== "string" ||
    !/^[a-z][a-z0-9-]*(?:\.[a-z][a-z0-9-]*)*$/.test(operationId) ||
    operationId.length > 128
  )
    throw new TypeError(
      "operationId must be a bounded lowercase dotted identifier"
    );
  if (
    requestInput === null ||
    typeof requestInput !== "object" ||
    Array.isArray(requestInput)
  )
    throw new TypeError("Coordinator input must be a JSON object");
  return Object.freeze({
    operationId,
    input: requestInput,
  });
};
