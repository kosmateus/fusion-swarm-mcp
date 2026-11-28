import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import * as http from "node:http";
import { test, type TestContext } from "node:test";
import {
  parse,
  parseCurlBytes,
  postCurl,
  postHttp,
  requestCurlBytes,
  type Spawn,
} from "../src/transport/index.js";

type Handler = (
  request: http.IncomingMessage,
  response: http.ServerResponse,
  body: Buffer
) => void;

const localServer = async (
  t: TestContext,
  handler: Handler
): Promise<string> => {
  const server = http.createServer((request, response) => {
    const chunks: Buffer[] = [];
    request.on("data", (chunk: Buffer) => chunks.push(chunk));
    request.on("end", () => handler(request, response, Buffer.concat(chunks)));
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(
    () =>
      new Promise<void>((resolve, reject) => {
        server.close((error) => (error ? reject(error) : resolve()));
        server.closeAllConnections();
      })
  );
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  return `http://127.0.0.1:${address.port}`;
};

const streamUntilClosed = (response: http.ServerResponse): void => {
  response.writeHead(200);
  const timer = setInterval(() => response.write("."), 10);
  response.on("close", () => clearInterval(timer));
};

const unknownOutcome = (error: unknown, code: string): boolean => {
  assert.ok(error instanceof Error);
  assert.equal((error as NodeJS.ErrnoException).code, code);
  assert.match(error.message, /outcome unknown; inspect before retry/);
  return true;
};

test("HTTP POST preserves JSON bytes, scoped MCP headers, and raw response", async (t) => {
  let received: { body: Buffer; headers: http.IncomingHttpHeaders } | undefined;
  const url = await localServer(t, (request, response, body) => {
    received = { body, headers: request.headers };
    response.setHeader("Mcp-Session-Id", "session-1");
    response.setHeader("Mcp-Protocol-Version", "2025-03-26");
    response.end('{"jsonrpc":"2.0","id":7,"result":{"ok":true}}');
  });
  const payload = {
    jsonrpc: "2.0",
    id: 7,
    method: "tools/call",
    params: { name: "λ" },
  };
  const expectedBody = Buffer.from(JSON.stringify(payload));

  assert.deepEqual(
    await postHttp(
      {
        url: `${url}/rpc`,
        timeoutMs: 1000,
        headers: {
          Authorization: "Bearer local-test",
          "MCP-Protocol-Version": "stale",
        },
      },
      payload,
      {
        sessionId: "session-1",
        protocolVersion: "2025-03-26",
      }
    ),
    {
      status: 200,
      sessionId: "session-1",
      raw: '{"jsonrpc":"2.0","id":7,"result":{"ok":true}}',
    }
  );

  assert.ok(received);
  assert.deepEqual(received.body, expectedBody);
  assert.equal(received.headers["content-length"], String(expectedBody.length));
  assert.equal(received.headers["content-type"], "application/json");
  assert.equal(received.headers.accept, "application/json, text/event-stream");
  assert.equal(received.headers.authorization, "Bearer local-test");
  assert.equal(received.headers["mcp-session-id"], "session-1");
  assert.equal(received.headers["mcp-protocol-version"], "2025-03-26");
});

test("HTTP bounds observations and rejects response session and protocol mismatches without retry", async (t) => {
  let requests = 0;
  let abortRequestSeen: (() => void) | undefined;
  const abortSeen = new Promise<void>((resolve) => {
    abortRequestSeen = resolve;
  });
  const url = await localServer(t, (request, response) => {
    requests++;
    switch (request.url) {
      case "/slow":
      case "/abort":
        if (request.url === "/abort") abortRequestSeen?.();
        streamUntilClosed(response);
        break;
      case "/large":
        response.end("x".repeat(512));
        break;
      case "/bad-session":
        response.setHeader("Mcp-Session-Id", "other");
        response.end("{}");
        break;
      case "/bad-version":
        response.setHeader("Mcp-Protocol-Version", "other");
        response.end("{}");
        break;
      default:
        response.end("{}");
    }
  });
  const payload = { jsonrpc: "2.0", id: 1, method: "ping" };

  await assert.rejects(
    postHttp({ url: `${url}/slow`, timeoutMs: 40 }, payload, {}),
    (error) => unknownOutcome(error, "ETIMEDOUT")
  );
  await assert.rejects(
    postHttp({ url: `${url}/large`, maxBuffer: 128 }, payload, {}),
    (error) => unknownOutcome(error, "ENOBUFS")
  );
  await assert.rejects(
    postHttp({ url: `${url}/bad-session` }, payload, {
      sessionId: "expected",
    }),
    (error) => unknownOutcome(error, "EPROTO")
  );
  await assert.rejects(
    postHttp({ url: `${url}/bad-version` }, payload, {
      protocolVersion: "expected",
    }),
    (error) => unknownOutcome(error, "EPROTO")
  );

  const controller = new AbortController();
  const pending = postHttp({ url: `${url}/abort`, timeoutMs: 1000 }, payload, {
    signal: controller.signal,
  });
  await abortSeen;
  controller.abort();
  await assert.rejects(pending, (error) => unknownOutcome(error, "ABORT_ERR"));
  assert.equal(requests, 5);
});

test("real curl submits exact request bytes and returns raw SSE without following redirects", async (t) => {
  const seen: Array<{
    path: string;
    body: Buffer;
    headers: http.IncomingHttpHeaders;
  }> = [];
  let redirectTargets = 0;
  const url = await localServer(t, (request, response, body) => {
    seen.push({ path: request.url ?? "", body, headers: request.headers });
    if (request.url === "/target") {
      redirectTargets++;
      response.end("must not follow");
      return;
    }
    if (request.url === "/redirect") {
      response.writeHead(307, { Location: "/target", "Content-Length": "4" });
      response.end("move");
      return;
    }
    response.setHeader("Mcp-Session-Id", "session-2");
    response.setHeader("Mcp-Protocol-Version", "2025-03-26");
    response.setHeader("Content-Type", "text/event-stream");
    response.end(
      ': heartbeat\n\nevent: message\ndata: {"jsonrpc":"2.0",\ndata: "id":9,"result":{"text":"λ"}}\n\ndata: {"jsonrpc":"2.0","method":"notice"}\n\n'
    );
  });
  const payload = {
    jsonrpc: "2.0",
    id: 9,
    method: "tools/call",
    params: { arguments: { code: "print('λ')" } },
  };
  const expectedBody = Buffer.from(JSON.stringify(payload));
  let argsSeen: readonly string[] = [];
  let configSeen = Buffer.alloc(0);
  const curlSpawn: Spawn = (executable, args, options) => {
    argsSeen = args;
    const child = spawn(executable, args, options);
    const end = child.stdin.end.bind(child.stdin);
    child.stdin.end = ((chunk?: Buffer) => {
      if (chunk) configSeen = Buffer.from(chunk);
      return end(chunk);
    }) as typeof child.stdin.end;
    return child;
  };

  const response = await postCurl(
    {
      url: `${url}/rpc`,
      curlPath: "/usr/bin/curl",
      timeoutMs: 3000,
      headers: {
        Authorization: "Bearer local-test",
        "X-Client": "transport-test",
      },
    },
    payload,
    { sessionId: "session-2", protocolVersion: "2025-03-26" },
    curlSpawn
  );
  assert.equal(response.status, 200);
  assert.equal(response.sessionId, "session-2");
  assert.match(response.raw, /data: "id":9/);
  assert.deepEqual(parse(response.raw), {
    jsonrpc: "2.0",
    id: 9,
    result: { text: "λ" },
  });
  assert.deepEqual(seen[0]?.body, expectedBody);
  assert.equal(seen[0]?.headers.authorization, "Bearer local-test");
  assert.equal(seen[0]?.headers["x-client"], "transport-test");
  assert.equal(seen[0]?.headers["mcp-session-id"], "session-2");
  assert.equal(seen[0]?.headers["mcp-protocol-version"], "2025-03-26");
  assert.equal(argsSeen.includes("Bearer local-test"), false);
  assert.equal(argsSeen.includes(`${url}/rpc`), false);
  assert.match(configSeen.toString(), /authorization: Bearer local-test/);
  assert.match(configSeen.toString(), /data-binary =/);

  const redirect = await postCurl(
    { url: `${url}/redirect`, curlPath: "curl", timeoutMs: 3000 },
    { method: "ping" },
    {}
  );
  assert.equal(redirect.status, 307);
  assert.equal(redirect.raw, "move");
  assert.equal(redirectTargets, 0);
  assert.equal(seen.length, 2);
});

test("raw curl byte API preserves request and response bytes on an ephemeral local port", async (t) => {
  let requestBody: Buffer | undefined;
  const responseBody = Buffer.from([0, 255, 10, 34]);
  const url = await localServer(t, (request, response, body) => {
    requestBody = body;
    response.writeHead(202, {
      "Content-Length": String(responseBody.length),
      "X-Transport": "raw",
    });
    response.end(responseBody);
  });
  const body = Buffer.from("payload with newline\nand UTF-8 λ");
  const response = await requestCurlBytes({
    url: `${url}/bytes`,
    curlPath: "/usr/bin/curl",
    body,
    headers: {
      "Content-Type": "application/octet-stream",
      "Content-Length": String(body.length),
    },
    timeoutMs: 3000,
    maxBuffer: 4096,
  });

  assert.deepEqual(requestBody, body);
  assert.equal(response.status, 202);
  assert.equal(response.headers["x-transport"], "raw");
  assert.deepEqual(response.body, responseBody);
  assert.deepEqual(
    parseCurlBytes(
      Buffer.concat([
        Buffer.from(
          `HTTP/1.1 202 Accepted\r\nContent-Length: ${responseBody.length}\r\n\r\n`
        ),
        responseBody,
      ])
    ).body,
    responseBody
  );
  assert.equal(
    parseCurlBytes("HTTP/1.1 202 Accepted\nContent-Length: 2\n\n{}").status,
    202
  );
});

test("real curl preserves HTTP error status and classifies failures as unknown without retry", async (t) => {
  let requests = 0;
  const url = await localServer(t, (request, response) => {
    requests++;
    if (request.url === "/large") {
      response.end("x".repeat(1024));
      return;
    }
    if (request.url === "/slow") {
      streamUntilClosed(response);
      return;
    }
    if (request.url === "/bad-session")
      response.setHeader("Mcp-Session-Id", "other");
    if (request.url === "/bad-version")
      response.setHeader("Mcp-Protocol-Version", "other");
    if (request.url === "/http-error") response.writeHead(503);
    response.end('{"jsonrpc":"2.0","id":1,"result":{}}');
  });
  const payload = { jsonrpc: "2.0", id: 1, method: "ping" };
  const server = (path: string) => ({
    url: `${url}${path}`,
    curlPath: "/usr/bin/curl",
    timeoutMs: 3000,
  });

  const unavailable = await postCurl(server("/http-error"), payload, {});
  assert.equal(unavailable.status, 503);
  assert.equal(unavailable.raw, '{"jsonrpc":"2.0","id":1,"result":{}}');
  await assert.rejects(
    postCurl(server("/bad-session"), payload, { sessionId: "expected" }),
    (error) => {
      assert.equal(
        (error as Error & { transportPhase?: string }).transportPhase,
        "response"
      );
      return unknownOutcome(error, "EPROTO");
    }
  );
  await assert.rejects(
    postCurl(server("/bad-version"), payload, {
      protocolVersion: "expected",
    }),
    (error) => {
      assert.equal(
        (error as Error & { transportPhase?: string }).transportPhase,
        "response"
      );
      return unknownOutcome(error, "EPROTO");
    }
  );
  await assert.rejects(
    postCurl({ ...server("/large"), maxBuffer: 256 }, payload, {}),
    (error) => {
      assert.equal(
        (error as Error & { transportPhase?: string }).transportPhase,
        "output"
      );
      return unknownOutcome(error, "ENOBUFS");
    }
  );
  await assert.rejects(
    postCurl({ ...server("/slow"), timeoutMs: 75 }, payload, {}),
    (error) => unknownOutcome(error, "ETIMEDOUT")
  );
  await assert.rejects(
    postCurl(
      { ...server("/unused"), curlPath: "/not/a/real/curl", timeoutMs: 1000 },
      payload,
      {}
    ),
    (error) => {
      unknownOutcome(error, "ECHILD");
      assert.equal(
        (error as Error & { transportPhase?: string }).transportPhase,
        "process"
      );
      assert.equal(
        (error as Error & { causeCode?: string }).causeCode,
        "ENOENT"
      );
      return true;
    }
  );
  assert.equal(requests, 5);
});

test("invalid bounds, oversized requests, and header injection fail before network submission", async (t) => {
  let requests = 0;
  const url = await localServer(t, (_request, response) => {
    requests++;
    response.end("{}");
  });
  const payload = { body: "x".repeat(128) };
  for (const settings of [
    { maxBuffer: 64 },
    { timeoutMs: 0 },
    { timeoutMs: Infinity },
    { maxBuffer: 32 * 1024 * 1024 + 1 },
  ]) {
    const server = { url, curlPath: "/not/a/real/curl", ...settings };
    await assert.rejects(postHttp(server, payload, {}));
    await assert.rejects(postCurl(server, payload, {}));
  }
  const controlCharacters = Array.from({ length: 0x20 }, (_, code) =>
    String.fromCharCode(code)
  ).concat(String.fromCharCode(0x7f));
  for (const control of controlCharacters) {
    const headers = { Authorization: `Bearer test${control}` };
    const server = { url, curlPath: "/not/a/real/curl", headers };
    await assert.rejects(postHttp(server, payload, {}));
    await assert.rejects(postCurl(server, payload, {}));
    assert.throws(
      () =>
        requestCurlBytes({
          url: `${url}/bytes`,
          body: Buffer.from("payload"),
          headers,
          timeoutMs: 1000,
          maxBuffer: 4096,
        }),
      /Invalid byte request settings/
    );
    await assert.rejects(
      requestCurlBytes({
        url: `${url}/bytes${control}`,
        headers: {},
        timeoutMs: 1000,
        maxBuffer: 4096,
      }),
      /loopback URL without userinfo/
    );
  }
  assert.equal(requests, 0);
});

test("JSON and SSE parser keeps the matching response, rejects malformed input without snippets", () => {
  assert.deepEqual(parse('{"jsonrpc":"2.0","id":4,"result":{}}'), {
    jsonrpc: "2.0",
    id: 4,
    result: {},
  });
  assert.deepEqual(
    parse(
      ': heartbeat\n\ndata: {"jsonrpc":"2.0",\ndata: "id":4,"result":{}}\n\ndata: {"jsonrpc":"2.0","method":"notice"}\n\n'
    ),
    { jsonrpc: "2.0", id: 4, result: {} }
  );
  assert.throws(
    () => parse("private-credential-is-not-json"),
    (error) => {
      assert.equal((error as NodeJS.ErrnoException).code, "EPROTO");
      assert.doesNotMatch((error as Error).message, /private-credential/);
      return true;
    }
  );
});
