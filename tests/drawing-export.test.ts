import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import test from "node:test";
import { capabilityInventory } from "../src/catalog/inventory";
import { batchCatalog } from "../src/coordinators/batch-validation/catalog";
import { createCoordinatorPort } from "../src/composition/coordinators";
import type { BrokerPort } from "../src/contracts";
import type { DrawingArtifactsPort } from "../src/contracts/drawing-artifacts";
import type { Model, Scene } from "../src/drawing/types";
import { createDrawingExporter } from "../src/coordinators/drawing-export";
import { createDrawingArtifactsPort } from "../src/persistence/drawing-artifacts";

const history = JSON.parse(
  fs.readFileSync(
    path.resolve("tests/fixtures/drawing-check-history.json"),
    "utf8"
  )
) as { models: Record<string, Model> };
const packageModel = history.models["rich"]!;
const sourceMap = {
  dimensions: Object.fromEntries(
    packageModel.dimensions.map(({ id, source }) => [id, source])
  ),
  items: Object.fromEntries(
    packageModel.items.map(({ item, source }) => [String(item), source])
  ),
  notes: Object.fromEntries(
    packageModel.notes.map(({ id, source }) => [id, source])
  ),
};

const pinnedRuntime = {
  commit: "d4d5b6d127a89b9b05b325f235b4a56e478176ab",
  // SHA-256 of dist/src/dist/node-adapters/persistence/drawing-export.js.
  exporterSha256:
    "116b8840791e0287ec26c789451d74832e9cf1f50b6d0bee618e3e38877543ac",
  sceneSha256:
    "fef8d59efb10af74c126ad1c010c404313c8be3dd7b9203bf3a96ebba21a2f0b",
  // The corrected PDF golden intentionally differs from the frozen runtime:
  // its text height was converted from mm to points twice.
  formats: {
    svg: {
      sha256:
        "b3bde4f5abf24acc40d15af74ca48d5a03486495ca5ca5d61f51084f10a6ac43",
      sizeBytes: 7061,
    },
    pdf: {
      sha256:
        "69a7c04b7c9cd76bbcd436f36babac3c0afa6f3caf1e38bd1b72ba63fdc5d838",
      sizeBytes: 4316,
    },
    dxf: {
      sha256:
        "e0c977e88fcb87cf0cd0f56546c883ad22b31aa4ddcf5ef25b3a0c882edfcd85",
      sizeBytes: 6385,
    },
  },
} as const;

// Frozen output of scene.js (SHA-256 af53476711ef76a6984a844d3a5b67e7ce6f13fbb5fa0c7cc4af7d7516e8f9c9)
// from the pinned runtime commit for models.rich.
const scene: Scene = JSON.parse(
  fs.readFileSync(
    path.resolve("tests/fixtures/drawing-export-scene.json"),
    "utf8"
  )
) as Scene;

const formatSubsets = [
  ["svg"],
  ["pdf"],
  ["dxf"],
  ["svg", "pdf"],
  ["svg", "dxf"],
  ["pdf", "dxf"],
  ["svg", "pdf", "dxf"],
] as const;

