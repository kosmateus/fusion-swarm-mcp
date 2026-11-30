import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import path from "node:path";
import test from "node:test";
import { createCadRuntime } from "../src/cad";
import {
  cadJointMotionDefinitions,
  cadJointMotionSources,
  cadJointMotionTypingSources,
  cadJointMotionDriveRoots,
  cadJointMotionInspectRoots,
  cadJointMotionReadRoots,
  type CadJointMotionObservation,
} from "../src/cad/methods/shared/joint-motion";
import { createPythonAdmission } from "../src/python";

const revolute: CadJointMotionObservation = {
  motionType: "RevoluteJointMotion",
  rotationValue: true,
  slideValue: false,
  rotationLimits: true,
  slideLimits: false,
};

const slider: CadJointMotionObservation = {
  motionType: "SliderJointMotion",
  rotationValue: false,
  slideValue: true,
  rotationLimits: false,
  slideLimits: true,
};

const cylindrical: CadJointMotionObservation = {
  motionType: "CylindricalJointMotion",
  rotationValue: true,
  slideValue: true,
  rotationLimits: true,
  slideLimits: true,
};

const prepare = (
  roots: readonly string[],
  buildWrapper: () => string = () => "pass\n"
) => {
  const runtime = createCadRuntime({
    sourceRoot: process.cwd(),
    methods: [
      {
        operation: "fixture.joint-motion",
        roots,
        conditions: {},
        definitions: cadJointMotionDefinitions,
        sources: cadJointMotionSources,
        typingSources: cadJointMotionTypingSources,
        buildWrapper,
      },
    ],
  });
  return runtime.prepare({
    operation: "fixture.joint-motion",
    data: {},
    document: { name: "Owned", creationId: "offline-owned" },
  }).request.code;
};

const driveWrapper = (
  dimensions: readonly ("rotation" | "slide")[]
): string => {
  const converters = [
    ...(dimensions.includes("rotation")
      ? [
          `    def angle(self, expression: object, /) -> float:
        return _cad_joint_motion_cast("_CadJointMotionRotationDriveContext", self._source).angle(expression)`,
        ]
      : []),
    ...(dimensions.includes("slide")
      ? [
          `    def length(self, expression: object, /) -> float:
        return _cad_joint_motion_cast("_CadJointMotionSlideDriveContext", self._source).length(expression)`,
        ]
      : []),
  ];
  const parameters = [
    ...(dimensions.includes("rotation") ? ["rotation_expression: object"] : []),
    ...(dimensions.includes("slide") ? ["slide_expression: object"] : []),
  ].join(", ");
  const callArguments = [
    ...(dimensions.includes("rotation") ? ["rotation_expression"] : []),
    ...(dimensions.includes("slide") ? ["slide_expression"] : []),
    '"CylindricalJointMotion"',
  ].join(", ");
  const operation =
    dimensions.length === 2
      ? "_cad_joint_motion_drive_cylindrical"
      : `_cad_joint_motion_drive_${dimensions[0]}`;
  const contextType =
    dimensions.length === 2
      ? "_CadJointMotionCombinedDriveContext"
      : dimensions[0] === "rotation"
        ? "_CadJointMotionRotationDriveContext"
        : "_CadJointMotionSlideDriveContext";
  return [
    "class _CadJointMotionTestDriveContext:",
    '    def __init__(self, source: "_CadJointMotionDriveContext") -> None:',
    "        self._source = source",
    "        self.design = self._source.design",
    "        self.root = self._source.root",
    "",
    "    def resolve(self, reference: object, /) -> object:",
    "        return self._source.resolve(reference)",
    "",
    "    def ref(self, entity: object, /) -> object:",
    "        return self._source.ref(entity)",
    ...converters,
    "",
    "def _cad_joint_motion_test_run(",
    `    source: "${contextType}",`,
    '    joint: "_CadJointMotionMutableJoint",',
    ...(parameters ? [`    ${parameters},`] : []),
    ") -> dict[str, object]:",
    `    return ${operation}(`,
    "        _CadJointMotionTestDriveContext(source),",
    "        joint,",
    `        ${callArguments},`,
    "    )",
    "",
  ].join("\n");
};

const runPrepared = (
  cases: readonly {
    code: string;
    rotation?: string;
    slide?: string;
    expectFailure?: boolean;
  }[]
) => {
  const result = spawnSync(
    process.env["PYTHON"] ?? "python3",
    [
      "-I",
      "-S",
      "-B",
      path.resolve("tests/fixtures/cad-joint-motion-test.py"),
      "--prepared",
    ],
    { encoding: "utf8", input: JSON.stringify(cases) }
  );
  assert.equal(result.status, 0, result.stderr);
  return JSON.parse(result.stdout) as Array<{
    result: Record<string, unknown> | null;
    error: string | null;
    rotationValue: number;
    slideValue: number;
    snapshotCount: number;
    events: unknown[];
  }>;
};

