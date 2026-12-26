# `measure.corridor` source pin and offline qualification

The oracle is pinned to `d4d5b6d127a89b9b05b325f235b4a56e478176ab`.
The declared contract is `src/catalog/containment.json#measure.corridor`; the
handler is `runtime/python/fmcad/adapters/fusion/containment.py#_measure_corridor`.
The blob IDs and the source-derived fixture are recorded in `oracle.json`.

The declaration accepts optional point obstacles as
`[{ "point": [x, y, z] }]`, along with optional `minimumClearance` and sections.
Omitting `obstacles` means an empty occupancy list; it does not narrow or reject
the obstacle-bearing contract. The pinned handler computes point-to-polyline
distance, then `clearance = distance - radius`, and marks an intrusion only
when `clearance < minimumClearance`. It also accepts `frame`, `method`, and
`units`; the pinned handler does not use those values to change its calculation.
Native obstacle bodies are explicitly outside this point-input contract.

## Pinned historical discrepancy

In the pinned handler, a path from `[0, 0, 0]` to `[20 mm, 0, 0]`, a radius of
`2 mm`, and an obstacle point at `[3 mm, 0, 0]` produce a point-to-polyline
distance of `0 cm`. The swept-circle radius is `0.2 cm`, so the handler result
is `0 - 0.2 = -0.2 cm`. With a `1.5 mm` minimum clearance (`0.15 cm`), that
obstacle is an intrusion.

The historical live scenario at
`tests/live-engineering-analytics.js:403-410` uses that same near-obstacle
geometry but asserts `+0.1 cm` at line 409. This conflicts with the pinned
handler calculation. The offline source-derived fixture intentionally records
`-0.2 cm`; it does not rewrite the handler to satisfy the historical assertion
and does not establish live Fusion correctness. The conflict requires later
independent live execution and readback under a separate grant.

## Offline/live boundary

The qualification tests use synthetic Python `adsk` modules and an unsaved,
test-owned document record. They exercise the prepared caller, exact synthetic
target selection/readback, unchanged anchors, and a test-only identity-guarded
cleanup simulation. They never create, open, modify, close, save, or delete a
Fusion document and never invoke SDK, discovery, broker, queue, cloud, or host
write paths.

Caller, Native wrapper, and serialized submit-RPC bytes are generated and
hashed offline. The RPC packet is decoded locally but is not transmitted. The
evidence file leaves root grant, live execution, live readback, and live cleanup
pending with null identifiers/receipts. This is an offline kit, not a live
qualification claim.
