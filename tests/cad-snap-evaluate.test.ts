import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { join, resolve } from "node:path";
import test from "node:test";
import { createCadRuntime, loadCadMethodModules } from "../src/cad";
import { cadMethod } from "../src/cad/methods/snap-evaluate";
import type { CadMethodBuildInput } from "../src/cad/types";
import type { DocumentPin, JsonValue } from "../src/contracts";
import { createPythonAdmission } from "../src/python";
import { preparePinnedPython } from "../src/runtime/python";

const source = readFileSync(
  join(process.cwd(), "src/cad/methods/snap-evaluate.py"),
  "utf8"
);
const python = process.env["FMCAD_PYTHON"] ?? "python3";
const sourceRoot = resolve(__dirname, "../..");
const packagedMethod = loadCadMethodModules(
  resolve(sourceRoot, "dist/cad/methods")
).find(({ operation }) => operation === "snap.evaluate");
assert.ok(packagedMethod);
const runtime = createCadRuntime({
  sourceRoot,
  methods: [packagedMethod],
});
const document: DocumentPin = {
  name: "Snap evaluate fixture",
  creationId: "snap-evaluate-creation",
};

const snapData = ({
  modulus = "2.1 GPa",
  materialName = "ABS",
  yieldStrength,
  deflection,
  angle,
  support = "cantilever",
}: {
  modulus?: JsonValue;
  materialName?: JsonValue;
  yieldStrength?: JsonValue;
  deflection?: JsonValue;
  angle?: JsonValue;
  support?: string;
} = {}): JsonValue => ({
  schemaVersion: 1,
  frame: "component",
  geometry: {
    length: "10 mm",
    width: "4 mm",
    thickness: "1 mm",
    engagementDepth: "0.6 mm",
    ...(deflection === undefined ? {} : { deflection }),
    ...(angle === undefined ? {} : { angle }),
  },
  material: {
    name: materialName,
    modulus,
    ...(yieldStrength === undefined ? {} : { yieldStrength }),
  },
  support: { condition: support },
});

const prepareInput = (data: JsonValue): CadMethodBuildInput => ({
  data,
  document,
});

const methodRoots = (data: JsonValue): readonly string[] =>
  typeof cadMethod.roots === "function"
    ? cadMethod.roots(prepareInput(data))
    : cadMethod.roots;

const methodWrapper = (data: JsonValue): string =>
  cadMethod.buildWrapper(prepareInput(data));

interface PythonPayloadShape {
  readonly functions: readonly string[];
  readonly classes: Readonly<Record<string, readonly string[]>>;
  readonly imports: readonly string[];
  readonly typingImports: readonly string[];
}

const payloadShape = (code: string): PythonPayloadShape => {
  const result = spawnSync(
    python,
    [
      "-I",
      "-S",
      "-B",
      "-c",
      `
import ast, json
outer = ast.parse(${JSON.stringify(code)})
compiled = next((
    node for node in ast.walk(outer)
    if isinstance(node, ast.Call)
    and isinstance(node.func, ast.Name)
    and node.func.id == "compile"
    and node.args
    and isinstance(node.args[0], ast.Constant)
    and isinstance(node.args[0].value, str)
), None)
payload = compiled.args[0].value if compiled else ${JSON.stringify(code)}
tree = ast.parse(payload)
functions = sorted(node.name for node in tree.body if isinstance(node, ast.FunctionDef))
classes = {
    node.name: sorted(child.name for child in node.body if isinstance(child, ast.FunctionDef))
    for node in ast.walk(tree)
    if isinstance(node, ast.ClassDef)
}
imports = sorted(
    ast.unparse(node) for node in tree.body
    if isinstance(node, (ast.Import, ast.ImportFrom))
)
typing = next((
    node for node in tree.body
    if isinstance(node, ast.If) and ast.unparse(node.test) == "TYPE_CHECKING"
), None)
typing_imports = sorted(
    ast.unparse(node) for node in typing.body
    if isinstance(node, (ast.Import, ast.ImportFrom))
) if typing else []
print(json.dumps({
    "functions": functions,
    "classes": classes,
    "imports": imports,
    "typingImports": typing_imports,
}))
`,
    ],
    { encoding: "utf8" }
  );
  assert.equal(result.status, 0, result.stderr);
  return JSON.parse(result.stdout) as PythonPayloadShape;
};

