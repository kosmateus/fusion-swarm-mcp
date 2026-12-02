import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";
import { createCadRuntime } from "../src/cad";
import type { CadMethodModule } from "../src/cad/types";
import type { DocumentPin, JsonValue } from "../src/contracts";
import { createPythonAdmission } from "../src/python";
import { cadStyleResolutionPlan } from "../src/cad/methods/shared/style-resolution";
import { cadDocumentPinTypingSources } from "../src/cad/methods/shared/document";

const sourceRoot = path.resolve(__dirname, "../..");
const oracle = readFileSync(
  path.join(sourceRoot, "tests/fixtures/style-resolution-history.py"),
  "utf8"
);
const document: DocumentPin = {
  name: "Style resolution fixture",
  creationId: "style-resolution-owned",
};
const admission = createPythonAdmission({
  typingRoot: path.resolve(sourceRoot, "runtime/python/typing"),
});

interface StyleFixture {
  readonly id: string;
  readonly name: string;
  readonly key: string;
}

interface LibraryFixture {
  readonly id: string;
  readonly name: string;
  readonly key: string;
  readonly materials: readonly StyleFixture[];
}

interface ResolutionFixture {
  readonly local: readonly StyleFixture[];
  readonly libraries: readonly LibraryFixture[];
}

const prepare = (
  id: JsonValue,
  fixture: ResolutionFixture,
  library?: JsonValue
) => {
  const plan = cadStyleResolutionPlan({
    id,
    ...(library === undefined ? {} : { library }),
  });
  const source = plan.selectSource({
    application: "application",
    design: "design",
  });
  const method: CadMethodModule = {
    operation: "style-resolution.fixture",
    resultMode: "none",
    roots: plan.roots,
    conditions: {},
    definitions: plan.definitions,
    sources: plan.sources,
    typingSources: [
      ...cadDocumentPinTypingSources.filter(
        ({ symbol }) => symbol === "_CAD_PROTOCOL"
      ),
      ...plan.typingSources,
    ],
    buildWrapper: () =>
      [
        "import adsk.core",
        "import adsk.fusion",
        "import json",
        'def _fixture_run(application: "adsk.core.Application", design: "adsk.fusion.Design") -> dict[str, object]:',
        ...source.lines.map((line) => `    ${line}`),
        `    # Method-owned collision guard can inspect ${source.source} here.`,
        ...plan
          .resolve({
            design: "design",
            collection: source.collection,
          })
          .map((line) => `    ${line}`),
        "    return {",
        '        "selected": {"id": _material_create_style_item.id, "name": _material_create_style_item.name},',
        '        "resolution": _material_create_style_resolution,',
        '        "warning": _material_create_style_warning,',
        "    }",
        "",
      ].join("\n"),
  };
  return createCadRuntime({ sourceRoot, methods: [method] }).prepare({
    operation: method.operation,
    data: {},
    document,
    requestId: "style-resolution-offline",
  });
};

