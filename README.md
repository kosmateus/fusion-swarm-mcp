# Fusion Swarm MCP

A focused MCP server for coordinating Autodesk Fusion work across a swarm of agents.

## Development

The project is being bootstrapped. Runtime setup and development commands will be documented as the server implementation is added.

Until then, the CI gate can be run locally with:

```sh
node --version
test -s README.md
test -s .gitignore
test -s .github/workflows/ci.yml
```

The workflow uses Node.js 24; no package installation is required for this bootstrap.
