import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { resolve } from "node:path";
import test from "node:test";
import type {
  BrokerPort,
  BrokerSnapshot,
  ExecuteRequest,
  JobState,
  JobView,
} from "../src/contracts";
import { decodeCoordinatorRequest } from "../src/contracts";
import { createCadRuntime } from "../src/cad/compiler";
import { cadMethod } from "../src/cad/methods/document-status-readback";
import { createCoordinatorPort } from "../src/composition/coordinators";
import { createDocumentStatusReadbackPort } from "../src/composition/document-status-readback";
import { createCoordinatorDispatcher } from "../src/coordinators/dispatcher";
import type { DocumentStatusSnapshot } from "../src/coordinators/document-status-readback";
import { createMcpDispatcher } from "../src/mcp/dispatcher";
import { createPythonAdmission } from "../src/python";
import { preparePinnedPython } from "../src/runtime/python";

const hash = (value: string): string =>
  createHash("sha256").update(value, "utf8").digest("hex");

const pin = {
  name: "Readback Fixture",
  creationId: "creation-42",
  fileId: "file-42",
};

const request = {
  requestId: "readback-request-42",
  document: pin,
  projectId: "project-42",
};

const snapshot: DocumentStatusSnapshot = {
  creationId: pin.creationId,
  fileId: pin.fileId,
  projectId: request.projectId,
  version: 7,
  saved: true,
  modified: false,
  isComplete: true,
};

const brokerSnapshot: BrokerSnapshot = {
  instanceId: "readback-test",
  generation: 1,
  paused: false,
  active: null,
  unresolved: 0,
};

const statusBroker = (options: {
  state?: JobState;
  output?: DocumentStatusSnapshot;
  existing?: JobView;
  mismatchSourceHash?: boolean;
}) => {
  const calls: string[] = [];
  const submitted: ExecuteRequest[] = [];
  const broker: BrokerPort = {
    submit: async (_clientId, executeRequest) => {
      calls.push("submit");
      submitted.push(executeRequest);
      return {
        id: "native-rpc-id-42",
        requestId: executeRequest.requestId,
        state: options.state ?? "succeeded",
        sourceHash: options.mismatchSourceHash
          ? "f".repeat(64)
          : hash(executeRequest.code),
        ...(options.output
          ? {
              result: {
                stdout: JSON.stringify(options.output),
                stderr: "",
                returnValue: null,
              },
            }
          : {}),
      };
    },
    get: async () => {
      calls.push("get");
      if (options.existing) return options.existing;
      throw Object.assign(new Error("Job was not found"), {
        code: "JOB_NOT_FOUND",
      });
    },
    cancel: async () => {
      throw new Error("Readback must not cancel broker work");
    },
    status: async () => brokerSnapshot,
    control: async () => brokerSnapshot,
  };
  return { broker, calls, submitted };
};

const portFor = (broker: BrokerPort) =>
  createDocumentStatusReadbackPort({
    broker,
    clientId: "coordinator-test",
    sourceRoot: process.cwd(),
    now: () => 0,
    sleep: async () => {},
  });

test("coordinator request is a frozen, validated shared MCP/CLI envelope", async () => {
  const input = { data: { query: "capabilities.inspect" } };
  const request = decodeCoordinatorRequest({
    operationId: "capabilities.inspect",
    input,
  });
  input.data.query = "mutated";
  assert.deepEqual(request.input, {
    data: { query: "capabilities.inspect" },
  });
  assert.ok(Object.isFrozen(request));
  assert.ok(Object.isFrozen(request.input));
  assert.throws(
    () =>
      decodeCoordinatorRequest({
        operationId: "document.save",
        input: { code: "must-not-be-a-coordinator-input" },
        extra: true,
      }),
    TypeError
  );
  assert.throws(
    () =>
      decodeCoordinatorRequest({ operationId: "execute_python", input: {} }),
    TypeError
  );

  const dispatch = createCoordinatorDispatcher({
    "capabilities.inspect": (value) => value,
  });
  assert.deepEqual(await dispatch.execute(request), {
    data: { query: "capabilities.inspect" },
  });
  await assert.rejects(
    dispatch.execute({ operationId: "constructor", input: {} }),
    /Unknown coordinator operation/
  );
});

test("MCP run_coordinator uses the same validated operation registry", async () => {
  let brokerCalls = 0;
  const failBroker = async (): Promise<never> => {
    brokerCalls++;
    throw new Error("Local coordinator must not use the CAD broker");
  };
  const broker: BrokerPort = {
    submit: failBroker,
    get: failBroker,
    cancel: failBroker,
    status: failBroker,
    control: failBroker,
  };
  const dispatch = createMcpDispatcher(
    broker,
    "coordinator-mcp-test",
    createCoordinatorDispatcher({
      "test.echo": (input) => input,
    })
  );
  const result = await dispatch({
    jsonrpc: "2.0",
    id: 9,
    method: "tools/call",
    params: {
      name: "run_coordinator",
      arguments: {
        operationId: "test.echo",
        input: { exact: "same-envelope" },
      },
    },
  });
  assert.ok(result && "result" in result);
  assert.deepEqual(result.result, {
    content: [{ type: "text", text: '{"exact":"same-envelope"}' }],
    structuredContent: { exact: "same-envelope" },
  });
  assert.equal(brokerCalls, 0);
});

