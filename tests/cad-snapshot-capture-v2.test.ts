import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { resolve } from "node:path";
import test from "node:test";
import { createCadObservedBuildFence, loadCadMethodModules } from "../src/cad";
import type { CadObservedRoot } from "../src/cad/observed-advance";
import type { JsonValue } from "../src/contracts";
import { createPythonAdmission } from "../src/python";
import { preparePinnedPython } from "../src/runtime/python";

const sourceRoot = process.cwd();
const python =
  process.env["REFERENCE_TEST_PYTHON"] ??
  process.env["FMCAD_REFERENCE_PYTHON"] ??
  process.env["FMCAD_PYTHON"] ??
  process.env["PYTHON"] ??
  "python3";
const admission = createPythonAdmission({
  typingRoot: resolve(sourceRoot, "runtime/python/typing"),
  pythonExecutable: python,
});
const method = loadCadMethodModules(
  resolve(__dirname, "../src/cad/methods")
).find((candidate) => candidate.operation === "snapshot.capture_v2");
assert.ok(method?.createObservedPlanner);

const document = {
  name: "Snapshot offline fixture",
  creationId: "snapshot-offline-creation",
  fileId: "snapshot-offline-file",
  version: 7,
};

const root = (data: JsonValue): CadObservedRoot => ({
  clientId: "snapshot-semantic-client",
  requestId: "snapshot-semantic-request",
  buildId: "snapshot-semantic-build",
  input: {
    operation: "snapshot.capture_v2",
    data,
    document,
    requestId: "snapshot-semantic-request",
  },
});

