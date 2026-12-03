import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import test from "node:test";
import { createLocalCoordinatorPort } from "../src/composition/coordinators";
import { executeDefinitionExpand } from "../src/coordinators/definition-expand";
import type { JsonValue } from "../src/contracts";

const history = JSON.parse(
  fs.readFileSync(
    path.resolve("tests/fixtures/definition-expand-history.json"),
    "utf8"
  )
) as {
  oracle: {
    runtimeSourceSHA: string;
    methodSource: string;
  };
  input: Record<string, unknown>;
  output: unknown;
};

const temporaryRoot = fs.existsSync("/tmp/opencode")
  ? "/tmp/opencode"
  : os.tmpdir();

const object = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === "object" && !Array.isArray(value);
const array = (value: unknown): value is unknown[] => Array.isArray(value);

test("definition.expand matches the pinned canonical method oracle", () => {
  assert.equal(
    history.oracle.runtimeSourceSHA,
    "d4d5b6d127a89b9b05b325f235b4a56e478176ab"
  );
  assert.equal(
    history.oracle.methodSource,
    "src/composition/batch.ts:definitionInspect"
  );
  const input = structuredClone(history.input);
  const expected = history.output;
  assert.ok(object(expected));
  assert.deepEqual(executeDefinitionExpand(input), expected);
  assert.deepEqual(input, history.input);
});

test("definition.expand exposes flattened scopes, symbolic exports and a mutation plan", () => {
  const result = executeDefinitionExpand(history.input);
  assert.ok(object(result));
  const plan = result["plan"];
  assert.ok(object(plan));
  const operations = result["operations"];
  assert.ok(array(operations));
  const expected = history.output;
  assert.ok(object(expected));
  assert.equal(result["success"], true);
  assert.equal(result["status"], "pass");
  assert.equal(result["operation"], "definition.expand");
  assert.equal(result["mutated"], false);
  assert.equal(result["documentIdentity"], null);
  assert.equal(plan["steps"], 2);
  assert.equal(plan["mutations"], 0);
  assert.equal(plan["nodes"], 7);
  assert.deepEqual(
    operations.map((step) => (object(step) ? step["id"] : undefined)),
    ["scope_5_kinds_1_0_5_query_4_read", "scope_5_kinds_1_1_5_query_4_read"]
  );
  assert.deepEqual(result["exports"], expected["exports"]);
});

test("local coordinator registry routes definition.expand to the real handler", async () => {
  const result = await createLocalCoordinatorPort().execute({
    operationId: "definition.expand",
    input: history.input as JsonValue,
  });
  assert.deepEqual(result, history.output);
});

test("definition.expand preserves structured validation errors and top-level errors", () => {
  const invalidMode = executeDefinitionExpand({
    ...history.input,
    mode: "execute",
  });
  assert.ok(object(invalidMode));
  assert.equal(invalidMode["success"], false);
  assert.equal(invalidMode["status"], "fail");
  assert.deepEqual(invalidMode["errors"], [
    "mode must be validate, preview, or run",
  ]);
  assert.equal(Object.hasOwn(invalidMode, "operations"), false);
  assert.equal(Object.hasOwn(invalidMode, "plan"), false);

  const invalidExpansion = executeDefinitionExpand({
    ...history.input,
    maxExpansion: 1,
  });
  assert.ok(object(invalidExpansion));
  assert.equal(invalidExpansion["success"], false);
  assert.equal(invalidExpansion["status"], "fail");
  const errors = invalidExpansion["errors"];
  assert.ok(array(errors));
  assert.match(errors.join("; "), /maxExpansion/);

  assert.throws(
    () => executeDefinitionExpand({}),
    /Missing CAD inputs: operations/
  );
  assert.throws(
    () => executeDefinitionExpand({ ...history.input, unexpected: true }),
    /Unknown CAD inputs: unexpected/
  );
});

test("public CLI and stdio MCP compile definitions without broker, SDK or file side effects", (t) => {
  assert.equal(
    fs.existsSync("/tmp/opencode/definition-expand-must-not-be-written"),
    false
  );
  const directory = fs.mkdtempSync(
    path.join(temporaryRoot, "definition-expand-public-")
  );
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  const queue = path.join(directory, "fusion-swarm-mcp");

  const cliTrace = path.join(directory, "cli-trace.json");
  const cli = spawnSync(
    process.execPath,
    [
      "-r",
      path.resolve("tests/fixtures/definition-expand-zero-dispatch.cjs"),
      path.resolve("dist/cli/index.js"),
      "coordinator",
      "definition.expand",
      "--input",
      JSON.stringify(history.input),
    ],
    {
      encoding: "utf8",
      env: {
        ...process.env,
        XDG_STATE_HOME: directory,
        FS_DEFINITION_EXPAND_TRACE: cliTrace,
      },
    }
  );
  assert.equal(cli.error, undefined);
  assert.equal(cli.status, 0, cli.stderr);
  assert.equal(cli.stderr, "");
  assert.deepEqual(JSON.parse(cli.stdout), history.output);
  assert.deepEqual(JSON.parse(fs.readFileSync(cliTrace, "utf8")), {
    exitCode: 0,
    broker: [],
    connections: [],
    ownerStarts: [],
    cadRuntimeConstruction: [{ operations: ["document.status.readback"] }],
    sdkPreparation: [],
    childProcess: [],
    network: [],
    filesystemWrites: [],
  });
  assert.equal(fs.existsSync(queue), false);
  assert.equal(
    fs.existsSync("/tmp/opencode/definition-expand-must-not-be-written"),
    false
  );

  const mcpTrace = path.join(directory, "mcp-trace.json");
  const request = {
    jsonrpc: "2.0",
    id: 1,
    method: "tools/call",
    params: {
      name: "run_coordinator",
      arguments: {
        operationId: "definition.expand",
        input: history.input,
      },
    },
  };
  const mcp = spawnSync(
    process.execPath,
    [
      "-r",
      path.resolve("tests/fixtures/definition-expand-zero-dispatch.cjs"),
      path.resolve("dist/cli/index.js"),
      "mcp",
    ],
    {
      encoding: "utf8",
      timeout: 10000,
      env: {
        ...process.env,
        XDG_STATE_HOME: directory,
        FS_DEFINITION_EXPAND_TRACE: mcpTrace,
      },
      input: JSON.stringify(request) + "\n",
    }
  );
  assert.equal(mcp.error, undefined);
  assert.equal(mcp.status, 0, mcp.stderr);
  assert.equal(mcp.stderr, "");
  const frames = mcp.stdout
    .trim()
    .split("\n")
    .map((line) => JSON.parse(line));
  assert.deepEqual(frames, [
    {
      jsonrpc: "2.0",
      id: 1,
      result: {
        content: [{ type: "text", text: JSON.stringify(history.output) }],
        structuredContent: history.output,
      },
    },
  ]);
  assert.deepEqual(JSON.parse(fs.readFileSync(mcpTrace, "utf8")), {
    exitCode: 0,
    broker: [],
    connections: [],
    ownerStarts: [],
    cadRuntimeConstruction: [{ operations: ["document.status.readback"] }],
    sdkPreparation: [],
    childProcess: [],
    network: [],
    filesystemWrites: [],
  });
  assert.equal(fs.existsSync(queue), false);
  assert.equal(
    fs.existsSync("/tmp/opencode/definition-expand-must-not-be-written"),
    false
  );
});
