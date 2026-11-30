import assert from "node:assert/strict";
import * as fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import test from "node:test";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import {
  decodeOperationRequest,
  hostOperationRequestId,
} from "../src/contracts";
import type { ExecuteRequest, JobView } from "../src/contracts";
import { createCadRuntime } from "../src/cad/compiler";
import { cadMethod } from "../src/cad/methods/entity-attribute-get";
import {
  assertRawCadAdmissionRequest,
  createCadAdmissionContext,
} from "../src/cad/admission-context";
import { createCadObservationJournal } from "../src/cad/observed-journal";
import { decodeBrokerIpcRequest } from "../src/ipc/protocol";
import { createBrokerIpcClient } from "../src/ipc/client";
import { listenBrokerIpc } from "../src/ipc/server";
import { createMcpDispatcher } from "../src/mcp/dispatcher";

const input = {
  requestId: "parameter-attribute",
  operation: "entity.attribute.get",
  document: { name: "Owned", creationId: "owned" },
  data: {
    ref: {
      kind: "parameter",
      query: { kind: "parameter", filters: { name: "d1" } },
    },
    group: "fmcad.parameter",
    name: "metadata",
  },
};
const hash = (value: string) =>
  createHash("sha256").update(value).digest("hex");

test("source-free public DTO detaches JSON and rejects code or typing context", () => {
  const decoded = decodeOperationRequest(input);
  assert.deepEqual(decoded, input);
  assert.notEqual(decoded.data, input.data);
  assert.ok(Object.isFrozen(decoded));
  assert.ok(Object.isFrozen(decoded.data));
  for (const extension of [
    { typeCheckPrelude: "from typing import Any" },
    { code: "print('client source')" },
    { contextHash: "client supplied" },
    { buildId: "client supplied" },
    { data: { unsupported: undefined } },
    { data: { invalid: Number.NaN } },
    { document: { name: "Unpinned" } },
  ]) {
    const untrusted = { ...input, ...extension };
    assert.throws(() => decodeOperationRequest(untrusted));
    assert.throws(() =>
      decodeBrokerIpcRequest({
        version: 1,
        method: "cad-submit",
        clientId: "client",
        input: untrusted,
      })
    );
  }
  assert.throws(() =>
    decodeBrokerIpcRequest({
      version: 1,
      method: "submit",
      clientId: "client",
      input: {
        requestId: "raw",
        code: "pass",
        document: input.document,
        typeCheckPrelude: "class Untrusted: pass",
      },
    })
  );
});

test("typed IPC chooses the host compiler and cannot submit a forged checked intent", async () => {
  const directory = fs.mkdtempSync("/tmp/opencode/operation-port-");
  const requests: ExecuteRequest[] = [];
  const cad = createCadRuntime({
    sourceRoot: process.cwd(),
    methods: [cadMethod],
  });
  const authority = createCadAdmissionContext({
    buildId: hash("host-frozen-source"),
    journal: createCadObservationJournal(path.join(directory, "context")),
    compile: cad.prepare,
    assertOwner: () => {},
    broker: {
      submit: async (_client, request): Promise<JobView> => {
        requests.push(request);
        return {
          id: "job",
          requestId: request.requestId,
          state: "queued",
          sourceHash: hash(request.code),
        };
      },
    },
  });
  const endpoint = path.join(directory, "broker.sock");
  const server = await listenBrokerIpc(
    endpoint,
    async (message) => {
      if (message.method === "status")
        return {
          instanceId: "fixture",
          generation: 1,
          paused: false,
          active: null,
          unresolved: 0,
        };
      if (message.method === "cad-submit")
        return authority.submit(message.clientId, message.input);
      if (message.method === "submit") {
        assertRawCadAdmissionRequest(message.input);
        throw new Error("Unexpected raw execution");
      }
      throw new Error("Unexpected fixture method");
    },
    { assertOwner: () => {} }
  );
  try {
    const client = createBrokerIpcClient(endpoint);
    const job = await client.submitOperation("client", input);
    assert.equal(
      job.requestId,
      hostOperationRequestId("client", input.requestId)
    );
    assert.equal(requests.length, 1);
    const request = requests[0]!;
    const context = await authority.resolve({
      request,
      hashes: {
        inputHash: hash(JSON.stringify(request)),
        sourceHash: hash(request.code),
      },
    });
    assert.ok(context?.typeCheckPrelude);
    assert.doesNotMatch(
      request.code,
      /TYPE_CHECKING|class _ParameterAttribute/
    );
    assert.equal(Object.hasOwn(request, "typeCheckPrelude"), false);
    await assert.rejects(client.submit("client", request), {
      code: "CAD_ADMISSION_CONFLICT",
    });
    assert.equal(requests.length, 1);
    const file = path.join(directory, "operation.json");
    fs.writeFileSync(file, JSON.stringify(input));
    const cli = await promisify(execFile)(
      process.execPath,
      [
        path.resolve(__dirname, "../../dist/cli/index.js"),
        "cad",
        file,
        "--directory",
        directory,
      ],
      { encoding: "utf8", timeout: 8000 }
    );
    assert.equal(cli.stderr, "");
    assert.equal(
      JSON.parse(cli.stdout).requestId,
      hostOperationRequestId(
        `fs-cli:${process.getuid?.() ?? "local"}`,
        input.requestId
      )
    );
    assert.equal(requests.length, 2);
    const unexpected = async (): Promise<never> =>
      assert.fail("Source-free MCP must only use the operation port");
    const dispatch = createMcpDispatcher(
      {
        submit: unexpected,
        get: unexpected,
        cancel: unexpected,
        status: unexpected,
        control: unexpected,
      },
      "mcp-fixture",
      { execute: unexpected },
      client
    );
    const list = await dispatch({
      jsonrpc: "2.0",
      id: 1,
      method: "tools/list",
    });
    assert.match(JSON.stringify(list), /"name":"execute_cad"/);
    const response = await dispatch({
      jsonrpc: "2.0",
      id: 2,
      method: "tools/call",
      params: { name: "execute_cad", arguments: input },
    });
    const expected = {
      id: "job",
      requestId: hostOperationRequestId("mcp-fixture", input.requestId),
      state: "queued",
      sourceHash: hash(requests[2]!.code),
    };
    assert.deepEqual(response, {
      jsonrpc: "2.0",
      id: 2,
      result: {
        content: [{ type: "text", text: JSON.stringify(expected) }],
        structuredContent: expected,
      },
    });
    assert.equal(requests.length, 3);
  } finally {
    await server.close();
    fs.rmSync(directory, { recursive: true });
  }
});
