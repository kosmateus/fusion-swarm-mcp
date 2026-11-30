"""Callable parameter helpers for an already selected transaction design."""


def _param_apply_transaction(
    design: "_cad_document_fusion.Design",
    parameters: object,
    prepare_expression: "Callable[[object, str], str]",
    expression_validator: "Callable[[_EntityCoreTypes.UnitsManager, object, str], tuple[str, float]]",
    guard: "Callable[[tuple[dict[str, dict[str, object]], dict[str, _cad_document_fusion.Parameter]]], None] | None",
    write_parameter: "Callable[[_cad_document_fusion.Design, dict[str, object]], _cad_document_fusion.Parameter]",
) -> dict[str, object]:
    plan = _param_apply_plan(
        design, {"parameters": parameters}, prepare_expression
    )
    if guard is not None:
        guard(plan)
    plan = _param_apply_expand(design, plan)
    _param_apply_validate(design, plan, expression_validator)
    return _param_apply_write(design, plan, write_parameter)


def _parameter_transaction_expressions(
    design: "_cad_document_fusion.Design", names: object
) -> list[str]:
    if not isinstance(names, list):
        raise ValueError("names must be an array of parameter names")
    raw_names = _cad_document_cast("list[object]", names)
    validated_names: list[str] = []
    for name in raw_names:
        if not isinstance(name, str):
            raise ValueError("names must be an array of parameter names")
        validated_names.append(name)
    parameters = _cad_document_cast(
        "list[_EntityFusionTypes.Parameter]",
        _param_apply_items(design.userParameters),
    )
    expressions: list[str] = []
    for name in validated_names:
        matches: list["_EntityFusionTypes.Parameter"] = []
        for parameter in parameters:
            if parameter.name == name and not any(
                parameter == existing for existing in matches
            ):
                matches.append(parameter)
        if len(matches) != 1:
            raise ValueError(
                "Parameter %s: expected one match, found %d" % (name, len(matches))
            )
        expressions.append(matches[0].expression)
    return expressions