const pythonHarness = (
  preparedCode: string | null,
  fixture: ResolutionFixture,
  styleId: JsonValue,
  library: JsonValue | undefined,
  runHistorical: boolean
) => {
  const encodedCode = Buffer.from(preparedCode ?? "", "utf8").toString(
    "base64"
  );
  const encodedOracle = Buffer.from(oracle, "utf8").toString("base64");
  const input = {
    fixture,
    styleId,
    ...(library === undefined ? {} : { library }),
  };
  const encodedInput = Buffer.from(JSON.stringify(input), "utf8").toString(
    "base64"
  );
  return String.raw`
import base64, json, sys, types

input = json.loads(base64.b64decode(${JSON.stringify(encodedInput)}))
fixture = input["fixture"]
style_id = input["styleId"]
library_id = input.get("library")

class Collection:
    def __init__(self, values):
        self.values = values
    @property
    def count(self):
        return len(self.values)
    def item(self, index):
        return self.values[index]

class Style:
    def __init__(self, value):
        self.id = value["id"]
        self.name = value["name"]
        self.key = value["key"]
    def __eq__(self, other):
        return isinstance(other, Style) and self.key == other.key

class Library:
    def __init__(self, value):
        self.id = value["id"]
        self.name = value["name"]
        self.key = value["key"]
        self.materials = Collection([Style(item) for item in value["materials"]])
    def __eq__(self, other):
        return isinstance(other, Library) and self.key == other.key

class Design:
    def __init__(self, values):
        self.materials = Collection([Style(item) for item in values])

class Application:
    def __init__(self, values):
        self.materialLibraries = Collection([Library(item) for item in values])

_fixture_design = Design(fixture["local"])
_fixture_application = Application(fixture["libraries"])
adsk = types.ModuleType("adsk")
adsk.__path__ = []
adsk.core = types.ModuleType("adsk.core")
adsk.core.Application = Application
adsk.fusion = types.ModuleType("adsk.fusion")
adsk.fusion.Design = Design
sys.modules.update({"adsk": adsk, "adsk.core": adsk.core, "adsk.fusion": adsk.fusion})

try:
    if ${runHistorical ? "True" : "False"}:
        namespace = {"_cad_cast": lambda _name, value: value}
        exec(compile(base64.b64decode(${JSON.stringify(encodedOracle)}), "<style-resolution-oracle>", "exec"), namespace)
        class Context:
            app = _fixture_application
            design = _fixture_design
        context = Context()
        source, collection = namespace["_style_collection"](context, "material", library_id)
        item, resolution = namespace["_style_resolve"](context, "material", style_id, collection)
        warning = namespace["_style_resolution_warning"]("material", style_id, resolution)
        result = {
            "selected": {"id": item.id, "name": item.name},
            "resolution": resolution,
            "warning": warning,
        }
        print(json.dumps(result, allow_nan=False))
    else:
        namespace = {}
        exec(compile(base64.b64decode(${JSON.stringify(encodedCode)}), "<prepared-style-resolution>", "exec"), namespace)
        result = namespace["_fixture_run"](_fixture_application, _fixture_design)
        print(json.dumps(result, allow_nan=False))
except Exception as error:
    print(json.dumps({"errorType": type(error).__name__, "error": str(error)}))
`;
};

const runPython = (
  preparedCode: string | null,
  fixture: ResolutionFixture,
  styleId: JsonValue,
  library: JsonValue | undefined,
  runHistorical: boolean
): Record<string, unknown> => {
  const result = spawnSync(
    "python3",
    [
      "-I",
      "-S",
      "-B",
      "-c",
      pythonHarness(preparedCode, fixture, styleId, library, runHistorical),
    ],
    { encoding: "utf8" }
  );
  assert.equal(result.status, 0, result.stderr);
  const lines = result.stdout.trim().split("\n");
  return JSON.parse(lines[lines.length - 1]!) as Record<string, unknown>;
};

const compareWithHistory = (
  id: JsonValue,
  fixture: ResolutionFixture,
  library?: JsonValue
) => {
  const prepared = prepare(id, fixture, library);
  const actual = runPython(prepared.request.code, fixture, id, library, false);
  const expected = runPython(null, fixture, id, library, true);
  assert.deepEqual(actual, expected);
  return { prepared, actual };
};

test("style resolver follows the historical precedence and discloses every candidate", () => {
  const fixture: ResolutionFixture = {
    local: [
      { id: "steel", name: "Steel copy", key: "local-copy" },
      { id: "steel", name: "steel", key: "local-canonical" },
    ],
    libraries: [
      {
        id: "loaded",
        name: "Loaded",
        key: "loaded",
        materials: [
          { id: "steel", name: "Library steel", key: "library-steel" },
        ],
      },
    ],
  };
  const { actual } = compareWithHistory("steel", fixture);
  assert.deepEqual(actual["selected"], { id: "steel", name: "steel" });
  assert.equal(
    (actual["resolution"] as { precedence: string }).precedence,
    "canonical-name"
  );
  assert.equal(
    (actual["resolution"] as { candidates: readonly unknown[] }).candidates
      .length,
    2
  );
  assert.match(actual["warning"] as string, /precedence canonical-name/);
});