const prepare = (
  data: JsonValue,
  aliasValues: Readonly<Record<string, string | null>> = {}
) => {
  const planner = method.createObservedPlanner!({
    sourceRoot,
    build: createCadObservedBuildFence("snapshot-semantic-build"),
  });
  const observedRoot = root(data);
  let step = planner.next(observedRoot, []);
  const observations: JsonValue[] = [];
  while (step.kind === "observe") {
    const names = [
      ...step.prepared.request.code.matchAll(
        /"([^"\\]*(?:\\.[^"\\]*)*)": _cad_alias_snapshot/g
      ),
    ].map((match) => JSON.parse(`"${match[1]}"`) as string);
    observations.push({
      stdout: JSON.stringify({
        version: 1,
        document: { name: document.name, creationId: document.creationId },
        aliases: Object.fromEntries(
          names.map((name) => [name, aliasValues[name] ?? null])
        ),
      }),
      stderr: "",
      returnValue: null,
    });
    step = planner.next(observedRoot, observations);
  }
  assert.equal(step.kind, "execute");
  return step.prepared;
};

const strictAdmit = async (prepared: ReturnType<typeof prepare>) => {
  assert.ok(prepared.typeCheckPrelude);
  const native = preparePinnedPython(
    prepared.request.code,
    prepared.request.document,
    prepared.request.resultMode,
    prepared.request.activateDocument,
    prepared.request.documentBinding,
    [],
    prepared.typeCheckPrelude
  );
  const checked = await admission.check(
    admission.prepare(native.admissionCode)
  );
  assert.equal(checked.report.status, "passed", JSON.stringify(checked.report));
};

const pythonHarness = `
import json, sys, types

request = json.load(sys.stdin)

class Collection:
    def __init__(self, values):
        self.values = values
        self.count = len(values)
    def item(self, index):
        return self.values[index]

class Point:
    def __init__(self, x, y, z):
        self.x, self.y, self.z = x, y, z

class Attributes(Collection):
    pass

class Attribute:
    groupName = "fixture"
    name = "purpose"
    value = "snapshot"

class Matrix:
    def asArray(self):
        return [1, 0, 0, 10, 0, 1, 0, 20, 0, 0, 1, 30, 0, 0, 0, 1]

class Occurrence:
    fullPathName = "Root:1+Housing:2"
    entityToken = "occurrence-token-5"
    transform2 = Matrix()
    isVisible = True
    def __init__(self, component):
        self.component = component

class AliasValue:
    def __init__(self, value):
        self.value = value

class AliasAttributes:
    def __init__(self, value):
        self.value = value
    def itemByName(self, group, name):
        assert group == "fmcad.aliases"
        return AliasValue(self.value) if name == "HousingAlias" and self.value is not None else None

class Component:
    def __init__(self):
        self.parentDesign = None
        self.bRepBodies = Collection([])
        self.attributes = AliasAttributes(request.get("aliasValue"))
        self.allOccurrences = Collection([])

class Body:
    objectType = "adsk::fusion::BRepBody"
    entityToken = "body-token-17"
    volume = 12.5
    area = 30.0
    isLightBulbOn = True
    isVisible = True
    nativeObject = None
    def __init__(self, component):
        self.parentComponent = component
        self.boundingBox = types.SimpleNamespace(
            minPoint=Point(-1.0, -2.0, -3.0),
            maxPoint=Point(1.0, 2.0, 3.0),
        )
        self.attributes = Attributes([Attribute()])
        self.faces = Collection([object(), object()])
        self.edges = Collection([object(), object(), object()])
        self.vertices = Collection([object(), object(), object(), object()])
        self.shells = Collection([object()])
    def createForAssemblyContext(self, occurrence):
        assert occurrence.fullPathName == "Root:1+Housing:2"
        return types.SimpleNamespace(isVisible=False)

class BodyPathProxy:
    fullPathName = "Root:1+Housing:2"
    def __init__(self, body):
        self.nativeObject = body
        self.objectType = body.objectType

class DataFile:
    id = request["document"]["fileId"]
    versionNumber = request["document"]["version"]

class Design:
    def __init__(self, document):
        self.parentDocument = document
        self.rootComponent = Component()
        self.rootComponent.parentDesign = self
        self.nestedComponent = Component()
        self.nestedComponent.parentDesign = self
        if request.get("mixedValue"):
            self.rootBody = Body(self.rootComponent)
            self.rootBody.entityToken = "root-body-token"
            self.nestedBody = Body(self.nestedComponent)
            self.nestedBody.entityToken = "nested-body-token"
            self.bodies = [self.rootBody, self.nestedBody]
            self.body = self.rootBody
        else:
            self.body = Body(
                self.nestedComponent if request.get("instanceValue") else self.rootComponent
            )
            self.bodies = [self.body]
        self.occurrence = Occurrence(self.nestedComponent)
        if request.get("instanceValue") or request.get("mixedValue"):
            self.rootComponent.allOccurrences = Collection([self.occurrence])
        elif request.get("pathValue"):
            self.rootComponent.allOccurrences = Collection(
                [BodyPathProxy(self.body)]
            )
    def findEntityByToken(self, token):
        matches = [body for body in self.bodies if body.entityToken == token]
        assert matches
        return matches
    @staticmethod
    def cast(value):
        return value if isinstance(value, Design) else None

class Products:
    def __init__(self, design):
        self.design = design
    def itemByProductType(self, value):
        assert value == "DesignProductType"
        return self.design

class Document:
    name = request["document"]["name"]
    creationId = request["document"]["creationId"]
    isSaved = True
    isValid = True
    dataFile = DataFile()
    def __init__(self):
        self.design = Design(self)
        self.products = Products(self.design)

document = Document()
adsk = types.ModuleType("adsk")
fusion = types.ModuleType("adsk.fusion")
fusion.Design = Design
adsk.fusion = fusion
sys.modules.update({"adsk": adsk, "adsk.fusion": fusion})
scope = {"__name__": "__main__", "__swarm_document__": document}
exec(compile(request["code"], "<snapshot-capture-v2>", "exec"), scope)
`;

test("captures a body snapshot with document scope and conservative observational fields", async () => {
  const data = {
    scope: {
      kind: "explicit-bindings",
      document: {
        creationId: document.creationId,
        fileId: document.fileId,
        version: document.version,
      },
    },
    bindings: [
      {
        role: "housing",
        sourceId: "housing-definition-v3",
        ref: { kind: "body", token: "body-token-17" },
        instance: [],
      },
    ],
  } satisfies JsonValue;
  const prepared = prepare(data);
  assert.equal(prepared.request.resultMode, "none");
  assert.equal(prepared.request.activateDocument, false);
  assert.equal(prepared.request.documentBinding, "__swarm_document__");
  assert.ok(prepared.typeCheckPrelude);

  await strictAdmit(prepared);

  const executed = spawnSync(python, ["-I", "-S", "-B", "-c", pythonHarness], {
    encoding: "utf8",
    input: JSON.stringify({
      code: prepared.request.code,
      document: prepared.request.document,
    }),
  });
  assert.equal(executed.status, 0, executed.stderr);
  const snapshot = JSON.parse(executed.stdout) as {
    schemaVersion: number;
    status: string;
    coverage: string;
    precision: string;
    exactBRepEquivalence: boolean;
    scope: unknown;
    entities: Array<Record<string, unknown>>;
  };
  assert.equal(snapshot.schemaVersion, 2);
  assert.equal(snapshot.status, "partial");
  assert.equal(snapshot.coverage, "partial");
  assert.equal(snapshot.precision, "observational");
  assert.equal(snapshot.exactBRepEquivalence, false);
  assert.deepEqual(snapshot.entities[0], {
    role: "housing",
    instance: [],
    source: {
      id: "housing-definition-v3",
      document: {
        creationId: document.creationId,
        fileId: document.fileId,
        version: document.version,
      },
    },
    observedTokens: { body: "body-token-17", occurrence: null },
    geometry: {
      volumeCm3: 12.5,
      areaCm2: 30,
      boundsCm: [
        [-1, -2, -3],
        [1, 2, 3],
      ],
    },
    pose: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1],
    attributes: [{ group: "fixture", name: "purpose", value: "snapshot" }],
    topology: { faces: 2, edges: 3, vertices: 4, shells: 1 },
    visibility: { nativeLightBulb: true, proxyVisible: true },
  });
  assert.deepEqual(snapshot.scope, data.scope);
});

