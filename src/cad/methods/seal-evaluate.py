"""Read-only GM15 evaluation of an installed O-ring seal."""

import math as _seal_evaluate_math


def _seal_evaluate_fields(
    data: object,
    required: tuple[str, ...],
    optional: tuple[str, ...] = (),
) -> dict[str, object]:
    if not isinstance(data, dict):
        raise ValueError("Command data must be an object")
    fields = _cad_cast("dict[str, object]", data)
    missing = set(required) - fields.keys()
    unknown = fields.keys() - set(required) - set(optional)
    if missing or unknown:
        raise ValueError(
            "Missing inputs: %s; unsupported inputs: %s"
            % (sorted(missing), sorted(unknown))
        )
    return fields


def _seal_evaluate_mm(
    ctx: "CadRootExpressionContext", expression: object
) -> float:
    return ctx.length(expression) * 10.0


def _seal_evaluate_fraction(value: object, label: str) -> float:
    if (
        isinstance(value, bool)
        or not isinstance(value, (int, float))
        or not _seal_evaluate_math.isfinite(value)
    ):
        raise ValueError(label + " must be a finite number")
    number = float(value)
    if not 0.0 <= number <= 1.0:
        raise ValueError(label + " must be in [0, 1.0]")
    return number


def _seal_evaluate_o_ring_dimensions(
    ctx: "CadRootExpressionContext", o_ring: object
) -> dict[str, float]:
    if not isinstance(o_ring, dict):
        raise ValueError("oRing must be an object with id and cs")
    ring = _seal_evaluate_fields(
        _cad_cast("dict[str, object]", o_ring), ("id", "cs")
    )
    inner = _seal_evaluate_mm(ctx, ring["id"])
    cs = _seal_evaluate_mm(ctx, ring["cs"])
    if inner <= 0 or cs <= 0 or cs >= inner:
        raise ValueError("o-ring id and cs must be positive with cs < id")
    mean = (inner + cs) / 2.0
    cross_radius = cs / 2.0
    volume = (
        2.0
        * _seal_evaluate_math.pi
        * _seal_evaluate_math.pi
        * mean
        * cross_radius
        * cross_radius
    )
    return {"cs": cs, "volume": volume}


def _seal_evaluate_state(
    ctx: "CadRootExpressionContext",
    data: object,
    optional_fields: tuple[str, ...],
) -> tuple[dict[str, object], dict[str, float], float, float]:
    fields = _seal_evaluate_fields(
        data,
        ("schemaVersion", "frame", "oRing", "gland"),
        optional_fields,
    )
    if fields.get("schemaVersion") != 1 or fields.get("frame") != "component":
        raise ValueError(
            "seal.evaluate requires schemaVersion:1 and frame:component"
        )

    dims = _seal_evaluate_o_ring_dimensions(ctx, fields["oRing"])
    gland_value = fields["gland"]
    if not isinstance(gland_value, dict):
        raise ValueError("gland must be an object")
    gland = _seal_evaluate_fields(
        _cad_cast("dict[str, object]", gland_value), ("depth", "width")
    )
    depth = _seal_evaluate_mm(ctx, gland["depth"])
    width = _seal_evaluate_mm(ctx, gland["width"])
    if depth <= 0 or width <= 0:
        raise ValueError("gland depth and width must be positive")

    return fields, dims, depth, width


def _seal_evaluate_swell(value: object, cs: float) -> float:
    swell = _seal_evaluate_fraction(value, "swell")
    return cs * _seal_evaluate_math.sqrt(1.0 + swell)


def _seal_evaluate_stretch(value: object, cs: float) -> float:
    if (
        isinstance(value, bool)
        or not isinstance(value, (int, float))
        or not _seal_evaluate_math.isfinite(value)
    ):
        raise ValueError("stretch must be a finite number")
    stretch = float(value)
    if not 0.0 <= stretch <= 10.0:
        raise ValueError("stretch must be in [0, 10.0]")
    if stretch <= 0.0:
        raise ValueError("stretch must be positive")
    return cs / _seal_evaluate_math.sqrt(stretch)


