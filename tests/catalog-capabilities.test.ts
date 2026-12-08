import assert from "node:assert/strict";
import test from "node:test";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import os from "node:os";
import { spawnSync } from "node:child_process";
import { capabilityInventory } from "../src/catalog/inventory";
import { executeCapabilityInspection } from "../src/catalog/inspect";
import {
  capabilityRequestFromCli,
  inspectFromCli,
} from "../src/cli/capabilities";
import { createLocalCoordinatorPort } from "../src/composition/coordinators";
import { createMcpDispatcher } from "../src/mcp/dispatcher";
import {
  inspectCapabilities,
  type CapabilityEntry,
} from "../src/catalog/capabilities";

const entry = (
  id: string,
  searchText: string,
  kind: "operation" | "helper" = "operation"
): CapabilityEntry => {
  return {
    searchText,
    example: kind === "operation" ? { query: id } : null,
    item: {
      id,
      kind,
      method: id.replaceAll(".", " "),
      summary: id,
      implementation:
        kind === "operation" ? "catalog-declared" : "cad-v1-helper",
      service: "local:capabilities",
      prerequisites: {
        backend: ["local"],
        sdk: "none",
        cloud: "none",
        requiredInputs: [],
        build: { contractVersion: 1, nativeCompatibility: "unknown" },
        identity: {
          documentRequired: false,
          targetInspected: false,
          pinning: "operation-specific",
        },
      },
      mutation: {
        readOnlyRequested: true,
        readOnlyEnforced: false,
        possible: "none",
        restoration: "not-applicable",
      },
      evidence: {
        status: "unknown",
        precision: "unknown",
        coverage: "unknown",
        sdkProbe: "not-run",
      },
      limitations: ["Catalog registration is not live SDK evidence."],
    },
  };
};

const entries = [
  entry("z.both", "camera motion"),
  entry("b.camera", "camera"),
  entry("a.motion", "motion"),
  entry("helper.emit", "output", "helper"),
];

test("capability search ranks any-token matches then sorts exact IDs", () => {
  const result = inspectCapabilities(entries, { query: "camera motion" });
  assert.deepEqual(
    result.items.map(({ id }) => id),
    ["z.both", "a.motion", "b.camera"]
  );
  assert.equal(result.totalMatches, 3);
  assert.equal(result.nextOffset, null);
});

test("capability pagination and helper cookbook preserve historical behavior", () => {
  const first = inspectCapabilities(entries, { limit: 2 });
  assert.deepEqual(
    first.items.map(({ id }) => id),
    ["a.motion", "b.camera"]
  );
  assert.equal(first.nextOffset, 2);
  const last = inspectCapabilities(entries, { limit: 2, offset: 2 });
  assert.deepEqual(
    last.items.map(({ id }) => id),
    ["helper.emit", "z.both"]
  );
  assert.deepEqual(
    last.cookbook.map(({ capabilityId }) => capabilityId),
    ["z.both"]
  );
  assert.equal(last.nextOffset, null);
  assert.deepEqual(inspectCapabilities(entries, { offset: 100 }).items, []);
  assert.equal(first.query, null);
  assert.equal(first.items[0]?.evidence.sdkProbe, "not-run");
  assert.equal(first.items[0]?.prerequisites.identity.targetInspected, false);
});

test("capability search normalizes accents but not punctuation-only queries", () => {
  const values = [entry("owned", "éclair КАМЕРА")];
  assert.equal(
    inspectCapabilities(values, { query: " ÉCLAIR " }).items[0]?.id,
    "owned"
  );
  assert.equal(
    inspectCapabilities(values, { query: "камера" }).totalMatches,
    1
  );
  assert.equal(inspectCapabilities(values, { query: "!!!" }).totalMatches, 0);
  assert.equal(inspectCapabilities(values, { query: "  " }).totalMatches, 1);
  assert.equal(
    inspectCapabilities(values, { query: "😀".repeat(256) }).totalMatches,
    0
  );
});

test("capability input validation rejects invalid and explicitly undefined values", () => {
  for (const input of [
    null,
    [],
    "",
    1,
    { query: undefined },
    { query: null },
    { query: "\u0080" },
    { query: "x".repeat(257) },
    { limit: undefined },
    { limit: 0 },
    { limit: 101 },
    { limit: 1.5 },
    { limit: "2" },
    { offset: undefined },
    { offset: -1 },
    { offset: 1_000_001 },
    { offset: NaN },
    { doc: "unrequested" },
  ])
    assert.throws(() => inspectCapabilities(entries, input));
});

