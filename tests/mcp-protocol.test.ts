import assert from "node:assert/strict";
import { PassThrough, Writable } from "node:stream";
import test from "node:test";
import type {
  BrokerPort,
  BrokerSnapshot,
  CloudFileInspectInput,
  ExecuteRequest,
  JobView,
} from "../src/contracts";
import { createLocalCoordinatorPort } from "../src/composition/coordinators";
import {
  MCP_MAX_PENDING_REQUESTS,
  MCP_MAX_STDOUT_FRAME_BYTES,
  MCP_PROTOCOL_VERSIONS,
  serveStdio,
} from "../src/mcp";

type BrokerCall =
  | { method: "submit"; clientId: string; request: ExecuteRequest }
  | {
      method: "discover";
      clientId: string;
      requestId: string;
    }
  | {
      method: "cloud-inspect";
      clientId: string;
      input: CloudFileInspectInput;
    }
  | { method: "get" | "cancel"; clientId: string; requestId: string }
  | { method: "control"; action: "pause" | "resume"; requestId: string };

const job = (
  requestId: string,
  state: JobView["state"] = "queued"
): JobView => {
  return {
    id: `job-${requestId}`,
    requestId,
    state,
    sourceHash: "a".repeat(64),
  };
};

const snapshot = (paused = false): BrokerSnapshot => {
  return {
    instanceId: "broker",
    generation: 1,
    paused,
    active: null,
    unresolved: 0,
  };
};

class FakeBroker implements BrokerPort {
  readonly calls: BrokerCall[] = [];

  async submit(clientId: string, request: ExecuteRequest): Promise<JobView> {
    this.calls.push({ method: "submit", clientId, request });
    return job(request.requestId);
  }

  async discoverOpenDocuments(clientId: string, requestId: string) {
    this.calls.push({ method: "discover", clientId, requestId });
    return {
      requestId,
      documents: [
        {
          name: "Open design",
          creationId: "creation-1",
          fileId: "file-1",
          version: 3,
        },
      ],
    };
  }

  async inspectCloudFile(clientId: string, input: CloudFileInspectInput) {
    this.calls.push({ method: "cloud-inspect", clientId, input });
    return {
      fileId: input.fileId,
      projectId: input.projectId,
      version: input.version ?? 2,
      versionId: `version-${input.version ?? 2}`,
      name: "Plate",
      isComplete: true,
      folderId: "folder-1",
      versionSelection: input.version === undefined ? "observed" : "exact",
      observedAt: "2026-12-07T22:00:00+00:00",
      complete: true,
      errors: [],
    };
  }

  async get(clientId: string, id: string): Promise<JobView> {
    this.calls.push({ method: "get", clientId, requestId: id });
    return job(id);
  }

  async cancel(clientId: string, id: string): Promise<JobView> {
    this.calls.push({ method: "cancel", clientId, requestId: id });
    return job(id, "cancelled");
  }

  async status(): Promise<BrokerSnapshot> {
    return snapshot();
  }

  async control(
    action: "pause" | "resume",
    requestId: string
  ): Promise<BrokerSnapshot> {
    this.calls.push({ method: "control", action, requestId });
    return snapshot(action === "pause");
  }
}

const object = (value: unknown): Record<string, unknown> => {
  assert(value !== null && typeof value === "object" && !Array.isArray(value));
  return value as Record<string, unknown>;
};

const field = (value: unknown, ...keys: string[]): unknown => {
  return keys.reduce((current, key) => object(current)[key], value);
};

const start = (broker: BrokerPort) => {
  const input = new PassThrough();
  const output = new PassThrough();
  const stderr = new PassThrough();
  const frames: Buffer[] = [];
  const diagnostics: Buffer[] = [];
  output.on("data", (chunk: Buffer) => frames.push(Buffer.from(chunk)));
  stderr.on("data", (chunk: Buffer) => diagnostics.push(Buffer.from(chunk)));
  const session = serveStdio(broker, {
    input,
    output,
    stderr,
    createCoordinatorPort: () => createLocalCoordinatorPort(),
  });
  return { input, output, frames, diagnostics, session };
};

