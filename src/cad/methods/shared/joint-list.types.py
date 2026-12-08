from typing import Protocol


class _JointListDocument(Protocol):
    @property
    def name(self) -> str: ...

    @property
    def creationId(self) -> str: ...

    @property
    def isValid(self) -> bool: ...


class _JointListComponent(Protocol):
    @property
    def entityToken(self) -> object: ...

    @property
    def name(self) -> object: ...


class _JointListOccurrence(Protocol):
    @property
    def entityToken(self) -> object: ...

    @property
    def name(self) -> object: ...

    @property
    def fullPathName(self) -> object: ...

    @property
    def component(self) -> _JointListComponent: ...


class _JointListJoint(Protocol):
    @property
    def entityToken(self) -> object: ...

    @property
    def name(self) -> object: ...

    @property
    def parentComponent(self) -> _JointListComponent: ...

    @property
    def occurrenceOne(self) -> _JointListOccurrence | None: ...

    @property
    def occurrenceTwo(self) -> _JointListOccurrence | None: ...

    @property
    def isSuppressed(self) -> bool: ...


class _JointListMotionJoint(Protocol):
    @property
    def jointMotion(self) -> object | None: ...


class _JointListItemCollection(Protocol):
    @property
    def count(self) -> int: ...

    def item(self, index: int, /) -> _JointListJoint: ...


class _JointListOccurrenceCollection(Protocol):
    @property
    def count(self) -> int: ...

    def item(self, index: int, /) -> _JointListOccurrence: ...


class _JointListOccurrenceRoot(_JointListComponent, Protocol):
    @property
    def allOccurrences(self) -> _JointListOccurrenceCollection: ...


class _JointListRegularComponent(_JointListComponent, Protocol):
    @property
    def joints(self) -> _JointListItemCollection: ...


class _JointListAsBuiltComponent(_JointListComponent, Protocol):
    @property
    def asBuiltJoints(self) -> _JointListItemCollection: ...


class _JointListBothComponent(_JointListComponent, Protocol):
    @property
    def joints(self) -> _JointListItemCollection: ...

    @property
    def asBuiltJoints(self) -> _JointListItemCollection: ...


class _JointListDesign(Protocol):
    @property
    def parentDocument(self) -> _JointListDocument: ...

    @property
    def rootComponent(self) -> _JointListComponent: ...


class _JointListResolvableDesign(_JointListDesign, Protocol):
    def findEntityByToken(self, token: str, /) -> list[object]: ...
