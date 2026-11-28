"""Exact, non-activating document selection shared by CAD method wrappers."""

from typing import TYPE_CHECKING as _CAD_TYPE_CHECKING, Protocol as _CAD_PROTOCOL
from collections.abc import Callable


if _CAD_TYPE_CHECKING:
    import adsk.fusion as _CAD_FUSION

    class _CadDataFile(_CAD_PROTOCOL):
        @property
        def id(self) -> str: ...

        @property
        def versionNumber(self) -> int: ...

    class _CadDocumentReferences(_CAD_PROTOCOL):
        @property
        def count(self) -> int: ...

    class _CadProducts(_CAD_PROTOCOL):
        def itemByProductType(self, product_type: str, /) -> object | None: ...

    class _CadDocument(_CAD_PROTOCOL):
        @property
        def name(self) -> str: ...

        @property
        def creationId(self) -> str: ...

        @property
        def dataFile(self) -> _CadDataFile | None: ...

        @property
        def allDocumentReferences(self) -> _CadDocumentReferences: ...

        @property
        def products(self) -> _CadProducts: ...

    class _CadDocuments(_CAD_PROTOCOL):
        @property
        def count(self) -> int: ...

        def item(self, index: int, /) -> _CadDocument: ...

    class _CadApplication(_CAD_PROTOCOL):
        @property
        def documents(self) -> _CadDocuments | list[_CadDocument] | tuple[_CadDocument, ...]: ...

    class _CadPinDocumentReferences(_CAD_PROTOCOL):
        @property
        def count(self) -> int: ...

    class _CadPinDocument(_CAD_PROTOCOL):
        @property
        def name(self) -> str: ...

        @property
        def creationId(self) -> str: ...

        @property
        def allDocumentReferences(self) -> _CadPinDocumentReferences: ...

    class _CadPinDocuments(_CAD_PROTOCOL):
        @property
        def count(self) -> int: ...

        def item(self, index: int, /) -> _CadPinDocument: ...

    class _CadPinApplication(_CAD_PROTOCOL):
        @property
        def documents(self) -> _CadPinDocuments | list[_CadPinDocument] | tuple[_CadPinDocument, ...]: ...


def _cad_document_target(
    app: "_CadApplication", pin: object
) -> "_CadDocument":
    from typing import cast as _cad_document_cast

    if not isinstance(pin, dict):
        raise ValueError("An exact document pin is required")
    pin = _cad_document_cast("dict[str, object]", pin)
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


def _cad_document_pin_identity(
    pin: object,
) -> "tuple[dict[str, object], str, str]":
    from typing import cast as _cad_document_cast

    if not isinstance(pin, dict):
        raise ValueError("An exact document pin is required")
    pin = _cad_document_cast("dict[str, object]", pin)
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
    return pin, name, creation_id


def _cad_document_target_pin_identity(
    app: "_CadPinApplication", name: str, creation_id: str
) -> "_CadPinDocument":
    collection = app.documents
    documents = (
        collection
        if isinstance(collection, (list, tuple))
        else [collection.item(index) for index in range(collection.count)]
    )
    matches: list[_CadPinDocument] = []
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
    return document


def _cad_document_pin_validate_file_id(pin: "dict[str, object]") -> None:
    file_id = pin.get("fileId")
    if file_id is not None and (
        not isinstance(file_id, str)
        or not file_id
        or any(character.isspace() for character in file_id)
        or file_id.startswith("-")
    ):
        raise ValueError("document.fileId must be an exact identity")


def _cad_document_pin_validate_version(pin: "dict[str, object]") -> None:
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


def _cad_document_pin_data_file(document: object, name: str) -> object:
    from typing import cast as _cad_document_cast

    try:
        data_file = _cad_document_cast("object", getattr(document, "dataFile"))
    except RuntimeError as error:
        if "Failed to get temporary file" not in str(error):
            raise
        data_file = None
    if data_file is None:
        raise ValueError("doc-file-id cannot be verified for document %s" % name)
    return data_file


def _cad_document_pin_verify_file_id(
    document: object, pin: "dict[str, object]", name: str
) -> None:
    from typing import cast as _cad_document_cast

    file_id = pin.get("fileId")
    data_file = _cad_document_pin_data_file(document, name)
    actual_file_id = _cad_document_cast("str", getattr(data_file, "id"))
    if actual_file_id != file_id:
        raise ValueError(
            "doc-file-id mismatch for document %s: expected %s, got %s"
            % (name, file_id, actual_file_id)
        )


def _cad_document_pin_verify_version(
    document: object, pin: "dict[str, object]", name: str
) -> None:
    from typing import cast as _cad_document_cast

    file_id = pin.get("fileId")
    version = pin.get("version")
    data_file = _cad_document_pin_data_file(document, name)
    actual_file_id = _cad_document_cast("str", getattr(data_file, "id"))
    if actual_file_id != file_id:
        raise ValueError(
            "doc-file-id mismatch for document %s: expected %s, got %s"
            % (name, file_id, actual_file_id)
        )
    actual_version = _cad_document_cast(
        "int", getattr(data_file, "versionNumber")
    )
    if actual_version != version:
        raise ValueError(
            "document.version mismatch for document %s: expected %s, got %s"
            % (name, version, actual_version)
        )


def _cad_document_design(document: object) -> "_CAD_FUSION.Design":
    import adsk.fusion
    from typing import cast as _cad_document_cast

    products = _cad_document_cast("_CadProducts", getattr(document, "products"))
    design_cast = _cad_document_cast(
        "Callable[[object], _CAD_FUSION.Design | None]",
        getattr(adsk.fusion.Design, "cast"),
    )
    design = design_cast(products.itemByProductType("DesignProductType"))
    if design is None:
        document_name = _cad_document_cast("str", getattr(document, "name"))
        raise ValueError(
            "Document has no Fusion Design product: " + document_name
        )
    return design
