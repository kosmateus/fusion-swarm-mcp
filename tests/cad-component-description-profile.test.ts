import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import path from "node:path";
import test from "node:test";
import { createCadRuntime } from "../src/cad";
import { cadMethod as documentStatus } from "../src/cad/methods/document-status";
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
    methods: [
      {
        ...documentStatus,
        operation: "test.component-box-description",
        roots: (input) => [
          ...(typeof documentStatus.roots === "function"
            ? documentStatus.roots(input)
            : documentStatus.roots
          ).filter((symbol) => symbol !== "_document_status"),
          ...fragment.roots,
        ],
        definitions: [...documentStatus.definitions, ...fragment.definitions],
        sources: [...documentStatus.sources, ...fragment.sources],
        typingSources: (input) => [
          ...(typeof documentStatus.typingSources === "function"
            ? documentStatus.typingSources(input)
            : (documentStatus.typingSources ?? [])),
          ...fragment.typingSources,
        ],
        buildWrapper: (input) =>
          documentStatus
            .buildWrapper(input)
            .replace(
              "print(json.dumps(_document_status(doc)))",
              [
                "import adsk.fusion",
                "design = doc.products.itemByProductType('DesignProductType')",
                "if not isinstance(design, adsk.fusion.Design):",
                "    raise ValueError('Pinned document has no Fusion Design product')",
                "component = design.rootComponent",
                "reference = {'kind': 'component', 'name': component.name, 'token': component.entityToken}",
                "print(json.dumps(_cad_entity_component_box_snapshot(component, reference)))",
              ].join("\n")
            ),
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
    /CadContext|def _entities\(|_CAD_KINDS|def _cad_json\(|def _cad_geometry\(|_cad_entities_|FeatureHealthStates|areaProperties|transform2|Vector3D|Matrix3D|_cad_parameter|def _document_status/;
  assert.doesNotMatch(code, forbidden);
  const native = preparePinnedPython(
    code,
    document,
    prepared.request.resultMode
  );
  assert.equal(native.sourceHash, prepared.sourceHash);
  assert.equal(
    native.wireHash,
    createHash("sha256").update(native.code, "utf8").digest("hex")
  );
  assert.doesNotMatch(native.code, forbidden);
  const admission = createPythonAdmission({
    typingRoot: path.resolve("runtime/python/typing"),
  });
  for (const payload of [code, native.code]) {
    const checked = await admission.check(admission.prepare(payload));
    assert.equal(checked.report.status, "passed");
    assert.deepEqual(checked.report.diagnostics, []);
  }
});
