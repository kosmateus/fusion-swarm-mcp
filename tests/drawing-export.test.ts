import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import test from "node:test";
import type { DrawingArtifactsPort } from "../src/contracts/drawing-artifacts";
import type { Scene } from "../src/drawing/types";
import { createDrawingExporter } from "../src/coordinators/drawing-export";
import { createDrawingArtifactsPort } from "../src/persistence/drawing-artifacts";

const pinnedRuntime = {
  commit: "d4d5b6d127a89b9b05b325f235b4a56e478176ab",
  // SHA-256 of dist/src/dist/node-adapters/persistence/drawing-export.js.
  exporterSha256:
    "116b8840791e0287ec26c789451d74832e9cf1f50b6d0bee618e3e38877543ac",
  formats: {
    svg: {
      sha256:
        "8918b35b54eb78ffc4a9a75ecaa015ed63096f34d09408daccc637fe44904c11",
      sizeBytes: 1046,
    },
    pdf: {
      sha256:
        "8c30913e728544b26135be7e5ca1d31c5a4bac8088155e427ac6b593d343d008",
      sizeBytes: 1779,
    },
    dxf: {
      sha256:
        "784a403c554946e3fbc037aa8aab170529b6435bd434abf45ad096e53f04f0cf",
      sizeBytes: 1022,
    },
  },
} as const;

const scene: Scene = {
  sheet: { sizeMm: [100, 80] },
  semantics: {
    sourceMap: {
      dimensions: {
        d1: { path: "spec.json", status: "CONFIRMED" },
      },
      items: {},
      notes: {},
    },
  },
  primitives: [
    { type: "line", from: [0, 0], to: [60, 40], width: 0.7 },
    { type: "circle", center: [20, 20], r: 6 },
    { type: "arc", center: [40, 30], r: 9, startDeg: 15, sweepDeg: 240 },
    {
      type: "polyline",
      points: [
        [1, 2],
        [5, 7],
        [8, 3],
      ],
      closed: true,
    },
    {
      type: "polyline",
      points: [
        [1, 2],
        [5, 7],
      ],
      closed: false,
    },
    { type: "rect", from: [10, 10], to: [30, 25] },
    {
      type: "solid",
      points: [
        [10, 10],
        [20, 10],
        [15, 18],
      ],
    },
    {
      type: "text",
      at: [30, 50],
      text: "⌀10 ° ⏥ ⌖ ⟂ ∥ & < >",
      height: 2.5,
      align: "middle",
    },
  ],
};

const formatSubsets = [
  ["svg"],
  ["pdf"],
  ["dxf"],
  ["svg", "pdf"],
  ["svg", "dxf"],
  ["pdf", "dxf"],
  ["svg", "pdf", "dxf"],
] as const;

const hash = (value: Buffer | string) =>
  crypto.createHash("sha256").update(value).digest("hex");

const writePrivatePackageFixture = (root: string, status = "unknown") => {
  const sourceDirectory = path.join(root, "source");
  fs.mkdirSync(sourceDirectory);
  const scenePath = path.join(sourceDirectory, "scene.json");
  const sceneBytes = JSON.stringify(scene, null, 2);
  fs.writeFileSync(scenePath, sceneBytes, { flag: "wx" });
  const report = {
    schemaVersion: 1,
    operation: "drawing.package",
    status,
    result: {
      documentIdentity: { name: "Private export fixture" },
      scene: { path: scenePath, sha256: hash(sceneBytes) },
    },
  };
  const reportPath = path.join(sourceDirectory, "report.json");
  const reportBytes = JSON.stringify(report, null, 2);
  fs.writeFileSync(reportPath, reportBytes, { flag: "wx" });
  return {
    report,
    identity: { path: reportPath, sha256: hash(reportBytes) },
    scene,
  };
};

