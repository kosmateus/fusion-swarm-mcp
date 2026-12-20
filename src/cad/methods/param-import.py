"""Parameter-only Fusion execution for versioned data imports."""

import time as _param_import_time
from typing import Protocol as _PARAM_IMPORT_PROTOCOL
from typing import TYPE_CHECKING as _PARAM_IMPORT_TYPE_CHECKING

_PARAM_IMPORT_GROUP = "fmcad.dataImport.v1"

if _PARAM_IMPORT_TYPE_CHECKING:

    class _ParamImportAttribute(_PARAM_IMPORT_PROTOCOL):
        @property
        def value(self) -> str: ...

    class _ParamImportAttributes(_PARAM_IMPORT_PROTOCOL):
        def add(
            self, groupName: str, name: str, value: str, /
        ) -> object: ...

    class _ParamImportEntity(_PARAM_IMPORT_PROTOCOL):
        @property
        def attributes(self) -> _ParamImportAttributes: ...

    class _ParamImportReadableAttributes(_PARAM_IMPORT_PROTOCOL):
        def itemByName(
            self, groupName: str, name: str, /
        ) -> _ParamImportAttribute | None: ...

    class _ParamImportReadableEntity(_PARAM_IMPORT_PROTOCOL):
        @property
        def attributes(self) -> _ParamImportReadableAttributes: ...


def _param_import_budget(deadline: float) -> None:
    if _param_import_time.monotonic() > deadline:
        raise TimeoutError(
            "Data import budget exhausted; inspect partial state before retry"
        )


def _param_import_get(
    entity: "_ParamImportReadableEntity", name: str
) -> "dict[str, object] | None":
    value = entity.attributes.itemByName(_PARAM_IMPORT_GROUP, name)
    if value is None:
        return None
    stored_value = _cad_document_cast("object", json.loads(value.value))
    if not isinstance(stored_value, dict):
        raise ValueError("Stored import metadata must be an object")
    stored = _cad_document_cast("dict[str, object]", stored_value)
    return stored


def _param_import_put(
    entity: "_ParamImportEntity", name: str, value: "dict[str, object]"
) -> None:
    _param_apply_require_result(
        entity.attributes.add(
            _PARAM_IMPORT_GROUP, name, json.dumps(value, allow_nan=False)
        ),
        "Store import ownership",
    )


def _param_import_validate(
    plan: "dict[str, object]", existing_policy: str
) -> "list[dict[str, object]]":
    if type(plan.get("version")) is not int or plan["version"] != 1:
        raise ValueError("Unsupported data adapter version")
    if plan.get("operation") != "param.import":
        raise ValueError("Unsupported data import operation")
    for key in ("owner", "revision"):
        value = plan.get(key)
        if not isinstance(value, str) or not value:
            raise ValueError("Mutating data import requires " + key)
    if plan.get("onExisting") != existing_policy:
        raise ValueError("Import existing policy does not match its prepared payload")
    if not isinstance(plan.get("digest"), str):
        raise ValueError("Import digest must be text")
    if not isinstance(plan.get("provenance"), dict):
        raise ValueError("Import provenance must be an object")
    if not isinstance(plan.get("unresolved"), list) or not isinstance(
        plan.get("warnings"), list
    ):
        raise ValueError("Import unresolved and warnings must be arrays")
    max_items = plan.get("maxItems")
    budget_ms = plan.get("budgetMs")
    if (
        type(max_items) is not int
        or max_items < 1
        or max_items > 100000
        or type(budget_ms) is not int
        or budget_ms < 1
    ):
        raise ValueError("Import maxItems and budgetMs must be positive integers")
    result_value = plan.get("result")
    if not isinstance(result_value, dict):
        raise ValueError("Import result must be an object")
    result = _cad_document_cast("dict[str, object]", result_value)
    parameters = result.get("parameters")
    if not isinstance(parameters, list):
        raise ValueError("Parameter import must be a nonempty array")
    parameters = _cad_document_cast("list[dict[str, object]]", parameters)
    if not parameters or len(parameters) > max_items:
        raise ValueError("Parameter import exceeds maxItems")
    return parameters


def _param_import_validate_update(plan: "dict[str, object]") -> None:
    expected_revision = plan.get("expectedRevision")
    if not isinstance(expected_revision, str) or not expected_revision:
        raise ValueError("Update requires a nonempty expectedRevision")


