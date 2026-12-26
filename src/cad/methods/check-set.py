from typing import TYPE_CHECKING as _CHECK_SET_TYPE_CHECKING
from typing import cast as _check_set_cast


if _CHECK_SET_TYPE_CHECKING:
    from collections.abc import Callable as _CheckSetCallable


def _check_set_require_expected(predicate: dict[str, object], kind: str) -> None:
    if "expected" not in predicate:
        raise ValueError("%s predicate requires an expected interval/value" % kind)


def _check_set_compare_scalar(
    value: float, expected: dict[str, object], tolerance: float = 0.0
) -> dict[str, object]:
    if tolerance < 0:
        raise ValueError("tolerance must be nonnegative")
    low: float | None = None
    high: float | None = None
    if "equals" in expected:
        low = _check_set_cast(float, expected["equals"]) - tolerance
        high = _check_set_cast(float, expected["equals"]) + tolerance
    else:
        low = _check_set_cast(float | None, expected.get("min"))
        high = _check_set_cast(float | None, expected.get("max"))
    if low is not None and high is not None and low > high:
        raise ValueError("expected min exceeds max")
    passed = (low is None or value >= low) and (high is None or value <= high)
    return {
        "actual": value,
        "expected": expected,
        "passed": passed,
        "method": "declared-value comparison",
    }


def _check_set_scalar(predicate: dict[str, object]) -> dict[str, object]:
    _check_set_require_expected(predicate, "scalar")
    actual = predicate["actual"]
    if not isinstance(actual, dict) or "value" not in actual:
        raise ValueError("scalar actual must provide a value")
    return _check_set_compare_scalar(
        _check_set_cast(float, _check_set_cast(dict[str, object], actual)["value"]),
        _check_set_cast(dict[str, object], predicate["expected"]),
        _check_set_cast(float, predicate.get("tolerance", 0.0)),
    )


def _check_set_vector(predicate: dict[str, object]) -> dict[str, object]:
    _check_set_require_expected(predicate, "vector")
    actual_spec = _check_set_cast(dict[str, object], predicate["actual"])
    expected_spec = _check_set_cast(dict[str, object], predicate["expected"])
    actual = _check_set_cast(list[float], actual_spec["components"])
    expected = _check_set_cast(list[float], expected_spec["components"])
    tolerance = _check_set_cast(float, expected_spec.get("tolerance", 0.0))
    if tolerance < 0:
        raise ValueError("vector tolerance must be nonnegative")
    if len(actual) != len(expected):
        raise ValueError("vector predicate component length mismatch")
    passed = all(abs(a - b) <= tolerance for a, b in zip(actual, expected))
    return {
        "actual": actual,
        "expected": expected,
        "passed": passed,
        "method": "component-wise vector comparison",
    }


def _check_set_count(predicate: dict[str, object]) -> dict[str, object]:
    _check_set_require_expected(predicate, "count")
    actual_spec = _check_set_cast(dict[str, object], predicate["actual"])
    return _check_set_compare_scalar(
        _check_set_cast(float, actual_spec["count"]),
        _check_set_cast(dict[str, object], predicate["expected"]),
        _check_set_cast(float, predicate.get("tolerance", 0.0)),
    )


def _check_set_boolean(predicate: dict[str, object]) -> dict[str, object]:
    _check_set_require_expected(predicate, "boolean")
    actual_spec = predicate["actual"]
    if not isinstance(actual_spec, dict):
        raise ValueError("boolean predicate requires boolean actual.value and expected")
    actual_spec = _check_set_cast(dict[str, object], actual_spec)
    expected = predicate["expected"]
    actual = actual_spec.get("value")
    if type(actual) is not bool or type(expected) is not bool:
        raise ValueError("boolean predicate requires boolean actual.value and expected")
    return {
        "actual": actual,
        "expected": expected,
        "passed": actual == expected,
        "method": "boolean equality",
    }


def _check_set_dependency_gate(
    spec: dict[str, object], statuses: dict[str, str]
) -> str | None:
    dependencies = spec.get("dependsOn", [])
    if not isinstance(dependencies, list):
        raise ValueError("check %r dependsOn must be an array" % spec.get("id"))
    dependencies = _check_set_cast(list[object], dependencies)
    for dependency in dependencies:
        dependency_id = _check_set_cast(str, dependency)
        if dependency_id not in statuses:
            raise ValueError(
                "check %r depends on unknown check %r" % (spec.get("id"), dependency)
            )
        if statuses[dependency_id] in ("error", "skipped", "notEvaluated"):
            return "dependency %r is %s" % (
                dependency,
                statuses[dependency_id],
            )
    return None


def _check_set_source_effect(
    spec: dict[str, object], outcome: str
) -> tuple[str, dict[str, object]]:
    source = spec.get("source")
    if source is None:
        return outcome, {}
    if not isinstance(source, dict):
        raise ValueError("check %r source must be an object" % spec.get("id"))
    source = _check_set_cast(dict[str, object], source)
    if source.get("status") in ("ESTIMATED", "OPEN") and outcome == "pass":
        outcome = "stale"
    return outcome, {"source": source}


def _check_set_approval_effect(
    spec: dict[str, object], outcome: str
) -> tuple[str, dict[str, object]]:
    approval = spec.get("supplierApproval")
    if (
        approval is not None
        and _check_set_cast(dict[str, object], approval).get("approved") is not True
        and outcome == "pass"
    ):
        outcome = "stale"
    return outcome, {}


def _check_set_source_approval_effect(
    spec: dict[str, object], outcome: str
) -> tuple[str, dict[str, object]]:
    outcome, fields = _check_set_source_effect(spec, outcome)
    outcome, _ = _check_set_approval_effect(spec, outcome)
    return outcome, fields
