import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import test from "node:test";
import { createCadRuntime } from "../src/cad";
import { cadMethod } from "../src/cad/methods/mechanism-motion-link-create";
import type { JsonValue } from "../src/contracts";
import { preparePinnedPython } from "../src/runtime/python";

const document = {
  name: "MotionLink behavior fixture",
  creationId: "motion-link-behavior-fixture",
};
const input = (
  jointOne: JsonValue = { kind: "joint", token: "driver" },
  jointTwo: JsonValue = { kind: "joint", token: "follower" },
  valueOne = "45 deg",
  valueTwo = "1 rad",
  isReversed = false
): JsonValue => ({
  schemaVersion: 1,
  frame: "component",
  confirm: true,
  jointOne,
  jointTwo,
  valueOne,
  valueTwo,
  ...(isReversed ? { isReversed } : {}),
});
const runtime = createCadRuntime({
  sourceRoot: process.cwd(),
  methods: [cadMethod],
});
const prepare = (data: JsonValue) =>
  runtime.prepare({
    operation: "mechanism.motion-link.create",
    data,
    document,
    requestId: "motion-link-behavior-request",
  });

const pythonHarness = (
  code: string,
  options: Readonly<Record<string, unknown>> = {}
): string => String.raw`
import contextlib, io, json, math, re, sys, types

payload = json.loads(${JSON.stringify(JSON.stringify(code))})
options = json.loads(${JSON.stringify(JSON.stringify(options))})
events = []
aliases = dict(options.get("aliases", {}))
alias_reads = {}

class Collection:
    def __init__(self, items):
        self.items = list(items)
        self.count = len(self.items)
    def item(self, index):
        return self.items[index]

class UnitsManager:
    def isValidExpression(self, expression, units):
        if not isinstance(expression, str):
            return False
        match = re.fullmatch(r"\s*([+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?)\s*(rad|deg)?\s*", expression)
        if match is None:
            return False
        suffix = match.group(2)
        return (units == "cm/cm" and suffix is None) or (units == "rad" and suffix in (None, "rad", "deg"))
    def evaluateExpression(self, expression, units):
        match = re.fullmatch(r"\s*([+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?)\s*(rad|deg)?\s*", expression)
        if match is None:
            raise ValueError("invalid test angle")
        value = float(match.group(1))
        return value * math.pi / 180 if match.group(2) == "deg" else value

units = UnitsManager()

class ValueInput:
    def __init__(self, expression):
        self.expression = expression
        self.value = units.evaluateExpression(expression, "rad")
    @staticmethod
    def createByString(expression):
        return ValueInput(expression)

class Component:
    def __init__(self, name, token):
        self.name = name
        self.entityToken = token
        self.objectType = "adsk::fusion::Component"
        self.joints = Collection([])
        self.asBuiltJoints = Collection([])
        self.allOccurrences = Collection([])
        self.attributes = types.SimpleNamespace(itemByName=self.aliasByName)
        self.motionLinks = None
    def aliasByName(self, group, name):
        alias_reads[name] = alias_reads.get(name, 0) + 1
        value = aliases.get(name)
        if options.get("changeAliasAfterResolve") and alias_reads[name] > 1:
            value = options.get("changedAlias", '{"token":"follower","kind":"joint"}')
        return None if value is None else types.SimpleNamespace(value=value)

class Joint:
    def __init__(self, name, token, owner, joint_type="Joint", motion_type="RevoluteJointMotion", suppressed=False, proxy=False):
        self.name = name
        self.entityToken = token
        self.parentComponent = owner
        self.objectType = "adsk::fusion::" + joint_type
        self.jointMotion = types.SimpleNamespace(objectType="adsk::fusion::" + motion_type)
        self.isValid = True
        self.isSuppressed = suppressed
        self.assemblyContext = object() if proxy else None

root = Component("Root", "root")
secondary = Component("Secondary", "secondary")
owner_one = secondary if options.get("differentOwners") or options.get("sameSecondary") else root
owner_two = root if options.get("differentOwners") else owner_one
driver = Joint(
    "Driver", "driver", owner_one,
    joint_type=options.get("jointTypeOne", "Joint"),
    motion_type=options.get("motionTypeOne", "RevoluteJointMotion"),
    suppressed=options.get("suppressedOne", False),
    proxy=options.get("proxyOne", False),
)
follower = Joint(
    "Follower", "follower", owner_two,
    joint_type=options.get("jointTypeTwo", "Joint"),
    motion_type=options.get("motionTypeTwo", "RevoluteJointMotion"),
    suppressed=options.get("suppressedTwo", False),
    proxy=options.get("proxyTwo", False),
)
if owner_one is owner_two:
    owner_one.joints = Collection([driver, follower])
else:
    owner_one.joints = Collection([driver])
    owner_two.joints = Collection([follower])
root.allOccurrences = Collection([])

class MotionLinkInput:
    def __init__(self, joint_one, joint_two):
        self.isValid = True
        self.jointOne = joint_one
        self.jointTwo = joint_two
        self.motionOne = None
        self.motionTwo = None
        self.valueOne = None
        self.valueTwo = None
        self.isReversed = False

class MotionLink:
    def __init__(self, value):
        self.entityToken = "motion-link-created"
        self.name = "MotionLink"
        self.objectType = "adsk::fusion::MotionLink"
        self.parentComponent = owner_one
        self.isValid = True
        self.isSuppressed = False
        self.jointOne = value.jointOne
        self.jointTwo = value.jointTwo
        self.motionOne = value.motionOne
        self.motionTwo = value.motionTwo
        self._valueOne = value.valueOne
        self._valueTwo = value.valueTwo
        self.isReversed = value.isReversed
        self.healthState = 0
        self.errorOrWarningMessage = ""
    @property
    def valueOne(self):
        if options.get("readbackError"):
            raise RuntimeError("valueOne readback unavailable")
        return self._valueOne
    @property
    def valueTwo(self):
        return self._valueTwo

class MotionLinks:
    def createInput(self, joint_one, joint_two):
        events.append("MotionLinks.createInput")
        return MotionLinkInput(joint_one, joint_two)
    def add(self, link_input):
        events.append("MotionLinks.add")
        link = MotionLink(link_input)
        created.append(link)
        return link

created = []
root.motionLinks = MotionLinks()
secondary.motionLinks = MotionLinks()

class Design:
    def __init__(self):
        self.rootComponent = root
        components = [root, secondary] if owner_one is secondary else [root]
        self.allComponents = Collection(components)
        self.allOccurrences = root.allOccurrences
        self.unitsManager = units
        self.designType = 1
        self.timeline = types.SimpleNamespace(
            markerPosition=options.get("timelineMarker", 3), count=3
        )
        self.snapshots = types.SimpleNamespace(
            hasPendingSnapshot=options.get("pendingSnapshot", False)
        )
        if options.get("animationActive"):
            self.animationManager = types.SimpleNamespace(isAnimationWorkspaceActive=True)
    def findEntityByToken(self, token):
        return [
            entity
            for entity in (root, secondary, driver, follower)
            if entity.entityToken == token
        ]
    @staticmethod
    def cast(value):
        return design if value is design else None

design = Design()

class Document:
    def __init__(self):
        self.name = "MotionLink behavior fixture"
        self.creationId = "motion-link-behavior-fixture"
        self.isValid = True
        self.products = types.SimpleNamespace(
            itemByProductType=lambda product_type: design if product_type == "DesignProductType" else None
        )

doc = Document()
design.parentDocument = doc
app = types.SimpleNamespace(
    activeDocument=doc,
    documents=Collection([doc]),
    userInterface=types.SimpleNamespace(activeCommand=options.get("activeCommand", "")),
)

adsk = types.ModuleType("adsk")
adsk.__path__ = []
adsk.core = types.ModuleType("adsk.core")
adsk.fusion = types.ModuleType("adsk.fusion")
adsk.core.Application = type("Application", (), {"get": staticmethod(lambda: app)})
adsk.core.ValueInput = ValueInput
adsk.fusion.Design = Design
adsk.fusion.DesignTypes = types.SimpleNamespace(ParametricDesignType=1)
adsk.fusion.JointMotionTypes = (
    None if options.get("motionApiMissing") else
    types.SimpleNamespace(RevoluteJointRotateMotionType=0)
)
adsk.fusion.FeatureHealthStates = types.SimpleNamespace(HealthyFeatureHealthState=0)
sys.modules.update({"adsk": adsk, "adsk.core": adsk.core, "adsk.fusion": adsk.fusion})

captured = io.StringIO()
scope = {"__name__": "__main__", "__swarm_document__": doc}
try:
    with contextlib.redirect_stdout(captured):
        exec(compile(payload, "<motion-link-payload>", "exec"), scope)
    outcome = {"result": json.loads(captured.getvalue())}
except Exception as error:
    outcome = {"errorType": type(error).__name__, "error": str(error)}
outcome["events"] = events
outcome["createdCount"] = len(created)
outcome["activeIsTarget"] = app.activeDocument is doc
print(json.dumps(outcome))
`;

