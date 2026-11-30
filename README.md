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