const messages = (frames: Buffer[]): Record<string, unknown>[] => {
  return Buffer.concat(frames)
    .toString("utf8")
    .trim()
    .split("\n")
    .filter(Boolean)
    .map((line) => object(JSON.parse(line) as unknown));
};

test("stdio exposes broker and local catalog tools and assigns one owner per transport", async () => {
  const broker = new FakeBroker();
  const transport = start(broker);
  const requests = [
    {
      jsonrpc: "2.0",
      id: 1,
      method: "initialize",
      params: {
        protocolVersion: "2025-11-25",
        capabilities: {},
        clientInfo: { name: "test-client", version: "1" },
      },
    },
    { jsonrpc: "2.0", method: "notifications/initialized" },
    { jsonrpc: "2.0", id: 2, method: "ping" },
    { jsonrpc: "2.0", id: 3, method: "tools/list", params: {} },
    {
      jsonrpc: "2.0",
      id: 4,
      method: "tools/call",
      params: {
        name: "execute_python",
        arguments: {
          requestId: "request-owned-by-this-client",
          code: "print('hello')",
          resultMode: "none",
          activateDocument: false,
          documentBinding: "__swarm_document__",
          document: {
            name: "Target",
            creationId: "creation-1",
            fileId: "file-1",
            version: 4,
          },
        },
      },
    },
    {
      jsonrpc: "2.0",
      id: 5,
      method: "tools/call",
      params: {
        name: "get_request",
        arguments: { requestId: "request-owned-by-this-client" },
      },
    },
    {
      jsonrpc: "2.0",
      id: 6,
      method: "tools/call",
      params: {
        name: "cancel_request",
        arguments: { requestId: "request-owned-by-this-client" },
      },
    },
    {
      jsonrpc: "2.0",
      id: 7,
      method: "tools/call",
      params: { name: "queue_status", arguments: {} },
    },
    {
      jsonrpc: "2.0",
      id: 8,
      method: "tools/call",
      params: { name: "pause_queue", arguments: {} },
    },
    {
      jsonrpc: "2.0",
      id: 9,
      method: "tools/call",
      params: { name: "resume_queue", arguments: { requestId: "resume-1" } },
    },
    {
      jsonrpc: "2.0",
      id: 10,
      method: "tools/call",
      params: {
        name: "execute_python",
        arguments: {
          clientId: "caller-claimed-owner",
          code: "print('must not submit')",
          document: { name: "Target", creationId: "creation-1" },
        },
      },
    },
    {
      jsonrpc: "2.0",
      id: 11,
      method: "tools/call",
      params: {
        name: "queue_status",
        extra: "unknown parameter",
        arguments: {},
      },
    },
  ];

  transport.input.end(
    `${requests.map((request) => JSON.stringify(request)).join("\n")}\n`
  );
  await transport.session.closed;

  const replies = messages(transport.frames);
  assert.equal(replies.length, requests.length - 1);
  assert.equal(
    field(
      replies.find((reply) => reply["id"] === 1),
      "result",
      "protocolVersion"
    ),
    "2025-11-25"
  );
  assert.deepEqual(
    (
      field(
        replies.find((reply) => reply["id"] === 3),
        "result",
        "tools"
      ) as unknown[]
    ).map((tool) => field(tool, "name")),
    [
      "discover_open_documents",
      "cloud_file_inspect",
      "fmcad_cad_capabilities_probe",
      "fmcad_cad_capabilities_inspect",
      "run_coordinator",
      "execute_python",
      "get_request",
      "cancel_request",
      "queue_status",
      "pause_queue",
      "resume_queue",
    ]
  );
  const executeTool = (
    field(
      replies.find((reply) => reply["id"] === 3),
      "result",
      "tools"
    ) as unknown[]
  ).find((tool) => field(tool, "name") === "execute_python");
  assert.deepEqual(
    field(executeTool, "inputSchema", "properties", "resultMode", "enum"),
    ["capture", "none"]
  );
  assert.equal(
    field(executeTool, "inputSchema", "properties", "activateDocument", "type"),
    "boolean"
  );
  assert.deepEqual(
    field(executeTool, "inputSchema", "properties", "documentBinding", "enum"),
    ["__swarm_document__"]
  );

  const executeResult = replies.find((reply) => reply["id"] === 4);
  assert.equal(
    field(executeResult, "result", "structuredContent", "requestId"),
    "request-owned-by-this-client"
  );
  assert.equal(
    field(executeResult, "result", "structuredContent", "state"),
    "queued"
  );
  assert.equal(
    field(
      replies.find((reply) => reply["id"] === 6),
      "result",
      "isError"
    ),
    true
  );
  assert.equal(
    field(
      replies.find((reply) => reply["id"] === 8),
      "result",
      "structuredContent",
      "paused"
    ),
    true
  );
  assert.equal(
    field(
      replies.find((reply) => reply["id"] === 9),
      "result",
      "structuredContent",
      "requestId"
    ),
    "resume-1"
  );
  assert.equal(
    field(
      replies.find((reply) => reply["id"] === 10),
      "error",
      "code"
    ),
    -32602
  );
  assert.equal(
    field(
      replies.find((reply) => reply["id"] === 11),
      "error",
      "code"
    ),
    -32602
  );

  const brokerCalls = broker.calls.filter(
    (call): call is Extract<BrokerCall, { clientId: string }> =>
      "clientId" in call
  );
  assert.equal(brokerCalls.length, 3);
  assert.ok(
    brokerCalls.every((call) => call.clientId === brokerCalls[0]?.clientId)
  );
  assert.notEqual(brokerCalls[0]?.clientId, "caller-claimed-owner");
  assert.equal(
    brokerCalls[0]?.method === "submit"
      ? Reflect.get(brokerCalls[0].request, "resultMode")
      : undefined,
    "none"
  );
  assert.equal(
    brokerCalls[0]?.method === "submit"
      ? brokerCalls[0].request.activateDocument
      : undefined,
    false
  );
  assert.equal(
    brokerCalls[0]?.method === "submit"
      ? brokerCalls[0].request.documentBinding
      : undefined,
    "__swarm_document__"
  );
  const controls = broker.calls.filter(
    (call): call is Extract<BrokerCall, { method: "control" }> =>
      call.method === "control"
  );
  assert.equal(controls.length, 2);
  assert.equal(controls[0]?.action, "pause");
  assert.match(controls[0]?.requestId ?? "", /^[0-9a-f-]{36}$/i);
  assert.deepEqual(controls[1], {
    method: "control",
    action: "resume",
    requestId: "resume-1",
  });
  assert.equal(transport.diagnostics.length, 0);
});

