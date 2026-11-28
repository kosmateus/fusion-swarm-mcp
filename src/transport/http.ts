import * as http from "node:http";
import * as https from "node:https";
import type {
  ObjectValue,
  RequestOptions,
  Response,
  Server,
} from "./contracts.js";
import { unknownOutcome } from "./response.js";
import { requestSettings } from "./settings.js";

export { requestSettings } from "./settings.js";

export const postHttp = async (
  server: Server,
  payload: ObjectValue,
  options: RequestOptions
): Promise<Response> => {
  const body = Buffer.from(JSON.stringify(payload));
  const { headers, timeoutMs, maxBuffer } = requestSettings(
    server,
    options,
    body
  );
  const url = new URL(server.url);
  if (
    !["http:", "https:"].includes(url.protocol) ||
    url.username ||
    url.password
  )
    throw new Error("Transport requires an HTTP(S) URL without userinfo");
  if (options.signal?.aborted)
    return Promise.reject(
      unknownOutcome("Observation aborted before submission", "ABORT_ERR")
    );

  return new Promise((resolve, reject) => {
    const mod = url.protocol === "https:" ? https : http;
    let settled = false;
    let response: http.IncomingMessage | undefined;
    const cleanup = () => {
      clearTimeout(timer);
      options.signal?.removeEventListener("abort", abort);
    };
    const fail = (message: string, code: string) => {
      if (settled) return;
      settled = true;
      cleanup();
      response?.destroy();
      req.destroy();
      reject(unknownOutcome(message, code));
    };
    const req = mod.request(
      url,
      { method: "POST", headers, agent: false },
      (res) => {
        response = res;
        const chunks: Buffer[] = [];
        let bytes = 0;
        res.on("data", (chunk: Buffer) => {
          bytes += chunk.length;
          if (bytes > maxBuffer)
            fail("Backend response exceeds byte limit", "ENOBUFS");
          else chunks.push(chunk);
        });
        res.on("error", () => fail("Backend response failed", "ECONNRESET"));
        res.on("aborted", () => fail("Backend response aborted", "ECONNRESET"));
        res.on("end", () => {
          if (settled) return;
          if (!res.complete) {
            fail("Incomplete backend response", "EPROTO");
            return;
          }
          const sid = res.headers["mcp-session-id"];
          if (
            Array.isArray(sid) ||
            (options.sessionId && sid && sid !== options.sessionId)
          ) {
            fail("Backend session mismatch", "EPROTO");
            return;
          }
          const version = res.headers["mcp-protocol-version"];
          if (
            Array.isArray(version) ||
            (options.protocolVersion &&
              version &&
              version !== options.protocolVersion)
          ) {
            fail("Backend protocol mismatch", "EPROTO");
            return;
          }
          settled = true;
          cleanup();
          resolve({
            status: res.statusCode ?? 0,
            sessionId: sid,
            raw: Buffer.concat(chunks).toString("utf8"),
          });
        });
      }
    );
    const abort = () => fail("Backend observation aborted", "ABORT_ERR");
    const timer = setTimeout(
      () => fail(`Backend timeout after ${timeoutMs} ms`, "ETIMEDOUT"),
      timeoutMs
    );
    options.signal?.addEventListener("abort", abort, { once: true });
    req.on("error", () => fail("Backend request failed", "ECONNRESET"));
    req.end(body);
  });
};
