import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { createCadObservedBuildFence, createCadRuntime } from "../src/cad";
import { entityAttributeGetReferencePlan } from "../src/cad/routing/entity-attribute-get-reference-plan";
import { cadMethod } from "../src/cad/methods/entity-attribute-get";
import type { JsonValue } from "../src/contracts";
import {
  cadObservedChildRequestId,
  type CadObservedRoot,
} from "../src/cad/observed-advance";
import { decodeBrokerIpcRequest } from "../src/ipc/protocol";
import { createPythonAdmission } from "../src/python";
import { preparePinnedPython } from "../src/runtime/python";

const root = process.cwd();
const sha256 = (value: string) =>
  createHash("sha256").update(value, "utf8").digest("hex");
const source = fs.readFileSync(
  path.join(root, "runtime/python/cad/entity_attribute_get.py"),
  "utf8"
);

const pythonHarness = `
import ast, json, sys, types

source = ${JSON.stringify(source)}
tree = ast.parse(source, filename="runtime/python/cad/entity_attribute_get.py")
expected_functions = {
    "_attr_entity",
    "_attr_operation_data",
    "_attr_get_result",
    "_attr_get_named",
    "_attr_root_body_by_name",
    "entity_attribute_get_body_named",
    "_attr_get_group",
    "entity_attribute_get",
}
functions = {node.name for node in tree.body if isinstance(node, ast.FunctionDef)}
assert functions == expected_functions, (functions, expected_functions)
classes = {node.name for node in tree.body if isinstance(node, ast.ClassDef)}
assert classes == {"_AttributeCollection"}, classes
imports = [node for node in tree.body if isinstance(node, ast.ImportFrom)]
assert len(imports) == 1 and imports[0].module == "typing"
assert {alias.name for alias in imports[0].names} == {"Protocol", "cast"}
assert not any(isinstance(node, (ast.Import, ast.Assign)) for node in tree.body)

namespace = {}
exec(compile(tree, "runtime/python/cad/entity_attribute_get.py", "exec"), namespace)

class Attribute:
    def __init__(self, group, name, value):
        self.group = group
        self.name = name
        self.value = value

class AttributeCollection:
    def __init__(self, rows):
        self.rows = rows
        self.calls = []
    def itemByName(self, group, name):
        self.calls.append(("itemByName", group, name))
        return next((row for row in self.rows if row.group == group and row.name == name), None)
    def itemsByGroup(self, group):
        self.calls.append(("itemsByGroup", group))
        return [row for row in self.rows if row.group == group]
    def add(self, *args):
        raise AssertionError("entity.attribute.get must not write attributes")

class Context:
    def __init__(self, entity):
        self.entity = entity
        self.root = object()
        self.doc = types.SimpleNamespace(creationId="target-creation", name="Pinned document")
        self.resolved = []
        self.references = []
    def resolve(self, ref):
        self.resolved.append(ref)
        return self.entity
    def ref(self, entity):
        self.references.append(entity)
        if entity is self.entity:
            return {"kind": "body", "token": "actual-owner-token", "name": "Body display"}
        if entity is self.root:
            return {"kind": "component", "token": "root-token"}
        raise AssertionError("Unexpected entity passed to ctx.ref")

def fixture():
    collection = AttributeCollection([
        Attribute("coverage", "source", "second"),
        Attribute("coverage", "revision", "r3"),
        Attribute("other", "source", "isolated"),
    ])
    entity = types.SimpleNamespace(name="Body display", attributes=collection)
    return Context(entity), collection

def expect_error(call, error_type, message):
    try:
        call()
    except error_type as error:
        assert message in str(error), str(error)
    else:
        raise AssertionError("Expected " + error_type.__name__ + ": " + message)
`;

const runPython = (extra: string) =>
  spawnSync("python3", ["-I", "-S", "-B", "-c", `${pythonHarness}\n${extra}`], {
    encoding: "utf8",
  });

const document = {
  name: "SwarmMigration-attribute-get-8f449d2b4f",
  creationId: "eed0494a-6d62-41c8-b9f1-d9d71d32b04d",
};

const bodyNamedOracle = {
  document,
  data: {
    ref: { kind: "body", name: "Body" },
    group: "coverage",
    name: "source",
  },
  attributeRows: [
    { group: "coverage", name: "revision", value: "r3" },
    { group: "other", name: "source", value: "isolated" },
  ],
  expected: {
    resourceIdentity: {
      token: "body-token",
      kind: "body",
      name: "Body",
      component: { kind: "component", name: "root" },
    },
    group: "coverage",
    attributes: [],
    count: 0,
    limitations: [
      "Reads the named group only; other namespaces are not enumerated.",
    ],
    schemaVersion: 1,
    operation: "entity.attribute.get",
    status: "pass",
    success: true,
    documentIdentity: {
      creationId: document.creationId,
      name: document.name,
    },
    units: {},
    frame: {
      space: "component",
      component: { kind: "component", name: "root" },
    },
    warnings: [],
    method: "Public Fusion Attributes.itemByName/itemsByGroup API (GM29)",
    provenance: { requirement: "GM29", source: "docs/APPEARANCES.md" },
  },
  calls: [
    ["alias", "fmcad.aliases", "Body"],
    ["attribute", "coverage", "source"],
    ["alias", "fmcad.aliases", "Body"],
  ],
} as const;

const basicPayloadSnapshot = JSON.parse(
  fs.readFileSync(
    path.join(
      root,
      "tests/fixtures/cad-entity-attribute-get-basic-payload.snapshot.json"
    ),
    "utf8"
  )
) as {
  readonly byteLength: number;
  readonly sourceHash: string;
  readonly cadContextMethods: readonly string[];
};

const classMethods = (code: string, className: string): readonly string[] => {
  const inspected = spawnSync(
    "python3",
    [
      "-I",
      "-S",
      "-B",
      "-c",
      [
        "import ast, json, sys",
        "tree = ast.parse(sys.stdin.read())",
        `cls = next(node for node in ast.walk(tree) if isinstance(node, ast.ClassDef) and node.name == ${JSON.stringify(className)})`,
        "print(json.dumps([node.name for node in cls.body if isinstance(node, ast.FunctionDef)]))",
      ].join("\n"),
    ],
    { encoding: "utf8", input: code }
  );
  assert.equal(inspected.status, 0, inspected.stderr);
  return JSON.parse(inspected.stdout) as string[];
};