test("public stdio run_coordinator routes capability inspection locally without broker calls", async () => {
  const broker = new FakeBroker();
  const transport = start(broker);
  transport.input.end(
    `${JSON.stringify({
      jsonrpc: "2.0",
      id: 12,
      method: "tools/call",
      params: {
        name: "run_coordinator",
        arguments: {
          operationId: "capabilities.inspect",
          input: { data: { query: "capabilities.inspect", limit: 1 } },
        },
      },
    })}\n`
  );
  await transport.session.closed;

  const [reply] = messages(transport.frames);
  assert.ok(reply);
  assert.equal(field(reply, "result", "structuredContent", "success"), true);
  const items = field(reply, "result", "structuredContent", "items");
  assert.ok(Array.isArray(items));
  assert.equal(items.length, 1);
  assert.equal(typeof field(items[0], "id"), "string");
  assert.deepEqual(broker.calls, []);
});

test("missing execute requestId is generated and returned by the accepted job", async () => {
  const broker = new FakeBroker();
  const transport = start(broker);
  transport.input.end(
    `${JSON.stringify({
      jsonrpc: "2.0",
      id: 1,
      method: "tools/call",
      params: {
        name: "execute_python",
        arguments: {
          code: "print('generated')",
          document: { name: "Target", creationId: "creation-1" },
        },
      },
    })}\n`
  );
  await transport.session.closed;

  const response = messages(transport.frames)[0];
  const requestId = field(response, "result", "structuredContent", "requestId");
  assert.equal(typeof requestId, "string");
  assert.match(requestId as string, /^[0-9a-f-]{36}$/i);
  const submit = broker.calls.find((call) => call.method === "submit");
  assert.equal(
    submit?.method === "submit" ? submit.request.requestId : undefined,
    requestId
  );
});

