# `status` live qualification kit

`status-live-kit.mjs --check-only` prepares and strictly admits the status
Caller/Native payload, an independent SDK readback, and the fixture setup and
cleanup requests. It makes no Fusion, broker, queue, or CLI calls.
Build the repository first so the kit can load its generated compiler, typed
IPC, and runtime capture modules:

```sh
npm run build
node scripts/qualification/status-live-kit.mjs --check-only
```

The live route requires an active SDK grant, an explicit fixture consent, and
the path of an **already-running canonical broker queue**:

```sh
export FS_CLI_TEST_WIRE_DIRECTORY=/tmp/opencode/status-live-capture-UNIQUE
# The approved broker must have inherited the same capture path at startup.
FMCAD_LIVE_STATUS_GRANT=1 \
node scripts/qualification/status-live-kit.mjs \
  --confirm-live-status \
  --directory /path/to/existing/canonical/queue \
  --seed-creation-id EXACT_OPEN_DOCUMENT_CREATION_ID
```

The kit connects through the typed broker IPC client to the supplied existing
queue. It never invokes `connectBroker`, starts a broker, or creates a queue.
If the supplied path has no live broker socket, it fails before submitting
anything.
The selected seed document is only used as the exact target for setup and
cleanup. The kit creates one unsaved design document, submits `status` as a
source-free `cad-submit`, and separately reads the exact target through a typed
`submit` carrying the independent SDK oracle. The readback compares document
state, counts, timeline issue projections, focus, and modification state. The
kit then closes only the exact owned fixture, after checking its identity,
unchanged modification state, and focus, and verifies that it is no longer
open.

Set `FS_CLI_TEST_WIRE_DIRECTORY` to a new, private, empty directory before the
approved broker starts, and pass the same value to the kit. The typed IPC client
captures CallerIPC locally; the existing broker must have inherited the same
directory for Native capture. The kit does not clear or reuse an existing
capture directory. It verifies the source-free CallerIPC frame and exact
Native `execute_python` RPC and payload bytes against the prepared hashes. If
Native capture is missing, the result is not qualified; the operation is never
replayed to obtain a capture.

Every submit uses a unique request ID. If a submit or readback reaches
`UNKNOWN`/`needs_reconciliation`, the kit does not retry it and leaves any
possibly active fixture open for reconciliation. Evidence is kept in a private
directory under `/tmp/opencode`.
