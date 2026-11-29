import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { resolve } from "node:path";
import test from "node:test";
import { createCadRuntime } from "../src/cad";
import {
  cadDocumentDefinitions,
  cadDocumentSources,
  cadDocumentTypingSources,
} from "../src/cad/methods/shared/document";
import { loadCadSourceDefinitions } from "../src/cad/source-registry";
import type { CadMethodModule, CadSourceReference } from "../src/cad/types";

const sourceRoot = resolve(__dirname, "../..");
const extractor = resolve(sourceRoot, "src/cad/payload_definitions.py");
const castBinding = {
  module: "typing",
  member: "cast",
  localName: "_cad_document_cast",
  globalName: "cast",
};
const fusionBinding = {
  module: "adsk.fusion",
  localName: "adsk",
  globalName: "adsk",
};
const project = (
  source: string,
  wrapperSource: string,
  importBindings: CadSourceReference["importBindings"] = [castBinding]
) =>
  spawnSync("python3", ["-I", "-S", "-B", extractor], {
    input: JSON.stringify({
      definitions: [
        { id: "fixture", symbol: "helper", source, importBindings },
      ],
      wrapperSource,
    }),
    encoding: "utf8",
  });

test("explicit import binding removes only declared imports in the actual prepared caller", () => {
  const symbols = ["_cad_document_pin_names", "_cad_document_design"];
  const sources = cadDocumentSources
    .filter(({ symbol }) => symbols.includes(symbol))
    .map((reference) => ({
      ...reference,
      importBindings:
        reference.symbol === "_cad_document_design"
          ? [fusionBinding, castBinding]
          : [castBinding],
    }));
  const method: CadMethodModule = {
    operation: "fixture.import-bindings",
    roots: symbols,
    conditions: {},
    definitions: cadDocumentDefinitions.filter(({ symbol }) =>
      symbols.includes(symbol)
    ),
    sources,
    typingSources: cadDocumentTypingSources,
    buildWrapper: () => `
import adsk.fusion
from typing import cast

def run() -> None:
    _cad_document_pin_names({"name": "owned", "creationId": "fixture"})
`,
  };
  const prepared = createCadRuntime({ sourceRoot, methods: [method] }).prepare({
    operation: method.operation,
    document: { name: "owned", creationId: "fixture" },
    data: {},
  });
  assert.doesNotMatch(
    prepared.request.code,
    /import cast as _cad_document_cast/
  );
  assert.doesNotMatch(prepared.request.code, /\n +import adsk\.fusion\n/);
  assert.doesNotMatch(prepared.request.code, /_cad_document_cast\(/);
  assert.match(prepared.request.code, /products = cast\(/);
  assert.match(
    prepared.request.code,
    /getattr\(adsk\.fusion\.Design, 'cast'\)/
  );
  const inspection = spawnSync(
    "python3",
    [
      "-I",
      "-S",
      "-B",
      "-c",
      `import ast
tree = ast.parse(${JSON.stringify(prepared.request.code)})
for function in (n for n in tree.body if isinstance(n, ast.FunctionDef)):
    assert not any(isinstance(n, (ast.Import, ast.ImportFrom)) for n in ast.walk(function))
`,
    ],
    { encoding: "utf8" }
  );
  assert.equal(inspection.status, 0, inspection.stderr);
  // No opt-in means no projection: canonical standalone behavior is unchanged.
  const original = loadCadSourceDefinitions(
    sourceRoot,
    cadDocumentSources.filter(({ symbol }) => symbols.includes(symbol))
  )
    .map(({ source }) => source)
    .join("\n");
  assert.match(original, /from typing import cast as _cad_document_cast/);
  assert.match(original, / {4}import adsk\.fusion/);
});

test("bound imports retain real behavior and preserve unrelated imports", () => {
  const result = project(
    `def helper(value):
    from typing import cast as _cad_document_cast
    import math
    return _cad_document_cast(float, math.sqrt(value))
`,
    "from typing import cast\n"
  );
  assert.equal(result.status, 0, result.stderr);
  const units: { source: string }[] = JSON.parse(result.stdout);
  const source = units[0]!.source;
  assert.doesNotMatch(source, /import cast/);
  assert.match(source, /import math/);
  const execution = spawnSync(
    "python3",
    [
      "-I",
      "-S",
      "-B",
      "-c",
      `from typing import cast\n${source}\nassert helper(9) == 3`,
    ],
    { encoding: "utf8" }
  );
  assert.equal(execution.status, 0, execution.stderr);
});

test("projected canonical helpers preserve historical pin and Design guard results", () => {
  const references = cadDocumentSources.filter(({ symbol }) =>
    ["_cad_document_pin_names", "_cad_document_design"].includes(symbol)
  );
  const globals = "import adsk.fusion\nfrom typing import cast\n";
  const original = loadCadSourceDefinitions(sourceRoot, references);
  const projected = loadCadSourceDefinitions(
    sourceRoot,
    references.map((reference) => ({
      ...reference,
      importBindings:
        reference.symbol === "_cad_document_design"
          ? [fusionBinding, castBinding]
          : [castBinding],
    })),
    globals
  );
  const execution = spawnSync(
    "python3",
    [
      "-I",
      "-S",
      "-B",
      "-c",
      `import sys, types
fusion = types.ModuleType("adsk.fusion")
fusion.Design = types.SimpleNamespace(cast=lambda value: value)
adsk = types.ModuleType("adsk")
adsk.fusion = fusion
sys.modules.update({"adsk": adsk, "adsk.fusion": fusion})
results = []
for source in ${JSON.stringify([original, projected].map((units) => globals + units.map(({ source }) => source).join("\n")))}:
    namespace = {}
    exec(source, namespace)
    outcomes = []
    for pin in (None, [], {}, {"name": "", "creationId": "x"}, {"name": "ok", "creationId": "-bad"},
                {"name": "ok", "creationId": "bad id"}, {"name": "ok", "creationId": "valid"}):
        try:
            outcomes.append(namespace["_cad_document_pin_names"](pin))
        except ValueError as error:
            outcomes.append(str(error))
    for product in (object(), None):
        doc = types.SimpleNamespace(name="owned", products=types.SimpleNamespace(itemByProductType=lambda kind: product))
        try:
            assert namespace["_cad_document_design"](doc) is product
            outcomes.append("same Design object")
        except ValueError as error:
            outcomes.append(str(error))
    results.append(outcomes)
assert results[0] == results[1], results
`,
    ],
    { encoding: "utf8" }
  );
  assert.equal(execution.status, 0, execution.stderr);
});

test("import binding rejects missing, conditional and conflicting global providers", () => {
  const source = `def helper(value):
    from typing import cast as _cad_document_cast
    return _cad_document_cast(int, value)
`;
  for (const wrapper of [
    "",
    "if True:\n    from typing import cast\n",
    "from typing import Any as cast\n",
    "from typing import cast\ncast = None\n",
    "from typing import cast\nif True:\n    from typing import Any as cast\n",
    "from typing import cast\ndef mutate():\n    global cast\n    cast = None\n",
    "helper(1)\nfrom typing import cast\n",
    "def early(value=helper(1)):\n    pass\nfrom typing import cast\n",
    "from typing import cast\ntry:\n    pass\nexcept Exception as cast:\n    pass\n",
    "from typing import cast\nmutate = globals\n",
  ]) {
    assert.notEqual(project(source, wrapper).status, 0, wrapper);
  }
});

test("import binding rejects rebinding, nested scopes and dynamic name access", () => {
  const cases = [
    `def helper(cast):
    from typing import cast as _cad_document_cast
    return _cad_document_cast(int, 1)
`,
    `def helper():
    from typing import cast as _cad_document_cast
    _cad_document_cast = str
    return _cad_document_cast(1)
`,
    `def helper():
    if True:
        from typing import cast as _cad_document_cast
    return _cad_document_cast(int, 1)
`,
    `def helper():
    from typing import cast as _cad_document_cast
    def nested():
        return _cad_document_cast(int, 1)
    return nested()
`,
    `def helper():
    from typing import cast as _cad_document_cast
    return locals()
`,
    `def helper():
    from typing import cast as _cad_document_cast
    return vars()
`,
    `def helper():
    from typing import cast as _cad_document_cast
    from builtins import vars as scope
    return scope()
`,
    `def helper():
    from typing import cast as _cad_document_cast
    import builtins as scope
    return scope.vars()
`,
    `def helper():
    from typing import cast as _cad_document_cast
    return __builtins__["vars"]()
`,
    `def helper():
    from typing import cast as _cad_document_cast
    return [_cad_document_cast for _cad_document_cast in [1]]
`,
  ];
  for (const source of cases) {
    assert.notEqual(
      project(source, "from typing import cast\n").status,
      0,
      source
    );
  }
});

test("dotted module binding distinguishes the root package from an aliased submodule", () => {
  const source = `def helper():
    import adsk.fusion
    return adsk.fusion.Design
`;
  assert.equal(
    project(source, "import adsk.core\nimport adsk.fusion\n", [fusionBinding])
      .status,
    0
  );
  assert.notEqual(
    project(source, "import adsk.fusion as adsk\n", [fusionBinding]).status,
    0
  );
});

test("import binding refuses composition with type-only projections", () => {
  const result = spawnSync("python3", ["-I", "-S", "-B", extractor], {
    input: JSON.stringify({
      definitions: [
        {
          id: "fixture",
          symbol: "helper",
          source:
            "def helper(value):\n    from typing import cast as _cad_document_cast\n    return _cad_document_cast(int, value)\n",
          typeOnly: true,
          importBindings: [castBinding],
        },
      ],
      wrapperSource: "from typing import cast\n",
    }),
    encoding: "utf8",
  });
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /unprojected runtime function/);
});
