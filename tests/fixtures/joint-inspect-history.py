"""Pinned historical parity fixture for the joint.inspect handler."""

import contextlib
import copy
import io
import json
import runpy
import sys
import types
import unittest
from pathlib import Path
from types import SimpleNamespace


ROOT = Path(__file__).resolve().parents[2]
ORACLE = json.loads(
    (ROOT / "tests/fixtures/joint-inspect-history.json").read_text(
        encoding="utf-8"
    )
)

adsk = types.ModuleType("adsk")
fusion = types.ModuleType("adsk.fusion")
fusion.FeatureHealthStates = SimpleNamespace(HealthyFeatureHealthState=1)
adsk.fusion = fusion
sys.modules.update({"adsk": adsk, "adsk.fusion": fusion})

JOINT_MOTION = runpy.run_path(
    str(ROOT / "src/cad/methods/shared/joint-motion.py")
)
JOINT_INSPECT = runpy.run_path(str(ROOT / "src/cad/methods/joint-inspect.py"))
CANONICAL = runpy.run_path(
    str(ROOT / "tests/fixtures/joint-inspect-canonical.py")
)
JOINT_INSPECT["_joint_inspect_base"].__globals__.update(JOINT_MOTION)
JOINT_INSPECT["_joint_inspect_rotation_capabilities"].__globals__.update(
    JOINT_MOTION
)
JOINT_INSPECT["_joint_inspect_slide_capabilities"].__globals__.update(
    JOINT_MOTION
)


class Limits:
    def __init__(self, values):
        for key, value in values.items():
            setattr(self, key, value)


class Motion:
    def __init__(self, source):
        self.objectType = f"adsk::fusion::{source['type']}"
        for axis in ("rotation", "slide"):
            value_key = f"{axis}Value"
            limits_key = f"{axis}Limits"
            if value_key in source:
                setattr(self, value_key, source[value_key])
            if limits_key in source:
                setattr(self, limits_key, Limits(source[limits_key]))


class Joint:
    def __init__(self, case):
        self.objectType = f"adsk::fusion::{case['jointType']}"
        self.jointMotion = Motion(case["motion"])
        description = case["jointDescription"]
        for key in ("isValid", "isVisible", "isSolid", "isSuppressed"):
            if key in description:
                setattr(self, key, description[key])
        if "healthState" in description:
            self.healthState = description["healthState"]["value"]
        self.occurrenceOne = (
            object() if case["occurrenceOne"] is not None else None
        )
        self.occurrenceTwo = (
            object() if case["occurrenceTwo"] is not None else None
        )
        self.assemblyContext = (
            object() if case["assemblyContext"] is not None else None
        )


class Context:
    def __init__(self, case, joint):
        self.case = case
        self.joint = joint
        self.calls = []
        self.occurrences = {}
        if joint.occurrenceOne is not None:
            self.occurrences[id(joint.occurrenceOne)] = case["occurrenceOne"]
        if joint.occurrenceTwo is not None:
            self.occurrences[id(joint.occurrenceTwo)] = case["occurrenceTwo"]

    def resolve(self, reference):
        self.calls.append(("resolve", reference))
        if reference == self.case["jointInput"] or reference == "audit_joint":
            return self.joint
        raise ValueError("Reference did not resolve")

    def describe(self, entity):
        self.calls.append(("describe", entity))
        if entity is not self.joint:
            raise AssertionError("Only the selected joint may be described")
        return copy.deepcopy(self.case["jointDescription"])

    def ref(self, entity):
        self.calls.append(("ref", entity))
        if entity is self.joint:
            return copy.deepcopy(self.case["jointInput"])
        return copy.deepcopy(self.occurrences[id(entity)])


