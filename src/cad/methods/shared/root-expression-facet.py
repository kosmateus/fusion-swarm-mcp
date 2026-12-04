from typing import TYPE_CHECKING, Protocol


class CadRootExpressionContext(Protocol):
    if TYPE_CHECKING:
        def assert_identity(self) -> None: ...

        def ref(
                self, entity: 'adsk.core.Base', /
                ) -> 'JsonRecord': ...

        def length(self, expression: object, /) -> float: ...

        def angle(self, expression: object, /) -> float: ...
