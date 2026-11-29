import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { createCadRuntime } from "../src/cad";
import { entityAttributeGetReferencePlan } from "../src/cad/routing/entity-attribute-get-reference-plan";
import { cadMethod } from "../src/cad/methods/entity-attribute-get";
import { createPythonAdmission } from "../src/python";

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

test("registered method compiles and strictly admits a minimal reserved-root payload", async () => {
  const data = {
    ref: { kind: "component", name: "root" },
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

  assert.equal(entityAttributeGetReferencePlan(data.ref), "root");
  assert.match(prepared.request.code, /def entity_attribute_get_root\(/);
  assert.match(prepared.request.code, /def _cad_document_pin_names\(/);
  assert.match(prepared.request.code, /def _cad_document_target_identity\(/);
  assert.match(prepared.request.code, /design\.rootComponent/);
  assert.match(
    prepared.request.code,
    /FMCAD_COVERAGE_attribute_get_8f449d2b4f/
  );
  assert.match(prepared.request.code, /eed0494a-6d62-41c8-b9f1-d9d71d32b04d/);
  assert.doesNotMatch(prepared.request.code, /_CAD_TYPEVAR|_CadItem/);
  assert.equal(
    (
      prepared.request.code.match(/from collections\.abc import Callable/g) ??
      []
    ).length,
    1
  );
  assert.equal(
    (
      prepared.request.code.match(
        /from typing import Protocol as _CAD_PROTOCOL/g
      ) ?? []
    ).length,
    1
  );
  assert.equal(
    (
      prepared.request.code.match(
        /from typing import cast as _cad_document_cast/g
      ) ?? []
    ).length,
    1
  );
  assert.doesNotMatch(
    prepared.request.code,
    /from typing import Protocol(?:\n|$)|from typing import cast(?:\n|$)|(?:^|\n)\s+import adsk\.fusion(?:\n|$)/m
  );
  assert.doesNotMatch(
    prepared.request.code,
    /CadContext|_cad_entity_context|_CadQueryContext|_entity_resolve_reference|_cad_items|_cad_owner|_cad_kind|_cad_unique|_CadPinApplication|_CadPinFile|_CadPinVersion|versionNumber|dataFile|doc-file-id|entity_attribute_set|fmcad\.adapters/
  );
  const admission = createPythonAdmission({
    typingRoot: path.resolve("runtime/python/typing"),
  });
  const checked = await admission.check(
    admission.prepare(prepared.request.code)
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
    const serializedInput = JSON.stringify({ data, document });

    assert.ok(code.includes(JSON.stringify(serializedInput)), scenario.name);
    assert.match(
      code,
      /ctx = _cad_entity_query_context\(doc, design, _entity_resolve_reference\)/
    );
    assert.match(code, /def _entity_resolve_reference\(/);
    assert.match(code, /def _entity_query\(/);
    assert.match(code, /class _CadQueryContext/);
    assert.doesNotMatch(code, /def _cad_entity_context\(/);
    assert.doesNotMatch(code, /entity_attribute_set|fmcad\.adapters/);
    const checked = await admission.check(admission.prepare(code));
    assert.equal(checked.report.status, "passed", scenario.name);
    assert.deepEqual(checked.report.diagnostics, [], scenario.name);
  }
});

test("registered method binds the exact document and read-only handler", () => {
  const wrapper = cadMethod.buildWrapper({
    data: { ref: { kind: "component", name: "root" }, group: "coverage" },
    document: { name: "Pinned document", creationId: "pinned-creation" },
  });

  assert.match(
    wrapper,
    /document_pin = _cad_document_cast\('dict\[str, object\]', request\['document'\]\)/
  );
  assert.match(wrapper, /_cad_document_pin_names\(document_pin\)/);
  assert.match(wrapper, /_cad_document_design\(doc\)/);
  assert.match(wrapper, /design\.parentDocument != doc/);
  assert.match(
    wrapper,
    /entity_attribute_get_root\(doc, design\.rootComponent, request\['data'\]\)/
  );
  assert.match(wrapper, /allow_nan=False/);
  assert.doesNotMatch(
    wrapper,
    /entity_attribute_set|CAD_HANDLERS|fmcad\.adapters/
  );
  assert.match(wrapper, /Pinned document/);
  assert.match(wrapper, /pinned-creation/);
});

test("registered method retains the general resolver for non-root basic references", () => {
  const data = {
    ref: { kind: "body", token: "body-token" },
    group: "coverage",
  };
  assert.equal(entityAttributeGetReferencePlan(data.ref), "basic");
  const prepared = createCadRuntime({
    sourceRoot: root,
    methods: [cadMethod],
  }).prepare({
    operation: "entity.attribute.get",
    data,
    document,
  });
  assert.match(prepared.request.code, /def entity_attribute_get\(/);
  assert.match(prepared.request.code, /_cad_entity_context\(doc, design\)/);
  assert.match(prepared.request.code, /class CadContext/);
  assert.doesNotMatch(prepared.request.code, /def entity_attribute_get_root\(/);
});

test("entity.attribute.get reads the reserved root without the generic context", () => {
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
