import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { createCadRuntime } from "../src/cad";
import { cadMethod as documentBinding } from "../src/cad/methods/document-status-readback";
import { cadEntityBodySnapshotPlan } from "../src/cad/methods/shared/entity-context";
import {
  cadEntityBodyDescriptionPlan,
  cadEntityComponentEnumerationPlan,
  cadEntityOccurrenceEnumerationPlan,
  cadEntityParameterEnumerationPlan,
} from "../src/cad/methods/shared/entity-description-profiles";
import { createPythonAdmission } from "../src/python";
import { preparePinnedPython } from "../src/runtime/python";

test("component enumeration fragment preserves the pinned SDK collection branch", () => {
  const source = fs.readFileSync(
    "src/cad/methods/shared/entity-description-profiles.py",
    "utf8"
  );
  const oracle = fs.readFileSync(
    "tests/fixtures/cad-component-enumeration-oracle.py",
    "utf8"
  );
  const earlyOracle = fs.readFileSync(
    "tests/fixtures/cad-early-entity-enumeration-oracle.py",
    "utf8"
  );
  const result = spawnSync(
    "python3",
    [
      "-I",
      "-S",
      "-B",
      "-c",
      `
import ast, types
tree = ast.parse(${JSON.stringify(source)})
functions = [node for node in tree.body if isinstance(node, ast.FunctionDef)
             and node.name.startswith('_cad_entities_')]
assert [node.name for node in functions] == [
    '_cad_entities_component', '_cad_entities_occurrence', '_cad_entities_parameter']
assert not any(isinstance(node, (ast.If, ast.Import, ast.ImportFrom, ast.ClassDef))
               for function in functions for node in ast.walk(function))
namespace = {}
exec(compile(ast.Module(body=functions, type_ignores=[]), '<fragment>', 'exec'), namespace)
oracle = {}
exec(${JSON.stringify(oracle)}, oracle)
exec(${JSON.stringify(earlyOracle)}, oracle)

class Collection:
    def __init__(self, rows, calls):
        self.rows, self.calls = rows, calls
    @property
    def count(self):
        self.calls.append('count')
        return len(self.rows)
    def item(self, index):
        self.calls.append(('item', index))
        return self.rows[index]

def canonical_items(collection):
    if isinstance(collection, (list, tuple)):
        return list(collection)
    return [collection.item(i) for i in range(collection.count)]

for rows in ([], [object()], [object(), None, object()]):
    calls = []
    design = types.SimpleNamespace(allComponents=Collection(rows, calls))
    expected = oracle['canonical_component_branch'](
        types.SimpleNamespace(design=design), canonical_items, lambda _, value: value)
    expected_calls = calls[:]
    calls.clear()
    actual = namespace['_cad_entities_component'](design)
    assert actual == expected and all(a is b for a, b in zip(actual, expected))
    assert calls == expected_calls, (calls, expected_calls)
print('3 canonical component collection cases passed')

for kind, prop in [('occurrence', 'allOccurrences'), ('parameter', 'allParameters')]:
    for rows in ([], [object()], [object(), None, object()]):
        calls = []
        owner = types.SimpleNamespace(**{prop: Collection(rows, calls)})
        context = types.SimpleNamespace(
            root=owner if kind == 'occurrence' else object(),
            design=owner if kind == 'parameter' else object())
        expected = oracle['canonical_' + kind + '_branch'](
            context, canonical_items, lambda _, value: value)
        expected_calls = calls[:]
        calls.clear()
        actual = namespace['_cad_entities_' + kind](owner)
        assert actual == expected and all(a is b for a, b in zip(actual, expected))
        assert calls == expected_calls, (calls, expected_calls)
print('6 canonical occurrence/parameter collection cases passed')
`,
    ],
    { encoding: "utf8" }
  );
  assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`);
});

test("fragment plans reuse the canonical body serializer and select no generic context", () => {
  assert.equal(cadEntityBodyDescriptionPlan, cadEntityBodySnapshotPlan);
  assert.deepEqual(cadEntityComponentEnumerationPlan.roots, [
    "_cad_entities_component",
  ]);
  assert.deepEqual(cadEntityComponentEnumerationPlan.definitions, [
    {
      symbol: "_cad_entities_component",
      sourceId: "shared.entity-description-profiles._cad_entities_component",
      dependencies: [],
    },
  ]);
  assert.equal(cadEntityComponentEnumerationPlan.sources.length, 1);
});

for (const [kind, fragment, owner, member] of [
  ["component", cadEntityComponentEnumerationPlan, "design", "allComponents"],
  [
    "occurrence",
    cadEntityOccurrenceEnumerationPlan,
    "design.rootComponent",
    "allOccurrences",
  ],
  ["parameter", cadEntityParameterEnumerationPlan, "design", "allParameters"],
] as const) {
  test(`the prepared ${kind} fragment excludes other entity families and passes strict admission`, async () => {
    // An unregistered test consumer uses Native's existing document binding.
    // It is not a new public method or evidence of live qualification.
    const runtime = createCadRuntime({
      sourceRoot: process.cwd(),
      detachTypeCheckSources: true,
      methods: [
        {
          operation: `test.${kind}-enumeration-fragment`,
          conditions: {},
          resultMode: "none",
          activateDocument: false,
          documentBinding: "__swarm_document__",
          roots: fragment.roots,
          definitions: fragment.definitions,
          sources: fragment.sources,
          typeCheckSources: (input) => [
            ...fragment.typeCheckSources,
            ...(typeof documentBinding.typeCheckSources === "function"
              ? documentBinding.typeCheckSources(input)
              : (documentBinding.typeCheckSources ?? [])),
          ],
          buildWrapper: () =>
            [
              "import adsk.fusion",
              "import json",
              `def _read_${kind}_names() -> list[str]:`,
              "    design = __swarm_document__.products.itemByProductType('DesignProductType')",
              "    if not isinstance(design, adsk.fusion.Design):",
              "        raise RuntimeError('No Fusion Design product in pinned document')",
              `    return [entity.name for entity in _cad_entities_${kind}(${owner})]`,
              `print(json.dumps(_read_${kind}_names()))`,
            ].join("\n"),
        },
      ],
    });
    const prepared = runtime.prepare({
      operation: `test.${kind}-enumeration-fragment`,
      data: {},
      document: {
        name: "Offline component enumeration fixture",
        creationId: "component-enumeration-fixture",
      },
    });
    const code = prepared.request.code;
    assert.ok(code.includes(`def _cad_entities_${kind}(`));
    assert.ok(code.includes(`.${member}`));
    for (const other of ["component", "occurrence", "parameter"]) {
      if (other !== kind)
        assert.ok(!code.includes(`def _cad_entities_${other}(`));
    }
    for (const other of ["allComponents", "allOccurrences", "allParameters"]) {
      if (other !== member) assert.ok(!code.includes(`.${other}`));
    }
    assert.doesNotMatch(
      code,
      /CadContext|def _entities\(|_CAD_KINDS|_proxy|bRepBodies|sketches|_document_status|_cad_geometry|adjacency|TYPE_CHECKING|_select_document/
    );
    const admission = createPythonAdmission({
      typingRoot: path.resolve("runtime/python/typing"),
    });
    const native = preparePinnedPython(
      code,
      prepared.request.document,
      prepared.request.resultMode,
      prepared.request.activateDocument,
      prepared.request.documentBinding,
      [],
      prepared.typeCheckPrelude
    );
    assert.equal((code.match(/import adsk\.fusion/g) ?? []).length, 1);
    assert.match(prepared.typeCheckPrelude ?? "", /import adsk\.fusion/);
    const checked = await admission
      .check(admission.prepare(native.admissionCode))
      .catch((error: unknown) => {
        throw new Error(JSON.stringify(error, null, 2), { cause: error });
      });
    assert.equal(checked.report.status, "passed");
    assert.deepEqual(checked.report.diagnostics, []);
  });
}