test("separate stdio transports use different client owners for request reads", async () => {
  const owners = new Map<string, string>();
  const broker = new FakeBroker();
  broker.submit = async (clientId, request) => {
    broker.calls.push({ method: "submit", clientId, request });
    owners.set(request.requestId, clientId);
    return job(request.requestId);
  };
  broker.get = async (clientId, id) => {
    broker.calls.push({ method: "get", clientId, requestId: id });
    if (owners.get(id) !== clientId) throw new Error("not found");
    return job(id);
  };

  const owner = start(broker);
  const other = start(broker);
  owner.input.end(
    `${JSON.stringify({
      jsonrpc: "2.0",
      id: 1,
      method: "tools/call",
      params: {
        name: "execute_python",
        arguments: {
          requestId: "private-request",
          code: "print('private')",
          document: { name: "Target", creationId: "creation-1" },
        },
      },
    })}\n`
  );
  other.input.end(
    `${JSON.stringify({
      jsonrpc: "2.0",
      id: 2,
      method: "tools/call",
      params: {
        name: "get_request",
        arguments: { requestId: "private-request" },
      },
    })}\n`
  );
  await Promise.all([owner.session.closed, other.session.closed]);

  const submit = broker.calls.find((call) => call.method === "submit");
  const read = broker.calls.find((call) => call.method === "get");
  assert.ok(submit && read && "clientId" in submit && "clientId" in read);
  assert.notEqual(submit.clientId, read.clientId);
  assert.equal(
    field(
      messages(owner.frames)[0],
      "result",
      "structuredContent",
      "requestId"
    ),
    "private-request"
  );
  const denied = messages(other.frames)[0];
  assert.equal(field(denied, "error", "code"), -32000);
  assert.equal(JSON.stringify(denied).includes("job-private-request"), false);
});

test("oversized broker results return a bounded no-retry response with the requestId", async () => {
  const broker = new FakeBroker();
  broker.get = async (clientId, id) => {
    broker.calls.push({ method: "get", clientId, requestId: id });
    return { ...job(id), result: { payload: "x".repeat(8 * 1024 * 1024) } };
  };
  const transport = start(broker);
  transport.input.end(
    `${JSON.stringify({
      jsonrpc: "2.0",
      id: 1,
      method: "tools/call",
      params: {
        name: "get_request",
        arguments: { requestId: "large-result" },
      },
    })}\n`
  );
  await transport.session.closed;

  const bytes = Buffer.concat(transport.frames);
  assert.ok(bytes.length < MCP_MAX_STDOUT_FRAME_BYTES);
  const response = messages(transport.frames)[0];
  assert.equal(field(response, "error", "code"), -32000);
  assert.deepEqual(field(response, "error", "data"), {
    retry: false,
    requestId: "large-result",
  });
});

