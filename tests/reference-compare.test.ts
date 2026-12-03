import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import test from "node:test";
import type { JsonValue } from "../src/contracts";

type CompareCase =
  "requiredOnly" | "landmarks" | "registeredLandmarks" | "silhouetteMasks";

type History = {
  oracle: {
    runtimeSourceSHA: string;
    declarationSource: string;
    implementationSource: string;
    implementationSourceSHA256: string;
    planSource: string;
  };
  cases: Record<CompareCase, Record<string, unknown>>;
};

type Fixture = {
  temp: string;
  root: string;
  calibration: string;
  layout: string;
};

type Trace = {
  exitCode: number;
  broker: unknown[];
  connections: unknown[];
  ownerStarts: unknown[];
  cadRuntimeConstruction: unknown[];
  sdkPreparation: unknown[];
  childProcess: {
    name: string;
    command: string;
    args: string[];
    shell: boolean;
  }[];
  network: unknown[];
  filesystemWrites: unknown[];
};

const temporaryRoot = fs.existsSync("/tmp/opencode")
  ? "/tmp/opencode"
  : os.tmpdir();
const fixtureSource = path.resolve("tests/fixtures/reference-compare");
const oracle = JSON.parse(
  fs.readFileSync(
    path.resolve("tests/fixtures/reference-compare-oracle.json"),
    "utf8"
  )
) as History;
const python =
  process.env["FMCAD_REFERENCE_PYTHON"] ??
  process.env["FMCAD_PYTHON"] ??
  "python3";
const pythonProbe = spawnSync(
  python,
  ["-I", "-B", "-c", "import PIL, numpy, scipy"],
  { encoding: "utf8", timeout: 10_000 }
);
const pythonWasConfigured =
  process.env["FMCAD_REFERENCE_PYTHON"] !== undefined ||
  process.env["FMCAD_PYTHON"] !== undefined;
const missingPythonDependencies =
  pythonProbe.status === 0
    ? undefined
    : pythonWasConfigured
      ? false
      : "Set FMCAD_PYTHON to a local CPython with Pillow, NumPy and SciPy";

const sha256 = (value: Buffer | string): string =>
  createHash("sha256").update(value).digest("hex");

const object = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === "object" && !Array.isArray(value);

const array = (value: unknown): unknown[] => {
  assert.ok(Array.isArray(value));
  return value;
};

const rebase = (value: unknown, from: string, to: string): unknown => {
  if (typeof value === "string") return value.replaceAll(from, to);
  if (Array.isArray(value)) return value.map((item) => rebase(item, from, to));
  if (object(value))
    return Object.fromEntries(
      Object.entries(value).map(([key, item]) => [key, rebase(item, from, to)])
    );
  return value;
};

const createFixture = (t: { after(callback: () => void): void }): Fixture => {
  const temp = fs.mkdtempSync(path.join(temporaryRoot, "reference-compare-"));
  t.after(() => fs.rmSync(temp, { recursive: true, force: true }));
  const root = path.join(temp, "fixture");
  fs.cpSync(fixtureSource, root, { recursive: true });

  const layout = path.join(root, "layout/report.json");
  const layoutValue = rebase(
    JSON.parse(fs.readFileSync(layout, "utf8")) as unknown,
    "__FIXTURE_ROOT__",
    root
  );
  const layoutJson = JSON.stringify(layoutValue, null, 2);
  fs.writeFileSync(layout, layoutJson);
  const layoutHash = sha256(layoutJson);

  const calibration = path.join(root, "calibration/report.json");
  const calibrationValue = rebase(
    JSON.parse(fs.readFileSync(calibration, "utf8")) as unknown,
    "__FIXTURE_ROOT__",
    root
  );
  assert.ok(object(calibrationValue));
  const result = calibrationValue["result"];
  assert.ok(object(result));
  result["layout"] = { path: layout, sha256: layoutHash };
  const provenance = array(calibrationValue["provenance"]);
  provenance[0] = { path: layout, sha256: layoutHash };
  fs.writeFileSync(calibration, JSON.stringify(calibrationValue, null, 2));

  return { temp, root, calibration, layout };
};

