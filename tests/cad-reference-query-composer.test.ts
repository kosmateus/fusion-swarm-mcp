import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import path from "node:path";
import test from "node:test";
import { createCadRuntime } from "../src/cad";
import type { JsonValue } from "../src/contracts";
import {
  cadObservedReferenceQueryComposition,
  cadReferenceQueryComposition,
} from "../src/cad/methods/shared/reference-query-composer";
import type { CadMethodModule } from "../src/cad/types";
import type { CadReferenceQueryContext } from "../src/cad/methods/shared/reference-query-plan";
import { createPythonAdmission } from "../src/python";
import { preparePinnedPython } from "../src/runtime/python";

const sourceRoot = path.resolve(__dirname, "../..");
const body = { kind: "body", filters: { name: "Body" } };
const plane = { kind: "plane", filters: { name: "Plane" } };
const prepare = (
  queries: readonly JsonValue[],
  extraRoots: readonly string[] = [],
  context?: CadReferenceQueryContext
) => {
  const composition = cadReferenceQueryComposition(queries, context);
  const method: CadMethodModule = {
    operation: "fixture.reference-query-composition",
    ...composition,
    typingSources: [],
    typeCheckSources: composition.typingSources,
    roots: [...composition.roots, ...extraRoots],
    conditions: {},
    buildWrapper: () => composition.resolverSource,
  };
  return createCadRuntime({
    sourceRoot,
    methods: [method],
    detachTypeCheckSources: true,
  }).prepare({
    operation: method.operation,
    data: {},
    document: { name: "Offline query fixture", creationId: "OFFLINE-NOT-REAL" },
    requestId: "OFFLINE-NOT-SUBMITTED",
  });
};

const nativePayload = (prepared: ReturnType<typeof prepare>) =>
  preparePinnedPython(
    prepared.request.code,
    prepared.request.document,
    prepared.request.resultMode,
    prepared.request.activateDocument,
    prepared.request.documentBinding,
    [],
    prepared.typeCheckPrelude
  );

test("a no-occurrence sketch composition omits proxy code from Caller and Native", async () => {
  const query = { kind: "sketch", filters: { name: "Sketch" } };
  const prepared = prepare([query], [], { occurrence: "none" });
  const native = nativePayload(prepared);
  for (const code of [prepared.request.code, native.code]) {
    assert.ok(!code.includes("_cad_context_proxy"));
    assert.ok(code.includes("Reference query context occurrence changed"));
    assert.ok(code.includes("sketches.item(index)"));
  }
  const observed = cadObservedReferenceQueryComposition(
    [{ reference: { query }, expectedKind: "sketch" }],
    {},
    { occurrence: "none" }
  );
  assert.ok(!observed.roots.includes("_cad_context_proxy"));
  assert.ok(observed.resolverSource.includes("occurrence is not None"));
  const admission = createPythonAdmission({
    typingRoot: path.join(sourceRoot, "runtime/python/typing"),
  });
  const checked = await admission.check(
    admission.prepare(native.admissionCode)
  );
  assert.equal(checked.report.status, "passed");
});

test("direct occurrence candidates omit the unused selector alias from Caller and Native", async () => {
  const prepared = prepare([
    { kind: "occurrence", filters: { name: "Base:1" } },
  ]);
  const native = nativePayload(prepared);
  for (const code of [prepared.request.code, native.code]) {
    assert.ok(
      code.includes(
        "return _reference_query_candidates_occurrence_scoped(ctx, component, occurrence, None)"
      )
    );
    assert.ok(
      !code.includes(
        "_reference_query_select = _reference_query_candidates_occurrence_scoped"
      )
    );
  }
  const admission = createPythonAdmission({
    typingRoot: path.join(sourceRoot, "runtime/python/typing"),
  });
  const checked = await admission.check(
    admission.prepare(native.admissionCode)
  );
  assert.equal(checked.report.status, "passed");
});

