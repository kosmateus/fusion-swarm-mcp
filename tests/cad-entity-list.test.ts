import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import path from "node:path";
import test from "node:test";

test("entity.list preserves the pinned canonical handler semantics", () => {
  const python = process.env["REFERENCE_TEST_PYTHON"] ?? "python3";
  const result = spawnSync(
    python,
    ["-I", "-S", "-B", path.resolve("tests/fixtures/entity-list-test.py")],
    { encoding: "utf8" }
  );
  assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`);
  assert.match(result.stderr, /Ran 6 tests/);
});
