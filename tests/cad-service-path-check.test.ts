import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { resolve } from "node:path";
import test from "node:test";
import { createCadRuntime } from "../src/cad";
import { cadMethod } from "../src/cad/methods/service-path-check";
import type { DocumentPin, JsonValue } from "../src/contracts";
import { createPythonAdmission } from "../src/python";
import { preparePinnedPython } from "../src/runtime/python";

const sourceRoot = resolve(__dirname, "../..");
const document: DocumentPin = {
  name: "Service path-check offline fixture",
  creationId: "service-path-check-offline",
};
const runtime = createCadRuntime({ sourceRoot, methods: [cadMethod] });

// Frozen from the historical GM27 offline oracle cases, not derived from the
// method source registry or generated payload.
const tankWithdrawal: JsonValue = {
  schemaVersion: 1,
  part: {
    name: "tank",
    outline: [
      ["-10 mm", "0 mm"],
      ["10 mm", "0 mm"],
      ["10 mm", "20 mm"],
      ["-10 mm", "20 mm"],
    ],
  },
  direction: [0, 1],
  distance: "30 mm",
  obstacles: [
    {
      name: "wall",
      outline: [
        ["15 mm", "0 mm"],
        ["30 mm", "0 mm"],
        ["30 mm", "50 mm"],
        ["15 mm", "50 mm"],
      ],
    },
  ],
};

const trappedPart: JsonValue = {
  schemaVersion: 1,
  part: {
    name: "plug",
    outline: [
      ["-5 mm", "0 mm"],
      ["5 mm", "0 mm"],
      ["5 mm", "10 mm"],
      ["-5 mm", "10 mm"],
    ],
  },
  direction: [0, 1],
  distance: "20 mm",
  obstacles: [
    {
      name: "cage",
      outline: [
        ["-3 mm", "12 mm"],
        ["3 mm", "12 mm"],
        ["3 mm", "30 mm"],
        ["-3 mm", "30 mm"],
      ],
    },
  ],
};

const prepare = (data: JsonValue) =>
  runtime.prepare({
    operation: "service.path-check",
    data,
    document,
    requestId: "service-path-check-offline",
  });

const pythonHarness = (code: string) => String.raw`
import contextlib, io, json, math, sys, types

adsk = types.ModuleType("adsk")
adsk.__path__ = []
adsk.core = types.ModuleType("adsk.core")
adsk.fusion = types.ModuleType("adsk.fusion")
sys.modules.update({"adsk": adsk, "adsk.core": adsk.core, "adsk.fusion": adsk.fusion})

class UnitsManager:
    def isValidExpression(self, expression, units):
        parts = expression.strip().split()
        if len(parts) not in (1, 2):
            return False
        try:
            float(parts[0])
        except ValueError:
            return False
        if len(parts) == 1:
            return units == "cm/cm"
        return (units == "cm" and parts[1] in ("cm", "mm", "m")) or (
            units == "cm/cm" and parts[1] == "cm/cm"
        )
    def evaluateExpression(self, expression, units):
        parts = expression.strip().split()
        value = float(parts[0])
        unit = parts[1] if len(parts) == 2 else None
        if unit == "mm":
            return value * 0.1
        if unit == "m":
            return value * 100.0
        return value

design = types.SimpleNamespace(unitsManager=UnitsManager(), rootComponent=object())
adsk.fusion.Design = types.SimpleNamespace(
    cast=lambda value: design if value is design else None
)

class Documents:
    def __init__(self, values):
        self.values, self.count = values, len(values)
    def item(self, index):
        return self.values[index]

class Document:
    def __init__(self, name, creation_id, products):
        self.name, self.creationId, self.products = name, creation_id, products
        self.isValid = True
        self.allDocumentReferences = types.SimpleNamespace(count=0)

target = Document(
    ${JSON.stringify(document.name)},
    ${JSON.stringify(document.creationId)},
    types.SimpleNamespace(
        itemByProductType=lambda kind: design if kind == "DesignProductType" else None
    ),
)
peer = Document(
    "Unselected peer",
    "service-path-check-peer",
    types.SimpleNamespace(itemByProductType=lambda kind: None),
)
app = types.SimpleNamespace(documents=Documents([peer, target]), activeDocument=peer)
adsk.core.Application = types.SimpleNamespace(get=lambda: app)

captured = io.StringIO()
try:
    with contextlib.redirect_stdout(captured):
        exec(
            compile(${JSON.stringify(code)}, "<service-path-check-payload>", "exec"),
            {"__swarm_document__": target},
        )
    outcome = {"result": json.loads(captured.getvalue())}
except Exception as error:
    outcome = {"errorType": type(error).__name__, "error": str(error)}
outcome["activeIsPeer"] = app.activeDocument is peer
print(json.dumps(outcome))
`;

