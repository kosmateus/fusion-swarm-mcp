import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { resolve } from "node:path";
import test from "node:test";
import { createCadRuntime } from "../src/cad";
import {
  cadDocumentPinDefinitions,
  cadDocumentPinPlan,
  cadDocumentPinSources,
  cadDocumentPinTypingSources,
} from "../src/cad/methods/shared/document";
import type { CadMethodModule } from "../src/cad/types";
import type { DocumentPin } from "../src/contracts";
import { createPythonAdmission } from "../src/python";

const sourceRoot = resolve(__dirname, "../..");
const nameCID: DocumentPin = { name: "Owned", creationId: "owned-id" };
const makeMethod = (
  document: DocumentPin,
  narrowNameCID: boolean
): CadMethodModule => {
  const pin = cadDocumentPinPlan(document, { narrowNameCID });
  const narrow = pin.conditions.documentPinNarrowNameCID;
  const subtype = document.version
    ? "_CadPinVersionDocument"
    : document.fileId
      ? "_CadPinFileIdDocument"
      : "_CadPinDocument";
  return {
    operation: "fixture.namecid.contract",
    roots: pin.roots,
    conditions: pin.conditions,
    definitions: cadDocumentPinDefinitions,
    sources: cadDocumentPinSources,
    typingSources: cadDocumentPinTypingSources,
    buildWrapper: () =>
      [
        "import adsk.core",
        ...(!narrow ? ["from typing import cast"] : []),
        "import json",
        narrow
          ? "app = adsk.core.Application.get()"
          : `app = cast("_CadPinApplication[${subtype}]", adsk.core.Application.get())`,
        `pin: dict[str, object] = ${JSON.stringify(document)}`,
        ...pin.selectionLines(),
        "print(json.dumps({'name': doc.name, 'creationId': doc.creationId}))",
        "",
      ].join("\n"),
  };
};
const prepare = (document: DocumentPin, narrow = true) =>
  createCadRuntime({
    sourceRoot,
    methods: [makeMethod(document, narrow)],
  }).prepare({
    operation: "fixture.namecid.contract",
    document,
    data: {},
    requestId: "fixed-offline-probe",
  });

