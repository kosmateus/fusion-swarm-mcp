import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import path from "node:path";
import test from "node:test";
import { createCadRuntime } from "../src/cad";
import { cadDocumentPinTypingSources } from "../src/cad/methods/shared/document";
import {
  cadEntityContextDefinitions,
  cadEntityContextSources,
  cadEntityContextTypingSources,
} from "../src/cad/methods/shared/entity-context";
import { createPythonAdmission } from "../src/python";

const entityResultDefinitions = cadEntityContextDefinitions.filter(
  ({ symbol }) => symbol === "_cad_require_result"
);
const entityResultSources = cadEntityContextSources.filter(
  ({ symbol }) => symbol === "_cad_require_result"
);

const fixtureRuntime = (typingSources: typeof cadEntityContextTypingSources) =>
  createCadRuntime({
    sourceRoot: process.cwd(),
    methods: [
      {
        operation: "fixture.typevar-factory",
        roots: ["_cad_require_result"],
        conditions: {},
        definitions: entityResultDefinitions,
        sources: entityResultSources,
        typingSources,
        buildWrapper: ({ document }) => {
          const pinType =
            document.version !== undefined && document.version !== null
              ? "_CadPinVersionDocument"
              : "_CadPinFileIdDocument";
          return [
            "from typing import cast",
            ...(document.fileId !== undefined && document.fileId !== null
              ? [
                  `application = cast("_CadPinApplication[${pinType}]", object())`,
                  `selected_document = cast("${pinType}", object())`,
                ]
              : []),
            'checked = _cad_require_result(object(), "TypeVar fixture")',
            'collection = cast("_CadItemCollection[object]", object())',
            "",
          ].join("\n");
        },
      },
    ],
  });

const prepare = (
  document: {
    name: string;
    creationId: string;
    fileId?: string;
    version?: number;
  },
  typingSources: typeof cadEntityContextTypingSources
) =>
  fixtureRuntime(typingSources).prepare({
    operation: "fixture.typevar-factory",
    data: {},
    document,
    requestId: "typevar-factory-offline",
  }).request.code;

const inspectTypeVarInteriors = (code: string) => {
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
        "guard = next(node for node in tree.body",
        "             if isinstance(node, ast.If)",
        "             and isinstance(node.test, ast.Name)",
        "             and node.test.id == 'TYPE_CHECKING')",
        "imports = [",
        "    alias.asname or alias.name",
        "    for node in ast.walk(guard)",
        "    if isinstance(node, ast.ImportFrom) and node.module == 'typing'",
        "    for alias in node.names if alias.name == 'TypeVar'",
        "]",
        "classes = {",
        "    node.name: node for node in ast.walk(guard)",
        "    if isinstance(node, ast.ClassDef)",
        "}",
        "def method(cls, name):",
        "    return next((node for node in classes[cls].body",
        "                if isinstance(node, ast.FunctionDef)",
        "                and node.name == name), None) if cls in classes else None",
        "def annotation(node):",
        "    return ast.unparse(node) if node is not None else None",
        "variables = {",
        "    node.targets[0].id: ast.unparse(node.value)",
        "    for node in guard.body",
        "    if isinstance(node, ast.Assign)",
        "    and len(node.targets) == 1",
        "    and isinstance(node.targets[0], ast.Name)",
        "}",
        "require = next(node for node in tree.body",
        "               if isinstance(node, ast.FunctionDef)",
        "               and node.name == '_cad_require_result')",
        "print(json.dumps({",
        "    'imports': imports,",
        "    'variables': variables,",
        "    'itemCollectionReturn': annotation(method('_CadItemCollection', 'item').returns) if method('_CadItemCollection', 'item') else None,",
        "    'pinDocumentsItemReturn': annotation(method('_CadPinDocuments', 'item').returns) if method('_CadPinDocuments', 'item') else None,",
        "    'pinApplicationDocumentsReturn': annotation(method('_CadPinApplication', 'documents').returns) if method('_CadPinApplication', 'documents') else None,",
        "    'requireParameter': ast.unparse(require.args.args[0].annotation),",
        "    'requireReturn': ast.unparse(require.returns),",
        "    'requireBody': [ast.unparse(node) for node in require.body],",
        "    'genericBases': {",
        "        name: [ast.unparse(base) for base in classes[name].bases]",
        "        for name in ('_CadItemCollection', '_CadPinDocuments', '_CadPinApplication')",
        "        if name in classes",
        "    },",
        "}))",
        "",
      ].join("\n"),
    ],
    { encoding: "utf8", input: code }
  );
  assert.equal(result.status, 0, result.stderr);
  return JSON.parse(result.stdout) as {
    imports: string[];
    variables: Record<string, string>;
    itemCollectionReturn: string;
    pinDocumentsItemReturn: string;
    pinApplicationDocumentsReturn: string;
    requireParameter: string;
    requireReturn: string;
    requireBody: string[];
    genericBases: Record<string, string[]>;
  };
};

