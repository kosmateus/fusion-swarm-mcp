import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { resolve } from "node:path";
import test from "node:test";
import {
  createCadRuntime,
  loadCadMethodModules,
  loadPackagedCadMethodModules,
} from "../src/cad/compiler";
import type { DocumentPin, JsonValue } from "../src/contracts";
import { createPythonAdmission } from "../src/python";
import { preparePinnedPython } from "../src/runtime/python";

const sourceRoot = resolve(__dirname, "../..");
const methodDirectory = resolve(__dirname, "../src/cad/methods");
const document: DocumentPin = {
  name: "Replace face offline fixture",
  creationId: "replace-face-offline",
};
const documentVersion: DocumentPin = {
  ...document,
  fileId: "replace-face-file",
  version: 4,
};
const validInput: JsonValue = {
  schemaVersion: 1,
  faces: [{ kind: "face", token: "face-token" }],
  replacement: { kind: "body", token: "surface-token" },
};

const runtime = () => {
  const method = loadCadMethodModules(methodDirectory).find(
    ({ operation }) => operation === "model.replace-face"
  );
  if (!method) throw new Error("model.replace-face is not registered");
  return createCadRuntime({
    sourceRoot,
    methods: [method],
    detachTypeCheckSources: true,
  });
};

const prepare = (
  data: JsonValue = validInput,
  target: DocumentPin = document
) =>
  runtime().prepare({
    operation: "model.replace-face",
    data,
    document: target,
    requestId: "replace-face-offline-request",
  });

const prepareWire = (
  data: JsonValue = validInput,
  target: DocumentPin = document
) => {
  const prepared = prepare(data, target);
  const wire = preparePinnedPython(
    prepared.request.code,
    prepared.request.document,
    prepared.request.resultMode,
    prepared.request.activateDocument,
    prepared.request.documentBinding,
    [],
    prepared.typeCheckPrelude
  );
  return { prepared, wire };
};