def run_prepared():
    request = json.loads(sys.stdin.read())
    case = request["case"]
    joint = Joint(case)
    ctx = Context(case, joint)
    before = motion_state(joint.jointMotion)
    namespace = {
        "__joint_inspect_context__": ctx,
    }
    output = io.StringIO()
    with contextlib.redirect_stdout(output):
        exec(compile(request["code"], "<joint-inspect-prepared>", "exec"), namespace)
    result = json.loads(output.getvalue())
    mode = request.get("mode", "inspect")
    if mode == "motionType":
        expected = {"motionType": case["motion"]["type"]}
    elif mode in ("rotation", "slide"):
        expected = {
            f"{mode}Value": hasattr(joint.jointMotion, f"{mode}Value"),
            f"{mode}Limits": hasattr(joint.jointMotion, f"{mode}Limits"),
        }
    elif mode == "inspect":
        expected = CANONICAL["_assembly_joint"](
            ctx, {"joint": case["jointInput"]}, "inspect"
        )
        if "expected" in case and expected != case["expected"]:
            raise AssertionError("Pinned canonical handler differs from golden result")
    else:
        raise AssertionError(f"Unknown prepared fixture mode: {mode}")
    if result != expected:
        raise AssertionError(
            "Prepared result differs from the pinned oracle: "
            + json.dumps(result, sort_keys=True)
        )
    if motion_state(joint.jointMotion) != before:
        raise AssertionError("Prepared joint.inspect mutated motion values or limits")
    print(json.dumps({"result": result}, allow_nan=False))


def observation_for(motion):
    return {
        "motionType": motion.objectType.split("::")[-1],
        "rotationValue": hasattr(motion, "rotationValue"),
        "slideValue": hasattr(motion, "slideValue"),
        "rotationLimits": hasattr(motion, "rotationLimits"),
        "slideLimits": hasattr(motion, "slideLimits"),
    }


def motion_state(motion):
    return {
        key: vars(value) if isinstance(value, Limits) else value
        for key, value in vars(motion).items()
    }


def inspect_case(case, reference=None):
    joint = Joint(case)
    ctx = Context(case, joint)
    source_state = motion_state(joint.jointMotion)
    joint_ref = case["jointInput"] if reference is None else reference
    observation = observation_for(joint.jointMotion)
    target, motion, result = JOINT_INSPECT["_joint_inspect_base"](
        ctx, joint_ref, observation["motionType"]
    )
    dimensions = {
        "RevoluteJointMotion": ("rotation",),
        "SliderJointMotion": ("slide",),
        "CylindricalJointMotion": ("rotation", "slide"),
        "RigidJointMotion": (),
    }[observation["motionType"]]
    for axis in dimensions:
        JOINT_INSPECT[f"_joint_inspect_{axis}_capabilities"](
            motion,
            observation[f"{axis}Value"],
            observation[f"{axis}Limits"],
        )
    for axis, units in (("rotation", "rad"), ("slide", "cm")):
        if observation[f"{axis}Limits"]:
            limits = getattr(motion, f"{axis}Limits")
            result["limits"][axis] = JOINT_MOTION[
                "_cad_joint_motion_limit_record"
            ](limits, units)
    result["units"] = "cm/rad"
    result["parametricExpressions"] = False
    result["scope"] = (
        "occurrence proxy"
        if joint.assemblyContext is not None
        else "native component definition; affects all instances"
    )
    for axis in dimensions:
        if observation[f"{axis}Value"]:
            result[f"{axis}Value"] = JOINT_MOTION[
                f"_cad_joint_motion_read_{axis}"
            ](ctx, joint_ref, observation["motionType"])
    if motion_state(motion) != source_state:
        raise AssertionError("joint.inspect changed motion values or limits")
    if target is not joint:
        raise AssertionError("joint.inspect returned a different target")
    return result, ctx


