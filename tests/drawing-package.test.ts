import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import type { TestContext } from "node:test";
import { capabilityInventory } from "../src/catalog/inventory";
import {
  createCoordinatorPort,
  createLocalCoordinatorPort,
} from "../src/composition/coordinators";
import { decodeCoordinatorJsonValue } from "../src/contracts";
import type { BrokerPort, JsonValue } from "../src/contracts";
import { createDrawingArtifactsPort } from "../src/persistence/drawing-artifacts";

type JsonRecord = Record<string, unknown>;

const record = (value: unknown): JsonRecord => {
  assert.ok(
    value !== null && typeof value === "object" && !Array.isArray(value)
  );
  return value as JsonRecord;
};

const string = (value: unknown): string => {
  if (typeof value !== "string") throw new TypeError("Expected a string");
  return value;
};

const fixture = (): JsonRecord =>
  record(
    JSON.parse(
      fs.readFileSync(
        path.join(
          process.cwd(),
          "tests/fixtures/drawing-package/all-input-variants.json"
        ),
        "utf8"
      )
    ) as unknown
  );

const oracle = (): JsonRecord =>
  record(
    JSON.parse(
      fs.readFileSync(
        path.join(
          process.cwd(),
          "tests/fixtures/drawing-package/all-input-variants.oracle.json"
        ),
        "utf8"
      )
    ) as unknown
  );

const finalPrepExpected = (): JsonRecord => {
  const expected = structuredClone(record(oracle()["expected"]));
  const result = record(expected["result"]);
  const checks = result["checks"];
  assert.ok(Array.isArray(checks));
  const rightAngle = checks.find(
    (check) => record(check)["id"] === "right-angle"
  );
  assert.ok(rightAngle);
  const row = record(rightAngle);
  assert.equal(row["detail"], "declared 90 deg vs measured 1.571 deg");
  // The merged shared prep now reports the measured angle in degrees.
  row["detail"] = "declared 90 deg vs measured 90 deg";
  return expected;
};

const temporaryDirectory = (t: TestContext): string => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "drawing-package-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  return root;
};

const execute = async (input: JsonRecord): Promise<JsonRecord> => {
  const output = await createLocalCoordinatorPort().execute({
    operationId: "drawing.package",
    input: decodeCoordinatorJsonValue(input) as JsonValue,
  });
  return record(output);
};

const reportObservation = (report: JsonRecord): JsonRecord => {
  const result = record(report["result"]);
  const sceneInfo = record(result["scene"]);
  const scenePath = string(sceneInfo["path"]);
  const sceneBytes = fs.readFileSync(scenePath);
  const scene = record(JSON.parse(sceneBytes.toString("utf8")) as unknown);
  const primitives = scene["primitives"];
  assert.ok(Array.isArray(primitives));
  assert.equal(
    createHash("sha256").update(sceneBytes).digest("hex"),
    sceneInfo["sha256"]
  );
  const counts = Object.fromEntries(
    [
      "views",
      "dimensions",
      "datums",
      "controls",
      "notes",
      "items",
      "balloons",
      "fits",
    ].map((key) => {
      const values = result[key];
      assert.ok(Array.isArray(values));
      return [key, values.length];
    })
  );
  const created = report["created"];
  assert.ok(Array.isArray(created));
  const output = string(report["reportPath"]);
  assert.equal(path.dirname(output), path.dirname(scenePath));
  assert.deepEqual(fs.readdirSync(path.dirname(output)).sort(), [
    "report.json",
    "scene.json",
  ]);
  const reportBytes = fs.readFileSync(output);
  const reportFile = record(
    JSON.parse(reportBytes.toString("utf8")) as unknown
  );
  const readback = createDrawingArtifactsPort().readPackage(
    output,
    "drawing.package"
  );
  assert.deepEqual(readback.report, reportFile);
  assert.deepEqual(readback.scene, scene);
  assert.deepEqual(readback.identity, {
    path: path.resolve(output),
    sha256: createHash("sha256").update(reportBytes).digest("hex"),
  });
  const reportWithoutPath = { ...report };
  delete reportWithoutPath["reportPath"];
  assert.deepEqual(reportWithoutPath, reportFile);

  return {
    schemaVersion: report["schemaVersion"],
    success: report["success"],
    status: report["status"],
    operation: report["operation"],
    documentIdentity: report["documentIdentity"],
    result: {
      sheet: result["sheet"],
      counts,
      checks: result["checks"],
      statusSummary: result["statusSummary"],
      sourceMap: result["sourceMap"],
      scene: {
        file: path.basename(scenePath),
        sha256: sceneInfo["sha256"],
        primitiveCount: primitives.length,
      },
      artifacts: result["artifacts"],
      nativeDrawing: result["nativeDrawing"],
    },
    created: created.map((file) => path.basename(string(file))),
    affected: report["affected"],
    units: report["units"],
    frame: report["frame"],
    associativity: report["associativity"],
    warnings: report["warnings"],
    provenance: report["provenance"],
    nativeAcceptance: report["nativeAcceptance"],
  };
};

