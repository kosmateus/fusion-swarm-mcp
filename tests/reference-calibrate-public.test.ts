import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

interface Oracle {
  runtimeSourceSHA: string;
  workerSourceSHA256: string;
  cases: {
    confirmed: unknown;
    checks: unknown;
  };
}

interface DispatchTrace {
  exitCode: number;
  localPythonProbes: {
    executable: string;
    args: string[];
  }[];
  localPythonWorkers: {
    executable: string;
    args: string[];
    shell: false;
    detached: boolean;
  }[];
  otherProcesses: unknown[];
  brokerCalls: unknown[];
  brokerConnections: unknown[];
  ownerStarts: unknown[];
  cadRuntimeMethods: string[][];
  sdkCalls: unknown[];
  nativeRpcCalls: unknown[];
  networkCalls: unknown[];
  queueCreation: unknown[];
  legacyImports: unknown[];
}

const root = path.resolve(".");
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
const temporaryRoot = fs.existsSync("/tmp/opencode")
  ? "/tmp/opencode"
  : os.tmpdir();
const interposer = path.join(
  fixtureRoot,
  "../reference-calibrate-zero-cad-dispatch.cjs"
);
const entrypoint = path.join(root, "dist/cli/index.js");

const object = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === "object" && !Array.isArray(value);

