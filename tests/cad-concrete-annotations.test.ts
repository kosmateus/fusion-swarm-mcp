import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import test from "node:test";
import { createCadRuntime, type CadMethodModule } from "../src/cad";
import type { DocumentPin } from "../src/contracts";
import { createPythonAdmission } from "../src/python";

const sourceRoot = resolve(__dirname, "../..");
const extractor = resolve(sourceRoot, "src/cad/payload_definitions.py");
const canonicalSource = readFileSync(
  resolve(sourceRoot, "src/cad/methods/shared/entity-context.py"),
  "utf8"
);
const sharedDocumentSource = readFileSync(
  resolve(sourceRoot, "src/cad/methods/shared/document.py"),
  "utf8"
);

const extract = (
  annotationBindings: readonly object[],
  source = canonicalSource,
  symbol = "_cad_unique",
  filename = "src/cad/methods/shared/entity-context.py"
) =>
  spawnSync("python3", ["-I", "-S", "-B", extractor], {
    input: JSON.stringify({
      definitions: [
        {
          id: "unique",
          filename,
          symbol,
          source,
          annotationBindings,
        },
      ],
    }),
    encoding: "utf8",
  });

test("concrete unbound annotations prepare only the body helper with its real behavior", () => {
  const result = extract([
    {
      symbol: "_CadItem",
      replacement: "adsk.fusion.BRepBody",
      kind: "concrete",
    },
  ]);

  assert.equal(result.status, 0, result.stderr);
  const units: unknown = JSON.parse(result.stdout);
  assert.ok(Array.isArray(units));
  assert.equal(units.length, 1);
  assert.equal(units[0].id, "unique");
  const helper = units[0].source as string;
  assert.doesNotMatch(helper, /\b(?:TypeVar|Generic|_CadItem)\b/);
  assert.match(helper, /entities: 'list\[adsk\.fusion\.BRepBody\]'/);
  assert.match(helper, /-> 'adsk\.fusion\.BRepBody'/);
  assert.equal(helper.match(/^\s*(?:import|from)\s+/gm)?.length ?? 0, 0);

  const probe = `${helper}
def _cad_concrete_annotation_probe():
    assert _cad_unique([1, 1], 'one') == 1
    for values, expected in (
            ([], 'empty: expected one match, found 0'),
            ([1, 2], 'ambiguous: expected one match, found 2')):
        try:
            _cad_unique(values, expected.split(':')[0])
        except ValueError as error:
            assert str(error) == expected
        else:
            raise AssertionError('expected _cad_unique to reject the input')
    print('concrete annotation helper passed')
_cad_concrete_annotation_probe()
`;
  const execution = spawnSync("python3", ["-I", "-S", "-B", "-c", probe], {
    encoding: "utf8",
  });
  assert.equal(execution.status, 0, execution.stderr);
  assert.equal(execution.stdout.trim(), "concrete annotation helper passed");
});

