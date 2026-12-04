import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { resolve } from "node:path";
import test from "node:test";
import { createCadRuntime } from "../src/cad";
import { cadMethod } from "../src/cad/methods/seal-evaluate";
import type { DocumentPin, JsonValue } from "../src/contracts";
import { createPythonAdmission } from "../src/python";
import { preparePinnedPython } from "../src/runtime/python";

const sourceRoot = resolve(__dirname, "../..");
const document: DocumentPin = {
  name: "Seal evaluate prepared fixture",
  creationId: "seal-evaluate-prepared-fixture",
};
const runtime = createCadRuntime({
  sourceRoot,
  methods: [cadMethod],
  detachTypeCheckSources: true,
});
const admission = createPythonAdmission({
  typingRoot: resolve(sourceRoot, "runtime/python/typing"),
});
const python =
  process.env["REFERENCE_TEST_PYTHON"] ??
  process.env["FMCAD_REFERENCE_PYTHON"] ??
  process.env["FMCAD_PYTHON"] ??
  process.env["PYTHON"] ??
  "python3";
const commonFunctions = [
  "_seal_evaluate_contract",
  "_seal_evaluate_fields",
  "_seal_evaluate_mm",
  "_seal_evaluate_o_ring_dimensions",
  "_seal_evaluate_result",
  "_seal_evaluate_state",
] as const;
const callerImports = [
  "from typing import cast as _cad_cast",
  "import math as _seal_evaluate_math",
  "import re",
  "import math",
  "from typing import cast as _cad_document_cast",
  "import adsk.fusion as _cad_document_fusion",
  "import adsk.core",
  "import json",
].sort();
const nativeImports = [
  "import adsk.core",
  "import os as _swarm_os",
  "import json as _swarm_json",
].sort();
const typeCheckImports = [
  "from typing import TYPE_CHECKING",
  "from typing import Protocol as _CAD_PROTOCOL",
  "from collections.abc import Callable",
  "import adsk.core",
  "import adsk.fusion",
  "from collections.abc import Mapping",
  "from collections.abc import Sequence",
  "from typing import Protocol",
  "from typing import TypeAlias",
].sort();

const prepare = (data: JsonValue) => {
  const prepared = runtime.prepare({
    operation: "seal.evaluate",
    data,
    document,
    requestId: "seal-evaluate-prepared-test",
  });
  assert.equal(prepared.request.activateDocument, false);
  assert.ok(prepared.typeCheckPrelude);
  const native = preparePinnedPython(
    prepared.request.code,
    prepared.request.document,
    prepared.request.resultMode,
    prepared.request.activateDocument,
    prepared.request.documentBinding,
    [],
    prepared.typeCheckPrelude
  );
  return { prepared, native };
};