const runFakeFusion = (
  code: string,
  scenario: string,
  versioned = false
): { result: Record<string, unknown>; trace: string[] } => {
  const source = `import contextlib, io, json, sys, types
request = json.load(sys.stdin)
trace = []
scenario = request["scenario"]

class Collection:
    def __init__(self, items=()):
        self.items = list(items)
    @staticmethod
    def create():
        return Collection()
    def add(self, item):
        trace.append("collection.add")
        self.items.append(item)
        return True
    @property
    def count(self):
        return len(self.items)
    def item(self, index):
        return self.items[index]
    def __iter__(self):
        return iter(self.items)

core = types.ModuleType("adsk.core")
core.ObjectCollection = Collection
fusion = types.ModuleType("adsk.fusion")
fusion.DesignTypes = types.SimpleNamespace(ParametricDesignType=1)
fusion.FeatureHealthStates = types.SimpleNamespace(
    HealthyFeatureHealthState=0,
    WarningFeatureHealthState=1,
    ErrorFeatureHealthState=2,
    SuppressedFeatureHealthState=3,
)
adsk = types.ModuleType("adsk")
adsk.__path__ = []
adsk.core = core
adsk.fusion = fusion
sys.modules["adsk"] = adsk
sys.modules["adsk.core"] = core
sys.modules["adsk.fusion"] = fusion

class Component:
    objectType = "adsk::fusion::Component"
    entityToken = "component-token"
    assemblyContext = None
    def __init__(self):
        self.features = Features(self)

class Body:
    objectType = "adsk::fusion::BRepBody"
    assemblyContext = None
    isValid = True
    isVisible = True
    def __init__(self, token, solid, owner):
        self.entityToken = token
        self.isSolid = solid
        self.parentComponent = owner
        self.faces = Collection([object()])

class Face:
    objectType = "adsk::fusion::BRepFace"
    assemblyContext = None
    isValid = True
    def __init__(self, token, body):
        self.entityToken = token
        self.body = body

class Timeline:
    markerPosition = 2 if scenario == "timeline-rollback" else 3
    count = 3

class Snapshots:
    hasPendingSnapshot = scenario == "pending-snapshot"

class Design:
    designType = 1
    timeline = Timeline()
    snapshots = Snapshots()
    def __init__(self, document, root):
        self.parentDocument = document
        self.rootComponent = root
    def findEntityByToken(self, token):
        trace.append("find:" + token)
        if token == "face-token":
            return [face, face_two] if scenario == "ambiguous-face" else [face]
        if token == "face-two-token":
            return [face if scenario == "duplicate-face-alias" else face_two]
        if token == "surface-token":
            return [replacement]
        if token == "ambiguous-face-token":
            return [face, face_two]
        return []

design = None
class DesignApi:
    @staticmethod
    def cast(value):
        return value if value is design else None
fusion.Design = DesignApi

class ReplaceFaces:
    def createInput(self, sources, tangent_chain, targets):
        trace.append("createInput")
        assert tangent_chain is False
        assert sources.items == ([face, face_two] if scenario == "success-two" else [face])
        assert targets.items == [replacement]
        return object()
    def add(self, feature_input):
        trace.append("add")
        if scenario == "add-error":
            raise RuntimeError("kernel rejected replacement surface")
        if scenario == "visibility-changed":
            replacement.isVisible = False
        return Feature()

class Features:
    def __init__(self, owner):
        self.owner = owner
        self.replaceFaceFeatures = ReplaceFaces()
    def itemByName(self, name):
        return object() if scenario == "name-conflict" else None

component = Component()
source_body = Body("source-body-token", True, component)
replacement = Body(
    "surface-token",
    scenario == "solid-replacement",
    component if scenario != "mixed-owner" else Component(),
)
if scenario == "replacement-proxy":
    replacement.assemblyContext = object()
if scenario == "empty-surface":
    replacement.faces = Collection()
face = Face("face-token", source_body)
face_two = Face("face-two-token", source_body)
if scenario == "body-proxy":
    source_body.assemblyContext = object()
if scenario == "face-proxy":
    face.assemblyContext = object()

class Feature:
    objectType = "adsk::fusion::ReplaceFaceFeature"
    entityToken = "replace-face-feature-token"
    isValid = True
    healthState = 2 if scenario == "unhealthy" else 0
    errorOrWarningMessage = "kernel reports unhealthy feature" if scenario == "unhealthy" else ""
    bodies = Collection([] if scenario == "empty-affected" else [source_body])
    name = "Replace Face"

class Products:
    def itemByProductType(self, product_type):
        assert product_type == "DesignProductType"
        return design

class Document:
    name = request["document"]["name"]
    creationId = "changed" if scenario == "document-identity-changed" else request["document"]["creationId"]
    isValid = True
    dataFile = types.SimpleNamespace(
        id="changed-file" if scenario == "file-id-changed" else "replace-face-file",
        versionNumber=5 if scenario == "version-changed" else 4,
    )
    products = Products()

doc = Document()
design = Design(doc, component)

namespace = {"__swarm_document__": doc}
captured = io.StringIO()
try:
    with contextlib.redirect_stdout(captured):
        exec(request["code"], namespace)
    result = json.loads(captured.getvalue().strip().splitlines()[-1])
except Exception as error:
    result = {"exception": type(error).__name__, "message": str(error)}
print(json.dumps({"result": result, "trace": trace}))
`;
  const execution = spawnSync("python3", ["-I", "-c", source], {
    encoding: "utf8",
    input: JSON.stringify({
      code,
      scenario,
      document: versioned ? documentVersion : document,
    }),
  });
  assert.equal(execution.status, 0, execution.stderr);
  return JSON.parse(execution.stdout) as {
    result: Record<string, unknown>;
    trace: string[];
  };
};

test("model.replace-face is a public, non-activating result-producing CAD method", () => {
  const method = loadCadMethodModules(methodDirectory).find(
    ({ operation }) => operation === "model.replace-face"
  );
  const packagedMethod = loadPackagedCadMethodModules().find(
    ({ operation }) => operation === "model.replace-face"
  );

  assert.ok(method);
  assert.ok(packagedMethod);
  assert.equal(method.resultMode, "capture");
  assert.equal(method.activateDocument, false);
  assert.equal(method.documentBinding, "__swarm_document__");
});

