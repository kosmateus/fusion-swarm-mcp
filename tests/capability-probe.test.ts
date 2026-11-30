import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import test from "node:test";
import type { BrokerPort, ExecuteRequest, JobView } from "../src/contracts";
import { capabilityInventory } from "../src/catalog/inventory";
import {
  executeCapabilityProbe,
  type BrokerSdkProbePort,
  type CapabilityProbeInvocation,
} from "../src/catalog/capability-probe";
import {
  capabilityProbeFromCli,
  isCapabilityProbeRoute,
} from "../src/cli/capabilities";
import { createLocalCoordinatorPort } from "../src/composition/coordinators";
import { createBrokerSdkProbePort } from "../src/cad/capability-probe";
import { loadPackagedCadMethodModules } from "../src/cad/compiler";
import { preparePinnedPython } from "../src/runtime/python";
import { createPythonAdmission } from "../src/python";
import { createMcpDispatcher } from "../src/mcp/dispatcher";
import { tools } from "../src/mcp/tools";

const ownedInvocation: CapabilityProbeInvocation = {
  data: { capabilityId: "camera.save" },
  doc: "Owned fixture",
  docId: "owned-creation",
};

const sdkCapability = capabilityInventory.find(
  ({ item }) =>
    item.kind === "operation" &&
    item.prerequisites.sdk !== "none" &&
    item.prerequisites.backend.includes("addin")
);
assert.ok(sdkCapability);

const packagedOperations = new Set(
  loadPackagedCadMethodModules().map(({ operation }) => operation)
);
const unregisteredSdkCapability = capabilityInventory.find(
  ({ item }) =>
    item.kind === "operation" &&
    item.prerequisites.sdk !== "none" &&
    item.prerequisites.backend.includes("addin") &&
    !packagedOperations.has(item.id)
);
assert.ok(unregisteredSdkCapability);

const expectedProbeCode = (capabilityId: string, registered: boolean) =>
  [
    "import adsk.core",
    "import json",
    `print(json.dumps({"capabilityId": ${JSON.stringify(capabilityId)}, "registered": ${registered ? "True" : "False"}, "build": adsk.core.Application.get().version}))`,
    "",
  ].join("\n");

const evidence = (
  request: Parameters<BrokerSdkProbePort["probe"]>[0],
  overrides: Record<string, unknown> = {}
) => ({
  capabilityId: request.capabilityId,
  status: "partial" as const,
  precision: "unknown" as const,
  coverage: "partial" as const,
  build: "Fusion fixture build",
  identity: "verified" as const,
  mutation: "none" as const,
  restoration: "not_applicable" as const,
  backend: "addin" as const,
  documentIdentity: request.document,
  source: "broker-sdk-probe" as const,
  requestId: "probe-request",
  sourceHash: "a".repeat(64),
  limitations: ["The operation was not executed; no geometry is validated."],
  ...overrides,
});

const fakeProbePort = (
  onProbe: (request: Parameters<BrokerSdkProbePort["probe"]>[0]) => void
): BrokerSdkProbePort => ({
  boundary: "fusion-swarm-mcp-broker",
  kind: "sdk-probe",
  probe: async (request) => {
    onProbe(request);
    return evidence(request);
  },
});

test("probe input requires one exact document identity and a registered-ID shape", async () => {
  let calls = 0;
  const factory = () => {
    calls++;
    return fakeProbePort(() => {});
  };
  for (const input of [
    { data: { capabilityId: "camera.save" }, doc: "Owned fixture" },
    { data: { capabilityId: "bad id" }, doc: "Owned fixture", docId: "id" },
    {
      data: { capabilityId: "camera.save", extra: true },
      doc: "Owned fixture",
      docId: "id",
    },
    {
      data: { capabilityId: "camera.save" },
      doc: "Owned fixture",
      docId: "two ids",
    },
  ])
    await assert.rejects(
      executeCapabilityProbe(capabilityInventory, input, factory)
    );
  assert.equal(calls, 0);
});

