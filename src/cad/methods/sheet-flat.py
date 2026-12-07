def _sheet_flat_formed_walk(
    segments: list[dict[str, object]],
    neutral_radii: dict[int, float],
    axis_vectors: dict[str, list[float]],
) -> list[list[float]]:
    position = [0.0, 0.0, 0.0]
    tangent = [1.0, 0.0, 0.0]
    points = [list(position)]
    for segment in segments:
        if _sheet_recipe_cast(str, segment["type"]) == "flat":
            segment_length = _sheet_recipe_cast(float, segment["length"])
            position = _sheet_recipe_vadd(
                position, _sheet_recipe_vscale(tangent, segment_length)
            )
        else:
            index = _sheet_recipe_cast(int, segment["index"])
            angle = _sheet_recipe_cast(float, segment["angle"])
            axis = axis_vectors[_sheet_recipe_cast(str, segment["axis"])]
            radius = neutral_radii[index]
            inward = _sheet_recipe_vunit(
                _sheet_recipe_vcross(axis, tangent)
            )
            if angle < 0:
                inward = _sheet_recipe_vscale(inward, -1.0)
            center = _sheet_recipe_vadd(
                position, _sheet_recipe_vscale(inward, radius)
            )
            end_radial = _sheet_recipe_rotate(
                _sheet_recipe_vscale(inward, -1.0), axis, angle
            )
            position = _sheet_recipe_vadd(
                center, _sheet_recipe_vscale(end_radial, radius)
            )
            tangent = _sheet_recipe_rotate(tangent, axis, angle)
        points.append(list(position))
    return points


def _sheet_flat_positive_formed_walk(
    segments: list[dict[str, object]],
    neutral_radii: dict[int, float],
    axis_vectors: dict[str, list[float]],
) -> list[list[float]]:
    position = [0.0, 0.0, 0.0]
    tangent = [1.0, 0.0, 0.0]
    points = [list(position)]
    for segment in segments:
        if _sheet_recipe_cast(str, segment["type"]) == "flat":
            segment_length = _sheet_recipe_cast(float, segment["length"])
            position = _sheet_recipe_vadd(
                position, _sheet_recipe_vscale(tangent, segment_length)
            )
        else:
            index = _sheet_recipe_cast(int, segment["index"])
            angle = _sheet_recipe_cast(float, segment["angle"])
            axis = axis_vectors[_sheet_recipe_cast(str, segment["axis"])]
            radius = neutral_radii[index]
            inward = _sheet_recipe_vunit(
                _sheet_recipe_vcross(axis, tangent)
            )
            center = _sheet_recipe_vadd(
                position, _sheet_recipe_vscale(inward, radius)
            )
            end_radial = _sheet_recipe_rotate(
                _sheet_recipe_vscale(inward, -1.0), axis, angle
            )
            position = _sheet_recipe_vadd(
                center, _sheet_recipe_vscale(end_radial, radius)
            )
            tangent = _sheet_recipe_rotate(tangent, axis, angle)
        points.append(list(position))
    return points


def _sheet_flat_negative_formed_walk(
    segments: list[dict[str, object]],
    neutral_radii: dict[int, float],
    axis_vectors: dict[str, list[float]],
) -> list[list[float]]:
    position = [0.0, 0.0, 0.0]
    tangent = [1.0, 0.0, 0.0]
    points = [list(position)]
    for segment in segments:
        if _sheet_recipe_cast(str, segment["type"]) == "flat":
            segment_length = _sheet_recipe_cast(float, segment["length"])
            position = _sheet_recipe_vadd(
                position, _sheet_recipe_vscale(tangent, segment_length)
            )
        else:
            index = _sheet_recipe_cast(int, segment["index"])
            angle = _sheet_recipe_cast(float, segment["angle"])
            axis = axis_vectors[_sheet_recipe_cast(str, segment["axis"])]
            radius = neutral_radii[index]
            inward = _sheet_recipe_vunit(
                _sheet_recipe_vcross(axis, tangent)
            )
            inward = _sheet_recipe_vscale(inward, -1.0)
            center = _sheet_recipe_vadd(
                position, _sheet_recipe_vscale(inward, radius)
            )
            end_radial = _sheet_recipe_rotate(
                _sheet_recipe_vscale(inward, -1.0), axis, angle
            )
            position = _sheet_recipe_vadd(
                center, _sheet_recipe_vscale(end_radial, radius)
            )
            tangent = _sheet_recipe_rotate(tangent, axis, angle)
        points.append(list(position))
    return points


def _sheet_flat_signed_formed_walk(
    segments: list[dict[str, object]],
    neutral_radii: dict[int, float],
    axis_vectors: dict[str, list[float]],
) -> list[list[float]]:
    position = [0.0, 0.0, 0.0]
    tangent = [1.0, 0.0, 0.0]
    points = [list(position)]
    for segment in segments:
        if _sheet_recipe_cast(str, segment["type"]) == "flat":
            segment_length = _sheet_recipe_cast(float, segment["length"])
            position = _sheet_recipe_vadd(
                position, _sheet_recipe_vscale(tangent, segment_length)
            )
        else:
            index = _sheet_recipe_cast(int, segment["index"])
            angle = _sheet_recipe_cast(float, segment["angle"])
            axis = axis_vectors[_sheet_recipe_cast(str, segment["axis"])]
            radius = neutral_radii[index]
            inward = _sheet_recipe_vunit(
                _sheet_recipe_vcross(axis, tangent)
            )
            inward = _sheet_recipe_vscale(
                inward, _sheet_recipe_cast(float, segment["inwardSign"])
            )
            center = _sheet_recipe_vadd(
                position, _sheet_recipe_vscale(inward, radius)
            )
            end_radial = _sheet_recipe_rotate(
                _sheet_recipe_vscale(inward, -1.0), axis, angle
            )
            position = _sheet_recipe_vadd(
                center, _sheet_recipe_vscale(end_radial, radius)
            )
            tangent = _sheet_recipe_rotate(tangent, axis, angle)
        points.append(list(position))
    return points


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
