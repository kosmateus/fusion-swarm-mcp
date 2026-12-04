import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { resolve } from "node:path";
import test from "node:test";
import { createCadRuntime, loadPackagedCadMethodModules } from "../src/cad";
import type { DocumentPin, JsonValue } from "../src/contracts";
import { createPythonAdmission } from "../src/python";
import { preparePinnedPython } from "../src/runtime/python";

const sourceRoot = resolve(__dirname, "../..");
const document: DocumentPin = {
  name: "Fastener schedule fixture",
  creationId: "fastener-schedule-creation",
};
const methods = loadPackagedCadMethodModules();
assert.ok(methods.some(({ operation }) => operation === "fastener.schedule"));
const runtime = createCadRuntime({ sourceRoot, methods });
const admission = createPythonAdmission({
  typingRoot: resolve(sourceRoot, "runtime/python/typing"),
});

const prepare = (data: JsonValue) =>
  runtime.prepare({
    operation: "fastener.schedule",
    data,
    document,
    requestId: "fastener-schedule-offline",
  });

const execute = (code: string) => {
  const result = spawnSync(
    process.env["FMCAD_PYTHON"] ?? "python3",
    [
      "-I",
      "-S",
      "-B",
      resolve(sourceRoot, "tests/fixtures/fastener-schedule-runtime.py"),
    ],
    { input: JSON.stringify({ code }), encoding: "utf8", timeout: 15_000 }
  );
  assert.equal(result.error, undefined, result.error?.message);
  assert.equal(result.status, 0, result.stdout + result.stderr);
  return JSON.parse(result.stdout) as {
    result: Record<string, unknown>;
    unitCalls: readonly unknown[];
    activationCalls: number;
    saveCalls: number;
  };
};

const inspectPayload = (source: string) => {
  const script = [
    "import ast, json, sys",
    "tree = ast.parse(sys.stdin.read())",
    "functions = sorted(node.name for node in tree.body if isinstance(node, ast.FunctionDef))",
    "classes = {node.name: sorted(child.name for child in node.body if isinstance(child, ast.FunctionDef)) for node in ast.walk(tree) if isinstance(node, ast.ClassDef)}",
    "print(json.dumps({'functions': functions, 'classes': classes}))",
  ].join("\n");
  const result = spawnSync(
    process.env["FMCAD_PYTHON"] ?? "python3",
    ["-I", "-S", "-B", "-c", script],
    { input: source, encoding: "utf8", timeout: 15_000 }
  );
  assert.equal(result.status, 0, result.stderr);
  return JSON.parse(result.stdout) as {
    functions: readonly string[];
    classes: Readonly<Record<string, readonly string[]>>;
  };
};

const assertPreparedNative = async (prepared: ReturnType<typeof prepare>) => {
  assert.equal(
    prepared.sourceHash,
    createHash("sha256").update(prepared.request.code).digest("hex")
  );
  const native = preparePinnedPython(
    prepared.request.code,
    prepared.request.document,
    prepared.request.resultMode,
    prepared.request.activateDocument ?? true,
    prepared.request.documentBinding
  );
  assert.equal(
    native.sourceHash,
    createHash("sha256").update(prepared.request.code).digest("hex")
  );
  assert.equal(
    native.wireHash,
    createHash("sha256").update(native.code).digest("hex")
  );
  assert.match(native.code, /DOCUMENT_IDENTITY_MISMATCH/);
  assert.doesNotMatch(native.code, /activeDocument|\.activate\(\)/);
  const callerPosition = native.code.indexOf("exec(compile(");
  assert.ok(callerPosition >= 0);
  assert.ok(
    native.code.lastIndexOf("_swarm_assert_target()", callerPosition) >= 0
  );
  assert.ok(
    native.code.indexOf("_swarm_assert_target()", callerPosition) >
      callerPosition
  );
  assert.match(native.code, /"returnValue": None/);
  const certificate = await admission.check(admission.prepare(native.code));
  assert.equal(
    certificate.report.status,
    "passed",
    JSON.stringify(certificate.report)
  );
};