test("drawing.export matches the frozen public declaration and accepted inputs", () => {
  assert.equal(hash(JSON.stringify(scene, null, 2)), pinnedRuntime.sceneSha256);
  assert.deepEqual(scene.semantics.sourceMap, sourceMap);
  assert.deepEqual(scene.semantics.items, packageModel.items);
  assert.deepEqual(
    scene.semantics.balloons,
    packageModel.balloons.map(({ id, view, item }) => ({ id, view, item }))
  );
  assert.deepEqual(
    scene.semantics.dimensions,
    packageModel.dimensions.map(
      ({ id, view, kind, valueMm, toleranceMm, source }) => ({
        id,
        view,
        kind,
        ...(valueMm === undefined ? {} : { valueMm }),
        toleranceMm,
        source,
      })
    )
  );
  const declarations = capabilityInventory.filter(
    ({ item }) => item.id === "drawing.export"
  );
  assert.equal(declarations.length, 1);
  const declaration = declarations[0]!.item;
  assert.deepEqual(
    {
      id: declaration.id,
      method: declaration.method,
      service: declaration.service,
      backend: declaration.prerequisites.backend,
      sdk: declaration.prerequisites.sdk,
      cloud: declaration.prerequisites.cloud,
      requiredInputs: declaration.prerequisites.requiredInputs,
    },
    {
      id: "drawing.export",
      method: "drawing export",
      service: "local:drawing-export",
      backend: ["local"],
      sdk: "none",
      cloud: "none",
      requiredInputs: ["schemaVersion", "package", "formats", "out"],
    }
  );
  assert.deepEqual(batchCatalog["drawing.export"], {
    required: ["schemaVersion", "package", "formats", "out"],
    inputKeys: ["schemaVersion", "package", "formats", "out"],
    readOnly: true,
    nodeOnly: true,
  });
});

const hash = (value: Buffer | string) =>
  crypto.createHash("sha256").update(value).digest("hex");

const writePrivatePackageFixture = (
  root: string,
  status = "unknown",
  packageScene: Scene = scene
) => {
  const sourceDirectory = path.join(root, "source");
  fs.mkdirSync(sourceDirectory);
  const scenePath = path.join(sourceDirectory, "scene.json");
  const sceneBytes = JSON.stringify(packageScene, null, 2);
  fs.writeFileSync(scenePath, sceneBytes, { flag: "wx" });
  const report = {
    schemaVersion: 1,
    operation: "drawing.package",
    status,
    result: {
      ...structuredClone(packageModel),
      scene: { path: scenePath, sha256: hash(sceneBytes) },
      sourceMap: packageScene.semantics.sourceMap,
    },
  };
  const reportPath = path.join(sourceDirectory, "report.json");
  const reportBytes = JSON.stringify(report, null, 2);
  fs.writeFileSync(reportPath, reportBytes, { flag: "wx" });
  return {
    report,
    identity: { path: reportPath, sha256: hash(reportBytes) },
    scene: packageScene,
  };
};

const harness = (
  t: import("node:test").TestContext,
  reportStatus = "unknown",
  packageScene: Scene = scene
) => {
  const parent = fs.existsSync("/tmp/opencode") ? "/tmp/opencode" : os.tmpdir();
  const root = fs.mkdtempSync(path.join(parent, "drawing-export-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const source = writePrivatePackageFixture(root, reportStatus, packageScene);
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
    source,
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
  const { events, exporter, request, root, source } = harness(t);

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
    assert.equal(output["operation"], "drawing.export");
    assert.equal(output["schemaVersion"], 1);
    assert.equal(output["success"], true);
    assert.deepEqual(output["documentIdentity"], packageModel.documentIdentity);
    assert.equal(output.result["packageStatus"], "unknown");
    assert.deepEqual(output.result["package"], source.identity);
    assert.deepEqual(output.result["formats"], formats);
    assert.deepEqual(output.result["sourceMap"], sourceMap);
    assert.deepEqual(
      files.map((file) => file.format),
      formats
    );
    for (const file of files) {
      const expected = pinnedRuntime.formats[file.format];
      const bytes = fs.readFileSync(file.path);
      const stat = fs.lstatSync(file.path);
      assert.equal(stat.isFile(), true, file.format);
      assert.equal(file.sha256, expected.sha256, file.format);
      assert.equal(file.sizeBytes, expected.sizeBytes, file.format);
      assert.equal(stat.size, expected.sizeBytes, file.format);
      assert.equal(
        crypto.createHash("sha256").update(bytes).digest("hex"),
        expected.sha256,
        file.format
      );
    }
    const reportPath = output["reportPath"];
    assert.equal(typeof reportPath, "string");
    assert.equal(path.dirname(String(reportPath)), path.join(root, "export"));
    assert.equal(path.basename(String(reportPath)), "report.json");
    assert.equal(fs.lstatSync(reportPath).isFile(), true);
    const persistedReport = JSON.parse(
      fs.readFileSync(reportPath, "utf8")
    ) as Record<string, unknown>;
    const returnedReport: Record<string, unknown> = Object.fromEntries(
      Object.entries(output).filter(([key]) => key !== "reportPath")
    );
    assert.deepEqual(persistedReport, returnedReport);
    fs.rmSync(path.dirname(output.reportPath), {
      recursive: true,
      force: true,
    });
  }
});

