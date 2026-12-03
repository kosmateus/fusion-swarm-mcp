"""Pinned component branch of CadContext._entities at d193bf5.

The scope/default-component preflight belongs to the calling context, before
this branch. Component enumeration returns before occurrence proxy handling.
"""


def canonical_component_branch(context, _cad_items, _cad_cast):
    return _cad_cast('list[adsk.core.Base]', _cad_items(context.design.allComponents))
