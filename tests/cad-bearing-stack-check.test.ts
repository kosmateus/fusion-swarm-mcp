import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { createCadRuntime, loadPackagedCadMethodModules } from "../src/cad";
import { createCadAdmissionContext } from "../src/cad/admission-context";
import { cadMethod } from "../src/cad/methods/bearing-stack-check";
import type {
  DocumentPin,
  ExecuteRequest,
  JobView,
  JsonValue,
  OperationRequest,
} from "../src/contracts";
import { decodeBrokerIpcRequest } from "../src/ipc/protocol";
import { createNativeMcpClient } from "../src/native/mcp-client";
import { createPythonAdmission } from "../src/python";
import { preparePinnedPython } from "../src/runtime/python";
import {
  createCallerIpcCapture,
  createWireCapture,
} from "../src/runtime/wire-capture";
import type { Response, Server } from "../src/transport/contracts";

const sourceRoot = path.resolve(__dirname, "../..");
const document: DocumentPin = {
  name: "Bearing stack fixture",
  creationId: "bearing-stack-owned",
};
const input = {
  schemaVersion: 1,
  frame: "component",
  rings: {
    inner: { bore: "10 mm" },
    outer: { od: "26 mm" },
  },
  journal: "10 mm",
  seat: "26 mm",
  shaftClearance: "0.005 mm",
  housingClearance: "0.0 mm",
  shoulder: { inner: true },
  arrangement: "fixed-floating",
} satisfies JsonValue;
const runtime = createCadRuntime({
  sourceRoot,
  methods: [cadMethod],
  detachTypeCheckSources: true,
});
const admission = createPythonAdmission({
  typingRoot: path.resolve(sourceRoot, "runtime/python/typing"),
});
const sha256 = (value: string | Buffer): string =>
  createHash("sha256").update(value).digest("hex");
interface MetricBytes {
  utf8Bytes: number;
  sha256: string;
}

interface PayloadMetric {
  id: string;
  input: MetricBytes;
  preparedCaller: MetricBytes;
  native: MetricBytes;
  admission: MetricBytes;
  typeCheckPrelude: MetricBytes;
  sourceHash: string;
  submittedSourceHash: string;
  nativeSourceHash: string;
  nativeWireHash: string;
  admissionOutcome: "pass";
  timingsMs: Record<string, number>;
}

const payloadMetrics = JSON.parse(
  fs.readFileSync(
    path.resolve(
      sourceRoot,
      "tests/fixtures/bearing-stack-check/payload-metrics.json"
    ),
    "utf8"
  )
) as {
  sourceHead: string;
  sourceBranch: string;
  nodeVersion: string;
  pythonExecutable: string;
  measurementPath: string;
  timingMethod: string;
  transportSent: boolean;
  rpcClaim: string;
  sourceInputs: Record<string, MetricBytes>;
  cases: PayloadMetric[];
};

const assertPayloadMetrics = (
  id: string,
  data: JsonValue,
  prepared: {
    request: { code: string };
    sourceHash: string;
    typeCheckPrelude?: string;
  },
  native: {
    code: string;
    admissionCode: string;
    sourceHash: string;
    wireHash: string;
  }
): void => {
  const metric = payloadMetrics.cases.find((candidate) => candidate.id === id);
  assert.ok(metric, `missing pinned payload metrics for ${id}`);
  const inputBytes = Buffer.from(JSON.stringify(data), "utf8");
  const assertBytes = (text: string, expected: MetricBytes) => {
    assert.equal(Buffer.byteLength(text, "utf8"), expected.utf8Bytes);
    assert.equal(sha256(Buffer.from(text, "utf8")), expected.sha256);
  };
  assertBytes(inputBytes.toString("utf8"), metric.input);
  assertBytes(prepared.request.code, metric.preparedCaller);
  assertBytes(native.code, metric.native);
  assertBytes(native.admissionCode, metric.admission);
  assertBytes(prepared.typeCheckPrelude ?? "", metric.typeCheckPrelude);
  assert.equal(prepared.sourceHash, metric.sourceHash);
  assert.equal(native.sourceHash, metric.nativeSourceHash);
  assert.equal(native.wireHash, metric.nativeWireHash);
  assert.equal(metric.submittedSourceHash, metric.sourceHash);
  assert.equal(metric.admissionOutcome, "pass");
  for (const timing of Object.values(metric.timingsMs))
    assert.ok(Number.isFinite(timing) && timing >= 0);
};

