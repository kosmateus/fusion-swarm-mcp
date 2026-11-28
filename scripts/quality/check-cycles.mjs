import path from "node:path";
import { readDependencyGraph } from "./graph.mjs";

const projectRoot = process.cwd();
const sourceDir = path.resolve(
  projectRoot,
  process.argv[2] === "--src" ? process.argv[3] : "src"
);

const result = await readDependencyGraph(sourceDir, projectRoot);

const warnings = result.warnings.skipped ?? [];
if (warnings.length > 0) {
  console.error(`Madge could not resolve: ${warnings.join(", ")}`);
  process.exitCode = 1;
} else if (result.cycles.length > 0) {
  console.error(
    `Circular dependencies found:\n${result.cycles.map((cycle) => cycle.join(" -> ")).join("\n")}`
  );
  process.exitCode = 1;
} else {
  console.log("No circular dependencies found.");
}
