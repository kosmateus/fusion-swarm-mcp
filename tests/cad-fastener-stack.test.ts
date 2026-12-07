import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import { spawnSync } from "node:child_process";
import { join, resolve } from "node:path";
import test from "node:test";
import { createCadRuntime, loadCadMethodModules } from "../src/cad";
import {
  hostOperationRequestId,
  type DocumentPin,
  type ExecuteRequest,
  type JobView,
  type JsonValue,
  type OperationRequest,
} from "../src/contracts";
import { createCadAdmissionContext } from "../src/cad/admission-context";
import { createCadObservationJournal } from "../src/cad/observed-journal";
import { createBrokerIpcClient } from "../src/ipc/client";
import { listenBrokerIpc } from "../src/ipc/server";
import { createMcpDispatcher } from "../src/mcp/dispatcher";
import { createPythonAdmission } from "../src/python";
import { preparePinnedPython } from "../src/runtime/python";

const sourceRoot = resolve(__dirname, "../..");
const runtime = createCadRuntime({
  sourceRoot,
  methods: loadCadMethodModules(resolve(__dirname, "../src/cad/methods")),
});
const document: DocumentPin = {
  name: "Fastener stack fixture",
  creationId: "fastener-stack-creation",
};
const ownedPinV4: DocumentPin = {
  name: "Swarm list default families 20261204 v4",
  creationId: "ca791f6c-e576-43c7-9ede-1798fd7c2467",
};

const prepare = (data: JsonValue) =>
  runtime.prepare({
    operation: "fastener.stack",
    data,
    document,
    requestId: "fastener-stack-offline",
  });

const sha256 = (value: string): string =>
  createHash("sha256").update(value, "utf8").digest("hex");

const normalizeMeasurements = (value: unknown): unknown => {
  if (typeof value === "number") return Number(value.toFixed(9));
  if (Array.isArray(value)) return value.map(normalizeMeasurements);
  if (value && typeof value === "object")
    return Object.fromEntries(
      Object.entries(value).map(([key, child]) => [
        key,
        normalizeMeasurements(child),
      ])
    );
  return value;
};

const replaceEmbeddedData = (
  code: string,
  before: JsonValue,
  after: JsonValue
): string => {
  const original = `json.loads(${JSON.stringify(JSON.stringify(before))})`;
  assert.ok(code.includes(original));
  return code.replace(
    original,
    `json.loads(${JSON.stringify(JSON.stringify(after))})`
  );
};