test("bounded concrete annotations omit Protocol types and retain strict SDK checks", async () => {
  const source = `
from typing import Protocol, TypeVar
class _CadDocument(Protocol):
    @property
    def name(self) -> str: ...
    @property
    def creationId(self) -> str: ...
    @property
    def allDocumentReferences(self) -> object: ...
_CadDocumentT = TypeVar("_CadDocumentT", bound=_CadDocument, covariant=True)
def _cad_unique(
    documents: "list[_CadDocumentT]", name: str, creation_id: str
) -> "_CadDocumentT":
    matches: list[_CadDocumentT] = []
    for document in documents:
        if document.name != name:
            continue
        document.allDocumentReferences
        matches.append(document)
    if len(matches) != 1:
        raise ValueError("expected one match")
    document = matches[0]
    if document.creationId != creation_id:
        raise ValueError("creationId mismatch")
    return document
`;
  const result = extract(
    [
      {
        symbol: "_CadDocumentT",
        replacement: "adsk.core.Document",
        kind: "concreteBound",
      },
    ],
    source
  );
  assert.equal(result.status, 0, result.stderr);
  const units: unknown = JSON.parse(result.stdout);
  assert.ok(Array.isArray(units));
  assert.equal(units.length, 1);
  const helper = units[0].source as string;
  assert.doesNotMatch(helper, /\b(?:Protocol|TypeVar|_CadDocument)\b/);
  assert.match(helper, /documents: 'list\[adsk\.core\.Document\]'/);
  assert.match(helper, /-> 'adsk\.core\.Document'/);
  assert.match(helper, /document\.allDocumentReferences/);
  assert.match(helper, /document\.creationId/);

  const admission = createPythonAdmission({
    typingRoot: resolve(sourceRoot, "runtime/python/typing"),
  });
  const valid = await admission.check(
    admission.prepare(`import adsk.core\n${helper}`)
  );
  assert.equal(valid.report.status, "passed");
  assert.deepEqual(valid.report.diagnostics, []);

  const sharedTarget = extract(
    [
      {
        symbol: "_CadPinApplicationT",
        replacement: "adsk.core.Document",
        kind: "concreteBound",
      },
    ],
    sharedDocumentSource,
    "_cad_document_target_identity",
    "src/cad/methods/shared/document.py"
  );
  assert.equal(sharedTarget.status, 0, sharedTarget.stderr);
  const sharedUnits: unknown = JSON.parse(sharedTarget.stdout);
  assert.ok(Array.isArray(sharedUnits));
  const sharedHelper = sharedUnits[0].source as string;
  assert.doesNotMatch(sharedHelper, /_CadPinApplicationT/);
  assert.match(sharedHelper, /-> 'adsk\.core\.Document'/);
  assert.match(sharedHelper, /document\.allDocumentReferences/);
  const bodyCheck = spawnSync(
    "python3",
    [
      "-I",
      "-S",
      "-B",
      "-c",
      `
import ast, json, sys
source = json.load(sys.stdin)
class EraseAnnotations(ast.NodeTransformer):
    def visit_arg(self, node):
        node.annotation = None
        return node
    def visit_FunctionDef(self, node):
        node.returns = None
        return self.generic_visit(node)
    def visit_AnnAssign(self, node):
        return ast.Assign(targets=[node.target], value=node.value)
def body(code):
    tree = ast.parse(code)
    function = next(
        node for node in tree.body
        if isinstance(node, ast.FunctionDef)
        and node.name == "_cad_document_target_identity"
    )
    return ast.dump(EraseAnnotations().visit(function), include_attributes=False)
assert body(source["canonical"]) == body(source["prepared"])
`,
    ],
    {
      encoding: "utf8",
      input: JSON.stringify({
        canonical: sharedDocumentSource,
        prepared: sharedHelper,
      }),
    }
  );
  assert.equal(bodyCheck.status, 0, bodyCheck.stderr);
  const sharedChecked = await admission.check(
    admission.prepare(`import adsk.core\n${sharedHelper}`)
  );
  assert.equal(
    sharedChecked.report.status,
    "passed",
    JSON.stringify(sharedChecked.report, null, 2)
  );
  assert.deepEqual(sharedChecked.report.diagnostics, []);

  const invalid = extract(
    [
      {
        symbol: "_CadDocumentT",
        replacement: "adsk.core.Application",
        kind: "concreteBound",
      },
    ],
    source
  );
  assert.equal(invalid.status, 0, invalid.stderr);
  const invalidUnits: unknown = JSON.parse(invalid.stdout);
  assert.ok(Array.isArray(invalidUnits));
  await assert.rejects(
    admission.check(
      admission.prepare(`import adsk.core\n${invalidUnits[0].source as string}`)
    ),
    (error: unknown) =>
      error instanceof Error && error.message.includes("rejected")
  );
});

test("the registered concrete helper is selected and admitted as a body-only payload", async () => {
  const method: CadMethodModule = {
    operation: "cad.concrete-annotation-probe",
    roots: ["_cad_unique"],
    conditions: {},
    definitions: [
      {
        symbol: "_cad_unique",
        sourceId: "unique",
        dependencies: [{ symbol: "adsk" }],
      },
      {
        symbol: "adsk",
        sourceId: "adsk-fusion",
        dependencies: [],
      },
    ],
    sources: [
      {
        id: "unique",
        filename: "src/cad/methods/shared/entity-context.py",
        symbol: "_cad_unique",
        annotationBindings: [
          {
            symbol: "_CadItem",
            replacement: "adsk.fusion.BRepBody",
            kind: "concrete",
          },
        ],
      },
      {
        id: "adsk-fusion",
        filename: "src/cad/methods/shared/entity-context.py",
        symbol: "adsk",
        importName: "adsk.fusion",
      },
    ],
    buildWrapper: () => `empty: list[adsk.fusion.BRepBody] = []
try:
    _cad_unique(empty, 'empty')
except ValueError as error:
    assert str(error) == 'empty: expected one match, found 0'
else:
    raise AssertionError('expected _cad_unique to reject the empty input')
print('concrete annotation helper passed')
`,
  };
  const pin: DocumentPin = {
    name: "Concrete annotation probe",
    creationId: "concrete-annotation-probe",
  };
  const prepared = createCadRuntime({
    sourceRoot,
    methods: [method],
  }).prepare({
    operation: method.operation,
    data: {},
    document: pin,
    requestId: "concrete-annotation-probe",
  });
  assert.equal(prepared.artifact.units.length, 3);
  assert.equal(
    prepared.artifact.units[0]?.filename,
    "src/cad/methods/shared/entity-context.py#adsk-fusion"
  );
  assert.equal(
    prepared.artifact.units[1]?.filename,
    "src/cad/methods/shared/entity-context.py#unique"
  );
  assert.doesNotMatch(
    prepared.request.code,
    /\b(?:TypeVar|Generic|_CadItem)\b/
  );
  assert.match(
    prepared.request.code,
    /entities: 'list\[adsk\.fusion\.BRepBody\]'/
  );
  assert.deepEqual(
    prepared.request.code.match(/^\s*(?:import|from)\s+[^\n]+/gm) ?? [],
    ["import adsk.fusion"]
  );

  const admission = createPythonAdmission({
    typingRoot: resolve(sourceRoot, "runtime/python/typing"),
  });
  await admission.check(admission.prepare(prepared.request.code));
});

