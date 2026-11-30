"""Offline parity fixtures for the internal joint motion sources."""

import math
import json
import sys
import types
import unittest
from pathlib import Path
from types import SimpleNamespace


ROOT = Path(__file__).resolve().parents[2]
SOURCE = ROOT / "src/cad/methods/shared/joint-motion.py"


def cast(_type, value):
    return value


class Limits:
    def __init__(
        self,
        minimum=-math.pi,
        maximum=math.pi,
        *,
        minimum_enabled=True,
        maximum_enabled=True,
        rest=0.0,
        rest_enabled=False,
    ):
        self.minimumValue = minimum
        self.maximumValue = maximum
        self.restValue = rest
        self.isMinimumValueEnabled = minimum_enabled
        self.isMaximumValueEnabled = maximum_enabled
        self.isRestValueEnabled = rest_enabled


class Motion:
    def __init__(self, kind, ctx=None):
        self.objectType = f"adsk::fusion::{kind}"
        self._ctx = ctx
        self._rotation = 0.0
        self._slide = 0.0
        self.rotationLimits = Limits()
        self.slideLimits = Limits(minimum=0.0, maximum=2.0)

    @property
    def rotationValue(self):
        return self._rotation

    @rotationValue.setter
    def rotationValue(self, value):
        self._rotation = value
        if self._ctx is not None:
            self._ctx.design.snapshots.hasPendingSnapshot = True
            self._ctx.events.append(("rotationValue", value))

    @property
    def slideValue(self):
        return self._slide

    @slideValue.setter
    def slideValue(self, value):
        self._slide = value
        if self._ctx is not None:
            self._ctx.design.snapshots.hasPendingSnapshot = True
            self._ctx.events.append(("slideValue", value))


class Joint:
    def __init__(self, kind, motion, owner):
        self.objectType = f"adsk::fusion::{kind}"
        self.jointMotion = motion
        self.parentComponent = owner
        self.nativeObject = None
        self.assemblyContext = None


class Collection:
    def __init__(self, *items):
        self.items = list(items)

    @property
    def count(self):
        return len(self.items)

    def item(self, index):
        return self.items[index]


class Snapshots:
    def __init__(self, events):
        self.hasPendingSnapshot = False
        self.events = events
        self.result = object()

    def add(self):
        self.events.append("snapshot")
        self.hasPendingSnapshot = False
        return self.result


class Context:
    def __init__(self, *, design_type=7):
        self.events = []
        self.owner = object()
        self.design = SimpleNamespace(
            designType=design_type,
            timeline=SimpleNamespace(markerPosition=3, count=3),
            snapshots=Snapshots(self.events),
            allComponents=Collection(self.owner),
        )
        self.root = SimpleNamespace(
            allOccurrences=Collection(
                SimpleNamespace(component=self.owner, isReferencedComponent=False)
            )
        )

    def resolve(self, reference):
        return reference

    def angle(self, expression):
        if isinstance(expression, str) and expression.endswith(" deg"):
            return math.radians(float(expression[:-4]))
        if isinstance(expression, str) and expression.endswith(" rad"):
            return float(expression[:-4])
        raise ValueError("expected an angle")

    def length(self, expression):
        if isinstance(expression, str) and expression.endswith(" mm"):
            return float(expression[:-3]) / 10
        if isinstance(expression, str) and expression.endswith(" cm"):
            return float(expression[:-3])
        raise ValueError("expected a length")

    def ref(self, entity):
        self.events.append("ref")
        return "snapshot-ref"


MODULE = {
    "_cad_joint_motion_cast": cast,
    "adsk": SimpleNamespace(
        fusion=SimpleNamespace(
            DesignTypes=SimpleNamespace(ParametricDesignType=7)
        )
    ),
    "math": math,
}
source = SOURCE.read_text().split("\n\n", 1)[1]
exec(compile(source, str(SOURCE), "exec"), MODULE)


