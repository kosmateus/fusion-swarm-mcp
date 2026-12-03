import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import test from "node:test";
import type {
  BrokerPort,
  ExecuteRequest,
  JobView,
  JsonValue,
} from "../src/contracts";
import { createCadRuntime } from "../src/cad/compiler";
import { cadMethod } from "../src/cad/methods/atomic-holder-status";
import { createAtomicHolderStatusPort } from "../src/composition/atomic-holder-status";
import { decodeAtomicHolderStatusRequest } from "../src/coordinators/atomic-holder-status";
import { createPythonAdmission } from "../src/python";
import { preparePinnedPython } from "../src/runtime/python";

const sourceRoot = process.cwd();
const statusTimeoutMs = 30_000;
const document = {
  name: "Assembly",
  creationId: "creation-42",
  fileId: "file-42",
} as const;
const identity = {
  commandId: "fmcad_atomic_" + "a".repeat(32),
  runId: "run-42",
  requestHash: "b".repeat(64),
  backend: "addin" as const,
  sessionNonce: "c".repeat(32),
  documentIdentity: {
    expected: { ...document },
    resolved: { ...document },
    assertionsOnly: false,
  },
};
const request = {
  requestId: "atomic-status-child-42",
  document,
  identity,
};

const hash = (value: string): string =>
  createHash("sha256").update(value, "utf8").digest("hex");

const jsonObject = (
  value: JsonValue
): value is { readonly [key: string]: JsonValue } =>
  value !== null && typeof value === "object" && !Array.isArray(value);

const rpcHash = (id: string, code: string): string =>
  hash(
    JSON.stringify({
      jsonrpc: "2.0",
      id,
      method: "tools/call",
      params: {
        name: "execute_python",
        arguments: { code, persistent: false },
      },
    })
  );

const pythonHarness = String.raw`
import json
import sys
import types

input_value = json.load(sys.stdin)
adsk = types.ModuleType("adsk")
adsk.__path__ = []
core = types.ModuleType("adsk.core")
core.DataFile = type("DataFile", (), {})

class Document:
    def __init__(self, value):
        self.name = value["name"]
        self.creationId = value["creationId"]
        self.isValid = True
        self.dataFile = types.SimpleNamespace(id=value["fileId"])

class Documents:
    def __init__(self, values):
        self.values = values
        self.count = len(values)
    def item(self, index):
        return self.values[index]

document = Document(input_value["document"])
definition_data = input_value.get("definition")
definition = None if definition_data is None else types.SimpleNamespace(
    id=definition_data["id"],
    isNative=definition_data["isNative"],
    isValid=definition_data["isValid"],
)

class Definitions:
    def itemById(self, identifier):
        if definition is not None and definition.id == identifier:
            return definition
        return None

app = types.SimpleNamespace(
    documents=Documents([document]),
    userInterface=types.SimpleNamespace(
        activeCommand=input_value.get("activeCommand", ""),
        commandDefinitions=Definitions(),
    ),
)

class Application:
    @staticmethod
    def get():
        return app

core.Application = Application
adsk.core = core
sys.modules.update({"adsk": adsk, "adsk.core": core})

holder = input_value.get("holder")
if holder is not None:
    sys.modules["_fmcad_" + input_value["commandId"]] = types.SimpleNamespace(
        identity=holder["identity"],
        state=holder["state"],
        definitionId=holder["definitionId"],
    )

exec(compile(input_value["code"], "<atomic-holder-status-test>", "exec"), {})
`;

const runPython = (options: {
  readonly code: string;
  readonly holder?: {
    readonly identity: unknown;
    readonly state: unknown;
    readonly definitionId: string;
  };
  readonly definition?: {
    readonly id: string;
    readonly isNative: boolean;
    readonly isValid: boolean;
  };
  readonly activeCommand?: string;
  readonly commandId?: string;
}) => {
  const result = spawnSync("python3", ["-I", "-S", "-B", "-c", pythonHarness], {
    encoding: "utf8",
    input: JSON.stringify({
      document,
      commandId: options.commandId ?? identity.commandId,
      ...options,
    }),
  });
  assert.equal(result.error, undefined);
  assert.equal(result.status, 0, result.stderr);
  return JSON.parse(result.stdout.trim()) as Record<string, unknown>;
};

const expectedNativeIdentity = {
  ...identity,
  resolvedIdentity: identity.documentIdentity.resolved,
};

const holder = (
  changes: {
    readonly identity?: Record<string, unknown>;
    readonly state?: Record<string, unknown>;
  } = {}
) => ({
  identity: changes.identity ?? expectedNativeIdentity,
  state: {
    status: "completed",
    accepted: true,
    completed: true,
    destroyed: true,
    cleanupCompleted: false,
    definitionDeleted: false,
    outcome: "committed",
    ...(changes.state ?? {}),
  },
  definitionId: identity.commandId,
});

