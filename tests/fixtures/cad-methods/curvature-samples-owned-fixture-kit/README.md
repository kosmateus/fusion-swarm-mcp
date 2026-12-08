# `measure.curvature-samples` owned-fixture kit

This kit is for a future, explicitly granted live run. Running the offline
tests only reads the templates and performs Python syntax/type admission; it
does not contact Fusion, the broker, or the SDK.

## Frozen target and authorization

The runner accepts only the frozen host commit
`b5b8119bef91b456870a006c1285a0825be1e70b`. The source pin must identify that
clean worktree, its actual `createSourceFence` build ID, the method source
hashes, one broker instance/generation floor, the public IPC queue, the Native
wire-capture directory, and the protected anchor. The private root grant must
hash-bind that source pin, this exact OpenCode session, the owner, the six
allowed actions, and a new private output directory.

The only accepted anchor is `Bez nazwy`,
`4d9949ef-2099-4c32-9b6d-49ae83c2776e`. Setup and cleanup never save or close
the anchor. If setup rollback cannot prove the returned document handle has a
new identity outside the baseline inventory, it refuses to close anything.

The entrypoint never starts or restarts the broker and never contacts Fusion
without both private files and the exact `--confirm-grant <grantId>` argument.
It uses the frozen host's typed `createBrokerIpcClient`; it does not call the
SDK directly or invoke a second execution path.

## Run sequence

The runner takes a public inventory, creates one uniquely named unsaved Design
from the protected active anchor, and writes an owner marker before adding one
sketch with a line, a known-radius circle, and a control-point spline. It
samples those three exact sketch curves plus a nonrational transient NURBS
descriptor. Each result is checked against a separate exact-target SDK
readback; the circle additionally has an analytic `1 / radius` oracle and the
line must have exactly zero curvature.

If setup fails after Fusion returns the newly created document handle, the
setup command closes only that exact unsaved document and verifies the original
inventory, baseline document states, and protected anchor before rethrowing.
The runner independently checks public inventory after a terminal setup
failure. If setup outcome reconciliation is unknown, it does not inspect or
clean up until the exact accepted job becomes terminal.

The preflight and postflight compare target identity, owner, root and curve
tokens, geometry counts, document save/modified state, protected-anchor state,
and evaluator samples. Recovery after an earlier terminal readback failure
repeats independent preflight/postflight reads with new request IDs before
cleanup; unknown requests are only queried, never replayed. The cleanup
`execute` request uses the protected anchor only as its unchanged broker
post-check binding; the script selects the separately pinned, owner-marked
fixture and closes that fixture with `close(False)`. A guard and negative test
reject cleanup if the fixture identity is the anchor. A fresh public document
discovery and a separate anchor readback must then prove fixture absence and
anchor preservation. Cleanup is withheld until every accepted job is terminal
and reconciled.

For each method call, the runner preserves the actual Caller IPC frame, job
view, prepared Caller, admission prelude and bytes, Native Python, Native
execution record, and exact JSON-RPC payload. It verifies source, admission,
wire and RPC hashes against the accepted job before writing evidence.

## Observed Fastener receipt regression

The companion tests include the sanitized public receipt shape captured during
the Fastener fixture work. In that real protocol, `result.stdout` was empty and
the JSON SDK receipt was in `result.returnValue`; decoding `stdout` produced an
empty-input parse failure. The failed fixture-pinned close receipt is also
represented. The curvature runner avoids that post-close pinned-target failure
by retaining the anchor as an unchanged broker post-check binding, while the
cleanup source targets only the exact owned fixture and separately verifies its
absence.

## Offline checks

From the repository root, run:

```sh
npm run build
npx tsc -p tsconfig.test.json
node --test .test-build/tests/curvature-samples-owned-fixture-kit.test.js
```

The direct entrypoint is:

```sh
node scripts/qualification/measure-curvature-samples-owned-fixture-kit.mjs \
  --source-pin <private-source-pin.json> \
  --root-grant <private-root-grant.json> \
  --confirm-grant <exact-grant-id>
```

No example grant or mock manifest is included. This checkout does not contain
a live grant, and offline admission does not qualify the method.
