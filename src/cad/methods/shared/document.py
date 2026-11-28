"""Exact, non-activating document selection shared by CAD method wrappers."""

from typing import TYPE_CHECKING as _CAD_TYPE_CHECKING, Protocol as _CAD_PROTOCOL


if _CAD_TYPE_CHECKING:
    class _CadDataFile(_CAD_PROTOCOL):
        @property
        def id(self) -> str: ...

        @property
        def versionNumber(self) -> int: ...

    class _CadDocumentReferences(_CAD_PROTOCOL):
        @property
        def count(self) -> int: ...

    class _CadProducts(_CAD_PROTOCOL):
        def itemByProductType(self, product_type: str) -> object | None: ...

    class _CadDocument(_CAD_PROTOCOL):
        name: str
        creationId: str
        dataFile: _CadDataFile | None
        allDocumentReferences: _CadDocumentReferences
        products: _CadProducts

    class _CadDocuments(_CAD_PROTOCOL):
        @property
        def count(self) -> int: ...

        def item(self, index: int, /) -> _CadDocument: ...

    class _CadApplication(_CAD_PROTOCOL):
        documents: _CadDocuments | list[_CadDocument] | tuple[_CadDocument, ...]


def _cad_document_target(
    app: "_CadApplication", pin: "dict[str, object]"
) -> "_CadDocument":
    if not isinstance(pin, dict):
        raise ValueError("An exact document pin is required")
    name = pin.get("name")
    creation_id = pin.get("creationId")
    if not isinstance(name, str) or not name.strip():
        raise ValueError("document.name must be explicit")
    if (
        not isinstance(creation_id, str)
        or not creation_id
        or any(character.isspace() for character in creation_id)
        or creation_id.startswith("-")
    ):
        raise ValueError("document.creationId must be an exact identity")
    file_id = pin.get("fileId")
    version = pin.get("version")
    if file_id is not None and (
        not isinstance(file_id, str)
        or not file_id
        or any(character.isspace() for character in file_id)
        or file_id.startswith("-")
    ):
        raise ValueError("document.fileId must be an exact identity")
    if version is not None and (
        type(version) is not int or version < 1 or file_id is None
    ):
        raise ValueError("document.version requires a file pin and positive integer")

    collection = app.documents
    documents = (
        collection
        if isinstance(collection, (list, tuple))
        else [collection.item(index) for index in range(collection.count)]
    )
    matches: list[_CadDocument] = []
    for document in documents:
        if document.name != name:
            continue
        try:
            document.allDocumentReferences.count
        except AttributeError:
            pass
        except RuntimeError as error:
            if "non-top-level document" in str(error):
                continue
            if "Failed to get temporary file" not in str(error):
                raise
        matches.append(document)
    if len(matches) != 1:
        raise ValueError(
            "Document %s: expected one match, found %d" % (name, len(matches))
        )
    document = matches[0]
    if document.creationId != creation_id:
        raise ValueError(
            "doc-id mismatch for document %s: expected %s, got %s"
            % (name, creation_id, document.creationId)
        )

    if file_id is not None or version is not None:
        try:
            data_file = document.dataFile
        except RuntimeError as error:
            if "Failed to get temporary file" not in str(error):
                raise
            data_file = None
        if data_file is None:
            raise ValueError("doc-file-id cannot be verified for document %s" % name)
        if file_id is not None and data_file.id != file_id:
            raise ValueError(
                "doc-file-id mismatch for document %s: expected %s, got %s"
                % (name, file_id, data_file.id)
            )
        if version is not None:
            actual_version = data_file.versionNumber
            if actual_version != version:
                raise ValueError(
                    "document.version mismatch for document %s: expected %s, got %s"
                    % (name, version, actual_version)
                )
    return document


def _cad_document_design(document: "_CadDocument") -> "adsk.fusion.Design":
    import adsk.fusion

    design = adsk.fusion.Design.cast(
        document.products.itemByProductType("DesignProductType")
    )
    if design is None:
        raise ValueError(
            "Document has no Fusion Design product: " + document.name
        )
    return design
