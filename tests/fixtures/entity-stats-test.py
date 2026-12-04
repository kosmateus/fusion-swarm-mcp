"""Domain oracle pinned to canonical entity.py SHA d4d5b6d127a89b9b05b325f235b4a56e478176ab."""

import importlib.util
from pathlib import Path


ROOT = Path(__file__).resolve().parents[2]
QUERY_FIXTURE = ROOT / "tests/fixtures/entity-query-test.py"
METHOD_SOURCE = ROOT / "src/cad/methods/entity-stats.py"


def load_query_fixture():
    spec = importlib.util.spec_from_file_location("entity_query_fixture", QUERY_FIXTURE)
    if spec is None or spec.loader is None:
        raise RuntimeError("Could not load entity query domain fixture")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


QUERY = load_query_fixture()
namespace = {"_entity_query": QUERY.MODULE["_entity_query"]}
exec(compile(METHOD_SOURCE.read_text(), str(METHOD_SOURCE), "exec"), namespace)


def test_edge_statistics_preserve_scope_filter_rejections_groups_and_identity():
    context = QUERY.Context()
    result = namespace["entity_stats"](
        context,
        {
            "kind": "edge",
            "scope": {"component": {"kind": "component", "name": "root"}},
            "filters": {"length": {"max": "0.1 mm"}},
            "expect": {"min": 1},
            "groupBy": ["body", "geometry"],
        },
    )

    assert result["operation"] == "entity.stats"
    assert result["success"] is True
    assert result["status"] == "pass"
    assert result["count"] == 1
    assert result["candidateCount"] == 2
    assert result["entities"][0]["name"] == "short"
    assert result["rejected"][0]["reasons"] == ["length"]
    assert result["documentIdentity"] == {
        "name": "Query",
        "creationId": "query-test",
        "fileId": "file-test",
        "version": 7,
    }
    assert result["statistics"] == {
        "radius": {
            "count": 1,
            "missing": 0,
            "units": "cm",
            "min": 0.2,
            "max": 0.2,
            "sum": 0.2,
            "mean": 0.2,
        },
        "length": {
            "count": 1,
            "missing": 0,
            "units": "cm",
            "min": 0.01,
            "max": 0.01,
            "sum": 0.01,
            "mean": 0.01,
        },
        "area": {
            "count": 0,
            "missing": 1,
            "units": "cm^2",
            "min": None,
            "max": None,
            "sum": None,
            "mean": None,
        },
        "volume": {
            "count": 0,
            "missing": 1,
            "units": "cm^3",
            "min": None,
            "max": None,
            "sum": None,
            "mean": None,
        },
    }
    assert result["groups"][0]["key"] == {
        "body": context.ref(context.body),
        "geometry": "Circle3D",
    }
    assert result["groups"][0]["statistics"] == result["statistics"]
    assert context.identity_checks == 2


def test_body_statistics_keep_area_and_volume_and_unknown_measurements_missing():
    context = QUERY.Context()
    context.body.area = 12.5
    context.body.volume = 7.25
    result = namespace["entity_stats"](context, {"kind": "body"})

    assert result["operation"] == "entity.stats"
    assert result["count"] == 1
    assert result["statistics"]["radius"]["count"] == 0
    assert result["statistics"]["radius"]["missing"] == 1
    assert result["statistics"]["length"]["count"] == 0
    assert result["statistics"]["length"]["missing"] == 1
    assert result["statistics"]["area"]["mean"] == 12.5
    assert result["statistics"]["volume"]["mean"] == 7.25


def test_expectation_failure_keeps_aggregate_shape_for_empty_matches():
    context = QUERY.Context()
    result = namespace["entity_stats"](
        context,
        {
            "kind": "edge",
            "filters": {"name": "missing"},
            "expect": {"min": 1},
        },
    )

    assert result["operation"] == "entity.stats"
    assert result["success"] is False
    assert result["status"] == "fail"
    assert result["count"] == 0
    for metric, units in (
        ("radius", "cm"),
        ("length", "cm"),
        ("area", "cm^2"),
        ("volume", "cm^3"),
    ):
        assert result["statistics"][metric] == {
            "count": 0,
            "missing": 0,
            "units": units,
            "min": None,
            "max": None,
            "sum": None,
            "mean": None,
        }


if __name__ == "__main__":
    test_edge_statistics_preserve_scope_filter_rejections_groups_and_identity()
    test_body_statistics_keep_area_and_volume_and_unknown_measurements_missing()
    test_expectation_failure_keeps_aggregate_shape_for_empty_matches()