test("drawing.package keeps its declared local operation contract", () => {
  const declaration = capabilityInventory.find(
    ({ item }) => item.id === "drawing.package"
  )?.item;

  assert.ok(declaration);
  assert.equal(declaration.implementation, "catalog-declared");
  assert.equal(declaration.service, "local:drawing-package");
  assert.deepEqual(declaration.prerequisites.backend, ["local"]);
  assert.equal(declaration.prerequisites.sdk, "none");
  assert.deepEqual(declaration.prerequisites.requiredInputs, [
    "schemaVersion",
    "documentIdentity",
    "sheet",
    "views",
    "out",
  ]);
});

test("drawing.package publishes the pinned GM35 report and scene through the local coordinator", async (t) => {
  const root = temporaryDirectory(t);
  const input = fixture();
  input["out"] = path.join(root, "package");

  const report = await execute(input);
  const result = record(report["result"]);
  assert.equal(report["operation"], "drawing.package");
  assert.equal(report["status"], "unknown");
  assert.equal(report["success"], true);
  assert.deepEqual(reportObservation(report), finalPrepExpected());
  assert.equal(fs.existsSync(path.join(root, "package", "report.json")), true);
  assert.equal(result["nativeDrawing"] !== undefined, true);
});

test("drawing.package accepts every declared sheet and projection orientation variant", async (t) => {
  const root = temporaryDirectory(t);
  const formats: [string, [number, number]][] = [
    ["A0", [1189, 841]],
    ["A1", [841, 594]],
    ["A2", [594, 420]],
    ["A3", [420, 297]],
    ["A4", [297, 210]],
    ["LETTER", [279.4, 215.9]],
  ];

  for (const [format, sizeMm] of formats) {
    const input = fixture();
    const sheet = record(input["sheet"]);
    delete sheet["custom"];
    sheet["format"] = format;
    sheet["orientation"] = "landscape";
    input["out"] = path.join(root, `sheet-${format}`);
    const report = await execute(input);
    assert.deepEqual(
      record(record(report["result"])["sheet"])["sizeMm"],
      sizeMm
    );
  }

  for (const orientation of ["landscape", "portrait"]) {
    const input = fixture();
    const sheet = record(input["sheet"]);
    sheet["orientation"] = orientation;
    input["out"] = path.join(root, `custom-${orientation}`);
    const report = await execute(input);
    assert.deepEqual(
      record(record(report["result"])["sheet"])["sizeMm"],
      orientation === "portrait" ? [300, 500] : [500, 300]
    );
  }

  for (const orientation of [
    "front",
    "side",
    "rear",
    "top",
    "bottom",
    "left",
    "right",
    "custom",
  ]) {
    const input = fixture();
    const views = input["views"];
    assert.ok(Array.isArray(views));
    record(views[0])["orientation"] = orientation;
    input["out"] = path.join(root, `view-${orientation}`);
    const report = await execute(input);
    assert.equal(report["status"], "unknown");
  }
});

