import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { resolve } from "node:path";
import { spawnSync } from "node:child_process";
import test from "node:test";
import { createCadRuntime, loadCadMethodModules } from "../src/cad";
import { batchCatalog } from "../src/coordinators/batch-validation/catalog";
import { capabilityInventory } from "../src/catalog/inventory";
import type { DocumentPin, JsonValue } from "../src/contracts";
import { createPythonAdmission } from "../src/python";
import { preparePinnedPython } from "../src/runtime/python";

const methodDirectory = resolve(__dirname, "../src/cad/methods");
const methods = loadCadMethodModules(methodDirectory);
const copyBodiesMethod = methods.find(
  (method) => method.operation === "assembly.copy_bodies"
);
assert.ok(copyBodiesMethod);

const runtime = createCadRuntime({
  sourceRoot: process.cwd(),
  methods: [copyBodiesMethod],
});

const sourceDocument = {
  name: "Owned source",
  creationId: "source-creation",
  fileId: "source-file",
  version: 3,
};
const targetDocument: DocumentPin = {
  name: "Owned scratch",
  creationId: "target-creation",
};

const rootBody = (token: string, name = "Source body") => ({
  token,
  kind: "body",
  name,
  component: { kind: "component", name: "root" },
});

const occurrence = (
  token: string,
  path: string,
  component?: { token: string; name: string }
) => ({
  token,
  kind: "occurrence",
  path,
  ...(component === undefined
    ? {}
    : {
        component: {
          token: component.token,
          kind: "component",
          name: component.name,
        },
      }),
});

const operation = (
  selection: JsonValue,
  options: {
    readonly sourceDocument?: JsonValue;
    readonly namePrefix?: string;
    readonly maxBodies?: number;
    readonly document?: DocumentPin;
  } = {}
) =>
  runtime.prepare({
    operation: "assembly.copy_bodies",
    data: {
      sourceDocument: options.sourceDocument ?? sourceDocument,
      selection,
      ...(options.namePrefix === undefined
        ? {}
        : { namePrefix: options.namePrefix }),
      ...(options.maxBodies === undefined
        ? {}
        : { maxBodies: options.maxBodies }),
    },
    document: options.document ?? targetDocument,
    requestId: "assembly-copy-bodies-test",
  });

