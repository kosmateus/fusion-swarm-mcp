# Pinned Autodesk SDK typing cache

The cache contains official Autodesk editor definitions for static typing only.
It is not a Fusion runtime library and is never imported or executed by the
broker.

Create or refresh the content-addressed cache with Node 24:

```sh
node --experimental-strip-types scripts/sdk/cli.mjs \
  --pinned scripts/sdk/api-lock.json runtime/python/typing
```

The command fetches only the locked upstream commit, verifies the allowlisted
Git blobs, source license and manifest hash, then atomically updates
`runtime/python/typing/current.json`. Generated SDK files are intentionally not
checked in. The checker verifies the cache on each admission and denies if it
is missing, altered or incomplete. `--verify <cache-directory>` checks a
previously generated cache without network access.

The pinned Autodesk repository includes upstream licensing terms whose
redistribution rights are unresolved. Retain the generated `LICENSE.upstream`,
`README.upstream.md` and notices with any generated cache; the producer asserts
no legal clearance or Autodesk grant.
