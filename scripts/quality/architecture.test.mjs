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

test("atomic holder status core contract cannot reach its CAD or broker adapter", () => {
  const violations = findBoundaryViolations({
    "coordinators/atomic-holder-status.ts": [
      "contracts/execute-request.ts",
      "contracts/types.ts",
    ],
    "contracts/execute-request.ts": ["contracts/types.ts"],
    "contracts/types.ts": [],
    "composition/atomic-holder-status.ts": [
      "coordinators/atomic-holder-status.ts",
      "cad/compiler.ts",
      "cad/methods/atomic-holder-status.ts",
      "runtime/python.ts",
    ],
    "cad/compiler.ts": ["contracts/types.ts"],
    "cad/methods/atomic-holder-status.ts": ["cad/types.ts"],
    "cad/types.ts": ["contracts/types.ts"],
    "runtime/python.ts": ["contracts/types.ts"],
  });
  assert.deepEqual(violations, []);

  for (const target of [
    "composition/atomic-holder-status.ts",
    "cad/methods/atomic-holder-status.ts",
    "native/mcp-client.ts",
    "transport/http.ts",
  ]) {
    const invalid = findBoundaryViolations({
      "coordinators/atomic-holder-status.ts": [target],
      [target]: [],
    });
    assert.ok(
      invalid.some(
        (entry) =>
          entry.source === "coordinators/atomic-holder-status.ts" &&
          entry.target === target
      )
    );
  }
});
