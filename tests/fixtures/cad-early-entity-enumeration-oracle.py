"""Pinned occurrence/parameter early returns of CadContext._entities at d193bf5.

These branches precede the per-entity occurrence-proxy loop. Scope validation
and default-component selection belong to the calling context.
"""


def canonical_occurrence_branch(context, _cad_items, _cad_cast):
    return _cad_cast('list[adsk.core.Base]', _cad_items(context.root.allOccurrences))


def canonical_parameter_branch(context, _cad_items, _cad_cast):
    return _cad_cast('list[adsk.core.Base]', _cad_items(context.design.allParameters))
