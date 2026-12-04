import adsk.core
import json


def _fastener_schedule_row(item: "JsonObject") -> "JsonObject":
    torque = item.get("torque")
    process = item.get("process")
    material = item.get("material")
    row: "JsonObject" = {
        "id": item["id"],
        "torque": torque,
        "process": process,
        "material": material,
        "vendor": item.get("vendor"),
        "torqueStatus": "declared" if isinstance(torque, str) else "missing",
        "processStatus": "declared" if isinstance(process, str) else "missing",
        "materialStatus": "declared" if isinstance(material, str) else "missing",
    }
    if (
        not isinstance(torque, str)
        or not isinstance(process, str)
        or not isinstance(material, str)
    ):
        row["complete"] = False
    else:
        row["complete"] = True
    return row


def _fastener_schedule_row_without_screw(item: "JsonObject") -> "JsonObject":
    row = _fastener_schedule_row(item)
    row["stack"] = None
    return row


def _fastener_schedule_row_with_stack(
    ctx: "_FastenerStackContext", item: "JsonObject"
) -> "JsonObject":
    row = _fastener_schedule_row(item)
    try:
        row["stack"] = _fastener_stack(
            ctx,
            {
                "schemaVersion": 1,
                "frame": "component",
                "screw": item["screw"],
                "stack": item["stack"],
                "torque": item.get("torque"),
            },
        )
    except Exception:
        row["stack"] = None
    return row


def fastener_schedule(
    ctx: "_FastenerContractContext", rows: list["JsonObject"]
) -> "JsonObject":
    missing: list["JsonValue"] = [
        row["id"] for row in rows if row["complete"] is False
    ]
    result: "JsonObject" = {
        "count": len(rows),
        "rows": rows,
        "missingData": missing,
        "note": "Torque, process and material are declared vendor/process data; missing entries are reported, never fabricated.",
    }
    return _fastener_contract(
        ctx,
        "fastener.schedule",
        result,
        status="unknown" if missing else "pass",
        limitations=[
            "No torque or fit is derived from fastener diameter; the schedule reports declared data only."
        ],
    )
