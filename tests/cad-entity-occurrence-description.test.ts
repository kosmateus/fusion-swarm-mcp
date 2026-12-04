import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import path from "node:path";
import test from "node:test";
import { createCadRuntime } from "../src/cad";
import { cadMethod as documentBinding } from "../src/cad/methods/document-status-readback";
import { cadEntityOccurrenceDescriptionPlan } from "../src/cad/methods/shared/entity-occurrence-description";
import { createPythonAdmission } from "../src/python";
import { preparePinnedPython } from "../src/runtime/python";

test("qualified occurrence snapshot preserves the frozen canonical values, order, and errors", () => {
  const result = spawnSync(
    process.env["REFERENCE_TEST_PYTHON"] ?? "python3",
    ["-I", "-S", "-B", "tests/fixtures/occurrence-description-profile-test.py"],
    { encoding: "utf8" }
  );
  assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`);
  assert.match(result.stderr, /Ran 5 tests/);
});

test("actual occurrence Caller/Native payload selects only the guarded snapshot", async () => {
  const fragment = cadEntityOccurrenceDescriptionPlan;
  const runtime = createCadRuntime({
    sourceRoot: process.cwd(),
    detachTypeCheckSources: true,
    methods: [
      {
        operation: "test.native-occurrence-description",
        resultMode: "none",
        activateDocument: false,
        documentBinding: "__swarm_document__",
        conditions: {},
        roots: fragment.roots,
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
            "def _read_occurrence(occurrence: 'adsk.fusion.Occurrence') -> dict[str, object]:",
            "    return _cad_entity_native_occurrence_snapshot(occurrence, {'kind': 'occurrence'})",
          ].join("\n"),
      },
    ],
  });
  const document = {
    name: "Offline occurrence description fixture",
    creationId: "occurrence-description-fixture",
  };
  const prepared = runtime.prepare({
    operation: "test.native-occurrence-description",
    data: {},
    document,
  });
  const code = prepared.request.code;
  const forbidden =
    /_CadQueryContext|def _cad_json\(|def _cad_type\(|def _cad_geometry\(|FeatureHealthStates|areaProperties|_cad_parameter|import adsk\.fusion|import enum|import math|from collections\.abc import Mapping/;
  const checkSelectedPayload = (value: string) => {
    assert.doesNotMatch(value, /_cad_occurrence_value_is_none/);
    assert.doesNotMatch(
      value,
      /class _CadOccurrenceDescriptionInput|import Protocol/
    );
    assert.match(value, /def _cad_entity_native_occurrence_snapshot\(/);
    assert.match(value, /occurrence\.transform2/);
    assert.doesNotMatch(value, forbidden);
  };
  checkSelectedPayload(code);
  assert.throws(() =>
    checkSelectedPayload(
      code.replace(
        "def _cad_entity_native_occurrence_snapshot(",
        "def _removed_occurrence_snapshot("
      )
    )
  );
  assert.throws(() =>
    checkSelectedPayload(`${code}\ndef _cad_json(value):\n    return value\n`)
  );
  assert.throws(() =>
    checkSelectedPayload(
      `${code}\ndef _cad_occurrence_value_is_none(value):\n    return value is None\n`
    )
  );
  const native = preparePinnedPython(
    code,
    document,
    prepared.request.resultMode,
    false,
    "__swarm_document__",
    [],
    prepared.typeCheckPrelude
  );
  assert.equal(native.sourceHash, prepared.sourceHash);
  assert.equal(
    native.wireHash,
    createHash("sha256").update(native.code, "utf8").digest("hex")
  );
  checkSelectedPayload(native.code);
  assert.match(prepared.typeCheckPrelude ?? "", /import.*Mapping/);
  assert.match(prepared.typeCheckPrelude ?? "", /adsk\.fusion/);
  const admission = createPythonAdmission({
    typingRoot: path.resolve("runtime/python/typing"),
  });
  for (const payload of [
    `${prepared.typeCheckPrelude}\n${code}`,
    native.admissionCode,
  ]) {
    const checked = await admission
      .check(admission.prepare(payload))
      .catch((error: unknown) => {
        throw new Error(JSON.stringify(error, null, 2), { cause: error });
      });
    assert.equal(checked.report.status, "passed");
    assert.deepEqual(checked.report.diagnostics, []);
  }
});
