def _bearing_length_mm(
    manager: "_SheetRecipeUnitsManager", expression: object
) -> float:
    return _sheet_recipe_length(manager, expression) * 10.0


def _bearing_fit_from_clearance(
    check: str, clearance: float
) -> tuple[str, dict[str, object]]:
    fit = (
        "interference"
        if clearance < 0
        else "clearance"
        if clearance > 0
        else "transition"
    )
    return fit, {
        "check": check,
        "status": "pass",
        "fit": fit,
        "clearance": {"value": clearance, "units": "mm"},
    }


def _bearing_stack(
    document_name: str,
    document_creation_id: str,
    journal: float,
    seat: float,
    inner_bore: float,
    outer_od: float,
    shaft_fit: object,
    housing_fit: object,
    radial_internal_clearance: object,
    arrangement: str,
    fixed_ring: str | None,
    retainer: object,
    axial_load: object,
    axial_load_chain: str,
    checks: list[dict[str, object]],
) -> dict[str, object]:
    return {
        "schemaVersion": 1,
        "operation": "bearing.stack-check",
        "status": "pass",
        "success": True,
        "documentIdentity": {
            "creationId": document_creation_id,
            "name": document_name,
        },
        "units": {
            "length": "mm",
            "angle": "rad",
            "force": "N",
            "torque": "N*m",
            "pressure": "MPa",
        },
        "frame": {
            "space": "component",
            "component": {"kind": "component", "name": "root"},
        },
        "associativity": "snapshot",
        "warnings": [],
        "method": "GM16 fastener/mount/bearing/shaft/retention/snap evaluation",
        "limitations": [
            "No universal clearance, torque or fit is derived from diameter alone; use declared material/process/vendor data.",
            "Analytical evaluations; geometry does not certify strength, fatigue or assembly feasibility.",
            "No default preload is assumed; floating arrangement clearance is declared, not derived.",
        ],
        "provenance": {"requirement": "GM16", "source": "docs/FASTENERS.md"},
        "affected": [],
        "rings": {
            "innerBore": {"value": inner_bore, "units": "mm"},
            "outerOd": {"value": outer_od, "units": "mm"},
        },
        "journal": {"value": journal, "units": "mm"},
        "seat": {"value": seat, "units": "mm"},
        "shaftFit": shaft_fit,
        "housingFit": housing_fit,
        "radialInternalClearance": radial_internal_clearance,
        "arrangement": arrangement,
        "fixedRing": fixed_ring,
        "preload": "none declared (no default preload is assumed)",
        "retainer": retainer,
        "axialLoad": axial_load,
        "axialLoadChain": axial_load_chain,
        "checks": checks,
    }
