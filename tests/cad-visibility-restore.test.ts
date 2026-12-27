import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import path from "node:path";
import test from "node:test";
import type { DocumentPin, JsonValue } from "../src/contracts";
import { createCadRuntime, loadCadMethodModules } from "../src/cad";
import { createPythonAdmission } from "../src/python";
import { preparePinnedPython } from "../src/runtime/python";

const root = process.cwd();
const modules = loadCadMethodModules(
  path.resolve(__dirname, "../src/cad/methods")
);
const method = modules.find(
  (candidate) => candidate.operation === "visibility.restore"
);
assert.ok(method);

const pin: DocumentPin = {
  name: "Visibility restore fixture",
  creationId: "visibility-restore-creation",
};
const documentIdentity = {
  creationId: pin.creationId,
  name: pin.name,
  dataFileId: null,
};
const bodyRef = {
  token: "body-token",
  kind: "body",
  name: "Housing",
  component: { kind: "component", name: "root" },
};
const state = {
  document: documentIdentity,
  items: [{ ref: bodyRef, isLightBulbOn: true }],
};
const runtime = createCadRuntime({ sourceRoot: root, methods: [method] });

const prepare = (
  inputState: JsonValue = state,
  document: DocumentPin = pin,
  data: JsonValue = { state: inputState }
) =>
  runtime.prepare({
    operation: "visibility.restore",
    data,
    document,
    requestId: "visibility-restore-offline",
  });

const pythonHarness = (code: string) => `
import contextlib, io, json, sys, types

adsk = types.ModuleType("adsk")
adsk.__path__ = []
adsk.core = types.ModuleType("adsk.core")
adsk.fusion = types.ModuleType("adsk.fusion")
sys.modules.update({
    "adsk": adsk,
    "adsk.core": adsk.core,
    "adsk.fusion": adsk.fusion,
})

class Collection:
    def __init__(self, values=()):
        self.values = list(values)
    @property
    def count(self):
        return len(self.values)
    def item(self, index):
        return self.values[index]

class Root:
    objectType = "adsk::fusion::Component"
    name = "Root"
    entityToken = "root-token"
    def __init__(self):
        self.allOccurrences = Collection()

root_component = Root()

class Entity:
    objectType = "adsk::fusion::BRepBody"
    def __init__(self, token, name, visible):
        self.entityToken = token
        self.name = name
        self.parentComponent = root_component
        self.isLightBulbOn = visible
        self.writes = []
    @property
    def isVisible(self):
        return self.isLightBulbOn
    def __setattr__(self, name, value):
        if name == "isLightBulbOn" and hasattr(self, "isLightBulbOn"):
            self.writes.append(value)
        object.__setattr__(self, name, value)

body = Entity("body-token", "Housing", False)
other = Entity("other-token", "Other", False)
root_component.bRepBodies = Collection([body, other])

class Design:
    def __init__(self, doc):
        self.parentDocument = doc
        self.rootComponent = root_component
        self.entities = {body.entityToken: body, other.entityToken: other}
    def findEntityByToken(self, token):
        entity = self.entities.get(token)
        return [] if entity is None else [entity]

class Products:
    def __init__(self, design):
        self.design = design
    def itemByProductType(self, product_type):
        assert product_type == "DesignProductType"
        return self.design

class Document:
    name = ${JSON.stringify(pin.name)}
    creationId = ${JSON.stringify(pin.creationId)}
    dataFile = None
    isValid = True
    allDocumentReferences = types.SimpleNamespace(count=0)

doc = Document()
design = Design(doc)
doc.products = Products(design)
adsk.fusion.Design = types.SimpleNamespace(cast=lambda value: value)

class Documents(Collection):
    pass

app = types.SimpleNamespace(documents=Documents([doc]))
adsk.core.Application = types.SimpleNamespace(get=lambda: app)
program = ${JSON.stringify(code)}
captured = io.StringIO()
outcome = {}
try:
    with contextlib.redirect_stdout(captured):
        exec(compile(program, "<visibility-restore>", "exec"), globals())
    outcome["result"] = json.loads(captured.getvalue())
except Exception as error:
    outcome["errorType"] = type(error).__name__
    outcome["error"] = str(error)
outcome["bulbs"] = [body.isLightBulbOn, other.isLightBulbOn]
outcome["writes"] = [body.writes, other.writes]
print(json.dumps(outcome, allow_nan=False))
`;

