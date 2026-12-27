from typing import Protocol


class _ClearanceGridPoint(Protocol):
    x: float
    y: float
    z: float

    def copy(self) -> "_ClearanceGridPoint": ...

    def transformBy(self, matrix: object, /) -> bool: ...


class _ClearanceGridBoundingBox(Protocol):
    minPoint: _ClearanceGridPoint
    maxPoint: _ClearanceGridPoint


class _ClearanceGridBody(Protocol):
    isSolid: bool
    volume: float


class _ClearanceGridBoundedBody(Protocol):
    preciseBoundingBox: _ClearanceGridBoundingBox | None


class _ClearanceGridCollection(Protocol):
    count: int

    def item(self, index: int, /) -> object: ...


class _ClearanceGridOccurrence(Protocol):
    childOccurrences: _ClearanceGridCollection
    bRepBodies: _ClearanceGridCollection


class _ClearanceGridMeasureResult(Protocol):
    value: float
    positionOne: _ClearanceGridPoint
    positionTwo: _ClearanceGridPoint


class _ClearanceGridMeasureManager(Protocol):
    def measureMinimumDistance(
        self, first: object, second: object, /
    ) -> _ClearanceGridMeasureResult | None: ...


class _ClearanceGridTemporaryManager(Protocol):
    def copy(self, body: object, /) -> _ClearanceGridBody | None: ...

    def transform(self, body: object, matrix: object, /) -> bool: ...

    def booleanOperation(
        self, target: object, tool: object, operation: object, /
    ) -> bool: ...