test("fastener.schedule returns the declared schedule without loading stack logic", async () => {
  const prepared = prepare({
    schemaVersion: 1,
    frame: "component",
    fasteners: [
      {
        id: "M3-A",
        torque: "0.5 N*m",
        process: "torque wrench",
        material: "A2-70",
        vendor: "VENDOR-A",
      },
      {
        id: "M3-B",
        torque: "0.5 N*m",
        process: "torque wrench",
        material: "A2-70",
      },
    ],
  });
  assert.equal(prepared.request.resultMode, "none");
  assert.equal(prepared.request.activateDocument, false);
  assert.equal(prepared.request.documentBinding, "__swarm_document__");
  await assertPreparedNative(prepared);
  const execution = execute(prepared.request.code);

  assert.deepEqual(execution.result, {
    schemaVersion: 1,
    operation: "fastener.schedule",
    status: "pass",
    success: true,
    documentIdentity: {
      creationId: document.creationId,
      name: document.name,
    },
    units: {
      length: "mm",
      angle: "rad",
      force: "N",
      torque: "N*m",
      pressure: "MPa",
    },
    frame: {
      space: "component",
      component: { kind: "component", name: "root" },
    },
    associativity: "snapshot",
    warnings: [],
    method: "GM16 fastener/mount/bearing/shaft/retention/snap evaluation",
    limitations: [
      "No universal clearance, torque or fit is derived from diameter alone; use declared material/process/vendor data.",
      "Analytical evaluations; geometry does not certify strength, fatigue or assembly feasibility.",
      "No torque or fit is derived from fastener diameter; the schedule reports declared data only.",
    ],
    provenance: { requirement: "GM16", source: "docs/FASTENERS.md" },
    affected: [],
    count: 2,
    rows: [
      {
        id: "M3-A",
        torque: "0.5 N*m",
        process: "torque wrench",
        material: "A2-70",
        vendor: "VENDOR-A",
        torqueStatus: "declared",
        processStatus: "declared",
        materialStatus: "declared",
        complete: true,
      },
      {
        id: "M3-B",
        torque: "0.5 N*m",
        process: "torque wrench",
        material: "A2-70",
        vendor: null,
        torqueStatus: "declared",
        processStatus: "declared",
        materialStatus: "declared",
        complete: true,
      },
    ],
    missingData: [],
    note: "Torque, process and material are declared vendor/process data; missing entries are reported, never fabricated.",
  });
  assert.deepEqual(execution.unitCalls, []);
  assert.equal(execution.activationCalls, 0);
  assert.equal(execution.saveCalls, 0);
  assert.doesNotMatch(prepared.request.code, /_fastener_stack|_fastener_check/);
  assert.doesNotMatch(prepared.request.code, /def length\(|unitsManager/);
  const payload = inspectPayload(prepared.request.code);
  assert.deepEqual(payload.functions, [
    "_cad_basic_reference_ref_root",
    "_cad_document_design",
    "_fastener_contract",
    "_fastener_schedule_row",
    "fastener_schedule",
  ]);
  assert.deepEqual(payload.classes, {
    CadContext: ["__init__", "assert_identity", "ref"],
    _CadProducts: ["itemByProductType"],
    _FastenerContractContext: ["doc", "ref", "root"],
  });
});

test("fastener.schedule reports missing torque, process, and material without fabrication", () => {
  const prepared = prepare({
    schemaVersion: 1,
    frame: "component",
    fasteners: [{ id: "M3-MISSING", torque: "0.5 N*m" }],
  });
  const execution = execute(prepared.request.code);

  assert.equal(execution.result["status"], "unknown");
  assert.equal(execution.result["success"], false);
  assert.deepEqual(execution.result["missingData"], ["M3-MISSING"]);
  assert.deepEqual(execution.result["rows"], [
    {
      id: "M3-MISSING",
      torque: "0.5 N*m",
      process: null,
      material: null,
      vendor: null,
      torqueStatus: "declared",
      processStatus: "missing",
      materialStatus: "missing",
      complete: false,
    },
  ]);
  assert.deepEqual(execution.unitCalls, []);
});

test("fastener.schedule rejects unsupported command and row fields before dispatch", () => {
  assert.throws(
    () =>
      prepare({
        schemaVersion: 2,
        frame: "component",
        fasteners: [{ id: "M3" }],
      }),
    /schemaVersion:1 and frame:component/
  );
  assert.throws(
    () =>
      prepare({
        schemaVersion: 1,
        frame: "component",
        fasteners: [{ id: "M3", clearance: "0.1 mm" }],
      }),
    /unsupported inputs/
  );
});

test("fastener.schedule leaves a stack with no screw uncalculated", async () => {
  const prepared = prepare({
    schemaVersion: 1,
    frame: "component",
    fasteners: [
      {
        id: "M3-NO-SCREW",
        torque: "0.5 N*m",
        process: "torque wrench",
        material: "A2-70",
        stack: [{ thickness: "4 mm" }],
      },
    ],
  });
  await assertPreparedNative(prepared);
  const execution = execute(prepared.request.code);

  assert.equal(execution.result["status"], "pass");
  assert.deepEqual(execution.result["rows"], [
    {
      id: "M3-NO-SCREW",
      torque: "0.5 N*m",
      process: "torque wrench",
      material: "A2-70",
      vendor: null,
      torqueStatus: "declared",
      processStatus: "declared",
      materialStatus: "declared",
      complete: true,
      stack: null,
    },
  ]);
  assert.deepEqual(execution.unitCalls, []);
  assert.doesNotMatch(prepared.request.code, /_fastener_stack|def length\(/);
  assert.match(prepared.request.code, /_fastener_schedule_row_without_screw/);
  assert.doesNotMatch(
    prepared.request.code,
    /_fastener_schedule_row_with_stack|_fastener_stack/
  );
  const payload = inspectPayload(prepared.request.code);
  assert.deepEqual(payload.functions, [
    "_cad_basic_reference_ref_root",
    "_cad_document_design",
    "_fastener_contract",
    "_fastener_schedule_row",
    "_fastener_schedule_row_without_screw",
    "fastener_schedule",
  ]);
  assert.deepEqual(payload.classes, {
    CadContext: ["__init__", "assert_identity", "ref"],
    _CadProducts: ["itemByProductType"],
    _FastenerContractContext: ["doc", "ref", "root"],
  });
});

test("fastener.schedule delegates declared per-row stacks to the stack calculator", async () => {
  const prepared = prepare({
    schemaVersion: 1,
    frame: "component",
    fasteners: [
      {
        id: "M3-STACK",
        torque: "0.5 N*m",
        process: "torque wrench",
        material: "A2-70",
        vendor: "VENDOR-A",
        screw: { length: "12 mm", threadLength: "10 mm" },
        stack: [
          { id: "bracket", thickness: "4 mm" },
          { id: "pcb", thickness: "1.6 mm" },
        ],
      },
    ],
  });
  assert.equal(prepared.request.activateDocument, false);
  assert.equal(prepared.request.documentBinding, "__swarm_document__");
  await assertPreparedNative(prepared);
  const execution = execute(prepared.request.code);

  assert.deepEqual(execution.result, {
    schemaVersion: 1,
    operation: "fastener.schedule",
    status: "pass",
    success: true,
    documentIdentity: {
      creationId: document.creationId,
      name: document.name,
    },
    units: {
      length: "mm",
      angle: "rad",
      force: "N",
      torque: "N*m",
      pressure: "MPa",
    },
    frame: {
      space: "component",
      component: { kind: "component", name: "root" },
    },
    associativity: "snapshot",
    warnings: [],
    method: "GM16 fastener/mount/bearing/shaft/retention/snap evaluation",
    limitations: [
      "No universal clearance, torque or fit is derived from diameter alone; use declared material/process/vendor data.",
      "Analytical evaluations; geometry does not certify strength, fatigue or assembly feasibility.",
      "No torque or fit is derived from fastener diameter; the schedule reports declared data only.",
    ],
    provenance: { requirement: "GM16", source: "docs/FASTENERS.md" },
    affected: [],
    count: 1,
    rows: [
      {
        id: "M3-STACK",
        torque: "0.5 N*m",
        process: "torque wrench",
        material: "A2-70",
        vendor: "VENDOR-A",
        torqueStatus: "declared",
        processStatus: "declared",
        materialStatus: "declared",
        complete: true,
        stack: {
          schemaVersion: 1,
          operation: "fastener.stack",
          status: "pass",
          success: true,
          documentIdentity: {
            creationId: document.creationId,
            name: document.name,
          },
          units: {
            length: "mm",
            angle: "rad",
            force: "N",
            torque: "N*m",
            pressure: "MPa",
          },
          frame: {
            space: "component",
            component: { kind: "component", name: "root" },
          },
          associativity: "snapshot",
          warnings: [],
          method: "GM16 fastener/mount/bearing/shaft/retention/snap evaluation",
          limitations: [
            "No universal clearance, torque or fit is derived from diameter alone; use declared material/process/vendor data.",
            "Analytical evaluations; geometry does not certify strength, fatigue or assembly feasibility.",
            "Bottoming and access are reported only when the receptacle depth / tool diameter are declared.",
          ],
          provenance: { requirement: "GM16", source: "docs/FASTENERS.md" },
          affected: [],
          screw: { length: "12 mm", threadLength: "10 mm" },
          clampedLength: { value: 5.6, units: "mm" },
          parts: [
            {
              id: "bracket",
              thickness: { value: 4, units: "mm" },
              material: null,
            },
            {
              id: "pcb",
              thickness: { value: 1.6, units: "mm" },
              material: null,
            },
          ],
          engagement: { value: 4.4, units: "mm" },
          receptacle: null,
          bottoming: null,
          torque: "0.5 N*m",
          torqueStatus: "declared",
          toolAccess: null,
          note: "Engagement is threadLength minus clamped stack; torque is a declared datum, never derived from diameter.",
        },
      },
    ],
    missingData: [],
    note: "Torque, process and material are declared vendor/process data; missing entries are reported, never fabricated.",
  });
  assert.deepEqual(execution.unitCalls, [
    ["12 mm", "cm"],
    ["12 mm", "cm/cm"],
    ["10 mm", "cm"],
    ["10 mm", "cm/cm"],
    ["4 mm", "cm"],
    ["4 mm", "cm/cm"],
    ["1.6 mm", "cm"],
    ["1.6 mm", "cm/cm"],
  ]);
  assert.match(prepared.request.code, /_fastener_stack/);
  assert.match(prepared.request.code, /def length\(/);
  assert.doesNotMatch(prepared.request.code, /def angle\(|def point\(/);
  assert.equal(execution.activationCalls, 0);
  assert.equal(execution.saveCalls, 0);
  const payload = inspectPayload(prepared.request.code);
  assert.deepEqual(payload.functions, [
    "_cad_basic_reference_ref_root",
    "_cad_document_design",
    "_fastener_contract",
    "_fastener_fields",
    "_fastener_mm",
    "_fastener_schedule_row",
    "_fastener_schedule_row_with_stack",
    "_fastener_stack",
    "_fastener_stack_core",
    "fastener_schedule",
  ]);
  assert.deepEqual(payload.classes, {
    CadContext: ["__init__", "assert_identity", "ref"],
    _CadQueryContext: [
      "_expression_dimensional",
      "_expression_require_explicit_units",
      "_expression_text",
      "length",
    ],
    _CadProducts: ["itemByProductType"],
    _FastenerContractContext: ["doc", "ref", "root"],
    _FastenerStackContext: ["length"],
  });
  assert.doesNotMatch(
    prepared.request.code,
    /_fastener_stack_(?:receptacle_thread|bottoming|tool_)/
  );
});

test("fastener.schedule suppresses stack calculation failures per row", async () => {
  const prepared = prepare({
    schemaVersion: 1,
    frame: "component",
    fasteners: [
      {
        id: "M3-INVALID-STACK",
        torque: "0.5 N*m",
        process: "torque wrench",
        material: "A2-70",
        screw: { length: "invalid" },
        stack: [{ thickness: "4 mm" }],
      },
    ],
  });
  await assertPreparedNative(prepared);
  const execution = execute(prepared.request.code);

  assert.equal(execution.result["status"], "pass");
  assert.equal(
    (execution.result["rows"] as Array<Record<string, unknown>>)[0]?.["stack"],
    null
  );
});
