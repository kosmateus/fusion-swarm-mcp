import { randomUUID } from "node:crypto";
import {
  decodeExecuteRequest,
  type BrokerPort,
  type ExecuteRequest,
  type JobView,
} from "../contracts";

export const MCP_PROTOCOL_VERSIONS = [
  "2024-11-05",
  "2025-03-26",
  "2025-06-18",
  "2025-11-25",
] as const;

export const MCP_MAX_INPUT_FRAME_BYTES = 10 * 1024 * 1024;
export const MCP_MAX_STDOUT_FRAME_BYTES = 8 * 1024 * 1024;
export const MCP_MAX_PENDING_REQUESTS = 4;

export type JsonRpcId = string | number | null;
type JsonObject = Record<string, unknown>;

export interface JsonRpcRequest {
  jsonrpc: "2.0";
  id?: JsonRpcId;
  method: string;
  params?: JsonObject;
  [key: string]: unknown;
}

export type JsonRpcResponse =
  | { jsonrpc: "2.0"; id: JsonRpcId; result: unknown }
  | {
      jsonrpc: "2.0";
      id: JsonRpcId;
      error: { code: number; message: string; data?: unknown };
    };

export type ParsedJsonRpcRequest =
  | { request: JsonRpcRequest }
  | { error: JsonRpcResponse };

export type McpDispatcher = (
  request: JsonRpcRequest,
) => Promise<JsonRpcResponse | undefined>;

const tools = [
  {
    name: "execute_python",
    description:
      "Submit Python code for an exact Fusion document through the shared broker.",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      required: ["code", "document"],
      properties: {
        requestId: { type: "string", minLength: 1, maxLength: 256 },
        code: { type: "string", minLength: 1, maxLength: 1_048_576 },
        document: {
          type: "object",
          additionalProperties: false,
          required: ["name", "creationId"],
          properties: {
            name: { type: "string", minLength: 1, maxLength: 1024 },
            creationId: { type: "string", minLength: 1, maxLength: 256 },
            fileId: { type: "string", minLength: 1, maxLength: 1024 },
            version: { type: "integer", minimum: 1 },
          },
        },
        timeoutMs: {
          type: "integer",
          minimum: 1,
          maximum: 2_147_483_647,
        },
      },
    },
  },
  {
    name: "get_request",
    description: "Read a request owned by this MCP transport session.",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      required: ["requestId"],
      properties: {
        requestId: { type: "string", minLength: 1, maxLength: 256 },
      },
    },
  },
  {
    name: "cancel_request",
    description: "Ask the broker to cancel a request; this does not abort its transport.",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      required: ["requestId"],
      properties: {
        requestId: { type: "string", minLength: 1, maxLength: 256 },
      },
    },
  },
  {
    name: "queue_status",
    description: "Read the shared broker queue status.",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      properties: {},
    },
  },
  {
    name: "pause_queue",
    description: "Pause broker admission.",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      properties: {
        requestId: { type: "string", minLength: 1, maxLength: 256 },
      },
    },
  },
  {
    name: "resume_queue",
    description: "Resume broker admission.",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      properties: {
        requestId: { type: "string", minLength: 1, maxLength: 256 },
      },
    },
  },
] as const;

const isObject = (value: unknown): value is JsonObject =>
  value !== null && typeof value === "object" && !Array.isArray(value);

export function validJsonRpcId(value: unknown): value is JsonRpcId {
  return (
    value === null ||
    typeof value === "string" ||
    (typeof value === "number" && Number.isFinite(value))
  );
}

function errorResponse(
  id: JsonRpcId,
  code: number,
  message: string,
  data?: unknown,
): JsonRpcResponse {
  return {
    jsonrpc: "2.0",
    id,
    error: { code, message, ...(data === undefined ? {} : { data }) },
  };
}

/** Parses one JSON-RPC request line using the broker's existing MCP contract. */
export function parseJsonRpcRequest(line: string): ParsedJsonRpcRequest {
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
}

class RpcFault extends Error {
  constructor(
    readonly code: number,
    message: string,
  ) {
    super(message);
  }
}

function invalid(message: string): never {
  throw new RpcFault(-32602, message);
}

function exactObject(
  value: unknown,
  keys: readonly string[],
  label: string,
): JsonObject {
  if (
    !isObject(value) ||
    Object.keys(value).some((key) => !keys.includes(key))
  )
    invalid(`${label} must be an object containing only ${keys.join(", ")}`);
  return value;
}

function requestId(value: unknown): string {
  if (
    typeof value !== "string" ||
    !value.trim() ||
    value.length > 256
  )
    invalid("requestId must contain 1..256 characters");
  return value;
}

function toolResult(value: object, isError = false) {
  const text = JSON.stringify(value);
  return {
    content: [{ type: "text", text }],
    structuredContent: value,
    ...(isError ? { isError: true } : {}),
  };
}

