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

test("reference computation and its port cannot depend on process, CAD or Native adapters", () => {
  for (const source of [
    "coordinators/reference-worker/index.ts",
    "coordinators/reference-worker/contracts.ts",
    "coordinators/reference-worker/diagnostic.ts",
  ]) {
    for (const target of [
      "runtime/local-reference-worker.ts",
      "composition/reference-worker.ts",
      "native/normal-native-runtime.ts",
      "cad/compiler.ts",
      "transport/client.ts",
    ]) {
      assert.ok(
        findBoundaryViolations({
          [source]: [target],
          [target]: [],
        }).some((entry) => entry.source === source && entry.target === target)
      );
    }
  }
});
