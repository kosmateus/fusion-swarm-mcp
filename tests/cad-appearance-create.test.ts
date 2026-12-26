import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { spawnSync } from "node:child_process";
import path from "node:path";
import test from "node:test";
import { createCadRuntime, loadCadMethodModules } from "../src/cad";
import { cadMethod } from "../src/cad/methods/appearance-create";
import type { DocumentPin, JsonValue } from "../src/contracts";
import { createPythonAdmission } from "../src/python";
import { preparePinnedPython } from "../src/runtime/python";
import { createWireCapture } from "../src/runtime/wire-capture";

const sourceRoot = path.resolve(__dirname, "../..");
const fixture = JSON.parse(
  readFileSync(
    path.resolve(
      sourceRoot,
      "tests/fixtures/cad-appearance-create-qualification.json"
    ),
    "utf8"
  )
) as {
  state: string;
  approved: boolean;
  operation: string;
  document: {
    name: string;
    creationId: string;
    fileId: null;
    saved: false;
    owned: true;
  };
  anchor: {
    sourceId: string;
    libraryId: string;
    copyName: string;
  };
  readback: { targetIdentity: string; createdIdentity: string };
  cleanup: { call: string; verifyAbsentByCreationId: boolean };
  grantBinding: {
    state: string;
    approved: boolean;
    grantDigest: string | null;
  };
};
const document: DocumentPin = {
  name: fixture.document.name,
  creationId: fixture.document.creationId,
};
const runtime = createCadRuntime({
  sourceRoot,
  methods: [cadMethod],
});

const prepare = (data: JsonValue) =>
  runtime.prepare({
    operation: "appearance.create",
    data,
    document,
    requestId: "appearance-create-offline-anchor",
  });

const sha256 = (value: string) =>
  createHash("sha256").update(value, "utf8").digest("hex");

const runPython = (code: string, mode: string) =>
  spawnSync(
    process.env["FMCAD_PYTHON"] ?? process.env["PYTHON"] ?? "python3",
    ["-I", "-S", "-B", "-c", pythonHarness(code, mode)],
    { encoding: "utf8", timeout: 15_000, maxBuffer: 1024 * 1024 }
  );