class JointInspectHistoricalParity(unittest.TestCase):
    def test_pinned_oracle_covers_joint_kinds_units_scope_and_null_occurrences(
        self,
    ):
        self.assertEqual(
            ORACLE["source"]["commit"],
            "d4d5b6d127a89b9b05b325f235b4a56e478176ab",
        )
        self.assertIn("CAD_HANDLERS['joint.inspect']", ORACLE["source"]["dispatch"])
        self.assertEqual(len(ORACLE["cases"]), 4)

        for case in ORACLE["cases"]:
            with self.subTest(case=case["name"]):
                result, ctx = inspect_case(case)
                calls = tuple(ctx.calls)
                historical_joint = Joint(case)
                historical_ctx = Context(case, historical_joint)
                historical = CANONICAL["_assembly_joint"](
                    historical_ctx,
                    {"joint": case["jointInput"]},
                    "inspect",
                )
                self.assertEqual(result, historical)
                self.assertEqual(result, case["expected"])
                self.assertEqual(sum(call[0] == "describe" for call in calls), 0)
                self.assertEqual(
                    sum(call[0] == "ref" and call[1] is ctx.joint for call in calls),
                    1,
                )
                self.assertEqual(
                    sum(call[0] == "ref" for call in calls),
                    1 + sum(
                        occurrence is not None
                        for occurrence in (
                            case["occurrenceOne"],
                            case["occurrenceTwo"],
                        )
                    ),
                )

    def test_validation_preserves_schema_and_field_error_order(self):
        case = ORACLE["cases"][0]
        joint = Joint(case)
        ctx = Context(case, joint)
        invalid_inputs = (
            ({"schemaVersion": True}, "GM04 schemaVersion must be 1"),
            (
                {"schemaVersion": 1, "joint": case["jointInput"]},
                "unsupported inputs",
            ),
            (
                {"joint": case["jointInput"], "extra": True},
                "unsupported inputs",
            ),
            ({}, "Missing inputs"),
        )
        for data, expected_error in invalid_inputs:
            with self.subTest(data=data):
                with self.assertRaises(ValueError) as historical_error:
                    CANONICAL["_assembly_joint"](ctx, data, "inspect")
                with self.assertRaises(ValueError) as migrated_error:
                    JOINT_INSPECT["_joint_inspect_validate"](data)
                self.assertEqual(str(migrated_error.exception), str(historical_error.exception))
                self.assertIn(expected_error, str(migrated_error.exception))

    def test_resolved_alias_reference_is_not_treated_as_a_display_name(self):
        case = ORACLE["cases"][0]
        result, ctx = inspect_case(case, "audit_joint")
        self.assertEqual(result, case["expected"])
        self.assertTrue(
            any(call == ("resolve", "audit_joint") for call in ctx.calls)
        )

        with self.assertRaisesRegex(ValueError, "did not resolve"):
            inspect_case(case, "Hinge")

    def test_target_kind_and_motion_observation_are_checked(self):
        case = ORACLE["cases"][0]
        joint = Joint(case)
        ctx = Context(case, joint)
        resolve_joint = ctx.resolve
        ctx.resolve = lambda reference: (
            SimpleNamespace(objectType="adsk::fusion::Component")
            if reference == {"token": "not-a-joint"}
            else resolve_joint(reference)
        )
        with self.assertRaisesRegex(ValueError, "Joint or AsBuiltJoint"):
            JOINT_INSPECT["_joint_inspect_base"](
                ctx, {"token": "not-a-joint"}, "RevoluteJointMotion"
            )

        with self.assertRaisesRegex(RuntimeError, "changed after observation"):
            JOINT_INSPECT["_joint_inspect_base"](
                ctx, case["jointInput"], "SliderJointMotion"
            )

    def test_value_without_limits_is_preserved(self):
        case = copy.deepcopy(ORACLE["cases"][0])
        case["motion"].pop("rotationLimits")
        result, ctx = inspect_case(case)
        expected = CANONICAL["_assembly_joint"](
            ctx, {"joint": case["jointInput"]}, "inspect"
        )
        self.assertEqual(result, expected)
        self.assertNotIn("rotation", result["limits"])
        self.assertEqual(result["rotationValue"], case["motion"]["rotationValue"])


if __name__ == "__main__" and "--prepared" in sys.argv:
    run_prepared()
elif __name__ == "__main__":
    unittest.main()