test("distinct body and plane queries retain their own candidates and dispatch", async () => {
  const prepared = prepare([body, plane]);
  const code = prepared.request.code;
  assert.ok(code.includes("def _reference_query_variant_0"));
  assert.ok(code.includes("def _reference_query_variant_1"));
  assert.ok(code.includes("bRepBodies"));
  assert.ok(code.includes("constructionPlanes"));
  for (const omitted of [
    "def _entity_query(",
    "def _entity_filters(",
    "_reference_query_filter_radius_reasons",
    "def _reference_query_resolve_for_plan(",
  ])
    assert.ok(!code.includes(omitted), omitted);

  const executed = spawnSync(
    "python3",
    [
      "-I",
      "-S",
      "-B",
      "-c",
      `${code}
class Collection:
    def __init__(self, value):
        self.value = value
        self.count = 1
    def item(self, index):
        assert index == 0
        return self.value
body = type("Body", (), {"name": "Body", "isValid": True})()
plane = type("Plane", (), {"name": "Plane", "isValid": True})()
component = type("Component", (), {
    "bRepBodies": Collection(body),
    "constructionPlanes": Collection(plane),
})()
class Context:
    occurrence = None
    def __init__(self):
        self.component = component
        self.guards = 0
    def assert_identity(self):
        self.guards += 1
    def _proxy(self, entity, occurrence):
        return entity
ctx = Context()
first = _reference_query_resolve_composed(ctx, {"query": {"kind": "body", "filters": {"name": "Body"}}}, "body")
second = _reference_query_resolve_composed(ctx, {"query": {"kind": "plane", "filters": {"name": "Plane"}}}, "plane")
assert first is body
assert second is plane
assert ctx.guards >= 4
assert ctx._entity_reference_depth == 0
print("PASS")
`,
    ],
    { encoding: "utf8" }
  );
  assert.equal(executed.status, 0, executed.stderr);
  assert.equal(executed.stdout.trim(), "PASS");
  const admission = createPythonAdmission({
    typingRoot: path.join(sourceRoot, "runtime/python/typing"),
  });
  const checked = await admission.check(
    admission.prepare(nativePayload(prepared).admissionCode)
  );
  assert.equal(checked.report.status, "passed");
});

test("equivalent concrete queries share code while unobserved values fail closed", () => {
  const composition = cadReferenceQueryComposition([
    body,
    { kind: "body", filters: { name: "Other" } },
    body,
  ]);
  assert.equal(
    composition.resolverSource.match(/^def _reference_query_variant_/gm)
      ?.length,
    1
  );
  const code = prepare([body]).request.code;
  const executed = spawnSync(
    "python3",
    [
      "-I",
      "-S",
      "-B",
      "-c",
      `${code}
class Context:
    def assert_identity(self):
        raise AssertionError("Unexpected SDK-capable query execution")
try:
    _reference_query_resolve_composed(Context(), {"query": {"kind": "body", "filters": {"name": "Changed"}}}, "body")
except ValueError as error:
    assert str(error) == "Reference query changed after observed planning"
else:
    raise AssertionError("Changed query accepted")
assert getattr(Context, "_entity_reference_depth", 0) == 0
print("PASS")
`,
    ],
    { encoding: "utf8" }
  );
  assert.equal(executed.status, 0, executed.stderr);
  assert.equal(executed.stdout.trim(), "PASS");
});