const pythonHarness = `
import json, sys, types

request = json.load(sys.stdin)
scenario = request.get("scenario", {})

class Collection:
    def __init__(self, values=()):
        self.values = list(values)
    @property
    def count(self):
        return len(self.values)
    def item(self, index):
        return self.values[index]

class Matrix:
    def __init__(self, values=None):
        self.values = list(values or [
            1, 0, 0, 0, 0, 1, 0, 0,
            0, 0, 1, 0, 0, 0, 0, 1,
        ])
    def asArray(self):
        return list(self.values)
    def setWithArray(self, values):
        if len(values) != 16:
            return False
        self.values = list(values)
        return True

class Body:
    def __init__(self, name, token, parent, point=None):
        self.name = name
        self.entityToken = token
        self.parentComponent = parent
        self.assemblyContext = None
        self.isValid = True
        self.isVisible = True
        self.point = list(point or [0.0, 0.0, 0.0])

class BodyCollection(Collection):
    def __init__(self, owner, values=()):
        super().__init__(values)
        self.owner = owner
    def add(self, transient, feature):
        index = scenario.setdefault("addCalls", 0)
        scenario["addCalls"] = index + 1
        if scenario.get("failAddAt") == index:
            if scenario.get("mutateBeforeAddFailure"):
                self._persist(transient, feature)
            raise RuntimeError("injected add failure")
        return self._persist(transient, feature)
    def _persist(self, transient, feature):
        body = Body(
            transient.name,
            "target-body-%d" % (len(feature.bodies.values) + 1),
            self.owner,
            transient.point,
        )
        feature.bodies.values.append(body)
        self.values.append(body)
        self.owner.document.isModified = True
        return body

class Component:
    def __init__(self, name, token, document, body_specs=()):
        self.name = name
        self.entityToken = token
        self.document = document
        self.isValid = True
        self.bRepBodies = BodyCollection(self)
        for spec in body_specs:
            body = Body(spec["name"], spec["token"], self, spec.get("point"))
            body.isVisible = not spec.get("hidden", False)
            self.bRepBodies.values.append(body)
        self.allOccurrences = Collection()
        self.features = None

class Timeline:
    def __init__(self):
        self.count = 0
        self.markerPosition = 0

class BaseFeature:
    def __init__(self, design, token="base-feature-1"):
        self.entityToken = token
        self.name = "Copied bodies"
        self.isValid = True
        self.bodies = Collection()
        self.design = design
        self.startCalls = 0
        self.finishCalls = 0
    def startEdit(self):
        self.startCalls += 1
        return scenario.get("startEditOk", True)
    def finishEdit(self):
        self.finishCalls += 1
        if scenario.get("dropLastResultBody") and self.bodies.values:
            self.bodies.values.pop()
        return not scenario.get("failFinishEdit", False)

class BaseFeatures:
    def __init__(self, design, document):
        self.design = design
        self.document = document
        self.addCalls = 0
        self.last = None
    def add(self):
        self.addCalls += 1
        self.last = BaseFeature(self.design)
        self.design.timeline.count += 1
        self.design.timeline.markerPosition = self.design.timeline.count
        self.document.isModified = True
        return self.last

class Features:
    def __init__(self, base_features):
        self.baseFeatures = base_features

class Design:
    def __init__(self, document, root, parametric):
        self.parentDocument = document
        self.rootComponent = root
        self.designType = "parametric" if parametric else "other"
        self.isConfiguredDesign = False
        self.isConfiguration = False
        self.activeEditObject = root
        self.timeline = Timeline()
        self.snapshots = types.SimpleNamespace(hasPendingSnapshot=False)
    @staticmethod
    def cast(value):
        return value if isinstance(value, Design) else None

class DataFile:
    def __init__(self, file_id, version):
        self.id = file_id
        self.versionNumber = version
        self.isComplete = True
        self.isReadOnly = False
        self.isValid = True

class Products:
    def __init__(self, design):
        self.design = design
    def itemByProductType(self, product_type):
        assert product_type == "DesignProductType"
        return self.design

class Document:
    def __init__(self, name, creation_id, data_file=None):
        self.name = name
        self.creationId = creation_id
        self.dataFile = data_file
        self.isValid = True
        self.isModified = False
        self.allDocumentReferences = Collection()
        self.products = None
        self.design = None

def build_document(name, creation_id, data_file, body_specs, parametric):
    document = Document(name, creation_id, data_file)
    root = Component("Root", creation_id + "-root", document, body_specs)
    design = Design(document, root, parametric)
    document.design = design
    document.products = Products(design)
    return document, root, design

source_version = scenario.get("sourceVersion", 3)
source_doc, source_root, source_design = build_document(
    "Owned source",
    "source-creation",
    DataFile("source-file", source_version),
    scenario.get("rootBodies", [
        {"name": "Source body", "token": "source-body", "point": [1.0, 2.0, 3.0]}
    ]),
    False,
)
target_doc, target_root, target_design = build_document(
    "Owned scratch", "target-creation", None, [], True
)
base_features = BaseFeatures(target_design, target_doc)
target_root.features = Features(base_features)

class Occurrence:
    def __init__(self, spec, component):
        self.name = spec["name"]
        self.entityToken = spec["token"]
        self.fullPathName = spec["path"]
        self.component = component
        self.transform2 = Matrix(spec["transform"])
        self.isValid = True

components = {}
for spec in scenario.get("components", []):
    components[spec["token"]] = Component(
        spec["name"], spec["token"], source_doc, spec.get("bodies", [])
    )
occurrence_specs = scenario.get("occurrences", [])
for spec in occurrence_specs:
    component = components[spec["componentToken"]]
    source_root.allOccurrences.values.append(Occurrence(spec, component))

class TemporaryBRepManager:
    def __init__(self):
        self.copyCalls = 0
        self.transformCalls = 0
    def copy(self, body):
        self.copyCalls += 1
        return Body(
            body.name,
            "transient-%d" % self.copyCalls,
            body.parentComponent,
            body.point,
        )
    def transform(self, body, matrix):
        self.transformCalls += 1
        if scenario.get("failTransform", False):
            return False
        values = matrix.asArray()
        x, y, z = body.point
        body.point = [
            values[0] * x + values[1] * y + values[2] * z + values[3],
            values[4] * x + values[5] * y + values[6] * z + values[7],
            values[8] * x + values[9] * y + values[10] * z + values[11],
        ]
        return True

manager = TemporaryBRepManager()
documents = Collection([source_doc, target_doc])
app = types.SimpleNamespace(documents=documents)
adsk = types.ModuleType("adsk")
core = types.ModuleType("adsk.core")
fusion = types.ModuleType("adsk.fusion")
class Application:
    @staticmethod
    def get():
        return app
class Matrix3D:
    @staticmethod
    def create():
        return Matrix()
core.Application = Application
core.Matrix3D = Matrix3D
fusion.Design = Design
fusion.DesignTypes = types.SimpleNamespace(ParametricDesignType="parametric")
fusion.TemporaryBRepManager = types.SimpleNamespace(get=lambda: manager)
adsk.core = core
adsk.fusion = fusion
sys.modules.update({"adsk": adsk, "adsk.core": core, "adsk.fusion": fusion})

scope = {"__name__": "__main__", "__swarm_document__": target_doc}
try:
    exec(compile(request["code"], "<assembly-copy-bodies>", "exec"), scope)
    result = {
        "ok": True,
        "result": json.loads(scope["_mcp_result"]),
    }
except Exception as error:
    result = {"ok": False, "error": str(error)}
result.update({
    "copyCalls": manager.copyCalls,
    "transformCalls": manager.transformCalls,
    "featureAddCalls": base_features.addCalls,
    "finishCalls": 0 if base_features.last is None else base_features.last.finishCalls,
    "sourceModified": source_doc.isModified,
    "targetModified": target_doc.isModified,
    "targetBodyPoints": [body.point for body in target_root.bRepBodies.values],
})
print(json.dumps(result, allow_nan=False))
`;

