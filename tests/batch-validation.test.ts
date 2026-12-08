import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { spawnSync } from "node:child_process";
import test from "node:test";
import type { BrokerPort } from "../src/contracts";
import { decodeCoordinatorJsonValue } from "../src/contracts";
import { createCoordinatorPort } from "../src/composition/coordinators";
import { createMcpDispatcher } from "../src/mcp/dispatcher";
import { executeBatchValidation } from "../src/coordinators/batch-validation";
import {
  batchCatalog,
  localBatchOperations,
} from "../src/coordinators/batch-validation/catalog";
import {
  canonical,
  clone,
  record,
  referenceParts,
  transform,
  utf8Length,
} from "../src/coordinators/batch-validation/json";

const history = JSON.parse(
  fs.readFileSync(
    path.resolve("tests/fixtures/batch-validation-history.json"),
    "utf8"
  )
) as {
  cases: readonly { id: string; data: unknown; output: unknown }[];
};

const temporaryRoot = fs.existsSync("/tmp/opencode")
  ? "/tmp/opencode"
  : os.tmpdir();

test("batch.validate matches every independent historical public result and error", () => {
  assert.equal(history.cases.length, 37);
  for (const item of history.cases) {
    let actual: unknown;
    try {
      actual = executeBatchValidation(item.data);
    } catch (error) {
      assert.ok(error instanceof Error);
      actual = { thrown: { name: error.name, message: error.message } };
    }
    assert.deepEqual(actual, item.output, item.id);
  }
});

test("batch metadata preserves private declarations and local-only operation names", () => {
  assert.equal(Object.keys(batchCatalog).length, 322);
  assert.equal(localBatchOperations.size, 15);
  assert.equal(batchCatalog["capabilities.inspect"]?.nodeOnly, true);
  assert.equal(batchCatalog["capabilities.inspect"]?.batchAllowed, false);
  assert.deepEqual(batchCatalog["measure.curvature-samples"], {
    required: ["source", "samples"],
    inputKeys: ["source", "samples", "units"],
    readOnly: true,
  });
  assert.ok(localBatchOperations.has("thermal.contact-budget"));
  assert.ok(!Object.hasOwn(batchCatalog, "__proto__"));
});