test("drawing.export converts PDF text heights from millimeters to points once", (t) => {
  const { exporter, request } = harness(t);
  const output = exporter.execute(request(["pdf"]));
  const file = (output.result["files"] as { path: string }[])[0]!;
  const pdf = fs.readFileSync(file.path, "latin1");

  assert.match(pdf, /BT \/F1 9\.92 Tf /);
  assert.doesNotMatch(pdf, /BT \/F1 28\.12 Tf /);
});

test("drawing.export sanitizes DXF text line breaks without emitting records", (t) => {
  const multilineScene = structuredClone(scene);
  const text = multilineScene.primitives.find(
    (primitive) => primitive.type === "text"
  );
  assert.ok(text && text.type === "text");
  text.text = "SAFE\r\n0\r\nSECTION\r\n2\r\nINJECTED";

  const { exporter, request } = harness(t, "unknown", multilineScene);
  const output = exporter.execute(request(["dxf"]));
  const file = (output.result["files"] as { path: string }[])[0]!;
  const dxf = fs.readFileSync(file.path, "utf8");

  assert.doesNotMatch(dxf, /\r\n0\r\nSECTION\r\n2\r\nINJECTED\r\n/);
  assert.ok(dxf.includes("\r\n1\r\nSAFE  0  SECTION  2  INJECTED\r\n"));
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

test("drawing.export reports deferred cleanup and retains actual partial output", (t) => {
  const parent = fs.existsSync("/tmp/opencode") ? "/tmp/opencode" : os.tmpdir();
  const root = fs.mkdtempSync(path.join(parent, "drawing-export-failure-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const source = writePrivatePackageFixture(root);
  const artifacts = createDrawingArtifactsPort();
  const publicationFailure = new Error("injected report write failure");
  const ports: DrawingArtifactsPort = {
    ...artifacts,
    writeFileExclusive: (file, contents) => {
      if (path.basename(file) === "report.json") throw publicationFailure;
      artifacts.writeFileExclusive(file, contents);
    },
  };
  const exporter = createDrawingExporter(ports);
  const out = path.join(root, "export");

  assert.throws(
    () =>
      exporter.execute({
        schemaVersion: 1,
        package: source.identity.path,
        formats: ["svg"],
        out,
      }),
    (error) => {
      assert.ok(error instanceof AggregateError);
      assert.equal(
        error.message,
        "Drawing publication failed; cleanup deferred"
      );
      assert.equal(error.cause, publicationFailure);
      assert.equal(error.errors[0], publicationFailure);
      assert.match(error.errors[1]!.message, /Atomic cleanup is unavailable/);
      return true;
    }
  );
  assert.equal(fs.lstatSync(out).isDirectory(), true);
  assert.equal(
    hash(fs.readFileSync(path.join(out, "sheet.svg"))),
    pinnedRuntime.formats.svg.sha256
  );
  assert.equal(fs.existsSync(path.join(out, "report.json")), false);
});

test("drawing.export uses the real local coordinator handler without BrokerPort calls", async (t) => {
  const parent = fs.existsSync("/tmp/opencode") ? "/tmp/opencode" : os.tmpdir();
  const root = fs.mkdtempSync(path.join(parent, "drawing-export-coordinator-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const source = writePrivatePackageFixture(root);
  const calls: string[] = [];
  const unexpected = async (operation: string): Promise<never> => {
    calls.push(operation);
    throw new Error("Unexpected BrokerPort call: " + operation);
  };
  const broker: BrokerPort = {
    submit: () => unexpected("submit"),
    get: () => unexpected("get"),
    cancel: () => unexpected("cancel"),
    status: () => unexpected("status"),
    control: () => unexpected("control"),
  };
  const coordinator = createCoordinatorPort({
    broker,
    clientId: "drawing-export-test",
    sourceRoot: process.cwd(),
  });
  const out = path.join(root, "export");
  const output = await coordinator.execute({
    operationId: "drawing.export",
    input: {
      schemaVersion: 1,
      package: source.identity.path,
      formats: ["svg", "pdf", "dxf"],
      out,
    },
  });

  assert.deepEqual(calls, []);
  assert.ok(output && typeof output === "object" && !Array.isArray(output));
  const result = output as Record<string, unknown>;
  assert.equal(result["operation"], "drawing.export");
  const reportPath = String(result["reportPath"]);
  const report = JSON.parse(fs.readFileSync(reportPath, "utf8"));
  const returnedReport = { ...result };
  delete returnedReport["reportPath"];
  assert.deepEqual(report, returnedReport);
  const files = (result["result"] as Record<string, unknown>)["files"] as {
    format: keyof typeof pinnedRuntime.formats;
    path: string;
    sha256: string;
    sizeBytes: number;
  }[];
  for (const file of files) {
    const bytes = fs.readFileSync(file.path);
    const expected = pinnedRuntime.formats[file.format];
    assert.equal(hash(bytes), expected.sha256, file.format);
    assert.equal(file.sha256, expected.sha256, file.format);
    assert.equal(file.sizeBytes, expected.sizeBytes, file.format);
  }
});

test("public CLI and MCP render all format subsets to real files without outbound dispatch", (t) => {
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
    };
    assert.equal(trace.exitCode, result.status);
    assert.deepEqual(trace.calls, []);
    assert.equal(fs.existsSync(queue), false);
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stderr, "");
    assert.deepEqual(trace, {
      exitCode: 0,
      calls: [],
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
    assert.equal(output["schemaVersion"], 1);
    assert.equal(output["status"], "unknown");
    assert.equal(output["success"], true);
    assert.deepEqual(output["documentIdentity"], packageModel.documentIdentity);
    assert.equal(output["frame"], "sheet");
    assert.equal(output["associativity"], "snapshot");
    assert.equal(output["nativeAcceptance"], "notEvaluated");
    const reportPath = output["reportPath"];
    assert.equal(typeof reportPath, "string");
    assert.equal(path.dirname(String(reportPath)), outputDirectory);
    assert.equal(path.basename(String(reportPath)), "report.json");
    const resultObject = output["result"] as Record<string, unknown>;
    assert.equal(resultObject["packageStatus"], "unknown");
    assert.deepEqual(resultObject["package"], source.identity);
    assert.deepEqual(resultObject["formats"], formats);
    assert.deepEqual(resultObject["sourceMap"], sourceMap);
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
      assert.equal(fs.lstatSync(file.path).isFile(), true, file.format);
      assert.equal(path.dirname(file.path), outputDirectory, file.format);
      assert.equal(path.basename(file.path), `sheet.${file.format}`);
      assert.equal(file.sha256, expected.sha256, file.format);
      assert.equal(file.sizeBytes, expected.sizeBytes, file.format);
      assert.equal(hash(bytes), expected.sha256, file.format);
    }
    const report = JSON.parse(
      fs.readFileSync(String(reportPath), "utf8")
    ) as Record<string, unknown>;
    const returnedReport: Record<string, unknown> = Object.fromEntries(
      Object.entries(output).filter(([key]) => key !== "reportPath")
    );
    assert.deepEqual(report, returnedReport);
    return output;
  };

  for (const [index, formats] of formatSubsets.entries()) {
    run("cli", formats, index);
    run("mcp", formats, index);
  }
});
