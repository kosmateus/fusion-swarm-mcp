"""Exact, non-activating document selection shared by CAD method wrappers."""

from typing import TYPE_CHECKING as _CAD_TYPE_CHECKING, Protocol as _CAD_PROTOCOL
from typing import cast as _cad_document_cast
from collections.abc import Callable
import adsk.fusion as _cad_document_fusion


if _CAD_TYPE_CHECKING:
    import adsk.core

    __swarm_document__: adsk.core.Document

    from typing import Generic as _CAD_GENERIC
    from typing import TypeVar as _CAD_TYPEVAR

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

    class _CadPinFileDataFile(_CAD_PROTOCOL):
        @property
        def id(self) -> str: ...

    class _CadPinVersionDataFile(_CadPinFileDataFile, _CAD_PROTOCOL):
        @property
        def versionNumber(self) -> int: ...

    _CadPinDocumentT = _CAD_TYPEVAR(
        "_CadPinDocumentT", bound=_CadPinDocument, covariant=True
    )
    _CadPinApplicationT = _CAD_TYPEVAR(
        "_CadPinApplicationT", bound=_CadPinDocument, covariant=True
    )
    class _CadPinDocuments(_CAD_PROTOCOL, _CAD_GENERIC[_CadPinDocumentT]):
        @property
        def count(self) -> int: ...

        def item(self, index: int, /) -> _CadPinDocumentT: ...

    class _CadPinApplication(_CAD_PROTOCOL, _CAD_GENERIC[_CadPinApplicationT]):
        @property
        def documents(
            self,
        ) -> _CadPinDocuments[_CadPinApplicationT]: ...

    class _CadPinFileIdDocument(_CadPinDocument, _CAD_PROTOCOL):
        @property
        def dataFile(self) -> _CadPinFileDataFile | None: ...

    class _CadPinVersionDocument(_CadPinDocument, _CAD_PROTOCOL):
        @property
        def dataFile(self) -> _CadPinVersionDataFile | None: ...

    class _CadDataFile(_CadPinVersionDataFile, _CAD_PROTOCOL): ...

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
        def allDocumentReferences(self) -> _CadPinDocumentReferences: ...

        @property
        def products(self) -> _CadProducts: ...

    class _CadDocuments(_CAD_PROTOCOL):
        @property
        def count(self) -> int: ...

        def item(self, index: int, /) -> _CadDocument: ...

    class _CadApplication(_CAD_PROTOCOL):
        @property
        def documents(
            self,
        ) -> _CadDocuments | list[_CadDocument] | tuple[_CadDocument, ...]: ...


def _cad_document_target(
    app: "_CadApplication", pin: object
) -> "_CadDocument":
    pin, name, creation_id = _cad_document_pin_identity(pin)
    file_id = pin.get("fileId")
    version = pin.get("version")
    if version is not None:
        _cad_document_pin_validate_version(pin)
    else:
        _cad_document_pin_validate_file_id(pin)
    collection = app.documents
    documents = (
        list(collection)
        if isinstance(collection, (list, tuple))
        else [collection.item(index) for index in range(collection.count)]
    )
    document = _cad_document_target_identity(documents, name, creation_id)
    if version is not None:
        _cad_document_pin_verify_version(document, pin, name)
    elif file_id is not None:
        _cad_document_pin_verify_file_id(document, pin, name)
    return document


def _cad_document_pin_names(pin: object) -> "tuple[str, str]":
    if not isinstance(pin, dict):
        raise ValueError("An exact document pin is required")
    return _cad_document_pin_fields(_cad_document_cast("dict[str, object]", pin))


def _cad_document_pin_fields(pin: "dict[str, object]") -> "tuple[str, str]":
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
    return name, creation_id


def _cad_document_pin_identity(
    pin: object,
) -> "tuple[dict[str, object], str, str]":
    name, creation_id = _cad_document_pin_names(pin)
    return _cad_document_cast("dict[str, object]", pin), name, creation_id


def _cad_document_target_identity(
    documents: "list[_CadPinApplicationT]", name: str, creation_id: str
) -> "_CadPinApplicationT":
    matches: list[_CadPinApplicationT] = []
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


def _cad_document_pin_file_id_data_file(
    document: "_CadPinFileIdDocument", name: str
) -> "_CadPinFileDataFile":
    try:
        data_file = document.dataFile
    except RuntimeError as error:
        if "Failed to get temporary file" not in str(error):
            raise
        data_file = None
    if data_file is None:
        raise ValueError("doc-file-id cannot be verified for document %s" % name)
    return data_file


def _cad_document_pin_version_data_file(
    document: "_CadPinVersionDocument", name: str
) -> "_CadPinVersionDataFile":
    try:
        data_file = document.dataFile
    except RuntimeError as error:
        if "Failed to get temporary file" not in str(error):
            raise
        data_file = None
    if data_file is None:
        raise ValueError("doc-file-id cannot be verified for document %s" % name)
    return data_file


def _cad_document_pin_verify_file_id(
    document: "_CadPinFileIdDocument", pin: "dict[str, object]", name: str
) -> None:
    file_id = pin.get("fileId")
    data_file = _cad_document_pin_file_id_data_file(document, name)
    actual_file_id = data_file.id
    if actual_file_id != file_id:
        raise ValueError(
            "doc-file-id mismatch for document %s: expected %s, got %s"
            % (name, file_id, actual_file_id)
        )


def _cad_document_pin_verify_version(
    document: "_CadPinVersionDocument", pin: "dict[str, object]", name: str
) -> None:
    file_id = pin.get("fileId")
    version = pin.get("version")
    data_file = _cad_document_pin_version_data_file(document, name)
    actual_file_id = data_file.id
    if actual_file_id != file_id:
        raise ValueError(
            "doc-file-id mismatch for document %s: expected %s, got %s"
            % (name, file_id, actual_file_id)
        )
    actual_version = data_file.versionNumber
    if type(actual_version) is not int or actual_version != version:
        raise ValueError(
            "document.version mismatch for document %s: expected %s, got %s"
            % (name, version, actual_version)
        )


def _cad_document_design(document: object) -> "_cad_document_fusion.Design":
    products = _cad_document_cast("_CadProducts", getattr(document, "products"))
    design_cast = _cad_document_cast(
        "Callable[[object], _cad_document_fusion.Design | None]",
        getattr(_cad_document_fusion.Design, "cast"),
    )
    design = design_cast(products.itemByProductType("DesignProductType"))
    if design is None:
        document_name = _cad_document_cast("str", getattr(document, "name"))
        raise ValueError(
            "Document has no Fusion Design product: " + document_name
        )
    return design
