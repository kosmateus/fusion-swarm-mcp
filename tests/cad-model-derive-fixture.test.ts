import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import test from "node:test";
import { createPythonAdmission } from "../src/python";

const sourceRoot = resolve(__dirname, "../..");
const fixtureRoot = resolve(sourceRoot, "scripts/fixtures/model-derive");
const template = (file: string): string => {
  const source = readFileSync(resolve(fixtureRoot, file), "utf8");
  assert.equal(source.split("__MODEL_DERIVE_FIXTURE_CONFIG__").length, 2);
  return source.replace("__MODEL_DERIVE_FIXTURE_CONFIG__", "{}");
};

test("provision, read-only preflight, independent readback and cleanup templates pass strict SDK admission", async () => {
  const admission = createPythonAdmission({
    typingRoot: resolve(sourceRoot, "runtime/python/typing"),
  });
  for (const filename of [
    "provision.py",
    "preflight.py",
    "readback.py",
    "cleanup.py",
    "absence.py",
  ]) {
    const code = template(filename);
    const checked = await admission.check(admission.prepare(code));
    assert.ok(checked, `${filename} must be admitted`);
  }
});

test("provision template requires exact grant folder pins and uses create-only child folder semantics", () => {
  const code = template("provision.py");
  assert.match(code, /findFolderById/);
  assert.match(code, /parentProject\.id/);
  assert.match(code, /dataFolders\.add/);
  assert.match(code, /saveAs/);
  assert.match(code, /isComplete/);
  assert.match(code, /sourcePin|source/);
  assert.doesNotMatch(code, /activeProject|activeHub|dataProjects\.item\(0\)/);
});

test("preflight verifies exact folder owner, file identities and anchor without writing", () => {
  const code = template("preflight.py");
  assert.match(code, /parentProject\.id/);
  assert.match(code, /source_file\.parentFolder\.id/);
  assert.match(code, /target_file\.parentFolder\.id/);
  assert.match(code, /findEntityByToken/);
  assert.doesNotMatch(code, /\.add\(|\.saveAs\(|\.deleteMe\(|\.close\(/);
});

test("cleanup is keyed only by provisioned file and folder identities and verifies absence", () => {
  const code = template("cleanup.py");
  assert.match(code, /findFileById/);
  assert.match(code, /fileId/);
  assert.match(code, /version/);
  assert.match(code, /deleteMe/);
  assert.match(code, /creationId/);
  assert.doesNotMatch(
    code,
    /findFileByName|itemByName.*delete|dataFiles.*itemByName/
  );
  const absence = template("absence.py");
  assert.match(absence, /findFileById/);
  assert.match(absence, /findFolderById/);
});

test("readback uses source-derived fixture oracle and checks linked feature, parameters, geometry, marker and dirty states", () => {
  const code = template("readback.py");
  for (const expected of [
    /sourceDesign/,
    /sourceEntities/,
    /getDerivedEntity/,
    /derivedParameters/,
    /isIncludeFavoriteParameters/,
    /isIncludeComponentParameters/,
    /isModified/,
    /markerPosition/,
    /timelineObject\.index/,
    /boundingBox/,
    /volume/,
  ])
    assert.match(code, expected);
});
