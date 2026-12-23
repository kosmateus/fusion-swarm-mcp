import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import path from "node:path";
import test from "node:test";
import {
  decodeExecuteRequest,
  hostOperationRequestId,
  type DocumentPin,
  type ExecuteRequest,
  type JobView,
  type JsonValue,
  type OperationRequest,
} from "../src/contracts";
import { createCadObservedBuildFence, loadCadMethodModules } from "../src/cad";
import type { CadObservedRoot } from "../src/cad/observed-advance";
import { createPythonAdmission } from "../src/python";
import { preparePinnedPython } from "../src/runtime/python";
import { createObservedCadAdmission } from "../src/runtime/observed-cad-admission";

const sourceRoot = path.resolve(__dirname, "../..");
const measureSectionModule = loadCadMethodModules(
  path.resolve(__dirname, "../src/cad/methods")
).find(({ operation }) => operation === "measure.section");
if (!measureSectionModule?.createObservedPlanner)
  throw new Error("measure.section is missing from source-host method loading");
const document: DocumentPin = {
  name: "Measure section offline fixture",
  creationId: "measure-section-offline",
};
const planner = measureSectionModule.createObservedPlanner({
  sourceRoot,
  build: createCadObservedBuildFence("measure-section-build"),
});

const rootFor = (data: JsonValue): CadObservedRoot => ({
  clientId: "measure-section-offline",
  requestId: "measure-section-request",
  buildId: "measure-section-build",
  input: { operation: "measure.section", data, document },
});

const aliasResult = (aliases: Record<string, string | null>): JsonValue => ({
  stdout: JSON.stringify({ version: 1, document, aliases }),
  stderr: "",
  returnValue: null,
});

const pythonHarness = (
  code: string,
  aliases: Record<string, string | null> = {},
  planeGeometryType = "adsk::core::Plane"
) => String.raw`
import contextlib, io, json, math, sys, types

adsk = types.ModuleType("adsk")
adsk.__path__ = []
adsk.core = types.ModuleType("adsk.core")
adsk.fusion = types.ModuleType("adsk.fusion")
sys.modules.update({"adsk": adsk, "adsk.core": adsk.core, "adsk.fusion": adsk.fusion})

candidate_enumerations = 0

class Collection:
    def __init__(self, values, track_candidates=False):
        self.values, self.count = values, len(values)
        self.track_candidates = track_candidates
    def item(self, index):
        global candidate_enumerations
        if self.track_candidates:
            candidate_enumerations += 1
        return self.values[index]

class UnitsManager:
    pass

class Design:
    def __init__(self):
        self.parentDocument = None
        self.allComponents = Collection([])
        self.tokens = {}
    def findEntityByToken(self, token):
        return self.tokens.get(token, [])
    @staticmethod
    def cast(value):
        return value if isinstance(value, Design) else None

class Attributes:
    def __init__(self, values):
        self.values = values
    def itemByName(self, group, name):
        value = self.values.get(name)
        return None if value is None else types.SimpleNamespace(value=value)

class Document:
    def __init__(self, name, creation_id, products):
        self.name, self.creationId, self.products = name, creation_id, products
        self.isValid = True
        self.allDocumentReferences = Collection([])

design = Design()
class Plane:
    objectType = ${JSON.stringify(planeGeometryType)}
    def __init__(self):
        self.origin = types.SimpleNamespace(x=0.0, y=0.0, z=0.0)
        self.normal = types.SimpleNamespace(x=0.0, y=0.0, z=1.0)

plane_geometry = Plane()
root = types.SimpleNamespace()
root.objectType = "adsk::fusion::Component"
root.name = "Root"
root.attributes = Attributes(${JSON.stringify(aliases)})
root.allOccurrences = Collection([])
root.bRepBodies = Collection([])
root.constructionPlanes = Collection([])
root.entityToken = "root-token"

body = types.SimpleNamespace()
body.objectType = "adsk::fusion::BRepBody"
body.name = "BodyA"
body.parentComponent = root
body.nativeObject = None
body.assemblyContext = None
face = types.SimpleNamespace(
    objectType="adsk::fusion::BRepFace",
    name="PlanarFace",
    body=body,
    geometry=plane_geometry,
    nativeObject=None,
    assemblyContext=None,
)
body.faces = Collection([face])

class ConstructionPlane:
    objectType = "adsk::fusion::ConstructionPlane"
    def __init__(self):
        self.name = "XY"
        self.component = root
        self.geometry = plane_geometry

plane = ConstructionPlane()
root.xYConstructionPlane = plane
root.xZConstructionPlane = types.SimpleNamespace()
root.yZConstructionPlane = types.SimpleNamespace()
root.constructionPlanes = Collection([plane])
root.bRepBodies = Collection([body], track_candidates=True)

child = types.SimpleNamespace()
child.objectType = "adsk::fusion::Component"
child.name = "Child"
child.entityToken = "child-component-token"
child.attributes = Attributes({})
child.allOccurrences = Collection([])
child.bRepBodies = Collection([])
child.constructionPlanes = Collection([])
child.xYConstructionPlane = ConstructionPlane()
child.xYConstructionPlane.name = "XY"
child.xYConstructionPlane.component = child
child.xZConstructionPlane = types.SimpleNamespace()
child.yZConstructionPlane = types.SimpleNamespace()
child.constructionPlanes = Collection([child.xYConstructionPlane])
child_body = types.SimpleNamespace()
child_body.objectType = "adsk::fusion::BRepBody"
child_body.name = "ChildBody"
child_body.entityToken = "child-body-token"
child_body.parentComponent = child
child_body.nativeObject = None
child_body.assemblyContext = None
child_body.faces = Collection([])
child.bRepBodies = Collection([child_body], track_candidates=True)
occurrence = types.SimpleNamespace(
    objectType="adsk::fusion::Occurrence",
    name="Child:1",
    fullPathName="Root:1/Child:1",
    entityToken="occurrence-token",
    component=child,
    transform2=object(),
)
def body_proxy(entity, context):
    return types.SimpleNamespace(
        objectType=entity.objectType,
        name=entity.name,
        entityToken=entity.entityToken,
        parentComponent=entity.parentComponent,
        nativeObject=entity,
        assemblyContext=context,
        faces=entity.faces,
    )
def plane_proxy(entity, context):
    return types.SimpleNamespace(
        objectType=entity.objectType,
        name=entity.name,
        entityToken="child-plane-token",
        component=entity.component,
        geometry=entity.geometry,
        nativeObject=entity,
        assemblyContext=context,
    )
child_body.createForAssemblyContext = lambda context: body_proxy(child_body, context)
child.xYConstructionPlane.createForAssemblyContext = lambda context: plane_proxy(
    child.xYConstructionPlane, context
)
root.allOccurrences = Collection([occurrence])
child.allOccurrences = Collection([occurrence])
design.rootComponent = root
design.allComponents = Collection([root, child])
design.tokens["body-token"] = [body]
design.tokens["child-body-token"] = [child_body]
design.tokens["child-plane-token"] = [child.xYConstructionPlane]
design.tokens["face-token"] = [face]
design.tokens["child-component-token"] = [child]
design.tokens["occurrence-token"] = [occurrence]
initial_entity_counts = (
    root.bRepBodies.count,
    root.constructionPlanes.count,
    body.faces.count,
)

target = Document(
    "Measure section offline fixture",
    "measure-section-offline",
    types.SimpleNamespace(itemByProductType=lambda kind: design if kind == "DesignProductType" else None),
)
design.parentDocument = target
peer = Document("Peer", "peer-document", types.SimpleNamespace(itemByProductType=lambda kind: None))
documents = Collection([peer, target])
app = types.SimpleNamespace(documents=documents, activeDocument=peer)
adsk.core.Application = types.SimpleNamespace(get=lambda: app)
adsk.fusion.Design = Design

class Line3D:
    objectType = "adsk::core::Line3D"
    startPoint = types.SimpleNamespace(x=0.0, y=0.0, z=0.0)
    endPoint = types.SimpleNamespace(x=2.0, y=0.0, z=0.0)

edge = types.SimpleNamespace(geometry=Line3D(), length=2.0)
wire = types.SimpleNamespace(edges=Collection([edge]))

class TemporaryBRepManager:
    last_plane = None
    @staticmethod
    def get():
        return TemporaryBRepManager()
    def copy(self, value):
        return value
    def transform(self, body, transform):
        return True
    def planeIntersection(self, body, geometry):
        TemporaryBRepManager.last_plane = geometry
        return wire

adsk.fusion.TemporaryBRepManager = TemporaryBRepManager

captured = io.StringIO()
scope = {}
try:
    with contextlib.redirect_stdout(captured):
        exec(compile(${JSON.stringify(code)}, "<measure-section-payload>", "exec"), scope)
    outcome = {"result": json.loads(captured.getvalue())}
    if "_mcp_result" in scope:
        outcome["receipt"] = json.loads(scope["_mcp_result"])
except Exception as error:
    outcome = {"errorType": type(error).__name__, "error": str(error)}
outcome["activeIsPeer"] = app.activeDocument is peer
outcome["planeType"] = getattr(TemporaryBRepManager.last_plane, "objectType", None)
outcome["entityCountsUnchanged"] = initial_entity_counts == (
    root.bRepBodies.count,
    root.constructionPlanes.count,
    body.faces.count,
)
outcome["candidateEnumerations"] = candidate_enumerations
print(json.dumps(outcome))
`;

