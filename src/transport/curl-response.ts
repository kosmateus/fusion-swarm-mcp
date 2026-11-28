import type { RequestOptions, Response } from "./contracts.js";

export const parseCurlBytes = (
  output: Buffer | string,
): {
  status: number;
  headers: Readonly<Record<string, string>>;
  body: Buffer;
} => {
  const buffer = Buffer.isBuffer(output) ? output : Buffer.from(output);
  let offset = 0;
  while (offset < buffer.length) {
    let end = buffer.indexOf("\r\n\r\n", offset);
    let separator = 4;
    const lfEnd = buffer.indexOf("\n\n", offset);
    if (lfEnd !== -1 && (end === -1 || lfEnd < end)) {
      end = lfEnd;
      separator = 2;
    }
    if (end === -1) break;
    const lines = buffer
      .subarray(offset, end)
      .toString("latin1")
      .split(/\r?\n/);
    const match = /^HTTP\/\d+(?:\.\d+)?\s+(\d{3})(?:\s|$)/.exec(
      lines.shift() ?? "",
    );
    if (!match) break;
    const status = Number(match[1]);
    const headers: Record<string, string> = {};
    for (const line of lines) {
      const colon = line.indexOf(":");
      if (colon <= 0) throw new Error("Invalid curl response header");
      const key = line.slice(0, colon).toLowerCase();
      if (Object.hasOwn(headers, key))
        throw new Error("Duplicate curl response header");
      headers[key] = line.slice(colon + 1).trim();
    }
    offset = end + separator;
    if (status >= 100 && status < 200 && status !== 101) continue;
    if (status < 200 || status > 599) break;
    const body = buffer.subarray(offset);
    const length = headers["content-length"];
    if (
      length !== undefined &&
      !headers["transfer-encoding"] &&
      (!/^\d+$/.test(length) || Number(length) !== body.length)
    )
      throw new Error("curl response Content-Length mismatch");
    return { status, headers, body };
  }
  throw new Error("Missing or invalid final curl HTTP response");
};

export const responseFromCurl = (
  response: ReturnType<typeof parseCurlBytes>,
  options: RequestOptions,
): Response => {
  if (
    options.protocolVersion &&
    response.headers["mcp-protocol-version"] &&
    response.headers["mcp-protocol-version"] !== options.protocolVersion
  )
    throw new Error("curl response protocol mismatch");
  return {
    status: response.status,
    sessionId: response.headers["mcp-session-id"],
    raw: response.body.toString("utf8"),
  };
};
