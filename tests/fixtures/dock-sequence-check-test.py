"""Offline GM15 oracle for the pinned fmcad d4d5b6d runtime."""
import copy
import ast
import hashlib
import importlib.util
import math
import re
from pathlib import Path
from typing import Sequence, cast
import unittest


ROOT = Path(__file__).resolve().parents[2]
METHOD_SOURCE = ROOT / "src/cad/methods/dock-sequence-check.py"
CANONICAL_SOURCE = ROOT / "tests/fixtures/dock-sequence-check-canonical.py"
CANONICAL_HELPERS = ROOT / "tests/fixtures/dock-sequence-check-canonical-helpers.py"
CANONICAL_DOCK_SEQUENCE_SHA256 = (
    "9a37ad7061f84d85ad6c11338fd3009e8e07dce166d52ab556ba6e2a2f5e4c6f"
)
CANONICAL_HELPER_SHA256 = {
    "_model_fields": "77be8b51cbf8adbaac3ea4962e72431e9fcbab24e4201bb7586bb2aa1af472f6",
    "_seal_mm": "269377d87bd8ec40c2db8d02495552bc41e7f5186079e083fdbe6f02ef6716b5",
    "_seal_contract": "84c3112dc051a9c4881ff69413e5677860fd9f6776b4cdfde1a7d46b7359a8f2",
}


def load_canonical_helpers():
    source = CANONICAL_HELPERS.read_text()
    tree = ast.parse(source)
    lines = source.splitlines(keepends=True)
    for node in tree.body:
        if isinstance(node, ast.FunctionDef):
            definition = "".join(lines[node.lineno - 1 : node.end_lineno]).rstrip() + "\n"
            if hashlib.sha256(definition.encode()).hexdigest() != CANONICAL_HELPER_SHA256[node.name]:
                raise AssertionError(f"canonical helper fixture changed: {node.name}")
    namespace = {
        "_geometry_model_fields_cast": cast,
        "_cad_cast": cast,
        "JsonObject": dict,
        "JsonRecord": dict,
        "JsonValue": object,
        "Sequence": Sequence,
    }
    exec(compile(source, str(CANONICAL_HELPERS), "exec"), namespace)
    return namespace


canonical_helpers = load_canonical_helpers()
_model_fields = canonical_helpers["_model_fields"]
_seal_mm = canonical_helpers["_seal_mm"]
_seal_contract = canonical_helpers["_seal_contract"]


class Document:
    name = "Dock sequence fixture"
    creationId = "dock-sequence-fixture"


class Context:
    def __init__(self):
        self.doc = Document()
        self.component = object()
        self.root = self.component
        self.length_inputs = []
        self.ref_calls = 0

    def length(self, expression):
        self.length_inputs.append(expression)
        if not isinstance(expression, str) or not expression.strip():
            raise ValueError(
                "Dimension expressions must be nonempty strings with units or parameter references"
            )
        expression = expression.strip()
        words = re.findall(
            r"[A-Za-z_][A-Za-z_0-9]*",
            re.sub(
                r"(?<![A-Za-z_0-9])(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?",
                "",
                expression,
            ),
        )
        constants = {
            "pi",
            "PI",
            "e",
            "sin",
            "cos",
            "tan",
            "asin",
            "acos",
            "atan",
            "atan2",
            "sqrt",
            "abs",
            "min",
            "max",
            "floor",
            "ceil",
            "round",
            "exp",
            "log",
            "ln",
        }
        if not any(word not in constants for word in words):
            raise ValueError(
                "Explicit units or a parameter reference are required: " + expression
            )
        match = re.fullmatch(
            r"([+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?)\s*(mm|cm|m|in)",
            expression,
        )
        if match is None:
            raise ValueError(
                "Invalid or incompatible expression %r for units %r"
                % (expression, "cm")
            )
        value = float(match.group(1))
        factor_to_cm = {"mm": 0.1, "cm": 1.0, "m": 100.0, "in": 2.54}
        result = value * factor_to_cm[match.group(2)]
        if not math.isfinite(result):
            raise ValueError("Expression evaluated to a non-finite value: " + expression)
        return result

    def ref(self, entity):
        self.ref_calls += 1
        if entity is not self.component:
            raise AssertionError("dock frame must use the context component")
        return {"kind": "component", "name": "root"}