const assertMetricSourceInputs = (): void => {
  assert.equal(
    payloadMetrics.sourceHead,
    "13a03f82cf8d9f67c7569f8292488accfc98b34a"
  );
  assert.equal(
    payloadMetrics.sourceBranch,
    "feat/bearing-stack-check-59-20261208"
  );
  assert.equal(payloadMetrics.nodeVersion, "v24.15.0");
  assert.match(payloadMetrics.timingMethod, /One sequential sample per case/);
  assert.match(
    payloadMetrics.pythonExecutable,
    /sheet-bends-py312\/bin\/python$/
  );
  assert.equal(payloadMetrics.transportSent, false);
  assert.match(payloadMetrics.rpcClaim, /No live RPC was performed/);
  for (const [filename, expected] of Object.entries(
    payloadMetrics.sourceInputs
  )) {
    const bytes = fs.readFileSync(path.resolve(sourceRoot, filename));
    assert.equal(bytes.byteLength, expected.utf8Bytes, filename);
    assert.equal(sha256(bytes), expected.sha256, filename);
  }
};

const inspectPython = (code: string) => {
  const inspector = [
    "import ast, json, sys",
    "module = ast.parse(sys.stdin.read())",
    "definitions = [node for node in module.body if isinstance(node, (ast.FunctionDef, ast.ClassDef))]",
    "functions = [node.name for node in definitions if isinstance(node, ast.FunctionDef)]",
    "classes = [node.name for node in ast.walk(module) if isinstance(node, ast.ClassDef)]",
    "imports = [('import', alias.name, alias.asname) for node in ast.walk(module) if isinstance(node, ast.Import) for alias in node.names]",
    "imports += [('from', node.module, alias.name, alias.asname) for node in ast.walk(module) if isinstance(node, ast.ImportFrom) for alias in node.names]",
    "print(json.dumps({'functions': functions, 'classes': classes, 'imports': imports}))",
  ].join("\n");
  const result = spawnSync(
    process.env["PYTHON"] ?? "python3",
    ["-I", "-S", "-B", "-c", inspector],
    { input: code, encoding: "utf8", timeout: 15_000 }
  );
  assert.equal(result.error, undefined, result.error?.message);
  assert.equal(result.status, 0, result.stderr);
  return JSON.parse(result.stdout) as {
    functions: string[];
    classes: string[];
    imports: (string | null)[][];
  };
};

const prepare = (data: JsonValue = input) =>
  runtime.prepare({
    operation: "bearing.stack-check",
    data,
    document,
    requestId: "bearing-stack-check-offline",
  });

const runOffline = (code: string, data: JsonValue) => {
  const runner = path.resolve(
    sourceRoot,
    "tests/fixtures/bearing-stack-check/offline-runner.py"
  );
  const result = spawnSync(
    process.env["PYTHON"] ?? "python3",
    ["-I", "-S", "-B", runner],
    {
      input: JSON.stringify({ code, data, document }),
      encoding: "utf8",
      timeout: 15_000,
      maxBuffer: 1024 * 1024,
    }
  );
  assert.equal(result.error, undefined, result.error?.message);
  assert.equal(result.status, 0, result.stderr + result.stdout);
  return JSON.parse(result.stdout) as {
    actual: Record<string, unknown>;
    legacyOracle: Record<string, unknown>;
    readback: Record<string, unknown>;
    lifecycle: Record<string, unknown>;
    cleanupCalls: number;
    targetValidAfterCleanup: boolean;
    peerValidAfterCleanup: boolean;
  };
};

