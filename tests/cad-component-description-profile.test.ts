import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import path from "node:path";
import test from "node:test";
import { createCadRuntime } from "../src/cad";
import { cadMethod as documentBinding } from "../src/cad/methods/document-status-readback";
import { cadEntityComponentBoxDescriptionPlan } from "../src/cad/methods/shared/entity-description-profiles";
import { createPythonAdmission } from "../src/python";
import { preparePinnedPython } from "../src/runtime/python";

test("qualified component description preserves frozen values, errors, and getter order", () => {
  const result = spawnSync(
    "python3",
    ["-I", "-S", "-B", "tests/fixtures/component-description-profile-test.py"],
    { encoding: "utf8" }
  );
  assert.equal(result.status, 0, `${result.stdout}\n${result.stderr}`);
  assert.match(result.stderr, /Ran 6 tests/);
});

test("actual component Caller/Native payload selects only the guarded box profile", async () => {
  const fragment = cadEntityComponentBoxDescriptionPlan;
  const runtime = createCadRuntime({
    sourceRoot: process.cwd(),
    detachTypeCheckSources: true,
    methods: [
      {
        operation: "test.component-box-description",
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
            "import adsk.fusion",
            "import json",
            "def _read_component_profile() -> dict[str, object]:",
            "    design = __swarm_document__.products.itemByProductType('DesignProductType')",
            "    if not isinstance(design, adsk.fusion.Design):",
            "        raise ValueError('Pinned document has no Fusion Design product')",
            "    return _cad_entity_component_box_snapshot(design.rootComponent, {'kind': 'component', 'name': 'root'})",
            "print(json.dumps(_read_component_profile()))",
          ].join("\n"),
      },
    ],
  });
  const document = {
    name: "Offline component description fixture",
    creationId: "component-description-fixture",
  };
  const prepared = runtime.prepare({
    operation: "test.component-box-description",
    data: {},
    document,
  });
  const code = prepared.request.code;
  assert.match(code, /def _cad_entity_component_box_snapshot\(/);
  assert.match(code, /Component description shape changed/);
  assert.match(code, /type\(valid\) is not bool/);
  assert.match(code, /bounds\.objectType != 'adsk::core::BoundingBox3D'/);
  const forbidden =
    /CadContext|def _entities\(|_CAD_KINDS|def _cad_json\(|def _cad_geometry\(|_cad_entities_|FeatureHealthStates|areaProperties|transform2|Vector3D|Matrix3D|_cad_parameter|def _document_status|TYPE_CHECKING|from collections\.abc|Canonical describe for the guarded/;
  const checkSelectedPayload = (value: string) => {
    assert.match(value, /def _cad_entity_component_box_snapshot\(/);
    assert.doesNotMatch(value, forbidden);
  };
  checkSelectedPayload(code);
  assert.throws(() =>
    checkSelectedPayload(
      code.replace(
        "def _cad_entity_component_box_snapshot(",
        "def _removed_component_box_snapshot("
      )
    )
  );
  assert.throws(() =>
    checkSelectedPayload(`${code}\ndef _cad_json(value):\n    return value\n`)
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
  const admission = createPythonAdmission({
    typingRoot: path.resolve("runtime/python/typing"),
  });
  assert.match(prepared.typeCheckPrelude ?? "", /import Mapping/);
  assert.match(prepared.typeCheckPrelude ?? "", /__swarm_document__:/);
  for (const payload of [
    `${prepared.typeCheckPrelude}\n${code}`,
    native.admissionCode,
  ]) {
    const checked = await admission.check(admission.prepare(payload));
    assert.equal(checked.report.status, "passed");
    assert.deepEqual(checked.report.diagnostics, []);
  }
});
