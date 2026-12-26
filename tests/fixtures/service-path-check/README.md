# `service.path-check` offline qualification packet

This packet is an executable, offline-only fixture and readback suite. It
compiles every listed source-free input, checks Python admission, executes the
exact prepared Native wrapper against in-memory `adsk` stubs, compares the
complete result with the frozen oracle, and checks exact target identity,
unsaved ownership, non-activation, guarded `close(False)`, and an unchanged
protected anchor.

Run only this kit after building the repository:

```sh
npm run build
npx tsc -p tsconfig.test.json
node --test .test-build/tests/cad-service-path-check-qualification.test.js
```

The test uses `PYTHON` when set, otherwise `python3`, with `-I -S -B`. It does
not connect to Fusion, an SDK, a broker, an IPC endpoint, a queue, or a cloud
service. It does not discover documents or save a design. The two in-memory
documents are synthetic and are not live pins; the wrapper only resolves its
pin against that in-memory stub.

The IPC frame and Native RPC body are assembled from the typed source-free
request and the prepared wrapper in-process. Their SHA-256 values pin these
offline bytes only; they are **not actual transport captures or proof of a
private grant, source binding, broker instance binding, or live execution**.
Those external evidence fields intentionally remain `PENDING`. `UNKNOWN` /
no-replay qualification is also pending because this kit does not dispatch an
operation.

The frozen oracle and pending evidence fields are in
[`offline-qualification.json`](./offline-qualification.json). The executable
checks are in
[`tests/cad-service-path-check-qualification.test.ts`](../../cad-service-path-check-qualification.test.ts).
