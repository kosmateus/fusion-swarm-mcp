# `entity.list` qualification status

The public packaged method and its input-specific plans are present on the
ROOT-union qualification branch. This checkpoint prepares only offline Caller
and Native payloads; it does not submit Fusion SDK work, access the broker
queue/host, invoke RPC, or dispatch fixture cleanup.

## Existing ROOT-owned fixture evidence

The v3 pin and successful setup/readback receipts are under
`~/.local/share/fusion-swarm-mcp/evidence/entity-description-public-qualification-20261204`.
They verify the fixture only, not public `entity.list` results. Keep fixture
ownership and cleanup with ROOT; do not hardcode the document name or creation
ID in source.

The independent observation captures component definitions, one occurrence,
and numeric/text parameters. It does not capture the default body/sketch/feature/
plane/axis/point enumeration or the occurrence `fullPathName` used by the
reference serializer. Those omissions remain explicit in the offline evidence.

## Offline candidates

Prepare exact `entity.list` inputs `{kind: "component"}`, `{}`, `{kind:
"occurrence"}`, and `{kind: "parameter"}` against the v3 pin. Preserve source,
Caller, Native, and strict-admission hashes. The component caller can be
compared offline with the captured component fields; occurrence and parameter
fields are mapped from the captured fixture observation. This is not a public
method execution or a method qualification.

## Handover

Do not treat fixture setup/readback receipts or offline payload preparation as
public method evidence. Before any authorized live handover, bind the immutable
build and exact pin through the normal public route, capture actual Caller and
Native/RPC payload hashes, and compare the method result with an independent
readback. Preserve ROOT's fixture cleanup ownership.
