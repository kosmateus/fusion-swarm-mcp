# Pinned Autodesk SDK typing cache

The cache contains official Autodesk editor definitions for static typing only.
It is not a Fusion runtime library and is never imported or executed by the
broker.

Install the pinned checker and create or refresh the content-addressed cache
with Node 24:

```sh
npm ci
npm run bootstrap:python
npm test
```

`npm ci` installs `basedpyright@1.40.2`. The public bootstrap command verifies
that version, fetches only the locked upstream commit, checks the allowlisted
Git blobs, source license, overlay evidence and manifest hash, atomically updates
`runtime/python/typing/current.json`, then verifies the finished cache.
Generated SDK files are intentionally not checked in. Admission tests require
the checker and cache; absence or download failure is a test/job failure, never
a skip. `node --experimental-strip-types scripts/sdk/cli.mjs --verify
<cache-directory>` checks a previously generated cache without network access.

The versioned overlay records separate upstream source and correction hashes.
Its joint, document-type, and design-type contracts are supported by the pinned
Autodesk definitions and the linked API documentation; the materializer does
not run or probe Fusion.

The pinned Autodesk repository includes upstream licensing terms whose
redistribution rights are unresolved. Retain the generated `LICENSE.upstream`,
`README.upstream.md` and notices with any generated cache; the producer asserts
no legal clearance or Autodesk grant.
