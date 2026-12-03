import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import {
  aggregateStatus,
  checkRows,
  collectSources,
} from "../src/drawing/checks";
import { envelope } from "../src/drawing/report";
import type { Model } from "../src/drawing/types";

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
      checks: ReturnType<typeof checkRows>;
      sources: ReturnType<typeof collectSources>;
      status: string;
    };
  }[];
};

const modelFor = (id: string, modelKey: string): Model => {
  const model = structuredClone(history.models[modelKey]!);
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
      model.balloons.push(structuredClone(model.balloons[0]!));
      break;
    case "unknown-balloon-item":
      model.balloons[0]!.item = 999;
      break;
    case "tolerance-unconfirmed":
      width.source.status = "ESTIMATED";
      break;
  }
  return model;
};

test("drawing checks match the independent pinned d4d5b6d oracle", () => {
  assert.equal(
    history.oracle.runtimeSourceSHA,
    "d4d5b6d127a89b9b05b325f235b4a56e478176ab"
  );
  assert.deepEqual(
    history.cases.map(({ id }) => id),
    [
      "pass",
      "dimension-fail",
      "estimated",
      "open",
      "fit-fail",
      "incomplete",
      "rich",
      "derived",
      "item-open",
      "fit-open",
      "duplicate-balloon",
      "unknown-balloon-item",
      "tolerance-unconfirmed",
    ]
  );
  for (const { id, model: modelKey, expected } of history.cases) {
    const model = modelFor(id, modelKey);
    const checks = checkRows(model);
    const sources = collectSources(model);
    assert.deepEqual(checks, expected.checks, id);
    assert.deepEqual(sources, expected.sources, id);
    assert.equal(aggregateStatus(checks, sources), expected.status, id);
  }
});

test("angle check displays measured radians in degrees and compares in radians", () => {
  const model = structuredClone(history.models["rich"]!);
  const angle = model.dimensions.find(
    (dimension) => dimension.id === "right-angle"
  )!;
  const row = checkRows(model).find((check) => check.id === "right-angle")!;

  assert.equal(row.status, "pass");
  assert.equal(row.detail, "declared 90 deg vs measured 90 deg");

  angle.valueRad = Math.PI / 2 + 0.1;
  const mismatch = checkRows(model).find(
    (check) => check.id === "right-angle"
  )!;
  assert.equal(mismatch.status, "fail");
  assert.match(mismatch.detail!, /measured 90 deg$/);
});

test("balloon check rejects duplicate IDs on different item/view pairs", () => {
  const model = structuredClone(history.models["pass"]!);
  const firstItem = model.items[0]!;
  const firstBalloon = model.balloons[0]!;
  model.items.push({ ...structuredClone(firstItem), item: 2 });
  model.balloons.push({ ...structuredClone(firstBalloon), item: 2 });

  const rows = checkRows(model);
  assert.deepEqual(rows[0], {
    id: "balloon-unique",
    kind: "balloon-unique",
    status: "fail",
    detail: "Unique balloon ids and one balloon per item per view",
  });
  assert.equal(rows[1]!.status, "pass");
});

test("the canonical check reports unresolved views instead of silently passing", () => {
  const model = structuredClone(history.models["pass"]!);
  model.dimensions[0]!.view = "missing";
  assert.throws(
    () => checkRows(model),
    new Error("dimension width: unknown view missing")
  );
});

test("the GM35 report envelope preserves exact fields and success semantics", () => {
  const result = envelope(
    "drawing.check",
    { schemaVersion: 1, documentIdentity: null, statusSummary: "unknown" },
    "unknown",
    ["source remains unresolved"],
    [{ path: "package.json", sha256: "a".repeat(64) }],
    ["/tmp/drawing-check/report.json"]
  );
  assert.deepEqual(result, {
    schemaVersion: 1,
    success: true,
    status: "unknown",
    operation: "drawing.check",
    documentIdentity: null,
    result: {
      schemaVersion: 1,
      documentIdentity: null,
      statusSummary: "unknown",
    },
    created: ["/tmp/drawing-check/report.json"],
    affected: [],
    units: { length: "mm", angle: "rad" },
    frame: "sheet",
    associativity: "snapshot",
    warnings: ["source remains unresolved"],
    provenance: [{ path: "package.json", sha256: "a".repeat(64) }],
    method:
      "Semantic external drawing artifacts (SVG/PDF/DXF) with item table, balloons and source map; no native Fusion drawing.",
    limitations: [
      "External artifact generation only; no native Fusion Drawing authoring, associativity or screenshot substitution.",
      "GD&T supported range: datum plane/axis features and flatness, position, perpendicularity, parallelism frames; other controls are rejected, never approximated.",
      "ESTIMATED/OPEN/DERIVED values cannot become production tolerances; OPEN sources block the package.",
      "Geometry checks are 2D sheet-space comparisons of declared entities; no 3D model verification. See docs/DRAWING.md for the manual native workflow.",
    ],
    nativeAcceptance: "notEvaluated",
  });
  assert.equal(
    envelope("drawing.check", {}, "fail", [], [], []).success,
    false
  );
  assert.equal(
    envelope("drawing.check", {}, "blocked", [], [], []).success,
    false
  );
});

test("drawing domain and artifact port contracts import no Node or persistence adapter", () => {
  for (const filename of [
    "src/drawing/types.ts",
    "src/drawing/checks.ts",
    "src/drawing/report.ts",
    "src/contracts/drawing-artifacts.ts",
  ]) {
    const source = fs.readFileSync(path.resolve(filename), "utf8");
    const imports = [...source.matchAll(/\bfrom\s+["']([^"']+)["']/g)].map(
      (match) => match[1]!
    );
    assert.equal(
      imports.some(
        (specifier) =>
          specifier.startsWith("node:") || specifier.includes("persistence")
      ),
      false,
      filename
    );
  }
});
