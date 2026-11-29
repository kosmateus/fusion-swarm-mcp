import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import path from "node:path";
import test from "node:test";
import { createCadRuntime } from "../src/cad";
import type { DocumentPin } from "../src/contracts";
import {
  cadDocumentPinDefinitions,
  cadDocumentPinPlan,
  cadDocumentPinSources,
  cadDocumentPinTypingSources,
} from "../src/cad/methods/shared/document";
import { createPythonAdmission } from "../src/python";

const runtime = createCadRuntime({
  sourceRoot: process.cwd(),
  methods: [
    {
      operation: "document.pin.minimum",
      roots: (input) => cadDocumentPinPlan(input.document).roots,
      conditions: (input) => cadDocumentPinPlan(input.document).conditions,
      definitions: cadDocumentPinDefinitions,
      sources: cadDocumentPinSources,
      typingSources: cadDocumentPinTypingSources,
      buildWrapper: ({ data, document }) => {
        const selectorPin =
          data !== null &&
          typeof data === "object" &&
          !Array.isArray(data) &&
          "selectorPin" in data &&
          typeof data["selectorPin"] === "string"
            ? JSON.parse(data["selectorPin"])
            : document;
        const encodedPin = JSON.stringify(JSON.stringify(selectorPin));
        const pinDocumentType =
          document.version !== undefined && document.version !== null
            ? "_CadPinVersionDocument"
            : document.fileId !== undefined && document.fileId !== null
              ? "_CadPinFileIdDocument"
              : "_CadPinDocument";
        return [
          "import adsk.core",
          "import json",
          "from typing import cast",
          `app = cast('_CadPinApplication[${pinDocumentType}]', adsk.core.Application.get())`,
          `pin = cast("dict[str, object]", json.loads(${encodedPin}))`,
          ...cadDocumentPinPlan(document).selectionLines(),
          "",
        ].join("\n");
      },
    },
  ],
});

const prepare = (document: DocumentPin, selectorPin: unknown = document) =>
  runtime.prepare({
    operation: "document.pin.minimum",
    data: { selectorPin: JSON.stringify(selectorPin) },
    document,
    requestId: "document-pin-minimum-offline",
  }).request.code;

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

const fixture = `
import json, sys, types
payload = json.load(sys.stdin)

class Items:
    def __init__(self, items):
        self.items = list(items)
    @property
    def count(self):
        return len(self.items)
    def item(self, index):
        return self.items[index]

class Document:
    def __init__(self, data):
        self.name = data["name"]
        self.creationId = data["creationId"]
        self.referencesError = data.get("referencesError")
        self.fileData = data.get("fileData")
        self.dataFileError = data.get("dataFileError")
        self.dataFileReads = 0
        self.activationCalls = 0
    @property
    def allDocumentReferences(self):
        if self.referencesError == "attribute":
            raise AttributeError("references unavailable")
        if self.referencesError == "non-top-level":
            raise RuntimeError("non-top-level document")
        if self.referencesError == "temporary":
            raise RuntimeError("Failed to get temporary file")
        if self.referencesError == "other":
            raise RuntimeError("unrelated SDK failure")
        return types.SimpleNamespace(count=0)
    @property
    def dataFile(self):
        self.dataFileReads += 1
        if self.dataFileError:
            raise RuntimeError(self.dataFileError)
        if self.fileData is None:
            return None
        return types.SimpleNamespace(**self.fileData)
    def activate(self):
        self.activationCalls += 1
        raise AssertionError("document selection must not activate")

documents = [Document(data) for data in payload["documents"]]
app = types.SimpleNamespace(documents=Items(documents))
adsk = types.ModuleType("adsk")
adsk.__path__ = []
adsk.core = types.ModuleType("adsk.core")
adsk.core.Application = types.SimpleNamespace(get=lambda: app)
sys.modules.update({"adsk": adsk, "adsk.core": adsk.core})

try:
    namespace = {}
    exec(compile(payload["code"], "<document-pin-minimum>", "exec"), namespace)
except Exception as error:
    result = {"errorType": type(error).__name__, "error": str(error)}
else:
    selected = namespace["doc"]
    result = {
        "name": selected.name,
        "creationId": selected.creationId,
        "dataFileReads": selected.dataFileReads,
        "activationCalls": selected.activationCalls,
    }
print(json.dumps(result))
`;