const runPreparedBody = (
  code: string,
  overrides: {
    readonly creationId?: string;
    readonly isValid?: boolean;
    readonly designOwned?: boolean;
    readonly aliasPresent?: boolean;
    readonly duplicateBody?: boolean;
  } = {}
) => {
  const harness = `
import contextlib, io, json, sys, types

caller = ${JSON.stringify(code)}
document_pin = ${JSON.stringify(bodyNamedOracle.document)}
document_creation_id = ${JSON.stringify(overrides.creationId ?? bodyNamedOracle.document.creationId)}
document_is_valid = ${overrides.isValid === false ? "False" : "True"}
alias_present = ${overrides.aliasPresent === true ? "True" : "False"}
rows = ${JSON.stringify(bodyNamedOracle.attributeRows)}
calls = []

class Attribute:
    def __init__(self, group, name, value):
        self.group = group
        self.name = name
        self.value = value

class RootAttributes:
    def itemByName(self, group, name):
        calls.append(["alias", group, name])
        if group == "fmcad.aliases" and name == "Body" and alias_present:
            return Attribute(group, name, "changed")
        return None

class BodyAttributes:
    def itemByName(self, group, name):
        calls.append(["attribute", group, name])
        row = next((item for item in rows if item["group"] == group and item["name"] == name), None)
        return None if row is None else Attribute(group, name, row["value"])

class Body:
    def __init__(self):
        self.name = "Body"
        self.entityToken = "body-token"
        self.attributes = BodyAttributes()

class Bodies:
    def __init__(self, values):
        self.values = values
    @property
    def count(self):
        return len(self.values)
    def item(self, index):
        return self.values[index]

class RootComponent:
    def __init__(self):
        self.attributes = RootAttributes()
        body = Body()
        self.bRepBodies = Bodies([body, body] if ${overrides.duplicateBody === true ? "True" : "False"} else [body])

class Products:
    def __init__(self, design):
        self.design = design
    def itemByProductType(self, product_type):
        assert product_type == "DesignProductType"
        return self.design

class Design:
    @staticmethod
    def cast(value):
        return value

class Document:
    def __init__(self):
        self.name = document_pin["name"]
        self.creationId = document_creation_id
        self.isValid = document_is_valid
        self.rootComponent = RootComponent()
        self.activate = lambda: True

class Documents:
    def __init__(self, values):
        self.values = values
    @property
    def count(self):
        return len(self.values)
    def item(self, index):
        return self.values[index]

document = Document()
design = Design()
design.parentDocument = document if ${overrides.designOwned === false ? "False" : "True"} else types.SimpleNamespace()
design.rootComponent = document.rootComponent
document.products = Products(design)
app = types.SimpleNamespace(documents=Documents([document]), activeDocument=document)

adsk = types.ModuleType("adsk")
adsk.__path__ = []
core = types.ModuleType("adsk.core")
fusion = types.ModuleType("adsk.fusion")
class Application:
    @staticmethod
    def get():
        return app
core.Application = Application
core.Base = object
fusion.Design = Design
adsk.core = core
adsk.fusion = fusion
sys.modules["adsk"] = adsk
sys.modules["adsk.core"] = core
sys.modules["adsk.fusion"] = fusion

namespace = {"__name__": "__main__", "__swarm_document__": document}
captured = io.StringIO()
try:
    with contextlib.redirect_stdout(captured):
        exec(compile(caller, "<prepared-body-caller>", "exec"), namespace)
except Exception as error:
    outcome = {
        "error": type(error).__name__,
        "message": str(error),
        "calls": calls,
        "output": captured.getvalue().splitlines(),
    }
else:
    outcome = {
        "result": namespace.get("result"),
        "receipt": json.loads(namespace["_mcp_result"]) if "_mcp_result" in namespace else None,
        "calls": calls,
        "output": captured.getvalue().splitlines(),
    }
print(json.dumps(outcome, allow_nan=False))
`;
  const result = spawnSync("python3", ["-I", "-S", "-B", "-c", harness], {
    encoding: "utf8",
  });
  assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`);
  return JSON.parse(result.stdout.trim().split(/\r?\n/).at(-1)!) as {
    readonly result?: Record<string, unknown>;
    readonly receipt?: Record<string, unknown> | null;
    readonly calls: readonly (readonly string[])[];
    readonly error?: string;
    readonly message?: string;
    readonly output: readonly string[];
  };
};

test("registered method compiles its pinned projected basic-reference payload", async () => {
  const data = {
    ref: { kind: "component", name: "root" },
    group: "FMCAD_COVERAGE_attribute_get_8f449d2b4f",
    name: "source",
  };
  const runtime = createCadRuntime({
    sourceRoot: root,
    methods: [cadMethod],
    detachTypeCheckSources: true,
  });
  const prepared = runtime.prepare({
    operation: "entity.attribute.get",
    data,
    document,
  });

  assert.equal(entityAttributeGetReferencePlan(data.ref), "basic");
  assert.match(prepared.request.code, /def _attr_get_named\(/);
  assert.doesNotMatch(
    prepared.request.code,
    /def entity_attribute_get\(|itemsByGroup\(/
  );
  assert.ok(prepared.typeCheckPrelude);
  assert.deepEqual(
    classMethods(prepared.typeCheckPrelude, "_AttributeCollection"),
    ["itemByName"]
  );
  assert.equal(
    Buffer.byteLength(prepared.request.code),
    basicPayloadSnapshot.byteLength
  );
  assert.equal(prepared.sourceHash, basicPayloadSnapshot.sourceHash);
  assert.doesNotMatch(prepared.request.code, /def entity_attribute_get\(/);
  assert.doesNotMatch(
    prepared.typeCheckPrelude ?? "",
    /_ParameterAttributeValue|_ParameterAttributeCollection/
  );
  assert.match(prepared.request.code, /def _cad_document_pin_fields\(/);
  assert.match(prepared.request.code, /def _cad_document_target_identity\(/);
  assert.doesNotMatch(prepared.request.code, /def _cad_document_target\(/);
  assert.match(
    prepared.request.code,
    /FMCAD_COVERAGE_attribute_get_8f449d2b4f/
  );
  assert.match(prepared.request.code, /eed0494a-6d62-41c8-b9f1-d9d71d32b04d/);
  assert.doesNotMatch(
    prepared.request.code,
    /_CadQueryContext|_cad_entity_context\(|_entity_resolve_reference|entity_attribute_set|fmcad\.adapters/
  );
  assert.match(prepared.request.code, /def _cad_basic_reference_resolver\(/);
  assert.doesNotMatch(prepared.request.code, /\b_cad_basic_reference_data\b/);
  assert.match(prepared.request.code, /def _cad_basic_reference_ref_root\(/);
  assert.match(prepared.request.code, /def _cad_basic_reference_root\(/);
  assert.match(
    prepared.request.code,
    /ctx = CadContext\(cast\('adsk\.core\.Document', doc\), design, _cad_basic_reference_resolver, _cad_basic_reference_ref_root\)/
  );
  assert.doesNotMatch(prepared.request.code, /self\.component = self\.root/);
  assert.doesNotMatch(
    prepared.request.code,
    /_cad_resolve_basic_reference_full|_cad_basic_reference_ref_full|def _scope\(|def _proxy\(|def _entities\(|_cad_basic_reference_(?:token|profile|origin|name|alias|scope|input)/
  );
  assert.deepEqual(
    classMethods(prepared.request.code, "CadContext"),
    basicPayloadSnapshot.cadContextMethods
  );
  assert.doesNotMatch(prepared.request.code, /if TYPE_CHECKING:/);
  assert.ok(prepared.typeCheckPrelude);
  assert.match(
    prepared.typeCheckPrelude,
    /class CadContextRootInterface\(Protocol\):\s+root: 'adsk\.fusion\.Component'/
  );
  assert.doesNotMatch(
    prepared.typeCheckPrelude,
    /CadContextRuntimeInterface|CadContextNameInterface/
  );

  const native = preparePinnedPython(
    prepared.request.code,
    prepared.request.document,
    prepared.request.resultMode,
    prepared.request.activateDocument,
    prepared.request.documentBinding,
    [],
    prepared.typeCheckPrelude
  );
  assert.doesNotMatch(native.code, /TYPE_CHECKING|itemsByGroup\(/);
  assert.match(native.code, /def _cad_basic_reference_resolver\(/);
  assert.doesNotMatch(native.code, /\b_cad_basic_reference_data\b/);
  assert.match(native.code, /def _cad_basic_reference_ref_root\(/);
  assert.match(native.code, /def _cad_basic_reference_root\(/);
  assert.doesNotMatch(
    native.code,
    /_cad_entity_context\(|_cad_resolve_basic_reference_full|_cad_basic_reference_ref_full|def _scope\(|def _proxy\(|def _entities\(|_cad_basic_reference_(?:token|profile|origin|name|alias|scope|input)/
  );
  assert.match(native.admissionCode, /TYPE_CHECKING/);
  const admission = createPythonAdmission({
    typingRoot: path.resolve("runtime/python/typing"),
  });
  const checked = await admission.check(
    admission.prepare(native.admissionCode)
  );
  assert.equal(checked.report.status, "passed", JSON.stringify(checked.report));
  assert.deepEqual(checked.report.diagnostics, []);
});

test("observed alias absence selects the canonical read-only physical-name fallback", async () => {
  const data = {
    ref: { kind: "body", name: "Body" },
    group: "coverage",
    name: "source",
  };
  const observedRoot: CadObservedRoot = {
    clientId: "attribute-client",
    requestId: "attribute-get-root",
    buildId: "attribute-get-build",
    input: {
      requestId: "attribute-get-public",
      operation: "entity.attribute.get",
      data,
      document,
    },
  };
  const factory = cadMethod.createObservedPlanner;
  assert.ok(factory, "catalog operation must own its continuation planner");
  const planner = factory({
    sourceRoot: root,
    build: createCadObservedBuildFence(observedRoot.buildId),
  });
  const first = planner.next(observedRoot, []);
  assert.equal(first.kind, "observe");
  assert.equal(
    first.prepared.request.requestId,
    cadObservedChildRequestId(observedRoot, 0)
  );
  assert.equal(first.prepared.request.activateDocument, false);
  assert.equal(first.prepared.request.documentBinding, "__swarm_document__");
  assert.match(
    first.prepared.request.code,
    /_cad_alias_snapshot\(ctx\.root, "Body"\)/
  );
  assert.doesNotMatch(first.prepared.request.code, /entity_attribute_get\(/);

  const absent: JsonValue = {
    stdout: JSON.stringify({
      version: 1,
      document,
      aliases: { Body: null },
    }),
    stderr: "",
    returnValue: null,
  };
  const final = planner.next(observedRoot, [absent]);
  assert.equal(final.kind, "execute");
  assert.equal(
    final.prepared.request.requestId,
    cadObservedChildRequestId(observedRoot, 1)
  );
  assert.deepEqual(final.prepared.request.document, document);
  assert.equal(final.prepared.request.activateDocument, false);
  assert.equal(final.prepared.request.documentBinding, "__swarm_document__");
  const callerCode = final.prepared.request.code;
  assert.equal(final.prepared.sourceHash, sha256(callerCode));
  assert.equal(
    final.prepared.sourceHash,
    "8d7d2e597649be1be8c381cbc339629cbbe13516082d6e2e8c8cf90d7d70de82"
  );
  assert.deepEqual(
    callerCode.match(/^from typing import cast(?: as \w+)?$/gm),
    ["from typing import cast as _cad_document_cast"]
  );
  assert.doesNotMatch(callerCode, /^import adsk\.core$/m);
  assert.match(callerCode, /def entity_attribute_get_body_named\(/);
  assert.match(callerCode, /_cad_entity_candidate_bodies\(ctx\.root\)/);
  assert.match(
    callerCode,
    /ctx = _cad_entity_root_body_context\(doc, design\)/
  );
  assert.match(
    callerCode,
    /doc = _cad_document_cast\("adsk\.core\.Document", globals\(\)\["__swarm_document__"\]\)/
  );
  assert.doesNotMatch(
    callerCode,
    /document_pin|_cad_document_target_identity|class _CadPinDocumentReferences|class _CadPinDocument|class _CadProducts|class _AttributeCollection/
  );
  assert.deepEqual(classMethods(callerCode, "_CadRootBodyContext"), ["ref"]);
  assert.equal((callerCode.match(/assert_identity\(\)/g) ?? []).length, 2);
  assert.doesNotMatch(
    callerCode,
    /track_reference_scope|if .*track_|def _cad_entity_proxy\(|_cad_require_result\(|assemblyContext|nativeObject|createForAssemblyContext|_cad_type\(|_CAD_KINDS|_cad_owner\(|_cad_profile|_cad_path|_cad_occurrence|_cad_basic_reference_ref_full|_cad_basic_reference_name_candidates_bodies/
  );
  assert.match(callerCode, /_cad_alias_assert_absent\(ctx\.root, "Body"\)/);
  const aliasGuard = '_cad_alias_assert_absent(ctx.root, "Body")';
  const handler =
    'result = entity_attribute_get_body_named(ctx, "Body", "coverage", "source")';
  const firstGuardIndex = callerCode.indexOf(aliasGuard);
  const handlerIndex = callerCode.indexOf(handler);
  const secondGuardIndex = callerCode.lastIndexOf(aliasGuard);
  assert.ok(firstGuardIndex < handlerIndex);
  assert.ok(handlerIndex < secondGuardIndex);
  assert.equal(callerCode.split(aliasGuard).length - 1, 2);
  assert.doesNotMatch(
    callerCode,
    /class CadContext|def _attr_operation_data\(|def _attr_get_result\(|def _attr_get_named\(|def _attr_get_group\(|def _cad_entity_query_context\(|class _CadQueryContext|def _entity_query\(|def itemsByGroup\(|entity_attribute_set|"snapshot"\s*:/
  );
  assert.doesNotMatch(callerCode, /data = cast\('dict\[str, object\]'/);
  const typeCheckPrelude = final.prepared.typeCheckPrelude;
  assert.ok(typeCheckPrelude);
  assert.doesNotMatch(callerCode, /from collections\.abc import Callable/);
  assert.equal(
    sha256(typeCheckPrelude),
    "02e8c5b044203339dec020e5643e41ffb58ac52a5d79e206642962269565c518"
  );
  assert.match(typeCheckPrelude, /class _AttributeCollection\(_CAD_PROTOCOL\)/);
  assert.match(typeCheckPrelude, /class _CadProducts\(_CAD_PROTOCOL\)/);
  const protocolImports = spawnSync(
    "python3",
    [
      "-I",
      "-S",
      "-B",
      "-c",
      [
        "import ast, json, sys",
        "tree = ast.parse(sys.stdin.read())",
        "aliases = [alias.asname or alias.name for node in ast.walk(tree) if isinstance(node, ast.ImportFrom) and node.module == 'typing' for alias in node.names if alias.name == 'Protocol']",
        "print(json.dumps(aliases))",
      ].join("\n"),
    ],
    { encoding: "utf8", input: typeCheckPrelude }
  );
  assert.equal(protocolImports.status, 0, protocolImports.stderr);
  assert.deepEqual(JSON.parse(protocolImports.stdout), ["_CAD_PROTOCOL"]);
  assert.doesNotMatch(typeCheckPrelude, /__swarm_document__|_CadPinDocument/);
  assert.equal(
    (typeCheckPrelude.match(/from collections\.abc import Callable/g) ?? [])
      .length,
    1
  );

  const rpcPayload = `${JSON.stringify({
    version: 1,
    method: "submit",
    clientId: observedRoot.clientId,
    input: final.prepared.request,
  })}\n`;
  const rpc = decodeBrokerIpcRequest(JSON.parse(rpcPayload));
  assert.equal(rpc.method, "submit");
  if (rpc.method !== "submit") throw new Error("expected submit RPC");
  assert.equal(rpc.input.code, callerCode);
  assert.equal(rpc.input.requestId, final.prepared.request.requestId);
  const rpcHash = createHash("sha256").update(rpcPayload, "utf8").digest("hex");
  assert.match(rpcHash, /^[a-f0-9]{64}$/);
  assert.ok(rpcPayload.includes(JSON.stringify(callerCode)));
  assert.equal(
    final.prepared.sourceHash,
    createHash("sha256").update(callerCode, "utf8").digest("hex")
  );

  const bodyOutcome = runPreparedBody(callerCode);
  assert.deepEqual(bodyOutcome.result, bodyNamedOracle.expected);
  assert.deepEqual(bodyOutcome.calls, bodyNamedOracle.calls);
  assert.deepEqual(
    JSON.parse(bodyOutcome.output[0]!),
    bodyNamedOracle.expected
  );

  const native = preparePinnedPython(
    final.prepared.request.code,
    final.prepared.request.document,
    final.prepared.request.resultMode,
    final.prepared.request.activateDocument,
    final.prepared.request.documentBinding,
    [],
    typeCheckPrelude
  );
  assert.equal(native.sourceHash, final.prepared.sourceHash);
  assert.equal(native.wireHash, sha256(native.code));
  // Compare identical inputs: this integration fixture retains its older pin.
  const authorPinNative = preparePinnedPython(
    callerCode,
    {
      name: "Swarm entity.attribute.get Body qualification 20261204 1ce96a2e",
      creationId: "b217a094-6b04-4d1f-8e3f-f9d65b639e04",
    },
    final.prepared.request.resultMode,
    final.prepared.request.activateDocument,
    final.prepared.request.documentBinding,
    [],
    typeCheckPrelude
  );
  assert.equal(
    authorPinNative.wireHash,
    "dbfb73c70c42dd70511ec19ab9c82b0da8665fa4d024daa1349668ef12a6a857"
  );
  assert.deepEqual(native.code.match(/from typing import cast(?: as \w+)?/g), [
    "from typing import cast as _cad_document_cast",
  ]);
  assert.doesNotMatch(native.code, /import adsk\.core(?:\\n|\\r)/);
  assert.ok(native.code.includes(JSON.stringify(callerCode)));
  assert.ok(
    native.admissionCode.includes(
      JSON.stringify(`${typeCheckPrelude}\n${callerCode}`)
    )
  );
  assert.doesNotMatch(native.code, /from collections\.abc import Callable/);
  assert.match(native.code, /"__swarm_document__": _swarm_document/);
  assert.match(native.code, /_swarm_assert_target\(\)/);
  assert.match(
    native.admissionCode,
    /class _AttributeCollection\(_CAD_PROTOCOL\)/
  );
  assert.equal(
    (native.admissionCode.match(/from collections\.abc import Callable/g) ?? [])
      .length,
    1
  );
  assert.match(native.code, /"__swarm_document__": _swarm_document/);
  assert.match(
    native.code,
    /\(_swarm_candidate := _swarm_documents\.item\(i\)\)\.name == "SwarmMigration-attribute-get-8f449d2b4f"/
  );
  assert.match(
    native.code,
    /_swarm_candidate\.creationId == "eed0494a-6d62-41c8-b9f1-d9d71d32b04d"/
  );
  assert.match(native.code, /if len\(_swarm_matches\) != 1:/);
  assert.match(native.code, /_swarm_assert_target\(\)/);
  assert.doesNotMatch(
    native.code,
    /TYPE_CHECKING|_CadPinDocumentReferences|_CadPinDocument|class _CadProducts|class _AttributeCollection/
  );
  assert.match(
    native.admissionCode,
    /class _AttributeCollection\(_CAD_PROTOCOL\)/
  );
  for (const payload of [native.code, native.admissionCode]) {
    assert.doesNotMatch(
      payload,
      /def _cad_entity_proxy\(|_cad_require_result\(|assemblyContext|nativeObject|createForAssemblyContext|_cad_type\(|_CAD_KINDS|_cad_owner\(|_cad_profile|_cad_path|_cad_occurrence/
    );
  }
  const nativeOutcome = runPreparedBody(native.code);
  assert.deepEqual(
    JSON.parse(nativeOutcome.output[0]!),
    bodyNamedOracle.expected
  );
  assert.deepEqual(nativeOutcome.calls, bodyNamedOracle.calls);

  const admission = createPythonAdmission({
    typingRoot: path.resolve("runtime/python/typing"),
    pythonExecutable: process.env["FMCAD_PYTHON"] ?? "python3",
  });
  let checked: Awaited<ReturnType<typeof admission.check>>;
  try {
    checked = await admission.check(admission.prepare(native.admissionCode));
  } catch (error) {
    throw new Error(
      JSON.stringify(
        error instanceof Error && "pythonCheck" in error
          ? error.pythonCheck
          : error
      ),
      { cause: error }
    );
  }
  assert.equal(checked.report.status, "passed", JSON.stringify(checked.report));
  assert.deepEqual(checked.report.diagnostics, []);

  const invalidIdentity = runPreparedBody(callerCode, { isValid: false });
  assert.equal(invalidIdentity.error, "RuntimeError");
  assert.match(invalidIdentity.message ?? "", /identity changed/);
  assert.deepEqual(invalidIdentity.calls, []);

  const wrongPinnedDocument = runPreparedBody(native.code, {
    creationId: "different-creation",
  });
  assert.equal(wrongPinnedDocument.error, "ValueError");
  assert.match(wrongPinnedDocument.message ?? "", /DOCUMENT_IDENTITY_MISMATCH/);
  assert.deepEqual(wrongPinnedDocument.calls, []);

  const missingCreationIdPin = native.code.replace(
    `    and _swarm_candidate.creationId == ${JSON.stringify(document.creationId)}\n`,
    ""
  );
  assert.notEqual(missingCreationIdPin, native.code);
  const selectionGuardOutcome = runPreparedBody(missingCreationIdPin, {
    creationId: "different-creation",
  });
  assert.equal(selectionGuardOutcome.error, "ValueError");
  assert.match(
    selectionGuardOutcome.message ?? "",
    /DOCUMENT_IDENTITY_MISMATCH/
  );
  assert.deepEqual(selectionGuardOutcome.calls, []);

  const missingTargetIdentityGuard = missingCreationIdPin.replace(
    `    if _swarm_document.name != ${JSON.stringify(document.name)} or _swarm_document.creationId != ${JSON.stringify(document.creationId)}:`,
    `    if _swarm_document.name != ${JSON.stringify(document.name)}:`
  );
  assert.notEqual(missingTargetIdentityGuard, missingCreationIdPin);
  const unsafeWrongDocument = runPreparedBody(missingTargetIdentityGuard, {
    creationId: "different-creation",
  });
  assert.equal(unsafeWrongDocument.error, undefined);
  assert.ok(
    unsafeWrongDocument.calls.some(
      ([kind, group, name]) =>
        kind === "attribute" && group === "coverage" && name === "source"
    )
  );

  const foreignDesign = runPreparedBody(callerCode, { designOwned: false });
  assert.equal(foreignDesign.error, "RuntimeError");
  assert.match(foreignDesign.message ?? "", /Design no longer belongs/);
  assert.deepEqual(foreignDesign.calls, []);

  const missingIdentityGuard = callerCode.replace(
    "    context.assert_identity()\n    return context",
    "    return context"
  );
  assert.notEqual(missingIdentityGuard, callerCode);
  const unsafeIdentity = runPreparedBody(missingIdentityGuard, {
    isValid: false,
  });
  assert.equal(unsafeIdentity.error, "RuntimeError");
  assert.ok(
    unsafeIdentity.calls.some(
      ([kind, group, name]) =>
        kind === "attribute" && group === "coverage" && name === "source"
    )
  );

  const missingAliasGuard = callerCode.replace(`${aliasGuard}\n`, "");
  assert.notEqual(missingAliasGuard, callerCode);
  const unsafeAlias = runPreparedBody(missingAliasGuard, {
    aliasPresent: true,
  });
  assert.equal(unsafeAlias.error, "RuntimeError");
  assert.match(unsafeAlias.message ?? "", /alias changed/);
  assert.ok(
    unsafeAlias.calls.some(
      ([kind, group, name]) =>
        kind === "attribute" && group === "coverage" && name === "source"
    )
  );

  const duplicateBody = runPreparedBody(callerCode, { duplicateBody: true });
  assert.equal(duplicateBody.error, "ValueError");
  assert.match(duplicateBody.message ?? "", /expected one match, found 2/);
  assert.deepEqual(duplicateBody.calls, [bodyNamedOracle.calls[0]]);
});

test("observed query aliases retain the canonical query resolver and raw-value guards", async () => {
  const data = {
    ref: { kind: "body", name: "queryAlias" },
    group: "coverage",
    name: "source",
  };
  const observedRoot: CadObservedRoot = {
    clientId: "attribute-query-client",
    requestId: "attribute-query-root",
    buildId: "attribute-query-build",
    input: {
      requestId: "attribute-query-public",
      operation: "entity.attribute.get",
      data,
      document,
    },
  };
  const factory = cadMethod.createObservedPlanner;
  assert.ok(factory);
  const planner = factory({
    sourceRoot: root,
    build: createCadObservedBuildFence(observedRoot.buildId),
  });
  const first = planner.next(observedRoot, []);
  assert.equal(first.kind, "observe");

  const raw = JSON.stringify({
    query: { kind: "body", filters: { name: "Body" } },
  });
  const observed: JsonValue = {
    stdout: JSON.stringify({
      version: 1,
      document,
      aliases: { queryAlias: raw },
    }),
    stderr: "",
    returnValue: null,
  };
  const final = planner.next(observedRoot, [observed]);
  assert.equal(final.kind, "execute");
  assert.match(final.prepared.request.code, /class _CadQueryContext/);
  assert.match(final.prepared.request.code, /def _entity_query\(/);
  assert.match(final.prepared.request.code, /def _entity_resolve_reference\(/);
  assert.ok(
    final.prepared.request.code.includes(
      `_cad_alias_assert_current(ctx.root, "queryAlias", ${JSON.stringify(raw)})`
    )
  );
  const aliasGuard = `_cad_alias_assert_current(ctx.root, "queryAlias", ${JSON.stringify(raw)})`;
  assert.equal(final.prepared.request.code.split(aliasGuard).length - 1, 2);
  assert.match(
    final.prepared.request.code,
    /result = _attr_get_named\(ctx, _attr_operation_data\(data\)\)/
  );
  assert.doesNotMatch(final.prepared.request.code, /entity_attribute_set/);
  const native = preparePinnedPython(
    final.prepared.request.code,
    final.prepared.request.document,
    final.prepared.request.resultMode,
    final.prepared.request.activateDocument,
    final.prepared.request.documentBinding,
    []
  );
  assert.match(native.code, /def _entity_resolve_reference\(/);
  assert.ok(native.code.includes(JSON.stringify(final.prepared.request.code)));

  const admission = createPythonAdmission({
    typingRoot: path.resolve("runtime/python/typing"),
    pythonExecutable: process.env["FMCAD_PYTHON"] ?? "python3",
  });
  const checked = await admission.check(
    admission.prepare(native.admissionCode)
  );
  assert.equal(checked.report.status, "passed");
  assert.deepEqual(checked.report.diagnostics, []);
});

test("observed continuation preserves ordinary canonical payload bytes", () => {
  const runtime = createCadRuntime({
    sourceRoot: root,
    methods: [cadMethod],
  });
  const requests = [
    {
      requestId: "attribute-get-token",
      data: {
        ref: { kind: "body", token: "body-token" },
        group: "coverage",
        name: "source",
      },
    },
    {
      requestId: "attribute-get-query",
      data: {
        ref: { query: { kind: "body", filters: { name: "Body" } } },
        group: "coverage",
        name: "source",
      },
    },
  ] as const;

  for (const input of requests) {
    const observedRoot: CadObservedRoot = {
      clientId: "attribute-client",
      requestId: `root-${input.requestId}`,
      buildId: "attribute-get-build",
      input: {
        ...input,
        operation: "entity.attribute.get",
        document,
      },
    };
    const factory = cadMethod.createObservedPlanner;
    assert.ok(factory);
    const planner = factory({
      sourceRoot: root,
      build: createCadObservedBuildFence(observedRoot.buildId),
    });
    const next = planner.next(observedRoot, []);
    assert.equal(next.kind, "execute");
    assert.equal(
      next.prepared.request.code,
      runtime.prepare({
        operation: "entity.attribute.get",
        data: input.data,
        document,
      }).request.code,
      input.requestId
    );
  }
});

test("direct and nested alias query scenarios compile the exact pinned query wire", async () => {
  const runtime = createCadRuntime({
    sourceRoot: root,
    methods: [cadMethod],
  });
  const scenarios = [
    {
      name: "direct-query",
      ref: { query: { kind: "body", filters: { name: "Body" } } },
    },
    {
      name: "nested-alias-query",
      ref: {
        kind: "body",
        token: "body-token",
        name: "stale display name",
        component: "storedScopeAlias",
      },
    },
  ];
  const admission = createPythonAdmission({
    typingRoot: path.resolve("runtime/python/typing"),
  });

  for (const scenario of scenarios) {
    const data = {
      ref: scenario.ref,
      group: "FMCAD_COVERAGE_attribute_get_8f449d2b4f",
      name: "source",
    };
    assert.equal(
      entityAttributeGetReferencePlan(data.ref),
      "query",
      scenario.name
    );
    const prepared = runtime.prepare({
      operation: "entity.attribute.get",
      data,
      document,
      requestId: `offline-${scenario.name}`,
    });
    const code = prepared.request.code;

    assert.ok(
      code.includes(
        `document_pin: dict[str, object] = ${JSON.stringify(document)}`
      ),
      scenario.name
    );
    assert.ok(
      code.includes(JSON.stringify(JSON.stringify(data))),
      scenario.name
    );
    assert.doesNotMatch(
      code,
      /request\[['"]document['"]\]|_cad_document_pin_names\(|_cad_document_pin_identity\(/,
      scenario.name
    );
    assert.match(
      code,
      /ctx = _cad_entity_query_context\(cast\('adsk\.core\.Document', doc\), design, _entity_resolve_reference\)/
    );
    assert.match(code, /def _entity_resolve_reference\(/);
    assert.match(code, /def _entity_query\(/);
    assert.match(code, /class _CadQueryContext/);
    assert.doesNotMatch(code, /def _cad_entity_context\(/);
    assert.doesNotMatch(code, /entity_attribute_set|fmcad\.adapters/);
    const native = preparePinnedPython(
      prepared.request.code,
      prepared.request.document,
      prepared.request.resultMode,
      prepared.request.activateDocument,
      prepared.request.documentBinding,
      [],
      prepared.typeCheckPrelude
    );
    assert.match(
      native.code,
      /ctx = _cad_entity_query_context\(cast\('adsk\.core\.Document', doc\), design, _entity_resolve_reference\)/
    );
    assert.match(native.code, /def _entity_resolve_reference\(/);
    const checked = await admission.check(
      admission.prepare(native.admissionCode)
    );
    assert.equal(checked.report.status, "passed", scenario.name);
    assert.deepEqual(checked.report.diagnostics, [], scenario.name);
  }
});

test("an exact named parameter reference compiles only its attribute-read closure", async () => {
  const runtime = createCadRuntime({
    sourceRoot: root,
    methods: [cadMethod],
  });
  const data = {
    ref: {
      kind: "parameter",
      query: { kind: "parameter", filters: { name: "model-dimension" } },
    },
    group: "fmcad.parameter",
    name: "metadata",
  };
  const prepared = runtime.prepare({
    operation: "entity.attribute.get",
    data,
    document,
    requestId: "offline-parameter-name",
  });
  const code = prepared.request.code;

  assert.match(code, /def _cad_parameter_by_name\(/);
  assert.match(code, /def _cad_document_parameter_identity\(/);
  assert.match(code, /def entity_attribute_get_parameter\(/);
  assert.equal(code.includes("    import adsk.fusion\n"), false);
  assert.equal(
    (code.match(/from collections\.abc import Callable/g) ?? []).length,
    1
  );
  assert.match(
    code,
    /parameter = _cad_parameter_by_name\(design, "model-dimension"\)/
  );
  assert.match(
    code,
    /result = entity_attribute_get_parameter\(doc, parameter, "fmcad\.parameter", "metadata"\)/
  );
  for (const excluded of [
    "def entity_attribute_get(",
    "def _attr_entity(",
    "def _entity_query(",
    "def _entity_resolve_reference(",
    "def _entity_describe(",
    "def _entity_geometry(",
    "def _entity_frame(",
    "def _entity_reasons(",
    "def _entity_neighbors(",
    "def _entity_stats(",
    "def _entity_group_rows(",
    "class _CadQueryContext",
    "class CadContext",
    "def itemsByGroup(",
    "areaProperties",
  ]) {
    assert.equal(code.includes(excluded), false, excluded);
  }

  const admission = createPythonAdmission({
    typingRoot: path.resolve("runtime/python/typing"),
  });
  const checked = await admission.check(admission.prepare(code));
  assert.equal(checked.report.status, "passed", JSON.stringify(checked.report));
  assert.deepEqual(checked.report.diagnostics, []);

  const guardedPins: Array<
    typeof document & { fileId: string; version?: number }
  > = [
    { ...document, fileId: "parameter-file" },
    { ...document, fileId: "parameter-file", version: 2 },
  ];
  for (const pin of guardedPins) {
    const guarded = runtime.prepare({
      operation: "entity.attribute.get",
      data,
      document: pin,
      requestId: `offline-parameter-name-${pin.version ?? "file"}`,
    }).request.code;
    assert.ok(
      guarded.includes(
        `document_pin: dict[str, object] = ${JSON.stringify(pin)}`
      )
    );
    assert.match(guarded, /doc-file-id mismatch/);
    if (pin.version !== undefined) {
      assert.match(guarded, /document\.version mismatch/);
      assert.match(guarded, /versionNumber/);
    }
    const guardedCheck = await admission.check(admission.prepare(guarded));
    assert.equal(
      guardedCheck.report.status,
      "passed",
      JSON.stringify(guardedCheck.report)
    );
    assert.deepEqual(guardedCheck.report.diagnostics, []);
  }

  const execution = spawnSync(
    "python3",
    [
      "-I",
      "-S",
      "-B",
      "-c",
      `
import json, sys, types
request = json.load(sys.stdin)
adsk = types.ModuleType("adsk")
adsk.__path__ = []
core = types.ModuleType("adsk.core")
fusion = types.ModuleType("adsk.fusion")
class Application:
    @staticmethod
    def get():
        return app
class Design:
    @staticmethod
    def cast(value):
        return value
core.Application = Application
core.Base = type("Base", (), {})
fusion.Design = Design
adsk.core, adsk.fusion = core, fusion
sys.modules.update({"adsk": adsk, "adsk.core": core, "adsk.fusion": fusion})
class Collection:
    def __init__(self, values):
        self.values = values
        self.count = len(values)
    def item(self, index):
        return self.values[index]
class Attribute:
    name = "metadata"
    value = '{"fixture":"model-parameter"}'
class Attributes:
    def itemByName(self, group, name):
        assert (group, name) == ("fmcad.parameter", "metadata")
        return Attribute()
class Parameter:
    name = "model-dimension"
    entityToken = "model-parameter-token"
    def __init__(self):
        self.attributes_reads = 0
    @property
    def attributes(self):
        self.attributes_reads += 1
        return Attributes()
class UnrelatedParameter:
    name = "unrelated"
    @property
    def attributes(self):
        raise AssertionError("unrelated parameter attributes must not be read")
doc = types.SimpleNamespace(
    name=${JSON.stringify(document.name)},
    creationId=${JSON.stringify(document.creationId)},
    isValid=True,
    allDocumentReferences=Collection([]),
)
parameter = Parameter()
design = types.SimpleNamespace(
    parentDocument=doc,
    allParameters=Collection([UnrelatedParameter(), parameter]),
)
doc.products = types.SimpleNamespace(itemByProductType=lambda kind: design)
app = types.SimpleNamespace(documents=Collection([doc]))
exec(compile(request["source"], "<entity-attribute-get-parameter>", "exec"), globals())
assert parameter.attributes_reads == 1, parameter.attributes_reads
class MissingAttributes:
    pass
class NullAttributes:
    def __init__(self):
        self.attributes_reads = 0
    @property
    def attributes(self):
        self.attributes_reads += 1
        return None
missing_attribute_message = "Target does not expose attributes; select a component, body, face, occurrence, or parameter"
def assert_missing_attributes(parameter):
    try:
        entity_attribute_get_parameter(doc, parameter, "fmcad.parameter", "metadata")
    except ValueError as error:
        assert str(error) == missing_attribute_message, str(error)
    else:
        raise AssertionError("Expected missing-attributes ValueError")
assert_missing_attributes(MissingAttributes())
null_attributes = NullAttributes()
assert_missing_attributes(null_attributes)
assert null_attributes.attributes_reads == 1, null_attributes.attributes_reads
`,
    ],
    {
      input: JSON.stringify({ source: code }),
      encoding: "utf8",
    }
  );
  assert.equal(execution.error, undefined, execution.error?.message);
  assert.equal(execution.status, 0, execution.stdout + execution.stderr);
  const result = JSON.parse(execution.stdout) as Record<string, unknown>;
  assert.deepEqual(result["resourceIdentity"], {
    token: "model-parameter-token",
    kind: "parameter",
    name: "model-dimension",
  });
  assert.deepEqual(result["attributes"], [
    { name: "metadata", value: '{"fixture":"model-parameter"}' },
  ]);
  assert.deepEqual(result["documentIdentity"], {
    creationId: document.creationId,
    name: document.name,
  });
  assert.deepEqual(result["frame"], {
    space: "component",
    component: { kind: "component", name: "root" },
  });
});

test("parameter-name print-only input omits Native caller-result capture", () => {
  const runtime = createCadRuntime({
    sourceRoot: root,
    methods: [cadMethod],
  });
  const prepared = runtime.prepare({
    operation: "entity.attribute.get",
    data: {
      ref: {
        kind: "parameter",
        query: { kind: "parameter", filters: { name: "model-dimension" } },
      },
      group: "fmcad.parameter",
      name: "metadata",
    },
    document,
  });
  assert.equal(prepared.request.resultMode, "none");

  const native = preparePinnedPython(
    prepared.request.code,
    prepared.request.document,
    prepared.request.resultMode
  );
  assert.match(native.code, /"returnValue": None/);
  assert.equal(native.code.includes('_swarm_scope["_mcp_result"]'), false);
  assert.equal(native.code.includes('_swarm_scope.get("_mcp_result")'), false);
  assert.equal(native.code.includes("str(_swarm_scope"), false);
});

test("registered method binds the exact document and read-only handler", () => {
  const wrapper = cadMethod.buildWrapper({
    data: { ref: { kind: "component", name: "root" }, group: "coverage" },
    document: { name: "Pinned document", creationId: "pinned-creation" },
  });

  assert.match(
    wrapper,
    /document_pin: dict\[str, object\] = \{"name":"Pinned document","creationId":"pinned-creation"\}/
  );
  assert.match(
    wrapper,
    /cad_document_name, cad_document_creation_id = _cad_document_pin_fields\(document_pin\)/
  );
  assert.match(
    wrapper,
    /doc = _cad_document_target_identity\(\[app\.documents\.item\(index\) for index in range\(app\.documents\.count\)\], cad_document_name, cad_document_creation_id\)/
  );
  assert.match(wrapper, /_cad_document_design\(doc\)/);
  assert.match(
    wrapper,
    /ctx = CadContext\(cast\('adsk\.core\.Document', doc\), design, _cad_basic_reference_resolver, _cad_basic_reference_ref_root\)/
  );
  assert.match(wrapper, /ctx\.assert_identity\(\)/);
  assert.match(wrapper, /data = cast\('dict\[str, object\]', json\.loads\(/);
  assert.match(wrapper, /entity_attribute_get\(ctx, data\)/);
  assert.match(wrapper, /allow_nan=False/);
  assert.doesNotMatch(
    wrapper,
    /request\[['"]document['"]\]|entity_attribute_set|CAD_HANDLERS|fmcad\.adapters/
  );
  assert.match(wrapper, /Pinned document/);
  assert.match(wrapper, /pinned-creation/);
});

test("known document literals keep optional file and version guards", async () => {
  const runtime = createCadRuntime({
    sourceRoot: root,
    methods: [cadMethod],
  });
  const pins = [
    {
      document: { ...document, fileId: "attribute-file" },
      expected: [
        "_cad_document_pin_validate_file_id",
        "_cad_document_pin_verify_file_id",
      ],
      excluded: ["_cad_document_pin_verify_version", "versionNumber"],
    },
    {
      document: { ...document, fileId: "attribute-file", version: 4 },
      expected: [
        "_cad_document_pin_validate_version",
        "_cad_document_pin_verify_version",
        "versionNumber",
      ],
      excluded: ["_cad_document_pin_verify_file_id"],
    },
  ];
  const admission = createPythonAdmission({
    typingRoot: path.resolve("runtime/python/typing"),
  });

  for (const { document: pin, expected, excluded } of pins) {
    const prepared = runtime.prepare({
      operation: "entity.attribute.get",
      data: { ref: { kind: "component", name: "root" }, group: "coverage" },
      document: pin,
    });
    const code = prepared.request.code;
    assert.ok(
      code.includes(`document_pin: dict[str, object] = ${JSON.stringify(pin)}`)
    );
    assert.doesNotMatch(
      code,
      /_cad_document_pin_names\(|_cad_document_pin_identity\(|request\[['"]document['"]\]/
    );
    for (const required of expected)
      assert.ok(code.includes(required), required);
    for (const unused of excluded) assert.ok(!code.includes(unused), unused);
    const checked = await admission.check(admission.prepare(code));
    assert.equal(checked.report.status, "passed", JSON.stringify(pin));
    assert.deepEqual(checked.report.diagnostics, [], JSON.stringify(pin));
  }
});

test("entity.attribute.get reads one exact name and returns the real owner", () => {
  const result = runPython(`
ctx, collection = fixture()
ref = {"kind": "body", "token": "input-token"}
out = namespace["entity_attribute_get"](ctx, {"ref": ref, "group": "coverage", "name": "source"})
assert out["attributes"] == [{"name": "source", "value": "second"}]
assert out["count"] == 1
assert out["resourceIdentity"] == {"kind": "body", "token": "actual-owner-token", "name": "Body display"}
assert ctx.resolved == [ref]
assert ctx.references == [ctx.entity, ctx.root]
assert collection.calls == [("itemByName", "coverage", "source")]
assert out["documentIdentity"] == {"creationId": "target-creation", "name": "Pinned document"}
assert out["operation"] == "entity.attribute.get" and out["success"] is True
`);
  assert.equal(result.status, 0, result.stderr);
});

test("entity.attribute.get reads the requested group only and supports a missing name", () => {
  const result = runPython(`
ctx, collection = fixture()
group = namespace["entity_attribute_get"](ctx, {"ref": {}, "group": "coverage"})
assert group["attributes"] == [
    {"name": "source", "value": "second"},
    {"name": "revision", "value": "r3"},
]
assert group["count"] == 2
assert collection.calls == [("itemsByGroup", "coverage")]

ctx, collection = fixture()
missing = namespace["entity_attribute_get"](ctx, {"ref": {}, "group": "coverage", "name": "absent"})
assert missing["attributes"] == [] and missing["count"] == 0
assert collection.calls == [("itemByName", "coverage", "absent")]
`);
  assert.equal(result.status, 0, result.stderr);
});

test("entity.attribute.get rejects missing, unknown, and invalid input fields", () => {
  const result = runPython(`
ctx, _ = fixture()
handler = namespace["entity_attribute_get"]
expect_error(lambda: handler(ctx, None), TypeError, "Operation data must be an object")
expect_error(lambda: handler(ctx, {"group": "coverage"}), ValueError, "Missing inputs: ['ref']")
expect_error(lambda: handler(ctx, {"ref": {}, "group": "coverage", "value": "x"}), ValueError, "unsupported inputs: ['value']")
for group in ("", "  ", None, 3):
    expect_error(lambda: handler(ctx, {"ref": {}, "group": group}), ValueError, "group (namespace)")
for name in ("", "  ", None, 3):
    expect_error(lambda: handler(ctx, {"ref": {}, "group": "coverage", "name": name}), ValueError, "name must be a nonempty string")
`);
  assert.equal(result.status, 0, result.stderr);
});

test("entity.attribute.get rejects targets without an attribute collection", () => {
  const result = runPython(`
for entity in (object(), types.SimpleNamespace(attributes=None)):
    ctx = Context(entity)
    expect_error(
        lambda: namespace["entity_attribute_get"](ctx, {"ref": {}, "group": "coverage"}),
        ValueError,
        "Target does not expose attributes",
    )
`);
  assert.equal(result.status, 0, result.stderr);
});

test("entity.attribute.get source contains no write or set-handler path", () => {
  assert.doesNotMatch(
    source,
    /entity_attribute_set|attributes_collection\.add|\.save\s*\(/
  );
  assert.doesNotMatch(source, /CAD_HANDLERS|entity\.attribute\.set/);
});
