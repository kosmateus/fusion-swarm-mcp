import assert from "node:assert/strict";
import crypto from "node:crypto";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { createLocalCoordinatorPort } from "../src/composition/coordinators";
import type { JsonValue } from "../src/contracts";
import type { Model, Scene, Source } from "../src/drawing/types";

const history = JSON.parse(
  fs.readFileSync(
    path.resolve("tests/fixtures/drawing-check-history.json"),
    "utf8"
  )
) as {
  oracle: { runtimeSourceSHA: string };
  models: Record<string, Model>;
  cases: readonly {
    id: string;
    model: string;
    expected: {
      checks: {
        id: string;
        kind: string;
        status: string;
        detail: string;
        view?: string;
      }[];
      sources: Source[];
      status: string;
    };
  }[];
};

const hash = (value: string | Uint8Array): string =>
  crypto.createHash("sha256").update(value).digest("hex");

const sourceMapFor = (model: Model): Scene["semantics"]["sourceMap"] => ({
  dimensions: Object.fromEntries(
    model.dimensions.map((dimension) => [dimension.id, dimension.source])
  ),
  items: Object.fromEntries(
    model.items.map((item) => [String(item.item), item.source])
  ),
  notes: Object.fromEntries(model.notes.map((note) => [note.id, note.source])),
});

const modelFor = (id: string, modelName: string): Model => {
  const model = structuredClone(history.models[modelName]!);
  const width = model.dimensions[0]!;
  switch (id) {
    case "dimension-fail":
      width.valueMm = 55;
      break;
    case "estimated":
      width.source.status = "ESTIMATED";
      width.toleranceMm = null;
      break;
    case "open":
      width.source.status = "OPEN";
      width.toleranceMm = null;
      break;
    case "fit-fail":
      model.fits[0]!.clearance.maxMm = 1.95;
      break;
    case "incomplete":
      model.items = [];
      model.balloons = [];
      break;
    case "derived":
      width.source = {
        path: "derived-spec.json",
        status: "DERIVED",
        derivedFrom: ["specs/source.json"],
      };
      width.toleranceMm = null;
      break;
    case "item-open":
      model.items[0]!.source.status = "OPEN";
      break;
    case "fit-open":
      model.fits[0]!.clearance.source.status = "OPEN";
      break;
    case "duplicate-balloon":
      model.balloons.push({
        ...structuredClone(model.balloons[0]!),
        id: "b2",
      });
      break;
    case "unknown-balloon-item":
      model.balloons[0]!.item = 99;
      break;
    case "tolerance-unconfirmed":
      width.source.status = "ESTIMATED";
      break;
  }
  return model;
};

const packageFixture = (directory: string, model: Model) => {
  const sourceMap = sourceMapFor(model);
  const scene: Scene = {
    schemaVersion: 1,
    sheet: { sizeMm: model.sheet.sizeMm },
    semantics: { sourceMap },
    primitives: [],
  };
  const sceneBytes = JSON.stringify(scene);
  const scenePath = path.join(directory, "scene.json");
  fs.writeFileSync(scenePath, sceneBytes);
  const report = {
    schemaVersion: 1,
    operation: "drawing.package",
    status: "pass",
    result: {
      ...model,
      scene: { path: scenePath, sha256: hash(sceneBytes) },
      sourceMap,
    },
  };
  const reportBytes = JSON.stringify(report);
  const reportPath = path.join(directory, "package-report.json");
  fs.writeFileSync(reportPath, reportBytes);
  return {
    model,
    sourceMap,
    reportPath,
    scenePath,
    reportSha256: hash(reportBytes),
    sceneSha256: hash(sceneBytes),
  };
};

const limitations = [
  "External artifact generation only; no native Fusion Drawing authoring, associativity or screenshot substitution.",
  "GD&T supported range: datum plane/axis features and flatness, position, perpendicularity, parallelism frames; other controls are rejected, never approximated.",
  "ESTIMATED/OPEN/DERIVED values cannot become production tolerances; OPEN sources block the package.",
  "Geometry checks are 2D sheet-space comparisons of declared entities; no 3D model verification. See docs/DRAWING.md for the manual native workflow.",
];
const warning =
  "Checks recompute from the stored canonical model; package and scene hashes are verified. A passing check never certifies 3D geometry or manufacturing.";
const temporaryRoot = fs.existsSync("/tmp/opencode")
  ? "/tmp/opencode"
  : os.tmpdir();