const compareItems = (
  name: CompareCase,
  root: string
): readonly JsonValue[] => {
  const render = (file: string) =>
    path.relative(process.cwd(), path.join(root, file));
  const camera = {
    projection: "unknown",
    orientation: "front",
    frame: "root",
  };
  switch (name) {
    case "requiredOnly":
      return [
        {
          view: "front",
          render: render("render.png"),
          camera,
          tolerancePx: 1,
        },
      ];
    case "landmarks":
      return [
        {
          view: "front",
          render: render("render.png"),
          camera,
          landmarks: [{ id: "tip", reference: [1, 1], render: [2, 1] }],
          tolerancePx: 0.5,
        },
      ];
    case "registeredLandmarks":
      return [
        {
          view: "front",
          render: render("small-render.png"),
          camera,
          renderToView: [
            [1, 0, 1],
            [0, 1, 1],
            [0, 0, 1],
          ],
          landmarks: [{ id: "tip", reference: [1, 1], render: [0, 0] }],
          tolerancePx: 0,
        },
      ];
    case "silhouetteMasks":
      return [
        {
          view: "front",
          render: render("render.png"),
          camera,
          referenceMask: render("reference-mask.png"),
          renderMask: render("render-mask.png"),
          roiMask: render("roi-mask.png"),
          tolerancePx: 0,
        },
      ];
  }
};

const requestFor = (
  name: CompareCase,
  fixture: Fixture,
  options: { python?: string; renderMask?: boolean } = {}
): Record<string, JsonValue> => {
  const output = path.join(fixture.root, `oracle-${name}`);
  const items = [...compareItems(name, fixture.root)];
  if (options.renderMask === false && object(items[0])) {
    const item = Object.fromEntries(
      Object.entries(items[0]).filter(([key]) => key !== "renderMask")
    );
    items[0] = item as JsonValue;
  }
  return {
    schemaVersion: 1,
    calibration: path.relative(process.cwd(), fixture.calibration),
    comparisons: items,
    out: output,
    ...(options.python === undefined ? {} : { python: options.python }),
  };
};

const publicCli = (
  args: readonly string[],
  options: { temp: string; python: string; trace: string; queue: string }
) =>
  spawnSync(
    process.execPath,
    [
      "-r",
      path.resolve("tests/fixtures/reference-compare-public.cjs"),
      path.resolve("dist/cli/index.js"),
      "--directory",
      options.queue,
      ...args,
    ],
    {
      cwd: process.cwd(),
      encoding: "utf8",
      timeout: 30_000,
      maxBuffer: 8 * 1024 * 1024,
      env: {
        ...process.env,
        XDG_STATE_HOME: options.temp,
        FMCAD_PYTHON: options.python,
        FS_REFERENCE_COMPARE_PYTHON: options.python,
        FS_REFERENCE_COMPARE_TRACE: options.trace,
      },
    }
  );

const readTrace = (file: string): Trace =>
  JSON.parse(fs.readFileSync(file, "utf8")) as Trace;

const assertNoCadDispatch = (
  trace: Trace,
  expectedExitCode: number,
  options: { python: string; worker: boolean }
) => {
  assert.equal(trace.exitCode, expectedExitCode);
  assert.deepEqual(trace.broker, []);
  assert.deepEqual(trace.connections, []);
  assert.deepEqual(trace.ownerStarts, []);
  assert.deepEqual(trace.cadRuntimeConstruction, [
    { operations: ["document.status.readback"] },
  ]);
  assert.deepEqual(trace.sdkPreparation, []);
  assert.deepEqual(trace.network, []);
  assert.deepEqual(trace.filesystemWrites, []);

  if (!options.worker) {
    assert.deepEqual(trace.childProcess, []);
    return;
  }
  assert.ok(trace.childProcess.length >= 2);
  assert.ok(
    trace.childProcess.every(
      (call) => call.command === options.python && call.shell === false
    )
  );
  const workerCalls = trace.childProcess.filter(
    (call) => call.name === "spawn"
  );
  assert.equal(workerCalls.length, 1);
  assert.deepEqual(workerCalls[0]!.args, [
    "-I",
    "-B",
    path.resolve("runtime/reference/reference_images.py"),
    "reference.compare",
  ]);
  assert.ok(
    trace.childProcess.some(
      (call) =>
        call.name === "spawnSync" &&
        call.args[0] === "-I" &&
        call.args[1] === "-B" &&
        call.args[2] === "-c"
    )
  );
};

