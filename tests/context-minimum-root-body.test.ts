import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import path from "node:path";
import test from "node:test";
import { createCadRuntime } from "../src/cad";
import {
  cadEntityBodyCandidatesPlan,
  cadEntityBodySnapshotPlan,
  cadEntityBodyValidityPlan,
  cadEntityRootBodyContextPlan,
  cadEntityRootBodySnapshotPlan,
} from "../src/cad/methods/shared/entity-context";
import { createPythonAdmission } from "../src/python";
import type { CadSourceDefinition, CadSourceReference } from "../src/cad/types";

interface ContextSourcePlan {
  readonly roots: readonly string[];
  readonly definitions: readonly CadSourceDefinition[];
  readonly sources: readonly CadSourceReference[];
  readonly typingSources: readonly CadSourceReference[];
}

const runPython = (code: string, assertions: string) => {
  const result = spawnSync(
    "python3",
    ["-I", "-S", "-B", "-c", `${code}\n${assertions}`],
    { encoding: "utf8" }
  );
  assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`);
};

const preparePlan = (
  operation: string,
  plan: ContextSourcePlan,
  buildWrapper: () => string
) => {
  const runtime = createCadRuntime({
    sourceRoot: process.cwd(),
    methods: [
      {
        operation,
        ...plan,
        conditions: {},
        buildWrapper,
      },
    ],
  });
  return runtime.prepare({
    operation,
    data: {},
    document: { creationId: "minimum-context", name: "Context" },
  }).request.code;
};

const checkStrict = async (code: string) => {
  const admission = createPythonAdmission({
    typingRoot: path.resolve("runtime/python/typing"),
  });
  await admission.check(admission.prepare(code));
};

const fusionTypingImportCount = (code: string) =>
  (code.match(/^[ \t]{4}import adsk\.fusion$/gm) ?? []).length;

test("root/body context emits pinned identity and body/root refs", async () => {
  const code = preparePlan(
    "fixture.entity-context.root-body",
    cadEntityRootBodyContextPlan,
    () =>
      [
        "def inspect_root_body(doc: 'adsk.core.Document', design: 'adsk.fusion.Design', body: 'adsk.fusion.BRepBody') -> None:",
        "    ctx = _cad_entity_root_body_context(doc, design)",
        "    print(ctx.ref(body))",
        "",
      ].join("\n")
  );

  assert.equal(fusionTypingImportCount(code), 1);
  for (const required of [
    "class _CadRootBodyContext",
    "def assert_identity(",
    "def ref(",
    "self.design.parentDocument != self.doc",
    "entity == self.root",
    "'kind': 'body'",
    "'component': {'kind': 'component', 'name': 'root'}",
    "entity.entityToken",
  ]) {
    assert.ok(code.includes(required), required);
  }
  for (const excluded of [
    "self.component",
    "self.occurrence",
    "class CadContext",
    "class _CadQueryContext",
    "class _CadRootReferenceContext",
    "_cad_resolve_basic_reference",
    "_profile_selections",
    "def resolve(",
    "def describe(",
    "def _expression(",
    "_cad_entity_candidate_bodies",
    "_cad_entity_native_body_snapshot",
    "Callable",
    "JsonValue",
    "import json",
    "import math",
    "import re",
    "_CAD_KINDS",
    "_CAD_ORIGINS",
  ]) {
    assert.equal(code.includes(excluded), false, excluded);
  }

  await checkStrict(code);
  runPython(
    code,
    [
      "class Fixture: pass",
      "doc = Fixture(); doc.creationId = 'pinned'; doc.isValid = True",
      "design = Fixture(); design.parentDocument = doc",
      "design.rootComponent = Fixture()",
      "body = Fixture(); body.name = 'OwnedBody'; body.entityToken = 'body-token'",
      "ctx = _cad_entity_root_body_context(doc, design)",
      "assert ctx.root is design.rootComponent",
      "assert ctx.ref(body) == {'token': 'body-token', 'kind': 'body', 'name': 'OwnedBody', 'component': {'kind': 'component', 'name': 'root'}}",
      "assert ctx.ref(ctx.root) == {'kind': 'component', 'name': 'root'}",
      "doc.creationId = 'changed'",
      "try: ctx.assert_identity()",
      "except RuntimeError as error: assert 'identity changed' in str(error)",
      "else: raise AssertionError('document identity change was not rejected')",
    ].join("\n")
  );
});

test("body-candidate facet emits only native body enumeration", async () => {
  const code = preparePlan(
    "fixture.entity-context.body-candidates",
    cadEntityBodyCandidatesPlan,
    () =>
      [
        "def inspect(component: 'adsk.fusion.Component') -> 'list[adsk.fusion.BRepBody]':",
        "    return _cad_entity_candidate_bodies(component)",
        "",
      ].join("\n")
  );

  assert.equal(fusionTypingImportCount(code), 1);
  assert.match(code, /def _cad_entity_candidate_bodies\(/);
  assert.match(code, /component\.bRepBodies/);
  assert.match(
    code,
    /bodies\.item\(index\) for index in range\(bodies\.count\)/
  );
  for (const excluded of [
    "class CadContext",
    "_cad_items",
    "_cad_entity_native_body_snapshot",
    "_CAD_KINDS",
    "_CAD_ORIGINS",
    "def _proxy(",
    "def _entities(",
    "def describe(",
    "Mapping",
    "import json",
    "import math",
    "import re",
  ]) {
    assert.equal(code.includes(excluded), false, excluded);
  }
  await checkStrict(code);
  runPython(
    code,
    [
      "class Collection:",
      "    def __init__(self, values): self.values = values",
      "    @property",
      "    def count(self): return len(self.values)",
      "    def item(self, index): return self.values[index]",
      "class Component: pass",
      "component = Component()",
      "component.bRepBodies = Collection(['first', 'second'])",
      "assert _cad_entity_candidate_bodies(component) == ['first', 'second']",
    ].join("\n")
  );
});

test("body-validity facet emits only the shared topology guard", async () => {
  const code = preparePlan(
    "fixture.entity-context.body-validity",
    cadEntityBodyValidityPlan,
    () =>
      [
        "def assert_body_valid(body: 'adsk.fusion.BRepBody') -> None:",
        "    _cad_entity_assert_body_valid(body)",
        "",
      ].join("\n")
  );

  assert.equal(fusionTypingImportCount(code), 1);
  assert.match(code, /def _cad_entity_assert_body_valid\(/);
  assert.match(
    code,
    /if not body\.isValid:\s+raise ValueError\('Invalid entity; re-query current topology'\)/
  );
  for (const excluded of [
    "def _cad_entity_candidate_bodies(",
    "def _cad_entity_native_body_snapshot(",
    "class CadContext",
    "_CadQueryContext",
    "Mapping",
    "import json",
    "import math",
    "import re",
  ]) {
    assert.equal(code.includes(excluded), false, excluded);
  }
  await checkStrict(code);
  runPython(
    code,
    [
      "class Body: pass",
      "body = Body(); body.isValid = True",
      "_cad_entity_assert_body_valid(body)",
      "body.isValid = False",
      "try: _cad_entity_assert_body_valid(body)",
      "except ValueError as error: assert str(error) == 'Invalid entity; re-query current topology'",
      "else: raise AssertionError('invalid body was accepted')",
    ].join("\n")
  );
});

test("body snapshot facet emits only the validated native body projection", async () => {
  const code = preparePlan(
    "fixture.entity-context.body-snapshot",
    cadEntityBodySnapshotPlan,
    () =>
      [
        "def inspect(body: 'adsk.fusion.BRepBody', reference: 'Mapping[str, object]') -> 'dict[str, object]':",
        "    return _cad_entity_native_body_snapshot(body, reference)",
        "",
      ].join("\n")
  );

  assert.equal(fusionTypingImportCount(code), 1);
  for (const required of [
    "def _cad_entity_assert_body_valid(",
    "def _cad_entity_native_body_snapshot(",
    "_cad_entity_assert_body_valid(body)",
    "if not body.isValid",
    "body.objectType",
    "body.boundingBox",
    "body.area",
    "body.volume",
    "Mapping",
  ]) {
    assert.ok(code.includes(required), required);
  }
  assert.equal((code.match(/if not body\.isValid/g) ?? []).length, 1);
  for (const excluded of [
    "class CadContext",
    "_CadQueryContext",
    "_cad_json",
    "_cad_geometry",
    "_cad_entity_candidate_bodies",
    "def describe(",
    "FeatureHealthStates",
    "_CAD_KINDS",
    "import json",
    "import math",
    "import re",
  ]) {
    assert.equal(code.includes(excluded), false, excluded);
  }
  await checkStrict(code);
  runPython(
    code,
    [
      "class Fixture: pass",
      "class Point:",
      "    def __init__(self, x, y, z): self.x, self.y, self.z = x, y, z",
      "class Body: pass",
      "body = Body(); body.isValid = True",
      "body.objectType = 'adsk::fusion::BRepBody'",
      "body.isVisible = True; body.isSolid = True",
      "body.boundingBox = Fixture()",
      "body.boundingBox.minPoint = Point(-1, 0, 2)",
      "body.boundingBox.maxPoint = Point(3, 4, 5)",
      "body.area = 6; body.volume = 7",
      "reference = {'kind': 'body', 'name': 'OwnedBody'}",
      "result = _cad_entity_native_body_snapshot(body, reference)",
      "assert result == {'kind': 'body', 'name': 'OwnedBody', 'objectType': body.objectType, 'isValid': True, 'isVisible': True, 'isSolid': True, 'boundingBox': {'min': [-1.0, 0.0, 2.0], 'max': [3.0, 4.0, 5.0], 'units': 'cm'}, 'area': {'value': 6.0, 'units': 'cm^2'}, 'volume': {'value': 7.0, 'units': 'cm^3'}}",
      "body.isValid = False",
      "try: _cad_entity_native_body_snapshot(body, reference)",
      "except ValueError as error: assert 'Invalid entity' in str(error)",
      "else: raise AssertionError('invalid body was accepted')",
    ].join("\n")
  );
});

test("combined root/body snapshot plan emits SDK Fusion typing once", async () => {
  const code = preparePlan(
    "fixture.entity-context.root-body-snapshot",
    cadEntityRootBodySnapshotPlan,
    () =>
      [
        "def inspect_root_bodies(doc: 'adsk.core.Document', design: 'adsk.fusion.Design') -> 'list[dict[str, object]]':",
        "    ctx = _cad_entity_root_body_context(doc, design)",
        "    return [_cad_entity_native_body_snapshot(body, ctx.ref(body)) for body in _cad_entity_candidate_bodies(ctx.root)]",
        "",
      ].join("\n")
  );

  assert.equal(fusionTypingImportCount(code), 1);
  assert.equal((code.match(/^[ \t]{4}import adsk\.core$/gm) ?? []).length, 1);
  assert.match(code, /from collections\.abc import Mapping/);
  for (const required of [
    "class _CadRootBodyContext",
    "def _cad_entity_candidate_bodies(",
    "def _cad_entity_assert_body_valid(",
    "def _cad_entity_native_body_snapshot(",
    "_cad_entity_assert_body_valid(body)",
  ]) {
    assert.ok(code.includes(required), required);
  }
  for (const excluded of [
    "class CadContext",
    "class _CadQueryContext",
    "_cad_geometry",
    "_cad_entity_query_context",
    "FeatureHealthStates",
    "Callable",
    "Sequence",
    "import json",
    "import math",
    "import re",
  ]) {
    assert.equal(code.includes(excluded), false, excluded);
  }
  await checkStrict(code);
  runPython(
    code,
    [
      "class Collection:",
      "    def __init__(self, values): self.values = values",
      "    @property",
      "    def count(self): return len(self.values)",
      "    def item(self, index): return self.values[index]",
      "class Fixture: pass",
      "class Point:",
      "    def __init__(self, x, y, z): self.x, self.y, self.z = x, y, z",
      "doc = Fixture(); doc.creationId = 'pinned'; doc.isValid = True",
      "design = Fixture(); design.parentDocument = doc",
      "root = Fixture(); design.rootComponent = root",
      "body = Fixture(); body.entityToken = 'body-token'; body.name = 'OwnedBody'",
      "body.objectType = 'adsk::fusion::BRepBody'; body.isValid = True",
      "body.isVisible = True; body.isSolid = True",
      "body.boundingBox = Fixture(); body.boundingBox.minPoint = Point(0, 0, 0); body.boundingBox.maxPoint = Point(1, 2, 3)",
      "body.area = 22; body.volume = 6",
      "root.bRepBodies = Collection([body])",
      "ctx = _cad_entity_root_body_context(doc, design)",
      "snapshots = [_cad_entity_native_body_snapshot(item, ctx.ref(item)) for item in _cad_entity_candidate_bodies(ctx.root)]",
      "assert len(snapshots) == 1 and snapshots[0]['token'] == 'body-token'",
      "assert snapshots[0]['area'] == {'value': 22.0, 'units': 'cm^2'}",
      "assert snapshots[0]['volume'] == {'value': 6.0, 'units': 'cm^3'}",
    ].join("\n")
  );
});
