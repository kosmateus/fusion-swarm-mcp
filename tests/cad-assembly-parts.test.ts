import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { resolve } from "node:path";
import { spawnSync } from "node:child_process";
import test from "node:test";
import { createCadRuntime, loadCadMethodModules } from "../src/cad";
import type { DocumentPin } from "../src/contracts";
import { createPythonAdmission } from "../src/python";
import { preparePinnedPython } from "../src/runtime/python";

const methodDirectory = resolve(__dirname, "../src/cad/methods");
const methods = loadCadMethodModules(methodDirectory);
const assemblyPartsMethod = methods.find(
  (method) => method.operation === "assembly.parts"
);
assert.ok(assemblyPartsMethod);

const runtime = createCadRuntime({
  sourceRoot: process.cwd(),
  methods: [assemblyPartsMethod],
});

const document: DocumentPin = {
  name: "Assembly parts offline fixture",
  creationId: "assembly-parts-offline",
};

const input = {
  operation: "assembly.parts",
  data: {},
  document,
  requestId: "assembly-parts-offline-request",
};

const catalogMetadata = {
  id: "catalog-leaf",
  item: { id: "catalog-leaf", name: "Leaf" },
  owner: "offline-fixture",
  revision: "r1",
  digest: "fixture-digest",
};

const prepareAssembly = (documentPin: DocumentPin = document) => {
  const prepared = runtime.prepare({ ...input, document: documentPin });
  const native = preparePinnedPython(
    prepared.request.code,
    prepared.request.document,
    prepared.request.resultMode,
    prepared.request.activateDocument,
    prepared.request.documentBinding
  );
  return { prepared, native };
};

const pythonHarness = `
import json, sys, types

request = json.load(sys.stdin)

class Collection:
    def __init__(self, values):
        self.values = values
        self.count = len(values)
        self.item_calls = []
    def item(self, index):
        self.item_calls.append(index)
        return self.values[index]

class Attribute:
    def __init__(self, value):
        self.value = value

class Attributes:
    def __init__(self):
        self.values = {}
    def itemByName(self, group, name):
        assert group == "fmcad.dataImport.v1"
        return self.values.get((group, name))

class Component:
    def __init__(self, name, token, body_count):
        self.name = name
        self.entityToken = token
        self.objectType = "adsk::fusion::Component"
        self.bRepBodies = Collection([object() for _ in range(body_count)])
        self.allOccurrences = Collection([])
        self.attributes = Attributes()

class Occurrence:
    def __init__(self, name, token, component, path):
        self.name = name
        self.entityToken = token
        self.component = component
        self.fullPathName = path
        self.nativeObject = None
        self.objectType = "adsk::fusion::Occurrence"

root = Component("Root", "root-token", 0)
alpha = Component("Alpha", "alpha-token", 1)
subassembly = Component("Subassembly", "subassembly-token", 0)
leaf = Component("Leaf", "leaf-token", 2)
uninstanced = Component("Uninstanced", "uninstanced-token", 4)
leaf.attributes.values[("fmcad.dataImport.v1", "item")] = Attribute(
    json.dumps(request["catalogMetadata"])
)
root.allOccurrences = Collection([
    Occurrence("Alpha:1", "alpha-occurrence-1", alpha, "Alpha:1"),
    Occurrence("Alpha:2", "alpha-occurrence-2", alpha, "Alpha:2"),
    Occurrence("Subassembly:1", "subassembly-occurrence", subassembly, "Subassembly:1"),
    Occurrence("Leaf:1", "leaf-occurrence-1", leaf, "Subassembly:1+Leaf:1"),
    Occurrence("Leaf:2", "leaf-occurrence-2", leaf, "Subassembly:1+Leaf:2"),
])

class Design:
    def __init__(self, doc):
        self.parentDocument = doc
        self.rootComponent = root
        self.allComponents = Collection([root, alpha, subassembly, leaf, uninstanced])
    @staticmethod
    def cast(value):
        return value if isinstance(value, Design) else None

class Products:
    def __init__(self, design):
        self.design = design
    def itemByProductType(self, product_type):
        assert product_type == "DesignProductType"
        return self.design

class Document:
    def __init__(self):
        self.name = "Assembly parts offline fixture"
        self.creationId = "assembly-parts-offline"
        self.isValid = True
        self.design = Design(self)
        self.products = Products(self.design)

doc = Document()
peer = Document()
peer.name = "Peer"
peer.creationId = "peer-document"
class Documents(Collection):
    pass

documents = Documents([peer, doc])
app = types.SimpleNamespace(documents=documents, activeDocument=peer)
adsk = types.ModuleType("adsk")
core = types.ModuleType("adsk.core")
fusion = types.ModuleType("adsk.fusion")
class Application:
    @staticmethod
    def get():
        return app
core.Application = Application
fusion.Design = Design
adsk.core = core
adsk.fusion = fusion
sys.modules.update({"adsk": adsk, "adsk.core": core, "adsk.fusion": fusion})

scope = {"__name__": "__main__", "__swarm_document__": doc}
exec(compile(request["code"], "<assembly-parts-payload>", "exec"), scope)
bad_inputs = (None, [], {"component": "Alpha"})
for bad_input in bad_inputs:
    try:
        scope["_assembly_parts"](doc, doc.design, bad_input)
    except ValueError:
        pass
    else:
        raise AssertionError("Non-empty or non-object data was accepted")

leaf.attributes.values[("fmcad.dataImport.v1", "item")] = Attribute("{")
try:
    scope["_assembly_parts"](doc, doc.design, {})
except json.JSONDecodeError:
    pass
else:
    raise AssertionError("Invalid stored item metadata was accepted")

leaf.attributes.values[("fmcad.dataImport.v1", "item")] = Attribute(
    json.dumps(request["catalogMetadata"])
)
native_scope = {"__name__": "__main__"}
exec(compile(request["native"], "<assembly-parts-native>", "exec"), native_scope)
print(json.dumps({
    "receipt": json.loads(native_scope["_mcp_result"]),
    "activeDocument": app.activeDocument.name,
    "documentItemCalls": documents.item_calls,
    "hasCallerScope": "_swarm_scope" in native_scope,
}))
`;

