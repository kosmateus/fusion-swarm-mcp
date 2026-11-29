import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import path from "node:path";
import test from "node:test";
import { createCadRuntime } from "../src/cad";
import {
  cadDocumentPinDefinitions,
  cadDocumentPinPlan,
  cadDocumentPinSources,
  cadDocumentPinTypingSources,
  cadDocumentTypingSources,
} from "../src/cad/methods/shared/document";
import {
  cadStyleListDefinitions,
  cadStyleListSources,
  cadStyleListTypingSources,
} from "../src/cad/methods/shared/style-list";
import type { CadMethodModule } from "../src/cad/types";
import type { JsonValue } from "../src/contracts";
import { createPythonAdmission } from "../src/python";

const sourceRoot = path.resolve(__dirname, "../..");

const objectInput = (
  data: JsonValue
): { readonly [key: string]: JsonValue } => {
  if (data !== null && typeof data === "object" && !Array.isArray(data)) {
    return data as { readonly [key: string]: JsonValue };
  }
  return {};
};

const fixtureMethod = (kind: "appearance" | "material"): CadMethodModule => ({
  operation: `fixture.${kind}-list`,
  roots: ({ data }) => {
    const input = objectInput(data);
    const search = input["search"];
    return [
      typeof search === "string" && search.length > 0
        ? "_cad_style_search_items"
        : "_cad_style_items",
      "_cad_style_items",
      "_cad_style_list_result",
      ...(typeof input["library"] === "string"
        ? ["_cad_style_library_source"]
        : []),
    ];
  },
  conditions: {},
  definitions: cadStyleListDefinitions,
  sources: cadStyleListSources,
  typingSources: [...cadDocumentPinTypingSources, ...cadStyleListTypingSources],
  buildWrapper: ({ data }) => {
    const input = objectInput(data);
    const search = input["search"];
    const library = input["library"];
    const items =
      typeof search === "string" && search.length > 0
        ? `_cad_style_search_items(collection, ${JSON.stringify(search)})`
        : "_cad_style_items(collection)";
    const resultLibrary =
      typeof library === "string" ? JSON.stringify(library) : "None";
    const selectedLibrary =
      typeof library === "string"
        ? `_cad_style_library_source(libraries, ${JSON.stringify(library)})`
        : "None";
    return [
      "import json",
      "if TYPE_CHECKING:",
      "    from typing import cast as _style_cast",
      "    collection = _style_cast(_CadStyleCollection, None)",
      "    libraries = _style_cast(_CadStyleCollection, None)",
      `items = ${items}`,
      `selected_library = ${selectedLibrary}`,
      "loaded_libraries = _cad_style_items(libraries)",
      `print(json.dumps(_cad_style_list_result(items, ${resultLibrary}, loaded_libraries, ${JSON.stringify(kind)})))`,
      "",
    ].join("\n");
  },
});

const runtimeFor = (kind: "appearance" | "material") =>
  createCadRuntime({
    sourceRoot,
    methods: [fixtureMethod(kind)],
  });

const liveFixturePin = {
  name: "Style-list live fixture",
  creationId: "style-list-live-fixture",
};

