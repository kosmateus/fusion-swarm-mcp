import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { resolve } from "node:path";
import test from "node:test";
import { cadMethod } from "../src/cad/methods/marking-check";
import type {
  DocumentPin,
  JsonValue,
  OperationRequest,
} from "../src/contracts";
import { createMcpDispatcher } from "../src/mcp/dispatcher";
import { createNativeMcpClient } from "../src/native/mcp-client";
import { createCadRuntime } from "../src/cad/compiler";
import { preparePinnedPython } from "../src/runtime/python";
import type { Response, Server } from "../src/transport/contracts";
import { createPythonAdmission } from "../src/python";

const sourceRoot = resolve(__dirname, "../..");
const fixture = JSON.parse(
  readFileSync(
    resolve(sourceRoot, "tests/fixtures/marking-check-qualification.json"),
    "utf8"
  )
) as QualificationFixture;
const runtime = createCadRuntime({ sourceRoot, methods: [cadMethod] });
const hash = (value: string): string =>
  createHash("sha256").update(value, "utf8").digest("hex");

interface QualificationCase {
  readonly id: string;
  readonly sourceProfile: string;
  readonly input: JsonValue;
  readonly expected: {
    readonly status: string;
    readonly violationKinds: readonly string[];
    readonly unevaluableMarkIds: readonly string[];
    readonly topLevelPassed: boolean;
  };
  readonly wrapperIncludes: readonly string[];
  readonly wrapperExcludes: readonly string[];
}

interface SourceProfile {
  readonly functions: readonly string[];
  readonly classes: readonly string[];
  readonly classMethods: Readonly<Record<string, readonly string[]>>;
  readonly imports: readonly string[];
}

interface QualificationFixture {
  readonly qualificationStatus: "NOT_QUALIFIED";
  readonly sourceProfiles: Readonly<Record<string, SourceProfile>>;
  readonly additionalCases: readonly QualificationCase[];
  readonly offlineCapture: {
    readonly actualTransportProof: false;
    readonly callerSourceSha256: string;
    readonly nativeWireSha256: string;
    readonly nativeRpcFrameSha256: string;
  };
  readonly offlineFixture: {
    readonly ownedDocument: {
      readonly name: string;
      readonly creationId: string;
      readonly isSaved: false;
      readonly ownerToken: string;
    };
    readonly protectedAnchor: {
      readonly name: string;
      readonly creationId: string;
      readonly isSaved: true;
      readonly marker: string;
    };
  };
}

const document: DocumentPin = {
  name: "Marking check qualification target",
  creationId: "marking-check-qualification-target",
};

const pythonSdk = (target: DocumentPin): string => `
import re, sys, types

class UnitsManager:
    def isValidExpression(self, expression, units):
        return bool(re.fullmatch(r"-?(?:\\d+(?:\\.\\d*)?|\\.\\d+)\\s*(?:mm|cm)", expression)) and units == "cm"
    def evaluateExpression(self, expression, units):
        value, unit = re.fullmatch(r"(-?(?:\\d+(?:\\.\\d*)?|\\.\\d+))\\s*(mm|cm)", expression).groups()
        return float(value) * (0.1 if unit == "mm" else 1.0)

class Design:
    @staticmethod
    def cast(value):
        return value
    def __init__(self, document):
        self.parentDocument = document
        self.unitsManager = UnitsManager()

class Products:
    def __init__(self, design):
        self.design = design
    def itemByProductType(self, product_type):
        assert product_type == "DesignProductType"
        return self.design

class Document:
    isValid = True
    name = ${JSON.stringify(target.name)}
    creationId = ${JSON.stringify(target.creationId)}
    def __init__(self):
        self.products = Products(Design(self))

adsk = types.ModuleType("adsk")
fusion = types.ModuleType("adsk.fusion")
fusion.Design = Design
adsk.fusion = fusion
sys.modules["adsk"] = adsk
sys.modules["adsk.fusion"] = fusion
__swarm_document__ = Document()
`;

const runPython = (code: string) =>
  spawnSync("python3", ["-I", "-S", "-B", "-c", code], {
    encoding: "utf8",
    timeout: 15_000,
    maxBuffer: 1024 * 1024,
  });