const runPython = (code: string): Record<string, unknown> => {
  const result = spawnSync(
    process.env["PYTHON"] ?? "python3",
    ["-I", "-S", "-B", "-c", pythonHarness(code)],
    { encoding: "utf8", timeout: 15_000, maxBuffer: 1024 * 1024 }
  );
  assert.equal(result.error, undefined, result.error?.message);
  assert.equal(result.status, 0, result.stdout + result.stderr);
  return JSON.parse(result.stdout) as Record<string, unknown>;
};

const checkAdmission = async (code: string): Promise<void> => {
  const admission = createPythonAdmission({
    typingRoot: resolve(sourceRoot, "runtime/python/typing"),
  });
  try {
    await admission.check(admission.prepare(code));
  } catch (error: unknown) {
    const detail =
      error instanceof Error && "pythonCheck" in error
        ? error.pythonCheck
        : error;
    throw new Error(JSON.stringify(detail, null, 2), { cause: error });
  }
};

const emittedFunctions = (source: string): string[] =>
  [...source.matchAll(/^def (_[A-Za-z_][A-Za-z_0-9]*)\(/gm)]
    .map((match) => match[1] ?? "")
    .sort();

const assertMinimalFunctions = (
  source: string,
  expected: readonly string[]
): void => assert.deepEqual(emittedFunctions(source), [...expected].sort());

const emittedClasses = (source: string): string[] =>
  [...source.matchAll(/^ {4}class (_[A-Za-z_][A-Za-z_0-9]*)\(/gm)]
    .map((match) => match[1] ?? "")
    .sort();

const emittedImports = (source: string): string[] =>
  source
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => /^(?:from|import) /.test(line))
    .sort();

const withoutPythonFunction = (source: string, name: string): string => {
  const lines = source.split("\n");
  const start = lines.findIndex((line) => line.startsWith(`def ${name}(`));
  assert.ok(start >= 0, `missing function ${name}`);
  const next = lines.findIndex(
    (line, index) => index > start && line.startsWith("def ")
  );
  return [
    ...lines.slice(0, start),
    ...lines.slice(next < 0 ? lines.length : next),
  ].join("\n");
};

const resultOf = (outcome: Record<string, unknown>) => {
  assert.equal(outcome["errorType"], undefined, String(outcome["error"]));
  assert.equal(outcome["activeIsPeer"], true);
  const result = outcome["result"];
  assert.ok(
    result !== null && typeof result === "object" && !Array.isArray(result)
  );
  return result as Record<string, unknown>;
};

const pointDistanceFunctions = [
  "_service_path_check_point_in_polygon",
  "_service_path_check_point_segment_distance",
  "_service_path_check_point_polygon_distance",
  "_service_path_check_polygon_distance",
] as const;

const expectedClasses = ["_CadProducts", "_SheetRecipeUnitsManager"] as const;
const expectedImports = [
  "from typing import cast as _cad_document_cast",
  "import adsk.fusion as _cad_document_fusion",
  "from typing import TYPE_CHECKING",
  "from collections.abc import Callable",
  "from typing import Protocol as _CAD_PROTOCOL",
  "from typing import Protocol as _sheet_recipe_Protocol",
  "import math as _sheet_recipe_math",
  "import re as _sheet_recipe_re",
  "from typing import cast as _sheet_recipe_cast",
  "import json",
].sort();

test("service.path-check emits only the length and document code for an obstacle-free path", () => {
  const input: JsonValue = {
    part: {
      outline: [
        ["0 mm", "0 mm"],
        ["10 mm", "0 mm"],
        ["10 mm", "20 mm"],
      ],
    },
    direction: [0, 1],
    distance: "30 mm",
  };
  const prepared = prepare(input);
  assert.deepEqual(emittedFunctions(prepared.request.code), [
    "_cad_document_design",
    "_sheet_recipe_expression",
    "_sheet_recipe_length",
  ]);
  assert.deepEqual(emittedClasses(prepared.request.code), expectedClasses);
  assert.deepEqual(emittedImports(prepared.request.code), expectedImports);
  assert.doesNotMatch(
    prepared.request.code,
    /_service_path_check_|_CadPin|import adsk\.core|tool\.access|fixture\.access|assembly\.sequence/
  );
  assert.match(
    prepared.request.code,
    /clearance_at_stations: list\[float \| None\] = \[None\] \* \(samples \+ 1\)/
  );
  assert.doesNotMatch(prepared.request.code, /for sample_index in range/);
});

test("service.path-check selects only polygon distance for obstacle inputs and specializes span branches", () => {
  const prepared = prepare(tankWithdrawal);
  assert.deepEqual(emittedFunctions(prepared.request.code), [
    "_cad_document_design",
    ...pointDistanceFunctions.slice().sort(),
    "_sheet_recipe_expression",
    "_sheet_recipe_length",
  ]);
  assert.deepEqual(emittedClasses(prepared.request.code), expectedClasses);
  assert.deepEqual(emittedImports(prepared.request.code), expectedImports);
  assert.doesNotMatch(prepared.request.code, /obstacle_0_span_(?:start|end)/);
  assert.doesNotMatch(
    prepared.request.code,
    /_service_path_check_seg_intersect|_sequence_|tool\.access|fixture\.access/
  );
  assert.match(prepared.request.code, /best_clearance = obstacle_0_clearance/);
  assert.doesNotMatch(
    prepared.request.code,
    /best_clearance is None or obstacle_0_clearance/
  );

  const spanInput: JsonValue = {
    part: {
      outline: [
        ["0 mm", "0 mm"],
        ["5 mm", "0 mm"],
        ["5 mm", "5 mm"],
      ],
    },
    direction: [1, 0],
    distance: "20 mm",
    obstacles: [
      {
        name: "late obstacle",
        outline: [
          ["30 mm", "0 mm"],
          ["40 mm", "0 mm"],
          ["40 mm", "10 mm"],
        ],
        span: ["5 mm", "15 mm"],
      },
    ],
  };
  const spanCode = prepare(spanInput).request.code;
  assert.match(spanCode, /obstacle_0_span_start: float/);
  assert.match(spanCode, /obstacle_0_span_end: float/);
  assert.match(
    spanCode,
    /if obstacle_0_span_start <= station <= obstacle_0_span_end:/
  );
  assert.match(spanCode, /best_clearance is None or obstacle_0_clearance/);
});

test("service.path-check matches the frozen GM27 tank and trapped-part oracles", () => {
  const tank = resultOf(runPython(prepare(tankWithdrawal).request.code));
  assert.equal(tank["schemaVersion"], 1);
  assert.equal(tank["operation"], "service.path-check");
  assert.equal(tank["status"], "pass");
  assert.equal(tank["success"], true);
  assert.equal(tank["feasible"], true);
  assert.equal(tank["blocked"], false);
  assert.equal(tank["minClearance"], 0.5);
  assert.deepEqual(tank["blockers"], []);
  assert.equal(tank["samples"], 20);
  assert.equal(tank["withdrawalDistance"], 3);
  assert.deepEqual(tank["sweptBounds"], {
    min: [-1, 0],
    max: [1, 5],
  });
  assert.deepEqual(tank["documentIdentity"], {
    name: document.name,
  });
  assert.deepEqual(tank["frame"], {
    space: "component",
    component: { kind: "component", name: "root" },
  });
  assert.deepEqual(tank["units"], { length: "cm", angle: "rad" });
  assert.deepEqual(tank["warnings"], []);
  assert.deepEqual(tank["affected"], []);
  assert.equal(
    tank["method"],
    "GM27 local assembly-sequence/service/tool/fixture geometry recipe"
  );
  assert.deepEqual(tank["limitations"], [
    "An exploded endpoint is not a feasible insertion path; swept access is sampled along the withdrawal and reported as bounds, never a continuous proof.",
    "Flexible media (wires/hoses) are never rigidized into assembly joints; they are recorded as disconnection prerequisites only.",
    "A cylindrical tool envelope is a simplification, not a full fingers/grip model.",
  ]);
  assert.deepEqual(tank["provenance"], {
    requirement: "GM27",
    source: "docs/ASSEMBLY_SEQUENCE.md",
  });
  const tankClearances = tank["clearanceAtStations"];
  assert.ok(Array.isArray(tankClearances));
  assert.equal(tankClearances.length, 21);
  assert.ok(tankClearances.every((clearance) => clearance === 0.5));

  const normalized = resultOf(
    runPython(
      prepare({
        part: {
          outline: [
            ["0 mm", "0 mm"],
            ["10 mm", "0 mm"],
            ["10 mm", "10 mm"],
          ],
        },
        direction: [3, 4],
        distance: "10 mm",
      }).request.code
    )
  );
  assert.deepEqual(normalized["sweptBounds"], {
    min: [0, 0],
    max: [1.6, 1.8],
  });

  const trapped = resultOf(runPython(prepare(trappedPart).request.code));
  assert.equal(trapped["status"], "fail");
  assert.equal(trapped["success"], false);
  assert.equal(trapped["feasible"], false);
  assert.equal(trapped["blocked"], true);
  assert.ok(
    typeof trapped["minClearance"] === "number" && trapped["minClearance"] < 0
  );
  assert.deepEqual(trapped["blockers"], ["cage"]);
});

test("service.path-check preserves sampled no-active-span and clearance-threshold behavior", () => {
  const base: JsonValue = {
    part: {
      outline: [
        ["0 mm", "0 mm"],
        ["10 mm", "0 mm"],
        ["10 mm", "10 mm"],
      ],
    },
    direction: [0, 1],
    distance: "20 mm",
    samples: 4,
    obstacles: [
      {
        name: "not yet present",
        outline: [
          ["20 mm", "20 mm"],
          ["30 mm", "20 mm"],
          ["30 mm", "30 mm"],
        ],
        span: ["30 mm", "40 mm"],
      },
    ],
  };
  const noActiveSpan = resultOf(runPython(prepare(base).request.code));
  assert.equal(noActiveSpan["feasible"], true);
  assert.equal(noActiveSpan["minClearance"], null);
  assert.deepEqual(noActiveSpan["clearanceAtStations"], [
    null,
    null,
    null,
    null,
    null,
  ]);

  const clearanceInput: JsonValue = {
    ...(tankWithdrawal as Record<string, JsonValue>),
    minimumClearance: "6 mm",
    samples: 4,
  };
  const clearance = resultOf(runPython(prepare(clearanceInput).request.code));
  assert.equal(clearance["feasible"], false);
  assert.equal(clearance["blocked"], true);
  assert.equal(clearance["minClearance"], 0.5);
  assert.deepEqual(clearance["blockers"], ["wall"]);
  assert.equal((clearance["clearanceAtStations"] as unknown[]).length, 5);
});

test("service.path-check combines multiple obstacle clearances without an optional-minimum branch", () => {
  const input: JsonValue = {
    part: {
      outline: [
        ["0 mm", "0 mm"],
        ["10 mm", "0 mm"],
        ["10 mm", "10 mm"],
        ["0 mm", "10 mm"],
      ],
    },
    direction: [1, 0],
    distance: "20 mm",
    minimumClearance: "1 mm",
    samples: 2,
    obstacles: [
      {
        name: "end wall",
        outline: [
          ["30 mm", "0 mm"],
          ["40 mm", "0 mm"],
          ["40 mm", "10 mm"],
          ["30 mm", "10 mm"],
        ],
      },
      {
        name: "mid wall",
        outline: [
          ["15 mm", "0 mm"],
          ["25 mm", "0 mm"],
          ["25 mm", "10 mm"],
          ["15 mm", "10 mm"],
        ],
        span: ["5 mm", "15 mm"],
      },
    ],
  };
  const caller = prepare(input).request.code;
  assert.match(caller, /if obstacle_1_clearance < best_clearance:/);
  assert.doesNotMatch(caller, /best_clearance is None or obstacle_1_clearance/);
  const result = resultOf(runPython(caller));
  assert.equal(result["feasible"], false);
  assert.equal(result["blocked"], true);
  assert.deepEqual(result["blockers"], ["end wall", "mid wall"]);
});

test("service.path-check minimum assertions catch missing helpers and foreign code", () => {
  const prepared = prepare(tankWithdrawal);
  const expected = [
    "_cad_document_design",
    ...pointDistanceFunctions,
    "_sheet_recipe_expression",
    "_sheet_recipe_length",
  ];
  assertMinimalFunctions(prepared.request.code, expected);

  const missingDistance = withoutPythonFunction(
    prepared.request.code,
    "_service_path_check_point_segment_distance"
  );
  assert.throws(
    () => assertMinimalFunctions(missingDistance, expected),
    assert.AssertionError
  );
  const missingHelperResult = runPython(missingDistance);
  assert.equal(missingHelperResult["errorType"], "NameError");
  assert.match(String(missingHelperResult["error"]), /point_segment_distance/);

  const foreignMethod = `${prepared.request.code}\ndef _tool_access() -> None:\n    return None\n`;
  assert.throws(
    () => assertMinimalFunctions(foreignMethod, expected),
    assert.AssertionError
  );
});

test("service.path-check rejects invalid inputs and nonpositive evaluated values", () => {
  const valid: Record<string, JsonValue> = {
    part: {
      outline: [
        ["0 mm", "0 mm"],
        ["10 mm", "0 mm"],
        ["10 mm", "10 mm"],
      ],
    },
    direction: [1, 0],
    distance: "10 mm",
  };
  assert.throws(
    () => prepare({ ...valid, direction: [0, 0] }),
    /direction cannot be zero/
  );
  assert.throws(
    () => prepare({ ...valid, samples: 0 }),
    /samples must be a positive integer/
  );
  assert.throws(
    () => prepare({ ...valid, unsupported: true }),
    /unsupported inputs/
  );
  assert.throws(
    () => prepare({ ...valid, schemaVersion: 2 }),
    /schemaVersion 1 is required/
  );

  const zeroDistance = runPython(
    prepare({ ...valid, distance: "0 mm" }).request.code
  );
  assert.equal(zeroDistance["errorType"], "ValueError");
  assert.equal(zeroDistance["error"], "distance must be positive");
});

test("prepared Caller and Native payloads retain exact source and wire hashes and pass strict admission", async () => {
  const prepared = prepare(tankWithdrawal);
  const caller = prepared.request.code;
  assert.equal(
    prepared.sourceHash,
    createHash("sha256").update(caller).digest("hex")
  );
  assert.equal(prepared.request.resultMode, "none");
  assert.equal(prepared.request.activateDocument, false);
  assert.equal(prepared.request.documentBinding, "__swarm_document__");
  assert.deepEqual(prepared.request.document, document);

  const native = preparePinnedPython(
    caller,
    prepared.request.document,
    prepared.request.resultMode,
    prepared.request.activateDocument,
    prepared.request.documentBinding,
    [],
    prepared.typeCheckPrelude
  );
  assert.equal(native.sourceHash, prepared.sourceHash);
  assert.equal(
    native.wireHash,
    createHash("sha256").update(native.code).digest("hex")
  );
  assert.match(native.code, /DOCUMENT_IDENTITY_MISMATCH/);
  assert.doesNotMatch(
    native.code,
    /_sequence_|tool\.access|fixture\.access|assembly\.sequence/
  );

  const obstacleFree = prepare({
    part: {
      outline: [
        ["0 mm", "0 mm"],
        ["10 mm", "0 mm"],
        ["10 mm", "10 mm"],
      ],
    },
    direction: [0, 1],
    distance: "10 mm",
  });
  const spanned = prepare({
    part: {
      outline: [
        ["0 mm", "0 mm"],
        ["10 mm", "0 mm"],
        ["10 mm", "10 mm"],
      ],
    },
    direction: [0, 1],
    distance: "10 mm",
    obstacles: [
      {
        outline: [
          ["20 mm", "20 mm"],
          ["30 mm", "20 mm"],
          ["30 mm", "30 mm"],
        ],
        span: ["1 mm", "8 mm"],
      },
    ],
  });
  assertMinimalFunctions(obstacleFree.request.code, [
    "_cad_document_design",
    "_sheet_recipe_expression",
    "_sheet_recipe_length",
  ]);
  assertMinimalFunctions(spanned.request.code, [
    "_cad_document_design",
    ...pointDistanceFunctions,
    "_sheet_recipe_expression",
    "_sheet_recipe_length",
  ]);

  await checkAdmission(obstacleFree.request.code);
  await checkAdmission(spanned.request.code);
  await checkAdmission(caller);
  await checkAdmission(native.code);
  assert.deepEqual(
    resultOf(runPython(caller)),
    resultOf(runPython(native.code))
  );
});