const liveFixtureMethod = (
  kind: "appearance" | "material",
  scope: "design" | "library",
  search?: string
): CadMethodModule => {
  const pinPlan = cadDocumentPinPlan(liveFixturePin, { narrowNameCID: true });
  const data = {
    ...(scope === "library" ? { library: "library-exact" } : {}),
    ...(search ? { search } : {}),
  };
  const property = kind === "appearance" ? "appearances" : "materials";

  return {
    operation: `fixture.${kind}-list-${scope}`,
    roots: () => [
      ...pinPlan.roots,
      ...(scope === "design" ? ["_cad_document_design"] : []),
      ...(scope === "library" ? ["_cad_style_library_source"] : []),
      ...(search ? ["_cad_style_search_items"] : ["_cad_style_items"]),
      "_cad_style_items",
      "_cad_style_list_result",
    ],
    conditions: () => pinPlan.conditions,
    definitions: [...cadDocumentPinDefinitions, ...cadStyleListDefinitions],
    sources: [...cadDocumentPinSources, ...cadStyleListSources],
    typingSources: [
      ...(scope === "design"
        ? cadDocumentTypingSources
        : cadDocumentPinTypingSources),
      ...cadStyleListTypingSources,
    ],
    buildWrapper: ({ document }) => {
      const encoded = JSON.stringify(JSON.stringify({ data, document }));
      const collection =
        scope === "library"
          ? [
              `selected_library = _cad_style_library_source(libraries, "library-exact")`,
              `collection = _cad_document_cast("_CadStyleCollection", getattr(selected_library, ${JSON.stringify(property)}))`,
            ]
          : [
              `design = _cad_document_design(doc)`,
              `collection = _cad_document_cast("_CadStyleCollection", getattr(design, ${JSON.stringify(property)}))`,
            ];
      const items =
        typeof data.search === "string"
          ? `_cad_style_search_items(collection, ${JSON.stringify(data.search)})`
          : "_cad_style_items(collection)";
      const resultLibrary =
        typeof data.library === "string"
          ? JSON.stringify(data.library)
          : "None";
      return [
        "import adsk.core",
        "import json",
        `request = _cad_document_cast("dict[str, object]", json.loads(${encoded}))`,
        "application = adsk.core.Application.get()",
        ...pinPlan.selectionLines({
          app: "application",
          pin: 'request["document"]',
        }),
        'libraries = _cad_document_cast("_CadStyleCollection", application.materialLibraries)',
        ...collection,
        `items = ${items}`,
        "loaded_libraries = _cad_style_items(libraries)",
        `print(json.dumps(_cad_style_list_result(items, ${resultLibrary}, loaded_libraries, ${JSON.stringify(kind)}), ensure_ascii=False))`,
        "",
      ].join("\n");
    },
  };
};

const prepareLiveFixture = (
  kind: "appearance" | "material",
  scope: "design" | "library",
  search?: string
) => {
  const method = liveFixtureMethod(kind, scope, search);
  return createCadRuntime({ sourceRoot, methods: [method] }).prepare({
    operation: method.operation,
    data: {
      ...(scope === "library" ? { library: "library-exact" } : {}),
      ...(search ? { search } : {}),
    },
    document: liveFixturePin,
  });
};

const prepare = (kind: "appearance" | "material", data: JsonValue) =>
  runtimeFor(kind).prepare({
    operation: `fixture.${kind}-list`,
    data,
    document: {
      name: "Style-list offline fixture",
      creationId: "style-list-offline-fixture",
    },
  });

const run = (
  source: string,
  styles: readonly { readonly id: string; readonly name: string }[],
  libraries: readonly { readonly id: string; readonly name: string }[]
) => {
  const fixture = JSON.stringify({ styles, libraries });
  const harness = String.raw`
import json
class Value:
    def __init__(self, row):
        self.id, self.name = row["id"], row["name"]
class Collection:
    def __init__(self, rows):
        self.values, self.count = [Value(row) for row in rows], len(rows)
    def item(self, index):
        return self.values[index]
fixture = json.loads(${JSON.stringify(fixture)})
namespace = {
    "collection": Collection(fixture["styles"]),
    "libraries": Collection(fixture["libraries"]),
}
exec(compile(${JSON.stringify(source)}, "<style-list-prepared>", "exec"), namespace)
if namespace["selected_library"] is not None:
    assert namespace["selected_library"].id == "library-exact"
`;
  return spawnSync("python3", ["-I", "-S", "-B", "-c", harness], {
    encoding: "utf8",
    timeout: 15_000,
    maxBuffer: 1024 * 1024,
  });
};