const request = (
  out: string,
  options: { checks?: boolean; python?: string; schemaVersion?: unknown } = {}
): Record<string, unknown> => {
  const data: Record<string, unknown> = {
    schemaVersion: options.schemaVersion ?? 1,
    layout: "layout/report.json",
    dimension: {
      id: "height",
      value: "250 mm",
      uncertainty: "5 mm",
      source: { path: "measurements.md", status: "CONFIRMED" },
    },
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

const createWorkspace = (): string => {
  const directory = fs.mkdtempSync(
    path.join(temporaryRoot, "reference-calibrate-public-")
  );
  fs.cpSync(fixtureRoot, directory, { recursive: true });
  return directory;
};

const environment = (directory: string, trace: string) => {
  const privatePythonPath = path.isAbsolute(python)
    ? `${path.dirname(python)}${path.delimiter}${process.env["PATH"] ?? ""}`
    : process.env["PATH"];
  return {
    ...process.env,
    PATH: privatePythonPath,
    FMCAD_PYTHON: python,
    XDG_STATE_HOME: path.join(directory, "state"),
    FS_REFERENCE_CALIBRATE_QUEUE: path.join(
      directory,
      "state",
      "fusion-swarm-mcp"
    ),
    FS_REFERENCE_CALIBRATE_TRACE: trace,
  };
};

const runCli = (
  directory: string,
  name: string,
  input: Record<string, unknown>
) => {
  const trace = path.join(directory, `${name}-trace.json`);
  const result = spawnSync(
    process.execPath,
    [
      "-r",
      interposer,
      entrypoint,
      "coordinator",
      "reference.calibrate",
      "--input",
      JSON.stringify(input),
    ],
    {
      cwd: directory,
      encoding: "utf8",
      timeout: 30_000,
      env: environment(directory, trace),
    }
  );
  return { result, trace: readTrace(trace) };
};

const runMcp = (directory: string, name: string, input: unknown) => {
  const trace = path.join(directory, `${name}-trace.json`);
  const result = spawnSync(
    process.execPath,
    ["-r", interposer, entrypoint, "mcp"],
    {
      cwd: directory,
      encoding: "utf8",
      timeout: 30_000,
      env: environment(directory, trace),
      input:
        JSON.stringify({
          jsonrpc: "2.0",
          id: 97,
          method: "tools/call",
          params: {
            name: "run_coordinator",
            arguments: {
              operationId: "reference.calibrate",
              input,
            },
          },
        }) + "\n",
    }
  );
  return { result, trace: readTrace(trace) };
};

const readTrace = (filename: string): DispatchTrace => {
  assert.equal(fs.existsSync(filename), true, "dispatch trace was not written");
  return JSON.parse(fs.readFileSync(filename, "utf8")) as DispatchTrace;
};

const assertNoCadDispatch = (trace: DispatchTrace, queue: string): void => {
  assert.deepEqual(trace.brokerCalls, []);
  assert.deepEqual(trace.brokerConnections, []);
  assert.deepEqual(trace.ownerStarts, []);
  assert.deepEqual(trace.sdkCalls, []);
  assert.deepEqual(trace.nativeRpcCalls, []);
  assert.deepEqual(trace.networkCalls, []);
  assert.deepEqual(trace.otherProcesses, []);
  assert.deepEqual(trace.queueCreation, []);
  assert.deepEqual(trace.legacyImports, []);
  assert.equal(
    fs.existsSync(queue),
    false,
    "the broker queue must not be created"
  );
  assert.equal(
    trace.cadRuntimeMethods.some((operations) =>
      operations.includes("reference.calibrate")
    ),
    false,
    "local calibration must not be registered as a CAD runtime method"
  );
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

const assertLocalWorker = (trace: DispatchTrace): void => {
  assert.equal(trace.localPythonProbes.length, 1);
  const probe = trace.localPythonProbes[0]!;
  assert.equal(probe.executable, python);
  assert.deepEqual(probe.args.slice(0, 3), ["-I", "-B", "-c"]);
  assert.equal(probe.args[4], '["PIL","numpy","scipy"]');
  assert.equal(trace.localPythonWorkers.length, 1);
  const worker = trace.localPythonWorkers[0]!;
  assert.equal(worker.executable, python);
  assert.deepEqual(worker.args.slice(0, 2), ["-I", "-B"]);
  assert.equal(worker.args.at(-1), "reference.calibrate");
  const workerPath = worker.args[2]!;
  assert.equal(
    path.resolve(workerPath),
    path.resolve("runtime/reference/reference_images.py")
  );
  const workerHash = createHash("sha256")
    .update(fs.readFileSync(workerPath))
    .digest("hex");
  assert.equal(workerHash, oracle.workerSourceSHA256);
};

test("public CLI and MCP reject bad schema before worker or broker startup", () => {
  const directory = createWorkspace();
  try {
    const queue = path.join(directory, "state/fusion-swarm-mcp");
    const cli = runCli(
      directory,
      "invalid-cli",
      request("must-not-exist", { schemaVersion: 2 })
    );
    assert.equal(cli.result.error, undefined);
    assert.equal(cli.result.status, 1, cli.result.stderr);
    assert.match(cli.result.stderr, /reference schemaVersion must be 1/);
    assert.equal(fs.existsSync(path.join(directory, "must-not-exist")), false);
    assert.deepEqual(cli.trace.localPythonProbes, []);
    assert.deepEqual(cli.trace.localPythonWorkers, []);
    assertNoCadDispatch(cli.trace, queue);

    const mcp = runMcp(directory, "invalid-mcp", {
      ...request("must-not-exist", { schemaVersion: 2 }),
    });
    assert.equal(mcp.result.error, undefined);
    assert.equal(mcp.result.status, 0, mcp.result.stderr);
    const frames = mcp.result.stdout
      .trim()
      .split("\n")
      .map((line) => JSON.parse(line) as Record<string, unknown>);
    assert.equal(frames.length, 1);
    assert.ok(object(frames[0]));
    assert.ok(object(frames[0]["error"]));
    assert.match(
      String((frames[0]["error"] as Record<string, unknown>)["message"]),
      /reference schemaVersion must be 1/
    );
    assert.deepEqual(mcp.trace.localPythonProbes, []);
    assert.deepEqual(mcp.trace.localPythonWorkers, []);
    assert.equal(fs.existsSync(path.join(directory, "must-not-exist")), false);
    assertNoCadDispatch(mcp.trace, queue);
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});

test(
  "public CLI and MCP execute reference.calibrate only in the local Python worker",
  {
    skip:
      !pythonAvailable &&
      "Pillow, NumPy and SciPy are not installed for the selected local Python",
  },
  () => {
    assert.equal(
      oracle.runtimeSourceSHA,
      "d4d5b6d127a89b9b05b325f235b4a56e478176ab"
    );
    const directory = createWorkspace();
    try {
      const queue = path.join(directory, "state/fusion-swarm-mcp");
      const cli = runCli(directory, "cli", request("cli-output"));
      assert.equal(cli.result.error, undefined);
      assert.equal(cli.result.status, 0, cli.result.stderr);
      assert.equal(cli.result.stderr, "");
      assert.deepEqual(
        normalizePaths(JSON.parse(cli.result.stdout) as unknown),
        normalizePaths(oracle.cases.confirmed)
      );
      assertLocalWorker(cli.trace);
      assertNoCadDispatch(cli.trace, queue);

      const mcp = runMcp(
        directory,
        "mcp",
        request("mcp-output", { checks: true, python })
      );
      assert.equal(mcp.result.error, undefined);
      assert.equal(mcp.result.status, 0, mcp.result.stderr);
      assert.equal(mcp.result.stderr, "");
      const frames = mcp.result.stdout
        .trim()
        .split("\n")
        .map((line) => JSON.parse(line));
      assert.equal(frames.length, 1);
      const frame = frames[0] as {
        result?: { content?: { text?: string }[]; structuredContent?: unknown };
      };
      const structuredContent = frame.result?.structuredContent;
      assert.deepEqual(
        normalizePaths(structuredContent),
        normalizePaths(oracle.cases.checks)
      );
      assert.equal(
        frame.result?.content?.[0]?.text,
        JSON.stringify(structuredContent)
      );
      assertLocalWorker(mcp.trace);
      assertNoCadDispatch(mcp.trace, queue);
    } finally {
      fs.rmSync(directory, { recursive: true, force: true });
    }
  }
);
