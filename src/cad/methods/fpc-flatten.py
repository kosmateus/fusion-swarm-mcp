def _fpc_flatten_literal_measure(
    manager: "_SheetRecipeUnitsManager", expression: str, units: str
) -> float:
    expression = expression.strip()
    if not manager.isValidExpression(expression, units):
        raise ValueError(
            "Invalid or incompatible expression %r for units %r"
            % (expression, units)
        )
    value = manager.evaluateExpression(expression, units)
    if not _sheet_recipe_math.isfinite(value):
        raise ValueError("Expression evaluated to a non-finite value: " + expression)
    return value


def _fpc_flatten_contract(
    document_name: str,
    flat_centerline: list[list[float]],
    neutral_length: float,
    bend_length: float,
) -> dict[str, object]:
    return {
        "schemaVersion": 1,
        "operation": "fpc.flatten",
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
        "flatCenterline": flat_centerline,
        "flatNeutralLength": neutral_length,
        "foldedNeutralLength": neutral_length,
        "neutralLengthPreserved": True,
        "scaled": False,
        "straightenedBendLengths": bend_length,
        "status": "pass",
        "success": True,
    }
