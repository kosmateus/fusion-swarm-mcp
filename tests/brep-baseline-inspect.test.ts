import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import test from "node:test";
import {
  executeBrepBaselineInspection,
  type BrepBaselineInspectionPort,
  type BrepBaselineReference,
} from "../src/coordinators/brep-baseline-inspect";
import { createBrepBaselineInspectionPort } from "../src/composition/brep-baseline-inspection";

const operation = "measure.baseline.inspect";
const format = "fusion-temporary-brep-smt-v1";
const historicalOracle = JSON.parse(
  fs.readFileSync(
    path.resolve("tests/fixtures/brep-baseline-inspect-history.json"),
    "utf8"
  )
) as {
  runtimeSourceSHA: string;
  operation: string;
  present: {
    success: boolean;
    status: string;
    precision: string;
    limitations: string[];
  };
  missing: { success: boolean; status: string; precision: string };
};
const hash = (value: string | Buffer): string =>
  createHash("sha256").update(value).digest("hex");
const pose = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
const manifest = {
  version: 1,
  scope: "durable",
  source: { document: "private-fixture", version: "7" },
  frame: "assembly",
  bodies: [
    {
      role: "housing",
      body: "body-token-a",
      instance: "occurrence:Root:1",
      pose,
    },
    {
      role: "shaft",
      body: "body-token-b",
      instance: "occurrence:Root:1",
      pose,
    },
  ],
};
const payloads = [
  Buffer.from("private-inspect-fixture-0"),
  Buffer.from("private-inspect-fixture-1"),
];