test("public MCP coordinator routes exact-target child status through the broker port", async () => {
  const fake = statusBroker({ output: snapshot });
  const clientId = "coordinator-readback-mcp-test";
  const coordinators = createCoordinatorPort({
    broker: fake.broker,
    clientId,
    sourceRoot: process.cwd(),
  });
  const dispatch = createMcpDispatcher(fake.broker, clientId, coordinators);
  const result = await dispatch({
    jsonrpc: "2.0",
    id: 10,
    method: "tools/call",
    params: {
      name: "run_coordinator",
      arguments: {
        operationId: "document.status.readback",
        input: request,
      },
    },
  });
  assert.ok(result && "result" in result);
  const envelope = result.result as Record<string, unknown>;
  const content = envelope["content"];
  assert.ok(Array.isArray(content));
  const text = (content[0] as Record<string, unknown>)["text"];
  assert.equal(typeof text, "string");
  const snapshotResult = JSON.parse(text as string) as Record<string, unknown>;
  const structured = envelope["structuredContent"] as Record<string, unknown>;
  assert.deepEqual(snapshotResult, structured);
  assert.equal(structured["status"], "read");
  assert.equal(structured["requestId"], request.requestId);
  assert.deepEqual(structured["document"], pin);
  assert.deepEqual(structured["snapshot"], snapshot);
  for (const field of ["sourceHash", "nativePayloadHash", "nativeRpcHash"]) {
    assert.match(String(structured[field]), /^[a-f0-9]{64}$/);
  }
  assert.deepEqual(fake.calls, ["get", "submit"]);
  assert.equal(fake.submitted.length, 1);
});

