import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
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
