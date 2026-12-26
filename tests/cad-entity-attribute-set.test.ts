import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import * as fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFile, spawnSync } from "node:child_process";
import { promisify } from "node:util";
import test from "node:test";
import { createCadRuntime, loadPackagedCadMethodModules } from "../src/cad";
import { cadMethod } from "../src/cad/methods/entity-attribute-set";
import {
  assertRawCadAdmissionRequest,
  createCadAdmissionContext,
} from "../src/cad/admission-context";
import { createCadObservationJournal } from "../src/cad/observed-journal";
import {
  hostOperationRequestId,
  type ExecuteRequest,
  type JobView,
} from "../src/contracts";
import { createBrokerIpcClient } from "../src/ipc/client";
import { listenBrokerIpc } from "../src/ipc/server";
import { createMcpDispatcher } from "../src/mcp/dispatcher";
import { createPythonAdmission } from "../src/python";

const root = process.cwd();
const qualification = JSON.parse(
  fs.readFileSync(
    path.join(
      root,
      "tests/fixtures/cad-entity-attribute-set-qualification.json"
    ),
    "utf8"
  )
) as {
  readonly qualificationStatus: string;
  readonly approved: boolean;
  readonly operation: string;
  readonly document: {
    readonly name: string;
    readonly creationId: string;
  };
  readonly reference: {
    readonly kind: "body";
    readonly token: string;
    readonly name: string;
    readonly component: {
      readonly kind: "component";
      readonly name: "root";
    };
  };
  readonly offlineEvidence: {
    readonly sdkCommit: string;
    readonly strictAdmission: string;
    readonly publicEntryPoints: readonly string[];
    readonly implementedReferencePlans: readonly string[];
    readonly preparedPayloadSha256: string;
  };
  readonly liveEvidence: {
    readonly fusionExecuted: boolean;
    readonly independentReadbackComplete: boolean;
    readonly callerPayloadSha256: string;
    readonly nativePayloadSha256: string;
    readonly rpcPayloadSha256: string;
    readonly hashesMatch: boolean;
  };
  readonly ownedFixture: {
    readonly created: boolean;
    readonly readbackComplete: boolean;
    readonly cleanupComplete: boolean;
    readonly cleanupAllowed: boolean;
  };
  readonly grantBinding: {
    readonly state: string;
    readonly approved: boolean;
    readonly grantDigest: string | null;
  };
};
const document = {
  name: qualification.document.name,
  creationId: qualification.document.creationId,
};
const hash = (value: string): string =>
  createHash("sha256").update(value, "utf8").digest("hex");