class JointMotionSourceTests(unittest.TestCase):
    def setUp(self):
        self.ctx = Context()
        self.rotation = Motion("RevoluteJointMotion", self.ctx)
        self.slide = Motion("SliderJointMotion", self.ctx)
        self.cylindrical = Motion("CylindricalJointMotion", self.ctx)
        self.revolute_joint = Joint(
            "Joint", self.rotation, self.ctx.owner
        )
        self.slider_joint = Joint(
            "AsBuiltJoint", self.slide, self.ctx.owner
        )
        self.cylindrical_joint = Joint(
            "Joint", self.cylindrical, self.ctx.owner
        )

    def test_read_value_and_inspect_limits_use_fusion_internal_units(self):
        self.rotation.rotationLimits = Limits(
            minimum=-math.pi / 2,
            maximum=math.pi / 2,
            rest=0.25,
            rest_enabled=True,
        )
        self.rotation.rotationValue = 0.5
        read = MODULE["_cad_joint_motion_read_rotation"](
            self.ctx, self.revolute_joint, "RevoluteJointMotion"
        )
        self.assertEqual(read, 0.5)
        inspected = MODULE["_cad_joint_motion_inspect_rotation"](
            self.ctx, self.revolute_joint, "RevoluteJointMotion"
        )
        self.assertEqual(inspected["rotationValue"], 0.5)
        self.assertEqual(
            inspected["limits"]["rotation"],
            {
                "minimumValue": -math.pi / 2,
                "maximumValue": math.pi / 2,
                "restValue": 0.25,
                "isMinimumValueEnabled": True,
                "isMaximumValueEnabled": True,
                "isRestValueEnabled": True,
                "units": "rad",
            },
        )
        self.assertEqual(
            MODULE["_cad_joint_motion_inspect_slide"](
                self.ctx, self.slider_joint, "SliderJointMotion"
            )["limits"]["slide"]["units"],
            "cm",
        )

    def test_drive_converts_units_checks_limits_and_captures_after_mutation(self):
        self.rotation.rotationLimits = Limits(
            minimum=-math.pi / 2, maximum=math.pi / 2
        )
        result = MODULE["_cad_joint_motion_drive_rotation"](
            self.ctx,
            self.revolute_joint,
            "90 deg",
            "RevoluteJointMotion",
        )
        self.assertAlmostEqual(result["rotationValue"], math.pi / 2)
        self.assertEqual(
            result["coordinateReadback"],
            {
                "evaluated": {"rotationValue": math.pi / 2},
                "beforeCapture": {"rotationValue": math.pi / 2},
            },
        )
        self.assertEqual(result["snapshot"], "snapshot-ref")
        self.assertEqual(
            self.ctx.events,
            [("rotationValue", math.pi / 2), "snapshot", "ref"],
        )

        self.ctx.events.clear()
        result = MODULE["_cad_joint_motion_drive_slide"](
            self.ctx, self.slider_joint, "10 mm", "SliderJointMotion"
        )
        self.assertEqual(result["slideValue"], 1.0)
        self.assertEqual(
            self.ctx.events,
            [("slideValue", 1.0), "snapshot", "ref"],
        )

    def test_combined_drive_prevalidates_both_axes_and_captures_once(self):
        result = MODULE["_cad_joint_motion_drive_cylindrical"](
            self.ctx,
            self.cylindrical_joint,
            "45 deg",
            "1 cm",
            "CylindricalJointMotion",
        )
        self.assertAlmostEqual(result["rotationValue"], math.pi / 4)
        self.assertEqual(result["slideValue"], 1.0)
        self.assertEqual(
            result["coordinateReadback"],
            {
                "evaluated": {
                    "rotationValue": math.pi / 4,
                    "slideValue": 1.0,
                },
                "beforeCapture": {
                    "rotationValue": math.pi / 4,
                    "slideValue": 1.0,
                },
            },
        )
        self.assertEqual(
            self.ctx.events,
            [
                ("rotationValue", math.pi / 4),
                ("slideValue", 1.0),
                "snapshot",
                "ref",
            ],
        )

        result = MODULE["_cad_joint_motion_drive_cylindrical"](
            self.ctx,
            self.cylindrical_joint,
            "0 deg",
            "0 cm",
            "CylindricalJointMotion",
        )
        self.assertEqual(result["rotationValue"], 0.0)
        self.assertEqual(result["slideValue"], 0.0)
        self.assertEqual(self.ctx.events.count("snapshot"), 2)

        before = list(self.ctx.events)
        with self.assertRaisesRegex(ValueError, "slide is outside joint limits"):
            MODULE["_cad_joint_motion_drive_cylindrical"](
                self.ctx,
                self.cylindrical_joint,
                "60 deg",
                "99 cm",
                "CylindricalJointMotion",
            )
        self.assertEqual(self.cylindrical.rotationValue, 0.0)
        self.assertEqual(self.cylindrical.slideValue, 0.0)
        self.assertEqual(self.ctx.events, before)

    def test_direct_design_drive_does_not_capture_a_snapshot(self):
        context = Context(design_type=0)
        motion = Motion("SliderJointMotion", context)
        joint = Joint("AsBuiltJoint", motion, context.owner)
        result = MODULE["_cad_joint_motion_drive_slide"](
            context, joint, "5 mm", "SliderJointMotion"
        )
        self.assertEqual(result["slideValue"], 0.5)
        self.assertIsNone(result["snapshot"])
        self.assertEqual(context.events, [("slideValue", 0.5)])

    def test_invalid_or_stale_motion_and_out_of_limit_drive_do_not_mutate(self):
        with self.assertRaisesRegex(ValueError, "outside joint limits"):
            MODULE["_cad_joint_motion_drive_rotation"](
                self.ctx,
                self.revolute_joint,
                "181 deg",
                "RevoluteJointMotion",
            )
        with self.assertRaisesRegex(RuntimeError, "changed after observation"):
            MODULE["_cad_joint_motion_drive_rotation"](
                self.ctx,
                self.revolute_joint,
                "1 deg",
                "CylindricalJointMotion",
            )
        with self.assertRaisesRegex(ValueError, "joint must resolve"):
            MODULE["_cad_joint_motion_read_rotation"](
                self.ctx, object(), "RevoluteJointMotion"
            )
        self.assertEqual(self.rotation.rotationValue, 0.0)
        self.assertEqual(self.ctx.events, [])

    def test_mutation_rejects_proxies_foreign_owners_and_external_references(self):
        self.revolute_joint.assemblyContext = object()
        with self.assertRaisesRegex(ValueError, "native joint"):
            MODULE["_cad_joint_motion_drive_rotation"](
                self.ctx,
                self.revolute_joint,
                "1 deg",
                "RevoluteJointMotion",
            )
        self.revolute_joint.assemblyContext = None

        self.revolute_joint.parentComponent = object()
        with self.assertRaisesRegex(ValueError, "this design"):
            MODULE["_cad_joint_motion_drive_rotation"](
                self.ctx,
                self.revolute_joint,
                "1 deg",
                "RevoluteJointMotion",
            )
        self.revolute_joint.parentComponent = self.ctx.owner

        self.ctx.root.allOccurrences = Collection(
            SimpleNamespace(
                component=self.ctx.owner, isReferencedComponent=True
            )
        )
        with self.assertRaisesRegex(ValueError, "External referenced"):
            MODULE["_cad_joint_motion_drive_rotation"](
                self.ctx,
                self.revolute_joint,
                "1 deg",
                "RevoluteJointMotion",
            )
        self.assertEqual(self.rotation.rotationValue, 0.0)

    def test_drive_resolves_owner_from_native_joint_when_available(self):
        self.revolute_joint.nativeObject = SimpleNamespace(
            parentComponent=self.ctx.owner
        )
        self.revolute_joint.parentComponent = object()
        result = MODULE["_cad_joint_motion_drive_rotation"](
            self.ctx,
            self.revolute_joint,
            "1 deg",
            "RevoluteJointMotion",
        )
        self.assertAlmostEqual(result["rotationValue"], math.radians(1))

    def test_timeline_and_pending_snapshot_guards_precede_mutation(self):
        self.ctx.design.timeline.markerPosition = 2
        with self.assertRaisesRegex(ValueError, "timeline marker"):
            MODULE["_cad_joint_motion_drive_rotation"](
                self.ctx,
                self.revolute_joint,
                "1 deg",
                "RevoluteJointMotion",
            )
        self.ctx.design.timeline.markerPosition = 3
        self.ctx.design.snapshots.hasPendingSnapshot = True
        with self.assertRaisesRegex(ValueError, "pending positions"):
            MODULE["_cad_joint_motion_drive_rotation"](
                self.ctx,
                self.revolute_joint,
                "1 deg",
                "RevoluteJointMotion",
            )
        self.assertEqual(self.rotation.rotationValue, 0.0)
        self.assertEqual(self.ctx.events, [])

    def test_snapshot_failure_is_reported_after_the_original_mutation(self):
        self.ctx.design.snapshots.result = None
        with self.assertRaisesRegex(RuntimeError, "Capture assembly position"):
            MODULE["_cad_joint_motion_drive_rotation"](
                self.ctx,
                self.revolute_joint,
                "1 deg",
                "RevoluteJointMotion",
            )
        self.assertAlmostEqual(self.rotation.rotationValue, math.radians(1))
        self.assertEqual(
            self.ctx.events,
            [("rotationValue", math.radians(1)), "snapshot"],
        )


