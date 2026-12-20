import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";
import type { JsonValue } from "../src/contracts";
import {
  createCadObservedBuildFence,
  createCadObservedJointInspectPlanner,
} from "../src/cad";
import { cadComponentSelectionPlan } from "../src/cad/methods/shared/component-selection";
import { cadReferenceQueryPlan } from "../src/cad/methods/shared/reference-query-plan";
import {
  cadObservedChildRequestId,
  type CadObservedRoot,
} from "../src/cad/observed-advance";
import type { CadObservedStep } from "../src/cad/observed-advance";
import type { DocumentPin } from "../src/contracts";
import { createPythonAdmission } from "../src/python";
import { preparePinnedPython } from "../src/runtime/python";

interface JointFixture {
  readonly name: string;
  readonly jointInput: Readonly<Record<string, unknown>>;
  readonly jointType: string;
  readonly motion: Readonly<Record<string, unknown>> & {
    readonly type: string;
  };
  readonly expected: Readonly<Record<string, unknown>>;
}

interface Oracle {
  readonly status: string;
  readonly provenance: string;
  readonly cases: readonly JointFixture[];
}

interface ActualMotionCase {
  readonly jointKey: string;
  readonly jointKind: string;
  readonly motionType: string;
  readonly actualInput: {
    readonly requestId: string;
    readonly operation: "joint.inspect";
    readonly data: JsonValue;
    readonly document: DocumentPin;
  };
  readonly observationShape: {
    readonly provenance: string;
    readonly motionType: string;
    readonly axes: readonly Readonly<Record<string, boolean>>[];
  };
  readonly actualMotion: Readonly<
    Record<
      string,
      { readonly valuePresent: boolean; readonly limitsPresent: boolean }
    >
  >;
}

interface ActualMotionOracle {
  readonly cases: readonly ActualMotionCase[];
}

const oracle = JSON.parse(
  readFileSync(
    path.resolve("tests/fixtures/joint-inspect-history.json"),
    "utf8"
  )
) as Oracle;

const actualMotionOracle = JSON.parse(
  readFileSync(
    path.resolve("tests/fixtures/joint-inspect-actual-motion-shapes.json"),
    "utf8"
  )
) as ActualMotionOracle;

const fixtureRunner = path.resolve("tests/fixtures/joint-inspect-observed.py");
const documentFor = (index: number, fixture: JointFixture): DocumentPin => ({
  name: fixture.name,
  creationId: `joint-inspect-observed-${index}`,
});

const rootFor = (index: number, fixture: JointFixture): CadObservedRoot => {
  const document = documentFor(index, fixture);
  return {
    clientId: "joint-inspect-observed-test",
    requestId: `joint-inspect-${index}`,
    buildId: "joint-inspect-build",
    input: {
      operation: "joint.inspect",
      document,
      data: {
        joint: {
          token: fixture.jointInput["token"] as string,
          kind: fixture.jointInput["kind"] as string,
        },
      },
    },
  };
};

const createPlanner = () =>
  createCadObservedJointInspectPlanner({
    sourceRoot: process.cwd(),
    build: createCadObservedBuildFence("joint-inspect-build"),
  });

const runPrepared = (
  fixture: JointFixture,
  root: CadObservedRoot,
  step: CadObservedStep,
  mode: "observation" | "execute"
): JsonValue => {
  const result = spawnSync(
    process.env["FMCAD_PYTHON"] ??
      process.env["REFERENCE_TEST_PYTHON"] ??
      process.env["PYTHON"] ??
      "python3",
    ["-I", "-S", "-B", fixtureRunner],
    {
      encoding: "utf8",
      input: JSON.stringify({
        case: fixture,
        document: root.input.document,
        code: step.prepared.request.code,
        mode,
      }),
    }
  );
  assert.equal(result.status, 0, result.stderr);
  return JSON.parse(result.stdout) as JsonValue;
};

const admission = createPythonAdmission({
  typingRoot: path.resolve("runtime/python/typing"),
});

