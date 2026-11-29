import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  mkdtempSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import test from "node:test";
import {
  cadDocumentDefinitions,
  cadDocumentSources,
  cadDocumentTypingSources,
} from "../src/cad/methods/shared/document";
import { createCadRuntime } from "../src/cad";
import { resolveCadSourceClosure } from "../src/cad/source-registry";
import type { DocumentPin } from "../src/contracts";

const sourceRoot = resolve(__dirname, "../..");
const source = resolveCadSourceClosure(sourceRoot, {
  operation: "test.document-selection",
  roots: ["_cad_document_target", "_cad_document_design"],
  conditions: {},
  definitions: cadDocumentDefinitions,
  sources: cadDocumentSources,
  buildWrapper: () => "",
})
  .map((unit) => unit.source)
  .join("\n\n");

const runPython = (extra: string) =>
  spawnSync(
    "python3",
    [
      "-I",
      "-S",
      "-B",
      "-c",
      `source = ${JSON.stringify(source)}\n${harness}\n${extra}`,
    ],
    { encoding: "utf8" }
  );

const harness = `
import ast, sys, types
tree = ast.parse(source)
assert {node.name for node in tree.body if isinstance(node, ast.FunctionDef)} == {
    "_cad_document_target", "_cad_document_pin_identity",
    "_cad_document_pin_names", "_cad_document_pin_fields", "_cad_document_target_identity",
    "_cad_document_pin_validate_file_id",
    "_cad_document_pin_validate_version", "_cad_document_pin_file_id_data_file",
    "_cad_document_pin_version_data_file",
    "_cad_document_pin_verify_file_id", "_cad_document_pin_verify_version",
    "_cad_document_design"
}
assert not any(isinstance(node, (ast.ClassDef, ast.Assign)) for node in tree.body)
fusion = types.ModuleType("adsk.fusion")
fusion.Design = types.SimpleNamespace(cast=lambda value: value)
adsk = types.ModuleType("adsk")
adsk.fusion = fusion
sys.modules.update({"adsk": adsk, "adsk.fusion": fusion})
namespace = {}
exec(compile(tree, "<shared-document>", "exec"), namespace)

class Document:
    def __init__(self, name="Target", creation="creation", file="file", version=4):
        self.name, self.creationId = name, creation
        self.dataFile = types.SimpleNamespace(id=file, versionNumber=version)
        self.allDocumentReferences = types.SimpleNamespace(count=0)
        self.design = object()
        self.products = types.SimpleNamespace(itemByProductType=lambda kind: self.design)
        self.activation_calls = 0
    def activate(self):
        self.activation_calls += 1
        raise AssertionError("document selection must not activate")

def app_for(*documents):
    collection = types.SimpleNamespace(
        count=len(documents),
        item=lambda index: documents[index],
    )
    return types.SimpleNamespace(documents=collection, activeDocument=None)

def pin(**overrides):
    return {
        "name": "Target",
        "creationId": "creation",
        "fileId": "file",
        "version": 4,
        **overrides,
    }
`;

const inspectCanonicalImports = (code: string) => {
  const result = spawnSync(
    "python3",
    [
      "-I",
      "-S",
      "-B",
      "-c",
      [
        "import ast, json, sys",
        "tree = ast.parse(sys.stdin.read())",
        "functions = [node for node in tree.body if isinstance(node, ast.FunctionDef)]",
        "helpers = {",
        "    node.name: node for node in functions if node.name in (",
        '        "_cad_document_pin_names", "_cad_document_pin_identity", "_cad_document_design"',
        "    )",
        "}",
        "local_imports = [",
        "    name for name, function in helpers.items()",
        "    if any(isinstance(node, (ast.Import, ast.ImportFrom))",
        "           for node in ast.walk(function))",
        "]",
        "cast_imports = sum(",
        "    isinstance(node, ast.ImportFrom) and node.module == 'typing'",
        "    and any(alias.name == 'cast' and alias.asname == '_cad_document_cast'",
        "            for alias in node.names)",
        "    for node in tree.body",
        ")",
        "fusion_imports = sum(",
        "    isinstance(node, ast.Import) and any(",
        "        alias.name == 'adsk.fusion' and alias.asname == '_cad_document_fusion'",
        "        for alias in node.names",
        "    ) for node in tree.body",
        ")",
        "print(json.dumps({",
        "    'castImports': cast_imports, 'fusionImports': fusion_imports,",
        "    'helperNames': sorted(helpers), 'localImports': local_imports,",
        "}))",
        "",
      ].join("\n"),
    ],
    { encoding: "utf8", input: code }
  );
  assert.equal(result.status, 0, result.stderr);
  return JSON.parse(result.stdout) as {
    castImports: number;
    fusionImports: number;
    helperNames: string[];
    localImports: string[];
  };
};

test("shared document selection verifies exact identity without activating", () => {
  const result = runPython(`
document = Document()
selected = namespace["_cad_document_target"](app_for(document), pin())
assert selected is document
assert document.activation_calls == 0
`);
  assert.equal(result.status, 0, result.stderr);
});

test("legacy document selection adapts list and tuple collections", () => {
  const result = runPython(`
for documents in ([Document()], (Document(),)):
    selected = namespace["_cad_document_target"](
        types.SimpleNamespace(documents=documents), pin()
    )
    assert selected is documents[0]
`);
  assert.equal(result.status, 0, result.stderr);
});