const sourceFreeRequest = (
  data: JsonValue,
  requestId = "bearing-stack-check-offline"
): OperationRequest => ({
  requestId,
  operation: "bearing.stack-check",
  data,
  document,
});

const createHostSubmission = async (
  operationInput: OperationRequest,
  captureRequest: (request: ExecuteRequest) => void
) => {
  const records = new Map<string, JsonValue>();
  const submitted: ExecuteRequest[] = [];
  const job: JobView = {
    id: "bearing-stack-offline-job",
    requestId: "",
    state: "queued",
    sourceHash: "offline-source-hash",
  };
  const host = createCadAdmissionContext({
    buildId: sha256("offline-bearing-stack-build"),
    journal: {
      read: async (key) => records.get(key),
      create: async (key, value) => {
        if (records.has(key)) return false;
        records.set(key, value);
        return true;
      },
    },
    broker: {
      submit: async (_clientId, request) => {
        submitted.push(request);
        captureRequest(request);
        return {
          ...job,
          requestId: request.requestId,
          sourceHash: sha256(request.code),
        };
      },
    },
    compile: (input) => {
      const prepared = runtime.prepare({
        operation: input.operation,
        data: input.data,
        document: input.document,
        ...(input.requestId === undefined
          ? {}
          : { requestId: input.requestId }),
      });
      return {
        request: prepared.request,
        ...(prepared.typeCheckPrelude === undefined
          ? {}
          : { typeCheckPrelude: prepared.typeCheckPrelude }),
      };
    },
    assertOwner: () => {},
  });
  const result = await host.submit(
    "bearing-stack-offline-client",
    operationInput
  );
  assert.equal(submitted.length, 1);
  assert.equal(result.requestId, submitted[0]!.requestId);
  assert.equal(result.sourceHash, sha256(submitted[0]!.code));
  return submitted[0]!;
};