def _seal_evaluate_type(fields: dict[str, object]) -> None:
    if fields["type"] not in ("radial", "face", "dynamic"):
        raise ValueError("type must be radial, face or dynamic")


def _seal_evaluate_result(
    fields: dict[str, object],
    dims: dict[str, float],
    depth: float,
    width: float,
    cs_installed: float,
) -> tuple[dict[str, object], str]:
    squeeze = (cs_installed - depth) / cs_installed
    fill = (
        (_seal_evaluate_math.pi / 4.0)
        * cs_installed
        * cs_installed
        / (depth * width)
    )
    gland_volume = depth * width
    seal_area = (
        _seal_evaluate_math.pi / 4.0
    ) * cs_installed * cs_installed
    checks: list[dict[str, object]] = []
    status = "pass"

    if squeeze <= 0 or squeeze >= 1:
        checks.append(
            {
                "check": "squeeze",
                "status": "fail",
                "value": squeeze,
                "message": "squeeze must be in (0, 1); installed cs must exceed groove depth",
            }
        )
        status = "fail"
    else:
        checks.append({"check": "squeeze", "status": "pass", "value": squeeze})

    if fill <= 0:
        checks.append({"check": "fill", "status": "fail", "value": fill})
        status = "fail"
    else:
        checks.append({"check": "fill", "status": "pass", "value": fill})

    if seal_area > gland_volume:
        checks.append(
            {
                "check": "gland-volume",
                "status": "fail",
                "value": {"sealArea": seal_area, "glandVolume": gland_volume},
                "message": "installed seal cross-section exceeds the groove area",
            }
        )
        status = "fail"
    else:
        checks.append(
            {
                "check": "gland-volume",
                "status": "pass",
                "value": {"sealArea": seal_area, "glandVolume": gland_volume},
            }
        )

    result: dict[str, object] = {
        "type": fields.get("type", "radial"),
        "squeeze": squeeze,
        "fill": fill,
        "sealCrossArea": {"value": seal_area, "units": "mm^2"},
        "glandCrossArea": {"value": gland_volume, "units": "mm^2"},
        "oRingVolume": {"value": dims["volume"], "units": "mm^3"},
        "installedCs": {"value": cs_installed, "units": "mm"},
        "installedEnvelope": "geometric groove fit only; no material/sealing solution is implied",
        "checks": checks,
    }
    return result, status


def _seal_evaluate_no_gap(result: dict[str, object]) -> None:
    checks = _cad_cast("list[dict[str, object]]", result["checks"])
    checks.append(
        {
            "check": "extrusion-gap",
            "status": "notEvaluated",
            "message": "no diametral clearance declared",
        }
    )


def _seal_evaluate_gap_without_limit(
    ctx: "CadRootExpressionContext",
    fields: dict[str, object],
    result: dict[str, object],
) -> None:
    gap = _seal_evaluate_mm(ctx, fields["gap"])
    checks = _cad_cast("list[dict[str, object]]", result["checks"])
    checks.append(
        {
            "check": "extrusion-gap",
            "status": "notEvaluated",
            "value": {"value": gap, "units": "mm"},
            "message": "extrusion gap limit requires pressure and material hardness data; not derived from diameter",
        }
    )


def _seal_evaluate_gap_with_limit(
    ctx: "CadRootExpressionContext",
    fields: dict[str, object],
    result: dict[str, object],
    status: str,
) -> str:
    gap = _seal_evaluate_mm(ctx, fields["gap"])
    limit = _seal_evaluate_mm(ctx, fields["extrusionGapLimit"])
    for field in ("pressure", "hardness"):
        declaration = fields[field]
        if not isinstance(declaration, str) or not declaration.strip():
            raise ValueError(field + " must be a nonempty string declaration")

    ok = gap <= limit
    checks = _cad_cast("list[dict[str, object]]", result["checks"])
    checks.append(
        {
            "check": "extrusion-gap",
            "status": "pass" if ok else "fail",
            "value": {"value": gap, "units": "mm"},
            "limit": {"value": limit, "units": "mm"},
        }
    )
    return "fail" if not ok else status