const createBroker = (
  options: {
    readonly holder?: ReturnType<typeof holder>;
    readonly definition?: {
      readonly id: string;
      readonly isNative: boolean;
      readonly isValid: boolean;
    };
    readonly submitJob?: Partial<JobView>;
    readonly getAfterSubmit?: (job: JobView) => JobView;
    readonly getError?: Error & { code?: string };
    readonly submitError?: Error;
  } = {}
) => {
  const calls: string[] = [];
  const submitted: ExecuteRequest[] = [];
  const nativePayloads: ReturnType<typeof preparePinnedPython>[] = [];
  let job: JobView | undefined;
  const broker: BrokerPort = {
    submit: async (_clientId, submittedRequest) => {
      calls.push("submit");
      submitted.push(submittedRequest);
      if (options.submitError) throw options.submitError;
      const native = preparePinnedPython(
        submittedRequest.code,
        submittedRequest.document,
        submittedRequest.resultMode,
        submittedRequest.activateDocument,
        submittedRequest.documentBinding
      );
      nativePayloads.push(native);
      const stdout = runPython({
        code: native.code,
        ...(options.holder === undefined ? {} : { holder: options.holder }),
        ...(options.definition === undefined
          ? {}
          : { definition: options.definition }),
      });
      job = {
        id: "atomic-status-job-42",
        requestId: submittedRequest.requestId,
        state: "succeeded",
        sourceHash: hash(submittedRequest.code),
        result: { stdout: JSON.stringify(stdout) },
        ...options.submitJob,
      };
      return job;
    },
    get: async (_clientId, requestId) => {
      calls.push("get");
      if (!job) {
        if (options.getError) throw options.getError;
        throw Object.assign(new Error("not found"), { code: "JOB_NOT_FOUND" });
      }
      if (job.requestId !== requestId) throw new Error("unexpected request id");
      return options.getAfterSubmit?.(job) ?? job;
    },
    cancel: async () => {
      calls.push("cancel");
      throw new Error("atomic status must not cancel a child");
    },
    status: async () => {
      calls.push("status");
      throw new Error("atomic status must not inspect or recover broker state");
    },
    control: async () => {
      calls.push("control");
      throw new Error("atomic status must not change broker control state");
    },
  };
  return { broker, calls, submitted, nativePayloads };
};

const createPort = (
  broker: BrokerPort,
  options: {
    readonly now?: () => number;
    readonly sleep?: (ms: number) => Promise<void>;
  } = {}
) =>
  createAtomicHolderStatusPort({
    broker,
    clientId: "atomic-holder-status-test",
    sourceRoot,
    ...options,
  });

test("atomic holder status strictly binds the request to its resolved document and v1 holder identity", () => {
  assert.deepEqual(decodeAtomicHolderStatusRequest(request), request);
  assert.throws(
    () =>
      decodeAtomicHolderStatusRequest({
        ...request,
        document: { ...document, creationId: "other-creation" },
      }),
    /exactly match the resolved holder document/
  );
  assert.throws(
    () =>
      decodeAtomicHolderStatusRequest({
        ...request,
        identity: { ...identity, backend: "legacy" },
      }),
    /pinned v1 identity/
  );
  assert.throws(
    () =>
      decodeAtomicHolderStatusRequest({
        ...request,
        document: { ...document, version: 3 },
      }),
    /cannot pin a file version/
  );
});

