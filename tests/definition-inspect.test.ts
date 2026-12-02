import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import test from "node:test";
import { executeDefinitionInspection } from "../src/coordinators/definition-inspect";

const history = JSON.parse(
  fs.readFileSync(
    path.resolve("tests/fixtures/batch-validation-history.json"),
    "utf8"
  )
) as {
  cases: readonly {
    id: string;
    data: Record<string, unknown>;
    output: Record<string, unknown>;
  }[];
};

const canonicalInputHashes: Readonly<Record<string, string>> = {
  "legacy-valid-read":
    "4d1becae39d66282bdd5f85f2e51d4e4f1a6afed4c5a99e278d1f488c2d9bd57",
  parameters:
    "7e0363f833b2d45dcdc515bb6a9e210fea6561cb63d5db351e1f681c31004984",
  "scoped-use":
    "616dbb4fe309876a0404333b88d6598f781f8c8651fee017d4c5789fe3244e35",
  "scoped-repeat":
    "cebb5145e690efc9156709d2b3128308dcf20557a5c18e90cf2b222d266dd947",
  "scoped-forEach":
    "97577fb2713b0ee1152754309a74f890f0133ba4e9f35b222e3dc5315fa00bc5",
  "recipe-basic":
    "5c419692b24d68244933aaa3288427aa200910a7888af820f6de089dcc674428",
  "unknown-operation":
    "40212d046f883dc4a2e08c1f519baa632f32abf70465d66af22db89e9488ab98",
  "definition-cycle":
    "7a4e619452f97ae850fed0184964f9bb7d3dbbd2f787585652feca674641a0c9",
  "invalid-expansion-high":
    "e75669d499ba35c15d730568f443b72db4079d4f61e88c773f10e5a2b10a14fb",
  "missing-required-fields":
    "4866b73538d793cfb032e7d920c9387000d30fca4200bd63a19976be4baa0cb3",
};

const expectedInspection = (
  id: string,
  data: Record<string, unknown>,
  historicalBatchResult: Record<string, unknown>
) => {
  const validation = Object.fromEntries(
    Object.entries(historicalBatchResult).filter(
      ([key]) =>
        !["operation", "mode", "mutated", "atomicCapability"].includes(key)
    )
  );
  return {
    ...validation,
    operation: "definition.inspect",
    status: validation["success"] ? "pass" : "fail",
    mutated: false,
    documentIdentity: null,
    associativity: data["recipe"] ? "recipeRegeneration" : "snapshot",
    units: "inherited from leaf operations",
    frame: "per-step component/sketch",
    provenance: {
      sourceHash: canonicalInputHashes[id],
      formatVersion: data["formatVersion"] ?? "legacy",
    },
    definitions: Object.keys((data["definitions"] ?? {}) as object),
    warnings: ["Offline expansion is not native model acceptance."],
  };
};

const historyCase = (id: string) => {
  const item = history.cases.find((entry) => entry.id === id);
  assert.ok(item, `Missing independent historical case: ${id}`);
  return item;
};

test("definition.inspect preserves canonical batch validation and inspection results", () => {
  for (const id of Object.keys(canonicalInputHashes)) {
    const item = historyCase(id);
    assert.deepEqual(
      executeDefinitionInspection(item.data),
      expectedInspection(id, item.data, item.output),
      id
    );
  }
});

test("definition.inspect uses the inspection run id and accepts only declared modes", () => {
  const input = {
    operations: [
      { id: "read", operation: "entity.list", data: { kind: "body" } },
    ],
  };
  const result = executeDefinitionInspection(input) as Record<string, unknown>;
  assert.equal(result["success"], true);
  assert.equal(
    (result["plan"] as Record<string, unknown>)["timeBudgetMs"],
    null
  );
  assert.equal(
    (result["provenance"] as Record<string, unknown>)["sourceHash"],
    "305ebee90a6dee534c8962e9c0fefa4e7fa02cebbf2633b7d539704b2a8751ac"
  );
  for (const mode of ["validate", "preview", "run"]) {
    const output = executeDefinitionInspection({ ...input, mode }) as Record<
      string,
      unknown
    >;
    assert.equal(output["success"], true, mode);
    assert.equal(Object.hasOwn(output, "mode"), false, mode);
  }
  const invalid = executeDefinitionInspection({
    ...input,
    mode: "execute",
  }) as Record<string, unknown>;
  assert.equal(invalid["success"], false);
  assert.equal(invalid["status"], "fail");
  assert.deepEqual(invalid["errors"], [
    "mode must be validate, preview, or run",
  ]);
  assert.equal(Object.hasOwn(invalid, "plan"), false);
});