const inspectSourceProfile = (
  code: string,
  profile: SourceProfile,
  caseId: string
) => {
  const inspected = runPython(`
import ast
tree = ast.parse(${JSON.stringify(code)})
functions = {node.name for node in tree.body if isinstance(node, ast.FunctionDef)}
classes = {node.name for node in ast.walk(tree) if isinstance(node, ast.ClassDef)}
class_methods = {
    node.name: sorted(child.name for child in node.body if isinstance(child, ast.FunctionDef))
    for node in ast.walk(tree)
    if isinstance(node, ast.ClassDef)
}
imports = {
    ast.unparse(node)
    for node in ast.walk(tree)
    if isinstance(node, (ast.Import, ast.ImportFrom))
}
assert functions == set(${JSON.stringify(profile.functions)}), (functions, ${JSON.stringify(profile.functions)})
assert classes == set(${JSON.stringify(profile.classes)}), (classes, ${JSON.stringify(profile.classes)})
assert class_methods == ${JSON.stringify(profile.classMethods)}, (class_methods, ${JSON.stringify(profile.classMethods)})
assert imports == set(${JSON.stringify(profile.imports)}), (imports, ${JSON.stringify(profile.imports)})
`);
  assert.equal(
    inspected.status,
    0,
    `${caseId}: ${inspected.stdout}${inspected.stderr}`
  );
};

const strictAdmission = createPythonAdmission({
  typingRoot: resolve(sourceRoot, "runtime/python/typing"),
});

test("offline qualification fixture executes its marking cases and exact source profiles", async () => {
  assert.equal(fixture.qualificationStatus, "NOT_QUALIFIED");

  for (const candidate of fixture.additionalCases) {
    const prepared = runtime.prepare({
      operation: "marking.check",
      data: candidate.input,
      document,
      requestId: `marking-qualification-${candidate.id}`,
    });
    const profile = fixture.sourceProfiles[candidate.sourceProfile];
    assert.ok(profile, `missing source profile: ${candidate.sourceProfile}`);
    inspectSourceProfile(prepared.request.code, profile, candidate.id);
    for (const fragment of candidate.wrapperIncludes)
      assert.ok(
        prepared.request.code.includes(fragment),
        `${candidate.id}: ${fragment}`
      );
    for (const fragment of candidate.wrapperExcludes)
      assert.ok(
        !prepared.request.code.includes(fragment),
        `${candidate.id}: ${fragment}`
      );

    const admission = await strictAdmission.check(
      strictAdmission.prepare(prepared.request.code)
    );
    assert.equal(admission.report.status, "passed", candidate.id);
    assert.deepEqual(admission.report.diagnostics, [], candidate.id);

    const executed = runPython(
      `${pythonSdk(document)}\n${prepared.request.code}`
    );
    assert.equal(executed.status, 0, `${candidate.id}: ${executed.stderr}`);
    const actual = JSON.parse(executed.stdout) as {
      readonly status: string;
      readonly violations: readonly { readonly kind: string }[];
      readonly unevaluable: readonly { readonly mark: string }[];
      readonly passed?: boolean;
    };
    assert.equal(actual.status, candidate.expected.status, candidate.id);
    assert.deepEqual(
      actual.violations.map(({ kind }) => kind),
      candidate.expected.violationKinds,
      candidate.id
    );
    assert.deepEqual(
      actual.unevaluable.map(({ mark }) => mark),
      candidate.expected.unevaluableMarkIds,
      candidate.id
    );
    assert.equal(
      actual.passed,
      candidate.expected.topLevelPassed,
      candidate.id
    );
  }
});