const runPython = (
  code: string,
  aliases?: Record<string, string | null>,
  planeGeometryType?: string
): Record<string, unknown> => {
  const result = spawnSync(
    process.env["PYTHON"] ?? "python3",
    ["-I", "-S", "-B", "-c", pythonHarness(code, aliases, planeGeometryType)],
    { encoding: "utf8", timeout: 15_000, maxBuffer: 1024 * 1024 }
  );
  assert.equal(result.error, undefined, result.error?.message);
  assert.equal(result.status, 0, result.stdout + result.stderr);
  return JSON.parse(result.stdout) as Record<string, unknown>;
};

const pythonAstSymbols = (code: string) => {
  const result = spawnSync(
    process.env["PYTHON"] ?? "python3",
    [
      "-I",
      "-S",
      "-B",
      "-c",
      [
        "import ast, json, sys",
        "tree = ast.parse(sys.stdin.read())",
        "functions = sorted(node.name for node in ast.walk(tree) if isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef)))",
        "classes = sorted(node.name for node in ast.walk(tree) if isinstance(node, ast.ClassDef))",
        "top_level_functions = sorted(node.name for node in tree.body if isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef)))",
        "top_level_classes = sorted(node.name for node in tree.body if isinstance(node, ast.ClassDef))",
        "methods = {node.name: sorted(child.name for child in node.body if isinstance(child, (ast.FunctionDef, ast.AsyncFunctionDef))) for node in ast.walk(tree) if isinstance(node, ast.ClassDef)}",
        "function_details = [{'name': node.name, 'source': ast.unparse(node), 'calls': sorted({call.func.id if isinstance(call.func, ast.Name) else call.func.attr if isinstance(call.func, ast.Attribute) else type(call.func).__name__ for call in ast.walk(node) if isinstance(call, ast.Call)}), 'ifCount': sum(isinstance(child, ast.If) for child in ast.walk(node))} for node in ast.walk(tree) if isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef))]",
        "class_methods = {node.name: {child.name: ast.unparse(child) for child in node.body if isinstance(child, (ast.FunctionDef, ast.AsyncFunctionDef))} for node in ast.walk(tree) if isinstance(node, ast.ClassDef)}",
        "imports = sorted(ast.unparse(node) for node in tree.body if isinstance(node, (ast.Import, ast.ImportFrom)))",
        "module = ast.Module(body=[node for node in tree.body if not isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef, ast.ClassDef))], type_ignores=[])",
        "module_calls = [ast.unparse(node) for node in ast.walk(module) if isinstance(node, ast.Call)]",
        "print(json.dumps({'functions': functions, 'classes': classes, 'topLevelFunctions': top_level_functions, 'topLevelClasses': top_level_classes, 'methods': methods, 'functionDetails': function_details, 'classMethods': class_methods, 'imports': imports, 'moduleCalls': module_calls}))",
      ].join("\n"),
    ],
    { encoding: "utf8", input: code, timeout: 15_000, maxBuffer: 1024 * 1024 }
  );
  assert.equal(result.error, undefined, result.error?.message);
  assert.equal(result.status, 0, result.stdout + result.stderr);
  return JSON.parse(result.stdout) as {
    readonly functions: readonly string[];
    readonly classes: readonly string[];
    readonly topLevelFunctions: readonly string[];
    readonly topLevelClasses: readonly string[];
    readonly methods: Readonly<Record<string, readonly string[]>>;
    readonly functionDetails: readonly {
      readonly name: string;
      readonly source: string;
      readonly calls: readonly string[];
      readonly ifCount: number;
    }[];
    readonly classMethods: Readonly<
      Record<string, Readonly<Record<string, string>>>
    >;
    readonly imports: readonly string[];
    readonly moduleCalls: readonly string[];
  };
};

