import assert from "node:assert/strict";
import test from "node:test";
import {
  planReference,
  runReferencePipeline,
  successfulReferenceComputation,
  type LocalWorkerPlan,
  type LocalWorkerPort,
} from "../src/coordinators/reference-worker";

test("reference plans preserve the canonical request and strip only interpreter selection", () => {
  const data = {
    schemaVersion: 1,
    python: "/owned/python",
    original: { path: "source.png" },
  };
  const before = structuredClone(data);
  assert.deepEqual(planReference("reference.layout", data), {
    worker: "reference",
    python: "/owned/python",
    args: ["reference.layout"],
    request: { schemaVersion: 1, original: { path: "source.png" } },
  });
  assert.deepEqual(data, before);
  assert.throws(
    () => planReference("reference.image", {}),
    /Unknown local reference operation/
  );
  assert.throws(
    () => planReference("reference.layout", null),
    /must be a JSON object/
  );
  for (const python of [" ", 7, false, null])
    assert.throws(
      () => planReference("reference.layout", { python }),
      /python must be a local executable/
    );
});

test("reference execution preserves synchronous preflight and asynchronous worker errors", async () => {
  const seen: LocalWorkerPlan[] = [];
  const worker: LocalWorkerPort = {
    run: async (plan) => {
      seen.push(plan);
      return { code: 0, signal: null, stdout: '{"value":7}', stderr: "" };
    },
  };
  assert.throws(
    () => runReferencePipeline("reference.layout", [], worker),
    /Reference request/
  );
  assert.deepEqual(
    await runReferencePipeline(
      "reference.layout",
      { schemaVersion: 1 },
      worker
    ),
    { value: 7 }
  );
  assert.equal(seen.length, 1);
  await assert.rejects(
    runReferencePipeline(
      "reference.compare",
      {},
      {
        run: async () => ({
          code: 1,
          signal: null,
          stdout: "",
          stderr: "  missing modules\n",
        }),
      }
    ),
    {
      message:
        "Local reference worker failed: missing modules. Requires Pillow, NumPy and SciPy in --python environment.",
    }
  );
  await assert.rejects(
    runReferencePipeline(
      "reference.calibrate",
      {},
      {
        run: async () => ({
          code: 0,
          signal: null,
          stdout: "not-json",
          stderr: "",
        }),
      }
    ),
    /Invalid reference worker output/
  );
});

test("local completion never claims native acceptance or removes source uncertainty", () => {
  const report = {
    schemaVersion: 1,
    operation: "reference.layout",
    success: true,
    documentIdentity: null,
    nativeAcceptance: "notEvaluated",
    status: "unknown",
  };
  assert.equal(
    successfulReferenceComputation("reference.layout", report),
    true
  );
  assert.equal(
    successfulReferenceComputation("reference.layout", {
      ...report,
      nativeAcceptance: "pass",
    }),
    false
  );
  assert.equal(
    successfulReferenceComputation("reference.layout", {
      ...report,
      outcome: "unknown",
    }),
    false
  );
  assert.equal(
    successfulReferenceComputation("reference.layout", {
      ...report,
      documentIdentity: { creationId: "foreign" },
    }),
    false
  );
  assert.equal(
    successfulReferenceComputation("reference.calibrate", report),
    false
  );
});
