import assert from "node:assert/strict";
import test from "node:test";
import type { JsonValue } from "../src/contracts";
import { createReferenceCompareHandler } from "../src/composition/reference-compare";
import type {
  LocalWorkerPlan,
  LocalWorkerPort,
} from "../src/coordinators/reference-worker";

const request: JsonValue = {
  schemaVersion: 1,
  calibration: "calibration/report.json",
  comparisons: [
    {
      view: "front",
      render: "render.png",
      camera: {
        projection: "unknown",
        orientation: "front",
        frame: "root",
      },
      renderToView: [
        [1, 0, 0],
        [0, 1, 0],
        [0, 0, 1],
      ],
      landmarks: [{ id: "tip", reference: [10, 20], render: [11, 20] }],
      referenceMask: "reference-mask.png",
      renderMask: "render-mask.png",
      roiMask: "roi-mask.png",
      tolerancePx: 2,
    },
  ],
  out: "compare-output",
  python: "/local/python",
};

const result: JsonValue = {
  schemaVersion: 1,
  success: true,
  status: "unknown",
  operation: "reference.compare",
  documentIdentity: null,
  result: {
    comparisons: [
      {
        view: "front",
        status: "unknown",
        cameraMatches: true,
        coverageComplete: true,
        render: {
          path: "render.png",
          sha256: "a".repeat(64),
          size: [10, 10],
        },
        renderToView: [
          [1, 0, 0],
          [0, 1, 0],
          [0, 0, 1],
        ],
        tolerancePx: 2,
        metrics: [
          {
            id: "tip",
            kind: "landmark",
            referenceViewPx: [10, 20],
            renderViewPx: [11, 20],
            deviationPx: 1,
            projectedDeviationMm: null,
            physicalStatus: "unknown",
            status: "pass",
          },
        ],
      },
    ],
    conflicts: [],
    geometryVerified: false,
  },
  created: [],
  affected: [],
  units: { length: "mm", image: "px", angle: "rad" },
  frame: "root",
  associativity: "snapshot",
  warnings: ["Camera metadata is caller-declared."],
  provenance: [],
  method: "Source-preserving raster similarities and sampled image comparison",
  limitations: ["No live Fusion validation or native canvas creation."],
  nativeAcceptance: "notEvaluated",
};

const workerFor = (
  response = {
    code: 0,
    signal: null,
    stdout: JSON.stringify(result),
    stderr: "",
  }
) => {
  const plans: LocalWorkerPlan[] = [];
  const worker: LocalWorkerPort = {
    run: async (plan) => {
      plans.push(plan);
      return response;
    },
  };
  return { worker, plans };
};

test("reference.compare binds the exact canonical operation and preserves all declared variants", async () => {
  const input = structuredClone(request);
  const original = structuredClone(input);
  const fake = workerFor();

  const actual = await createReferenceCompareHandler(fake.worker)(input);

  assert.deepEqual(actual, result);
  assert.deepEqual(input, original);
  assert.deepEqual(fake.plans, [
    {
      worker: "reference",
      python: "/local/python",
      args: ["reference.compare"],
      request: {
        schemaVersion: 1,
        calibration: "calibration/report.json",
        comparisons: [
          {
            view: "front",
            render: "render.png",
            camera: {
              projection: "unknown",
              orientation: "front",
              frame: "root",
            },
            renderToView: [
              [1, 0, 0],
              [0, 1, 0],
              [0, 0, 1],
            ],
            landmarks: [{ id: "tip", reference: [10, 20], render: [11, 20] }],
            referenceMask: "reference-mask.png",
            renderMask: "render-mask.png",
            roiMask: "roi-mask.png",
            tolerancePx: 2,
          },
        ],
        out: "compare-output",
      },
    },
  ]);
});

test("reference.compare uses the shared default interpreter when python is omitted", async () => {
  const input = structuredClone(request) as Record<string, JsonValue>;
  delete input["python"];
  const fake = workerFor();

  await createReferenceCompareHandler(fake.worker)(input);

  assert.deepEqual(fake.plans[0], {
    worker: "reference",
    python: undefined,
    args: ["reference.compare"],
    request: {
      schemaVersion: 1,
      calibration: "calibration/report.json",
      comparisons: request["comparisons"],
      out: "compare-output",
    },
  });

  const invalidPython = workerFor();
  assert.throws(
    () =>
      createReferenceCompareHandler(invalidPython.worker)({
        ...request,
        python: 42,
      }),
    /python must be a local executable/
  );
  assert.deepEqual(invalidPython.plans, []);
});

test("reference.compare rejects a non-v1 schema before starting the local worker", () => {
  const fake = workerFor();
  const handler = createReferenceCompareHandler(fake.worker);

  assert.throws(
    () => handler({ ...request, schemaVersion: 2 }),
    /reference schemaVersion must be 1/
  );
  assert.throws(
    () => handler({ ...request, schemaVersion: true }),
    /reference schemaVersion must be 1/
  );
  assert.deepEqual(fake.plans, []);
});

test("reference.compare propagates worker and JSON decoding failures", async () => {
  const failed = workerFor({
    code: 1,
    signal: null,
    stdout: "",
    stderr: "ValueError: stale source",
  });
  await assert.rejects(
    createReferenceCompareHandler(failed.worker)(request),
    /Local reference worker failed: ValueError: stale source/
  );

  const malformed = workerFor({
    code: 0,
    signal: null,
    stdout: "{",
    stderr: "",
  });
  await assert.rejects(
    createReferenceCompareHandler(malformed.worker)(request),
    /Invalid reference worker output/
  );
});
