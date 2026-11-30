import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { createCadRuntime } from "../src/cad";
import { entityAttributeGetReferencePlan } from "../src/cad/routing/entity-attribute-get-reference-plan";
import { cadMethod } from "../src/cad/methods/entity-attribute-get";
import { createPythonAdmission } from "../src/python";
import { preparePinnedPython } from "../src/runtime/python";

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
    "_attr_entity", "_attr_request", "_attr_values", "_attribute_result",
    "entity_attribute_get", "entity_attribute_get_root",
}
functions = {node.name for node in tree.body if isinstance(node, ast.FunctionDef)}
assert functions == expected_functions, (functions, expected_functions)
classes = {node.name for node in tree.body if isinstance(node, ast.ClassDef)}
assert classes == {"_AttributeCollection"}, classes
imports = [node for node in tree.body if isinstance(node, ast.ImportFrom)]
assert len(imports) == 1 and imports[0].module == "typing"
assert {
    (alias.name, alias.asname)
    for alias in imports[0].names
} == {("Protocol", "_CAD_PROTOCOL"), ("cast", "_cad_document_cast")}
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
        self.component = object()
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
        if entity is self.component:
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

const nativeFor = (
  prepared: ReturnType<ReturnType<typeof createCadRuntime>["prepare"]>
) =>
  preparePinnedPython(
    prepared.request.code,
    prepared.request.document,
    prepared.request.resultMode,
    prepared.request.activateDocument,
    prepared.request.documentBinding,
    prepared.request.typeCheckPrelude
  );

