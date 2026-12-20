import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";
import { createCadRuntime } from "../src/cad";
import {
  cadJointMotionDefinitions,
  cadJointMotionReadRoots,
  cadJointMotionSources,
  cadJointMotionTypingSources,
  type CadJointMotionObservation,
} from "../src/cad/methods/shared/joint-motion";
import { cadEntityContextMethodProjection } from "../src/cad/methods/shared/entity-context";
import type { CadSourceDefinition, CadSourceReference } from "../src/cad/types";
import type { DocumentPin } from "../src/contracts";
import { createPythonAdmission } from "../src/python";

type JointDimension = "rotation" | "slide";

interface MotionFixture {
  readonly type: string;
  readonly rotationValue?: number;
  readonly slideValue?: number;
  readonly rotationLimits?: Readonly<Record<string, number | boolean>>;
  readonly slideLimits?: Readonly<Record<string, number | boolean>>;
}

interface JointFixture {
  readonly name: string;
  readonly jointInput: Readonly<Record<string, unknown>>;
  readonly jointType: string;
  readonly jointDescription: Readonly<Record<string, unknown>>;
  readonly motion: MotionFixture;
  readonly occurrenceOne: Readonly<Record<string, unknown>> | null;
  readonly occurrenceTwo: Readonly<Record<string, unknown>> | null;
  readonly assemblyContext: Readonly<Record<string, unknown>> | null;
  readonly expected: Readonly<Record<string, unknown>>;
}

interface OracleFixture {
  readonly cases: readonly JointFixture[];
}

const oracle = JSON.parse(
  readFileSync(
    path.resolve("tests/fixtures/joint-inspect-history.json"),
    "utf8"
  )
) as OracleFixture;

const document: DocumentPin = {
  name: "joint.inspect source-plan fixture",
  creationId: "joint-inspect-source-plan",
};

const definitions: readonly CadSourceDefinition[] = [
  {
    symbol: "_joint_inspect_validate",
    sourceId: "joint.inspect.validate",
    dependencies: [],
  },
  {
    symbol: "_joint_inspect_describe",
    sourceId: "joint.inspect.describe",
    dependencies: [{ symbol: "_cad_joint_motion_cast" }, { symbol: "adsk" }],
  },
  {
    symbol: "_joint_inspect_base",
    sourceId: "joint.inspect.base",
    dependencies: [
      { symbol: "_cad_joint_motion_read_target" },
      { symbol: "_cad_joint_motion_type_name" },
      { symbol: "_joint_inspect_describe" },
      { symbol: "_joint_inspect_base_resolved" },
    ],
  },
  {
    symbol: "_joint_inspect_base_resolved",
    sourceId: "joint.inspect.base-resolved",
    dependencies: [
      { symbol: "_cad_joint_motion_cast" },
      { symbol: "_cad_joint_motion_type_name" },
      { symbol: "_joint_inspect_describe" },
    ],
  },
  {
    symbol: "_joint_inspect_observe_motion_type",
    sourceId: "joint.inspect.observe-motion-type",
    dependencies: [{ symbol: "_cad_joint_motion_type_name" }],
  },
  {
    symbol: "_joint_inspect_observe_rotation",
    sourceId: "joint.inspect.observe-rotation",
    dependencies: [{ symbol: "_cad_joint_motion_type_name" }],
  },
  {
    symbol: "_joint_inspect_observe_slide",
    sourceId: "joint.inspect.observe-slide",
    dependencies: [{ symbol: "_cad_joint_motion_type_name" }],
  },
  {
    symbol: "_joint_inspect_rotation_capabilities",
    sourceId: "joint.inspect.rotation-capabilities",
    dependencies: [],
  },
  {
    symbol: "_joint_inspect_slide_capabilities",
    sourceId: "joint.inspect.slide-capabilities",
    dependencies: [],
  },
];