const admission = createPythonAdmission({
  typingRoot: path.resolve("runtime/python/typing"),
});

const assertProtocolOmitsObjectType = (
  code: string,
  protocolName: string
): void => {
  const marker = `class ${protocolName}(Protocol):`;
  const start = code.indexOf(marker);
  assert.notEqual(start, -1, marker);
  const candidates = [
    code.indexOf("\n    class ", start + marker.length),
    code.indexOf("\ndef ", start + marker.length),
  ].filter((index) => index >= 0);
  const end = candidates.length ? Math.min(...candidates) : code.length;
  assert.equal(
    code.slice(start, end).includes("objectType"),
    false,
    protocolName
  );
};

test("joint motion source semantics match the bounded historical inspect/drive contract", () => {
  const result = spawnSync(
    process.env["PYTHON"] ?? "python3",
    ["-I", "-S", "-B", path.resolve("tests/fixtures/cad-joint-motion-test.py")],
    { encoding: "utf8" }
  );
  assert.equal(result.status, 0, result.stderr);
});

test("observed rotation reads prepare only rotation value code", async () => {
  const code = prepare(cadJointMotionReadRoots(revolute, "rotation"));
  assert.match(code, /def _cad_joint_motion_read_target\(/);
  assert.match(code, /def _cad_joint_motion_read_rotation\(/);
  for (const unused of [
    "_cad_joint_motion_read_slide",
    "_cad_joint_motion_inspect_rotation",
    "_cad_joint_motion_inspect_slide",
    "_cad_joint_motion_mutable_target",
    "_cad_joint_motion_drive_rotation",
    "_cad_joint_motion_drive_slide",
    "_cad_joint_motion_capture_ready",
    "_CadJointMotionDriveContext",
    "_CadJointMotionSlideRead",
    "_CadJointMotionLimitRead",
    "_CadJointMotionItemCollection",
    "_CadJointMotionRotationInspect",
    "rotationLimits",
    "slideLimits",
    "import math",
    "import adsk.fusion",
  ]) {
    assert.equal(code.includes(unused), false, unused);
  }
  await admission.check(admission.prepare(code));
});

test("observed slide reads prepare only slide value code", async () => {
  const code = prepare(cadJointMotionReadRoots(slider, "slide"));
  assert.match(code, /def _cad_joint_motion_read_slide\(/);
  for (const unused of [
    "_cad_joint_motion_read_rotation",
    "_cad_joint_motion_inspect_rotation",
    "_cad_joint_motion_inspect_slide",
    "_cad_joint_motion_mutable_target",
    "_cad_joint_motion_drive_rotation",
    "_cad_joint_motion_drive_slide",
    "_cad_joint_motion_capture_ready",
    "_CadJointMotionRotationRead",
    "_CadJointMotionLimitRead",
    "_CadJointMotionItemCollection",
    "_CadJointMotionSlideInspect",
    "rotationLimits",
    "slideLimits",
    "import math",
    "import adsk.fusion",
  ]) {
    assert.equal(code.includes(unused), false, unused);
  }
  await admission.check(admission.prepare(code));
});

test("inspect plans include only observed dimensions and requested limit records", async () => {
  const rotation = prepare(cadJointMotionInspectRoots(revolute, ["rotation"]));
  assert.match(rotation, /def _cad_joint_motion_inspect_rotation\(/);
  assert.match(rotation, /def _cad_joint_motion_limit_record\(/);
  for (const unused of [
    "_cad_joint_motion_inspect_slide",
    "_cad_joint_motion_drive_rotation",
    "_cad_joint_motion_mutable_target",
    "_cad_joint_motion_capture_ready",
    "_CadJointMotionSlideRead",
    "_CadJointMotionSlideInspect",
    "_CadJointMotionSlideLimits",
    "_CadJointMotionDriveContext",
    "_CadJointMotionRotationRead",
    "import math",
    "import adsk.fusion",
  ]) {
    assert.equal(rotation.includes(unused), false, unused);
  }
  await admission.check(admission.prepare(rotation));

  const slide = prepare(cadJointMotionInspectRoots(slider, ["slide"]));
  assert.match(slide, /def _cad_joint_motion_inspect_slide\(/);
  assert.match(slide, /def _cad_joint_motion_limit_record\(/);
  for (const unused of [
    "_cad_joint_motion_inspect_rotation",
    "_cad_joint_motion_drive_slide",
    "_cad_joint_motion_mutable_target",
    "_cad_joint_motion_capture_ready",
    "_CadJointMotionRotationRead",
    "_CadJointMotionRotationInspect",
    "_CadJointMotionRotationDriveLimits",
    "_CadJointMotionDriveContext",
    "rotationValue",
    "rotationLimits",
    "import math",
    "import adsk.fusion",
  ]) {
    assert.equal(slide.includes(unused), false, unused);
  }
  await admission.check(admission.prepare(slide));

  const both = prepare(
    cadJointMotionInspectRoots(cylindrical, ["rotation", "slide"])
  );
  assert.match(both, /def _cad_joint_motion_inspect_rotation\(/);
  assert.match(both, /def _cad_joint_motion_inspect_slide\(/);
  assert.match(both, /def _cad_joint_motion_limit_record\(/);
  for (const unused of [
    "_cad_joint_motion_mutable_target",
    "_cad_joint_motion_drive_rotation",
    "_cad_joint_motion_drive_slide",
    "_cad_joint_motion_capture_ready",
    "_CadJointMotionDriveContext",
    "_CadJointMotionSlideRead",
    "_CadJointMotionSlideLimits",
    "import math",
  ]) {
    assert.equal(both.includes(unused), false, unused);
  }
  await admission.check(admission.prepare(both));
});

test("prepared single-axis drives emit only their converter and execute one capture", async () => {
  const rotation = prepare(
    cadJointMotionDriveRoots(cylindrical, "rotation"),
    () => driveWrapper(["rotation"])
  );
  assertProtocolOmitsObjectType(rotation, "_CadJointMotionRotationDrive");
  assert.match(rotation, /def _cad_joint_motion_drive_rotation\(/);
  assert.match(rotation, /def _cad_joint_motion_mutable_target\(/);
  assert.match(rotation, /def _cad_joint_motion_capture_ready\(/);
  assert.match(rotation, /def _cad_joint_motion_capture\(/);
  assert.match(rotation, /def angle\(/);
  for (const required of [
    "rotationLimits",
    "isMinimumValueEnabled",
    "isMaximumValueEnabled",
    "ctx.angle",
    "assemblyContext",
    "isReferencedComponent",
    "DesignTypes.ParametricDesignType",
    "hasPendingSnapshot",
    "timeline.markerPosition",
  ]) {
    assert.equal(rotation.includes(required), true, required);
  }
  for (const unused of [
    "_cad_joint_motion_drive_slide",
    "_cad_joint_motion_drive_cylindrical",
    "_cad_joint_motion_read_slide",
    "_cad_joint_motion_inspect_rotation",
    "slideLimits",
    "ctx.length",
    "def length(",
    "_CadJointMotionSlideDriveContext",
  ]) {
    assert.equal(rotation.includes(unused), false, unused);
  }
  const rotationPrepared = admission.prepare(rotation);
  await admission.check(rotationPrepared);

  const slide = prepare(cadJointMotionDriveRoots(cylindrical, "slide"), () =>
    driveWrapper(["slide"])
  );
  assertProtocolOmitsObjectType(slide, "_CadJointMotionSlideDrive");
  assert.match(slide, /def _cad_joint_motion_drive_slide\(/);
  assert.match(slide, /def length\(/);
  for (const required of [
    "slideLimits",
    "isMinimumValueEnabled",
    "isMaximumValueEnabled",
    "ctx.length",
    "assemblyContext",
    "isReferencedComponent",
    "DesignTypes.ParametricDesignType",
    "hasPendingSnapshot",
  ]) {
    assert.equal(slide.includes(required), true, required);
  }
  for (const unused of [
    "_cad_joint_motion_drive_rotation",
    "_cad_joint_motion_drive_cylindrical",
    "_cad_joint_motion_read_rotation",
    "_cad_joint_motion_inspect_slide",
    "rotationLimits",
    "rotationValue",
    "ctx.angle",
    "def angle(",
    "_CadJointMotionRotationDriveContext",
    "_CadJointMotionRotationRead",
    "_CadJointMotionRotationInspect",
    "_CadJointMotionRotationDriveLimits",
  ]) {
    assert.equal(slide.includes(unused), false, unused);
  }
  const slidePrepared = admission.prepare(slide);
  await admission.check(slidePrepared);

  const combined = prepare(
    cadJointMotionDriveRoots(cylindrical, ["rotation", "slide"]),
    () => driveWrapper(["rotation", "slide"])
  );
  assertProtocolOmitsObjectType(combined, "_CadJointMotionRotationDrive");
  assertProtocolOmitsObjectType(combined, "_CadJointMotionSlideDrive");
  assert.match(combined, /def _cad_joint_motion_drive_cylindrical\(/);
  assert.match(combined, /def _cad_joint_motion_drive_rotation_value\(/);
  assert.match(combined, /def _cad_joint_motion_drive_slide_value\(/);
  assert.match(combined, /def angle\(/);
  assert.match(combined, /def length\(/);
  for (const unused of [
    "def _cad_joint_motion_drive_rotation(",
    "def _cad_joint_motion_drive_slide(",
  ]) {
    assert.equal(combined.includes(unused), false, unused);
  }
  const combinedPrepared = admission.prepare(combined);
  await admission.check(combinedPrepared);

  const results = runPrepared([
    { code: rotation, rotation: "30 deg" },
    { code: slide, slide: "10 mm" },
    { code: combined, rotation: "45 deg", slide: "1 cm" },
    { code: combined, rotation: "0 deg", slide: "0 cm" },
    {
      code: combined,
      rotation: "60 deg",
      slide: "99 cm",
      expectFailure: true,
    },
  ]);
  assert.equal(results[0]?.snapshotCount, 1);
  assert.equal(results[0]?.rotationValue, Math.PI / 6);
  assert.equal(results[0]?.slideValue, 0);
  assert.equal(results[1]?.snapshotCount, 2);
  assert.equal(results[1]?.rotationValue, Math.PI / 6);
  assert.equal(results[1]?.slideValue, 1);
  assert.equal(results[2]?.snapshotCount, 3);
  assert.deepEqual(results[2]?.result?.["coordinateReadback"], {
    evaluated: {
      rotationValue: Math.PI / 4,
      slideValue: 1,
    },
    beforeCapture: {
      rotationValue: Math.PI / 4,
      slideValue: 1,
    },
  });
  assert.equal(results[2]?.rotationValue, Math.PI / 4);
  assert.equal(results[2]?.slideValue, 1);
  assert.deepEqual(results[2]?.events.slice(-4), [
    ["rotationValue", Math.PI / 4],
    ["slideValue", 1],
    "snapshot",
    "ref",
  ]);
  assert.equal(results[3]?.snapshotCount, 4);
  assert.equal(results[3]?.rotationValue, 0);
  assert.equal(results[3]?.slideValue, 0);
  assert.equal(results[4]?.error, "slide is outside joint limits");
  assert.equal(results[4]?.snapshotCount, 4);
  assert.equal(results[4]?.rotationValue, 0);
  assert.equal(results[4]?.slideValue, 0);
});

test("source selection fails closed for stale, unsupported, or inconsistent observations", () => {
  assert.deepEqual(cadJointMotionReadRoots(cylindrical, "rotation"), [
    "_cad_joint_motion_read_rotation",
  ]);
  assert.deepEqual(cadJointMotionDriveRoots(cylindrical, "slide"), [
    "_cad_joint_motion_drive_slide",
  ]);
  assert.deepEqual(
    cadJointMotionDriveRoots(cylindrical, ["rotation", "slide"]),
    ["_cad_joint_motion_drive_cylindrical"]
  );
  assert.deepEqual(
    cadJointMotionDriveRoots(cylindrical, ["slide", "rotation"]),
    ["_cad_joint_motion_drive_cylindrical"]
  );
  assert.throws(
    () => cadJointMotionDriveRoots(cylindrical, []),
    /at least one dimension/
  );
  assert.throws(
    () => cadJointMotionDriveRoots(cylindrical, ["rotation", "rotation"]),
    /dimensions must be unique/
  );
  assert.throws(
    () => cadJointMotionDriveRoots(revolute, ["rotation", "slide"]),
    /does not support slide/
  );
  assert.throws(
    () => cadJointMotionReadRoots(revolute, "slide"),
    /does not support slide/
  );
  assert.throws(
    () => cadJointMotionDriveRoots({ ...slider, slideLimits: false }, "slide"),
    /does not expose slide limits/
  );
  assert.throws(
    () =>
      cadJointMotionInspectRoots(
        { ...cylindrical, motionType: "UnexpectedJointMotion" },
        ["rotation"]
      ),
    /Unsupported joint motion/
  );
  assert.throws(
    () =>
      cadJointMotionReadRoots(
        { ...cylindrical, motionType: "RevoluteJointMotion" },
        "rotation"
      ),
    /Inconsistent RevoluteJointMotion observation exposes slide/
  );
  assert.throws(
    () =>
      cadJointMotionInspectRoots(
        { ...cylindrical, motionType: "toString" },
        []
      ),
    /Unsupported joint motion/
  );
});
