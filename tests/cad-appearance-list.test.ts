import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import path from "node:path";
import test from "node:test";
import { createCadRuntime, loadCadMethodModules } from "../src/cad";
import { cadMethod } from "../src/cad/methods/appearance-list";
import type { DocumentPin, JsonValue } from "../src/contracts";
import { createPythonAdmission } from "../src/python";
import { preparePinnedPython } from "../src/runtime/python";

const sourceRoot = path.resolve(__dirname, "../..");
const document: DocumentPin = {
  name: "Appearance fixture",
  creationId: "appearance-owned",
};
const runtime = createCadRuntime({ sourceRoot, methods: [cadMethod] });

const prepare = (data: JsonValue = {}) =>
  runtime.prepare({
    operation: "appearance.list",
    data,
    document,
    requestId: "appearance-list-offline",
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
    def item(self, index):
        return self.values[index]

local_appearances = Items([
    types.SimpleNamespace(id="Local:Visual", name="Visible Finish"),
    types.SimpleNamespace(id="Local:Other", name="Roughness"),
])
foreign_appearances = Items([
    types.SimpleNamespace(id="vendor:/A?B=AbC", name="Foreign Visual"),
    types.SimpleNamespace(id="vendor:second", name="Unrelated"),
])
loaded_libraries = ${libraries}
design = types.SimpleNamespace(appearances=local_appearances)
adsk.fusion.Design = types.SimpleNamespace(
    cast=lambda value: value if value is design else None
)

class Document:
    def __init__(self, name, creation_id, products):
        self.name, self.creationId = name, creation_id
        self.allDocumentReferences = types.SimpleNamespace(count=0)
        self.dataFile = types.SimpleNamespace(id="appearance-file", versionNumber=7)
        self.products = products

target = Document(
    "Appearance fixture",
    "appearance-owned",
    types.SimpleNamespace(itemByProductType=lambda kind: design if kind == "DesignProductType" else None),
)
peer_design = types.SimpleNamespace(
    appearances=Items([types.SimpleNamespace(id="Peer", name="Wrong document")])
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
        exec(compile(${JSON.stringify(code)}, "<appearance-list>", "exec"), {})
    outcome = {"result": json.loads(captured.getvalue())}
except Exception as error:
    outcome = {"errorType": type(error).__name__, "error": str(error)}
outcome["activeIsPeer"] = app.activeDocument is peer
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
  appearance = "foreign_appearances"
) =>
  `types.SimpleNamespace(id=${JSON.stringify(id)}, name="Vendor", appearances=${appearance})`;

test("appearance.list is discovered as one public CAD method", () => {
  const methods = loadCadMethodModules(
    path.resolve(__dirname, "../src/cad/methods")
  );
  assert.equal(
    methods.filter((method) => method.operation === "appearance.list").length,
    1
  );
});

test("appearance.list compiles only the requested listing variant", () => {
  const local = prepare();
  const localSearch = prepare({ search: "VIS" });
  const library = prepare({ library: "Loaded:/Exact?ID=AbC" });
  const librarySearch = prepare({
    library: "Loaded:/Exact?ID=AbC",
    search: "FOREIGN",
  });
  const cases = [
    { prepared: local, search: false, library: false },
    { prepared: localSearch, search: true, library: false },
    { prepared: library, search: false, library: true },
    { prepared: librarySearch, search: true, library: true },
  ];

  for (const { prepared, search, library: usesLibrary } of cases) {
    const code = prepared.request.code;
    assert.deepEqual(prepared.request.document, document);
    assert.equal(prepared.request.resultMode, "none");
    const protocolImports =
      code.match(/^\s*from typing import Protocol as \w+$/gm) ?? [];
    assert.equal(protocolImports.length, 1);
    assert.match(code, /^\s*from typing import Protocol as _CAD_PROTOCOL$/m);
    assert.doesNotMatch(code, /_APPEARANCE_PROTOCOL/);
    assert.equal(
      prepared.sourceHash,
      createHash("sha256").update(code).digest("hex")
    );
    const native = preparePinnedPython(
      code,
      prepared.request.document,
      prepared.request.resultMode
    );
    assert.match(native.code, /"returnValue": None/);
    assert.doesNotMatch(native.code, /_swarm_scope(?:\.get|\[)/);
    assert.doesNotMatch(native.code, /str\(_swarm_scope/);
    assert.equal(code.includes("def _appearance_list_search_items("), search);
    assert.equal(code.includes("def _appearance_list_items("), !search);
    assert.equal(code.includes("def _appearance_library_source("), usesLibrary);
    assert.equal(code.includes("design.appearances"), !usesLibrary);
    assert.equal(
      code.includes("design = _cad_document_design(doc)"),
      !usesLibrary
    );
    assert.equal(
      /^[ \t]*_cad_document_design\(doc\)$/m.test(code),
      usesLibrary
    );
    assert.match(
      code,
      /cad_document_name, cad_document_creation_id = _cad_document_pin_fields\(\{"name":"Appearance fixture","creationId":"appearance-owned"\}\)/
    );
    assert.match(
      code,
      /doc = _cad_document_target_identity\(\[app\.documents\.item\(index\) for index in range\(app\.documents\.count\)\], cad_document_name, cad_document_creation_id\)/
    );
    assert.equal(
      [...code.matchAll(/\.allDocumentReferences\.count/g)].length,
      1
    );
    assert.equal([...code.matchAll(/doc-id mismatch/g)].length, 1);
    assert.doesNotMatch(
      code,
      /class CadContext|_cad_entity_context|_cad_entity_query|_cad_owner|AppearanceSourceTypes|adsk\.core\.Material\b|def _io_style|_cad_document_target\(|fileId|version|dataFile|doc-file-id|_CadDataFile|_CadPinFile|_CadPinVersion|_cad_document_pin_names|_cad_document_pin_identity|json\.loads|cast\("dict\[str, object\]"|isinstance\(pin,\s*dict\)|^\s*pin\s*:/m
    );
    assert.doesNotMatch(
      code,
      /\.activate\(|\.save\(|\.add(?:ByCopy)?\(|\.delete\(/
    );
    if (!search) assert.doesNotMatch(code, /\.casefold\(|\.lower\(/);
    if (!usesLibrary)
      assert.doesNotMatch(
        code,
        /def _appearance_library_source|Loaded library ID/
      );
    if (usesLibrary) assert.doesNotMatch(code, /design\.appearances/);
  }
  assert.equal(local.request.code, prepare({}).request.code);
  assert.notEqual(local.request.code, localSearch.request.code);
});

test("appearance.list preserves local, library, search, count, and read-only behavior", () => {
  const local = runPython(prepare().request.code);
  assert.equal(local.status, 0, local.stdout + local.stderr);
  assert.deepEqual(JSON.parse(local.stdout), {
    result: {
      kind: "appearance",
      items: [
        { id: "Local:Visual", name: "Visible Finish" },
        { id: "Local:Other", name: "Roughness" },
      ],
      library: null,
      libraries: [],
      affected: [],
      count: 0,
    },
    activeIsPeer: true,
  });

  const searched = runPython(prepare({ search: "vIs" }).request.code);
  assert.equal(searched.status, 0, searched.stdout + searched.stderr);
  assert.deepEqual(JSON.parse(searched.stdout).result.items, [
    { id: "Local:Visual", name: "Visible Finish" },
  ]);

  const emptySearch = runPython(prepare({ search: "" }).request.code);
  assert.equal(emptySearch.status, 0, emptySearch.stdout + emptySearch.stderr);
  assert.deepEqual(JSON.parse(emptySearch.stdout).result.items, [
    { id: "Local:Visual", name: "Visible Finish" },
    { id: "Local:Other", name: "Roughness" },
  ]);

  const library = runPython(
    prepare({ library: "Loaded:/Exact?ID=AbC" }).request.code,
    `[${libraryFixture()}]`
  );
  assert.equal(library.status, 0, library.stdout + library.stderr);
  assert.deepEqual(JSON.parse(library.stdout), {
    result: {
      kind: "appearance",
      items: [
        { id: "vendor:/A?B=AbC", name: "Foreign Visual" },
        { id: "vendor:second", name: "Unrelated" },
      ],
      library: "Loaded:/Exact?ID=AbC",
      libraries: [{ id: "Loaded:/Exact?ID=AbC", name: "Vendor" }],
      affected: [],
      count: 0,
    },
    activeIsPeer: true,
  });

  const librarySearch = runPython(
    prepare({ library: "Loaded:/Exact?ID=AbC", search: "FOREIGN" }).request
      .code,
    `[${libraryFixture()}]`
  );
  assert.equal(
    librarySearch.status,
    0,
    librarySearch.stdout + librarySearch.stderr
  );
  assert.deepEqual(JSON.parse(librarySearch.stdout).result.items, [
    { id: "vendor:/A?B=AbC", name: "Foreign Visual" },
  ]);
});

test("appearance.list validates input and requires one exact loaded library ID", () => {
  const invalid: Array<[JsonValue, RegExp]> = [
    [null, /appearance\.list accepts only optional library and search/],
    [["bad"], /appearance\.list accepts only optional library and search/],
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
});

test("appearance.list variants pass strict SDK admission", async () => {
  const admission = createPythonAdmission({
    typingRoot: path.resolve(sourceRoot, "runtime/python/typing"),
  });
  for (const data of [
    {},
    { search: "visual" },
    { library: "loaded-id" },
    { library: "loaded-id", search: "visual" },
  ]) {
    const prepared = prepare(data);
    await admission.check(admission.prepare(prepared.request.code));
    const native = preparePinnedPython(
      prepared.request.code,
      prepared.request.document,
      prepared.request.resultMode
    );
    await admission.check(admission.prepare(native.code));
  }
});
