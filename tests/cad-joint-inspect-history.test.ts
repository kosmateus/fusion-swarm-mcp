import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import path from "node:path";
import test from "node:test";

test("joint.inspect handler matches the pinned historical oracle", () => {
  const result = spawnSync(
    process.env["FMCAD_PYTHON"] ??
      process.env["REFERENCE_TEST_PYTHON"] ??
      process.env["PYTHON"] ??
      "python3",
    ["-I", "-S", "-B", path.resolve("tests/fixtures/joint-inspect-history.py")],
    { encoding: "utf8" }
  );
  assert.equal(result.status, 0, result.stderr);
});