const directRootQueryFunctions = [
  "_cad_context_proxy",
  "_cad_document_design",
  "_cad_document_pin_fields",
  "_cad_document_target_identity",
  "_cad_entity_candidate_bodies",
  "_cad_items",
  "_cad_unique",
  "_entity_count",
  "_entity_count_interval_exact",
  "_entity_in",
  "_entity_input_keys",
  "_entity_json_object",
  "_entity_name_filter",
  "_entity_name_matches",
  "_entity_name_reasons",
  "_entity_object",
  "_entity_resolve_reference_impl",
  "_measure_section_construction_plane_geometry",
  "_measure_section_copy_local",
  "_measure_section_curve_geometry",
  "_measure_section_intersection",
  "_measure_section_kind",
  "_measure_section_length",
  "_measure_section_require_result",
  "_measure_section_root_query_proxy",
  "_measure_section_xyz",
  "_reference_query_assert_identity",
  "_reference_query_candidates_body",
  "_reference_query_candidates_single",
  "_reference_query_entity_valid",
  "_reference_query_query_composed",
  "_reference_query_resolve_composed",
  "_reference_query_scope_root",
  "_reference_query_validate_kind",
  "_reference_query_variant_0",
];

const rootQueryImports = [
  "from typing import cast as _cad_cast",
  "from typing import cast as _cad_document_cast",
  "import adsk.core",
  "import adsk.fusion as _cad_document_fusion",
  "import json",
  "import math",
];

const functionDetail = (
  symbols: ReturnType<typeof pythonAstSymbols>,
  name: string
) => {
  const detail = symbols.functionDetails.find(
    (candidate) => candidate.name === name
  );
  assert.ok(detail, `missing function body for ${name}`);
  return detail;
};

const assertNoBasicReferenceContext = (code: string, label: string): void => {
  const symbols = pythonAstSymbols(code);
  for (const symbol of [
    "_cad_entity_query_context",
    "_cad_resolve_basic_reference_full",
    "_cad_basic_reference_input",
    "_cad_basic_reference_token",
    "_cad_basic_reference_profile",
    "_cad_basic_reference_name",
    "_cad_basic_reference_ref_full",
  ]) {
    assert.ok(
      !symbols.functions.includes(symbol),
      `${label} must not define ${symbol}`
    );
  }
  assert.ok(
    !symbols.classes.includes("CadContext"),
    `${label} must not define CadContext`
  );
  assert.ok(
    !symbols.classes.includes("_CadQueryContext"),
    `${label} must not define _CadQueryContext`
  );
};

const checkAdmission = async (code: string): Promise<void> => {
  const admission = createPythonAdmission({
    typingRoot: path.resolve(sourceRoot, "runtime/python/typing"),
  });
  try {
    await admission.check(admission.prepare(code));
  } catch (error: unknown) {
    const detail =
      error instanceof Error && "pythonCheck" in error
        ? error.pythonCheck
        : error;
    throw new Error(JSON.stringify(detail, null, 2), { cause: error });
  }
};

type ExecuteStep = ReturnType<typeof planner.next>;

const prepareNative = async (step: ExecuteStep) => {
  if (step.kind !== "execute")
    throw new Error("Expected an executable measure.section step");
  const { prepared } = step;
  const native = preparePinnedPython(
    prepared.request.code,
    prepared.request.document,
    prepared.request.resultMode,
    prepared.request.activateDocument,
    prepared.request.documentBinding,
    [],
    prepared.typeCheckPrelude
  );
  assert.equal(native.sourceHash, prepared.sourceHash);
  assert.equal(
    native.wireHash,
    createHash("sha256").update(native.code, "utf8").digest("hex")
  );
  await checkAdmission(native.admissionCode);
  return native;
};

test("source-host loads and submits a pinned measure.section child through its typed offline seam", async () => {
  const journal = new Map<string, JsonValue>();
  const jobs = new Map<string, JobView>();
  const requests: ExecuteRequest[] = [];
  const clientId = "measure-section-offline-source-host";
  const buildId = "measure-section-build";
  const key = (owner: string, requestId: string) =>
    JSON.stringify([owner, requestId]);
  const broker = {
    submit: async (owner: string, supplied: ExecuteRequest) => {
      const request = decodeExecuteRequest(supplied);
      const context = await admission.resolveAdmissionContext({
        jobId: `measure-section-offline-${requests.length + 1}`,
        request,
        hashes: {
          inputHash: createHash("sha256")
            .update(JSON.stringify(request))
            .digest("hex"),
          sourceHash: createHash("sha256")
            .update(request.code, "utf8")
            .digest("hex"),
        },
      });
      assert.ok(
        context,
        "typed source-host child must recover its bound context"
      );
      const native = preparePinnedPython(
        request.code,
        request.document,
        request.resultMode,
        request.activateDocument,
        request.documentBinding,
        [],
        context.typeCheckPrelude
      );
      assert.equal(native.sourceHash, context.sourceHash);
      assert.equal(
        native.wireHash,
        createHash("sha256").update(native.code, "utf8").digest("hex")
      );
      await checkAdmission(native.admissionCode);
      const outcome = runPython(native.code);
      assert.equal(outcome["error"], undefined, JSON.stringify(outcome));
      assert.equal(outcome["activeIsPeer"], true);
      assert.equal(outcome["entityCountsUnchanged"], true);
      assert.equal(
        (outcome["result"] as Record<string, unknown>)["edgeCount"],
        1
      );
      const receipt = outcome["receipt"] as Record<string, unknown>;
      assert.equal(receipt["swarmSourceHash"], context.sourceHash);
      assert.deepEqual(receipt["document"], request.document);
      requests.push(request);
      const job: JobView = {
        id: `measure-section-offline-${requests.length}`,
        requestId: request.requestId,
        state: "queued",
        sourceHash: context.sourceHash,
      };
      jobs.set(key(owner, request.requestId), job);
      return job;
    },
    get: async (owner: string, requestId: string) => {
      const job = jobs.get(key(owner, requestId));
      if (!job) throw new Error("NOT_FOUND");
      return job;
    },
    cancel: async (owner: string, requestId: string) => {
      const job = jobs.get(key(owner, requestId));
      if (!job) throw new Error("NOT_FOUND");
      return { ...job, state: "cancelled" as const };
    },
  };
  const admission = createObservedCadAdmission({
    sourceRoot,
    buildId,
    methods: [measureSectionModule],
    journal: {
      read: async (recordKey) => journal.get(recordKey),
      create: async (recordKey, value) => {
        if (journal.has(recordKey)) return false;
        journal.set(recordKey, structuredClone(value));
        return true;
      },
    },
    broker,
    fallback: async () => {
      throw new Error("measure.section unexpectedly used the generic fallback");
    },
    assertOwner: () => {},
  });
  const input: OperationRequest = {
    requestId: "measure-section-offline-request",
    operation: "measure.section",
    data: {
      body: { query: { kind: "body", filters: { name: "BodyA" } } },
      plane: "XY",
      units: "mm",
    },
    document,
  };
  const submitted = await admission.submitOperation(clientId, input);
  assert.equal(
    submitted.requestId,
    hostOperationRequestId(clientId, input.requestId)
  );
  assert.equal(submitted.state, "queued");
  assert.equal(requests.length, 1);
  assert.deepEqual(requests[0]!.document, document);
  assert.equal(requests[0]!.activateDocument, false);
  assert.equal(requests[0]!.requestId.startsWith("cad-observed:"), true);
});