test("the public cad-submit input compiles, admits, and captures the exact Native/RPC payload offline", async (t) => {
  const operationInput = sourceFreeRequest(input);
  const captureRoot = fs.mkdtempSync(
    path.join(os.tmpdir(), "bearing-stack-check-")
  );
  t.after(() => fs.rmSync(captureRoot, { recursive: true, force: true }));
  const callerDirectory = path.join(captureRoot, "caller");
  fs.mkdirSync(callerDirectory, { mode: 0o700 });
  const callerFrame = Buffer.from(
    `${JSON.stringify({
      version: 1,
      method: "cad-submit",
      clientId: "bearing-stack-offline-client",
      input: operationInput,
    })}\n`
  );
  const captureCaller = createCallerIpcCapture(callerDirectory);
  assert.ok(captureCaller);
  captureCaller(callerFrame);
  const callerFile = fs.readdirSync(callerDirectory)[0];
  assert.ok(callerFile);
  const capturedCaller = fs.readFileSync(
    path.join(callerDirectory, callerFile)
  );
  assert.deepEqual(capturedCaller, callerFrame);
  assert.equal(sha256(capturedCaller), callerFile.split("-")[0]);
  const evidence = JSON.parse(
    fs.readFileSync(
      path.resolve(
        sourceRoot,
        "tests/fixtures/bearing-stack-check/capture-evidence.json"
      ),
      "utf8"
    )
  ) as {
    legacyCommit: string;
    callerIpcSha256: string;
    sourceSha256: string;
    nativeWireSha256: string;
    rpcPayloadSha256: string;
    rpcCodeSha256: string;
    rpcCaptureMode: string;
  };
  assert.equal(
    evidence.rpcCaptureMode,
    "Offline mocked Native transport; no live RPC or Fusion dispatch"
  );
  assert.equal(
    evidence.legacyCommit,
    "d4d5b6d127a89b9b05b325f235b4a56e478176ab"
  );
  assert.match(
    fs.readFileSync(
      path.resolve(
        sourceRoot,
        "tests/fixtures/bearing-stack-check/legacy-oracle.py"
      ),
      "utf8"
    ),
    new RegExp(evidence.legacyCommit)
  );
  assert.equal(sha256(capturedCaller), evidence.callerIpcSha256);
  assertMetricSourceInputs();
  const decodedCaller = decodeBrokerIpcRequest(
    JSON.parse(capturedCaller.toString("utf8"))
  );
  assert.equal(decodedCaller.method, "cad-submit");
  if (decodedCaller.method !== "cad-submit")
    throw new Error("expected a typed source-free CAD submit");
  assert.deepEqual(decodedCaller.input, operationInput);
  assert.equal(
    loadPackagedCadMethodModules().filter(
      ({ operation }) => operation === "bearing.stack-check"
    ).length,
    1
  );

  const nativeRequest = await createHostSubmission(
    decodedCaller.input,
    () => {}
  );
  const prepared = prepare();
  const hostTypeCheckPrelude = prepared.typeCheckPrelude;
  assert.ok(hostTypeCheckPrelude);
  assert.equal(nativeRequest.code, prepared.request.code);
  assert.equal(nativeRequest.activateDocument, false);
  assert.equal(nativeRequest.resultMode, "none");
  assert.equal(nativeRequest.document.creationId, document.creationId);
  assert.equal(prepared.sourceHash, evidence.sourceSha256);
  assert.deepEqual(inspectPython(nativeRequest.code), {
    functions: [
      "_bearing_stack",
      "_sheet_recipe_expression",
      "_sheet_recipe_length",
      "_bearing_length_mm",
      "_bearing_fit_from_clearance",
      "_cad_document_design",
      "_cad_document_pin_fields",
      "_cad_document_target_identity",
    ],
    classes: [],
    imports: [
      ["import", "math", "_sheet_recipe_math"],
      ["import", "re", "_sheet_recipe_re"],
      ["import", "adsk.fusion", "_cad_document_fusion"],
      ["import", "adsk.core", null],
      ["import", "json", null],
      ["from", "typing", "cast", "_sheet_recipe_cast"],
      ["from", "typing", "cast", "_cad_document_cast"],
    ],
  });
  assert.deepEqual(inspectPython(hostTypeCheckPrelude), {
    functions: [],
    classes: [
      "_CadPinDocumentReferences",
      "_CadPinDocument",
      "_CadProducts",
      "_SheetRecipeUnitsManager",
    ],
    imports: [
      ["from", "typing", "TYPE_CHECKING", null],
      ["from", "typing", "Protocol", "_CAD_PROTOCOL"],
      ["from", "collections.abc", "Callable", null],
      ["from", "typing", "Protocol", "_sheet_recipe_Protocol"],
    ],
  });

  const native = preparePinnedPython(
    nativeRequest.code,
    nativeRequest.document,
    nativeRequest.resultMode,
    nativeRequest.activateDocument,
    nativeRequest.documentBinding,
    [],
    hostTypeCheckPrelude
  );
  assertPayloadMetrics(
    "both-clearances-fixed-floating",
    input,
    prepared,
    native
  );
  assert.equal(native.sourceHash, sha256(nativeRequest.code));
  assert.equal(native.wireHash, sha256(native.code));
  assert.equal(native.wireHash, evidence.nativeWireSha256);
  assert.match(native.code, /_swarm_assert_target\(\)/);
  assert.doesNotMatch(native.code, /_swarm_document\.activate\(\)/);
  assert.doesNotMatch(
    native.code,
    /BRepBody|BRepFace|_fastener_(?:stack|check|schedule)|_native/
  );
  await admission.check(admission.prepare(native.admissionCode));

  const rpcDirectory = path.join(captureRoot, "rpc");
  fs.mkdirSync(rpcDirectory, { mode: 0o700 });
  const nativeCalls: Record<string, unknown>[] = [];
  const nativeClient = createNativeMcpClient(
    {
      endpoint: "http://127.0.0.1:8765/mcp",
      transport: "node",
      authorize: () => ({}),
      assertOwner: () => {},
      capture: createWireCapture(rpcDirectory),
    },
    {
      post: async (
        _server: Server,
        payload: Record<string, unknown>
      ): Promise<Response> => {
        nativeCalls.push(payload);
        if (payload["method"] === "initialize")
          return {
            status: 200,
            sessionId: "bearing-stack-offline-session",
            raw: JSON.stringify({
              jsonrpc: "2.0",
              id: payload["id"],
              result: {
                protocolVersion: "2025-03-26",
                capabilities: {},
                serverInfo: {},
              },
            }),
          };
        if (payload["method"] === "notifications/initialized")
          return { status: 202, raw: "" };
        return {
          status: 200,
          raw: JSON.stringify({
            jsonrpc: "2.0",
            id: payload["id"],
            result: {
              content: [{ type: "text", text: "offline Native fixture" }],
            },
          }),
        };
      },
    }
  );
  const nativeResult = await nativeClient.execute(
    nativeRequest.requestId,
    native.code,
    nativeRequest.timeoutMs ?? 120_000,
    () => {}
  );
  assert.deepEqual(nativeResult["content"], [
    { type: "text", text: "offline Native fixture" },
  ]);
  assert.equal(nativeCalls.length, 3);
  const toolsCall = nativeCalls[2]!;
  assert.equal(toolsCall["method"], "tools/call");
  const params = toolsCall["params"] as Record<string, unknown>;
  assert.deepEqual(params, {
    name: "execute_python",
    arguments: { code: native.code, persistent: false },
  });
  const rpcFile = fs
    .readdirSync(rpcDirectory)
    .find((file) => file.endsWith(".rpc.json"));
  const pythonFile = fs
    .readdirSync(rpcDirectory)
    .find((file) => file.endsWith(".py"));
  assert.ok(rpcFile && pythonFile);
  const rpcPayload = fs.readFileSync(path.join(rpcDirectory, rpcFile), "utf8");
  const rpcCode = fs.readFileSync(path.join(rpcDirectory, pythonFile), "utf8");
  assert.equal(sha256(rpcPayload), `${rpcFile.slice(0, -".rpc.json".length)}`);
  assert.equal(rpcCode, native.code);
  assert.deepEqual(JSON.parse(rpcPayload), toolsCall);
  assert.equal(sha256(rpcPayload), evidence.rpcPayloadSha256);
  assert.equal(sha256(rpcCode), evidence.rpcCodeSha256);
  assert.equal(params["arguments"] && typeof params["arguments"], "object");

  const execution = runOffline(native.code, input);
  assert.deepEqual(execution.actual, execution.legacyOracle);
  assert.deepEqual(execution.readback["documentIdentity"], document);
  assert.deepEqual(execution.readback["dimensionsMm"], {
    journal: 10,
    seat: 26,
    innerBore: 10,
    outerOd: 26,
    shaftClearance: 0.005,
    housingClearance: 0,
  });
  assert.deepEqual(execution.lifecycle, {
    activeDocumentUnchanged: true,
    targetActivationCalls: 0,
    targetSaveCalls: 0,
    peerActivationCalls: 0,
    peerSaveCalls: 0,
    peerCloseCalls: 0,
  });
  assert.equal(execution.cleanupCalls, 1);
  assert.equal(execution.targetValidAfterCleanup, false);
  assert.equal(execution.peerValidAfterCleanup, true);
});

