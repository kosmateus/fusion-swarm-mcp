from __future__ import annotations
from typing import TYPE_CHECKING


def _cad_root(data: _FixtureNeeded, document) -> str:
    return _cad_helper(data) + ":" + document["creationId"]


def _cad_helper(data: _FixtureNeeded) -> str:
    return data["value"]


def _cad_recursive_even(node: "_FixtureNode | None", depth: int) -> bool:
    if depth <= 0:
        return True
    return _cad_recursive_odd(node, depth - 1)


def _cad_recursive_odd(node: "_FixtureNode | None", depth: int) -> bool:
    if depth <= 0:
        return False
    return _cad_recursive_even(node, depth - 1)


class _FixtureContext:
    def read(self):
        return "read"

    def unused(self):
        return "unused"


if TYPE_CHECKING:
    class _FixtureNeeded:
        nested: _FixtureNested
        value: str

    class _FixtureNested:
        value: str

    class _FixtureUnused:
        value: int

    class _FixtureNode:
        child: "_FixtureEdge | None"

    class _FixtureEdge:
        node: "_FixtureNode | None"