test("captures instance-qualified bindings with the root occurrence pose", async () => {
  const instance = ["Root:1", "Housing:2"];
  const data = {
    scope: {
      kind: "explicit-bindings",
      document: {
        creationId: document.creationId,
        fileId: document.fileId,
        version: document.version,
      },
    },
    bindings: [
      {
        role: "housing",
        sourceId: "housing-definition-v3",
        ref: { kind: "body", token: "body-token-17" },
        instance,
      },
    ],
  } satisfies JsonValue;
  const prepared = prepare(data);
  await strictAdmit(prepared);

  const executed = spawnSync(python, ["-I", "-S", "-B", "-c", pythonHarness], {
    encoding: "utf8",
    input: JSON.stringify({
      code: prepared.request.code,
      document: prepared.request.document,
      instanceValue: instance,
    }),
  });
  assert.equal(executed.status, 0, executed.stderr);
  const snapshot = JSON.parse(executed.stdout) as {
    entities: Array<Record<string, unknown>>;
  };
  assert.deepEqual(snapshot.entities[0]?.["instance"], instance);
  assert.deepEqual(snapshot.entities[0]?.["observedTokens"], {
    body: "body-token-17",
    occurrence: "occurrence-token-5",
  });
  assert.deepEqual(
    snapshot.entities[0]?.["pose"],
    [1, 0, 0, 10, 0, 1, 0, 20, 0, 0, 1, 30, 0, 0, 0, 1]
  );
  assert.deepEqual(snapshot.entities[0]?.["visibility"], {
    nativeLightBulb: true,
    proxyVisible: false,
  });
});

test("captures mixed root and instance bindings with their distinct poses", async () => {
  const instance = ["Root:1", "Housing:2"];
  const data = {
    scope: {
      kind: "explicit-bindings",
      document: {
        creationId: document.creationId,
        fileId: document.fileId,
        version: document.version,
      },
    },
    bindings: [
      {
        role: "root-housing",
        sourceId: "root-housing-definition",
        ref: { kind: "body", token: "root-body-token" },
        instance: [],
      },
      {
        role: "nested-housing",
        sourceId: "nested-housing-definition",
        ref: { kind: "body", token: "nested-body-token" },
        instance,
      },
    ],
  } satisfies JsonValue;
  const prepared = prepare(data);
  await strictAdmit(prepared);

  const executed = spawnSync(python, ["-I", "-S", "-B", "-c", pythonHarness], {
    encoding: "utf8",
    input: JSON.stringify({
      code: prepared.request.code,
      document: prepared.request.document,
      mixedValue: true,
    }),
  });
  assert.equal(executed.status, 0, executed.stderr);
  const snapshot = JSON.parse(executed.stdout) as {
    entities: Array<Record<string, unknown>>;
  };
  assert.deepEqual(
    snapshot.entities.map((entity) => entity["role"]),
    ["root-housing", "nested-housing"]
  );
  assert.deepEqual(
    snapshot.entities[0]?.["pose"],
    [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]
  );
  assert.deepEqual(
    snapshot.entities[1]?.["pose"],
    [1, 0, 0, 10, 0, 1, 0, 20, 0, 0, 1, 30, 0, 0, 0, 1]
  );
});

