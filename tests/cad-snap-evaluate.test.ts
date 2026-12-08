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
const python =
  process.env["REFERENCE_TEST_PYTHON"] ??
  process.env["FMCAD_PYTHON"] ??
  "python3";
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

const isJsonObject = (
  value: JsonValue
): value is { readonly [key: string]: JsonValue } =>
  value !== null && typeof value === "object" && !Array.isArray(value);

const hasNestedInputField = (
  data: JsonValue,
  parent: string,
  field: string
): boolean => {
  if (!isJsonObject(data)) return false;
  const nested = data[parent];
  return (
    nested !== undefined && isJsonObject(nested) && Object.hasOwn(nested, field)
  );
};

// Compatibility oracle transcribed from the pinned GM16 fastener helper
// (runtime source SHA d4d5b6d127a89b9b05b325f235b4a56e478176ab). Keep these
// constants local so snap.evaluate does not ship the generic helper.
const expectedGm16Envelope = {
  schemaVersion: 1,
  operation: "snap.evaluate",
  units: {
    length: "mm",
    angle: "rad",
    force: "N",
    torque: "N*m",
    pressure: "MPa",
  },
  associativity: "snapshot",
  warnings: [],
  method: "GM16 fastener/mount/bearing/shaft/retention/snap evaluation",
  limitations: [
    "No universal clearance, torque or fit is derived from diameter alone; use declared material/process/vendor data.",
    "Analytical evaluations; geometry does not certify strength, fatigue or assembly feasibility.",
    "Linear elastic beam estimate; explicit model scope, no fatigue-life claim.",
    "Material modulus/yield are declared, never defaulted.",
  ],
  provenance: { requirement: "GM16", source: "docs/FASTENERS.md" },
  affected: [],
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

const qualifiedUnitLiteralInputs = [
  snapData({ modulus: 2100, support: "cantilever" }),
  snapData({ modulus: 2100, yieldStrength: 40, support: "cantilever" }),
  snapData({
    modulus: 2100,
    deflection: "0.6 mm",
    support: "cantilever",
  }),
  snapData({
    modulus: 2100,
    yieldStrength: 40,
    deflection: "0.6 mm",
    support: "cantilever",
  }),
  snapData({ modulus: 2100, support: "fixed-fixed" }),
  snapData({ modulus: 2100, yieldStrength: 40, support: "fixed-fixed" }),
  snapData({
    modulus: 2100,
    deflection: "0.6 mm",
    support: "fixed-fixed",
  }),
  snapData({
    modulus: 2100,
    yieldStrength: 40,
    deflection: "0.6 mm",
    support: "fixed-fixed",
  }),
  snapData({ modulus: "2.1 GPa", support: "cantilever" }),
  snapData({
    modulus: "2.1 GPa",
    yieldStrength: "40 MPa",
    deflection: "0.6 mm",
    angle: "15 deg",
    support: "fixed-fixed",
  }),
  snapData({
    modulus: 2100,
    yieldStrength: "40 MPa",
    deflection: "0.6 mm",
    support: "cantilever",
  }),
] as const;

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
  readonly functionBodies: Readonly<Record<string, string>>;
  readonly functionReturnTupleLengths: Readonly<
    Record<string, readonly number[]>
  >;
  readonly classes: Readonly<Record<string, readonly string[]>>;
  readonly classMethods: Readonly<
    Record<string, Readonly<Record<string, string>>>
  >;
  readonly imports: readonly string[];
  readonly typingImports: readonly string[];
  readonly literalResultFields: Readonly<Record<string, unknown>>;
  readonly moduleStatements: readonly string[];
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
function_bodies = {
    node.name: ast.unparse(node)
    for node in tree.body
    if isinstance(node, ast.FunctionDef)
}
function_return_tuple_lengths = {
    node.name: [
        len(child.value.elts)
        for child in ast.walk(node)
        if isinstance(child, ast.Return) and isinstance(child.value, ast.Tuple)
    ]
    for node in tree.body
    if isinstance(node, ast.FunctionDef)
}
classes = {
    node.name: sorted(child.name for child in node.body if isinstance(child, ast.FunctionDef))
    for node in ast.walk(tree)
    if isinstance(node, ast.ClassDef)
}
class_methods = {
    node.name: {
        child.name: ast.unparse(child)
        for child in node.body
        if isinstance(child, ast.FunctionDef)
    }
    for node in ast.walk(tree)
    if isinstance(node, ast.ClassDef)
}
literal_result_fields = {}
for node in tree.body:
    if (
        isinstance(node, ast.Assign)
        and isinstance(node.value, ast.Dict)
        and any(isinstance(target, ast.Name) and target.id == "result" for target in node.targets)
    ):
        for key, value in zip(node.value.keys, node.value.values):
            if isinstance(key, ast.Constant) and isinstance(key.value, str):
                try:
                    literal_result_fields[key.value] = ast.literal_eval(value)
                except (TypeError, ValueError):
                    pass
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
    "functionBodies": function_bodies,
    "functionReturnTupleLengths": function_return_tuple_lengths,
    "classes": classes,
    "classMethods": class_methods,
    "literalResultFields": literal_result_fields,
    "imports": imports,
    "typingImports": typing_imports,
    "moduleStatements": [ast.unparse(node) for node in tree.body],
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
namespace = {"re": re, "math": math, "_cad_document_cast": lambda kind, value: value}
exec(compile(program, "src/cad/methods/snap-evaluate.py", "exec"), namespace)
${program}
`,
    ],
    { encoding: "utf8" }
  );

interface PreparedPythonOutcome {
  readonly result: Record<string, unknown>;
  readonly unitCalls: readonly (readonly string[])[];
  readonly activeIsTarget: boolean;
  readonly activateCalls: number;
}

const runPreparedPython = (code: string): PreparedPythonOutcome => {
  const execution = spawnSync(
    python,
    [
      "-I",
      "-S",
      "-B",
      "-c",
      `
import contextlib, io, json, sys, types

adsk = types.ModuleType("adsk")
adsk.__path__ = []
adsk.core = types.ModuleType("adsk.core")
adsk.fusion = types.ModuleType("adsk.fusion")
sys.modules.update({"adsk": adsk, "adsk.core": adsk.core, "adsk.fusion": adsk.fusion})

class Items:
    def __init__(self, values):
        self.values = values
        self.count = len(values)
    def item(self, index):
        return self.values[index]

class UnitsManager:
    def __init__(self):
        self.calls = []
    def isValidExpression(self, expression, units):
        self.calls.append(["isValidExpression", expression, units])
        return units == "cm" and expression.endswith("mm")
    def evaluateExpression(self, expression, units):
        self.calls.append(["evaluateExpression", expression, units])
        assert units == "cm" and expression.endswith("mm")
        return float(expression[:-2].strip()) / 10.0

class Design:
    def __init__(self, document):
        self.parentDocument = document
        self.rootComponent = object()
        self.unitsManager = UnitsManager()

class DesignType:
    @staticmethod
    def cast(value):
        return value if isinstance(value, Design) else None

class Products:
    def __init__(self, design):
        self.design = design
    def itemByProductType(self, product_type):
        return self.design if product_type == "DesignProductType" else None

class Document:
    def __init__(self):
        self.name = ${JSON.stringify(document.name)}
        self.creationId = ${JSON.stringify(document.creationId)}
        self.isValid = True
        self.allDocumentReferences = types.SimpleNamespace(count=0)
        self.activateCalls = 0
        self.products = None
    def activate(self):
        self.activateCalls += 1

target = Document()
design = Design(target)
target.products = Products(design)
app = types.SimpleNamespace(activeDocument=target, documents=Items([target]))
adsk.core.Document = Document
adsk.core.Application = types.SimpleNamespace(get=lambda: app)
adsk.fusion.Design = DesignType

captured = io.StringIO()
scope = {}
with contextlib.redirect_stdout(captured):
    exec(compile(${JSON.stringify(code)}, "<snap.evaluate-prepared>", "exec"), scope)
outcome = {
    "result": json.loads(captured.getvalue()),
    "unitCalls": design.unitsManager.calls,
    "activeIsTarget": app.activeDocument is target,
    "activateCalls": target.activateCalls,
}
print(json.dumps(outcome, allow_nan=False))
`,
    ],
    { encoding: "utf8", timeout: 15_000, maxBuffer: 1024 * 1024 }
  );
  assert.equal(execution.error, undefined, execution.error?.message);
  assert.equal(execution.status, 0, execution.stdout + execution.stderr);
  return JSON.parse(execution.stdout) as PreparedPythonOutcome;
};

const jsonObject = (
  value: JsonValue
): { readonly [key: string]: JsonValue } => {
  assert.ok(isJsonObject(value));
  return value;
};

const lengthMillimetres = (value: JsonValue): number => {
  assert.equal(typeof value, "string");
  if (typeof value !== "string") throw new Error("expected an mm literal");
  const match = /^([+-]?(?:\d+(?:\.\d*)?|\.\d+))\s*mm$/.exec(value);
  assert.ok(match, value);
  return Number(match[1]);
};

const pressureMegapascals = (value: JsonValue): number => {
  if (typeof value === "number") return value;
  if (typeof value !== "string") throw new Error("expected pressure value");
  const match = /^([+-]?(?:\d+(?:\.\d*)?|\.\d+))\s*(Pa|kPa|MPa|GPa)$/.exec(
    value
  );
  assert.ok(match, value);
  const factor = { Pa: 1e-6, kPa: 1e-3, MPa: 1, GPa: 1e3 }[
    match[2] as "Pa" | "kPa" | "MPa" | "GPa"
  ];
  return Number(match[1]) * factor;
};

const assertClose = (
  actual: unknown,
  expected: number,
  label: string
): void => {
  assert.equal(typeof actual, "number", label);
  assert.ok(
    Math.abs((actual as number) - expected) <=
      Math.max(1e-14, Math.abs(expected) * 1e-13),
    `${label}: expected ${expected}, received ${actual}`
  );
};

const assertGm16Oracle = (
  input: JsonValue,
  actualValue: Record<string, unknown>
): void => {
  const data = jsonObject(input);
  const geometry = jsonObject(data["geometry"]!);
  const material = jsonObject(data["material"]!);
  const support = jsonObject(data["support"]!)["condition"];
  assert.ok(support === "cantilever" || support === "fixed-fixed");
  const length = lengthMillimetres(geometry["length"]!);
  const width = lengthMillimetres(geometry["width"]!);
  const thickness = lengthMillimetres(geometry["thickness"]!);
  const engagement = lengthMillimetres(geometry["engagementDepth"]!);
  const deflection = Object.hasOwn(geometry, "deflection")
    ? lengthMillimetres(geometry["deflection"]!)
    : engagement;
  const modulus = pressureMegapascals(material["modulus"]!);
  const hasYield = Object.hasOwn(material, "yieldStrength");
  const yieldStrength = hasYield
    ? pressureMegapascals(material["yieldStrength"]!)
    : undefined;
  const fixedFixed = support === "fixed-fixed";
  const stiffnessFactor = fixedFixed ? 192 : 3;
  const strainFactor = fixedFixed ? 12 : 1.5;
  const inertia = (width * thickness ** 3) / 12;
  const stiffness = (stiffnessFactor * modulus * inertia) / length ** 3;
  const force = stiffness * deflection;
  const strain = (strainFactor * thickness * deflection) / (length * length);
  const stress = strain * modulus;
  const status =
    yieldStrength === undefined
      ? "pass"
      : stress >= yieldStrength
        ? "fail"
        : "pass";
  const model = fixedFixed
    ? "linear-elastic small-deflection fixed-fixed beam (both ends clamped, centered transverse point load): deflection = P L^3 / (192 E I), I = w t^3 / 12"
    : "linear-elastic small-deflection cantilever with a tip point load: deflection = P L^3 / (3 E I), I = w t^3 / 12";

  assert.deepEqual(
    Object.keys(actualValue).sort(),
    [
      "affected",
      "associativity",
      "checks",
      "deflection",
      "documentIdentity",
      "engagementForce",
      "frame",
      "limitations",
      "method",
      "model",
      "operation",
      "provenance",
      "schemaVersion",
      "scope",
      "stiffness",
      "status",
      "strain",
      "stress",
      "success",
      "support",
      "units",
      "warnings",
    ].sort()
  );
  for (const [field, expected] of Object.entries(expectedGm16Envelope))
    assert.deepEqual(actualValue[field], expected, field);
  assert.equal(actualValue["schemaVersion"], 1);
  assert.equal(actualValue["operation"], "snap.evaluate");
  assert.equal(actualValue["status"], status);
  assert.equal(actualValue["success"], status === "pass");
  assert.deepEqual(actualValue["documentIdentity"], {
    creationId: document.creationId,
    name: document.name,
  });
  assert.deepEqual(actualValue["units"], expectedGm16Envelope.units);
  assert.deepEqual(actualValue["frame"], {
    space: "component",
    component: { kind: "component", name: "root" },
  });
  assert.equal(actualValue["support"], support);
  assert.equal(actualValue["model"], model);
  assert.equal(
    actualValue["scope"],
    "no fatigue-life or large-deflection claim"
  );
  assertClose(
    jsonObject(actualValue["stiffness"] as JsonValue)["value"],
    stiffness,
    "stiffness"
  );
  assert.equal(
    jsonObject(actualValue["stiffness"] as JsonValue)["units"],
    "N/mm"
  );
  assertClose(
    jsonObject(actualValue["engagementForce"] as JsonValue)["value"],
    force,
    "engagementForce"
  );
  assert.equal(
    jsonObject(actualValue["engagementForce"] as JsonValue)["units"],
    "N"
  );
  assertClose(
    jsonObject(actualValue["deflection"] as JsonValue)["value"],
    deflection,
    "deflection"
  );
  assert.equal(
    jsonObject(actualValue["deflection"] as JsonValue)["units"],
    "mm"
  );
  assertClose(actualValue["strain"], strain, "strain");
  assertClose(
    jsonObject(actualValue["stress"] as JsonValue)["value"],
    stress,
    "stress"
  );
  assert.equal(jsonObject(actualValue["stress"] as JsonValue)["units"], "MPa");

  const checks = actualValue["checks"];
  assert.ok(Array.isArray(checks));
  assert.equal(checks.length, 1);
  const check = jsonObject(checks[0] as JsonValue);
  assert.equal(check["check"], "strain");
  if (yieldStrength === undefined) {
    assert.equal(check["status"], "notEvaluated");
    assertClose(check["strain"], strain, "check strain");
    assert.equal(
      check["message"],
      "no yield strength declared; strain cannot be judged"
    );
    assert.deepEqual(Object.keys(check).sort(), [
      "check",
      "message",
      "status",
      "strain",
    ]);
  } else {
    assert.equal(check["status"], status);
    assertClose(check["strain"], strain, "check strain");
    assert.deepEqual(check["stress"], { value: stress, units: "MPa" });
    assert.deepEqual(check["yieldStrength"], {
      value: yieldStrength,
      units: "MPa",
    });
    if (stress === 0) assert.equal(check["safetyFactor"], null);
    else
      assertClose(
        check["safetyFactor"],
        yieldStrength / stress,
        "safetyFactor"
      );
  }
};

test("snap.evaluate source is an isolated beam evaluator", () => {
  const result = runPython(`
functions = {node.name: node for node in tree.body if isinstance(node, ast.FunctionDef)}
assert set(functions) == {
    "_snap_evaluate_length_expression",
    "_snap_evaluate_length_literal",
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

test("snap.evaluate literal and generic length helpers preserve UnitsManager semantics", () => {
  const result = runPython(`
class UnitsManager:
    def __init__(self):
        self.calls = []
        self.result = 1.0
    def isValidExpression(self, expression, units):
        self.calls.append(("isValidExpression", expression, units))
        return expression in {"10 mm", "beamLength / 2"} and units == "cm"
    def evaluateExpression(self, expression, units):
        self.calls.append(("evaluateExpression", expression, units))
        assert expression in {"10 mm", "beamLength / 2"} and units == "cm"
        return self.result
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
literal_length = namespace["_snap_evaluate_length_literal"]
expression_length = namespace["_snap_evaluate_length_expression"]
assert literal_length(ctx, " 10 mm ") == 1.0
assert design.unitsManager.calls == [
    ("isValidExpression", "10 mm", "cm"),
    ("evaluateExpression", "10 mm", "cm"),
]
design.unitsManager.calls.clear()
assert expression_length(ctx, " beamLength / 2 ") == 1.0
assert design.unitsManager.calls == [
    ("isValidExpression", "beamLength / 2", "cm"),
    ("isValidExpression", "beamLength / 2", "cm/cm"),
    ("evaluateExpression", "beamLength / 2", "cm"),
]
try:
    expression_length(ctx, "2")
    raise AssertionError("dimensionless input was accepted")
except ValueError as error:
    assert str(error) == "Explicit units or a parameter reference are required: 2"
design.unitsManager.calls.clear()
design.unitsManager.result = float("inf")
try:
    literal_length(ctx, "10 mm")
    raise AssertionError("non-finite SDK conversion was accepted")
except ValueError as error:
    assert str(error) == "Expression evaluated to a non-finite value: 10 mm"
assert design.unitsManager.calls == [
    ("isValidExpression", "10 mm", "cm"),
    ("evaluateExpression", "10 mm", "cm"),
]
assert ctx.ref(ctx.root) == {"kind": "component", "name": "root"}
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
  assert.ok(stringWithYield.includes("_snap_evaluate_length_literal"));
  assert.ok(!stringWithYield.includes("_snap_evaluate_length_expression"));

  const numericWithoutYield = methodRoots(
    snapData({ modulus: 2100, support: "cantilever" })
  );
  assert.ok(numericWithoutYield.includes("_snap_evaluate_without_yield"));
  assert.ok(!numericWithoutYield.includes("_snap_evaluate_with_yield"));
  assert.ok(!numericWithoutYield.includes("_snap_evaluate_pressure_string"));
});

test("snap.evaluate retains generic expression semantics only for unclassified units", () => {
  const mixed: JsonValue = {
    schemaVersion: 1,
    frame: "component",
    geometry: {
      length: "beamLength / 2",
      width: "4 mm",
      thickness: "1 mm",
      engagementDepth: "0.6 mm",
    },
    material: { name: "ABS", modulus: 2100 },
    support: { condition: "cantilever" },
  };
  const mixedRoots = methodRoots(mixed);
  assert.ok(mixedRoots.includes("_snap_evaluate_length_literal"));
  assert.ok(mixedRoots.includes("_snap_evaluate_length_expression"));
  const mixedWrapper = methodWrapper(mixed);
  assert.match(
    mixedWrapper,
    /length = _snap_evaluate_length_expression\(ctx, _cad_document_cast\("object",/
  );
  assert.match(
    mixedWrapper,
    /width = _snap_evaluate_length_literal\(ctx, _cad_document_cast\("str",/
  );
  const mixedPrepared = runtime.prepare({
    operation: "snap.evaluate",
    data: mixed,
    document,
    requestId: "snap-evaluate-mixed-expression",
  });
  const mixedShape = payloadShape(mixedPrepared.request.code);
  assert.ok(mixedShape.imports.includes("import re"));
  assert.ok(mixedPrepared.request.code.includes("re.findall"));
  assert.ok(mixedShape.functions.includes("_snap_evaluate_length_expression"));
  assert.ok(mixedShape.functions.includes("_snap_evaluate_length_literal"));

  const explicitGenericEngagement: JsonValue = {
    schemaVersion: 1,
    frame: "component",
    geometry: {
      length: "beamLength / 2",
      width: "4 mm",
      thickness: "1 mm",
      engagementDepth: "engagementDepth / 2",
      deflection: "0.6 mm",
    },
    material: { name: "ABS", modulus: 2100 },
    support: { condition: "cantilever" },
  };
  const explicitGenericPrepared = runtime.prepare({
    operation: "snap.evaluate",
    data: explicitGenericEngagement,
    document,
    requestId: "snap-evaluate-explicit-generic-engagement",
  });
  const explicitGenericShape = payloadShape(
    explicitGenericPrepared.request.code
  );
  const engagementValidation = explicitGenericShape.moduleStatements.findIndex(
    (statement) => statement.startsWith("_snap_evaluate_length_expression(ctx,")
  );
  const explicitDeflection = explicitGenericShape.moduleStatements.findIndex(
    (statement) => statement.startsWith("deflection = ")
  );
  assert.ok(
    explicitGenericShape.functions.includes("_snap_evaluate_length_expression")
  );
  assert.ok(
    !explicitGenericShape.moduleStatements.some((statement) =>
      statement.startsWith("engagement = ")
    )
  );
  assert.ok(
    engagementValidation >= 0 && engagementValidation < explicitDeflection,
    "generic engagement expressions remain validated before explicit deflection"
  );

  const compact: JsonValue = {
    schemaVersion: 1,
    frame: "component",
    geometry: {
      length: "10mm",
      width: "4 mm",
      thickness: "1 mm",
      engagementDepth: "0.6 mm",
    },
    material: { name: "ABS", modulus: 2100 },
    support: { condition: "cantilever" },
  };
  assert.ok(
    methodRoots(compact).includes("_snap_evaluate_length_literal"),
    "the compact canonical mm spelling remains a literal"
  );
  assert.ok(!methodRoots(compact).includes("_snap_evaluate_length_expression"));

  for (const expression of ["10 MM", "10 inch", "span + 1 mm", "10 furlong"]) {
    const data: JsonValue = {
      schemaVersion: 1,
      frame: "component",
      geometry: {
        length: expression,
        width: "4 mm",
        thickness: "1 mm",
        engagementDepth: "0.6 mm",
      },
      material: { name: "ABS", modulus: 2100 },
      support: { condition: "cantilever" },
    };
    assert.ok(
      methodRoots(data).includes("_snap_evaluate_length_expression"),
      `${expression} must retain the generic UnitsManager path`
    );
    assert.ok(
      methodWrapper(data).includes(
        '_snap_evaluate_length_expression(ctx, _cad_document_cast("object",'
      ),
      `${expression} must not be normalized or rejected by TypeScript`
    );
  }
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
    "metrics, strain = _snap_evaluate_metrics"
  );
  assert.ok(dimensionGuard >= 0);
  assert.ok(dimensionGuard < modulusValue);
  assert.ok(modulusValue < yieldValue);
  assert.ok(yieldValue < metricCalculation);
  assert.ok(!withYield.includes('"angle": "15 deg"'));
  assert.ok(!withYield.includes("ABS"));
  assert.ok(withYield.includes(", 192, 12, "));
  assert.ok(
    withYield.includes(
      '"linear-elastic small-deflection fixed-fixed beam (both ends clamped, centered transverse point load): deflection = P L^3 / (192 E I), I = w t^3 / 12"'
    )
  );
  assert.equal(
    (withYield.match(/_snap_evaluate_length_literal\(ctx,/g) ?? []).length,
    5
  );

  const withoutYieldOrDeflection = methodWrapper(snapData({ modulus: 2100 }));
  assert.ok(withoutYieldOrDeflection.includes("deflection = engagement"));
  assert.ok(withoutYieldOrDeflection.includes(", 3, 1.5, "));
  assert.ok(
    withoutYieldOrDeflection.includes(
      '"linear-elastic small-deflection cantilever with a tip point load: deflection = P L^3 / (3 E I), I = w t^3 / 12"'
    )
  );
  assert.ok(!withoutYieldOrDeflection.includes("yield_strength"));
  assert.ok(withoutYieldOrDeflection.includes("_snap_evaluate_length_literal"));
  assert.ok(
    !withoutYieldOrDeflection.includes("_snap_evaluate_length_expression")
  );
  assert.ok(
    !withoutYieldOrDeflection.includes("_snap_evaluate_pressure_string")
  );
  assert.equal(
    (
      withoutYieldOrDeflection.match(/_snap_evaluate_length_literal\(ctx,/g) ??
      []
    ).length,
    4
  );
});

test("snap.evaluate prepared payloads omit the generic length parser for the 11 qualified unit literals", () => {
  for (const [index, data] of qualifiedUnitLiteralInputs.entries()) {
    const prepared = runtime.prepare({
      operation: "snap.evaluate",
      data,
      document,
      requestId: `snap-evaluate-literal-minimum-${index}`,
    });
    const shape = payloadShape(prepared.request.code);
    assert.ok(
      !shape.imports.includes("import re"),
      `case ${index}: regex import is not needed for mm literals`
    );
    assert.ok(
      !prepared.request.code.includes("re.findall"),
      `case ${index}: token scanner is not needed for mm literals`
    );
    assert.ok(
      !prepared.request.code.includes('"atan2"'),
      `case ${index}: generic expression constants are not needed for mm literals`
    );
    assert.ok(
      !prepared.request.code.includes('"cm/cm"'),
      `case ${index}: dimensionless-expression branch is not needed for mm literals`
    );
    assert.ok(
      prepared.request.code.includes("manager.isValidExpression"),
      `case ${index}: SDK expression validation must remain`
    );
    assert.ok(
      prepared.request.code.includes("manager.evaluateExpression"),
      `case ${index}: SDK unit conversion must remain`
    );
    assert.ok(
      prepared.request.code.includes("math.isfinite"),
      `case ${index}: finite-result guard must remain`
    );
    assert.ok(
      prepared.request.code.includes("ctx.assert_identity()") &&
        prepared.request.code.includes("component = ctx.ref(ctx.root)"),
      `case ${index}: document identity and root-reference guards must remain`
    );
  }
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
    _SnapEvaluateContext: ["__init__", "assert_identity", "ref"],
  };
  const expectedImports = [
    "from typing import TYPE_CHECKING",
    "from typing import cast as _cad_document_cast",
    "import adsk.core",
    "import adsk.fusion as _cad_document_fusion",
    "import json",
    "import math",
  ].sort();
  const expectedTypingImports = [
    "from typing import Protocol as _CAD_PROTOCOL",
    "from collections.abc import Callable",
    "from collections.abc import Mapping",
    "from collections.abc import Sequence",
    "from typing import TypeAlias",
  ].sort();
  for (const [data, required, absent, functions] of [
    [
      snapData({ modulus: "2.1 GPa", support: "cantilever" }),
      [
        "_SnapEvaluateContext",
        "_snap_evaluate_metrics",
        "_snap_evaluate_without_yield",
      ],
      [
        "_snap_evaluate_pressure_string",
        "_snap_evaluate_length_expression",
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
      ],
      [
        "_snap_evaluate_pressure_string",
        "_snap_evaluate_length_expression",
        "_snap_evaluate_with_yield",
        "_CadQueryContext",
        "_cad_basic_reference_ref_full",
        "yield_strength",
      ],
      [
        "_cad_document_design",
        "_cad_document_pin_fields",
        "_cad_document_target_identity",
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
      ],
      [
        "_snap_evaluate_pressure_string",
        "_snap_evaluate_length_expression",
        "_snap_evaluate_without_yield",
        "_CadQueryContext",
        "_cad_basic_reference_ref_full",
      ],
      [
        "_cad_document_design",
        "_cad_document_pin_fields",
        "_cad_document_target_identity",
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
      ],
      [
        "_snap_evaluate_pressure_string",
        "_snap_evaluate_length_expression",
        "_snap_evaluate_with_yield",
        "_CadQueryContext",
        "_cad_basic_reference_ref_full",
        "yield_strength",
      ],
      [
        "_cad_document_design",
        "_cad_document_pin_fields",
        "_cad_document_target_identity",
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
      ],
      [
        "_snap_evaluate_pressure_string",
        "_snap_evaluate_length_expression",
        "_snap_evaluate_without_yield",
        "_CadQueryContext",
        "_cad_basic_reference_ref_full",
      ],
      [
        "_cad_document_design",
        "_cad_document_pin_fields",
        "_cad_document_target_identity",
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
      ],
      [
        "_snap_evaluate_pressure_string",
        "_snap_evaluate_length_expression",
        "_snap_evaluate_with_yield",
        "_CadQueryContext",
        "_cad_basic_reference_ref_full",
        "yield_strength",
      ],
      [
        "_cad_document_design",
        "_cad_document_pin_fields",
        "_cad_document_target_identity",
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
      ],
      [
        "_snap_evaluate_pressure_string",
        "_snap_evaluate_length_expression",
        "_snap_evaluate_without_yield",
        "_CadQueryContext",
        "_cad_basic_reference_ref_full",
      ],
      [
        "_cad_document_design",
        "_cad_document_pin_fields",
        "_cad_document_target_identity",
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
      ],
      [
        "_snap_evaluate_pressure_string",
        "_snap_evaluate_length_expression",
        "_snap_evaluate_with_yield",
        "_CadQueryContext",
        "_cad_basic_reference_ref_full",
        "yield_strength",
      ],
      [
        "_cad_document_design",
        "_cad_document_pin_fields",
        "_cad_document_target_identity",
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
      ],
      [
        "_snap_evaluate_pressure_string",
        "_snap_evaluate_length_expression",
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
      ],
      [
        "_snap_evaluate_pressure_string",
        "_snap_evaluate_length_expression",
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
      ],
      [
        "_snap_evaluate_pressure_string",
        "_snap_evaluate_length_expression",
        "_snap_evaluate_without_yield",
        "_CadQueryContext",
        "_cad_basic_reference_ref_full",
      ],
      [
        "_cad_document_design",
        "_cad_document_pin_fields",
        "_cad_document_target_identity",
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
    assert.ok(!prepared.request.code.includes("_fastener_contract"));
    assert.ok(prepared.request.code.includes("_snap_evaluate_length_literal"));
    assert.ok(!prepared.request.code.includes("re.findall"));
    assert.ok(!prepared.request.code.includes('"atan2"'));
    assert.ok(!prepared.request.code.includes('"cm/cm"'));
    assert.ok(
      prepared.request.code.includes(
        '"documentIdentity": {"creationId": doc.creationId, "name": doc.name},'
      )
    );
    assert.ok(prepared.request.code.includes('"warnings": [],'));
    assert.ok(prepared.request.code.includes('"affected": [],'));
    assert.ok(!prepared.request.code.includes('"angle": "15 deg"'));
    assert.equal((prepared.request.code.match(/"angle":/g) ?? []).length, 1);
    assert.equal((prepared.request.code.match(/"torque":/g) ?? []).length, 1);
    const preparedShape = payloadShape(prepared.request.code);
    assert.deepEqual(
      preparedShape.functions,
      [...functions, "_snap_evaluate_length_literal"].sort()
    );
    assert.deepEqual(preparedShape.classes, expectedClasses);
    assert.deepEqual(preparedShape.imports, expectedImports);
    assert.deepEqual(preparedShape.typingImports, expectedTypingImports);
    if (hasNestedInputField(data, "geometry", "deflection")) {
      const engagementValidation = preparedShape.moduleStatements.findIndex(
        (statement) =>
          statement.startsWith("_snap_evaluate_length_literal(ctx,") ||
          statement.startsWith("_snap_evaluate_length_expression(ctx,")
      );
      const explicitDeflection = preparedShape.moduleStatements.findIndex(
        (statement) => statement.startsWith("deflection = ")
      );
      assert.ok(
        !preparedShape.moduleStatements.some((statement) =>
          statement.startsWith("engagement = ")
        ),
        "explicit-deflection payloads must not store an unused engagement conversion"
      );
      assert.ok(
        engagementValidation >= 0 && engagementValidation < explicitDeflection,
        "engagementDepth validation remains before explicit deflection"
      );
    } else {
      assert.ok(
        preparedShape.moduleStatements.some((statement) =>
          statement.startsWith("engagement = ")
        ),
        "implicit-deflection payloads retain the converted engagement value"
      );
      assert.ok(
        preparedShape.moduleStatements.includes("deflection = engagement"),
        "implicit deflection still uses engagement"
      );
    }
    for (const [field, expected] of Object.entries(expectedGm16Envelope))
      assert.deepEqual(
        preparedShape.literalResultFields[field],
        expected,
        field
      );
    assert.ok(
      preparedShape.moduleStatements.includes("component = ctx.ref(ctx.root)")
    );
    const rootReference =
      preparedShape.classMethods["_SnapEvaluateContext"]!["ref"]!;
    assert.ok(rootReference.includes("raise RuntimeError"));
    assert.ok(!rootReference.includes("try"));
    assert.ok(!rootReference.includes("except"));
    const metricFunction =
      preparedShape.functionBodies["_snap_evaluate_metrics"]!;
    assert.deepEqual(
      preparedShape.functionReturnTupleLengths["_snap_evaluate_metrics"],
      [2],
      "the prepared metrics helper returns only metrics and strain"
    );
    assert.ok(
      preparedShape.moduleStatements.some((statement) =>
        statement.startsWith("metrics, strain = _snap_evaluate_metrics(")
      ),
      "the prepared call does not destructure a separate stress value"
    );
    assert.ok(
      metricFunction.includes(
        "strain = strain_factor * thickness * deflection / (length * length)"
      )
    );
    assert.ok(
      metricFunction.includes(
        "'scope': 'no fatigue-life or large-deflection claim'"
      )
    );
    assert.ok(
      metricFunction.includes("'stress': {'value': stress, 'units': 'MPa'}"),
      "stress remains in the output metrics object"
    );
    assert.ok(!metricFunction.includes("if support"));
    if (hasNestedInputField(data, "material", "yieldStrength")) {
      assert.ok(
        preparedShape.functionBodies["_snap_evaluate_with_yield"]!.includes(
          "metrics['stress']"
        ),
        "yield evaluation reads the stress already present in metrics"
      );
    } else {
      assert.ok(
        !prepared.request.code.includes(
          "metrics, strain, _ = _snap_evaluate_metrics"
        ),
        "no-yield payloads do not carry the ignored third result"
      );
    }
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
    const execution = runPreparedPython(prepared.request.code);
    assertGm16Oracle(data, execution.result);
    const expressions = [
      "10 mm",
      "4 mm",
      "1 mm",
      "0.6 mm",
      ...(hasNestedInputField(data, "geometry", "deflection")
        ? ["0.6 mm"]
        : []),
    ];
    assert.deepEqual(
      execution.unitCalls,
      expressions.flatMap((expression) => [
        ["isValidExpression", expression, "cm"],
        ["evaluateExpression", expression, "cm"],
      ]),
      "the input preserves declared length validation order"
    );
    assert.equal(execution.activeIsTarget, true);
    assert.equal(execution.activateCalls, 0);
  }

  const genericPrepared = runtime.prepare({
    operation: "snap.evaluate",
    data: {
      schemaVersion: 1,
      frame: "component",
      geometry: {
        length: "beamLength / 2",
        width: "4 mm",
        thickness: "1 mm",
        engagementDepth: "0.6 mm",
      },
      material: { name: "ABS", modulus: 2100 },
      support: { condition: "cantilever" },
    },
    document,
    requestId: "snap-evaluate-generic-expression-admission",
  });
  const genericShape = payloadShape(genericPrepared.request.code);
  assert.ok(genericShape.imports.includes("import re"));
  assert.ok(
    genericShape.functions.includes("_snap_evaluate_length_expression")
  );
  assert.ok(genericShape.functions.includes("_snap_evaluate_length_literal"));
  await admission.check(admission.prepare(genericPrepared.request.code));
  const genericNative = preparePinnedPython(
    genericPrepared.request.code,
    genericPrepared.request.document,
    genericPrepared.request.resultMode
  );
  await admission.check(admission.prepare(genericNative.code));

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

test("snap.evaluate uses support-specific strain for cantilever and fixed-fixed beams", () => {
  const result = runPython(`
metrics = namespace["_snap_evaluate_metrics"]
without_yield = namespace["_snap_evaluate_without_yield"]
with_yield = namespace["_snap_evaluate_with_yield"]
modulus = 2100.0

# Independent beam-table check: MechaniCalc, "Beam Stress & Deflection",
# https://mechanicalc.com/reference/beam-analysis (Cantilever, End Load;
# Fixed-Fixed, Center Load). For the rectangle, I = w*t^3/12 and c=t/2.
# Cantilever: delta=P*L^3/(3*E*I), Mmax=P*L, so epsilon=Mmax*c/(E*I)
# reduces to 3*delta*t/(2*L^2). Fixed-fixed with a centered point load:
# delta=P*L^3/(192*E*I), |M|max=P*L/8, so the same flexure equation reduces
# to 12*delta*t/L^2. The boundary/load case, not an 8x output multiplier,
# selects the applicable strain equation.
cantilever_model = "linear-elastic small-deflection cantilever with a tip point load: deflection = P L^3 / (3 E I), I = w t^3 / 12"
fixed_fixed_model = "linear-elastic small-deflection fixed-fixed beam (both ends clamped, centered transverse point load): deflection = P L^3 / (192 E I), I = w t^3 / 12"
cantilever, cantilever_strain = metrics(
    10.0, 4.0, 1.0, 0.6, modulus, 3.0, 1.5, cantilever_model
)
cantilever_result, cantilever_status = with_yield(
    cantilever, "cantilever", cantilever_strain, 40.0
)
assert cantilever["stiffness"] == {"value": 2.1, "units": "N/mm"}
assert cantilever["engagementForce"] == {"value": 1.26, "units": "N"}
assert cantilever["strain"] == 0.009
assert cantilever["stress"] == {"value": 18.9, "units": "MPa"}
assert cantilever["model"] == cantilever_model
assert cantilever_status == "pass"
assert cantilever_result["checks"][0]["status"] == "pass"

fixed, fixed_strain = metrics(
    10.0, 4.0, 1.0, 0.6, modulus, 192.0, 12.0, fixed_fixed_model
)
fixed_result, fixed_status = with_yield(
    fixed, "fixed-fixed", fixed_strain, 40.0
)
assert fixed["stiffness"] == {"value": 134.4, "units": "N/mm"}
assert fixed["engagementForce"] == {"value": 80.64, "units": "N"}
assert math.isclose(fixed["strain"], 0.072, rel_tol=0.0, abs_tol=1e-15)
assert math.isclose(fixed["stress"]["value"], 151.2, rel_tol=0.0, abs_tol=1e-12)
assert fixed["stress"]["units"] == "MPa"
assert fixed["model"] == fixed_fixed_model
assert fixed_status == "fail"
assert fixed_result["checks"][0]["status"] == "fail"
assert fixed_result["checks"][0]["safetyFactor"] < 1.0
assert fixed_result["support"] == "fixed-fixed"

# A different span/thickness/deflection verifies that the central-load beam
# equation scales with its inputs instead of copying an 8x result multiplier.
scaled_fixed, scaled_fixed_strain = metrics(
    20.0,
    2.0,
    1.5,
    0.4,
    modulus,
    192.0,
    12.0,
    "linear-elastic small-deflection fixed-fixed beam (both ends clamped, centered transverse point load): deflection = P L^3 / (192 E I), I = w t^3 / 12",
)
scaled_fixed_result, scaled_fixed_status = with_yield(
    scaled_fixed, "fixed-fixed", scaled_fixed_strain, 40.0
)
assert math.isclose(scaled_fixed["strain"], 0.018, rel_tol=0.0, abs_tol=1e-15)
assert math.isclose(scaled_fixed["stress"]["value"], 37.8, rel_tol=0.0, abs_tol=1e-12)
assert scaled_fixed["stress"]["units"] == "MPa"
assert scaled_fixed_status == "pass"
assert scaled_fixed_result["checks"][0]["status"] == "pass"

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

failed_metrics, failed_strain = metrics(
    10.0, 4.0, 1.0, 2.0, modulus, 3.0, 1.5, cantilever_model
)
failed, failed_status = with_yield(
    failed_metrics, "cantilever", failed_strain, 10.0
)
assert failed_status == "fail"
assert failed["checks"][0]["status"] == "fail"
assert failed["checks"][0]["stress"] == {"value": 63.0, "units": "MPa"}

equal_limit, equal_limit_status = with_yield(
    cantilever,
    "cantilever",
    cantilever_strain,
    18.9,
)
assert equal_limit_status == "fail"
assert equal_limit["checks"][0]["safetyFactor"] <= 1.0

zero_metrics, zero_strain = metrics(
    10.0, 4.0, 1.0, 0.0, modulus, 3.0, 1.5, cantilever_model
)
zero, zero_status = with_yield(
    zero_metrics, "cantilever", zero_strain, 40.0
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
