from typing import Protocol


class _JointPlanarEntity(Protocol):
    @property
    def objectType(self) -> str: ...

    @property
    def isValid(self) -> bool: ...

    @property
    def entityToken(self) -> str: ...

    @property
    def nativeObject(self) -> "_JointPlanarEntity | None": ...

    @property
    def assemblyContext(self) -> "_cad_document_fusion.Occurrence | None": ...


class _JointPlanarComponentEntity(_JointPlanarEntity, Protocol):
    @property
    def component(self) -> "_cad_document_fusion.Component": ...


class _JointPlanarBodyEntity(_JointPlanarEntity, Protocol):
    @property
    def body(self) -> "_cad_document_fusion.BRepBody": ...


class _JointPlanarAxisEntity(_JointPlanarEntity, Protocol):
    @property
    def geometry(self) -> object: ...