const pythonHarness = (code: string, mode: string) => String.raw`
import contextlib, io, json, sys, types

mode = ${JSON.stringify(mode)}
fixture_name = ${JSON.stringify(fixture.document.name)}
fixture_creation_id = ${JSON.stringify(fixture.document.creationId)}
source_id = ${JSON.stringify(fixture.anchor.sourceId)}
library_id = ${JSON.stringify(fixture.anchor.libraryId)}
copy_name = ${JSON.stringify(fixture.anchor.copyName)}

class Items:
    def __init__(self, values=()):
        self.values = list(values)
    @property
    def count(self):
        return len(self.values)
    def item(self, index):
        return self.values[index]

class FloatProperty:
    def __init__(self, prop_id, name, value):
        self.id, self.name, self.value = prop_id, name, value
        self.isReadOnly = False
        self.hasConnectedTexture = False
        self.hasLimits = False
    @property
    def units(self):
        return "unitless"

class Appearance:
    def __init__(self, appearance_id, name):
        self.id, self.name = appearance_id, name
        self.appearanceProperties = Items([
            FloatProperty("surface_roughness", "Roughness", 0.4)
        ])

class Appearances(Items):
    def __init__(self, values=(), supports_add=True):
        super().__init__(values)
        self.supports_add = supports_add
        self.copy_calls = []
        self.add_calls = []
    def __getattribute__(self, name):
        if name == "add" and not object.__getattribute__(self, "supports_add"):
            raise AttributeError(name)
        return object.__getattribute__(self, name)
    def addByCopy(self, source, name):
        self.copy_calls.append((source.id, name))
        value = Appearance("actual-copy-id", name)
        if mode != "bad-readback":
            self.values.append(value)
        return value
    def add(self, name, surface_type):
        self.add_calls.append((name, surface_type))
        value = Appearance("actual-neutral-id", name)
        self.values.append(value)
        return value

class Design:
    def __init__(self, appearances):
        self.appearances = appearances

class Document:
    def __init__(self, name, creation_id, design, owned):
        self.name, self.creationId = name, creation_id
        self.allDocumentReferences = types.SimpleNamespace(count=0)
        self.products = types.SimpleNamespace(
            itemByProductType=lambda kind: design if kind == "DesignProductType" else None
        )
        self.dataFile = None
        self.isSaved = False
        self.owned = owned
        self.close_calls = []

source_appearance = Appearance(source_id, "Library Source")
if mode == "duplicate-design":
    source_appearance.name = "Renamed Copy"
    canonical = Appearance(source_id, source_id)
    target_appearances = Appearances([source_appearance, canonical])
elif mode == "duplicate-name":
    target_appearances = Appearances([Appearance("existing-id", "Duplicate")])
else:
    target_appearances = Appearances(
        [source_appearance] if mode in ("design", "bad-readback") else [],
        supports_add=mode != "no-neutral-add",
    )
target_design = Design(target_appearances)
peer_design = Design(Appearances([Appearance("peer-style", "Peer Style")]))
target_creation_id = (
    "different-creation-id" if mode == "wrong-document" else fixture_creation_id
)
target = Document(fixture_name, target_creation_id, target_design, True)
peer = Document("Peer Document", "peer-creation-id", peer_design, False)
documents = Items([peer, target])
libraries = []
if mode in ("library", "duplicate-libraries", "library-collision"):
    library_appearances = Appearances([source_appearance])
    libraries = [
        types.SimpleNamespace(
            id=library_id,
            name="Fixture Library",
            appearances=library_appearances,
        )
    ]
    target_appearances.values = (
        [Appearance(source_id, "Existing Local")] if mode == "library-collision" else []
    )
if mode == "duplicate-libraries":
    libraries.append(
        types.SimpleNamespace(
            id=library_id,
            name="Duplicate Library",
            appearances=Appearances([Appearance(source_id, "Other Source")]),
        )
    )

adsk = types.ModuleType("adsk")
adsk.__path__ = []
adsk.core = types.ModuleType("adsk.core")
adsk.fusion = types.ModuleType("adsk.fusion")
if mode != "no-neutral-add":
    adsk.core.AppearanceSurfaceTypes = types.SimpleNamespace(
        OpaqueAppearanceSurface="opaque",
        MetalAppearanceSurface="metal",
        TransparentAppearanceSurface="transparent",
    )
adsk.core.FloatProperty = types.SimpleNamespace(
    cast=lambda value: value if isinstance(value, FloatProperty) else None
)
adsk.core.IntegerProperty = types.SimpleNamespace(cast=lambda value: None)
adsk.core.BooleanProperty = types.SimpleNamespace(cast=lambda value: None)
adsk.core.StringProperty = types.SimpleNamespace(cast=lambda value: None)
adsk.core.ColorProperty = types.SimpleNamespace(cast=lambda value: None)
adsk.core.ChoiceProperty = types.SimpleNamespace(cast=lambda value: None)
adsk.core.AppearanceTextureProperty = types.SimpleNamespace(cast=lambda value: None)
app = types.SimpleNamespace(
    documents=documents,
    activeDocument=peer,
    materialLibraries=Items(libraries),
)
adsk.core.Application = types.SimpleNamespace(get=lambda: app)
adsk.fusion.Design = types.SimpleNamespace(
    cast=lambda value: value if value is target_design else None
)
sys.modules.update(
    {"adsk": adsk, "adsk.core": adsk.core, "adsk.fusion": adsk.fusion}
)

target.close = lambda save_changes: (
    target.close_calls.append(save_changes),
    documents.values.remove(target),
    True,
)[-1]
captured = io.StringIO()
outcome = {}
try:
    with contextlib.redirect_stdout(captured):
        exec(compile(${JSON.stringify(code)}, "<appearance-create-offline>", "exec"), {})
    outcome["result"] = json.loads(captured.getvalue())
    actual_id = outcome["result"]["id"]
    readback = [
        value for value in target_design.appearances.values if value.id == actual_id
    ]
    outcome["readbackExact"] = (
        len(readback) == 1 and readback[0].name == outcome["result"]["created"]["name"]
    )
except Exception as error:
    outcome["errorType"] = type(error).__name__
    outcome["error"] = str(error)

outcome["activeIsPeer"] = app.activeDocument is peer
outcome["targetIdentityExact"] = (
    target.name == fixture_name and target.creationId == fixture_creation_id
)
outcome["copyCalls"] = target_design.appearances.copy_calls
outcome["addCalls"] = target_design.appearances.add_calls
if "result" in outcome and target.owned:
    outcome["closeGuardPassed"] = False
    matches = [
        value for value in app.documents.values
        if value.name == fixture_name and value.creationId == fixture_creation_id
    ]
    if (
        len(matches) == 1
        and matches[0] is target
        and target.dataFile is None
        and target.isSaved is False
        and target.owned is True
        and outcome["readbackExact"] is True
    ):
        outcome["closeGuardPassed"] = True
        target.close(False)
else:
    outcome["closeGuardPassed"] = False
outcome["closeCalls"] = target.close_calls
outcome["fixtureAbsent"] = not any(
    value.creationId == fixture_creation_id for value in app.documents.values
)
outcome["peerPresent"] = any(value is peer for value in app.documents.values)
print(json.dumps(outcome))
`;