test("stdio bounds broker work while backpressure drains admitted requests", async () => {
  const broker = new FakeBroker();
  let submitted = 0;
  let releaseAdmitted!: () => void;
  let signalCapacity!: () => void;
  const admitted = new Promise<void>((resolve) => {
    releaseAdmitted = resolve;
  });
  const capacityReached = new Promise<void>((resolve) => {
    signalCapacity = resolve;
  });
  broker.submit = async (clientId, request) => {
    broker.calls.push({ method: "submit", clientId, request });
    submitted++;
    if (submitted === MCP_MAX_PENDING_REQUESTS) signalCapacity();
    await admitted;
    return job(request.requestId);
  };

  const transport = start(broker);
  const requestLine = (id: number) =>
    JSON.stringify({
      jsonrpc: "2.0",
      id,
      method: "tools/call",
      params: {
        name: "execute_python",
        arguments: {
          requestId: `bounded-${id}`,
          code: "print('bounded')",
          document: { name: "Target", creationId: "creation-1" },
        },
      },
    });
  const requests = Array.from(
    { length: MCP_MAX_PENDING_REQUESTS + 2 },
    (_, index) => requestLine(index + 1)
  );
  transport.input.write(
    `${requests.slice(0, MCP_MAX_PENDING_REQUESTS + 1).join("\n")}\n`
  );

  await capacityReached;
  await new Promise<void>((resolve) => setImmediate(resolve));
  assert.equal(submitted, MCP_MAX_PENDING_REQUESTS);

  releaseAdmitted();
  transport.input.end(
    `${requests.slice(MCP_MAX_PENDING_REQUESTS + 1).join("\n")}\n`
  );
  await transport.session.closed;
  assert.equal(submitted, requests.length);
  assert.equal(messages(transport.frames).length, requests.length);
});

test("stdio waits for a write callback and handles its late stream error after EOF", async () => {
  let completeWrite!: (error?: Error | null) => void;
  let signalWriteStarted!: () => void;
  const writeStarted = new Promise<void>((resolve) => {
    signalWriteStarted = resolve;
  });
  const output = new Writable({
    write: (_chunk, _encoding, callback) => {
      completeWrite = callback;
      signalWriteStarted();
    },
  });
  const lateError = new Error("controlled late output failure");
  const outputErrors: Error[] = [];
  let listenerCountAtError = 0;
  let signalOutputError!: (error: Error) => void;
  const outputError = new Promise<Error>((resolve) => {
    signalOutputError = resolve;
  });
  const outputClosed = new Promise<void>((resolve) => {
    output.once("close", resolve);
  });
  output.on("error", (error: Error) => {
    outputErrors.push(error);
    listenerCountAtError = output.listenerCount("error");
    signalOutputError(error);
  });

  const input = new PassThrough();
  const stderr = new PassThrough();
  const session = serveStdio(new FakeBroker(), {
    input,
    output,
    stderr,
    createCoordinatorPort: () => createLocalCoordinatorPort(),
  });
  input.end(`${JSON.stringify({ jsonrpc: "2.0", id: 1, method: "ping" })}\n`);
  await writeStarted;
  assert.equal(output.writableNeedDrain, false);
  assert.ok(output.writableLength > 0);

  let closedBeforeCallback = false;
  void session.closed.then(() => {
    closedBeforeCallback = true;
  });
  await new Promise<void>((resolve) => setImmediate(resolve));
  const closedBeforeAck = closedBeforeCallback;

  completeWrite(lateError);
  await Promise.all([session.closed, outputError, outputClosed]);

  assert.equal(closedBeforeAck, false);
  assert.deepEqual(outputErrors, [lateError]);
  assert.ok(listenerCountAtError > 1);
  assert.equal(output.listenerCount("error"), 1);
});