test("shared document selection rejects mismatched pins and ambiguous names", () => {
  const result = runPython(`
for wrong in (pin(creationId="other"), pin(fileId="other"), pin(version=5)):
    try:
        namespace["_cad_document_target"](app_for(Document()), wrong)
    except ValueError:
        pass
    else:
        raise AssertionError("mismatched pin accepted")

try:
    namespace["_cad_document_target"](app_for(Document(), Document(creation="other")), pin())
except ValueError as error:
    assert "expected one match, found 2" in str(error)
else:
    raise AssertionError("ambiguous document accepted")
`);
  assert.equal(result.status, 0, result.stderr);
});

test("shared document selection allows unpinned local files but fails closed on file pins", () => {
  const result = runPython(`
document = Document(file=None)
assert namespace["_cad_document_target"](
    app_for(document), pin(fileId=None, version=None)
) is document
document.dataFile = None
try:
    namespace["_cad_document_target"](app_for(document), pin())
except ValueError as error:
    assert "cannot be verified" in str(error)
else:
    raise AssertionError("missing pinned data file accepted")
`);
  assert.equal(result.status, 0, result.stderr);
});

test("shared Design guard uses the native product cast and rejects non-Design documents", () => {
  const result = runPython(`
document = Document()
assert namespace["_cad_document_design"](document) is document.design
document.products = types.SimpleNamespace(itemByProductType=lambda kind: None)
try:
    namespace["_cad_document_design"](document)
except ValueError as error:
    assert "no Fusion Design product" in str(error)
else:
    raise AssertionError("non-Design product accepted")
`);
  assert.equal(result.status, 0, result.stderr);
});

test("shared document helper receives only its exact transitive type closure", () => {
  const runtime = createCadRuntime({
    sourceRoot,
    methods: [
      {
        operation: "shared.document",
        roots: ["_cad_document_target", "_cad_document_design"],
        conditions: {},
        definitions: cadDocumentDefinitions,
        sources: cadDocumentSources,
        typingSources: cadDocumentTypingSources,
        buildWrapper: () => "pass\n",
      },
    ],
  });
  const document: DocumentPin = {
    name: "Target",
    creationId: "creation",
  };
  const script = runtime.prepare({
    operation: "shared.document",
    data: {},
    document,
    requestId: "shared-document-types",
  }).request.code;
  const imports = inspectCanonicalImports(script);

  assert.equal(imports.castImports, 1);
  assert.equal(imports.fusionImports, 1);
  assert.deepEqual(imports.helperNames, [
    "_cad_document_design",
    "_cad_document_pin_identity",
    "_cad_document_pin_names",
  ]);
  assert.deepEqual(imports.localImports, []);
  assert.equal(
    [...script.matchAll(/^from typing import cast as _cad_document_cast$/gm)]
      .length,
    1
  );
  assert.equal(
    [...script.matchAll(/^import adsk\.fusion as _cad_document_fusion$/gm)]
      .length,
    1
  );
  assert.match(script, /class _CadApplication/);
  assert.match(script, /class _CadDocuments/);
  assert.match(script, /class _CadDocument/);
  assert.match(script, /class _CadDataFile/);
  const result = spawnSync(
    "python3",
    [
      "-I",
      "-S",
      "-B",
      "-c",
      `import ast; ast.parse(${JSON.stringify(script)})`,
    ],
    { encoding: "utf8" }
  );
  assert.equal(result.status, 0, result.stderr);
});

test("guarded protocol type projection accepts CRLF source files", () => {
  const temporaryRoot = mkdtempSync(join(tmpdir(), "cad-source-crlf-"));
  try {
    const relativeSource = "src/cad/methods/shared/document.py";
    const sourcePath = join(temporaryRoot, relativeSource);
    mkdirSync(dirname(sourcePath), { recursive: true });
    const originalSource = readFileSync(
      join(sourceRoot, relativeSource),
      "utf8"
    );
    writeFileSync(sourcePath, originalSource.replace(/\r?\n/g, "\r\n"));
    writeFileSync(
      join(temporaryRoot, "src/cad/payload_definitions.py"),
      readFileSync(join(sourceRoot, "src/cad/payload_definitions.py"))
    );

    const runtime = createCadRuntime({
      sourceRoot: temporaryRoot,
      methods: [
        {
          operation: "shared.document.crlf",
          roots: ["_cad_document_target", "_cad_document_design"],
          conditions: {},
          definitions: cadDocumentDefinitions,
          sources: cadDocumentSources,
          typingSources: cadDocumentTypingSources,
          buildWrapper: () => "pass\n",
        },
      ],
    });
    const script = runtime.prepare({
      operation: "shared.document.crlf",
      data: {},
      document: { name: "Target", creationId: "creation" },
      requestId: "shared-document-crlf",
    }).request.code;
    const result = spawnSync(
      "python3",
      [
        "-I",
        "-S",
        "-B",
        "-c",
        `import ast; ast.parse(${JSON.stringify(script)})`,
      ],
      { encoding: "utf8" }
    );

    assert.match(script, /class _CadDataFile/);
    assert.doesNotMatch(
      script.slice(0, script.indexOf("def _cad_document_pin_fields")),
      /\r/
    );
    assert.equal(result.status, 0, result.stderr);
  } finally {
    rmSync(temporaryRoot, { recursive: true, force: true });
  }
});
