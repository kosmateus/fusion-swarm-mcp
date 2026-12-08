# `model.derive` offline fixture runner

The runner accepts only `model-derive.fixture-grant.v2`. Its grant pins two
different source identities:

- `sourceInventory` contains `sha256`, `commit`, `manifestPath`,
  `manifestSha256`, and `entryCount`. The SHA is the canonical full-source
  inventory fence in the supplied manifest: SHA-256 of compact JSON for its
  ordered `[{path, sha256}]` entries. `manifestSha256` hashes the exact manifest
  bytes. The runner verifies the manifest, every listed file, the repository
  `HEAD`, and the manifest's `root` and `commit`. It consumes the canonical
  manifest; it does not generate a second inventory.
- `runtime` contains `root`, `sourceBuildId`, `instanceId`, `generation`, and
  `queueDirectory`. `sourceBuildId` is the runtime executable-source hash from
  `createSourceFence(root).hash`.

These are not interchangeable. In this repository,
[`src/runtime/source.ts`](../../../src/runtime/source.ts) computes the runtime
hash over `package.json`, `package-lock.json`, `dist`, `runtime`, Python CAD
sources, and `scripts/sdk`. [`src/runtime/broker.ts`](../../../src/runtime/broker.ts)
passes that same `source.hash` as `buildId` to both
`createCadAdmissionContext` and `createObservedCadAdmission`. The observed
planner's `currentBuildId()` reads that build fence. Therefore the runner checks
`runtime.sourceBuildId` against the local `createSourceFence(root).hash`; it
does **not** compare that value with `sourceInventory.sha256`.

The broker status contract exposes `instanceId` and `generation` but no build
ID (`src/contracts/types.ts`, `BrokerSnapshot`). The runner pins the initial
generation exactly, then requires the same broker instance and monotonic state
revisions. The inventory commit is separately checked against `git rev-parse
HEAD`.

Wire hashes are a third identity class. Caller IPC is matched to the exact
source-free operation request; Native RPC is matched to the accepted job ID;
the captured Python bytes must hash to that job's `sourceHash`. None of those
payload hashes is treated as an inventory or admission build ID.

Offline tests exercise a valid inventory whose SHA differs from the runtime
build ID, and independently reject inventory-manifest, inventory-file, commit,
and runtime-build mismatches. They do not execute Fusion, the SDK, or the live
CLI.
