import assert from "node:assert/strict";
import path from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { findBoundaryViolations, readDependencyGraph } from "./graph.mjs";

const projectRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../.."
);

test("actual graph keeps the discovery executor port in core and runtime implementation in composition", async () => {
  const graph = await readDependencyGraph(
    path.join(projectRoot, "src"),
    projectRoot
  );

  assert.deepEqual(graph.warnings.skipped ?? [], []);
  assert.ok(
    graph.dependencies["broker/engine.ts"]?.includes(
      "broker/contracts/executor.ts"
    )
  );
  assert.ok(
    graph.dependencies["runtime/broker.ts"]?.includes(
      "runtime/native-executor.ts"
    )
  );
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
      "python/reference/local-worker.ts",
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

test("reference process, interpreter and platform adapters cannot reach composition or sibling adapters", () => {
  for (const source of [
    "python/reference/local-worker.ts",
    "python/reference/interpreter.ts",
    "python/reference/platform.ts",
  ]) {
    for (const target of [
      "composition/reference-worker.ts",
      "runtime/broker.ts",
      "native/normal-native-runtime.ts",
      "transport/client.ts",
      "ipc/protocol.ts",
    ]) {
      assert.ok(
        findBoundaryViolations({
          [source]: [target],
          [target]: [],
        }).some((entry) => entry.source === source && entry.target === target)
      );
    }
  }
  assert.deepEqual(
    findBoundaryViolations({
      "composition/reference-worker.ts": ["python/reference/local-worker.ts"],
      "python/reference/local-worker.ts": [
        "coordinators/reference-worker/contracts.ts",
      ],
      "coordinators/reference-worker/contracts.ts": [],
    }),
    []
  );
});
