import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import test from "node:test";

test("spring.evaluate handler matches the independently pinned canonical handler", () => {
  const python = process.env["REFERENCE_TEST_PYTHON"] ?? "python3";
  const result = spawnSync(
    python,
    ["-I", "-S", "-B", "tests/fixtures/spring-evaluate-test.py"],
    { encoding: "utf8", timeout: 120_000 }
  );
  assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`);
  assert.match(result.stderr, /Ran 1 test/);
  assert.match(result.stdout, /14 differential cases passed/);
});