test("measure.section compiles the minimum token/origin profile and preserves intersection semantics", async () => {
  const step = planner.next(
    rootFor({ body: { token: "body-token" }, plane: "XY", units: "mm" }),
    []
  );
  assert.equal(step.kind, "execute");
  assert.ok(step.prepared.typeCheckPrelude);
  const code = step.prepared.request.code;
  assert.equal(
    createHash("sha256").update(code, "utf8").digest("hex"),
    step.prepared.sourceHash
  );

  assert.match(
    code,
    /_measure_section_token_kind\(design, "body-token", "BRepBody"\)/
  );
  assert.match(code, /_measure_section_copy_proxy\(body\)/);
  assert.match(code, /_measure_section_construction_plane_geometry\(plane\)/);
  assert.match(code, /planeIntersection\(/);
  assert.doesNotMatch(code, /_measure_section_body_name_candidates/);
  assert.doesNotMatch(code, /_measure_section_plane_name_candidates/);
  assert.doesNotMatch(code, /_measure_section_copy_local/);
  assert.doesNotMatch(code, /_measure_section_face_geometry/);
  assert.doesNotMatch(code, /_measure_section_plane_geometry/);
  assert.doesNotMatch(code, /worldGeometry/);
  assert.doesNotMatch(code, /_cad_entity_context\(/);
  assert.doesNotMatch(code, /_reference_query_/);

  await checkAdmission(`${step.prepared.typeCheckPrelude}\n${code}`);
  const outcome = runPython(code);
  assert.equal(outcome["error"], undefined, JSON.stringify(outcome));
  assert.equal(outcome["activeIsPeer"], true);
  assert.equal(outcome["entityCountsUnchanged"], true);
  const result = outcome["result"] as Record<string, unknown>;
  assert.equal(outcome["planeType"], "adsk::core::Plane");
  assert.deepEqual(result["context"], {
    space: "assembly",
    component: { kind: "component", name: "root" },
  });
  assert.equal(result["edgeCount"], 1);
  assert.deepEqual(result["totalLength"], {
    value: 20,
    units: "mm",
    dimension: "length",
  });
  assert.deepEqual((result["curves"] as Record<string, unknown>[])[0], {
    type: "Line3D",
    lengthUnits: "cm",
    angleUnits: "rad",
    startPoint: [0, 0, 0],
    endPoint: [2, 0, 0],
    direction: [1, 0, 0],
    length: { value: 20, units: "mm", dimension: "length" },
  });

  const native = preparePinnedPython(
    code,
    step.prepared.request.document,
    step.prepared.request.resultMode,
    step.prepared.request.activateDocument,
    step.prepared.request.documentBinding,
    [],
    step.prepared.typeCheckPrelude
  );
  assert.equal(native.sourceHash, step.prepared.sourceHash);
  assert.equal(
    native.wireHash,
    createHash("sha256").update(native.code, "utf8").digest("hex")
  );
  await checkAdmission(native.admissionCode);

  const nativeOutcome = runPython(native.code);
  assert.equal(nativeOutcome["activeIsPeer"], true);
  assert.equal(nativeOutcome["entityCountsUnchanged"], true);
  assert.deepEqual(nativeOutcome["result"], result);
  const receipt = nativeOutcome["receipt"] as Record<string, unknown>;
  assert.equal(receipt["swarmSourceHash"], step.prepared.sourceHash);
  assert.deepEqual(receipt["document"], document);
  assert.equal(receipt["returnValue"], null);
});

test("measure.section resolves a body query through the observed composed resolver", async () => {
  const step = planner.next(
    rootFor({
      body: { query: { kind: "body", filters: { name: "BodyA" } } },
      plane: "XY",
      units: "in",
    }),
    []
  );
  assert.equal(step.kind, "execute");
  assert.ok(step.prepared.typeCheckPrelude);
  const code = step.prepared.request.code;

  assertNoBasicReferenceContext(code, "direct root body query");
  const symbols = pythonAstSymbols(code);
  assert.deepEqual(symbols.topLevelFunctions, directRootQueryFunctions);
  assert.deepEqual(symbols.topLevelClasses, ["_CadDocumentContext"]);
  assert.deepEqual(symbols.imports, rootQueryImports);
  assert.deepEqual(
    Object.keys(symbols.classMethods["_CadDocumentContext"]!).sort(),
    ["__init__", "assert_identity"]
  );
  assert.match(
    symbols.classMethods["_CadDocumentContext"]!["assert_identity"]!,
    /self\.doc\.creationId != self\._document_creation_id/
  );
  assert.match(
    symbols.classMethods["_CadDocumentContext"]!["assert_identity"]!,
    /self\.design\.parentDocument != self\.doc/
  );
  assert.ok(symbols.functions.includes("_measure_section_root_query_proxy"));
  assert.ok(
    !Object.hasOwn(symbols.methods, "CadContext"),
    "direct root body query must not emit CadContext methods"
  );
  assert.ok(
    !symbols.functions.includes("_cad_resolve_basic_reference"),
    "direct root body query must not emit the basic-reference dispatcher"
  );
  for (const required of [
    "_reference_query_resolve_composed",
    "_reference_query_variant_0",
    "_reference_query_scope_root",
    "_reference_query_candidates_body",
  ]) {
    assert.ok(symbols.functions.includes(required), `missing ${required}`);
  }
  for (const unnecessary of [
    "_entity_query",
    "_reference_query_filter_radius_reasons",
    "_reference_query_filter_adjacency_reasons",
  ]) {
    assert.ok(
      !symbols.functions.includes(unnecessary),
      `direct root body query must not emit ${unnecessary}`
    );
  }
  const rootProxy = functionDetail(
    symbols,
    "_measure_section_root_query_proxy"
  );
  assert.equal(rootProxy.ifCount, 1);
  assert.deepEqual(rootProxy.calls, ["ValueError"]);
  assert.match(rootProxy.source, /if occurrence is not None/);
  const rootScope = functionDetail(symbols, "_reference_query_scope_root");
  assert.equal(rootScope.ifCount, 0);
  assert.deepEqual(rootScope.calls, ["_cad_cast", "getattr"]);
  assert.match(rootScope.source, /getattr\(ctx, 'component'\)/);
  assert.match(rootScope.source, /getattr\(ctx, 'occurrence'\)/);
  const bodyCandidates = functionDetail(
    symbols,
    "_reference_query_candidates_body"
  );
  assert.equal(bodyCandidates.ifCount, 0);
  assert.deepEqual(bodyCandidates.calls, [
    "_cad_context_proxy",
    "_cad_entity_candidate_bodies",
  ]);
  const composed = functionDetail(symbols, "_reference_query_query_composed");
  assert.equal(composed.ifCount, 1);
  assert.deepEqual(composed.calls, [
    "ValueError",
    "_reference_query_variant_0",
  ]);
  assert.match(composed.source, /'kind': 'body'/);
  assert.doesNotMatch(composed.source, /variant_1|radius|adjacency|occurrence/);
  const bodyVariant = functionDetail(symbols, "_reference_query_variant_0");
  assert.equal(bodyVariant.ifCount, 1);
  assert.match(bodyVariant.source, /required=\('name',\)/);
  assert.match(
    bodyVariant.source,
    /normalized\['name'\] = _entity_name_filter/
  );
  assert.match(bodyVariant.source, /_entity_name_reasons/);
  assert.match(bodyVariant.source, /_reference_query_assert_identity\(ctx\)/);
  assert.doesNotMatch(
    bodyVariant.source,
    /'radius'|'adjacency'|'axis'|'occurrence'|'component'/
  );
  const bodyQueryCalls = symbols.moduleCalls.filter((call) =>
    call.startsWith("_reference_query_resolve_composed(")
  );
  assert.equal(bodyQueryCalls.length, 1);
  assert.match(bodyQueryCalls[0]!, /'body'\)$/);
  assert.ok(!symbols.classes.includes("_CadComponentSelectionContext"));
  assert.doesNotMatch(code, /TYPE_CHECKING/);
  await checkAdmission(`${step.prepared.typeCheckPrelude}\n${code}`);

  const outcome = runPython(code);
  assert.equal(outcome["error"], undefined, JSON.stringify(outcome));
  assert.equal(outcome["activeIsPeer"], true);
  assert.equal(outcome["entityCountsUnchanged"], true);
  assert.equal(outcome["planeType"], "adsk::core::Plane");
  const result = outcome["result"] as Record<string, unknown>;
  assert.equal(result["edgeCount"], 1);
  assert.deepEqual(result["totalLength"], {
    value: 2 / 2.54,
    units: "in",
    dimension: "length",
  });

  const native = preparePinnedPython(
    code,
    step.prepared.request.document,
    step.prepared.request.resultMode,
    step.prepared.request.activateDocument,
    step.prepared.request.documentBinding,
    [],
    step.prepared.typeCheckPrelude
  );
  assert.equal(native.sourceHash, step.prepared.sourceHash);
  assert.equal(
    native.wireHash,
    createHash("sha256").update(native.code, "utf8").digest("hex")
  );
  assert.doesNotMatch(native.code, /_CadComponentSelectionContext/);
  await checkAdmission(native.admissionCode);

  const nativeOutcome = runPython(native.code);
  assert.equal(nativeOutcome["activeIsPeer"], true);
  assert.equal(nativeOutcome["entityCountsUnchanged"], true);
  assert.deepEqual(nativeOutcome["result"], result);
  const receipt = nativeOutcome["receipt"] as Record<string, unknown>;
  assert.equal(receipt["swarmSourceHash"], step.prepared.sourceHash);
  assert.deepEqual(receipt["document"], document);
  assert.equal(receipt["returnValue"], null);
});

test("measure.section composes independent body and plane query variants", async () => {
  const step = planner.next(
    rootFor({
      body: {
        kind: "body",
        query: { kind: "body", filters: { name: "BodyA" } },
      },
      plane: {
        kind: "plane",
        query: { kind: "plane", filters: { name: "XY" } },
      },
    }),
    []
  );
  assert.equal(step.kind, "execute");
  const code = step.prepared.request.code;
  const symbols = pythonAstSymbols(code);
  assert.deepEqual(
    symbols.topLevelFunctions,
    [
      ...directRootQueryFunctions,
      "_reference_query_candidates_member",
      "_reference_query_variant_1",
    ].sort()
  );
  assert.deepEqual(symbols.topLevelClasses, ["_CadDocumentContext"]);
  assert.deepEqual(symbols.imports, rootQueryImports);
  assert.ok(symbols.functions.includes("_reference_query_variant_0"));
  assert.ok(symbols.functions.includes("_reference_query_variant_1"));
  assert.ok(symbols.functions.includes("_reference_query_candidates_body"));
  assert.ok(symbols.functions.includes("_reference_query_candidates_member"));
  assertNoBasicReferenceContext(
    code,
    "independent root body and plane queries"
  );
  assert.ok(
    !symbols.functions.includes("_reference_query_filter_radius_reasons")
  );
  assert.ok(
    !symbols.functions.includes("_reference_query_filter_adjacency_reasons")
  );
  assert.ok(!symbols.functions.includes("_entity_query"));
  assert.ok(!symbols.classes.includes("_CadComponentSelectionContext"));
  const composed = functionDetail(symbols, "_reference_query_query_composed");
  assert.equal(composed.ifCount, 2);
  assert.deepEqual(composed.calls, [
    "ValueError",
    "_reference_query_variant_0",
    "_reference_query_variant_1",
  ]);
  assert.match(composed.source, /'kind': 'body'/);
  assert.match(composed.source, /'kind': 'plane'/);
  assert.doesNotMatch(composed.source, /radius|adjacency|occurrence/);
  const bodyVariant = functionDetail(symbols, "_reference_query_variant_0");
  const planeVariant = functionDetail(symbols, "_reference_query_variant_1");
  assert.match(bodyVariant.source, /_reference_query_candidates_body/);
  assert.match(planeVariant.source, /'constructionPlanes'/);
  for (const variant of [bodyVariant, planeVariant]) {
    assert.equal(variant.ifCount, 1);
    assert.match(variant.source, /required=\('name',\)/);
    assert.match(variant.source, /_entity_name_reasons/);
    assert.match(variant.source, /_reference_query_assert_identity\(ctx\)/);
    assert.doesNotMatch(
      variant.source,
      /'radius'|'adjacency'|'axis'|'occurrence'|'component'/
    );
  }
  const queryCalls = symbols.moduleCalls.filter((call) =>
    call.startsWith("_reference_query_resolve_composed(")
  );
  assert.equal(queryCalls.length, 2);
  assert.ok(queryCalls.some((call) => /'body'\)$/.test(call)));
  assert.ok(queryCalls.some((call) => /'plane'\)$/.test(call)));
  await checkAdmission(`${step.prepared.typeCheckPrelude}\n${code}`);

  const outcome = runPython(code);
  assert.equal(outcome["error"], undefined, JSON.stringify(outcome));
  assert.equal(outcome["planeType"], "adsk::core::Plane");
  assert.equal(outcome["candidateEnumerations"], 1);
  assert.equal((outcome["result"] as Record<string, unknown>)["edgeCount"], 1);

  const native = await prepareNative(step);
  assert.doesNotMatch(native.code, /class _CadComponentSelectionContext/);
  const nativeOutcome = runPython(native.code);
  assert.deepEqual(nativeOutcome["result"], outcome["result"]);
  const receipt = nativeOutcome["receipt"] as Record<string, unknown>;
  assert.equal(receipt["swarmSourceHash"], step.prepared.sourceHash);
  assert.deepEqual(receipt["document"], document);
});

