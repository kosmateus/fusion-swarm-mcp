import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { resolve } from "node:path";
import test from "node:test";
import { createCadRuntime, loadPackagedCadMethodModules } from "../src/cad";
import type { DocumentPin, JsonValue } from "../src/contracts";
import { createPythonAdmission } from "../src/python";

const sourceRoot = resolve(__dirname, "../..");
const targetPin: DocumentPin = {
  name: "Owned derive target",
  creationId: "owned-derive-target",
  fileId: "owned-derive-target-file",
  version: 3,
};
const sourcePin = {
  name: "Owned derive source",
  creationId: "owned-derive-source",
  fileId: "owned-derive-source-file",
  version: 7,
};
const data = {
  schemaVersion: 1,
  source: sourcePin,
  sourceEntities: [
    { kind: "body", token: "source-body-token", name: "Source body" },
  ],
} satisfies JsonValue;

const method = loadPackagedCadMethodModules().find(
  ({ operation }) => operation === "model.derive"
);
assert.ok(
  method,
  "model.derive must be present in the packaged public registry"
);

const runtime = createCadRuntime({ sourceRoot, methods: [method] });
const prepare = (input: JsonValue = data) =>
  runtime.prepare({
    operation: "model.derive",
    data: input,
    document: targetPin,
    requestId: "model-derive-offline",
  });