const runPayload = (
  code: string,
  scenario: Readonly<Record<string, unknown>> = {}
) => {
  const result = spawnSync("python3", ["-I", "-S", "-B", "-c", pythonHarness], {
    encoding: "utf8",
    input: JSON.stringify({ code, scenario }),
  });
  assert.equal(result.status, 0, result.stdout + result.stderr);
  return JSON.parse(result.stdout) as {
    ok: boolean;
    error?: string;
    result?: {
      sourcePin: { fileId: string; version: number };
      targetPin: { creationId: string };
      baseFeatureRef: { token: string; kind: string };
      created: Array<{
        sourceInstancePath: string;
        sourceBodyToken: string;
        sourceFileId: string;
        sourceVersion: number;
        targetBodyRef: { token: string; kind: string; name: string };
      }>;
      bodyCount: number;
      atomic: boolean;
      sourceUnchanged: boolean;
      frame: {
        matrix: number[];
        matrixLayout: string;
        vectorConvention: string;
        lengthUnits: string;
      };
      partialFailure?: {
        stage: string;
        error?: string;
        finishEditError?: string;
        readbackError?: string;
      };
    };
    copyCalls: number;
    transformCalls: number;
    featureAddCalls: number;
    finishCalls: number;
    sourceModified: boolean;
    targetModified: boolean;
    targetBodyPoints: number[][];
  };
};

test("assembly.copy_bodies is registered and described as a target mutation", () => {
  assert.equal(
    methods.filter((method) => method.operation === "assembly.copy_bodies")
      .length,
    1
  );
  const catalogEntry = capabilityInventory.find(
    ({ item }) => item.id === "assembly.copy_bodies"
  );
  assert.ok(catalogEntry);
  assert.deepEqual(batchCatalog["assembly.copy_bodies"], {
    required: ["sourceDocument", "selection"],
    inputKeys: ["sourceDocument", "selection", "namePrefix", "maxBodies"],
    readOnly: false,
  });
  assert.deepEqual(catalogEntry.item.prerequisites.requiredInputs, [
    "sourceDocument",
    "selection",
  ]);
  assert.equal(catalogEntry.item.mutation.readOnlyRequested, false);
});

test("root-body payload omits occurrence traversal and frame code", () => {
  const prepared = operation([{ rootBody: rootBody("source-body") }]);
  const code = prepared.request.code;
  const units = prepared.artifact.units.map(({ id }) => id);
  assert.ok(units.includes("assembly.copy_bodies.root-bodies"));
  assert.ok(units.includes("assembly.copy_bodies.copy-root-plans"));
  assert.ok(!units.some((id) => id.includes("occurrence")));
  assert.ok(!units.some((id) => id.startsWith("shared.entity-query.")));
  assert.doesNotMatch(
    code,
    /_assembly_copy_bodies_occurrence|_entity_matrix|_entity_multiply|_entity_inverse|transform2|Matrix3D|allOccurrences|class _AssemblyCopyOccurrence|class _AssemblyCopyMatrix|TemporaryBRepManager\.transform|\.isVisible|appearance|material|BooleanOperations|saveAs/
  );
  assert.match(code, /_assembly_copy_bodies_copy_body/);
  assert.match(code, /BaseFeature/);
});

