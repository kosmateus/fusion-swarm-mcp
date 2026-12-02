import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import test from "node:test";
import type { BrokerPort } from "../src/contracts";
import { decodeCoordinatorJsonValue } from "../src/contracts";
import { createCoordinatorPort } from "../src/composition/coordinators";
import { executeBatchPreview } from "../src/coordinators/batch-validation";
import { createMcpDispatcher } from "../src/mcp/dispatcher";
import { record } from "../src/coordinators/batch-validation/json";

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

const previewExpectation = (output: unknown): unknown => {
  // The pinned runBatchEntry contract preserves validateBatch's result and
  // replaces only the public operation and mode for a local preview.
  if (!record(output) || Object.hasOwn(output, "thrown")) return output;
  return { ...output, operation: "batch.preview", mode: "preview" };
};

const capture = (run: () => unknown): unknown => {
  try {
    return run();
  } catch (error) {
    return {
      thrown: {
        name: error instanceof Error ? error.name : "Error",
        message: error instanceof Error ? error.message : String(error),
      },
    };
  }
};

test("batch.preview matches the canonical historical validation oracle", () => {
  assert.equal(history.cases.length, 37);
  for (const item of history.cases)
    assert.deepEqual(
      capture(() => executeBatchPreview(item.data)),
      previewExpectation(item.output),
      item.id
    );
});

test("batch.preview forces preview mode, expands literals, and leaves reportPath unused", () => {
  const sample = history.cases.find((item) => item.id === "parameters")!;
  assert.ok(record(sample.data));
  const input = {
    ...sample.data,
    mode: "run",
    reportPath: path.join(temporaryRoot, "must-not-be-created"),
  };
  const before = structuredClone(input);
  const result = executeBatchPreview(input);

  assert.deepEqual(input, before);
  assert.deepEqual(result, previewExpectation(sample.output));
  assert.ok(record(result));
  assert.equal(result["operation"], "batch.preview");
  assert.equal(result["mode"], "preview");
  assert.equal(result["mutated"], false);
  assert.equal(Object.hasOwn(result, "reportPath"), false);
  assert.ok(Array.isArray(result["operations"]));
  assert.ok(record(result["operations"][0]));
  assert.ok(record(result["operations"][0]["data"]));
  assert.equal(result["operations"][0]["data"]["name"], "Oracle");
});

test("shared coordinator and MCP dispatch batch.preview without calling the broker", async () => {
  let calls = 0;
  const deny = async (): Promise<never> => {
    calls++;
    throw new Error("Local batch preview called the broker");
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
    clientId: "local-batch-preview-test",
    sourceRoot: process.cwd(),
  });
  const sample = history.cases.find((item) => item.id === "scoped-use")!;
  const expected = previewExpectation(sample.output);
  const result = await coordinators.execute({
    operationId: "batch.preview",
    input: decodeCoordinatorJsonValue(sample.data),
  });
  assert.deepEqual(result, expected);

  const dispatch = createMcpDispatcher(
    broker,
    "local-batch-preview-test",
    coordinators
  );
  const response = await dispatch({
    jsonrpc: "2.0",
    id: 9,
    method: "tools/call",
    params: {
      name: "run_coordinator",
      arguments: { operationId: "batch.preview", input: sample.data },
    },
  });
  assert.ok(response && "result" in response);
  assert.deepEqual(response.result, {
    content: [{ type: "text", text: JSON.stringify(expected) }],
    structuredContent: expected,
  });
  await assert.rejects(
    coordinators.execute({ operationId: "batch.preview", input: {} }),
    /Missing CAD inputs: operations, runId/
  );
  assert.equal(calls, 0);
});