test("unregistered IDs and catalog entries without SDK never construct or call the broker port", async () => {
  let factoryCalls = 0;
  let probeCalls = 0;
  const factory = () => {
    factoryCalls++;
    return fakeProbePort(() => {
      probeCalls++;
    });
  };

  const missing = await executeCapabilityProbe(
    capabilityInventory,
    {
      ...ownedInvocation,
      data: { capabilityId: "not.registered" },
    },
    factory
  );
  assert.equal(missing.status, "missing");
  assert.equal(missing.success, false);

  const unsupported = await executeCapabilityProbe(
    capabilityInventory,
    {
      ...ownedInvocation,
      data: { capabilityId: "capabilities.inspect" },
    },
    factory
  );
  assert.equal(unsupported.status, "unsupported");
  assert.equal(unsupported.success, false);
  assert.equal(factoryCalls, 0);
  assert.equal(probeCalls, 0);
});

test("registered SDK probes use the explicit broker port and remain non-passing", async () => {
  let calls = 0;
  const result = await executeCapabilityProbe(
    capabilityInventory,
    { ...ownedInvocation, data: { capabilityId: sdkCapability.item.id } },
    () =>
      fakeProbePort((request) => {
        calls++;
        assert.deepEqual(request, {
          capabilityId: sdkCapability.item.id,
          backend: "addin",
          document: { name: "Owned fixture", docId: "owned-creation" },
        });
      })
  );
  assert.equal(calls, 1);
  assert.equal(result.success, false);
  assert.equal(result.status, "partial");
  assert.equal(result.result.source, "broker-sdk-probe");
  assert.equal(result.result.identity, "verified");
  assert.equal(result.result.backend, "addin");
});

test("probe refuses direct or mismatched SDK-port evidence", async () => {
  const noPort = await executeCapabilityProbe(capabilityInventory, {
    ...ownedInvocation,
    data: { capabilityId: sdkCapability.item.id },
  }).catch((error: unknown) => error);
  assert.ok(noPort instanceof Error);
  assert.match(noPort.message, /explicit broker SDK probe port/);

  const mismatched = await executeCapabilityProbe(
    capabilityInventory,
    { ...ownedInvocation, data: { capabilityId: sdkCapability.item.id } },
    () => ({
      ...fakeProbePort(() => {}),
      probe: async (request) =>
        evidence(request, { capabilityId: "other.operation" }),
    })
  ).catch((error: unknown) => error);
  assert.ok(mismatched instanceof Error);
  assert.match(mismatched.message, /invalid or mismatched evidence/);
});

test("public probe CLI parsing accepts only its documented route and pin flags", () => {
  assert.equal(
    isCapabilityProbeRoute(["capabilities", "probe", "--data", "{}"]),
    true
  );
  assert.equal(
    isCapabilityProbeRoute(["cad", "capabilities", "probe", "--data", "{}"]),
    true
  );
  assert.equal(isCapabilityProbeRoute(["capabilities", "inspect"]), false);

  assert.deepEqual(
    capabilityProbeFromCli([
      "capabilities",
      "probe",
      "--data",
      '{"capabilityId":"camera.save"}',
      "--doc",
      "Owned fixture",
      "--doc-id",
      "owned-creation",
      "--json",
    ]),
    { invocation: ownedInvocation }
  );
  assert.deepEqual(
    capabilityProbeFromCli([
      "capabilities",
      "probe",
      "--data",
      '{"capabilityId":"camera.save"}',
      "--doc",
      "Owned fixture",
      "--doc-file-id",
      "cloud-file",
    ]),
    {
      invocation: {
        data: { capabilityId: "camera.save" },
        doc: "Owned fixture",
        docFileId: "cloud-file",
      },
    }
  );
  assert.deepEqual(
    capabilityProbeFromCli([
      "capabilities",
      "probe",
      "--data",
      '{"capabilityId":"camera.save"}',
      "--doc",
      "--directory",
      "--doc-id",
      "owned-creation",
      "--directory",
      "/tmp/queue",
    ]),
    {
      invocation: { ...ownedInvocation, doc: "--directory" },
      directory: "/tmp/queue",
    }
  );
  for (const tail of [
    ["--data"],
    ["--doc", "Owned fixture"],
    ["--doc", "Owned fixture", "--doc-id", "missing-data"],
    ["--data", '{"capabilityId":"camera.save"}', "--doc-id", "no-name"],
    [
      "--data",
      '{"capabilityId":"camera.save"}',
      "--doc",
      "Owned fixture",
      "--doc-id",
      "creation",
      "--doc-id",
      "duplicate",
    ],
    [
      "--data",
      '{"capabilityId":"camera.save"}',
      "--doc",
      "Owned fixture",
      "--doc-id",
      "creation",
      "--preview",
    ],
  ])
    assert.throws(() =>
      capabilityProbeFromCli(["capabilities", "probe", ...tail])
    );
});

