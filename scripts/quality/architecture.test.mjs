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

test("UI observation contract cannot reach host or native adapters", () => {
  for (const target of [
    "composition/ui-snapshot.ts",
    "native/normal-native-runtime.ts",
    "transport/client.ts",
  ]) {
    const violations = findBoundaryViolations({
      "coordinators/ui-snapshot.ts": [target],
      [target]: [],
    });
    assert.ok(
      violations.some(
        (entry) =>
          entry.source === "coordinators/ui-snapshot.ts" &&
          entry.target === target
      )
    );
  }
  assert.deepEqual(
    findBoundaryViolations({
      "composition/ui-snapshot.ts": ["coordinators/ui-snapshot.ts"],
      "coordinators/ui-snapshot.ts": [],
    }),
    []
  );
});