const assertHostTypingStaysOffWire = (
  prepared: CadObservedStep["prepared"]
): void => {
  const { request } = prepared;
  const hostTyping = /\b(?:Protocol|TYPE_CHECKING)\b/;
  assert.doesNotMatch(request.code, hostTyping);
  const native = preparePinnedPython(
    request.code,
    request.document,
    request.resultMode,
    request.activateDocument,
    request.documentBinding,
    [],
    prepared.typeCheckPrelude
  );
  assert.doesNotMatch(native.code, hostTyping);
  assert.equal(native.sourceHash, prepared.sourceHash);
  assert.equal(
    native.wireHash,
    createHash("sha256").update(native.code).digest("hex")
  );
  if (prepared.typeCheckPrelude !== undefined)
    assert.match(prepared.typeCheckPrelude, hostTyping);
};

const checkPrepared = async (
  prepared: CadObservedStep["prepared"]
): ReturnType<typeof admission.check> => {
  assertHostTypingStaysOffWire(prepared);
  return admission.check(
    admission.prepare(
      prepared.typeCheckPrelude === undefined
        ? prepared.request.code
        : `${prepared.typeCheckPrelude}\n${prepared.request.code}`
    )
  );
};

const assertPayloadMinimum = (
  code: string,
  stage: "motionType" | "rotation" | "slide" | "execute",
  axes: readonly string[]
): void => {
  if (stage === "motionType") {
    assert.match(code, /def _joint_inspect_observe_motion_type\(/);
    for (const unnecessary of [
      "_joint_inspect_observe_rotation",
      "_joint_inspect_observe_slide",
      "_joint_inspect_describe",
      "_cad_basic_reference_ref_full",
      "_joint_inspect_rotation_capabilities",
      "_joint_inspect_slide_capabilities",
      "_cad_joint_motion_read_rotation",
      "_cad_joint_motion_read_slide",
      "_CadJointMotionRotationRead",
      "_CadJointMotionSlideRead",
      "_CadJointMotionRotationInspect",
      "_CadJointMotionSlideInspect",
      "_CadJointMotionDriveContext",
      "_CadJointMotionRotationDrive",
      "_CadJointMotionSlideDrive",
      "import math",
      "rotationValue",
      "slideValue",
      "rotationLimits",
      "slideLimits",
    ])
      assert.equal(code.includes(unnecessary), false, unnecessary);
    return;
  }
  if (stage === "rotation" || stage === "slide") {
    assert.match(
      code,
      new RegExp(`def _joint_inspect_observe_${stage}(?:_after_rotation)?\\(`)
    );
    for (const unnecessary of [
      "_joint_inspect_observe_motion_type",
      "_joint_inspect_base",
      "_joint_inspect_describe",
      "_cad_basic_reference_ref_full",
      "_cad_joint_motion_read_rotation",
      "_cad_joint_motion_read_slide",
      "_cad_joint_motion_limit_record",
      "_CadJointMotionRotationInspect",
      "_CadJointMotionSlideInspect",
      "_CadJointMotionDriveContext",
      "_CadJointMotionRotationDrive",
      "_CadJointMotionSlideDrive",
      "import math",
    ])
      assert.equal(code.includes(unnecessary), false, unnecessary);
    if (stage === "rotation") {
      assert.equal(code.includes('"slideValue"'), false);
      assert.equal(code.includes('"slideLimits"'), false);
    }
    return;
  }

  assert.match(code, /def _joint_inspect_base_resolved\(/);
  assert.equal(code.includes("def _joint_inspect_base("), false);
  assert.match(code, /def _joint_inspect_describe\(/);
  assert.match(code, /^\s{4}def ref\(/m);
  assert.equal(code.includes("_cad_joint_motion_inspect_rotation"), false);
  assert.equal(code.includes("_cad_joint_motion_inspect_slide"), false);
  for (const axis of ["rotation", "slide"]) {
    const supported = axes.includes(axis);
    assert.equal(
      code.includes(`def _joint_inspect_${axis}_capabilities(`),
      supported,
      `${axis} capability guard`
    );
    assert.equal(
      code.includes(`def _cad_joint_motion_read_${axis}(`),
      false,
      `${axis} value reader is not duplicated`
    );
    if (supported) {
      assert.match(
        code,
        new RegExp(
          `joint_inspect_result\\["${axis}Value"\\] = joint_inspect_${axis}\\.${axis}Value`
        )
      );
    }
  }
  assert.equal(
    code.includes('joint_inspect_result["limits"] = limits_result'),
    false
  );
  assert.equal(code.includes('"limits": {}'), true);
  if (axes.length === 0) assert.equal(code.includes("limits_result"), false);
};

const isRecord = (
  value: JsonValue | undefined
): value is { readonly [key: string]: JsonValue } =>
  value !== null && typeof value === "object" && !Array.isArray(value);

const assertTokenOnlyReferenceMinimum = (
  code: string,
  includeReferenceSerializer: boolean,
  requireTargetTypeGuard: boolean
): void => {
  const unnecessary = [
    "class CadContext:",
    "_cad_basic_reference_resolver",
    "basic_reference_serializer",
    "_joint_inspect_validate",
    /def _joint_inspect_resolve_token\(/,
    "_cad_basic_reference_scope",
    "_cad_basic_reference_input",
    "_cad_entity_proxy",
    "_cad_document_cast",
    "_cad_document_fusion",
    "_cad_document_design",
    "_cad_require_result",
    "_cad_owner",
    "_CAD_KINDS",
    "_cad_basic_reference_ref_full",
    "parentSketch",
    "_profile_selections",
    "BRepBody",
    "BRepFace",
    "ConstructionPlane",
    "ConstructionAxis",
    "ConstructionPoint",
    "track_reference_scope",
    "required_kind",
    "Reference kind conflicts with required kind",
    "isinstance(reference, dict)",
    'reference_object.get("kind")',
    "if reference_kind:",
    "_cad_basic_reference_token",
  ];
  if (!requireTargetTypeGuard)
    unnecessary.push("_cad_joint_motion_read_target");
  for (const excluded of unnecessary)
    if (typeof excluded === "string")
      assert.equal(code.includes(excluded), false, excluded);
    else assert.doesNotMatch(code, excluded);
  if (requireTargetTypeGuard)
    assert.match(code, /def _cad_joint_motion_read_target\(/);
  assert.match(code, /class _JointInspectTokenContext:/);
  assert.match(code, /def _joint_inspect_resolve_typed_joint_token\(/);
  assert.match(code, /findEntityByToken/);
  assert.match(code, /_cad_joint_motion_type_name\(entity\) == reference_kind/);
  assert.match(code, /_cad_unique\(/);
  assert.match(code, /ctx\.assert_identity\(\)/);
  assert.equal(
    code.includes("def _joint_inspect_reference_kind("),
    includeReferenceSerializer
  );
  assert.equal(
    code.includes("def _joint_inspect_reference_owner("),
    includeReferenceSerializer
  );
  assert.equal(
    code.includes("def _joint_inspect_reference("),
    includeReferenceSerializer
  );
  assert.equal(/^\s{4}def ref\(/m.test(code), includeReferenceSerializer);
  assert.equal(
    code.includes("self.root = design.rootComponent"),
    includeReferenceSerializer
  );
  assert.equal(
    code.match(/^from typing import cast(?:\s+as\s+\w+)?$/gm)?.length,
    1,
    "one typing.cast binding"
  );
  assert.equal(
    code.match(/^import adsk\.fusion(?:\s+as\s+\w+)?$/gm)?.length,
    1,
    "one adsk.fusion binding"
  );
};

test("joint.inspect preserves staged behavior in the historical offline simulation", async () => {
  assert.equal(oracle.status, "historical-offline-simulation-only");
  assert.match(oracle.provenance, /not live SDK readbacks/);
  for (const [fixtureIndex, fixture] of oracle.cases.entries()) {
    const root = rootFor(fixtureIndex, fixture);
    const planner = createPlanner();
    const observations: JsonValue[] = [];
    let step = planner.next(root, observations);
    const stages: string[] = [];

    while (step.kind === "observe") {
      const code = step.prepared.request.code;
      const stage =
        stages.length === 0
          ? "motionType"
          : code.includes("_joint_inspect_observe_rotation")
            ? "rotation"
            : "slide";
      stages.push(stage);
      assert.equal(
        step.prepared.request.requestId,
        cadObservedChildRequestId(root, stages.length - 1)
      );
      assert.deepEqual(step.prepared.request.document, root.input.document);
      assert.equal(step.prepared.request.resultMode, "none");
      assert.equal(step.prepared.request.activateDocument, false);
      assertPayloadMinimum(
        code,
        stage,
        fixture.motion["type"] === "RevoluteJointMotion"
          ? ["rotation"]
          : fixture.motion["type"] === "SliderJointMotion"
            ? ["slide"]
            : fixture.motion["type"] === "CylindricalJointMotion"
              ? ["rotation", "slide"]
              : []
      );
      assert.equal(/^\s{4}def ref\(/m.test(code), false);
      assert.match(code, /Pinned document target changed/);
      assert.match(code, /ctx\.assert_identity\(\)/);
      await checkPrepared(step.prepared);
      observations.push(runPrepared(fixture, root, step, "observation"));
      step = planner.next(root, observations);
    }

    assert.equal(step.kind, "execute");
    const axes =
      fixture.motion["type"] === "RevoluteJointMotion"
        ? ["rotation"]
        : fixture.motion["type"] === "SliderJointMotion"
          ? ["slide"]
          : fixture.motion["type"] === "CylindricalJointMotion"
            ? ["rotation", "slide"]
            : [];
    assertPayloadMinimum(step.prepared.request.code, "execute", axes);
    assert.equal(
      step.prepared.request.requestId,
      cadObservedChildRequestId(root, stages.length)
    );
    assert.deepEqual(step.prepared.request.document, root.input.document);
    assert.match(
      step.prepared.request.code,
      /Joint motion changed after observation/
    );
    if (axes.length) {
      assert.match(
        step.prepared.request.code,
        /Joint motion capabilities changed after observation/
      );
    }
    assert.equal(
      step.prepared.sourceHash,
      createHash("sha256").update(step.prepared.request.code).digest("hex")
    );
    await checkPrepared(step.prepared);
    const actual = runPrepared(fixture, root, step, "execute");
    assert.deepEqual(actual, { result: fixture.expected }, fixture.name);
  }
});

test("joint.inspect plans from the independently read actual joint inputs and derived motion shapes", async () => {
  for (const fixture of actualMotionOracle.cases) {
    assert.equal(fixture.actualInput.operation, "joint.inspect");
    assert.equal(
      fixture.observationShape.provenance,
      "derived from independently read raw SDK fields; not an observed joint.inspect response"
    );
    assert.equal(fixture.observationShape.motionType, fixture.motionType);
    for (const axisShape of fixture.observationShape.axes) {
      const dimension = Object.keys(axisShape)
        .find((key) => key.endsWith("Value"))
        ?.slice(0, -"Value".length);
      assert.ok(dimension);
      const actualAxis = fixture.actualMotion[dimension];
      assert.ok(actualAxis, fixture.jointKey);
      assert.equal(axisShape[`${dimension}Value`], actualAxis.valuePresent);
      assert.equal(axisShape[`${dimension}Limits`], actualAxis.limitsPresent);
    }

    const root: CadObservedRoot = {
      clientId: "joint-inspect-actual-readback-test",
      requestId: fixture.actualInput.requestId,
      buildId: "joint-inspect-build",
      input: fixture.actualInput,
    };
    const planner = createPlanner();
    const observations: JsonValue[] = [];
    let step = planner.next(root, observations);
    const observationValues: Readonly<Record<string, JsonValue>>[] = [
      { motionType: fixture.motionType },
      ...fixture.observationShape.axes,
    ];

    for (const [index, observation] of observationValues.entries()) {
      assert.equal(step.kind, "observe");
      const inputData = fixture.actualInput.data;
      const reference = isRecord(inputData) ? inputData["joint"] : undefined;
      if (
        isRecord(reference) &&
        typeof reference["token"] === "string" &&
        !Object.hasOwn(reference, "path") &&
        !Object.hasOwn(reference, "component") &&
        !Object.hasOwn(reference, "occurrence")
      ) {
        const requireTargetTypeGuard =
          reference["kind"] !== "Joint" && reference["kind"] !== "AsBuiltJoint";
        assertTokenOnlyReferenceMinimum(
          step.prepared.request.code,
          false,
          requireTargetTypeGuard
        );
      }
      assert.equal(
        step.prepared.request.requestId,
        cadObservedChildRequestId(root, index)
      );
      assert.deepEqual(step.prepared.request.document, root.input.document);
      assert.equal(
        step.prepared.sourceHash,
        createHash("sha256").update(step.prepared.request.code).digest("hex")
      );
      assert.ok(step.prepared.typeCheckPrelude, fixture.jointKey);
      await checkPrepared(step.prepared);
      observations.push({
        stdout: JSON.stringify({
          document: root.input.document,
          observation,
        }),
        stderr: "",
        returnValue: null,
      });
      step = planner.next(root, observations);
    }

    assert.equal(step.kind, "execute");
    const inputData = fixture.actualInput.data;
    const reference = isRecord(inputData) ? inputData["joint"] : undefined;
    if (
      isRecord(reference) &&
      typeof reference["token"] === "string" &&
      !Object.hasOwn(reference, "path") &&
      !Object.hasOwn(reference, "component") &&
      !Object.hasOwn(reference, "occurrence")
    ) {
      const requireTargetTypeGuard =
        reference["kind"] !== "Joint" && reference["kind"] !== "AsBuiltJoint";
      assertTokenOnlyReferenceMinimum(
        step.prepared.request.code,
        true,
        requireTargetTypeGuard
      );
    }
    assert.equal(
      step.prepared.request.requestId,
      cadObservedChildRequestId(root, observationValues.length)
    );
    assert.deepEqual(step.prepared.request.document, root.input.document);
    assert.equal(
      step.prepared.sourceHash,
      createHash("sha256").update(step.prepared.request.code).digest("hex")
    );
    assertPayloadMinimum(
      step.prepared.request.code,
      "execute",
      fixture.observationShape.axes.flatMap((axis) =>
        Object.keys(axis)
          .filter((key) => key.endsWith("Value"))
          .map((key) => key.slice(0, -"Value".length))
      )
    );
    assert.ok(step.prepared.typeCheckPrelude, fixture.jointKey);
    await checkPrepared(step.prepared);
  }
});

test("joint.inspect retains the target type guard for non-joint token profiles", async () => {
  const fixture = oracle.cases[0]!;
  const token = fixture.jointInput["token"] as string;
  const nonJointFixture: JointFixture = { ...fixture, jointType: "BRepBody" };
  const document: DocumentPin = {
    name: "joint.inspect non-joint token profile",
    creationId: "joint-inspect-non-joint-token",
  };
  const planner = createPlanner();

  for (const [index, reference] of [
    { token, kind: "BRepBody" },
    { token },
  ].entries()) {
    const root: CadObservedRoot = {
      clientId: "joint-inspect-observed-test",
      requestId: `non-joint-token-${index}`,
      buildId: "joint-inspect-build",
      input: {
        operation: "joint.inspect",
        document,
        data: { joint: reference },
      },
    };
    const step = planner.next(root, []);
    assert.equal(step.kind, "observe");
    const code = step.prepared.request.code;
    assert.match(code, /def _cad_joint_motion_read_target\(/);
    assert.match(
      code,
      /joint = _cad_joint_motion_read_target\(ctx, joint_ref\)/
    );
    await checkPrepared(step.prepared);

    const result = spawnSync(
      process.env["FMCAD_PYTHON"] ??
        process.env["REFERENCE_TEST_PYTHON"] ??
        process.env["PYTHON"] ??
        "python3",
      ["-I", "-S", "-B", fixtureRunner],
      {
        encoding: "utf8",
        input: JSON.stringify({
          case: nonJointFixture,
          document,
          code,
          mode: "observation",
        }),
      }
    );
    assert.notEqual(result.status, 0);
    assert.match(
      result.stderr,
      /joint must resolve to a Joint or AsBuiltJoint token reference/
    );
  }
});

test("joint.inspect resolves accepted aliases and nested query refs with raw-value guards", async () => {
  const document: DocumentPin = {
    name: "joint.inspect observed nested query",
    creationId: "joint-inspect-observed-query",
  };
  const root: CadObservedRoot = {
    clientId: "joint-inspect-observed-test",
    requestId: "nested-query",
    buildId: "joint-inspect-build",
    input: {
      operation: "joint.inspect",
      document,
      data: {
        joint: { name: "Hinge", kind: "Joint" },
      },
    },
  };
  const planner = createPlanner();
  const query = {
    kind: "body",
    filters: {
      adjacency: {
        kind: "body",
        refs: [{ name: "Neighbor", kind: "body" }],
      },
    },
  };
  const aliasObservation = (
    aliases: Readonly<Record<string, string | null>>
  ): JsonValue => ({
    stdout: JSON.stringify({
      version: 1,
      document,
      aliases,
    }),
    stderr: "",
    returnValue: null,
  });

  const first = planner.next(root, []);
  assert.equal(first.kind, "observe");
  assert.match(first.prepared.request.code, /cad\.alias\.observe|aliases =/);
  const acceptedFirst = aliasObservation({
    Hinge: JSON.stringify({ query }),
  });
  const second = planner.next(root, [acceptedFirst]);
  assert.equal(second.kind, "observe");
  assert.match(
    second.prepared.request.code,
    /_cad_alias_assert_current\(ctx\.root, "Hinge"/
  );
  const acceptedSecond = aliasObservation({ Neighbor: null });
  const motionType = planner.next(root, [acceptedFirst, acceptedSecond]);
  assert.equal(motionType.kind, "observe");
  assert.equal(
    motionType.prepared.request.requestId,
    cadObservedChildRequestId(root, 2)
  );
  const code = motionType.prepared.request.code;
  assert.match(code, /_cad_alias_assert_current\(ctx\.root, "Hinge"/);
  assert.match(code, /_cad_alias_assert_absent\(ctx\.root, "Neighbor"\)/);
  assert.match(code, /def _joint_inspect_resolve_query\(/);
  assert.match(code, /def _joint_inspect_query_joint_0_resolve_for_plan\(/);
  assert.match(code, /_reference_query_filter_adjacency_reasons/);
  assert.equal(code.includes("_cad_joint_motion_read_slide"), false);
  await checkPrepared(motionType.prepared);
});

test("joint.inspect prepares componentSelection query refs from canonical selector sources", async () => {
  const componentQuery = {
    kind: "component",
    filters: { name: "Base" },
    expect: 1,
  };
  const referencePlan = cadReferenceQueryPlan(componentQuery);
  assert.deepEqual(
    referencePlan.componentSelection,
    cadComponentSelectionPlan(componentQuery)
  );
  const document: DocumentPin = {
    name: "joint.inspect observed component query",
    creationId: "joint-inspect-observed-component-query",
  };
  const root: CadObservedRoot = {
    clientId: "joint-inspect-observed-test",
    requestId: "component-query",
    buildId: "joint-inspect-build",
    input: {
      operation: "joint.inspect",
      document,
      data: {
        joint: {
          token: "joint-revolute",
          kind: "Joint",
          component: { query: componentQuery },
        },
      },
    },
  };
  const planner = createPlanner();

  const step = planner.next(root, []);
  assert.equal(step.kind, "observe");
  assert.match(step.prepared.request.code, /_joint_inspect_query_joint_0/);
  for (const required of [
    "def _component_global_candidates(",
    "def _component_query_identity(",
    "def _joint_inspect_query_joint_0_query_for_plan(",
    "def _joint_inspect_query_joint_0_resolve_for_plan(",
    "def _entity_resolve_reference_impl(",
    "def _entity_name_filter(",
  ]) {
    assert.ok(step.prepared.request.code.includes(required), required);
  }
  for (const excluded of [
    "def _entity_query(",
    "def _entity_filters(",
    "def _entity_candidates(",
    "def _entity_reasons(",
    "def _component_instance_candidates(",
    "def _component_target_single_candidate(",
    "def _component_matches(",
    "def _entity_name_reasons(",
  ]) {
    assert.equal(
      step.prepared.request.code.includes(excluded),
      false,
      excluded
    );
  }
  await checkPrepared(step.prepared);

  const actual = runPrepared(oracle.cases[0]!, root, step, "observation");
  assert.ok(actual && typeof actual === "object" && !Array.isArray(actual));
  const stdout = (actual as Readonly<Record<string, JsonValue>>)["stdout"];
  assert.equal(typeof stdout, "string");
  assert.deepEqual(JSON.parse(stdout as string), {
    document,
    observation: { motionType: "RevoluteJointMotion" },
  });

  const spatialQuery = {
    kind: "component",
    filters: { position: ["0 cm", "0 cm", "0 cm"] },
    expect: 1,
  };
  const spatialRoot: CadObservedRoot = {
    ...root,
    requestId: "component-query-position",
    input: {
      ...root.input,
      data: {
        joint: {
          token: "joint-revolute",
          kind: "Joint",
          component: { query: spatialQuery },
        },
      },
    },
  };
  const spatialStep = planner.next(spatialRoot, []);
  assert.equal(spatialStep.kind, "observe");
  assert.match(
    spatialStep.prepared.request.code,
    /def _component_position_filter\(/
  );
  assert.match(
    spatialStep.prepared.request.code,
    /def _component_position_reasons\(/
  );
  assert.doesNotMatch(
    spatialStep.prepared.request.code,
    /def _component_bbox_filter\(/
  );
  assert.match(spatialStep.prepared.request.code, /ctx = _CadQueryContext\(/);
  assert.match(
    spatialStep.prepared.request.code,
    /def length\(self, expression: object\) -> float:/
  );
  assert.match(
    spatialStep.prepared.request.code,
    /def point\(self, coordinates: object\) -> 'adsk\.core\.Point3D':/
  );
  assert.doesNotMatch(
    spatialStep.prepared.request.code,
    /def angle\(self, expression: object\) -> float:/
  );
  await checkPrepared(spatialStep.prepared);
  const actualSpatial = runPrepared(
    oracle.cases[0]!,
    spatialRoot,
    spatialStep,
    "observation"
  );
  const actualSpatialRecord = actualSpatial as Readonly<
    Record<string, JsonValue>
  >;
  assert.equal(actualSpatialRecord["stderr"], "");
  assert.equal(actualSpatialRecord["returnValue"], null);
  assert.deepEqual(JSON.parse(String(actualSpatialRecord["stdout"])), {
    document,
    observation: { motionType: "RevoluteJointMotion" },
  });

  const surplusRoot: CadObservedRoot = {
    ...root,
    requestId: "component-query-surplus",
    input: {
      ...root.input,
      data: {
        joint: {
          token: "joint-revolute",
          kind: "Joint",
          component: {
            query: {
              ...componentQuery,
              filters: { name: "Base", surplus: true },
            },
          },
        },
      },
    },
  };
  const surplusStep = planner.next(surplusRoot, []);
  assert.equal(surplusStep.kind, "observe");
  assert.match(
    surplusStep.prepared.request.code,
    /unsupported = set\(filters\) - set\(\("name",\)\)/
  );
  const rejected = spawnSync(
    process.env["FMCAD_PYTHON"] ??
      process.env["REFERENCE_TEST_PYTHON"] ??
      process.env["PYTHON"] ??
      "python3",
    ["-I", "-S", "-B", fixtureRunner],
    {
      encoding: "utf8",
      input: JSON.stringify({
        case: oracle.cases[0],
        document,
        code: surplusStep.prepared.request.code,
        mode: "observation",
      }),
    }
  );
  assert.notEqual(rejected.status, 0);
  assert.match(rejected.stderr, /Unsupported geometry filters: surplus/);
});