test("probe tool is public and MCP missing/unsupported cases dispatch neither port nor broker", async () => {
  const tool = tools.find(
    (candidate) => candidate.name === "fmcad_cad_capabilities_probe"
  );
  assert.ok(tool);
  assert.deepEqual(tool.inputSchema.required, ["data", "doc"]);
  assert.deepEqual(tool.inputSchema.anyOf, [
    { required: ["docId"] },
    { required: ["docFileId"] },
  ]);

  let brokerCalls = 0;
  let factoryCalls = 0;
  const forbidden = async (): Promise<never> => {
    brokerCalls++;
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
    "owned-capability-probe-test",
    createLocalCoordinatorPort(),
    undefined,
    {
      createCapabilityProbePort: () => {
        factoryCalls++;
        return fakeProbePort(() => {});
      },
    }
  );

  for (const capabilityId of ["not.registered", "capabilities.inspect"]) {
    const response = await dispatch({
      jsonrpc: "2.0",
      id: 1,
      method: "tools/call",
      params: {
        name: tool.name,
        arguments: {
          data: { capabilityId },
          doc: "Owned fixture",
          docId: "owned-creation",
        },
      },
    });
    assert.ok(response && "result" in response);
    const toolResponse = response.result as {
      isError?: boolean;
      structuredContent: { status: string };
    };
    assert.equal(toolResponse.isError, true);
    assert.equal(
      toolResponse.structuredContent.status,
      capabilityId === "not.registered" ? "missing" : "unsupported"
    );
  }
  assert.equal(factoryCalls, 0);
  assert.equal(brokerCalls, 0);
});

test("public MCP probe submits one exact file pin through the ADDIN broker path", async () => {
  let submitted: ExecuteRequest | undefined;
  const broker: BrokerPort = {
    submit: async (_clientId, request) => {
      submitted = request;
      return {
        id: "public-probe-job",
        requestId: request.requestId,
        state: "succeeded",
        sourceHash: createHash("sha256").update(request.code).digest("hex"),
        result: {
          stdout: `${JSON.stringify({
            capabilityId: "camera.save",
            registered: true,
            build: "Fusion fixture build",
          })}\n`,
          stderr: "",
          returnValue: null,
        },
      };
    },
    get: async () =>
      assert.fail("Completed probe must not be replayed/read again"),
    cancel: async () => assert.fail("Probe must never be cancelled"),
    status: async () => assert.fail("Probe does not inspect queue status"),
    control: async () => assert.fail("Probe does not control the queue"),
  };
  const tool = tools.find(
    (candidate) => candidate.name === "fmcad_cad_capabilities_probe"
  );
  assert.ok(tool);
  const dispatch = createMcpDispatcher(
    broker,
    "owned-public-probe-client",
    createLocalCoordinatorPort(),
    undefined,
    {
      createCapabilityProbePort: (invocation) =>
        createBrokerSdkProbePort(
          broker,
          "owned-public-probe-client",
          invocation
        ),
    }
  );
  const response = await dispatch({
    jsonrpc: "2.0",
    id: 7,
    method: "tools/call",
    params: {
      name: tool.name,
      arguments: {
        data: { capabilityId: "camera.save" },
        doc: "Owned fixture",
        docFileId: "owned-cloud-file",
      },
    },
  });
  assert.ok(response && "result" in response);
  const toolResult = response.result as {
    isError?: boolean;
    structuredContent: {
      status: string;
      result: {
        backend: string;
        identity: string;
        requestId: string;
        sourceHash: string;
      };
    };
  };
  assert.equal(toolResult.isError, true);
  assert.equal(toolResult.structuredContent.status, "partial");
  assert.equal(toolResult.structuredContent.result.backend, "addin");
  assert.equal(toolResult.structuredContent.result.identity, "verified");
  assert.equal(
    toolResult.structuredContent.result.requestId,
    submitted!.requestId
  );
  assert.equal(
    toolResult.structuredContent.result.sourceHash,
    createHash("sha256").update(submitted!.code).digest("hex")
  );
  assert.equal(submitted!.activateDocument, false);
  assert.equal(submitted!.resultMode, "none");
  assert.equal(submitted!.code, expectedProbeCode("camera.save", true));
  assert.deepEqual(submitted!.document, {
    name: "Owned fixture",
    fileId: "owned-cloud-file",
  });
});