test("drawing.check reproduces every pinned history case from a verified package", async (t) => {
  assert.equal(
    history.oracle.runtimeSourceSHA,
    "d4d5b6d127a89b9b05b325f235b4a56e478176ab"
  );
  const root = fs.mkdtempSync(
    path.join(temporaryRoot, "drawing-check-history-")
  );
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));

  for (const [index, fixtureCase] of history.cases.entries()) {
    const directory = path.join(root, String(index));
    fs.mkdirSync(directory);
    const model = modelFor(fixtureCase.id, fixtureCase.model);
    const inputPackage = packageFixture(directory, model);
    const out = path.join(directory, "check-output");
    const reportPath = path.join(out, "report.json");
    const expectedResult = {
      schemaVersion: 1,
      documentIdentity: model.documentIdentity,
      package: {
        path: path.resolve(inputPackage.reportPath),
        sha256: inputPackage.reportSha256,
      },
      scene: { sha256: inputPackage.sceneSha256 },
      checks: fixtureCase.expected.checks,
      statusSummary: fixtureCase.expected.status,
      sourceMap: inputPackage.sourceMap,
    };
    const expected = {
      schemaVersion: 1,
      success: !["fail", "blocked"].includes(fixtureCase.expected.status),
      status: fixtureCase.expected.status,
      operation: "drawing.check",
      documentIdentity: model.documentIdentity,
      result: expectedResult,
      created: [reportPath],
      affected: [],
      units: { length: "mm", angle: "rad" },
      frame: "sheet",
      associativity: "snapshot",
      warnings: [warning],
      provenance: [
        {
          path: path.resolve(inputPackage.reportPath),
          sha256: inputPackage.reportSha256,
        },
        ...fixtureCase.expected.sources,
      ],
      method:
        "Semantic external drawing artifacts (SVG/PDF/DXF) with item table, balloons and source map; no native Fusion drawing.",
      limitations,
      nativeAcceptance: "notEvaluated",
    };

    const actual = await createLocalCoordinatorPort().execute({
      operationId: "drawing.check",
      input: {
        schemaVersion: 1,
        package: inputPackage.reportPath,
        out,
      } as JsonValue,
    });

    assert.deepEqual(actual, { ...expected, reportPath }, fixtureCase.id);
    assert.equal(
      fs.readFileSync(reportPath, "utf8"),
      JSON.stringify(expected, null, 2),
      fixtureCase.id
    );
    assert.deepEqual(fs.readdirSync(out), ["report.json"], fixtureCase.id);
  }
});

test("drawing.check validates its exact local request before reading the package", async () => {
  const coordinator = createLocalCoordinatorPort();
  await assert.rejects(
    coordinator.execute({
      operationId: "drawing.check",
      input: { schemaVersion: 2, package: "missing", out: "missing" },
    }),
    /drawing\.check schemaVersion must be 1/
  );
  await assert.rejects(
    coordinator.execute({
      operationId: "drawing.check",
      input: { schemaVersion: 1, package: "missing" },
    }),
    /Missing CAD inputs: out/
  );
  await assert.rejects(
    coordinator.execute({
      operationId: "drawing.check",
      input: {
        schemaVersion: 1,
        package: "missing",
        out: "missing",
        representation: "native",
      },
    }),
    /Unknown CAD inputs: representation/
  );
});