def run_prepared_payloads():
    cases = json.load(sys.stdin)
    context = Context()
    motion = Motion("CylindricalJointMotion", context)
    joint = Joint("Joint", motion, context.owner)
    adsk = types.ModuleType("adsk")
    adsk.core = types.ModuleType("adsk.core")
    adsk.fusion = types.ModuleType("adsk.fusion")
    adsk.fusion.DesignTypes = SimpleNamespace(ParametricDesignType=7)
    sys.modules["adsk"] = adsk
    sys.modules["adsk.core"] = adsk.core
    sys.modules["adsk.fusion"] = adsk.fusion
    namespace = {
        "__name__": "__main__",
    }
    results = []
    for case in cases:
        error = None
        result = None
        try:
            exec(compile(case["code"], "<prepared-joint-motion>", "exec"), namespace)
            arguments = [context, joint]
            if "rotation" in case:
                arguments.append(case["rotation"])
            if "slide" in case:
                arguments.append(case["slide"])
            result = namespace["_cad_joint_motion_test_run"](*arguments)
        except Exception as caught:
            if not case.get("expectFailure"):
                raise
            error = str(caught)
        if case.get("expectFailure") and error is None:
            raise AssertionError("prepared call unexpectedly succeeded")
        results.append(
            {
                "result": result,
                "error": error,
                "rotationValue": motion.rotationValue,
                "slideValue": motion.slideValue,
                "snapshotCount": context.events.count("snapshot"),
                "events": list(context.events),
            }
        )
    print(json.dumps(results))


if __name__ == "__main__":
    if sys.argv[1:] == ["--prepared"]:
        run_prepared_payloads()
    else:
        unittest.main()