test("definition.inspect validates its public input declaration and leaves input unchanged", () => {
  const data = historyCase("scoped-use").data;
  const before = structuredClone(data);
  executeDefinitionInspection(data);
  assert.deepEqual(data, before);
  assert.throws(
    () => executeDefinitionInspection({}),
    /Missing CAD inputs: operations/
  );
  assert.throws(
    () => executeDefinitionInspection({ operations: [], atomic: true }),
    /Unknown CAD inputs: atomic/
  );
  assert.throws(
    () => executeDefinitionInspection({ operations: [], typo: true }),
    /Unknown CAD inputs: typo/
  );
});

test("definition.inspect remains an offline module with only its required dependencies", () => {
  const source = fs.readFileSync(
    path.resolve("src/coordinators/definition-inspect.ts"),
    "utf8"
  );
  const imports = [...source.matchAll(/\bfrom\s+["']([^"']+)["']/g)].map(
    (match) => match[1]
  );
  assert.deepEqual(imports, [
    "node:crypto",
    "../contracts",
    "./batch-validation/catalog",
    "./batch-validation/json",
    "./batch-validation/plan",
  ]);
  assert.doesNotMatch(source, /\b(?:BrokerPort|OperationPort|SDK|Fusion)\b/);
  assert.doesNotMatch(source, /\brequire\s*\(|\bimport\s*\(/);
});

test("real public CLI and MCP paths execute definition.inspect without broker, owner or CAD dispatch", () => {
  const temporaryRoot = fs.existsSync("/tmp/opencode")
    ? "/tmp/opencode"
    : os.tmpdir();
  const directory = fs.mkdtempSync(
    path.join(temporaryRoot, "definition-inspect-public-")
  );
  const queue = path.join(directory, "fusion-swarm-mcp");
  const trace = (name: string) => path.join(directory, `${name}-trace.json`);
  const sample = historyCase("scoped-use");
  const expected = expectedInspection(sample.id, sample.data, sample.output);
  const environment = (traceFile: string) => ({
    ...process.env,
    XDG_STATE_HOME: directory,
    FS_BATCH_DISPATCH_TRACE: traceFile,
  });
  const run = (name: string, args: string[], input?: string) =>
    spawnSync(
      process.execPath,
      [
        "-r",
        path.resolve("tests/fixtures/batch-zero-dispatch.cjs"),
        path.resolve("dist/cli/index.js"),
        ...args,
      ],
      {
        cwd: process.cwd(),
        encoding: "utf8",
        timeout: 10_000,
        env: environment(trace(name)),
        input,
      }
    );
  try {
    const cli = run("cli", [
      "coordinator",
      "definition.inspect",
      "--input",
      JSON.stringify(sample.data),
    ]);
    assert.equal(cli.error, undefined);
    assert.equal(cli.status, 0, cli.stderr);
    assert.deepEqual(JSON.parse(cli.stdout), expected);
    assert.deepEqual(JSON.parse(fs.readFileSync(trace("cli"), "utf8")), {
      exitCode: 0,
      calls: [],
      sdkPayloads: [],
      nativeRpcPayloads: [],
    });
    assert.equal(fs.existsSync(queue), false);

    const frame = {
      jsonrpc: "2.0",
      id: 97,
      method: "tools/call",
      params: {
        name: "run_coordinator",
        arguments: {
          operationId: "definition.inspect",
          input: sample.data,
        },
      },
    };
    const mcp = run("mcp", ["mcp"], JSON.stringify(frame) + "\n");
    assert.equal(mcp.error, undefined);
    assert.equal(mcp.status, 0, mcp.stderr);
    assert.equal(mcp.stderr, "");
    assert.deepEqual(JSON.parse(mcp.stdout), {
      jsonrpc: "2.0",
      id: 97,
      result: {
        content: [{ type: "text", text: JSON.stringify(expected) }],
        structuredContent: expected,
      },
    });
    assert.deepEqual(JSON.parse(fs.readFileSync(trace("mcp"), "utf8")), {
      exitCode: 0,
      calls: [],
      sdkPayloads: [],
      nativeRpcPayloads: [],
    });
    assert.equal(fs.existsSync(queue), false);
    assert.equal(
      JSON.stringify(expected).includes('"code"'),
      false,
      "inspection must not manufacture a CAD code payload"
    );
  } finally {
    fs.rmSync(directory, { recursive: true, force: true });
  }
});
