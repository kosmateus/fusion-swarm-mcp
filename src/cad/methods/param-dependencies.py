"""Report the parameter-equation dependencies exposed by Fusion."""

from typing import cast


def _param_dependencies_items(collection: object) -> list[object]:
    count = cast("int", getattr(collection, "count"))
    return [getattr(collection, "item")(index) for index in range(count)]


def _param_dependencies_unique(parameters: list[object], name: str) -> object:
    unique: list[object] = []
    for parameter in parameters:
        if not any(parameter == other for other in unique):
            unique.append(parameter)
    if len(unique) != 1:
        raise ValueError(
            "%s: expected one match, found %d" % ("Parameter " + name, len(unique))
        )
    return unique[0]


def _param_dependencies(
    design: object, data: dict[str, object]
) -> dict[str, object]:
    parameters = _param_dependencies_items(
        cast("object", getattr(design, "allParameters"))
    )
    if "name" in data:
        name = cast("str", data["name"])
        parameters = [
            _param_dependencies_unique(
                [
                    parameter
                    for parameter in parameters
                    if getattr(parameter, "name") == name
                ],
                name,
            )
        ]

    result: list[dict[str, object]] = []
    for parameter in parameters:
        row: dict[str, object] = {
            "name": cast("str", getattr(parameter, "name")),
            "expression": cast("str", getattr(parameter, "expression")),
        }
        for key, prop in (
            ("dependsOn", "dependencyParameters"),
            ("usedByParameters", "dependentParameters"),
        ):
            row[key] = (
                [
                    cast("str", getattr(dependency, "name"))
                    for dependency in _param_dependencies_items(
                        cast("object", getattr(parameter, prop))
                    )
                ]
                if hasattr(parameter, prop)
                else None
            )
        result.append(row)

    return {
        "parameters": result,
        "coverage": "partial",
        "limitations": [
            "Reports parameter equation dependencies exposed by Fusion, not every feature, geometry, script, or external design consumer.",
            "Null dependency lists mean the installed API does not expose that direction of dependency.",
        ],
    }