test("each input specialization excludes unused fit, shoulder, clearance, and source helpers", async () => {
  const declaredFloating: JsonValue = {
    schemaVersion: 1,
    frame: "component",
    rings: { inner: {}, outer: {} },
    journal: "10 mm",
    seat: "26 mm",
    fits: { shaft: "H7/g6", housing: "H7" },
    arrangement: "floating",
  };
  const minimal = prepare(declaredFloating);
  const minimalCode = minimal.request.code;
  assert.deepEqual(inspectPython(minimalCode), {
    functions: [
      "_bearing_stack",
      "_sheet_recipe_expression",
      "_sheet_recipe_length",
      "_bearing_length_mm",
      "_cad_document_design",
      "_cad_document_pin_fields",
      "_cad_document_target_identity",
    ],
    classes: [],
    imports: [
      ["import", "math", "_sheet_recipe_math"],
      ["import", "re", "_sheet_recipe_re"],
      ["import", "adsk.fusion", "_cad_document_fusion"],
      ["import", "adsk.core", null],
      ["import", "json", null],
      ["from", "typing", "cast", "_sheet_recipe_cast"],
      ["from", "typing", "cast", "_cad_document_cast"],
    ],
  });
  assert.deepEqual(inspectPython(minimal.typeCheckPrelude ?? ""), {
    functions: [],
    classes: [
      "_CadPinDocumentReferences",
      "_CadPinDocument",
      "_CadProducts",
      "_SheetRecipeUnitsManager",
    ],
    imports: [
      ["from", "typing", "TYPE_CHECKING", null],
      ["from", "typing", "Protocol", "_CAD_PROTOCOL"],
      ["from", "collections.abc", "Callable", null],
      ["from", "typing", "Protocol", "_sheet_recipe_Protocol"],
    ],
  });
  const minimalNative = preparePinnedPython(
    minimal.request.code,
    document,
    minimal.request.resultMode,
    minimal.request.activateDocument,
    minimal.request.documentBinding,
    [],
    minimal.typeCheckPrelude
  );
  assertPayloadMetrics(
    "declared-fits-floating",
    declaredFloating,
    minimal,
    minimalNative
  );
  await admission.check(admission.prepare(minimalNative.admissionCode));
  const minimalExecution = runOffline(minimalNative.code, declaredFloating);
  assert.deepEqual(minimalExecution.actual, minimalExecution.legacyOracle);
  assert.equal(minimalExecution.actual["fixedRing"], null);
  assert.equal((minimalExecution.actual["checks"] as unknown[]).length, 2);
  assert.doesNotMatch(minimalCode, /_bearing_fit_from_clearance|fit = ''/);
  assert.doesNotMatch(
    minimalCode,
    /shaft_clearance|housing_clearance|radial_clearance|fixed-ring|shoulder/
  );
  assert.doesNotMatch(minimalCode, /inner_bore = _bearing_length_mm/);
  assert.doesNotMatch(minimalCode, /outer_od = _bearing_length_mm/);
  assert.doesNotMatch(
    minimalCode,
    /_sheet_recipe_(?:angle|bend|flat|formed|rotate|vadd|vscale|vcross|vdot)/
  );
  assert.doesNotMatch(
    minimalCode,
    /_cad_document_pin_(?:verify|file_id|version)|_CadPinFile|BRep|_fastener_/
  );
  assert.match(minimalCode, /fixed_ring = None/);
  assert.match(
    minimalCode,
    /axial_load_chain = "undeclared \(no fixed ring\)"/
  );
  assert.doesNotMatch(
    minimal.typeCheckPrelude ?? "",
    /_CadPinFile|_CadPinVersion/
  );

  const shaftOnlyClearance: JsonValue = {
    schemaVersion: 1,
    frame: "component",
    rings: { inner: { bore: "10 mm" }, outer: {} },
    journal: "10 mm",
    seat: "26 mm",
    shaftClearance: "-0.01 mm",
    radialInternalClearance: "0.02 mm",
    fits: { housing: "H7" },
    shoulder: { outer: true },
    arrangement: "fixed-fixed",
    retainer: { kind: "snap" },
    axialLoad: "500 N",
  };
  const shaftPrepared = prepare(shaftOnlyClearance);
  const shaftCode = shaftPrepared.request.code;
  assert.match(shaftCode, /_bearing_fit_from_clearance/);
  assert.match(shaftCode, /shaft_clearance = _bearing_length_mm/);
  assert.doesNotMatch(shaftCode, /housing_clearance = _bearing_length_mm/);
  assert.match(shaftCode, /radial_clearance = _bearing_length_mm/);
  assert.match(shaftCode, /fixed_ring = "outer"/);
  assert.match(shaftCode, /"check": "fixed-ring"/);
  const shaftNative = preparePinnedPython(
    shaftCode,
    document,
    shaftPrepared.request.resultMode,
    shaftPrepared.request.activateDocument,
    shaftPrepared.request.documentBinding,
    [],
    shaftPrepared.typeCheckPrelude
  );
  assertPayloadMetrics(
    "shaft-clearance-fixed-fixed",
    shaftOnlyClearance,
    shaftPrepared,
    shaftNative
  );
  assert.deepEqual(inspectPython(shaftCode).functions, [
    "_bearing_stack",
    "_sheet_recipe_expression",
    "_sheet_recipe_length",
    "_bearing_length_mm",
    "_bearing_fit_from_clearance",
    "_cad_document_design",
    "_cad_document_pin_fields",
    "_cad_document_target_identity",
  ]);
  assert.deepEqual(
    inspectPython(shaftPrepared.typeCheckPrelude ?? "").classes,
    [
      "_CadPinDocumentReferences",
      "_CadPinDocument",
      "_CadProducts",
      "_SheetRecipeUnitsManager",
    ]
  );
  await admission.check(admission.prepare(shaftNative.admissionCode));
  const shaftExecution = runOffline(shaftNative.code, shaftOnlyClearance);
  assert.deepEqual(shaftExecution.actual, shaftExecution.legacyOracle);
  assert.deepEqual(shaftExecution.readback["dimensionsMm"], {
    journal: 10,
    seat: 26,
    innerBore: 10,
    shaftClearance: -0.01,
    radialInternalClearance: 0.02,
  });
  assert.deepEqual(shaftExecution.actual["retainer"], { kind: "snap" });
  assert.equal(shaftExecution.actual["axialLoad"], "500 N");
});

