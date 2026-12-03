import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test, { type TestContext } from "node:test";
import { executeReferenceCalibration } from "../src/coordinators/reference-calibrate";
import type {
  LocalWorkerPlan,
  LocalWorkerPort,
} from "../src/coordinators/reference-worker";
import { runReferencePipeline } from "../src/coordinators/reference-worker";
import { createLocalWorker } from "../src/runtime/local-reference-worker";

interface Oracle {
  runtimeSourceSHA: string;
  workerSourceSHA256: string;
  operation: string;
  cases: {
    confirmed: unknown;
    checks: unknown;
  };
}

const fixtureRoot = path.resolve("tests/fixtures/reference-calibrate");
const oracle = JSON.parse(
  fs.readFileSync(path.join(fixtureRoot, "oracle.json"), "utf8")
) as Oracle;
const python =
  process.env["REFERENCE_TEST_PYTHON"] ??
  process.env["FMCAD_REFERENCE_PYTHON"] ??
  "python3";
const pythonAvailable =
  spawnSync(python, ["-I", "-B", "-c", "import PIL, numpy, scipy"], {
    encoding: "utf8",
  }).status === 0;
const stdio: ["pipe", "pipe", "pipe"] = ["pipe", "pipe", "pipe"];
const temporaryRoot = fs.existsSync("/tmp/opencode")
  ? "/tmp/opencode"
  : os.tmpdir();

const object = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === "object" && !Array.isArray(value);

test("reference.calibrate oracle pins the local worker source independently", () => {
  assert.equal(
    oracle.runtimeSourceSHA,
    "d4d5b6d127a89b9b05b325f235b4a56e478176ab"
  );
  assert.equal(oracle.operation, "reference.calibrate");
  assert.equal(
    createHash("sha256")
      .update(
        fs.readFileSync(path.resolve("runtime/reference/reference_images.py"))
      )
      .digest("hex"),
    oracle.workerSourceSHA256
  );
});

const request = (
  out: string,
  options: { checks?: boolean; python?: string; sourceStatus?: string } = {}
): Record<string, unknown> => {
  const dimension = {
    id: "height",
    value: "250 mm",
    uncertainty: "5 mm",
    source: {
      path: "measurements.md",
      status: options.sourceStatus ?? "CONFIRMED",
    },
  };
  const data: Record<string, unknown> = {
    schemaVersion: 1,
    layout: "layout/report.json",
    dimension,
    controls: [
      {
        view: "front",
        segment: [
          [60, 10],
          [60, 149],
        ],
        anchor: ["10 mm", "20 mm"],
        angle: "90 deg",
      },
      {
        view: "side",
        segment: [
          [180, 20],
          [180, 119],
        ],
        anchor: ["-5 mm", "30 mm"],
        angle: "0 deg",
      },
    ],
    tolerance: "50 mm",
    out,
  };
  if (options.sourceStatus === "DERIVED")
    (dimension.source as Record<string, unknown>)["derivedFrom"] = [
      "measurements.md",
    ];
  if (options.checks)
    data["checks"] = [
      {
        id: "width",
        view: "front",
        segment: [
          [20, 80],
          [119, 80],
        ],
        dimension: {
          id: "width",
          value: "205 mm",
          uncertainty: "2 mm",
          source: {
            path: "width-estimate.md",
            status: "DERIVED",
            derivedFrom: ["measurements.md"],
          },
        },
      },
    ];
  if (options.python !== undefined) data["python"] = options.python;
  return data;
};

const workspace = (t: TestContext): string => {
  const directory = fs.mkdtempSync(
    path.join(temporaryRoot, "reference-calibrate-")
  );
  fs.cpSync(fixtureRoot, directory, { recursive: true });
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  return directory;
};

const pipeline = (worker: LocalWorkerPort) => (input: unknown) =>
  runReferencePipeline("reference.calibrate", input, worker);

const actualPipeline = (cwd: string) => {
  const worker = createLocalWorker({
    resolveWorker: () => path.resolve("runtime/reference/reference_images.py"),
    resolvePython: (plan) => plan.python ?? python,
    spawn: (executable, args, options) =>
      spawn(executable, args, { ...options, cwd, stdio }),
  });
  return pipeline(worker);
};