test("nested body scope reenters the dispatcher and restores recursion depth", async () => {
  const nested = {
    kind: "face",
    scope: { body: { query: body } },
    filters: { name: "Face" },
  };
  const prepared = prepare([nested, body]);
  const executed = spawnSync(
    "python3",
    [
      "-I",
      "-S",
      "-B",
      "-c",
      `${prepared.request.code}
class Collection:
    def __init__(self, value):
        self.value = value
        self.count = 1
    def item(self, index):
        return self.value
face = type("Face", (), {"name": "Face", "isValid": True})()
body = type("Body", (), {
    "name": "Body", "isValid": True,
    "objectType": "adsk::fusion::BRepBody",
    "faces": Collection(face),
})()
component = type("Component", (), {"bRepBodies": Collection(body)})()
body.parentComponent = component
class Context:
    occurrence = None
    def __init__(self):
        self.component = component
        self.depths = []
    def assert_identity(self):
        self.depths.append(getattr(self, "_entity_reference_depth", 0))
    def _proxy(self, entity, occurrence):
        return entity
    def _scope(self, data):
        return component, None
    def resolve(self, reference, kind):
        return _reference_query_resolve_composed(self, reference, kind)
ctx = Context()
reference = {"query": {"kind": "face", "scope": {"body": {"query": {"kind": "body", "filters": {"name": "Body"}}}}, "filters": {"name": "Face"}}}
assert ctx.resolve(reference, "face") is face
assert 2 in ctx.depths
assert ctx._entity_reference_depth == 0
assert reference["query"]["expect"] == 1
assert reference["query"]["scope"]["body"]["query"]["expect"] == 1
for bad_kind in ("body", "plane"):
    try:
        ctx.resolve(reference, bad_kind)
    except ValueError as error:
        assert str(error) == "Query kind conflicts with required reference kind"
    else:
        raise AssertionError("Conflicting kind accepted")
assert ctx._entity_reference_depth == 0
body.parentComponent = None
try:
    ctx.resolve(reference, "face")
except ValueError as error:
    assert str(error) == "Target scope has no owning component"
else:
    raise AssertionError("Ownerless target accepted")
assert ctx._entity_reference_depth == 0
ctx._entity_reference_depth = 16
try:
    ctx.resolve(reference, "face")
except ValueError as error:
    assert str(error) == "Reference query nesting exceeds 16 levels"
else:
    raise AssertionError("Excessive recursion accepted")
assert ctx._entity_reference_depth == 16
print("PASS")
`,
    ],
    { encoding: "utf8" }
  );
  assert.equal(executed.status, 0, executed.stderr);
  assert.equal(executed.stdout.trim(), "PASS");
  const admission = createPythonAdmission({
    typingRoot: path.join(sourceRoot, "runtime/python/typing"),
  });
  const checked = await admission.check(
    admission.prepare(nativePayload(prepared).admissionCode)
  );
  assert.equal(checked.report.status, "passed");
});

test("independent typed slots discover query-backed aliases and reject missing or cyclic observations", () => {
  const references = [
    { reference: "Selected body", expectedKind: "body" },
    { reference: { query: plane }, expectedKind: "plane" },
  ];
  const composed = cadObservedReferenceQueryComposition(references, {
    "Selected body": JSON.stringify({ query: body }),
  });
  const direct = cadReferenceQueryComposition([body, plane]);
  assert.deepEqual(composed, direct);
  assert.throws(
    () => cadObservedReferenceQueryComposition(references, {}),
    /requires observed aliases: Selected body/
  );
  assert.throws(
    () =>
      cadObservedReferenceQueryComposition(references, {
        "Selected body": JSON.stringify({ name: "Cycle" }),
        Cycle: JSON.stringify({ name: "Selected body" }),
      }),
    /Cyclic observed alias reference/
  );
});