test("broker probe port submits once, verifies source and exact target, and returns only partial evidence", async () => {
  const calls: { submits: ExecuteRequest[]; gets: string[] } = {
    submits: [],
    gets: [],
  };
  let job: JobView | undefined;
  const broker: BrokerPort = {
    submit: async (clientId, request) => {
      assert.equal(clientId, "owned-probe-client");
      calls.submits.push(request);
      job = {
        id: "probe-job",
        requestId: request.requestId,
        state: "succeeded",
        sourceHash: createHash("sha256").update(request.code).digest("hex"),
        result: {
          stdout: `${JSON.stringify({
            capabilityId: "camera.save",
            registered: true,
            build: "Fusion fixture build",
          })}\n`,
          stderr: "",
          returnValue: null,
        },
      };
      return job;
    },
    get: async (clientId, requestId) => {
      assert.equal(clientId, "owned-probe-client");
      calls.gets.push(requestId);
      return job!;
    },
    cancel: async () => {
      assert.fail("Probe must never cancel or replay execution");
    },
    status: async () => {
      assert.fail("Probe does not read queue status");
    },
    control: async () => {
      assert.fail("Probe does not control the queue");
    },
  };
  const port = createBrokerSdkProbePort(
    broker,
    "owned-probe-client",
    ownedInvocation
  );
  const result = await port.probe({
    capabilityId: "camera.save",
    backend: "addin",
    document: { name: "Owned fixture", docId: "owned-creation" },
  });
  assert.equal(calls.submits.length, 1);
  assert.equal(calls.gets.length, 0);
  assert.equal(calls.submits[0]!.activateDocument, false);
  assert.equal(calls.submits[0]!.resultMode, "none");
  assert.deepEqual(calls.submits[0]!.document, {
    name: "Owned fixture",
    creationId: "owned-creation",
  });
  assert.equal(calls.submits[0]!.code, expectedProbeCode("camera.save", true));
  assert.doesNotMatch(calls.submits[0]!.code, /_mcp_result/);
  assert.equal(result.status, "partial");
  assert.equal(result.identity, "verified");
  assert.equal(result.requestId, calls.submits[0]!.requestId);
  assert.equal(result.sourceHash, job!.sourceHash);

  const nativePython = preparePinnedPython(
    calls.submits[0]!.code,
    calls.submits[0]!.document,
    calls.submits[0]!.resultMode,
    calls.submits[0]!.activateDocument
  );
  assert.doesNotMatch(
    nativePython.code,
    /_swarm_scope|str\(_swarm_scope|\.get\("_mcp_result"\)/
  );
  assert.match(nativePython.code, /"returnValue": None/);
  assert.doesNotMatch(nativePython.code, /_swarm_document\.activate\(\)/);
  assert.doesNotMatch(nativePython.code, /CAD_HANDLERS|adsk\.fusion|geometry/);
  assert.match(nativePython.code, /_swarm_document\.creationId/);
  const admission = createPythonAdmission({
    typingRoot: path.resolve(process.cwd(), "runtime/python/typing"),
  });
  await admission.check(admission.prepare(nativePython.code));
});

test("catalogued SDK probes emit the minimum false-registration variant", async () => {
  let submitted: ExecuteRequest | undefined;
  const capabilityId = unregisteredSdkCapability.item.id;
  const broker: BrokerPort = {
    submit: async (_clientId, request) => {
      submitted = request;
      return {
        id: "unregistered-probe-job",
        requestId: request.requestId,
        state: "succeeded",
        sourceHash: createHash("sha256").update(request.code).digest("hex"),
        result: {
          stdout: `${JSON.stringify({
            capabilityId,
            registered: false,
            build: "Fusion fixture build",
          })}\n`,
          stderr: "",
          returnValue: null,
        },
      };
    },
    get: async () => assert.fail("Completed probe must not be read again"),
    cancel: async () => assert.fail("Probe must never be cancelled"),
    status: async () => assert.fail("Probe does not inspect queue status"),
    control: async () => assert.fail("Probe does not control the queue"),
  };
  const invocation: CapabilityProbeInvocation = {
    data: { capabilityId },
    doc: "Owned fixture",
    docId: "owned-creation",
  };
  const port = createBrokerSdkProbePort(
    broker,
    "owned-probe-client",
    invocation
  );
  const result = await port.probe({
    capabilityId,
    backend: "addin",
    document: { name: "Owned fixture", docId: "owned-creation" },
  });
  assert.equal(result.status, "unsupported");
  assert.equal(result.identity, "verified");
  assert.equal(submitted!.activateDocument, false);
  assert.equal(submitted!.resultMode, "none");
  assert.equal(submitted!.code, expectedProbeCode(capabilityId, false));

  const nativePython = preparePinnedPython(
    submitted!.code,
    submitted!.document,
    submitted!.resultMode,
    submitted!.activateDocument
  );
  assert.doesNotMatch(
    nativePython.code,
    /_probe_app|_swarm_document\.activate\(\)|_swarm_scope|str\(_swarm_scope/
  );
  assert.match(nativePython.code, /"returnValue": None/);
  const admission = createPythonAdmission({
    typingRoot: path.resolve(process.cwd(), "runtime/python/typing"),
  });
  await admission.check(admission.prepare(nativePython.code));
});

test("unknown broker outcome is not replayed and file-ID-only uses the exact supported pin", async () => {
  let submits = 0;
  let gets = 0;
  const submitted: ExecuteRequest[] = [];
  const broker: BrokerPort = {
    submit: async (_clientId, request) => {
      submits++;
      submitted.push(request);
      return {
        id: "unknown-job",
        requestId: request.requestId,
        state: "needs_reconciliation",
        sourceHash: createHash("sha256").update(request.code).digest("hex"),
      };
    },
    get: async () => {
      gets++;
      assert.fail("Unknown is returned without polling or replay");
    },
    cancel: async () => {
      assert.fail("Unknown probe is never cancelled");
    },
    status: async () => {
      assert.fail("Probe does not inspect queue status");
    },
    control: async () => {
      assert.fail("Probe does not control the queue");
    },
  };
  const port = createBrokerSdkProbePort(
    broker,
    "owned-probe-client",
    ownedInvocation
  );
  const request = {
    capabilityId: "camera.save",
    backend: "addin" as const,
    document: { name: "Owned fixture", docId: "owned-creation" },
  };
  const unknown = await port.probe(request);
  assert.equal(unknown.status, "unknown");
  assert.equal(unknown.identity, "unknown");
  assert.equal(submits, 1);
  assert.equal(gets, 0);

  const fileOnlyInvocation: CapabilityProbeInvocation = {
    data: { capabilityId: "camera.save" },
    doc: "Owned fixture",
    docFileId: "cloud-file",
  };
  const fileOnlyPort = createBrokerSdkProbePort(
    broker,
    "owned-probe-client",
    fileOnlyInvocation
  );
  const fileOnly = await fileOnlyPort.probe({
    capabilityId: "camera.save",
    backend: "addin",
    document: { name: "Owned fixture", docFileId: "cloud-file" },
  });
  assert.equal(fileOnly.status, "unknown");
  assert.equal(fileOnly.requestId, submitted[1]!.requestId);
  assert.equal(submits, 2);
  assert.equal(gets, 0);
  assert.deepEqual(submitted[1]!.document, {
    name: "Owned fixture",
    fileId: "cloud-file",
  });
  assert.equal(submitted[1]!.code, expectedProbeCode("camera.save", true));

  const nativePython = preparePinnedPython(
    submitted[1]!.code,
    submitted[1]!.document,
    submitted[1]!.resultMode,
    submitted[1]!.activateDocument
  );
  assert.doesNotMatch(nativePython.code, /_swarm_document\.activate\(\)/);
  assert.match(nativePython.code, /DOCUMENT_FILE_MISMATCH/);
  assert.match(
    nativePython.code,
    /_swarm_document\.creationId != _swarm_resolved_creation_id/
  );
  assert.match(nativePython.code, /"cloud-file"/);
  assert.doesNotMatch(nativePython.code, /owned-creation/);
  const admission = createPythonAdmission({
    typingRoot: path.resolve(process.cwd(), "runtime/python/typing"),
  });
  await admission.check(admission.prepare(nativePython.code));
});

test("queued probe reads the accepted job to a terminal result without submitting again", async () => {
  let submits = 0;
  let gets = 0;
  let job: JobView | undefined;
  const broker: BrokerPort = {
    submit: async (_clientId, request) => {
      submits++;
      job = {
        id: "queued-probe",
        requestId: request.requestId,
        state: "queued",
        sourceHash: createHash("sha256").update(request.code).digest("hex"),
      };
      return job;
    },
    get: async (_clientId, requestId) => {
      gets++;
      assert.equal(requestId, job!.requestId);
      job = {
        ...job!,
        state: "succeeded",
        result: {
          stdout: `${JSON.stringify({
            capabilityId: "camera.save",
            registered: true,
            build: "Fusion fixture build",
          })}\n`,
          stderr: "",
          returnValue: null,
        },
      };
      return job;
    },
    cancel: async () => {
      assert.fail("Probe must never cancel an accepted job");
    },
    status: async () => {
      assert.fail("Probe does not read queue status");
    },
    control: async () => {
      assert.fail("Probe does not control the queue");
    },
  };
  const port = createBrokerSdkProbePort(
    broker,
    "owned-probe-client",
    ownedInvocation
  );
  const result = await port.probe({
    capabilityId: "camera.save",
    backend: "addin",
    document: { name: "Owned fixture", docId: "owned-creation" },
  });
  assert.equal(submits, 1);
  assert.equal(gets, 1);
  assert.equal(result.status, "partial");
  assert.equal(result.identity, "verified");
});

test("public CLI reports missing/unsupported without connecting or creating the broker directory", () => {
  const parent = fs.mkdtempSync(
    path.join(os.tmpdir(), "swarm-capability-probe-test-")
  );
  try {
    for (const [capabilityId, expected] of [
      ["not.registered", "missing"],
      ["capabilities.inspect", "unsupported"],
    ] as const) {
      const directory = path.join(parent, capabilityId.replaceAll(".", "-"));
      const globalDirectory =
        capabilityId === "not.registered" ? [] : ["--directory", directory];
      const routeDirectory =
        capabilityId === "not.registered" ? ["--directory", directory] : [];
      const child = spawnSync(
        process.execPath,
        [
          path.resolve("dist/cli/index.js"),
          ...globalDirectory,
          "capabilities",
          "probe",
          "--data",
          JSON.stringify({ capabilityId }),
          "--doc",
          "Owned fixture",
          "--doc-id",
          "owned-creation",
          ...routeDirectory,
          "--json",
        ],
        { encoding: "utf8", timeout: 15_000 }
      );
      assert.equal(child.status, 1, child.stderr);
      assert.equal(child.stderr, "");
      assert.equal(JSON.parse(child.stdout).status, expected);
      assert.equal(fs.existsSync(directory), false);
    }
  } finally {
    fs.rmSync(parent, { recursive: true });
  }
});

test("public probe treats --directory as a document name when parsing route options", () => {
  const parent = fs.mkdtempSync(
    path.join(os.tmpdir(), "swarm-capability-probe-directory-name-")
  );
  try {
    const directory = path.join(parent, "queue");
    const child = spawnSync(
      process.execPath,
      [
        path.resolve("dist/cli/index.js"),
        "capabilities",
        "probe",
        "--data",
        JSON.stringify({ capabilityId: "capabilities.inspect" }),
        "--doc",
        "--directory",
        "--doc-id",
        "owned-creation",
        "--directory",
        directory,
        "--json",
      ],
      { encoding: "utf8", timeout: 15_000 }
    );
    assert.equal(child.status, 1, child.stderr);
    assert.equal(child.stderr, "");
    assert.equal(JSON.parse(child.stdout).status, "unsupported");
    assert.equal(fs.existsSync(directory), false);
  } finally {
    fs.rmSync(parent, { recursive: true });
  }
});