const runLivePayload = (
  code: string,
  scope: "design" | "library",
  styles: readonly { readonly id: string; readonly name: string }[],
  libraries: readonly { readonly id: string; readonly name: string }[]
) => {
  const fixture = JSON.stringify({
    scope,
    styles,
    libraries,
    document: liveFixturePin,
  });
  const harness = String.raw`
import json
import sys
import types

fixture = json.loads(${JSON.stringify(fixture)})

class Collection:
    def __init__(self, values):
        self.values, self.count = values, len(values)
    def item(self, index):
        return self.values[index]

class Style:
    def __init__(self, row):
        self.id, self.name = row["id"], row["name"]

class Library:
    def __init__(self, row):
        self.id, self.name = row["id"], row["name"]
        values = [Style(item) for item in fixture["styles"]]
        self.materials, self.appearances = Collection(values), Collection(values)

class Design:
    def __init__(self):
        values = [Style(item) for item in fixture["styles"]]
        self.materials, self.appearances = Collection(values), Collection(values)

design = Design()

class Products:
    def itemByProductType(self, product_type):
        return design if product_type == "DesignProductType" else None

class Document:
    def __init__(self):
        self.name = fixture["document"]["name"]
        self.creationId = fixture["document"]["creationId"]
        self.allDocumentReferences = types.SimpleNamespace(count=0)
        if fixture["scope"] == "design":
            self.products = Products()

document = Document()
libraries = Collection([Library(row) for row in fixture["libraries"]])
application = types.SimpleNamespace(
    documents=Collection([document]),
    materialLibraries=libraries,
)

class Application:
    @staticmethod
    def get():
        return application

class FusionDesign:
    @staticmethod
    def cast(value):
        return value if isinstance(value, Design) else None

adsk = types.ModuleType("adsk")
adsk.__path__ = []
core = types.ModuleType("adsk.core")
core.Application = Application
fusion = types.ModuleType("adsk.fusion")
fusion.Design = FusionDesign
adsk.core, adsk.fusion = core, fusion
sys.modules.update({"adsk": adsk, "adsk.core": core, "adsk.fusion": fusion})

exec(compile(${JSON.stringify(code)}, "<style-list-live-prepared>", "exec"), {})
`;
  return spawnSync("python3", ["-I", "-S", "-B", "-c", harness], {
    encoding: "utf8",
    timeout: 15_000,
    maxBuffer: 1024 * 1024,
  });
};

const styles = [
  { id: "style-straße", name: "Straße" },
  { id: "style-stal", name: "Stal nierdzewna" },
  { id: "style-pattern", name: "Pattern" },
];
const libraries = [
  { id: "library-exact", name: "Local materials" },
  { id: "library-other", name: "Other library" },
];

test("appearance and material list helpers preserve historical list results", () => {
  for (const kind of ["appearance", "material"] as const) {
    const prepared = prepare(kind, {});
    const result = run(prepared.request.code, styles, libraries);

    assert.equal(result.error, undefined, result.error?.message);
    assert.equal(result.status, 0, result.stdout + result.stderr);
    assert.deepEqual(JSON.parse(result.stdout), {
      kind,
      items: styles,
      library: null,
      libraries,
      affected: [],
      count: 0,
    });
  }
});

test("search uses Unicode casefold and preserves library metadata", () => {
  const prepared = prepare("material", { search: "STRASSE" });
  const result = run(prepared.request.code, styles, libraries);

  assert.equal(result.error, undefined, result.error?.message);
  assert.equal(result.status, 0, result.stdout + result.stderr);
  assert.deepEqual(JSON.parse(result.stdout), {
    kind: "material",
    items: [styles[0]],
    library: null,
    libraries,
    affected: [],
    count: 0,
  });
});

test("an explicit library resolves exactly one loaded ID", () => {
  const prepared = prepare("material", { library: "library-exact" });
  const result = run(prepared.request.code, styles, libraries);

  assert.equal(result.error, undefined, result.error?.message);
  assert.equal(result.status, 0, result.stdout + result.stderr);
  assert.deepEqual(JSON.parse(result.stdout), {
    kind: "material",
    items: styles,
    library: "library-exact",
    libraries,
    affected: [],
    count: 0,
  });
});

test("an explicit library rejects missing or ambiguous loaded IDs", () => {
  const prepared = prepare("material", { library: "library-exact" });
  const cases = [
    { candidates: [libraries[1]!], matches: 0 },
    {
      candidates: [...libraries, { ...libraries[0]! }],
      matches: 2,
    },
  ];

  for (const { candidates, matches } of cases) {
    const result = run(prepared.request.code, styles, candidates);
    assert.equal(result.error, undefined, result.error?.message);
    assert.notEqual(result.status, 0);
    assert.match(
      result.stderr,
      new RegExp(`Loaded library ID: expected one match, found ${matches}`)
    );
  }
});

