import { randomUUID } from "node:crypto";
import {
  decodeCoordinatorRequest,
  decodeApplicationDocumentsDiscoveryInput,
  decodeCloudFileInspectInput,
  decodeExecuteRequest,
  decodeOperationRequest,
  hostOperationRequestId,
  type BrokerPort,
  type ApplicationDocumentsDiscoveryPort,
  type CloudFileInspectPort,
  type CoordinatorPort,
  type ExecuteRequest,
  type JobView,
  type OperationPort,
  type OperationRequest,
} from "../contracts";
import {
  executeCapabilityProbe,
  type CapabilityProbePortFactory,
} from "../catalog/capability-probe";
import { capabilityInventory } from "../catalog/inventory";
import { errorResponse, isObject, type JsonObject } from "./jsonrpc";
import { MCP_PROTOCOL_VERSIONS } from "./constants";
import type { JsonRpcRequest, JsonRpcResponse, McpDispatcher } from "./types";
import { cadOperationTool, tools } from "./tools";

class RpcFault extends Error {
  constructor(
    readonly code: number,
    message: string
  ) {
    super(message);
  }
}

const invalid = (message: string): never => {
  throw new RpcFault(-32602, message);
};

const exactObject = (
  value: unknown,
  keys: readonly string[],
  label: string
): JsonObject => {
  if (!isObject(value) || Object.keys(value).some((key) => !keys.includes(key)))
    return invalid(
      `${label} must be an object containing only ${keys.join(", ")}`
    );
  return value;
};

const requestId = (value: unknown): string => {
  if (typeof value !== "string" || !value.trim() || value.length > 256)
    return invalid("requestId must contain 1..256 characters");
  return value;
};

const toolResult = (value: object, isError = false) => {
  const text = JSON.stringify(value);
  return {
    content: [{ type: "text", text }],
    structuredContent: value,
    ...(isError ? { isError: true } : {}),
  };
};

const terminalFailure = (job: JobView): boolean =>
  ["failed", "cancelled", "expired"].includes(job.state);

/**
 * Creates a transport-scoped dispatcher. `clientId` is trusted host identity;
 * it is never read from JSON-RPC or tool arguments.
 */
