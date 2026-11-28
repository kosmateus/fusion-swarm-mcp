import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import path from "node:path";
import test from "node:test";
import { createCadRuntime } from "../src/cad";
import { cadMethod } from "../src/cad/methods/entity-find";
import { createPythonAdmission } from "../src/python";

test("entity.find retains historical legacy and unique result shapes", () => {
  const result = spawnSync(
    "python3",
    ["-I", "-S", "-B", "tests/fixtures/entity-find-test.py"],
    { encoding: "utf8" }
  );
  assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`);
  assert.match(result.stderr, /Ran 9 tests/);
});

test("entity.find uses the shared query closure and passes strict SDK admission", async () => {
  const runtime = createCadRuntime({
    sourceRoot: process.cwd(),
    methods: [cadMethod],
  });
  const prepared = runtime.prepare({
    operation: "entity.find",
    data: { kind: "body", filters: { name: "OwnedBox" }, unique: true },
    document: { name: "OwnedFind", creationId: "offline-owned-find" },
  });
  assert.match(prepared.request.code, /def _entity_find/);
  assert.match(prepared.request.code, /def _entity_query/);
  assert.equal(prepared.request.code.split("def _entity_query(").length - 1, 1);
  assert.doesNotMatch(prepared.request.code, /def _entity_statistics/);
  const admission = createPythonAdmission({
    typingRoot: path.resolve("runtime/python/typing"),
  });
  await admission.check(admission.prepare(prepared.request.code));
});
