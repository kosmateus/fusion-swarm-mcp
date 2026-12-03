def _model_fields(data: object, required: tuple[str, ...] = (), optional: tuple[str, ...] = ()) -> None:
    if not isinstance(data, dict):
        raise ValueError('Command data must be an object')
    fields = _geometry_model_fields_cast('dict[str, object]', data)
    missing = set(required) - fields.keys()
    unknown = fields.keys() - set(required) - set(optional)
    if missing or unknown:
        raise ValueError('Missing inputs: %s; unsupported inputs: %s' %
                         (sorted(missing), sorted(unknown)))
    if 'name' in fields and (not isinstance(fields['name'], str) or not fields['name'].strip()):
        raise ValueError('name must be a nonempty string')
    for key in ('visible', 'construction', 'fixed', 'delete', 'confirm', 'driving', 'linked',
                'symmetric', 'solid', 'closed', 'reverse', 'tangentChain', 'keepTools',
                'extend', 'internal', 'modeled', 'rightHanded'):
        if key in fields and type(fields[key]) is not bool:
            raise ValueError(key + ' must be boolean')


def _seal_mm(ctx: "CadContext", expression: object) -> float:
    return ctx.length(expression) * 10.0


def _seal_contract(ctx: "CadContext", operation: str, result: "JsonRecord", status: str = 'pass',
                   read_only: bool = True, associativity: "str | None" = None,
                   warnings: "list[str] | None" = None,
                   limitations: "list[str] | None" = None, **extra: "JsonValue") -> "JsonRecord":
    identity: JsonRecord | None = None
    if hasattr(ctx, 'doc') and getattr(ctx.doc, 'name', None) is not None:
        identity = {'creationId': getattr(ctx.doc, 'creationId', None), 'name': ctx.doc.name}
    component: JsonValue = None
    if hasattr(ctx, 'component') and hasattr(ctx, 'ref'):
        try:
            component = _cad_cast("JsonValue", ctx.ref(ctx.component))
        except Exception:
            component = None
    contract: JsonRecord = dict(schemaVersion=1, operation=operation, status=status, success=status == 'pass',
                documentIdentity=identity,
                units={'length': 'mm', 'angle': 'rad', 'volume': 'mm^3', 'ratio': '1'},
                frame={'space': 'component', 'component': component},
                associativity=associativity or ('snapshot' if read_only else 'recipeRegeneration'),
                warnings=list(warnings or []),
                method='GM15 seal geometry and seal-sequence resolution',
                limitations=['Geometry is a geometric envelope; it does not certify leak-tightness, contact pressure or service life.',
                             'Gland values come from declared dimensions/tolerances, never from diameter alone.'] + list(limitations or []),
                provenance={'requirement': 'GM15', 'source': 'docs/SEALS.md'},
                 affected=list(_cad_cast("Sequence[JsonValue]", result.pop('affected', []))), **extra, **result)
    return contract