const inspectPython = (code: string) => {
  const result = spawnSync(
    "python3",
    [
      "-I",
      "-S",
      "-B",
      "-c",
      [
        "import ast, json, sys",
        "tree = ast.parse(sys.stdin.read())",
        "functions = {node.name: ast.unparse(node) for node in tree.body if isinstance(node, ast.FunctionDef)}",
        "classes = {node.name: [child.name for child in node.body if isinstance(child, ast.FunctionDef)] for node in tree.body if isinstance(node, ast.ClassDef)}",
        "method_functions = sorted(name for name in functions if name.startswith('_attr_') or name.startswith('entity_attribute_set'))",
        "imports = [ast.unparse(node) for node in tree.body if isinstance(node, (ast.Import, ast.ImportFrom))]",
        "print(json.dumps({'methodFunctions': method_functions, 'classes': classes, 'functions': functions, 'imports': imports}))",
      ].join("\n"),
    ],
    { encoding: "utf8", input: code }
  );
  assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`);
  return JSON.parse(result.stdout) as {
    readonly methodFunctions: readonly string[];
    readonly classes: Readonly<Record<string, readonly string[]>>;
    readonly functions: Readonly<Record<string, string>>;
    readonly imports: readonly string[];
  };
};

const runAttributePayloads = (
  codes: readonly string[],
  creationId = document.creationId
) => {
  const harness = [
    "import json, sys, types",
    "class Attribute:",
    "    def __init__(self, name, value): self.name, self.value = name, value",
    "class Attributes:",
    "    def __init__(self): self.values = {}",
    "    def itemByName(self, group, name):",
    "        value = self.values.get((group, name))",
    "        return None if value is None else Attribute(name, value)",
    "    def add(self, group, name, value):",
    "        self.values[(group, name)] = value",
    "        return Attribute(name, value)",
    "class Design:",
    "    @staticmethod",
    "    def cast(value): return value",
    "    def findEntityByToken(self, token):",
    "        return [self.body] if token == self.body.entityToken else []",
    "class Documents:",
    "    count = 1",
    "    def __init__(self, document): self.document = document",
    "    def item(self, index): return self.document",
    "root = types.SimpleNamespace(attributes=Attributes())",
    "body = types.SimpleNamespace(objectType='adsk::fusion::BRepBody', entityToken='offline-body-token', name='Offline body', parentComponent=root, attributes=Attributes())",
    "body.attributes.values[('fmcad.metadata', 'source')] = 'before'",
    "design = Design()",
    "design.rootComponent = root",
    "design.body = body",
    "class Document:",
    "    isValid = True",
    "    name = 'Attribute-set offline fixture'",
    "    creationId = 'attribute-set-offline-creation'",
    "    allDocumentReferences = types.SimpleNamespace(count=1)",
    "    def __init__(self): self.products = types.SimpleNamespace(itemByProductType=lambda kind: design)",
    "doc = Document()",
    "design.parentDocument = doc",
    "class Application:",
    "    @staticmethod",
    "    def get(): return app",
    "core = types.ModuleType('adsk.core')",
    "core.Application = Application",
    "fusion = types.ModuleType('adsk.fusion')",
    "fusion.Design = Design",
    "adsk = types.ModuleType('adsk')",
    "adsk.__path__ = []",
    "adsk.core, adsk.fusion = core, fusion",
    "sys.modules.update({'adsk': adsk, 'adsk.core': core, 'adsk.fusion': fusion})",
    "app = types.SimpleNamespace(documents=Documents(doc))",
    "payload = json.loads(sys.stdin.read())",
    "doc.creationId = payload['creationId']",
    "for code in payload['codes']:",
    "    try: exec(code, globals())",
    "    except Exception as error: print(json.dumps({'errorType': type(error).__name__, 'error': str(error)}))",
    "print(json.dumps({'storedBody': body.attributes.values.get(('fmcad.metadata', 'source')), 'storedRoot': root.attributes.values.get(('fmcad.metadata', 'source'))}))",
  ].join("\n");
  const result = spawnSync(
    process.env["FMCAD_PYTHON"] ?? "python3",
    ["-I", "-S", "-B", "-c", harness],
    { encoding: "utf8", input: JSON.stringify({ codes, creationId }) }
  );
  assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`);
  return result.stdout
    .trim()
    .split("\n")
    .map((line) => JSON.parse(line));
};

