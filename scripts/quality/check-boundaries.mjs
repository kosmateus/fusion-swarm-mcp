import path from "node:path";
import { findBoundaryViolations, readDependencyGraph } from "./graph.mjs";

const projectRoot = process.cwd();
const sourceDir = path.resolve(
  projectRoot,
  process.argv[2] === "--src" ? process.argv[3] : "src"
);

const { dependencies, warnings } = await readDependencyGraph(
  sourceDir,
  projectRoot
);
const unresolved = warnings.skipped ?? [];
const violations = findBoundaryViolations(dependencies);

if (unresolved.length > 0) {
  console.error(`Madge could not resolve: ${unresolved.join(", ")}`);
}

for (const { source, target, sourceLayer, targetLayer } of violations) {
  console.error(
    `${source} (${sourceLayer.kind}) reaches ${target} (${targetLayer.kind}${targetLayer.family ? `:${targetLayer.family}` : ""}); move cross-layer wiring to runtime/composition.`
  );
}

if (unresolved.length > 0 || violations.length > 0) {
  process.exitCode = 1;
} else {
  console.log("Import boundaries are respected.");
}