const sources: readonly CadSourceReference[] = [
  {
    id: "joint.inspect.validate",
    filename: "src/cad/methods/joint-inspect.py",
    symbol: "_joint_inspect_validate",
  },
  {
    id: "joint.inspect.describe",
    filename: "src/cad/methods/joint-inspect.py",
    symbol: "_joint_inspect_describe",
  },
  {
    id: "joint.inspect.base",
    filename: "src/cad/methods/joint-inspect.py",
    symbol: "_joint_inspect_base",
  },
  {
    id: "joint.inspect.base-resolved",
    filename: "src/cad/methods/joint-inspect.py",
    symbol: "_joint_inspect_base_resolved",
  },
  {
    id: "joint.inspect.observe-motion-type",
    filename: "src/cad/methods/joint-inspect.py",
    symbol: "_joint_inspect_observe_motion_type",
  },
  {
    id: "joint.inspect.observe-rotation",
    filename: "src/cad/methods/joint-inspect.py",
    symbol: "_joint_inspect_observe_rotation",
  },
  {
    id: "joint.inspect.observe-slide",
    filename: "src/cad/methods/joint-inspect.py",
    symbol: "_joint_inspect_observe_slide",
  },
  {
    id: "joint.inspect.rotation-capabilities",
    filename: "src/cad/methods/joint-inspect.py",
    symbol: "_joint_inspect_rotation_capabilities",
  },
  {
    id: "joint.inspect.slide-capabilities",
    filename: "src/cad/methods/joint-inspect.py",
    symbol: "_joint_inspect_slide_capabilities",
  },
];

const methodTypingSources: readonly CadSourceReference[] = [
  {
    id: "joint.inspect.type.protocol",
    filename: "src/cad/methods/joint-inspect.py",
    symbol: "Protocol",
    importName: "typing.Protocol",
    typeOnly: true,
  },
  {
    id: "joint.inspect.type.context",
    filename: "src/cad/methods/joint-inspect.py",
    symbol: "_CadJointInspectContext",
    typeOnly: true,
  },
  {
    id: "joint.inspect.type.joint",
    filename: "src/cad/methods/joint-inspect.py",
    symbol: "_CadJointInspectJoint",
    typeOnly: true,
  },
  {
    id: "joint.inspect.type.rotation-limits",
    filename: "src/cad/methods/joint-inspect.py",
    symbol: "_CadJointInspectRotationLimits",
    typeOnly: true,
  },
  {
    id: "joint.inspect.type.slide-limits",
    filename: "src/cad/methods/joint-inspect.py",
    symbol: "_CadJointInspectSlideLimits",
    typeOnly: true,
  },
];

const neededJointMotionTypes = new Set([
  "Protocol",
  "_CadJointMotionLimitRead",
  "_CadJointMotionReadContext",
  "_CadJointMotionReadJoint",
  "_CadJointMotionRotationRead",
  "_CadJointMotionSlideRead",
]);

const jointMotionTypingSources = cadJointMotionTypingSources.filter(
  ({ symbol }) => neededJointMotionTypes.has(symbol)
);

const dimensionsByMotionType: Readonly<
  Record<string, readonly JointDimension[]>
> = {
  RevoluteJointMotion: ["rotation"],
  SliderJointMotion: ["slide"],
  CylindricalJointMotion: ["rotation", "slide"],
  RigidJointMotion: [],
};

const observationFor = (motion: MotionFixture): CadJointMotionObservation => ({
  motionType: motion.type,
  rotationValue: Object.hasOwn(motion, "rotationValue"),
  slideValue: Object.hasOwn(motion, "slideValue"),
  rotationLimits: Object.hasOwn(motion, "rotationLimits"),
  slideLimits: Object.hasOwn(motion, "slideLimits"),
});

const supportedAxes = (
  observation: CadJointMotionObservation
): readonly JointDimension[] => {
  const dimensions = dimensionsByMotionType[observation.motionType];
  assert.ok(dimensions, `unsupported motion type ${observation.motionType}`);
  return dimensions;
};

const valuesOnly = (
  observation: CadJointMotionObservation
): readonly JointDimension[] =>
  supportedAxes(observation).filter(
    (axis) => observation[`${axis}Value`] && !observation[`${axis}Limits`]
  );

const limitOnly = (
  observation: CadJointMotionObservation
): readonly JointDimension[] =>
  supportedAxes(observation).filter(
    (axis) => !observation[`${axis}Value`] && observation[`${axis}Limits`]
  );

const withLimits = (
  observation: CadJointMotionObservation
): readonly JointDimension[] =>
  supportedAxes(observation).filter((axis) => observation[`${axis}Limits`]);

const withValues = (
  observation: CadJointMotionObservation
): readonly JointDimension[] =>
  supportedAxes(observation).filter((axis) => observation[`${axis}Value`]);

const capabilitySymbols: Readonly<Record<JointDimension, string>> = {
  rotation: "_joint_inspect_rotation_capabilities",
  slide: "_joint_inspect_slide_capabilities",
};