test("drawing.package preserves optional fields, status policy and native gate behavior", async (t) => {
  const root = temporaryDirectory(t);
  const confirmed = fixture();
  const confirmedNotes = confirmed["notes"];
  assert.ok(Array.isArray(confirmedNotes));
  const derivedNote = record(
    confirmedNotes.find((note) => record(note)["id"] === "finish-note")
  );
  const derivedSource = record(derivedNote["source"]);
  delete derivedSource["derivedFrom"];
  derivedSource["status"] = "CONFIRMED";
  confirmed["out"] = path.join(root, "confirmed");
  const confirmedReport = await execute(confirmed);
  assert.equal(confirmedReport["status"], "pass");
  assert.equal(confirmedReport["success"], true);

  const inconsistent = fixture();
  const inconsistentDimensions = inconsistent["dimensions"];
  assert.ok(Array.isArray(inconsistentDimensions));
  record(inconsistentDimensions[0])["value"] = "61 mm";
  inconsistent["out"] = path.join(root, "inconsistent");
  const failedReport = await execute(inconsistent);
  assert.equal(failedReport["status"], "fail");
  assert.equal(failedReport["success"], false);
  assert.equal(
    fs.existsSync(path.join(root, "inconsistent", "report.json")),
    true
  );

  const optional = fixture();
  for (const key of [
    "representation",
    "dimensions",
    "datums",
    "controls",
    "notes",
    "items",
    "balloons",
    "fits",
    "axisTolerance",
  ])
    delete optional[key];
  const sheet = record(optional["sheet"]);
  delete sheet["titleBlock"];
  const views = optional["views"];
  assert.ok(Array.isArray(views));
  delete record(views[0])["scale"];
  optional["out"] = path.join(root, "optional");
  const optionalReport = await execute(optional);
  assert.equal(optionalReport["status"], "unknown");

  const estimated = fixture();
  const dimensions = estimated["dimensions"];
  assert.ok(Array.isArray(dimensions));
  const width = record(dimensions[0]);
  const widthSource = record(width["source"]);
  widthSource["status"] = "ESTIMATED";
  delete width["tolerance"];
  estimated["out"] = path.join(root, "estimated");
  assert.equal((await execute(estimated))["status"], "unknown");

  const open = fixture();
  const openDimensions = open["dimensions"];
  assert.ok(Array.isArray(openDimensions));
  const openWidth = record(openDimensions[0]);
  record(openWidth["source"])["status"] = "OPEN";
  delete openWidth["tolerance"];
  open["out"] = path.join(root, "open");
  const blocked = await execute(open);
  assert.equal(blocked["status"], "blocked");
  assert.equal(blocked["success"], false);
  assert.equal(fs.existsSync(path.join(root, "open", "report.json")), true);

  const native = fixture();
  native["representation"] = "native";
  native["out"] = path.join(root, "native");
  const nativeReport = await execute(native);
  assert.equal(nativeReport["status"], "blocked");
  assert.equal(nativeReport["success"], false);
  assert.equal(fs.existsSync(native["out"] as string), false);
});

test("drawing.package native handoff points to a real guide", async (t) => {
  const root = temporaryDirectory(t);
  const input = fixture();
  input["out"] = path.join(root, "external-package");
  const report = await execute(input);
  const nativeDrawing = record(record(report["result"])["nativeDrawing"]);
  const guidePath = string(nativeDrawing["manualWorkflow"]);
  assert.equal(guidePath, "docs/DRAWING.md");
  const guide = fs.readFileSync(path.resolve(process.cwd(), guidePath), "utf8");
  assert.match(guide, /Fusion/i);
  assert.match(guide, /report\.json/);
  assert.match(guide, /scene\.json/);
  assert.match(guide, /supplied\s+by the caller/);
  assert.match(guide, /native drawing acceptance/i);

  const nativeInput = fixture();
  nativeInput["representation"] = "native";
  nativeInput["out"] = path.join(root, "native");
  const nativeReport = await execute(nativeInput);
  const blockedResult = record(nativeReport["result"]);
  assert.match(string(blockedResult["workflow"]), /docs\/DRAWING\.md/);
});

test("drawing.package does not dispatch work through the broker port", async (t) => {
  const root = temporaryDirectory(t);
  const input = fixture();
  input["out"] = path.join(root, "broker-free-package");
  let brokerCalls = 0;
  const unexpectedBrokerCall = async () => {
    brokerCalls += 1;
    throw new Error("drawing.package must not use the BrokerPort");
  };
  const broker = {
    submit: unexpectedBrokerCall,
    get: unexpectedBrokerCall,
    cancel: unexpectedBrokerCall,
    status: unexpectedBrokerCall,
    control: unexpectedBrokerCall,
  } satisfies BrokerPort;

  const report = record(
    await createCoordinatorPort({
      broker,
      clientId: "drawing-package-test",
      sourceRoot: process.cwd(),
    }).execute({
      operationId: "drawing.package",
      input: decodeCoordinatorJsonValue(input) as JsonValue,
    })
  );

  assert.deepEqual(reportObservation(report), finalPrepExpected());
  assert.equal(brokerCalls, 0);
});