test("measure.section resolves a body query through nested component selection", async () => {
  const componentQuery = { kind: "component", filters: { name: "Child" } };
  const step = planner.next(
    rootFor({
      body: {
        kind: "body",
        query: {
          kind: "body",
          component: { query: componentQuery },
          filters: { name: "ChildBody" },
        },
      },
      plane: {
        kind: "plane",
        query: {
          kind: "plane",
          component: { query: componentQuery },
          filters: { name: "XY" },
        },
      },
    }),
    []
  );
  assert.equal(step.kind, "execute");
  const code = step.prepared.request.code;
  const symbols = pythonAstSymbols(code);
  assert.ok(symbols.functions.includes("_component_global_candidates"));
  assert.ok(symbols.classes.includes("_CadQueryContext"));
  assert.ok(!symbols.classes.includes("_CadComponentSelectionContext"));
  assert.ok(symbols.functions.includes("_cad_entity_query_context"));
  assert.ok(symbols.functions.includes("_cad_resolve_basic_reference_full"));
  assert.ok(symbols.classes.includes("CadContext"));
  assert.ok(!symbols.functions.includes("_measure_section_root_query_proxy"));
  assert.ok(symbols.methods["CadContext"]?.includes("_scope"));
  assert.ok(symbols.methods["CadContext"]?.includes("resolve"));
  const queryContext = symbols.classMethods["_CadQueryContext"];
  assert.deepEqual(Object.keys(queryContext!).sort(), ["__init__", "resolve"]);
  assert.match(queryContext!["resolve"]!, /'query' in ref/);
  assert.match(queryContext!["resolve"]!, /self\._resolve_query/);
  const cadContext = symbols.classMethods["CadContext"];
  assert.match(cadContext!["resolve"]!, /self\._cad_resolve_basic_reference/);
  assert.ok(symbols.topLevelFunctions.includes("_component_global_candidates"));
  assert.ok(symbols.topLevelFunctions.includes("_reference_query_scope"));
  assert.match(
    step.prepared.typeCheckPrelude!,
    /class _CadComponentSelectionContext/
  );
  assert.ok(symbols.functions.includes("_measure_section_space"));
  assert.ok(!symbols.functions.includes("_entity_query"));
  await checkAdmission(`${step.prepared.typeCheckPrelude}\n${code}`);

  const outcome = runPython(code);
  assert.equal(outcome["error"], undefined, JSON.stringify(outcome));
  assert.deepEqual((outcome["result"] as Record<string, unknown>)["context"], {
    space: "component local",
    component: {
      token: "child-component-token",
      kind: "component",
      name: "Child",
    },
  });
  assert.equal(outcome["candidateEnumerations"], 1);

  const native = await prepareNative(step);
  assert.doesNotMatch(native.code, /class _CadComponentSelectionContext/);
  const nativeOutcome = runPython(native.code);
  assert.deepEqual(nativeOutcome["result"], outcome["result"]);
  const receipt = nativeOutcome["receipt"] as Record<string, unknown>;
  assert.equal(receipt["swarmSourceHash"], step.prepared.sourceHash);
});