test("stdio removes writer listeners after an error when stdout disables close events", async () => {
  let completeWrite!: (error?: Error | null) => void;
  let signalWriteStarted!: () => void;
  const writeStarted = new Promise<void>((resolve) => {
    signalWriteStarted = resolve;
  });
  const output = new Writable({
    emitClose: false,
    write: (_chunk, _encoding, callback) => {
      completeWrite = callback;
      signalWriteStarted();
    },
  });
  let signalOutputError!: (error: Error) => void;
  const outputError = new Promise<Error>((resolve) => {
    signalOutputError = resolve;
  });
  output.on("error", signalOutputError);
  const initialErrorListeners = output.listenerCount("error");
  let closeEvents = 0;
  output.on("close", () => {
    closeEvents++;
  });
  const initialCloseListeners = output.listenerCount("close");

  const input = new PassThrough();
  const session = serveStdio(new FakeBroker(), {
    input,
    output,
    stderr: new PassThrough(),
    createCoordinatorPort: () => createLocalCoordinatorPort(),
  });
  input.end(`${JSON.stringify({ jsonrpc: "2.0", id: 4, method: "ping" })}\n`);
  await writeStarted;

  const failure = new Error("controlled output failure without close");
  completeWrite(failure);
  const observedError = await outputError;
  await session.closed;

  assert.equal(observedError, failure);
  assert.equal(output.listenerCount("error"), initialErrorListeners);
  assert.equal(output.listenerCount("close"), initialCloseListeners);
  assert.equal(closeEvents, 0);
});

test("stdio waits for the callback and drain when stdout is backpressured", async () => {
  let completeWrite!: (error?: Error | null) => void;
  let signalWriteStarted!: () => void;
  const writeStarted = new Promise<void>((resolve) => {
    signalWriteStarted = resolve;
  });
  const chunks: Buffer[] = [];
  const output = new Writable({
    highWaterMark: 1,
    write: (chunk, _encoding, callback) => {
      chunks.push(Buffer.from(chunk));
      completeWrite = callback;
      signalWriteStarted();
    },
  });
  const input = new PassThrough();
  const session = serveStdio(new FakeBroker(), {
    input,
    output,
    stderr: new PassThrough(),
    createCoordinatorPort: () => createLocalCoordinatorPort(),
  });
  input.end(`${JSON.stringify({ jsonrpc: "2.0", id: 2, method: "ping" })}\n`);
  await writeStarted;
  assert.equal(output.writableNeedDrain, true);

  let closedBeforeCallback = false;
  void session.closed.then(() => {
    closedBeforeCallback = true;
  });
  output.emit("drain");
  await new Promise<void>((resolve) => setImmediate(resolve));
  const closedBeforeAck = closedBeforeCallback;

  completeWrite();
  await session.closed;

  assert.equal(closedBeforeAck, false);
  assert.equal(output.writableNeedDrain, false);
  assert.equal(output.listenerCount("drain"), 0);
  assert.equal(output.listenerCount("error"), 0);
  assert.deepEqual(messages(chunks), [{ jsonrpc: "2.0", id: 2, result: {} }]);
});

test("stdio bounds a stalled stdout write and cleans up after timeout", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  let signalWriteStarted!: () => void;
  const writeStarted = new Promise<void>((resolve) => {
    signalWriteStarted = resolve;
  });
  const output = new Writable({
    write: () => {
      signalWriteStarted();
    },
  });
  const outputErrors: Error[] = [];
  output.on("error", (error: Error) => outputErrors.push(error));
  const outputClosed = new Promise<void>((resolve) => {
    output.once("close", resolve);
  });
  const input = new PassThrough();
  const session = serveStdio(new FakeBroker(), {
    input,
    output,
    stderr: new PassThrough(),
    createCoordinatorPort: () => createLocalCoordinatorPort(),
  });
  input.end(`${JSON.stringify({ jsonrpc: "2.0", id: 3, method: "ping" })}\n`);
  await writeStarted;

  t.mock.timers.runAll();
  await Promise.all([session.closed, outputClosed]);

  assert.equal(output.destroyed, true);
  assert.equal(outputErrors.length, 1);
  assert.equal(output.listenerCount("error"), 1);
  assert.equal(output.listenerCount("drain"), 0);
});