const projectedResult = (value: unknown): Record<string, unknown> => {
  assert.ok(object(value));
  const result = value["result"];
  assert.ok(object(result));
  return {
    status: value["status"],
    operation: value["operation"],
    comparisons: result["comparisons"],
    conflicts: result["conflicts"],
    geometryVerified: result["geometryVerified"],
    warnings: value["warnings"],
    nativeAcceptance: value["nativeAcceptance"],
  };
};

const assertHistoricalOracle = (
  name: CompareCase,
  value: unknown,
  root: string
) => {
  assert.deepEqual(
    rebase(projectedResult(value), root, "__FIXTURE_ROOT__"),
    oracle.cases[name]
  );
};

const imageIdentity = (root: string, filename: string) => {
  const file = path.join(root, filename);
  const bytes = fs.readFileSync(file);
  const image = requireImageSize(bytes);
  return { path: file, sha256: sha256(bytes), size: image };
};

const requireImageSize = (bytes: Buffer): readonly number[] => {
  const signature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  assert.deepEqual(bytes.subarray(0, 8), signature);
  return [bytes.readUInt32BE(16), bytes.readUInt32BE(20)];
};

const assertSourceIdentity = (
  name: CompareCase,
  value: unknown,
  fixture: Fixture
) => {
  assert.ok(object(value));
  const provenance = array(value["provenance"]);
  const expected: unknown[] = [
    {
      path: fixture.calibration,
      sha256: sha256(fs.readFileSync(fixture.calibration)),
    },
  ];
  if (name === "silhouetteMasks")
    expected.push(
      imageIdentity(fixture.root, "roi-mask.png"),
      imageIdentity(fixture.root, "reference-mask.png"),
      imageIdentity(fixture.root, "render-mask.png")
    );
  expected.push(
    imageIdentity(
      fixture.root,
      name === "registeredLandmarks" ? "small-render.png" : "render.png"
    )
  );
  assert.deepEqual(provenance, expected);
};

const assertArtifacts = (input: Record<string, JsonValue>, value: unknown) => {
  assert.ok(object(value));
  assert.equal(value["schemaVersion"], 1);
  assert.equal(value["operation"], "reference.compare");
  assert.equal(value["documentIdentity"], null);
  assert.equal(value["nativeAcceptance"], "notEvaluated");
  assert.equal(Object.hasOwn(value, "sourceHash"), false);
  assert.equal(Object.hasOwn(value, "nativePayloadHash"), false);
  assert.equal(Object.hasOwn(value, "nativeRpcHash"), false);
  assert.ok(object(value["result"]));
  assert.equal(value["result"]["geometryVerified"], false);

  const output = path.resolve(process.cwd(), input["out"] as string);
  assert.equal(fs.existsSync(output), true);
  const reportPath = path.join(output, "report.json");
  assert.equal(value["reportPath"], reportPath);
  assert.deepEqual(JSON.parse(fs.readFileSync(reportPath, "utf8")), value);
  for (const filename of array(value["created"])) {
    assert.equal(typeof filename, "string");
    assert.equal(fs.existsSync(filename as string), true);
    assert.equal(path.dirname(filename as string), output);
  }
};

const assertFixtureSources = (fixture: Fixture) => {
  const layout = JSON.parse(fs.readFileSync(fixture.layout, "utf8")) as Record<
    string,
    unknown
  >;
  const calibration = JSON.parse(
    fs.readFileSync(fixture.calibration, "utf8")
  ) as Record<string, unknown>;
  assert.ok(object(layout["result"]));
  const layoutResult = layout["result"];
  assert.ok(object(layoutResult["original"]));
  assert.ok(object(layoutResult["originalCopy"]));
  const original = layoutResult["original"];
  const originalCopy = layoutResult["originalCopy"];
  const originalHash = sha256(
    fs.readFileSync(path.join(fixture.root, "original.png"))
  );
  assert.equal(original["status"], "ESTIMATED");
  assert.equal(original["uncertaintyPx"], 0.5);
  assert.equal(original["sha256"], originalHash);
  assert.deepEqual(
    fs.readFileSync(original["path"] as string),
    fs.readFileSync(originalCopy["path"] as string)
  );

  assert.ok(object(calibration["result"]));
  const calibrationResult = calibration["result"];
  assert.equal(calibration["status"], "unknown");
  assert.equal(calibrationResult["scaleUncertaintyMmPerPixel"], 5 / 3);
  assert.deepEqual(calibrationResult["sourceStatuses"], [
    "ESTIMATED",
    "ESTIMATED",
  ]);
};

