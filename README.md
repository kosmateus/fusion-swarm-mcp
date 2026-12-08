# Fusion Swarm MCP

A focused MCP server for coordinating Autodesk Fusion work across a swarm of agents.

## Development

Use Node.js 24.15 or newer.

Run the same checks as CI:

```sh
npm ci
npm run bootstrap:python
npm run quality
```

## CLI and MCP

Build once with `npm run build`. `fs-cli` connects to the shared broker and starts
it when needed:

```sh
npm exec --offline -- fs-cli status
npm exec --offline -- fs-cli execute request.json
npm exec --offline -- fs-cli cad operation.json
npm exec --offline -- fs-cli get RETURNED_REQUEST_ID
npm exec --offline -- fs-cli mcp
```

`mcp` exposes the public MCP server over stdin/stdout. Use `--directory PATH`
consistently on these commands to select a logical queue.

For a registered CAD method, `cad` (or the MCP tool `execute_cad`) accepts a
source-free request:

```json
{
  "requestId": "unique-operation-root",
  "operation": "document.status",
  "data": {},
  "document": { "name": "Target", "creationId": "actual-document-creation-id" }
}
```

The broker compiles it from its pinned method registry. Typing context stays in
the host's private admission journal, not in the Native payload or client input.
Use the returned job's `requestId` for subsequent reads in the same client session.
Client-supplied Python, preludes and admission metadata are rejected on this route;
raw execution also rejects private admission fields.

For an existing local Python script, `cad-file` composes only the registered
helpers and methods referenced by that file, then submits the composed script
through the broker:

```json
{
  "requestId": "recipe-run-001",
  "sourceFile": "/path/to/recipe.py",
  "document": { "name": "Target", "creationId": "actual-document-creation-id" }
}
```

```sh
npm exec --offline -- fs-cli cad-file recipe-request.json
```

The script must define exactly one undecorated top-level `run(context)` function
with one positional argument, and must not read `context` (the host calls
`run(None)`). Direct `adsk` imports and ordinary script helpers remain caller
code. A standalone top-level `import fmcad` (optionally aliased) is replaced by
the registry-backed facade. `FMCAD.call` requires a literal operation name; its
call has exactly two positional arguments and no keywords. Its data may be JSON
literals or one direct local assignment of literal JSON before the call, without
reassignment or other uses. The current facade registry exposes `doc`, `design`,
`root`, `emit` and `call`. Direct SDK calls and SDK `getattr` use remain ordinary
caller code and do not pull in additional registry helpers. Only helpers and
operation payloads selected by the source are composed; there is no whole-library
fallback.

Unsupported facade aliases or dynamic lookup, unknown operations, non-literal
operation names or data, and scripts that read the unavailable host context
fail locally before broker submission. The analyzer also rejects direct
`exec`, `eval` and `__import__` calls, plus `runpy.run_path` and `exec_module`
calls. This is a static composition path, not a general Python minimizer. An
offline AST inventory of 6,043 local scripts found 5,887 `run(context)`
definitions, 5,703 `adsk` imports and 146 `FMCAD.call` sites. Those counts
describe syntax only; they do not imply that all inventoried files meet this
route's admission rules or were executed in Fusion.

The offline integration fixture at
`tests/fixtures/cad-file-offline-mixed.py` exercises the public CLI with direct
SDK imports, two registered methods, facade helpers, and isolated mock-SDK
readback. It verifies caller top-level and `run(None)` behavior, but does not
claim live Fusion execution or target-document validation.

An execution request contains ready-to-run Python and an exact document pin:

```json
{
  "requestId": "unique-request-id",
  "document": { "name": "Target", "creationId": "actual-document-creation-id" },
  "code": "import adsk.core\nprint(adsk.core.Application.get().activeDocument.name)\n"
}
```

`activateDocument` defaults to `true`. Set it to `false` for explicit pinned-handle
execution without implicit document activation; the target must remain valid and
retain its exact name, creation ID and optional file/version pin after execution.
Such callers must not use the active document as a substitute for their target.
`resultMode: "none"` omits caller-result capture while preserving stdout;
otherwise dynamic `_mcp_result` capture remains the default.

With `activateDocument: false`, an explicit
`documentBinding: "__swarm_document__"` passes that same checked target into caller
globals, without another document lookup. A strictly typed caller declares
`__swarm_document__: "adsk.core.Document"` at module scope, with the SDK typing
import, and reads it from a called function. No `globals()` lookup or runtime
document cast is needed. Omitting the binding leaves caller globals unchanged.

Execution uses the supported Autodesk Fusion ADDIN runtime on port 8765; no CAD
SDK is loaded into the broker process. After a timeout or uncertain result, inspect the
original request with `get` rather than submitting the operation again.

The broker accepts ready-to-run Python and host-compiled registered CAD methods.
Migration of all 320 CAD operations, helpers and tests into this independent
repository is ongoing; the new route does not fall back to the old library.
The old control panel and inactive code are not part of that migration.
