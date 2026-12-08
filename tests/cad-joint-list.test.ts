import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { resolve } from "node:path";
import test from "node:test";
import { createCadRuntime, loadCadMethodModules } from "../src/cad";
import type { DocumentPin, JsonValue } from "../src/contracts";
import { createPythonAdmission } from "../src/python";

const sourceRoot = process.cwd();
const methodDirectory = resolve(__dirname, "../src/cad/methods");
const methods = loadCadMethodModules(methodDirectory);
const jointList = methods.find(({ operation }) => operation === "joint.list");
const document: DocumentPin = {
  name: "Joint list offline target",
  creationId: "joint-list-offline-target",
};

const pythonHarness = `
import json
import sys
import types

request = json.loads(sys.stdin.read())
fixture = request["fixture"]

class Collection:
    def __init__(self, items):
        self.items = items
        self.mutateAfterItem = False
    @property
    def count(self):
        return len(self.items)
    def item(self, index):
        item = self.items[index]
        if self.mutateAfterItem and index == 0:
            self.items.append(item)
            self.mutateAfterItem = False
        return item

class Component:
    def __init__(self, value):
        self.entityToken = value["token"]
        self.name = value["name"]
        self.objectType = "adsk::fusion::Component"
        self.joints = Collection([])
        self.asBuiltJoints = Collection([])
        self.allOccurrences = Collection([])

class Occurrence:
    def __init__(self, value, component, assembly_context=None):
        self.entityToken = value["token"]
        self.name = value["name"]
        self.fullPathName = value["path"]
        self.component = component
        self.assemblyContext = assembly_context
        self.joints = Collection([])
        self.asBuiltJoints = Collection([])

root = Component({"token": "root-token", "name": "root"})
part = Component({"token": "part-token", "name": "Part"})
parent_context = Occurrence(
    {"token": "parent-token", "name": "Assembly:1", "path": "Assembly:1"},
    root,
)
parent_context2 = Occurrence(
    {"token": "parent-token-2", "name": "Assembly:2", "path": "Assembly:2"},
    root,
)
occurrence = Occurrence(
    {"token": "occ-token", "name": "Part:1", "path": "Part:1"},
    part,
    parent_context,
)
occurrence2 = Occurrence(
    {"token": "occ-token-2", "name": "Part:1", "path": "Assembly:2/Part:1"},
    part,
    parent_context2,
)
root.allOccurrences = Collection([occurrence, occurrence2])

class Limit:
    minimumValue = -1.0
    maximumValue = 2.0
    restValue = 0.25
    isMinimumValueEnabled = True
    isMaximumValueEnabled = True
    isRestValueEnabled = False

class Motion:
    value_axes = {
        "RevoluteJointMotion": {"rotationValue": 1.25},
        "SliderJointMotion": {"slideValue": 3.5},
        "CylindricalJointMotion": {"rotationValue": 1.25, "slideValue": 3.5},
        "PinSlotJointMotion": {"rotationValue": 1.25, "slideValue": 3.5},
        "PlanarJointMotion": {
            "rotationValue": 1.25,
            "primarySlideValue": 3.5,
            "secondarySlideValue": 4.5,
        },
        "BallJointMotion": {
            "rollValue": 0.1,
            "pitchValue": 0.2,
            "yawValue": 0.3,
        },
    }
    limit_axes = {
        "RevoluteJointMotion": {"rotationLimits"},
        "SliderJointMotion": {"slideLimits"},
        "CylindricalJointMotion": {"rotationLimits", "slideLimits"},
        "PinSlotJointMotion": {"rotationLimits", "slideLimits"},
        "PlanarJointMotion": {
            "rotationLimits",
            "primarySlideLimits",
            "secondarySlideLimits",
        },
        "BallJointMotion": {"rollLimits", "pitchLimits", "yawLimits"},
    }

    def __init__(self, value):
        self.value = value
        self.reads = {}
        self.objectType = "adsk::fusion::" + value["motionType"]

    def __getattr__(self, name):
        if self.value.get("getterError") == name:
            raise RuntimeError("joint getter failed: " + name)
        if name in self.value_axes.get(self.value["motionType"], {}):
            if self.value.get("capabilityChange") == name:
                self.reads[name] = self.reads.get(name, 0) + 1
                if self.reads[name] > 1:
                    return 9.0
            return self.value_axes[self.value["motionType"]][name]
        if name in self.limit_axes.get(self.value["motionType"], set()):
            return Limit()
        raise AttributeError(name)

class Joint:
    def __init__(self, value, owner, native=None, context=None, joint_type="Joint"):
        self.value = value
        self.entityToken = value["token"]
        self.name = value["name"]
        self.objectType = "adsk::fusion::" + joint_type
        self.parentComponent = owner
        self.nativeObject = native
        self.assemblyContext = context
        self.occurrenceOne = occurrence if value.get("hasOccurrence") else None
        self.occurrenceTwo = None
        self.isSuppressed = value.get("suppressed", False)
        self.jointMotion = None
        if "motionType" in value:
            self.jointMotion = Motion(value)
        if "healthState" in value:
            self.healthState = value["healthState"]
            self.errorOrWarningMessage = value.get("message", "")
    def __getattr__(self, name):
        if name == "healthState" and self.value.get("healthReadError"):
            raise RuntimeError("AsBuiltJoint healthState must not be read")
        raise AttributeError(name)

root.joints = Collection([Joint(value, root) for value in fixture["rootRegular"]])
if fixture.get("staleRootRegular"):
    root.joints.mutateAfterItem = True
root.asBuiltJoints = Collection(
    [Joint(value, root, joint_type="AsBuiltJoint") for value in fixture["rootAsBuilt"]]
)
part.joints = Collection([Joint(value, part) for value in fixture["partRegular"]])
part.asBuiltJoints = Collection(
    [Joint(value, part, joint_type="AsBuiltJoint") for value in fixture["partAsBuilt"]]
)
if fixture.get("nativeOccurrenceRegular"):
    occurrence.assemblyContext = None
    occurrence.joints = Collection(
        [Joint(value, root) for value in fixture["occurrenceRegular"]]
    )
else:
    occurrence.joints = Collection(
        [
            Joint(
                value,
                root,
                Joint(value, root),
                (
                    parent_context2
                    if fixture.get("proxyContextMismatch")
                    else occurrence.assemblyContext
                ),
            )
            for value in fixture["occurrenceRegular"]
        ]
    )
occurrence.asBuiltJoints = Collection(
    [
        Joint(
            value,
            root,
            Joint(value, root, joint_type="AsBuiltJoint"),
            occurrence.assemblyContext,
            "AsBuiltJoint",
        )
        for value in fixture["occurrenceAsBuilt"]
    ]
)
occurrence2.joints = Collection(
    [
        Joint(value, root, Joint(value, root), occurrence2.assemblyContext)
        for value in fixture["occurrence2Regular"]
    ]
)
occurrence2.asBuiltJoints = Collection(
    [
        Joint(
            value,
            root,
            Joint(value, root, joint_type="AsBuiltJoint"),
            occurrence2.assemblyContext,
            "AsBuiltJoint",
        )
        for value in fixture["occurrence2AsBuilt"]
    ]
)
if fixture.get("partAsBuiltUnsupported"):
    del part.asBuiltJoints

class Design:
    def __init__(self, document):
        self.parentDocument = document
        self.rootComponent = root
    def findEntityByToken(self, token):
        return [component for component in (root, part) if component.entityToken == token]
    @staticmethod
    def cast(value):
        return value

design = Design(None)
class Products:
    def itemByProductType(self, _product_type):
        return design
class Document:
    name = "Joint list offline target"
    creationId = "joint-list-offline-target"
    isValid = True
    products = Products()
document = Document()
design.parentDocument = document

adsk = types.ModuleType("adsk")
fusion = types.ModuleType("adsk.fusion")
fusion.Design = Design
adsk.fusion = fusion
sys.modules.update({"adsk": adsk, "adsk.fusion": fusion})
exec(
    compile(request["code"], "<joint-list-payload>", "exec"),
    {"__name__": "__main__", "__swarm_document__": document},
)
`;

