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


def _seal_evaluate_mm(ctx: "CadContext", expression: object) -> float:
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
    ctx: "CadContext", o_ring: object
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


def _seal_evaluate_contract(
    ctx: "CadContext", result: dict[str, object], status: str
) -> dict[str, object]:
    doc = ctx.doc
    identity = {
        "creationId": doc.creationId,
        "name": doc.name,
    }
    component = None
    try:
        component = ctx.ref(ctx.component)
    except Exception:
        component = None

    contract: dict[str, object] = {
        "schemaVersion": 1,
        "operation": "seal.evaluate",
        "status": status,
        "success": status == "pass",
        "documentIdentity": identity,
        "units": {
            "length": "mm",
            "angle": "rad",
            "volume": "mm^3",
            "ratio": "1",
        },
        "frame": {"space": "component", "component": component},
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
    fields = _seal_evaluate_fields(
        data,
        ("schemaVersion", "frame", "oRing", "gland"),
        ("type", "gap", "swell", "stretch", "extrusionGapLimit", "hardStop"),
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

    swell = _seal_evaluate_fraction(fields.get("swell", 0.0), "swell")
    cs_installed = dims["cs"] * _seal_evaluate_math.sqrt(1.0 + swell)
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

    if "gap" in fields:
        gap = _seal_evaluate_mm(ctx, fields["gap"])
        limit = (
            _seal_evaluate_mm(ctx, fields["extrusionGapLimit"])
            if "extrusionGapLimit" in fields
            else None
        )
        if limit is None:
            checks.append(
                {
                    "check": "extrusion-gap",
                    "status": "notEvaluated",
                    "value": {"value": gap, "units": "mm"},
                    "message": "extrusion gap limit requires pressure and material hardness data; not derived from diameter",
                }
            )
        else:
            ok = gap <= limit
            checks.append(
                {
                    "check": "extrusion-gap",
                    "status": "pass" if ok else "fail",
                    "value": {"value": gap, "units": "mm"},
                    "limit": {"value": limit, "units": "mm"},
                }
            )
            status = "fail" if not ok else status
    else:
        checks.append(
            {
                "check": "extrusion-gap",
                "status": "notEvaluated",
                "message": "no diametral clearance declared",
            }
        )

    if "hardStop" in fields:
        hard_value = fields["hardStop"]
        if not isinstance(hard_value, dict):
            raise ValueError("hardStop must be an object")
        hard = _seal_evaluate_fields(
            _cad_cast("dict[str, object]", hard_value), ("clearance",)
        )
        clearance = _seal_evaluate_mm(ctx, hard["clearance"])
        checks.append(
            {
                "check": "hard-stop",
                "status": "pass" if clearance >= 0 else "fail",
                "clearance": {"value": clearance, "units": "mm"},
            }
        )
        status = "fail" if clearance < 0 else status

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
    return _seal_evaluate_contract(ctx, result, status)
