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

const extract = (
  annotationBindings: readonly object[],
  source = canonicalSource
) =>
  spawnSync("python3", ["-I", "-S", "-B", extractor], {
    input: JSON.stringify({
      definitions: [
        {
          id: "unique",
          filename: "src/cad/methods/shared/entity-context.py",
          symbol: "_cad_unique",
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
        '_CadItem = _CAD_TYPEVAR("_CadItem")',
        '_CadItem = _CAD_TYPEVAR("_CadItem", bound=adsk.fusion.BRepBody)'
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
        '_CadItem = _CAD_TYPEVAR("_CadItem")',
        '_CadItem = _CAD_TYPEVAR("_CadItem", int, str)'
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
        '_CadItem = _CAD_TYPEVAR("_CadItem")',
        '_CadItem = _CAD_TYPEVAR("_CadItem", covariant=True)'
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
        '_CadItem = _CAD_TYPEVAR("_CadItem")',
        '_CadItem = _CAD_TYPEVAR("_CadItem", default=object)'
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
        '_CadItem = _CAD_TYPEVAR("_CadItem")',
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
        '_CadItem = _CAD_TYPEVAR("_CadItem")',
        'def _declare_typevar():\n    _CadItem = _CAD_TYPEVAR("_CadItem")'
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
        '_CadItem = _CAD_TYPEVAR("_CadItem")',
        '_CadItem = _CAD_TYPEVAR("_CadItem")\n_CadItem = _CAD_TYPEVAR("_CadItem")'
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
        "from typing import TYPE_CHECKING, Literal, Protocol, TypeAlias, TypeVar as _CAD_TYPEVAR,",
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
    '_CadItem = _CAD_TYPEVAR("_CadItem")',
    '_CadItem = _CAD_TYPEVAR("_CadItem", bound=object)'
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
