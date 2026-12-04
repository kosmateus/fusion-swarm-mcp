import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { createCadRuntime } from "../src/cad";
import { entityAttributeGetReferencePlan } from "../src/cad/routing/entity-attribute-get-reference-plan";
import { cadMethod } from "../src/cad/methods/entity-attribute-get";
import type { JsonValue } from "../src/contracts";
import { createPythonAdmission } from "../src/python";
import { preparePinnedPython } from "../src/runtime/python";
import { decodeNativeExecution } from "../src/runtime/execution-result";

const root = process.cwd();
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
    "entity_attribute_get_root_named",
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

interface RootNamedOracle {
  readonly document: { readonly name: string; readonly creationId: string };
  readonly data: {
    readonly ref: JsonValue;
    readonly group: string;
    readonly name: string;
  };
  readonly attributeRows: readonly {
    readonly group: string;
    readonly name: string;
    readonly value: string;
  }[];
  readonly expected: Readonly<Record<string, unknown>>;
  readonly calls: readonly (readonly string[])[];
}

const rootNamedOracle = JSON.parse(
  fs.readFileSync(
    path.join(
      root,
      "tests/fixtures/cad-entity-attribute-get-root-named-oracle.json"
    ),
    "utf8"
  )
) as RootNamedOracle;

const supportedPythonVersions = ["3.10", "3.11", "3.12"] as const;
const selectedPythonVersion = supportedPythonVersions.find(
  (version) => version === process.env["FMCAD_PYTHON_VERSION"]
);
const createAttributeGetAdmission = () =>
  createPythonAdmission({
    typingRoot: path.resolve("runtime/python/typing"),
    ...(process.env["FMCAD_PYTHON"]
      ? { pythonExecutable: process.env["FMCAD_PYTHON"] }
      : {}),
    ...(selectedPythonVersion ? { pythonVersion: selectedPythonVersion } : {}),
  });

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