const fixture = (t: import("node:test").TestContext) => {
  const parent = fs.existsSync("/tmp/opencode") ? "/tmp/opencode" : os.tmpdir();
  const root = fs.mkdtempSync(path.join(parent, "brep-baseline-inspect-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const project = fs.realpathSync(root);
  const owner = hash(project);
  const id = "baseline_fixture";
  const directory = path.join(project, ".cad", "baselines", id);
  fs.mkdirSync(directory, { recursive: true, mode: 0o700 });
  const payloadInventory = payloads.map((bytes, index) => {
    fs.writeFileSync(path.join(directory, `${index}.smt`), bytes, {
      mode: 0o600,
      flag: "wx",
    });
    return {
      name: `${index}.smt`,
      bytes: bytes.byteLength,
      sha256: hash(bytes),
    };
  });
  const record = { format, owner, manifest, payloads: payloadInventory };
  const manifestBytes = Buffer.from(JSON.stringify(record));
  fs.writeFileSync(path.join(directory, "manifest.json"), manifestBytes, {
    mode: 0o600,
    flag: "wx",
  });
  const reference: BrepBaselineReference = {
    version: 1,
    scope: "durable",
    owner,
    id,
    sha256: hash(manifestBytes),
  };
  return {
    root: project,
    reference,
    port: createBrepBaselineInspectionPort(project),
  };
};

const envelope = (value: unknown) => {
  assert.ok(
    value !== null && typeof value === "object" && !Array.isArray(value)
  );
  return value as Record<string, unknown>;
};

test("inspect matches the pinned historical pass/missing contract and exact fixture checksums", (t) => {
  assert.equal(
    historicalOracle.runtimeSourceSHA,
    "d4d5b6d127a89b9b05b325f235b4a56e478176ab"
  );
  assert.equal(historicalOracle.operation, operation);
  const { root, port, reference } = fixture(t);
  const input = { baseline: reference };
  const before = structuredClone(input);
  const result = envelope(executeBrepBaselineInspection(input, port));
  const resultBody = envelope(result["result"]);
  assert.equal(result["success"], historicalOracle.present.success);
  assert.equal(result["operation"], operation);
  assert.equal(resultBody["status"], historicalOracle.present.status);
  assert.equal(resultBody["precision"], historicalOracle.present.precision);
  assert.deepEqual(resultBody["baseline"], reference);
  assert.deepEqual(resultBody["manifest"], manifest);
  assert.deepEqual(
    resultBody["limitations"],
    historicalOracle.present.limitations
  );
  assert.deepEqual(
    resultBody["bodyPayloads"],
    payloads.map((bytes, index) => ({
      role: manifest.bodies[index]!.role,
      bytes: bytes.byteLength,
      sha256: hash(bytes),
    }))
  );
  assert.deepEqual(input, before);
  assert.equal(
    fs.existsSync(path.join(root, ".cad", "baseline-staging")),
    false
  );

  const missingReference = { ...reference, id: "missing_fixture" };
  const missing = envelope(
    executeBrepBaselineInspection({ baseline: missingReference }, port)
  );
  const missingBody = envelope(missing["result"]);
  assert.equal(missing["success"], historicalOracle.missing.success);
  assert.equal(missingBody["status"], historicalOracle.missing.status);
  assert.equal(missingBody["precision"], historicalOracle.missing.precision);
});

test("public contract rejects missing, extra, malformed, and unbounded inputs before storage access", () => {
  const reference: BrepBaselineReference = {
    version: 1,
    scope: "durable",
    owner: "a".repeat(64),
    id: "fixture",
    sha256: "b".repeat(64),
  };
  let reads = 0;
  const port: BrepBaselineInspectionPort = {
    read: () => {
      reads++;
      return null;
    },
  };
  for (const input of [
    {},
    { baseline: reference, bodies: [] },
    { baseline: { ...reference, path: "/tmp/foreign" } },
    { baseline: { ...reference, version: 2 } },
    { baseline: { ...reference, owner: "A".repeat(64) } },
    { baseline: { ...reference, id: "../escape" } },
    { baseline: { ...reference, sha256: "not-a-checksum" } },
    { baseline: reference, workBudgetMs: 0 },
    { baseline: reference, workBudgetMs: 300001 },
    { baseline: reference, workBudgetMs: 1.5 },
    { baseline: reference, workBudgetMs: "10" },
  ])
    assert.throws(() => executeBrepBaselineInspection(input, port));
  assert.equal(reads, 0);

  for (const budget of [undefined, 1, 300000]) {
    const input =
      budget === undefined
        ? { baseline: reference }
        : { baseline: reference, workBudgetMs: budget };
    const output = envelope(executeBrepBaselineInspection(input, port));
    assert.equal(output["success"], false);
  }
  assert.equal(reads, 3);
});

test("project ownership, manifest and every payload are checked without staging or writes", (t) => {
  const { root, port, reference } = fixture(t);
  const foreign = fs.mkdtempSync(
    path.join(path.dirname(root), "brep-foreign-")
  );
  t.after(() => fs.rmSync(foreign, { recursive: true, force: true }));
  assert.throws(
    () => createBrepBaselineInspectionPort(foreign).read(reference),
    /ownership\/reference mismatch/
  );

  const directory = path.join(root, ".cad", "baselines", reference.id);
  const payload = path.join(directory, "0.smt");
  fs.writeFileSync(payload, "tampered");
  assert.throws(() => port.read(reference), /Exact payload checksum mismatch/);
  assert.equal(
    fs.existsSync(path.join(root, ".cad", "baseline-staging")),
    false
  );
});

test("manifest and payload symlinks are refused and missing artifacts are not created", (t) => {
  const { root, port, reference } = fixture(t);
  const directory = path.join(root, ".cad", "baselines", reference.id);
  const payload = path.join(directory, "0.smt");
  fs.unlinkSync(payload);
  fs.symlinkSync(path.join(directory, "1.smt"), payload);
  assert.throws(() => port.read(reference));

  fs.unlinkSync(payload);
  fs.writeFileSync(payload, payloads[0]!, { flag: "wx" });
  const manifestFile = path.join(directory, "manifest.json");
  fs.renameSync(manifestFile, `${manifestFile}.owned`);
  fs.symlinkSync(`${manifestFile}.owned`, manifestFile);
  assert.throws(() => port.read(reference));

  fs.unlinkSync(manifestFile);
  fs.renameSync(`${manifestFile}.owned`, manifestFile);
  const missing = { ...reference, id: "absent" };
  assert.equal(port.read(missing), null);
  assert.equal(
    fs.existsSync(path.join(root, ".cad", "baselines", "absent")),
    false
  );
});

test("the operation closure stays local and excludes capture, compare, broker, and SDK code", () => {
  const coordinator = fs.readFileSync(
    path.resolve("src/coordinators/brep-baseline-inspect.ts"),
    "utf8"
  );
  const imports = [...coordinator.matchAll(/\bfrom\s+["']([^"']+)["']/g)].map(
    (match) => match[1]
  );
  assert.deepEqual(imports, ["../contracts"]);
  assert.doesNotMatch(
    coordinator,
    /measure\.baseline\.(?:capture|compare)|executeNative|BrokerPort|FusionSdk|node:fs/
  );
  const adapter = fs.readFileSync(
    path.resolve("src/composition/brep-baseline-inspection.ts"),
    "utf8"
  );
  assert.doesNotMatch(
    adapter,
    /measure\.baseline\.(?:capture|compare)|executeNative|BrokerPort|FusionSdk|queueDirectory/
  );
});

test("public CLI and MCP execute inspect from a private project with zero dispatch and no queue", (t) => {
  const { root, reference } = fixture(t);
  const parent = path.dirname(root);
  const state = fs.mkdtempSync(
    path.join(parent, "brep-baseline-inspect-state-")
  );
  t.after(() => fs.rmSync(state, { recursive: true, force: true }));
  const queue = path.join(state, "fusion-swarm-mcp");
  const trace = (name: string) => path.join(state, `${name}-trace.json`);
  const environment = (traceFile: string) => ({
    ...process.env,
    XDG_STATE_HOME: state,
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
        cwd: root,
        encoding: "utf8",
        timeout: 10_000,
        env: environment(trace(name)),
        input,
      }
    );
  const cli = run("cli", [
    "coordinator",
    operation,
    "--input",
    JSON.stringify({ baseline: reference, workBudgetMs: 300000 }),
  ]);
  assert.equal(cli.error, undefined);
  assert.equal(cli.status, 0, cli.stderr);
  const cliOutput = envelope(JSON.parse(cli.stdout));
  const cliResult = envelope(cliOutput["result"]);
  assert.equal(cliOutput["operation"], operation);
  assert.equal(cliResult["status"], historicalOracle.present.status);
  assert.equal(cliResult["precision"], "exact");
  assert.deepEqual(
    {
      success: cliOutput["success"],
      status: cliResult["status"],
      precision: cliResult["precision"],
      limitations: cliResult["limitations"],
    },
    historicalOracle.present
  );
  assert.equal(JSON.stringify(cliOutput).includes("nativePayload"), false);
  assert.deepEqual(JSON.parse(fs.readFileSync(trace("cli"), "utf8")), {
    exitCode: 0,
    calls: [],
    sdkPayloads: [],
    nativeRpcPayloads: [],
  });
  assert.equal(fs.existsSync(queue), false);
  assert.equal(
    fs.existsSync(path.join(root, ".cad", "baseline-staging")),
    false
  );

  const request = {
    jsonrpc: "2.0",
    id: 173,
    method: "tools/call",
    params: {
      name: "run_coordinator",
      arguments: { operationId: operation, input: { baseline: reference } },
    },
  };
  const mcp = run("mcp", ["mcp"], JSON.stringify(request) + "\n");
  assert.equal(mcp.error, undefined);
  assert.equal(mcp.status, 0, mcp.stderr);
  assert.equal(mcp.stderr, "");
  const response = envelope(JSON.parse(mcp.stdout));
  const mcpResult = envelope(response["result"]);
  const structured = envelope(mcpResult["structuredContent"]);
  const structuredResult = envelope(structured["result"]);
  assert.deepEqual(structured, cliOutput);
  assert.equal(
    envelope((mcpResult["content"] as unknown[])[0])["text"],
    JSON.stringify(cliOutput)
  );
  assert.equal(structured["operation"], operation);
  assert.equal(structuredResult["status"], historicalOracle.present.status);
  assert.equal(JSON.stringify(structured).includes("nativePayload"), false);
  assert.deepEqual(JSON.parse(fs.readFileSync(trace("mcp"), "utf8")), {
    exitCode: 0,
    calls: [],
    sdkPayloads: [],
    nativeRpcPayloads: [],
  });
  assert.equal(fs.existsSync(queue), false);
  assert.equal(
    fs.existsSync(path.join(root, ".cad", "baseline-staging")),
    false
  );

  const invalidCli = run("invalid-cli", [
    "coordinator",
    operation,
    "--input",
    JSON.stringify({ baseline: { ...reference, path: "/tmp/foreign" } }),
  ]);
  assert.equal(invalidCli.error, undefined);
  assert.equal(invalidCli.status, 1);
  assert.match(invalidCli.stderr, /baseline fields must be exactly/);
  assert.deepEqual(JSON.parse(fs.readFileSync(trace("invalid-cli"), "utf8")), {
    exitCode: 1,
    calls: [],
    sdkPayloads: [],
    nativeRpcPayloads: [],
  });

  const invalidRequest = {
    jsonrpc: "2.0",
    id: 174,
    method: "tools/call",
    params: {
      name: "run_coordinator",
      arguments: { operationId: operation, input: {} },
    },
  };
  const invalidMcp = run(
    "invalid-mcp",
    ["mcp"],
    JSON.stringify(invalidRequest) + "\n"
  );
  assert.equal(invalidMcp.error, undefined);
  assert.equal(invalidMcp.status, 0, invalidMcp.stderr);
  const invalidResponse = envelope(JSON.parse(invalidMcp.stdout));
  assert.equal(envelope(invalidResponse["error"])["code"], -32602);
  assert.match(
    envelope(invalidResponse["error"])["message"] as string,
    /Missing CAD inputs: baseline/
  );
  assert.deepEqual(JSON.parse(fs.readFileSync(trace("invalid-mcp"), "utf8")), {
    exitCode: 0,
    calls: [],
    sdkPayloads: [],
    nativeRpcPayloads: [],
  });
  assert.equal(fs.existsSync(queue), false);
  assert.equal(
    fs.existsSync(path.join(root, ".cad", "baseline-staging")),
    false
  );
});
