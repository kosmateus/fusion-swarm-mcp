import assert from "node:assert/strict";
import path from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { findBoundaryViolations, readDependencyGraph } from "./graph.mjs";

const projectRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../.."
);

test("actual source graph has no cycles, unresolved imports, or boundary violations", async () => {
  const graph = await readDependencyGraph(
    path.join(projectRoot, "src"),
    projectRoot
  );

  assert.deepEqual(graph.warnings.skipped ?? [], []);
  assert.deepEqual(graph.cycles, []);
  assert.deepEqual(findBoundaryViolations(graph.dependencies), []);
});
