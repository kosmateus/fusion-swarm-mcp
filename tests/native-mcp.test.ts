import assert from "node:assert/strict";
import { createServer } from "node:http";
import { once } from "node:events";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { createNativeMcpClient } from "../src/native/mcp-client";
import { postHttp } from "../src/transport";
import { createWireCapture } from "../src/runtime/wire-capture";

test("native MCP handshake binds session, protocol, exact code and a final fence without retry", async (t) => {
  const requests: Record<string, unknown>[] = [];
  const bodies: string[] = [];
  const captureDirectory = fs.mkdtempSync(
    path.join(os.tmpdir(), "swarm-wire-")
  );
  t.after(() => fs.rmSync(captureDirectory, { recursive: true, force: true }));
  const code = 'print("exact \\u0000 literal")\n';
  const server = createServer(async (req, res) => {
    let body = "";
    for await (const chunk of req) body += String(chunk);
    const value = JSON.parse(body) as Record<string, unknown>;
    requests.push(value);
    bodies.push(body);
    assert.equal(req.headers["x-fmcad-physical-grant"], "private-fixture");
    if (value["method"] === "initialize") {
      res.setHeader("Mcp-Session-Id", "session-fixture");
      res.end(
        JSON.stringify({
          jsonrpc: "2.0",
          id: value["id"],
          result: {
            protocolVersion: "2025-03-26",
            capabilities: {},
            serverInfo: {},
          },
        })
      );
    } else if (value["method"] === "notifications/initialized") {
      assert.equal(req.headers["mcp-session-id"], "session-fixture");
      res.writeHead(202).end();
    } else {
      assert.equal(req.headers["mcp-session-id"], "session-fixture");
      assert.equal(req.headers["mcp-protocol-version"], "2025-03-26");
      assert.deepEqual(value["params"], {
        name: "execute_python",
        arguments: { code, persistent: false },
      });
      res.end(
        JSON.stringify({
          jsonrpc: "2.0",
          id: value["id"],
          result: {
            content: [{ type: "text", text: "fixture-result" }],
          },
        })
      );
    }
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => server.close());
  const address = server.address();
  assert.ok(address && typeof address === "object");
  const client = createNativeMcpClient(
    {
      endpoint: "http://127.0.0.1:8765/mcp",
      transport: "node",
      authorize: () => ({ "X-Fmcad-Physical-Grant": "private-fixture" }),
      assertOwner: () => {},
      capture: createWireCapture(captureDirectory),
    },
    {
      post: (settings, payload, options) =>
        postHttp(
          {
            ...settings,
            url: `http://127.0.0.1:${address.port}/mcp`,
          },
          payload,
          options
        ),
    }
  );
  let fenced = 0;
  const result = await client.execute("exact-request", code, 1000, () => {
    fenced++;
  });
  assert.deepEqual(result["content"], [
    { type: "text", text: "fixture-result" },
  ]);
  assert.equal(fenced, 1);
  assert.equal(requests.length, 3);
  const files = fs.readdirSync(captureDirectory);
  assert.equal(files.length, 2);
  const rpcFile = files.find((file) => file.endsWith(".rpc.json"));
  const pythonFile = files.find((file) => file.endsWith(".py"));
  assert.ok(rpcFile && pythonFile);
  assert.equal(
    fs.readFileSync(path.join(captureDirectory, rpcFile), "utf8"),
    bodies[2]
  );
  assert.equal(
    fs.readFileSync(path.join(captureDirectory, pythonFile), "utf8"),
    code
  );
  assert.doesNotMatch(
    fs.readFileSync(path.join(captureDirectory, rpcFile), "utf8"),
    /private-fixture/
  );
  await assert.rejects(
    client.execute("not-dispatched", code, 1000, () => {
      throw new Error("source changed");
    }),
    /source changed/
  );
  assert.equal(
    requests.length,
    5,
    "Fence failure permits initialization, never the SDK call"
  );
});
