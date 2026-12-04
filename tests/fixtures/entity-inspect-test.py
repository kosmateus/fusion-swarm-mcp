"""Compare the method handler against its pinned canonical implementation.

The oracle is the _entity_inspect body from fmcad
d4d5b6d127a89b9b05b325f235b4a56e478176ab, kept separate from the source plan.
"""

from pathlib import Path
import unittest


ROOT = Path(__file__).resolve().parents[2]
SOURCE = ROOT / "src/cad/methods/entity-inspect.py"
REFERENCE = {
    "kind": "body",
    "name": "Block",
}


def _cad_fields(data, required=(), optional=()):
    missing = set(required) - data.keys()
    unknown = data.keys() - set(required) - set(optional)
    if missing or unknown:
        raise ValueError(
            "Missing inputs: %s; unsupported inputs: %s"
            % (sorted(missing), sorted(unknown))
        )


def _entity_json_object(value, label):
    if not isinstance(value, dict):
        raise ValueError(label + " must be an object")
    if any(not isinstance(key, str) for key in value):
        raise ValueError(label + " keys must be strings")
    return value


def _entity_describe(ctx, entity, frame):
    ctx.calls.append(["entity_describe", frame])
    if ctx.describe_error is not None:
        raise ctx.describe_error
    return {"kind": "body", "frame": frame, "geometry": {"type": "Cylinder"}}


def _oracle_entity_inspect(ctx: "Context", data: dict[str, object]) -> dict[str, object]:
    _cad_fields(data, ("ref",), ("frame", "schemaVersion"))
    if "schemaVersion" in data and (
        type(data["schemaVersion"]) is not int or data["schemaVersion"] != 1
    ):
        raise ValueError("schemaVersion must be 1")
    ctx.assert_identity()
    if set(data) == {"ref"}:
        return ctx.describe(ctx.resolve(data["ref"]))
    frame = data.get("frame", "context")
    if not isinstance(frame, (str, dict)):
        raise ValueError("frame must be context, component, root, or a frame descriptor")
    if isinstance(frame, dict):
        frame = _entity_json_object(frame, "frame")
    row = _entity_describe(ctx, ctx.resolve(data["ref"]), frame)
    file = ctx.doc.dataFile
    row.update(
        schemaVersion=1,
        success=True,
        status="pass",
        operation="entity.inspect",
        documentIdentity={
            "name": ctx.doc.name,
            "creationId": getattr(ctx.doc, "creationId", None),
            "fileId": getattr(file, "id", None),
            "version": getattr(file, "versionNumber", None),
        },
        units={"length": "cm", "angle": "rad", "area": "cm^2", "volume": "cm^3"},
        affected=[],
        warnings=[],
        method="native-to-root-to-output snapshot",
        limitations=[
            "Re-inspect after topology, pose, or parameter changes; no native selection rule.",
            "Bounding boxes are conservative transformed native AABBs.",
        ],
        provenance={"query": data},
    )
    ctx.assert_identity()
    return row


class Context:
    def __init__(
        self,
        *,
        identity_error_at=None,
        resolve_error=None,
        describe_error=None,
    ):
        self.calls = []
        self.identity_count = 0
        self.identity_error_at = identity_error_at
        self.resolve_error = resolve_error
        self.describe_error = describe_error
        self.doc = type(
            "Document",
            (),
            {
                "name": "Pinned fixture",
                "creationId": "entity-inspect-fixture",
                "dataFile": type("File", (), {"id": "file-fixture", "versionNumber": 7})(),
            },
        )()

    def assert_identity(self):
        self.identity_count += 1
        self.calls.append("identity")
        if self.identity_count == self.identity_error_at:
            raise RuntimeError("Pinned document identity changed")

    def resolve(self, reference):
        self.calls.append(["resolve", reference])
        if self.resolve_error is not None:
            raise self.resolve_error
        return "resolved-entity"

    def describe(self, entity):
        self.calls.append(["describe", entity])
        if self.describe_error is not None:
            raise self.describe_error
        return {"kind": "body", "name": "raw description"}


def _observe(handler, data, **context_options):
    ctx = Context(**context_options)
    try:
        value = handler(ctx, data)
        outcome = {"value": value}
    except Exception as error:
        outcome = {"error": type(error).__name__, "message": str(error)}
    outcome["calls"] = ctx.calls
    return outcome


