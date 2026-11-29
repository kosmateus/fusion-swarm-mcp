import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import path from "node:path";
import test from "node:test";
import { createCadRuntime } from "../src/cad";
import {
  cadEntityAliasAbsenceAssertionPlan,
  cadEntityAliasAssertionPlan,
  cadEntityAliasSnapshotPlan,
} from "../src/cad/methods/shared/entity-context";
import {
  cadDocumentPinDefinitions,
  cadDocumentPinPlan,
  cadDocumentPinSources,
  cadDocumentPinTypingSources,
  cadDocumentTypingSources,
} from "../src/cad/methods/shared/document";
import type { CadSourceDefinition, CadSourceReference } from "../src/cad/types";
import { createPythonAdmission } from "../src/python";

const documentName = "Alias context";
const documentCreationId = "minimum-alias";
const nameCIDPinPlan = cadDocumentPinPlan(
  { name: documentName, creationId: documentCreationId },
  { narrowNameCID: true }
);
const documentSymbols = new Set([
  "_cad_document_target_identity",
  "_cad_document_design",
]);
const documentImportSymbols = new Set([
  "_cad_document_cast",
  "_cad_document_fusion",
]);
const documentDefinitions = cadDocumentPinDefinitions.filter(
  ({ symbol }) =>
    documentSymbols.has(symbol) || documentImportSymbols.has(symbol)
);
const documentSources = cadDocumentPinSources.filter(
  ({ symbol }) =>
    documentSymbols.has(symbol) || documentImportSymbols.has(symbol)
);
const expectedFusionImportCount = documentSources.some(
  ({ symbol }) => symbol === "_cad_document_fusion"
)
  ? 1
  : 2;
const documentTypingSources = [
  ...cadDocumentPinTypingSources.filter(({ symbol }) =>
    [
      "_CAD_PROTOCOL",
      "_CAD_TYPEVAR",
      "_CadPinDocumentReferences",
      "_CadPinDocument",
      "_CadPinApplicationT",
    ].includes(symbol)
  ),
  ...cadDocumentTypingSources.filter(({ symbol }) =>
    ["Callable", "_CAD_FUSION", "_CadProducts"].includes(symbol)
  ),
];

interface ContextSourcePlan {
  readonly roots: readonly string[];
  readonly definitions: readonly CadSourceDefinition[];
  readonly sources: readonly CadSourceReference[];
  readonly typingSources: readonly CadSourceReference[];
}

