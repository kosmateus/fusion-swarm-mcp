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

const prepare = (roots: readonly string[]) => {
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
        buildWrapper: () => "pass\n",
      },
    ],
  });
  return runtime.prepare({
    operation: "fixture.joint-motion",
    data: {},
    document: { name: "Owned", creationId: "offline-owned" },
  }).request.code;
};

const admission = createPythonAdmission({
  typingRoot: path.resolve("runtime/python/typing"),
});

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

test("drive plans retain dimension-specific limits, ownership, and snapshot guards", async () => {
  const rotation = prepare(cadJointMotionDriveRoots(revolute, "rotation"));
  assert.match(rotation, /def _cad_joint_motion_drive_rotation\(/);
  assert.match(rotation, /def _cad_joint_motion_mutable_target\(/);
  assert.match(rotation, /def _cad_joint_motion_capture_ready\(/);
  assert.match(rotation, /def _cad_joint_motion_capture\(/);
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
    "_cad_joint_motion_read_slide",
    "_cad_joint_motion_inspect_rotation",
    "slideLimits",
    "ctx.length",
    "def length(",
    "_CadJointMotionSlideDriveContext",
  ]) {
    assert.equal(rotation.includes(unused), false, unused);
  }
  await admission.check(admission.prepare(rotation));

  const slide = prepare(cadJointMotionDriveRoots(slider, "slide"));
  assert.match(slide, /def _cad_joint_motion_drive_slide\(/);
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
  await admission.check(admission.prepare(slide));
});

test("source selection fails closed for stale, unsupported, or inconsistent observations", () => {
  assert.deepEqual(cadJointMotionReadRoots(cylindrical, "rotation"), [
    "_cad_joint_motion_read_rotation",
  ]);
  assert.deepEqual(cadJointMotionDriveRoots(cylindrical, "slide"), [
    "_cad_joint_motion_drive_slide",
  ]);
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
