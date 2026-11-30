"""Validated numeric user-parameter updates for Fusion designs."""

import json
import math
import re

_cad_cast = _cad_document_cast

def _param_apply_items(collection: object) -> list[object]:
    count = _cad_document_cast("int", getattr(collection, "count"))
    return [getattr(collection, "item")(index) for index in range(count)]


def _param_apply_require_result(result: object, operation: str) -> object:
    if result is None or result is False:
        raise RuntimeError(
            operation + " failed; inspect the document for partial changes"
        )
    return result


def _param_apply_expression_require_dimensions(expression: str) -> None:
    words = _cad_document_cast(
        "list[str]",
        re.findall(
            r"[A-Za-z_][A-Za-z_0-9]*",
            re.sub(
                r"(?<![A-Za-z_0-9])(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?",
                "",
                expression,
            ),
        ),
    )
    constants = {
        "pi",
        "PI",
        "e",
        "sin",
        "cos",
        "tan",
        "asin",
        "acos",
        "atan",
        "atan2",
        "sqrt",
        "abs",
        "min",
        "max",
        "floor",
        "ceil",
        "round",
        "exp",
        "log",
        "ln",
    }
    if not any(word not in constants for word in words):
        raise ValueError(
            "Explicit units or a parameter reference are required: " + expression
        )


def _param_apply_expression(
    manager: "adsk.core.UnitsManager",
    expression: object,
    units: str,
) -> tuple[str, float]:
    if not isinstance(expression, str) or not expression.strip():
        raise ValueError("Dimension expressions must be nonempty strings with units or parameter references")
    expression = expression.strip()
    _param_apply_expression_require_dimensions(expression)
    if not manager.isValidExpression(expression, units):
        raise ValueError(
            "Invalid or incompatible expression %r for units %r"
            % (expression, units)
        )
    if manager.isValidExpression(expression, "cm/cm"):
        raise ValueError(
            "Dimensionless expression cannot implicitly acquire units: " + expression
        )
    value = manager.evaluateExpression(expression, units)
    if not math.isfinite(value):
        raise ValueError("Expression evaluated to a non-finite value: " + expression)
    return expression, value


def _param_apply_expression_unitless(
    manager: "adsk.core.UnitsManager",
    expression: object,
    _units: str,
) -> tuple[str, float]:
    if not isinstance(expression, str) or not expression.strip():
        raise ValueError("Dimension expressions must be nonempty strings with units or parameter references")
    expression = expression.strip()
    requested_units = "cm/cm"
    if not manager.isValidExpression(expression, requested_units):
        raise ValueError(
            "Invalid or incompatible expression %r for units %r"
            % (expression, "")
        )
    value = manager.evaluateExpression(expression, requested_units)
    if not math.isfinite(value):
        raise ValueError("Expression evaluated to a non-finite value: " + expression)
    return expression, value


def _param_apply_expression_flexible(
    manager: "adsk.core.UnitsManager",
    expression: object,
    units: str,
) -> tuple[str, float]:
    if not isinstance(expression, str) or not expression.strip():
        raise ValueError("Dimension expressions must be nonempty strings with units or parameter references")
    expression = expression.strip()
    if units:
        _param_apply_expression_require_dimensions(expression)
    requested_units = units or "cm/cm"
    if not manager.isValidExpression(expression, requested_units):
        raise ValueError(
            "Invalid or incompatible expression %r for units %r"
            % (expression, units)
        )
    if units and manager.isValidExpression(expression, "cm/cm"):
        raise ValueError(
            "Dimensionless expression cannot implicitly acquire units: " + expression
        )
    value = manager.evaluateExpression(expression, requested_units)
    if not math.isfinite(value):
        raise ValueError("Expression evaluated to a non-finite value: " + expression)
    return expression, value


def _param_apply_expression_input(
    expression: object, _unit: str
) -> str:
    if not isinstance(expression, str) or not expression.strip():
        raise ValueError(
            "Parameter expression must be a nonempty string; only unitless values may be numeric"
        )
    return expression.strip()


def _param_apply_expression_input_unitless(
    expression: object, _unit: str
) -> str:
    if type(expression) in (int, float):
        if not math.isfinite(_cad_document_cast("int | float", expression)):
            raise ValueError("Unitless value must be finite")
        expression = str(expression)
    if not isinstance(expression, str) or not expression.strip():
        raise ValueError(
            "Parameter expression must be a nonempty string; only unitless values may be numeric"
        )
    return expression.strip()


def _param_apply_expression_input_flexible(
    expression: object, unit: str
) -> str:
    if unit == "" and type(expression) in (int, float):
        if not math.isfinite(_cad_document_cast("int | float", expression)):
            raise ValueError("Unitless value must be finite")
        expression = str(expression)
    if not isinstance(expression, str) or not expression.strip():
        raise ValueError(
            "Parameter expression must be a nonempty string; only unitless values may be numeric"
        )
    return expression.strip()


