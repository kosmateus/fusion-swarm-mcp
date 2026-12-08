# `status` live qualification kit

`status-live-kit.mjs --check-only` prepares and strictly admits the status
Caller/Native payload, an independent SDK readback, and the fixture setup and
cleanup requests. It makes no Fusion, broker, queue, or CLI calls.
Build the repository first so the kit can load the generated compiler and CLI
modules:

```sh
npm run build
node scripts/qualification/status-live-kit.mjs --check-only
```

The live route requires an active SDK grant and an explicit fixture consent:

```sh
export FS_CLI_TEST_WIRE_DIRECTORY=/tmp/opencode/status-live-capture-UNIQUE
# The approved broker must have inherited the same capture path at startup.
FMCAD_LIVE_STATUS_GRANT=1 \
node scripts/qualification/status-live-kit.mjs \
  --confirm-live-status \
  --directory /path/to/approved/queue \
  --seed-creation-id EXACT_OPEN_DOCUMENT_CREATION_ID
```

The selected seed document is only used as the exact target for the setup and
cleanup requests. The kit creates one unsaved design document, submits `status`
through `fs-cli cad` (source-free `cad-submit`), and separately reads the target
through `fs-cli execute` and the Fusion SDK. The independent readback checks
document state, counts, timeline issue projections, focus, and modification
state. It then closes only the exact owned fixture, after checking its identity,
unchanged modification state, and focus, and verifies that the fixture is no
longer open.

Set `FS_CLI_TEST_WIRE_DIRECTORY` to a new, private, empty directory before the
approved broker starts, and pass the same value to the kit. The kit does not
clear or reuse an existing capture directory. It verifies the captured
source-free CallerIPC frame and exact Native `execute_python` RPC and payload
bytes against the prepared hashes. If Native capture is missing, the result is
not qualified; the operation is never replayed to obtain a capture.

Every submit uses a unique request ID. If a submit or readback reaches
`UNKNOWN`/`needs_reconciliation`, the kit does not retry it and leaves any
possibly active fixture open for reconciliation. Evidence is kept in a private
directory under `/tmp/opencode`.