test("flat occurrence payload composes frames without recursive descendants", () => {
  const prepared = operation([
    {
      occurrence: occurrence("leaf-occurrence", "Sub:1+Leaf:1", {
        token: "leaf-component",
        name: "Leaf",
      }),
      recursive: false,
    },
  ]);
  const code = prepared.request.code;
  const units = prepared.artifact.units.map(({ id }) => id);
  assert.ok(units.includes("assembly.copy_bodies.occurrence-matrix"));
  assert.ok(units.includes("assembly.copy_bodies.occurrence-bodies"));
  assert.ok(units.includes("assembly.copy_bodies.occurrence-bodies-for"));
  assert.ok(units.includes("shared.entity-query.entity-matrix"));
  assert.ok(units.includes("shared.entity-query.entity-multiply"));
  assert.ok(units.includes("shared.entity-query.entity-inverse"));
  assert.ok(!units.includes("assembly.copy_bodies.occurrence-recursive"));
  assert.match(code, /TemporaryBRepManager\.transform/);
  assert.match(code, /_entity_inverse\(result\)/);
  assert.doesNotMatch(code, /startswith\(prefix \+ "\\+"\)/);
});

test("recursive occurrence payload alone includes descendant traversal", () => {
  const prepared = operation([
    {
      occurrence: occurrence("sub-occurrence", "Sub:1"),
      recursive: true,
    },
  ]);
  const units = prepared.artifact.units.map(({ id }) => id);
  assert.ok(units.includes("assembly.copy_bodies.occurrence-recursive"));
  assert.ok(units.includes("assembly.copy_bodies.occurrence-bodies-for"));
  assert.ok(!units.includes("assembly.copy_bodies.occurrence-bodies"));
  assert.match(
    prepared.request.code,
    /_assembly_copy_bodies_occurrence_recursive/
  );
});

test("wrapper, Native, and strict admission retain exact prepared bytes", async () => {
  const selections: readonly JsonValue[] = [
    [{ rootBody: rootBody("source-body") }],
    [
      {
        occurrence: occurrence("leaf-occurrence", "Sub:1+Leaf:1"),
        recursive: false,
      },
    ],
    [
      {
        occurrence: occurrence("sub-occurrence", "Sub:1"),
        recursive: true,
      },
    ],
    [
      { rootBody: rootBody("source-body") },
      {
        occurrence: occurrence("leaf-occurrence", "Leaf:1"),
        recursive: false,
      },
    ],
  ];
  const admission = createPythonAdmission({
    typingRoot: resolve(process.cwd(), "runtime/python/typing"),
  });
  for (const selection of selections) {
    const prepared = operation(selection);
    const callerCode = prepared.request.code;
    const callerHash = createHash("sha256").update(callerCode).digest("hex");
    assert.equal(prepared.artifact.sha256, callerHash);
    assert.equal(prepared.sourceHash, callerHash);
    assert.equal(prepared.request.resultMode, "capture");
    assert.equal(prepared.request.activateDocument, false);
    assert.equal(prepared.request.documentBinding, "__swarm_document__");

    const native = preparePinnedPython(
      callerCode,
      prepared.request.document,
      prepared.request.resultMode,
      prepared.request.activateDocument,
      prepared.request.documentBinding
    );
    assert.equal(native.sourceHash, callerHash);
    assert.equal(
      native.wireHash,
      createHash("sha256").update(native.code, "utf8").digest("hex")
    );
    assert.ok(native.code.includes(JSON.stringify(callerCode)));
    assert.ok(native.code.includes(JSON.stringify(callerHash)));

    const checked = await admission.check(admission.prepare(native.code));
    assert.equal(checked.report.status, "passed");
    assert.deepEqual(checked.report.diagnostics, []);
  }
});

