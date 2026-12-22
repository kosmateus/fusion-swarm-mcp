import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { resolve } from "node:path";
import test from "node:test";
import { createCadRuntime, loadPackagedCadMethodModules } from "../src/cad";
import type { CadMethodBuildInput, CadMethodModule } from "../src/cad/types";
import type { DocumentPin, JsonValue } from "../src/contracts";
import { createPythonAdmission } from "../src/python";
import { preparePinnedPython } from "../src/runtime/python";
import { cadMethod } from "../src/cad/methods/mechanism-inspect";

const sourceRoot = resolve(__dirname, "../..");
const document: DocumentPin = {
  name: "Mechanism inspect fixture",
  creationId: "mechanism-inspect-creation",
};
const runtime = createCadRuntime({ sourceRoot, methods: [cadMethod] });
const packagedRuntime = createCadRuntime({
  sourceRoot,
  methods: loadPackagedCadMethodModules(),
});
const admission = createPythonAdmission({
  typingRoot: resolve(sourceRoot, "runtime/python/typing"),
});

const prepare = (data: JsonValue) =>
  runtime.prepare({
    operation: "mechanism.inspect",
    data,
    document,
    requestId: "mechanism-inspect-offline",
  });

const pythonHarness = resolve(
  sourceRoot,
  "tests/fixtures/cad-mechanism-inspect-test.py"
);

const execute = (code: string) => {
  const result = spawnSync(
    process.env["PYTHON"] ?? "python3",
    ["-I", "-S", "-B", pythonHarness],
    {
      input: JSON.stringify({ code, document }),
      encoding: "utf8",
      timeout: 15_000,
    }
  );
  assert.equal(result.error, undefined, result.error?.message);
  assert.equal(result.status, 0, result.stdout + result.stderr);
  return JSON.parse(result.stdout) as {
    error: { type: string; message: string } | null;
    result: Record<string, unknown> | null;
  };
};

const angle = (expression: string): number => {
  const [number, units] = expression.trim().split(/\s+/);
  const value = Number(number);
  return units === "deg" ? (value * Math.PI) / 180 : value;
};

const length = (expression: string): number => {
  const [number, units] = expression.trim().split(/\s+/);
  const value = Number(number);
  return units === "mm" ? value / 10 : value;
};

type OracleInput = {
  readonly type: "rotation" | "screw";
  readonly driver: string;
  readonly driven: string;
  readonly zeroPhase?: string;
  readonly drivenZero?: string;
  readonly ratio?: number;
  readonly lead?: string;
  readonly sign: number;
  readonly tolerance?: string;
};

/** Independent reference equations: these do not consult the payload registry. */
const oracle = (input: OracleInput) => {
  const driver = angle(input.driver);
  const zeroPhase = angle(input.zeroPhase ?? "0 deg");
  const drivenActual =
    input.type === "screw" ? length(input.driven) : angle(input.driven);
  const drivenZero =
    input.type === "screw"
      ? length(input.drivenZero ?? "0 mm")
      : angle(input.drivenZero ?? "0 deg");
  const ratio = input.type === "rotation" ? input.ratio! : null;
  const lead = input.type === "screw" ? length(input.lead!) : null;
  const expected =
    input.type === "screw"
      ? (lead! * (driver - zeroPhase)) / (2 * Math.PI) + drivenZero
      : ratio! * (driver - zeroPhase) + drivenZero;
  const residual = drivenActual - expected;
  const tolerance =
    input.tolerance === undefined
      ? undefined
      : input.type === "screw"
        ? length(input.tolerance)
        : angle(input.tolerance);
  const engaged = tolerance === undefined || Math.abs(residual) <= tolerance;
  const drivenUnits = input.type === "screw" ? "cm" : "rad";
  return {
    schemaVersion: 1,
    operation: "mechanism.inspect",
    status: engaged ? "pass" : "fail",
    success: engaged,
    documentIdentity: {
      creationId: document.creationId,
      name: document.name,
    },
    units: { length: "cm", angle: "rad" },
    frame: {
      space: "component",
      component: { kind: "component", name: "root" },
    },
    associativity: "snapshot",
    warnings: [],
    method: "GM17 mechanism coupling, stop and limit evaluation",
    limitations: [
      "Explicit evaluated track; angles may be unwrapped beyond 360 deg.",
      "Gear ratio and screw lead are distinct relationships.",
      "A disconnected follower is independent; engagement is never assumed.",
    ],
    provenance: {
      requirement: "GM17",
      source: "docs/MECHANISMS.md",
    },
    affected: [],
    actual: {
      driver: { value: driver, units: "rad" },
      driven: { value: drivenActual, units: drivenUnits },
    },
    expectedDriven: { value: expected, units: drivenUnits },
    residual: { value: residual, units: drivenUnits },
    engaged,
    type: input.type,
    ratio,
    lead,
    sign: input.sign,
    zeroPhase: { value: zeroPhase, units: "rad" },
  };
};

