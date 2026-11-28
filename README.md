# Fusion Swarm MCP

A focused MCP server for coordinating Autodesk Fusion work across a swarm of agents.

## Development

Use Node.js 24.15 or newer. The broker implementation is being migrated; the
standalone runtime is not yet available.

Run the same checks as CI:

```sh
npm ci
npm run bootstrap:python
npm run quality
```

The repository contains broker/MCP infrastructure only. CAD operation catalogs,
client-side modeling helpers and the old control panel are outside its scope.
