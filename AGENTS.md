# Review

## Hexagonal architecture

Keep the broker core independent of Fusion, SDK, filesystem, transport and concrete adapters. Define interactions through ports/contracts and wire adapters only in the composition layer. CAD payload compilation, source selection and SDK-specific Python belong to the CAD/Python adapter; shared payload extraction must not move SDK dependencies into core/shared/contracts or couple CAD directly to Native, IPC, transport or runtime internals. Preserve and extend dependency-boundary tests when adding a new seam.

## Pull request scope

One method PR delivers exactly one minimal public CAD method with its tests. If a method first needs shared-code extraction or preparation of the minimum-payload mechanism, deliver that in a separate preparatory PR before the method PR. Preparatory PRs do not count as migrated methods; do not mix additional methods or unrelated shared refactoring into a method PR.

Put actionable review feedback directly on the GitHub PR, inline near the relevant code when possible. Write in short, natural English: name the bug or risk, its impact, and the needed fix; include a reproduction only when it helps. Skip generic essays and pasted logs.

The author replies in English and addresses each comment with a follow-up commit and verification; the reviewer checks that response. Record the outcome and PR review link in Beads, which is not the only home for review comments.

## Absolute minimum CAD payload

For every concrete input, emit the absolute minimum Python needed to execute that input correctly, including its required identity, ownership, source and queue guards. This applies inside functions and classes, and to imports, type declarations and the final Native/RPC payload. A reachable dependency graph or a smaller payload alone does not establish minimum.

Split existing working code into narrowly selected helpers and class methods. Include only the filters, geometry, statistics, frames, reference resolvers and SDK types required by that input. For example, finding a body by name must not carry unused adjacency, radius, axis, grouping, occurrence or frame-processing code. Preserve operation semantics and safety checks; do not replace them with hardcoded fixture results or a whole-library fallback. Reuse the existing compiler and historical code rather than building another general-purpose minimizer.

Tests must inspect the actual prepared payload and assert the absence of unnecessary code, branches, class methods and types for each qualified input, as well as the presence and behavior of required code. Runtime aliases must retain their real semantics: establish the necessary capabilities from their contents with appropriate identity/change guards rather than silently dropping hidden queries or treating unknown aliases as permission to ship the whole engine.

The independent reviewer inspects the exact emitted caller and Native/RPC code against the concrete input, including function and class interiors. Report unnecessary code as an actionable finding; do not issue “minimum PASS” based only on reachability, size reduction or successful execution. After any payload-byte change, require fresh live execution, exact-target independent readback and matching caller/Native/RPC hashes before qualification.