const pythonHarness = (code: string, setup = "") => `
import contextlib, io, json, sys, types

adsk = types.ModuleType("adsk")
adsk.__path__ = []
adsk.core = types.ModuleType("adsk.core")
adsk.fusion = types.ModuleType("adsk.fusion")
sys.modules.update({"adsk": adsk, "adsk.core": adsk.core, "adsk.fusion": adsk.fusion})

class Items:
    def __init__(self, values=()):
        self.values = list(values)
    @property
    def count(self):
        return len(self.values)
    def item(self, index):
        return self.values[index]

class DataFile:
    def __init__(self, file_id, version):
        self.id = file_id
        self.versionNumber = version
        self.isComplete = True
        self.isReadOnly = False

class Timeline:
    def __init__(self, count):
        self.count = count
        self._marker = count
        self.failRestore = False
        self.failPosition = False
    @property
    def markerPosition(self):
        return self._marker
    @markerPosition.setter
    def markerPosition(self, value):
        if self.failPosition and value < self.count:
            self._marker = value
            raise RuntimeError("injected marker positioning failure")
        if self.failRestore and value == self.count and self._marker != self.count:
            raise RuntimeError("injected marker restore failure")
        self._marker = value

class SnapshotCollection:
    hasPendingSnapshot = False

class Entity:
    def __init__(self, token, kind, name):
        self.entityToken = token
        self.objectType = "adsk::fusion::" + kind
        self.name = name
        self.isValid = True

class TimelineObject:
    def __init__(self, index):
        self.index = index

class Feature(Entity):
    def __init__(self, token, name, index):
        super().__init__(token, "ExtrudeFeature", name)
        self.timelineObject = TimelineObject(index)
        self.assemblyContext = None

class DeriveFeature(Entity):
    def __init__(self, design, source_design, source_entities, index):
        super().__init__("derive-feature-token", "DeriveFeature", "Derive")
        self.sourceDesign = source_design
        self.sourceEntities = list(source_entities)
        self.timelineObject = TimelineObject(index)
        self.assemblyContext = None
        self.healthState = 1
        self.errorOrWarningMessage = ""
    def getDerivedEntity(self, source):
        index = self.sourceEntities.index(source)
        kind = source.objectType.split("::")[-1]
        return Entity("derived-token-" + str(index), kind, "Derived " + source.name)

class DeriveInput:
    def __init__(self, source_design):
        self.sourceDesign = source_design
        self.sourceEntities = []
        self.isIncludeFavoriteParameters = False
        self.isIncludeComponentParameters = False
        self.isValid = True

class DeriveFeatures:
    def __init__(self, design):
        self.design = design
        self.items = []
        self.calls = 0
        self.mode = "success"
    @property
    def count(self):
        return len(self.items)
    def item(self, index):
        return self.items[index]
    def itemByName(self, name):
        return next((feature for feature in self.items if feature.name == name), None)
    def createInput(self, source_design):
        return DeriveInput(source_design)
    def add(self, derive_input):
        self.calls += 1
        if self.mode == "no-add":
            return None
        index = self.design.timeline.markerPosition
        for entity in self.design.entities.values():
            if hasattr(entity, "timelineObject") and entity.timelineObject.index >= index:
                entity.timelineObject.index += 1
        feature = DeriveFeature(
            self.design,
            derive_input.sourceDesign,
            derive_input.sourceEntities,
            index,
        )
        self.items.append(feature)
        self.design.entities[feature.entityToken] = feature
        self.design.timeline.count += 1
        self.design.document.isModified = True
        if derive_input.isIncludeFavoriteParameters:
            self.design.derivedParameters.append(
                DerivedParameter(feature, self.design.unitsManager)
            )
        if self.mode == "throw-after-create":
            raise RuntimeError("injected add failure after creation")
        return feature

class DerivedParameter:
    def __init__(self, feature, units_manager):
        self.entityToken = "derived-parameter-token"
        self.name = "Length_Ref"
        self.expression = "2 mm"
        self.unit = "mm"
        self.value = 2.0
        self.valueType = 0
        self.textValue = ""
        self.deriveFeature = feature

class UnitsManager:
    def convert(self, value, from_units, to_units):
        assert from_units == "internalUnits"
        return value * 10

class Component(Entity):
    def __init__(self, token, name):
        super().__init__(token, "Component", name)
        self.features = types.SimpleNamespace()

class Design:
    def __init__(self, document, name):
        self.document = document
        self.parentDocument = document
        self.entities = {}
        self.timeline = Timeline(2)
        self.snapshots = SnapshotCollection()
        self.designType = 1
        self.unitsManager = UnitsManager()
        self.derivedParameters = []
        self.rootComponent = Component(name + "-root", name + " root")
        self.activeEditObject = self.rootComponent
        self.rootComponent.features = types.SimpleNamespace(
            deriveFeatures=DeriveFeatures(self)
        )
    def findEntityByToken(self, token):
        entity = self.entities.get(token)
        return [] if entity is None else [entity]

class Document:
    def __init__(self, name, creation_id, file_id, version):
        self.name = name
        self.creationId = creation_id
        self.dataFile = DataFile(file_id, version)
        self.isValid = True
        self.isSaved = True
        self.isModified = False
        self.activateCalls = 0
        self.allDocumentReferences = Items()
        self.products = types.SimpleNamespace(
            itemByProductType=lambda product_type: self.design
            if product_type == "DesignProductType"
            else None
        )
    def activate(self):
        self.activateCalls += 1

target_doc = Document("Owned derive target", "owned-derive-target", "owned-derive-target-file", 3)
source_doc = Document("Owned derive source", "owned-derive-source", "owned-derive-source-file", 7)
target_design = Design(target_doc, "target")
source_design = Design(source_doc, "source")
target_doc.design = target_design
source_doc.design = source_design
source_entity = Entity("source-body-token", "BRepBody", "Source body")
source_design.entities[source_entity.entityToken] = source_entity
app = types.SimpleNamespace(
    documents=Items([target_doc, source_doc]),
    activeDocument=target_doc,
)
adsk.core.Application = types.SimpleNamespace(get=lambda: app)
adsk.fusion.Design = types.SimpleNamespace(cast=lambda value: value)
adsk.fusion.DesignTypes = types.SimpleNamespace(ParametricDesignType=1)
adsk.fusion.FeatureHealthStates = types.SimpleNamespace(
    HealthyFeatureHealthState=1,
    WarningFeatureHealthState=2,
    ErrorFeatureHealthState=3,
    SuppressedFeatureHealthState=4,
)
adsk.fusion.ParameterValueTypes = types.SimpleNamespace(
    NumericParameterValueType=0,
    TextParameterValueType=1,
)

${setup}

captured = io.StringIO()
scope = {"__swarm_document__": target_doc}
try:
    with contextlib.redirect_stdout(captured):
        exec(compile(${JSON.stringify(code)}, "<model-derive>", "exec"), scope)
    outcome = {"result": json.loads(captured.getvalue())}
except Exception as error:
    outcome = {"errorType": type(error).__name__, "error": str(error)}
derive_features = target_design.rootComponent.features.deriveFeatures
outcome.update({
    "featureCount": derive_features.count,
    "addCalls": derive_features.calls,
    "markerPosition": target_design.timeline.markerPosition,
    "timelineCount": target_design.timeline.count,
    "sourceModified": source_doc.isModified,
    "targetModified": target_doc.isModified,
    "activateCalls": target_doc.activateCalls,
})
print(json.dumps(outcome, allow_nan=False))
`;

const runPython = (code: string, setup = "") =>
  spawnSync(
    process.env["PYTHON"] ?? "python3",
    ["-I", "-S", "-B", "-c", pythonHarness(code, setup)],
    {
      encoding: "utf8",
      timeout: 15_000,
      maxBuffer: 1024 * 1024,
    }
  );

