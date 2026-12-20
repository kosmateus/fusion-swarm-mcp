from typing import cast as _cam_cycle_check_cast


def _cam_cycle_check_contract(
    document: object,
    resolved_intervals: list[str],
    unresolved_intervals: list[dict[str, str]],
    follower_coupling: str | None,
) -> dict[str, object]:
    status = "pass" if not unresolved_intervals else "unknown"
    document_name = _cam_cycle_check_cast(str, getattr(document, "name"))
    creation_id = _cam_cycle_check_cast(str, getattr(document, "creationId"))
    return {
        "schemaVersion": 1,
        "operation": "cam.cycle-check",
        "status": status,
        "success": status == "pass",
        "documentIdentity": {
            "creationId": creation_id,
            "name": document_name,
        },
        "units": {"length": "cm", "angle": "rad"},
        "frame": {"space": "component", "component": None},
        "associativity": "snapshot",
        "warnings": [],
        "method": "GM14 cam pitch/working profiles, pressure angle, curvature and cycle resolution",
        "limitations": [
            "Rise-only sources stay open; no chord closure or eccentric substitution.",
            "Drop edge and dynamics remain blocked until properly defined.",
        ],
        "provenance": {"requirement": "GM14", "source": "docs/CAM.md"},
        "affected": [],
        "resolvedIntervals": resolved_intervals,
        "unresolvedIntervals": unresolved_intervals,
        "closure": "open rise flank preserved; no chord closure or eccentric substitution",
        "followerCoupling": follower_coupling,
        "dropEdgeDynamics": "blocked (no proper definition or evidence)",
        "cycleStatus": status,
    }
