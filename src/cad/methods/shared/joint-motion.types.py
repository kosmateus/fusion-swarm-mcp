from typing import Protocol


class _CadJointMotionItemCollection(Protocol):
    @property
    def count(self) -> int: ...

    def item(self, index: int, /) -> object: ...


class _CadJointMotionSnapshots(Protocol):
    @property
    def hasPendingSnapshot(self) -> bool: ...

    def add(self) -> object | None: ...


class _CadJointMotionTimeline(Protocol):
    @property
    def markerPosition(self) -> int: ...

    @property
    def count(self) -> int: ...


class _CadJointMotionDesign(Protocol):
    @property
    def designType(self) -> int: ...

    @property
    def timeline(self) -> _CadJointMotionTimeline: ...

    @property
    def snapshots(self) -> _CadJointMotionSnapshots: ...

    @property
    def allComponents(self) -> _CadJointMotionItemCollection: ...


class _CadJointMotionOccurrence(Protocol):
    @property
    def component(self) -> object: ...

    @property
    def isReferencedComponent(self) -> bool: ...


class _CadJointMotionRoot(Protocol):
    @property
    def allOccurrences(self) -> _CadJointMotionItemCollection: ...


class _CadJointMotionReadContext(Protocol):
    def resolve(self, reference: object, /) -> object: ...


class _CadJointMotionDriveContext(_CadJointMotionReadContext, Protocol):
    @property
    def design(self) -> _CadJointMotionDesign: ...

    @property
    def root(self) -> _CadJointMotionRoot: ...

    def ref(self, entity: object, /) -> object: ...


class _CadJointMotionRotationDriveContext(
    _CadJointMotionDriveContext, Protocol
):
    def angle(self, expression: object, /) -> float: ...


class _CadJointMotionSlideDriveContext(_CadJointMotionDriveContext, Protocol):
    def length(self, expression: object, /) -> float: ...


class _CadJointMotionCombinedDriveContext(
    _CadJointMotionRotationDriveContext,
    _CadJointMotionSlideDriveContext,
    Protocol,
): ...


class _CadJointMotionReadJoint(Protocol):
    @property
    def objectType(self) -> str: ...

    @property
    def jointMotion(self) -> object: ...


class _CadJointMotionMutableJoint(_CadJointMotionReadJoint, Protocol):
    @property
    def assemblyContext(self) -> object | None: ...

    @property
    def parentComponent(self) -> object | None: ...


class _CadJointMotionLimitRead(Protocol):
    @property
    def minimumValue(self) -> float: ...

    @property
    def maximumValue(self) -> float: ...

    @property
    def restValue(self) -> float: ...

    @property
    def isMinimumValueEnabled(self) -> bool: ...

    @property
    def isMaximumValueEnabled(self) -> bool: ...

    @property
    def isRestValueEnabled(self) -> bool: ...


class _CadJointMotionRotationRead(Protocol):
    @property
    def objectType(self) -> str: ...

    @property
    def rotationValue(self) -> float: ...


class _CadJointMotionSlideRead(Protocol):
    @property
    def objectType(self) -> str: ...

    @property
    def slideValue(self) -> float: ...


class _CadJointMotionRotationInspect(Protocol):
    @property
    def objectType(self) -> str: ...

    @property
    def rotationValue(self) -> float: ...

    @property
    def rotationLimits(self) -> _CadJointMotionLimitRead: ...


class _CadJointMotionSlideInspect(Protocol):
    @property
    def objectType(self) -> str: ...

    @property
    def slideValue(self) -> float: ...

    @property
    def slideLimits(self) -> _CadJointMotionLimitRead: ...


class _CadJointMotionRotationDriveLimits(Protocol):
    @property
    def minimumValue(self) -> float: ...

    @property
    def maximumValue(self) -> float: ...

    @property
    def isMinimumValueEnabled(self) -> bool: ...

    @property
    def isMaximumValueEnabled(self) -> bool: ...


class _CadJointMotionSlideDriveLimits(Protocol):
    @property
    def minimumValue(self) -> float: ...

    @property
    def maximumValue(self) -> float: ...

    @property
    def isMinimumValueEnabled(self) -> bool: ...

    @property
    def isMaximumValueEnabled(self) -> bool: ...


class _CadJointMotionRotationDrive(Protocol):
    @property
    def objectType(self) -> str: ...

    @property
    def rotationValue(self) -> float: ...

    @rotationValue.setter
    def rotationValue(self, value: float) -> None: ...

    @property
    def rotationLimits(self) -> _CadJointMotionRotationDriveLimits: ...


class _CadJointMotionSlideDrive(Protocol):
    @property
    def objectType(self) -> str: ...

    @property
    def slideValue(self) -> float: ...

    @slideValue.setter
    def slideValue(self, value: float) -> None: ...

    @property
    def slideLimits(self) -> _CadJointMotionSlideLimits: ...


class _CadJointMotionSlideLimits(Protocol):
    @property
    def minimumValue(self) -> float: ...

    @property
    def maximumValue(self) -> float: ...

    @property
    def isMinimumValueEnabled(self) -> bool: ...

    @property
    def isMaximumValueEnabled(self) -> bool: ...