def _param_apply_plan(
    design: "_cad_document_fusion.Design",
    data: object,
    prepare_expression: "Callable[[object, str], str]",
) -> tuple[
    dict[str, dict[str, object]], dict[str, "_cad_document_fusion.Parameter"]
]:
    if not isinstance(data, dict):
        raise TypeError("Operation data must be an object")
    data = _cad_document_cast("dict[str, object]", data)
    if "parameters" not in data:
        raise ValueError("Missing inputs: ['parameters']; unsupported inputs: []")
    specifications = data["parameters"]
    if not isinstance(specifications, list) or not specifications:
        raise ValueError("parameters must be a nonempty array")
    specifications = _cad_document_cast("list[object]", specifications)
    all_parameters = _cad_document_cast(
        "list[_cad_document_fusion.Parameter]",
        _param_apply_items(design.allParameters),
    )
    user_parameter_items = _cad_document_cast(
        "list[_cad_document_fusion.Parameter]",
        _param_apply_items(design.userParameters),
    )
    all_by_name = {parameter.name: parameter for parameter in all_parameters}
    user_by_name = {parameter.name: parameter for parameter in user_parameter_items}
    pending: dict[str, dict[str, object]] = {}
    for specification_value in specifications:
        if not isinstance(specification_value, dict):
            raise ValueError(
                "Parameter entries accept name, expression, unit, comment, metadata only"
            )
        specification = _cad_document_cast(
            "dict[str, object]", specification_value
        )
        if set(specification) - {
            "name",
            "expression",
            "unit",
            "comment",
            "metadata",
        }:
            raise ValueError(
                "Parameter entries accept name, expression, unit, comment, metadata only"
            )
        name = specification.get("name")
        if not isinstance(name, str) or not re.fullmatch(
            r"[A-Za-z_][A-Za-z_0-9]*", name
        ):
            raise ValueError("Parameter name must be an ASCII identifier")
        if name in pending:
            raise ValueError("Duplicate parameter in batch: " + name)
        if name in all_by_name and name not in user_by_name:
            raise ValueError("Cannot overwrite a model parameter: " + name)
        old = user_by_name.get(name)
        unit = specification.get("unit", old.unit if old else None)
        if not isinstance(unit, str):
            raise ValueError(
                "New parameters require unit; use an empty string for unitless counts"
            )
        if unit.lower() == "text":
            raise ValueError(
                "Text parameters are unsupported; param.apply handles numeric parameters only"
            )
        if old and unit != old.unit:
            raise ValueError("Changing parameter unit is unsupported: " + name)
        previous = _cad_parameter_numeric_snapshot(old) if old else {}
        expression = prepare_expression(specification.get("expression"), unit)
        comment = specification.get("comment", previous.get("comment", ""))
        metadata = dict(
            _cad_document_cast("dict[str, object]", previous.get("metadata", {}))
        )
        additions = specification.get("metadata", {})
        if not isinstance(comment, str) or not isinstance(additions, dict):
            raise ValueError(
                "comment must be text; metadata accepts protected, source, tolerance only"
            )
        additions = _cad_document_cast("dict[str, object]", additions)
        if set(additions) - {"protected", "source", "tolerance"}:
            raise ValueError(
                "comment must be text; metadata accepts protected, source, tolerance only"
            )
        if "protected" in additions and type(additions["protected"]) is not bool:
            raise ValueError("metadata.protected must be boolean")
        if "source" in additions and not isinstance(additions["source"], str):
            raise ValueError("metadata.source must be text")
        metadata.update(additions)
        changed = not old or (
            re.sub(r"\s+", "", expression)
            != re.sub(r"\s+", "", old.expression)
            or comment != old.comment
            or metadata != previous["metadata"]
        )
        pending[name] = {
            "name": name,
            "old": old,
            "previous": previous,
            "expression": expression.strip(),
            "unit": unit,
            "comment": comment,
            "metadata": metadata,
            "changed": changed,
        }

    return pending, all_by_name


def _param_apply_expand(
    design: "_cad_document_fusion.Design",
    plan: tuple[
        dict[str, dict[str, object]], dict[str, "_cad_document_fusion.Parameter"]
    ],
) -> tuple[dict[str, dict[str, object]], dict[str, str], list[str]]:
    pending, all_by_name = plan
    expressions = {
        name: parameter.expression for name, parameter in all_by_name.items()
    }
    expressions.update(
        {
            name: _cad_document_cast("str", specification["expression"])
            for name, specification in pending.items()
        }
    )
    expanded: dict[str, str] = {}
    visiting: set[str] = set()
    order: list[str] = []

    def expand(name: str) -> str:
        if name in expanded:
            return expanded[name]
        if name in visiting:
            raise ValueError("Cyclic parameter dependency involving " + name)
        visiting.add(name)
        expression = expressions[name]
        if name not in pending and all_by_name[name].unit:
            expression = design.unitsManager.standardizeExpression(
                expression, all_by_name[name].unit
            )
            if not expression:
                raise ValueError(
                    "Cannot standardize existing parameter expression: " + name
                )
        expression = re.sub(
            r"\b[A-Za-z_][A-Za-z_0-9]*\b",
            lambda match: (
                "(" + expand(match[0]) + ")"
                if match[0] in expressions
                else match[0]
            ),
            expression,
        )
        visiting.remove(name)
        expanded[name] = expression
        if name in pending:
            order.append(name)
        return expression

    for name in pending:
        expand(name)
    return pending, expanded, order


