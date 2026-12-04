import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { join, resolve } from "node:path";
import test from "node:test";
import { createCadRuntime } from "../src/cad/compiler";
import { cadMethod } from "../src/cad/methods/spring-evaluate";
import { createPythonAdmission } from "../src/python";
import { preparePinnedPython } from "../src/runtime/python";

const sourceRoot = resolve(__dirname, "../..");
const python = process.env["REFERENCE_TEST_PYTHON"] ?? "python3";
const document = {
  name: "Spring evaluate payload fixture",
  creationId: "spring-evaluate-payload-fixture",
};

const baseInput = () => ({
  schemaVersion: 1,
  frame: "component",
  wireDiameter: "0.5 mm",
  meanDiameter: "8 mm",
  activeCoils: 6,
  totalCoils: 8,
  freeLength: "35 mm",
});

const cases = [
  {
    name: "default",
    data: baseInput(),
    geometry: "positive",
    option: "default",
  },
  {
    name: "installed",
    data: { ...baseInput(), installedLength: "27 mm" },
    geometry: "positive",
    option: "installed",
  },
  {
    name: "compressed",
    data: { ...baseInput(), compressedLength: "17 mm" },
    geometry: "positive",
    option: "compressed",
  },
  {
    name: "compressed with installed",
    data: {
      ...baseInput(),
      installedLength: "27 mm",
      compressedLength: "17 mm",
    },
    geometry: "positive",
    option: "compressed_installed",
  },
  {
    name: "deflection",
    data: { ...baseInput(), deflection: "18 mm" },
    geometry: "positive",
    option: "deflection",
  },
  {
    name: "deflection with installed",
    data: {
      ...baseInput(),
      installedLength: "27 mm",
      deflection: "18 mm",
    },
    geometry: "positive",
    option: "deflection_installed",
  },
  {
    name: "compressed takes precedence over deflection",
    data: {
      ...baseInput(),
      compressedLength: "17 mm",
      deflection: "18 mm",
    },
    geometry: "positive",
    option: "compressed",
  },
  {
    name: "zero active coils",
    data: { ...baseInput(), activeCoils: 0 },
    geometry: "zero",
    option: "default",
  },
  {
    name: "zero active coils with installed length",
    data: {
      ...baseInput(),
      activeCoils: 0,
      installedLength: "27 mm",
    },
    geometry: "zero",
    option: "installed",
  },
  {
    name: "zero active coils with compression",
    data: { ...baseInput(), activeCoils: 0, compressedLength: "17 mm" },
    geometry: "zero",
    option: "compressed",
  },
  {
    name: "zero active coils with deflection",
    data: { ...baseInput(), activeCoils: 0, deflection: "18 mm" },
    geometry: "zero",
    option: "deflection",
  },
] as const;

const topLevelFunctions = (source: string): readonly string[] => {
  const script = [
    "import ast, json, sys",
    "tree = ast.parse(sys.stdin.read())",
    "print(json.dumps([node.name for node in tree.body if isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef))]))",
  ].join("\n");
  const result = spawnSync(python, ["-I", "-S", "-B", "-c", script], {
    encoding: "utf8",
    input: source,
  });
  assert.equal(result.status, 0, result.stderr);
  return JSON.parse(result.stdout) as string[];
};

const classNames = (source: string): readonly string[] => {
  const script = [
    "import ast, json, sys",
    "tree = ast.parse(sys.stdin.read())",
    "print(json.dumps([node.name for node in ast.walk(tree) if isinstance(node, ast.ClassDef)]))",
  ].join("\n");
  const result = spawnSync(python, ["-I", "-S", "-B", "-c", script], {
    encoding: "utf8",
    input: source,
  });
  assert.equal(result.status, 0, result.stderr);
  return JSON.parse(result.stdout) as string[];
};

const classMethods = (source: string, name: string): readonly string[] => {
  const script = [
    "import ast, json, sys",
    "tree = ast.parse(sys.stdin.read())",
    `cls = next(node for node in ast.walk(tree) if isinstance(node, ast.ClassDef) and node.name == ${JSON.stringify(name)})`,
    "print(json.dumps([node.name for node in cls.body if isinstance(node, ast.FunctionDef)]))",
  ].join("\n");
  const result = spawnSync(python, ["-I", "-S", "-B", "-c", script], {
    encoding: "utf8",
    input: source,
  });
  assert.equal(result.status, 0, result.stderr);
  return JSON.parse(result.stdout) as string[];
};