const runPython = (program: string) =>
  spawnSync(
    python,
    [
      "-I",
      "-S",
      "-B",
      "-c",
      `
import ast, json, math, re
source = ${JSON.stringify(source)}
tree = ast.parse(source, filename="src/cad/methods/snap-evaluate.py")
program = ast.Module(
    body=[node for node in tree.body if isinstance(node, (ast.FunctionDef, ast.ClassDef))],
    type_ignores=[],
)
namespace = {"re": re, "math": math}
exec(compile(program, "src/cad/methods/snap-evaluate.py", "exec"), namespace)
${program}
`,
    ],
    { encoding: "utf8" }
  );

test("snap.evaluate source is an isolated beam evaluator", () => {
  const result = runPython(`
functions = {node.name: node for node in tree.body if isinstance(node, ast.FunctionDef)}
assert set(functions) == {
    "_snap_evaluate_metrics",
    "_snap_evaluate_without_yield",
    "_snap_evaluate_with_yield",
}, set(functions)
assert {node.name for node in tree.body if isinstance(node, ast.ClassDef)} == {
    "_SnapEvaluateContext"
}
assert {node.names[0].name for node in tree.body if isinstance(node, ast.Import)} == {
    "adsk.core", "json", "math", "re"
}
assert "angle" not in source
assert "_snap_evaluate_pressure_string" not in source
without_yield = ast.unparse(functions["_snap_evaluate_without_yield"])
assert "yield_strength" not in without_yield
assert "safetyFactor" not in without_yield
with_yield = ast.unparse(functions["_snap_evaluate_with_yield"])
assert "stress >= yield_strength" in with_yield
assert "if stress else None" in with_yield
assert "stress = strain * modulus" not in with_yield
`);
  assert.equal(result.status, 0, result.stderr);
});

test("snap.evaluate context preserves dimensional, root-reference and identity guards", () => {
  const result = runPython(`
class UnitsManager:
    def isValidExpression(self, expression, units):
        return expression == "10 mm" and units == "cm"
    def evaluateExpression(self, expression, units):
        assert expression == "10 mm" and units == "cm"
        return 1.0
class Document:
    creationId = "creation"
    isValid = True
class Design:
    def __init__(self, doc):
        self.parentDocument = doc
        self.rootComponent = object()
        self.unitsManager = UnitsManager()
doc = Document()
design = Design(doc)
ctx = namespace["_SnapEvaluateContext"](doc, design)
ctx.assert_identity()
assert ctx.length("10 mm") == 1.0
assert ctx.ref(ctx.root) == {"kind": "component", "name": "root"}
try:
    ctx.length("2")
    raise AssertionError("dimensionless input was accepted")
except ValueError:
    pass
try:
    ctx.ref(object())
    raise AssertionError("foreign root was serialized")
except RuntimeError:
    pass
doc.isValid = False
try:
    ctx.assert_identity()
    raise AssertionError("invalid pinned document was accepted")
except RuntimeError:
    pass
`);
  assert.equal(result.status, 0, result.stderr);
});