def _param_apply_reject_existing(
    plan: tuple[
        dict[str, dict[str, object]], dict[str, "_cad_document_fusion.Parameter"]
    ],
) -> None:
    pending, _ = plan
    for name, specification in pending.items():
        if specification["old"] is not None and specification["changed"]:
            raise ValueError("Updating %s requires overwrite: true" % name)


def _param_apply_require_confirm(
    plan: tuple[
        dict[str, dict[str, object]], dict[str, "_cad_document_fusion.Parameter"]
    ],
) -> None:
    pending, _ = plan
    for specification in pending.values():
        if (
            specification["old"] is not None
            and specification["changed"]
        ):
            previous = _cad_document_cast(
                "dict[str, object]", specification["previous"]
            )
            metadata = _cad_document_cast(
                "dict[str, object]", previous["metadata"]
            )
            if metadata.get("protected") is True:
                raise ValueError("This operation requires confirm: true")


def _param_apply_validate(
    design: "_cad_document_fusion.Design",
    plan: tuple[dict[str, dict[str, object]], dict[str, str], list[str]],
    expression_validator: "Callable[[adsk.core.UnitsManager, object, str], tuple[str, float]]",
) -> None:
    pending, expanded, order = plan
    for name in order:
        specification = pending[name]
        unit = _cad_document_cast("str", specification["unit"])
        expression_validator(
            design.unitsManager,
            expanded[name],
            unit,
        )
        tolerance = _cad_document_cast(
            "dict[str, object]", specification["metadata"]
        ).get(
            "tolerance"
        )
        if tolerance is not None:
            if not isinstance(tolerance, str):
                raise ValueError(
                    "metadata.tolerance must be a nonnegative expression in parameter units"
                )
            if (
                expression_validator(
                    design.unitsManager,
                    tolerance,
                    unit,
                )[1]
                < 0
            ):
                raise ValueError("metadata.tolerance cannot be negative")


def _param_apply_create(
    design: "_cad_document_fusion.Design", specification: dict[str, object]
) -> "_cad_document_fusion.Parameter":
    name = _cad_document_cast("str", specification["name"])
    return _cad_document_cast(
        "_cad_document_fusion.Parameter",
        _param_apply_require_result(
            design.userParameters.add(
                name,
                adsk.core.ValueInput.createByString(
                    _cad_document_cast("str", specification["expression"])
                ),
                _cad_document_cast("str", specification["unit"]),
                _cad_document_cast("str", specification["comment"]),
            ),
            "Create parameter " + name,
        ),
    )


def _param_apply_upsert(
    design: "_cad_document_fusion.Design", specification: dict[str, object]
) -> "_cad_document_fusion.Parameter":
    parameter = _cad_document_cast(
        "_cad_document_fusion.Parameter | None", specification["old"]
    )
    if parameter is None:
        return _param_apply_create(design, specification)
    parameter.expression = _cad_document_cast(
        "str", specification["expression"]
    )
    parameter.comment = _cad_document_cast("str", specification["comment"])
    return parameter


def _param_apply_parameter_result(
    parameter: "_cad_document_fusion.Parameter", specification: dict[str, object]
) -> dict[str, object]:
    if specification["changed"]:
        metadata = _cad_document_cast(
            "dict[str, object]", specification["metadata"]
        )
        if metadata:
            _param_apply_require_result(
                parameter.attributes.add(
                    _ENTITY_PARAMETER_GROUP,
                    "metadata",
                    json.dumps(metadata, allow_nan=False),
                ),
                "Store parameter metadata",
            )
    return dict(
        _cad_parameter_numeric_snapshot(parameter),
        changed=specification["changed"],
    )


def _param_apply_write(
    design: "_cad_document_fusion.Design",
    plan: tuple[dict[str, dict[str, object]], dict[str, str], list[str]],
    write_parameter: "Callable[[_cad_document_fusion.Design, dict[str, object]], _cad_document_fusion.Parameter]",
) -> dict[str, object]:
    pending, _, order = plan
    result: list[object] = []
    created: list[object] = []
    for name in order:
        specification = pending[name]
        if specification["changed"]:
            parameter = write_parameter(design, specification)
            if specification["old"] is None:
                created.append(
                    {
                        "token": getattr(parameter, "entityToken", None),
                        "kind": "parameter",
                        "name": parameter.name,
                    }
                )
        else:
            parameter = _cad_document_cast(
                "_cad_document_fusion.Parameter", specification["old"]
            )
        result.append(_param_apply_parameter_result(parameter, specification))
    return {
        "parameters": result,
        "prevalidated": True,
        "atomic": False,
        "created": created,
    }