test("assembly.parts is registered once with a unique minimal source graph", () => {
  assert.equal(
    methods.filter((method) => method.operation === "assembly.parts").length,
    1
  );
  assert.equal(
    new Set(assemblyPartsMethod.definitions.map(({ symbol }) => symbol)).size,
    assemblyPartsMethod.definitions.length
  );
});

test("compiled caller consumes the exact non-activating Native document binding", async () => {
  const { prepared, native } = prepareAssembly();

  assert.equal(
    prepared.sourceHash,
    createHash("sha256").update(prepared.request.code, "utf8").digest("hex")
  );
  assert.equal(prepared.request.resultMode, "none");
  assert.equal(prepared.request.activateDocument, false);
  assert.equal(prepared.request.documentBinding, "__swarm_document__");
  assert.deepEqual(
    prepared.artifact.units.map(({ id }) => id).sort(),
    [
      "assembly.parts.component-reference",
      "assembly.parts.catalog",
      "assembly.parts.handler",
      "assembly.parts.occurrence-reference",
      "cad.registered-types",
      "cad.wrapper",
      "shared.document.cast",
      "shared.document.design",
      "shared.document.fusion",
    ].sort()
  );
  assert.match(
    prepared.request.code,
    /_cad_document_cast\("adsk\.core\.Document", globals\(\)\["__swarm_document__"\]\)/
  );
  assert.equal(
    (
      prepared.request.code.match(
        /^from typing import cast as _cad_document_cast$/gm
      ) ?? []
    ).length,
    1
  );
  assert.doesNotMatch(prepared.request.code, /^from typing import cast$/m);
  assert.doesNotMatch(native.code, /from typing import cast\\n/);
  assert.match(prepared.request.code, /_cad_document_design/);
  assert.match(prepared.request.code, /def _assembly_parts\(/);
  assert.match(
    prepared.request.code,
    /def _assembly_parts_component_reference\(/
  );
  assert.match(
    prepared.request.code,
    /def _assembly_parts_occurrence_reference\(/
  );
  assert.match(prepared.request.code, /def _assembly_parts_catalog\(/);
  assert.doesNotMatch(
    prepared.request.code,
    /_assembly_misc|_cad_entity_context|_cad_fields|_di_get|_di_json_object|_data_import|CAD_HANDLERS|assembly\.ground|assembly\.rigid_group|_cad_document_pin_|documents\.item|application =/
  );
  assert.match(native.code, /DOCUMENT_IDENTITY_MISMATCH/);
  assert.match(native.code, /swarmSourceHash/);
  assert.doesNotMatch(
    native.code,
    /_swarm_scope|activeDocument|\.activate\(|_swarm_app/
  );
  assert.equal(
    (native.code.match(/_swarm_documents\.item\(i\)/g) ?? []).length,
    1
  );

  const admission = createPythonAdmission({
    typingRoot: resolve(process.cwd(), "runtime/python/typing"),
  });
  await admission.check(admission.prepare(native.code));
});

test("removing an emitted dependency fails compilation instead of falling back to a larger source", () => {
  for (const symbol of [
    "_assembly_parts_occurrence_reference",
    "_assembly_parts_catalog",
  ]) {
    const missingDependency = {
      ...assemblyPartsMethod,
      definitions: assemblyPartsMethod.definitions.filter(
        (definition) => definition.symbol !== symbol
      ),
    };
    const incompleteRuntime = createCadRuntime({
      sourceRoot: process.cwd(),
      methods: [missingDependency],
    });

    assert.throws(
      () => incompleteRuntime.prepare(input),
      new RegExp(`Missing payload definition: ${symbol}`)
    );
  }
});

test("assembly.parts counts repeated and nested occurrence paths, excluding root and unused definitions", () => {
  const { prepared, native } = prepareAssembly();
  const execution = spawnSync(
    "python3",
    ["-I", "-S", "-B", "-c", pythonHarness],
    {
      input: JSON.stringify({
        code: prepared.request.code,
        native: native.code,
        catalogMetadata,
      }),
      encoding: "utf8",
    }
  );
  assert.equal(execution.status, 0, execution.stderr);

  const [callerOutput, nativeOutput, auditOutput] = execution.stdout
    .trim()
    .split("\n");
  const result = JSON.parse(callerOutput!) as {
    parts: {
      component: Record<string, unknown>;
      quantity: number;
      occurrences: Record<string, unknown>[];
      bodyCount: number;
      catalog?: Record<string, unknown>;
    }[];
    scope: string;
  };
  const nativeResult = JSON.parse(nativeOutput!) as typeof result;
  const audit = JSON.parse(auditOutput!) as {
    receipt: { returnValue: string | null };
    activeDocument: string;
    documentItemCalls: number[];
    hasCallerScope: boolean;
  };
  assert.deepEqual(nativeResult, result);
  assert.deepEqual(audit.documentItemCalls, [0, 1]);
  assert.equal(audit.activeDocument, "Peer");
  assert.equal(audit.hasCallerScope, false);
  assert.equal(audit.receipt.returnValue, null);
  assert.equal(
    result.scope,
    "all occurrence paths, including subassemblies; root excluded; not a manufacturing BOM"
  );
  assert.deepEqual(
    result.parts.map(({ component, quantity, bodyCount }) => [
      component["name"],
      quantity,
      bodyCount,
    ]),
    [
      ["Alpha", 2, 1],
      ["Subassembly", 1, 0],
      ["Leaf", 2, 2],
    ]
  );
  assert.deepEqual(
    result.parts[0]?.occurrences.map(({ path }) => path),
    ["Alpha:1", "Alpha:2"]
  );
  assert.deepEqual(
    result.parts[2]?.occurrences.map(({ path }) => path),
    ["Subassembly:1+Leaf:1", "Subassembly:1+Leaf:2"]
  );
  assert.equal("catalog" in (result.parts[0] ?? {}), false);
  assert.deepEqual(result.parts[2]?.catalog, catalogMetadata);
  assert.deepEqual(result.parts[2]?.occurrences[0], {
    token: "leaf-occurrence-1",
    kind: "occurrence",
    name: "Leaf:1",
    component: {
      token: "leaf-token",
      kind: "component",
      name: "Leaf",
    },
    path: "Subassembly:1+Leaf:1",
  });
  assert.deepEqual(result.parts[0]?.component, {
    token: "alpha-token",
    kind: "component",
    name: "Alpha",
  });
  assert.equal(
    result.parts.some(({ component }) => component["name"] === "Root"),
    false
  );
  assert.doesNotMatch(execution.stdout, /Uninstanced|root-token/);
});

test("the no-input contract rejects all non-empty and non-object data before payload generation", () => {
  for (const data of [null, [], { component: "Alpha" }]) {
    assert.throws(
      () => runtime.prepare({ ...input, data }),
      /assembly.parts data must be an empty object/
    );
  }
});

test("background Native pin variants include only their required file and version guards", () => {
  const filePin: DocumentPin = {
    ...document,
    fileId: "assembly-parts-file",
  };
  const versionPin: DocumentPin = {
    ...filePin,
    version: 7,
  };
  const fileCode = prepareAssembly(filePin).native.code;
  const versionCode = prepareAssembly(versionPin).native.code;

  assert.match(fileCode, /DOCUMENT_FILE_MISMATCH/);
  assert.doesNotMatch(fileCode, /versionNumber/);
  assert.match(versionCode, /DOCUMENT_FILE_MISMATCH/);
  assert.match(versionCode, /versionNumber/);
  assert.equal(
    (fileCode.match(/_swarm_documents\.item\(i\)/g) ?? []).length,
    1
  );
  assert.equal(
    (versionCode.match(/_swarm_documents\.item\(i\)/g) ?? []).length,
    1
  );
});