test("root-body execution copies native geometry and reports exact provenance", () => {
  const prepared = operation(
    [{ rootBody: rootBody("source-body", "Hidden source") }],
    { namePrefix: "Snapshot - " }
  );
  const execution = runPayload(prepared.request.code, {
    rootBodies: [
      {
        name: "Hidden source",
        token: "source-body",
        point: [1, 2, 3],
        hidden: true,
      },
    ],
  });
  assert.equal(execution.ok, true, execution.error);
  assert.deepEqual(execution.result?.created, [
    {
      sourceInstancePath: "",
      sourceBodyToken: "source-body",
      sourceFileId: "source-file",
      sourceVersion: 3,
      targetBodyRef: {
        token: "target-body-1",
        kind: "body",
        name: "Snapshot - Hidden source",
        component: { kind: "component", name: "root" },
      },
    },
  ]);
  assert.equal(execution.result?.atomic, false);
  assert.equal(execution.result?.sourceUnchanged, true);
  assert.equal(execution.sourceModified, false);
  assert.equal(execution.targetModified, true);
  assert.deepEqual(execution.targetBodyPoints, [[1, 2, 3]]);
  assert.equal(execution.copyCalls, 1);
  assert.equal(execution.transformCalls, 0);
});

test("multiple root bodies use one BaseFeature and retain deterministic readback", () => {
  const prepared = operation([
    { rootBody: rootBody("body-one", "One") },
    { rootBody: rootBody("body-two", "Two") },
  ]);
  const execution = runPayload(prepared.request.code, {
    rootBodies: [
      { name: "One", token: "body-one", point: [1, 0, 0] },
      { name: "Two", token: "body-two", point: [2, 0, 0] },
    ],
  });
  assert.equal(execution.ok, true, execution.error);
  assert.equal(execution.featureAddCalls, 1);
  assert.equal(execution.finishCalls, 1);
  assert.equal(execution.result?.bodyCount, 2);
  assert.deepEqual(execution.targetBodyPoints, [
    [1, 0, 0],
    [2, 0, 0],
  ]);
});