test("model.derive compiles exact pinned source and target into one minimal native derive", () => {
  const prepared = prepare();
  const { request } = prepared;
  assert.equal(request.resultMode, "capture");
  assert.equal(request.activateDocument, false);
  assert.equal(request.documentBinding, "__swarm_document__");
  assert.deepEqual(request.document, targetPin);

  for (const required of [
    "derive_features.createInput(source_design)",
    "derive_input.sourceEntities = source_entities",
    "derive_features.add(derive_input)",
    "getDerivedEntity",
    "markerRestored",
    "owned-derive-source-file",
  ])
    assert.ok(request.code.includes(required), required);

  for (const forbidden of [
    "setSourceEntities",
    ".reselect(",
    ".refresh(",
    ".save(",
    "temporaryBRep",
    "findEntityByName",
    "references.refresh",
    "ParameterValueTypes",
    "derivedParameters = _model_derive_parameters",
    "math.isfinite",
    "isIncludeFavoriteParameters",
    "isIncludeComponentParameters",
    "def _model_derive_resolve_feature(",
    "class CadContext",
  ])
    assert.ok(!request.code.includes(forbidden), forbidden);
});

test("model.derive keeps the root-component parameter-only branch minimal", () => {
  const prepared = prepare({
    schemaVersion: 1,
    source: sourcePin,
    sourceEntities: [{ kind: "component", name: "root" }],
    includeFavoriteParameters: true,
  });
  const { code } = prepared.request;

  for (const required of [
    "source_entity_0 = source_design.rootComponent",
    "_model_derive_prepare(target_design, source_design, source_entities)",
    "derive_input.isIncludeFavoriteParameters = True",
    "def _model_derive_parameters(",
    "ParameterValueTypes",
    "math.isfinite",
    "for parameter in design.derivedParameters",
  ])
    assert.ok(code.includes(required), required);
  assert.ok(!code.includes("isIncludeComponentParameters"), code);
  for (const forbidden of [
    "def _model_derive_resolve_token(",
    "findEntityByToken(",
    "BRepBody",
    "temporaryBRep",
    "def _model_derive_resolve_feature(",
  ])
    assert.ok(!code.includes(forbidden), forbidden);
});

test("model.derive adds only the pinned before-feature resolver for insertion", () => {
  const prepared = prepare({
    schemaVersion: 1,
    source: sourcePin,
    sourceEntities: [
      { kind: "body", token: "source-body-token", name: "Source body" },
    ],
    insertion: {
      beforeFeature: {
        kind: "feature",
        token: "target-feature-token",
        name: "Target feature",
      },
    },
  });
  const { code } = prepared.request;

  for (const required of [
    "def _model_derive_resolve_feature(",
    "timeline.markerPosition = before_feature_index",
    "timeline.markerPosition = timeline.count",
    "feature.timelineObject.index + 1 != before_feature.timelineObject.index",
  ])
    assert.ok(code.includes(required), required);
  assert.ok(
    !code.includes("timeline.markerPosition = before_feature_index + 1"),
    code
  );
});

test("model.derive rejects incomplete, ambiguous, or unsupported requests before compilation", () => {
  const invalid = [
    [
      { schemaVersion: 1, source: sourcePin, sourceEntities: [] },
      /nonempty array/,
    ],
    [
      {
        schemaVersion: 1,
        source: sourcePin,
        sourceEntities: [{ kind: "occurrence", token: "occ-token" }],
      },
      /require an exact path/,
    ],
    [
      {
        schemaVersion: 1,
        source: sourcePin,
        sourceEntities: [
          { kind: "body", token: "same-token" },
          { kind: "body", token: "same-token" },
        ],
      },
      /duplicate native references/,
    ],
    [
      {
        schemaVersion: 1,
        source: {
          ...sourcePin,
          fileId: targetPin.fileId,
        },
        sourceEntities: [{ kind: "body", token: "source-body-token" }],
      },
      /must be different files/,
    ],
    [
      {
        schemaVersion: 1,
        source: sourcePin,
        sourceEntities: [{ kind: "body", token: "source-body-token" }],
        insertion: { at: "before" },
      },
      /must be \{at:"end"\} or \{beforeFeature:\.\.\.\}/,
    ],
  ] as const;
  for (const [input, error] of invalid)
    assert.throws(() => prepare(input as JsonValue), error);
});