test("model.replace-face rejects references and options outside its v1 contract", () => {
  for (const data of [
    null,
    [],
    {},
    { ...validInput, schemaVersion: 2 },
    { ...validInput, faces: [] },
    { ...validInput, faces: [{ kind: "edge", token: "edge-token" }] },
    {
      ...validInput,
      faces: [{ kind: "face", token: "face-token", path: "proxy" }],
    },
    {
      ...validInput,
      faces: [
        { kind: "face", token: "face-token" },
        { kind: "face", token: "face-token" },
      ],
    },
    { ...validInput, replacement: { kind: "face", token: "face-token" } },
    { ...validInput, tangentChain: true },
    { ...validInput, name: " " },
    { ...validInput, extra: true },
  ] satisfies JsonValue[]) {
    assert.throws(() => prepare(data));
  }
  assert.throws(() =>
    prepare(validInput, { name: "Unpinned document", fileId: "file-only" })
  );
});

test("prepared unnamed payload contains only the face-replacement closure", () => {
  const { prepared, wire } = prepareWire();

  assert.equal(prepared.request.resultMode, "capture");
  assert.equal(prepared.request.activateDocument, false);
  assert.equal(prepared.request.documentBinding, "__swarm_document__");
  assert.equal(wire.sourceHash, prepared.sourceHash);
  assert.match(prepared.request.code, /findEntityByToken/);
  assert.match(prepared.request.code, /replace_faces\.createInput/);
  assert.match(prepared.request.code, /replace_faces\.add/);
  assert.match(prepared.request.code, /hasPendingSnapshot/);
  assert.match(prepared.request.code, /markerPosition/);
  assert.doesNotMatch(
    prepared.request.code,
    /_replace_face_name_available|itemByName|dataFile|tangentiallyConnectedFaces|revolveFeatures|sketches|material|radius/
  );

  const shape = spawnSync(
    "python3",
    [
      "-I",
      "-c",
      `import ast, json, sys
tree = ast.parse(sys.stdin.read())
functions = sorted(
    node.name for node in ast.walk(tree)
    if isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef))
)
classes = sorted(node.name for node in ast.walk(tree) if isinstance(node, ast.ClassDef))
imports = sorted(
    ast.unparse(node) for node in tree.body
    if isinstance(node, (ast.Import, ast.ImportFrom))
)
print(json.dumps({"functions": functions, "classes": classes, "imports": imports}))
`,
    ],
    { encoding: "utf8", input: prepared.request.code }
  );
  assert.equal(shape.status, 0, shape.stderr);
  const actual = JSON.parse(shape.stdout) as {
    functions: string[];
    classes: string[];
    imports: string[];
  };
  assert.deepEqual(actual.functions, [
    "_cad_document_design",
    "_model_replace_face",
    "_replace_face_health",
    "_replace_face_reference",
    "_replace_face_resolve_token",
  ]);
  assert.deepEqual(actual.classes, []);
  assert.deepEqual(
    actual.imports,
    [
      "from typing import cast as _cad_document_cast",
      "import adsk.core as _replace_face_core",
      "import adsk.fusion as _cad_document_fusion",
      "import json",
    ].sort()
  );
});

test("named version-pinned payload includes only the optional name and version checks", () => {
  const { prepared } = prepareWire(
    { ...validInput, name: "Replacement" },
    documentVersion
  );
  assert.match(prepared.request.code, /_replace_face_name_available/);
  assert.match(prepared.request.code, /itemByName/);
  assert.match(prepared.request.code, /data_file\.versionNumber/);
  assert.doesNotMatch(
    prepared.request.code,
    /data_file\.isComplete|latestVersion/
  );
});

test("public method payload passes strict SDK admission", async () => {
  const admission = createPythonAdmission({
    typingRoot: resolve(sourceRoot, "runtime/python/typing"),
  });
  for (const input of [
    prepare(),
    prepare({ ...validInput, name: "Replacement" }, documentVersion),
  ]) {
    const wire = preparePinnedPython(
      input.request.code,
      input.request.document,
      input.request.resultMode,
      input.request.activateDocument,
      input.request.documentBinding,
      [],
      input.typeCheckPrelude
    );
    await admission.check(
      admission.prepare(`${input.typeCheckPrelude}\n${input.request.code}`)
    );
    await admission.check(admission.prepare(wire.admissionCode));
  }
});

