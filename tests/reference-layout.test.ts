import assert from "node:assert/strict";
import test from "node:test";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { executeReferenceLayout } from "../src/coordinators/reference-layout";
import type {
  LocalWorkerPlan,
  LocalWorkerPort,
} from "../src/coordinators/reference-worker";

const input = {
  schemaVersion: 1,
  original: { path: "source.png", status: "ESTIMATED", uncertaintyPx: 2 },
  frame: {
    name: "root",
    origin: ["0 mm", "0 mm", "0 mm"],
    xAxis: [1, 0, 0],
    yAxis: [0, 1, 0],
  },
  views: [
    {
      id: "front",
      orientation: "front",
      crop: [0, 0, 100, 200],
      rotation: "0 deg",
      camera: { projection: "unknown", orientation: "front", frame: "root" },
    },
  ],
  out: "layout-output",
};

test("public MCP coordinator metadata does not advertise artifact writes as read-only", () => {
  const result = spawnSync(process.execPath, ["dist/cli/index.js", "mcp"], {
    encoding: "utf8",
    input:
      JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }) + "\n",
    timeout: 10000,
  });
  assert.equal(result.status, 0, result.stderr);
  const response = JSON.parse(result.stdout) as {
    result: {
      tools: { name: string; annotations?: { readOnlyHint?: boolean } }[];
    };
  };
  const coordinator = response.result.tools.find(
    (tool) => tool.name === "run_coordinator"
  );
  assert.ok(coordinator);
  assert.equal(coordinator.annotations?.readOnlyHint, false);
});

test("reference.layout preserves canonical input, uncertainty and worker output", async () => {
  const plans: LocalWorkerPlan[] = [];
  const output = {
    schemaVersion: 1,
    operation: "reference.layout",
    success: true,
    status: "unknown",
    nativeAcceptance: "notEvaluated",
    documentIdentity: null,
  };
  const worker: LocalWorkerPort = {
    run: async (plan) => {
      plans.push(plan);
      return {
        code: 0,
        signal: null,
        stdout: JSON.stringify(output),
        stderr: "",
      };
    },
  };
  assert.deepEqual(
    await executeReferenceLayout({ ...input, python: "/owned/python" }, worker),
    output
  );
  assert.deepEqual(plans, [
    {
      worker: "reference",
      python: "/owned/python",
      args: ["reference.layout"],
      request: input,
    },
  ]);
});

test("reference.layout refuses invalid outer inputs synchronously before worker preflight", () => {
  const worker: LocalWorkerPort = {
    run: () => {
      throw new Error("worker must not run");
    },
  };
  for (const [value, expected] of [
    [null, /CAD data must be an object/],
    [[], /CAD data must be an object/],
    [{}, /Missing CAD inputs/],
    [{ ...input, schemaVersion: 2 }, /schemaVersion must be 1/],
    [{ ...input, unexpected: true }, /Unknown CAD inputs: unexpected/],
  ] as const) {
    assert.throws(() => executeReferenceLayout(value, worker), expected);
  }
});

test(
  "public reference.layout CLI/MCP reproduce the independent historical report without CAD dispatch",
  { timeout: 30000 },
  (t) => {
    const history = JSON.parse(
      fs.readFileSync("tests/fixtures/reference-layout-history.json", "utf8")
    ) as {
      oracle: { runtimeSourceSHA: string };
      input: Record<string, unknown>;
      output: unknown;
      artifacts: Record<string, string>;
    };
    assert.equal(
      history.oracle.runtimeSourceSHA,
      "d4d5b6d127a89b9b05b325f235b4a56e478176ab"
    );
    const temporaryRoot = fs.existsSync("/tmp/opencode")
      ? "/tmp/opencode"
      : os.tmpdir();
    const root = fs.mkdtempSync(
      path.join(temporaryRoot, "reference-layout-public-")
    );
    t.after(() => fs.rmSync(root, { recursive: true }));
    const bytes = Buffer.concat([
      Buffer.from("P6\n8 8\n255\n"),
      Buffer.alloc(8 * 8 * 3, 127),
    ]);
    const python = process.env["REFERENCE_TEST_PYTHON"] ?? "python3";
    for (const transport of ["cli", "mcp"]) {
      const directory = path.join(root, transport);
      fs.mkdirSync(directory);
      fs.writeFileSync(path.join(directory, "source.ppm"), bytes);
      const data = JSON.parse(
        JSON.stringify(history.input).replaceAll("$ROOT", directory)
      ) as Record<string, unknown>;
      const requestData = { ...data, python };
      const request =
        transport === "cli"
          ? { operationId: "reference.layout", input: requestData }
          : {
              jsonrpc: "2.0",
              id: 1,
              method: "tools/call",
              params: {
                name: "run_coordinator",
                arguments: {
                  operationId: "reference.layout",
                  input: requestData,
                },
              },
            };
      const tracePath = path.join(directory, "trace.json");
      const result = spawnSync(
        process.execPath,
        [
          "-r",
          path.resolve("tests/fixtures/reference-layout-zero-dispatch.cjs"),
          path.resolve("dist/cli/index.js"),
          ...(transport === "cli"
            ? [
                "coordinator",
                "reference.layout",
                "--input",
                JSON.stringify(requestData),
              ]
            : ["mcp"]),
        ],
        {
          encoding: "utf8",
          timeout: 10000,
          env: {
            ...process.env,
            REFERENCE_TEST_PYTHON: python,
            XDG_STATE_HOME: directory,
            FS_REFERENCE_LAYOUT_TRACE: tracePath,
          },
          input:
            transport === "mcp" ? JSON.stringify(request) + "\n" : undefined,
        }
      );
      assert.equal(result.error, undefined);
      assert.equal(result.status, 0, result.stderr);
      assert.equal(result.stderr, "");
      const value = JSON.parse(result.stdout) as unknown;
      let report: unknown = value;
      if (transport === "mcp") {
        assert.ok(
          value !== null && typeof value === "object" && "result" in value
        );
        const body = value.result;
        assert.ok(
          body !== null &&
            typeof body === "object" &&
            "structuredContent" in body
        );
        report = body.structuredContent;
      }
      const normalize = (value: unknown) =>
        JSON.parse(
          JSON.stringify(value).replaceAll(directory, "$ROOT")
        ) as unknown;
      assert.deepEqual(normalize(report), history.output);
      assert.deepEqual(
        normalize(
          JSON.parse(
            fs.readFileSync(
              path.join(directory, "layout", "report.json"),
              "utf8"
            )
          )
        ),
        history.output
      );
      assert.deepEqual(
        fs.readFileSync(path.join(directory, "source.ppm")),
        bytes
      );
      for (const [filename, expected] of Object.entries(history.artifacts))
        assert.equal(
          createHash("sha256")
            .update(fs.readFileSync(path.join(directory, "layout", filename)))
            .digest("hex"),
          expected
        );
      const trace = JSON.parse(fs.readFileSync(tracePath, "utf8")) as {
        exitCode: number;
        broker: unknown[];
        sdk: unknown[];
        network: unknown[];
        python: { name: string; argv: string[]; shell: boolean }[];
      };
      assert.equal(trace.exitCode, 0);
      assert.deepEqual(trace.broker, []);
      assert.deepEqual(trace.sdk, []);
      assert.deepEqual(trace.network, []);
      assert.ok(
        trace.python.some(
          (call) => call.name === "spawn" && call.argv[3] === "reference.layout"
        )
      );
      assert.equal(
        fs.existsSync(path.join(directory, "fusion-swarm-mcp", "queue")),
        false
      );
    }
  }
);