const runPython = (code: string) =>
  spawnSync(
    process.env["PYTHON"] ?? "python3",
    ["-I", "-S", "-B", "-c", pythonHarness(code)],
    {
      encoding: "utf8",
      timeout: 15_000,
      maxBuffer: 1024 * 1024,
    }
  );

test("visibility.restore emits and executes only its document and token-ref closure", () => {
  const prepared = prepare();
  const code = prepared.request.code;
  assert.deepEqual(prepared.request.document, pin);
  assert.equal(
    prepared.artifact.sha256,
    createHash("sha256").update(code).digest("hex")
  );
  for (const required of [
    "def visibility_restore(",
    "def _visibility_restore_resolve_0(",
    "def _visibility_restore_serialize_0(",
    "def _cad_document_target_identity(",
    "def _cad_document_design(",
  ])
    assert.ok(code.includes(required), required);
  for (const unrelated of [
    "class CadContext",
    "def _cad_resolve_basic_reference_full(",
    "def _cad_basic_reference_name_candidates(",
    "def _visibility_restore_owner(",
    "def _visibility_restore_ref(",
    "def _visibility_restore_proxy(",
    "createForAssemblyContext",
    "allOccurrences",
    "constructionPlanes",
    "profileLoops",
    "def camera_restore(",
    "def visibility_show(",
    "def _io_visibility(",
  ])
    assert.ok(!code.includes(unrelated), unrelated);

  const result = runPython(code);
  assert.equal(result.error, undefined, result.error?.message);
  assert.equal(result.status, 0, result.stdout + result.stderr);
  const output = JSON.parse(result.stdout) as {
    error?: string;
    result?: {
      restoreState: {
        items: { isLightBulbOn: boolean }[];
      };
      items: { isLightBulbOn: boolean; isVisible: boolean }[];
      limitations: string[];
    };
    bulbs: boolean[];
    writes: boolean[][];
  };
  assert.equal(output.error, undefined);
  assert.deepEqual(output.result?.restoreState.items, [
    { ref: bodyRef, isLightBulbOn: false },
  ]);
  assert.deepEqual(output.result?.items, [
    { ref: bodyRef, isLightBulbOn: true, isVisible: true },
  ]);
  assert.deepEqual(output.result?.limitations, [
    "Only specified light bulbs change; ancestor and folder visibility can still hide entities.",
  ]);
  assert.deepEqual(output.bulbs, [true, false]);
  assert.deepEqual(output.writes, [[true], []]);

  const duplicate = {
    ...state,
    items: [
      { ref: bodyRef, isLightBulbOn: true },
      { ref: bodyRef, isLightBulbOn: false },
    ],
  };
  const duplicateCode = prepare(duplicate).request.code;
  assert.equal(
    (duplicateCode.match(/def _visibility_restore_resolve_/g) ?? []).length,
    1
  );
  assert.equal(
    (duplicateCode.match(/def _visibility_restore_serialize_/g) ?? []).length,
    1
  );
  assert.match(
    duplicateCode,
    /_visibility_restore_resolvers.*_visibility_restore_resolve_0.*_visibility_restore_resolve_0/
  );
  const duplicateResult = runPython(duplicateCode);
  assert.equal(
    duplicateResult.status,
    0,
    duplicateResult.stdout + duplicateResult.stderr
  );
  const duplicateOutput = JSON.parse(duplicateResult.stdout) as {
    error?: string;
    bulbs: boolean[];
    writes: boolean[][];
  };
  assert.equal(duplicateOutput.error, undefined);
  assert.deepEqual(duplicateOutput.bulbs, [false, false]);
  assert.deepEqual(duplicateOutput.writes, [[true, false], []]);

  const missingResolver = runPython(
    code.replace(
      "def _visibility_restore_unique(",
      "def _visibility_restore_removed_unique("
    )
  );
  assert.equal(missingResolver.status, 0, missingResolver.stdout);
  const missingResolverOutput = JSON.parse(missingResolver.stdout) as {
    error?: string;
    writes: boolean[][];
  };
  assert.match(
    missingResolverOutput.error ?? "",
    /_visibility_restore_unique.*not defined/
  );
  assert.deepEqual(missingResolverOutput.writes, [[], []]);
});

