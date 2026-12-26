"""Named component-local datum frame metadata."""
import math
import re


_DATUM_FRAME_LIMITATION = (
    "Not a native coordinate-system feature. Reapply explicit inputs to update; "
    "parameter/placement changes invalidate this metadata snapshot."
)


def _datum_frame_point(design: "adsk.fusion.Design", value: object) -> list[float]:
    if not isinstance(value, (list, tuple)):
        raise ValueError("Point requires three length expressions")
    values = _cad_cast("list[object] | tuple[object, ...]", value)
    if len(values) != 3:
        raise ValueError("Point requires three length expressions")
    manager = design.unitsManager
    constants = {
        "pi", "PI", "e", "sin", "cos", "tan", "asin", "acos", "atan",
        "atan2", "sqrt", "abs", "min", "max", "floor", "ceil", "round",
        "exp", "log", "ln",
    }
    result: list[float] = []
    for item in values:
        if not isinstance(item, str) or not item.strip():
            raise ValueError(
                "Dimension expressions must be nonempty strings with units or parameter references"
            )
        expression = item.strip()
        words = _cad_cast(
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
        if not any(word not in constants for word in words):
            raise ValueError(
                "Explicit units or a parameter reference are required: "
                + expression
            )
        if not manager.isValidExpression(expression, "cm"):
            raise ValueError(
                "Invalid or incompatible expression %r for units 'cm'"
                % expression
            )
        if manager.isValidExpression(expression, "cm/cm"):
            raise ValueError(
                "Dimensionless expression cannot implicitly acquire units: "
                + expression
            )
        amount = manager.evaluateExpression(expression, "cm")
        if not math.isfinite(amount):
            raise ValueError(
                "Expression evaluated to a non-finite value: " + expression
            )
        result.append(amount)
    return result


def _datum_frame_reference_unavailable(
    _ctx: "CadContext", _reference: object, _kind: str | None
) -> "adsk.core.Base":
    raise ValueError("This datum.frame input does not resolve references")


def _datum_frame_vector(value: object) -> list[float]:
    if not isinstance(value, (list, tuple)):
        raise ValueError("Vector requires three finite unitless numbers")
    values = _cad_cast("list[object] | tuple[object, ...]", value)
    if len(values) != 3 or any(
        type(item) not in (int, float)
        or not math.isfinite(_cad_cast("int | float", item))
        for item in values
    ):
        raise ValueError("Vector requires three finite unitless numbers")
    return _cad_direction(values)


def _datum_frame_basis(
    origin: list[float], x_axis: list[float], y_axis: list[float]
) -> list[int | float]:
    if abs(sum(x * y for x, y in zip(x_axis, y_axis))) > 1e-9:
        raise ValueError("Frame axes must be perpendicular")
    z_axis = [
        x_axis[1] * y_axis[2] - x_axis[2] * y_axis[1],
        x_axis[2] * y_axis[0] - x_axis[0] * y_axis[2],
        x_axis[0] * y_axis[1] - x_axis[1] * y_axis[0],
    ]
    return _entity_matrix(
        [
            value
            for row in range(3)
            for value in (x_axis[row], y_axis[row], z_axis[row], origin[row])
        ]
        + [0, 0, 0, 1]
    )


def _datum_frame_sketch_matrix(
    ctx: "CadContext", reference: object
) -> list[int | float]:
    sketch = ctx.resolve(reference, "sketch")
    native = _cad_cast(
        "adsk.fusion.Sketch",
        getattr(sketch, "nativeObject", None) or sketch,
    )
    points = [
        _entity_sketch_model_point(native, point)
        for point in ((0, 0, 0), (1, 0, 0), (0, 1, 0), (0, 0, 1))
    ]
    local = _entity_matrix(
        [
            points[column + 1][row] - points[0][row]
            if column < 3
            else points[0][row]
            for row in range(3)
            for column in range(4)
        ]
        + [0, 0, 0, 1]
    )
    component = _cad_owner(sketch)
    if component is None:
        raise ValueError("Sketch frame has no owning component")
    return _entity_matrix(local)


def _datum_frame_scope_matrix(
    ctx: "CadContext", frame: "JsonObject"
) -> list[int | float]:
    _cad_context_scope(ctx, frame)
    return _cad_cast("list[int | float]", list(_ENTITY_IDENTITY))


def _datum_frame_named_matrix(
    component: "adsk.fusion.Component",
    name: str,
) -> list[int | float]:
    attribute = _cad_cast(
        "adsk.core.Attribute | None",
        component.attributes.itemByName(_ENTITY_FRAME_GROUP, name),
    )
    if attribute is None:
        raise ValueError("Unknown named datum frame: " + name)
    stored = _cad_cast("object", json.loads(attribute.value))
    if not isinstance(stored, dict) or "matrix" not in stored:
        raise ValueError("Stored datum frame is malformed")
    return _entity_matrix(_cad_cast("list[object]", stored["matrix"]))


def _datum_frame_contract(
    ctx: "CadContext", result: "JsonObject"
) -> "JsonObject":
    ctx.assert_identity()
    document = ctx.doc
    data_file = _cad_cast(
        "adsk.core.DataFile | None", getattr(document, "dataFile", None)
    )
    result.update(
        schemaVersion=1,
        operation="datum.frame",
        success=True,
        status="pass",
        documentIdentity={
            "creationId": document.creationId,
            "name": document.name,
            "dataFileId": data_file.id if data_file is not None else None,
        },
        units={"length": "cm", "angle": "rad", "vector": "unitless"},
        frame=result["sourceFrame"],
        associativity="snapshot",
        warnings=[],
        method="Fusion SDK / shared GM03 rigid frames",
        provenance={"inputs": "caller", "nativeAcceptance": "pending"},
        limitations=[_DATUM_FRAME_LIMITATION],
    )
    return result


def datum_frame_error(
    ctx: "CadContext", data: "JsonObject", matrix: "Sequence[int | float]"
) -> "JsonObject":
    ctx.assert_identity()
    name = data["name"]
    if not isinstance(name, str) or not name.strip():
        raise ValueError("name must be nonempty text")
    if "schemaVersion" in data and (
        type(data["schemaVersion"]) is not int or data["schemaVersion"] != 1
    ):
        raise ValueError("schemaVersion must be 1")
    if data.get("mode", "metadata") != "metadata":
        raise ValueError("Only frame mode metadata is supported")
    frame = data.get("frame", "component")
    origin = _entity_xyz(matrix, _datum_frame_point(ctx.design, data["origin"]))
    x_axis = _cad_direction(_entity_xyz(matrix, _datum_frame_vector(data["xAxis"]), True))
    y_axis = _cad_direction(_entity_xyz(matrix, _datum_frame_vector(data["yAxis"]), True))
    result: "JsonObject" = {
        "schemaVersion": 1,
        "name": name,
        "kind": "frame",
        "representation": "named transform metadata",
        "component": _cad_basic_reference_ref_root(ctx, ctx.component),
        "matrix": _datum_frame_basis(origin, x_axis, y_axis),
        "lengthUnits": "cm",
        "space": "component local",
        "parametric": False,
        "associativity": "snapshot",
        "originExpressions": data["origin"],
        "xAxis": x_axis,
        "yAxis": y_axis,
        "sourceFrame": frame,
    }
    existing = _cad_cast(
        "adsk.core.Attribute | None",
        ctx.component.attributes.itemByName(_ENTITY_FRAME_GROUP, name),
    )
    policy = data.get("onExisting", "error")
    if policy not in ("error", "reuse", "update"):
        raise ValueError("onExisting must be error, reuse or update")
    if policy == "update" and data.get("confirm") is not True:
        raise ValueError("Datum frame update requires confirm:true")
    record: "JsonObject | None" = None
    if existing is not None:
        stored = _cad_cast("object", json.loads(existing.value))
        if not isinstance(stored, dict):
            raise ValueError("Existing frame metadata is malformed")
        record = _cad_cast("JsonObject", stored)
        if (
            record.get("representation") != "named transform metadata"
            or record.get("lengthUnits") != "cm"
            or ctx.resolve(record.get("component"), "component") != ctx.component
        ):
            raise ValueError(
                "Existing frame metadata ownership, units or representation mismatch"
            )
    if existing is not None and policy == "error":
        raise ValueError("Datum frame already exists; choose reuse or confirmed update")
    if existing is not None and record == result:
        changed = False
    elif existing is not None and policy == "reuse":
        raise ValueError("Frame reuse mismatch; confirm an explicit update")
    else:
        if existing is not None and data.get("confirm") is not True:
            raise ValueError("Replacing datum frame metadata requires confirm:true")
        _cad_require_result(
            ctx.component.attributes.add(
                _ENTITY_FRAME_GROUP, name, json.dumps(result)
            ),
            "Store frame metadata",
        )
        changed = True
    result["changed"] = changed
    return _datum_frame_contract(ctx, result)