test("document status readback uses a minimal exact-target payload and preserves identity hashes", async () => {
  const fake = statusBroker({ output: snapshot });
  const result = await portFor(fake.broker).read(request);
  assert.deepEqual(result, {
    status: "read",
    requestId: request.requestId,
    document: pin,
    sourceHash: hash(fake.submitted[0]!.code),
    nativePayloadHash: preparePinnedPython(
      fake.submitted[0]!.code,
      fake.submitted[0]!.document,
      fake.submitted[0]!.resultMode,
      fake.submitted[0]!.activateDocument,
      fake.submitted[0]!.documentBinding
    ).wireHash,
    nativeRpcHash: hash(
      JSON.stringify({
        jsonrpc: "2.0",
        id: "native-rpc-id-42",
        method: "tools/call",
        params: {
          name: "execute_python",
          arguments: {
            code: preparePinnedPython(
              fake.submitted[0]!.code,
              fake.submitted[0]!.document,
              fake.submitted[0]!.resultMode,
              fake.submitted[0]!.activateDocument,
              fake.submitted[0]!.documentBinding
            ).code,
            persistent: false,
          },
        },
      })
    ),
    snapshot,
  });
  assert.deepEqual(fake.calls, ["get", "submit"]);

  const executeRequest = fake.submitted[0]!;
  assert.deepEqual(executeRequest.document, pin);
  assert.equal(executeRequest.requestId, request.requestId);
  assert.equal(executeRequest.resultMode, "none");
  assert.equal(executeRequest.activateDocument, false);
  assert.equal(executeRequest.documentBinding, "__swarm_document__");
  assert.match(executeRequest.code, /def _document_readback_status\(\)/);
  assert.match(executeRequest.code, /__swarm_document__/);
  assert.match(executeRequest.code, /doc = __swarm_document__/);
  assert.doesNotMatch(
    executeRequest.code,
    /typing(?:\.cast| import cast)|_document_readback_cast/
  );
  assert.doesNotMatch(
    executeRequest.code,
    /_document_snapshot|_document_data_file|saveAs?\s*\(|\.activate\s*\(|adsk\.fusion/
  );
  assert.throws(
    () =>
      createCadRuntime({
        sourceRoot: process.cwd(),
        methods: [cadMethod],
      }).prepare({
        operation: cadMethod.operation,
        data: { ignored: true },
        document: pin,
        requestId: request.requestId,
      }),
    /document\.status\.readback accepts no inputs/
  );

  const cad = createCadRuntime({
    sourceRoot: process.cwd(),
    methods: [cadMethod],
  });
  const prepared = cad.prepare({
    operation: cadMethod.operation,
    data: {},
    document: pin,
    requestId: request.requestId,
  });
  assert.equal(prepared.sourceHash, hash(executeRequest.code));
});

test("readback payload passes strict Python admission and does not activate or mutate the active document", async () => {
  const cad = createCadRuntime({
    sourceRoot: process.cwd(),
    methods: [cadMethod],
  });
  const prepared = cad.prepare({
    operation: cadMethod.operation,
    data: {},
    document: pin,
    requestId: request.requestId,
  });
  const native = preparePinnedPython(
    prepared.request.code,
    prepared.request.document,
    prepared.request.resultMode,
    prepared.request.activateDocument,
    prepared.request.documentBinding
  );
  assert.match(
    prepared.request.code,
    /__swarm_document__: adsk\.core\.Document/
  );
  assert.match(
    prepared.request.code,
    /if\s+TYPE_CHECKING:\n\s+import\s+adsk\.core\n\s+__swarm_document__:\s*adsk\.core\.Document/
  );
  assert.doesNotMatch(
    prepared.request.code,
    /typing(?:\.cast| import cast)|_document_readback_cast/
  );
  assert.doesNotMatch(
    native.code,
    /typing(?:\.cast| import cast)|_document_readback_cast|activeDocument/
  );
  const admission = createPythonAdmission({
    typingRoot: resolve(process.cwd(), "runtime/python/typing"),
  });
  await admission.check(admission.prepare(native.code));

  const harness = String.raw`
import sys, types
adsk = types.ModuleType("adsk")
adsk.__path__ = []
core = types.ModuleType("adsk.core")
core.DataFile = type("DataFile", (), {})
class Application:
    @staticmethod
    def get():
        return app
core.Application = Application
adsk.core = core
sys.modules.update({"adsk": adsk, "adsk.core": core})

project = types.SimpleNamespace(id="project-42")
folder = types.SimpleNamespace(parentProject=project)
file = types.SimpleNamespace(
    id="file-42", versionNumber=7, isComplete=True, parentFolder=folder
)
class Document:
    def __init__(self, name, creation_id):
        self.name, self.creationId = name, creation_id
        self.isSaved, self.isModified, self.isValid = True, False, True
        self.dataFileReads = self.activateCalls = self.saveCalls = 0
    @property
    def dataFile(self):
        self.dataFileReads += 1
        return file
    def activate(self):
        self.activateCalls += 1
        return True
    def save(self):
        self.saveCalls += 1
    def saveAs(self, *_args):
        self.saveCalls += 1

peer = Document("Other document", "other-creation")
target = Document("Readback Fixture", "creation-42")
documents = [peer, target]
app = types.SimpleNamespace(
    documents=types.SimpleNamespace(count=2, item=lambda index: documents[index]),
    activeDocument=peer,
)
`;
  const execution = spawnSync(
    process.env["PYTHON"] ?? "python3",
    [
      "-I",
      "-S",
      "-B",
      "-c",
      `${harness}\n${native.code}\nassert app.activeDocument is peer\nassert target.dataFileReads == 3\nassert (target.activateCalls, target.saveCalls) == (0, 0)\n`,
    ],
    { encoding: "utf8", timeout: 15_000, maxBuffer: 1024 * 1024 }
  );
  assert.equal(execution.error, undefined, execution.error?.message);
  assert.equal(execution.status, 0, execution.stdout + execution.stderr);
  assert.deepEqual(JSON.parse(execution.stdout), snapshot);
  assert.match(execution.stdout, /"projectId": "project-42"/);
  assert.match(execution.stdout, /"version": 7/);
  assert.match(execution.stdout, /"isComplete": true/);
  assert.doesNotMatch(native.code, /\.activate\s*\(|\.saveAs?\s*\(/);
});

test("readback returns UNKNOWN for mismatched target/hash and never retries", async () => {
  const wrongTarget = statusBroker({
    output: { ...snapshot, creationId: "different-creation" },
  });
  const targetResult = await portFor(wrongTarget.broker).read(request);
  assert.equal(targetResult.status, "unknown");
  assert.deepEqual(wrongTarget.calls, ["get", "submit"]);

  const wrongHash = statusBroker({
    output: snapshot,
    mismatchSourceHash: true,
  });
  const hashResult = await portFor(wrongHash.broker).read(request);
  assert.equal(hashResult.status, "unknown");
  assert.deepEqual(wrongHash.calls, ["get", "submit"]);

  const unresolved = statusBroker({ state: "needs_reconciliation" });
  const unresolvedResult = await portFor(unresolved.broker).read(request);
  assert.equal(unresolvedResult.status, "unknown");
  assert.match(
    unresolvedResult.status === "unknown" ? unresolvedResult.reason : "",
    /no retry/
  );
  assert.deepEqual(unresolved.calls, ["get", "submit"]);
});

test("existing child request is inspected but never replayed; exact saved-file pins are required", async () => {
  const fake = statusBroker({
    existing: {
      id: "old-job",
      requestId: request.requestId,
      state: "succeeded",
      sourceHash: "a".repeat(64),
    },
  });
  const result = await portFor(fake.broker).read(request);
  assert.equal(result.status, "unknown");
  assert.deepEqual(fake.calls, ["get"]);
  assert.equal(fake.submitted.length, 0);

  const fresh = statusBroker({ output: snapshot });
  for (const input of [
    {
      ...request,
      document: { name: pin.name, creationId: pin.creationId },
    },
    { ...request, projectId: undefined },
    { ...request, timeoutMs: 1000 },
    { ...request, document: { ...pin, version: 7 } },
  ])
    await assert.rejects(
      portFor(fresh.broker).read(input),
      /unknown or invalid fields|must be a bounded exact value/
    );
  assert.deepEqual(fresh.calls, []);
});
