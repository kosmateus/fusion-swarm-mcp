import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { resolve } from "node:path";
import test from "node:test";
import { createCadRuntime } from "../src/cad";
import { cadEntityContextTypingSources } from "../src/cad/methods/shared/entity-context";
import {
  cadFastenerContractDefinitions,
  cadFastenerContractSources,
  cadFastenerContractTypingSources,
} from "../src/cad/methods/shared/fastener-contract";
import {
  cadFastenerStackDefinitions,
  cadFastenerStackLegacyDefinitions,
  cadFastenerStackLegacySources,
  cadFastenerStackSources,
  cadFastenerStackTypingSources,
} from "../src/cad/methods/shared/fastener-stack";
import type { CadMethodModule } from "../src/cad/types";
import type { DocumentPin, JsonValue } from "../src/contracts";

const sourceRoot = resolve(__dirname, "../..");
const document: DocumentPin = {
  name: "Fastener stack fixture",
  creationId: "fastener-stack-creation",
};
const typeCheckSources = [
  ...cadFastenerStackTypingSources,
  ...cadEntityContextTypingSources,
];

const methodFor = (data: JsonValue, legacy: boolean): CadMethodModule => ({
  operation: legacy ? "test.fastener.stack.legacy" : "test.fastener.stack.base",
  roots: ["_fastener_stack"],
  conditions: {},
  definitions: legacy
    ? cadFastenerStackLegacyDefinitions
    : cadFastenerStackDefinitions,
  sources: legacy ? cadFastenerStackLegacySources : cadFastenerStackSources,
  typeCheckSources,
  buildWrapper: () =>
    [
      "import json",
      "import re",
      "from typing import cast",
      "",
      "class _FastenerStackDocument:",
      "    def __init__(self):",
      "        self.name = 'Fastener stack fixture'",
      "        self.creationId = 'fastener-stack-creation'",
      "",
      "class _FastenerStackContext:",
      "    def __init__(self):",
      "        self.doc = _FastenerStackDocument()",
      "        self.root = object()",
      "        self.length_inputs: list[object] = []",
      "    def assert_identity(self) -> None:",
      "        return None",
      "    def ref(self, entity: object) -> dict[str, str]:",
      "        assert entity is self.root",
      "        return {'kind': 'component', 'name': 'root'}",
      "    def length(self, expression: object) -> float:",
      "        self.length_inputs.append(expression)",
      "        if not isinstance(expression, str):",
      "            raise ValueError('Dimension expressions must be strings')",
      "        match = re.fullmatch(r'\\s*([+-]?(?:\\d+(?:\\.\\d*)?|\\.\\d+))\\s*(mm|cm|m|in)\\s*', expression)",
      "        if match is None:",
      "            raise ValueError('Invalid or dimensionless length expression')",
      "        value = float(match.group(1))",
      "        unit = match.group(2)",
      "        return value * {'mm': 0.1, 'cm': 1.0, 'm': 100.0, 'in': 2.54}[unit]",
      "",
      `data = cast('JsonObject', json.loads(${JSON.stringify(JSON.stringify(data))}))`,
      "raw_ctx = _FastenerStackContext()",
      "ctx = cast('_FastenerStackContext', raw_ctx)",
      "ctx.assert_identity()",
      "result = _fastener_stack(ctx, data)",
      "ctx.assert_identity()",
      "print(json.dumps({'result': result, 'lengthInputs': raw_ctx.length_inputs}, allow_nan=False))",
      "",
    ].join("\n"),
});

const prepare = (data: JsonValue, legacy = false) => {
  const method = methodFor(data, legacy);
  return createCadRuntime({
    sourceRoot,
    methods: [method],
  }).prepare({
    operation: method.operation,
    data,
    document,
    requestId: "fastener-stack-shared-offline",
  });
};

const prepareBareContract = () => {
  const method: CadMethodModule = {
    operation: "test.fastener.contract",
    roots: ["_fastener_contract"],
    conditions: {},
    definitions: cadFastenerContractDefinitions,
    sources: cadFastenerContractSources,
    typeCheckSources: [
      ...cadFastenerContractTypingSources,
      ...cadEntityContextTypingSources,
    ],
    buildWrapper: () =>
      [
        "class _FastenerContractDocument:",
        "    name = 'Fastener contract fixture'",
        "    creationId = 'fastener-contract-creation'",
        "",
        "class _FastenerContractContext:",
        "    def __init__(self):",
        "        self.doc = _FastenerContractDocument()",
        "        self.root = object()",
        "    def ref(self, entity):",
        "        raise RuntimeError('root reference failed')",
        "",
        "ctx = _FastenerContractContext()",
        "result = _fastener_contract(ctx, 'fastener.stack', {'value': 1})",
        "",
      ].join("\n"),
  };
  return createCadRuntime({ sourceRoot, methods: [method] }).prepare({
    operation: method.operation,
    data: {},
    document,
    requestId: "fastener-contract-shared-offline",
  });
};

const run = (code: string) => {
  const result = spawnSync(
    process.env["FMCAD_PYTHON"] ?? process.env["PYTHON"] ?? "python3",
    [
      "-I",
      "-S",
      "-B",
      "-c",
      "import json,sys; request=json.load(sys.stdin); exec(compile(request['code'], '<fastener-stack-test>', 'exec'), {'__name__':'__main__'})",
    ],
    {
      input: JSON.stringify({ code }),
      encoding: "utf8",
      timeout: 15_000,
    }
  );
  assert.equal(result.error, undefined, result.error?.message);
  assert.equal(result.status, 0, result.stdout + result.stderr);
  return JSON.parse(result.stdout) as {
    result: Record<string, unknown>;
    lengthInputs: unknown[];
  };
};