test("concrete annotation plans reject invalid type expressions and noncanonical TypeVars", () => {
  const cases = [
    {
      plan: [{ symbol: "_CadItem", replacement: "adsk.fusion.BRepBody" }],
    },
    {
      plan: [
        { symbol: "_CadItem", replacement: "factory()", kind: "concrete" },
      ],
    },
    {
      plan: [
        { symbol: "_CadItem", replacement: "list[int]", kind: "concrete" },
      ],
    },
    {
      plan: [
        { symbol: "_CadItem", replacement: "int | str", kind: "concrete" },
      ],
    },
    {
      plan: [
        { symbol: "_CadItem", replacement: "adsk._CadItem", kind: "concrete" },
      ],
    },
    {
      plan: [
        {
          symbol: "_CadItem",
          replacement: "adsk.fusion.BRepBody",
          kind: "unknown",
        },
      ],
    },
    {
      plan: [
        {
          symbol: "_CadItem",
          replacement: "adsk.fusion.BRepBody",
          kind: "concrete",
          unexpected: true,
        },
      ],
    },
    {
      plan: [
        {
          symbol: "Missing",
          replacement: "adsk.fusion.BRepBody",
          kind: "concrete",
        },
      ],
    },
    {
      plan: [
        {
          symbol: "_CadItem",
          replacement: "adsk.fusion.BRepBody",
          kind: "concrete",
        },
        {
          symbol: "_CadItem",
          replacement: "adsk.fusion.BRepBody",
          kind: "concrete",
        },
      ],
    },
    {
      plan: [
        {
          symbol: "_CadItem",
          replacement: "adsk.fusion.BRepBody",
          kind: "concrete",
        },
      ],
      source: canonicalSource.replace(
        '_CadItem = TypeVar("_CadItem")',
        '_CadItem = TypeVar("_CadItem", bound=adsk.fusion.BRepBody)'
      ),
    },
    {
      plan: [
        {
          symbol: "_CadItem",
          replacement: "adsk.fusion.BRepBody",
          kind: "concreteBound",
        },
      ],
    },
    {
      plan: [
        {
          symbol: "_CadItem",
          replacement: "adsk.fusion.BRepBody",
          kind: "concreteBound",
        },
      ],
      source: canonicalSource.replace(
        '_CadItem = TypeVar("_CadItem")',
        '_CadItem = TypeVar("_CadItem", bound=_MissingProtocol)'
      ),
    },
    {
      plan: [
        {
          symbol: "_CadItem",
          replacement: "adsk.fusion.BRepBody",
          kind: "concreteBound",
        },
      ],
      source: canonicalSource.replace(
        '_CadItem = TypeVar("_CadItem")',
        '_CadItem = TypeVar("_CadItem", bound=list[int])'
      ),
    },
    {
      plan: [
        {
          symbol: "_CadItem",
          replacement: "adsk.fusion.BRepBody | None",
          kind: "concreteBound",
        },
      ],
    },
    {
      plan: [
        {
          symbol: "_CadItem",
          replacement: "adsk.fusion.BRepBody",
          kind: "concreteBound",
        },
      ],
      source: canonicalSource.replace(
        "from typing import TYPE_CHECKING, Literal, Protocol, TypeAlias, TypeVar,",
        "from typing import TYPE_CHECKING, Literal, Protocol, TypeAlias,"
      ),
    },
    {
      plan: [
        {
          symbol: "_CadItem",
          replacement: "adsk.fusion.BRepBody",
          kind: "concreteBound",
        },
      ],
      source: canonicalSource.replace(
        '_CadItem = TypeVar("_CadItem")',
        'def _declare_typevar():\n    _CadItem = TypeVar("_CadItem", bound=object)'
      ),
    },
    {
      plan: [
        {
          symbol: "_CadItem",
          replacement: "adsk.fusion.BRepBody",
          kind: "concrete",
        },
      ],
      source: canonicalSource.replace(
        '_CadItem = TypeVar("_CadItem")',
        '_CadItem = TypeVar("_CadItem", int, str)'
      ),
    },
    {
      plan: [
        {
          symbol: "_CadItem",
          replacement: "adsk.fusion.BRepBody",
          kind: "concrete",
        },
      ],
      source: canonicalSource.replace(
        '_CadItem = TypeVar("_CadItem")',
        '_CadItem = TypeVar("_CadItem", covariant=True)'
      ),
    },
    {
      plan: [
        {
          symbol: "_CadItem",
          replacement: "adsk.fusion.BRepBody",
          kind: "concrete",
        },
      ],
      source: canonicalSource.replace(
        '_CadItem = TypeVar("_CadItem")',
        '_CadItem = TypeVar("_CadItem", default=object)'
      ),
    },
    {
      plan: [
        {
          symbol: "_CadItem",
          replacement: "adsk.fusion.BRepBody",
          kind: "concrete",
        },
      ],
      source: canonicalSource.replace(
        '_CadItem = TypeVar("_CadItem")',
        "_CadItem = object()"
      ),
    },
    {
      plan: [
        {
          symbol: "_CadItem",
          replacement: "adsk.fusion.BRepBody",
          kind: "concrete",
        },
      ],
      source: canonicalSource.replace(
        '_CadItem = TypeVar("_CadItem")',
        'def _declare_typevar():\n    _CadItem = TypeVar("_CadItem")'
      ),
    },
    {
      plan: [
        {
          symbol: "_CadItem",
          replacement: "adsk.fusion.BRepBody",
          kind: "concrete",
        },
      ],
      source: canonicalSource.replace(
        '_CadItem = TypeVar("_CadItem")',
        '_CadItem = TypeVar("_CadItem")\n_CadItem = TypeVar("_CadItem")'
      ),
    },
    {
      plan: [
        {
          symbol: "_CadItem",
          replacement: "adsk.fusion.BRepBody",
          kind: "concrete",
        },
      ],
      source: canonicalSource.replace(
        "from typing import TYPE_CHECKING, Literal, Protocol, TypeAlias, TypeVar,",
        "from typing import TYPE_CHECKING, Literal, Protocol, TypeAlias,"
      ),
    },
    {
      plan: [
        {
          symbol: "_CadItem",
          replacement: "adsk.fusion.BRepBody",
          kind: "concrete",
        },
      ],
      source: canonicalSource.replace(
        "def _cad_unique(entities:",
        "@staticmethod\ndef _cad_unique(entities:"
      ),
    },
    {
      plan: [
        {
          symbol: "_CadItem",
          replacement: "adsk.fusion.BRepBody",
          kind: "concrete",
        },
      ],
      source: canonicalSource.replace(
        "    unique: list[_CadItem] = []",
        "    def nested():\n        return None\n    unique: list[_CadItem] = []"
      ),
    },
    {
      plan: [
        {
          symbol: "_CadItem",
          replacement: "adsk.fusion.BRepBody",
          kind: "concrete",
        },
      ],
      source: canonicalSource.replace(
        "    unique: list[_CadItem] = []",
        "    _CadItem = None\n    unique: list[_CadItem] = []"
      ),
    },
    {
      plan: [
        {
          symbol: "_CadItem",
          replacement: "adsk.fusion.BRepBody",
          kind: "concrete",
        },
      ],
      source: canonicalSource
        .replaceAll("list[_CadItem]", "list[int]")
        .replace("-> '_CadItem':", "-> 'int':"),
    },
  ];
  for (const [index, { plan, source }] of cases.entries()) {
    const result = extract(plan, source);
    assert.notEqual(result.status, 0, `negative plan ${index} was accepted`);
    assert.match(result.stderr, /ValueError/, `negative plan ${index}`);
  }
});

test("the original bound-only annotation binding remains supported", () => {
  const boundSource = canonicalSource.replace(
    '_CadItem = TypeVar("_CadItem")',
    '_CadItem = TypeVar("_CadItem", bound=object)'
  );
  const result = extract(
    [{ symbol: "_CadItem", replacement: "object" }],
    boundSource
  );
  assert.equal(result.status, 0, result.stderr);
  const units: unknown = JSON.parse(result.stdout);
  assert.ok(Array.isArray(units));
  assert.equal(units.length, 1);
  assert.doesNotMatch(units[0].source, /\b_CadItem\b/);
  assert.match(units[0].source, /entities: 'list\[object\]'/);
  assert.match(units[0].source, /-> 'object'/);
});