test("library source selection is exact and deduplicates repeated wrapper identities", () => {
  const selected: LibraryFixture = {
    id: "chosen",
    name: "Chosen",
    key: "same-library",
    materials: [
      { id: "steel", name: "Steel copy", key: "library-copy" },
      { id: "steel", name: "steel", key: "library-canonical" },
    ],
  };
  const fixture: ResolutionFixture = {
    local: [{ id: "copper", name: "Copper", key: "local-copper" }],
    libraries: [
      selected,
      selected,
      {
        id: "other",
        name: "Other",
        key: "other-library",
        materials: [{ id: "steel", name: "Wrong library", key: "wrong" }],
      },
    ],
  };
  const { prepared, actual } = compareWithHistory("steel", fixture, "chosen");
  assert.deepEqual(actual["selected"], { id: "steel", name: "steel" });
  assert.equal(
    (actual["resolution"] as { precedence: string }).precedence,
    "canonical-name"
  );
  assert.match(prepared.request.code, /_cad_material_style_library_source/);
  assert.doesNotMatch(prepared.request.code, /_cad_style_list_result/);
  const sourceLine = prepared.request.code.indexOf(
    "_material_create_style_source = _cad_material_style_library_source"
  );
  const collisionGuard = prepared.request.code.indexOf(
    "# Method-owned collision guard can inspect _material_create_style_source here."
  );
  const resolverLine = prepared.request.code.indexOf(
    "_material_create_style_item, _material_create_style_resolution = _cad_style_resolve"
  );
  assert.ok(sourceLine >= 0 && sourceLine < collisionGuard);
  assert.ok(collisionGuard < resolverLine);
});

test("a null library retains the design-local source while preserving method-owned presence checks", () => {
  const fixture: ResolutionFixture = {
    local: [{ id: "steel", name: "Steel", key: "local-steel" }],
    libraries: [
      {
        id: "loaded",
        name: "Loaded",
        key: "loaded",
        materials: [
          { id: "steel", name: "Library steel", key: "library-steel" },
        ],
      },
    ],
  };
  const { prepared, actual } = compareWithHistory("steel", fixture, null);
  assert.deepEqual(actual["selected"], { id: "steel", name: "Steel" });
  assert.doesNotMatch(
    prepared.request.code,
    /_cad_material_style_library_source/
  );
  assert.match(
    prepared.request.code,
    /Method-owned collision guard can inspect design here/
  );
});

test("library misses and ambiguous collection-order choices match the historical resolver", () => {
  const missingLibrary: ResolutionFixture = {
    local: [],
    libraries: [
      {
        id: "present",
        name: "Present",
        key: "present",
        materials: [],
      },
    ],
  };
  const missing = compareWithHistory("steel", missingLibrary, "absent").actual;
  assert.deepEqual(missing, {
    errorType: "ValueError",
    error: "Loaded library ID: expected one match, found 0",
  });

  const ambiguous: ResolutionFixture = {
    local: [],
    libraries: [
      {
        id: "chosen",
        name: "Chosen",
        key: "chosen",
        materials: [
          { id: "steel", name: "First", key: "first" },
          { id: "steel", name: "Second", key: "second" },
        ],
      },
    ],
  };
  const result = compareWithHistory("steel", ambiguous, "chosen").actual;
  assert.deepEqual(result["selected"], { id: "steel", name: "First" });
  assert.equal(
    (result["resolution"] as { precedence: string }).precedence,
    "collection-order"
  );

  const invalidLibrary = compareWithHistory("steel", ambiguous, false).actual;
  assert.deepEqual(invalidLibrary, {
    errorType: "ValueError",
    error: "library must be an exact loaded library ID",
  });
  const invalidId = compareWithHistory(42, ambiguous, "chosen").actual;
  assert.deepEqual(invalidId, {
    errorType: "ValueError",
    error: "material ID: no match",
  });
});