const inspectPython = (source: string) => {
  const result = spawnSync(
    process.env["FMCAD_PYTHON"] ?? process.env["PYTHON"] ?? "python3",
    [
      "-I",
      "-S",
      "-B",
      "-c",
      [
        "import ast, json, sys",
        "tree = ast.parse(sys.stdin.read())",
        "functions = [node.name for node in tree.body if isinstance(node, ast.FunctionDef)]",
        "classes = [node.name for node in ast.walk(tree) if isinstance(node, ast.ClassDef)]",
        "calls = [",
        "    ast.unparse(node) for node in ast.walk(tree)",
        "    if isinstance(node, ast.Call) and isinstance(node.func, ast.Attribute)",
        "    and node.func.attr in ('add', 'addByCopy', 'close')",
        "]",
        "imports = []",
        "for node in ast.walk(tree):",
        "    if isinstance(node, ast.Import):",
        "        imports.extend(alias.name for alias in node.names)",
        "    elif isinstance(node, ast.ImportFrom):",
        "        imports.extend((node.module or '') + '.' + alias.name for alias in node.names)",
        "print(json.dumps({'functions': functions, 'classes': classes, 'calls': calls, 'imports': imports}))",
        "",
      ].join("\n"),
    ],
    { encoding: "utf8", input: source }
  );
  assert.equal(result.status, 0, result.stderr);
  return JSON.parse(result.stdout) as {
    functions: string[];
    classes: string[];
    calls: string[];
    imports: string[];
  };
};

const methodFunctions = (code: string) =>
  inspectPython(code)
    .functions.filter((name) => name.startsWith("_appearance_create_"))
    .sort();

const expectedFunctions = {
  common: [
    "_appearance_create_name_guard",
    "_appearance_create_value",
    "_appearance_create_property_type",
    "_appearance_create_property_value",
    "_appearance_create_property_info",
    "_appearance_create_properties",
  ],
  designCopy: [
    "_appearance_create_copy_design",
    "_appearance_create_copy_result",
    "_appearance_create_require_result",
    "_appearance_create_resolve",
  ],
  libraryCopy: [
    "_appearance_create_copy_library",
    "_appearance_create_copy_result",
    "_appearance_create_library_source",
    "_appearance_create_require_result",
    "_appearance_create_resolve",
  ],
  neutral: [
    "_appearance_create_neutral",
    "_appearance_create_neutral_result",
    "_appearance_create_require_result",
  ],
};

