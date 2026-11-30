"""Read parameter values and metadata from the explicitly pinned document."""

_cad_cast = _cad_document_cast


def _param_inspect_names(
    collection: "_EntityFusionTypes.ParameterList", names: "list[str]"
) -> "JsonRecord":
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
