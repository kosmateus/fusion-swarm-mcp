import assert from "node:assert/strict";
import * as crypto from "node:crypto";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import test from "node:test";
import { createDrawingArtifactsPort } from "../src/persistence/drawing-artifacts";
import type { Model } from "../src/drawing/types";

const history = JSON.parse(
  fs.readFileSync(
    path.resolve("tests/fixtures/drawing-check-history.json"),
    "utf8"
  )
) as { models: Record<string, Model> };

const root = () =>
  fs.mkdtempSync(
    path.join(
      fs.existsSync("/tmp/opencode") ? "/tmp/opencode" : os.tmpdir(),
      "drawing-artifacts-"
    )
  );
const hash = (value: Uint8Array) =>
  crypto.createHash("sha256").update(value).digest("hex");

const packageFixture = (directory: string) => {
  const scenePath = path.join(directory, "scene.json");
  const sceneBytes = Buffer.from(
    JSON.stringify({
      schemaVersion: 1,
      sheet: { sizeMm: [10, 10] },
      semantics: { sourceMap: { dimensions: {}, items: {}, notes: {} } },
      primitives: [],
    })
  );
  fs.writeFileSync(scenePath, sceneBytes);
  const sourceMap = { dimensions: {}, items: {}, notes: {} };
  const report = {
    schemaVersion: 1,
    operation: "drawing.package",
    status: "pass",
    result: {
      ...structuredClone(history.models["pass"]!),
      scene: { path: scenePath, sha256: hash(sceneBytes) },
      sourceMap,
    },
  };
  const reportPath = path.join(directory, "package-report.json");
  fs.writeFileSync(reportPath, JSON.stringify(report));
  return { report, reportPath, sceneBytes, scenePath };
};

test("drawing artifact readback binds report and verifies the stored scene hash", (t) => {
  const directory = root();
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  const fixture = packageFixture(directory);
  const artifacts = createDrawingArtifactsPort();
  const readback = artifacts.readPackage(fixture.reportPath, "drawing.package");

  assert.deepEqual(readback.report, fixture.report);
  assert.deepEqual(readback.scene, JSON.parse(fixture.sceneBytes.toString()));
  assert.deepEqual(readback.identity, {
    path: path.resolve(fixture.reportPath),
    sha256: hash(fs.readFileSync(fixture.reportPath)),
  });
  assert.equal(artifacts.digest(fixture.sceneBytes), hash(fixture.sceneBytes));
  assert.equal(
    artifacts.digest("drawing scene"),
    crypto.createHash("sha256").update("drawing scene").digest("hex")
  );

  fs.appendFileSync(fixture.scenePath, "changed");
  assert.throws(
    () => artifacts.readPackage(fixture.reportPath, "drawing.package"),
    new Error("Stale drawing scene: sha256 mismatch")
  );
});

test("drawing artifact readback preserves foreign, malformed and missing report errors", (t) => {
  const directory = root();
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  const fixture = packageFixture(directory);
  const artifacts = createDrawingArtifactsPort();
  const wrongKindPath = path.join(directory, "wrong-kind.json");
  fs.writeFileSync(
    wrongKindPath,
    JSON.stringify({ ...fixture.report, operation: "drawing.check" })
  );
  assert.throws(
    () => artifacts.readPackage(wrongKindPath, "drawing.package"),
    new Error("Wrong drawing report kind/version")
  );
  const wrongVersionPath = path.join(directory, "wrong-version.json");
  fs.writeFileSync(
    wrongVersionPath,
    JSON.stringify({ ...fixture.report, schemaVersion: 2 })
  );
  assert.throws(
    () => artifacts.readPackage(wrongVersionPath, "drawing.package"),
    new Error("Wrong drawing report kind/version")
  );
  const malformedPath = path.join(directory, "malformed.json");
  fs.writeFileSync(malformedPath, "{broken");
  assert.throws(() => artifacts.readPackage(malformedPath, "drawing.package"));
  assert.throws(
    () =>
      artifacts.readPackage(
        path.join(directory, "missing.json"),
        "drawing.package"
      ),
    { code: "ENOENT" }
  );
  assert.equal(
    fs.readFileSync(fixture.reportPath, "utf8"),
    JSON.stringify(fixture.report)
  );
});

