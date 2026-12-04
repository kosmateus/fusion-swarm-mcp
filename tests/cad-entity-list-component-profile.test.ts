import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import test from "node:test";
import { createCadRuntime } from "../src/cad";
import { cadEntityListProfileMethod } from "../src/cad/entity-list-plan";
import { createPythonAdmission } from "../src/python";
import { preparePinnedPython } from "../src/runtime/python";

interface ComponentFixture {
  readonly root: Record<string, unknown>;
  readonly components: readonly Record<string, unknown>[];
  readonly [key: string]: unknown;
}

interface OracleCase {
  readonly name: string;
  readonly fixture: ComponentFixture;
  readonly result: { readonly entities: readonly Record<string, unknown>[] };
}

interface ComponentOracle {
  readonly runtimeCommit: string;
  readonly runtimePath: string;
  readonly runtimeSha256: string;
  readonly operation: string;
  readonly input: { readonly kind: "component" };
  readonly cases: readonly OracleCase[];
}

const oracle = JSON.parse(
  readFileSync(
    path.resolve("tests/fixtures/entity-list-component-profile-oracle.json"),
    "utf8"
  )
) as ComponentOracle;

const document = {
  name: "Component profile",
  creationId: "component-profile-doc",
};

const runtime = createCadRuntime({
  sourceRoot: process.cwd(),
  detachTypeCheckSources: true,
  methods: [cadEntityListProfileMethod],
});

const prepared = runtime.prepare({
  operation: "entity.list",
  data: oracle.input,
  document,
});

const requiredPayload = [
  "class _CadDocumentContext",
  "def _cad_document_pin_fields(",
  "def _cad_document_target_identity(",
  "def _cad_document_design(",
  "def _cad_entities_component(",
  "def _cad_entity_component_box_snapshot(",
  "def _cad_entity_list_component_reference(",
  "def _cad_entity_list_component_description(",
  "def entity_list_component_root(",
  "self.design.parentDocument != self.doc",
  "design.allComponents",
  'component.objectType != "adsk::fusion::Component"',
  'getattr(component, "nativeObject", None)',
  'getattr(component, "assemblyContext", None)',
  "bounds.objectType != 'adsk::core::BoundingBox3D'",
  "print(json.dumps(entity_list_component_root(ctx), allow_nan=False))",
] as const;

const excludedPayload = [
  "class CadContext",
  "_CadQueryContext",
  "_cad_entity_context",
  "_cad_entity_root_body_context",
  "_cad_entity_candidate_bodies",
  "_cad_entity_native_body_snapshot",
  "_cad_resolve_basic_reference_full",
  "_cad_basic_reference_ref_full",
  "def _scope(",
  "def _entities(",
  "_CAD_KINDS",
  "FeatureHealthStates",
  "_cad_geometry",
  "areaProperties",
  "import math",
  "import re",
  "TYPE_CHECKING",
] as const;