test("the canonical observed-alias guard rejects changed bytes before querying", async () => {
  const prepared = prepare([body], ["_cad_basic_reference_name_snapshot"]);
  const executed = spawnSync(
    "python3",
    [
      "-I",
      "-S",
      "-B",
      "-c",
      `${prepared.request.code}
snapshot = '{"query":{"kind":"body","filters":{"name":"Body"}}}'
attribute = type("Attribute", (), {"value": snapshot})()
class Attributes:
    def itemByName(self, group, name):
        assert group == "fmcad.aliases"
        assert name == "Selected body"
        return attribute
class Context:
    root = type("Root", (), {"attributes": Attributes()})()
    basic_reference_aliases = {"Selected body": snapshot}
ctx = Context()
assert _cad_basic_reference_name_snapshot(ctx, "Selected body") == snapshot
attribute.value = '{"query":{"kind":"plane","filters":{"name":"Plane"}}}'
try:
    _cad_basic_reference_name_snapshot(ctx, "Selected body")
except RuntimeError as error:
    assert str(error) == "Entity alias changed after its reference snapshot"
else:
    raise AssertionError("Changed alias accepted")
print("PASS")
`,
    ],
    { encoding: "utf8" }
  );
  assert.equal(executed.status, 0, executed.stderr);
  assert.equal(executed.stdout.trim(), "PASS");
  const admission = createPythonAdmission({
    typingRoot: path.join(sourceRoot, "runtime/python/typing"),
  });
  const checked = await admission.check(
    admission.prepare(nativePayload(prepared).admissionCode)
  );
  assert.equal(checked.report.status, "passed");
});

test("body and component queries dispatch independently with host-only component typing", async () => {
  const componentQuery = { kind: "component", filters: { name: "Assembly" } };
  const prepared = prepare([body, componentQuery]);
  const code = prepared.request.code;
  const native = nativePayload(prepared);
  assert.doesNotMatch(code, /\b(?:TYPE_CHECKING|Protocol|_CAD_PROTOCOL)\b/);
  assert.doesNotMatch(
    native.code,
    /\b(?:TYPE_CHECKING|Protocol|_CAD_PROTOCOL)\b/
  );
  assert.match(
    prepared.typeCheckPrelude ?? "",
    /_CadComponentSelectionContext/
  );
  for (const omitted of [
    "_component_adjacency",
    "_component_bbox",
    "_component_level",
    "_component_position",
    "_component_nonnegative_interval",
    "_component_matches",
  ])
    for (const payload of [code, native.code])
      assert.ok(!payload.includes(omitted), omitted);
  const executed = spawnSync(
    "python3",
    [
      "-I",
      "-S",
      "-B",
      "-c",
      `${code}
class Collection:
    def __init__(self, value):
        self.value = value
        self.count = 1
    def item(self, index):
        assert index == 0
        return self.value
body = type("Body", (), {"name": "Body", "isValid": True})()
component = type("Component", (), {
    "name": "Assembly", "isValid": True,
    "bRepBodies": Collection(body),
})()
class Context:
    occurrence = None
    def __init__(self):
        self.component = component
        self.root = component
        self.design = type("Design", (), {"allComponents": Collection(component)})()
        self.guards = 0
    def assert_identity(self):
        self.guards += 1
    def _proxy(self, entity, occurrence):
        return entity
ctx = Context()
assert _reference_query_resolve_composed(ctx, {"query": {"kind": "body", "filters": {"name": "Body"}}}, "body") is body
assert _reference_query_resolve_composed(ctx, {"query": {"kind": "component", "filters": {"name": "Assembly"}}}, "component") is component
before = ctx.guards
try:
    _reference_query_resolve_composed(ctx, {"query": {"kind": "component", "filters": {"name": "Changed"}}}, "component")
except ValueError as error:
    assert str(error) == "Reference query changed after observed planning"
else:
    raise AssertionError("Changed component query accepted")
assert ctx.guards == before
assert ctx._entity_reference_depth == 0
print("PASS")
`,
    ],
    { encoding: "utf8" }
  );
  assert.equal(executed.status, 0, executed.stderr);
  assert.equal(executed.stdout.trim(), "PASS");
  const admission = createPythonAdmission({
    typingRoot: path.join(sourceRoot, "runtime/python/typing"),
  });
  const checked = await admission.check(
    admission.prepare(native.admissionCode)
  );
  assert.equal(checked.report.status, "passed");
});