test("model.derive creates one pinned feature and restores the target history marker", () => {
  const execution = runPython(prepare().request.code);
  assert.equal(execution.status, 0, execution.stdout + execution.stderr);
  const outcome = JSON.parse(execution.stdout) as {
    result: {
      featureRef: { token: string; kind: string };
      source: { fileId: string; version: number };
      insertedEntityRefs: { token: string; kind: string }[];
      status: string;
      markerRestored: boolean;
    };
    featureCount: number;
    addCalls: number;
    markerPosition: number;
    timelineCount: number;
    sourceModified: boolean;
    targetModified: boolean;
    activateCalls: number;
  };
  assert.ok(outcome.result, JSON.stringify(outcome));
  assert.equal(outcome.result.status, "created");
  assert.deepEqual(outcome.result.featureRef, {
    token: "derive-feature-token",
    kind: "feature",
    name: "Derive",
  });
  assert.deepEqual(outcome.result.source, {
    fileId: sourcePin.fileId,
    version: sourcePin.version,
  });
  assert.deepEqual(outcome.result.insertedEntityRefs, [
    { token: "derived-token-0", kind: "body", name: "Derived Source body" },
  ]);
  assert.equal(outcome.result.markerRestored, true);
  assert.equal(outcome.featureCount, 1);
  assert.equal(outcome.addCalls, 1);
  assert.equal(outcome.markerPosition, outcome.timelineCount);
  assert.equal(outcome.sourceModified, false);
  assert.equal(outcome.targetModified, true);
  assert.equal(outcome.activateCalls, 0);
});

test("model.derive supports a root-component-only favorite-parameter source", () => {
  const code = prepare({
    schemaVersion: 1,
    source: sourcePin,
    sourceEntities: [{ kind: "component", name: "root" }],
    includeFavoriteParameters: true,
  }).request.code;
  const execution = runPython(code);
  assert.equal(execution.status, 0, execution.stdout + execution.stderr);
  const outcome = JSON.parse(execution.stdout) as {
    result: {
      insertedEntityRefs: { token: string; kind: string }[];
      derivedParameters: {
        ref: { token: string; kind: string };
        name: string;
        expression: string;
        unit: string;
        value: number;
      }[];
      status: string;
    };
  };
  assert.equal(outcome.result.status, "created");
  assert.deepEqual(outcome.result.insertedEntityRefs, [
    {
      token: "derived-token-0",
      kind: "component",
      name: "Derived source root",
    },
  ]);
  assert.deepEqual(outcome.result.derivedParameters, [
    {
      ref: { token: "derived-parameter-token", kind: "parameter" },
      name: "Length_Ref",
      expression: "2 mm",
      unit: "mm",
      value: 20,
    },
  ]);
});

test("model.derive retains a feature after add throws and never retries", () => {
  const execution = runPython(
    prepare().request.code,
    'target_design.rootComponent.features.deriveFeatures.mode = "throw-after-create"'
  );
  assert.equal(execution.status, 0, execution.stdout + execution.stderr);
  const outcome = JSON.parse(execution.stdout) as {
    result: {
      featureRef: { token: string } | null;
      status: string;
      partialFailure: { stage: string; error: string };
    };
    featureCount: number;
    addCalls: number;
    markerPosition: number;
    timelineCount: number;
  };
  assert.equal(outcome.result.status, "partial");
  assert.equal(outcome.result.featureRef?.token, "derive-feature-token");
  assert.equal(outcome.result.partialFailure.stage, "add");
  assert.match(outcome.result.partialFailure.error, /injected add failure/);
  assert.equal(outcome.featureCount, 1);
  assert.equal(outcome.addCalls, 1);
  assert.equal(outcome.markerPosition, outcome.timelineCount);
});

test("model.derive returns unknown without replay when add produces no feature", () => {
  const execution = runPython(
    prepare().request.code,
    'target_design.rootComponent.features.deriveFeatures.mode = "no-add"'
  );
  assert.equal(execution.status, 0, execution.stdout + execution.stderr);
  const outcome = JSON.parse(execution.stdout) as {
    result: { status: string; featureRef: null };
    featureCount: number;
    addCalls: number;
  };
  assert.equal(outcome.result.status, "unknown");
  assert.equal(outcome.result.featureRef, null);
  assert.equal(outcome.featureCount, 0);
  assert.equal(outcome.addCalls, 1);
});