const assertPayloadMinimum = (code: string): void => {
  for (const required of requiredPayload)
    assert.ok(code.includes(required), required);
  for (const excluded of excludedPayload)
    assert.equal(code.includes(excluded), false, excluded);
  const imports = code
    .split("\n")
    .filter((line) => /^(from|import) /.test(line))
    .sort();
  assert.deepEqual(imports, [
    "from typing import cast as _cad_document_cast",
    "import adsk.core",
    "import adsk.fusion as _cad_document_fusion",
    "import json",
  ]);

  const runtimeFunctions = [...code.matchAll(/^def ([A-Za-z_]\w*)\(/gm)]
    .map((match) => match[1])
    .sort();
  assert.deepEqual(runtimeFunctions, [
    "_cad_document_design",
    "_cad_document_pin_fields",
    "_cad_document_target_identity",
    "_cad_entities_component",
    "_cad_entity_component_box_snapshot",
    "_cad_entity_list_component_description",
    "_cad_entity_list_component_reference",
    "entity_list_component_root",
  ]);
  const runtimeClasses = [...code.matchAll(/^class ([A-Za-z_]\w*)/gm)]
    .map((match) => match[1])
    .sort();
  assert.deepEqual(runtimeClasses, ["_CadDocumentContext"]);
  for (const shapeGuard of [
    "isVisible",
    "isSolid",
    "isSuppressed",
    "errorOrWarningMessage",
    "healthState",
    "geometry",
    "area",
    "volume",
    "length",
  ])
    assert.ok(code.includes(shapeGuard), `component shape guard ${shapeGuard}`);
};

const runFakeSdk = (
  code: string,
  fixture: ComponentFixture
): {
  readonly stdout?: string | null;
  readonly errorType?: string;
  readonly error?: string;
  readonly events: readonly string[];
} => {
  const encodedCode = Buffer.from(code, "utf8").toString("base64");
  const execution = spawnSync(
    process.env["REFERENCE_TEST_PYTHON"] ?? "python3",
    [
      "-I",
      "-S",
      "-B",
      "tests/fixtures/entity-list-component-profile-test.py",
      encodedCode,
    ],
    {
      encoding: "utf8",
      input: JSON.stringify(fixture),
    }
  );
  assert.equal(execution.status, 0, `${execution.stdout}\n${execution.stderr}`);
  return JSON.parse(execution.stdout.trim()) as ReturnType<typeof runFakeSdk>;
};

const assertEventsInOrder = (
  events: readonly string[],
  expected: readonly string[]
): void => {
  let previous = -1;
  for (const event of expected) {
    previous = events.indexOf(event, previous + 1);
    assert.ok(previous >= 0, `missing or out-of-order SDK event: ${event}`);
  }
};

test("private entity.list component profile matches the pinned canonical oracle", async () => {
  assert.equal(
    oracle.runtimeCommit,
    "d4d5b6d127a89b9b05b325f235b4a56e478176ab"
  );
  assert.equal(oracle.runtimePath, "assets/cad/core.py");
  assert.equal(
    oracle.runtimeSha256,
    "35cd446efe4c9d7921972b88a84aa412673c87771291b79381165afba9197014"
  );
  assert.equal(oracle.operation, "entity.list");
  assert.deepEqual(oracle.input, { kind: "component" });
  assert.equal(cadEntityListProfileMethod.operation, oracle.operation);

  const code = prepared.request.code;
  assertPayloadMinimum(code);
  assert.equal(prepared.request.resultMode, "none");
  assert.equal(prepared.request.activateDocument, false);
  assert.equal(
    prepared.sourceHash,
    createHash("sha256").update(code, "utf8").digest("hex")
  );

  const bodyPrepared = runtime.prepare({
    operation: oracle.operation,
    data: { kind: "body" },
    document,
  });
  assert.match(bodyPrepared.request.code, /entity_list_root_body\(ctx\)/);
  assert.doesNotMatch(
    bodyPrepared.request.code,
    /entity_list_component_root|_cad_entities_component/
  );

  for (const data of [
    { kind: "component", component: "Part" },
    { kind: "component", occurrence: "Assembly:1+Part:1" },
  ]) {
    assert.throws(
      () =>
        runtime.prepare({
          operation: oracle.operation,
          data,
          document,
        }),
      /qualified entity\.list profile/
    );
  }

  const defaultPrepared = runtime.prepare({
    operation: oracle.operation,
    data: {},
    document,
  });
  assert.match(defaultPrepared.request.code, /_cad_entity_list_default_points/);
  assert.doesNotMatch(
    defaultPrepared.request.code,
    /entity_list_component_root|_cad_entities_component/
  );

  const native = preparePinnedPython(
    code,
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
    createHash("sha256").update(native.code, "utf8").digest("hex")
  );
  assert.ok(native.code.includes(JSON.stringify(code)));
  assert.equal((native.code.match(/exec\(compile\(/g) ?? []).length, 1);
  assert.match(prepared.typeCheckPrelude ?? "", /import Mapping/);
  assert.match(prepared.typeCheckPrelude ?? "", /import adsk\.fusion/);
  assert.doesNotMatch(
    prepared.typeCheckPrelude ?? "",
    /CadContext|_CadQueryContext/
  );

  const admission = createPythonAdmission({
    typingRoot: path.resolve("runtime/python/typing"),
  });
  const checked = await admission.check(
    admission.prepare(native.admissionCode)
  );
  assert.equal(checked.report.status, "passed");
  assert.deepEqual(checked.report.diagnostics, []);

  for (const oracleCase of oracle.cases) {
    const execution = runFakeSdk(code, oracleCase.fixture);
    assert.equal(
      execution.errorType,
      undefined,
      `${oracleCase.name}: ${execution.error}`
    );
    assert.deepEqual(JSON.parse(execution.stdout ?? "null"), oracleCase.result);

    const identityGuard = execution.events.indexOf("doc.isValid");
    const designGuard = execution.events.indexOf("design.parentDocument");
    const enumeration = execution.events.indexOf("design.allComponents");
    assert.ok(identityGuard >= 0, `${oracleCase.name}: document guard ran`);
    assert.ok(
      designGuard > identityGuard,
      `${oracleCase.name}: design guard order`
    );
    assert.ok(
      enumeration > designGuard,
      `${oracleCase.name}: identity guard before enumeration`
    );
    if (oracleCase.fixture.components.length > 1) {
      assert.ok(
        execution.events.indexOf("components.item.0") <
          execution.events.indexOf("components.item.1")
      );
      assertEventsInOrder(execution.events, [
        "component.1.entityToken",
        "component.1.objectType",
        "component.1.name",
        "component.1.nativeObject",
        "component.1.objectType",
        "component.1.assemblyContext",
        "component.1.objectType",
        "component.1.isValid",
        "component.1.isValid",
        "component.1.isVisible.hasattr",
        "component.1.isSolid.hasattr",
        "component.1.isSuppressed.hasattr",
        "component.1.errorOrWarningMessage.hasattr",
        "component.1.healthState.hasattr",
        "component.1.boundingBox",
        "component.1.boundingBox",
        "component.1.bounds.minPoint",
        "component.1.bounds.min.x",
        "component.1.bounds.min.y",
        "component.1.bounds.min.z",
        "component.1.bounds.maxPoint",
        "component.1.bounds.max.x",
        "component.1.bounds.max.y",
        "component.1.bounds.max.z",
        "component.1.geometry.hasattr",
        "component.1.area.hasattr",
        "component.1.volume.hasattr",
        "component.1.length.hasattr",
      ]);
    }
  }

  const baseline = oracle.cases[0]!.fixture;
  for (const drift of [
    { nativeObject: true },
    { assemblyContext: true },
    { objectType: "adsk::fusion::Occurrence" },
    { extraAttributes: { isVisible: true } },
    {
      boundingBox: {
        min: [0, 0, 0],
        max: [1, 1, 1],
        objectType: "adsk::core::Point3D",
      },
    },
  ]) {
    const execution = runFakeSdk(code, {
      ...baseline,
      components: [
        {
          name: "Drifted",
          entityToken: "drifted-component",
          isValid: true,
          boundingBox: {
            min: [0, 0, 0],
            max: [1, 1, 1],
          },
          ...drift,
        },
      ],
    });
    assert.equal(execution.errorType, "ValueError");
    assert.match(execution.error ?? "", /shape changed/);
  }

  const missingValidity = code.replace("result['isValid'] = valid", "");
  assert.notEqual(missingValidity, code);
  const missingValidityResult = runFakeSdk(
    missingValidity,
    oracle.cases[0]!.fixture
  );
  assert.notDeepEqual(
    JSON.parse(missingValidityResult.stdout ?? "null"),
    oracle.cases[0]!.result
  );

  const identityGuardRemoved = code.replace(
    "if not self.doc.isValid or self.doc.creationId != self._document_creation_id:",
    "if False:"
  );
  assert.notEqual(identityGuardRemoved, code);
  const invalidDocument = runFakeSdk(identityGuardRemoved, {
    ...oracle.cases[0]!.fixture,
    documentValid: false,
  });
  assert.equal(invalidDocument.errorType, undefined);
  assert.ok(invalidDocument.events.includes("design.allComponents"));

  assert.throws(() =>
    assertPayloadMinimum(
      `${code}\ndef _unused_component_profile():\n    return None\n`
    )
  );
});