test("prepared plans contain only the resolver closure for each library input", async () => {
  const fixture: ResolutionFixture = {
    local: [{ id: "steel", name: "Steel", key: "local-steel" }],
    libraries: [],
  };
  const local = prepare("steel", fixture);
  const localUnits = new Set(local.artifact.units.map(({ id }) => id));
  assert.deepEqual(
    [...localUnits]
      .filter(
        (id) =>
          id.startsWith("shared.style-list.") ||
          id.startsWith("shared.style-resolution.")
      )
      .sort(),
    [
      "shared.style-list._cad_style_values",
      "shared.style-resolution._cad_cast",
      "shared.style-resolution._cad_style_is_design_local",
      "shared.style-resolution._cad_style_resolution_dedup",
      "shared.style-resolution._cad_style_resolution_warning",
      "shared.style-resolution._cad_style_resolve",
    ].sort()
  );
  assert.ok(localUnits.has("shared.style-resolution._cad_style_resolve"));
  assert.ok(
    localUnits.has("shared.style-resolution._cad_style_resolution_warning")
  );
  assert.ok(
    localUnits.has("shared.style-resolution._cad_style_is_design_local")
  );
  assert.ok(
    !localUnits.has(
      "shared.style-resolution._cad_material_style_library_source"
    )
  );
  assert.doesNotMatch(
    local.request.code,
    /_cad_style_items|_cad_style_search_items|_cad_style_list_result|_CadMaterialStyleLibrary|appearanceProperties|texture/
  );
  const localTypes = local.artifact.units.find(
    ({ id }) => id === "cad.registered-types"
  )?.source;
  assert.match(localTypes ?? "", /class _CadStyleValue/);
  assert.doesNotMatch(localTypes ?? "", /_CadMaterialStyleLibrary/);
  const localResolver = local.artifact.units.find(
    ({ id }) => id === "shared.style-resolution._cad_style_resolve"
  )?.source;
  assert.match(localResolver ?? "", /precedence = "design-local"/);
  assert.match(localResolver ?? "", /precedence = "canonical-name"/);
  assert.doesNotMatch(
    localResolver ?? "",
    /appearance|materialProperties|texture|radius|frame/
  );
  const localAdmission = await admission.check(
    admission.prepare(local.request.code)
  );
  assert.equal(localAdmission.report.status, "passed");

  const library = prepare("steel", fixture, "loaded");
  const libraryUnits = new Set(library.artifact.units.map(({ id }) => id));
  assert.deepEqual(
    [...libraryUnits]
      .filter(
        (id) =>
          id.startsWith("shared.style-list.") ||
          id.startsWith("shared.style-resolution.")
      )
      .sort(),
    [
      "shared.style-list._cad_style_values",
      "shared.style-resolution._cad_cast",
      "shared.style-resolution._cad_material_style_library_source",
      "shared.style-resolution._cad_style_is_design_local",
      "shared.style-resolution._cad_style_resolution_dedup",
      "shared.style-resolution._cad_style_resolution_warning",
      "shared.style-resolution._cad_style_resolve",
    ].sort()
  );
  assert.ok(
    libraryUnits.has(
      "shared.style-resolution._cad_material_style_library_source"
    )
  );
  assert.ok(libraryUnits.has("shared.style-resolution._cad_cast"));
  assert.doesNotMatch(
    library.request.code,
    /_cad_style_items|_cad_style_search_items|_cad_style_list_result|appearanceProperties|texture/
  );
  const libraryTypes = library.artifact.units.find(
    ({ id }) => id === "cad.registered-types"
  )?.source;
  assert.match(libraryTypes ?? "", /class _CadMaterialStyleLibrary/);
  const libraryAdmission = await admission.check(
    admission.prepare(library.request.code)
  );
  assert.equal(libraryAdmission.report.status, "passed");
});