def load_handler(path, namespace):
    spec = importlib.util.spec_from_file_location(path.stem, path)
    module = importlib.util.module_from_spec(spec)
    module.__dict__.update(namespace)
    spec.loader.exec_module(module)
    return module


def outcome(handler, data):
    context = Context()
    try:
        return {
            "value": handler(context, copy.deepcopy(data)),
            "lengthInputs": context.length_inputs,
            "refCalls": context.ref_calls,
        }
    except Exception as error:
        return {
            "errorType": type(error).__name__,
            "error": str(error),
            "lengthInputs": context.length_inputs,
            "refCalls": context.ref_calls,
        }


def execute_canonical():
    source = CANONICAL_SOURCE.read_text()
    if hashlib.sha256(source.encode()).hexdigest() != CANONICAL_DOCK_SEQUENCE_SHA256:
        raise AssertionError("canonical dock-sequence handler fixture changed")
    namespace = {
        "_cad_cast": cast,
        "_model_fields": _model_fields,
        "_seal_mm": _seal_mm,
        "_seal_contract": _seal_contract,
        "JsonObject": dict,
        "JsonRecord": dict,
        "JsonValue": object,
        "Sequence": Sequence,
    }
    exec(compile(source, str(CANONICAL_SOURCE), "exec"), namespace)
    return namespace["_dock_sequence"]


actual_module = load_handler(
    METHOD_SOURCE,
    {
        "_cad_cast": cast,
        "JsonObject": dict,
        "JsonRecord": dict,
        "JsonValue": object,
        "Sequence": Sequence,
    },
)
canonical_handler = execute_canonical()


def actual_handler(ctx, data):
    helper = (
        actual_module._dock_sequence_default_disconnect
        if not isinstance(data, dict) or data.get("disconnect") is None
        else actual_module._dock_sequence_explicit_disconnect
    )
    return actual_module._dock_sequence_check(ctx, data, helper)


