import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

const root = process.cwd();
const source = fs.readFileSync(
  path.join(root, "runtime/python/cad/entity_attribute_get.py"),
  "utf8"
);

const pythonHarness = `
import ast, json, sys, types

source = ${JSON.stringify(source)}
tree = ast.parse(source, filename="runtime/python/cad/entity_attribute_get.py")
expected_functions = {"_attr_entity", "entity_attribute_get"}
functions = {node.name for node in tree.body if isinstance(node, ast.FunctionDef)}
assert functions == expected_functions, (functions, expected_functions)
assert not any(isinstance(node, (ast.Import, ast.ImportFrom, ast.ClassDef, ast.Assign)) for node in tree.body)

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