test("batch validator dependencies remain local metadata and shared JSON contracts only", () => {
  const root = path.resolve("src/coordinators/batch-validation");
  for (const file of fs.readdirSync(root)) {
    const source = fs.readFileSync(path.join(root, file), "utf8");
    const imports = [...source.matchAll(/\bfrom\s+["']([^"']+)["']/g)];
    for (const [, dependency] of imports)
      assert.ok(
        dependency?.startsWith("./") || dependency === "../../contracts",
        `${file} depends on a concrete adapter: ${dependency}`
      );
    assert.doesNotMatch(source, /\brequire\s*\(|\bimport\s*\(/);
  }
});

test("batch.validate ignores caller mode, never mutates input, and reports only a plan", () => {
  const input = {
    runId: "local-read",
    mode: "run",
    operations: [{ id: "read", operation: "param.inspect", data: {} }],
  };
  const before = structuredClone(input);
  const result = executeBatchValidation(input);
  assert.deepEqual(input, before);
  assert.ok(record(result));
  assert.equal(result["mode"], "validate");
  assert.equal(result["mutated"], false);
  assert.deepEqual(result["atomicCapability"], { addin: true, mcp: false });
  assert.deepEqual(result["atomic"], { effective: true });
});

test("batch JSON keeps strict canonical copying and marker/reference guards", () => {
  assert.equal(canonical({ z: 1, a: "é" }), '{"a":"é","z":1}');
  assert.equal(utf8Length("aé😀"), 7);
  assert.deepEqual(clone({ a: [1, null, true] }), { a: [1, null, true] });
  assert.throws(() => canonical({ invalid: undefined }), /acyclic JSON/);
  assert.throws(() => canonical(new Date()), /plain JSON/);
  assert.throws(() => canonical([Number.NaN]), /acyclic JSON/);
  const cycle: Record<string, unknown> = {};
  cycle["self"] = cycle;
  assert.throws(() => canonical(cycle), /acyclic JSON/);
  assert.throws(() => referenceParts("step.__proto__"), /Invalid reference/);
  assert.throws(() => referenceParts("step"), /Invalid reference/);
  assert.throws(
    () => transform({ $ref: "step.result", extra: true }, "$ref", () => null),
    /sole key/
  );
});

test("shared coordinator and MCP dispatch the local batch method without a broker call", async () => {
  let calls = 0;
  const deny = async (): Promise<never> => {
    calls++;
    throw new Error("Local batch validation called the broker");
  };
  const broker: BrokerPort = {
    submit: deny,
    get: deny,
    cancel: deny,
    status: deny,
    control: deny,
  };
  const coordinators = createCoordinatorPort({
    broker,
    clientId: "local-batch-test",
    sourceRoot: process.cwd(),
  });
  const sample = history.cases.find((item) => item.id === "scoped-use")!;
  const result = await coordinators.execute({
    operationId: "batch.validate",
    input: decodeCoordinatorJsonValue(sample.data),
  });
  assert.deepEqual(result, sample.output);
  const dispatch = createMcpDispatcher(
    broker,
    "local-batch-test",
    coordinators
  );
  const response = await dispatch({
    jsonrpc: "2.0",
    id: 9,
    method: "tools/call",
    params: {
      name: "run_coordinator",
      arguments: { operationId: "batch.validate", input: sample.data },
    },
  });
  assert.ok(response && "result" in response);
  assert.deepEqual(response.result, {
    content: [{ type: "text", text: JSON.stringify(sample.output) }],
    structuredContent: sample.output,
  });
  await assert.rejects(
    coordinators.execute({ operationId: "batch.validate", input: {} }),
    /Missing CAD inputs: operations, runId/
  );
  assert.equal(calls, 0);
});

test("real public batch CLI remains local and cannot connect, spawn or forward to legacy", () => {
  const directory = fs.mkdtempSync(
    path.join(temporaryRoot, "batch-validation-cli-")
  );
  try {
    for (const id of [
      "legacy-valid-read",
      "scoped-use",
      "recipe-basic",
      "missing-run-id",
    ]) {
      const sample = history.cases.find((item) => item.id === id)!;
      const queue = path.join(directory, "not-created-" + id);
      const trace = path.join(directory, "trace-" + id + ".json");
      const child = spawnSync(
        process.execPath,
        [
          "-r",
          path.resolve("tests/fixtures/batch-zero-dispatch.cjs"),
          path.resolve("dist/cli/index.js"),
          "--directory",
          queue,
          "coordinator",
          "batch.validate",
          "--input",
          JSON.stringify(sample.data),
        ],
        {
          encoding: "utf8",
          env: { ...process.env, FS_BATCH_DISPATCH_TRACE: trace },
        }
      );
      assert.equal(child.error, undefined);
      if (id === "missing-run-id") {
        assert.equal(child.status, 1, child.stderr);
        assert.match(child.stderr, /Missing CAD inputs: runId/);
      } else {
        assert.equal(child.status, 0, child.stderr);
        assert.deepEqual(JSON.parse(child.stdout), sample.output);
      }
      assert.deepEqual(JSON.parse(fs.readFileSync(trace, "utf8")), {
        exitCode: child.status,
        calls: [],
      });
      assert.equal(fs.existsSync(queue), false);
    }
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});

test("real public stdio MCP validates batches without SDK, transport or legacy execution", () => {
  const directory = fs.mkdtempSync(
    path.join(temporaryRoot, "batch-validation-mcp-")
  );
  try {
    const queue = path.join(directory, "absent-queue");
    const trace = path.join(directory, "trace.json");
    const samples = history.cases.filter((item) =>
      ["legacy-valid-read", "scoped-use", "recipe-basic"].includes(item.id)
    );
    assert.equal(samples.length, 3);
    const child = spawnSync(
      process.execPath,
      [
        "-r",
        path.resolve("tests/fixtures/batch-zero-dispatch.cjs"),
        path.resolve("dist/cli/index.js"),
        "mcp",
        "--directory",
        queue,
      ],
      {
        encoding: "utf8",
        timeout: 10000,
        env: { ...process.env, FS_BATCH_DISPATCH_TRACE: trace },
        input:
          samples
            .map((sample, index) =>
              JSON.stringify({
                jsonrpc: "2.0",
                id: index + 1,
                method: "tools/call",
                params: {
                  name: "run_coordinator",
                  arguments: {
                    operationId: "batch.validate",
                    input: sample.data,
                  },
                },
              })
            )
            .join("\n") + "\n",
      }
    );
    assert.equal(child.error, undefined);
    assert.equal(child.status, 0, child.stderr);
    assert.equal(child.stderr, "");
    const frames = child.stdout
      .trim()
      .split("\n")
      .map((line) => JSON.parse(line));
    for (const [index, sample] of samples.entries()) {
      assert.deepEqual(
        frames.find((frame) => frame.id === index + 1),
        {
          jsonrpc: "2.0",
          id: index + 1,
          result: {
            content: [{ type: "text", text: JSON.stringify(sample.output) }],
            structuredContent: sample.output,
          },
        }
      );
    }
    assert.equal(frames.length, samples.length);
    assert.deepEqual(JSON.parse(fs.readFileSync(trace, "utf8")), {
      exitCode: 0,
      calls: [],
    });
    assert.equal(fs.existsSync(queue), false);
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});