test("measure.section resolves occurrence-scoped body and plane queries", async () => {
  const root = rootFor({
    body: {
      kind: "body",
      query: {
        kind: "body",
        occurrence: "Child:1",
        filters: { name: "ChildBody" },
      },
    },
    plane: {
      kind: "plane",
      query: {
        kind: "plane",
        occurrence: "Child:1",
        filters: { name: "XY" },
      },
    },
  });
  const observation = planner.next(root, []);
  assert.equal(observation.kind, "observe");
  assert.match(observation.prepared.request.code, /Child:1/);
  const step = planner.next(root, [aliasResult({ "Child:1": null })]);
  assert.equal(step.kind, "execute");
  const code = step.prepared.request.code;
  assert.match(code, /_reference_query_scope/);
  assert.match(code, /_measure_section_copy_proxy\(body\)/);
  assert.doesNotMatch(code, /_measure_section_copy_local/);
  await checkAdmission(`${step.prepared.typeCheckPrelude}\n${code}`);

  const outcome = runPython(code);
  assert.equal(outcome["error"], undefined, JSON.stringify(outcome));
  assert.equal(outcome["candidateEnumerations"], 1);
  assert.deepEqual((outcome["result"] as Record<string, unknown>)["context"], {
    space: "assembly",
    component: { kind: "component", name: "root" },
  });
  assert.equal((outcome["result"] as Record<string, unknown>)["edgeCount"], 1);

  const native = await prepareNative(step);
  const nativeOutcome = runPython(native.code);
  assert.deepEqual(nativeOutcome["result"], outcome["result"]);
  const receipt = nativeOutcome["receipt"] as Record<string, unknown>;
  assert.equal(receipt["swarmSourceHash"], step.prepared.sourceHash);
});

test("measure.section observes query-scope aliases before query planning", () => {
  const root = rootFor({
    body: {
      query: {
        kind: "body",
        component: "Child",
        filters: { name: "ChildBody" },
      },
    },
    plane: "XY",
  });
  const first = planner.next(root, []);
  assert.equal(first.kind, "observe");
  assert.doesNotMatch(
    first.prepared.request.code,
    /_reference_query_resolve_composed/
  );
  assert.doesNotMatch(
    first.prepared.request.code,
    /_reference_query_candidates_body/
  );

  const missingTarget = planner.next(root, [
    aliasResult({ Child: JSON.stringify("NestedChild") }),
  ]);
  assert.equal(missingTarget.kind, "observe");
  assert.match(missingTarget.prepared.request.code, /NestedChild/);
  assert.doesNotMatch(
    missingTarget.prepared.request.code,
    /_reference_query_resolve_composed/
  );
});