const expectedClosure = (variant: "designCopy" | "libraryCopy" | "neutral") =>
  [...expectedFunctions.common, ...expectedFunctions[variant]]
    .sort()
    .concat()
    .sort();

const removeTopLevelFunction = (source: string, name: string) => {
  const start = source.indexOf(`def ${name}(`);
  assert.notEqual(start, -1, `missing mutation target ${name}`);
  const end = source.indexOf("\ndef ", start + 1);
  assert.notEqual(end, -1, `could not find the end of ${name}`);
  return source.slice(0, start) + source.slice(end + 1);
};

test("appearance.create is loaded as one public document method", () => {
  const methods = loadCadMethodModules(
    path.resolve(__dirname, "../src/cad/methods")
  );
  assert.equal(
    methods.filter((method) => method.operation === "appearance.create").length,
    1
  );
});

test("appearance.create emits an independently asserted per-input minimum", () => {
  const designCopy = prepare({
    name: "Design Copy",
    id: fixture.anchor.sourceId,
  });
  const libraryCopy = prepare({
    name: fixture.anchor.copyName,
    id: fixture.anchor.sourceId,
    library: fixture.anchor.libraryId,
    surfaceType: 12,
  });
  const neutralDefault = prepare({ name: "Neutral" });
  const neutralMetal = prepare({ name: "Metal", surfaceType: "metal" });
  const neutralTransparent = prepare({
    name: "Transparent",
    surfaceType: "transparent",
  });

  for (const [prepared, variant] of [
    [designCopy, "designCopy"],
    [libraryCopy, "libraryCopy"],
    [neutralDefault, "neutral"],
    [neutralMetal, "neutral"],
    [neutralTransparent, "neutral"],
  ] as const) {
    const code = prepared.request.code;
    assert.deepEqual(
      methodFunctions(code),
      expectedClosure(variant),
      `${variant} source closure`
    );
    assert.deepEqual(prepared.request.document, document);
    assert.equal(prepared.request.resultMode, "none");
    assert.equal(prepared.sourceHash, sha256(code));
    assert.match(code, /_cad_document_target_identity/);
    assert.match(code, /doc-id mismatch/);
    assert.doesNotMatch(
      code,
      /appearance\.edit|appearance\.texture|material\.create|styles\.report|CadContext|_cad_entity_context/
    );
  }

  assert.doesNotMatch(
    designCopy.request.code,
    /materialLibraries|AppearanceSurfaceTypes|\.add\s*\(/
  );
  assert.match(libraryCopy.request.code, /materialLibraries/);
  assert.match(
    libraryCopy.request.code,
    /Design-local ID\/name collision: no equivalence assumed/
  );
  assert.doesNotMatch(libraryCopy.request.code, /AppearanceSurfaceTypes/);
  for (const prepared of [neutralDefault, neutralMetal, neutralTransparent]) {
    assert.doesNotMatch(
      prepared.request.code,
      /addByCopy|appearance ID: no match/
    );
    assert.doesNotMatch(
      prepared.request.code,
      /materialLibraries|library-source/
    );
  }
  assert.match(neutralDefault.request.code, /OpaqueAppearanceSurface/);
  assert.doesNotMatch(neutralDefault.request.code, /MetalAppearanceSurface/);
  assert.match(neutralMetal.request.code, /MetalAppearanceSurface/);
  assert.doesNotMatch(
    neutralMetal.request.code,
    /TransparentAppearanceSurface/
  );
  assert.match(neutralTransparent.request.code, /TransparentAppearanceSurface/);

  const designTypes = inspectPython(designCopy.request.code).classes.filter(
    (name) => name.startsWith("_AppearanceCreate")
  );
  const libraryTypes = inspectPython(libraryCopy.request.code).classes.filter(
    (name) => name.startsWith("_AppearanceCreate")
  );
  const neutralTypes = inspectPython(
    neutralDefault.request.code
  ).classes.filter((name) => name.startsWith("_AppearanceCreate"));
  assert.equal(designTypes.includes("_AppearanceCreateLibrary"), false);
  assert.equal(designTypes.includes("_AppearanceCreateAdder"), false);
  assert.equal(libraryTypes.includes("_AppearanceCreateLibrary"), true);
  assert.equal(libraryTypes.includes("_AppearanceCreateLibraries"), true);
  assert.equal(libraryTypes.includes("_AppearanceCreateAdder"), false);
  assert.equal(neutralTypes.includes("_AppearanceCreateLibrary"), false);
  assert.equal(neutralTypes.includes("_AppearanceCreateAdder"), true);
  assert.doesNotMatch(neutralDefault.request.code, /def addByCopy/);

  const withUnrelatedDefinition =
    designCopy.request.code +
    "\ndef _appearance_create_unrelated_helper() -> None:\n    pass\n";
  assert.throws(() =>
    assert.deepEqual(
      methodFunctions(withUnrelatedDefinition),
      expectedClosure("designCopy")
    )
  );

  const withoutRequiredResolver = removeTopLevelFunction(
    designCopy.request.code,
    "_appearance_create_resolve"
  );
  const missingResolver = runPython(withoutRequiredResolver, "design");
  assert.equal(missingResolver.status, 0, missingResolver.stderr);
  assert.equal(JSON.parse(missingResolver.stdout).errorType, "NameError");
  assert.deepEqual(JSON.parse(missingResolver.stdout).copyCalls, []);
});

test("appearance.create keeps exact design/library copy semantics and reads the actual ID", () => {
  const local = runPython(
    prepare({ name: "Design Copy", id: fixture.anchor.sourceId }).request.code,
    "design"
  );
  assert.equal(local.status, 0, local.stdout + local.stderr);
  const localResult = JSON.parse(local.stdout) as {
    result: {
      id: string;
      created: { id: string; name: string };
      copiedFrom: string;
      resolution: { precedence: string };
      properties: Array<{ id: string; type: string; isReadOnly: boolean }>;
    };
    readbackExact: boolean;
    activeIsPeer: boolean;
    targetIdentityExact: boolean;
    closeGuardPassed: boolean;
    copyCalls: Array<[string, string]>;
    addCalls: unknown[];
    closeCalls: boolean[];
    fixtureAbsent: boolean;
    peerPresent: boolean;
  };
  assert.equal(localResult.result.id, "actual-copy-id");
  assert.equal(localResult.result.created.id, "actual-copy-id");
  assert.equal(localResult.result.created.name, "Design Copy");
  assert.equal(localResult.result.copiedFrom, fixture.anchor.sourceId);
  assert.equal(localResult.result.resolution.precedence, "unique");
  assert.deepEqual(localResult.result.properties, [
    {
      id: "surface_roughness",
      name: "Roughness",
      isReadOnly: false,
      type: "FloatProperty",
      units: "unitless",
      value: 0.4,
      hasConnectedTexture: false,
      hasLimits: false,
    },
  ]);
  assert.equal(localResult.readbackExact, true);
  assert.equal(localResult.activeIsPeer, true);
  assert.equal(localResult.targetIdentityExact, true);
  assert.equal(localResult.closeGuardPassed, true);
  assert.deepEqual(localResult.copyCalls, [
    [fixture.anchor.sourceId, "Design Copy"],
  ]);
  assert.deepEqual(localResult.addCalls, []);
  assert.deepEqual(localResult.closeCalls, [false]);
  assert.equal(localResult.fixtureAbsent, true);
  assert.equal(localResult.peerPresent, true);

  const library = runPython(
    prepare({
      name: fixture.anchor.copyName,
      id: fixture.anchor.sourceId,
      library: fixture.anchor.libraryId,
    }).request.code,
    "library"
  );
  assert.equal(library.status, 0, library.stdout + library.stderr);
  const libraryResult = JSON.parse(library.stdout) as {
    result: {
      id: string;
      copiedFrom: string;
      requested: { id: string; library: string };
    };
    readbackExact: boolean;
    closeGuardPassed: boolean;
    copyCalls: Array<[string, string]>;
    closeCalls: boolean[];
    fixtureAbsent: boolean;
  };
  assert.equal(libraryResult.result.id, "actual-copy-id");
  assert.equal(libraryResult.result.copiedFrom, fixture.anchor.sourceId);
  assert.deepEqual(libraryResult.result.requested, {
    id: fixture.anchor.sourceId,
    library: fixture.anchor.libraryId,
  });
  assert.equal(libraryResult.readbackExact, true);
  assert.equal(libraryResult.closeGuardPassed, true);
  assert.deepEqual(libraryResult.copyCalls, [
    [fixture.anchor.sourceId, fixture.anchor.copyName],
  ]);
  assert.deepEqual(libraryResult.closeCalls, [false]);
  assert.equal(libraryResult.fixtureAbsent, true);
});

test("appearance.create preserves duplicate resolution, source guards, and neutral SDK gates", () => {
  const duplicateName = runPython(
    prepare({ name: "Duplicate", id: fixture.anchor.sourceId }).request.code,
    "duplicate-name"
  );
  assert.equal(
    duplicateName.status,
    0,
    duplicateName.stdout + duplicateName.stderr
  );
  assert.match(
    JSON.parse(duplicateName.stdout).error,
    /already exists in the Design/
  );
  assert.deepEqual(JSON.parse(duplicateName.stdout).copyCalls, []);

  const wrongDocument = runPython(
    prepare({ name: "Wrong Target", id: fixture.anchor.sourceId }).request.code,
    "wrong-document"
  );
  assert.equal(
    wrongDocument.status,
    0,
    wrongDocument.stdout + wrongDocument.stderr
  );
  assert.match(JSON.parse(wrongDocument.stdout).error, /doc-id mismatch/);
  assert.equal(JSON.parse(wrongDocument.stdout).targetIdentityExact, false);
  assert.deepEqual(JSON.parse(wrongDocument.stdout).copyCalls, []);

  const badReadback = runPython(
    prepare({ name: "Unverified Copy", id: fixture.anchor.sourceId }).request
      .code,
    "bad-readback"
  );
  assert.equal(badReadback.status, 0, badReadback.stdout + badReadback.stderr);
  assert.equal(JSON.parse(badReadback.stdout).readbackExact, false);
  assert.equal(JSON.parse(badReadback.stdout).closeGuardPassed, false);
  assert.deepEqual(JSON.parse(badReadback.stdout).closeCalls, []);
  assert.equal(JSON.parse(badReadback.stdout).fixtureAbsent, false);

  const duplicate = runPython(
    prepare({ name: "Resolved Copy", id: fixture.anchor.sourceId }).request
      .code,
    "duplicate-design"
  );
  assert.equal(duplicate.status, 0, duplicate.stdout + duplicate.stderr);
  const duplicateResult = JSON.parse(duplicate.stdout) as {
    result: {
      created: { id: string };
      resolution: { precedence: string; candidates: unknown[] };
      warnings: string[];
    };
  };
  assert.equal(duplicateResult.result.resolution.precedence, "canonical-name");
  assert.equal(duplicateResult.result.resolution.candidates.length, 2);
  assert.match(duplicateResult.result.warnings[0]!, /not unique/);

  const collision = runPython(
    prepare({
      name: "Safe New Name",
      id: fixture.anchor.sourceId,
      library: fixture.anchor.libraryId,
    }).request.code,
    "library-collision"
  );
  assert.equal(collision.status, 0, collision.stdout + collision.stderr);
  assert.match(
    JSON.parse(collision.stdout).error,
    /Design-local ID\/name collision/
  );
  assert.deepEqual(JSON.parse(collision.stdout).copyCalls, []);

  const duplicateLibraries = runPython(
    prepare({
      name: "Library Copy",
      id: fixture.anchor.sourceId,
      library: fixture.anchor.libraryId,
    }).request.code,
    "duplicate-libraries"
  );
  assert.equal(duplicateLibraries.status, 0, duplicateLibraries.stdout);
  assert.equal(
    JSON.parse(duplicateLibraries.stdout).error,
    "Loaded library ID: expected one match, found 2"
  );

  const neutral = runPython(
    prepare({ name: "Metal", surfaceType: "metal" }).request.code,
    "neutral"
  );
  assert.equal(neutral.status, 0, neutral.stdout + neutral.stderr);
  assert.equal(JSON.parse(neutral.stdout).result.id, "actual-neutral-id");
  assert.deepEqual(JSON.parse(neutral.stdout).addCalls, [["Metal", "metal"]]);
  assert.deepEqual(JSON.parse(neutral.stdout).closeCalls, [false]);

  const noNeutralAdd = runPython(
    prepare({ name: "No Add" }).request.code,
    "no-neutral-add"
  );
  assert.equal(
    noNeutralAdd.status,
    0,
    noNeutralAdd.stdout + noNeutralAdd.stderr
  );
  assert.match(
    JSON.parse(noNeutralAdd.stdout).error,
    /Installed SDK cannot create a neutral appearance/
  );
  assert.deepEqual(JSON.parse(noNeutralAdd.stdout).addCalls, []);
});

test("appearance.create validates inputs before preparing any Python payload", () => {
  for (const input of [
    null,
    [],
    {},
    { name: "" },
    { name: "   " },
    { name: "Copy", id: "" },
    { name: "Copy", id: 2 },
    { name: "Copy", id: "source", library: "" },
    { name: "Copy", id: "source", library: 2 },
    { name: "Neutral", surfaceType: "gloss" },
    { name: "Neutral", surfaceType: null },
    { name: "Copy", extra: true },
  ] as const) {
    assert.throws(() => prepare(input as JsonValue));
  }

  const ignoredNeutralLibrary = prepare({
    name: "Neutral",
    library: 12,
  });
  assert.doesNotMatch(ignoredNeutralLibrary.request.code, /materialLibraries/);
  const ignoredCopySurface = prepare({
    name: "Copy",
    id: "source",
    surfaceType: 12,
  });
  assert.doesNotMatch(
    ignoredCopySurface.request.code,
    /AppearanceSurfaceTypes/
  );
});

test("appearance.create offline qualification stays pending and binds typed candidate hashes", () => {
  const prepared = prepare({
    name: fixture.anchor.copyName,
    id: fixture.anchor.sourceId,
    library: fixture.anchor.libraryId,
  });
  const native = preparePinnedPython(
    prepared.request.code,
    prepared.request.document,
    prepared.request.resultMode,
    prepared.request.activateDocument,
    prepared.request.documentBinding,
    [],
    prepared.typeCheckPrelude
  );
  const rpcPayload = {
    jsonrpc: "2.0",
    id: prepared.request.requestId,
    method: "tools/call",
    params: {
      name: "execute_python",
      arguments: { code: native.code, persistent: false },
    },
  };
  const captureDirectory = mkdtempSync(
    path.join(tmpdir(), "appearance-create-wire-")
  );
  try {
    const captureWire = createWireCapture(captureDirectory);
    assert.ok(captureWire);
    captureWire(rpcPayload);
    const capturedFiles = readdirSync(captureDirectory);
    const rpcFile = capturedFiles.find((file) => file.endsWith(".rpc.json"));
    const nativeFile = capturedFiles.find((file) => file.endsWith(".py"));
    assert.ok(rpcFile);
    assert.ok(nativeFile);
    const rpcBytes = readFileSync(path.join(captureDirectory, rpcFile), "utf8");
    const capturedNative = readFileSync(
      path.join(captureDirectory, nativeFile),
      "utf8"
    );
    const evidence = {
      caller: {
        sha256: sha256(prepared.request.code),
        bytes: Buffer.byteLength(prepared.request.code, "utf8"),
      },
      native: {
        sourceHash: native.sourceHash,
        wireHash: native.wireHash,
        sha256: sha256(capturedNative),
        bytes: Buffer.byteLength(capturedNative, "utf8"),
      },
      rpc: {
        sha256: sha256(rpcBytes),
        bytes: Buffer.byteLength(rpcBytes, "utf8"),
        codeHash: sha256(capturedNative),
      },
      grantBinding: {
        state: fixture.grantBinding.state,
        approved: fixture.grantBinding.approved,
        grantDigest: fixture.grantBinding.grantDigest,
        candidate: {
          callerHash: sha256(prepared.request.code),
          nativeWireHash: native.wireHash,
          rpcPayloadHash: sha256(rpcBytes),
        },
      },
    };

    assert.equal(rpcBytes, JSON.stringify(rpcPayload));
    assert.equal(capturedNative, native.code);
    assert.equal(path.basename(rpcFile, ".rpc.json"), evidence.rpc.sha256);
    assert.equal(fixture.state, "PENDING");
    assert.equal(fixture.approved, false);
    assert.deepEqual(fixture.grantBinding, {
      state: "PENDING",
      approved: false,
      grantDigest: null,
    });
    assert.equal(fixture.document.owned, true);
    assert.equal(fixture.document.saved, false);
    assert.equal(fixture.document.fileId, null);
    assert.equal(fixture.readback.targetIdentity, "name+creationId");
    assert.equal(
      fixture.readback.createdIdentity,
      "actual returned appearance ID"
    );
    assert.equal(fixture.cleanup.call, "close(False)");
    assert.equal(fixture.cleanup.verifyAbsentByCreationId, true);
    assert.equal(evidence.caller.sha256, prepared.sourceHash);
    assert.equal(evidence.native.sourceHash, prepared.sourceHash);
    assert.equal(evidence.native.wireHash, evidence.native.sha256);
    assert.equal(evidence.rpc.codeHash, evidence.native.sha256);
    assert.deepEqual(evidence.grantBinding, {
      state: "PENDING",
      approved: false,
      grantDigest: null,
      candidate: {
        callerHash: evidence.caller.sha256,
        nativeWireHash: evidence.native.wireHash,
        rpcPayloadHash: evidence.rpc.sha256,
      },
    });
    assert.match(evidence.rpc.sha256, /^[a-f0-9]{64}$/);
    assert.equal(
      evidence.rpc.bytes,
      Buffer.byteLength(rpcBytes, "utf8"),
      "The pending RPC candidate must hash its exact serialized UTF-8 bytes."
    );
    assert.equal(prepared.request.documentBinding, undefined);
    assert.equal(prepared.request.activateDocument, undefined);
    assert.deepEqual(prepared.request.document, document);
  } finally {
    rmSync(captureDirectory, { recursive: true, force: true });
  }
});

test("appearance.create variants pass strict pinned SDK Python admission", async () => {
  const admission = createPythonAdmission({
    typingRoot: path.resolve(sourceRoot, "runtime/python/typing"),
    ...(process.env["FMCAD_PYTHON"]
      ? { pythonExecutable: process.env["FMCAD_PYTHON"] }
      : {}),
    pythonVersion: "3.12",
    pythonPlatform: "Linux",
  });
  for (const data of [
    { name: fixture.anchor.copyName, id: fixture.anchor.sourceId },
    {
      name: fixture.anchor.copyName,
      id: fixture.anchor.sourceId,
      library: fixture.anchor.libraryId,
    },
    { name: "Neutral" },
    { name: "Metal", surfaceType: "metal" },
    { name: "Transparent", surfaceType: "transparent" },
  ]) {
    const prepared = prepare(data);
    const native = preparePinnedPython(
      prepared.request.code,
      prepared.request.document,
      prepared.request.resultMode,
      prepared.request.activateDocument,
      prepared.request.documentBinding,
      [],
      prepared.typeCheckPrelude
    );
    await admission.check(admission.prepare(prepared.request.code));
    await admission.check(admission.prepare(native.admissionCode));
  }
});