export const createMcpDispatcher = (
  broker: BrokerPort &
    Partial<ApplicationDocumentsDiscoveryPort> &
    Partial<CloudFileInspectPort>,
  clientId: string,
  coordinators: CoordinatorPort,
  operations?: OperationPort,
  options: {
    readonly createCapabilityProbePort?: CapabilityProbePortFactory;
  } = {}
): McpDispatcher => {
  if (!clientId.trim()) throw new TypeError("clientId must be nonempty");

  return async (
    request: JsonRpcRequest
  ): Promise<JsonRpcResponse | undefined> => {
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
            return invalid(
              "initialize requires protocolVersion and capabilities"
            );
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
          throw new RpcFault(
            -32601,
            "Method not found: notifications/initialized"
          );
        case "ping":
          return { jsonrpc: "2.0", id, result: {} };
        case "tools/list":
          return {
            jsonrpc: "2.0",
            id,
            result: {
              tools: operations ? [...tools, cadOperationTool] : tools,
            },
          };
        case "tools/call": {
          const params = exactObject(
            request.params,
            ["name", "arguments", "_meta"],
            "tools/call params"
          );
          if (typeof params["name"] !== "string")
            invalid("Tool name must be a string");
          if (params["_meta"] !== undefined && !isObject(params["_meta"]))
            invalid("_meta must be an object");
          const args = params["arguments"] ?? {};
          let value: object;
          let isError = false;

          switch (params["name"]) {
            case "discover_open_documents": {
              const input = exactObject(
                args,
                ["requestId"],
                "discover_open_documents arguments"
              );
              let discoveryInput;
              try {
                discoveryInput =
                  decodeApplicationDocumentsDiscoveryInput(input);
              } catch (error) {
                return invalid(
                  error instanceof Error
                    ? error.message
                    : "Invalid document discovery request"
                );
              }
              requestIdForFailure = discoveryInput.requestId;
              if (!broker.discoverOpenDocuments)
                throw new Error(
                  "Application document discovery is unavailable"
                );
              value = await broker.discoverOpenDocuments(
                clientId,
                discoveryInput.requestId
              );
              break;
            }
            case "cloud_file_inspect": {
              let inspectInput;
              try {
                inspectInput = decodeCloudFileInspectInput(args);
              } catch (error) {
                return invalid(
                  error instanceof Error
                    ? error.message
                    : "Invalid cloud file inspection request"
                );
              }
              requestIdForFailure = inspectInput.requestId;
              if (!broker.inspectCloudFile)
                throw new Error("Cloud file inspection is unavailable");
              value = await broker.inspectCloudFile(clientId, inspectInput);
              break;
            }
            case "execute_cad": {
              if (!operations) return invalid("Unknown tool: execute_cad");
              let operation: OperationRequest;
              try {
                operation = decodeOperationRequest(args);
              } catch (error) {
                return invalid(
                  error instanceof Error ? error.message : "Invalid operation"
                );
              }
              requestIdForFailure = hostOperationRequestId(
                clientId,
                operation.requestId
              );
              const job = await operations.submitOperation(clientId, operation);
              value = job;
              isError = terminalFailure(job);
              break;
            }
            case "fmcad_cad_capabilities_inspect": {
              try {
                const invocation = decodeCoordinatorRequest({
                  operationId: "capabilities.inspect",
                  input: args,
                });
                const output = await coordinators.execute(invocation);
                if (!isObject(output))
                  return invalid("Coordinator result must be an object");
                value = output;
              } catch (error) {
                const message =
                  error instanceof Error
                    ? error.message
                    : "Invalid capability invocation";
                if (error instanceof TypeError) return invalid(message);
                throw error;
              }
              break;
            }
            case "run_coordinator": {
              let invocation;
              try {
                invocation = decodeCoordinatorRequest(
                  exactObject(
                    args,
                    ["operationId", "input"],
                    "run_coordinator arguments"
                  )
                );
              } catch (error) {
                return invalid(
                  error instanceof Error
                    ? error.message
                    : "Invalid coordinator invocation"
                );
              }
              try {
                const output = await coordinators.execute(invocation);
                if (!isObject(output))
                  return invalid("Coordinator result must be an object");
                value = output;
              } catch (error) {
                const message =
                  error instanceof Error
                    ? error.message
                    : "Coordinator invocation failed";
                if (error instanceof TypeError) return invalid(message);
                throw error;
              }
              break;
            }
            case "fmcad_cad_capabilities_probe": {
              try {
                value = await executeCapabilityProbe(
                  capabilityInventory,
                  args,
                  options.createCapabilityProbePort
                );
              } catch (error) {
                return invalid(
                  error instanceof Error
                    ? error.message
                    : "Invalid capability probe invocation"
                );
              }
              isError = true;
              if (
                isObject(value) &&
                isObject(value["result"]) &&
                typeof value["result"]["requestId"] === "string"
              )
                requestIdForFailure = value["result"]["requestId"];
              break;
            }
            case "execute_python": {
              const input = exactObject(
                args,
                [
                  "requestId",
                  "code",
                  "document",
                  "timeoutMs",
                  "resultMode",
                  "activateDocument",
                  "documentBinding",
                ],
                "execute_python arguments"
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
                return invalid(
                  error instanceof Error ? error.message : "Invalid request"
                );
              }
              requestIdForFailure = execution.requestId;
              const job = await broker.submit(clientId, execution);
              value = job;
              isError = terminalFailure(job);
              break;
            }
            case "get_request": {
              const input = exactObject(
                args,
                ["requestId"],
                "get_request arguments"
              );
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
                "cancel_request arguments"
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
                `${params["name"]} arguments`
              );
              requestIdForFailure = Object.hasOwn(input, "requestId")
                ? requestId(input["requestId"])
                : randomUUID();
              const snapshot = await broker.control(
                params["name"] === "pause_queue" ? "pause" : "resume",
                requestIdForFailure
              );
              value = { requestId: requestIdForFailure, ...snapshot };
              break;
            }
            default:
              return invalid(`Unknown tool: ${params["name"]}`);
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
        }
      );
    }
  };
};