const runPython = (code: string, assertions: string) => {
  const sdk = [
    "import sys, types",
    "class Attributes:",
    "    def __init__(self): self.values = {}",
    "    def itemByName(self, group, name): return self.values.get((group, name))",
    "class Component:",
    "    def __init__(self): self.attributes = Attributes()",
    "class Design:",
    "    def __init__(self): self.rootComponent = Component()",
    "    @staticmethod",
    "    def cast(value): return value",
    "design = Design()",
    "class Products:",
    "    def itemByProductType(self, product_type): return design",
    "class References:",
    "    count = 1",
    "class Document:",
    "    name = 'Alias context'",
    "    creationId = 'minimum-alias'",
    "    allDocumentReferences = References()",
    "    products = Products()",
    "document = Document()",
    "class Documents:",
    "    count = 1",
    "    def item(self, index): return document",
    "app = types.SimpleNamespace(documents=Documents())",
    "core = types.ModuleType('adsk.core')",
    "class Application:",
    "    @staticmethod",
    "    def get(): return app",
    "core.Application = Application",
    "fusion = types.ModuleType('adsk.fusion')",
    "fusion.Design = Design",
    "adsk = types.ModuleType('adsk')",
    "adsk.__path__ = []",
    "adsk.core = core",
    "adsk.fusion = fusion",
    "sys.modules['adsk'] = adsk",
    "sys.modules['adsk.core'] = core",
    "sys.modules['adsk.fusion'] = fusion",
  ].join("\n");
  const result = spawnSync(
    "python3",
    ["-I", "-S", "-B", "-c", `${sdk}\n${code}\n${assertions}`],
    { encoding: "utf8" }
  );
  assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`);
};

const preparePlan = (
  operation: string,
  plan: ContextSourcePlan,
  buildWrapper: () => string
) => {
  const needsWrapperCast = !plan.definitions.some(
    ({ symbol }) => symbol === "_cad_cast"
  );
  const wrapperCastDefinition: CadSourceDefinition[] = needsWrapperCast
    ? [
        {
          symbol: "cast",
          sourceId: "fixture.entity-context.alias.cast",
          dependencies: [],
        },
      ]
    : [];
  const wrapperDefinitions: CadSourceDefinition[] = [
    {
      symbol: "json",
      sourceId: "fixture.entity-context.alias.json",
      dependencies: [],
    },
  ];
  const wrapperSources: CadSourceReference[] = [
    ...(needsWrapperCast
      ? [
          {
            id: "fixture.entity-context.alias.cast",
            filename: "runtime/python/cad/entity_attribute_get.py",
            symbol: "cast",
            importName: "typing.cast",
          },
        ]
      : []),
    {
      id: "fixture.entity-context.alias.json",
      filename: "src/cad/methods/shared/entity-context.py",
      symbol: "json",
      importName: "json",
    },
  ];
  const castName = needsWrapperCast ? "cast" : "_cad_cast";
  const runtime = createCadRuntime({
    sourceRoot: process.cwd(),
    methods: [
      {
        operation,
        roots: [
          ...documentSymbols,
          ...plan.roots,
          ...wrapperCastDefinition.map(({ symbol }) => symbol),
          ...wrapperDefinitions.map(({ symbol }) => symbol),
        ],
        definitions: [
          ...documentDefinitions,
          ...plan.definitions,
          ...wrapperCastDefinition,
          ...wrapperDefinitions,
        ],
        sources: [...documentSources, ...plan.sources, ...wrapperSources],
        typingSources: [...documentTypingSources, ...plan.typingSources],
        conditions: nameCIDPinPlan.conditions,
        buildWrapper: ({ data }) =>
          [
            "import adsk.core",
            "app = adsk.core.Application.get()",
            `doc = _cad_document_target_identity([app.documents.item(index) for index in range(app.documents.count)], ${JSON.stringify(documentName)}, ${JSON.stringify(documentCreationId)})`,
            "design = _cad_document_design(doc)",
            "root = design.rootComponent",
            `data = ${castName}('dict[str, object]', json.loads(${JSON.stringify(JSON.stringify({ data }))})['data'])`,
            buildWrapper(),
            "",
          ].join("\n"),
      },
    ],
  });
  return runtime.prepare({
    operation,
    data: {},
    document: { creationId: documentCreationId, name: documentName },
  }).request.code;
};

const checkStrict = async (code: string) => {
  const admission = createPythonAdmission({
    typingRoot: path.resolve("runtime/python/typing"),
  });
  try {
    await admission.check(admission.prepare(code));
  } catch (error) {
    const details =
      typeof error === "object" && error !== null && "pythonCheck" in error
        ? JSON.stringify(error.pythonCheck, null, 2)
        : String(error);
    assert.fail(`Strict Python admission failed:\n${details}`);
  }
};

const strictFailureDetails = async (code: string) => {
  const admission = createPythonAdmission({
    typingRoot: path.resolve("runtime/python/typing"),
  });
  try {
    await admission.check(admission.prepare(code));
  } catch (error) {
    return typeof error === "object" && error !== null && "pythonCheck" in error
      ? JSON.stringify(error.pythonCheck)
      : String(error);
  }
  return "";
};

const importCount = (code: string, module: string) =>
  (
    code.match(
      new RegExp(`^\\s*import ${module.replace(".", "\\.")}$`, "gm")
    ) ?? []
  ).length;

const assertNarrowNameCID = (code: string) => {
  for (const unused of [
    "_CAD_GENERIC",
    "_CAD_TYPEVAR",
    "_CadPinApplicationT",
    "_CadPinDocumentT",
  ])
    assert.equal(code.includes(unused), false, unused);
  assert.match(code, /documents: 'list\[_CadPinDocument\]'/);
};

test("raw alias snapshot preserves documented null semantics under strict SDK admission", async () => {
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

  assertNarrowNameCID(code);
  assert.equal(importCount(code, "adsk.core"), 1);
  assert.equal(importCount(code, "adsk.fusion"), expectedFusionImportCount);
  assert.equal(
    (code.match(/^from typing import cast as _cad_cast$/gm) ?? []).length,
    1
  );
  assert.equal((code.match(/^from typing import cast$/gm) ?? []).length, 0);
  assert.equal(code.includes("_cad_cast"), true);
  assert.equal(code.includes("_cad_document_pin_names"), false);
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
    "alias = _cad_cast(",
    "'adsk.core.Attribute | None'",
    "root.attributes.itemByName(_CAD_ALIAS_GROUP, name))",
    "alias.value if alias is not None else None",
    "fmcad.aliases",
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
    "Mapping",
    "Sequence",
    "BRepBody",
    "_CAD_KINDS",
  ]) {
    assert.equal(code.includes(excluded), false, excluded);
  }

  await checkStrict(code);
  const directSdkResult = code.replace(
    /alias = _cad_cast\(\s*'adsk\.core\.Attribute \| None',\s*(root\.attributes\.itemByName\(_CAD_ALIAS_GROUP, name\))\)/,
    "alias = $1"
  );
  assert.notEqual(directSdkResult, code);
  assert.match(
    await strictFailureDetails(directSdkResult),
    /reportUnnecessaryComparison/
  );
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
        "def assert_alias_current(root: 'adsk.fusion.Component', name: str, expected: str) -> None:",
        "    _cad_alias_assert_current(root, name, expected)",
        "",
      ].join("\n")
  );

  assertNarrowNameCID(code);
  assert.equal(importCount(code, "adsk.core"), 1);
  assert.equal(importCount(code, "adsk.fusion"), expectedFusionImportCount);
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
  assert.equal((code.match(/^from typing import cast$/gm) ?? []).length, 0);
  assert.equal(code.includes("_cad_cast"), true);
  assert.equal(code.includes("_cad_document_pin_names"), false);
  for (const required of [
    "def _cad_alias_snapshot(",
    "def _cad_alias_assert_current(",
    "_cad_alias_snapshot(root, name) != expected",
    "raise RuntimeError('Entity alias changed after its reference snapshot')",
  ]) {
    assert.ok(code.includes(required), required);
  }
  for (const excluded of [
    "resolve_reference",
    "_cad_alias_target_if_current",
    "CadContext",
    "_CadQueryContext",
    "_cad_entity_query_context",
    "_cad_resolve_basic_reference",
    "_CAD_KINDS",
    "BRepBody",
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
      "root.attributes.values[('fmcad.aliases', 'alias')].value = '{\\'target\\': \\'body-token\\'}'",
      "try: _cad_alias_assert_current(root, 'alias', raw)",
      "except RuntimeError as error: assert 'changed after' in str(error)",
      "else: raise AssertionError('changed raw bytes were accepted')",
      "root.attributes.values[('fmcad.aliases', 'alias')].value = ''",
      "_cad_alias_assert_current(root, 'alias', '')",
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

test("raw alias absence assertion emits only a presence check", async () => {
  const code = preparePlan(
    "fixture.entity-context.alias-assert-absent",
    cadEntityAliasAbsenceAssertionPlan,
    () =>
      [
        "def assert_alias_absent(root: 'adsk.fusion.Component', name: str) -> None:",
        "    _cad_alias_assert_absent(root, name)",
        "",
      ].join("\n")
  );

  assertNarrowNameCID(code);
  assert.equal(importCount(code, "adsk.core"), 1);
  assert.equal(code.includes("adsk.core.Attribute"), false);
  assert.equal(code.includes("_cad_alias_snapshot"), false);
  assert.equal(code.includes("_cad_cast"), false);
  assert.equal(code.includes("_cad_document_pin_names"), false);
  assert.ok(
    code.includes("root.attributes.itemByName(_CAD_ALIAS_GROUP, name)")
  );
  await checkStrict(code);
  runPython(
    code,
    [
      "_cad_alias_assert_absent(root, 'absent')",
      "root.attributes.values[('fmcad.aliases', 'empty')] = type('Attribute', (), {'value': ''})()",
      "try: _cad_alias_assert_absent(root, 'empty')",
      "except RuntimeError as error: assert 'changed after' in str(error)",
      "else: raise AssertionError('present empty alias was accepted as absent')",
    ].join("\n")
  );
});
