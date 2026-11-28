import type {
  JsonRpcId,
  JsonRpcRequest,
  JsonRpcResponse,
  ParsedJsonRpcRequest,
} from "./types";

export type JsonObject = Record<string, unknown>;

export const isObject = (value: unknown): value is JsonObject =>
  value !== null && typeof value === "object" && !Array.isArray(value);

export const validJsonRpcId = (value: unknown): value is JsonRpcId =>
  value === null ||
  typeof value === "string" ||
  (typeof value === "number" && Number.isFinite(value));

export const errorResponse = (
  id: JsonRpcId,
  code: number,
  message: string,
  data?: unknown,
): JsonRpcResponse => ({
  jsonrpc: "2.0",
  id,
  error: { code, message, ...(data === undefined ? {} : { data }) },
});

/** Parses one JSON-RPC request line using the broker's existing MCP contract. */
export const parseJsonRpcRequest = (line: string): ParsedJsonRpcRequest => {
  let value: unknown;
  try {
    value = JSON.parse(line) as unknown;
  } catch {
    return {
      error: errorResponse(null, -32700, "Invalid JSON"),
    };
  }
  if (
    !isObject(value) ||
    value["jsonrpc"] !== "2.0" ||
    typeof value["method"] !== "string" ||
    (Object.hasOwn(value, "id") && !validJsonRpcId(value["id"])) ||
    (Object.hasOwn(value, "params") && !isObject(value["params"]))
  ) {
    return {
      error: errorResponse(
        null,
        -32600,
        "Expected a JSON-RPC request or notification",
      ),
    };
  }
  return { request: value as JsonRpcRequest };
};
