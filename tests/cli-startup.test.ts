import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";

test("public fs-cli help is available without a broker, SDK execution or queue creation", () => {
  const result = spawnSync(process.execPath, [
    path.resolve(__dirname, "../../dist/cli/index.js"), "--help",
  ], { encoding: "utf8", timeout: 5000 });
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /Usage: fs-cli/);
  assert.match(result.stdout, /execute REQUEST.json/);
  assert.equal(result.stderr, "");
});

test("public CLI rejects invalid execution input before autostart or creating a queue", (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "swarm-cli-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const request = path.join(root, "request.json");
  const directory = path.join(root, "queue");
  fs.writeFileSync(request, JSON.stringify({
    requestId: "invalid", code: "print('must not run')",
    document: { name: "target" },
  }));
  const result = spawnSync(process.execPath, [
    path.resolve(__dirname, "../../dist/cli/index.js"),
    "execute", request, "--directory", directory,
  ], { encoding: "utf8", timeout: 5000 });
  assert.equal(result.status, 1);
  assert.equal(result.stdout, "");
  assert.match(result.stderr, /creationId/);
  assert.equal(fs.existsSync(directory), false);
});