const pythonFunctions = (code: string): string[] =>
  [...code.matchAll(/^def ([A-Za-z_][A-Za-z_0-9]*)\(/gm)]
    .map((match) => match[1] ?? "")
    .filter((name) => name.startsWith("_fastener"))
    .sort();

const pythonTopLevelFunctions = (code: string): string[] =>
  [...code.matchAll(/^def ([A-Za-z_][A-Za-z_0-9]*)\(/gm)]
    .map((match) => match[1] ?? "")
    .sort();

const pythonClassMethods = (code: string) => {
  const script = [
    "import ast, json, sys",
    "tree = ast.parse(sys.stdin.read())",
    "classes = [",
    "    {",
    "        'name': node.name,",
    "        'methods': sorted(",
    "            child.name for child in node.body",
    "            if isinstance(child, (ast.FunctionDef, ast.AsyncFunctionDef))",
    "        ),",
    "    }",
    "    for node in ast.walk(tree)",
    "    if isinstance(node, ast.ClassDef)",
    "]",
    "print(json.dumps(sorted(classes, key=lambda value: value['name'])))",
  ].join("\n");
  const completed = spawnSync(
    process.env["FMCAD_PYTHON"] ?? process.env["PYTHON"] ?? "python3",
    ["-I", "-S", "-B", "-c", script],
    {
      input: code,
      encoding: "utf8",
      timeout: 15_000,
    }
  );
  assert.equal(completed.error, undefined, completed.error?.message);
  assert.equal(completed.status, 0, completed.stdout + completed.stderr);
  return JSON.parse(completed.stdout) as Array<{
    name: string;
    methods: string[];
  }>;
};

const expectedStackContextMethods = [
  {
    name: "CadContext",
    methods: ["__init__", "assert_identity", "ref"],
  },
  {
    name: "_CadPinDocument",
    methods: ["allDocumentReferences", "creationId", "name"],
  },
  { name: "_CadPinDocumentReferences", methods: ["count"] },
  { name: "_CadProducts", methods: ["itemByProductType"] },
  {
    name: "_CadQueryContext",
    methods: [
      "_expression_dimensional",
      "_expression_require_explicit_units",
      "_expression_text",
      "length",
    ],
  },
  {
    name: "_FastenerContractContext",
    methods: ["doc", "ref", "root"],
  },
  { name: "_FastenerStackContext", methods: ["length"] },
] as const;

const baseData: JsonValue = {
  schemaVersion: 1,
  frame: "component",
  screw: { length: "12 mm", threadLength: "10 mm" },
  stack: [
    { id: "bracket", thickness: "4 mm" },
    { id: "pcb", thickness: "1.6 mm" },
  ],
};

const publicCatalogData: JsonValue = {
  schemaVersion: 1,
  frame: "component",
  screw: {
    length: "12 mm",
    threadLength: "10 mm",
    majorDiameter: "3 mm",
    pitch: "0.5 mm",
    headDiameter: "6 mm",
  },
  stack: [
    { id: "bracket", thickness: "4 mm" },
    { id: "pcb", thickness: "1.6 mm" },
  ],
  receptacle: { kind: "insert", depth: "8 mm" },
  torque: "0.5 N*m",
  tool: { diameter: "4 mm", recess: "5 mm" },
};

// Exact G16-03 input from fmcad/tests/live-engineering-analytics.js.
const publicConsumerData: JsonValue = {
  schemaVersion: 1,
  frame: "component",
  screw: { length: "12 mm", threadLength: "10 mm", headDiameter: "6 mm" },
  stack: [
    { id: "bracket", thickness: "4 mm" },
    { id: "pcb", thickness: "1.6 mm" },
  ],
  receptacle: { kind: "insert", depth: "8 mm" },
  torque: "0.5 N*m",
  tool: { diameter: "5 mm" },
};

const expectedContract = (fields: Record<string, unknown>) => ({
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
  ...fields,
});

const fakeSdkRunner = [
  "import json, re, sys, types",
  "request = json.load(sys.stdin)",
  "fixture = request.get('fixture', {})",
  "adsk = types.ModuleType('adsk')",
  "adsk.__path__ = []",
  "core = types.ModuleType('adsk.core')",
  "fusion = types.ModuleType('adsk.fusion')",
  "class _UnitsManager:",
  "    def __init__(self):",
  "        self.expressions = []",
  "    def isValidExpression(self, expression, units):",
  "        match = re.fullmatch(r'\\s*([+-]?(?:\\d+(?:\\.\\d*)?|\\.\\d+))\\s*(mm|cm|m|in)\\s*', expression)",
  "        return units == 'cm' and match is not None",
  "    def evaluateExpression(self, expression, units):",
  "        match = re.fullmatch(r'\\s*([+-]?(?:\\d+(?:\\.\\d*)?|\\.\\d+))\\s*(mm|cm|m|in)\\s*', expression)",
  "        if match is None or units != 'cm':",
  "            raise ValueError('unsupported fake Fusion expression')",
  "        self.expressions.append(expression)",
  "        return float(match.group(1)) * {'mm': 0.1, 'cm': 1.0, 'm': 100.0, 'in': 2.54}[match.group(2)]",
  "class _Root:",
  "    pass",
  "class _Design:",
  "    def __init__(self, document):",
  "        self.parentDocument = document",
  "        self.rootComponent = _Root()",
  "        self.unitsManager = _UnitsManager()",
  "    @staticmethod",
  "    def cast(value):",
  "        return value if isinstance(value, _Design) else None",
  "class _Products:",
  "    def __init__(self, design):",
  "        self.design = design",
  "    def itemByProductType(self, product_type):",
  "        return self.design if product_type == 'DesignProductType' else None",
  "class _Document:",
  "    def __init__(self, name, creation_id, valid):",
  "        self.name = name",
  "        self.creationId = creation_id",
  "        self.isValid = valid",
  "class _Documents:",
  "    def __init__(self, values):",
  "        self.values = values",
  "        self.count = len(values)",
  "    def item(self, index):",
  "        return self.values[index]",
  "doc = _Document(fixture.get('name', 'Fastener stack fixture'), fixture.get('creationId', 'fastener-stack-creation'), fixture.get('valid', True))",
  "design = _Design(doc)",
  "doc.products = _Products(design)",
  "app = types.SimpleNamespace(documents=_Documents([doc]))",
  "class _Application:",
  "    @staticmethod",
  "    def get():",
  "        return app",
  "core.Application = _Application",
  "fusion.Design = _Design",
  "adsk.core = core",
  "adsk.fusion = fusion",
  "sys.modules['adsk'] = adsk",
  "sys.modules['adsk.core'] = core",
  "sys.modules['adsk.fusion'] = fusion",
  "exec(compile(request['code'], '<fastener-stack-test>', 'exec'), {'__name__': '__main__'})",
  "print('TEST_CAPTURE:' + json.dumps({'expressions': design.unitsManager.expressions}, allow_nan=False))",
].join("\n");

const runWithFakeSdk = (
  code: string,
  fixture: Record<string, unknown> = {}
): {
  readonly result: Record<string, unknown>;
  readonly expressions: unknown[];
} => {
  const completed = spawnSync(
    process.env["FMCAD_PYTHON"] ?? process.env["PYTHON"] ?? "python3",
    ["-I", "-S", "-B", "-c", fakeSdkRunner],
    {
      input: JSON.stringify({ code, fixture }),
      encoding: "utf8",
      timeout: 15_000,
      maxBuffer: 8 * 1024 * 1024,
    }
  );
  assert.equal(completed.error, undefined, completed.error?.message);
  assert.equal(completed.status, 0, completed.stdout + completed.stderr);
  const lines = completed.stdout.trimEnd().split("\n");
  const capture = lines.pop();
  if (!capture?.startsWith("TEST_CAPTURE:"))
    throw new Error(`Missing fake SDK capture line: ${completed.stdout}`);
  return {
    result: JSON.parse(lines.join("\n")) as Record<string, unknown>,
    expressions: (
      JSON.parse(capture.slice("TEST_CAPTURE:".length)) as {
        expressions: unknown[];
      }
    ).expressions,
  };
};

test("fastener.stack executes the declared base stack against a pinned root context", () => {
  const prepared = prepare(baseData);
  const actual = runWithFakeSdk(prepared.request.code);

  assert.deepEqual(
    normalizeMeasurements(actual.result),
    expectedContract({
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
      torque: null,
      torqueStatus: "missing (not derived from diameter)",
      toolAccess: null,
      note: "Engagement is threadLength minus clamped stack; torque is a declared datum, never derived from diameter.",
    })
  );
  assert.deepEqual(actual.expressions, ["12 mm", "10 mm", "4 mm", "1.6 mm"]);
  assert.deepEqual(pythonFunctions(prepared.request.code), [
    "_fastener_contract",
    "_fastener_fields",
    "_fastener_mm",
    "_fastener_stack_core",
  ]);
  assert.doesNotMatch(
    prepared.request.code,
    /def _fastener_stack_(?:receptacle|bottoming|tool_)/
  );
  assert.match(prepared.request.code, /def _cad_basic_reference_ref_root\(/);
  assert.doesNotMatch(
    prepared.request.code,
    /def _cad_basic_reference_ref_full\(|def _cad_basic_reference_name\(/
  );
  assert.doesNotMatch(
    prepared.request.code,
    /def (?:resolve|describe|angle|point|entities)\(/
  );
});

test("fastener.stack executes the declared insert/recess input with a minimal closure", () => {
  const prepared = prepare(publicCatalogData);
  const actual = runWithFakeSdk(prepared.request.code);

  assert.deepEqual(
    normalizeMeasurements(actual.result),
    expectedContract({
      screw: {
        length: "12 mm",
        threadLength: "10 mm",
        majorDiameter: "3 mm",
        pitch: "0.5 mm",
        headDiameter: "6 mm",
      },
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
      receptacle: {
        kind: "insert",
        depth: "8 mm",
      },
      bottoming: { clearance: { value: 1.6, units: "mm" }, bottomed: false },
      torque: "0.5 N*m",
      torqueStatus: "declared",
      toolAccess: {
        diameter: { value: 4, units: "mm" },
        recessDiameter: { value: 5, units: "mm" },
        fits: true,
      },
      note: "Engagement is threadLength minus clamped stack; torque is a declared datum, never derived from diameter.",
    })
  );
  assert.deepEqual(actual.expressions, [
    "12 mm",
    "10 mm",
    "4 mm",
    "1.6 mm",
    "8 mm",
    "4 mm",
    "5 mm",
  ]);
  assert.deepEqual(pythonFunctions(prepared.request.code), [
    "_fastener_contract",
    "_fastener_fields",
    "_fastener_mm",
    "_fastener_stack_bottoming",
    "_fastener_stack_core",
    "_fastener_stack_receptacle_insert",
    "_fastener_stack_tool_recess",
  ]);
  assert.deepEqual(pythonTopLevelFunctions(prepared.request.code), [
    "_cad_basic_reference_ref_root",
    "_cad_document_design",
    "_cad_document_pin_fields",
    "_cad_document_target_identity",
    "_fastener_contract",
    "_fastener_fields",
    "_fastener_mm",
    "_fastener_stack_bottoming",
    "_fastener_stack_core",
    "_fastener_stack_receptacle_insert",
    "_fastener_stack_tool_recess",
  ]);
  assert.deepEqual(
    pythonClassMethods(prepared.request.code),
    expectedStackContextMethods
  );
  assert.match(
    prepared.request.code,
    /_CadQueryContext\(\n {4}_fastener_cast\('adsk\.core\.Document', doc\), design,\n {4}_cad_basic_reference_ref_root\)/
  );
  assert.doesNotMatch(
    prepared.request.code,
    /_cad_basic_reference_resolver, _cad_basic_reference_ref_root/
  );
  assert.doesNotMatch(
    prepared.request.code,
    /_cad_basic_reference_(?:resolver|root|data)\b/
  );
  assert.doesNotMatch(
    prepared.request.code,
    /def _fastener_stack_(?:receptacle_(?:nut|tapped|thread)|tool_plain)/
  );
});

test("fastener.stack executes the exact G16-03 consumer input with a minimal closure", () => {
  const prepared = prepare(publicConsumerData);
  const actual = runWithFakeSdk(prepared.request.code);

  assert.deepEqual(
    normalizeMeasurements(actual.result),
    expectedContract({
      screw: {
        length: "12 mm",
        threadLength: "10 mm",
        headDiameter: "6 mm",
      },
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
      receptacle: { kind: "insert", depth: "8 mm" },
      bottoming: { clearance: { value: 1.6, units: "mm" }, bottomed: false },
      torque: "0.5 N*m",
      torqueStatus: "declared",
      toolAccess: { diameter: { value: 5, units: "mm" } },
      note: "Engagement is threadLength minus clamped stack; torque is a declared datum, never derived from diameter.",
    })
  );
  assert.deepEqual(actual.expressions, [
    "12 mm",
    "10 mm",
    "4 mm",
    "1.6 mm",
    "8 mm",
    "5 mm",
  ]);
  assert.deepEqual(pythonTopLevelFunctions(prepared.request.code), [
    "_cad_basic_reference_ref_root",
    "_cad_document_design",
    "_cad_document_pin_fields",
    "_cad_document_target_identity",
    "_fastener_contract",
    "_fastener_fields",
    "_fastener_mm",
    "_fastener_stack_bottoming",
    "_fastener_stack_core",
    "_fastener_stack_receptacle_insert",
    "_fastener_stack_tool_plain",
  ]);
  assert.deepEqual(
    pythonClassMethods(prepared.request.code),
    expectedStackContextMethods
  );
  assert.deepEqual(
    [...prepared.request.code.matchAll(/^[ \t]*(\w+): TypeAlias\b/gm)].map(
      (match) => match[1]
    ),
    ["JsonValue", "JsonObject", "JsonRecord"]
  );
  assert.doesNotMatch(
    prepared.request.code,
    /_cad_basic_reference_(?:resolver|root|data)\b/
  );
  assert.match(
    prepared.request.code,
    /_CadQueryContext\(\n {4}_fastener_cast\('adsk\.core\.Document', doc\), design,\n {4}_cad_basic_reference_ref_root\)/
  );
});

test("fastener.stack specializes optional field guards for the exact GM16 payload", async () => {
  const prepared = prepare(publicCatalogData);
  const caller = prepared.request.code;

  assert.ok(
    caller.includes(
      '_fastener_stack_core(ctx, data, ("receptacle", "torque", "tool"), ("majorDiameter", "pitch", "headDiameter"), (("id",), ("id",)))'
    )
  );
  assert.ok(
    caller.includes(
      "_fastener_stack_receptacle_insert(data.get('receptacle'), (\"depth\",))"
    )
  );
  assert.ok(
    caller.includes(
      "result['toolAccess'] = _fastener_stack_tool_recess(ctx, data.get('tool'), ())"
    )
  );

  const native = preparePinnedPython(
    caller,
    prepared.request.document,
    prepared.request.resultMode,
    prepared.request.activateDocument
  );
  assert.ok(native.code.includes(JSON.stringify(caller)));

  const data = publicCatalogData as Record<string, JsonValue>;
  const screw = data["screw"] as Record<string, JsonValue>;
  const stack = data["stack"] as JsonValue[];
  const firstPart = stack[0] as Record<string, JsonValue>;
  const receptacle = data["receptacle"] as Record<string, JsonValue>;
  const tool = data["tool"] as Record<string, JsonValue>;
  const unsupportedInputs: JsonValue[] = [
    { ...data, chamfer: { entry: "0.2 mm" } },
    { ...data, gap: "0.1 mm" },
    { ...data, material: "A2-70" },
    { ...data, process: "torque wrench" },
    { ...data, screw: { ...screw, driver: "PH1" } },
    { ...data, screw: { ...screw, material: "A2-70" } },
    {
      ...data,
      stack: [{ ...firstPart, material: "FR-4" }, stack[1]!],
    },
    {
      ...data,
      receptacle: { ...receptacle, threadLength: "6 mm" },
    },
    { ...data, tool: { ...tool, length: "8 mm" } },
  ];

  for (const input of unsupportedInputs) {
    const changed = replaceEmbeddedData(caller, publicCatalogData, input);
    assert.throws(() => runWithFakeSdk(changed), /unsupported inputs/);
  }
});

test("fastener.stack retains ignored nut depth and plain-tool behavior without bottoming code", () => {
  const prepared = prepare({
    ...(baseData as Record<string, JsonValue>),
    receptacle: { kind: "nut", depth: "99 mm" },
    tool: { diameter: "5 mm", length: "8 mm" },
    torque: 0.5,
  });
  const actual = runWithFakeSdk(prepared.request.code);

  assert.equal(actual.result["status"], "pass");
  assert.equal(actual.result["bottoming"], null);
  assert.equal(actual.result["torque"], null);
  assert.equal(
    actual.result["torqueStatus"],
    "missing (not derived from diameter)"
  );
  assert.deepEqual(actual.result["toolAccess"], {
    diameter: { value: 5, units: "mm" },
  });
  assert.deepEqual(actual.expressions, [
    "12 mm",
    "10 mm",
    "4 mm",
    "1.6 mm",
    "5 mm",
  ]);
  assert.deepEqual(pythonFunctions(prepared.request.code), [
    "_fastener_contract",
    "_fastener_fields",
    "_fastener_mm",
    "_fastener_stack_core",
    "_fastener_stack_receptacle_nut",
    "_fastener_stack_tool_plain",
  ]);
  assert.doesNotMatch(prepared.request.code, /_fastener_stack_bottoming/);
  assert.doesNotMatch(prepared.request.code, /_fastener_stack_tool_recess/);
});

test("fastener.stack parses tapped-thread length without emitting unused bottoming logic", () => {
  const prepared = prepare({
    ...(baseData as Record<string, JsonValue>),
    receptacle: { kind: "tapped", threadLength: "6 mm" },
    chamfer: { entry: "ignored" },
    gap: "0.1 mm",
    material: "A2-70",
    process: "torque wrench",
  });
  const actual = runWithFakeSdk(prepared.request.code);

  assert.equal(actual.result["status"], "pass");
  assert.equal(actual.result["bottoming"], null);
  assert.deepEqual(actual.result["receptacle"], {
    kind: "tapped",
    threadLength: "6 mm",
  });
  assert.deepEqual(actual.expressions, [
    "12 mm",
    "10 mm",
    "4 mm",
    "1.6 mm",
    "6 mm",
  ]);
  assert.deepEqual(pythonFunctions(prepared.request.code), [
    "_fastener_contract",
    "_fastener_fields",
    "_fastener_mm",
    "_fastener_stack_core",
    "_fastener_stack_receptacle_tapped",
  ]);
  assert.doesNotMatch(prepared.request.code, /_fastener_stack_bottoming/);
});

test("fastener.stack reports blind-hole bottoming only for tapped/insert depth", () => {
  const prepared = prepare({
    ...(baseData as Record<string, JsonValue>),
    receptacle: { kind: "tapped", depth: "3 mm" },
  });
  const actual = runWithFakeSdk(prepared.request.code);

  assert.deepEqual(normalizeMeasurements(actual.result["bottoming"]), {
    clearance: { value: -3.4, units: "mm" },
    bottomed: true,
  });
  assert.deepEqual(actual.expressions, [
    "12 mm",
    "10 mm",
    "4 mm",
    "1.6 mm",
    "3 mm",
  ]);
});

test("fastener.stack reports a tool-recess miss and rejects undeclared screw fields", () => {
  const prepared = prepare({
    ...(baseData as Record<string, JsonValue>),
    screw: {
      length: "12 mm",
      threadLength: "10 mm",
      majorDiameter: "3 mm",
      pitch: "0.5 mm",
      headDiameter: "6 mm",
      driver: "PH1",
      material: "A2-70",
    },
    tool: { diameter: "6 mm", recess: "5 mm", length: "8 mm" },
  });
  const actual = runWithFakeSdk(prepared.request.code);

  assert.deepEqual(normalizeMeasurements(actual.result["toolAccess"]), {
    diameter: { value: 6, units: "mm" },
    recessDiameter: { value: 5, units: "mm" },
    fits: false,
  });
  assert.deepEqual(actual.result["screw"], {
    length: "12 mm",
    threadLength: "10 mm",
    majorDiameter: "3 mm",
    pitch: "0.5 mm",
    headDiameter: "6 mm",
    driver: "PH1",
    material: "A2-70",
  });
  assert.throws(
    () =>
      runWithFakeSdk(
        prepare({
          ...(baseData as Record<string, JsonValue>),
          screw: {
            length: "12 mm",
            threadLength: "10 mm",
            headHeight: "2 mm",
          },
        }).request.code
      ),
    /Missing inputs/
  );
});

test("fastener.stack rejects foreign document identity before evaluation", () => {
  const prepared = prepare(baseData);
  const completed = spawnSync(
    process.env["FMCAD_PYTHON"] ?? process.env["PYTHON"] ?? "python3",
    ["-I", "-S", "-B", "-c", fakeSdkRunner],
    {
      input: JSON.stringify({
        code: prepared.request.code,
        fixture: { creationId: "different-creation" },
      }),
      encoding: "utf8",
      timeout: 15_000,
    }
  );

  assert.equal(completed.error, undefined, completed.error?.message);
  assert.notEqual(completed.status, 0);
  assert.match(completed.stderr, /doc-id mismatch/);
  assert.doesNotMatch(completed.stdout, /TEST_CAPTURE:/);
});

test("fastener.stack Caller and Native Python payloads pass strict admission", async () => {
  const admission = createPythonAdmission({
    typingRoot: resolve(sourceRoot, "runtime/python/typing"),
    definitionsRoot:
      process.env["FMCAD_PYTHON_DEFINITIONS_ROOT"] ??
      resolve(sourceRoot, "runtime/python/typing"),
  });

  const cases: JsonValue[] = [
    baseData,
    {
      ...(baseData as Record<string, JsonValue>),
      receptacle: { kind: "nut", threadLength: "6 mm", depth: "99 mm" },
      tool: { diameter: "4 mm", length: "8 mm" },
    },
    publicCatalogData,
    publicConsumerData,
  ];
  for (const data of cases) {
    const prepared = prepare(data);
    assert.equal(prepared.request.activateDocument, false);
    const native = preparePinnedPython(
      prepared.request.code,
      prepared.request.document,
      prepared.request.resultMode,
      prepared.request.activateDocument
    );
    assert.doesNotMatch(native.code, /\.activate\(\)/);
    assert.doesNotMatch(native.code, /activeDocument/);
    assert.match(native.code, /_swarm_assert_target\(\)/);
    assert.ok(native.code.includes(JSON.stringify(prepared.request.code)));
    await admission.check(admission.prepare(prepared.request.code));
    await admission.check(admission.prepare(native.code));
  }
});

test("public MCP and IPC flow prepares the canonical Caller and Native payloads", async () => {
  const directory = mkdtempSync(join(os.tmpdir(), "fastener-stack-public-"));
  const sourceRoot = resolve(__dirname, "../..");
  const hostRuntime = createCadRuntime({
    sourceRoot,
    methods: loadCadMethodModules(resolve(__dirname, "../src/cad/methods")),
    detachTypeCheckSources: true,
  });
  const requests: ExecuteRequest[] = [];
  let submittedJob: JobView | undefined;
  const clientId = "fastener-stack-public-client";
  const input: OperationRequest = {
    requestId: "fastener-stack-public-gm16-canonical",
    operation: "fastener.stack",
    data: publicCatalogData,
    document: ownedPinV4,
  };
  const authority = createCadAdmissionContext({
    buildId: sha256("fastener-stack-public-flow"),
    journal: createCadObservationJournal(join(directory, "admission")),
    compile: hostRuntime.prepare,
    assertOwner: () => {},
    broker: {
      submit: async (_client, request) => {
        requests.push(request);
        submittedJob = {
          id: "fastener-stack-public-job",
          requestId: request.requestId,
          state: "queued",
          sourceHash: sha256(request.code),
        };
        return submittedJob;
      },
    },
  });
  const endpoint = join(directory, "broker.sock");
  const ipcMessages: unknown[] = [];
  const server = await listenBrokerIpc(
    endpoint,
    async (message) => {
      ipcMessages.push(message);
      if (message.method !== "cad-submit")
        throw new Error(`Unexpected IPC method: ${message.method}`);
      return authority.submit(message.clientId, message.input);
    },
    { assertOwner: () => {} }
  );

  try {
    const unexpected = async (): Promise<never> => {
      throw new Error("Unexpected broker or coordinator request");
    };
    const operationPort = createBrokerIpcClient(endpoint);
    const dispatch = createMcpDispatcher(
      {
        submit: unexpected,
        get: unexpected,
        cancel: unexpected,
        status: unexpected,
        control: unexpected,
      },
      clientId,
      { execute: unexpected },
      operationPort
    );
    const response = await dispatch({
      jsonrpc: "2.0",
      id: 1,
      method: "tools/call",
      params: { name: "execute_cad", arguments: input },
    });

    assert.ok(response && "result" in response);
    assert.equal(ipcMessages.length, 1);
    assert.deepEqual(ipcMessages[0], {
      version: 1,
      method: "cad-submit",
      clientId,
      input,
    });
    assert.deepEqual(input.data, publicCatalogData);
    assert.equal(requests.length, 1);
    assert.ok(submittedJob);
    assert.deepEqual(response, {
      jsonrpc: "2.0",
      id: 1,
      result: {
        content: [{ type: "text", text: JSON.stringify(submittedJob) }],
        structuredContent: submittedJob,
      },
    });

    const request = requests[0]!;
    assert.equal(
      request.requestId,
      hostOperationRequestId(clientId, input.requestId)
    );
    assert.deepEqual(request.document, ownedPinV4);
    assert.equal(request.activateDocument, false);
    assert.equal(request.resultMode, "none");
    assert.equal(submittedJob.sourceHash, sha256(request.code));
    assert.doesNotMatch(
      request.code,
      /TYPE_CHECKING|class _FastenerStackContext/
    );
    assert.doesNotMatch(request.code, /fastener\.schedule/);

    const context = await authority.resolve({
      request,
      hashes: {
        inputHash: sha256(JSON.stringify(request)),
        sourceHash: sha256(request.code),
      },
    });
    assert.ok(context?.typeCheckPrelude);
    assert.match(context.typeCheckPrelude, /_FastenerStackContext/);
    const native = preparePinnedPython(
      request.code,
      request.document,
      request.resultMode,
      request.activateDocument,
      request.documentBinding,
      [],
      context.typeCheckPrelude
    );
    assert.doesNotMatch(
      native.code,
      /TYPE_CHECKING|class _FastenerStackContext/
    );
    assert.doesNotMatch(native.code, /\.activate\(\)|activeDocument/);
    assert.match(native.admissionCode, /_FastenerStackContext/);
    assert.ok(native.code.includes(JSON.stringify(request.code)));
    assert.equal(native.sourceHash, sha256(request.code));
    assert.equal(native.wireHash, sha256(native.code));

    const admission = createPythonAdmission({
      typingRoot: resolve(sourceRoot, "runtime/python/typing"),
      definitionsRoot:
        process.env["FMCAD_PYTHON_DEFINITIONS_ROOT"] ??
        resolve(sourceRoot, "runtime/python/typing"),
    });
    await admission.check(admission.prepare(native.admissionCode));
  } finally {
    try {
      await server.close();
    } finally {
      rmSync(directory, { recursive: true, force: true });
    }
  }
});