function terminalFailure(job: JobView): boolean {
  return ["failed", "cancelled", "expired"].includes(job.state);
}

/**
 * Creates a transport-scoped dispatcher. `clientId` is trusted host identity;
 * it is never read from JSON-RPC or tool arguments.
 */
export function createMcpDispatcher(
  broker: BrokerPort,
  clientId: string,
): McpDispatcher {
  if (!clientId.trim()) throw new TypeError("clientId must be nonempty");

  return async (request) => {
    if (!Object.hasOwn(request, "id")) return undefined;
    const id = request.id ?? null;
    let requestIdForFailure: string | undefined;
    try {
      if (request.params !== undefined && !isObject(request.params))
        invalid("MCP method params must be an object");

      switch (request.method) {
        case "initialize": {
          const params = request.params;
          if (
            !params ||
            typeof params["protocolVersion"] !== "string" ||
            !isObject(params["capabilities"])
          )
            invalid("initialize requires protocolVersion and capabilities");
          const requested = params["protocolVersion"];
          const protocolVersion = (
            MCP_PROTOCOL_VERSIONS as readonly string[]
          ).includes(requested)
            ? requested
            : "2025-06-18";
          return {
            jsonrpc: "2.0",
            id,
            result: {
              protocolVersion,
              capabilities: { tools: {} },
              serverInfo: { name: "fusion-swarm-mcp", version: "0.1.0" },
            },
          };
        }
        case "notifications/initialized":
          throw new RpcFault(-32601, "Method not found: notifications/initialized");
        case "ping":
          return { jsonrpc: "2.0", id, result: {} };
        case "tools/list":
          return { jsonrpc: "2.0", id, result: { tools } };
        case "tools/call": {
          const params = exactObject(
            request.params,
            ["name", "arguments", "_meta"],
            "tools/call params",
          );
          if (typeof params["name"] !== "string")
            invalid("Tool name must be a string");
          if (
            params["_meta"] !== undefined &&
            !isObject(params["_meta"])
          )
            invalid("_meta must be an object");
          const args = params["arguments"] ?? {};
          let value: object;
          let isError = false;

          switch (params["name"]) {
            case "execute_python": {
              const input = exactObject(
                args,
                ["requestId", "code", "document", "timeoutMs"],
                "execute_python arguments",
              );
              const candidate = {
                ...input,
                requestId: Object.hasOwn(input, "requestId")
                  ? input["requestId"]
                  : randomUUID(),
              };
              let execution: ExecuteRequest;
              try {
                execution = decodeExecuteRequest(candidate);
              } catch (error) {
                invalid(error instanceof Error ? error.message : "Invalid request");
              }
              requestIdForFailure = execution.requestId;
              const job = await broker.submit(clientId, execution);
              value = job;
              isError = terminalFailure(job);
              break;
            }
            case "get_request": {
              const input = exactObject(args, ["requestId"], "get_request arguments");
              requestIdForFailure = requestId(input["requestId"]);
              const job = await broker.get(clientId, requestIdForFailure);
              value = job;
              isError = terminalFailure(job);
              break;
            }
            case "cancel_request": {
              const input = exactObject(
                args,
                ["requestId"],
                "cancel_request arguments",
              );
              requestIdForFailure = requestId(input["requestId"]);
              const job = await broker.cancel(clientId, requestIdForFailure);
              value = job;
              isError = terminalFailure(job);
              break;
            }
            case "queue_status": {
              exactObject(args, [], "queue_status arguments");
              value = await broker.status();
              break;
            }
            case "pause_queue":
            case "resume_queue": {
              const input = exactObject(
                args,
                ["requestId"],
                `${params["name"]} arguments`,
              );
              requestIdForFailure = Object.hasOwn(input, "requestId")
                ? requestId(input["requestId"])
                : randomUUID();
              const snapshot = await broker.control(
                params["name"] === "pause_queue" ? "pause" : "resume",
                requestIdForFailure,
              );
              value = { requestId: requestIdForFailure, ...snapshot };
              break;
            }
            default:
              invalid(`Unknown tool: ${params["name"]}`);
          }

          return {
            jsonrpc: "2.0",
            id,
            result: toolResult(value, isError),
          };
        }
        default:
          throw new RpcFault(-32601, `Method not found: ${request.method}`);
      }
    } catch (error) {
      if (error instanceof RpcFault)
        return errorResponse(id, error.code, error.message);
      return errorResponse(
        id,
        -32000,
        "Broker request failed; do not resubmit it. Inspect the existing request.",
        {
          retry: false,
          ...(requestIdForFailure ? { requestId: requestIdForFailure } : {}),
        },
      );
    }
  };
}