test("offline owned unsaved document cleanup uses close(False) and preserves its anchor", () => {
  const owned = fixture.offlineFixture.ownedDocument;
  const anchor = fixture.offlineFixture.protectedAnchor;
  const ownedPin: DocumentPin = {
    name: owned.name,
    creationId: owned.creationId,
  };
  const prepared = runtime.prepare({
    operation: "marking.check",
    requestId: "marking-qualification-owned-unsaved",
    document: ownedPin,
    data: {
      marks: [
        {
          id: "owned-label",
          kind: "text",
          representation: "annotation",
          content: "OWNED",
          position: ["0 mm", "0 mm", "0 mm"],
          dimensions: { height: "3 mm" },
        },
      ],
    },
  });
  const execution = runPython(`
import json, re, sys, types
class UnitsManager:
    def isValidExpression(self, expression, units):
        return bool(re.fullmatch(r"-?(?:\\d+(?:\\.\\d*)?|\\.\\d+)\\s*(?:mm|cm)", expression)) and units == "cm"
    def evaluateExpression(self, expression, units):
        value, unit = re.fullmatch(r"(-?(?:\\d+(?:\\.\\d*)?|\\.\\d+))\\s*(mm|cm)", expression).groups()
        return float(value) * (0.1 if unit == "mm" else 1.0)
class Design:
    @staticmethod
    def cast(value): return value
    def __init__(self, document):
        self.parentDocument = document
        self.unitsManager = UnitsManager()
class Products:
    def __init__(self, design): self.design = design
    def itemByProductType(self, product_type): return self.design
class Document:
    def __init__(self, name, creation_id, is_saved, owner_token, marker):
        self.name, self.creationId = name, creation_id
        self.isSaved, self.ownerToken, self.marker = is_saved, owner_token, marker
        self.isValid, self.closeArguments = True, []
        self.products = Products(Design(self))
    def close(self, save):
        self.closeArguments.append(save)
        self.isValid = False
        return True
owned = Document(${JSON.stringify(owned.name)}, ${JSON.stringify(owned.creationId)}, False, ${JSON.stringify(owned.ownerToken)}, "owned")
anchor = Document(${JSON.stringify(anchor.name)}, ${JSON.stringify(anchor.creationId)}, True, "anchor-owner", ${JSON.stringify(anchor.marker)})
__swarm_document__ = owned
adsk = types.ModuleType("adsk")
fusion = types.ModuleType("adsk.fusion")
fusion.Design = Design
adsk.fusion = fusion
sys.modules["adsk"] = adsk
sys.modules["adsk.fusion"] = fusion
${prepared.request.code}
def close_owned(document, owner_token, creation_id):
    if not document.isValid or document.isSaved or document.ownerToken != owner_token or document.creationId != creation_id:
        return False
    return document.close(False)
wrong_owner_closed = close_owned(owned, "not-the-owner", ${JSON.stringify(owned.creationId)})
wrong_identity_closed = close_owned(owned, ${JSON.stringify(owned.ownerToken)}, "not-the-owned-document")
assert not wrong_owner_closed and not wrong_identity_closed
assert owned.closeArguments == []
assert close_owned(owned, ${JSON.stringify(owned.ownerToken)}, ${JSON.stringify(owned.creationId)})
print(json.dumps({
    "ownedCloseArguments": owned.closeArguments,
    "ownedIsValid": owned.isValid,
    "anchorIsValid": anchor.isValid,
    "anchorMarker": anchor.marker,
}))
`);
  assert.equal(execution.status, 0, execution.stderr);
  const output = execution.stdout.trim().split("\n");
  assert.equal(output.length, 2);
  const result = JSON.parse(output[0]!) as { readonly status: string };
  const cleanup = JSON.parse(output[1]!) as {
    readonly ownedCloseArguments: readonly boolean[];
    readonly ownedIsValid: boolean;
    readonly anchorIsValid: boolean;
    readonly anchorMarker: string;
  };
  assert.equal(result.status, "pass");
  assert.deepEqual(cleanup.ownedCloseArguments, [false]);
  assert.equal(cleanup.ownedIsValid, false);
  assert.equal(cleanup.anchorIsValid, true);
  assert.equal(cleanup.anchorMarker, anchor.marker);

  const mismatchedTarget = runPython(
    `${pythonSdk({ name: owned.name, creationId: `${owned.creationId}-wrong` })}\n${prepared.request.code}`
  );
  assert.notEqual(mismatchedTarget.status, 0);
  assert.match(mismatchedTarget.stderr, /Pinned document identity changed/);
});

