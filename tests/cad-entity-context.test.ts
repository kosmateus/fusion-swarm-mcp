import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import test from "node:test";

test("basic entity references retain token, name, scope, profile and identity semantics", () => {
  const result = spawnSync(
    "python3",
    ["-I", "-S", "-B", "tests/fixtures/entity-context-test.py"],
    { encoding: "utf8" }
  );
  assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`);
  assert.match(result.stderr, /Ran 15 tests/);
});