test("nested recursive occurrences preserve each root-context instance transform", () => {
  const identity = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
  const parent = [0, -1, 0, 10, 1, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
  const childOne = [0, -1, 0, 5, 1, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
  const childTwo = [0, -1, 0, 0, 1, 0, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
  const prepared = operation([
    {
      occurrence: occurrence("sub-occurrence", "Sub:1"),
      recursive: true,
    },
  ]);
  const execution = runPayload(prepared.request.code, {
    rootBodies: [],
    components: [
      {
        name: "Subassembly",
        token: "sub-component",
        bodies: [],
      },
      {
        name: "Leaf",
        token: "leaf-component",
        bodies: [
          {
            name: "Repeated body",
            token: "leaf-body",
            point: [1, 2, 3],
          },
        ],
      },
    ],
    occurrences: [
      {
        name: "Sub:1",
        token: "sub-occurrence",
        path: "Sub:1",
        componentToken: "sub-component",
        transform: parent,
      },
      {
        name: "Leaf:1",
        token: "leaf-one",
        path: "Sub:1+Leaf:1",
        componentToken: "leaf-component",
        transform: childOne,
      },
      {
        name: "Leaf:2",
        token: "leaf-two",
        path: "Sub:1+Leaf:2",
        componentToken: "leaf-component",
        transform: childTwo,
      },
    ],
  });
  assert.equal(execution.ok, true, execution.error);
  assert.equal(execution.result?.bodyCount, 2);
  assert.deepEqual(
    execution.result?.created.map(({ sourceInstancePath, sourceBodyToken }) => [
      sourceInstancePath,
      sourceBodyToken,
    ]),
    [
      ["Sub:1+Leaf:1", "leaf-body"],
      ["Sub:1+Leaf:2", "leaf-body"],
    ]
  );
  assert.deepEqual(execution.targetBodyPoints, [
    [3, 1, 3],
    [-2, 1, 3],
  ]);
  assert.deepEqual(execution.result?.frame.matrix, identity);
  assert.equal(execution.transformCalls, 2);
  assert.equal(execution.sourceModified, false);
});

test("stale source, overlapping selections, and limits fail before SDK copies or writes", () => {
  const stale = operation([{ rootBody: rootBody("source-body") }]);
  const staleResult = runPayload(stale.request.code, { sourceVersion: 4 });
  assert.equal(staleResult.ok, false);
  assert.match(staleResult.error ?? "", /version mismatch/);
  assert.equal(staleResult.copyCalls, 0);
  assert.equal(staleResult.featureAddCalls, 0);

  const overlap = operation([
    { rootBody: rootBody("source-body") },
    { rootBody: rootBody("source-body") },
  ]);
  const overlapResult = runPayload(overlap.request.code);
  assert.equal(overlapResult.ok, false);
  assert.match(overlapResult.error ?? "", /overlapping source body instances/);
  assert.equal(overlapResult.copyCalls, 0);
  assert.equal(overlapResult.featureAddCalls, 0);

  const limited = operation(
    [
      { rootBody: rootBody("body-one", "One") },
      { rootBody: rootBody("body-two", "Two") },
    ],
    { maxBodies: 1 }
  );
  const limitResult = runPayload(limited.request.code, {
    rootBodies: [
      { name: "One", token: "body-one" },
      { name: "Two", token: "body-two" },
    ],
  });
  assert.equal(limitResult.ok, false);
  assert.match(limitResult.error ?? "", /exceeds maxBodies/);
  assert.equal(limitResult.copyCalls, 0);
  assert.equal(limitResult.featureAddCalls, 0);
});

test("transform failure precedes feature insertion; add and finish failures retain partial refs", () => {
  const sourceBody = {
    name: "Leaf body",
    token: "leaf-body",
    point: [0, 0, 0],
  };
  const nestedOccurrence = {
    name: "Leaf:1",
    token: "leaf-occurrence",
    path: "Leaf:1",
    componentToken: "leaf-component",
    transform: [1, 0, 0, 4, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1],
  };
  const input = operation([
    {
      occurrence: occurrence("leaf-occurrence", "Leaf:1"),
      recursive: false,
    },
  ]);
  const fixture = {
    rootBodies: [],
    components: [
      { name: "Leaf", token: "leaf-component", bodies: [sourceBody] },
    ],
    occurrences: [nestedOccurrence],
  };
  const transformFailure = runPayload(input.request.code, {
    ...fixture,
    failTransform: true,
  });
  assert.equal(transformFailure.ok, false);
  assert.match(
    transformFailure.error ?? "",
    /TemporaryBRepManager\.transform failed/
  );
  assert.equal(transformFailure.featureAddCalls, 0);

  const rootInput = operation([{ rootBody: rootBody("source-body") }]);
  const addFailure = runPayload(rootInput.request.code, {
    mutateBeforeAddFailure: true,
    failAddAt: 0,
  });
  assert.equal(addFailure.ok, true, addFailure.error);
  assert.equal(addFailure.result?.partialFailure?.stage, "addBody");
  assert.match(
    addFailure.result?.partialFailure?.error ?? "",
    /injected add failure/
  );
  assert.equal(addFailure.result?.bodyCount, 1);
  assert.equal(addFailure.finishCalls, 1);

  const finishFailure = runPayload(rootInput.request.code, {
    failFinishEdit: true,
  });
  assert.equal(finishFailure.ok, true, finishFailure.error);
  assert.equal(finishFailure.result?.partialFailure?.stage, "finishEdit");
  assert.match(
    finishFailure.result?.partialFailure?.finishEditError ?? "",
    /BaseFeature\.finishEdit failed/
  );
  assert.equal(finishFailure.result?.bodyCount, 1);

  const readbackInput = operation([
    { rootBody: rootBody("source-body", "One") },
    { rootBody: rootBody("second-body", "Two") },
  ]);
  const readbackFailure = runPayload(readbackInput.request.code, {
    rootBodies: [
      { name: "One", token: "source-body" },
      { name: "Two", token: "second-body" },
    ],
    dropLastResultBody: true,
  });
  assert.equal(readbackFailure.ok, true, readbackFailure.error);
  assert.equal(readbackFailure.result?.partialFailure?.stage, "readback");
  assert.match(
    readbackFailure.result?.partialFailure?.readbackError ?? "",
    /result-body count does not match/
  );
  assert.equal(readbackFailure.result?.bodyCount, 1);
});

test("invalid inputs do not prepare a caller", () => {
  const validSource = sourceDocument as JsonValue;
  const badInputs: readonly [JsonValue, string][] = [
    [[], "selection must be a nonempty array"],
    [[{ occurrence: occurrence("occ", "Leaf:1") }], "requires"],
    [[{ rootBody: rootBody("body"), unsupported: true }], "unsupported"],
    [
      [{ rootBody: rootBody("body") }],
      "sourceDocument.version must be a positive integer",
    ],
  ];
  for (const [selection, expected] of badInputs) {
    assert.throws(
      () =>
        operation(selection, {
          sourceDocument:
            expected.includes("sourceDocument") && expected.includes("version")
              ? ({
                  name: "Owned source",
                  creationId: "source-creation",
                  fileId: "source-file",
                  version: 0,
                } as JsonValue)
              : validSource,
        }),
      new RegExp(expected)
    );
  }
  assert.throws(
    () => operation([{ rootBody: rootBody("body") }], { maxBodies: 10001 }),
    /maxBodies must be an integer from 1 through 10000/
  );
});