const buildWrapper = (
  fixture: JointFixture,
  observation: CadJointMotionObservation
): string => {
  const axes = supportedAxes(observation);
  const lines = [
    "import json",
    'ctx = _cad_joint_motion_cast("_CadJointInspectContext", globals()["__joint_inspect_context__"])',
    `data: dict[str, object] = ${JSON.stringify({ joint: fixture.jointInput })}`,
    "joint_ref = _joint_inspect_validate(data)",
    `expected_motion_type = ${JSON.stringify(observation.motionType)}`,
    "joint, motion, joint_inspect_result = _joint_inspect_base(",
    "    ctx, joint_ref, expected_motion_type",
    ")",
    ...axes.map(
      (axis) =>
        `${capabilitySymbols[axis]}(motion, ${observation[`${axis}Value`] ? "True" : "False"}, ${observation[`${axis}Limits`] ? "True" : "False"})`
    ),
    "limits_result: dict[str, dict[str, float | bool | str]] = {}",
    'joint_inspect_result["limits"] = limits_result',
    ...withLimits(observation).map((axis) => {
      const units = axis === "rotation" ? "rad" : "cm";
      const property = axis === "rotation" ? "RotationLimits" : "SlideLimits";
      const limits = axis === "rotation" ? "rotationLimits" : "slideLimits";
      return `joint_inspect_limit_${axis} = _cad_joint_motion_cast("_CadJointInspect${property}", motion).${limits}\nlimits_result[${JSON.stringify(axis)}] = _cad_joint_motion_limit_record(joint_inspect_limit_${axis}, ${JSON.stringify(units)})`;
    }),
    'joint_inspect_result["units"] = "cm/rad"',
    'joint_inspect_result["parametricExpressions"] = False',
    'joint_inspect_result["scope"] = "occurrence proxy" if getattr(joint, "assemblyContext", None) is not None else "native component definition; affects all instances"',
    ...withValues(observation).map((axis) => {
      const value = `_cad_joint_motion_read_${axis}(ctx, joint_ref, expected_motion_type)`;
      return `joint_inspect_result[${JSON.stringify(`${axis}Value`)}] = ${value}`;
    }),
    "print(json.dumps(joint_inspect_result, allow_nan=False))",
    "",
  ];
  return lines.join("\n");
};

const observationTypingSymbols = new Set([
  "Protocol",
  "_CadJointMotionReadContext",
  "_CadJointMotionReadJoint",
]);

const observationTypingSources = cadJointMotionTypingSources.filter(
  ({ symbol }) => observationTypingSymbols.has(symbol)
);

const createObservationPrepared = (
  fixture: JointFixture,
  stage: "motionType" | JointDimension,
  expectedMotionType?: string
) => {
  const symbol =
    stage === "motionType"
      ? "_joint_inspect_observe_motion_type"
      : `_joint_inspect_observe_${stage}`;
  const wrapper = [
    "import json",
    'ctx = _cad_joint_motion_cast("_CadJointMotionReadContext", globals()["__joint_inspect_context__"])',
    `data: dict[str, object] = ${JSON.stringify({ joint: fixture.jointInput })}`,
    "joint_ref = _joint_inspect_validate(data)",
    "joint = _cad_joint_motion_read_target(ctx, joint_ref)",
    ...(stage === "motionType"
      ? [`result = {"motionType": ${symbol}(joint)}`]
      : [`result = ${symbol}(joint, ${JSON.stringify(expectedMotionType)})`]),
    "print(json.dumps(result, allow_nan=False))",
    "",
  ].join("\n");
  const method = {
    operation: "fixture.joint.inspect.observe",
    resultMode: "none" as const,
    activateDocument: false,
    roots: ["_joint_inspect_validate", "_cad_joint_motion_read_target", symbol],
    conditions: {},
    definitions: [...cadJointMotionDefinitions, ...definitions],
    sources: [...cadJointMotionSources, ...sources],
    typingSources: observationTypingSources,
    buildWrapper: () => wrapper,
  };
  const runtime = createCadRuntime({
    sourceRoot: process.cwd(),
    methods: [method],
  });
  return runtime.prepare({
    operation: method.operation,
    data: {},
    document,
  });
};