test("prepared search and no-search payloads contain only selected helpers", () => {
  const noSearch = prepare("appearance", {});
  const search = prepare("material", { search: "Pattern" });
  const library = prepare("material", { library: "library-exact" });

  assert.match(noSearch.request.code, /def _cad_style_items\(/);
  assert.doesNotMatch(
    noSearch.request.code,
    /def _cad_style_search_items\(|\.casefold\(|def _cad_style_library_source\(/
  );
  assert.match(search.request.code, /def _cad_style_search_items\(/);
  assert.match(search.request.code, /\.casefold\(\)/);
  assert.doesNotMatch(search.request.code, /def _cad_style_library_source\(/);
  assert.match(library.request.code, /def _cad_style_library_source\(/);
  for (const source of [
    noSearch.request.code,
    search.request.code,
    library.request.code,
  ]) {
    assert.match(source, /def _cad_style_value\(/);
    assert.doesNotMatch(source, /def _cad_style_loaded_libraries\(/);
    assert.match(source, /loaded_libraries = _cad_style_items\(libraries\)/);
    assert.match(source, /def _cad_style_list_result\(/);
    assert.doesNotMatch(
      source,
      /adsk\.|MaterialLibrary|Appearances|Materials|\.appearances|\.materials/
    );
    assert.doesNotMatch(source, /if .*kind|kind\s*==|kind\s*!=/);
  }
});

test("each selected helper payload passes strict Python admission", async () => {
  const admission = createPythonAdmission({
    typingRoot: path.resolve(sourceRoot, "runtime/python/typing"),
  });
  for (const prepared of [
    prepare("appearance", {}),
    prepare("material", { search: "Pattern" }),
    prepare("material", { library: "library-exact" }),
  ]) {
    await admission.check(admission.prepare(prepared.request.code));
  }
});

test("all six prepared style-list variants are minimal and executable", async () => {
  assert.equal(
    cadStyleListDefinitions.some(
      ({ symbol }) => symbol === "_cad_style_loaded_libraries"
    ),
    false
  );
  assert.equal(
    cadStyleListSources.some(
      ({ symbol }) => symbol === "_cad_style_loaded_libraries"
    ),
    false
  );

  const admission = createPythonAdmission({
    typingRoot: path.resolve(sourceRoot, "runtime/python/typing"),
  });
  const variants = [
    { kind: "material", scope: "design" },
    { kind: "appearance", scope: "design" },
    { kind: "material", scope: "library" },
    { kind: "appearance", scope: "library" },
    { kind: "material", scope: "library", search: "STRASSE" },
    { kind: "appearance", scope: "library", search: "STRASSE" },
  ] as const;

  for (const variant of variants) {
    const search = "search" in variant ? variant.search : undefined;
    const prepared = prepareLiveFixture(variant.kind, variant.scope, search);
    const code = prepared.request.code;
    assert.match(code, /loaded_libraries = _cad_style_items\(libraries\)/);
    assert.doesNotMatch(code, /def _cad_style_loaded_libraries\(/);
    assert.doesNotMatch(
      code,
      /_CAD_STYLE_PROTOCOL|_CAD_STYLE_TYPEVAR|class _CadPinFileDataFile|class _CadPinVersionDataFile|class _CadDataFile|dataFile|versionNumber/
    );
    assert.doesNotMatch(
      code,
      /_CAD_GENERIC|_CAD_TYPEVAR|typing\.(?:Generic|TypeVar)|_CadPinApplication|_CadPinDocuments/
    );
    assert.match(code, /application = adsk\.core\.Application\.get\(\)/);
    assert.doesNotMatch(code, /app = cast\(['"]_CadPinApplication/);
    assert.equal(
      [...code.matchAll(/^from typing import cast as _cad_document_cast$/gm)]
        .length,
      1
    );
    assert.doesNotMatch(code, /^from typing import cast$/m);
    assert.doesNotMatch(
      code,
      /pin = cast\("dict\[str, object\]", request\["document"\]\)/
    );
    assert.match(code, /_cad_document_pin_names\(request\["document"\]\)/);
    assert.equal(
      [...code.matchAll(/from typing import Protocol(?: as \w+)?/g)].length,
      1
    );
    if (variant.scope === "library") {
      assert.doesNotMatch(
        code,
        /_cad_document_design|DesignProductType|_CadDocument/
      );
    } else {
      assert.match(code, /_cad_document_design\(doc\)/);
      assert.doesNotMatch(code, /_CadDocument/);
    }

    const result = runLivePayload(code, variant.scope, styles, libraries);
    assert.equal(result.error, undefined, result.error?.message);
    assert.equal(result.status, 0, result.stdout + result.stderr);
    const filtered = search ? [styles[0]!] : styles;
    assert.deepEqual(JSON.parse(result.stdout), {
      kind: variant.kind,
      items: filtered,
      library: variant.scope === "library" ? "library-exact" : null,
      libraries,
      affected: [],
      count: 0,
    });
    await admission.check(admission.prepare(code));
  }
});
