import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { resolve } from "node:path";
import test from "node:test";
import { createCadRuntime } from "../src/cad";
import { loadPackagedCadMethodModules } from "../src/cad/compiler";
import { cadMethod } from "../src/cad/methods/clearance-grid";
import type { DocumentPin, JsonValue } from "../src/contracts";
import { createPythonAdmission } from "../src/python";
import { preparePinnedPython } from "../src/runtime/python";

const sourceRoot = resolve(__dirname, "../..");
const document: DocumentPin = {
  name: "Clearance grid offline fixture",
  creationId: "clearance-grid-offline",
};
const runtime = createCadRuntime({ sourceRoot, methods: [cadMethod] });
const admission = createPythonAdmission({
  typingRoot: resolve(sourceRoot, "runtime/python/typing"),
});

const prepare = (data: JsonValue) =>
  runtime.prepare({
    operation: "clearance.grid",
    data,
    document,
    requestId: "clearance-grid-offline",
  });

const nativeFor = (data: JsonValue) => {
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
  return { prepared, native };
};

const pythonHarness = String.raw`
import contextlib, io, json, math, re, sys, types

request = json.load(sys.stdin)
scenario = request["scenario"]
events = []

class Collection:
    def __init__(self, values):
        self.values = values
        self.count = len(values)
    def item(self, index):
        return self.values[index]

class Point:
    def __init__(self, x=0.0, y=0.0, z=0.0):
        self.x, self.y, self.z = x, y, z
    def copy(self):
        return Point(self.x, self.y, self.z)
    def transformBy(self, matrix):
        return True

class Box:
    def __init__(self, low, high):
        self.minPoint = Point(*low)
        self.maxPoint = Point(*high)

class Component:
    objectType = "adsk::fusion::Component"
    name = "root"
    def __init__(self):
        self.entityToken = "component-root"
        aliases = scenario.get("aliases", {})
        alias_sequences = scenario.get("aliasSequences", {})
        alias_reads = {}
        def item_by_name(group, name):
            sequence = alias_sequences.get(name)
            if sequence:
                index = alias_reads.get(name, 0)
                alias_reads[name] = index + 1
                value = sequence[min(index, len(sequence) - 1)]
            else:
                value = aliases.get(name)
            return types.SimpleNamespace(value=value) if value is not None else None
        self.attributes = types.SimpleNamespace(
            itemByName=item_by_name
        )
        self.allOccurrences = Collection([])

class Body:
    objectType = "adsk::fusion::BRepBody"
    isSolid = True
    assemblyContext = None
    nativeObject = None
    def __init__(self, token, owner, bounds=None, source_token=None):
        self.entityToken = token
        self.name = token
        self.parentComponent = owner
        self.sourceToken = source_token or token
        self.volume = 0.0
        self.preciseBoundingBox = Box(*bounds) if bounds else None

class Limits:
    isMinimumValueEnabled = False
    isMaximumValueEnabled = False
    minimumValue = -math.inf
    maximumValue = math.inf

class Motion:
    rotationLimits = Limits()
    slideLimits = Limits()
    def __init__(self, token, specification):
        if isinstance(specification, dict):
            self.dof = specification["dof"]
            value = specification["value"]
        else:
            self.dof, value = "rotation", specification
        self.token = token
        self.objectType = "adsk::fusion." + ("RevoluteJointMotion" if self.dof == "rotation" else "SliderJointMotion")
        self.initial_value = value
        self.drive_count = 0
        self._rotation_value = value if self.dof == "rotation" else 0.0
        self._slide_value = value if self.dof == "slide" else 0.0
    def _drive(self, dof, value):
        self.drive_count += 1
        events.append(["joint-drive", self.token, dof, value])
        if scenario.get("failRestoreToken") == self.token and self.drive_count > 2 and value == self.initial_value:
            raise RuntimeError("restore rejected")
        if dof == "rotation":
            self._rotation_value = value
        else:
            self._slide_value = value
    @property
    def rotationValue(self):
        return self._rotation_value
    @rotationValue.setter
    def rotationValue(self, value):
        self._drive("rotation", value)
    @property
    def slideValue(self):
        return self._slide_value
    @slideValue.setter
    def slideValue(self, value):
        self._drive("slide", value)

class Joint:
    objectType = "adsk::fusion::Joint"
    assemblyContext = None
    nativeObject = None
    def __init__(self, token, owner, value):
        self.entityToken, self.parentComponent = token, owner
        self.jointMotion = Motion(token, value)

root = Component()
components = {root.entityToken: root}
body_bounds = scenario.get("bounds", {})
bodies = {
    token: Body(token, root, body_bounds.get(token))
    for token in scenario.get("bodyTokens", ["body-a", "body-b"])
}
joints = {
    token: Joint(token, root, value)
    for token, value in scenario.get("joints", {}).items()
}

class UnitsManager:
    def _parse(self, expression):
        match = re.fullmatch(r"\s*([+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?)\s*(mm\^3|cm\^3|m\^3|in\^3|mm|cm|m|in|deg|rad)\s*", expression)
        return (float(match.group(1)), match.group(2)) if match else None
    def isValidExpression(self, expression, units):
        parsed = self._parse(expression)
        if parsed is None or units == "cm/cm":
            return False
        unit = parsed[1]
        return (units == "cm" and unit in ("mm", "cm", "m", "in")) or (units == "rad" and unit in ("deg", "rad")) or (units == "cm^3" and unit in ("mm^3", "cm^3", "m^3", "in^3"))
    def evaluateExpression(self, expression, units):
        number, unit = self._parse(expression)
        factors = {"mm": 0.1, "cm": 1.0, "m": 100.0, "in": 2.54, "deg": math.pi / 180.0, "rad": 1.0, "mm^3": 0.001, "cm^3": 1.0, "m^3": 1000000.0, "in^3": 16.387064}
        return number * factors[unit]

root.bRepBodies = Collection(list(bodies.values()))
root.allOccurrences = Collection([])

class Design:
    def __init__(self, document):
        self.rootComponent = root
        self.parentDocument = document
        self.unitsManager = UnitsManager()
        self.allComponents = Collection([root])
        self.designType = 0
    def findEntityByToken(self, token):
        entity = bodies.get(token) or joints.get(token) or components.get(token) or occurrences.get(token)
        return [entity] if entity is not None else []
    @staticmethod
    def cast(value):
        return value if isinstance(value, Design) else None

design_holder = {}
class Products:
    def itemByProductType(self, product_type):
        return design_holder.get("design") if product_type == "DesignProductType" else None

class Document:
    def __init__(self):
        self.name = scenario.get("documentName", "Clearance grid offline fixture")
        self.creationId = scenario.get("creationId", "clearance-grid-offline")
        self.isValid = True
        self.products = Products()

document = Document()
design_holder["design"] = Design(document)

class Measurement:
    value = scenario.get("distanceCm", 0.25)
    positionOne = Point(0.0, 0.0, 0.0)
    positionTwo = Point(1.0, 0.0, 0.0)

class MeasureManager:
    def measureMinimumDistance(self, first, second):
        events.append(["distance", first.sourceToken, second.sourceToken])
        return Measurement()

class TemporaryManager:
    def copy(self, body):
        events.append(["copy", body.sourceToken])
        return Body(body.entityToken, body.parentComponent, source_token=body.sourceToken)
    def transform(self, body, matrix):
        return True
    def booleanOperation(self, target, tool, operation):
        key = ":".join(sorted((target.sourceToken, tool.sourceToken)))
        target.volume = scenario.get("overlapByPair", {}).get(key, 0.0)
        events.append(["boolean", key])
        return True

temporary_manager = TemporaryManager()
class TemporaryBRepManager:
    @staticmethod
    def get():
        return temporary_manager

class Occurrence:
    objectType = "adsk::fusion::Occurrence"
    def __init__(self, token, component, body_tokens, path):
        self.entityToken = token
        self.component = component
        self.fullPathName = path
        self.bRepBodies = Collection([bodies[token] for token in body_tokens])
        self.childOccurrences = Collection([])

occurrences = {
    token: Occurrence(token, root, specification["bodies"], specification["path"])
    for token, specification in scenario.get("occurrences", {}).items()
}
root.allOccurrences = Collection(list(occurrences.values()))

fusion = types.ModuleType("adsk.fusion")
fusion.Design = Design
fusion.Occurrence = Occurrence
fusion.Component = Component
fusion.TemporaryBRepManager = TemporaryBRepManager
fusion.BooleanTypes = types.SimpleNamespace(IntersectionBooleanType="intersection")
fusion.DesignTypes = types.SimpleNamespace(ParametricDesignType=1)

core = types.ModuleType("adsk.core")
class Application:
    @staticmethod
    def get():
        return types.SimpleNamespace(
            documents=Collection([document]),
            measureManager=MeasureManager(),
        )
core.Application = Application
adsk = types.ModuleType("adsk")
adsk.__path__ = []
adsk.core = core
adsk.fusion = fusion
sys.modules.update({"adsk": adsk, "adsk.core": core, "adsk.fusion": fusion})

captured = io.StringIO()
with contextlib.redirect_stdout(captured):
    exec(compile(request["code"], "<clearance-grid-native-payload>", "exec"), {"__name__": "__main__"})
payload = json.loads(captured.getvalue())
print(json.dumps({"payload": payload, "events": events}))
`;

