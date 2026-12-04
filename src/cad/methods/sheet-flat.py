def _sheet_flat_result(
    thickness: float,
    flat_points: list[list[float]],
    flat_mapping: list[dict[str, object]],
    formed_points: list[list[float]],
    bend_table: list[dict[str, object]],
    total_developed: float,
) -> dict[str, object]:
    return {
        "status": "pass",
        "success": True,
        "representation": "external",
        "thickness": thickness,
        "flatCenterline": flat_points,
        "flatMapping": flat_mapping,
        "formedCenterline": formed_points,
        "bendTable": bend_table,
        "totalDevelopedLength": total_developed,
        "developedEqualsFormedNeutral": True,
        "scaled": False,
        "correspondence": [
            {
                "segment": item["index"],
                "flatPosition": item["position"],
                "developedLength": item["developedLength"],
            }
            for item in flat_mapping
        ],
        "association": "external recipe; no native flat-pattern associativity",
    }