test("drawing.package rejects invalid inputs before publishing and retains the measured-radius oracle case", async (t) => {
  const root = temporaryDirectory(t);
  const invalid = fixture();
  invalid["representation"] = "unlisted";
  invalid["out"] = path.join(root, "invalid");
  await assert.rejects(
    execute(invalid),
    /representation must be external or native/
  );
  assert.equal(fs.existsSync(invalid["out"] as string), false);

  const wrongTolerance = fixture();
  const dimensions = wrongTolerance["dimensions"];
  assert.ok(Array.isArray(dimensions));
  const width = record(dimensions[0]);
  record(width["source"])["status"] = "ESTIMATED";
  wrongTolerance["out"] = path.join(root, "wrong-tolerance");
  await assert.rejects(
    execute(wrongTolerance),
    /must not become production tolerances/
  );
  assert.equal(fs.existsSync(wrongTolerance["out"] as string), false);

  const measured = fixture();
  const measuredDimensions = measured["dimensions"];
  assert.ok(Array.isArray(measuredDimensions));
  delete record(measuredDimensions[2])["value"];
  measured["out"] = path.join(root, "measured-radius");
  const measuredReport = await execute(measured);
  const measuredExpected = record(
    JSON.parse(
      fs.readFileSync(
        path.join(
          process.cwd(),
          "tests/fixtures/drawing-package/optional-radius-value.oracle.json"
        ),
        "utf8"
      )
    ) as unknown
  );
  const measuredResult = record(measuredReport["result"]);
  const measuredScene = record(measuredResult["scene"]);
  const checks = measuredResult["checks"];
  assert.ok(Array.isArray(checks));
  assert.equal(
    measuredReport["status"],
    record(measuredExpected["expected"])["status"]
  );
  assert.equal(measuredReport["success"], false);
  assert.deepEqual(
    checks.find((check) => record(check)["id"] === "bore-radius"),
    record(measuredExpected["expected"])["boreRadiusCheck"]
  );
  assert.equal(
    createHash("sha256")
      .update(fs.readFileSync(measuredScene["path"] as string))
      .digest("hex"),
    record(measuredExpected["expected"])["sceneSha256"]
  );
});

test("drawing.package rejects coincident linear dimension endpoints before publishing", async (t) => {
  const root = temporaryDirectory(t);
  const input = fixture();
  const dimensions = input["dimensions"];
  assert.ok(Array.isArray(dimensions));
  const width = record(dimensions[0]);
  width["b"] = { entity: "baseline", role: "start" };
  const output = path.join(root, "zero-length-dimension");
  input["out"] = output;

  await assert.rejects(
    execute(input),
    /linear dimension endpoints must be distinct/
  );
  assert.equal(fs.existsSync(output), false);
});

test("drawing.package rejects linear dimensions that collapse after view scaling", async (t) => {
  const root = temporaryDirectory(t);
  const input = fixture();
  const views = input["views"];
  assert.ok(Array.isArray(views));
  const view = record(views.find((value) => record(value)["id"] === "front"));
  view["scale"] = Number.MIN_VALUE;
  view["origin"] = [40, 40];
  const geometry = view["geometry"];
  assert.ok(Array.isArray(geometry));
  view["geometry"] = geometry.filter(
    (entity) => record(entity)["kind"] !== "hatch"
  );
  const dimensions = input["dimensions"];
  assert.ok(Array.isArray(dimensions));
  input["dimensions"] = [
    dimensions.find((value) => record(value)["id"] === "width"),
  ];
  input["controls"] = [];
  const output = path.join(root, "collapsed-linear-dimension");
  input["out"] = output;

  await assert.rejects(
    execute(input),
    /dimension width: transformed linear endpoints must be distinct/
  );
  assert.equal(fs.existsSync(output), false);
});