test("housing-only clearance specializes, admits, and matches the legacy oracle", async () => {
  const housingOnlyClearance: JsonValue = {
    schemaVersion: 1,
    frame: "component",
    rings: { inner: {}, outer: { od: "26 mm" } },
    journal: "10 mm",
    seat: "26 mm",
    fits: { shaft: "H7/g6" },
    housingClearance: "-0.01 mm",
    shoulder: { inner: true },
    arrangement: "fixed-floating",
  };
  const prepared = prepare(housingOnlyClearance);
  const native = preparePinnedPython(
    prepared.request.code,
    document,
    prepared.request.resultMode,
    prepared.request.activateDocument,
    prepared.request.documentBinding,
    [],
    prepared.typeCheckPrelude
  );
  assertPayloadMetrics(
    "housing-clearance-fixed-floating",
    housingOnlyClearance,
    prepared,
    native
  );
  assert.match(prepared.request.code, /housing_clearance = _bearing_length_mm/);
  assert.doesNotMatch(
    prepared.request.code,
    /shaft_clearance = _bearing_length_mm/
  );
  assert.doesNotMatch(
    prepared.request.code,
    /radial_clearance = _bearing_length_mm/
  );
  await admission.check(admission.prepare(native.admissionCode));

  const execution = runOffline(native.code, housingOnlyClearance);
  assert.deepEqual(execution.actual, execution.legacyOracle);
  assert.deepEqual(execution.readback["dimensionsMm"], {
    journal: 10,
    seat: 26,
    outerOd: 26,
    housingClearance: -0.01,
  });
  assert.equal(execution.actual["shaftFit"], "H7/g6");
  assert.equal(execution.actual["housingFit"], "derived: interference");
  assert.equal(execution.cleanupCalls, 1);
  assert.equal(execution.peerValidAfterCleanup, true);
});

test("operation validation rejects missing fits and invalid arrangement before generating Python", () => {
  const noFits: JsonValue = {
    schemaVersion: 1,
    frame: "component",
    rings: { inner: {}, outer: {} },
    journal: "10 mm",
    seat: "26 mm",
  };
  assert.throws(() => prepare(noFits), /declare fits\.shaft or shaftClearance/);
  assert.throws(
    () =>
      prepare({
        ...noFits,
        shaftClearance: "0 mm",
        housingClearance: "0 mm",
        arrangement: "fixed-fixed-with-preload",
      }),
    /arrangement must be fixed-floating, fixed-fixed or floating/
  );
});