test("reference.compare pins the historical d4d5b6d source oracle", () => {
  assert.deepEqual(oracle.oracle, {
    runtimeSourceSHA: "d4d5b6d127a89b9b05b325f235b4a56e478176ab",
    declarationSource:
      "src/composition/library-reference-registration.ts:descriptors.compare",
    implementationSource: "assets/reference_images.py:compare",
    implementationSourceSHA256:
      "5c8fc68b53ce62131de0e3770826d6b7175f175a6290319a25e5e356c9dbb937",
    planSource: "packages/core/src/domain/local-pipeline-plan.ts:planReference",
  });
  const workerSource = fs.readFileSync(
    path.resolve("runtime/reference/reference_images.py")
  );
  assert.equal(sha256(workerSource), oracle.oracle.implementationSourceSHA256);
  const workerText = workerSource.toString("utf8");
  assert.match(workerText, /GM05 offline raster evidence/u);
  assert.doesNotMatch(workerText, /^\s*(?:from|import)\s+adsk\b/mu);
  assert.doesNotMatch(workerText, /\bsubprocess\b|\bos\.system\s*\(/u);
  assert.deepEqual(Object.keys(oracle.cases).sort(), [
    "landmarks",
    "registeredLandmarks",
    "requiredOnly",
    "silhouetteMasks",
  ]);
});

test(
  "public CLI and MCP compare all declared local variants against the pinned oracle",
  {
    skip: missingPythonDependencies,
  },
  (t) => {
    const fixture = createFixture(t);
    assertFixtureSources(fixture);

    const run = (
      name: CompareCase,
      entry: "cli" | "mcp",
      explicitPython: boolean
    ) => {
      const trace = path.join(fixture.temp, `${entry}-${name}.trace.json`);
      const queue = path.join(fixture.temp, `${entry}-${name}-queue`);
      const input = requestFor(name, fixture, {
        ...(explicitPython ? { python } : {}),
      });
      const args =
        entry === "cli"
          ? [
              "coordinator",
              "reference.compare",
              "--input",
              JSON.stringify(input),
            ]
          : ["mcp"];
      const result =
        entry === "cli"
          ? publicCli(args, {
              temp: fixture.temp,
              python,
              trace,
              queue,
            })
          : spawnSync(
              process.execPath,
              [
                "-r",
                path.resolve("tests/fixtures/reference-compare-public.cjs"),
                path.resolve("dist/cli/index.js"),
                "--directory",
                queue,
                ...args,
              ],
              {
                cwd: process.cwd(),
                encoding: "utf8",
                timeout: 30_000,
                maxBuffer: 8 * 1024 * 1024,
                env: {
                  ...process.env,
                  XDG_STATE_HOME: fixture.temp,
                  FMCAD_PYTHON: python,
                  FS_REFERENCE_COMPARE_PYTHON: python,
                  FS_REFERENCE_COMPARE_TRACE: trace,
                },
                input:
                  JSON.stringify({
                    jsonrpc: "2.0",
                    id: 1,
                    method: "tools/call",
                    params: {
                      name: "run_coordinator",
                      arguments: {
                        operationId: "reference.compare",
                        input,
                      },
                    },
                  }) + "\n",
              }
            );
      assert.equal(result.error, undefined, result.error?.message);
      assert.equal(result.status, 0, result.stderr);
      assert.equal(result.stderr, "");
      assert.equal(fs.existsSync(queue), false);

      let output: unknown;
      if (entry === "cli") {
        output = JSON.parse(result.stdout) as unknown;
      } else {
        const frames = result.stdout
          .trim()
          .split("\n")
          .map((line) => JSON.parse(line) as unknown);
        assert.equal(frames.length, 1);
        assert.ok(object(frames[0]));
        assert.equal(frames[0]["jsonrpc"], "2.0");
        assert.equal(frames[0]["id"], 1);
        assert.ok(object(frames[0]["result"]));
        const envelope = frames[0]["result"];
        assert.ok(Array.isArray(envelope["content"]));
        const text = envelope["content"][0];
        assert.ok(object(text));
        output = JSON.parse(text["text"] as string) as unknown;
        assert.deepEqual(envelope["structuredContent"], output);
      }

      assertHistoricalOracle(name, output, fixture.root);
      assertSourceIdentity(name, output, fixture);
      assertArtifacts(input, output);
      assertNoCadDispatch(readTrace(trace), 0, { python, worker: true });
    };

    run("requiredOnly", "cli", false);
    run("landmarks", "cli", true);
    run("registeredLandmarks", "cli", false);
    run("silhouetteMasks", "mcp", false);
  }
);

test("public CLI rejects schema versions before Python, broker, owner or serve startup", (t) => {
  const temp = fs.mkdtempSync(
    path.join(temporaryRoot, "reference-compare-fail-closed-")
  );
  t.after(() => fs.rmSync(temp, { recursive: true, force: true }));
  const trace = path.join(temp, "trace.json");
  const queue = path.join(temp, "queue");
  const result = publicCli(
    [
      "coordinator",
      "reference.compare",
      "--input",
      JSON.stringify({
        schemaVersion: 2,
        calibration: "unused.json",
        comparisons: [],
        out: "unused-output",
      }),
    ],
    { temp, python, trace, queue }
  );

  assert.equal(result.error, undefined);
  assert.equal(result.status, 1);
  assert.equal(result.stderr.trim(), "reference schemaVersion must be 1");
  assert.deepEqual(readTrace(trace).childProcess, []);
  assertNoCadDispatch(readTrace(trace), 1, { python, worker: false });
  assert.equal(fs.existsSync(queue), false);
});

test(
  "reference.compare preserves source-hash and paired-mask failures on the public CLI",
  {
    skip: missingPythonDependencies,
  },
  (t) => {
    const stale = createFixture(t);
    fs.writeFileSync(
      path.join(stale.root, "layout/front.png"),
      Buffer.from("stale crop")
    );
    const staleTrace = path.join(stale.temp, "stale.trace.json");
    const staleQueue = path.join(stale.temp, "stale-queue");
    const staleInput = requestFor("requiredOnly", stale);
    const staleResult = publicCli(
      [
        "coordinator",
        "reference.compare",
        "--input",
        JSON.stringify(staleInput),
      ],
      {
        temp: stale.temp,
        python,
        trace: staleTrace,
        queue: staleQueue,
      }
    );
    assert.equal(staleResult.error, undefined);
    assert.equal(staleResult.status, 1);
    assert.match(staleResult.stderr, /Stale source\/crop: sha256 mismatch/);
    assertNoCadDispatch(readTrace(staleTrace), 1, { python, worker: true });
    assert.equal(fs.existsSync(staleQueue), false);

    const masks = createFixture(t);
    const maskTrace = path.join(masks.temp, "mask.trace.json");
    const maskQueue = path.join(masks.temp, "mask-queue");
    const maskInput = requestFor("silhouetteMasks", masks, {
      renderMask: false,
    });
    const maskResult = publicCli(
      [
        "coordinator",
        "reference.compare",
        "--input",
        JSON.stringify(maskInput),
      ],
      {
        temp: masks.temp,
        python,
        trace: maskTrace,
        queue: maskQueue,
      }
    );
    assert.equal(maskResult.error, undefined);
    assert.equal(maskResult.status, 1);
    assert.match(
      maskResult.stderr,
      /Silhouette comparison requires both referenceMask and renderMask/
    );
    assertNoCadDispatch(readTrace(maskTrace), 1, { python, worker: true });
    assert.equal(fs.existsSync(maskQueue), false);
    const partialOutput = path.resolve(
      process.cwd(),
      maskInput["out"] as string
    );
    assert.equal(fs.existsSync(partialOutput), false);
    assert.equal(fs.existsSync(path.join(partialOutput, "report.json")), false);
  }
);