const runPython = (
  code: string,
  options: Readonly<Record<string, unknown>> = {}
): Record<string, unknown> => {
  const result = spawnSync(
    process.env["PYTHON"] ?? "python3",
    ["-I", "-S", "-B", "-c", pythonHarness(code, options)],
    { encoding: "utf8", timeout: 15_000, maxBuffer: 1024 * 1024 }
  );
  assert.equal(result.error, undefined, result.error?.message);
  assert.equal(result.status, 0, result.stdout + result.stderr);
  return JSON.parse(result.stdout) as Record<string, unknown>;
};

const runCaller = (
  data: JsonValue,
  options: Readonly<Record<string, unknown>> = {}
) => runPython(prepare(data).request.code, options);

test("creates a native MotionLink and verifies the actual native readback", () => {
  const caller = runCaller(input());
  assert.equal(caller["error"], undefined);
  const result = caller["result"] as Record<string, unknown>;
  assert.equal(result["status"], "pass");
  assert.equal(result["success"], true);
  assert.equal(result["nativeMotionLink"], true);
  assert.equal(result["qualified"], false);
  assert.equal(caller["createdCount"], 1);
  assert.deepEqual(caller["events"], [
    "MotionLinks.createInput",
    "MotionLinks.add",
  ]);
  assert.equal(caller["activeIsTarget"], true);

  const readback = result["readback"] as Record<string, unknown>;
  assert.equal(readback["status"], "pass");
  assert.deepEqual(readback["motions"], { jointOne: 0, jointTwo: 0 });
  assert.deepEqual(readback["values"], {
    jointOne: {
      value: Math.PI / 4,
      expression: "45 deg",
      units: "rad",
    },
    jointTwo: {
      value: 1,
      expression: "1 rad",
      units: "rad",
    },
  });
});