const functions = (code: string): string[] =>
  [...code.matchAll(/^def ([A-Za-z_][A-Za-z_0-9]*)\(/gm)]
    .map((match) => match[1] ?? "")
    .sort();

const classes = (code: string): string[] =>
  [...code.matchAll(/^ {4}class ([A-Za-z_][A-Za-z_0-9]*)\(/gm)].map(
    (match) => match[1] ?? ""
  );

const classMethods = (code: string): string[] =>
  [...code.matchAll(/^ {8}def ([A-Za-z_][A-Za-z_0-9]*)\(/gm)].map(
    (match) => match[1] ?? ""
  );

const selectedRoot = (data: JsonValue): string => {
  const roots = cadMethod.roots;
  const input: CadMethodBuildInput = { data, document };
  const selected = typeof roots === "function" ? roots(input) : roots;
  return selected.find((symbol) => symbol.startsWith("_mechanism_inspect_"))!;
};

const assertMinimalPayload = (
  code: string,
  root: string,
  screw: boolean,
  tolerance: boolean
): void => {
  assert.deepEqual(functions(code), [
    "_cad_document_design",
    "_mechanism_inspect_expression",
    "_mechanism_inspect_result",
    root,
  ]);
  assert.deepEqual(classes(code), ["_CadProducts"]);
  assert.deepEqual(classMethods(code), ["itemByProductType"]);
  assert.match(code, /def _mechanism_inspect_expression\(/);
  assert.match(code, /manager\.isValidExpression\(expression, units\)/);
  assert.match(code, /manager\.evaluateExpression\(expression, units\)/);
  assert.match(code, /_mechanism_inspect_isfinite/);
  assert.match(
    code,
    /if not isinstance\(expression, str\) or not expression\.strip\(\):/
  );
  assert.match(code, /if manager\.isValidExpression\(expression, "cm\/cm"\):/);
  assert.match(code, /print\(json\.dumps\(result, allow_nan=False\)\)/);
  assert.equal(
    code.includes("from math import pi as _mechanism_inspect_pi"),
    screw
  );
  assert.equal(code.includes("tolerance_expression"), tolerance);
  assert.match(
    code,
    /_cad_document_cast\("object", globals\(\)\["__swarm_document__"\]\)/
  );
  assert.match(code, /from typing import Protocol as _CAD_PROTOCOL/);
  assert.match(code, /class _CadProducts/);
  assert.doesNotMatch(
    code,
    /mechanism\.couple|mechanism\.stop-check|nativeMotionLink|drivenMeasured|driverRange|CAD_HANDLERS|import re|_mechanism_inspect_(?:track|stop_check)/
  );
  assert.doesNotMatch(code, /_CadPinDocument|_cad_document_target_identity/);
  assert.doesNotMatch(
    code,
    /class _CadDocument|_CadDataFile|_CadPinDocumentReferences/
  );
  if (!screw) assert.doesNotMatch(code, /_mechanism_inspect_pi/);
  if (!tolerance) assert.doesNotMatch(code, /_mechanism_inspect_.*tolerance/);
};

const runInput = (
  data: JsonValue,
  expected: OracleInput
): { code: string; result: Record<string, unknown> } => {
  const prepared = prepare(data);
  const response = execute(prepared.request.code);
  assert.equal(response.error, null, JSON.stringify(response.error));
  assert.ok(response.result);
  assert.deepEqual(response.result, oracle(expected));
  const root = selectedRoot(data);
  assertMinimalPayload(
    prepared.request.code,
    root,
    expected.type === "screw",
    expected.tolerance !== undefined
  );
  return { code: prepared.request.code, result: response.result };
};

test("mechanism.inspect rotation ratio reports matching residual and caller-owned identity", () => {
  const data = {
    schemaVersion: 1,
    frame: "component",
    coupling: {
      type: "rotation",
      ratio: -0.5,
      zeroPhase: "10 deg",
      drivenZero: "5 deg",
      ignoredHistoricalExtension: "not shipped",
    },
    driverValue: "100 deg",
    drivenValue: "-40 deg",
    tolerance: "0.01 deg",
  };
  const { code } = runInput(data, {
    type: "rotation",
    driver: "100 deg",
    driven: "-40 deg",
    zeroPhase: "10 deg",
    drivenZero: "5 deg",
    ratio: -0.5,
    sign: -1,
    tolerance: "0.01 deg",
  });
  assert.doesNotMatch(code, /ignoredHistoricalExtension|not shipped/);
});

test("mechanism.inspect tolerance reports disengagement and absent tolerance remains unbounded", () => {
  runInput(
    {
      schemaVersion: 1,
      frame: "component",
      coupling: { ratio: -0.5 },
      driverValue: "90 deg",
      drivenValue: "-30 deg",
      tolerance: "0.01 deg",
    },
    {
      type: "rotation",
      driver: "90 deg",
      driven: "-30 deg",
      ratio: -0.5,
      sign: -1,
      tolerance: "0.01 deg",
    }
  );
  runInput(
    {
      schemaVersion: 1,
      frame: "component",
      coupling: { ratio: 0.5 },
      driverValue: "90 deg",
      drivenValue: "100 deg",
    },
    {
      type: "rotation",
      driver: "90 deg",
      driven: "100 deg",
      ratio: 0.5,
      sign: 1,
    }
  );
});

test("mechanism.inspect compiles rotation gear teeth to only the ratio evaluator", () => {
  runInput(
    {
      schemaVersion: 1,
      frame: "component",
      coupling: { driverTeeth: 20, drivenTeeth: 40 },
      driverValue: "360 deg",
      drivenValue: "-180 deg",
    },
    {
      type: "rotation",
      driver: "360 deg",
      driven: "-180 deg",
      ratio: -0.5,
      sign: -1,
    }
  );
  runInput(
    {
      schemaVersion: 1,
      frame: "component",
      coupling: {
        driverTeeth: 20,
        drivenTeeth: 10,
        external: false,
      },
      driverValue: "90 deg",
      drivenValue: "180 deg",
    },
    {
      type: "rotation",
      driver: "90 deg",
      driven: "180 deg",
      ratio: 2,
      sign: 1,
    }
  );
});

test("mechanism.inspect screw uses lead per revolution and length tolerance", () => {
  runInput(
    {
      schemaVersion: 1,
      frame: "component",
      coupling: {
        type: "screw",
        lead: "5 mm",
        drivenZero: "1 mm",
      },
      driverValue: "360 deg",
      drivenValue: "6 mm",
      tolerance: "0.1 mm",
    },
    {
      type: "screw",
      driver: "360 deg",
      driven: "6 mm",
      lead: "5 mm",
      drivenZero: "1 mm",
      sign: 1,
      tolerance: "0.1 mm",
    }
  );
  runInput(
    {
      schemaVersion: 1,
      frame: "component",
      coupling: { type: "screw", lead: "5 mm" },
      driverValue: "720 deg",
      drivenValue: "10 mm",
    },
    {
      type: "screw",
      driver: "720 deg",
      driven: "10 mm",
      lead: "5 mm",
      sign: 1,
    }
  );
});

test("mechanism.inspect rejects invalid public shapes before emitting a caller", () => {
  const invalid: readonly [JsonValue, RegExp][] = [
    [
      {
        schemaVersion: 1,
        frame: "component",
        coupling: { ratio: 1 },
        driverValue: "1 rad",
      },
      /Missing inputs: \['drivenValue'\]/,
    ],
    [
      {
        schemaVersion: 1,
        frame: "component",
        coupling: { ratio: 1 },
        driverValue: "1 rad",
        drivenValue: "1 rad",
        extra: true,
      },
      /unsupported inputs: \['extra'\]/,
    ],
    [
      {
        schemaVersion: true,
        frame: "component",
        coupling: { ratio: 1 },
        driverValue: "1 rad",
        drivenValue: "1 rad",
      },
      /schemaVersion:1 and frame:component/,
    ],
    [
      {
        schemaVersion: 1,
        frame: "root",
        coupling: { ratio: 1 },
        driverValue: "1 rad",
        drivenValue: "1 rad",
      },
      /schemaVersion:1 and frame:component/,
    ],
    [
      {
        schemaVersion: 1,
        frame: "component",
        coupling: { type: "unsupported", ratio: 1 },
        driverValue: "1 rad",
        drivenValue: "1 rad",
      },
      /coupling.type must be rotation or screw/,
    ],
    [
      {
        schemaVersion: 1,
        frame: "component",
        coupling: { type: null, ratio: 1 },
        driverValue: "1 rad",
        drivenValue: "1 rad",
      },
      /coupling.type must be rotation or screw/,
    ],
    [
      {
        schemaVersion: 1,
        frame: "component",
        coupling: { ratio: true },
        driverValue: "1 rad",
        drivenValue: "1 rad",
      },
      /ratio must be a finite number/,
    ],
    [
      {
        schemaVersion: 1,
        frame: "component",
        coupling: { driverTeeth: 20 },
        driverValue: "1 rad",
        drivenValue: "1 rad",
      },
      /Provide both driverTeeth and drivenTeeth/,
    ],
    [
      {
        schemaVersion: 1,
        frame: "component",
        coupling: { driverTeeth: true, drivenTeeth: 20 },
        driverValue: "1 rad",
        drivenValue: "1 rad",
      },
      /driverTeeth and drivenTeeth must be positive integers/,
    ],
    [
      {
        schemaVersion: 1,
        frame: "component",
        coupling: { driverTeeth: 1e308, drivenTeeth: 20 },
        driverValue: "1 rad",
        drivenValue: "1 rad",
      },
      /driverTeeth and drivenTeeth must be positive integers/,
    ],
    [
      {
        schemaVersion: 1,
        frame: "component",
        coupling: { driverTeeth: 20, drivenTeeth: 40, external: "false" },
        driverValue: "1 rad",
        drivenValue: "1 rad",
      },
      /external must be boolean/,
    ],
    [
      {
        schemaVersion: 1,
        frame: "component",
        coupling: { type: "screw" },
        driverValue: "1 rad",
        drivenValue: "1 cm",
      },
      /coupling\.lead must be a nonempty dimension expression/,
    ],
    [
      {
        schemaVersion: 1,
        frame: "component",
        coupling: { ratio: 1 },
        driverValue: "1 rad",
        drivenValue: "1 rad",
        tolerance: null,
      },
      /tolerance must be a nonempty dimension expression/,
    ],
  ];
  for (const [data, error] of invalid)
    assert.throws(() => prepare(data), error);
});

test("mechanism.inspect expression and arithmetic guards fail before returning non-finite results", () => {
  for (const driverValue of ["1", "one orbit", "1e309 deg"]) {
    const prepared = prepare({
      schemaVersion: 1,
      frame: "component",
      coupling: { ratio: 1 },
      driverValue,
      drivenValue: "1 deg",
    });
    const response = execute(prepared.request.code);
    assert.equal(response.result, null);
    assert.ok(response.error);
    assert.match(
      response.error.message,
      driverValue === "1"
        ? /Dimensionless expression/
        : driverValue === "one orbit"
          ? /Invalid or incompatible expression/
          : /non-finite value/
    );
  }

  const zeroLead = prepare({
    schemaVersion: 1,
    frame: "component",
    coupling: { type: "screw", lead: "0 mm" },
    driverValue: "360 deg",
    drivenValue: "0 mm",
  });
  assert.equal(
    execute(zeroLead.request.code).error?.message,
    "screw lead must be positive"
  );

  const overflow = prepare({
    schemaVersion: 1,
    frame: "component",
    coupling: { ratio: 1e308 },
    driverValue: "1e308 rad",
    drivenValue: "0 rad",
  });
  assert.equal(
    execute(overflow.request.code).error?.message,
    "Coupling inspection result must be finite"
  );
});

test("mechanism.inspect payload closure is input-specific and its guards are tied to the exact request", async () => {
  const cases: readonly {
    data: JsonValue;
    screw: boolean;
    tolerance: boolean;
  }[] = [
    {
      data: {
        schemaVersion: 1,
        frame: "component",
        coupling: { ratio: -0.5 },
        driverValue: "90 deg",
        drivenValue: "-45 deg",
      },
      screw: false,
      tolerance: false,
    },
    {
      data: {
        schemaVersion: 1,
        frame: "component",
        coupling: { ratio: -0.5 },
        driverValue: "90 deg",
        drivenValue: "-45 deg",
        tolerance: "0.01 deg",
      },
      screw: false,
      tolerance: true,
    },
    {
      data: {
        schemaVersion: 1,
        frame: "component",
        coupling: { type: "screw", lead: "5 mm" },
        driverValue: "360 deg",
        drivenValue: "5 mm",
      },
      screw: true,
      tolerance: false,
    },
    {
      data: {
        schemaVersion: 1,
        frame: "component",
        coupling: { type: "screw", lead: "5 mm" },
        driverValue: "360 deg",
        drivenValue: "5 mm",
        tolerance: "0.1 mm",
      },
      screw: true,
      tolerance: true,
    },
  ];

  for (const candidate of cases) {
    const prepared = prepare(candidate.data);
    const root = selectedRoot(candidate.data);
    assertMinimalPayload(
      prepared.request.code,
      root,
      candidate.screw,
      candidate.tolerance
    );
    assert.equal(prepared.request.resultMode, "none");
    assert.equal(prepared.request.activateDocument, false);
    assert.equal(prepared.request.documentBinding, "__swarm_document__");
    assert.deepEqual(prepared.request.document, document);
    assert.equal(
      prepared.sourceHash,
      createHash("sha256").update(prepared.request.code, "utf8").digest("hex")
    );

    const native = preparePinnedPython(
      prepared.request.code,
      prepared.request.document,
      prepared.request.resultMode,
      prepared.request.activateDocument,
      prepared.request.documentBinding
    );
    assert.equal(native.sourceHash, prepared.sourceHash);
    assert.equal(
      native.wireHash,
      createHash("sha256").update(native.code, "utf8").digest("hex")
    );
    assert.match(native.code, /DOCUMENT_IDENTITY_MISMATCH/);
    assert.match(native.code, /__swarm_document__/);
    assert.doesNotMatch(native.code, /_swarm_scope\.get/);
    await admission.check(admission.prepare(native.code));
  }
});

test("mechanism.inspect exact closure catches missing and unrelated definitions", () => {
  const data = {
    schemaVersion: 1,
    frame: "component",
    coupling: { ratio: -0.5 },
    driverValue: "90 deg",
    drivenValue: "-45 deg",
  };
  const input = {
    operation: "mechanism.inspect",
    data,
    document,
    requestId: "mechanism-inspect-closure",
  };

  const missingExpression: CadMethodModule = {
    ...cadMethod,
    definitions: cadMethod.definitions.filter(
      ({ symbol }) => symbol !== "_mechanism_inspect_expression"
    ),
  };
  assert.throws(
    () =>
      createCadRuntime({
        sourceRoot,
        methods: [missingExpression],
      }).prepare(input),
    /Missing payload definition: _mechanism_inspect_expression/
  );

  const missingResult: CadMethodModule = {
    ...cadMethod,
    definitions: cadMethod.definitions.filter(
      ({ symbol }) => symbol !== "_mechanism_inspect_result"
    ),
  };
  assert.throws(
    () =>
      createCadRuntime({
        sourceRoot,
        methods: [missingResult],
      }).prepare(input),
    /Missing payload definition: _mechanism_inspect_result/
  );

  const missingPi: CadMethodModule = {
    ...cadMethod,
    definitions: cadMethod.definitions.filter(
      ({ symbol }) => symbol !== "_mechanism_inspect_pi"
    ),
  };
  assert.throws(
    () =>
      createCadRuntime({
        sourceRoot,
        methods: [missingPi],
      }).prepare({
        ...input,
        data: {
          schemaVersion: 1,
          frame: "component",
          coupling: { type: "screw", lead: "5 mm" },
          driverValue: "360 deg",
          drivenValue: "5 mm",
        },
      }),
    /Missing payload definition: _mechanism_inspect_pi/
  );

  const overbroad: CadMethodModule = {
    ...cadMethod,
    roots: (buildInput) => {
      const selected =
        typeof cadMethod.roots === "function"
          ? cadMethod.roots(buildInput)
          : cadMethod.roots;
      return [...selected, "_mechanism_inspect_pi"];
    },
  };
  const overbroadPayload = createCadRuntime({
    sourceRoot,
    methods: [overbroad],
  }).prepare(input).request.code;
  assert.throws(
    () =>
      assertMinimalPayload(overbroadPayload, selectedRoot(data), false, false),
    assert.AssertionError
  );
  assert.match(
    overbroadPayload,
    /from math import pi as _mechanism_inspect_pi/
  );
  assert.doesNotMatch(prepare(data).request.code, /_mechanism_inspect_pi/);
});

test("packaged CAD registry exposes the declared operation on its shared prepare path", () => {
  assert.ok(
    loadPackagedCadMethodModules().some(
      ({ operation }) => operation === "mechanism.inspect"
    )
  );
  const data = {
    schemaVersion: 1,
    frame: "component",
    coupling: { ratio: -0.5 },
    driverValue: "90 deg",
    drivenValue: "-45 deg",
  };
  const packaged = packagedRuntime.prepare({
    operation: "mechanism.inspect",
    data,
    document,
    requestId: "mechanism-inspect-packaged",
  });
  assert.equal(packaged.operation, "mechanism.inspect");
  assert.match(packaged.request.code, /_mechanism_inspect_rotation\(/);
});