const expectedSpringFunctions = (
  geometry: "positive" | "zero",
  option: string
) =>
  [
    "_spring_evaluate_contract",
    "_spring_evaluate_dimensions",
    "_spring_evaluate_length",
    "_spring_evaluate_measure",
    "_spring_evaluate_model_fields",
    "_spring_evaluate_number",
    "_spring_evaluate_options_" + option,
    ...(option === "default" ? [] : ["_spring_evaluate_force"]),
    "_spring_evaluate_result",
    "_spring_evaluate_wire_length",
    "_spring_evaluate_geometry_" + geometry,
  ].sort();

test("spring.evaluate prepares minimal per-input Caller and Native payloads and passes host admission", async () => {
  const runtime = createCadRuntime({
    sourceRoot,
    methods: [cadMethod],
    detachTypeCheckSources: true,
  });
  const admission = createPythonAdmission({
    typingRoot: join(sourceRoot, "runtime/python/typing"),
  });
  const hashes: Array<{
    input: string;
    callerSha256: string;
    nativeWireSha256: string;
  }> = [];
  const referenceFunctions = [
    "_cad_basic_reference_data",
    "_cad_basic_reference_ref_root",
    "_cad_basic_reference_resolver",
    "_cad_basic_reference_root",
    "_cad_document_design",
    "_cad_document_pin_fields",
    "_cad_document_target_identity",
  ];

  for (const item of cases) {
    const prepared = runtime.prepare({
      operation: "spring.evaluate",
      data: item.data,
      document,
    });
    const caller = prepared.request.code;
    const functions = topLevelFunctions(caller);
    assert.deepEqual(
      [...functions].sort(),
      [
        ...referenceFunctions,
        ...expectedSpringFunctions(item.geometry, item.option),
      ].sort(),
      `${item.name}: exact caller function closure`
    );
    assert.deepEqual(classMethods(caller, "CadContext"), [
      "__init__",
      "assert_identity",
      "ref",
    ]);
    assert.deepEqual(classMethods(caller, "_CadQueryContext"), [
      "_expression_text",
      "_expression_require_explicit_units",
      "_expression_dimensional",
      "length",
    ]);
    assert.deepEqual([...classNames(caller)].sort(), [
      "CadContext",
      "_CadQueryContext",
    ]);
    assert.match(caller, /self\.component = self\.root/);
    assert.match(caller, /ctx\.ref\(ctx\.component\)/);
    assert.doesNotMatch(
      caller,
      /def spring_evaluate\(|def _expression\(|def angle\(|def point\(|def describe\(|def resolve\(|_cad_basic_reference_ref_full|_cad_basic_reference_token|_cad_basic_reference_profile|_cad_basic_reference_name/
    );
    assert.doesNotMatch(
      caller,
      /if TYPE_CHECKING:|class _SpringEvaluateContext/
    );
    assert.ok(prepared.typeCheckPrelude);
    assert.match(
      prepared.typeCheckPrelude,
      /class _SpringEvaluateContext\(CadRootExpressionContext\)/
    );
    assert.match(
      prepared.typeCheckPrelude,
      /component: ['"]?adsk\.fusion\.Component/
    );
    assert.deepEqual([...classNames(prepared.typeCheckPrelude)].sort(), [
      "CadContextRootInterface",
      "CadRootExpressionContext",
      "_CadPinDocument",
      "_CadPinDocumentReferences",
      "_CadProducts",
      "_SpringEvaluateContext",
      "_SpringEvaluateDimensions",
      "_SpringEvaluateGeometryPositive",
      "_SpringEvaluateGeometryZero",
    ]);
    assert.deepEqual(
      classMethods(prepared.typeCheckPrelude, "CadRootExpressionContext"),
      ["assert_identity", "ref", "length"]
    );
    assert.doesNotMatch(prepared.typeCheckPrelude, /def angle\(/);
    assert.equal(
      prepared.typeCheckPrelude.match(/from collections\.abc import Callable/g)
        ?.length,
      1
    );
    assert.equal(
      prepared.typeCheckPrelude.match(/from typing import Protocol\n/g)?.length,
      1
    );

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
      native.sourceHash,
      createHash("sha256").update(caller, "utf8").digest("hex")
    );
    assert.equal(
      native.wireHash,
      createHash("sha256").update(native.code, "utf8").digest("hex")
    );
    assert.ok(native.code.includes(JSON.stringify(caller)));
    assert.doesNotMatch(native.code, /class _SpringEvaluateContext/);
    await admission
      .check(admission.prepare(native.admissionCode))
      .catch((error: unknown) => {
        throw new Error(JSON.stringify(error), { cause: error });
      });
    hashes.push({
      input: item.name,
      callerSha256: native.sourceHash,
      nativeWireSha256: native.wireHash,
    });
  }

  process.stdout.write(
    `spring.evaluate Caller/Native hashes ${JSON.stringify(hashes)}\n`
  );
});