test("opt-in NameCID emits the concrete contract without Generic or TypeVar", async () => {
  const prepared = prepare(nameCID);
  for (const absent of [
    "_CAD_GENERIC",
    "_CAD_TYPEVAR",
    "_CadPinDocumentT",
    "_CadPinApplicationT",
    "class _CadPinDocuments",
    "class _CadPinApplication",
    "_CadPinFileIdDocument",
    "_CadPinVersionDocument",
  ])
    assert.ok(!prepared.request.code.includes(absent), absent);
  assert.doesNotMatch(prepared.request.code, /_CadNameCID/);
  assert.doesNotMatch(prepared.request.code, /cast\("_CadPinApplication/);
  assert.match(prepared.request.code, /documents: 'list\[_CadPinDocument\]'/);
  assert.match(prepared.request.code, /matches: list\[_CadPinDocument\]/);
  assert.match(prepared.request.code, /non-top-level document/);
  assert.match(prepared.request.code, /Failed to get temporary file/);
  const admission = createPythonAdmission({
    typingRoot: resolve(sourceRoot, "runtime/python/typing"),
  });
  await admission.check(admission.prepare(prepared.request.code));
});

test("file/version preserve the exact generic payload even when NameCID opt-in is requested", async () => {
  const admission = createPythonAdmission({
    typingRoot: resolve(sourceRoot, "runtime/python/typing"),
  });
  for (const document of [
    { ...nameCID, fileId: "file-id" },
    { ...nameCID, fileId: "file-id", version: 2 },
  ]) {
    const opted = prepare(document, true);
    const existing = prepare(document, false);
    assert.equal(opted.request.code, existing.request.code);
    assert.match(opted.request.code, /_CAD_GENERIC/);
    assert.match(opted.request.code, /_CadPinApplicationT/);
    assert.doesNotMatch(opted.request.code, /_CadNameCID/);
    await admission.check(admission.prepare(opted.request.code));
  }
});

test("non-opted source selection remains byte-identical to the canonical unprojected plan", () => {
  const method = makeMethod(nameCID, false);
  const baseline = createCadRuntime({
    sourceRoot,
    methods: [
      {
        ...method,
        sources: method.sources.map((source) => {
          const unprojected = { ...source };
          delete unprojected.annotationBindings;
          return unprojected;
        }),
      },
    ],
  }).prepare({
    operation: method.operation,
    document: nameCID,
    data: {},
    requestId: "fixed-offline-probe",
  });
  assert.equal(prepare(nameCID, false).request.code, baseline.request.code);
});

test("specializing selector annotations does not modify canonical runtime statements", () => {
  const code = prepare(nameCID).request.code;
  const execution = spawnSync(
    "python3",
    [
      "-I",
      "-S",
      "-B",
      "-c",
      `import ast, pathlib
canonical = ast.parse(pathlib.Path(${JSON.stringify(resolve(sourceRoot, "src/cad/methods/shared/document.py"))}).read_text())
prepared = ast.parse(${JSON.stringify(code)})
class Erase(ast.NodeTransformer):
    def visit_arg(self, node):
        node.annotation = None
        return node
    def visit_FunctionDef(self, node):
        node.returns = None
        return self.generic_visit(node)
    def visit_AnnAssign(self, node):
        return ast.Assign(targets=[node.target], value=node.value)
def body(tree):
    node = next(n for n in tree.body if isinstance(n, ast.FunctionDef) and n.name == "_cad_document_target_identity")
    return ast.dump(Erase().visit(node), include_attributes=False)
assert body(canonical) == body(prepared)
`,
    ],
    { encoding: "utf8" }
  );
  assert.equal(execution.status, 0, execution.stderr);
});

test("annotation specialization refuses unmatched, runtime, nested and ambiguous bindings", () => {
  const cases = [
    {
      source: 'def helper(value: "T") -> "T":\n    return value\n',
      annotationBindings: [{ symbol: "Missing", replacement: "int" }],
    },
    {
      source: 'def helper(value: "T") -> "T":\n    return T(value)\n',
      annotationBindings: [{ symbol: "T", replacement: "int" }],
    },
    {
      source:
        'def helper(value: "T") -> "T":\n    def nested():\n        return value\n    return nested()\n',
      annotationBindings: [{ symbol: "T", replacement: "int" }],
    },
    {
      source: 'def helper(value: "T") -> "T":\n    return value\n',
      annotationBindings: [
        { symbol: "T", replacement: "int" },
        { symbol: "T", replacement: "str" },
      ],
    },
    {
      source:
        'from typing import TypeVar\nT = TypeVar("T", bound=int)\ndef helper(value: "T") -> "T":\n    return value\n',
      annotationBindings: [{ symbol: "T", replacement: "str" }],
    },
    {
      source: 'def helper(value: "T") -> "T":\n    return value\n',
      annotationBindings: [
        { symbol: "T", replacement: "U" },
        { symbol: "U", replacement: "int" },
      ],
    },
  ];
  for (const fixture of cases) {
    const source = fixture.source.includes("TypeVar(")
      ? fixture.source
      : `from typing import TypeVar\nT = TypeVar("T", bound=int)\n${fixture.source}`;
    const result = spawnSync(
      "python3",
      ["-I", "-S", "-B", resolve(sourceRoot, "src/cad/payload_definitions.py")],
      {
        input: JSON.stringify({
          definitions: [
            { id: "fixture", symbol: "helper", ...fixture, source },
          ],
        }),
        encoding: "utf8",
      }
    );
    assert.notEqual(result.status, 0, fixture.source);
    assert.match(result.stderr, /ValueError/);
  }
});