test("body-token set compiles an exact method-owned payload", () => {
  const runtime = createCadRuntime({ sourceRoot: root, methods: [cadMethod] });
  const prepared = runtime.prepare({
    operation: "entity.attribute.set",
    document,
    requestId: "attribute-set-offline-body-token",
    data: {
      ref: {
        ...qualification.reference,
      },
      group: "fmcad.metadata",
      name: "source",
      value: "offline fixture",
    },
  });
  const code = prepared.request.code;

  assert.equal(prepared.operation, "entity.attribute.set");
  assert.equal(prepared.request.resultMode, "none");
  assert.equal(prepared.sourceHash, prepared.artifact.sha256);
  assert.match(
    code,
    /result = entity_attribute_set_body_token\(doc, design, data\)/
  );
  assert.match(code, /def entity_attribute_set_body_token\(/);
  assert.match(code, /attributes\.itemByName\(group, name\)/);
  assert.match(code, /attributes\.add\(group, name, value\)/);
  assert.match(code, /_attr_assert_identity\(doc, design,/);
  assert.match(code, /"previousValue": previous_value/);
  assert.match(code, /"resourceIdentity": resource_identity/);
  assert.doesNotMatch(
    code,
    /_CadQueryContext|_entity_resolve_reference|entity_attribute_get|itemsByGroup|CAD_HANDLERS|fmcad\.adapters/
  );

  const parsed = inspectPython(code);
  assert.deepEqual(parsed.methodFunctions, [
    "_attr_assert_identity",
    "_attr_body_by_token",
    "_attr_check",
    "_attr_data",
    "_attr_entity",
    "_attr_store",
    "_attr_write",
    "entity_attribute_set_body_token",
  ]);
  assert.deepEqual(parsed.classes["_AttributeCollection"], [
    "itemByName",
    "add",
  ]);
  assert.equal(parsed.classes["_CadQueryContext"], undefined);
  assert.equal(parsed.classes["CadContext"], undefined);
  assert.match(parsed.functions["_attr_check"]!, /group\.strip\(\)/);
  assert.match(parsed.functions["_attr_check"]!, /name\.strip\(\)/);
  assert.match(
    parsed.functions["_attr_check"]!,
    /not isinstance\(value, str\)/
  );
  assert.match(
    parsed.functions["_attr_body_by_token"]!,
    /findEntityByToken\(token\)/
  );
  assert.match(
    parsed.functions["_attr_body_by_token"]!,
    /body\.parentComponent/
  );
  assert.doesNotMatch(
    parsed.functions["_attr_body_by_token"]!,
    /bRepBodies|\.faces|\.edges|query|occurrence/
  );
  assert.doesNotMatch(
    parsed.functions["_attr_write"]!,
    /\b(?:itemByName|itemsByGroup)\s*\(|\.add\s*\(/
  );
  assert.doesNotMatch(code, /_CadQueryContext|_cad_entity_query|itemsByGroup/);
  assert.doesNotMatch(parsed.imports.join("\n"), /collections|itertools|math/);
  assert.equal(
    parsed.imports.filter((entry) => entry === "import json").length,
    1
  );
});

test("root-component set compiles only the root handler closure", () => {
  const runtime = createCadRuntime({ sourceRoot: root, methods: [cadMethod] });
  const prepared = runtime.prepare({
    operation: "entity.attribute.set",
    document,
    requestId: "attribute-set-offline-root",
    data: {
      ref: { kind: "component", name: "root" },
      group: "fmcad.metadata",
      name: "source",
      value: "offline fixture",
    },
  });
  const code = prepared.request.code;

  assert.match(
    code,
    /result = entity_attribute_set_component_root\(doc, design, data\)/
  );
  assert.doesNotMatch(
    code,
    /entity_attribute_set_body_token|_attr_body_by_token/
  );
  const parsed = inspectPython(code);
  assert.deepEqual(parsed.methodFunctions, [
    "_attr_assert_identity",
    "_attr_check",
    "_attr_data",
    "_attr_entity",
    "_attr_store",
    "_attr_write",
    "entity_attribute_set_component_root",
  ]);
  assert.deepEqual(parsed.classes["_AttributeCollection"], [
    "itemByName",
    "add",
  ]);
});

test("body-token set preserves previous value and idempotence in an offline Fusion fixture", () => {
  const runtime = createCadRuntime({ sourceRoot: root, methods: [cadMethod] });
  const bodyInput = (value: string, requestId: string) =>
    runtime.prepare({
      operation: "entity.attribute.set",
      document,
      requestId,
      data: {
        ref: {
          ...qualification.reference,
        },
        group: "fmcad.metadata",
        name: "source",
        value,
      },
    });
  const [first, repeated, stored] = runAttributePayloads([
    bodyInput("after", "attribute-set-offline-write").request.code,
    bodyInput("after", "attribute-set-offline-repeat").request.code,
  ]);

  assert.equal(first["previousValue"], "before");
  assert.equal(first["changed"], true);
  assert.equal(first["operation"], "entity.attribute.set");
  assert.equal(first["status"], "pass");
  assert.equal(first["success"], true);
  assert.deepEqual(first["resourceIdentity"], {
    token: "offline-body-token",
    kind: "body",
    name: "Offline body",
    component: { kind: "component", name: "root" },
  });
  assert.deepEqual(first["affected"], [
    {
      ref: first["resourceIdentity"],
      group: "fmcad.metadata",
      name: "source",
      before: "before",
      after: "after",
    },
  ]);
  assert.equal(repeated["previousValue"], "after");
  assert.equal(repeated["changed"], false);
  assert.equal(stored["storedBody"], "after");
});

test("root-component set writes to the exact root component and returns root identity", () => {
  const runtime = createCadRuntime({ sourceRoot: root, methods: [cadMethod] });
  const prepared = runtime.prepare({
    operation: "entity.attribute.set",
    document,
    requestId: "attribute-set-offline-root-write",
    data: {
      ref: { kind: "component", name: "root" },
      group: "fmcad.metadata",
      name: "source",
      value: "root fixture",
    },
  });
  const [result, stored] = runAttributePayloads([prepared.request.code]);

  assert.deepEqual(result["resourceIdentity"], {
    kind: "component",
    name: "root",
  });
  assert.equal(result["previousValue"], null);
  assert.equal(result["changed"], true);
  assert.deepEqual(result["frame"], {
    space: "component",
    component: { kind: "component", name: "root" },
  });
  assert.equal(stored["storedRoot"], "root fixture");
});

test("invalid value is rejected before the offline target is changed", () => {
  const runtime = createCadRuntime({ sourceRoot: root, methods: [cadMethod] });
  const prepared = runtime.prepare({
    operation: "entity.attribute.set",
    document,
    requestId: "attribute-set-offline-invalid-value",
    data: {
      ref: qualification.reference,
      group: "fmcad.metadata",
      name: "source",
      value: 7,
    },
  });
  const [rejection, stored] = runAttributePayloads([prepared.request.code]);

  assert.equal(rejection["errorType"], "ValueError");
  assert.equal(rejection["error"], "value must be a string");
  assert.equal(stored["storedBody"], "before");
});

test("changed pinned document identity is rejected before the offline target is changed", () => {
  const runtime = createCadRuntime({ sourceRoot: root, methods: [cadMethod] });
  const prepared = runtime.prepare({
    operation: "entity.attribute.set",
    document,
    requestId: "attribute-set-offline-stale-document",
    data: {
      ref: qualification.reference,
      group: "fmcad.metadata",
      name: "source",
      value: "must not be stored",
    },
  });
  const [rejection, stored] = runAttributePayloads(
    [prepared.request.code],
    "changed-document-identity"
  );

  assert.equal(rejection["errorType"], "ValueError");
  assert.match(rejection["error"] as string, /doc-id mismatch/);
  assert.equal(stored["storedBody"], "before");
});

test("unresolved body token is rejected before the offline target is changed", () => {
  const runtime = createCadRuntime({ sourceRoot: root, methods: [cadMethod] });
  const prepared = runtime.prepare({
    operation: "entity.attribute.set",
    document,
    requestId: "attribute-set-offline-unresolved-token",
    data: {
      ref: { ...qualification.reference, token: "missing-body-token" },
      group: "fmcad.metadata",
      name: "source",
      value: "must not be stored",
    },
  });
  const [rejection, stored] = runAttributePayloads([prepared.request.code]);

  assert.equal(rejection["errorType"], "ValueError");
  assert.match(rejection["error"] as string, /expected one match, found 0/);
  assert.equal(stored["storedBody"], "before");
});

test("qualification fixture cannot imply live execution or grant", () => {
  assert.equal(qualification.qualificationStatus, "NOT_QUALIFIED");
  assert.equal(qualification.approved, false);
  assert.equal(qualification.operation, "entity.attribute.set");
  assert.equal(
    qualification.offlineEvidence.sdkCommit,
    "07814d19ac63bb3ff0d55e3d35517cf3a71bad8c"
  );
  assert.equal(qualification.offlineEvidence.strictAdmission, "PASS");
  assert.deepEqual(qualification.offlineEvidence.publicEntryPoints, [
    "CLI",
    "MCP",
  ]);
  assert.deepEqual(qualification.offlineEvidence.implementedReferencePlans, [
    "body-token-with-root-component",
    "root-component",
  ]);
  assert.equal(
    qualification.offlineEvidence.preparedPayloadSha256,
    "bd8f93452b8bc02aa4c10866ee35aa5b517473d4d8b444484bb0c4440c7b5cc0"
  );
  const runtime = createCadRuntime({ sourceRoot: root, methods: [cadMethod] });
  const prepared = runtime.prepare({
    operation: qualification.operation,
    document,
    requestId: "attribute-set-offline-body-token",
    data: {
      ref: qualification.reference,
      group: "fmcad.metadata",
      name: "source",
      value: "offline fixture",
    },
  });
  assert.equal(
    prepared.sourceHash,
    qualification.offlineEvidence.preparedPayloadSha256
  );
  assert.deepEqual(qualification.liveEvidence, {
    fusionExecuted: false,
    independentReadbackComplete: false,
    callerPayloadSha256: "PENDING",
    nativePayloadSha256: "PENDING",
    rpcPayloadSha256: "PENDING",
    hashesMatch: false,
  });
  assert.deepEqual(qualification.ownedFixture, {
    created: false,
    readbackComplete: false,
    cleanupComplete: false,
    cleanupAllowed: false,
    cleanupGuards: [
      "owned",
      "exact name",
      "exact creationId",
      "fileId is null",
      "saved is false",
    ],
  });
  assert.deepEqual(qualification.grantBinding, {
    state: "PENDING",
    approved: false,
    grantDigest: null,
  });
});

test("packaged public registry exposes entity.attribute.set once", () => {
  const methods = loadPackagedCadMethodModules().filter(
    ({ operation }) => operation === qualification.operation
  );
  assert.equal(methods.length, 1);
});

test("public MCP and CLI paths submit the same exact offline CAD payload", async () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "attribute-set-"));
  const requests: ExecuteRequest[] = [];
  const runtime = createCadRuntime({
    sourceRoot: root,
    methods: [cadMethod],
    detachTypeCheckSources: true,
  });
  const input = {
    requestId: "attribute-set-public-offline",
    operation: qualification.operation,
    document,
    data: {
      ref: qualification.reference,
      group: "fmcad.metadata",
      name: "source",
      value: "offline fixture",
    },
  };
  const authority = createCadAdmissionContext({
    buildId: hash("attribute-set-public-offline-build"),
    journal: createCadObservationJournal(path.join(directory, "context")),
    compile: runtime.prepare,
    assertOwner: () => {},
    broker: {
      submit: async (_clientId, request): Promise<JobView> => {
        requests.push(request);
        return {
          id: `job-${requests.length}`,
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
          instanceId: "attribute-set-offline",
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
    const operationFile = path.join(directory, "operation.json");
    fs.writeFileSync(operationFile, JSON.stringify(input));
    const cli = await promisify(execFile)(
      process.execPath,
      [
        path.resolve(root, "dist/cli/index.js"),
        "cad",
        operationFile,
        "--directory",
        directory,
      ],
      { encoding: "utf8", timeout: 8000 }
    );
    assert.equal(cli.stderr, "");
    assert.equal(requests.length, 1);

    const unexpected = async (): Promise<never> =>
      assert.fail("Source-free MCP must only use the operation port");
    const client = createBrokerIpcClient(endpoint);
    const dispatch = createMcpDispatcher(
      {
        submit: unexpected,
        get: unexpected,
        cancel: unexpected,
        status: unexpected,
        control: unexpected,
      },
      "attribute-set-mcp",
      { execute: unexpected },
      client
    );
    const response = await dispatch({
      jsonrpc: "2.0",
      id: 1,
      method: "tools/call",
      params: { name: "execute_cad", arguments: input },
    });
    assert.equal(requests.length, 2);

    const expectedPayload = runtime.prepare(input);
    assert.equal(requests[0]!.code, expectedPayload.request.code);
    assert.equal(requests[1]!.code, expectedPayload.request.code);
    assert.equal(hash(requests[0]!.code), expectedPayload.sourceHash);
    assert.equal(hash(requests[1]!.code), expectedPayload.sourceHash);
    assert.deepEqual(JSON.parse(cli.stdout), {
      id: "job-1",
      requestId: hostOperationRequestId(
        `fs-cli:${process.getuid?.() ?? "local"}`,
        input.requestId
      ),
      state: "queued",
      sourceHash: expectedPayload.sourceHash,
    });
    assert.deepEqual(response, {
      jsonrpc: "2.0",
      id: 1,
      result: {
        content: [
          {
            type: "text",
            text: JSON.stringify({
              id: "job-2",
              requestId: hostOperationRequestId(
                "attribute-set-mcp",
                input.requestId
              ),
              state: "queued",
              sourceHash: expectedPayload.sourceHash,
            }),
          },
        ],
        structuredContent: {
          id: "job-2",
          requestId: hostOperationRequestId(
            "attribute-set-mcp",
            input.requestId
          ),
          state: "queued",
          sourceHash: expectedPayload.sourceHash,
        },
      },
    });
  } finally {
    await server.close();
    fs.rmSync(directory, { recursive: true });
  }
});

test("body and root prepared payloads pass strict SDK admission", async () => {
  const runtime = createCadRuntime({ sourceRoot: root, methods: [cadMethod] });
  const prepared = [
    runtime.prepare({
      operation: "entity.attribute.set",
      document,
      requestId: "attribute-set-admission-body",
      data: {
        ref: qualification.reference,
        group: "fmcad.metadata",
        name: "source",
        value: "offline fixture",
      },
    }),
    runtime.prepare({
      operation: "entity.attribute.set",
      document,
      requestId: "attribute-set-admission-root",
      data: {
        ref: { kind: "component", name: "root" },
        group: "fmcad.metadata",
        name: "source",
        value: "offline fixture",
      },
    }),
  ];
  const admission = createPythonAdmission({
    typingRoot: path.resolve(root, "runtime/python/typing"),
  });

  for (const candidate of prepared)
    await admission.check(admission.prepare(candidate.request.code));
});

test("unsupported aliases and unresolved body references fail closed before payload build", () => {
  const runtime = createCadRuntime({ sourceRoot: root, methods: [cadMethod] });
  for (const ref of [
    { kind: "body", name: "Offline body" },
    { kind: "body", token: "offline-body-token" },
    { query: { kind: "body", name: "Offline body" } },
    {
      kind: "body",
      token: "offline-body-token",
      component: { kind: "component", name: "other" },
    },
    { kind: "body", token: "offline-body-token", name: 7 },
  ]) {
    assert.throws(
      () =>
        runtime.prepare({
          operation: "entity.attribute.set",
          document,
          requestId: "attribute-set-offline-reject",
          data: {
            ref,
            group: "fmcad.metadata",
            name: "source",
            value: "must not be stored",
          },
        }),
      /No exact entity\.attribute\.set payload plan for this reference/
    );
  }
});
