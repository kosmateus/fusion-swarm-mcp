import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import test from "node:test";
import {
  createLocalWorker,
  parseWorkerJson,
} from "../src/runtime/local-reference-worker";
import { planReference } from "../src/coordinators/reference-worker";

const temporaryRoot = fs.existsSync("/tmp/opencode")
  ? "/tmp/opencode"
  : os.tmpdir();

test("local worker accepts one finite JSON value to EOF, never exponent overflow or extra output", () => {
  assert.deepEqual(parseWorkerJson('{"finite":[1,true,null]}'), {
    finite: [1, true, null],
  });
  for (const text of ['{"value":1e999}', "NaN", "{}\n{}", "log\n{}"])
    assert.throws(() => parseWorkerJson(text));
});

test("local worker uses isolated Python, exact argv and stdin without a shell", async (t) => {
  const directory = fs.mkdtempSync(
    path.join(temporaryRoot, "reference worker-")
  );
  t.after(() => fs.rmSync(directory, { recursive: true }));
  const filename = path.join(directory, "owned worker.py");
  fs.writeFileSync(
    filename,
    [
      "import json,sys",
      "value=json.load(sys.stdin)",
      'print(json.dumps({"argv":sys.argv[1:],"body":value,"isolated":sys.flags.isolated,"bytecode":sys.dont_write_bytecode}))',
    ].join("\n")
  );
  const worker = createLocalWorker({ resolveWorker: () => filename });
  const result = await worker.run(
    planReference("reference.layout", { text: "$(not-a-shell);'\"" })
  );
  assert.equal(result.code, 0);
  assert.deepEqual(parseWorkerJson(result.stdout), {
    argv: ["reference.layout"],
    body: { text: "$(not-a-shell);'\"" },
    isolated: 1,
    bytecode: true,
  });
});

test("local worker rejects overflow, invalid successful output and deadline without retries", async (t) => {
  const directory = fs.mkdtempSync(
    path.join(temporaryRoot, "reference-worker-limits-")
  );
  t.after(() => fs.rmSync(directory, { recursive: true }));
  const filename = path.join(directory, "worker.py");
  for (const [script, options, expected] of [
    ["print('x'*1024)", { maxOutputBytes: 128 }, /output exceeds limit/],
    ["print('not-json')", {}, /one finite JSON value/],
    ["import time;time.sleep(10)", { timeoutMs: 200 }, /timed out/],
  ] as const) {
    fs.writeFileSync(filename, script);
    await assert.rejects(
      createLocalWorker({
        resolveWorker: () => filename,
        ...options,
      }).run(planReference("reference.layout", {})),
      expected
    );
  }
});

test("reference worker preserves synchronous interpreter preflight and input bound", () => {
  const plan = planReference("reference.layout", {});
  assert.throws(
    () =>
      createLocalWorker({
        resolveWorker: () => "/owned/worker.py",
        resolvePython: () => {
          throw new Error("owned preflight failure");
        },
      }).run(plan),
    /owned preflight failure/
  );
  assert.throws(
    () =>
      createLocalWorker({
        resolveWorker: () => "/owned/worker.py",
        maxOutputBytes: 1,
      }).run(plan),
    /input exceeds limit/
  );
});

test("local worker reports a spawn failure once with the selected interpreter", async () => {
  let failures = 0;
  const worker = createLocalWorker({
    resolveWorker: () => "/owned/worker.py",
    startError: (error, plan) => {
      failures++;
      assert.equal(plan.python, "/owned/nonexistent-reference-python");
      return new Error("Owned interpreter start failed", { cause: error });
    },
  });
  await assert.rejects(
    worker.run(
      planReference("reference.layout", {
        python: "/owned/nonexistent-reference-python",
      })
    ),
    /Owned interpreter start failed/
  );
  assert.equal(failures, 1);
});

test(
  "an exited local leader cannot leave descendants holding output pipes",
  { timeout: 10000 },
  async (t) => {
    const directory = fs.mkdtempSync(
      path.join(temporaryRoot, "reference-worker-group-")
    );
    t.after(() => fs.rmSync(directory, { recursive: true }));
    const filename = path.join(directory, "leader.py");
    fs.writeFileSync(
      filename,
      [
        "import subprocess,sys,json",
        'child=subprocess.Popen([sys.executable,"-I","-B","-c","import time;time.sleep(30)"])',
        'print(json.dumps({"ownedChild":child.pid}),flush=True)',
      ].join("\n")
    );
    const result = await createLocalWorker({
      resolveWorker: () => filename,
      timeoutMs: 5000,
    }).run(planReference("reference.layout", {}));
    assert.equal(result.code, 0);
    const value = parseWorkerJson(result.stdout);
    assert.ok(
      value !== null && typeof value === "object" && "ownedChild" in value
    );
    assert.equal(typeof value.ownedChild, "number");
  }
);
