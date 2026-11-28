import { randomUUID } from "node:crypto";
import { postCurl, postHttp, parse } from "../transport";
import type { Server, RequestOptions, Response } from "../transport/contracts";

const protocols = new Set([
  "2024-11-05",
  "2025-03-26",
  "2025-06-18",
  "2025-11-25",
]);
const object = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === "object" && !Array.isArray(value);

export const createNativeMcpClient = (
  options: {
    endpoint: string;
    transport: "node" | "windows-curl";
    authorize(endpoint: string): Readonly<Record<string, string>>;
    assertOwner(): void;
    capture?: ((payload: Record<string, unknown>) => void) | undefined;
  },
  dependencies: { post?: typeof postHttp } = {}
) => {
  const endpoint = new URL(options.endpoint);
  if (
    endpoint.protocol !== "http:" ||
    endpoint.port !== "8765" ||
    !["127.0.0.1", "localhost", "[::1]"].includes(endpoint.hostname) ||
    endpoint.pathname !== "/mcp" ||
    endpoint.search ||
    endpoint.hash ||
    endpoint.username ||
    endpoint.password
  )
    throw new Error(
      "Only the supported loopback Fusion ADDIN endpoint is allowed"
    );
  const post =
    dependencies.post ??
    (options.transport === "windows-curl" ? postCurl : postHttp);

  const send = async (
    payload: Record<string, unknown>,
    timeoutMs: number,
    request: RequestOptions,
    fence?: () => void,
    markSubmitted?: () => void
  ): Promise<Response> => {
    options.assertOwner();
    const server: Server = {
      url: endpoint.href,
      headers: options.authorize(endpoint.href),
      timeoutMs,
      ...(options.transport === "windows-curl"
        ? { curlPath: "/mnt/c/Windows/System32/curl.exe" }
        : {}),
    };
    fence?.();
    options.assertOwner();
    if (payload["method"] === "tools/call") options.capture?.(payload);
    markSubmitted?.();
    return post(server, payload, request);
  };

  const rpc = (response: Response, id: string): Record<string, unknown> => {
    if (response.status !== 200)
      throw new Error("Native MCP response is unavailable");
    const value = parse(response.raw);
    if (
      !object(value) ||
      value["jsonrpc"] !== "2.0" ||
      value["id"] !== id ||
      !Object.hasOwn(value, "result") ||
      Object.hasOwn(value, "error") ||
      !object(value["result"])
    )
      throw new Error("Native MCP response binding is invalid");
    return value["result"];
  };

  return Object.freeze({
    /** Fresh session per request: never silently reinitialize or retry tools/call. */
    execute: async (
      requestId: string,
      code: string,
      timeoutMs: number,
      fence: () => void
    ): Promise<Record<string, unknown>> => {
      let submitted = false;
      try {
        if (!Number.isSafeInteger(timeoutMs) || timeoutMs <= 0)
          throw new Error("Native request requires a positive bounded timeout");
        const deadline = performance.now() + timeoutMs;
        const remaining = () => {
          const budget = Math.floor(deadline - performance.now());
          if (budget <= 0) throw new Error("Native request budget exhausted");
          return budget;
        };
        const initId = randomUUID();
        const initialized = await send(
          {
            jsonrpc: "2.0",
            id: initId,
            method: "initialize",
            params: {
              protocolVersion: "2025-03-26",
              capabilities: {},
              clientInfo: { name: "fusion-swarm-mcp", version: "0.1.0" },
            },
          },
          remaining(),
          {}
        );
        const init = rpc(initialized, initId);
        const protocolVersion = init["protocolVersion"];
        if (
          typeof protocolVersion !== "string" ||
          !protocols.has(protocolVersion)
        )
          throw new Error("Native MCP negotiated an unsupported protocol");
        const headers: RequestOptions = {
          sessionId: initialized.sessionId,
          protocolVersion,
        };
        const notified = await send(
          {
            jsonrpc: "2.0",
            method: "notifications/initialized",
          },
          remaining(),
          headers
        );
        if (![200, 202, 204].includes(notified.status))
          throw new Error("Native MCP initialization was not acknowledged");
        const response = await send(
          {
            jsonrpc: "2.0",
            id: requestId,
            method: "tools/call",
            params: {
              name: "execute_python",
              arguments: { code, persistent: false },
            },
          },
          remaining(),
          headers,
          fence,
          () => {
            submitted = true;
          }
        );
        const result = rpc(response, requestId);
        if (
          !Array.isArray(result["content"]) ||
          result["content"].some(
            (item: unknown) =>
              !object(item) ||
              item["type"] !== "text" ||
              typeof item["text"] !== "string"
          ) ||
          (Object.hasOwn(result, "isError") &&
            typeof result["isError"] !== "boolean")
        )
          throw new Error("Native execute_python returned an invalid result");
        return result;
      } catch (error) {
        throw Object.assign(
          error instanceof Error
            ? error
            : new Error("Native MCP request failed"),
          {
            notStarted: !submitted,
          }
        );
      }
    },
  });
};