def _param_import_owned(
    old: "_cad_document_fusion.Parameter",
    plan: "dict[str, object]",
    name: str,
) -> "dict[str, object]":
    readable = _cad_document_cast("_ParamImportReadableEntity", old)
    owned = _param_import_get(readable, "parameter")
    if owned is None:
        raise ValueError("Parameter is unowned: " + name)
    if owned.get("owner") != plan["owner"]:
        raise ValueError(name + ": ownership conflict")
    if owned.get("state") != _cad_parameter_numeric_snapshot(old):
        raise ValueError("Parameter changed outside import: " + name)
    return owned


def _param_import_existing_error(
    old: "_cad_document_fusion.Parameter",
    _plan: "dict[str, object]",
    name: str,
) -> None:
    raise ValueError(name + ": already exists (onExisting defaults to error)")


def _param_import_existing_reuse(
    old: "_cad_document_fusion.Parameter",
    plan: "dict[str, object]",
    name: str,
) -> None:
    owned = _param_import_owned(old, plan, name)
    if (
        owned.get("digest") != plan["digest"]
        or owned.get("revision") != plan["revision"]
    ):
        raise ValueError(name + ": reuse requires identical revision and content")


def _param_import_existing_update(
    old: "_cad_document_fusion.Parameter",
    plan: "dict[str, object]",
    name: str,
) -> None:
    owned = _param_import_owned(old, plan, name)
    if owned.get("revision") != plan["expectedRevision"]:
        raise ValueError(name + ": expectedRevision conflict")


def _param_import_prepare(
    plan: "dict[str, object]",
    design: "_cad_document_fusion.Design",
    deadline: float,
    existing_policy: str,
    check_existing: "Callable[[_cad_document_fusion.Parameter, dict[str, object], str], None]",
) -> "list[dict[str, object]]":
    parameters = _param_import_validate(plan, existing_policy)
    prepared: list[dict[str, object]] = []
    for row in parameters:
        _param_import_budget(deadline)
        name = _cad_document_cast("str", row["name"])
        old = _cad_document_cast(
            "_cad_document_fusion.Parameter | None",
            design.allParameters.itemByName(name),
        )
        if old is not None:
            check_existing(old, plan, name)
        parameter: dict[str, object] = {
            "name": name,
            "expression": row["expression"],
            "unit": row["unit"],
            "metadata": {
                "source": json.dumps(row["provenance"], sort_keys=True)
            },
        }
        if "comment" in row:
            parameter["comment"] = row["comment"]
        prepared.append(parameter)
    return prepared


def _param_import_write(
    design: "_cad_document_fusion.Design",
    specification: "dict[str, object]",
    deadline: float,
    writes: "list[str]",
    created: "list[dict[str, object]]",
    writer: "Callable[[_cad_document_fusion.Design, dict[str, object]], _cad_document_fusion.Parameter]",
) -> "_cad_document_fusion.Parameter":
    _param_import_budget(deadline)
    parameter = writer(design, specification)
    name = _cad_document_cast("str", specification["name"])
    writes.append(name)
    if specification["old"] is None:
        created.append(
            {
                "token": getattr(parameter, "entityToken", None),
                "kind": "parameter",
                "name": parameter.name,
            }
        )
    return parameter


def _param_import_execute(
    plan: "dict[str, object]",
    design: "_cad_document_fusion.Design",
    deadline: float,
    apply_parameters: "Callable[[list[dict[str, object]], Callable[[_cad_document_fusion.Design, dict[str, object]], _cad_document_fusion.Parameter]], dict[str, object]]",
    write_parameter: "Callable[[_cad_document_fusion.Design, dict[str, object]], _cad_document_fusion.Parameter]",
    existing_policy: str,
    check_existing: "Callable[[_cad_document_fusion.Parameter, dict[str, object], str], None]",
) -> "dict[str, object]":
    parameters = _param_import_prepare(
        plan, design, deadline, existing_policy, check_existing
    )
    result = apply_parameters(parameters, write_parameter)
    for row in _cad_document_cast(
        "list[dict[str, object]]",
        _cad_document_cast("dict[str, object]", plan["result"])["parameters"],
    ):
        _param_import_budget(deadline)
        name = _cad_document_cast("str", row["name"])
        parameter = _cad_document_cast(
            "_cad_document_fusion.Parameter | None",
            design.userParameters.itemByName(name),
        )
        if parameter is None:
            raise RuntimeError("Parameter disappeared after param.apply: " + name)
        _param_import_put(
            parameter,
            "parameter",
            {
                "owner": plan["owner"],
                "revision": plan["revision"],
                "digest": plan["digest"],
                "state": _cad_parameter_numeric_snapshot(parameter),
                "provenance": _cad_document_cast(
                    "dict[str, object]", row["provenance"]
                ),
            },
        )
    return dict(
        result,
        associativity="nativeExpression",
        regeneration="Fusion expression solver; reimport explicitly for source revisions",
    )
