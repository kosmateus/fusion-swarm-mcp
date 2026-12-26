import json


def _service_path_check_point_in_polygon(
    point: list[float], polygon: list[list[float]]
) -> bool:
    inside = False
    previous = len(polygon) - 1
    for index in range(len(polygon)):
        current_x, current_y = polygon[index]
        previous_x, previous_y = polygon[previous]
        if (
            (current_y > point[1]) != (previous_y > point[1])
            and point[0]
            < (previous_x - current_x) * (point[1] - current_y)
            / (previous_y - current_y)
            + current_x
        ):
            inside = not inside
        previous = index
    return inside


def _service_path_check_point_segment_distance(
    point: list[float], start: list[float], end: list[float]
) -> float:
    delta_x = end[0] - start[0]
    delta_y = end[1] - start[1]
    relative_x = point[0] - start[0]
    relative_y = point[1] - start[1]
    denominator = delta_x * delta_x + delta_y * delta_y
    fraction = (
        (relative_x * delta_x + relative_y * delta_y) / denominator
        if denominator
        else 0.0
    )
    fraction = max(0.0, min(1.0, fraction))
    return _sheet_recipe_math.hypot(
        point[0] - (start[0] + fraction * delta_x),
        point[1] - (start[1] + fraction * delta_y),
    )


def _service_path_check_point_polygon_distance(
    point: list[float], polygon: list[list[float]]
) -> float:
    inside = _service_path_check_point_in_polygon(point, polygon)
    distance = min(
        _service_path_check_point_segment_distance(
            point, polygon[index], polygon[(index + 1) % len(polygon)]
        )
        for index in range(len(polygon))
    )
    return -distance if inside else distance


def _service_path_check_polygon_distance(
    first: list[list[float]], second: list[list[float]]
) -> float:
    return min(
        [
            _service_path_check_point_polygon_distance(point, second)
            for point in first
        ]
        + [
            _service_path_check_point_polygon_distance(point, first)
            for point in second
        ]
    )
