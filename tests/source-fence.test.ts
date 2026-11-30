import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { spawnSync } from "node:child_process";
import { createSourceFence } from "../src/runtime/source";

test("runtime source fence ignores queue history but detects changed or substituted executable bytes", (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "swarm-source-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  fs.mkdirSync(path.join(root, "dist"));
  fs.writeFileSync(path.join(root, "package.json"), "{}");
  fs.writeFileSync(path.join(root, "package-lock.json"), "{}");
  const code = path.join(root, "dist", "app.js");
  fs.writeFileSync(code, "module.exports = 1;\n");
  const source = createSourceFence(root);
  source.assert();
  fs.mkdirSync(path.join(root, "state"));
  fs.writeFileSync(
    path.join(root, "state", "old-unknown.json"),
    '{"outcome":"unknown"}'
  );
  source.assert();
  fs.writeFileSync(code, "module.exports = 2;\n");
  assert.throws(() => source.assert(), { code: "BUILD_CHANGED" });
  fs.unlinkSync(code);
  fs.symlinkSync(path.join(root, "package.json"), code);
  assert.throws(() => source.assert(), { code: "BUILD_CHANGED" });
});

test("public entry rejects a rebuild between its initial pin and loading the implementation", (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "swarm-entry-pin-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  fs.mkdirSync(path.join(root, "dist/cli"), { recursive: true });
  fs.mkdirSync(path.join(root, "dist/runtime"));
  fs.writeFileSync(path.join(root, "package.json"), "{}");
  fs.writeFileSync(path.join(root, "package-lock.json"), "{}");
  for (const relative of ["cli/index.js", "runtime/source.js"]) {
    fs.copyFileSync(
      path.resolve(__dirname, "../../dist", relative),
      path.join(root, "dist", relative)
    );
  }
  const main = path.join(root, "dist/cli/main.js");
  fs.writeFileSync(
    main,
    'exports.main = async () => process.stdout.write("MUST_NOT_RUN");\n'
  );
  const preload = path.join(root, "rebuild.cjs");
  fs.writeFileSync(
    preload,
    `
const Module = require("node:module");
const fs = require("node:fs");
const load = Module._load;
Module._load = function(id, ...args) {
  const value = load.call(this, id, ...args);
  if (id.endsWith("/main.js")) fs.appendFileSync(${JSON.stringify(main)}, "// rebuilt B\\n");
  return value;
};
`
  );
  const result = spawnSync(
    process.execPath,
    ["--require", preload, path.join(root, "dist/cli/index.js"), "--help"],
    { encoding: "utf8", timeout: 5000 }
  );
  assert.equal(result.status, 1, result.stderr);
  assert.doesNotMatch(result.stdout, /MUST_NOT_RUN/);
  assert.match(result.stderr, /Executable runtime resources changed/);
});

test("startup may materialize SDK caches without changing its executable build pin", (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "swarm-cache-pin-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  fs.mkdirSync(path.join(root, "dist"));
  fs.mkdirSync(path.join(root, "runtime/python/typing"), { recursive: true });
  fs.writeFileSync(path.join(root, "package.json"), "{}");
  fs.writeFileSync(path.join(root, "package-lock.json"), "{}");
  fs.writeFileSync(
    path.join(root, "runtime/python/typing/checker.py"),
    "pass\n"
  );
  const source = createSourceFence(root);
  fs.mkdirSync(path.join(root, "runtime/python/typing/snapshots"));
  fs.writeFileSync(path.join(root, "runtime/python/typing/current.json"), "{}");
  source.assert();
  fs.writeFileSync(
    path.join(root, "runtime/python/typing/checker.py"),
    "raise RuntimeError()\n"
  );
  assert.throws(() => source.assert(), { code: "BUILD_CHANGED" });
});

test("host compiler pins Python sources and extractor without pinning unused TS text", (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "cad-source-pin-"));
  t.after(() => fs.rmSync(root, { recursive: true }));
  fs.mkdirSync(path.join(root, "dist"));
  fs.mkdirSync(path.join(root, "src/cad/methods/shared"), { recursive: true });
  fs.writeFileSync(path.join(root, "package.json"), "{}");
  fs.writeFileSync(path.join(root, "package-lock.json"), "{}");
  const extractor = path.join(root, "src/cad/payload_definitions.py");
  const helper = path.join(root, "src/cad/methods/shared/helper.py");
  const ts = path.join(root, "src/cad/compiler.ts");
  fs.writeFileSync(extractor, "pass\n");
  fs.writeFileSync(helper, "def selected(): return 1\n");
  fs.writeFileSync(ts, "not an executable resource\n");
  const source = createSourceFence(root);
  fs.writeFileSync(ts, "still not executed by Node\n");
  source.assert();
  for (const file of [extractor, helper]) {
    const bytes = fs.readFileSync(file);
    fs.appendFileSync(file, "# changed\n");
    assert.throws(() => source.assert(), { code: "BUILD_CHANGED" });
    fs.writeFileSync(file, bytes);
    source.assert();
  }
  fs.unlinkSync(helper);
  fs.symlinkSync(extractor, helper);
  assert.throws(() => source.assert(), { code: "BUILD_CHANGED" });
});