test("public MCP caller, Native wrapper, and offline RPC request hashes are captured without transport", async () => {
  const candidate = fixture.additionalCases.find(
    ({ id }) => id === "seal-zone-overlap-fail"
  );
  assert.ok(candidate);
  const operationInput: OperationRequest = {
    requestId: "marking-qualification-public-mcp",
    operation: "marking.check",
    data: candidate.input,
    document,
  };
  let callerInput: OperationRequest | undefined;
  let callerPrepared: ReturnType<typeof runtime.prepare> | undefined;
  const operations = {
    submitOperation: async (_clientId: string, input: OperationRequest) => {
      callerInput = input;
      const prepared = runtime.prepare({
        operation: input.operation,
        data: input.data,
        document: input.document,
        requestId: input.requestId,
      });
      callerPrepared = prepared;
      return {
        id: "offline-marking-job",
        requestId: prepared.request.requestId,
        state: "queued" as const,
        sourceHash: prepared.sourceHash,
      };
    },
  };
  const unexpected = async (): Promise<never> =>
    assert.fail("offline qualification must not dispatch broker methods");
  const dispatch = createMcpDispatcher(
    {
      submit: unexpected,
      get: unexpected,
      cancel: unexpected,
      status: unexpected,
      control: unexpected,
    },
    "marking-qualification-offline",
    { execute: unexpected },
    operations
  );
  const response = await dispatch({
    jsonrpc: "2.0",
    id: "offline-caller",
    method: "tools/call",
    params: {
      name: "execute_cad",
      arguments: operationInput,
    },
  });
  assert.ok(response);
  assert.ok(callerInput);
  assert.deepEqual(callerInput, operationInput);
  assert.ok(callerPrepared);
  const prepared = callerPrepared;
  const callerSourceSha256 = hash(prepared.request.code);
  assert.equal(prepared.sourceHash, callerSourceSha256);

  const native = preparePinnedPython(
    prepared.request.code,
    prepared.request.document,
    prepared.request.resultMode,
    prepared.request.activateDocument,
    prepared.request.documentBinding,
    [],
    prepared.typeCheckPrelude
  );
  assert.equal(native.sourceHash, callerSourceSha256);
  assert.equal(native.wireHash, hash(native.code));

  const nativeCalls: Record<string, unknown>[] = [];
  const post = async (
    _server: Server,
    payload: Record<string, unknown>
  ): Promise<Response> => {
    if (payload["method"] === "initialize")
      return {
        status: 200,
        sessionId: "offline-session",
        raw: JSON.stringify({
          jsonrpc: "2.0",
          id: payload["id"],
          result: { protocolVersion: "2025-03-26" },
        }),
      };
    if (payload["method"] === "notifications/initialized")
      return { status: 202, raw: "" };
    nativeCalls.push(payload);
    return {
      status: 200,
      raw: JSON.stringify({
        jsonrpc: "2.0",
        id: payload["id"],
        result: { content: [{ type: "text", text: "offline capture only" }] },
      }),
    };
  };
  const nativeClient = createNativeMcpClient(
    {
      endpoint: "http://127.0.0.1:8765/mcp",
      transport: "node",
      authorize: () => ({ "X-Test-Only-Grant": "not-a-grant" }),
      assertOwner: () => {},
    },
    { post }
  );
  await nativeClient.execute(
    "marking-qualification-native-rpc",
    native.code,
    1000,
    () => {}
  );
  assert.equal(nativeCalls.length, 1);
  assert.deepEqual(nativeCalls[0], {
    jsonrpc: "2.0",
    id: "marking-qualification-native-rpc",
    method: "tools/call",
    params: {
      name: "execute_python",
      arguments: { code: native.code, persistent: false },
    },
  });
  const nativeRpcFrameSha256 = hash(JSON.stringify(nativeCalls[0]));
  assert.equal(fixture.offlineCapture.actualTransportProof, false);
  assert.equal(fixture.offlineCapture.callerSourceSha256, callerSourceSha256);
  assert.equal(fixture.offlineCapture.nativeWireSha256, native.wireHash);
  assert.equal(
    fixture.offlineCapture.nativeRpcFrameSha256,
    nativeRpcFrameSha256
  );
});
