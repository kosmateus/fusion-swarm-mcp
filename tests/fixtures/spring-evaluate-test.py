import hashlib
import json
import re
from pathlib import Path
import types
import unittest


ROOT = Path(__file__).resolve().parents[2]
CANONICAL_PATH = ROOT / "tests/fixtures/spring-evaluate-canonical.py"
CANONICAL_BYTES = CANONICAL_PATH.read_bytes()
CANONICAL_SHA256 = "58285391d76f2b772e59766d79a02f445ed5033604fa5bd8990517e44f972671"
if hashlib.sha256(CANONICAL_BYTES).hexdigest() != CANONICAL_SHA256:
    raise AssertionError("Pinned spring.evaluate canonical oracle changed")

CANONICAL = {}
exec(
    compile(CANONICAL_BYTES, str(CANONICAL_PATH), "exec"),
    CANONICAL,
)
CANDIDATE = {}
exec(
    compile(
        (ROOT / "src/cad/methods/spring-evaluate.py").read_text(
            encoding="utf-8"
        ),
        "spring-evaluate.py",
        "exec",
    ),
    CANDIDATE,
)


class FakeUnitReferenceContext:
    def __init__(self):
        self.events = []
        self.component = object()
        self.doc = types.SimpleNamespace(
            name="Spring differential fixture",
            creationId="spring-differential-fixture",
        )

    def length(self, expression):
        self.events.append(("length", expression))
        if not isinstance(expression, str) or not expression.strip():
            raise ValueError("Invalid length expression")
        match = re.fullmatch(
            r"\s*([+-]?(?:\d+(?:\.\d*)?|\.\d+))\s*(mm|cm|in)\s*",
            expression,
        )
        if not match:
            raise ValueError("Invalid length expression: " + str(expression))
        value = float(match.group(1))
        return value * {"mm": 0.1, "cm": 1.0, "in": 2.54}[match.group(2)]

    def ref(self, entity):
        self.events.append(("ref", "root-component"))
        if entity is not self.component:
            raise ValueError("Unexpected component")
        return {"kind": "component", "name": "root"}


def invoke(handler, data):
    context = FakeUnitReferenceContext()
    try:
        result = handler(context, data)
        return (
            "result",
            json.dumps(result, allow_nan=False, separators=(",", ":")),
            tuple(context.events),
        )
    except Exception as error:
        return (
            "error",
            type(error).__name__,
            str(error),
            tuple(context.events),
        )


class SpringEvaluateTests(unittest.TestCase):
    def base(self):
        return {
            "schemaVersion": 1,
            "frame": "component",
            "wireDiameter": "0.5 mm",
            "meanDiameter": "8 mm",
            "activeCoils": 6,
            "totalCoils": 8,
            "freeLength": "35 mm",
        }

    def test_handler_matches_pinned_canonical_for_fourteen_cases(self):
        self.assertIn("spring_evaluate", CANONICAL)
        self.assertIn("spring_evaluate", CANDIDATE)
        self.assertIn(
            "d4d5b6d127a89b9b05b325f235b4a56e478176ab",
            CANONICAL_BYTES.decode("utf-8"),
        )
        base = self.base()
        cases = [
            ("defaults", base),
            ("installed", {**base, "installedLength": "27 mm"}),
            ("compressed", {**base, "compressedLength": "17 mm"}),
            ("deflection", {**base, "deflection": "18 mm"}),
            (
                "installed-compressed",
                {
                    **base,
                    "installedLength": "27 mm",
                    "compressedLength": "17 mm",
                },
            ),
            (
                "installed-deflection",
                {**base, "installedLength": "27 mm", "deflection": "18 mm"},
            ),
            (
                "unit-conversions",
                {
                    "schemaVersion": 1,
                    "frame": "component",
                    "wireDiameter": "0.02 in",
                    "meanDiameter": "0.4 in",
                    "activeCoils": 4,
                    "totalCoils": 5,
                    "freeLength": "1.4 in",
                    "shearModulus": "10 GPa",
                    "density": "1 g/cm^3",
                    "compressedLength": "1.1 in",
                },
            ),
            ("zero-active-default", {**base, "activeCoils": 0}),
            (
                "zero-active-installed",
                {**base, "activeCoils": 0, "installedLength": "27 mm"},
            ),
            (
                "zero-active-compressed",
                {**base, "activeCoils": 0, "compressedLength": "17 mm"},
            ),
            ("missing-and-unsupported", {"schemaVersion": 2, "unexpected": True}),
            (
                "name-before-schema",
                {**base, "schemaVersion": 2, "name": "  "},
            ),
            (
                "end-style-before-material",
                {**base, "endStyle": "closed", "shearModulus": "bad pressure"},
            ),
            (
                "installed-before-solid-height-check",
                {
                    **base,
                    "installedLength": "27 mm",
                    "compressedLength": "3 mm",
                },
            ),
        ]
        self.assertEqual(len(cases), 14)

        canonical_handler = CANONICAL["spring_evaluate"]
        candidate_handler = CANDIDATE["spring_evaluate"]
        for name, data in cases:
            with self.subTest(case=name):
                expected = invoke(canonical_handler, data)
                actual = invoke(candidate_handler, data)
                self.assertEqual(actual, expected)
                if actual[0] == "result":
                    result = json.loads(actual[1])
                    self.assertEqual(result["operation"], "spring.evaluate")
                    self.assertEqual(
                        result["units"],
                        {
                            "length": "cm",
                            "angle": "rad",
                            "pressure": "MPa",
                            "mass": "kg",
                            "stiffness": "N/mm",
                        },
                    )
                    self.assertNotIn("energy", result)
        print("14 differential cases passed")


if __name__ == "__main__":
    unittest.main()