const normalizePaths = (value: unknown): unknown => {
  const normalized = JSON.parse(JSON.stringify(value)) as Record<
    string,
    unknown
  >;
  normalized["reportPath"] = "{{out}}/report.json";
  const result = normalized["result"];
  assert.ok(object(result));
  const layout = result["layout"];
  assert.ok(object(layout));
  layout["path"] = "layout/report.json";
  const provenance = normalized["provenance"];
  assert.ok(Array.isArray(provenance));
  assert.ok(object(provenance[0]));
  provenance[0]["path"] = "layout/report.json";
  return normalized;
};

test("reference.calibrate delegates to the canonical local pipeline and preserves all declared variants", async () => {
  assert.equal(
    oracle.runtimeSourceSHA,
    "d4d5b6d127a89b9b05b325f235b4a56e478176ab"
  );
  assert.equal(
    oracle.workerSourceSHA256,
    "5c8fc68b53ce62131de0e3770826d6b7175f175a6290319a25e5e356c9dbb937"
  );
  assert.equal(oracle.operation, "reference.calibrate");

  const seen: LocalWorkerPlan[] = [];
  const worker: LocalWorkerPort = {
    run: async (plan) => {
      seen.push(plan);
      const output =
        plan.request["checks"] === undefined
          ? oracle.cases.confirmed
          : oracle.cases.checks;
      return {
        code: 0,
        signal: null,
        stdout: JSON.stringify(output),
        stderr: "",
      };
    },
  };
  const base = request("calibrate-output");
  const withChecks = request("calibrate-output", {
    checks: true,
    python: "/owned/python",
  });
  const baseBefore = structuredClone(base);
  const checksBefore = structuredClone(withChecks);
  const runPipeline = pipeline(worker);

  assert.deepEqual(
    normalizePaths(await executeReferenceCalibration(base, runPipeline)),
    normalizePaths(oracle.cases.confirmed)
  );
  assert.deepEqual(
    normalizePaths(await executeReferenceCalibration(withChecks, runPipeline)),
    normalizePaths(oracle.cases.checks)
  );
  assert.deepEqual(base, baseBefore);
  assert.deepEqual(withChecks, checksBefore);
  assert.deepEqual(seen, [
    {
      worker: "reference",
      python: undefined,
      args: ["reference.calibrate"],
      request: base,
    },
    {
      worker: "reference",
      python: "/owned/python",
      args: ["reference.calibrate"],
      request: Object.fromEntries(
        Object.entries(withChecks).filter(([key]) => key !== "python")
      ),
    },
  ]);
});

test("reference.calibrate checks schema before dispatch and does not start the worker for invalid interpreter selection", () => {
  let calls = 0;
  const worker: LocalWorkerPort = {
    run: async () => {
      calls++;
      return { code: 0, signal: null, stdout: "{}", stderr: "" };
    },
  };
  const runPipeline = pipeline(worker);

  for (const schemaVersion of [undefined, 0, "1", true, 2]) {
    assert.throws(
      () =>
        executeReferenceCalibration(
          { ...request("unused"), schemaVersion },
          runPipeline
        ),
      /reference schemaVersion must be 1/
    );
  }
  assert.throws(
    () => executeReferenceCalibration(null, runPipeline),
    /Reference request must be a JSON object/
  );
  assert.throws(
    () => executeReferenceCalibration([], runPipeline),
    /Reference request must be a JSON object/
  );
  for (const invalidPython of [" ", false, 7, null])
    assert.throws(
      () =>
        executeReferenceCalibration(
          { ...request("unused"), python: invalidPython },
          runPipeline
        ),
      /python must be a local executable/
    );
  assert.equal(calls, 0);
});

test("reference.calibrate preserves worker failures and rejects invalid JSON output", async () => {
  await assert.rejects(
    executeReferenceCalibration(
      request("unused"),
      pipeline({
        run: async () => ({
          code: 1,
          signal: null,
          stdout: "",
          stderr: "invalid calibration",
        }),
      })
    ),
    /Local reference worker failed: invalid calibration/
  );
  await assert.rejects(
    executeReferenceCalibration(
      request("unused"),
      pipeline({
        run: async () => ({
          code: 0,
          signal: null,
          stdout: "{not json}",
          stderr: "",
        }),
      })
    ),
    /Invalid reference worker output/
  );
});