test("a requested reverse direction is set and independently read back", () => {
  const outcome = runCaller(
    input(undefined, undefined, "45 deg", "1 rad", true)
  );
  assert.equal(outcome["error"], undefined);
  const result = outcome["result"] as Record<string, unknown>;
  assert.equal(result["status"], "pass");
  assert.equal(
    (result["readback"] as Record<string, unknown>)["isReversed"],
    true
  );
  assert.equal(outcome["createdCount"], 1);
});

test("the Native wrapper keeps the exact document binding and behavior", () => {
  const prepared = prepare(input());
  const native = preparePinnedPython(
    prepared.request.code,
    prepared.request.document,
    prepared.request.resultMode,
    prepared.request.activateDocument,
    prepared.request.documentBinding,
    [],
    prepared.typeCheckPrelude
  );
  const outcome = runPython(native.code);
  assert.equal(outcome["error"], undefined);
  assert.equal(
    (outcome["result"] as Record<string, unknown>)["status"],
    "pass"
  );
  assert.equal(outcome["activeIsTarget"], true);
  assert.deepEqual(outcome["events"], [
    "MotionLinks.createInput",
    "MotionLinks.add",
  ]);
});

test("reference, ownership, motion, and timeline guards run before native mutation", () => {
  for (const [options, expected] of [
    [{ jointTypeOne: "BRepBody" }, /expected one match/],
    [{ suppressedOne: true }, /unsuppressed native joint/],
    [{ proxyOne: true }, /Occurrence proxy joints are unsupported/],
    [{ motionTypeOne: "SliderJointMotion" }, /requires revolute joints/],
    [{ differentOwners: true }, /same native component/],
    [{ timelineMarker: 2 }, /timeline marker to the end/],
    [{ pendingSnapshot: true }, /pending positions/],
    [{ animationActive: true }, /Animation workspace/],
    [{ activeCommand: "ExtrudeCommand" }, /Finish the active Fusion command/],
  ] as const) {
    const outcome = runCaller(input(), options);
    assert.match(String(outcome["error"]), expected);
    assert.deepEqual(outcome["events"], []);
    assert.equal(outcome["createdCount"], 0);
  }
});