test("normalizes segment-array reference paths before resolving body tokens", async () => {
  const path = ["Root:1", "Housing:2"];
  const data = {
    scope: {
      kind: "explicit-bindings",
      document: {
        creationId: document.creationId,
        fileId: document.fileId,
        version: document.version,
      },
    },
    bindings: [
      {
        role: "housing",
        sourceId: "housing-definition-v3",
        ref: {
          kind: "body",
          token: "body-token-17",
          path,
        },
        instance: [],
      },
    ],
  } satisfies JsonValue;
  const prepared = prepare(data);
  await strictAdmit(prepared);

  const executed = spawnSync(python, ["-I", "-S", "-B", "-c", pythonHarness], {
    encoding: "utf8",
    input: JSON.stringify({
      code: prepared.request.code,
      document: prepared.request.document,
      pathValue: path,
    }),
  });
  assert.equal(executed.status, 0, executed.stderr);
  const snapshot = JSON.parse(executed.stdout) as {
    entities: Array<Record<string, unknown>>;
  };
  assert.equal(snapshot.entities[0]?.["role"], "housing");
  assert.deepEqual(snapshot.entities[0]?.["observedTokens"], {
    body: "body-token-17",
    occurrence: null,
  });
});

test("rejects scope pins that differ from the admitted document", () => {
  const data = {
    scope: {
      kind: "explicit-bindings",
      document: {
        creationId: "foreign-document",
        fileId: document.fileId,
        version: document.version,
      },
    },
    bindings: [],
  } satisfies JsonValue;

  assert.throws(
    () => prepare(data),
    /scope must match the pinned document identity/
  );
});

test("resolves an observed alias while guarding its exact raw bytes", async () => {
  const aliasValue = JSON.stringify({
    kind: "body",
    token: "body-token-17",
  });
  const data = {
    scope: {
      kind: "explicit-bindings",
      document: {
        creationId: document.creationId,
        fileId: document.fileId,
        version: document.version,
      },
    },
    bindings: [
      {
        role: "housing",
        sourceId: "housing-definition-v3",
        ref: "HousingAlias",
        instance: [],
      },
    ],
  } satisfies JsonValue;
  const prepared = prepare(data, { HousingAlias: aliasValue });
  await strictAdmit(prepared);
  assert.match(prepared.request.code, /_cad_alias_assert_current/);
  assert.match(prepared.request.code, /HousingAlias/);
  assert.match(prepared.request.code, /_cad_basic_reference_name_alias/);

  const executed = spawnSync(python, ["-I", "-S", "-B", "-c", pythonHarness], {
    encoding: "utf8",
    input: JSON.stringify({
      code: prepared.request.code,
      document: prepared.request.document,
      aliasValue,
    }),
  });
  assert.equal(executed.status, 0, executed.stderr);
  const snapshot = JSON.parse(executed.stdout) as {
    entities: Array<Record<string, unknown>>;
  };
  assert.equal(snapshot.entities[0]?.["role"], "housing");
  assert.deepEqual(snapshot.entities[0]?.["observedTokens"], {
    body: "body-token-17",
    occurrence: null,
  });
});

test("normalizes segment-array paths in observed alias targets", async () => {
  const aliasValue = JSON.stringify({
    kind: "body",
    token: "body-token-17",
    path: ["Root:1", "Housing:2"],
  });
  const data = {
    scope: {
      kind: "explicit-bindings",
      document: {
        creationId: document.creationId,
        fileId: document.fileId,
        version: document.version,
      },
    },
    bindings: [
      {
        role: "housing",
        sourceId: "housing-definition-v3",
        ref: "HousingAlias",
        instance: [],
      },
    ],
  } satisfies JsonValue;
  const prepared = prepare(data, { HousingAlias: aliasValue });
  await strictAdmit(prepared);

  const executed = spawnSync(python, ["-I", "-S", "-B", "-c", pythonHarness], {
    encoding: "utf8",
    input: JSON.stringify({
      code: prepared.request.code,
      document: prepared.request.document,
      aliasValue,
      pathValue: ["Root:1", "Housing:2"],
    }),
  });
  assert.equal(executed.status, 0, executed.stderr);
  const snapshot = JSON.parse(executed.stdout) as {
    entities: Array<Record<string, unknown>>;
  };
  assert.equal(snapshot.entities[0]?.["role"], "housing");
  assert.deepEqual(snapshot.entities[0]?.["observedTokens"], {
    body: "body-token-17",
    occurrence: null,
  });
});