test(
  "reference.calibrate matches the pinned image-artifact and uncertainty oracle",
  {
    skip:
      !pythonAvailable &&
      "Pillow, NumPy and SciPy are not installed for the selected local Python",
  },
  async (t) => {
    for (const [name, options, expected] of [
      ["confirmed", {}, oracle.cases.confirmed],
      ["checks", { checks: true, python }, oracle.cases.checks],
    ] as const) {
      await t.test(name, async (subtest) => {
        const directory = workspace(subtest);
        const input = request(
          name === "confirmed" ? "calibrate-output" : "calibrate-checks",
          options
        );
        const sourceFiles = [
          "source.png",
          "layout/original.bin",
          "layout/front.png",
          "layout/side.png",
        ].map(
          (filename) =>
            [filename, fs.readFileSync(path.join(directory, filename))] as const
        );
        const output = await executeReferenceCalibration(
          input,
          actualPipeline(directory)
        );
        assert.deepEqual(normalizePaths(output), normalizePaths(expected));
        for (const [filename, source] of sourceFiles)
          assert.deepEqual(
            fs.readFileSync(path.join(directory, filename)),
            source,
            `${filename} must remain unchanged`
          );
        const reportPath = path.join(
          directory,
          name === "confirmed" ? "calibrate-output" : "calibrate-checks",
          "report.json"
        );
        assert.deepEqual(
          JSON.parse(fs.readFileSync(reportPath, "utf8")),
          output
        );
        assert.deepEqual(
          fs.readdirSync(path.dirname(reportPath)),
          ["report.json"],
          "calibration creates a report, not replacement source or crop images"
        );
      });
    }
  }
);

test(
  "reference.calibrate retains CONFIRMED, ESTIMATED, DERIVED and OPEN evidence states",
  {
    skip:
      !pythonAvailable &&
      "Pillow, NumPy and SciPy are not installed for the selected local Python",
  },
  async (t) => {
    for (const status of ["CONFIRMED", "ESTIMATED", "DERIVED", "OPEN"]) {
      await t.test(status, async (subtest) => {
        const directory = workspace(subtest);
        const output = await executeReferenceCalibration(
          request(`calibrate-${status.toLowerCase()}`, {
            sourceStatus: status,
          }),
          actualPipeline(directory)
        );
        assert.ok(object(output));
        assert.equal(
          output["status"],
          status === "CONFIRMED"
            ? "pass"
            : status === "OPEN"
              ? "blocked"
              : "unknown"
        );
        assert.equal(output["success"], status !== "OPEN");
        assert.equal(output["documentIdentity"], null);
        assert.equal(output["nativeAcceptance"], "notEvaluated");
        const result = output["result"];
        assert.ok(object(result));
        assert.equal(result["scaleMmPerPixel"], 2.043128905981732);
        assert.equal(result["scaleUncertaintyMmPerPixel"], 0.11241804765601209);
        assert.deepEqual(result["sourceStatuses"], ["CONFIRMED", status]);
        assert.equal(
          fs.existsSync(
            path.join(
              directory,
              `calibrate-${status.toLowerCase()}`,
              "report.json"
            )
          ),
          true,
          "unresolved source evidence is reported instead of replaced"
        );
      });
    }
  }
);

test(
  "reference.calibrate rechecks source hashes and refuses existing output directories",
  {
    skip:
      !pythonAvailable &&
      "Pillow, NumPy and SciPy are not installed for the selected local Python",
  },
  async (t) => {
    for (const filename of [
      "source.png",
      "layout/original.bin",
      "layout/front.png",
      "layout/side.png",
    ])
      await t.test(`changed ${filename}`, async (subtest) => {
        const directory = workspace(subtest);
        fs.appendFileSync(path.join(directory, filename), Buffer.from([0]));
        await assert.rejects(
          executeReferenceCalibration(
            request("stale-output"),
            actualPipeline(directory)
          ),
          /Stale source\/crop: sha256 mismatch/
        );
        assert.equal(
          fs.existsSync(path.join(directory, "stale-output")),
          false
        );
      });

    await t.test("occupied destination", async (subtest) => {
      const directory = workspace(subtest);
      const out = path.join(directory, "occupied-output");
      fs.mkdirSync(out);
      fs.writeFileSync(path.join(out, "keep.txt"), "owned marker");
      await assert.rejects(
        executeReferenceCalibration(
          request("occupied-output"),
          actualPipeline(directory)
        ),
        /out must be NEW with existing parent/
      );
      assert.equal(
        fs.readFileSync(path.join(out, "keep.txt"), "utf8"),
        "owned marker"
      );
    });
  }
);
