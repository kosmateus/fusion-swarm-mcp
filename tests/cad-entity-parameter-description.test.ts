import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import path from "node:path";
import test from "node:test";
import { createCadRuntime } from "../src/cad";
import { cadMethod as documentBinding } from "../src/cad/methods/document-status-readback";
import { cadEntityParameterDescriptionPlan } from "../src/cad/methods/shared/entity-parameter-description";
import { createPythonAdmission } from "../src/python";
import { preparePinnedPython } from "../src/runtime/python";

test("parameter description matches the frozen legacy oracle and refuses shape drift", () => {
  const result = spawnSync(
    process.env["FMCAD_PYTHON"] ?? "python3",
    [
      "-I",
      "-S",
      "-B",
      path.resolve("tests/fixtures/cad-entity-parameter-description-test.py"),
    ],
    { encoding: "utf8" }
  );
  assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`);
});

test("prepared parameter description reuses the canonical snapshot and passes admission", async () => {
  const fragment = cadEntityParameterDescriptionPlan;
  const runtime = createCadRuntime({
    sourceRoot: process.cwd(),
    detachTypeCheckSources: true,
    methods: [
      {
        operation: "test.entity-parameter-description",
        resultMode: "none",
        activateDocument: false,
        documentBinding: "__swarm_document__",
        roots: fragment.roots,
        conditions: {},
        definitions: fragment.definitions,
        sources: fragment.sources,
        typeCheckSources: (input) => [
          ...fragment.typeCheckSources,
          ...(typeof documentBinding.typeCheckSources === "function"
            ? documentBinding.typeCheckSources(input)
            : (documentBinding.typeCheckSources ?? [])),
        ],
        buildWrapper: () =>
          [
            "import adsk.core",
            "import adsk.fusion",
            "def _describe_parameter(parameter: adsk.fusion.Parameter, reference: dict[str, object]) -> dict[str, object]:",
            "    return _cad_entity_parameter_description(parameter, reference)",
            'print("_describe_parameter prepared")',
          ].join("\n"),
      },
    ],
  });
  const prepared = runtime.prepare({
    operation: "test.entity-parameter-description",
    data: {},
    document: {
      name: "Offline parameter description",
      creationId: "offline-parameter-description",
    },
  });
  const callerCode = prepared.request.code;
  assert.deepEqual(callerCode.match(/^from typing import cast as .+$/gm), [
    "from typing import cast as _cad_document_cast",
  ]);
  assert.match(callerCode, /^_cad_cast = _cad_document_cast$/m);
  const native = preparePinnedPython(
    callerCode,
    prepared.request.document,
    prepared.request.resultMode,
    prepared.request.activateDocument,
    prepared.request.documentBinding,
    [],
    prepared.typeCheckPrelude
  );
  assert.equal(
    native.code.includes("from typing import cast as _cad_cast"),
    false
  );
  assert.equal(native.code.includes("_cad_cast = _cad_document_cast"), true);
  assert.match(callerCode, /def _cad_entity_parameter_description\(/);
  assert.match(callerCode, /_cad_parameter_snapshot\(parameter\)/);
  assert.ok(native.code.includes(JSON.stringify(callerCode)));
  assert.equal(
    native.sourceHash,
    createHash("sha256").update(callerCode, "utf8").digest("hex")
  );
  assert.equal(
    native.wireHash,
    createHash("sha256").update(native.code, "utf8").digest("hex")
  );
  assert.match(native.code, /_swarm_assert_target\(\)/);
  assert.match(native.code, /offline-parameter-description/);
  const sourceInspection = spawnSync(
    process.env["FMCAD_PYTHON"] ?? "python3",
    [
      "-I",
      "-S",
      "-B",
      "-c",
      [
        "import ast",
        `source = ${JSON.stringify(callerCode)}`,
        "tree = ast.parse(source)",
        "functions = [node for node in tree.body if isinstance(node, ast.FunctionDef) and node.name == '_cad_entity_parameter_description']",
        "assert len(functions) == 1",
        "function = functions[0]",
        "attributes = {node.attr for node in ast.walk(function) if isinstance(node, ast.Attribute)}",
        "assert {'objectType', 'isValid', 'entityToken', 'name'} <= attributes",
        "assert any(isinstance(node, ast.Call) and isinstance(node.func, ast.Name) and node.func.id == '_cad_parameter_snapshot' for node in ast.walk(function))",
        "assert not any(isinstance(node, (ast.Import, ast.ImportFrom, ast.ClassDef, ast.Try)) for node in ast.walk(function))",
        "names = {node.id for node in ast.walk(function) if isinstance(node, ast.Name)}",
        "assert not names & {'CadContext', '_CadQueryContext', '_entity_query', '_entity_describe', '_cad_geometry', '_cad_json', 'FeatureHealthStates', 'allParameters'}",
        "assert not any(isinstance(node, ast.Name) and isinstance(node.ctx, ast.Store) and node.id == 'metadata' for node in ast.walk(function))",
      ].join("\n"),
    ],
    { encoding: "utf8" }
  );
  assert.equal(
    sourceInspection.status,
    0,
    `${sourceInspection.stdout}\n${sourceInspection.stderr}`
  );
  for (const payload of [callerCode, native.code, native.admissionCode]) {
    for (const unused of [
      "class CadContext",
      "class _CadQueryContext",
      "def _cad_parameter_info",
      "def _entity_query(",
      "def _entity_describe(",
      "def _cad_geometry(",
      "def _cad_parameter_numeric_snapshot(",
      "FeatureHealthStates",
      "areaProperties",
      "allParameters",
      "Protocol",
      "TypeVar",
      "metadata = snapshot['metadata']",
    ]) {
      assert.equal(payload.includes(unused), false, unused);
    }
  }
  assert.equal(callerCode.includes("TYPE_CHECKING"), false);
  assert.equal(native.code.includes("TYPE_CHECKING"), false);
  const admission = createPythonAdmission({
    typingRoot: path.resolve("runtime/python/typing"),
  });
  const checked = await admission
    .check(admission.prepare(native.admissionCode))
    .catch((error: unknown) => {
      throw new Error(JSON.stringify(error, null, 2), { cause: error });
    });
  assert.equal(checked.report.status, "passed");
  assert.deepEqual(checked.report.diagnostics, []);
});