const runGenerated = (
  data: JsonValue,
  scenario: Readonly<Record<string, unknown>> = {}
) => {
  const { native } = nativeFor(data);
  const execution = spawnSync(
    process.env["FMCAD_PYTHON"] ?? "python3",
    ["-I", "-S", "-B", "-c", pythonHarness],
    {
      input: JSON.stringify({ code: native.code, scenario }),
      encoding: "utf8",
      timeout: 30_000,
    }
  );
  assert.equal(execution.error, undefined, execution.error?.message);
  assert.equal(execution.status, 0, execution.stdout + execution.stderr);
  return JSON.parse(execution.stdout) as {
    readonly payload: Record<string, unknown>;
    readonly events: readonly (readonly unknown[])[];
  };
};

const topLevelFunctions = (source: string): string[] =>
  [...source.matchAll(/^def ([A-Za-z_]\w*)\(/gm)].map(
    (match) => match[1] ?? ""
  );

const topLevelFunctionSource = (source: string, name: string): string => {
  const start = source.search(new RegExp(`^def ${name}\\(`, "m"));
  assert.notEqual(start, -1, `payload must contain function ${name}`);
  const remainder = source.slice(start);
  const next = remainder.slice(1).search(/^(?:def |class )/m);
  return next === -1 ? remainder : remainder.slice(0, next + 1);
};

const typeCheckingClasses = (source: string): string[] =>
  [...source.matchAll(/^\s{4}class ([A-Za-z_]\w*)\(/gm)].map(
    (match) => match[1] ?? ""
  );

const typeCheckingClassBody = (source: string, name: string): string => {
  const match = new RegExp(
    `^ {4}class ${name}\\([^\\n]*\\):\\n((?:(?: {8,}[^\\n]*|\\n))*)`,
    "m"
  ).exec(source);
  assert.ok(match, `payload must contain type class ${name}`);
  return match[1] ?? "";
};

test("clearance.grid is registered in the packaged CAD method inventory", () => {
  assert.ok(
    loadPackagedCadMethodModules().some(
      ({ operation }) => operation === "clearance.grid"
    )
  );
});

const assertPayloadSymbols = (
  source: string,
  required: readonly string[],
  forbidden: readonly string[],
  label: string
) => {
  const functions = new Set(topLevelFunctions(source));
  const classes = new Set(typeCheckingClasses(source));
  for (const symbol of required)
    assert.ok(
      functions.has(symbol) || classes.has(symbol),
      `${label}: payload must contain ${symbol}`
    );
  for (const symbol of forbidden)
    assert.ok(
      !functions.has(symbol) && !classes.has(symbol),
      `${label}: payload must omit ${symbol}`
    );
};

test("clearance.grid compiles the minimum pair-measurement caller", () => {
  const prepared = prepare({
    schemaVersion: 1,
    frame: "component",
    pairs: [
      {
        a: { token: "body-a" },
        b: { token: "body-b" },
      },
    ],
  });

  assert.equal(prepared.operation, "clearance.grid");
  assert.equal(prepared.request.resultMode, "none");
  assert.equal(prepared.request.activateDocument, false);
  assert.equal(prepared.request.documentBinding, "__swarm_document__");
  assert.equal(
    prepared.sourceHash,
    createHash("sha256").update(prepared.request.code, "utf8").digest("hex")
  );
  assert.match(prepared.request.code, /TemporaryBRepManager/);
  assert.match(prepared.request.code, /measureMinimumDistance/);
  assert.doesNotMatch(
    prepared.request.code,
    /_clearance_grid_bounds|_ClearanceGridBoundedBody|_cad_joint_motion_drive/
  );
  assert.doesNotMatch(
    prepared.request.code,
    /basic_reference_aliases|track_profile_selections|keyA|keyB/
  );
  assert.equal(
    [...prepared.request.code.matchAll(/^minimum_expression =/gm)].length,
    1
  );
  assert.doesNotMatch(prepared.request.code, /^configs = \[None\]$/m);
  assert.doesNotMatch(prepared.request.code, /_cad_kind|_cad_owner/);
  assert.doesNotMatch(
    topLevelFunctionSource(
      prepared.request.code,
      "_clearance_grid_measure_space"
    ),
    /_cad_kind|_cad_owner/
  );
  assert.doesNotMatch(
    topLevelFunctionSource(
      prepared.request.code,
      "_clearance_grid_measure_arguments"
    ),
    /_cad_kind|_cad_owner/
  );
  assert.match(
    topLevelFunctionSource(prepared.request.code, "_clearance_grid_copy_body"),
    /_clearance_grid_type_name\(entity\) != "BRepBody"/
  );
  assert.match(
    topLevelFunctionSource(
      prepared.request.code,
      "_clearance_grid_resolve_body_token"
    ),
    /\{"body": "BRepBody"\}, \("BRepBody",\)/
  );
  assert.doesNotMatch(
    topLevelFunctionSource(
      prepared.request.code,
      "_clearance_grid_resolve_direct_token"
    ),
    /"Joint"|"AsBuiltJoint"|"Occurrence"|"Component"/
  );
  assert.deepEqual(
    typeCheckingClassBody(prepared.request.code, "_ClearanceGridBody")
      .split("\n")
      .filter(Boolean)
      .map((line) => line.trim()),
    ["isSolid: bool", "volume: float"]
  );
  assert.ok(
    topLevelFunctions(prepared.request.code).includes(
      "_clearance_grid_measure_pair"
    )
  );
  assert.match(
    prepare({
      schemaVersion: 1,
      frame: "component",
      pairs: [
        {
          a: { token: "body-a" },
          b: { token: "body-b" },
        },
      ],
      budget: { maxChecks: null },
    }).request.code,
    /max_checks = None/
  );
});

test("clearance.grid payloads select only the concrete input's helpers and types", () => {
  const pair = {
    a: { token: "body-a" },
    b: { token: "body-b" },
  };
  const base = { schemaVersion: 1, frame: "component" };
  const cases: readonly {
    readonly name: string;
    readonly data: JsonValue;
    readonly required: readonly string[];
    readonly forbidden: readonly string[];
  }[] = [
    {
      name: "pair measurement",
      data: { ...base, pairs: [pair] },
      required: [
        "_clearance_grid_measure_pair",
        "_clearance_grid_volume_tolerance",
        "_clearance_grid_summary",
        "_ClearanceGridMeasureManager",
        "_ClearanceGridTemporaryManager",
      ],
      forbidden: [
        "_cad_kind",
        "_cad_owner",
        "_clearance_grid_contract_restore",
        "_clearance_grid_expected_pass",
        "_clearance_grid_summary_restore",
        "_clearance_grid_bounds",
        "_clearance_grid_aabb_overlap",
        "_clearance_grid_rotation_values",
        "_clearance_grid_slide_values",
        "_clearance_grid_joint_rotation",
        "_clearance_grid_joint_slide",
        "_ClearanceGridBoundedBody",
        "_ClearanceGridCollection",
        "_ClearanceGridOccurrence",
      ],
    },
    {
      name: "expected contact",
      data: {
        ...base,
        pairs: [pair],
        expectedContacts: [
          {
            ...pair,
            cause: "seal face",
            clearance: { min: "0 mm", max: "0.2 mm" },
          },
        ],
      },
      required: ["_clearance_grid_expected_pass"],
      forbidden: [
        "_clearance_grid_bounds",
        "_clearance_grid_joint_rotation",
        "_clearance_grid_joint_slide",
      ],
    },
    {
      name: "broad phase with instances",
      data: {
        ...base,
        instances: [pair.a, pair.b],
        broadPhase: true,
      },
      required: [
        "_clearance_grid_bounds",
        "_clearance_grid_aabb_overlap",
        "_ClearanceGridBoundedBody",
        "_ClearanceGridCollection",
        "_ClearanceGridOccurrence",
      ],
      forbidden: [
        "_clearance_grid_expected_pass",
        "_clearance_grid_joint_rotation",
        "_clearance_grid_joint_slide",
      ],
    },
    {
      name: "rotation sampling",
      data: {
        ...base,
        pairs: [pair],
        samples: 2,
        joints: [
          {
            joint: { token: "joint-a" },
            rotation: { from: "0 deg", to: "90 deg" },
          },
        ],
      },
      required: [
        "_clearance_grid_contract_restore",
        "_clearance_grid_rotation_values",
        "_clearance_grid_joint_rotation",
        "_clearance_grid_drive_rotation",
        "_CadJointMotionRotationDrive",
      ],
      forbidden: [
        "_clearance_grid_slide_values",
        "_clearance_grid_joint_slide",
        "_clearance_grid_drive_slide",
        "_CadJointMotionSlideDrive",
        "_clearance_grid_bounds",
      ],
    },
    {
      name: "slide sampling",
      data: {
        ...base,
        pairs: [pair],
        samples: 2,
        joints: [
          {
            joint: { token: "joint-a" },
            slide: { from: "0 mm", to: "10 mm" },
          },
        ],
      },
      required: [
        "_clearance_grid_contract_restore",
        "_clearance_grid_slide_values",
        "_clearance_grid_joint_slide",
        "_clearance_grid_drive_slide",
        "_CadJointMotionSlideDrive",
      ],
      forbidden: [
        "_clearance_grid_rotation_values",
        "_clearance_grid_joint_rotation",
        "_clearance_grid_drive_rotation",
        "_CadJointMotionRotationDrive",
        "_clearance_grid_bounds",
      ],
    },
    {
      name: "statically over-budget motion",
      data: {
        ...base,
        pairs: [pair],
        samples: 2,
        budget: { maxChecks: 1 },
        joints: [
          {
            joint: { token: "joint-a" },
            rotation: { from: "0 deg", to: "90 deg" },
          },
        ],
      },
      required: ["_clearance_grid_rotation_values"],
      forbidden: [
        "_clearance_grid_measure_pair",
        "_clearance_grid_contract_restore",
        "_clearance_grid_summary",
        "_clearance_grid_joint_rotation",
        "_clearance_grid_drive_rotation",
        "_clearance_grid_summary_restore",
        "_clearance_grid_ref",
        "_clearance_grid_bounds",
        "_clearance_grid_aabb_overlap",
      ],
    },
    {
      name: "name reference",
      data: {
        ...base,
        pairs: [{ a: { name: "Body A" }, b: pair.b }],
      },
      required: ["_clearance_grid_resolve_name"],
      forbidden: ["_clearance_grid_resolve_token"],
    },
    {
      name: "tokenless reference",
      data: {
        ...base,
        pairs: [{ a: { path: "Component:1" }, b: pair.b }],
      },
      required: ["_clearance_grid_resolve_name"],
      forbidden: ["_clearance_grid_resolve_token"],
    },
    {
      name: "explicit pair with unused broad phase",
      data: { ...base, pairs: [pair], broadPhase: true },
      required: ["_clearance_grid_measure_pair"],
      forbidden: ["_clearance_grid_bounds", "_clearance_grid_aabb_overlap"],
    },
  ];

  for (const entry of cases) {
    const { prepared } = nativeFor(entry.data);
    assertPayloadSymbols(
      prepared.request.code,
      entry.required,
      entry.forbidden,
      entry.name
    );
    if (entry.name === "rotation sampling" || entry.name === "slide sampling")
      assert.doesNotMatch(
        prepared.request.code,
        /axis\["dof"\]|state\["dof"\]/,
        `${entry.name}: single-dof wrappers must not retain mixed-dof branches`
      );
    if (entry.name === "statically over-budget motion")
      assert.doesNotMatch(
        prepared.request.code,
        /import adsk\.core as _clearance_grid_core/
      );
    if (entry.name === "name reference") {
      assert.doesNotMatch(prepared.request.code, /_cad_kind|_cad_owner/);
      assert.doesNotMatch(
        prepared.request.code,
        /_cad_basic_reference_name_alias_target/
      );
      assert.match(
        topLevelFunctionSource(
          prepared.request.code,
          "_clearance_grid_resolve_name"
        ),
        /_clearance_grid_resolve_scoped_token/
      );
    }
  }

  const instance = nativeFor({
    ...base,
    instances: [pair.a, pair.b],
    broadPhase: true,
  });
  assert.match(
    topLevelFunctionSource(
      instance.prepared.request.code,
      "_clearance_grid_resolve_instance_token"
    ),
    /\{"body": "BRepBody", "occurrence": "Occurrence"\}/
  );
  assert.doesNotMatch(
    topLevelFunctionSource(
      instance.prepared.request.code,
      "_clearance_grid_resolve_direct_token"
    ),
    /"Joint"|"AsBuiltJoint"|"Component"/
  );

  const rotation = nativeFor({
    ...base,
    pairs: [pair],
    samples: 2,
    joints: [
      {
        joint: { token: "joint-a" },
        rotation: { from: "0 deg", to: "90 deg" },
      },
    ],
  });
  assert.match(
    topLevelFunctionSource(
      rotation.prepared.request.code,
      "_clearance_grid_resolve_motion_token"
    ),
    /"Joint": "Joint",\s+"AsBuiltJoint": "AsBuiltJoint"/
  );
  assert.doesNotMatch(
    topLevelFunctionSource(
      rotation.prepared.request.code,
      "_clearance_grid_resolve_direct_token"
    ),
    /"Occurrence"|"Component"/
  );

  const mixed = nativeFor({
    ...base,
    pairs: [pair],
    samples: 2,
    joints: [
      {
        joint: { token: "joint-rotation" },
        rotation: { from: "0 deg", to: "90 deg" },
      },
      {
        joint: { token: "joint-slide" },
        slide: { from: "0 mm", to: "10 mm" },
      },
    ],
  });
  assert.match(mixed.prepared.request.code, /axis\["dof"\]/);
  assert.match(mixed.prepared.request.code, /state\["dof"\]/);
  assertPayloadSymbols(
    mixed.prepared.request.code,
    [
      "_clearance_grid_joint_rotation",
      "_clearance_grid_joint_slide",
      "_clearance_grid_drive_rotation",
      "_clearance_grid_drive_slide",
      "_clearance_grid_contract_restore",
      "_clearance_grid_summary_restore",
    ],
    [
      "_cad_joint_motion_drive_cylindrical",
      "_CadJointMotionCombinedDriveContext",
    ],
    "mixed joint sampling"
  );
});

test("clearance.grid rejects oracle-invalid inputs before payload preparation", () => {
  const pair = {
    a: { token: "body-a" },
    b: { token: "body-b" },
  };
  const base = { schemaVersion: 1, frame: "component", pairs: [pair] };
  const invalidCases: readonly {
    readonly data: JsonValue;
    readonly error: RegExp;
  }[] = [
    { data: { ...base, unsupported: true }, error: /unsupported inputs/ },
    { data: { ...base, pairs: [] }, error: /pairs must be a nonempty array/ },
    {
      data: {
        schemaVersion: 1,
        frame: "component",
        pairs: [{ a: pair.a, b: pair.a }],
      },
      error: /pairs require distinct instances/,
    },
    {
      data: { ...base, include: [] },
      error: /No pairs remain after include\/exclude filtering/,
    },
    {
      data: {
        ...base,
        expectedContacts: [{ a: pair.a, b: pair.b, cause: "seal" }],
      },
      error: /expectedContacts require a clearance/,
    },
    {
      data: { ...base, broadPhase: "yes" },
      error: /broadPhase must be boolean/,
    },
    {
      data: {
        ...base,
        joints: [
          {
            joint: { token: "joint-a" },
            rotation: { from: "0 deg", to: "90 deg" },
          },
        ],
        samples: 1,
      },
      error: /samples must be an integer in 2\.\.10000/,
    },
  ];
  for (const entry of invalidCases)
    assert.throws(() => prepare(entry.data), entry.error);
});

test("clearance.grid Native payloads preserve caller hashes and pass strict admission", async () => {
  const pair = {
    a: { token: "body-a" },
    b: { token: "body-b" },
  };
  const base = { schemaVersion: 1, frame: "component" };
  const cases: readonly JsonValue[] = [
    { ...base, pairs: [pair] },
    {
      ...base,
      pairs: [pair],
      expectedContacts: [
        {
          ...pair,
          cause: "seal face",
          clearance: { min: "0 mm", max: "0.2 mm" },
        },
      ],
    },
    { ...base, instances: [pair.a, pair.b], broadPhase: true },
    {
      ...base,
      pairs: [{ a: { name: "Body A" }, b: pair.b }],
    },
    {
      ...base,
      pairs: [
        {
          a: { token: "body-a", component: { token: "component-a" } },
          b: pair.b,
        },
      ],
    },
    {
      ...base,
      pairs: [pair],
      samples: 2,
      joints: [
        {
          joint: { token: "joint-a" },
          rotation: { from: "0 deg", to: "90 deg" },
        },
      ],
    },
    {
      ...base,
      pairs: [pair],
      samples: 2,
      joints: [
        {
          joint: { token: "joint-rotation" },
          rotation: { from: "0 deg", to: "90 deg" },
        },
        {
          joint: { token: "joint-slide" },
          slide: { from: "0 mm", to: "10 mm" },
        },
      ],
    },
    {
      ...base,
      pairs: [pair],
      samples: 2,
      joints: [
        {
          joint: { token: "joint-a" },
          slide: { from: "0 mm", to: "10 mm" },
        },
      ],
    },
    {
      ...base,
      pairs: [pair],
      samples: 2,
      budget: { maxChecks: 1 },
      joints: [
        {
          joint: { token: "joint-a" },
          rotation: { from: "0 deg", to: "90 deg" },
        },
      ],
    },
  ];

  for (const data of cases) {
    const { prepared, native } = nativeFor(data);
    assert.equal(native.sourceHash, prepared.sourceHash);
    assert.equal(
      native.sourceHash,
      createHash("sha256").update(prepared.request.code, "utf8").digest("hex")
    );
    await admission.check(admission.prepare(native.code));
  }
});

test("clearance.grid Native payload executes result, pruning, budget, and restoration behavior offline", () => {
  const pair = {
    a: { token: "body-a" },
    b: { token: "body-b" },
  };
  const base = { schemaVersion: 1, frame: "component" };
  const measured = runGenerated({ ...base, pairs: [pair] });
  assert.equal(measured.payload["status"], "pass");
  assert.equal(
    measured.payload["documentIdentity"] &&
      (measured.payload["documentIdentity"] as Record<string, unknown>)[
        "creationId"
      ],
    document.creationId
  );
  const measuredRows = measured.payload["results"] as readonly Record<
    string,
    unknown
  >[];
  assert.equal(measuredRows.length, 1);
  assert.equal(measuredRows[0]?.["status"], "tested");
  assert.equal(
    (measuredRows[0]?.["distance"] as Record<string, unknown>)["value"],
    2.5
  );
  assert.deepEqual(measuredRows[0]?.["witnessPoints"], [
    [0, 0, 0],
    [10, 0, 0],
  ]);

  const expected = runGenerated(
    {
      ...base,
      pairs: [pair],
      expectedContacts: [
        {
          ...pair,
          cause: "seal",
          clearance: { min: "0 mm", max: "0.1 mm" },
        },
      ],
    },
    { overlapByPair: { "body-a:body-b": 0.001 } }
  );
  assert.equal(expected.payload["status"], "pass");
  const expectedRows = expected.payload["results"] as readonly Record<
    string,
    unknown
  >[];
  assert.equal(expectedRows[0]?.["cause"], "seal");
  assert.equal(expectedRows[0]?.["expected"], true);
  assert.equal(expectedRows[0]?.["passed"], true);

  const pruned = runGenerated(
    {
      ...base,
      instances: [pair.a, pair.b],
      broadPhase: true,
    },
    {
      bounds: {
        "body-a": [
          [0, 0, 0],
          [1, 1, 1],
        ],
        "body-b": [
          [10, 10, 10],
          [11, 11, 11],
        ],
      },
    }
  );
  const prunedPlan = pruned.payload["plan"] as Record<string, unknown>;
  assert.equal(pruned.payload["status"], "pass");
  assert.equal(prunedPlan["broadPhasePruned"], 1);
  assert.deepEqual(pruned.payload["results"], []);
  assert.equal(
    pruned.events.some(([kind]) => kind === "copy" || kind === "boolean"),
    false
  );

  const occurrencePruned = runGenerated(
    {
      ...base,
      instances: [{ token: "occurrence-a" }, { token: "body-b" }],
      broadPhase: true,
    },
    {
      occurrences: {
        "occurrence-a": {
          bodies: ["body-a"],
          path: "root+occurrence-a",
        },
      },
      bounds: {
        "body-a": [
          [0, 0, 0],
          [1, 1, 1],
        ],
        "body-b": [
          [10, 10, 10],
          [11, 11, 11],
        ],
      },
    }
  );
  assert.equal(occurrencePruned.payload["status"], "pass");
  assert.equal(
    (occurrencePruned.payload["plan"] as Record<string, unknown>)[
      "broadPhasePruned"
    ],
    1
  );

  const budget = runGenerated({
    ...base,
    pairs: [pair],
    samples: 2,
    budget: { maxChecks: 1 },
    joints: [
      {
        joint: { token: "joint-a" },
        rotation: { from: "0 deg", to: "90 deg" },
      },
    ],
  });
  assert.equal(budget.payload["status"], "unknown");
  assert.equal(
    (budget.payload["coverage"] as Record<string, unknown>)["unknown"],
    2
  );
  assert.equal(
    budget.events.some(([kind]) => kind === "joint-drive" || kind === "copy"),
    false
  );

  const motion = runGenerated(
    {
      ...base,
      pairs: [pair],
      samples: 2,
      joints: [
        {
          joint: { token: "joint-a" },
          rotation: { from: "0 deg", to: "90 deg" },
        },
      ],
    },
    { joints: { "joint-a": 0.25 } }
  );
  assert.equal(motion.payload["status"], "pass");
  assert.equal(motion.payload["poseRestored"], true);
  assert.deepEqual(motion.payload["restoreErrors"], []);
  const driveIndices = motion.events.flatMap(([kind], index) =>
    kind === "joint-drive" ? [index] : []
  );
  const firstCopy = motion.events.findIndex(([kind]) => kind === "copy");
  assert.equal(driveIndices.length, 3);
  assert.ok(driveIndices[0]! < firstCopy);
  assert.ok(firstCopy < driveIndices[1]!);
  assert.ok(driveIndices[1]! < driveIndices[2]!);

  const named = runGenerated({
    ...base,
    pairs: [
      {
        a: { name: "body-a" },
        b: pair.b,
      },
    ],
  });
  assert.equal(named.payload["status"], "pass");
  assert.equal((named.payload["results"] as readonly unknown[]).length, 1);

  const scoped = runGenerated({
    ...base,
    pairs: [
      {
        a: { token: "body-a", component: { token: "component-root" } },
        b: pair.b,
      },
    ],
  });
  assert.equal(scoped.payload["status"], "pass");
  assert.equal((scoped.payload["results"] as readonly unknown[]).length, 1);

  const aliased = runGenerated(
    {
      ...base,
      pairs: [
        {
          a: { name: "body-alias" },
          b: pair.b,
        },
      ],
    },
    {
      aliases: {
        "body-alias": JSON.stringify({ token: "body-a", kind: "body" }),
      },
    }
  );
  assert.equal(aliased.payload["status"], "pass");
  assert.equal((aliased.payload["results"] as readonly unknown[]).length, 1);

  const changedAlias = runGenerated(
    {
      ...base,
      pairs: [
        {
          a: { name: "body-alias" },
          b: pair.b,
        },
      ],
    },
    {
      aliasSequences: {
        "body-alias": [
          JSON.stringify({ token: "body-a", kind: "body" }),
          JSON.stringify({ token: "body-b", kind: "body" }),
        ],
      },
    }
  );
  assert.equal(changedAlias.payload["status"], "unknown");
  assert.match(
    (
      changedAlias.payload["results"] as readonly Record<string, unknown>[]
    )[0]?.["error"] as string,
    /Entity alias changed after its reference snapshot/
  );

  const mixed = runGenerated(
    {
      ...base,
      pairs: [pair],
      samples: 2,
      joints: [
        {
          joint: { token: "joint-rotation" },
          rotation: { from: "0 deg", to: "90 deg" },
        },
        {
          joint: { token: "joint-slide" },
          slide: { from: "0 mm", to: "10 mm" },
        },
      ],
    },
    {
      joints: {
        "joint-rotation": 0.25,
        "joint-slide": { dof: "slide", value: 0.1 },
      },
    }
  );
  assert.equal(mixed.payload["status"], "pass");
  assert.equal(mixed.payload["poseRestored"], true);
  assert.equal(
    (mixed.payload["plan"] as Record<string, unknown>)["configCount"],
    4
  );
  assert.equal((mixed.payload["results"] as readonly unknown[]).length, 4);
  const mixedDrives = mixed.events.filter(([kind]) => kind === "joint-drive");
  assert.equal(mixedDrives.length, 10);
  assert.deepEqual(mixedDrives.slice(-2), [
    ["joint-drive", "joint-rotation", "rotation", 0.25],
    ["joint-drive", "joint-slide", "slide", 0.1],
  ]);

  const restoreFailure = runGenerated(
    {
      ...base,
      pairs: [pair],
      samples: 2,
      joints: [
        {
          joint: { token: "joint-a" },
          rotation: { from: "0 deg", to: "90 deg" },
        },
      ],
    },
    { joints: { "joint-a": 0.25 }, failRestoreToken: "joint-a" }
  );
  assert.equal(restoreFailure.payload["status"], "fail");
  assert.equal(restoreFailure.payload["poseRestored"], false);
  assert.ok(
    (restoreFailure.payload["restoreErrors"] as readonly unknown[]).length > 0
  );
  assert.ok(
    (restoreFailure.payload["warnings"] as readonly unknown[]).length > 0
  );
});
