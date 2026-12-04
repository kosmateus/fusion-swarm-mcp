from typing import TYPE_CHECKING, Protocol

import adsk.core


class _FastenerContractContext(Protocol):
    @property
    def doc(self) -> 'adsk.core.Document': ...

    @property
    def root(self) -> 'adsk.core.Base': ...

    if TYPE_CHECKING:
        def ref(self, entity: 'adsk.core.Base') -> 'JsonRecord': ...


def _fastener_contract(
        ctx: '_FastenerContractContext', operation: str, result: 'JsonObject',
        status: str = 'pass', warnings: 'list[JsonValue] | None' = None,
    limitations: 'list[JsonValue] | None' = None) -> 'JsonObject':
    identity = None
    doc = ctx.doc
    if getattr(doc, 'name', None) is not None:
        identity = {
            'creationId': getattr(doc, 'creationId', None),
            'name': doc.name,
        }
    component = None
    try:
        component = ctx.ref(ctx.root)
    except Exception:
        component = None
    result_values = dict(result)
    affected = result_values.pop('affected', [])
    out: 'JsonObject' = {
        'schemaVersion': 1,
        'operation': operation,
        'status': status,
        'success': status == 'pass',
        'documentIdentity': identity,
        'units': {'length': 'mm', 'angle': 'rad', 'force': 'N',
                  'torque': 'N*m', 'pressure': 'MPa'},
        'frame': {'space': 'component', 'component': component},
        'associativity': 'snapshot',
        'warnings': list(warnings or []),
        'method': 'GM16 fastener/mount/bearing/shaft/retention/snap evaluation',
        'limitations': [
            'No universal clearance, torque or fit is derived from diameter alone; use declared material/process/vendor data.',
            'Analytical evaluations; geometry does not certify strength, fatigue or assembly feasibility.',
        ] + list(limitations or []),
        'provenance': {'requirement': 'GM16', 'source': 'docs/FASTENERS.md'},
        'affected': affected,
    }
    out.update(result_values)
    return out
