import type { RequestOptions, Server } from "./contracts.js";

const DEFAULT_LIMIT = 32 * 1024 * 1024;

export const hasHttpControlCharacters = (value: string): boolean => {
  for (let index = 0; index < value.length; index++) {
    const code = value.charCodeAt(index);
    if (code <= 0x1f || code === 0x7f) return true;
  }
  return false;
};

export const requestSettings = (
  server: Server,
  options: RequestOptions,
  body: Buffer
) => {
  const timeoutMs = server.timeoutMs ?? 180000;
  const maxBuffer = server.maxBuffer ?? DEFAULT_LIMIT;
  if (
    !Number.isFinite(timeoutMs) ||
    timeoutMs <= 0 ||
    timeoutMs > 2147483647 ||
    !Number.isSafeInteger(maxBuffer) ||
    maxBuffer <= 0 ||
    maxBuffer > DEFAULT_LIMIT
  ) {
    throw new Error(
      "Transport requires bounded positive timeoutMs and maxBuffer <= 32 MiB"
    );
  }
  const headers: Record<string, string> = {};
  for (const [name, value] of Object.entries(server.headers ?? {})) {
    if (
      !/^[!#$%&'*+.^_`|~0-9A-Za-z-]+$/.test(name) ||
      hasHttpControlCharacters(value)
    )
      throw new Error("Invalid transport header");
    headers[name.toLowerCase()] = value;
  }
  headers["content-type"] = "application/json";
  headers["accept"] = "application/json, text/event-stream";
  headers["content-length"] = String(body.length);
  if (options.sessionId) headers["mcp-session-id"] = options.sessionId;
  if (Object.hasOwn(options, "protocolVersion"))
    delete headers["mcp-protocol-version"];
  if (options.protocolVersion)
    headers["mcp-protocol-version"] = options.protocolVersion;
  for (const value of Object.values(headers)) {
    if (hasHttpControlCharacters(value))
      throw new Error("Invalid transport header");
  }
  if (body.length > maxBuffer)
    throw new Error("Request exceeds transport byte limit");
  return { headers, timeoutMs, maxBuffer };
};
