import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import path from "node:path";
import test from "node:test";

const python =
  process.env["REFERENCE_TEST_PYTHON"] ??
  process.env["FMCAD_REFERENCE_PYTHON"] ??
  process.env["FMCAD_PYTHON"] ??
  "python3";

test("entity.inspect preserves the pinned canonical handler contract", () => {
  const run = spawnSync(
    python,
    ["-I", "-S", "-B", path.resolve("tests/fixtures/entity-inspect-test.py")],
    { encoding: "utf8", timeout: 10_000 }
  );
  assert.equal(run.status, 0, run.stderr);
});