const pythonFunctions = (code: string): string[] =>
  [...code.matchAll(/^def ([A-Za-z_][A-Za-z_0-9]*)\(/gm)]
    .map((match) => match[1] ?? "")
    .filter((name) => name.startsWith("_fastener"))
    .sort();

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

const example: JsonValue = {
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
  receptacle: { kind: "insert", depth: "8 mm", threadLength: "6 mm" },
  torque: "0.5 N*m",
  tool: { diameter: "4 mm", recess: "5 mm" },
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

test("shared fastener stack entry emits only the core and common result contract", () => {
  const prepared = prepare({
    schemaVersion: 1,
    frame: "component",
    screw: { length: "12 mm", threadLength: "10 mm" },
    stack: [{ thickness: "4 mm" }, { thickness: "1.6 mm" }],
  });
  const result = run(prepared.request.code);

  assert.deepEqual(
    normalizeMeasurements(result.result),
    expectedContract({
      screw: { length: "12 mm", threadLength: "10 mm" },
      clampedLength: { value: 5.6, units: "mm" },
      parts: [
        { id: null, thickness: { value: 4, units: "mm" }, material: null },
        { id: null, thickness: { value: 1.6, units: "mm" }, material: null },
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
  assert.deepEqual(result.lengthInputs, ["12 mm", "10 mm", "4 mm", "1.6 mm"]);
  assert.deepEqual(pythonFunctions(prepared.request.code), [
    "_fastener_contract",
    "_fastener_fields",
    "_fastener_mm",
    "_fastener_stack",
    "_fastener_stack_core",
  ]);
  assert.doesNotMatch(
    prepared.request.code,
    /def _fastener_stack_(?:receptacle_thread|bottoming|tool_)/
  );
  assert.doesNotMatch(
    prepared.request.code,
    /_fastener_stack_(?:receptacle_thread|bottoming|tool_)/
  );
});

test("legacy declared stack preserves receptacle depth, thread, tool recess and torque semantics", () => {
  const prepared = prepare(example, true);
  const result = run(prepared.request.code);

  assert.deepEqual(
    normalizeMeasurements(result.result),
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
      receptacle: { kind: "insert", depth: "8 mm", threadLength: "6 mm" },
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
  assert.deepEqual(result.lengthInputs, [
    "12 mm",
    "10 mm",
    "4 mm",
    "1.6 mm",
    "6 mm",
    "8 mm",
    "4 mm",
    "5 mm",
  ]);
  assert.deepEqual(pythonFunctions(prepared.request.code), [
    "_fastener_contract",
    "_fastener_fields",
    "_fastener_mm",
    "_fastener_stack",
    "_fastener_stack_bottoming",
    "_fastener_stack_core",
    "_fastener_stack_receptacle_thread",
    "_fastener_stack_tool_plain",
    "_fastener_stack_tool_recess",
  ]);
});

test("shared fastener stack reports engagement failure and preserves ignored nut depth", () => {
  const prepared = prepare(
    {
      schemaVersion: 1,
      frame: "component",
      screw: { length: "8 mm", threadLength: "4 mm" },
      stack: [{ thickness: "4 mm" }],
      receptacle: { kind: "nut", depth: "99 mm" },
      tool: { diameter: "5 mm" },
      torque: 0.5,
    },
    true
  );
  const result = run(prepared.request.code);

  assert.equal(result.result["status"], "fail");
  assert.equal(result.result["success"], false);
  assert.deepEqual(result.result["warnings"], [
    "No thread engagement: threadLength does not exceed the clamped stack",
  ]);
  assert.equal(result.result["bottoming"], null);
  assert.equal(result.result["torque"], null);
  assert.equal(
    result.result["torqueStatus"],
    "missing (not derived from diameter)"
  );
  assert.deepEqual(result.result["toolAccess"], {
    diameter: { value: 5, units: "mm" },
  });
  assert.deepEqual(result.lengthInputs, ["8 mm", "4 mm", "4 mm", "5 mm"]);
});

test("fastener contract preserves warnings and fails closed on root refs", () => {
  const prepared = prepareBareContract();
  const contractSource =
    prepared.request.code.match(
      /def _fastener_contract\([\s\S]*?(?=\n(?:def|class) |$)/
    )?.[0] ?? "";

  assert.deepEqual(pythonFunctions(prepared.request.code), [
    "_fastener_contract",
  ]);
  assert.match(contractSource, /component = ctx\.ref\(ctx\.root\)/);
  assert.match(contractSource, /'warnings': list\(warnings or \[\]\)/);
  assert.match(contractSource, /'affected': \[\]/);
  assert.doesNotMatch(contractSource, /try:|except |result_values|\.pop\(/);

  const result = spawnSync(
    process.env["FMCAD_PYTHON"] ?? process.env["PYTHON"] ?? "python3",
    [
      "-I",
      "-S",
      "-B",
      "-c",
      "import json,sys; request=json.load(sys.stdin); exec(compile(request['code'], '<fastener-contract-test>', 'exec'), {'__name__':'__main__'})",
    ],
    {
      input: JSON.stringify({ code: prepared.request.code }),
      encoding: "utf8",
      timeout: 15_000,
    }
  );
  assert.equal(result.error, undefined, result.error?.message);
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /RuntimeError: root reference failed/);
});