const createPrepared = (
  fixture: JointFixture,
  extraRoots: readonly string[] = []
) => {
  const observation = observationFor(fixture.motion);
  const axes = supportedAxes(observation);
  const contextTypeCheckSources = cadEntityContextMethodProjection([
    "resolve",
    "ref",
  ]).typeCheckSources;
  const method = {
    operation: "fixture.joint.inspect",
    resultMode: "none" as const,
    activateDocument: false,
    roots: [
      "_joint_inspect_validate",
      "_joint_inspect_base",
      ...axes.map((axis) => capabilitySymbols[axis]),
      ...withValues(observation).flatMap((axis) =>
        cadJointMotionReadRoots(observation, axis)
      ),
      ...(withLimits(observation).length > 0
        ? ["_cad_joint_motion_limit_record"]
        : []),
      ...extraRoots,
    ],
    conditions: {},
    definitions: [...cadJointMotionDefinitions, ...definitions],
    sources: [...cadJointMotionSources, ...sources],
    typingSources: [
      ...jointMotionTypingSources,
      ...methodTypingSources
        .filter(
          ({ symbol }) =>
            !symbol.endsWith("RotationLimits") ||
            withLimits(observation).includes("rotation")
        )
        .filter(
          ({ symbol }) =>
            !symbol.endsWith("SlideLimits") ||
            withLimits(observation).includes("slide")
        ),
    ],
    typeCheckSources: contextTypeCheckSources,
    buildWrapper: () => buildWrapper(fixture, observation),
  };
  const runtime = createCadRuntime({
    sourceRoot: process.cwd(),
    methods: [method],
  });
  return runtime.prepare({
    operation: method.operation,
    data: {},
    document,
  });
};

const runPrepared = (
  fixture: JointFixture,
  code: string,
  mode: "inspect" | "motionType" | JointDimension = "inspect",
  axis?: JointDimension
): Record<string, unknown> => {
  const result = spawnSync(
    process.env["FMCAD_PYTHON"] ??
      process.env["REFERENCE_TEST_PYTHON"] ??
      process.env["PYTHON"] ??
      "python3",
    [
      "-I",
      "-S",
      "-B",
      path.resolve("tests/fixtures/joint-inspect-history.py"),
      "--prepared",
    ],
    {
      encoding: "utf8",
      input: JSON.stringify({
        case: fixture,
        code,
        mode,
        ...(axis ? { axis } : {}),
      }),
    }
  );
  assert.equal(result.status, 0, result.stderr);
  return JSON.parse(result.stdout) as Record<string, unknown>;
};

const assertAxesOnly = (
  code: string,
  observation: CadJointMotionObservation
): void => {
  for (const axis of supportedAxes(observation)) {
    assert.equal(
      code.includes(`def ${capabilitySymbols[axis]}(`),
      true,
      `${axis} capability guard`
    );
    assert.equal(
      code.includes(`def _cad_joint_motion_read_${axis}(`),
      observation[`${axis}Value`],
      `${axis} value reader`
    );
  }
  for (const axis of ["rotation", "slide"] as const) {
    if (!supportedAxes(observation).includes(axis)) {
      assert.equal(code.includes(axis), false, `${axis} dimension`);
    }
  }
  for (const unnecessary of [
    "_cad_joint_motion_inspect_rotation",
    "_cad_joint_motion_inspect_slide",
    "_cad_joint_motion_mutable_target",
    "_cad_joint_motion_drive_rotation",
    "_cad_joint_motion_drive_slide",
    "_cad_joint_motion_capture_ready",
    "_CadJointMotionDriveContext",
    "_CadJointMotionRotationInspect",
    "_CadJointMotionSlideInspect",
    "import math",
  ]) {
    assert.equal(code.includes(unnecessary), false, unnecessary);
  }
};

const admission = createPythonAdmission({
  typingRoot: path.resolve("runtime/python/typing"),
});