test("framing recovers after malformed JSON, invalid UTF-8, and an oversized frame", async () => {
  const transport = start(new FakeBroker());
  const oversized = Buffer.concat([
    Buffer.alloc(10 * 1024 * 1024 + 1, 0x61),
    Buffer.from("\n"),
  ]);
  const tail = Buffer.from(
    [
      JSON.stringify({ jsonrpc: "2.0", id: 30, method: "not-a-method" }),
      JSON.stringify({
        jsonrpc: "2.0",
        id: 31,
        method: "initialize",
        params: { protocolVersion: "2025-11-25" },
      }),
      JSON.stringify({
        jsonrpc: "2.0",
        id: 32,
        method: "initialize",
        params: { protocolVersion: "unsupported", capabilities: {} },
      }),
      JSON.stringify({ jsonrpc: "2.0", id: 20, method: "ping" }),
    ].join("\n"),
    "utf8"
  );
  transport.input.end(
    Buffer.concat([
      Buffer.from(
        '{"jsonrpc":"2.0","id":1,"method":\n' +
          '{"jsonrpc":"2.0","id":false,"method":"ping"}\n'
      ),
      Buffer.from([0xff, 0x0a]),
      oversized,
      tail,
    ])
  );
  await transport.session.closed;

  const replies = messages(transport.frames);
  assert.deepEqual(
    replies
      .filter((reply) => reply["error"] !== undefined)
      .map((reply) => field(reply, "error", "code"))
      .sort((left, right) => Number(left) - Number(right)),
    [-32700, -32700, -32602, -32601, -32600, -32600]
  );
  assert.deepEqual(
    replies.find((reply) => reply["id"] === 20),
    {
      jsonrpc: "2.0",
      id: 20,
      result: {},
    }
  );
  assert.equal(
    field(
      replies.find((reply) => reply["id"] === 32),
      "result",
      "protocolVersion"
    ),
    "2025-06-18"
  );
});

test("EOF waits for a submitted broker operation and does not cancel it", async () => {
  let resolveSubmit!: (value: JobView) => void;
  let signalSubmit!: () => void;
  const submitted = new Promise<void>((resolve) => {
    signalSubmit = resolve;
  });
  const broker = new FakeBroker();
  broker.submit = async (clientId, request) => {
    broker.calls.push({ method: "submit", clientId, request });
    signalSubmit();
    return new Promise<JobView>((resolve) => {
      resolveSubmit = resolve;
    });
  };
  const transport = start(broker);
  transport.input.end(
    `${JSON.stringify({
      jsonrpc: "2.0",
      id: 1,
      method: "tools/call",
      params: {
        name: "execute_python",
        arguments: {
          requestId: "accepted-before-eof",
          code: "print('running')",
          document: { name: "Target", creationId: "creation-1" },
        },
      },
    })}\n`
  );

  await submitted;
  let closed = false;
  void transport.session.closed.then(() => {
    closed = true;
  });
  await new Promise<void>((resolve) => setImmediate(resolve));
  assert.equal(closed, false);
  assert.equal(
    broker.calls.some((call) => call.method === "cancel"),
    false
  );

  resolveSubmit(job("accepted-before-eof"));
  await transport.session.closed;
  assert.equal(
    broker.calls.some((call) => call.method === "cancel"),
    false
  );
  assert.equal(messages(transport.frames).length, 1);
});

test("supported protocol versions retain the prior MCP compatibility set", () => {
  assert.deepEqual(MCP_PROTOCOL_VERSIONS, [
    "2024-11-05",
    "2025-03-26",
    "2025-06-18",
    "2025-11-25",
  ]);
});

