import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import path from "node:path";
import test from "node:test";
import { createCadRuntime } from "../src/cad";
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
      "_cad_style_loaded_libraries",
      "_cad_style_list_result",
      ...(typeof input["library"] === "string"
        ? ["_cad_style_library_source"]
        : []),
    ];
  },
  conditions: {},
  definitions: cadStyleListDefinitions,
  sources: cadStyleListSources,
  typingSources: cadStyleListTypingSources,
  buildWrapper: ({ data }) => {
    const input = objectInput(data);
    const search = input["search"];
    const library = input["library"];
    const items =
      typeof search === "string" && search.length > 0
        ? `_cad_style_search_items(collection, ${JSON.stringify(search)})`
        : "_cad_style_items(collection)";
    const selectedLibrary =
      typeof library === "string"
        ? `_cad_style_library_source(libraries, ${JSON.stringify(library)})`
        : "None";
    const resultLibrary =
      typeof library === "string" ? JSON.stringify(library) : "None";
    return [
      "import json",
      "if TYPE_CHECKING:",
      "    from typing import cast as _style_cast",
      "    collection = _style_cast(_CadStyleCollection[_CadStyleValue], None)",
      "    libraries = _style_cast(_CadStyleCollection[_CadStyleValue], None)",
      `items = ${items}`,
      `selected_library = ${selectedLibrary}`,
      "loaded_libraries = _cad_style_loaded_libraries(libraries)",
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

const styles = [
  { id: "style-straße", name: "Straße" },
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
    assert.match(source, /def _cad_style_loaded_libraries\(/);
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