test("drawing artifact output paths require a new directory and an existing parent", (t) => {
  const directory = root();
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  const artifacts = createDrawingArtifactsPort();
  const requested = path.join(directory, "new-output");
  assert.equal(artifacts.outputDirectory(requested), path.resolve(requested));
  assert.throws(
    () => artifacts.outputDirectory(""),
    new Error("Expected nonempty string for out")
  );

  const existing = path.join(directory, "existing");
  fs.mkdirSync(existing);
  assert.throws(
    () => artifacts.outputDirectory(existing),
    new Error("out must be NEW with existing parent")
  );
  assert.throws(
    () => artifacts.outputDirectory(path.join(directory, "missing", "new")),
    new Error("out must be NEW with existing parent")
  );
});

test("drawing publication is exclusive and retains partial output after failure", (t) => {
  const directory = root();
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  const artifacts = createDrawingArtifactsPort();
  const output = path.join(directory, "published");
  const result = artifacts.publishDirectory(output, () => {
    const reportPath = artifacts.joinPath(output, "report.json");
    artifacts.writeFileExclusive(reportPath, '{"status":"pass"}');
    return reportPath;
  });
  assert.equal(result, path.join(output, "report.json"));
  assert.equal(fs.readFileSync(result, "utf8"), '{"status":"pass"}');
  assert.throws(
    () => artifacts.writeFileExclusive(result, '{"status":"fail"}'),
    { code: "EEXIST" }
  );

  const failedOutput = path.join(directory, "failed");
  const publication = new Error("injected report write failure");
  assert.throws(
    () =>
      artifacts.publishDirectory(failedOutput, () => {
        throw publication;
      }),
    (error) => {
      assert.ok(error instanceof AggregateError);
      assert.equal(error.cause, publication);
      assert.equal(error.errors[0], publication);
      assert.match(error.errors[1]!.message, /Atomic cleanup is unavailable/);
      return true;
    }
  );
  assert.equal(fs.statSync(failedOutput).isDirectory(), true);
});

test("drawing publication never recursively removes a replacement directory", (t) => {
  const directory = root();
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  const output = path.join(directory, "replacement");
  const retained = path.join(directory, "retained");
  const publication = new Error("injected report write failure");
  let recursiveDeletes = 0;
  const guardedIo = {
    ...fs,
    rmSync: (
      target: Parameters<typeof fs.rmSync>[0],
      options?: Parameters<typeof fs.rmSync>[1]
    ) => {
      recursiveDeletes++;
      fs.renameSync(target, retained);
      fs.mkdirSync(target);
      fs.writeFileSync(path.join(String(target), "foreign"), "do not remove");
      fs.rmSync(target, options);
    },
  };
  const guardedArtifacts = createDrawingArtifactsPort(guardedIo);
  assert.throws(
    () =>
      guardedArtifacts.publishDirectory(output, () => {
        fs.writeFileSync(path.join(output, "partial"), "retain on failure");
        throw publication;
      }),
    (error) => {
      assert.ok(error instanceof AggregateError);
      assert.equal(error.cause, publication);
      assert.equal(error.errors[0], publication);
      assert.match(error.errors[1]!.message, /Atomic cleanup is unavailable/);
      return true;
    }
  );
  assert.equal(recursiveDeletes, 0);
  assert.equal(fs.statSync(output).isDirectory(), true);
  assert.equal(
    fs.readFileSync(path.join(output, "partial"), "utf8"),
    "retain on failure"
  );
  assert.equal(fs.existsSync(retained), false);
});
