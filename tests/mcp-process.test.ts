import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import path from "node:path";
import test from "node:test";

const responseRows = (output: string): Record<string, unknown>[] => {
  return output
    .trim()
    .split("\n")
    .filter(Boolean)
    .map((line) => {
      const value: unknown = JSON.parse(line);
      assert(
        value !== null && typeof value === "object" && !Array.isArray(value)
      );
      return value as Record<string, unknown>;
    });
};

test("a separate stdio process uses one broker-assigned owner and keeps stdout protocol-only", async () => {
  const child = spawn(
    process.execPath,
    [path.join(process.cwd(), ".test-build/tests/mcp-fixtures/stdio-child.js")],
    { stdio: ["pipe", "pipe", "pipe"] }
  );
  let stdout = "";
  let stderr = "";
  child.stdout.setEncoding("utf8").on("data", (chunk: string) => {
    stdout += chunk;
  });
  child.stderr.setEncoding("utf8").on("data", (chunk: string) => {
    stderr += chunk;
  });

  child.stdin.end(
    [
      {
        jsonrpc: "2.0",
        id: 1,
        method: "tools/call",
        params: {
          name: "execute_python",
          arguments: {
            requestId: "process-request",
            code: "print('child')",
            document: { name: "Target", creationId: "creation-1" },
          },
        },
      },
      {
        jsonrpc: "2.0",
        id: 2,
        method: "tools/call",
        params: {
          name: "get_request",
          arguments: { requestId: "process-request" },
        },
      },
      {
        jsonrpc: "2.0",
        id: 3,
        method: "tools/call",
        params: {
          name: "execute_python",
          arguments: {
            clientId: "caller-claimed-owner",
            code: "print('reject')",
            document: { name: "Target", creationId: "creation-1" },
          },
        },
      },
    ]
      .map((request) => JSON.stringify(request))
      .join("\n") + "\n"
  );

  const exitCode = await new Promise<number | null>((resolve, reject) => {
    child.once("error", reject);
    child.once("close", resolve);
  });
  assert.equal(exitCode, 0, stderr);

  const replies = responseRows(stdout);
  assert.equal(replies.length, 3);
  assert.equal(
    (replies[0]?.["result"] as Record<string, unknown>)["structuredContent"] &&
      (
        (replies[0]?.["result"] as Record<string, unknown>)[
          "structuredContent"
        ] as Record<string, unknown>
      )["requestId"],
    "process-request"
  );
  assert.equal(
    (replies[2]?.["error"] as Record<string, unknown>)["code"],
    -32602
  );

  const ownerLine = stderr
    .split("\n")
    .find((line) => line.startsWith("fake-broker-client-ids:"));
  assert.ok(ownerLine);
  const owners: unknown = JSON.parse(
    ownerLine.slice("fake-broker-client-ids:".length)
  );
  assert(Array.isArray(owners));
  assert.equal(owners.length, 2);
  assert.equal(owners[1], owners[0]);
  assert.match(String(owners[0]), /^[0-9a-f-]{36}$/i);
  assert.doesNotMatch(stdout, /fake-broker-client-ids|caller-claimed-owner/);
});