test("complete migrated inventory reproduces frozen historical responses", async () => {
  const history = JSON.parse(
    fs.readFileSync(
      path.resolve("tests/fixtures/capabilities-history.json"),
      "utf8"
    )
  );
  const historicalInventory = capabilityInventory.filter(
    ({ item }) => item.id !== "measure.curvature-samples"
  );
  assert.equal(
    crypto
      .createHash("sha256")
      .update(JSON.stringify(historicalInventory))
      .digest("hex"),
    history.provenance.inventorySha256
  );
  assert.equal(
    historicalInventory.filter(({ item }) => item.kind === "operation").length,
    320
  );
  assert.equal(
    historicalInventory.filter(({ item }) => item.kind === "helper").length,
    25
  );
  for (const { input, expected } of history.cases) {
    const expectedWithCurrentMethod =
      input.query === undefined
        ? { ...expected, totalMatches: expected.totalMatches + 1 }
        : expected;
    assert.deepEqual(
      executeCapabilityInspection({ data: input }),
      expectedWithCurrentMethod
    );
    const args = [
      "capabilities",
      "inspect",
      "--data",
      JSON.stringify(input),
      "--json",
    ];
    assert.deepEqual(capabilityRequestFromCli(args), {
      operationId: "capabilities.inspect",
      input: { data: input },
    });
    assert.deepEqual(
      await inspectFromCli(args, createLocalCoordinatorPort()),
      expectedWithCurrentMethod
    );
  }
});

test("actual catalog retains independent representative declarations and limitations", () => {
  const search = (query: string) =>
    executeCapabilityInspection({ data: { query, limit: 100 } });
  const inspect = search("capabilities.inspect").items.find(
    ({ id }) => id === "capabilities.inspect"
  );
  assert.ok(inspect);
  assert.equal(inspect.service, "local:capabilities");
  assert.equal(inspect.prerequisites.sdk, "none");
  assert.equal(inspect.prerequisites.identity.documentRequired, false);
  assert.equal(inspect.mutation.possible, "none");
  assert.match(inspect.limitations.join("\n"), /not proof/);
  assert.ok(
    search("param.dependencies").items.some(
      ({ id }) => id === "param.dependencies"
    )
  );
  assert.ok(search("helper.emit").items.some(({ id }) => id === "helper.emit"));
  const curvatureSamples = search("measure.curvature-samples").items.find(
    ({ id }) => id === "measure.curvature-samples"
  );
  assert.ok(curvatureSamples);
  assert.equal(curvatureSamples.service, "python:measure.curvature-samples");
  assert.deepEqual(curvatureSamples.prerequisites.requiredInputs, [
    "source",
    "samples",
  ]);
  assert.match(curvatureSamples.limitations.join("\n"), /samples only/);
  assert.ok(
    search("camera.restore").items.some(({ id }) => id === "camera.restore")
  );
});

test("MCP actual inspection and validation never touch any broker method", async () => {
  let calls = 0;
  const forbidden = async (): Promise<never> => {
    calls++;
    throw new Error("Unexpected broker dispatch");
  };
  const dispatch = createMcpDispatcher(
    {
      submit: forbidden,
      get: forbidden,
      cancel: forbidden,
      status: forbidden,
      control: forbidden,
    },
    "owned-capability-test",
    createLocalCoordinatorPort()
  );
  const data = { query: "interference", limit: 10 };
  const result = await dispatch({
    jsonrpc: "2.0",
    id: 1,
    method: "tools/call",
    params: {
      name: "fmcad_cad_capabilities_inspect",
      arguments: { data },
    },
  });
  assert.ok(result && "result" in result);
  assert.deepEqual(result.result, {
    content: [
      {
        type: "text",
        text: JSON.stringify(executeCapabilityInspection({ data })),
      },
    ],
    structuredContent: executeCapabilityInspection({ data }),
  });
  for (const args of [
    {},
    { data: { limit: 0 } },
    { data: {}, docId: "not-pinned" },
    { data: {}, purpose: "\n" },
    { data: {}, preview: "true" },
    { data: {}, code: "unused" },
  ]) {
    const invalid = await dispatch({
      jsonrpc: "2.0",
      id: 2,
      method: "tools/call",
      params: { name: "fmcad_cad_capabilities_inspect", arguments: args },
    });
    assert.ok(invalid && "error" in invalid);
    assert.equal(invalid.error.code, -32602);
  }
  assert.equal(calls, 0);
});