test("snap.evaluate selects only the concrete yield branch", () => {
  const stringWithYield = methodRoots(
    snapData({
      modulus: "2.1 GPa",
      yieldStrength: "40 MPa",
      support: "fixed-fixed",
      deflection: "0.6 mm",
      angle: "15 deg",
    })
  );
  assert.ok(stringWithYield.includes("_snap_evaluate_with_yield"));
  assert.ok(!stringWithYield.includes("_snap_evaluate_without_yield"));
  assert.ok(!stringWithYield.includes("_snap_evaluate_pressure_string"));

  const numericWithoutYield = methodRoots(
    snapData({ modulus: 2100, support: "cantilever" })
  );
  assert.ok(numericWithoutYield.includes("_snap_evaluate_without_yield"));
  assert.ok(!numericWithoutYield.includes("_snap_evaluate_with_yield"));
  assert.ok(!numericWithoutYield.includes("_snap_evaluate_pressure_string"));
});

test("snap.evaluate wrapper preserves validation order and omits ignored inputs", () => {
  const withYield = methodWrapper(
    snapData({
      yieldStrength: "40 MPa",
      angle: "15 deg",
      deflection: "0.6 mm",
      support: "fixed-fixed",
    })
  );
  const dimensionGuard = withYield.indexOf(
    "if length <= 0 or width <= 0 or thickness <= 0 or deflection < 0:"
  );
  const modulusValue = withYield.indexOf(
    'modulus = float(_cad_document_cast("int | float", json.loads("2100")))'
  );
  const yieldValue = withYield.indexOf(
    'yield_strength = float(_cad_document_cast("int | float", json.loads("40")))'
  );
  const metricCalculation = withYield.indexOf(
    "metrics, strain, stress = _snap_evaluate_metrics"
  );
  assert.ok(dimensionGuard >= 0);
  assert.ok(dimensionGuard < modulusValue);
  assert.ok(modulusValue < yieldValue);
  assert.ok(yieldValue < metricCalculation);
  assert.ok(!withYield.includes("angle"));
  assert.ok(!withYield.includes("ABS"));
  assert.ok(withYield.includes(", 192)"));
  assert.equal((withYield.match(/ctx\.length\(/g) ?? []).length, 5);

  const withoutYieldOrDeflection = methodWrapper(snapData({ modulus: 2100 }));
  assert.ok(withoutYieldOrDeflection.includes("deflection = engagement"));
  assert.ok(!withoutYieldOrDeflection.includes("yield_strength"));
  assert.ok(
    !withoutYieldOrDeflection.includes("_snap_evaluate_pressure_string")
  );
  assert.equal(
    (withoutYieldOrDeflection.match(/ctx\.length\(/g) ?? []).length,
    4
  );
});

test("snap.evaluate rejects undeclared fields and invalid support before payload creation", () => {
  assert.doesNotThrow(() => methodWrapper(snapData({ materialName: 42 })));
  assert.throws(
    () =>
      methodWrapper({
        schemaVersion: 1,
        frame: "component",
        geometry: {
          length: "10 mm",
          width: "4 mm",
          thickness: "1 mm",
          engagementDepth: "0.6 mm",
        },
        material: { name: "ABS", modulus: "2.1 GPa" },
        support: { condition: "cantilever" },
        name: "fixture",
      }),
    /unsupported inputs: \['name'\]/
  );
  assert.throws(
    () => methodWrapper(snapData({ support: "simply-supported" })),
    /support\.condition must be cantilever or fixed-fixed/
  );
});

test("snap.evaluate public payloads have exact concrete closures and pass strict admission", async () => {
  const admission = createPythonAdmission({
    typingRoot: resolve(sourceRoot, "runtime/python/typing"),
  });
  const expectedClasses = {
    _CadPinDocument: ["allDocumentReferences", "creationId", "name"],
    _CadPinDocumentReferences: ["count"],
    _CadProducts: ["itemByProductType"],
    _FastenerContractContext: ["doc", "ref", "root"],
    _SnapEvaluateContext: ["__init__", "assert_identity", "length", "ref"],
  };
  const expectedImports = [
    "from typing import TYPE_CHECKING",
    "from typing import cast as _cad_document_cast",
    "import adsk.core",
    "import adsk.fusion as _cad_document_fusion",
    "import json",
    "import math",
    "import re",
  ].sort();
  const expectedTypingImports = [
    "from typing import Protocol as _CAD_PROTOCOL",
    "from collections.abc import Callable",
    "from collections.abc import Mapping",
    "from collections.abc import Sequence",
    "from typing import TypeAlias",
    "from typing import Protocol",
    "import adsk.core",
  ].sort();
  for (const [data, required, absent, functions] of [
    [
      snapData({ modulus: "2.1 GPa", support: "cantilever" }),
      [
        "_SnapEvaluateContext",
        "_snap_evaluate_metrics",
        "_snap_evaluate_without_yield",
        "_fastener_contract",
      ],
      [
        "_snap_evaluate_pressure_string",
        "_snap_evaluate_with_yield",
        "_CadQueryContext",
        "_cad_basic_reference_ref_full",
        "_snap_evaluate_unresolved_reference",
        "def angle(",
        "def point(",
        "def resolve(",
        "yield_strength",
      ],
      [
        "_cad_document_design",
        "_cad_document_pin_fields",
        "_cad_document_target_identity",
        "_fastener_contract",
        "_snap_evaluate_metrics",
        "_snap_evaluate_without_yield",
      ],
    ],
    [
      snapData({ modulus: 2100, support: "cantilever" }),
      [
        "_SnapEvaluateContext",
        "_snap_evaluate_metrics",
        "_snap_evaluate_without_yield",
        "_fastener_contract",
      ],
      [
        "_snap_evaluate_pressure_string",
        "_snap_evaluate_with_yield",
        "_CadQueryContext",
        "_cad_basic_reference_ref_full",
        "yield_strength",
      ],
      [
        "_cad_document_design",
        "_cad_document_pin_fields",
        "_cad_document_target_identity",
        "_fastener_contract",
        "_snap_evaluate_metrics",
        "_snap_evaluate_without_yield",
      ],
    ],
    [
      snapData({
        modulus: 2100,
        yieldStrength: 40,
        support: "cantilever",
      }),
      [
        "_SnapEvaluateContext",
        "_snap_evaluate_metrics",
        "_snap_evaluate_with_yield",
        "_fastener_contract",
      ],
      [
        "_snap_evaluate_pressure_string",
        "_snap_evaluate_without_yield",
        "_CadQueryContext",
        "_cad_basic_reference_ref_full",
      ],
      [
        "_cad_document_design",
        "_cad_document_pin_fields",
        "_cad_document_target_identity",
        "_fastener_contract",
        "_snap_evaluate_metrics",
        "_snap_evaluate_with_yield",
      ],
    ],
    [
      snapData({
        modulus: 2100,
        deflection: "0.6 mm",
        support: "cantilever",
      }),
      [
        "_SnapEvaluateContext",
        "_snap_evaluate_metrics",
        "_snap_evaluate_without_yield",
        "_fastener_contract",
      ],
      [
        "_snap_evaluate_pressure_string",
        "_snap_evaluate_with_yield",
        "_CadQueryContext",
        "_cad_basic_reference_ref_full",
        "yield_strength",
      ],
      [
        "_cad_document_design",
        "_cad_document_pin_fields",
        "_cad_document_target_identity",
        "_fastener_contract",
        "_snap_evaluate_metrics",
        "_snap_evaluate_without_yield",
      ],
    ],
    [
      snapData({
        modulus: 2100,
        yieldStrength: 40,
        deflection: "0.6 mm",
        support: "cantilever",
      }),
      [
        "_SnapEvaluateContext",
        "_snap_evaluate_metrics",
        "_snap_evaluate_with_yield",
        "_fastener_contract",
      ],
      [
        "_snap_evaluate_pressure_string",
        "_snap_evaluate_without_yield",
        "_CadQueryContext",
        "_cad_basic_reference_ref_full",
      ],
      [
        "_cad_document_design",
        "_cad_document_pin_fields",
        "_cad_document_target_identity",
        "_fastener_contract",
        "_snap_evaluate_metrics",
        "_snap_evaluate_with_yield",
      ],
    ],
    [
      snapData({ modulus: 2100, support: "fixed-fixed" }),
      [
        "_SnapEvaluateContext",
        "_snap_evaluate_metrics",
        "_snap_evaluate_without_yield",
        "_fastener_contract",
      ],
      [
        "_snap_evaluate_pressure_string",
        "_snap_evaluate_with_yield",
        "_CadQueryContext",
        "_cad_basic_reference_ref_full",
        "yield_strength",
      ],
      [
        "_cad_document_design",
        "_cad_document_pin_fields",
        "_cad_document_target_identity",
        "_fastener_contract",
        "_snap_evaluate_metrics",
        "_snap_evaluate_without_yield",
      ],
    ],
    [
      snapData({
        modulus: 2100,
        yieldStrength: 40,
        support: "fixed-fixed",
      }),
      [
        "_SnapEvaluateContext",
        "_snap_evaluate_metrics",
        "_snap_evaluate_with_yield",
        "_fastener_contract",
      ],
      [
        "_snap_evaluate_pressure_string",
        "_snap_evaluate_without_yield",
        "_CadQueryContext",
        "_cad_basic_reference_ref_full",
      ],
      [
        "_cad_document_design",
        "_cad_document_pin_fields",
        "_cad_document_target_identity",
        "_fastener_contract",
        "_snap_evaluate_metrics",
        "_snap_evaluate_with_yield",
      ],
    ],
    [
      snapData({
        modulus: 2100,
        deflection: "0.6 mm",
        support: "fixed-fixed",
      }),
      [
        "_SnapEvaluateContext",
        "_snap_evaluate_metrics",
        "_snap_evaluate_without_yield",
        "_fastener_contract",
      ],
      [
        "_snap_evaluate_pressure_string",
        "_snap_evaluate_with_yield",
        "_CadQueryContext",
        "_cad_basic_reference_ref_full",
        "yield_strength",
      ],
      [
        "_cad_document_design",
        "_cad_document_pin_fields",
        "_cad_document_target_identity",
        "_fastener_contract",
        "_snap_evaluate_metrics",
        "_snap_evaluate_without_yield",
      ],
    ],
    [
      snapData({
        modulus: 2100,
        yieldStrength: 40,
        deflection: "0.6 mm",
        support: "fixed-fixed",
      }),
      [
        "_SnapEvaluateContext",
        "_snap_evaluate_metrics",
        "_snap_evaluate_with_yield",
        "_fastener_contract",
      ],
      [
        "_snap_evaluate_pressure_string",
        "_snap_evaluate_without_yield",
        "_CadQueryContext",
        "_cad_basic_reference_ref_full",
        "def angle(",
        "def point(",
        "def resolve(",
      ],
      [
        "_cad_document_design",
        "_cad_document_pin_fields",
        "_cad_document_target_identity",
        "_fastener_contract",
        "_snap_evaluate_metrics",
        "_snap_evaluate_with_yield",
      ],
    ],
    [
      snapData({
        modulus: "2.1 GPa",
        yieldStrength: "40 MPa",
        deflection: "0.6 mm",
        angle: "15 deg",
        support: "fixed-fixed",
      }),
      [
        "_SnapEvaluateContext",
        "_snap_evaluate_metrics",
        "_snap_evaluate_with_yield",
        "_fastener_contract",
      ],
      [
        "_snap_evaluate_pressure_string",
        "_snap_evaluate_without_yield",
        "_CadQueryContext",
        "_cad_basic_reference_ref_full",
        "def angle(",
        "def point(",
        "def resolve(",
      ],
      [
        "_cad_document_design",
        "_cad_document_pin_fields",
        "_cad_document_target_identity",
        "_fastener_contract",
        "_snap_evaluate_metrics",
        "_snap_evaluate_with_yield",
      ],
    ],
    [
      snapData({
        modulus: 2100,
        yieldStrength: "40 MPa",
        deflection: "0.6 mm",
        support: "cantilever",
      }),
      [
        "_SnapEvaluateContext",
        "_snap_evaluate_metrics",
        "_snap_evaluate_with_yield",
        "_fastener_contract",
      ],
      [
        "_snap_evaluate_pressure_string",
        "_snap_evaluate_without_yield",
        "_CadQueryContext",
        "_cad_basic_reference_ref_full",
      ],
      [
        "_cad_document_design",
        "_cad_document_pin_fields",
        "_cad_document_target_identity",
        "_fastener_contract",
        "_snap_evaluate_metrics",
        "_snap_evaluate_with_yield",
      ],
    ],
  ] as const) {
    const prepared = runtime.prepare({
      operation: "snap.evaluate",
      data,
      document,
      requestId: "snap-evaluate-offline",
    });
    for (const symbol of required)
      assert.ok(prepared.request.code.includes(symbol), symbol);
    for (const symbol of absent)
      assert.ok(!prepared.request.code.includes(symbol), symbol);
    const preparedShape = payloadShape(prepared.request.code);
    assert.deepEqual(preparedShape.functions, functions);
    assert.deepEqual(preparedShape.classes, expectedClasses);
    assert.deepEqual(preparedShape.imports, expectedImports);
    assert.deepEqual(preparedShape.typingImports, expectedTypingImports);
    assert.equal(
      createHash("sha256").update(prepared.request.code).digest("hex"),
      prepared.sourceHash
    );
    await admission.check(admission.prepare(prepared.request.code));

    const native = preparePinnedPython(
      prepared.request.code,
      prepared.request.document,
      prepared.request.resultMode
    );
    await admission.check(admission.prepare(native.code));
    assert.equal(native.sourceHash, prepared.sourceHash);
    assert.equal(
      createHash("sha256").update(native.code).digest("hex"),
      native.wireHash
    );
    assert.deepEqual(payloadShape(native.code), preparedShape);
  }

  const missingMetricsMethod = {
    ...cadMethod,
    roots: (input: CadMethodBuildInput) =>
      (typeof cadMethod.roots === "function"
        ? cadMethod.roots(input)
        : cadMethod.roots
      ).filter((symbol) => symbol !== "_snap_evaluate_metrics"),
  };
  const mutatedRuntime = createCadRuntime({
    sourceRoot,
    methods: [missingMetricsMethod],
  });
  const mutated = mutatedRuntime.prepare({
    operation: "snap.evaluate",
    data: snapData({ modulus: 2100 }),
    document,
    requestId: "snap-evaluate-missing-metrics",
  });
  await assert.rejects(
    admission.check(admission.prepare(mutated.request.code)),
    /Python admission rejected/
  );
});

test("snap.evaluate matches the frozen cantilever and fixed-fixed beam values", () => {
  const result = runPython(`
metrics = namespace["_snap_evaluate_metrics"]
without_yield = namespace["_snap_evaluate_without_yield"]
with_yield = namespace["_snap_evaluate_with_yield"]
modulus = 2100.0

# Cantilever oracle: fmcad/tests/fastener_test.py::test_snap_evaluate_cantilever_beam.
# Fixed-fixed values follow the declared 192 stiffness factor and same strain equation.
cantilever, cantilever_strain, cantilever_stress = metrics(
    10.0, 4.0, 1.0, 0.6, modulus, 3.0
)
cantilever_result, cantilever_status = with_yield(
    cantilever, "cantilever", cantilever_strain, cantilever_stress, 40.0
)
assert cantilever["stiffness"] == {"value": 2.1, "units": "N/mm"}
assert cantilever["engagementForce"] == {"value": 1.26, "units": "N"}
assert cantilever["strain"] == 0.009
assert cantilever["stress"] == {"value": 18.9, "units": "MPa"}
assert cantilever_status == "pass"
assert cantilever_result["checks"][0]["status"] == "pass"

fixed, fixed_strain, fixed_stress = metrics(
    10.0, 4.0, 1.0, 0.6, modulus, 192.0
)
fixed_result, fixed_status = with_yield(
    fixed, "fixed-fixed", fixed_strain, fixed_stress, 40.0
)
assert fixed["stiffness"] == {"value": 134.4, "units": "N/mm"}
assert fixed["engagementForce"] == {"value": 80.64, "units": "N"}
assert fixed["strain"] == 0.009
assert fixed["stress"] == {"value": 18.9, "units": "MPa"}
assert fixed_status == "pass"
assert fixed_result["support"] == "fixed-fixed"

no_yield_result, no_yield_status = without_yield(
    cantilever, "cantilever", cantilever_strain
)
assert no_yield_status == "pass"
assert no_yield_result["checks"] == [{
    "check": "strain",
    "status": "notEvaluated",
    "strain": 0.009,
    "message": "no yield strength declared; strain cannot be judged",
}]

failed_metrics, failed_strain, failed_stress = metrics(
    10.0, 4.0, 1.0, 2.0, modulus, 3.0
)
failed, failed_status = with_yield(
    failed_metrics, "cantilever", failed_strain, failed_stress, 10.0
)
assert failed_status == "fail"
assert failed["checks"][0]["status"] == "fail"
assert failed["checks"][0]["stress"] == {"value": 63.0, "units": "MPa"}

equal_limit, equal_limit_status = with_yield(
    cantilever,
    "cantilever",
    cantilever_strain,
    cantilever_stress,
    18.9,
)
assert equal_limit_status == "fail"
assert equal_limit["checks"][0]["safetyFactor"] <= 1.0

zero_metrics, zero_strain, zero_stress = metrics(
    10.0, 4.0, 1.0, 0.0, modulus, 3.0
)
zero, zero_status = with_yield(
    zero_metrics, "cantilever", zero_strain, zero_stress, 40.0
)
assert zero_status == "pass"
assert zero["checks"][0]["safetyFactor"] is None

`);
  assert.equal(result.status, 0, result.stderr);
});

test("snap.evaluate normalizes canonical pressure units before emitting Python", () => {
  const expected = [
    ["1 Pa", 1e-6],
    ["1 kPa", 1e-3],
    ["1 MPa", 1],
    ["1 GPa", 1e3],
    ["1 N/mm^2", 1],
    ["1 N/mm2", 1],
    ["1 N/m^2", 1e-6],
    ["1 psi", 0.006894757293168],
    ["1 ksi", 6.894757293168],
  ] as const;
  for (const [expression, value] of expected) {
    const wrapper = methodWrapper(snapData({ modulus: expression }));
    const serialized = wrapper.match(
      /^modulus = float\(_cad_document_cast\("int \| float", json\.loads\("([^"]+)"\)\)\)$/m
    )?.[1];
    assert.ok(serialized, expression);
    assert.ok(
      Math.abs(Number(serialized) - value) <= Math.abs(value) * 1e-14,
      `${expression}: ${serialized}`
    );
    assert.ok(!wrapper.includes("_snap_evaluate_pressure_string"));
  }
});

test("snap.evaluate rejects malformed or unsupported pressure strings at preparation", () => {
  for (const [expression, message] of [
    ["", /unit-bearing pressure quantity/],
    ["1 bar", /unsupported pressure unit: bar/],
    ["not pressure", /cannot parse pressure quantity/],
    ["1 MPa extra", /cannot parse pressure quantity/],
    ["1e9999 MPa", /pressure quantity must be finite/],
  ] as const) {
    assert.throws(
      () => methodWrapper(snapData({ modulus: expression })),
      message
    );
  }
});