test("drawing.package rejects angle rays that collapse after view scaling", async (t) => {
  const root = temporaryDirectory(t);
  const input = fixture();
  const views = input["views"];
  assert.ok(Array.isArray(views));
  const view = record(views.find((value) => record(value)["id"] === "front"));
  view["scale"] = Number.MIN_VALUE;
  view["origin"] = [40, 40];
  const geometry = view["geometry"];
  assert.ok(Array.isArray(geometry));
  view["geometry"] = geometry.filter(
    (entity) => record(entity)["kind"] !== "hatch"
  );
  const dimensions = input["dimensions"];
  assert.ok(Array.isArray(dimensions));
  input["dimensions"] = [
    dimensions.find((value) => record(value)["id"] === "right-angle"),
  ];
  input["controls"] = [];
  const output = path.join(root, "collapsed-angle-dimension");
  input["out"] = output;

  await assert.rejects(
    execute(input),
    /dimension right-angle: transformed angle rays must preserve radius and sweep/
  );
  assert.equal(fs.existsSync(output), false);
});

test("drawing.package rejects zero-length angle rays before publishing", async (t) => {
  const root = temporaryDirectory(t);
  const input = fixture();
  const dimensions = input["dimensions"];
  assert.ok(Array.isArray(dimensions));
  const angle = record(
    dimensions.find((dimension) => record(dimension)["id"] === "right-angle")
  );
  angle["vertex"] = [60, 20];
  const output = path.join(root, "zero-angle-ray");
  input["out"] = output;

  await assert.rejects(execute(input), /angle rays must have positive length/);
  assert.equal(fs.existsSync(output), false);
});

test("drawing.package rejects non-boolean purchased flags before publishing", async (t) => {
  const root = temporaryDirectory(t);
  const input = fixture();
  const items = input["items"];
  assert.ok(Array.isArray(items));
  record(items[1])["purchased"] = "yes";
  const output = path.join(root, "invalid-purchased");
  input["out"] = output;

  await assert.rejects(execute(input), /purchased must be boolean/);
  assert.equal(fs.existsSync(output), false);

  const missing = fixture();
  const missingItems = missing["items"];
  assert.ok(Array.isArray(missingItems));
  delete record(missingItems[1])["purchased"];
  const missingOutput = path.join(root, "missing-purchased");
  missing["out"] = missingOutput;
  await assert.rejects(execute(missing), /purchased must be boolean/);
  assert.equal(fs.existsSync(missingOutput), false);
});

test("drawing.package bounds hatch rendering when spacing cannot advance its scan coordinate", async (t) => {
  const root = temporaryDirectory(t);
  const input = fixture();
  const views = input["views"];
  assert.ok(Array.isArray(views));
  const geometry = record(views[0])["geometry"];
  assert.ok(Array.isArray(geometry));
  const hatch = record(
    geometry.find((entity) => record(entity)["id"] === "hatch")
  );
  hatch["boundary"] = [
    [0, 10],
    [1, 10],
    [1, 11],
    [0, 11],
  ];
  hatch["spacing"] = Number.MIN_VALUE;
  const output = path.join(root, "unbounded-hatch");
  input["out"] = output;

  const result = spawnSync(
    process.execPath,
    [
      path.join(process.cwd(), "dist/cli/index.js"),
      "coordinator",
      "drawing.package",
      "--input",
      JSON.stringify(input),
    ],
    { encoding: "utf8", timeout: 1_000 }
  );

  assert.equal(result.error, undefined, result.error?.message);
  assert.equal(result.status, 1, result.stdout + result.stderr);
  assert.match(result.stderr, /hatch spacing cannot advance renderer/);
  assert.equal(fs.existsSync(output), false);

  const dense = fixture();
  const denseViews = dense["views"];
  assert.ok(Array.isArray(denseViews));
  const denseGeometry = record(denseViews[0])["geometry"];
  assert.ok(Array.isArray(denseGeometry));
  const denseHatch = record(
    denseGeometry.find((entity) => record(entity)["id"] === "hatch")
  );
  denseHatch["boundary"] = [
    [0, 0],
    [1, 0],
    [1, 10_001],
    [0, 10_001],
  ];
  denseHatch["spacing"] = 1;
  denseHatch["angleDeg"] = 0;
  const denseOutput = path.join(root, "overly-dense-hatch");
  dense["out"] = denseOutput;
  await assert.rejects(
    execute(dense),
    /hatch spacing would produce too many lines/
  );
  assert.equal(fs.existsSync(denseOutput), false);
});

