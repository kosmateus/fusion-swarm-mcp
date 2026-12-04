# Python admission resources

`checker-inventory.py` performs bounded AST-only source inventory. It never
imports or executes submitted modules. `source_codec.py` only recognizes and
decodes the exact source envelope, if present, so the checker can inspect the
underlying code; it is not a source generator.

`scripts/sdk/refresh` fetches the pinned official Autodesk editor definitions
into this directory's content-addressed cache and applies the versioned,
hash-recorded typing overlay. The generated `adsk` files are typing resources
only; they must never be placed on Fusion's runtime import path or executed.
Runtime accepts only the snapshot in `scripts/sdk/api-lock.json`, verifies its
manifest and file hashes, and fails closed if definitions are unavailable or
changed.
