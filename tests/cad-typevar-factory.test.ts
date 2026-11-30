import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import path from "node:path";
import test from "node:test";
import { createCadRuntime } from "../src/cad";
import type { CadSourceReference } from "../src/cad";
import { cadDocumentPinTypingSources } from "../src/cad/methods/shared/document";
import {
  cadEntityContextDefinitions,
  cadEntityContextSources,
  cadEntityContextTypingSources,
} from "../src/cad/methods/shared/entity-context";
import { createPythonAdmission } from "../src/python";
import { preparePinnedPython } from "../src/runtime/python";

const entityResultDefinitions = cadEntityContextDefinitions.filter(
  ({ symbol }) => symbol === "_cad_require_result"
);
const entityResultSources = cadEntityContextSources.filter(
  ({ symbol }) => symbol === "_cad_require_result"
);

const fixtureRuntime = (typeCheckSources: readonly CadSourceReference[]) =>
  createCadRuntime({
    sourceRoot: process.cwd(),
    methods: [
      {
        operation: "fixture.typevar-factory",
        roots: ["_cad_require_result"],
        conditions: {},
        definitions: entityResultDefinitions,
        sources: entityResultSources,
        typeCheckSources,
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
  typingSources: readonly CadSourceReference[]
) =>
  fixtureRuntime(typingSources).prepare({
    operation: "fixture.typevar-factory",
    data: {},
    document,
    requestId: "typevar-factory-offline",
  });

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
        "guard_nodes = set(ast.walk(guard))",
        "imports = [",
        "    {'name': alias.asname or alias.name, 'guarded': node in guard_nodes}",
        "    for node in ast.walk(tree)",
        "    if isinstance(node, ast.ImportFrom) and node.module == 'typing'",
        "    for alias in node.names if alias.name == 'TypeVar'",
        "]",
        "factory_names = {item['name'] for item in imports}",
        "factory_calls_outside_guard = [",
        "    ast.unparse(node) for node in ast.walk(tree)",
        "    if isinstance(node, ast.Call)",
        "    and (",
        "        (isinstance(node.func, ast.Name) and node.func.id in factory_names)",
        "        or (isinstance(node.func, ast.Attribute) and node.func.attr == 'TypeVar')",
        "    )",
        "    and node not in guard_nodes",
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
        "    'factoryCallsOutsideGuard': factory_calls_outside_guard,",
        "    'variables': variables,",
        "    'itemCollectionReturn': annotation(method('_CadItemCollection', 'item').returns) if method('_CadItemCollection', 'item') else None,",
        "    'pinDocumentsItemReturn': annotation(method('_CadPinDocuments', 'item').returns) if method('_CadPinDocuments', 'item') else None,",
        "    'pinApplicationDocumentsReturn': annotation(method('_CadPinApplication', 'documents').returns) if method('_CadPinApplication', 'documents') else None,",
        "    'fileIdDataFileReturn': annotation(method('_CadPinFileIdDocument', 'dataFile').returns) if method('_CadPinFileIdDocument', 'dataFile') else None,",
        "    'versionDataFileReturn': annotation(method('_CadPinVersionDocument', 'dataFile').returns) if method('_CadPinVersionDocument', 'dataFile') else None,",
        "    'fileDataFileHasVersionNumber': method('_CadPinFileDataFile', 'versionNumber') is not None,",
        "    'versionDataFileVersionNumber': annotation(method('_CadPinVersionDataFile', 'versionNumber').returns) if method('_CadPinVersionDataFile', 'versionNumber') else None,",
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
    imports: { name: string; guarded: boolean }[];
    factoryCallsOutsideGuard: string[];
    variables: Record<string, string>;
    itemCollectionReturn: string;
    pinDocumentsItemReturn: string;
    pinApplicationDocumentsReturn: string;
    fileIdDataFileReturn: string | null;
    versionDataFileReturn: string | null;
    fileDataFileHasVersionNumber: boolean;
    versionDataFileVersionNumber: string | null;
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
    typeChecking: boolean | null;
  };
};

const callerFromNative = (code: string): string => {
  const result = spawnSync(
    "python3",
    [
      "-I",
      "-S",
      "-B",
      "-c",
      [
        "import ast, sys",
        "tree = ast.parse(sys.stdin.read())",
        "call = next(node for node in ast.walk(tree)",
        "            if isinstance(node, ast.Call)",
        "            and isinstance(node.func, ast.Name)",
        "            and node.func.id == 'compile')",
        "assert isinstance(call.args[0], ast.Constant)",
        "assert isinstance(call.args[0].value, str)",
        "sys.stdout.write(call.args[0].value)",
        "",
      ].join("\n"),
    ],
    { encoding: "utf8", input: code }
  );
  assert.equal(result.status, 0, result.stderr);
  return result.stdout;
};

const admission = createPythonAdmission({
  typingRoot: path.resolve("runtime/python/typing"),
});

const expectedTypeVarInteriors = {
  imports: [{ name: "_CAD_TYPEVAR", guarded: true }],
  factoryCallsOutsideGuard: [],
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
  fileIdDataFileReturn: null,
  versionDataFileReturn: null,
  fileDataFileHasVersionNumber: false,
  versionDataFileVersionNumber: null,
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
  const prepared = prepare(
    { name: "Fixture", creationId: "offline" },
    cadEntityContextTypingSources
  );
  const code = prepared.request.code;
  const typeCheckPrelude = prepared.request.typeCheckPrelude;
  assert.ok(typeCheckPrelude);
  assert.doesNotMatch(code, /TYPE_CHECKING|TypeVar as _CAD_TYPEVAR|_CadItem =/);
  const native = preparePinnedPython(
    code,
    prepared.request.document,
    prepared.request.resultMode,
    prepared.request.activateDocument,
    prepared.request.documentBinding,
    typeCheckPrelude
  );
  assert.doesNotMatch(
    native.code,
    /TYPE_CHECKING|TypeVar as _CAD_TYPEVAR|_CadItem =/
  );
  assert.match(native.admissionCode, new RegExp(native.sourceHash));
  const checkedCaller = callerFromNative(native.admissionCode);

  assert.deepEqual(inspectTypeVarInteriors(checkedCaller), {
    imports: [{ name: "_CAD_TYPEVAR", guarded: true }],
    factoryCallsOutsideGuard: [],
    variables: {
      _CadItem: "_CAD_TYPEVAR('_CadItem')",
      _CadItemCo: "_CAD_TYPEVAR('_CadItemCo', covariant=True)",
    },
    itemCollectionReturn: "_CadItemCo",
    pinDocumentsItemReturn: null,
    pinApplicationDocumentsReturn: null,
    fileIdDataFileReturn: null,
    versionDataFileReturn: null,
    fileDataFileHasVersionNumber: false,
    versionDataFileVersionNumber: null,
    requireParameter: "'_CadItem | None'",
    requireReturn: "'_CadItem'",
    requireBody: expectedTypeVarInteriors.requireBody,
    genericBases: {
      _CadItemCollection: ["Protocol[_CadItemCo]"],
    },
  });
  assert.equal(
    (checkedCaller.match(/from typing import TypeVar\n/g) ?? []).length,
    0
  );
  assert.equal(
    (checkedCaller.match(/from typing import TypeVar as _CAD_TYPEVAR/g) ?? [])
      .length,
    1
  );
  assert.doesNotMatch(checkedCaller, /class CadContext|class _CadQueryContext/);
  await admission.check(admission.prepare(native.admissionCode));
  assert.deepEqual(runRuntimeSemantics(code), {
    sameObject: true,
    errors: [
      "invalid failed; inspect the document for partial changes",
      "invalid failed; inspect the document for partial changes",
    ],
    typeChecking: null,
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

  for (const {
    document,
    pinType,
    pinDataFile,
    versionDataFile,
    versionNumber,
  } of [
    {
      document: { name: "Fixture", creationId: "offline", fileId: "file-id" },
      pinType: "_CadPinFileIdDocument",
      pinDataFile: "_CadPinFileDataFile | None",
      versionDataFile: null,
      versionNumber: null,
    },
    {
      document: {
        name: "Fixture",
        creationId: "offline",
        fileId: "file-id",
        version: 4,
      },
      pinType: "_CadPinVersionDocument",
      pinDataFile: null,
      versionDataFile: "_CadPinVersionDataFile | None",
      versionNumber: "int",
    },
  ]) {
    const prepared = prepare(document, typingSources);
    const code = prepared.request.code;
    const typeCheckPrelude = prepared.request.typeCheckPrelude;
    assert.ok(typeCheckPrelude);
    assert.doesNotMatch(
      code,
      /TYPE_CHECKING|TypeVar as _CAD_TYPEVAR|_CadPinDocumentT =/
    );
    const native = preparePinnedPython(
      code,
      prepared.request.document,
      prepared.request.resultMode,
      prepared.request.activateDocument,
      prepared.request.documentBinding,
      typeCheckPrelude
    );
    assert.doesNotMatch(
      native.code,
      /TYPE_CHECKING|TypeVar as _CAD_TYPEVAR|_CadPinDocumentT =/
    );
    const checkedCaller = callerFromNative(native.admissionCode);
    const interiors = inspectTypeVarInteriors(checkedCaller);
    assert.deepEqual(interiors, {
      ...expectedTypeVarInteriors,
      fileIdDataFileReturn: pinDataFile,
      versionDataFileReturn: versionDataFile,
      versionDataFileVersionNumber: versionNumber,
    });
    assert.equal(interiors.fileDataFileHasVersionNumber, false);
    if (pinType === "_CadPinFileIdDocument")
      assert.doesNotMatch(checkedCaller, /versionNumber/);
    assert.match(code, new RegExp(`cast\\("${pinType}", object\\(\\)\\)`));
    assert.equal(
      (checkedCaller.match(/from typing import TypeVar\n/g) ?? []).length,
      0
    );
    assert.equal(
      (checkedCaller.match(/from typing import TypeVar as _CAD_TYPEVAR/g) ?? [])
        .length,
      1
    );
    assert.doesNotMatch(
      checkedCaller,
      /class CadContext|class _CadQueryContext/
    );
    await admission.check(admission.prepare(native.admissionCode));
    assert.deepEqual(runRuntimeSemantics(code), {
      sameObject: true,
      errors: [
        "invalid failed; inspect the document for partial changes",
        "invalid failed; inspect the document for partial changes",
      ],
      typeChecking: null,
    });
  }
});