test("drawing.package budgets hatch line primitives across a multi-span scanline", async (t) => {
  const root = temporaryDirectory(t);
  const input = fixture();
  const views = input["views"];
  assert.ok(Array.isArray(views));
  const view = record(views.find((value) => record(value)["id"] === "front"));
  const geometry = view["geometry"];
  assert.ok(Array.isArray(geometry));
  const hatch = record(
    geometry.find((entity) => record(entity)["id"] === "hatch")
  );
  const teeth = 10_000; // The scanline at y=0.5 produces 10,001 disjoint segments.
  const boundary: number[][] = [
    [0, 0],
    [0, 1],
  ];
  for (let i = 0; i < teeth; i++) {
    const x = 2 * i + 1;
    boundary.push([x, 1], [x, 0], [x + 1, 0], [x + 1, 1]);
  }
  boundary.push([2 * teeth + 1, 1], [2 * teeth + 1, -1], [0, -1], [0, 0]);
  hatch["boundary"] = boundary;
  hatch["spacing"] = 3;
  hatch["angleDeg"] = 0;
  view["geometry"] = [hatch];
  input["views"] = [view];
  for (const key of [
    "dimensions",
    "datums",
    "controls",
    "notes",
    "items",
    "balloons",
    "fits",
  ])
    input[key] = [];
  const output = path.join(root, "over-budget-hatch-primitives");
  input["out"] = output;

  await assert.rejects(
    execute(input),
    /hatch would produce too many line segments/
  );
  assert.equal(fs.existsSync(output), false);
});

test("CLI and MCP public coordinator entries complete drawing.package without starting or creating a broker queue", async (t) => {
  const root = temporaryDirectory(t);
  const cli = path.join(process.cwd(), "dist/cli/index.js");
  const queueDirectory = path.join(
    "/proc",
    `fs-cli-drawing-package-${process.pid}-${randomUUID()}`
  );
  assert.equal(fs.existsSync(queueDirectory), false);

  const cliInput = fixture();
  cliInput["out"] = path.join(root, "cli-package");
  const cliResult = spawnSync(
    process.execPath,
    [
      cli,
      "coordinator",
      "drawing.package",
      "--input",
      JSON.stringify(cliInput),
      "--directory",
      queueDirectory,
    ],
    { encoding: "utf8", timeout: 10_000 }
  );
  assert.equal(cliResult.error, undefined, cliResult.error?.message);
  assert.equal(cliResult.status, 0, cliResult.stderr);
  const cliReport = record(JSON.parse(cliResult.stdout) as unknown);
  assert.equal(cliReport["status"], "unknown");
  assert.deepEqual(reportObservation(cliReport), finalPrepExpected());
  assert.equal(fs.existsSync(queueDirectory), false);

  const mcpInput = fixture();
  mcpInput["out"] = path.join(root, "mcp-package");
  const mcpResult = spawnSync(
    process.execPath,
    [cli, "mcp", "--directory", queueDirectory],
    {
      encoding: "utf8",
      timeout: 10_000,
      input:
        JSON.stringify({
          jsonrpc: "2.0",
          id: "drawing-package",
          method: "tools/call",
          params: {
            name: "run_coordinator",
            arguments: {
              operationId: "drawing.package",
              input: mcpInput,
            },
          },
        }) + "\n",
    }
  );
  assert.equal(mcpResult.error, undefined, mcpResult.error?.message);
  assert.equal(mcpResult.status, 0, mcpResult.stderr);
  const frames = mcpResult.stdout
    .trim()
    .split("\n")
    .map((line) => record(JSON.parse(line) as unknown));
  assert.equal(frames.length, 1);
  const response = record(frames[0]);
  const call = record(response["result"]);
  const mcpReport = record(call["structuredContent"]);
  assert.equal(mcpReport["status"], "unknown");
  assert.deepEqual(reportObservation(mcpReport), finalPrepExpected());
  assert.equal(fs.existsSync(queueDirectory), false);
});
