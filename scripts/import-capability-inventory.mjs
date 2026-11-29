// One-time migration tool, not a runtime dependency or an SDK execution path.
// Usage: node scripts/import-capability-inventory.mjs INSTALLED_FMCAD
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import Module, { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const load = createRequire(import.meta.url);

const root = path.resolve(process.argv[2]);
const sourcePath = path.join(
  root,
  "dist/src/dist/core/catalog/capabilities.js"
);
const registryPath = path.join(
  root,
  "dist/src/dist/composition/library-catalog-registry.js"
);
const source = fs.readFileSync(sourcePath, "utf8");
// Export only the existing metadata projections for this offline migration.
// No projection is reimplemented here and no fmcad code is shipped at runtime.
const projected = new Module(sourcePath);
projected.filename = sourcePath;
projected.paths = Module._nodeModulePaths(path.dirname(sourcePath));
projected._compile(
  source +
    "\nexports.migrationEntries = contracts => [" +
    "...Object.values(contracts).filter(c => !c.declaration.internalOnly).map(operationItem)," +
    "...exports.CAD_V1_HELPERS.map(helperItem)];\n",
  sourcePath
);
const { contracts } = load(registryPath);
const entries = projected.exports.migrationEntries(contracts);
const sha = (bytes) => crypto.createHash("sha256").update(bytes).digest("hex");
const inventory = JSON.stringify(entries);
const output = path.resolve(__dirname, "../src/catalog/inventory.ts");
fs.writeFileSync(
  output,
  "// Generated declaration metadata; not evidence of migrated execution.\n" +
    'import type { CapabilityEntry } from "./capabilities";\n' +
    `export const capabilityInventory: readonly CapabilityEntry[] = ${inventory};\n`
);
const inputs = [
  {},
  { query: "interference", limit: 10 },
  { query: "camera motion", limit: 100 },
  { query: "profile", limit: 100 },
  { query: "Éntity", limit: 5, offset: 2 },
  { query: "!!!" },
  { query: "helper emit", limit: 100 },
  { offset: 1_000_000 },
];
fs.writeFileSync(
  path.resolve(__dirname, "../tests/fixtures/capabilities-history.json"),
  JSON.stringify(
    {
      provenance: {
        source: "fmcad catalog projection",
        projectionSha256: sha(source),
        registrySha256: sha(fs.readFileSync(registryPath)),
        contractInventorySha256: sha(JSON.stringify(contracts)),
        inventorySha256: sha(inventory),
        operations: entries.filter(({ item }) => item.kind === "operation")
          .length,
        helpers: entries.filter(({ item }) => item.kind === "helper").length,
      },
      cases: inputs.map((input) => ({
        input,
        expected: projected.exports.inspectCapabilities(contracts, input),
      })),
    },
    null,
    2
  ) + "\n"
);
console.log(
  JSON.stringify({ output, entries: entries.length, sha256: sha(inventory) })
);
