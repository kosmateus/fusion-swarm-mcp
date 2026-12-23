def _can_seat(a: dict[str, object], b: dict[str, object]) -> bool:
    return (
        a["pinCount"] == b["pinCount"]
        and a["key"] == b["key"]
        and a["shroud"] == b["shroud"]
        and a["gender"] != b["gender"]
    )


def _connector_mate_intended_aligned(
    connectors: dict[str, dict[str, object]],
    pairs: list[list[str]],
) -> tuple[list[dict[str, object]], bool]:
    rows: list[dict[str, object]] = []
    intended_ok = True
    for a_name, b_name in pairs:
        mates = _can_seat(connectors[a_name], connectors[b_name])
        rows.append(
            {
                "pair": [a_name, b_name],
                "mates": mates,
                "witnessPose": "aligned",
            }
        )
        intended_ok = intended_ok and mates
    return rows, intended_ok


def _connector_mate_intended_oriented(
    connectors: dict[str, dict[str, object]],
    pairs: list[list[str]],
    insertion_orientations: dict[str, object],
) -> tuple[list[dict[str, object]], bool]:
    rows: list[dict[str, object]] = []
    intended_ok = True
    for a_name, b_name in pairs:
        mates = _can_seat(connectors[a_name], connectors[b_name])
        rows.append(
            {
                "pair": [a_name, b_name],
                "mates": mates,
                "witnessPose": insertion_orientations.get(
                    a_name + "-" + b_name, "aligned"
                ),
            }
        )
        intended_ok = intended_ok and mates
    return rows, intended_ok


def _connector_mate_forbidden(
    connectors: dict[str, dict[str, object]],
    pairs: list[list[str]],
) -> tuple[list[dict[str, object]], bool]:
    rows: list[dict[str, object]] = []
    hazard = False
    for a_name, b_name in pairs:
        seats = _can_seat(connectors[a_name], connectors[b_name])
        hazard = hazard or seats
        rows.append(
            {
                "pair": [a_name, b_name],
                "canReachSeating": seats,
                "reason": (
                    "shared key/shroud signature and pin count"
                    if seats
                    else "poka-yoke key/shroud mismatch"
                ),
            }
        )
    return rows, hazard


def connector_mate_check(
    intended_rows: list[dict[str, object]],
    intended_ok: bool,
    forbidden_rows: list[dict[str, object]],
    hazard: bool,
    check_scope: str,
    insertion_orientations: dict[str, object],
    document_name: str,
) -> dict[str, object]:
    safe = intended_ok and not hazard
    return {
        "schemaVersion": 1,
        "operation": "connector.mate-check",
        "status": "pass" if safe else "fail",
        "success": safe,
        "documentIdentity": {"name": document_name},
        "units": {"length": "cm", "angle": "rad"},
        "frame": {
            "space": "component",
            "component": {"kind": "component", "name": "root"},
        },
        "associativity": "snapshot",
        "warnings": [],
        "method": "GM26 local geometry/recipe evaluation",
        "limitations": [
            "FPC neutral-axis chain folding is a recipe; arbitrary 2D outline folding and native ECAD/flex remain a separate gate, not a default consequence of STEP import.",
            "The whole outline is never treated as flexible; only declared bend zones bend.",
        ],
        "provenance": {
            "requirement": "GM26",
            "source": "docs/FPC_PCB.md",
        },
        "affected": [],
        "passed": safe,
        "intended": intended_rows,
        "forbidden": forbidden_rows,
        "pokaYokeViolation": hazard,
        "checkScope": check_scope,
        "insertionOrientations": insertion_orientations,
    }
