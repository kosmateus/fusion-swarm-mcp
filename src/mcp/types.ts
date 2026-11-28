export type JsonRpcId = string | number | null;

export interface JsonRpcRequest {
  jsonrpc: "2.0";
  id?: JsonRpcId;
  method: string;
  params?: Record<string, unknown>;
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