test("visibility.restore resolves a tokenless body ref by its scoped name", () => {
  const tokenless = {
    ...state,
    items: [{ ref: { ...bodyRef, token: null }, isLightBulbOn: true }],
  };
  const code = prepare(tokenless).request.code;
  assert.match(code, /_component_0\.bRepBodies/);
  assert.match(code, /getattr\(candidate, "name", None\) == "Housing"/);
  assert.doesNotMatch(code, /findEntityByToken/);
  assert.doesNotMatch(code, /allOccurrences|constructionPlanes|\.features/);
  const result = runPython(code);
  assert.equal(result.status, 0, result.stdout + result.stderr);
  const output = JSON.parse(result.stdout) as {
    error?: string;
    result?: { restoreState: { items: { ref: JsonValue }[] } };
    bulbs: boolean[];
    writes: boolean[][];
  };
  assert.equal(output.error, undefined);
  assert.deepEqual(output.bulbs, [true, false]);
  assert.deepEqual(output.writes, [[true], []]);
  assert.deepEqual(output.result?.restoreState.items, [
    { ref: bodyRef, isLightBulbOn: false },
  ]);

  const occurrenceScoped = {
    ...tokenless,
    items: [
      {
        ref: {
          ...bodyRef,
          token: null,
          occurrence: {
            kind: "occurrence",
            token: "occurrence-token",
            name: "Housing:1",
            path: "Root:1",
            component: { kind: "component", name: "root" },
          },
        },
        isLightBulbOn: true,
      },
    ],
  };
  const scopedCode = prepare(occurrenceScoped).request.code;
  assert.match(scopedCode, /def _visibility_restore_proxy\(/);
  assert.match(scopedCode, /createForAssemblyContext/);
  assert.match(scopedCode, /root\.allOccurrences/);
  assert.doesNotMatch(scopedCode, /profileLoops|constructionPlanes/);
});

test("visibility.restore resolves every reference before writing any light bulb", () => {
  const input = {
    document: documentIdentity,
    items: [
      { ref: bodyRef, isLightBulbOn: true },
      {
        ref: {
          token: "missing-token",
          kind: "body",
          name: "Missing",
          component: { kind: "component", name: "root" },
        },
        isLightBulbOn: true,
      },
    ],
  };
  const result = runPython(prepare(input).request.code);
  assert.equal(result.status, 0, result.stdout + result.stderr);
  const output = JSON.parse(result.stdout) as {
    error?: string;
    bulbs: boolean[];
    writes: boolean[][];
  };
  assert.match(output.error ?? "", /Entity token: expected one match, found 0/);
  assert.deepEqual(output.bulbs, [false, false]);
  assert.deepEqual(output.writes, [[], []]);
});

test("visibility.restore omits entity resolvers for an empty visibility state", () => {
  const empty = { document: documentIdentity, items: [] };
  const code = prepare(empty).request.code;
  assert.doesNotMatch(
    code,
    /_visibility_restore_unique|_visibility_restore_proxy|findEntityByToken|allOccurrences/
  );
  const result = runPython(code);
  assert.equal(result.status, 0, result.stdout + result.stderr);
  const output = JSON.parse(result.stdout) as {
    error?: string;
    result?: {
      restoreState: { items: JsonValue[] };
      items: JsonValue[];
    };
  };
  assert.equal(output.error, undefined);
  assert.deepEqual(output.result?.restoreState.items, []);
  assert.deepEqual(output.result?.items, []);
});

test("visibility.restore rejects a different document and non-boolean states before mutation", () => {
  const wrongDocument = {
    ...state,
    document: { ...documentIdentity, creationId: "different-document" },
  };
  const wrongDocumentResult = runPython(prepare(wrongDocument).request.code);
  assert.equal(wrongDocumentResult.status, 0, wrongDocumentResult.stderr);
  const wrongDocumentOutput = JSON.parse(wrongDocumentResult.stdout) as {
    error?: string;
    writes: boolean[][];
  };
  assert.match(wrongDocumentOutput.error ?? "", /different document/);
  assert.deepEqual(wrongDocumentOutput.writes, [[], []]);

  const nonBoolean = {
    ...state,
    items: [{ ref: bodyRef, isLightBulbOn: 1 }],
  };
  const nonBooleanResult = runPython(prepare(nonBoolean).request.code);
  assert.equal(nonBooleanResult.status, 0, nonBooleanResult.stderr);
  const nonBooleanOutput = JSON.parse(nonBooleanResult.stdout) as {
    error?: string;
    writes: boolean[][];
  };
  assert.match(nonBooleanOutput.error ?? "", /isLightBulbOn:boolean/);
  assert.deepEqual(nonBooleanOutput.writes, [[], []]);
});

test("visibility.restore passes strict Python admission for the Native payload and pin variants", async () => {
  const admission = createPythonAdmission({
    typingRoot: path.resolve(root, "runtime/python/typing"),
    pythonExecutable: process.env["FMCAD_PYTHON"] ?? "python3",
  });
  const documents: readonly DocumentPin[] = [
    pin,
    { name: pin.name, fileId: "visibility-file" },
    { name: pin.name, fileId: "visibility-file", version: 5 },
  ];
  for (const document of documents) {
    const prepared = prepare(state, document);
    const native = preparePinnedPython(
      prepared.request.code,
      prepared.request.document,
      prepared.request.resultMode
    ).code;
    const certificate = await admission.check(admission.prepare(native));
    assert.match(native, /"returnValue": str\(_swarm_scope\["_mcp_result"\]\)/);
    assert.match(native, /"swarmSourceHash": "[a-f0-9]{64}"/);
    assert.ok(native.includes(`"name": ${JSON.stringify(document.name)}`));
    if (document.creationId)
      assert.ok(
        native.includes(`"creationId": ${JSON.stringify(document.creationId)}`)
      );
    if (document.fileId)
      assert.ok(
        native.includes(`"fileId": ${JSON.stringify(document.fileId)}`)
      );
    if (document.version)
      assert.ok(native.includes(`"version": ${document.version}`));
    assert.equal(certificate.report.status, "passed");
    certificate.fence(native);
  }

  const emptyPrepared = prepare({ document: documentIdentity, items: [] });
  const emptyNative = preparePinnedPython(
    emptyPrepared.request.code,
    emptyPrepared.request.document,
    emptyPrepared.request.resultMode
  ).code;
  const emptyCertificate = await admission.check(
    admission.prepare(emptyNative)
  );
  assert.doesNotMatch(
    emptyNative,
    /_visibility_restore_unique|findEntityByToken/
  );
  assert.equal(emptyCertificate.report.status, "passed");
  emptyCertificate.fence(emptyNative);

  const tokenlessState = {
    ...state,
    items: [{ ref: { ...bodyRef, token: null }, isLightBulbOn: true }],
  };
  const tokenlessPrepared = prepare(tokenlessState);
  const tokenlessNative = preparePinnedPython(
    tokenlessPrepared.request.code,
    tokenlessPrepared.request.document,
    tokenlessPrepared.request.resultMode
  ).code;
  const tokenlessCertificate = await admission.check(
    admission.prepare(tokenlessNative)
  );
  assert.doesNotMatch(tokenlessNative, /findEntityByToken/);
  assert.equal(tokenlessCertificate.report.status, "passed");
  tokenlessCertificate.fence(tokenlessNative);

  const rootRef = { kind: "component", name: "root" };
  const variants: readonly {
    ref: JsonValue;
    requires: readonly string[];
    excludes: readonly string[];
  }[] = [
    {
      ref: { kind: "component", token: "component-token", name: "Part" },
      requires: ['findEntityByToken("component-token")'],
      excludes: ["allOccurrences", "bRepBodies", "allParameters"],
    },
    {
      ref: { kind: "component", token: null, name: "Part" },
      requires: ["design.allComponents", '== "Part"'],
      excludes: ["findEntityByToken", "allOccurrences", "bRepBodies"],
    },
    {
      ref: {
        kind: "occurrence",
        token: "occurrence-token",
        name: "Part:1",
        path: "Root:1",
        component: rootRef,
      },
      requires: [
        'findEntityByToken("occurrence-token")',
        "root.allOccurrences",
        "fullPathName",
      ],
      excludes: [
        "bRepBodies",
        "constructionPlanes",
        "createForAssemblyContext",
      ],
    },
    {
      ref: {
        kind: "occurrence",
        token: null,
        name: "Part:1",
        path: "Root:1",
        component: rootRef,
      },
      requires: ["root.allOccurrences", "fullPathName"],
      excludes: ["findEntityByToken", "bRepBodies", "createForAssemblyContext"],
    },
    {
      ref: { ...bodyRef, token: null },
      requires: ["_component_0.bRepBodies", '== "Housing"'],
      excludes: ["findEntityByToken", "allOccurrences", "constructionPlanes"],
    },
    {
      ref: {
        kind: "face",
        token: "face-token",
        name: "Face",
        component: rootRef,
      },
      requires: ['findEntityByToken("face-token")', '"BRepFace"'],
      excludes: [".faces", ".edges", ".vertices", "allOccurrences"],
    },
    {
      ref: { kind: "face", token: null, name: "Face", component: rootRef },
      requires: ["_component_0.bRepBodies", "_body_0.faces"],
      excludes: ["_body_0.edges", "_body_0.vertices", "allOccurrences"],
    },
    {
      ref: {
        kind: "edge",
        token: "edge-token",
        name: "Edge",
        component: rootRef,
      },
      requires: ['findEntityByToken("edge-token")', '"BRepEdge"'],
      excludes: [".faces", ".edges", ".vertices", "allOccurrences"],
    },
    {
      ref: { kind: "edge", token: null, name: "Edge", component: rootRef },
      requires: ["_component_0.bRepBodies", "_body_0.edges"],
      excludes: ["_body_0.faces", "_body_0.vertices", "allOccurrences"],
    },
    {
      ref: {
        kind: "vertex",
        token: "vertex-token",
        name: "Vertex",
        component: rootRef,
      },
      requires: ['findEntityByToken("vertex-token")', '"BRepVertex"'],
      excludes: [".faces", ".edges", ".vertices", "allOccurrences"],
    },
    {
      ref: { kind: "vertex", token: null, name: "Vertex", component: rootRef },
      requires: ["_component_0.bRepBodies", "_body_0.vertices"],
      excludes: ["_body_0.faces", "_body_0.edges", "allOccurrences"],
    },
    {
      ref: {
        kind: "sketch",
        token: "sketch-token",
        name: "Sketch",
        component: rootRef,
      },
      requires: ['findEntityByToken("sketch-token")', '"Sketch"'],
      excludes: [".sketches", ".profiles", "allOccurrences"],
    },
    {
      ref: { kind: "sketch", token: null, name: "Sketch", component: rootRef },
      requires: ["_component_0.sketches", '== "Sketch"'],
      excludes: ["bRepBodies", ".profiles", "allOccurrences"],
    },
    {
      ref: {
        kind: "profile",
        token: "profile-token",
        name: "Profile",
        component: rootRef,
        sketch: {
          kind: "sketch",
          token: "sketch-token",
          name: "Sketch",
          component: rootRef,
        },
        index: 0,
      },
      requires: [
        'findEntityByToken("profile-token")',
        ".profiles",
        '["index"] = 0',
      ],
      excludes: ["profileLoops", "bRepBodies", "allOccurrences"],
    },
    {
      ref: {
        kind: "profile",
        token: null,
        name: "Profile",
        component: rootRef,
        sketch: {
          kind: "sketch",
          token: null,
          name: "Sketch",
          component: rootRef,
        },
        index: 0,
      },
      requires: ["_component_0.sketches", ".profiles", '["index"] = 0'],
      excludes: ["profileLoops", "bRepBodies", "allOccurrences"],
    },
    {
      ref: {
        kind: "profile",
        token: null,
        name: "Profile",
        component: rootRef,
        sketch: {
          kind: "sketch",
          token: null,
          name: "Sketch",
          component: rootRef,
        },
        loopCount: 1,
      },
      requires: ["_component_0.sketches", ".profiles", ".profileLoops"],
      excludes: ["bRepBodies", "allOccurrences"],
    },
    {
      ref: {
        kind: "plane",
        token: "plane-token",
        name: "Plane",
        component: rootRef,
      },
      requires: ['findEntityByToken("plane-token")', '"ConstructionPlane"'],
      excludes: ["constructionPlanes", "constructionAxes", "allOccurrences"],
    },
    {
      ref: { kind: "plane", token: null, name: "Plane", component: rootRef },
      requires: ["_component_0.constructionPlanes"],
      excludes: ["constructionAxes", "bRepBodies", "allOccurrences"],
    },
    {
      ref: {
        kind: "axis",
        token: "axis-token",
        name: "Axis",
        component: rootRef,
      },
      requires: ['findEntityByToken("axis-token")', '"ConstructionAxis"'],
      excludes: ["constructionPlanes", "constructionAxes", "allOccurrences"],
    },
    {
      ref: { kind: "axis", token: null, name: "Axis", component: rootRef },
      requires: ["_component_0.constructionAxes"],
      excludes: ["constructionPlanes", "bRepBodies", "allOccurrences"],
    },
    {
      ref: {
        kind: "point",
        token: "point-token",
        name: "Point",
        component: rootRef,
      },
      requires: ['findEntityByToken("point-token")', '"SketchPoint"'],
      excludes: [
        "constructionPoints",
        ".sketchPoints",
        "bRepBodies",
        "allOccurrences",
      ],
    },
    {
      ref: { kind: "point", token: null, name: "Point", component: rootRef },
      requires: [
        "_component_0.constructionPoints",
        "_component_0.sketches",
        ".sketchPoints",
      ],
      excludes: [
        "bRepBodies",
        "constructionPlanes",
        ".profiles",
        "allOccurrences",
      ],
    },
    {
      ref: { kind: "parameter", token: "parameter-token", name: "Parameter" },
      requires: ['findEntityByToken("parameter-token")', '"ModelParameter"'],
      excludes: ["allParameters", "allOccurrences", "bRepBodies"],
    },
    {
      ref: { kind: "parameter", token: null, name: "Parameter" },
      requires: ["design.allParameters"],
      excludes: ["findEntityByToken", "allOccurrences", "bRepBodies"],
    },
    {
      ref: {
        kind: "feature",
        token: "feature-token",
        name: "Feature",
        component: rootRef,
      },
      requires: ['findEntityByToken("feature-token")', 'endswith("Feature")'],
      excludes: [".features", "bRepBodies", "allOccurrences"],
    },
    {
      ref: {
        kind: "feature",
        token: null,
        name: "Feature",
        component: rootRef,
      },
      requires: ["_component_0.features"],
      excludes: ["bRepBodies", "allOccurrences", "constructionPlanes"],
    },
    {
      ref: {
        kind: "body",
        token: null,
        name: "Housing",
        component: rootRef,
        occurrence: {
          kind: "occurrence",
          token: "occurrence-token",
          name: "Housing:1",
          path: "Root:1",
          component: rootRef,
        },
      },
      requires: [
        "def _visibility_restore_proxy(",
        "createForAssemblyContext",
        "root.allOccurrences",
      ],
      excludes: ["profileLoops", "constructionPlanes"],
    },
  ];
  const nativeVariants: string[] = [];
  for (const { ref, requires, excludes } of variants) {
    const variantState = {
      ...state,
      items: [{ ref, isLightBulbOn: false }],
    };
    const prepared = prepare(variantState);
    for (const fragment of requires)
      assert.ok(prepared.request.code.includes(fragment), fragment);
    for (const fragment of excludes)
      assert.ok(!prepared.request.code.includes(fragment), fragment);
    const native = preparePinnedPython(
      prepared.request.code,
      prepared.request.document,
      prepared.request.resultMode
    ).code;
    nativeVariants.push(native);
  }
  for (let start = 0; start < nativeVariants.length; start += 4) {
    const batch = nativeVariants.slice(start, start + 4);
    const certificates = await Promise.all(
      batch.map((native) => admission.check(admission.prepare(native)))
    );
    for (const [index, certificate] of certificates.entries()) {
      assert.equal(certificate.report.status, "passed");
      certificate.fence(batch[index]!);
    }
  }
});