def _seal_evaluate_gap_with_limit_without_basis(
    ctx: "CadRootExpressionContext",
    fields: dict[str, object],
    result: dict[str, object],
) -> None:
    gap = _seal_evaluate_mm(ctx, fields["gap"])
    limit = _seal_evaluate_mm(ctx, fields["extrusionGapLimit"])
    checks = _cad_cast("list[dict[str, object]]", result["checks"])
    checks.append(
        {
            "check": "extrusion-gap",
            "status": "notEvaluated",
            "value": {"value": gap, "units": "mm"},
            "limit": {"value": limit, "units": "mm"},
            "message": "extrusion gap limit requires declared pressure and material hardness data",
        }
    )


def _seal_evaluate_hard_stop(
    ctx: "CadRootExpressionContext",
    fields: dict[str, object],
    result: dict[str, object],
    status: str,
) -> str:
    hard_value = fields["hardStop"]
    if not isinstance(hard_value, dict):
        raise ValueError("hardStop must be an object")
    hard = _seal_evaluate_fields(
        _cad_cast("dict[str, object]", hard_value), ("clearance",)
    )
    clearance = _seal_evaluate_mm(ctx, hard["clearance"])
    checks = _cad_cast("list[dict[str, object]]", result["checks"])
    checks.append(
        {
            "check": "hard-stop",
            "status": "pass" if clearance >= 0 else "fail",
            "clearance": {"value": clearance, "units": "mm"},
        }
    )
    return "fail" if clearance < 0 else status


def _seal_evaluate_contract(
    result: dict[str, object],
    status: str,
    document_identity: "JsonRecord",
    component_ref: "JsonRecord | None",
) -> dict[str, object]:
    contract: dict[str, object] = {
        "schemaVersion": 1,
        "operation": "seal.evaluate",
        "status": status,
        "success": status == "pass",
        "documentIdentity": document_identity,
        "units": {
            "length": "mm",
            "angle": "rad",
            "volume": "mm^3",
            "ratio": "1",
        },
        "frame": {"space": "component", "component": component_ref},
        "associativity": "snapshot",
        "warnings": [],
        "method": "GM15 seal geometry and seal-sequence resolution",
        "limitations": [
            "Geometry is a geometric envelope; it does not certify leak-tightness, contact pressure or service life.",
            "Gland values come from declared dimensions/tolerances, never from diameter alone.",
        ],
        "provenance": {"requirement": "GM15", "source": "docs/SEALS.md"},
        "affected": [],
    }
    contract.update(result)
    return contract


def seal_evaluate(ctx: "CadContext", data: object) -> dict[str, object]:
    optional_fields = (
        "type",
        "gap",
        "swell",
        "stretch",
        "extrusionGapLimit",
        "pressure",
        "hardness",
        "hardStop",
    )
    fields, dims, depth, width = _seal_evaluate_state(
        ctx, data, optional_fields
    )
    cs_installed = dims["cs"]
    if "swell" in fields:
        cs_installed = _seal_evaluate_swell(fields["swell"], cs_installed)
    if "stretch" in fields:
        cs_installed = _seal_evaluate_stretch(fields["stretch"], cs_installed)
    if "type" in fields:
        _seal_evaluate_type(fields)
    result, status = _seal_evaluate_result(
        fields, dims, depth, width, cs_installed
    )
    if "gap" in fields:
        if "extrusionGapLimit" in fields:
            if "pressure" in fields and "hardness" in fields:
                status = _seal_evaluate_gap_with_limit(
                    ctx, fields, result, status
                )
            else:
                _seal_evaluate_gap_with_limit_without_basis(
                    ctx, fields, result
                )
        else:
            _seal_evaluate_gap_without_limit(ctx, fields, result)
    else:
        _seal_evaluate_no_gap(result)
    if "hardStop" in fields:
        status = _seal_evaluate_hard_stop(ctx, fields, result, status)

    identity: "JsonRecord" = {
        "creationId": ctx.doc.creationId,
        "name": ctx.doc.name,
    }
    component_ref = None
    try:
        component_ref = ctx.ref(ctx.component)
    except Exception:
        component_ref = None
    return _seal_evaluate_contract(result, status, identity, component_ref)