test("public batch.preview CLI and MCP have zero external dispatch and filesystem writes", () => {
  const sample = history.cases.find((item) => item.id === "parameters")!;
  const makeInput = (reportPath: string) => ({
    ...(sample.data as Record<string, unknown>),
    mode: "run",
    reportPath,
  });
  const expected = previewExpectation(sample.output);

  const cliDirectory = fs.mkdtempSync(
    path.join(temporaryRoot, "batch-preview-cli-")
  );
  try {
    const queue = path.join(cliDirectory, "absent-queue");
    const report = path.join(cliDirectory, "absent-report");
    const trace = path.join(cliDirectory, "trace.json");
    const child = spawnSync(
      process.execPath,
      [
        "-r",
        path.resolve("tests/fixtures/batch-preview-zero-side-effects.cjs"),
        path.resolve("dist/cli/index.js"),
        "--directory",
        queue,
        "coordinator",
        "batch.preview",
        "--input",
        JSON.stringify(makeInput(report)),
      ],
      {
        encoding: "utf8",
        env: { ...process.env, FS_BATCH_PREVIEW_TRACE: trace },
      }
    );
    assert.equal(child.error, undefined);
    assert.equal(child.status, 0, child.stderr);
    assert.equal(child.stderr, "");
    assert.deepEqual(JSON.parse(child.stdout), expected);
    assert.deepEqual(JSON.parse(fs.readFileSync(trace, "utf8")), {
      exitCode: 0,
      externalCalls: [],
      filesystemWrites: [],
      legacyImports: [],
    });
    assert.equal(fs.existsSync(queue), false);
    assert.equal(fs.existsSync(report), false);
  } finally {
    fs.rmSync(cliDirectory, { recursive: true, force: true });
  }

  const mcpDirectory = fs.mkdtempSync(
    path.join(temporaryRoot, "batch-preview-mcp-")
  );
  try {
    const queue = path.join(mcpDirectory, "absent-queue");
    const report = path.join(mcpDirectory, "absent-report");
    const trace = path.join(mcpDirectory, "trace.json");
    const valid = makeInput(report);
    const input = [
      {
        jsonrpc: "2.0",
        id: 1,
        method: "tools/call",
        params: {
          name: "run_coordinator",
          arguments: { operationId: "batch.preview", input: valid },
        },
      },
      {
        jsonrpc: "2.0",
        id: 2,
        method: "tools/call",
        params: {
          name: "run_coordinator",
          arguments: {
            operationId: "batch.preview",
            input: { runId: "missing" },
          },
        },
      },
    ]
      .map((request) => JSON.stringify(request))
      .join("\n");
    const child = spawnSync(
      process.execPath,
      [
        "-r",
        path.resolve("tests/fixtures/batch-preview-zero-side-effects.cjs"),
        path.resolve("dist/cli/index.js"),
        "mcp",
        "--directory",
        queue,
      ],
      {
        encoding: "utf8",
        timeout: 10000,
        env: { ...process.env, FS_BATCH_PREVIEW_TRACE: trace },
        input: input + "\n",
      }
    );
    assert.equal(child.error, undefined);
    assert.equal(child.status, 0, child.stderr);
    assert.equal(child.stderr, "");
    const frames = child.stdout
      .trim()
      .split("\n")
      .map((line) => JSON.parse(line));
    assert.deepEqual(frames[0], {
      jsonrpc: "2.0",
      id: 1,
      result: {
        content: [{ type: "text", text: JSON.stringify(expected) }],
        structuredContent: expected,
      },
    });
    assert.deepEqual(frames[1], {
      jsonrpc: "2.0",
      id: 2,
      error: {
        code: -32602,
        message: "Missing CAD inputs: operations",
      },
    });
    assert.equal(frames.length, 2);
    assert.deepEqual(JSON.parse(fs.readFileSync(trace, "utf8")), {
      exitCode: 0,
      externalCalls: [],
      filesystemWrites: [],
      legacyImports: [],
    });
    assert.equal(fs.existsSync(queue), false);
    assert.equal(fs.existsSync(report), false);
  } finally {
    fs.rmSync(mcpDirectory, { recursive: true, force: true });
  }
});
