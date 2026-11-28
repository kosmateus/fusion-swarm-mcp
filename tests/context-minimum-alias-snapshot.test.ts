import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import path from "node:path";
import test from "node:test";
import { createCadRuntime } from "../src/cad";
import {
  cadEntityAliasAssertionPlan,
  cadEntityAliasSnapshotPlan,
} from "../src/cad/methods/shared/entity-context";
import type { CadSourceDefinition, CadSourceReference } from "../src/cad/types";
import { createPythonAdmission } from "../src/python";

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
    document: { creationId: "minimum-alias", name: "Alias context" },
  }).request.code;
};

const checkStrict = async (code: string) => {
  const admission = createPythonAdmission({
    typingRoot: path.resolve("runtime/python/typing"),
  });
  await admission.check(admission.prepare(code));
};

const typingImportCount = (code: string, module: string) =>
  (
    code.match(
      new RegExp(`^[ \\t]{4}import ${module.replace(".", "\\.")}$`, "gm")
    ) ?? []
  ).length;

test("raw alias snapshot emits only the reader, attribute cast, and SDK types", async () => {
  const code = preparePlan(
    "fixture.entity-context.alias-snapshot",
    cadEntityAliasSnapshotPlan,
    () =>
      [
        "def inspect_alias(root: 'adsk.fusion.Component', name: str) -> 'str | None':",
        "    return _cad_alias_snapshot(root, name)",
        "",
      ].join("\n")
  );

  assert.equal(typingImportCount(code, "adsk.core"), 1);
  assert.equal(typingImportCount(code, "adsk.fusion"), 1);
  assert.equal((code.match(/def _cad_alias_snapshot\(/g) ?? []).length, 1);
  assert.equal(
    (code.match(/_CAD_ALIAS_GROUP = 'fmcad\.aliases'/g) ?? []).length,
    1
  );
  assert.equal(
    (code.match(/from typing import cast as _cad_cast/g) ?? []).length,
    1
  );
  for (const required of [
    "def _cad_alias_snapshot(",
    "root.attributes.itemByName(_CAD_ALIAS_GROUP, name)",
    "adsk.core.Attribute | None",
    "alias.value if alias is not None else None",
    "fmcad.aliases",
    "from typing import cast as _cad_cast",
  ]) {
    assert.ok(code.includes(required), required);
  }
  for (const excluded of [
    "def _cad_alias_assert_current(",
    "_cad_alias_target_if_current",
    "CadContext",
    "_CadQueryContext",
    "_cad_entity_query_context",
    "_cad_resolve_basic_reference",
    "json",
    "Callable",
    "Mapping",
    "Sequence",
    "BRepBody",
    "_CAD_KINDS",
  ]) {
    assert.equal(code.includes(excluded), false, excluded);
  }

  await checkStrict(code);
  runPython(
    code,
    [
      "class Attribute:",
      "    def __init__(self, value): self.value = value",
      "class Attributes:",
      "    def __init__(self): self.values = {}",
      "    def itemByName(self, group, name): return self.values.get((group, name))",
      "class Component: pass",
      "root = Component(); root.attributes = Attributes()",
      "raw = ' {  \\'target\\' : \\'body-token\\' }\\\\n'",
      "root.attributes.values[('fmcad.aliases', 'raw')] = Attribute(raw)",
      "root.attributes.values[('fmcad.aliases', 'empty')] = Attribute('')",
      "assert _cad_alias_snapshot(root, 'raw') == raw",
      "assert _cad_alias_snapshot(root, 'empty') == ''",
      "assert _cad_alias_snapshot(root, 'absent') is None",
    ].join("\n")
  );
});

test("raw alias assertion detects exact value and absence changes without a resolver", async () => {
  const code = preparePlan(
    "fixture.entity-context.alias-assertion",
    cadEntityAliasAssertionPlan,
    () =>
      [
        "def assert_alias_current(root: 'adsk.fusion.Component', name: str, expected: 'str | None') -> None:",
        "    _cad_alias_assert_current(root, name, expected)",
        "",
      ].join("\n")
  );

  assert.equal(typingImportCount(code, "adsk.core"), 1);
  assert.equal(typingImportCount(code, "adsk.fusion"), 1);
  assert.equal((code.match(/def _cad_alias_snapshot\(/g) ?? []).length, 1);
  assert.equal(
    (code.match(/def _cad_alias_assert_current\(/g) ?? []).length,
    1
  );
  assert.equal(
    (code.match(/_CAD_ALIAS_GROUP = 'fmcad\.aliases'/g) ?? []).length,
    1
  );
  assert.equal(
    (code.match(/from typing import cast as _cad_cast/g) ?? []).length,
    1
  );
  for (const required of [
    "def _cad_alias_snapshot(",
    "def _cad_alias_assert_current(",
    "_cad_alias_snapshot(root, name) != expected",
    "raise RuntimeError('Entity alias changed after its reference snapshot')",
  ]) {
    assert.ok(code.includes(required), required);
  }
  for (const excluded of [
    "json",
    "resolve_reference",
    "_cad_alias_target_if_current",
    "CadContext",
    "_CadQueryContext",
    "_cad_entity_query_context",
    "_cad_resolve_basic_reference",
    "_CAD_KINDS",
    "BRepBody",
    "Callable",
    "Mapping",
    "Sequence",
  ]) {
    assert.equal(code.includes(excluded), false, excluded);
  }

  await checkStrict(code);
  runPython(
    code,
    [
      "class Attribute:",
      "    def __init__(self, value): self.value = value",
      "class Attributes:",
      "    def __init__(self): self.values = {}",
      "    def itemByName(self, group, name): return self.values.get((group, name))",
      "class Component: pass",
      "root = Component(); root.attributes = Attributes()",
      "raw = '{  \\'target\\' : \\'body-token\\' }'",
      "root.attributes.values[('fmcad.aliases', 'alias')] = Attribute(raw)",
      "_cad_alias_assert_current(root, 'alias', raw)",
      "_cad_alias_assert_current(root, 'absent', None)",
      "root.attributes.values[('fmcad.aliases', 'alias')].value = '{\\'target\\': \\'body-token\\'}'",
      "try: _cad_alias_assert_current(root, 'alias', raw)",
      "except RuntimeError as error: assert 'changed after' in str(error)",
      "else: raise AssertionError('changed raw bytes were accepted')",
      "root.attributes.values[('fmcad.aliases', 'alias')].value = ''",
      "try: _cad_alias_assert_current(root, 'alias', None)",
      "except RuntimeError: pass",
      "else: raise AssertionError('absent-to-empty change was accepted')",
      "try: _cad_alias_assert_current(root, 'alias', raw)",
      "except RuntimeError: pass",
      "else: raise AssertionError('empty-to-raw change was accepted')",
      "del root.attributes.values[('fmcad.aliases', 'alias')]",
      "try: _cad_alias_assert_current(root, 'alias', '')",
      "except RuntimeError: pass",
      "else: raise AssertionError('empty-to-absent change was accepted')",
    ].join("\n")
  );
});