const fixture = {
  rootRegular: [
    { token: "r1", name: "duplicate", hasOccurrence: true },
    { token: "r2", name: "duplicate" },
    { token: "r3", name: "other" },
  ],
  rootAsBuilt: [{ token: "ra1", name: "duplicate" }],
  partRegular: [
    { token: "p1", name: "duplicate" },
    { token: "p3", name: "duplicate" },
    { token: "p2", name: "other", healthState: 1, message: "" },
  ],
  partAsBuilt: [
    {
      token: "pa1",
      name: "component joint",
      motionType: "RevoluteJointMotion",
    },
    {
      token: "pa2",
      name: "unsupported joint",
      motionType: "FutureJointMotion",
    },
  ],
  occurrenceRegular: [{ token: "or1", name: "occurrence regular joint" }],
  occurrenceAsBuilt: [
    {
      token: "oa1",
      name: "occurrence joint",
      motionType: "RevoluteJointMotion",
      hasOccurrence: true,
      healthReadError: true,
    },
    {
      token: "oa2",
      name: "unsupported joint",
      motionType: "FutureJointMotion",
    },
  ],
  occurrence2Regular: [{ token: "or2", name: "second occurrence joint" }],
  occurrence2AsBuilt: [],
  staleRootRegular: false,
  nativeOccurrenceRegular: false,
  proxyContextMismatch: false,
};

