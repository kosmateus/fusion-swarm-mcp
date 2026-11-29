from typing import cast


def checkpoint_open(
    app: "adsk.core.Application",
    source_document: "adsk.core.Document",
    data: object,
) -> dict[str, object]:
    if not isinstance(data, dict):
        raise ValueError("checkpoint.open data must be an object")
    inputs = cast("dict[str, object]", data)
    missing = {"path"} - inputs.keys()
    unsupported = inputs.keys() - {"path"}
    if missing or unsupported:
        raise ValueError(
            "Missing inputs: %s; unsupported inputs: %s"
            % (sorted(missing), sorted(unsupported))
        )

    path = _cad_readonly_input_path(inputs["path"], "path")
    _cad_readonly_input_suffix_check(path, (".f3d",))
    _cad_readonly_input_file(path)

    manager = app.importManager
    if not hasattr(manager, "createFusionArchiveImportOptions"):
        raise ValueError(
            "Installed Fusion lacks createFusionArchiveImportOptions; "
            "update Fusion or import using the UI"
        )
    options_result = cast(
        "object | None", manager.createFusionArchiveImportOptions(str(path))
    )
    if options_result is None or options_result is False:
        raise RuntimeError(
            "Create import options failed; inspect the document for partial changes"
        )
    options = cast("adsk.core.ImportOptions", options_result)
    imported_result = cast(
        "object | None", manager.importToNewDocument(options)
    )
    if imported_result is None or imported_result is False:
        raise RuntimeError(
            "Import to new document failed; inspect the document for partial changes"
        )

    imported_document = cast("adsk.core.Document", imported_result)
    data_file = cast("adsk.core.DataFile | None", source_document.dataFile)
    return {
        "document": {
            "name": imported_document.name,
            "creationId": imported_document.creationId,
        },
        "sourceDocument": {
            "creationId": source_document.creationId,
            "name": source_document.name,
            "dataFileId": data_file.id if data_file is not None else None,
        },
        "newUnsavedDocument": True,
        "pathHost": "machine running Fusion",
        "historyReconstructed": False,
    }