test("joint.inspect motion and axis observations prepare staged minimum payloads", async () => {
  for (const fixture of oracle.cases) {
    const motionTypePlan = createObservationPrepared(fixture, "motionType");
    const motionTypeCode = motionTypePlan.request.code;
    assert.match(motionTypeCode, /def _joint_inspect_observe_motion_type\(/);
    for (const unnecessary of [
      "_joint_inspect_observe_rotation",
      "_joint_inspect_observe_slide",
      "rotationValue",
      "slideValue",
      "rotationLimits",
      "slideLimits",
      "_cad_joint_motion_inspect_rotation",
      "_cad_joint_motion_inspect_slide",
      ".describe(",
      ".ref(",
      "import adsk.fusion",
    ]) {
      assert.equal(motionTypeCode.includes(unnecessary), false, unnecessary);
    }
    await admission.check(admission.prepare(motionTypeCode));
    assert.deepEqual(runPrepared(fixture, motionTypeCode, "motionType"), {
      result: { motionType: fixture.motion.type },
    });

    for (const axis of dimensionsByMotionType[fixture.motion.type] ?? []) {
      const capabilityPlan = createObservationPrepared(
        fixture,
        axis,
        fixture.motion.type
      );
      const capabilityCode = capabilityPlan.request.code;
      assert.match(
        capabilityCode,
        new RegExp(`def _joint_inspect_observe_${axis}\\(`)
      );
      const other = axis === "rotation" ? "slide" : "rotation";
      for (const unnecessary of [
        `_joint_inspect_observe_${other}`,
        `"${other}Value"`,
        `"${other}Limits"`,
        "_joint_inspect_observe_motion_type",
        "_cad_joint_motion_inspect_rotation",
        "_cad_joint_motion_inspect_slide",
        ".describe(",
        ".ref(",
      ]) {
        assert.equal(capabilityCode.includes(unnecessary), false, unnecessary);
      }
      await admission.check(admission.prepare(capabilityCode));
      const observed = observationFor(fixture.motion);
      assert.deepEqual(runPrepared(fixture, capabilityCode, axis, axis), {
        result: {
          [`${axis}Value`]: observed[`${axis}Value`],
          [`${axis}Limits`]: observed[`${axis}Limits`],
        },
      });
    }
  }
});

test("prepared joint.inspect payload matches the pinned result for each motion type", async () => {
  for (const fixture of oracle.cases) {
    const prepared = createPrepared(fixture);
    const observation = observationFor(fixture.motion);
    assertAxesOnly(prepared.request.code, observation);
    const admitted = admission.prepare(prepared.request.code);
    try {
      await admission.check(admitted);
    } catch (error) {
      throw new Error(
        JSON.stringify(
          (error as { pythonCheck?: unknown }).pythonCheck,
          null,
          2
        ),
        { cause: error }
      );
    }
    assert.deepEqual(runPrepared(fixture, prepared.request.code), {
      result: fixture.expected,
    });
  }
});

test("payload planning preserves independent value and limit capabilities", async () => {
  const cylindrical = oracle.cases.find(
    ({ motion }) => motion.type === "CylindricalJointMotion"
  );
  assert.ok(cylindrical);
  const valueOnly: JointFixture = {
    ...cylindrical,
    name: "cylindrical with rotation value but no rotation limits",
    motion: {
      type: cylindrical.motion.type,
      ...(cylindrical.motion.rotationValue === undefined
        ? {}
        : { rotationValue: cylindrical.motion.rotationValue }),
      ...(cylindrical.motion.slideValue === undefined
        ? {}
        : { slideValue: cylindrical.motion.slideValue }),
      ...(cylindrical.motion.slideLimits === undefined
        ? {}
        : { slideLimits: cylindrical.motion.slideLimits }),
    },
    expected: {
      ...cylindrical.expected,
      limits: {
        slide: (cylindrical.expected["limits"] as Record<string, unknown>)[
          "slide"
        ],
      },
    },
  };
  const observation = observationFor(valueOnly.motion);
  assert.deepEqual(valuesOnly(observation), ["rotation"]);
  assert.deepEqual(limitOnly(observation), []);
  assert.deepEqual(withValues(observation), ["rotation", "slide"]);
  assert.deepEqual(withLimits(observation), ["slide"]);

  const prepared = createPrepared(valueOnly);
  assertAxesOnly(prepared.request.code, observation);
  await admission.check(admission.prepare(prepared.request.code));
  assert.deepEqual(runPrepared(valueOnly, prepared.request.code), {
    result: valueOnly.expected,
  });

  const revolute = oracle.cases.find(
    ({ motion }) => motion.type === "RevoluteJointMotion"
  );
  assert.ok(revolute);
  const limitsOnly: JointFixture = {
    ...revolute,
    name: "revolute with limits but no coordinate value",
    motion: {
      type: revolute.motion.type,
      ...(revolute.motion.rotationLimits === undefined
        ? {}
        : { rotationLimits: revolute.motion.rotationLimits }),
    },
    expected: Object.fromEntries(
      Object.entries(revolute.expected).filter(
        ([key]) => key !== "rotationValue"
      )
    ),
  };
  const limitsOnlyObservation = observationFor(limitsOnly.motion);
  const limitsOnlyPrepared = createPrepared(limitsOnly);
  assertAxesOnly(limitsOnlyPrepared.request.code, limitsOnlyObservation);
  await admission.check(admission.prepare(limitsOnlyPrepared.request.code));
  assert.deepEqual(runPrepared(limitsOnly, limitsOnlyPrepared.request.code), {
    result: limitsOnly.expected,
  });
});

test("per-input payload minimum tests detect an unrelated motion helper", () => {
  const revolute = oracle.cases.find(
    ({ motion }) => motion.type === "RevoluteJointMotion"
  );
  assert.ok(revolute);
  const mutated = createPrepared(revolute, ["_cad_joint_motion_read_slide"]);
  assert.throws(
    () => assertAxesOnly(mutated.request.code, observationFor(revolute.motion)),
    /slide dimension/
  );
});
