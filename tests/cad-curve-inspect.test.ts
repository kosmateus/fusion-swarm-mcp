import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { spawnSync } from "node:child_process";
import test from "node:test";

const source = readFileSync(
  resolve("src/cad/methods/curve-inspect.py"),
  "utf8"
);
const fixture = JSON.parse(
  readFileSync(resolve("tests/fixtures/curve-inspect-oracle.json"), "utf8")
) as Record<string, unknown>;

test("curve.inspect matches the independent bounded-line oracle", () => {
  const result = spawnSync(
    "python3",
    ["-I", "-S", "-B", "tests/fixtures/curve-inspect-oracle.py"],
    {
      input: JSON.stringify({ fixture, source }),
      encoding: "utf8",
    }
  );
  assert.equal(result.error, undefined, result.error?.message);
  assert.equal(result.status, 0, result.stdout + result.stderr);
  assert.deepEqual(JSON.parse(result.stdout), {
    status: "pass",
    curveCount: 1,
    crossings: 1,
    selfCrossings: 1,
    nearContacts: 1,
    unknown: "unknown",
    cusps: 65,
    closedLoops: 1,
  });
});
