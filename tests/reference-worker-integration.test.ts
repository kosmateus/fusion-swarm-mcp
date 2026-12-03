import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { createHash } from "node:crypto";
import test from "node:test";
import { createReferenceWorker } from "../src/composition/reference-worker";
import {
  runReferencePipeline,
  successfulReferenceComputation,
} from "../src/coordinators/reference-worker";
import { resolveReferencePython } from "../src/python/reference/interpreter";
import { assertReferencePlatform } from "../src/python/reference/platform";
import { redactReferenceDiagnostic } from "../src/coordinators/reference-worker/diagnostic";

const python = process.env["REFERENCE_TEST_PYTHON"] ?? "python3";
const temporaryRoot = fs.existsSync("/tmp/opencode")
  ? "/tmp/opencode"
  : os.tmpdir();
const hash = (bytes: Buffer) =>
  createHash("sha256").update(bytes).digest("hex");
function object(value: unknown): asserts value is Record<string, unknown> {
  assert.ok(
    value !== null && typeof value === "object" && !Array.isArray(value)
  );
}

test("reference worker asset remains the exact pinned local algorithm, not a CAD payload", () => {
  assert.equal(
    hash(fs.readFileSync("runtime/reference/reference_images.py")),
    "5c8fc68b53ce62131de0e3770826d6b7175f175a6290319a25e5e356c9dbb937"
  );
});

test("composition runs real local layout with source-preserving artifacts and explicit uncertainty", async (t) => {
  const directory = fs.mkdtempSync(
    path.join(temporaryRoot, "reference-integration-")
  );
  t.after(() => fs.rmSync(directory, { recursive: true }));
  const source = path.join(directory, "source.ppm");
  const bytes = Buffer.concat([
    Buffer.from("P6\n8 8\n255\n"),
    Buffer.alloc(8 * 8 * 3, 127),
  ]);
  fs.writeFileSync(source, bytes);
  const output = path.join(directory, "layout");
  const data = {
    schemaVersion: 1,
    python,
    original: { path: source, status: "ESTIMATED", uncertaintyPx: 2 },
    frame: {
      name: "root",
      origin: ["0 mm", "0 mm", "0 mm"],
      xAxis: [1, 0, 0],
      yAxis: [0, 1, 0],
    },
    views: [
      {
        id: "front",
        orientation: "front",
        crop: [0, 0, 4, 4],
        rotation: "0 deg",
        camera: { projection: "unknown", orientation: "front", frame: "root" },
      },
    ],
    out: output,
  };
  const report = await runReferencePipeline(
    "reference.layout",
    data,
    createReferenceWorker(process.cwd())
  );
  object(report);
  assert.equal(report["success"], true);
  assert.equal(report["status"], "unknown");
  assert.equal(report["nativeAcceptance"], "notEvaluated");
  assert.equal(report["documentIdentity"], null);
  assert.equal(
    successfulReferenceComputation("reference.layout", report),
    true
  );
  assert.equal(hash(fs.readFileSync(source)), hash(bytes));
  assert.equal(
    hash(fs.readFileSync(path.join(output, "original.bin"))),
    hash(bytes)
  );
  assert.ok(fs.existsSync(path.join(output, "front.png")));
  assert.deepEqual(
    JSON.parse(fs.readFileSync(path.join(output, "report.json"), "utf8")),
    report
  );
  await assert.rejects(
    runReferencePipeline(
      "reference.layout",
      data,
      createReferenceWorker(process.cwd())
    ),
    /Local reference worker failed/
  );
  assert.equal(hash(fs.readFileSync(source)), hash(bytes));
});

test("reference preflight and diagnostics retain canonical capability and redaction guards", () => {
  assert.equal(resolveReferencePython(python), python);
  const facts = {
    platform: "linux",
    architecture: "x64",
    nodeVersion: "24.15.0",
    distribution: "ubuntu",
    distributionVersion: "24.04",
  };
  assert.doesNotThrow(() => assertReferencePlatform(facts));
  for (const changed of [
    { platform: "win32" },
    { architecture: "arm64" },
    { nodeVersion: "22.12.0" },
    { distributionVersion: "26.04" },
  ])
    assert.throws(
      () => assertReferencePlatform({ ...facts, ...changed }),
      /Unsupported fmcad platform/
    );
  const redacted = redactReferenceDiagnostic(
    "Authorization: Bearer OWNED_SECRET\nhttps://user:pass@owned/?token=OTHER_SECRET"
  );
  for (const secret of ["OWNED_SECRET", "OTHER_SECRET", "user:pass"])
    assert.equal(redacted.includes(secret), false);
});