test("model.derive refuses cycles and stale source revisions before add", () => {
  for (const setup of [
    "source_doc.allDocumentReferences.values = [object()]",
    "source_doc.dataFile.versionNumber = source_doc.dataFile.versionNumber + 1",
  ]) {
    const execution = runPython(prepare().request.code, setup);
    assert.equal(execution.status, 0, execution.stdout + execution.stderr);
    const outcome = JSON.parse(execution.stdout) as {
      errorType: string;
      featureCount: number;
      addCalls: number;
    };
    assert.equal(outcome.errorType, "ValueError");
    assert.equal(outcome.featureCount, 0);
    assert.equal(outcome.addCalls, 0);
  }
});

test("model.derive restores to the dynamic timeline end after before-feature insertion", () => {
  const code = prepare({
    schemaVersion: 1,
    source: sourcePin,
    sourceEntities: [
      { kind: "body", token: "source-body-token", name: "Source body" },
    ],
    insertion: {
      beforeFeature: {
        kind: "feature",
        token: "target-feature-token",
        name: "Pinned feature",
      },
    },
  }).request.code;
  const execution = runPython(
    code,
    [
      "target_design.timeline.count = 3",
      "target_design.timeline.markerPosition = 3",
      'anchor = Feature("target-feature-token", "Pinned feature", 1)',
      "target_design.entities[anchor.entityToken] = anchor",
    ].join("\n")
  );
  assert.equal(execution.status, 0, execution.stdout + execution.stderr);
  const outcome = JSON.parse(execution.stdout) as {
    result: { status: string; markerRestored: boolean };
    markerPosition: number;
    timelineCount: number;
    addCalls: number;
  };
  assert.ok(outcome.result, JSON.stringify(outcome));
  assert.equal(outcome.result.status, "created");
  assert.equal(outcome.result.markerRestored, true);
  assert.equal(outcome.markerPosition, outcome.timelineCount);
  assert.equal(outcome.addCalls, 1);
});

test("model.derive reports marker-position and end-restoration failures separately", () => {
  const code = prepare({
    schemaVersion: 1,
    source: sourcePin,
    sourceEntities: [
      { kind: "body", token: "source-body-token", name: "Source body" },
    ],
    insertion: {
      beforeFeature: {
        kind: "feature",
        token: "target-feature-token",
      },
    },
  }).request.code;
  for (const [setup, markerRestored] of [
    ["target_design.timeline.failPosition = True", true],
    [
      "target_design.timeline.failPosition = True\ntarget_design.timeline.failRestore = True",
      false,
    ],
  ] as const) {
    const execution = runPython(
      code,
      [
        "target_design.timeline.count = 3",
        "target_design.timeline.markerPosition = 3",
        'anchor = Feature("target-feature-token", "Pinned feature", 1)',
        "target_design.entities[anchor.entityToken] = anchor",
        setup,
      ].join("\n")
    );
    assert.equal(execution.status, 0, execution.stdout + execution.stderr);
    const outcome = JSON.parse(execution.stdout) as {
      result: {
        status: string;
        markerRestored: boolean;
        partialFailure: { stage: string };
        markerRestorationError?: string;
      };
      featureCount: number;
      addCalls: number;
      markerPosition: number;
    };
    assert.equal(outcome.result.status, "unknown");
    assert.equal(outcome.result.partialFailure.stage, "markerPosition");
    assert.equal(outcome.result.markerRestored, markerRestored);
    assert.equal(outcome.featureCount, 0);
    assert.equal(outcome.addCalls, 0);
    if (markerRestored) {
      assert.equal(outcome.markerPosition, 3);
      assert.equal(outcome.result.markerRestorationError, undefined);
    } else {
      assert.equal(outcome.markerPosition, 1);
      assert.match(
        outcome.result.markerRestorationError ?? "",
        /injected marker restore failure/
      );
    }
  }
});

test("model.derive prepared payload passes strict Python admission", async () => {
  const admission = createPythonAdmission({
    typingRoot: resolve(sourceRoot, "runtime/python/typing"),
  });
  for (const input of [
    data,
    {
      schemaVersion: 1,
      source: sourcePin,
      sourceEntities: [{ kind: "component", name: "root" }],
      includeFavoriteParameters: true,
    },
    {
      schemaVersion: 1,
      source: sourcePin,
      sourceEntities: [
        { kind: "body", token: "source-body-token", name: "Source body" },
      ],
      insertion: {
        beforeFeature: {
          kind: "feature",
          token: "target-feature-token",
        },
      },
    },
    {
      schemaVersion: 1,
      source: sourcePin,
      sourceEntities: [{ kind: "component", name: "root" }],
      includeComponentParameters: true,
    },
  ]) {
    const prepared = prepare(input);
    await admission.check(admission.prepare(prepared.request.code));
  }
});