test("drawing.check rejects a changed scene before publishing or cleaning output", async (t) => {
  const root = fs.mkdtempSync(path.join(temporaryRoot, "drawing-check-stale-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const inputPackage = packageFixture(root, modelFor("pass", "pass"));
  const reportBefore = fs.readFileSync(inputPackage.reportPath);
  fs.appendFileSync(inputPackage.scenePath, "changed");
  const out = path.join(root, "check-output");

  await assert.rejects(
    createLocalCoordinatorPort().execute({
      operationId: "drawing.check",
      input: {
        schemaVersion: 1,
        package: inputPackage.reportPath,
        out,
      } as JsonValue,
    }),
    /Stale drawing scene: sha256 mismatch/
  );
  assert.equal(fs.existsSync(out), false);
  assert.deepEqual(fs.readFileSync(inputPackage.reportPath), reportBefore);
});

test("drawing.check validates the new output directory before reading the package", async (t) => {
  const root = fs.mkdtempSync(path.join(temporaryRoot, "drawing-check-order-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const out = path.join(root, "existing-output");
  fs.mkdirSync(out);

  await assert.rejects(
    createLocalCoordinatorPort().execute({
      operationId: "drawing.check",
      input: {
        schemaVersion: 1,
        package: path.join(root, "missing-package.json"),
        out,
      },
    }),
    /out must be NEW with existing parent/
  );
  assert.deepEqual(fs.readdirSync(out), []);
});

test("public CLI and MCP execute drawing.check without broker or SDK dispatch", (t) => {
  const directory = fs.mkdtempSync(
    path.join(temporaryRoot, "drawing-check-public-")
  );
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  const inputPackage = packageFixture(directory, modelFor("pass", "pass"));
  const queue = path.join(directory, "fusion-swarm-mcp");
  const preload = path.resolve(
    "tests/fixtures/drawing-check-zero-dispatch.cjs"
  );
  const baseEnvironment = {
    ...process.env,
    XDG_STATE_HOME: directory,
  };
  const trace = (name: string) => path.join(directory, `${name}-trace.json`);
  const assertZeroDispatch = (name: string) => {
    const calls = JSON.parse(fs.readFileSync(trace(name), "utf8")) as {
      exitCode: number;
      broker: unknown[];
      connections: unknown[];
      ownerStarts: unknown[];
      cadRuntimeConstruction: { operations: string[] }[];
      sdkPreparation: unknown[];
      native: unknown[];
      childProcess: unknown[];
      network: unknown[];
    };
    assert.equal(calls.exitCode, 0);
    assert.deepEqual(calls.broker, []);
    assert.deepEqual(calls.connections, []);
    assert.deepEqual(calls.ownerStarts, []);
    assert.deepEqual(calls.sdkPreparation, []);
    assert.deepEqual(calls.native, []);
    assert.deepEqual(calls.childProcess, []);
    assert.deepEqual(calls.network, []);
    assert.deepEqual(
      calls.cadRuntimeConstruction.map(({ operations }) => operations),
      [["document.status.readback"]]
    );
    assert.equal(fs.existsSync(queue), false);
  };

  const cliOut = path.join(directory, "cli-output");
  const cliTrace = trace("cli");
  const cli = spawnSync(
    process.execPath,
    [
      "-r",
      preload,
      path.resolve("dist/cli/index.js"),
      "coordinator",
      "drawing.check",
      "--input",
      JSON.stringify({
        schemaVersion: 1,
        package: inputPackage.reportPath,
        out: cliOut,
      }),
    ],
    {
      encoding: "utf8",
      timeout: 10000,
      env: { ...baseEnvironment, FS_DRAWING_CHECK_TRACE: cliTrace },
    }
  );
  assert.equal(cli.error, undefined);
  assert.equal(cli.status, 0, cli.stderr);
  assert.equal(cli.stderr, "");
  const cliResult = JSON.parse(cli.stdout) as Record<string, unknown>;
  assert.equal(cliResult["operation"], "drawing.check");
  assert.equal(cliResult["status"], "pass");
  assert.equal(cliResult["reportPath"], path.join(cliOut, "report.json"));
  const cliArtifact = { ...cliResult };
  delete cliArtifact["reportPath"];
  assert.equal(
    fs.readFileSync(path.join(cliOut, "report.json"), "utf8"),
    JSON.stringify(cliArtifact, null, 2)
  );
  assertZeroDispatch("cli");

  const mcpOut = path.join(directory, "mcp-output");
  const mcpTrace = trace("mcp");
  const request = {
    jsonrpc: "2.0",
    id: 8,
    method: "tools/call",
    params: {
      name: "run_coordinator",
      arguments: {
        operationId: "drawing.check",
        input: {
          schemaVersion: 1,
          package: inputPackage.reportPath,
          out: mcpOut,
        },
      },
    },
  };
  const mcp = spawnSync(
    process.execPath,
    ["-r", preload, path.resolve("dist/cli/index.js"), "mcp"],
    {
      encoding: "utf8",
      timeout: 10000,
      env: { ...baseEnvironment, FS_DRAWING_CHECK_TRACE: mcpTrace },
      input: JSON.stringify(request) + "\n",
    }
  );
  assert.equal(mcp.error, undefined);
  assert.equal(mcp.status, 0, mcp.stderr);
  assert.equal(mcp.stderr, "");
  const [frame] = mcp.stdout
    .trim()
    .split("\n")
    .map((line) => JSON.parse(line) as Record<string, unknown>);
  assert.ok(frame);
  const response = frame["result"] as {
    structuredContent: Record<string, unknown>;
    content: { text: string }[];
  };
  assert.deepEqual(
    response.structuredContent,
    JSON.parse(response.content[0]!.text)
  );
  assert.deepEqual(response.structuredContent, {
    ...cliResult,
    created: [path.join(mcpOut, "report.json")],
    result: {
      ...(cliResult["result"] as Record<string, unknown>),
      package: (cliResult["result"] as Record<string, unknown>)["package"],
    },
    reportPath: path.join(mcpOut, "report.json"),
  });
  const mcpArtifact = { ...response.structuredContent };
  assert.equal(Reflect.deleteProperty(mcpArtifact, "reportPath"), true);
  assert.equal(
    fs.readFileSync(path.join(mcpOut, "report.json"), "utf8"),
    JSON.stringify(mcpArtifact, null, 2)
  );
  assertZeroDispatch("mcp");
  assert.deepEqual(fs.readdirSync(cliOut), ["report.json"]);
  assert.deepEqual(fs.readdirSync(mcpOut), ["report.json"]);
});
