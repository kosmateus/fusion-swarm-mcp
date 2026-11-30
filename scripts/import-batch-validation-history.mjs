// One-time metadata/oracle migration; never imported by the runtime.
import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const evidence = path.resolve(process.argv[2]);
const read = (name) => fs.readFileSync(path.join(evidence, name));
const hash = (bytes) => createHash("sha256").update(bytes).digest("hex");
const provenance = JSON.parse(read("provenance.json"));
if (
  provenance.registrySha256 !==
    "13c58b76f2300994dd78afc5ee9417f78874aba832ec00cacf838f0e082d315f" ||
  hash(read("registry.raw.js")) !== provenance.registrySha256 ||
  hash(read("engineering-local.raw.js")) !==
    provenance.engineeringLocalSha256 ||
  hash(read("catalog-projected.json")) !== provenance.projection.sha256 ||
  hash(read("golden-cases.json")) !== provenance.oracle.goldenSha256 ||
  hash(read("run-oracle.cjs")) !== provenance.oracle.harnessSha256 ||
  hash(read("trap-results.json")) !== provenance.oracle.trapResultsSha256
)
  throw new Error("Historical batch artifacts changed");
const projection = JSON.parse(read("catalog-projected.json"));
const golden = JSON.parse(read("golden-cases.json"));
if (
  projection.operations.length !== 321 ||
  projection.localOperationKeys.length !== 15 ||
  golden.cases.length !== 37 ||
  provenance.oracle.trapCalls.length !== 0 ||
  provenance.oracle.allCasesCompleted !== true
)
  throw new Error("Incomplete historical batch oracle");
const catalog = {};
for (const { key, ...declaration } of projection.operations) {
  if (
    ["__proto__", "prototype", "constructor"].includes(key) ||
    Object.hasOwn(catalog, key)
  )
    throw new Error("Invalid historical operation key");
  catalog[key] = declaration;
}
fs.writeFileSync(
  path.join(root, "src/coordinators/batch-validation/catalog.ts"),
  "// Historical validation metadata only; not operation implementations.\n" +
    `// Registry SHA-256: ${provenance.registrySha256}\n` +
    'import type { BatchCatalog } from "./plan";\n' +
    `export const batchCatalog: BatchCatalog = ${JSON.stringify(catalog)};\n` +
    "export const localBatchOperations: ReadonlySet<string> = new Set(" +
    JSON.stringify(projection.localOperationKeys) +
    ");\n"
);
fs.writeFileSync(
  path.join(root, "tests/fixtures/batch-validation-history.json"),
  JSON.stringify({ provenance, ...golden }, null, 2) + "\n"
);
console.log(
  JSON.stringify({
    declarations: projection.operations.length,
    localOperations: projection.localOperationKeys.length,
    cases: golden.cases.length,
    goldenHash: provenance.oracle.goldenSha256,
  })
);
