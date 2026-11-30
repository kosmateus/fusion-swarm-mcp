from typing import cast


def checkpoint_open(
    app: "adsk.core.Application",
    source_document: "adsk.core.Document",
    source_path: str,
) -> dict[str, object]:
    path = _cad_readonly_input_path(source_path, "path")
    _cad_readonly_input_suffix_check(path, (".f3d",))
    _cad_readonly_input_file(path)

    manager = app.importManager
    if not hasattr(manager, "createFusionArchiveImportOptions"):
        raise ValueError(
            "Installed Fusion lacks createFusionArchiveImportOptions; "
            "update Fusion or import using the UI"
        )
    options = cast(
        "adsk.core.FusionArchiveImportOptions | None",
        manager.createFusionArchiveImportOptions(str(path)),
    )
    if not options:
        raise RuntimeError(
            "Create import options failed; inspect the document for partial changes"
        )
    imported_document = cast(
        "adsk.core.Document | None", manager.importToNewDocument(options)
    )
    if not imported_document:
        raise RuntimeError(
            "Import to new document failed; inspect the document for partial changes"
        )

    try:
        data_file = source_document.dataFile
    except RuntimeError as error:
        if (
            type(error) is not RuntimeError
            or str(error) != "3 : Failed to get temporary file"
        ):
            raise
        data_file = None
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
