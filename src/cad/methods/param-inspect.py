"""Read parameter values and metadata from the explicitly pinned document."""

_cad_cast = _cad_document_cast


def _param_inspect_model_names(
    design: "_EntityFusionTypes.Design", names: "list[str]"
) -> "JsonRecord":
    collection: "_EntityFusionTypes.ParameterList" = design.allParameters
    parameters: "list[_EntityFusionTypes.Parameter]" = []
    for name in names:
        matches: "list[_EntityFusionTypes.Parameter]" = []
        for index in range(collection.count):
            parameter = collection.item(index)
            if parameter.name == name:
                matches.append(parameter)
        parameters.append(_cad_unique(matches, "Parameter " + name))
    return {
        "parameters": [
            _cad_parameter_snapshot(parameter) for parameter in parameters
        ]
    }


def _param_inspect(
    design: "_EntityFusionTypes.Design", data: "JsonObject"
) -> "JsonRecord":
    unknown = data.keys() - {"names", "includeModel"}
    if unknown:
        raise ValueError(
            "Missing inputs: []; unsupported inputs: %s" % sorted(unknown)
        )
    if "includeModel" in data and type(data["includeModel"]) is not bool:
        raise ValueError("includeModel must be boolean")
    names = data.get("names")
    if names is not None and (
        not isinstance(names, list) or any(not isinstance(name, str) for name in names)
    ):
        raise ValueError("names must be an array of parameter names")
    names = _cad_cast("list[str] | None", names)
    collection = (
        design.allParameters
        if data.get("includeModel") is True
        else design.userParameters
    )
    parameters = [collection.item(index) for index in range(collection.count)]
    if names is not None:
        parameters = [
            _cad_unique(
                [parameter for parameter in parameters if parameter.name == name],
                "Parameter " + name,
            )
            for name in names
        ]
    return {
        "parameters": [
            _cad_parameter_snapshot(parameter) for parameter in parameters
        ]
    }