const runPreparedCaller = (
  code: string,
  oracle: RootNamedOracle,
  overrides: {
    readonly creationId?: string;
    readonly isValid?: boolean;
    readonly designOwned?: boolean;
  } = {}
) => {
  const harness = `
import contextlib, io, json, sys, types

caller = ${JSON.stringify(code)}
document_pin = ${JSON.stringify(oracle.document)}
document_creation_id = ${JSON.stringify(overrides.creationId ?? oracle.document.creationId)}
document_is_valid = ${overrides.isValid === false ? "False" : "True"}
rows = ${JSON.stringify(oracle.attributeRows)}

class Attribute:
    def __init__(self, row):
        self.name = row["name"]
        self.value = row["value"]

class Attributes:
    def __init__(self, values):
        self.values = values
        self.calls = []
    def itemByName(self, group, name):
        self.calls.append(["itemByName", group, name])
        row = next((item for item in self.values if item["group"] == group and item["name"] == name), None)
        return None if row is None else Attribute(row)
    def itemsByGroup(self, group):
        self.calls.append(["itemsByGroup", group])
        return [Attribute(row) for row in self.values if row["group"] == group]

class RootComponent:
    def __init__(self):
        self.attributes = Attributes(rows)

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

namespace = {"__name__": "__main__"}
captured = io.StringIO()
try:
    with contextlib.redirect_stdout(captured):
        exec(compile(caller, "<prepared-caller>", "exec"), namespace)
except Exception as error:
    outcome = {
        "error": type(error).__name__,
        "message": str(error),
        "calls": document.rootComponent.attributes.calls,
        "output": captured.getvalue().splitlines(),
    }
else:
    root_identity_rejection = None
    if "ctx" in namespace:
        try:
            namespace["_cad_basic_reference_ref_root"](namespace["ctx"], object())
        except RuntimeError as error:
            root_identity_rejection = str(error)
    outcome = {
        "result": namespace.get("result"),
        "receipt": json.loads(namespace["_mcp_result"]) if "_mcp_result" in namespace else None,
        "calls": document.rootComponent.attributes.calls,
        "output": captured.getvalue().splitlines(),
        "rootIdentityRejection": root_identity_rejection,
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
    readonly rootIdentityRejection?: string | null;
  };
};

test("exact root named read compiles its pinned minimal attribute payload", async () => {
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
  assert.match(prepared.request.code, /def entity_attribute_get_root_named\(/);
  assert.match(prepared.request.code, /itemByName\(/);
  assert.doesNotMatch(
    prepared.request.code,
    /def _attr_operation_data\(|def _attr_get_named\(|def entity_attribute_get\(|itemsByGroup\(/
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
  assert.doesNotMatch(
    prepared.request.code,
    /def _cad_basic_reference_resolver\(|def _cad_resolve_basic_reference\(|def resolve\(/
  );
  assert.match(prepared.request.code, /def _cad_basic_reference_ref_root\(/);
  assert.doesNotMatch(prepared.request.code, /def _cad_basic_reference_root\(/);
  assert.match(
    prepared.request.code,
    /ctx = CadContext\(cast\('adsk\.core\.Document', doc\), design, _cad_basic_reference_ref_root\)/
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
  assert.doesNotMatch(
    prepared.request.code,
    /data\.get\(['"](?:group|name)['"]\)/
  );
  assert.doesNotMatch(prepared.request.code, /if TYPE_CHECKING:/);
  assert.ok(prepared.typeCheckPrelude);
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
  for (const [label, code] of [
    ["Native", native.code],
    ["RPC admission", native.admissionCode],
  ] as const) {
    assert.match(code, /entity_attribute_get_root_named/);
    assert.match(code, /itemByName\(/);
    assert.match(code, /ctx\.assert_identity\(\)/);
    assert.match(code, /_cad_basic_reference_ref_root/);
    assert.doesNotMatch(code, /def _attr_operation_data\(/, label);
    assert.doesNotMatch(code, /def _attr_get_named\(/, label);
    assert.doesNotMatch(code, /def _cad_basic_reference_resolver\(/, label);
    assert.doesNotMatch(code, /def _cad_resolve_basic_reference\(/, label);
    assert.doesNotMatch(code, /def resolve\(/, label);
    assert.doesNotMatch(code, /data\.get\(['"](?:group|name)['"]\)/, label);
  }
  assert.doesNotMatch(native.code, /TYPE_CHECKING|itemsByGroup\(/);
  assert.match(native.admissionCode, /TYPE_CHECKING/);
  for (const guard of [
    "_cad_document_target_identity",
    "_cad_document_design",
    "Pinned document identity changed",
    "Design no longer belongs to the pinned document",
    "allow_nan=False",
  ]) {
    assert.ok(native.code.includes(guard), guard);
  }
  const admission = createAttributeGetAdmission();
  const checked = await admission.check(
    admission.prepare(native.admissionCode)
  );
  assert.equal(checked.report.status, "passed");
  assert.deepEqual(checked.report.diagnostics, []);
});

test("prepared root read matches the frozen result oracle in Caller and Native", () => {
  const runtime = createCadRuntime({
    sourceRoot: root,
    methods: [cadMethod],
  });
  const prepared = runtime.prepare({
    operation: "entity.attribute.get",
    data: rootNamedOracle.data,
    document: rootNamedOracle.document,
    requestId: "frozen-root-read-oracle",
  });
  const native = preparePinnedPython(
    prepared.request.code,
    prepared.request.document,
    prepared.request.resultMode,
    prepared.request.activateDocument,
    prepared.request.documentBinding,
    [],
    prepared.typeCheckPrelude
  );

  const caller = runPreparedCaller(prepared.request.code, rootNamedOracle);
  assert.deepEqual(caller.result, rootNamedOracle.expected);
  assert.deepEqual(caller.calls, rootNamedOracle.calls);
  assert.equal(
    caller.rootIdentityRejection,
    "Root reference resolved to a non-root entity"
  );

  const wire = runPreparedCaller(native.code, rootNamedOracle);
  assert.deepEqual(JSON.parse(wire.output[0]!), rootNamedOracle.expected);
  assert.deepEqual(wire.calls, rootNamedOracle.calls);
  assert.deepEqual(wire.receipt?.["document"], rootNamedOracle.document);
  assert.equal(wire.receipt?.["swarmSourceHash"], prepared.sourceHash);
  assert.equal(native.sourceHash, prepared.sourceHash);
  assert.equal(
    native.wireHash,
    createHash("sha256").update(native.code, "utf8").digest("hex")
  );
  assert.ok(wire.receipt);
  const expectedNativeBinding = {
    sourceHash: prepared.sourceHash,
    pid: Number(wire.receipt["pid"]),
    document: prepared.request.document,
  };
  const nativeExecution = (receipt: Record<string, unknown>) => ({
    isError: false,
    content: [
      {
        type: "text",
        text: JSON.stringify({
          stdout: JSON.stringify(rootNamedOracle.expected),
          stderr: "",
          success: true,
          return_value: JSON.stringify(receipt),
        }),
      },
    ],
  });
  assert.equal(
    decodeNativeExecution(nativeExecution(wire.receipt), expectedNativeBinding)
      .kind,
    "completed"
  );
  assert.throws(
    () =>
      decodeNativeExecution(
        nativeExecution({
          ...wire.receipt,
          swarmSourceHash: "0".repeat(64),
        }),
        expectedNativeBinding
      ),
    /does not match source/
  );
});

test("root specialization leaves invalid and extended inputs on guarded paths", () => {
  const runtime = createCadRuntime({
    sourceRoot: root,
    methods: [cadMethod],
  });
  const input = {
    ref: { kind: "component", name: "root" },
    group: "coverage",
    name: "source",
  };
  const fallbackCases = [
    { ...input, group: "  " },
    { ...input, group: "\u001c" },
    { ...input, name: "" },
    { ...input, name: null },
    { ...input, name: "\u0085" },
    { ...input, extra: "unsupported" },
    {
      ...input,
      ref: { kind: "component", name: "root", token: "stale-token" },
    },
  ];

  for (const data of fallbackCases) {
    const code = runtime.prepare({
      operation: "entity.attribute.get",
      data,
      document,
    }).request.code;
    assert.doesNotMatch(code, /entity_attribute_get_root_named/);
    assert.match(code, /def _attr_operation_data\(/);
    assert.match(code, /def _attr_get_named\(/);
    assert.match(code, /group \(namespace\) must be a nonempty string/);
    assert.match(code, /name must be a nonempty string/);
  }
});

test("root read rejects invalid document identity and ownership before lookup", () => {
  const runtime = createCadRuntime({
    sourceRoot: root,
    methods: [cadMethod],
  });
  const prepared = runtime.prepare({
    operation: "entity.attribute.get",
    data: rootNamedOracle.data,
    document: rootNamedOracle.document,
  });

  const invalid = runPreparedCaller(prepared.request.code, rootNamedOracle, {
    isValid: false,
  });
  assert.equal(invalid.error, "RuntimeError");
  assert.match(invalid.message ?? "", /identity changed/);
  assert.deepEqual(invalid.calls, []);

  const wrongOwner = runPreparedCaller(prepared.request.code, rootNamedOracle, {
    designOwned: false,
  });
  assert.equal(wrongOwner.error, "RuntimeError");
  assert.match(wrongOwner.message ?? "", /Design no longer belongs/);
  assert.deepEqual(wrongOwner.calls, []);

  const wrongDocument = runPreparedCaller(
    prepared.request.code,
    rootNamedOracle,
    { creationId: "different-creation" }
  );
  assert.equal(wrongDocument.error, "ValueError");
  assert.match(wrongDocument.message ?? "", /doc-id mismatch/);
  assert.deepEqual(wrongDocument.calls, []);

  const unsafeMutation = prepared.request.code.replace(
    "ctx.assert_identity()\n",
    ""
  );
  assert.notEqual(unsafeMutation, prepared.request.code);
  const mutationOutcome = runPreparedCaller(unsafeMutation, rootNamedOracle, {
    isValid: false,
  });
  assert.equal(mutationOutcome.error, undefined);
  assert.deepEqual(
    JSON.parse(mutationOutcome.output[0]!),
    rootNamedOracle.expected
  );
  assert.deepEqual(mutationOutcome.calls, rootNamedOracle.calls);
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
    {
      name: "root-alias",
      ref: { name: "rootAlias" },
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
    assert.doesNotMatch(code, /entity_attribute_get_root_named/);
    assert.doesNotMatch(code, /entity_attribute_set|fmcad\.adapters/);
    const checked = await admission.check(admission.prepare(code));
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