def _load_candidate():
    namespace = {
        "_cad_fields": _cad_fields,
        "_entity_json_object": _entity_json_object,
        "_entity_describe": _entity_describe,
    }
    source = SOURCE.read_text()
    exec(compile(source, str(SOURCE), "exec"), namespace)
    return namespace["_entity_inspect"]


class EntityInspectContractTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.candidate = staticmethod(_load_candidate())

    def assert_matches_oracle(self, data, expected, **context_options):
        actual = _observe(self.candidate, data, **context_options)
        canonical = _observe(_oracle_entity_inspect, data, **context_options)
        self.assertEqual(actual, canonical)
        self.assertEqual(actual, expected)

    def test_ref_only_returns_the_unwrapped_context_description(self):
        self.assert_matches_oracle(
            {"ref": REFERENCE},
            {
                "value": {"kind": "body", "name": "raw description"},
                "calls": [
                    "identity",
                    ["resolve", REFERENCE],
                    ["describe", "resolved-entity"],
                ],
            },
        )

    def test_explicit_frame_adds_snapshot_envelope_and_rechecks_identity(self):
        data = {"ref": "Block", "frame": "component"}
        self.assert_matches_oracle(
            data,
            {
                "value": {
                    "kind": "body",
                    "frame": "component",
                    "geometry": {"type": "Cylinder"},
                    "schemaVersion": 1,
                    "success": True,
                    "status": "pass",
                    "operation": "entity.inspect",
                    "documentIdentity": {
                        "name": "Pinned fixture",
                        "creationId": "entity-inspect-fixture",
                        "fileId": "file-fixture",
                        "version": 7,
                    },
                    "units": {
                        "length": "cm",
                        "angle": "rad",
                        "area": "cm^2",
                        "volume": "cm^3",
                    },
                    "affected": [],
                    "warnings": [],
                    "method": "native-to-root-to-output snapshot",
                    "limitations": [
                        "Re-inspect after topology, pose, or parameter changes; no native selection rule.",
                        "Bounding boxes are conservative transformed native AABBs.",
                    ],
                    "provenance": {"query": data},
                },
                "calls": [
                    "identity",
                    ["resolve", "Block"],
                    ["entity_describe", "component"],
                    "identity",
                ],
            },
        )

    def test_schema_version_without_ref_only_fast_path_uses_context_frame(self):
        data = {"ref": "Block", "schemaVersion": 1}
        actual = _observe(self.candidate, data)
        canonical = _observe(_oracle_entity_inspect, data)
        self.assertEqual(actual, canonical)
        self.assertEqual(
            actual["calls"],
            [
                "identity",
                ["resolve", "Block"],
                ["entity_describe", "context"],
                "identity",
            ],
        )
        self.assertEqual(actual["value"]["frame"], "context")

    def test_input_and_identity_errors_keep_canonical_precedence(self):
        cases = [
            (
                {"frame": 3, "schemaVersion": 2},
                {},
                "Missing inputs: ['ref']; unsupported inputs: []",
                [],
            ),
            (
                {"ref": "Block", "schemaVersion": True, "frame": 3},
                {},
                "schemaVersion must be 1",
                [],
            ),
            (
                {"ref": "Block", "frame": 3},
                {"identity_error_at": 1},
                "Pinned document identity changed",
                ["identity"],
            ),
            (
                {"ref": "Block", "frame": 3},
                {},
                "frame must be context, component, root, or a frame descriptor",
                ["identity"],
            ),
            (
                {"ref": "Block", "frame": {1: "not-json"}},
                {},
                "frame keys must be strings",
                ["identity"],
            ),
            (
                {"ref": "Block", "frame": "root"},
                {"resolve_error": ValueError("stale reference")},
                "stale reference",
                ["identity", ["resolve", "Block"]],
            ),
            (
                {"ref": "Block", "frame": "root"},
                {"identity_error_at": 2},
                "Pinned document identity changed",
                [
                    "identity",
                    ["resolve", "Block"],
                    ["entity_describe", "root"],
                    "identity",
                ],
            ),
        ]
        for data, options, message, calls in cases:
            with self.subTest(data=data, options=options):
                actual = _observe(self.candidate, data, **options)
                canonical = _observe(_oracle_entity_inspect, data, **options)
                self.assertEqual(actual, canonical)
                self.assertEqual(actual["message"], message)
                self.assertEqual(actual["calls"], calls)


if __name__ == "__main__":
    unittest.main()
