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
npm exec --offline -- fs-cli get unique-request-id
npm exec --offline -- fs-cli mcp
```

`mcp` exposes the public MCP server over stdin/stdout. Use `--directory PATH`
consistently on these commands to select a logical queue.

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
globals, without another document lookup. A strictly typed caller can read it
using `cast("adsk.core.Document", globals()["__swarm_document__"])`, with `cast`
imported from `typing` and `adsk.core` imported under `TYPE_CHECKING`. Omitting the
binding leaves caller globals unchanged.

Execution uses the supported Autodesk Fusion ADDIN runtime on port 8765; no CAD
library is loaded by the broker. After a timeout or uncertain result, inspect the
original request with `get` rather than submitting the operation again.

The broker accepts ready-to-run Python. All 320 CAD operations and their required
registry, helpers and tests will move into a separate module in this repository.
The old control panel and inactive code are not part of that migration.