test("named aliases resolve to exact joints and fail closed if an alias changes", () => {
  const named = input(
    { kind: "joint", name: "Driver" },
    { kind: "joint", name: "Follower" }
  );
  const namedResult = runCaller(named);
  assert.equal(
    (namedResult["result"] as Record<string, unknown>)["status"],
    "pass"
  );

  const aliasInput = input(
    { kind: "joint", name: "DriverAlias" },
    { kind: "joint", token: "follower" }
  );
  const aliasValue = JSON.stringify({ kind: "joint", token: "driver" });
  const aliasResult = runCaller(aliasInput, {
    aliases: { DriverAlias: aliasValue },
  });
  assert.equal(
    (aliasResult["result"] as Record<string, unknown>)["status"],
    "pass"
  );

  const changedAlias = runCaller(aliasInput, {
    aliases: { DriverAlias: aliasValue },
    changeAliasAfterResolve: true,
  });
  assert.match(
    String(changedAlias["error"]),
    /alias changed after its reference snapshot/
  );
  assert.deepEqual(changedAlias["events"], []);
  assert.equal(changedAlias["createdCount"], 0);
});

test("component-scoped token and name references resolve in their native owner", () => {
  for (const component of [
    { kind: "component", token: "secondary" },
    { kind: "component", name: "Secondary" },
  ]) {
    const outcome = runCaller(
      input(
        { kind: "joint", token: "driver", component },
        { kind: "joint", token: "follower", component }
      ),
      { sameSecondary: true }
    );
    assert.equal(outcome["error"], undefined);
    assert.equal(
      (outcome["result"] as Record<string, unknown>)["status"],
      "pass"
    );
    assert.equal(outcome["createdCount"], 1);
  }
});

test("unavailable APIs block without mutation and uncertain readback retains the created link", () => {
  const blocked = runCaller(input(), { motionApiMissing: true });
  assert.equal(
    (blocked["result"] as Record<string, unknown>)["status"],
    "blocked"
  );
  assert.equal(blocked["createdCount"], 0);
  assert.deepEqual(blocked["events"], []);

  const unknown = runCaller(input(), { readbackError: true });
  const result = unknown["result"] as Record<string, unknown>;
  assert.equal(result["status"], "unknown");
  assert.equal(result["createdLinkRetained"], true);
  assert.equal(unknown["createdCount"], 1);
  assert.deepEqual(unknown["events"], [
    "MotionLinks.createInput",
    "MotionLinks.add",
  ]);
});

test("angle validation rejects unitless and non-positive values before adding", () => {
  for (const value of ["1", "0 rad", "-1 deg"]) {
    const outcome = runCaller(input(undefined, undefined, value));
    assert.match(String(outcome["error"]), /Explicit units|positive angle/);
    assert.deepEqual(outcome["events"], []);
  }
});