test("measure.section rejects cyclic query-scope aliases before execution", () => {
  const root = rootFor({
    body: {
      query: {
        kind: "body",
        component: "Child",
        filters: { name: "ChildBody" },
      },
    },
    plane: "XY",
  });
  assert.equal(planner.next(root, []).kind, "observe");
  assert.equal(
    planner.next(root, [aliasResult({ Child: JSON.stringify("NestedChild") })])
      .kind,
    "observe"
  );
  assert.throws(
    () =>
      planner.next(root, [
        aliasResult({ Child: JSON.stringify("NestedChild") }),
        aliasResult({ NestedChild: JSON.stringify("Child") }),
      ]),
    /Cyclic observed alias reference/
  );
});

test("measure.section rejects stale query-scope aliases before candidate enumeration", async () => {
  const root = rootFor({
    body: {
      query: {
        kind: "body",
        component: "Child",
        filters: { name: "ChildBody" },
      },
    },
    plane: "XY",
  });
  assert.equal(planner.next(root, []).kind, "observe");
  const step = planner.next(root, [aliasResult({ Child: null })]);
  assert.equal(step.kind, "execute");
  assert.match(
    step.prepared.request.code,
    /_cad_alias_assert_absent\(root, "Child"\)/
  );
  await checkAdmission(
    `${step.prepared.typeCheckPrelude}\n${step.prepared.request.code}`
  );

  const outcome = runPython(step.prepared.request.code, {
    Child: JSON.stringify({ token: "child-component-token" }),
  });
  assert.equal(outcome["errorType"], "RuntimeError");
  assert.match(
    String(outcome["error"]),
    /Entity alias changed after its reference snapshot/
  );
  assert.equal(outcome["candidateEnumerations"], 0);
});

test("measure.section rejects query kind mismatches before candidate enumeration", async () => {
  const step = planner.next(
    rootFor({
      body: {
        kind: "body",
        query: { kind: "face", filters: { name: "PlanarFace" } },
      },
      plane: "XY",
    }),
    []
  );
  assert.equal(step.kind, "execute");
  const code = step.prepared.request.code;
  await checkAdmission(`${step.prepared.typeCheckPrelude}\n${code}`);

  const outcome = runPython(code);
  assert.equal(outcome["errorType"], "ValueError");
  assert.match(
    String(outcome["error"]),
    /Query kind conflicts with required reference kind/
  );
  assert.equal(outcome["candidateEnumerations"], 0);

  const planeStep = planner.next(
    rootFor({
      body: { token: "body-token" },
      plane: {
        kind: "plane",
        query: { kind: "face", filters: { name: "PlanarFace" } },
      },
    }),
    []
  );
  assert.equal(planeStep.kind, "execute");
  const planeCode = planeStep.prepared.request.code;
  await checkAdmission(`${planeStep.prepared.typeCheckPrelude}\n${planeCode}`);
  const planeOutcome = runPython(planeCode);
  assert.equal(planeOutcome["errorType"], "ValueError");
  assert.match(
    String(planeOutcome["error"]),
    /Query kind conflicts with required reference kind/
  );
  assert.equal(planeOutcome["candidateEnumerations"], 0);
});

test("measure.section observes name aliases and rejects stale alias absence before resolving geometry", async () => {
  const root = rootFor({ body: "BodyA", plane: "XY" });
  const observation = planner.next(root, []);
  assert.equal(observation.kind, "observe");
  assert.match(observation.prepared.request.code, /_cad_alias_snapshot/);
  assert.doesNotMatch(observation.prepared.request.code, /planeIntersection/);

  const execute = planner.next(root, [aliasResult({ BodyA: null })]);
  assert.equal(execute.kind, "execute");
  const code = execute.prepared.request.code;
  assert.match(code, /_cad_alias_assert_absent\(root, "BodyA"\)/);
  assert.match(
    code,
    /_measure_section_body_name_candidates\(body_component, "BodyA"\)/
  );
  assert.doesNotMatch(code, /_measure_section_token_kind/);
  assert.doesNotMatch(code, /_measure_section_copy_proxy/);

  await checkAdmission(`${execute.prepared.typeCheckPrelude}\n${code}`);
  const success = runPython(code);
  const result = success["result"] as Record<string, unknown>;
  assert.equal(result["edgeCount"], 1);
  assert.equal((result["totalLength"] as Record<string, unknown>)["value"], 20);

  const stale = runPython(code, {
    BodyA: JSON.stringify({ token: "body-token" }),
  });
  assert.equal(stale["errorType"], "RuntimeError");
  assert.match(
    String(stale["error"]),
    /Entity alias changed after its reference snapshot/
  );

  const aliasTarget = planner.next(root, [
    aliasResult({ BodyA: JSON.stringify({ token: "body-token" }) }),
  ]);
  assert.equal(aliasTarget.kind, "execute");
  assert.match(aliasTarget.prepared.request.code, /_cad_alias_assert_current/);
  assert.match(
    aliasTarget.prepared.request.code,
    /_measure_section_token_kind/
  );
  await checkAdmission(
    `${aliasTarget.prepared.typeCheckPrelude}\n${aliasTarget.prepared.request.code}`
  );
  const aliasOutcome = runPython(aliasTarget.prepared.request.code, {
    BodyA: JSON.stringify({ token: "body-token" }),
  });
  assert.equal(
    (aliasOutcome["result"] as Record<string, unknown>)["edgeCount"],
    1
  );
});

test("measure.section refuses a null kernel result instead of reporting an empty section", async () => {
  const step = planner.next(
    rootFor({ body: { token: "body-token" }, plane: "XY" }),
    []
  );
  assert.equal(step.kind, "execute");
  const code = step.prepared.request.code.replace(
    "manager.planeIntersection(body, plane)",
    "None"
  );
  const outcome = runPython(code);
  assert.equal(outcome["errorType"], "RuntimeError");
  assert.match(
    String(outcome["error"]),
    /not reported as a verified empty section/
  );
});