class DockSequenceCheckTests(unittest.TestCase):
    def assert_matches_canonical(self, data):
        actual = outcome(actual_handler, data)
        expected = outcome(canonical_handler, data)
        self.assertEqual(actual, expected)
        return actual

    def test_canonical_handler_source_is_frozen_at_the_pinned_runtime(self):
        source = CANONICAL_SOURCE.read_text()
        self.assertEqual(
            hashlib.sha256(source.encode()).hexdigest(),
            CANONICAL_DOCK_SEQUENCE_SHA256,
        )

    def test_root_only_context_serializes_its_canonical_root_component(self):
        class RootOnlyContext:
            doc = Document()
            root = object()
            component = root

            def __init__(self):
                self.ref_calls = 0

            def ref(self, entity):
                self.ref_calls += 1
                if entity is not self.root:
                    raise AssertionError("dock frame must use the root component")
                return {"kind": "component", "name": "root"}

        context = RootOnlyContext()
        contract = actual_module._dock_sequence_contract(context, {}, "pass")
        self.assertEqual(
            contract["frame"],
            {
                "space": "component",
                "component": {"kind": "component", "name": "root"},
            },
        )
        self.assertEqual(context.ref_calls, 1)

    def test_disconnect_variants_select_reverse_or_explicit_code_without_a_branch(self):
        source = METHOD_SOURCE.read_text()
        tree = ast.parse(source)
        functions = {
            node.name: node
            for node in tree.body
            if isinstance(node, ast.FunctionDef)
        }
        default = functions["_dock_sequence_default_disconnect"]
        explicit = functions["_dock_sequence_explicit_disconnect"]
        handler = functions["_dock_sequence_check"]
        self.assertFalse(
            any(isinstance(node, (ast.If, ast.IfExp)) for node in ast.walk(default))
        )
        self.assertFalse(
            any(isinstance(node, (ast.If, ast.IfExp)) for node in ast.walk(explicit))
        )
        self.assertNotIn('"disconnect"', ast.dump(handler))
        self.assertIn("reversed", ast.dump(default))
        self.assertNotIn("reversed", ast.dump(explicit))

    def test_mm_units_and_default_reverse_disconnect_preserve_the_envelope(self):
        actual = self.assert_matches_canonical(
            {
                "schemaVersion": 1,
                "frame": "component",
                "connect": [
                    {"event": "lead-in", "at": "0 mm"},
                    {"event": "locator-engage", "at": "2 mm"},
                    {"event": "seal-contact", "at": "4 mm"},
                    {"event": "valve-open", "at": "4.6 mm"},
                    {"event": "both-valve-open", "at": "5 mm"},
                ],
                "axialTolerance": "0.1 mm",
                "minimumSealBeforeOpen": "0.5 mm",
            }
        )
        result = actual["value"]
        self.assertEqual(result["status"], "pass")
        self.assertAlmostEqual(result["sealBeforeOpenMargin"]["value"], 0.6)
        self.assertEqual(result["sealBeforeOpenMargin"]["units"], "mm")
        self.assertAlmostEqual(result["worstCaseMargin"]["value"], 0.5)
        self.assertEqual(
            result["disconnectOrder"],
            [
                ("both-valve-open", 5.0),
                ("valve-open", 4.6),
                ("seal-contact", 4.0),
                ("locator-engage", 2.0),
                ("lead-in", 0.0),
            ],
        )
        self.assertEqual(result["frame"]["component"], {"kind": "component", "name": "root"})
        self.assertEqual(result["documentIdentity"]["creationId"], "dock-sequence-fixture")
        self.assertEqual(result["units"], {"length": "mm", "angle": "rad", "volume": "mm^3", "ratio": "1"})

    def test_explicit_disconnect_reports_declared_order_and_seal_after_close(self):
        actual = self.assert_matches_canonical(
            {
                "schemaVersion": 1,
                "frame": "component",
                "connect": [
                    {"event": "seal-contact", "at": "1 cm"},
                    {"event": "valve-open", "at": "1.1 cm"},
                    {"event": "both-valve-open", "at": "1.2 cm"},
                ],
                "disconnect": [
                    {"event": "valve-close", "at": "0.95 cm"},
                    {"event": "seal-contact", "at": "1 cm"},
                ],
            }
        )
        result = actual["value"]
        self.assertEqual(result["connectOrder"][0], ("seal-contact", 10.0))
        self.assertEqual(result["disconnectOrder"], [("valve-close", 9.5), ("seal-contact", 10.0)])
        self.assertEqual(result["checks"][-1], {"check": "seal-after-close", "status": "pass", "margin": {"value": 0.5, "units": "mm"}})

    def test_float_and_both_declared_tolerances_reduce_the_margin(self):
        actual = self.assert_matches_canonical(
            {
                "schemaVersion": 1,
                "frame": "component",
                "connect": [
                    {"event": "seal-contact", "at": "4 mm"},
                    {"event": "valve-open", "at": "4.6 mm"},
                    {"event": "valve-open", "at": "5 mm"},
                ],
                "float": "0.2 mm",
                "axialTolerance": "0.1 mm",
                "locatorTolerance": "0.15 mm",
                "minimumSealBeforeOpen": "0.5 mm",
            }
        )
        result = actual["value"]
        self.assertAlmostEqual(result["sealBeforeOpenMargin"]["value"], 0.6)
        self.assertAlmostEqual(result["worstCaseMargin"]["value"], 0.15)
        self.assertEqual(result["status"], "fail")
        self.assertEqual(result["checks"][1]["status"], "pass")

    def test_valve_evidence_failure_does_not_change_margin_status(self):
        actual = self.assert_matches_canonical(
            {
                "schemaVersion": 1,
                "frame": "component",
                "connect": [
                    {"event": "seal-contact", "at": "4 mm"},
                    {"event": "valve-open", "at": "4.6 mm"},
                ],
            }
        )
        self.assertEqual(actual["value"]["status"], "pass")
        self.assertEqual(actual["value"]["checks"][1]["status"], "fail")

    def test_error_order_matches_input_validation_then_connect_event_order(self):
        self.assertEqual(
            self.assert_matches_canonical(
                {
                    "schemaVersion": 2,
                    "frame": "bad",
                    "connect": [{"event": "seal-contact", "at": "4 mm"}],
                    "x": 1,
                }
            )["error"],
            "Missing inputs: []; unsupported inputs: ['x']",
        )
        self.assertEqual(
            self.assert_matches_canonical(
                {"schemaVersion": 2, "frame": "bad", "connect": []}
            )["error"],
            "dock.sequence-check requires schemaVersion:1 and frame:component",
        )
        self.assertEqual(
            self.assert_matches_canonical(
                {
                    "schemaVersion": 1,
                    "frame": "component",
                    "connect": [{"event": "valve-open", "at": "4 mm"}],
                }
            )["error"],
            "connect must include a seal-contact event",
        )
        self.assertEqual(
            self.assert_matches_canonical(
                {
                    "schemaVersion": 1,
                    "frame": "component",
                    "connect": [
                        {"event": "seal-contact", "at": "4 mm"},
                        {"event": "lead-in", "at": "3 mm"},
                    ],
                }
            )["error"],
            "connect must include at least one valve-open event",
        )

    def test_monotonic_and_empty_disconnect_errors_are_preserved(self):
        base = {
            "schemaVersion": 1,
            "frame": "component",
            "connect": [
                {"event": "seal-contact", "at": "4 mm"},
                {"event": "valve-open", "at": "4.6 mm"},
                {"event": "both-valve-open", "at": "5 mm"},
            ],
        }
        self.assertEqual(
            self.assert_matches_canonical(
                {
                    **base,
                    "connect": [
                        {"event": "seal-contact", "at": "4 mm"},
                        {"event": "lead-in", "at": "3 mm"},
                        {"event": "valve-open", "at": "4.6 mm"},
                    ],
                }
            )["error"],
            "connect events must be monotonic in axial position",
        )
        self.assertEqual(
            self.assert_matches_canonical({**base, "disconnect": []})["error"],
            "disconnect must be a nonempty event array (defaults to reversed connect)",
        )

    def test_missing_disconnect_seal_omits_check_and_missing_close_is_unknown(self):
        no_seal = self.assert_matches_canonical(
            {
                "schemaVersion": 1,
                "frame": "component",
                "connect": [
                    {"event": "seal-contact", "at": "4 mm"},
                    {"event": "valve-open", "at": "4.6 mm"},
                    {"event": "both-valve-open", "at": "5 mm"},
                ],
                "disconnect": [{"event": "valve-close", "at": "1 mm"}],
            }
        )
        self.assertEqual([check["check"] for check in no_seal["value"]["checks"]], ["seal-before-open", "both-valve-open"])
        no_valve = self.assert_matches_canonical(
            {
                "schemaVersion": 1,
                "frame": "component",
                "connect": [
                    {"event": "seal-contact", "at": "4 mm"},
                    {"event": "valve-open", "at": "4.6 mm"},
                    {"event": "both-valve-open", "at": "5 mm"},
                ],
                "disconnect": [{"event": "seal-contact", "at": "1 mm"}],
            }
        )
        self.assertEqual(no_valve["value"]["checks"][-1], {"check": "seal-after-close", "status": "unknown", "margin": None})

    def test_float_tolerances_are_not_reinterpreted_or_silently_clamped(self):
        actual = self.assert_matches_canonical(
            {
                "schemaVersion": 1,
                "frame": "component",
                "connect": [
                    {"event": "seal-contact", "at": "4 mm"},
                    {"event": "valve-open", "at": "4.6 mm"},
                    {"event": "both-valve-open", "at": "5 mm"},
                ],
                "float": "-0.2 mm",
                "axialTolerance": "-0.1 mm",
                "locatorTolerance": "0 mm",
            }
        )
        self.assertAlmostEqual(actual["value"]["worstCaseMargin"]["value"], 0.9)
        self.assertAlmostEqual(actual["value"]["float"]["value"], -0.2)
        self.assertEqual(actual["value"]["float"]["units"], "mm")


if __name__ == "__main__":
    unittest.main()