const prepare = (data: JsonValue) => {
  assert.ok(jointList, "joint.list must be registered as a public CAD method");
  return createCadRuntime({ sourceRoot, methods: [jointList] }).prepare({
    operation: "joint.list",
    data,
    document,
  });
};

const checkAdmission = async (code: string): Promise<void> => {
  const admission = createPythonAdmission({
    typingRoot: resolve(sourceRoot, "runtime/python/typing"),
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

const runPython = (
  code: string,
  fixtureInput: typeof fixture = fixture
): Record<string, unknown> => {
  const result = spawnSync(
    process.env["PYTHON"] ?? "python3",
    ["-I", "-S", "-B", "-c", pythonHarness],
    {
      input: JSON.stringify({ code, fixture: fixtureInput }),
      encoding: "utf8",
      timeout: 15_000,
    }
  );
  assert.equal(result.error, undefined, result.error?.message);
  assert.equal(result.status, 0, result.stdout + result.stderr);
  return JSON.parse(result.stdout) as Record<string, unknown>;
};

test("joint.list prepares a read-only metadata-only request with minimal default sources", () => {
  const prepared = prepare({});
  const code = prepared.request.code;

  assert.deepEqual(prepared.request.document, document);
  assert.equal(prepared.request.resultMode, "none");
  assert.equal(prepared.request.activateDocument, false);
  assert.equal(prepared.request.documentBinding, "__swarm_document__");
  assert.match(code, /def joint_list\(/);
  assert.match(code, /def _joint_list_collect_both\(/);
  assert.doesNotMatch(
    code,
    /scope_component|scope_occurrence|collect_regular|collect_as_built|motionValues|rotationLimits|healthState|\.activate\(|\.save\(/
  );
});

test("joint.list production source blobs are the exact per-input closure", () => {
  const sourceIds = (data: JsonValue): string[] =>
    prepare(data).artifact.units.map(({ id }) => id);

  assert.deepEqual(sourceIds({}), [
    "shared.document.cast",
    "shared.document.fusion",
    "cad.registered-types",
    "shared.document.design",
    "joint.list.callable",
    "joint.list.scope-root",
    "joint.list.guard-root",
    "joint.list.snapshot",
    "joint.list.joint-ref",
    "joint.list.component-ref",
    "joint.list.occurrence-ref",
    "joint.list.error",
    "joint.list.scan",
    "joint.list.assert-membership",
    "joint.list.collect-one",
    "joint.list.collect-both",
    "joint.list.row-fields",
    "joint.list.row-native",
    "joint.list.match-all",
    "joint.list.handler",
    "cad.wrapper",
  ]);
  assert.deepEqual(
    sourceIds({
      scope: {
        component: {
          token: "component-token",
          kind: "component",
          name: "Part",
        },
      },
      collection: "regular",
      name: "target",
      limit: 1,
    }),
    [
      "shared.document.cast",
      "shared.document.fusion",
      "cad.registered-types",
      "shared.document.design",
      "joint.list.callable",
      "joint.list.component-ref",
      "joint.list.component-from-ref",
      "joint.list.scope-component",
      "joint.list.guard-component",
      "joint.list.snapshot",
      "joint.list.joint-ref",
      "joint.list.occurrence-ref",
      "joint.list.error",
      "joint.list.scan",
      "joint.list.assert-membership",
      "joint.list.collect-one",
      "joint.list.collect-regular",
      "joint.list.row-fields",
      "joint.list.row-native",
      "joint.list.match-name",
      "joint.list.handler",
      "cad.wrapper",
    ]
  );
  assert.deepEqual(
    sourceIds({
      scope: {
        occurrence: {
          token: "occurrence-token",
          kind: "occurrence",
          name: "Part:1",
          path: "Assembly:1/Part:1",
          component: {
            token: "component-token",
            kind: "component",
            name: "Part",
          },
        },
      },
      collection: "asBuilt",
      name: "target",
      include: ["motionValues", "limits", "health"],
    }),
    [
      "shared.document.cast",
      "shared.document.fusion",
      "cad.registered-types",
      "shared.document.design",
      "joint.list.callable",
      "joint.list.component-ref",
      "joint.list.occurrence-ref",
      "joint.list.component-from-ref",
      "joint.list.occurrence-from-ref",
      "joint.list.scope-occurrence",
      "joint.list.guard-occurrence",
      "joint.list.snapshot",
      "joint.list.joint-ref",
      "joint.list.error",
      "joint.list.scan",
      "joint.list.assert-membership",
      "joint.list.collect-one",
      "joint.list.collect-as-built",
      "joint.list.row-fields",
      "joint.list.row-occurrence",
      "joint.list.match-name",
      "shared.joint-motion._cad_joint_motion_type_name",
      "joint.list.motion-values",
      "shared.joint-motion._cad_joint_motion_limit_record",
      "joint.list.limits",
      "joint.list.health",
      "joint.list.handler",
      "cad.wrapper",
    ]
  );
});

test("the live qualification kit is callable and strictly SDK-admitted", async () => {
  const source = readFileSync(
    resolve(sourceRoot, "tests/fixtures/joint-list-live-qualification.py"),
    "utf8"
  );

  assert.match(source, /def setup_joint_list_fixture\(/);
  assert.match(source, /def readback_joint_list_case\(/);
  assert.match(source, /def cleanup_joint_list_fixture\(/);
  assert.match(source, /addExistingComponent\(/);
  assert.match(source, /"scopeOccurrenceCopy": occurrence_copy_reference/);
  assert.match(source, /direct Fusion SDK collection and property readback/);
  assert.doesNotMatch(source, /\.save\(|\.close\(|\.activate\(/);
  await checkAdmission(source);
});

test("joint.list qualifies the default caller and returns both collections in stable order", async () => {
  const code = prepare({}).request.code;
  assert.match(code, /def _cad_document_design\(/);
  await checkAdmission(code);

  const result = runPython(code);
  assert.deepEqual(result["scope"], { kind: "component", name: "root" });
  assert.equal(result["complete"], true);
  assert.equal(result["truncated"], false);
  const rows = result["rows"] as Record<string, unknown>[];
  assert.deepEqual(
    rows.map(({ collection, name }) => [collection, name]),
    [
      ["regular", "duplicate"],
      ["regular", "duplicate"],
      ["regular", "other"],
      ["asBuilt", "duplicate"],
    ]
  );
  assert.equal("motionValues" in rows[0]!, false);
  assert.equal("limits" in rows[0]!, false);
  assert.equal("health" in rows[0]!, false);
  assert.equal(rows[1]?.["occurrenceOne"], null);
  assert.equal(rows[1]?.["occurrenceTwo"], null);
});

test("joint.list treats a valid empty scope as a complete result", () => {
  const code = prepare({}).request.code;
  const result = runPython(code, {
    ...fixture,
    rootRegular: [],
    rootAsBuilt: [],
  });

  assert.equal(result["complete"], true);
  assert.equal(result["truncated"], false);
  assert.deepEqual(result["rows"], []);
  assert.deepEqual(result["errors"], []);
});

test("joint.list component and collection selections omit unused resolvers and helpers", async () => {
  const code = prepare({
    scope: {
      component: { token: "part-token", kind: "component", name: "Part" },
    },
    collection: "regular",
    name: "duplicate",
    limit: 1,
  }).request.code;

  assert.match(code, /def _joint_list_scope_component\(/);
  assert.match(code, /def _joint_list_collect_regular\(/);
  assert.match(code, /def _joint_list_match_name\(/);
  assert.doesNotMatch(
    code,
    /scope_root|scope_occurrence|collect_both|collect_as_built|_joint_list_motion_values|_joint_list_limits|_joint_list_health/
  );
  await checkAdmission(code);

  const result = runPython(code);
  assert.deepEqual(result["scope"], {
    token: "part-token",
    kind: "component",
    name: "Part",
  });
  assert.equal(result["truncated"], true);
  const rows = result["rows"] as Record<string, unknown>[];
  assert.equal(rows.length, 1);
  assert.equal(rows[0]?.["name"], "duplicate");
  assert.equal(rows[0]?.["collection"], "regular");
});

test("joint.list occurrence scope selects contextual references and requested groups only", async () => {
  const code = prepare({
    scope: {
      occurrence: {
        token: "occ-token",
        kind: "occurrence",
        name: "Part:1",
        component: { token: "part-token", kind: "component", name: "Part" },
        path: "Part:1",
      },
    },
    collection: "asBuilt",
    name: "occurrence joint",
    include: ["motionValues", "health"],
  }).request.code;

  assert.match(code, /def _joint_list_scope_occurrence\(/);
  assert.match(code, /def _joint_list_row_occurrence\(/);
  assert.match(code, /def _joint_list_collect_as_built\(/);
  assert.match(code, /def _joint_list_motion_values\(/);
  assert.match(code, /def _joint_list_health\(/);
  assert.doesNotMatch(
    code,
    /scope_root|scope_component|collect_both|collect_regular|_joint_list_row_native|_joint_list_limits|_CadJointMotionLimitRead|_JointListRotationLimitsMotion|_cad_joint_motion_cast|_cad_joint_motion_inspect_rotation|_cad_joint_motion_inspect_slide/
  );
  await checkAdmission(code);

  const result = runPython(code);
  const rows = result["rows"] as Record<string, unknown>[];
  assert.equal(rows.length, 1);
  assert.deepEqual(rows[0]?.["context"], {
    token: "occ-token",
    kind: "occurrence",
    name: "Part:1",
    component: { token: "part-token", kind: "component", name: "Part" },
    path: "Part:1",
  });
  assert.equal(
    (rows[0]?.["ref"] as Record<string, unknown>)["occurrence"] !== undefined,
    true
  );
  assert.deepEqual(rows[0]?.["owner"], {
    kind: "component",
    name: "root",
  });
  assert.deepEqual(rows[0]?.["nativeRef"], {
    token: "oa1",
    kind: "joint",
    name: "occurrence joint",
    component: { kind: "component", name: "root" },
  });
  assert.deepEqual(rows[0]?.["motionValues"], {
    status: "available",
    value: {
      motionType: "RevoluteJointMotion",
      rotationValue: 1.25,
      units: { rotation: "rad" },
    },
  });
  assert.deepEqual(rows[0]?.["occurrenceOne"], {
    token: "occ-token",
    kind: "occurrence",
    name: "Part:1",
    component: { token: "part-token", kind: "component", name: "Part" },
    path: "Part:1",
  });
  assert.deepEqual(rows[0]?.["health"], {
    status: "unsupported",
  });
  assert.equal("limits" in rows[0]!, false);
});

test("joint.list limits-only payload omits motion-value code and reports units", async () => {
  const code = prepare({
    scope: {
      occurrence: {
        token: "occ-token",
        kind: "occurrence",
        name: "Part:1",
        component: { token: "part-token", kind: "component", name: "Part" },
        path: "Part:1",
      },
    },
    collection: "asBuilt",
    name: "occurrence joint",
    include: ["limits"],
  }).request.code;

  assert.match(code, /def _joint_list_limits\(/);
  assert.match(code, /def _cad_joint_motion_limit_record\(/);
  assert.doesNotMatch(
    code,
    /_joint_list_motion_values|_JointListRotationValueMotion|_JointListSlideValueMotion|rotationValue|_cad_joint_motion_cast|_cad_joint_motion_inspect_rotation|_cad_joint_motion_inspect_slide/
  );
  await checkAdmission(code);

  const result = runPython(code);
  const rows = result["rows"] as Record<string, unknown>[];
  assert.deepEqual(rows[0]?.["limits"], {
    status: "available",
    value: {
      motionType: "RevoluteJointMotion",
      rotation: {
        minimumValue: -1,
        maximumValue: 2,
        restValue: 0.25,
        isMinimumValueEnabled: true,
        isMaximumValueEnabled: true,
        isRestValueEnabled: false,
        units: "rad",
      },
    },
  });
  assert.equal("motionValues" in rows[0]!, false);
});

test("joint.list health-only payload reports the native joint health state", async () => {
  const code = prepare({
    scope: {
      component: { token: "part-token", kind: "component", name: "Part" },
    },
    collection: "regular",
    name: "other",
    include: ["health"],
  }).request.code;

  assert.match(code, /def _joint_list_health\(/);
  assert.doesNotMatch(
    code,
    /_joint_list_motion_values|_joint_list_limits|jointMotion/
  );
  await checkAdmission(code);

  const result = runPython(code);
  const rows = result["rows"] as Record<string, unknown>[];
  assert.deepEqual(rows[0]?.["health"], {
    status: "available",
    value: {
      healthState: 1,
      errorOrWarningMessage: "",
    },
  });
});

test("joint.list preserves unsupported motion as an explicit state", () => {
  const code = prepare({
    scope: {
      occurrence: {
        token: "occ-token",
        kind: "occurrence",
        name: "Part:1",
        component: { token: "part-token", kind: "component", name: "Part" },
        path: "Part:1",
      },
    },
    collection: "asBuilt",
    name: "unsupported joint",
    include: ["motionValues"],
  }).request.code;

  const result = runPython(code);
  const rows = result["rows"] as Record<string, unknown>[];
  assert.deepEqual(rows[0]?.["motionValues"], {
    status: "unsupported",
    motionType: "FutureJointMotion",
  });
});

test("joint.list reports a null motion as unsupported without inventing a type", () => {
  const code = prepare({
    scope: {
      component: { token: "part-token", kind: "component", name: "Part" },
    },
    collection: "regular",
    name: "other",
    include: ["motionValues", "limits"],
  }).request.code;
  const result = runPython(code);
  const rows = result["rows"] as Record<string, unknown>[];

  assert.deepEqual(rows[0]?.["motionValues"], { status: "unsupported" });
  assert.deepEqual(rows[0]?.["limits"], { status: "unsupported" });
});

test("joint.list reports rigid motion groups as available with no axes", () => {
  const code = prepare({
    scope: {
      component: { token: "part-token", kind: "component", name: "Part" },
    },
    collection: "asBuilt",
    name: "rigid",
    include: ["motionValues", "limits"],
  }).request.code;
  const result = runPython(code, {
    ...fixture,
    partAsBuilt: [
      { token: "rigid", name: "rigid", motionType: "RigidJointMotion" },
    ],
  });
  const rows = result["rows"] as Record<string, unknown>[];

  assert.deepEqual(rows[0]?.["motionValues"], {
    status: "available",
    value: { motionType: "RigidJointMotion", units: {} },
  });
  assert.deepEqual(rows[0]?.["limits"], {
    status: "available",
    value: { motionType: "RigidJointMotion" },
  });
});

test("joint.list reads every supported motion axis with its units and limits", async () => {
  const code = prepare({
    scope: {
      component: { token: "part-token", kind: "component", name: "Part" },
    },
    collection: "asBuilt",
    include: ["motionValues", "limits"],
  }).request.code;
  const input = {
    ...fixture,
    partAsBuilt: [
      { token: "planar", name: "planar", motionType: "PlanarJointMotion" },
      { token: "ball", name: "ball", motionType: "BallJointMotion" },
      { token: "pin-slot", name: "pin-slot", motionType: "PinSlotJointMotion" },
      { token: "slider", name: "slider", motionType: "SliderJointMotion" },
      {
        token: "cylindrical",
        name: "cylindrical",
        motionType: "CylindricalJointMotion",
      },
    ],
  };
  await checkAdmission(code);

  const result = runPython(code, input);
  const rows = result["rows"] as Record<string, unknown>[];
  assert.deepEqual(
    rows.map(({ name }) => name),
    ["planar", "ball", "pin-slot", "slider", "cylindrical"]
  );
  assert.deepEqual(rows[0]?.["motionValues"], {
    status: "available",
    value: {
      motionType: "PlanarJointMotion",
      rotationValue: 1.25,
      primarySlideValue: 3.5,
      secondarySlideValue: 4.5,
      units: { rotation: "rad", primarySlide: "cm", secondarySlide: "cm" },
    },
  });
  assert.deepEqual(rows[0]?.["limits"], {
    status: "available",
    value: {
      motionType: "PlanarJointMotion",
      rotation: {
        minimumValue: -1,
        maximumValue: 2,
        restValue: 0.25,
        isMinimumValueEnabled: true,
        isMaximumValueEnabled: true,
        isRestValueEnabled: false,
        units: "rad",
      },
      primarySlide: {
        minimumValue: -1,
        maximumValue: 2,
        restValue: 0.25,
        isMinimumValueEnabled: true,
        isMaximumValueEnabled: true,
        isRestValueEnabled: false,
        units: "cm",
      },
      secondarySlide: {
        minimumValue: -1,
        maximumValue: 2,
        restValue: 0.25,
        isMinimumValueEnabled: true,
        isMaximumValueEnabled: true,
        isRestValueEnabled: false,
        units: "cm",
      },
    },
  });
  assert.deepEqual(rows[1]?.["motionValues"], {
    status: "available",
    value: {
      motionType: "BallJointMotion",
      rollValue: 0.1,
      pitchValue: 0.2,
      yawValue: 0.3,
      units: { roll: "rad", pitch: "rad", yaw: "rad" },
    },
  });
  assert.deepEqual(rows[1]?.["limits"], {
    status: "available",
    value: {
      motionType: "BallJointMotion",
      roll: {
        minimumValue: -1,
        maximumValue: 2,
        restValue: 0.25,
        isMinimumValueEnabled: true,
        isMaximumValueEnabled: true,
        isRestValueEnabled: false,
        units: "rad",
      },
      pitch: {
        minimumValue: -1,
        maximumValue: 2,
        restValue: 0.25,
        isMinimumValueEnabled: true,
        isMaximumValueEnabled: true,
        isRestValueEnabled: false,
        units: "rad",
      },
      yaw: {
        minimumValue: -1,
        maximumValue: 2,
        restValue: 0.25,
        isMinimumValueEnabled: true,
        isMaximumValueEnabled: true,
        isRestValueEnabled: false,
        units: "rad",
      },
    },
  });
  assert.deepEqual(rows[2]?.["motionValues"], {
    status: "available",
    value: {
      motionType: "PinSlotJointMotion",
      rotationValue: 1.25,
      slideValue: 3.5,
      units: { rotation: "rad", slide: "cm" },
    },
  });
  assert.deepEqual(rows[2]?.["limits"], {
    status: "available",
    value: {
      motionType: "PinSlotJointMotion",
      rotation: {
        minimumValue: -1,
        maximumValue: 2,
        restValue: 0.25,
        isMinimumValueEnabled: true,
        isMaximumValueEnabled: true,
        isRestValueEnabled: false,
        units: "rad",
      },
      slide: {
        minimumValue: -1,
        maximumValue: 2,
        restValue: 0.25,
        isMinimumValueEnabled: true,
        isMaximumValueEnabled: true,
        isRestValueEnabled: false,
        units: "cm",
      },
    },
  });
  assert.deepEqual(rows[3]?.["motionValues"], {
    status: "available",
    value: {
      motionType: "SliderJointMotion",
      slideValue: 3.5,
      units: { slide: "cm" },
    },
  });
  assert.deepEqual(rows[3]?.["limits"], {
    status: "available",
    value: {
      motionType: "SliderJointMotion",
      slide: {
        minimumValue: -1,
        maximumValue: 2,
        restValue: 0.25,
        isMinimumValueEnabled: true,
        isMaximumValueEnabled: true,
        isRestValueEnabled: false,
        units: "cm",
      },
    },
  });
  assert.deepEqual(rows[4]?.["motionValues"], {
    status: "available",
    value: {
      motionType: "CylindricalJointMotion",
      rotationValue: 1.25,
      slideValue: 3.5,
      units: { rotation: "rad", slide: "cm" },
    },
  });
  assert.deepEqual(rows[4]?.["limits"], {
    status: "available",
    value: {
      motionType: "CylindricalJointMotion",
      rotation: {
        minimumValue: -1,
        maximumValue: 2,
        restValue: 0.25,
        isMinimumValueEnabled: true,
        isMaximumValueEnabled: true,
        isRestValueEnabled: false,
        units: "rad",
      },
      slide: {
        minimumValue: -1,
        maximumValue: 2,
        restValue: 0.25,
        isMinimumValueEnabled: true,
        isMaximumValueEnabled: true,
        isRestValueEnabled: false,
        units: "cm",
      },
    },
  });
});

test("joint.list keeps optional getter failures on the row and marks results incomplete", async () => {
  const code = prepare({
    scope: {
      component: { token: "part-token", kind: "component", name: "Part" },
    },
    collection: "asBuilt",
    name: "getter failure",
    include: ["motionValues"],
  }).request.code;
  const input = {
    ...fixture,
    partAsBuilt: [
      {
        token: "getter-error",
        name: "getter failure",
        motionType: "RevoluteJointMotion",
        getterError: "rotationValue",
      },
    ],
  };
  await checkAdmission(code);

  const result = runPython(code, input);
  const rows = result["rows"] as Record<string, unknown>[];
  assert.equal(result["complete"], false);
  assert.deepEqual(rows[0]?.["motionValues"], {
    status: "error",
    message: "joint getter failed: rotationValue",
  });
  assert.deepEqual(result["errors"], [
    {
      collection: "asBuilt",
      ref: {
        token: "getter-error",
        kind: "joint",
        name: "getter failure",
        component: { token: "part-token", kind: "component", name: "Part" },
      },
      group: "motionValues",
      message: "joint getter failed: rotationValue",
    },
  ]);
});

test("joint.list detects changing motion capabilities during a read", async () => {
  const code = prepare({
    scope: {
      component: { token: "part-token", kind: "component", name: "Part" },
    },
    collection: "asBuilt",
    name: "changing capability",
    include: ["motionValues"],
  }).request.code;
  const input = {
    ...fixture,
    partAsBuilt: [
      {
        token: "changing",
        name: "changing capability",
        motionType: "RevoluteJointMotion",
        capabilityChange: "rotationValue",
      },
    ],
  };
  await checkAdmission(code);

  const result = runPython(code, input);
  const rows = result["rows"] as Record<string, unknown>[];
  assert.equal(result["complete"], false);
  assert.deepEqual(rows[0]?.["motionValues"], {
    status: "error",
    message: "Joint motion value or capability changed during listing",
  });
});

test("joint.list occurrence scope reads the contextual regular joint collection", async () => {
  const code = prepare({
    scope: {
      occurrence: {
        token: "occ-token",
        kind: "occurrence",
        name: "Part:1",
        component: { token: "part-token", kind: "component", name: "Part" },
        path: "Part:1",
      },
    },
    collection: "regular",
  }).request.code;

  await checkAdmission(code);
  const result = runPython(code);
  const rows = result["rows"] as Record<string, unknown>[];
  assert.deepEqual(
    rows.map(({ name }) => name),
    ["occurrence regular joint"]
  );
});

test("joint.list accepts native joints for a top-level occurrence context", async () => {
  const code = prepare({
    scope: {
      occurrence: {
        token: "occ-token",
        kind: "occurrence",
        name: "Part:1",
        component: { token: "part-token", kind: "component", name: "Part" },
        path: "Part:1",
      },
    },
    collection: "regular",
  }).request.code;
  await checkAdmission(code);
  const result = runPython(code, {
    ...fixture,
    nativeOccurrenceRegular: true,
  });
  const rows = result["rows"] as Record<string, unknown>[];
  assert.deepEqual(
    rows.map(({ name }) => name),
    ["occurrence regular joint"]
  );
  assert.deepEqual(rows[0]?.["context"], {
    token: "occ-token",
    kind: "occurrence",
    name: "Part:1",
    component: { token: "part-token", kind: "component", name: "Part" },
    path: "Part:1",
  });
});

test("joint.list rejects a joint proxy from another occurrence context", () => {
  const code = prepare({
    scope: {
      occurrence: {
        token: "occ-token",
        kind: "occurrence",
        name: "Part:1",
        component: { token: "part-token", kind: "component", name: "Part" },
        path: "Part:1",
      },
    },
    collection: "regular",
  }).request.code;
  const result = runPython(code, {
    ...fixture,
    proxyContextMismatch: true,
  });
  const rows = result["rows"] as Record<string, unknown>[];

  assert.equal(result["complete"], false);
  assert.deepEqual(rows, []);
  assert.match(
    (result["errors"] as Record<string, unknown>[])[0]?.["message"] as string,
    /Joint proxy context changed/
  );
});

test("joint.list resolves repeated occurrences by token, name, path and component", async () => {
  const code = prepare({
    scope: {
      occurrence: {
        token: "occ-token-2",
        kind: "occurrence",
        name: "Part:1",
        component: { token: "part-token", kind: "component", name: "Part" },
        path: "Assembly:2/Part:1",
      },
    },
    collection: "regular",
  }).request.code;
  await checkAdmission(code);

  const result = runPython(code);
  const rows = result["rows"] as Record<string, unknown>[];
  assert.deepEqual(
    rows.map(({ name }) => name),
    ["second occurrence joint"]
  );
  assert.equal(
    (rows[0]?.["context"] as Record<string, unknown>)["path"],
    "Assembly:2/Part:1"
  );
});

test("joint.list fails closed when the exact component scope is inaccessible", () => {
  const code = prepare({
    scope: {
      component: { token: "missing-token", kind: "component", name: "Missing" },
    },
    collection: "regular",
  }).request.code;

  assert.throws(() => runPython(code), /Component reference must resolve/);
});

test("joint.list keeps collection access failures in the partial result", () => {
  const code = prepare({
    scope: {
      component: { token: "part-token", kind: "component", name: "Part" },
    },
    collection: "asBuilt",
  }).request.code;
  const run = spawnSync(
    process.env["PYTHON"] ?? "python3",
    ["-I", "-S", "-B", "-c", pythonHarness],
    {
      input: JSON.stringify({
        code,
        fixture: { ...fixture, partAsBuiltUnsupported: true },
      }),
      encoding: "utf8",
      timeout: 15_000,
    }
  );
  assert.equal(run.error, undefined, run.error?.message);
  assert.equal(run.status, 0, run.stdout + run.stderr);
  const result = JSON.parse(run.stdout) as Record<string, unknown>;
  assert.equal(result["complete"], false);
  assert.deepEqual(result["errors"], [
    {
      collection: "asBuilt",
      ref: null,
      message: "'Component' object has no attribute 'asBuiltJoints'",
    },
  ]);
});

test("joint.list discards a stale collection snapshot and reports an incomplete result", () => {
  const code = prepare({ collection: "regular" }).request.code;
  const result = runPython(code, { ...fixture, staleRootRegular: true });

  assert.equal(result["complete"], false);
  assert.deepEqual(result["rows"], []);
  assert.deepEqual(result["errors"], [
    {
      collection: "regular",
      ref: null,
      message: "Joint collection membership changed during listing",
    },
  ]);
});

test("joint.list validates exact scope shapes and selection bounds", () => {
  assert.throws(
    () =>
      prepare({
        scope: {
          component: { kind: "component", name: "root" },
          occurrence: {},
        },
      }),
    /exactly one component or occurrence/
  );
  assert.throws(
    () =>
      prepare({
        scope: { occurrence: { kind: "occurrence", name: "Part:1" } },
      }),
    /token must be a non-empty string/
  );
  assert.throws(() => prepare({ collection: "invalid" }), /collection must be/);
  assert.throws(
    () => prepare({ include: ["motionValues", "motionValues"] }),
    /unique/
  );
  assert.throws(() => prepare({ limit: 0 }), /limit must be/);
  assert.throws(() => prepare({ limit: 1.5 }), /limit must be/);
  assert.throws(() => prepare({ limit: 10001 }), /limit must be/);
  assert.throws(() => prepare({ limit: null }), /limit must be/);
  assert.throws(
    () => prepare({ include: ["geometry"] }),
    /Unsupported include/
  );
  assert.throws(() => prepare({ include: null }), /include must be an array/);
  assert.throws(() => prepare({ name: 1 }), /name must be a string/);
  assert.throws(() => prepare({ collection: null }), /collection must be/);
});