const functionNames = (code: string): readonly string[] =>
  [...code.matchAll(/^def ([A-Za-z_][A-Za-z_0-9]*)\(/gm)]
    .map((match) => match[1] ?? "")
    .sort();

const importStatements = (code: string): readonly string[] =>
  [...code.matchAll(/^\s*(?:from\s+\S+\s+import\s+.+|import\s+.+)$/gm)]
    .map(([statement]) => statement?.trim() ?? "")
    .sort();

const classNames = (code: string): readonly string[] =>
  [...code.matchAll(/^class ([A-Za-z_][A-Za-z_0-9]*)/gm)]
    .map((match) => match[1] ?? "")
    .sort();

const typeDeclarationNames = (code: string): readonly string[] =>
  [
    ...code.matchAll(
      /^\s*(?:class ([A-Za-z_][A-Za-z_0-9]*)|([A-Za-z_][A-Za-z_0-9]*): TypeAlias)/gm
    ),
  ]
    .map((match) => match[1] ?? match[2] ?? "")
    .sort();

const classMethods = (source: string, className: string): readonly string[] => {
  const classStart = source.indexOf(`class ${className}`);
  assert.notEqual(classStart, -1, `${className} must be present`);
  const classBody = source.slice(classStart);
  const nextClass = classBody.search(/\nclass /);
  const block = nextClass < 0 ? classBody : classBody.slice(0, nextClass + 1);
  return [...block.matchAll(/^\s{4,}def ([A-Za-z_][A-Za-z_0-9]*)\(/gm)].map(
    (match) => match[1] ?? ""
  );
};

const typeCheckClassMethods = (
  source: string,
  className: string
): readonly string[] => {
  const classStart = source.indexOf(`    class ${className}(`);
  assert.notEqual(classStart, -1, `${className} type must be present`);
  const classBody = source.slice(classStart);
  const nextClass = classBody.search(/\n\x20{4}class /);
  const block = nextClass < 0 ? classBody : classBody.slice(0, nextClass + 1);
  return [...block.matchAll(/^\s{8,}def ([A-Za-z_][A-Za-z_0-9]*)\(/gm)].map(
    (match) => match[1] ?? ""
  );
};

const classMethodSource = (
  source: string,
  className: string,
  methodName: string
): string => {
  const classStart = source.indexOf(`class ${className}`);
  assert.notEqual(classStart, -1, `${className} must be present`);
  const methodStart = source.indexOf(`    def ${methodName}(`, classStart);
  assert.notEqual(
    methodStart,
    -1,
    `${className}.${methodName} must be present`
  );
  const methodBody = source.slice(methodStart);
  const nextMember = methodBody.search(/\n(?: {4}def |class |[^ \t\n])/);
  return methodBody.slice(0, nextMember < 0 ? undefined : nextMember).trimEnd();
};

const assertMinimalExpressionPayload = (caller: string) => {
  assert.deepEqual(classMethods(caller, "_CadQueryContext"), [
    "_expression_text",
    "_expression_require_explicit_units",
    "_expression_dimensional",
    "length",
  ]);
  assert.match(
    classMethodSource(caller, "_CadQueryContext", "_expression_text"),
    /if not isinstance\(expression, str\) or not expression\.strip\(\)/
  );
  assert.match(
    classMethodSource(
      caller,
      "_CadQueryContext",
      "_expression_require_explicit_units"
    ),
    /not any/
  );
  assert.match(
    classMethodSource(
      caller,
      "_CadQueryContext",
      "_expression_require_explicit_units"
    ),
    /w not in constants/
  );
  assert.doesNotMatch(
    classMethodSource(
      caller,
      "_CadQueryContext",
      "_expression_require_explicit_units"
    ),
    /unitless/
  );

  const dimensional = classMethodSource(
    caller,
    "_CadQueryContext",
    "_expression_dimensional"
  );
  assert.match(dimensional, /manager\.isValidExpression\(expression, units\)/);
  assert.match(
    dimensional,
    /manager\.isValidExpression\(expression, _CAD_UNITLESS\)/
  );
  assert.match(dimensional, /manager\.evaluateExpression\(expression, units\)/);
  assert.match(dimensional, /math\.isfinite\(value\)/);
  assert.doesNotMatch(dimensional, /unitless:\s*bool|units is None|candidates/);
  assert.match(
    classMethodSource(caller, "_CadQueryContext", "length"),
    /return self\._expression_dimensional\(expression, ['"]cm['"]\)/
  );
  assert.doesNotMatch(caller, /def _expression\(/);
};

const runPreparedNative = (
  code: string,
  targetDocument: DocumentPin = document,
  backgroundIdentity = false
) => {
  return spawnSync(
    python,
    [
      "-I",
      "-S",
      "-B",
      resolve(sourceRoot, "tests/fixtures/seal-evaluate-prepared-test.py"),
    ],
    {
      input: JSON.stringify({
        code,
        document: targetDocument,
        backgroundIdentity,
      }),
      encoding: "utf8",
      timeout: 15_000,
    }
  );
};

const assertRequiredAndAbsent = (
  caller: string,
  native: string,
  expected: readonly string[],
  typeCheckPrelude: string
) => {
  assert.deepEqual(
    functionNames(caller),
    [
      "_cad_basic_reference_ref_root",
      "_cad_document_design",
      "_cad_document_pin_fields",
      "_cad_document_target_identity",
      ...commonFunctions,
      ...expected,
    ].sort()
  );
  assertMinimalExpressionPayload(caller);
  assert.deepEqual(importStatements(caller), callerImports);
  assert.deepEqual(importStatements(native), nativeImports);
  assert.deepEqual(classNames(caller), ["CadContext", "_CadQueryContext"]);
  assert.deepEqual(importStatements(typeCheckPrelude), typeCheckImports);
  assert.deepEqual(typeDeclarationNames(typeCheckPrelude), [
    "CadRootExpressionContext",
    "JsonRecord",
    "JsonValue",
    "_CadPinDocument",
    "_CadPinDocumentReferences",
    "_CadProducts",
  ]);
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
  assert.match(
    classMethodSource(caller, "CadContext", "ref"),
    /self\._basic_reference_serializer\(/
  );
  assert.deepEqual(
    typeCheckClassMethods(typeCheckPrelude, "_CadPinDocumentReferences"),
    ["count"]
  );
  assert.deepEqual(typeCheckClassMethods(typeCheckPrelude, "_CadPinDocument"), [
    "name",
    "creationId",
    "allDocumentReferences",
  ]);
  assert.deepEqual(typeCheckClassMethods(typeCheckPrelude, "_CadProducts"), [
    "itemByProductType",
  ]);
  assert.deepEqual(
    typeCheckClassMethods(typeCheckPrelude, "CadRootExpressionContext"),
    ["assert_identity", "ref", "length"]
  );
  assert.match(
    caller,
    /runtime_ctx = _CadQueryContext\(doc, design, _cad_basic_reference_ref_root\)/
  );
  const constructor = classMethodSource(caller, "CadContext", "__init__");
  assert.match(
    constructor,
    /self\._basic_reference_serializer = basic_reference_serializer/
  );
  assert.doesNotMatch(constructor, /basic_reference_resolver/);
  const identityGuard = classMethodSource(
    caller,
    "CadContext",
    "assert_identity"
  );
  assert.match(identityGuard, /self\.doc\.isValid/);
  assert.match(identityGuard, /self\.design\.parentDocument != self\.doc/);
  assert.doesNotMatch(native, /basic_reference_resolver/);
  for (const unnecessary of [
    "_cad_basic_reference_data",
    "_cad_basic_reference_resolver",
    "_cad_basic_reference_root",
    "_cad_basic_reference_ref_full",
    "_cad_basic_reference_token",
    "_cad_basic_reference_profile",
    "_cad_entity_context",
    "_cad_entity_proxy",
    "angle",
    "describe",
    "point",
  ])
    assert.doesNotMatch(caller, new RegExp(`def ${unnecessary}\\(`));
  assert.doesNotMatch(caller, /basic_reference_resolver/);
  assert.match(caller, /basic_reference_serializer:/);
  assert.match(
    caller,
    /self\._basic_reference_serializer = basic_reference_serializer/
  );
  assert.match(
    caller,
    /Pinned document identity changed during entity reference resolution/
  );
};

const baseInput = {
  schemaVersion: 1,
  frame: "component",
  oRing: { id: "10 mm", cs: "2 mm" },
  gland: { depth: "1.6 mm", width: "2.4 mm" },
};

test("seal.evaluate compiles and admits the minimal helper closure for every optional-field selection", async () => {
  for (const hasSwell of [false, true]) {
    for (const hasStretch of [false, true]) {
      for (const hasGap of [false, true]) {
        for (const hasGapLimit of [false, true]) {
          for (const hasHardStop of [false, true]) {
            const data: Record<string, JsonValue> = { ...baseInput };
            if (hasSwell) data["swell"] = 0.21;
            if (hasStretch) data["stretch"] = 4;
            if (hasGap) data["gap"] = "0.1 mm";
            if (hasGapLimit) data["extrusionGapLimit"] = "0.2 mm";
            if (hasHardStop) data["hardStop"] = { clearance: "0.05 mm" };

            const expected: string[] = [];
            if (hasSwell)
              expected.push("_seal_evaluate_fraction", "_seal_evaluate_swell");
            if (hasStretch) expected.push("_seal_evaluate_stretch");
            expected.push(
              hasGap
                ? hasGapLimit
                  ? "_seal_evaluate_gap_with_limit_without_basis"
                  : "_seal_evaluate_gap_without_limit"
                : "_seal_evaluate_no_gap"
            );
            if (hasHardStop) expected.push("_seal_evaluate_hard_stop");

            const { prepared, native } = prepare(data);
            assertRequiredAndAbsent(
              prepared.request.code,
              native.code,
              expected,
              prepared.typeCheckPrelude ?? ""
            );
            assert.ok(
              native.code.includes(
                `compile(${JSON.stringify(prepared.request.code)}, "<swarm-caller>"`
              ),
              "Native must compile this selection's exact Caller payload"
            );
            assert.equal(native.sourceHash, prepared.sourceHash);
            const checked = await admission.check(
              admission.prepare(native.admissionCode)
            );
            assert.equal(checked.report.status, "passed");
            assert.deepEqual(checked.report.diagnostics, []);
          }
        }
      }
    }
  }
});

test("seal.evaluate selects input-specific handlers and executes prepared Native payloads", async () => {
  const variants = [
    {
      name: "base",
      data: baseInput,
      expected: ["_seal_evaluate_no_gap"],
    },
    {
      name: "gap-without-limit",
      data: { ...baseInput, gap: "0.1 mm" },
      expected: ["_seal_evaluate_gap_without_limit"],
    },
    {
      name: "swell-only",
      data: { ...baseInput, swell: 0.21 },
      expected: [
        "_seal_evaluate_fraction",
        "_seal_evaluate_no_gap",
        "_seal_evaluate_swell",
      ],
    },
    {
      name: "stretch-only",
      data: { ...baseInput, stretch: 4 },
      expected: ["_seal_evaluate_no_gap", "_seal_evaluate_stretch"],
    },
    {
      name: "gap-limit-without-required-data",
      data: {
        ...baseInput,
        gap: "0.1 mm",
        extrusionGapLimit: "0.2 mm",
      },
      expected: ["_seal_evaluate_gap_with_limit_without_basis"],
    },
    {
      name: "explicit-type",
      data: { ...baseInput, type: "face" },
      expected: ["_seal_evaluate_no_gap", "_seal_evaluate_type"],
    },
    {
      name: "full-optional-contract",
      data: {
        ...baseInput,
        type: "dynamic",
        swell: 0.21,
        stretch: 7,
        gap: "0.1 mm",
        extrusionGapLimit: "0.2 mm",
        pressure: "1 MPa",
        hardness: "70 Shore A",
        hardStop: { clearance: "0.05 mm" },
      },
      expected: [
        "_seal_evaluate_fraction",
        "_seal_evaluate_gap_with_limit",
        "_seal_evaluate_hard_stop",
        "_seal_evaluate_stretch",
        "_seal_evaluate_swell",
        "_seal_evaluate_type",
      ],
    },
  ] as const;

  for (const variant of variants) {
    const { prepared, native } = prepare(variant.data);
    const caller = prepared.request.code;

    assertRequiredAndAbsent(
      caller,
      native.code,
      variant.expected,
      prepared.typeCheckPrelude ?? ""
    );
    assert.match(caller, /_seal_evaluate_state\(ctx, _data, \(/);
    assert.match(caller, /ctx\.assert_identity\(\)/);
    assert.match(caller, /_cad_basic_reference_ref_root/);
    assert.match(
      caller,
      /runtime_ctx = _CadQueryContext\(doc, design, _cad_basic_reference_ref_root\)/
    );
    assert.match(native.code, /DOCUMENT_IDENTITY_MISMATCH/);
    assert.match(native.code, /swarmSourceHash/);
    assert.doesNotMatch(caller, /class CadRootExpressionContext/);
    assert.doesNotMatch(native.code, /class CadRootExpressionContext/);
    assert.equal(
      createHash("sha256").update(caller, "utf8").digest("hex"),
      prepared.sourceHash
    );
    assert.equal(native.sourceHash, prepared.sourceHash);
    assert.ok(
      prepared.typeCheckPrelude?.includes("class CadRootExpressionContext")
    );
    assert.doesNotMatch(
      prepared.typeCheckPrelude ?? "",
      /basic_reference_resolver/
    );
    assert.deepEqual(
      typeCheckClassMethods(
        prepared.typeCheckPrelude ?? "",
        "CadRootExpressionContext"
      ),
      ["assert_identity", "ref", "length"]
    );
    assert.ok(
      native.code.includes(
        `compile(${JSON.stringify(caller)}, "<swarm-caller>"`
      ),
      "Native must compile the exact inspected Caller payload"
    );

    await admission.check(admission.prepare(native.admissionCode));

    const run = runPreparedNative(native.code);
    assert.equal(run.error, undefined, run.error?.message);
    assert.equal(run.status, 0, `${run.stdout}\n${run.stderr}`);
    const result = JSON.parse(run.stdout) as Record<string, unknown>;
    assert.equal(result["operation"], "seal.evaluate");
    assert.equal(
      result["documentIdentity"] &&
        (result["documentIdentity"] as Record<string, unknown>)["creationId"],
      document.creationId
    );
    assert.deepEqual(result["frame"], {
      space: "component",
      component: { kind: "component", name: "root" },
    });
    assert.ok(Array.isArray(result["checks"]));
    if (variant.name === "stretch-only")
      assert.equal((result["installedCs"] as { value: number }).value, 1);
    if (variant.name === "gap-limit-without-required-data") {
      const gapCheck = (
        result["checks"] as { check: string; status: string }[]
      ).find(({ check }) => check === "extrusion-gap");
      assert.equal(gapCheck?.status, "notEvaluated");
    }
    if (variant.name === "full-optional-contract") {
      assert.ok(
        Math.abs(
          (result["installedCs"] as { value: number }).value -
            2 * Math.sqrt(1.21 / 7)
        ) < 1e-12
      );
      const gapCheck = (
        result["checks"] as { check: string; status: string }[]
      ).find(({ check }) => check === "extrusion-gap");
      assert.equal(gapCheck?.status, "pass");
    }
  }
});

test("prepared Native code rejects unsupported seal types before success", () => {
  const { native } = prepare({ ...baseInput, type: "axial" });
  const run = runPreparedNative(native.code);
  assert.equal(run.error, undefined, run.error?.message);
  assert.notEqual(run.status, 0);
  assert.match(run.stderr, /type must be radial, face or dynamic/);
});

test("seal.evaluate type-check declarations stay off the prepared and Native payloads", () => {
  const { prepared, native } = prepare(baseInput);
  assert.ok(prepared.typeCheckPrelude);
  assert.doesNotMatch(
    prepared.request.code,
    /CadRootExpressionContext\(Protocol\)/
  );
  assert.doesNotMatch(native.code, /CadRootExpressionContext\(Protocol\)/);
  assert.match(native.admissionCode, /CadRootExpressionContext\(Protocol\)/);
});

test("prepared Native code rejects a missing document target before payload execution", () => {
  const { native } = prepare(baseInput);
  assert.match(native.code, /_swarm_assert_target\(\)/);
  const run = runPreparedNative(native.code, {
    ...document,
    creationId: "different-document",
  });
  assert.equal(run.error, undefined, run.error?.message);
  assert.notEqual(run.status, 0);
  assert.match(run.stderr, /DOCUMENT_IDENTITY_MISMATCH/);
});

test("seal.evaluate keeps a different active background document pinned", () => {
  const { prepared, native } = prepare(baseInput);
  assert.equal(prepared.request.activateDocument, false);
  const run = runPreparedNative(native.code, document, true);
  assert.equal(run.error, undefined, run.error?.message);
  assert.equal(run.status, 0, `${run.stdout}\n${run.stderr}`);
  assert.match(run.stderr, /BACKGROUND_DOCUMENT_UNCHANGED/);
  const result = JSON.parse(run.stdout) as Record<string, unknown>;
  assert.deepEqual(result["documentIdentity"], {
    creationId: document.creationId,
    name: document.name,
  });
});
