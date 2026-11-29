import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import path from "node:path";
import test from "node:test";
import { createCadRuntime, loadCadMethodModules } from "../src/cad";
import { cadMethod } from "../src/cad/methods/material-list";
import type { DocumentPin, JsonValue } from "../src/contracts";
import { createPythonAdmission } from "../src/python";
import { preparePinnedPython } from "../src/runtime/python";

const sourceRoot = path.resolve(__dirname, "../..");
const document: DocumentPin = {
  name: "Material fixture",
  creationId: "material-owned",
};
const runtime = createCadRuntime({ sourceRoot, methods: [cadMethod] });

const prepare = (data: JsonValue = {}) =>
  runtime.prepare({
    operation: "material.list",
    data,
    document,
    requestId: "material-list-offline",
  });

const pythonHarness = (code: string, libraries = "[]") => String.raw`
import contextlib, io, json, sys, types

adsk = types.ModuleType("adsk")
adsk.__path__ = []
adsk.core = types.ModuleType("adsk.core")
adsk.fusion = types.ModuleType("adsk.fusion")
sys.modules.update({"adsk": adsk, "adsk.core": adsk.core, "adsk.fusion": adsk.fusion})

class Items:
    def __init__(self, values):
        self.values = values
        self.count = len(values)
        self.item_reads = 0
    def item(self, index):
        self.item_reads += 1
        return self.values[index]

local_materials = Items([
    types.SimpleNamespace(id="Local:Metal", name="Straße Bronze"),
    types.SimpleNamespace(id="Local:Other", name="Ceramic"),
])
foreign_materials = Items([
    types.SimpleNamespace(id="Vendor:Metal", name="Crème Steel"),
    types.SimpleNamespace(id="Vendor:Other", name="Resin"),
])
loaded_libraries = ${libraries}
design = types.SimpleNamespace(materials=local_materials)
adsk.fusion.Design = types.SimpleNamespace(
    cast=lambda value: value if value is design else None
)

class Document:
    def __init__(self, name, creation_id, products):
        self.name, self.creationId = name, creation_id
        self.allDocumentReferences = types.SimpleNamespace(count=0)
        self.products = products

target = Document(
    "Material fixture",
    "material-owned",
    types.SimpleNamespace(itemByProductType=lambda kind: design if kind == "DesignProductType" else None),
)
peer_design = types.SimpleNamespace(
    materials=Items([types.SimpleNamespace(id="Peer", name="Wrong document")])
)
peer = Document(
    "Peer",
    "peer-creation",
    types.SimpleNamespace(itemByProductType=lambda kind: peer_design if kind == "DesignProductType" else None),
)
app = types.SimpleNamespace(
    documents=Items([peer, target]),
    activeDocument=peer,
    materialLibraries=Items(loaded_libraries),
)
adsk.core.Application = types.SimpleNamespace(get=lambda: app)

captured = io.StringIO()
try:
    with contextlib.redirect_stdout(captured):
        exec(compile(${JSON.stringify(code)}, "<material-list>", "exec"), {})
    outcome = {"result": json.loads(captured.getvalue())}
except Exception as error:
    outcome = {"errorType": type(error).__name__, "error": str(error)}
outcome["activeIsPeer"] = app.activeDocument is peer
outcome["libraryItemReads"] = app.materialLibraries.item_reads
print(json.dumps(outcome))
`;

const runPython = (code: string, libraries?: string) =>
  spawnSync(
    process.env["PYTHON"] ?? "python3",
    ["-I", "-S", "-B", "-c", pythonHarness(code, libraries)],
    { encoding: "utf8", timeout: 15_000, maxBuffer: 1024 * 1024 }
  );

const libraryFixture = (
  id = "Loaded:/Exact?ID=AbC",
  materials = "foreign_materials"
) =>
  `types.SimpleNamespace(id=${JSON.stringify(id)}, name="Vendor", materials=${materials})`;

test("material.list is discovered as one public CAD method", () => {
  const methods = loadCadMethodModules(
    path.resolve(__dirname, "../src/cad/methods")
  );
  assert.equal(
    methods.filter((method) => method.operation === "material.list").length,
    1
  );
});

