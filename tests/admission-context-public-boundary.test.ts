import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import type { BrokerPort } from "../src/contracts";
import { createMcpDispatcher } from "../src/mcp/dispatcher";

const request = {
  requestId: "untrusted-context",
  code: "pass",
  document: { name: "Never dispatched", creationId: "never-dispatched" },
  typeCheckPrelude: "class ClientSuppliedType: pass\n",
};

test("raw CLI rejects client typing context before broker discovery or SDK work", (t) => {
  const directory = fs.mkdtempSync(
    path.join(os.tmpdir(), "cli-context-rejection-")
  );
  t.after(() => fs.rmSync(directory, { recursive: true }));
  const queue = path.join(directory, "must-not-start");
  const file = path.join(directory, "request.json");
  for (const command of ["execute", "cad", "cad-advance"]) {
    fs.writeFileSync(
      file,
      JSON.stringify(
        command === "execute"
          ? request
          : {
              requestId: request.requestId,
              operation: "document.status",
              data: {},
              document: request.document,
              typeCheckPrelude: request.typeCheckPrelude,
            }
      )
    );
    const result = spawnSync(
      process.execPath,
      [
        path.resolve(__dirname, "../../dist/cli/index.js"),
        command,
        file,
        "--directory",
        queue,
      ],
      { encoding: "utf8", timeout: 8000 }
    );
    assert.equal(result.status, 1, result.stderr);
    assert.match(
      result.stderr,
      /unknown field|Invalid source-free operation request/
    );
    assert.equal(result.stdout, "");
    assert.equal(fs.existsSync(queue), false);
  }
});

test("raw MCP rejects all client admission metadata before its broker port", async () => {
  const unexpected = async (): Promise<never> =>
    assert.fail("Client context must not reach the broker");
  const broker: BrokerPort = {
    submit: unexpected,
    get: unexpected,
    cancel: unexpected,
    status: unexpected,
    control: unexpected,
  };
  const dispatch = createMcpDispatcher(
    broker,
    "host-client",
    { execute: unexpected },
    { submitOperation: unexpected }
  );
  for (const tool of ["execute_python", "execute_cad"]) {
    for (const field of [
      "typeCheckPrelude",
      "admissionCode",
      "contextHash",
      "buildId",
    ]) {
      const response = await dispatch({
        jsonrpc: "2.0",
        id: 1,
        method: "tools/call",
        params: {
          name: tool,
          arguments: {
            requestId: request.requestId,
            ...(tool === "execute_python"
              ? { code: request.code }
              : { operation: "document.status", data: {} }),
            document: request.document,
            [field]: request.typeCheckPrelude,
          },
        },
      });
      assert.ok(response && "error" in response);
      assert.equal(response.error.code, -32602, field);
    }
  }
});