test("successful execution uses the exact native face and surface collection once", () => {
  const result = runFakeFusion(prepare().request.code, "success");

  assert.equal(result.result["status"], "created");
  assert.deepEqual(result.result["featureRef"], {
    kind: "feature",
    token: "replace-face-feature-token",
  });
  assert.deepEqual(result.result["affectedBodyRefs"], [
    { kind: "body", token: "source-body-token" },
  ]);
  assert.deepEqual(result.result["replacementRef"], {
    kind: "body",
    token: "surface-token",
  });
  assert.equal(result.trace.filter((entry) => entry === "add").length, 1);
  assert.equal(result.trace.at(-1), "add");
});

test("native ownership, body type, timeline, and snapshot guards precede feature add", () => {
  for (const scenario of [
    "mixed-owner",
    "solid-replacement",
    "empty-surface",
    "face-proxy",
    "body-proxy",
    "replacement-proxy",
    "ambiguous-face",
    "pending-snapshot",
    "timeline-rollback",
  ]) {
    const result = runFakeFusion(prepare().request.code, scenario);
    assert.equal(
      typeof result.result["exception"],
      "string",
      `${scenario}: ${JSON.stringify(result)}`
    );
    assert.equal(result.trace.includes("add"), false);
    assert.equal(result.trace.includes("createInput"), false);
  }

  const nameConflict = runFakeFusion(
    prepare({ ...validInput, name: "Replacement" }).request.code,
    "name-conflict"
  );
  assert.equal(typeof nameConflict.result["exception"], "string");
  assert.equal(nameConflict.trace.includes("add"), false);

  const pin = prepareWire(validInput, documentVersion).prepared.request.code;
  for (const scenario of [
    "document-identity-changed",
    "file-id-changed",
    "version-changed",
  ]) {
    const changedPin = runFakeFusion(pin, scenario, true);
    assert.equal(typeof changedPin.result["exception"], "string");
    assert.equal(changedPin.trace.includes("add"), false);
  }
});

test("multiple explicit source faces are forwarded without expanding the selection", () => {
  const data: JsonValue = {
    schemaVersion: 1,
    faces: [
      { kind: "face", token: "face-token" },
      { kind: "face", token: "face-two-token" },
    ],
    replacement: { kind: "body", token: "surface-token" },
  };
  const result = runFakeFusion(prepare(data).request.code, "success-two");
  assert.equal(result.result["status"], "created");
  assert.equal(result.trace.filter((entry) => entry === "add").length, 1);

  const duplicateAlias = runFakeFusion(
    prepare(data).request.code,
    "duplicate-face-alias"
  );
  assert.equal(typeof duplicateAlias.result["exception"], "string");
  assert.equal(duplicateAlias.trace.includes("add"), false);
});

test("add uncertainty is reported without replay, while unhealthy created features stay partial", () => {
  const unknown = runFakeFusion(prepare().request.code, "add-error");
  assert.equal(unknown.result["status"], "unknown");
  assert.equal(unknown.result["featureRef"], null);
  assert.equal(unknown.trace.filter((entry) => entry === "add").length, 1);

  const partial = runFakeFusion(prepare().request.code, "unhealthy");
  assert.equal(partial.result["status"], "partial");
  assert.deepEqual(partial.result["featureRef"], {
    kind: "feature",
    token: "replace-face-feature-token",
  });
  assert.equal(
    (partial.result["health"] as Record<string, unknown>)["state"],
    "error"
  );

  const visibilityMismatch = runFakeFusion(
    prepare().request.code,
    "visibility-changed"
  );
  assert.equal(visibilityMismatch.result["status"], "partial");
  assert.equal(visibilityMismatch.result["featureRef"] !== null, true);

  const missingBody = runFakeFusion(prepare().request.code, "empty-affected");
  assert.equal(missingBody.result["status"], "partial");
  assert.deepEqual(missingBody.result["affectedBodyRefs"], []);
});