test("MCP exposes fixed read-only open-document discovery and rejects caller code or scope", async () => {
  const broker = new FakeBroker();
  const transport = start(broker);
  const requests = [
    { jsonrpc: "2.0", id: 1, method: "tools/list" },
    {
      jsonrpc: "2.0",
      id: 2,
      method: "tools/call",
      params: {
        name: "discover_open_documents",
        arguments: { requestId: "discover-mcp-1" },
      },
    },
    {
      jsonrpc: "2.0",
      id: 6,
      method: "tools/call",
      params: {
        name: "cloud_file_inspect",
        arguments: {
          requestId: "cloud-mcp-1",
          fileId: "urn:adsk.wipprod:dm.lineage:file-1",
          projectId: "project-1",
          fields: ["latest"],
        },
      },
    },
    ...[
      { requestId: "raw-code", code: "pass" },
      { requestId: "scope", scope: "document" },
      { requestId: "target", document: { name: "target", creationId: "id" } },
    ].map((arguments_, index) => ({
      jsonrpc: "2.0",
      id: 3 + index,
      method: "tools/call",
      params: { name: "discover_open_documents", arguments: arguments_ },
    })),
    ...[
      {
        requestId: "cloud-code",
        fileId: "file-1",
        projectId: "project-1",
        code: "pass",
      },
      {
        requestId: "cloud-duplicate-field",
        fileId: "file-1",
        projectId: "project-1",
        fields: ["latest", "latest"],
      },
      {
        requestId: "cloud-document-target",
        fileId: "file-1",
        projectId: "project-1",
        document: { name: "target", creationId: "id" },
      },
    ].map((arguments_, index) => ({
      jsonrpc: "2.0",
      id: 7 + index,
      method: "tools/call",
      params: { name: "cloud_file_inspect", arguments: arguments_ },
    })),
  ];
  transport.input.end(
    requests.map((request) => JSON.stringify(request)).join("\n") + "\n"
  );
  await transport.session.closed;

  const replies = messages(transport.frames);
  const listedTools = field(replies[0], "result", "tools") as {
    name: string;
    inputSchema: Record<string, unknown>;
  }[];
  const discoveryTool = listedTools.find(
    (tool) => tool.name === "discover_open_documents"
  );
  assert.ok(discoveryTool);
  assert.equal(discoveryTool.inputSchema["additionalProperties"], false);
  assert.equal(
    (discoveryTool.inputSchema["properties"] as Record<string, unknown>)[
      "requestId"
    ] !== undefined,
    true
  );
  assert.deepEqual(field(replies[1], "result", "structuredContent"), {
    requestId: "discover-mcp-1",
    documents: [
      {
        name: "Open design",
        creationId: "creation-1",
        fileId: "file-1",
        version: 3,
      },
    ],
  });
  const cloudInspectionTool = listedTools.find(
    (tool) => tool.name === "cloud_file_inspect"
  );
  assert.ok(cloudInspectionTool);
  assert.equal(cloudInspectionTool.inputSchema["additionalProperties"], false);
  assert.deepEqual(
    field(
      replies.find((reply) => reply["id"] === 6),
      "result",
      "structuredContent"
    ),
    {
      fileId: "urn:adsk.wipprod:dm.lineage:file-1",
      projectId: "project-1",
      version: 2,
      versionId: "version-2",
      name: "Plate",
      isComplete: true,
      folderId: "folder-1",
      versionSelection: "observed",
      observedAt: "2026-12-07T22:00:00+00:00",
      complete: true,
      errors: [],
    }
  );
  assert.equal(broker.calls.length, 2);
  const discoveryCall = broker.calls[0];
  assert.ok(discoveryCall && discoveryCall.method === "discover");
  assert.equal(discoveryCall.requestId, "discover-mcp-1");
  assert.match(discoveryCall.clientId, /^[0-9a-f-]{36}$/i);
  assert.deepEqual(
    replies
      .filter((reply) => [3, 4, 5, 7, 8, 9].includes(Number(reply["id"])))
      .map((reply) => field(reply, "error", "code")),
    [-32602, -32602, -32602, -32602, -32602, -32602]
  );
});
