import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { resolve } from "node:path";
import test from "node:test";
import { createCadRuntime, loadCadMethodModules } from "../src/cad";
import { cadMethod } from "../src/cad/methods/undercut-check";
import type { DocumentPin, JsonValue } from "../src/contracts";
import { createPythonAdmission } from "../src/python";
import { preparePinnedPython } from "../src/runtime/python";

const sourceRoot = resolve(__dirname, "../..");
const document: DocumentPin = {
  name: "Undercut offline fixture",
  creationId: "undercut-offline",
};
const runtime = createCadRuntime({ sourceRoot, methods: [cadMethod] });

const prepare = (data: JsonValue = {}) =>
  runtime.prepare({
    operation: "undercut.check",
    data,
    document,
    requestId: "undercut-check-offline",
  });

const sourceFunctions = (source: string): string[] =>
  [...source.matchAll(/^def ([A-Za-z_][A-Za-z_0-9]*)\(/gm)]
    .map((match) => match[1] ?? "")
    .sort();

const sourceClasses = (source: string): string[] =>
  [...source.matchAll(/^\s+class ([A-Za-z_][A-Za-z_0-9]*)\(/gm)]
    .map((match) => match[1] ?? "")
    .sort();

const expectedFunctions = [
  "_cad_document_design",
  "_sheet_recipe_angle",
  "_sheet_recipe_expression",
  "_sheet_recipe_length",
  "_undercut_check",
  "_undercut_direction",
  "_undercut_face",
  "_undercut_point",
  "_undercut_pull",
  "_undercut_result",
].sort();

const expectedClasses = ["_CadProducts", "_SheetRecipeUnitsManager"].sort();

test("undercut.check is discovered as exactly one public CAD method", () => {
  const methods = loadCadMethodModules(
    resolve(__dirname, "../src/cad/methods")
  );
  assert.equal(
    methods.filter((method) => method.operation === "undercut.check").length,
    1
  );
});

test("prepared caller has only the independently expected undercut closure", () => {
  const sample = {
    faces: [
      {
        name: "lip",
        point: ["0 mm", "0 mm", "5 mm"],
        normal: [0, 0, -1],
      },
    ],
    pullDirections: [{ name: "eject", axis: [0, 0, 1] }],
  } satisfies JsonValue;
  const withOptionalFields = {
    schemaVersion: 1,
    faces: [
      {
        name: "lip",
        point: ["0 mm", "0 mm", "5 mm"],
        normal: [0, 0, -1],
      },
    ],
    pullDirections: [[0, 0, 1]],
    undercutThreshold: "4 deg",
    frame: { label: "ignored-by-pinned-contract" },
  } satisfies JsonValue;
  const first = prepare(sample);
  const second = prepare(withOptionalFields);

  assert.deepEqual(sourceFunctions(first.request.code), expectedFunctions);
  assert.deepEqual(sourceFunctions(second.request.code), expectedFunctions);
  assert.deepEqual(sourceClasses(first.request.code), expectedClasses);
  assert.deepEqual(sourceClasses(second.request.code), expectedClasses);
  assert.equal(first.request.requestId, "undercut-check-offline");
  assert.equal(first.request.documentBinding, "__swarm_document__");
  assert.equal(first.request.activateDocument, false);
  assert.equal(first.request.resultMode, "none");
  assert.equal(
    first.sourceHash,
    createHash("sha256").update(first.request.code, "utf8").digest("hex")
  );

  for (const code of [first.request.code, second.request.code]) {
    assert.match(code, /import adsk\.core/);
    assert.match(code, /import adsk\.fusion as _cad_document_fusion/);
    assert.match(code, /import json/);
    assert.match(code, /_cad_document_design\(doc\)/);
    assert.match(code, /globals\(\)\["__swarm_document__"\]/);
    assert.match(code, /Point3D\.create/);
    assert.match(code, /isValidExpression/);
    assert.match(code, /evaluateExpression/);
    assert.doesNotMatch(
      code,
      /ctx\.call|measure\.draft|measure\.wall-map|manufacturing\.check|_dfm_blocked_method|_measure_draft|_measure_wall_map|_ZONE_KINDS|_PROTECTED_DEFAULT|BRepBody|SurfaceEvaluator|Occurrence|allOccurrences|\.activate\(|\.save\(|\.delete\(/
    );
    assert.equal(
      [...code.matchAll(/^import adsk\.core$/gm)].length,
      1,
      "the caller needs one core import for Point3D"
    );
  }
});

test("Native preparation retains identity and receipt guards for the exact caller hash", () => {
  const prepared = prepare({
    faces: [
      {
        point: ["0 mm", "0 mm", "5 mm"],
        normal: [0, 0, -1],
      },
    ],
    pullDirections: [[0, 0, 1]],
  });
  const native = preparePinnedPython(
    prepared.request.code,
    document,
    prepared.request.resultMode,
    prepared.request.activateDocument,
    prepared.request.documentBinding,
    [],
    prepared.typeCheckPrelude
  );

  assert.equal(native.sourceHash, prepared.sourceHash);
  assert.equal(
    native.sourceHash,
    createHash("sha256").update(prepared.request.code, "utf8").digest("hex")
  );
  assert.equal(
    native.wireHash,
    createHash("sha256").update(native.code, "utf8").digest("hex")
  );
  assert.match(native.code, /DOCUMENT_IDENTITY_MISMATCH/);
  assert.match(native.code, /_swarm_assert_target\(\)/);
  assert.match(native.code, /"returnValue": None/);
  assert.match(native.code, /<swarm-caller>/);
});

test("strict Python admission accepts the exact prepared Native payload", async () => {
  const pythonExecutable =
    process.env["REFERENCE_TEST_PYTHON"] ??
    process.env["FMCAD_REFERENCE_PYTHON"] ??
    process.env["FMCAD_PYTHON"] ??
    "python3";
  const prepared = prepare({
    faces: [
      {
        point: ["0 mm", "0 mm", "5 mm"],
        normal: [0, 0, -1],
      },
    ],
    pullDirections: [[0, 0, 1]],
  });
  const native = preparePinnedPython(
    prepared.request.code,
    document,
    prepared.request.resultMode,
    prepared.request.activateDocument,
    prepared.request.documentBinding,
    [],
    prepared.typeCheckPrelude
  );
  const admission = createPythonAdmission({
    typingRoot: resolve(sourceRoot, "runtime/python/typing"),
    definitionsRoot: resolve(sourceRoot, "runtime/python/typing"),
    pythonExecutable,
    pythonVersion: "3.12",
    pythonPlatform: "Linux",
  });

  let certificate: Awaited<ReturnType<typeof admission.check>>;
  try {
    certificate = await admission.check(
      admission.prepare(native.admissionCode)
    );
  } catch (error: unknown) {
    const detail =
      error instanceof Error && "pythonCheck" in error
        ? error.pythonCheck
        : error;
    throw new Error(JSON.stringify(detail, null, 2), { cause: error });
  }
  assert.equal(certificate.report.status, "passed");
  assert.equal(certificate.sourceHash, native.wireHash);
  certificate.fence(native.admissionCode);
});