test("material.list sends a native envelope without caller-result capture", () => {
  const prepared = prepare();
  assert.equal(prepared.request.resultMode, "none");

  const native = preparePinnedPython(
    prepared.request.code,
    prepared.request.document,
    prepared.request.resultMode
  );
  assert.doesNotMatch(native.code, /_swarm_scope\["_mcp_result"\]/);
  assert.doesNotMatch(native.code, /_swarm_scope\.get\("_mcp_result"\)/);
  assert.doesNotMatch(native.code, /str\(_swarm_scope/);
  assert.match(native.code, /"returnValue": None/);
  assert.match(native.code, /_mcp_result = _swarm_json\.dumps/);
});

test("material.list compiles the absolute minimum for each listing input", () => {
  const local = prepare();
  const localSearch = prepare({ search: "STRASSE" });
  const emptySearch = prepare({ search: "" });
  const library = prepare({ library: "Loaded:/Exact?ID=AbC" });
  const librarySearch = prepare({
    library: "Loaded:/Exact?ID=AbC",
    search: "CRÈME",
  });
  const cases = [
    { prepared: local, search: false, usesLibrary: false },
    { prepared: localSearch, search: true, usesLibrary: false },
    { prepared: emptySearch, search: false, usesLibrary: false },
    { prepared: library, search: false, usesLibrary: true },
    { prepared: librarySearch, search: true, usesLibrary: true },
  ];

  for (const { prepared, search, usesLibrary } of cases) {
    const code = prepared.request.code;
    assert.deepEqual(prepared.request.document, document);
    assert.equal(
      prepared.sourceHash,
      createHash("sha256").update(code).digest("hex")
    );
    assert.equal(code.includes("def _cad_style_search_items("), search);
    assert.equal(
      code.includes("def _cad_style_items("),
      !search || !usesLibrary
    );
    assert.equal(
      code.includes("def _cad_material_list_library_source("),
      usesLibrary
    );
    assert.doesNotMatch(code, /def _cad_style_library_source\(/);
    assert.equal(code.includes("class _MaterialListLibrary("), usesLibrary);
    assert.doesNotMatch(code, /_MATERIAL_LIST_PROTOCOL/);
    assert.ok(
      code.includes(`pin: dict[str, object] = ${JSON.stringify(document)}`)
    );
    assert.doesNotMatch(code, /json\.loads\(|\bpin_app\b/);
    assert.match(code, /application = adsk\.core\.Application\.get\(\)/);
    assert.match(
      code,
      /cad_document_name, cad_document_creation_id = _cad_document_pin_fields\(pin\)/
    );
    assert.match(
      code,
      /doc = _cad_document_target_identity\(\[application\.documents\.item\(index\) for index in range\(application\.documents\.count\)\], cad_document_name, cad_document_creation_id\)/
    );
    assert.equal(
      code.includes("loaded_libraries = _cad_style_items(libraries)"),
      !usesLibrary
    );
    assert.equal(
      [...code.matchAll(/application\.materialLibraries/g)].length,
      1
    );
    assert.doesNotMatch(code, /_cad_style_loaded_libraries/);
    assert.equal(
      [...code.matchAll(/\.allDocumentReferences\.count/g)].length,
      1
    );
    assert.equal([...code.matchAll(/doc-id mismatch/g)].length, 1);
    assert.doesNotMatch(
      code,
      /_cad_document_pin_identity|_cad_document_pin_validate_file_id|_cad_document_pin_validate_version|_cad_document_pin_verify_file_id|_cad_document_pin_verify_version|fileId|version|dataFile|_CadDataFile|_CadPinFile|_CadPinVersion/
    );
    assert.doesNotMatch(
      code,
      /_CAD_GENERIC|_CAD_TYPEVAR|_CadPinApplication|_CadPinDocuments|_cad_document_pin_names|_cad_document_pin_identity|class CadContext|_cad_entity_context|_cad_entity_query|_cad_owner|AppearanceSourceTypes|adsk\.core\.Appearance|adsk\.core\.Materials|def _io_style|_cad_document_target\(|\.activate\(|\.save\(|\.add(?:ByCopy)?\(|\.delete\(/
    );
    if (!search) assert.doesNotMatch(code, /casefold\(|\.lower\(/);
    if (!usesLibrary)
      assert.doesNotMatch(
        code,
        /def _cad_material_list_library_source\(|Loaded library ID|_MaterialListLibrary/
      );
    if (usesLibrary) {
      assert.doesNotMatch(code, /_cad_document_design|design\.materials/);
      assert.match(
        code,
        /selected_library, loaded_libraries = _cad_material_list_library_source\(libraries, "Loaded:\/Exact\?ID=AbC"\)/
      );
      assert.match(
        code,
        /collection = _cad_document_cast\("_MaterialListLibrary", selected_library\)\.materials/
      );
      const helper = code.match(
        /def _cad_material_list_library_source\([\s\S]*?(?=\ndef |\n(?:import|pin:|application =|libraries =|selected_library,))/
      )?.[0];
      assert.ok(helper);
      assert.equal(
        [...helper.matchAll(/_cad_style_values\(collection\)/g)].length,
        1
      );
      assert.doesNotMatch(code, /_cad_style_items\(libraries\)/);
    } else {
      assert.match(code, /_cad_document_design\(doc\)/);
      assert.match(
        code,
        /_cad_document_cast\("_CadStyleCollection", design\.materials\)/
      );
    }
  }
  assert.equal(local.request.code, emptySearch.request.code);
  assert.notEqual(local.request.code, localSearch.request.code);
});

test("material.list preserves local, library, search, metadata, and read-only behavior", () => {
  const local = runPython(prepare().request.code);
  assert.equal(local.status, 0, local.stdout + local.stderr);
  assert.deepEqual(JSON.parse(local.stdout), {
    result: {
      kind: "material",
      items: [
        { id: "Local:Metal", name: "Straße Bronze" },
        { id: "Local:Other", name: "Ceramic" },
      ],
      library: null,
      libraries: [],
      affected: [],
      count: 0,
    },
    activeIsPeer: true,
    libraryItemReads: 0,
  });

  const searched = runPython(prepare({ search: "STRASSE" }).request.code);
  assert.equal(searched.status, 0, searched.stdout + searched.stderr);
  assert.deepEqual(JSON.parse(searched.stdout).result.items, [
    { id: "Local:Metal", name: "Straße Bronze" },
  ]);

  const emptySearch = runPython(prepare({ search: "" }).request.code);
  assert.equal(emptySearch.status, 0, emptySearch.stdout + emptySearch.stderr);
  assert.deepEqual(JSON.parse(emptySearch.stdout).result.items, [
    { id: "Local:Metal", name: "Straße Bronze" },
    { id: "Local:Other", name: "Ceramic" },
  ]);

  const library = runPython(
    prepare({ library: "Loaded:/Exact?ID=AbC" }).request.code,
    `[${libraryFixture()}, ${libraryFixture("Loaded:Other", "foreign_materials")}]`
  );
  assert.equal(library.status, 0, library.stdout + library.stderr);
  assert.deepEqual(JSON.parse(library.stdout), {
    result: {
      kind: "material",
      items: [
        { id: "Vendor:Metal", name: "Crème Steel" },
        { id: "Vendor:Other", name: "Resin" },
      ],
      library: "Loaded:/Exact?ID=AbC",
      libraries: [
        { id: "Loaded:/Exact?ID=AbC", name: "Vendor" },
        { id: "Loaded:Other", name: "Vendor" },
      ],
      affected: [],
      count: 0,
    },
    activeIsPeer: true,
    libraryItemReads: 2,
  });

  const librarySearch = runPython(
    prepare({ library: "Loaded:/Exact?ID=AbC", search: "CRÈME" }).request.code,
    `[${libraryFixture()}]`
  );
  assert.equal(
    librarySearch.status,
    0,
    librarySearch.stdout + librarySearch.stderr
  );
  assert.deepEqual(JSON.parse(librarySearch.stdout), {
    result: {
      kind: "material",
      items: [{ id: "Vendor:Metal", name: "Crème Steel" }],
      library: "Loaded:/Exact?ID=AbC",
      libraries: [{ id: "Loaded:/Exact?ID=AbC", name: "Vendor" }],
      affected: [],
      count: 0,
    },
    activeIsPeer: true,
    libraryItemReads: 1,
  });
});

test("material.list validates inputs and resolves exactly one loaded library ID", () => {
  const invalid: Array<[JsonValue, RegExp]> = [
    [null, /material\.list accepts only optional library and search/],
    [["bad"], /material\.list accepts only optional library and search/],
    [{ extra: true }, /Missing inputs: \[\]; unsupported inputs: \['extra'\]/],
    [{ library: "" }, /library must be an exact loaded library ID/],
    [{ library: 1 }, /library must be an exact loaded library ID/],
    [{ search: false }, /search must be a name substring string/],
  ];
  for (const [data, expected] of invalid)
    assert.throws(() => prepare(data), expected);

  const code = prepare({ library: "missing" }).request.code;
  const missing = runPython(code);
  assert.equal(missing.status, 0, missing.stdout + missing.stderr);
  assert.deepEqual(JSON.parse(missing.stdout), {
    errorType: "ValueError",
    error: "Loaded library ID: expected one match, found 0",
    activeIsPeer: true,
    libraryItemReads: 0,
  });

  const duplicates = runPython(
    prepare({ library: "duplicate" }).request.code,
    `[${libraryFixture("duplicate")}, ${libraryFixture("duplicate")}]`
  );
  assert.equal(duplicates.status, 0, duplicates.stdout + duplicates.stderr);
  assert.equal(
    JSON.parse(duplicates.stdout).error,
    "Loaded library ID: expected one match, found 2"
  );

  const caseMismatch = runPython(
    prepare({ library: "loaded:/exact?ID=AbC" }).request.code,
    `[${libraryFixture()}]`
  );
  assert.equal(
    caseMismatch.status,
    0,
    caseMismatch.stdout + caseMismatch.stderr
  );
  assert.equal(
    JSON.parse(caseMismatch.stdout).error,
    "Loaded library ID: expected one match, found 0"
  );
});

test("material.list variants pass strict SDK admission", async () => {
  const admission = createPythonAdmission({
    typingRoot: path.resolve(sourceRoot, "runtime/python/typing"),
  });
  for (const data of [
    {},
    { search: "steel" },
    { search: "" },
    { library: "loaded-id" },
    { library: "loaded-id", search: "steel" },
  ]) {
    const prepared = prepare(data);
    await admission.check(admission.prepare(prepared.request.code));
  }
});
