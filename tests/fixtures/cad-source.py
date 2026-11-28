from __future__ import annotations
from typing import TYPE_CHECKING


def _cad_root(data: _FixtureNeeded, document) -> str:
    return _cad_helper(data) + ":" + document["creationId"]


def _cad_helper(data: _FixtureNeeded) -> str:
    return data["value"]


def _cad_recursive_helper(node: "_FixtureNode | None", depth: int) -> int:
    if depth <= 0:
        return 0
    return 1 + _cad_recursive_helper(node, depth - 1)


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
        child: _FixtureNode | None