test("entity.attribute.get caller variants use the checked background binding", async () => {
  const inputs = [
    {
      ref: { kind: "component", name: "root" },
      group: "coverage",
      name: "source",
    },
    { ref: { kind: "body", token: "body-token" }, group: "coverage" },
    { ref: { query: { kind: "body", filters: { name: "Body" } } } },
    {
      ref: {
        kind: "parameter",
        query: { kind: "parameter", filters: { name: "dimension" } },
      },
      group: "coverage",
      name: "source",
    },
  ];
  const runtime = createCadRuntime({
    sourceRoot: root,
    methods: [cadMethod],
  });
  const admission = createPythonAdmission({
    typingRoot: path.resolve("runtime/python/typing"),
  });

  for (const data of inputs) {
    const prepared = runtime.prepare({
      operation: "entity.attribute.get",
      data,
      document,
    });
    assert.equal(prepared.request.activateDocument, false);
    assert.equal(prepared.request.documentBinding, "__swarm_document__");
    assert.match(
      prepared.request.code,
      /doc = _cad_document_cast\("object", globals\(\)\["__swarm_document__"\]\)/
    );
    assert.doesNotMatch(
      prepared.request.code,
      /Application\.get\(\)|_cad_document_target|\.documents\.item\(/
    );
    const native = nativeFor(prepared);
    assert.match(native.code, /"__swarm_document__": _swarm_document/);
    assert.doesNotMatch(native.code, /activeDocument|\.activate\(/);
    assert.equal(
      [...native.code.matchAll(/_swarm_documents\.item\(i\)/g)].length,
      1
    );
    const checked = await admission.check(
      admission.prepare(native.admissionCode)
    );
    assert.equal(checked.report.status, "passed");
    assert.deepEqual(checked.report.diagnostics, []);
  }
});

test("registered method compiles its pinned basic-reference payload", () => {
  const data = {
    ref: { kind: "body", token: "body-token" },
    group: "FMCAD_COVERAGE_attribute_get_8f449d2b4f",
    name: "source",
  };
  const runtime = createCadRuntime({
    sourceRoot: root,
    methods: [cadMethod],
  });
  const prepared = runtime.prepare({
    operation: "entity.attribute.get",
    data,
    document,
  });

  assert.equal(entityAttributeGetReferencePlan(data.ref), "basic");
  assert.match(prepared.request.code, /def entity_attribute_get\(/);
  assert.equal(prepared.request.activateDocument, false);
  assert.equal(prepared.request.documentBinding, "__swarm_document__");
  assert.match(
    prepared.request.code,
    /doc = _cad_document_cast\("object", globals\(\)\["__swarm_document__"\]\)/
  );
  assert.doesNotMatch(
    prepared.request.code,
    /_cad_document_pin_|_cad_document_target|Application\.get\(\)|\.documents\.item\(/
  );
  assert.doesNotMatch(prepared.request.code, /def _cad_document_target\(/);
  assert.match(
    prepared.request.code,
    /FMCAD_COVERAGE_attribute_get_8f449d2b4f/
  );
  assert.doesNotMatch(
    prepared.request.code,
    /SwarmMigration-attribute-get-8f449d2b4f|eed0494a-6d62-41c8-b9f1-d9d71d32b04d/
  );
  assert.doesNotMatch(
    prepared.request.code,
    /_CadQueryContext|_entity_resolve_reference|entity_attribute_set|fmcad\.adapters/
  );
});

test("registered method compiles and strictly admits a minimal reserved-root payload", async () => {
  const data = {
    ref: { kind: "component", name: "root" },
    group: "FMCAD_COVERAGE_attribute_get_8f449d2b4f",
    name: "source",
  };
  const prepared = createCadRuntime({
    sourceRoot: root,
    methods: [cadMethod],
  }).prepare({
    operation: "entity.attribute.get",
    data,
    document,
  });
  const code = prepared.request.code;

  assert.equal(entityAttributeGetReferencePlan(data.ref), "root");
  assert.equal(prepared.request.activateDocument, false);
  assert.equal(prepared.request.documentBinding, "__swarm_document__");
  assert.match(code, /def entity_attribute_get_root\(/);
  assert.match(code, /design\.rootComponent/);
  assert.match(code, /FMCAD_COVERAGE_attribute_get_8f449d2b4f/);
  assert.match(
    code,
    /doc = _cad_document_cast\("object", globals\(\)\["__swarm_document__"\]\)/
  );
  assert.doesNotMatch(
    code,
    /_CAD_TYPEVAR|_CAD_GENERIC|_CadItem|_CadPin|document_pin|_cad_document_pin_|_cad_document_target|Application\.get\(\)|\.documents\.item\(|dataFile|versionNumber|CadContext|_cad_entity_context|_CadQueryContext|_entity_resolve_reference|_cad_items|_cad_owner|_cad_kind|_cad_unique|entity_attribute_set|fmcad\.adapters|eed0494a-6d62-41c8-b9f1-d9d71d32b04d/
  );
  const admission = createPythonAdmission({
    typingRoot: path.resolve("runtime/python/typing"),
  });
  const native = nativeFor(prepared);
  assert.doesNotMatch(
    native.code,
    /TYPE_CHECKING|TypeVar as _CAD_TYPEVAR|_CadItem =/
  );
  const checked = await admission.check(
    admission.prepare(native.admissionCode)
  );
  assert.equal(checked.report.status, "passed");
  assert.deepEqual(checked.report.diagnostics, []);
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

    assert.equal(prepared.request.activateDocument, false, scenario.name);
    assert.equal(
      prepared.request.documentBinding,
      "__swarm_document__",
      scenario.name
    );
    assert.match(
      code,
      /doc = _cad_document_cast\("object", globals\(\)\["__swarm_document__"\]\)/,
      scenario.name
    );
    assert.ok(
      code.includes(JSON.stringify(JSON.stringify(data))),
      scenario.name
    );
    assert.doesNotMatch(
      code,
      /request\[['"]document['"]\]|document_pin|_cad_document_pin_|_cad_document_target|Application\.get\(\)|\.documents\.item\(/,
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
    const native = nativeFor(prepared);
    assert.ok(prepared.request.typeCheckPrelude, scenario.name);
    assert.equal(
      native.code.includes(prepared.request.typeCheckPrelude),
      false,
      scenario.name
    );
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
  const native = nativeFor(prepared);
  assert.doesNotMatch(
    native.code,
    /TYPE_CHECKING|from collections\.abc import Callable/
  );
  assert.equal(
    (native.admissionCode.match(/from collections\.abc import Callable/g) ?? [])
      .length,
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
  const checked = await admission.check(
    admission.prepare(native.admissionCode)
  );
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
    });
    assert.equal(guarded.request.activateDocument, false);
    assert.equal(guarded.request.documentBinding, "__swarm_document__");
    assert.match(
      guarded.request.code,
      /doc = _cad_document_cast\("object", globals\(\)\["__swarm_document__"\]\)/
    );
    assert.doesNotMatch(
      guarded.request.code,
      /fileId|version|dataFile|_cad_document_pin_/
    );
    const guardedNative = nativeFor(guarded);
    assert.match(guardedNative.code, /DOCUMENT_FILE_MISMATCH/);
    assert.match(
      guardedNative.code,
      /_swarm_assert_file\(_swarm_document\.dataFile\)/
    );
    if (pin.version !== undefined) {
      assert.match(guardedNative.code, /DOCUMENT_VERSION_MISMATCH/);
      assert.match(guardedNative.code, /versionNumber/);
    } else {
      assert.doesNotMatch(guardedNative.code, /versionNumber/);
    }
    const guardedCheck = await admission.check(
      admission.prepare(guardedNative.admissionCode)
    );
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
globals()["__swarm_document__"] = doc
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
    prepared.request.resultMode,
    prepared.request.activateDocument,
    prepared.request.documentBinding
  );
  assert.equal(prepared.request.activateDocument, false);
  assert.equal(prepared.request.documentBinding, "__swarm_document__");
  assert.match(native.code, /"__swarm_document__": _swarm_document/);
  assert.doesNotMatch(native.code, /activeDocument|\.activate\(/);
  assert.match(native.code, /"returnValue": None/);
  assert.equal(native.code.includes('_swarm_scope["_mcp_result"]'), false);
  assert.equal(native.code.includes('_swarm_scope.get("_mcp_result")'), false);
  assert.equal(native.code.includes("str(_swarm_scope"), false);
});

test("registered method binds the exact document and read-only handler", () => {
  const input = {
    data: { ref: { kind: "body", token: "body-token" }, group: "coverage" },
    document: { name: "Pinned document", creationId: "pinned-creation" },
  };
  const wrapper = cadMethod.buildWrapper(input);

  assert.match(
    wrapper,
    /doc = _cad_document_cast\("object", globals\(\)\["__swarm_document__"\]\)/
  );
  assert.doesNotMatch(
    wrapper,
    /document_pin|_cad_document_pin_|_cad_document_target|Application\.get\(\)|\.documents\.item\(/
  );
  assert.match(wrapper, /_cad_document_design\(doc\)/);
  assert.match(
    wrapper,
    /_cad_entity_context\(cast\('adsk\.core\.Document', doc\), design\)/
  );
  assert.match(wrapper, /data = cast\('dict\[str, object\]', json\.loads\(/);
  assert.match(wrapper, /entity_attribute_get\(ctx, data\)/);
  assert.match(wrapper, /allow_nan=False/);
  assert.doesNotMatch(
    wrapper,
    /request\[['"]document['"]\]|entity_attribute_set|CAD_HANDLERS|fmcad\.adapters|Pinned document|pinned-creation/
  );
  assert.equal(cadMethod.activateDocument, false);
  assert.equal(cadMethod.documentBinding, "__swarm_document__");
});

test("known document literals keep optional file and version guards", async () => {
  const runtime = createCadRuntime({
    sourceRoot: root,
    methods: [cadMethod],
  });
  const pins = [
    {
      document: { ...document, fileId: "attribute-file" },
      version: false,
    },
    {
      document: { ...document, fileId: "attribute-file", version: 4 },
      version: true,
    },
  ];
  const admission = createPythonAdmission({
    typingRoot: path.resolve("runtime/python/typing"),
  });

  for (const { document: pin, version } of pins) {
    const prepared = runtime.prepare({
      operation: "entity.attribute.get",
      data: { ref: { kind: "body", token: "body-token" }, group: "coverage" },
      document: pin,
    });
    const code = prepared.request.code;
    assert.equal(prepared.request.activateDocument, false);
    assert.equal(prepared.request.documentBinding, "__swarm_document__");
    assert.match(
      code,
      /doc = _cad_document_cast\("object", globals\(\)\["__swarm_document__"\]\)/
    );
    assert.doesNotMatch(
      code,
      /fileId|version|dataFile|_cad_document_pin_|_cad_document_target|Application\.get\(\)|\.documents\.item\(/
    );
    const native = nativeFor(prepared);
    assert.match(native.code, /DOCUMENT_FILE_MISMATCH/);
    assert.match(
      native.code,
      /_swarm_assert_file\(_swarm_document\.dataFile\)/
    );
    if (version) {
      assert.match(native.code, /DOCUMENT_VERSION_MISMATCH/);
      assert.match(native.code, /versionNumber/);
    } else {
      assert.doesNotMatch(native.code, /versionNumber/);
    }
    const checked = await admission.check(
      admission.prepare(native.admissionCode)
    );
    assert.equal(checked.report.status, "passed", JSON.stringify(pin));
    assert.deepEqual(checked.report.diagnostics, [], JSON.stringify(pin));
  }
});

test("entity.attribute.get reads the reserved root without a generic context", () => {
  const result = runPython(`
collection = AttributeCollection([
    Attribute("coverage", "source", "root-value"),
    Attribute("other", "source", "isolated"),
])
root = types.SimpleNamespace(attributes=collection)
doc = types.SimpleNamespace(creationId="target-creation", name="Pinned document")
out = namespace["entity_attribute_get_root"](
    doc, root,
    {"ref": {"kind": "component", "name": "root"}, "group": "coverage", "name": "source"},
)
assert out["attributes"] == [{"name": "source", "value": "root-value"}]
assert out["resourceIdentity"] == {"kind": "component", "name": "root"}
assert out["frame"] == {
    "space": "component",
    "component": {"kind": "component", "name": "root"},
}
assert out["documentIdentity"] == {
    "creationId": "target-creation",
    "name": "Pinned document",
}
assert collection.calls == [("itemByName", "coverage", "source")]
`);
  assert.equal(result.status, 0, result.stderr);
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
assert ctx.references == [ctx.entity, ctx.component]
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