test("measure.section accepts planar face geometry and rejects non-planar geometry", async () => {
  const step = planner.next(
    rootFor({
      body: { token: "body-token" },
      plane: { token: "face-token", kind: "face" },
    }),
    []
  );
  assert.equal(step.kind, "execute");
  const code = step.prepared.request.code;
  assert.match(code, /_measure_section_face_geometry\(plane\)/);
  assert.doesNotMatch(code, /_measure_section_plane_geometry/);
  assert.doesNotMatch(code, /_measure_section_construction_plane_geometry/);
  await checkAdmission(`${step.prepared.typeCheckPrelude}\n${code}`);

  const planar = runPython(code);
  assert.equal(planar["planeType"], "adsk::core::Plane");
  assert.equal((planar["result"] as Record<string, unknown>)["edgeCount"], 1);

  const nonPlanar = runPython(code, {}, "adsk::core::Cylinder");
  assert.equal(nonPlanar["errorType"], "ValueError");
  assert.match(String(nonPlanar["error"]), /Section plane must be planar/);
  assert.equal(nonPlanar["planeType"], null);
});

test("measure.section observes independent aliases together without confusing their scopes", () => {
  const root = rootFor({ body: "BodyA", plane: "CutPlane" });
  const observation = planner.next(root, []);
  assert.equal(observation.kind, "observe");
  const execute = planner.next(root, [
    aliasResult({ BodyA: null, CutPlane: null }),
  ]);
  assert.equal(execute.kind, "execute");
  assert.match(
    execute.prepared.request.code,
    /_measure_section_plane_name_candidates/
  );
  assert.match(
    execute.prepared.request.code,
    /_measure_section_body_name_candidates/
  );
});

test("measure.section resolves component-local references within the declared component", async () => {
  const root = rootFor({
    body: { name: "ChildBody", component: "Child" },
    plane: { name: "XY", component: "Child" },
  });
  const observation = planner.next(root, []);
  assert.equal(observation.kind, "observe");
  assert.match(observation.prepared.request.code, /"Child"/);
  assert.match(observation.prepared.request.code, /"ChildBody"/);

  const execute = planner.next(root, [
    aliasResult({ Child: null, ChildBody: null }),
  ]);
  assert.equal(execute.kind, "execute");
  const code = execute.prepared.request.code;
  assert.match(code, /_measure_section_component_name_candidates/);
  assert.match(code, /_measure_section_body_name_candidates/);
  assert.doesNotMatch(code, /_measure_section_proxy/);
  await checkAdmission(`${execute.prepared.typeCheckPrelude}\n${code}`);

  const outcome = runPython(code);
  const result = outcome["result"] as Record<string, unknown>;
  assert.deepEqual(result["context"], {
    space: "component local",
    component: {
      token: "child-component-token",
      kind: "component",
      name: "Child",
    },
  });
});

test("measure.section guards scoped token ownership and excludes name resolvers", async () => {
  const root = rootFor({
    body: { token: "child-body-token", component: "Child" },
    plane: { token: "child-plane-token", kind: "plane", component: "Child" },
  });
  const observation = planner.next(root, []);
  assert.equal(observation.kind, "observe");

  const execute = planner.next(root, [aliasResult({ Child: null })]);
  assert.equal(execute.kind, "execute");
  const code = execute.prepared.request.code;
  assert.match(code, /_measure_section_assert_owner/);
  assert.match(code, /_measure_section_token_kind/);
  assert.match(code, /_measure_section_construction_plane_geometry\(plane\)/);
  assert.doesNotMatch(code, /_measure_section_face_geometry/);
  assert.doesNotMatch(code, /_measure_section_plane_geometry/);
  assert.doesNotMatch(code, /_measure_section_body_name_candidates/);
  await checkAdmission(`${execute.prepared.typeCheckPrelude}\n${code}`);

  const outcome = runPython(code);
  assert.deepEqual((outcome["result"] as Record<string, unknown>)["context"], {
    space: "component local",
    component: {
      token: "child-component-token",
      kind: "component",
      name: "Child",
    },
  });
});

test("measure.section resolves occurrence-scoped body and plane into assembly coordinates", async () => {
  const root = rootFor({
    body: { name: "ChildBody", occurrence: "Child:1" },
    plane: { name: "XY", occurrence: "Child:1" },
  });
  const observation = planner.next(root, []);
  assert.equal(observation.kind, "observe");

  const execute = planner.next(root, [
    aliasResult({ "Child:1": null, ChildBody: null }),
  ]);
  assert.equal(execute.kind, "execute");
  const code = execute.prepared.request.code;
  assert.match(code, /_measure_section_occurrence_name_candidates/);
  assert.match(code, /_measure_section_body_proxy_name_candidates/);
  assert.match(
    code,
    /_measure_section_plane_proxy_name_candidates|_measure_section_proxy/
  );
  assert.match(code, /_measure_section_copy_proxy\(body\)/);
  assert.doesNotMatch(code, /_measure_section_body_name_candidates\(/);
  await checkAdmission(`${execute.prepared.typeCheckPrelude}\n${code}`);

  const outcome = runPython(code);
  const result = outcome["result"] as Record<string, unknown>;
  assert.deepEqual(result["context"], {
    space: "assembly",
    component: { kind: "component", name: "root" },
  });
  assert.equal(result["edgeCount"], 1);
});

test("measure.section rejects unsupported inputs and query-reference wrappers before dispatch", () => {
  const invalidInputs: Array<[JsonValue, RegExp]> = [
    [{ body: "BodyA" }, /Missing inputs/],
    [
      { body: "BodyA", plane: "XY", mode: "area" },
      /supports computed intersection curves only/,
    ],
    [{ body: "BodyA", plane: "XY", units: "ft" }, /Unsupported length units/],
    [
      { body: { name: "BodyA", kind: "face" }, plane: "XY" },
      /reference kind must be body/,
    ],
    [
      { body: "BodyA", plane: { name: "XY", kind: "body" } },
      /kind must be plane or face/,
    ],
    [
      {
        body: {
          query: { kind: "body", filters: { name: "BodyA" } },
          component: "Child",
        },
        plane: "XY",
      },
      /query reference fields are not supported/,
    ],
  ];

  for (const [data, expected] of invalidInputs)
    assert.throws(() => planner.next(rootFor(data), []), expected);
});

test("measure.section converts intersection lengths into each supported unit", () => {
  const expected: Record<string, number> = {
    mm: 20,
    cm: 2,
    m: 0.02,
    in: 2 / 2.54,
  };
  for (const [units, length] of Object.entries(expected)) {
    const step = planner.next(
      rootFor({ body: { token: "body-token" }, plane: "XY", units }),
      []
    );
    assert.equal(step.kind, "execute");
    const outcome = runPython(step.prepared.request.code);
    const result = outcome["result"] as Record<string, unknown>;
    const totalLength = result["totalLength"] as Record<string, unknown>;
    assert.equal(totalLength["units"], units);
    assert.ok(Math.abs(Number(totalLength["value"]) - length) < 1e-12);
  }
});