const runRuntimeSemantics = (code: string) => {
  const result = spawnSync(
    "python3",
    [
      "-I",
      "-S",
      "-B",
      "-c",
      [
        "import json, sys",
        "namespace = {}",
        "exec(compile(json.load(sys.stdin)['code'], '<typevar-fixture>', 'exec'), namespace)",
        "require = namespace['_cad_require_result']",
        "value = object()",
        "returned = require(value, 'success')",
        "errors = []",
        "for invalid in (None, False):",
        "    try:",
        "        require(invalid, 'invalid')",
        "    except RuntimeError as error:",
        "        errors.append(str(error))",
        "print(json.dumps({",
        "    'sameObject': returned is value,",
        "    'errors': errors,",
        "    'typeChecking': namespace.get('TYPE_CHECKING'),",
        "}))",
        "",
      ].join("\n"),
    ],
    { encoding: "utf8", input: JSON.stringify({ code }) }
  );
  assert.equal(result.status, 0, result.stderr);
  return JSON.parse(result.stdout) as {
    sameObject: boolean;
    errors: string[];
    typeChecking: boolean;
  };
};

const admission = createPythonAdmission({
  typingRoot: path.resolve("runtime/python/typing"),
});

const expectedTypeVarInteriors = {
  imports: ["_CAD_TYPEVAR"],
  variables: {
    _CadItem: "_CAD_TYPEVAR('_CadItem')",
    _CadItemCo: "_CAD_TYPEVAR('_CadItemCo', covariant=True)",
    _CadPinDocumentT:
      "_CAD_TYPEVAR('_CadPinDocumentT', bound=_CadPinDocument, covariant=True)",
    _CadPinApplicationT:
      "_CAD_TYPEVAR('_CadPinApplicationT', bound=_CadPinDocument, covariant=True)",
  },
  itemCollectionReturn: "_CadItemCo",
  pinDocumentsItemReturn: "_CadPinDocumentT",
  pinApplicationDocumentsReturn: "_CadPinDocuments[_CadPinApplicationT]",
  requireParameter: "'_CadItem | None'",
  requireReturn: "'_CadItem'",
  requireBody: [
    "if result is None or result is False:\n    raise RuntimeError(operation + ' failed; inspect the document for partial changes')",
    "return result",
  ],
  genericBases: {
    _CadItemCollection: ["Protocol[_CadItemCo]"],
    _CadPinDocuments: ["_CAD_PROTOCOL", "_CAD_GENERIC[_CadPinDocumentT]"],
    _CadPinApplication: ["_CAD_PROTOCOL", "_CAD_GENERIC[_CadPinApplicationT]"],
  },
};

test("entity-context uses the canonical TypeVar alias and preserves its generic interiors", async () => {
  const code = prepare(
    { name: "Fixture", creationId: "offline" },
    cadEntityContextTypingSources
  );

  assert.deepEqual(inspectTypeVarInteriors(code), {
    imports: ["_CAD_TYPEVAR"],
    variables: {
      _CadItem: "_CAD_TYPEVAR('_CadItem')",
      _CadItemCo: "_CAD_TYPEVAR('_CadItemCo', covariant=True)",
    },
    itemCollectionReturn: "_CadItemCo",
    pinDocumentsItemReturn: null,
    pinApplicationDocumentsReturn: null,
    requireParameter: "'_CadItem | None'",
    requireReturn: "'_CadItem'",
    requireBody: expectedTypeVarInteriors.requireBody,
    genericBases: {
      _CadItemCollection: ["Protocol[_CadItemCo]"],
    },
  });
  assert.equal((code.match(/from typing import TypeVar\n/g) ?? []).length, 0);
  assert.equal(
    (code.match(/from typing import TypeVar as _CAD_TYPEVAR/g) ?? []).length,
    1
  );
  assert.doesNotMatch(code, /class CadContext|class _CadQueryContext/);
  await admission.check(admission.prepare(code));
  assert.deepEqual(runRuntimeSemantics(code), {
    sameObject: true,
    errors: [
      "invalid failed; inspect the document for partial changes",
      "invalid failed; inspect the document for partial changes",
    ],
    typeChecking: false,
  });
});

test("document pins and entity results emit one TypeVar factory for fileId and version inputs", async () => {
  const typingSources = [
    ...cadDocumentPinTypingSources,
    ...cadEntityContextTypingSources.filter(
      ({ symbol }) =>
        symbol !== "_CAD_TYPEVAR" &&
        ["Protocol", "_CadItem", "_CadItemCo", "_CadItemCollection"].includes(
          symbol
        )
    ),
  ] as typeof cadEntityContextTypingSources;

  for (const document of [
    { name: "Fixture", creationId: "offline", fileId: "file-id" },
    {
      name: "Fixture",
      creationId: "offline",
      fileId: "file-id",
      version: 4,
    },
  ]) {
    const code = prepare(document, typingSources);
    const interiors = inspectTypeVarInteriors(code);
    assert.deepEqual(interiors, expectedTypeVarInteriors);
    assert.equal((code.match(/from typing import TypeVar\n/g) ?? []).length, 0);
    assert.equal(
      (code.match(/from typing import TypeVar as _CAD_TYPEVAR/g) ?? []).length,
      1
    );
    assert.doesNotMatch(code, /class CadContext|class _CadQueryContext/);
    await admission.check(admission.prepare(code));
    assert.deepEqual(runRuntimeSemantics(code), {
      sameObject: true,
      errors: [
        "invalid failed; inspect the document for partial changes",
        "invalid failed; inspect the document for partial changes",
      ],
      typeChecking: false,
    });
  }
});
