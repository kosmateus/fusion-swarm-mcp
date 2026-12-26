# `assembly.sequence` offline qualification

## Scope and oracle

This kit qualifies only the offline compiler, generated Caller, Native wrapper,
strict Python admission, and mock JSON-RPC serialization for `assembly.sequence`.
It does not qualify execution in Fusion or delivery.

The frozen semantic oracle is the SDK-free sequence planner and
`SequenceTests.test_assembly_order_and_media_not_rigidized` from
`d4d5b6d127a89b9b05b325f235b4a56e478176ab`. The implementation and oracle are
read-only inputs to each other; the test's expected result is an explicit
fixture, not derived from the method's source registry.

## Checks

`tests/cad-assembly-sequence.test.ts` checks:

- Exact selected source-unit closure for each declared static input variant,
  including absence of unrelated sequence helpers and other CAD methods.
- Strict Python admission for Caller and Native payloads.
- Fail-closed behavior when a required source definition is removed.
- The pinned oracle result, phase and removal semantics, cycles, flexible-media
  handling, malformed-input errors, and document identity/non-activation guards.
- Exact Caller embedding in Native and offline Caller/Native/RPC hashes.

Focused commands (Node 24.15.0):

```sh
npm run build
npx tsc -p tsconfig.test.json
node --test .test-build/tests/cad-assembly-sequence.test.js
```

## Measured candidate

The measurements below are for the pinned GM27 input from the offline test.
They describe generated offline artifacts, not bytes observed on a Fusion host.

| Artifact                            | UTF-8 bytes | SHA-256                                                            |
| ----------------------------------- | ----------: | ------------------------------------------------------------------ |
| Selected source units               |       9,735 | —                                                                  |
| Caller code                         |       9,753 | `dbe6e66dbcf392172106ca4ec2db0361bb96606d301dbfa97aaab3c87e86b4b6` |
| Native wrapper                      |      11,563 | `61a31ae83a364bf6d20ac5dfb03cd952813b60131a7232ac6fb795d3b0cac878` |
| Serialized offline JSON-RPC request |      12,657 | `9a1f87263e8064317973bc9d5441ffbdb34682fd9b768de4e23409c05e880208` |

No payload codec is used here: Caller code is UTF-8 source, embedded verbatim
in the Native wrapper, which is serialized into the offline JSON-RPC request.
One cold strict-admission check of the Native wrapper took 4,248 ms in this
environment; this is a single-run observation, not a latency qualification.

For context only, the four sequence-owned historical source files at the oracle
commit total 31,846 bytes (domain, application, Fusion adapter, and compatibility
loader). This is not a like-for-like final-wire baseline: the historical
full-bundle composer and this broker's Native/RPC wrapper are different. No
before/after wire-size or minimum claim is made from that source-only comparison.

## Qualification boundary

The focused offline suite passed 10/10 tests. The full repository `npm run
quality` gate also passed: lint, formatting, both typechecks, 955 repository
tests, the SDK refresh test, 18 quality/hook tests, 5 architecture tests, cycle
checks, and import-boundary checks.

This is not a live Fusion PASS. Root approval remains `approved=false`; no
Fusion/SDK call, broker discovery, queue work, host write, independent Fusion
readback, or cleanup was performed. Live hashes, review, integration, and
delivery remain pending approval.