test("prepared caller and Native payload select only the historical read-only atomic status closure", async () => {
  const source = fs.readFileSync(
    path.join(sourceRoot, "src/cad/methods/atomic-holder-status.py"),
    "utf8"
  );
  assert.equal(
    hash(source),
    "cb70e453f8e05df328085bcd6ec4920c9ba7dfc6088805acb7ae967bf9cae4e6"
  );

  const prepared = createCadRuntime({
    sourceRoot,
    methods: [cadMethod],
  }).prepare({
    operation: cadMethod.operation,
    data: identity,
    document,
    requestId: request.requestId,
  });
  const native = preparePinnedPython(
    prepared.request.code,
    prepared.request.document,
    prepared.request.resultMode,
    prepared.request.activateDocument,
    prepared.request.documentBinding
  );

  const ast = spawnSync(
    "python3",
    [
      "-I",
      "-S",
      "-B",
      "-c",
      [
        "import ast, json, sys",
        "tree = ast.parse(sys.stdin.read())",
        "functions = [node.name for node in tree.body if isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef))]",
        "classes = {node.name: [item.name for item in node.body if isinstance(item, (ast.FunctionDef, ast.AsyncFunctionDef))] for node in tree.body if isinstance(node, ast.ClassDef)}",
        "imports = []",
        "aliases = []",
        "for node in tree.body:",
        "    if isinstance(node, ast.Import):",
        "        imports.extend('import ' + item.name + (' as ' + item.asname if item.asname else '') for item in node.names)",
        "    elif isinstance(node, ast.ImportFrom):",
        "        imports.extend('from ' + node.module + ' import ' + item.name + (' as ' + item.asname if item.asname else '') for item in node.names)",
        "    elif isinstance(node, ast.AnnAssign) and isinstance(node.target, ast.Name):",
        "        aliases.append(node.target.id)",
        "json.dump({'functions': functions, 'classes': classes, 'imports': sorted(imports), 'aliases': aliases}, sys.stdout)",
      ].join("\n"),
    ],
    { encoding: "utf8", input: prepared.request.code }
  );
  assert.equal(ast.error, undefined);
  assert.equal(ast.status, 0, ast.stderr);
  assert.deepEqual(JSON.parse(ast.stdout), {
    functions: [
      "_atomic_status_object",
      "_atomic_status_string",
      "_atomic_status_document_identity",
      "_atomic_status_resolve",
      "atomic_status_readonly",
    ],
    classes: {
      _AtomicStatusHolder: ["identity", "state", "definitionId"],
      _AtomicStatusDataFile: ["id"],
      _AtomicStatusDocument: ["name", "creationId", "dataFile", "isValid"],
      _AtomicStatusDocuments: ["count", "item"],
      _AtomicStatusDefinition: ["id", "isNative", "isValid"],
      _AtomicStatusDefinitions: ["itemById"],
      _AtomicStatusUi: ["activeCommand", "commandDefinitions"],
      AtomicStatusApplication: ["documents", "userInterface"],
      _AtomicStatusResolution: [],
    },
    imports: [
      "from collections.abc import Mapping as _AtomicStatusMapping",
      "from typing import NamedTuple as _AtomicStatusNamedTuple",
      "from typing import Protocol as _AtomicStatusProtocol",
      "from typing import TypeAlias as _AtomicStatusTypeAlias",
      "from typing import Union as _AtomicStatusUnion",
      "from typing import cast as _atomic_status_cast",
      "import adsk.core",
      "import json",
      "import re as _atomic_status_re",
      "import sys as _atomic_status_sys",
    ],
    aliases: ["AtomicStatusJson", "AtomicStatusObject"],
  });
  assert.match(prepared.request.code, /def atomic_status_readonly\(/);
  assert.match(
    prepared.request.code,
    /args\.get\('operation'\).*atomic_status/
  );
  assert.match(prepared.request.code, /documentIdentity/);
  assert.doesNotMatch(
    prepared.request.code,
    /atomic_finalize|atomic_observe|_atomic_transaction|_atomic_status_dispatch|_AtomicStatusSequence|isinstance\(collection|addCommand|\.execute\s*\(/
  );
  assert.equal(prepared.request.activateDocument, false);
  assert.equal(prepared.request.documentBinding, undefined);
  assert.doesNotMatch(native.code, /activeDocument|\.activate\s*\(/);
  assert.match(native.code, /_swarm_assert_target\(\)/);
  assert.ok(native.code.includes(JSON.stringify(prepared.request.code)));

  const admission = createPythonAdmission({
    typingRoot: path.resolve(sourceRoot, "runtime/python/typing"),
  });
  await admission.check(admission.prepare(native.code));
});

test("read-only holder status returns bound identity and caller/Native/RPC hashes", async () => {
  const fake = createBroker({
    holder: holder(),
    definition: {
      id: identity.commandId,
      isNative: false,
      isValid: true,
    },
  });
  const port = createPort(fake.broker);
  const result = await port.read(request);
  assert.equal(result.status, "observed", JSON.stringify(result));
  if (result.status !== "observed") return;
  assert.ok(jsonObject(result.observation));
  assert.equal(result.observation["status"], "completed");
  assert.deepEqual(result.observation["identity"], expectedNativeIdentity);
  assert.equal(result.observation["idle"], true);
  assert.equal(result.sourceHash, hash(fake.submitted[0]!.code));
  assert.equal(result.nativePayloadHash, hash(fake.nativePayloads[0]!.code));
  assert.equal(
    result.nativeRpcHash,
    rpcHash("atomic-status-job-42", fake.nativePayloads[0]!.code)
  );
  assert.deepEqual(fake.calls, ["get", "submit"]);
  assert.equal(fake.submitted.length, 1);
  assert.deepEqual(fake.submitted[0]!.document, document);
  assert.equal(fake.submitted[0]!.requestId, request.requestId);
  assert.equal(fake.submitted[0]!.activateDocument, false);
  assert.equal(fake.submitted[0]!.resultMode, "none");
});

test("missing and mismatched atomic holders remain unavailable or identity-mismatched", async () => {
  const missing = createBroker();
  const missingResult = await createPort(missing.broker).read(request);
  assert.equal(
    missingResult.status,
    "unavailable",
    JSON.stringify(missingResult)
  );
  if (
    missingResult.status === "unavailable" &&
    jsonObject(missingResult.observation)
  )
    assert.equal(missingResult.observation["status"], "unavailable");

  const wrongIdentity = {
    ...expectedNativeIdentity,
    requestHash: "d".repeat(64),
  };
  const mismatched = createBroker({
    holder: holder({ identity: wrongIdentity }),
  });
  const mismatchResult = await createPort(mismatched.broker).read(request);
  assert.equal(mismatchResult.status, "identity_mismatch");
  if (
    mismatchResult.status === "identity_mismatch" &&
    jsonObject(mismatchResult.observation)
  )
    assert.equal(mismatchResult.observation["status"], "identity_mismatch");
});

test("a known existing child is never replayed or reused", async () => {
  let submitCount = 0;
  const broker: BrokerPort = {
    submit: async () => {
      submitCount++;
      throw new Error("must not submit an existing request");
    },
    get: async () => ({
      id: "old-job",
      requestId: request.requestId,
      state: "succeeded",
      sourceHash: "e".repeat(64),
    }),
    cancel: async () => {
      throw new Error("must not cancel");
    },
    status: async () => {
      throw new Error("must not inspect broker state");
    },
    control: async () => {
      throw new Error("must not change broker state");
    },
  };
  const result = await createPort(broker).read(request);
  assert.equal(result.status, "unknown");
  assert.equal(submitCount, 0);
});

test("lookup and uncertain submit failures do not produce a second child request", async () => {
  const lookupFailure = createBroker({
    getError: Object.assign(new Error("storage failure"), {
      code: "STORAGE_UNAVAILABLE",
    }),
  });
  const lookupResult = await createPort(lookupFailure.broker).read(request);
  assert.equal(lookupResult.status, "unknown");
  assert.deepEqual(lookupFailure.calls, ["get"]);

  const submitFailure = createBroker({
    submitError: new Error("submission response lost"),
  });
  const submitResult = await createPort(submitFailure.broker).read(request);
  assert.equal(submitResult.status, "unknown");
  assert.deepEqual(submitFailure.calls, ["get", "submit"]);
});

test("changed child bindings and post-submit lookup failures remain unknown", async () => {
  const changedSource = createBroker({
    submitJob: { sourceHash: "e".repeat(64) },
  });
  const sourceResult = await createPort(changedSource.broker).read(request);
  assert.equal(sourceResult.status, "unknown");
  assert.deepEqual(changedSource.calls, ["get", "submit"]);

  const lostLookup = createBroker({
    submitJob: { state: "running" },
    getAfterSubmit: () => {
      throw new Error("status lookup unavailable");
    },
  });
  const lookupResult = await createPort(lostLookup.broker).read(request);
  assert.equal(lookupResult.status, "unknown");
  assert.deepEqual(lostLookup.calls, ["get", "submit", "get"]);
});

test("an uncertain queued child times out without cancel, replay, or broker recovery", async () => {
  let time = 0;
  let submitCount = 0;
  let getCount = 0;
  const queued: JobView = {
    id: "queued-atomic-status-job",
    requestId: request.requestId,
    state: "queued",
    sourceHash: "f".repeat(64),
  };
  const broker: BrokerPort = {
    submit: async (_clientId, submitted) => {
      submitCount++;
      const sourceHash = hash(submitted.code);
      return { ...queued, sourceHash };
    },
    get: async () => {
      getCount++;
      if (getCount === 1)
        throw Object.assign(new Error("not found"), {
          code: "JOB_NOT_FOUND",
        });
      const sourceHash = hash(
        createCadRuntime({ sourceRoot, methods: [cadMethod] }).prepare({
          operation: cadMethod.operation,
          data: identity,
          document,
          requestId: request.requestId,
        }).request.code
      );
      return { ...queued, sourceHash };
    },
    cancel: async () => {
      throw new Error("must not cancel");
    },
    status: async () => {
      throw new Error("must not inspect or recover");
    },
    control: async () => {
      throw new Error("must not control the broker");
    },
  };
  const result = await createPort(broker, {
    now: () => time,
    sleep: async () => {
      time = statusTimeoutMs;
    },
  }).read(request);
  assert.equal(result.status, "unknown");
  assert.equal(submitCount, 1);
  assert.equal(getCount, 2);
});