const runPython = (code: string, documents: readonly object[]) =>
  spawnSync("python3", ["-I", "-S", "-B", "-c", fixture], {
    encoding: "utf8",
    input: JSON.stringify({ code, documents }),
  });

const inspectCadDocumentPinBindings = (code: string) => {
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
        "names = [",
        "    node for node in ast.walk(tree)",
        '    if isinstance(node, ast.Name) and node.id == "cad_document_pin"',
        "]",
        "print(json.dumps({",
        '    "stores": sum(isinstance(node.ctx, ast.Store) for node in names),',
        '    "loads": sum(isinstance(node.ctx, ast.Load) for node in names),',
        "}))",
        "",
      ].join("\n"),
    ],
    { encoding: "utf8", input: code }
  );
  assert.equal(result.status, 0, result.stderr);
  return JSON.parse(result.stdout);
};

const admission = createPythonAdmission({
  typingRoot: path.resolve("runtime/python/typing"),
});

test("a name and creationId pin omits file and version selection support", async () => {
  const pin = { name: "Target", creationId: "creation" };
  const code = prepare(pin);
  const imports = inspectCanonicalImports(code);

  assert.equal(imports.castImports, 1);
  assert.equal(imports.fusionImports, 0);
  assert.deepEqual(imports.localImports, []);
  assert.doesNotMatch(code, /adsk\.fusion|DesignProductType/);
  assert.match(
    code,
    /cad_document_name, cad_document_creation_id = _cad_document_pin_names\(pin\)/
  );
  assert.doesNotMatch(
    code,
    /cad_document_pin,\s*cad_document_name,\s*cad_document_creation_id/
  );
  assert.deepEqual(inspectCadDocumentPinBindings(code), {
    stores: 0,
    loads: 0,
  });
  assert.deepEqual(cadDocumentPinPlan(pin).roots, [
    "_cad_document_pin_names",
    "_cad_document_target_identity",
  ]);
  assert.match(code, /document\.name must be explicit/);
  assert.match(code, /document\.creationId must be an exact identity/);
  assert.match(
    code,
    /_cad_document_target_identity\(\[app\.documents\.item\(index\) for index in range\(app\.documents\.count\)\]/
  );
  assert.doesNotMatch(
    code,
    /fileId|version|dataFile|doc-file-id|_CadDataFile|_CadProducts|_CadPinProducts|_CadPinFile|_CadPinVersion|_CadPinDataFileT|adsk\.fusion|isinstance\(collection, \(list, tuple\)\)|\|\s*list\[_CadPinApplicationT\]|\|\s*tuple\[_CadPinApplicationT/
  );
  assert.equal([...code.matchAll(/\.allDocumentReferences\.count/g)].length, 1);
  assert.equal([...code.matchAll(/doc-id mismatch/g)].length, 1);
  assert.doesNotMatch(code, /_cad_document_target_pin_identity/);
  await admission.check(admission.prepare(code));

  const execution = runPython(code, [
    {
      name: "Target",
      creationId: "creation",
      fileData: { id: "unused", versionNumber: 4 },
    },
  ]);
  assert.equal(execution.status, 0, execution.stderr);
  assert.deepEqual(JSON.parse(execution.stdout), {
    name: "Target",
    creationId: "creation",
    dataFileReads: 0,
    activationCalls: 0,
  });

  for (const [selectorPin, expectedError] of [
    [{ name: "", creationId: "creation" }, "document.name must be explicit"],
    [
      { name: "Target", creationId: "bad identity" },
      "document.creationId must be an exact identity",
    ],
  ] as const) {
    const invalid = runPython(prepare(pin, selectorPin), []);
    assert.equal(invalid.status, 0, invalid.stderr);
    assert.equal(JSON.parse(invalid.stdout).error, expectedError);
  }
});

test("a fileId pin emits only fileId guards and fails closed for local files", async () => {
  const code = prepare({
    name: "Target",
    creationId: "creation",
    fileId: "file",
  });
  const imports = inspectCanonicalImports(code);

  assert.equal(imports.castImports, 1);
  assert.equal(imports.fusionImports, 0);
  assert.deepEqual(imports.localImports, []);
  assert.deepEqual(inspectCadDocumentPinBindings(code), {
    stores: 1,
    loads: 2,
  });
  const selection = cadDocumentPinPlan({
    name: "Target",
    creationId: "creation",
    fileId: "file",
  })
    .selectionLines({ pin: "make_pin()" })
    .join("\n");
  assert.equal(selection.split("make_pin()").length - 1, 1);
  assert.match(code, /document\.fileId must be an exact identity/);
  assert.match(code, /doc-file-id mismatch/);
  assert.match(code, /dataFile\(self\) -> _CadPinFileDataFile \| None/);
  assert.doesNotMatch(
    code,
    /document\.version|versionNumber|_CadDataFile|_CadPinVersion|_CadPinDataFileT|getattr|_cad_document_cast\("(?:object|str|int)"/
  );
  await admission.check(admission.prepare(code));

  const matching = runPython(code, [
    {
      name: "Target",
      creationId: "creation",
      fileData: { id: "file", versionNumber: 4 },
    },
  ]);
  assert.equal(matching.status, 0, matching.stderr);
  assert.deepEqual(JSON.parse(matching.stdout), {
    name: "Target",
    creationId: "creation",
    dataFileReads: 1,
    activationCalls: 0,
  });

  const wrongFileId = runPython(code, [
    {
      name: "Target",
      creationId: "creation",
      fileData: { id: "other", versionNumber: 4 },
    },
  ]);
  assert.equal(wrongFileId.status, 0, wrongFileId.stderr);
  assert.equal(
    JSON.parse(wrongFileId.stdout).error,
    "doc-file-id mismatch for document Target: expected file, got other"
  );

  const local = runPython(code, [
    { name: "Target", creationId: "creation", fileData: null },
  ]);
  assert.equal(local.status, 0, local.stderr);
  assert.equal(
    JSON.parse(local.stdout).error,
    "doc-file-id cannot be verified for document Target"
  );

  const unrelatedDataFileError = runPython(code, [
    {
      name: "Target",
      creationId: "creation",
      dataFileError: "unrelated SDK failure",
    },
  ]);
  assert.equal(unrelatedDataFileError.status, 0, unrelatedDataFileError.stderr);
  assert.equal(
    JSON.parse(unrelatedDataFileError.stdout).error,
    "unrelated SDK failure"
  );

  const temporaryLocal = runPython(code, [
    {
      name: "Target",
      creationId: "creation",
      dataFileError: "Failed to get temporary file",
    },
  ]);
  assert.equal(temporaryLocal.status, 0, temporaryLocal.stderr);
  assert.equal(
    JSON.parse(temporaryLocal.stdout).error,
    "doc-file-id cannot be verified for document Target"
  );
});

test("a version pin emits fileId and version guards and verifies both identities", async () => {
  const code = prepare({
    name: "Target",
    creationId: "creation",
    fileId: "file",
    version: 4,
  });

  assert.deepEqual(inspectCadDocumentPinBindings(code), {
    stores: 1,
    loads: 2,
  });
  assert.match(
    code,
    /document\.version requires a file pin and positive integer/
  );
  assert.match(code, /doc-file-id mismatch/);
  assert.match(code, /document\.version mismatch/);
  assert.match(code, /versionNumber/);
  assert.match(code, /dataFile\(self\) -> _CadPinVersionDataFile \| None/);
  assert.doesNotMatch(code, /getattr|_cad_document_cast\("(?:object|str|int)"/);
  await admission.check(admission.prepare(code));

  const matching = runPython(code, [
    {
      name: "Target",
      creationId: "creation",
      fileData: { id: "file", versionNumber: 4 },
    },
  ]);
  assert.equal(matching.status, 0, matching.stderr);
  assert.equal(JSON.parse(matching.stdout).dataFileReads, 1);

  const wrongVersion = runPython(code, [
    {
      name: "Target",
      creationId: "creation",
      fileData: { id: "file", versionNumber: 5 },
    },
  ]);
  assert.equal(wrongVersion.status, 0, wrongVersion.stderr);
  assert.equal(
    JSON.parse(wrongVersion.stdout).error,
    "document.version mismatch for document Target: expected 4, got 5"
  );

  const booleanVersion = runPython(
    prepare({
      name: "Target",
      creationId: "creation",
      fileId: "file",
      version: 1,
    }),
    [
      {
        name: "Target",
        creationId: "creation",
        fileData: { id: "file", versionNumber: true },
      },
    ]
  );
  assert.equal(booleanVersion.status, 0, booleanVersion.stderr);
  assert.equal(
    JSON.parse(booleanVersion.stdout).error,
    "document.version mismatch for document Target: expected 1, got True"
  );

  const versionWithoutFile = prepare(
    { name: "Target", creationId: "creation", fileId: "file", version: 4 },
    { name: "Target", creationId: "creation", version: 4 }
  );
  const missingFileExecution = runPython(versionWithoutFile, []);
  assert.equal(missingFileExecution.status, 0, missingFileExecution.stderr);
  assert.equal(
    JSON.parse(missingFileExecution.stdout).error,
    "document.version requires a file pin and positive integer"
  );

  const booleanRequestedVersion = runPython(
    prepare(
      { name: "Target", creationId: "creation", fileId: "file", version: 1 },
      { name: "Target", creationId: "creation", fileId: "file", version: true }
    ),
    []
  );
  assert.equal(
    booleanRequestedVersion.status,
    0,
    booleanRequestedVersion.stderr
  );
  assert.equal(
    JSON.parse(booleanRequestedVersion.stdout).error,
    "document.version requires a file pin and positive integer"
  );
});

test("required identity validation precedes optional pin validation and lookup", () => {
  const filePin = { name: "Target", creationId: "creation", fileId: "file" };
  const invalidFileId = runPython(
    prepare(filePin, {
      name: "Target",
      creationId: "creation",
      fileId: "bad file",
    }),
    []
  );
  assert.equal(invalidFileId.status, 0, invalidFileId.stderr);
  assert.equal(
    JSON.parse(invalidFileId.stdout).error,
    "document.fileId must be an exact identity"
  );

  const versionPin = {
    name: "Target",
    creationId: "creation",
    fileId: "file",
    version: 4,
  };
  const invalidVersion = runPython(
    prepare(versionPin, { ...versionPin, version: 0 }),
    []
  );
  assert.equal(invalidVersion.status, 0, invalidVersion.stderr);
  assert.equal(
    JSON.parse(invalidVersion.stdout).error,
    "document.version requires a file pin and positive integer"
  );

  const invalidIdentity = runPython(
    prepare(filePin, {
      name: "",
      creationId: "creation",
      fileId: "bad file",
    }),
    []
  );
  assert.equal(invalidIdentity.status, 0, invalidIdentity.stderr);
  assert.equal(
    JSON.parse(invalidIdentity.stdout).error,
    "document.name must be explicit"
  );
});

test("identity selection preserves ambiguity, substitution, and local-file behavior", async () => {
  const code = prepare({ name: "Target", creationId: "creation" });
  const ambiguous = runPython(code, [
    { name: "Target", creationId: "creation", fileData: null },
    { name: "Target", creationId: "other", fileData: null },
  ]);
  assert.equal(ambiguous.status, 0, ambiguous.stderr);
  assert.equal(
    JSON.parse(ambiguous.stdout).error,
    "Document Target: expected one match, found 2"
  );

  const substituted = runPython(code, [
    { name: "Target", creationId: "other", fileData: null },
  ]);
  assert.equal(substituted.status, 0, substituted.stderr);
  assert.match(JSON.parse(substituted.stdout).error, /doc-id mismatch/);

  const local = runPython(code, [
    { name: "Target", creationId: "creation", fileData: null },
  ]);
  assert.equal(local.status, 0, local.stderr);
  assert.deepEqual(JSON.parse(local.stdout), {
    name: "Target",
    creationId: "creation",
    dataFileReads: 0,
    activationCalls: 0,
  });

  const temporaryLocal = runPython(code, [
    {
      name: "Target",
      creationId: "creation",
      referencesError: "temporary",
      fileData: null,
    },
  ]);
  assert.equal(temporaryLocal.status, 0, temporaryLocal.stderr);
  assert.equal(JSON.parse(temporaryLocal.stdout).creationId, "creation");

  const excluded = runPython(code, [
    {
      name: "Target",
      creationId: "creation",
      referencesError: "non-top-level",
      fileData: null,
    },
  ]);
  assert.equal(excluded.status, 0, excluded.stderr);
  assert.equal(
    JSON.parse(excluded.stdout).error,
    "Document Target: expected one match, found 0"
  );

  const unrelatedReferenceError = runPython(code, [
    {
      name: "Target",
      creationId: "creation",
      referencesError: "other",
      fileData: null,
    },
  ]);
  assert.equal(
    unrelatedReferenceError.status,
    0,
    unrelatedReferenceError.stderr
  );
  assert.equal(
    JSON.parse(unrelatedReferenceError.stdout).error,
    "unrelated SDK failure"
  );
});