const harness = (
  t: import("node:test").TestContext,
  reportStatus = "unknown"
) => {
  const parent = fs.existsSync("/tmp/opencode") ? "/tmp/opencode" : os.tmpdir();
  const root = fs.mkdtempSync(path.join(parent, "drawing-export-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const source = writePrivatePackageFixture(root, reportStatus);
  const events: string[] = [];
  const basePort = createDrawingArtifactsPort();
  const ports: DrawingArtifactsPort = {
    ...basePort,
    outputDirectory: (value) => {
      events.push("outputDirectory");
      return basePort.outputDirectory(value);
    },
    readPackage: (file, expected) => {
      events.push("readPackage");
      assert.equal(file, source.identity.path);
      assert.equal(expected, "drawing.package");
      const read = basePort.readPackage(file, expected);
      assert.deepEqual(read.identity, source.identity);
      return read;
    },
    publishDirectory: (directory, write) => {
      events.push("publishDirectory");
      return basePort.publishDirectory(directory, write);
    },
  };
  return {
    events,
    root,
    exporter: createDrawingExporter(ports),
    request: (formats: readonly string[], out = path.join(root, "export")) => ({
      schemaVersion: 1,
      package: source.identity.path,
      formats,
      out,
    }),
  };
};

test("drawing.export reproduces every pinned format subset and artifact byte", (t) => {
  assert.equal(
    pinnedRuntime.commit,
    "d4d5b6d127a89b9b05b325f235b4a56e478176ab"
  );
  assert.equal(
    Object.keys(pinnedRuntime.formats).sort().join(","),
    "dxf,pdf,svg"
  );
  const { events, exporter, request } = harness(t);

  for (const formats of formatSubsets) {
    const previousEvents = events.length;
    const output = exporter.execute(request(formats));
    assert.deepEqual(events.slice(previousEvents), [
      "outputDirectory",
      "readPackage",
      "publishDirectory",
    ]);
    const files = output.result["files"] as {
      format: keyof typeof pinnedRuntime.formats;
      path: string;
      sha256: string;
      sizeBytes: number;
    }[];
    assert.equal(output.status, "unknown");
    assert.equal(output.result["packageStatus"], "unknown");
    assert.deepEqual(output.result["formats"], formats);
    assert.deepEqual(output.result["sourceMap"], scene.semantics.sourceMap);
    assert.deepEqual(
      files.map((file) => file.format),
      formats
    );
    for (const file of files) {
      const expected = pinnedRuntime.formats[file.format];
      const bytes = fs.readFileSync(file.path);
      assert.equal(file.sha256, expected.sha256, file.format);
      assert.equal(file.sizeBytes, expected.sizeBytes, file.format);
      assert.equal(
        crypto.createHash("sha256").update(bytes).digest("hex"),
        expected.sha256,
        file.format
      );
    }
    assert.equal(fs.existsSync(output.reportPath), true);
    assert.deepEqual(
      JSON.parse(fs.readFileSync(output.reportPath, "utf8")),
      Object.fromEntries(
        Object.entries(output).filter(([key]) => key !== "reportPath")
      )
    );
    fs.rmSync(path.dirname(output.reportPath), {
      recursive: true,
      force: true,
    });
  }
});

test("drawing.export preserves required-field, format, and effect ordering errors", (t) => {
  const { events, exporter, request, root } = harness(t);
  const valid = request(["svg"]);
  for (const required of ["schemaVersion", "package", "formats", "out"]) {
    const missing: Record<string, unknown> = { ...valid };
    delete missing[required];
    assert.throws(
      () => exporter.execute(missing),
      new RegExp("Missing CAD inputs: " + required)
    );
    assert.deepEqual(events, []);
  }
  assert.throws(
    () => exporter.execute({}),
    /Missing CAD inputs: schemaVersion, package, formats, out/
  );
  assert.deepEqual(events, []);

  const invalidOut = request([], path.join(root, "missing-parent", "output"));
  assert.throws(
    () => exporter.execute(invalidOut),
    /out must be NEW with existing parent/
  );
  assert.deepEqual(events, ["outputDirectory"]);

  events.length = 0;
  assert.throws(
    () => exporter.execute(request([])),
    /formats must be a nonempty array/
  );
  assert.deepEqual(events, ["outputDirectory"]);

  events.length = 0;
  assert.throws(
    () => exporter.execute(request(["dwg"])),
    /unsupported format dwg; supported: svg, pdf, dxf/
  );
  assert.deepEqual(events, ["outputDirectory"]);

  events.length = 0;
  assert.throws(
    () => exporter.execute(request(["svg", "svg"])),
    /duplicate format svg/
  );
  assert.deepEqual(events, ["outputDirectory"]);

  events.length = 0;
  assert.throws(
    () => exporter.execute({ ...valid, schemaVersion: 2 }),
    /drawing\.export schemaVersion must be 1/
  );
  assert.deepEqual(events, []);

  assert.throws(
    () => exporter.execute({ ...valid, undeclared: true }),
    /Unknown CAD inputs: undeclared/
  );
  assert.throws(() => exporter.execute(null), /CAD data must be an object/);
});

test("drawing.export preserves every drawing.package report status", (t) => {
  for (const status of ["pass", "unknown", "fail"]) {
    const { exporter, request } = harness(t, status);
    const output = exporter.execute(request(["svg"]));
    assert.equal(output.status, status);
    assert.equal(output.result["packageStatus"], status);
    fs.rmSync(path.dirname(output.reportPath), {
      recursive: true,
      force: true,
    });
  }
});

test("drawing.export rejects a stale scene before publishing output", (t) => {
  const { events, exporter, request, root } = harness(t);
  const scenePath = path.join(root, "source", "scene.json");
  fs.appendFileSync(scenePath, " ");
  const output = request(["svg"]);
  assert.throws(
    () => exporter.execute(output),
    /Stale drawing scene: sha256 mismatch/
  );
  assert.deepEqual(events, ["outputDirectory", "readPackage"]);
  assert.equal(fs.existsSync(output.out), false);
});

test("drawing.export requires a verified drawing.package namespace", (t) => {
  const { events, exporter, request, root } = harness(t);
  const reportPath = path.join(root, "source", "report.json");
  const report = JSON.parse(fs.readFileSync(reportPath, "utf8")) as {
    operation: string;
  };
  report.operation = "drawing.check";
  fs.writeFileSync(reportPath, JSON.stringify(report, null, 2));
  const output = request(["svg"]);
  assert.throws(
    () => exporter.execute(output),
    /Wrong drawing report kind\/version/
  );
  assert.deepEqual(events, ["outputDirectory", "readPackage"]);
  assert.equal(fs.existsSync(output.out), false);
});

test("public CLI and MCP export all format subsets without broker, owner, or SDK dispatch", (t) => {
  const parent = fs.existsSync("/tmp/opencode") ? "/tmp/opencode" : os.tmpdir();
  const root = fs.mkdtempSync(path.join(parent, "drawing-export-public-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const source = writePrivatePackageFixture(root);
  const queue = path.join(root, "fusion-swarm-mcp");
  const fixture = path.resolve("tests/fixtures/batch-zero-dispatch.cjs");
  const entrypoint = path.resolve("dist/cli/index.js");

  const run = (
    transport: "cli" | "mcp",
    formats: readonly string[],
    index: number
  ) => {
    const outputDirectory = path.join(
      root,
      `${transport}-${index}-${formats.join("-")}`
    );
    const tracePath = path.join(root, `${transport}-${index}-trace.json`);
    const data = {
      schemaVersion: 1,
      package:
        transport === "cli"
          ? path.relative(process.cwd(), source.identity.path)
          : source.identity.path,
      formats,
      out:
        transport === "cli"
          ? path.relative(process.cwd(), outputDirectory)
          : outputDirectory,
    };
    const environment = {
      ...process.env,
      XDG_STATE_HOME: root,
      FS_BATCH_DISPATCH_TRACE: tracePath,
    };
    const input =
      transport === "cli"
        ? undefined
        : JSON.stringify({
            jsonrpc: "2.0",
            id: index,
            method: "tools/call",
            params: {
              name: "run_coordinator",
              arguments: { operationId: "drawing.export", input: data },
            },
          }) + "\n";
    const args =
      transport === "cli"
        ? [
            "-r",
            fixture,
            entrypoint,
            "coordinator",
            "drawing.export",
            "--input",
            JSON.stringify(data),
          ]
        : ["-r", fixture, entrypoint, "mcp"];
    const result = spawnSync(process.execPath, args, {
      cwd: process.cwd(),
      encoding: "utf8",
      timeout: 10_000,
      env: environment,
      input,
    });
    assert.equal(result.error, undefined);
    const trace = JSON.parse(fs.readFileSync(tracePath, "utf8")) as {
      exitCode: number;
      calls: string[];
      sdkPayloads: unknown[];
      nativeRpcPayloads: unknown[];
    };
    assert.equal(trace.exitCode, result.status);
    assert.deepEqual(trace.calls, []);
    assert.deepEqual(trace.sdkPayloads, []);
    assert.deepEqual(trace.nativeRpcPayloads, []);
    assert.equal(fs.existsSync(queue), false);
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stderr, "");
    assert.deepEqual(trace, {
      exitCode: 0,
      calls: [],
      sdkPayloads: [],
      nativeRpcPayloads: [],
    });
    assert.equal(fs.existsSync(queue), false);
    const response = JSON.parse(result.stdout) as Record<string, unknown>;
    const output =
      transport === "cli"
        ? response
        : ((response["result"] as Record<string, unknown>)[
            "structuredContent"
          ] as Record<string, unknown>);
    assert.equal(output["operation"], "drawing.export");
    assert.equal(output["status"], "unknown");
    assert.equal(output["success"], true);
    assert.deepEqual(output["documentIdentity"], {
      name: "Private export fixture",
    });
    assert.equal(output["frame"], "sheet");
    assert.equal(output["associativity"], "snapshot");
    assert.equal(output["nativeAcceptance"], "notEvaluated");
    const reportPath = output["reportPath"];
    assert.equal(typeof reportPath, "string");
    const resultObject = output["result"] as Record<string, unknown>;
    assert.equal(resultObject["packageStatus"], "unknown");
    assert.deepEqual(resultObject["formats"], formats);
    const files = resultObject["files"] as {
      format: keyof typeof pinnedRuntime.formats;
      path: string;
      sha256: string;
      sizeBytes: number;
    }[];
    assert.deepEqual(
      files.map((file) => file.format),
      formats
    );
    for (const file of files) {
      const expected = pinnedRuntime.formats[file.format];
      const bytes = fs.readFileSync(file.path);
      assert.equal(file.sha256, expected.sha256, file.format);
      assert.equal(file.sizeBytes, expected.sizeBytes, file.format);
      assert.equal(hash(bytes), expected.sha256, file.format);
    }
    assert.equal(
      JSON.stringify(output).includes('"code"'),
      false,
      "the local drawing export result must not contain a Fusion payload"
    );
    return output;
  };

  for (const [index, formats] of formatSubsets.entries()) {
    run("cli", formats, index);
    run("mcp", formats, index);
  }
});