test("CLI public inspection succeeds without creating its broker directory", () => {
  const parent = fs.mkdtempSync(path.join(os.tmpdir(), "swarm-catalog-test-"));
  const directory = path.join(parent, "never-start");
  try {
    const child = spawnSync(
      process.execPath,
      [
        path.resolve("dist/cli/index.js"),
        "capabilities",
        "inspect",
        "--data",
        '{"query":"capabilities.inspect","limit":5}',
        "--json",
        "--directory",
        directory,
      ],
      { encoding: "utf8", timeout: 15_000 }
    );
    assert.equal(child.status, 0, child.stderr);
    assert.equal(child.stderr, "");
    assert.deepEqual(
      JSON.parse(child.stdout),
      executeCapabilityInspection({
        data: { query: "capabilities.inspect", limit: 5 },
      })
    );
    assert.equal(fs.existsSync(directory), false);

    const coordinator = spawnSync(
      process.execPath,
      [
        path.resolve("dist/cli/index.js"),
        "coordinator",
        "capabilities.inspect",
        "--input",
        '{"data":{"query":"capabilities.inspect","limit":5}}',
        "--directory",
        directory,
      ],
      { encoding: "utf8", timeout: 15_000 }
    );
    assert.equal(coordinator.status, 0, coordinator.stderr);
    assert.equal(coordinator.stderr, "");
    assert.deepEqual(
      JSON.parse(coordinator.stdout),
      executeCapabilityInspection({
        data: { query: "capabilities.inspect", limit: 5 },
      })
    );
    assert.equal(fs.existsSync(directory), false);
  } finally {
    fs.rmSync(parent, { recursive: true });
  }
});

test("CLI compatibility route and metadata preserve local search semantics", async () => {
  const expected = executeCapabilityInspection({ data: { limit: 1 } });
  const args = [
    "cad",
    "capabilities",
    "inspect",
    "--data",
    '{"limit":1}',
    "--doc",
    "Unopened document",
    "--doc-id",
    "unopened-identity",
    "--component",
    "unresolved-component",
    "--project-id",
    "unopened-project",
    "--purpose",
    "Catalog lookup only",
    "--preview",
    "--json",
  ];
  const request = capabilityRequestFromCli(args);
  assert.ok(request);
  assert.equal(request.operationId, "capabilities.inspect");
  assert.deepEqual(request.input, {
    data: { limit: 1 },
    doc: "Unopened document",
    docId: "unopened-identity",
    component: "unresolved-component",
    projectId: "unopened-project",
    purpose: "Catalog lookup only",
    preview: true,
  });
  assert.deepEqual(
    await inspectFromCli(args, createLocalCoordinatorPort()),
    expected
  );
  for (const tail of [
    ["--data"],
    ["--limit", "1"],
    ["--json", "--json"],
    ["--data", "{}", "--data", "{}"],
    ["--data", "not-json"],
  ])
    assert.throws(() =>
      capabilityRequestFromCli(["capabilities", "inspect", ...tail])
    );
  for (const tail of [
    ["--data", "{}", "--doc-id", "without-document"],
    ["--data", "{}", "--doc", "Owned", "--doc-id", "has whitespace"],
  ])
    await assert.rejects(
      inspectFromCli(
        ["capabilities", "inspect", ...tail],
        createLocalCoordinatorPort()
      ),
      TypeError
    );
});

test("CLI does not confuse a printable purpose value with its directory option", () => {
  const parent = fs.mkdtempSync(path.join(os.tmpdir(), "swarm-purpose-test-"));
  const directory = path.join(parent, "never-start");
  try {
    for (const args of [
      [
        "capabilities",
        "inspect",
        "--data",
        '{"limit":1}',
        "--purpose",
        "--directory",
        "--directory",
        directory,
      ],
      [
        "--directory",
        directory,
        "capabilities",
        "inspect",
        "--data",
        '{"limit":1}',
        "--purpose",
        "--directory",
      ],
      [
        "capabilities",
        "inspect",
        "--data",
        '{"limit":1}',
        "--purpose",
        "--help",
        "--directory",
        directory,
      ],
      [
        "--directory",
        directory,
        "capabilities",
        "inspect",
        "--data",
        '{"limit":1}',
        "--purpose",
        "--help",
      ],
      [
        "capabilities",
        "inspect",
        "--data",
        '{"limit":1}',
        "--purpose",
        "-h",
        "--directory",
        directory,
      ],
    ]) {
      const child = spawnSync(
        process.execPath,
        [path.resolve("dist/cli/index.js"), ...args],
        { encoding: "utf8", timeout: 15_000 }
      );
      assert.equal(child.status, 0, child.stderr);
      assert.deepEqual(
        JSON.parse(child.stdout),
        executeCapabilityInspection({ data: { limit: 1 } })
      );
      assert.equal(fs.existsSync(directory), false);
    }
    const help = spawnSync(
      process.execPath,
      [
        path.resolve("dist/cli/index.js"),
        "--directory",
        directory,
        "capabilities",
        "inspect",
        "--help",
      ],
      { encoding: "utf8", timeout: 15_000 }
    );
    assert.equal(help.status, 0, help.stderr);
    assert.match(help.stdout, /Usage: fs-cli/);
    assert.equal(fs.existsSync(directory), false);
  } finally {
    fs.rmSync(parent, { recursive: true });
  }
});
