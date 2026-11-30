import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { resolve } from "node:path";
import test from "node:test";
import { createCadRuntime } from "../src/cad";
import { cadMethod } from "../src/cad/methods/param-apply";
import type { BrokerPort, DocumentPin, JsonValue } from "../src/contracts";
import { createPythonAdmission } from "../src/python";
import { preparePinnedPython } from "../src/runtime/python";

const sourceRoot = resolve(__dirname, "../..");
const pin: DocumentPin = {
  name: "Parameter apply fixture",
  creationId: "parameter-apply-creation",
};
const runtime = createCadRuntime({ sourceRoot, methods: [cadMethod] });

const prepare = (data: JsonValue, document: DocumentPin = pin) =>
  runtime.prepare({
    operation: "param.apply",
    data,
    document,
    requestId: "param-apply-offline",
  });

const runPython = (code: string, setup = "") =>
  spawnSync(
    process.env["PYTHON"] ?? "python3",
    [
      "-I",
      "-S",
      "-B",
      resolve(sourceRoot, "tests/fixtures/cad-param-apply.py"),
    ],
    {
      encoding: "utf8",
      input: JSON.stringify({
        code: preparePinnedPython(
          code,
          pin,
          "capture",
          false,
          "__swarm_document__"
        ).code,
        setup,
      }),
      timeout: 15_000,
      maxBuffer: 1024 * 1024,
    }
  );

test("param.apply executes a forward dependency batch in dependency order", () => {
  const prepared = prepare({
    parameters: [
      { name: "outer", expression: "2 * wall", unit: "mm" },
      { name: "wall", expression: "3 mm", unit: "mm" },
    ],
  });
  const code = prepared.request.code;
  assert.deepEqual(prepared.request.document, pin);
  assert.equal(
    prepared.artifact.sha256,
    createHash("sha256").update(code).digest("hex")
  );
  for (const expected of [
    "def _param_apply_plan(",
    "def _param_apply_expand(",
    "def _param_apply_validate(",
    "def _param_apply_write(",
    "def _param_apply_reject_existing(",
    "def _param_apply_create(",
    "def _param_apply_expression(",
    "def _cad_parameter_numeric_snapshot(",
    "class _CadProducts(_CAD_PROTOCOL)",
    "def itemByProductType(self, product_type: str, /) -> object | None",
    "JsonRecord: TypeAlias",
    "import adsk.fusion as _EntityFusionTypes",
    "import adsk.core as _EntityCoreTypes",
    "_EntityFusionTypes.Parameter",
    "_EntityCoreTypes.Attribute",
    'doc = _cad_document_cast("adsk.core.Document", globals()["__swarm_document__"])',
  ])
    assert.ok(code.includes(expected), expected);
  assert.doesNotMatch(code, /\bcad_document_pin\b/);
  for (const unrelated of [
    "class CadContext",
    "class _CadDocument(_CAD_PROTOCOL)",
    "_entity_query",
    "_entity_context",
    "_cad_parameter_info",
    "def _cad_geometry(",
    "_EntityAttributePredicate",
    "_EntityNormalizedFilters",
    "_EntityGeometry",
    "_CadItemCollection",
    "class _CadPinDocument",
    "def _cad_document_pin_",
    "def _cad_document_target_identity(",
    "app.documents",
    "allDocumentReferences",
    "_param_dependencies",
    "_cad_document_target(",
    "def _cad_document_pin_identity(",
    "def _cad_document_pin_validate_file_id(",
    "def _cad_document_pin_validate_version(",
    "def _cad_document_pin_verify_file_id(",
    "def _cad_document_pin_verify_version(",
    "_cad_geometry",
    "def _cad_entity",
    "class _CadDataFile",
    "class _CadDocumentReferences",
    "_CadPinFileDataFile",
    "_CadPinVersionDataFile",
    "_CadPinFileIdDocument",
    "_CadPinVersionDocument",
    "dataFile",
    "versionNumber",
    "checkpoint_guard",
    "_cad_param_assert_checkpoint",
    "_param_checkpoint",
    "ParamCheckpointGuardV1",
    "fmcad.param-checkpoint-v1",
    "fingerprint",
    "stateDigest",
    "_fmcadCheckpointGuard",
    "_param_apply_parameter_snapshot",
  ])
    assert.ok(!code.includes(unrelated), unrelated);

  const execution = runPython(code);
  assert.equal(execution.status, 0, execution.stdout + execution.stderr);
  const outcome = JSON.parse(execution.stdout) as {
    result: {
      parameters: Array<{ name: string; expression: string; changed: boolean }>;
      created: Array<{ token: string | null; kind: string; name: string }>;
      prevalidated: boolean;
      atomic: boolean;
    };
    writes: string[];
  };
  assert.deepEqual(
    outcome.result.parameters.map(({ name, expression, changed }) => ({
      name,
      expression,
      changed,
    })),
    [
      { name: "wall", expression: "3 mm", changed: true },
      { name: "outer", expression: "2 * wall", changed: true },
    ]
  );
  assert.deepEqual(outcome.result.created, [
    { token: "parameter-token-wall", kind: "parameter", name: "wall" },
    { token: "parameter-token-outer", kind: "parameter", name: "outer" },
  ]);
  assert.equal(outcome.result.prevalidated, true);
  assert.equal(outcome.result.atomic, false);
  assert.deepEqual(outcome.writes, ["wall", "outer"]);
});

test("param.apply default payload is create-only and still rejects existing parameters", () => {
  const prepared = prepare({
    parameters: [{ name: "size", expression: "size", unit: "mm" }],
  });
  const code = prepared.request.code;
  assert.ok(code.includes("def _param_apply_reject_existing("));
  assert.ok(code.includes("def _param_apply_create("));
  assert.ok(!code.includes("def _param_apply_upsert("));
  assert.ok(!code.includes("def _param_apply_require_confirm("));
  assert.ok(!code.includes('data.get("overwrite")'));
  assert.ok(!code.includes('data.get("confirm")'));
  assert.ok(!code.includes("overwrite must be boolean"));
  assert.ok(!code.includes("confirm must be boolean"));
  assert.ok(code.includes("requires overwrite: true"));
  assert.ok(!code.includes("parameter.expression ="));

  const execution = runPython(
    code,
    `
existing = Parameter("size", "1 mm", "mm", "existing")
user_parameters.add_existing(existing)
`
  );
  assert.equal(execution.status, 0, execution.stdout + execution.stderr);
  assert.deepEqual(JSON.parse(execution.stdout), {
    errorType: "ValueError",
    error: "Updating size requires overwrite: true",
    writes: [],
    parameterNames: ["size"],
    activeIsTarget: true,
    activateCalls: 0,
  });
});

test("param.apply rejects existing text parameters before numeric snapshot access", () => {
  const setup = `
existing = Parameter("label", "original", "text", "existing")
user_parameters.add_existing(existing)
`;
  const unsupported = runPython(
    prepare({
      parameters: [{ name: "label", expression: "updated" }],
    }).request.code,
    setup
  );
  assert.equal(unsupported.status, 0, unsupported.stdout + unsupported.stderr);
  assert.deepEqual(JSON.parse(unsupported.stdout), {
    errorType: "ValueError",
    error:
      "Text parameters are unsupported; param.apply handles numeric parameters only",
    writes: [],
    parameterNames: ["label"],
    activeIsTarget: true,
    activateCalls: 0,
  });

  const unitChange = runPython(
    prepare({
      parameters: [{ name: "label", expression: "2 mm", unit: "mm" }],
    }).request.code,
    setup
  );
  assert.equal(unitChange.status, 0, unitChange.stdout + unitChange.stderr);
  assert.deepEqual(JSON.parse(unitChange.stdout), {
    errorType: "ValueError",
    error: "Changing parameter unit is unsupported: label",
    writes: [],
    parameterNames: ["label"],
    activeIsTarget: true,
    activateCalls: 0,
  });
});

test("param.apply selects payload helpers from explicit overwrite and confirm inputs", () => {
  const parameters = [{ name: "size", expression: "2 mm", unit: "mm" }];
  const defaultCode = prepare({ parameters }).request.code;
  const overwriteFalseCode = prepare({
    parameters,
    overwrite: false,
  }).request.code;
  const confirmWithoutOverwriteCode = prepare({
    parameters,
    confirm: true,
  }).request.code;
  assert.equal(overwriteFalseCode, defaultCode);
  assert.equal(confirmWithoutOverwriteCode, defaultCode);

  const overwriteCode = prepare({
    parameters,
    overwrite: true,
  }).request.code;
  assert.ok(overwriteCode.includes("def _param_apply_upsert("));
  assert.ok(overwriteCode.includes("def _param_apply_require_confirm("));
  assert.ok(!overwriteCode.includes("def _param_apply_reject_existing("));
  assert.ok(!overwriteCode.includes("confirm must be boolean"));
  assert.ok(!overwriteCode.includes('data.get("confirm")'));
  const overwriteCreate = runPython(overwriteCode);
  assert.equal(
    overwriteCreate.status,
    0,
    overwriteCreate.stdout + overwriteCreate.stderr
  );
  assert.deepEqual(JSON.parse(overwriteCreate.stdout).writes, ["size"]);

  const explicitFalseConfirmCode = prepare({
    parameters,
    overwrite: true,
    confirm: false,
  }).request.code;
  assert.equal(explicitFalseConfirmCode, overwriteCode);

  const confirmedCode = prepare({
    parameters,
    overwrite: true,
    confirm: true,
  }).request.code;
  assert.ok(confirmedCode.includes("def _param_apply_upsert("));
  assert.ok(!confirmedCode.includes("def _param_apply_require_confirm("));
  assert.ok(!confirmedCode.includes("def _param_apply_reject_existing("));
  assert.ok(!confirmedCode.includes("overwrite must be boolean"));
  assert.ok(!confirmedCode.includes("confirm must be boolean"));

  assert.throws(
    () => prepare({ parameters, overwrite: "yes" }),
    /overwrite must be boolean/
  );
  assert.throws(
    () => prepare({ parameters, confirm: 1 }),
    /confirm must be boolean/
  );
});

test("param.apply omits unitless handling for dimensioned inputs and imports cast once", () => {
  const parameters = [{ name: "size", expression: "2 mm", unit: "mm" }];
  const dimensionedInputs: JsonValue[] = [
    { parameters },
    { parameters, overwrite: true },
    { parameters, overwrite: true, confirm: true },
  ];
  for (const input of dimensionedInputs) {
    const code = prepare(input).request.code;
    assert.ok(!code.includes("def _param_apply_expression_input_unitless("));
    assert.ok(
      !code.includes('if unit == "" and type(expression) in (int, float):')
    );
    assert.ok(!code.includes("Unitless value must be finite"));
    assert.ok(!code.includes("def _param_apply_expression_unitless("));
    assert.ok(!code.includes("def _param_apply_expression_flexible("));
    assert.ok(!code.includes('requested_units = units or "cm/cm"'));
    assert.deepEqual(code.match(/^from typing import cast.*$/gm) ?? [], [
      "from typing import cast as _cad_document_cast",
    ]);
    assert.match(code, /^_cad_cast = _cad_document_cast$/m);
    assert.doesNotMatch(code, /^from typing import cast as _cad_cast$/m);
  }

  const unitless = prepare({
    parameters: [{ name: "count", expression: 4, unit: "" }],
  }).request.code;
  assert.ok(unitless.includes("def _param_apply_expression_input_unitless("));
  assert.ok(unitless.includes("if type(expression) in (int, float):"));
  assert.ok(unitless.includes("def _param_apply_expression_unitless("));
  assert.ok(!unitless.includes("def _param_apply_expression_flexible("));
  assert.ok(!unitless.includes("_param_apply_expression_require_dimensions("));
  assert.deepEqual(unitless.match(/^from typing import cast.*$/gm) ?? [], [
    "from typing import cast as _cad_document_cast",
  ]);
  const execution = runPython(unitless);
  assert.equal(execution.status, 0, execution.stdout + execution.stderr);
  assert.equal(
    JSON.parse(execution.stdout).result.parameters[0].expression,
    "4"
  );

  const unitlessString = prepare({
    parameters: [{ name: "count", expression: "4", unit: "" }],
  }).request.code;
  assert.ok(
    !unitlessString.includes("def _param_apply_expression_input_unitless(")
  );
  assert.ok(unitlessString.includes("def _param_apply_expression_unitless("));

  const inferredUnit = prepare({
    parameters: [{ name: "count", expression: "4" }],
  }).request.code;
  assert.ok(inferredUnit.includes("def _param_apply_expression_flexible("));
  assert.ok(
    !inferredUnit.includes("def _param_apply_expression_input_flexible(")
  );
});

test("param.apply consumes Native's exact document binding without a second selection", () => {
  const data = {
    parameters: [{ name: "size", expression: "1 mm", unit: "mm" }],
  };
  const byName = prepare(data);
  const byFile = prepare(data, {
    ...pin,
    fileId: "file-parameter-apply",
  });
  const byVersion = prepare(data, {
    ...pin,
    fileId: "file-parameter-apply",
    version: 4,
  });

  for (const prepared of [byName, byFile, byVersion]) {
    assert.equal(prepared.request.activateDocument, false);
    assert.equal(prepared.request.documentBinding, "__swarm_document__");
    assert.ok(
      prepared.request.code.includes('globals()["__swarm_document__"]')
    );
    for (const unnecessary of [
      "app = adsk.core.Application.get()",
      "app.documents",
      "_cad_document_pin_",
      "_cad_document_target_identity",
      "class _CadPin",
      "allDocumentReferences",
      "_CAD_TYPEVAR",
      "_CadPinApplicationT",
    ])
      assert.ok(!prepared.request.code.includes(unnecessary), unnecessary);
  }
  assert.equal(byName.request.code, byFile.request.code);
  assert.equal(byName.request.code, byVersion.request.code);
  assert.deepEqual(byFile.request.document, {
    ...pin,
    fileId: "file-parameter-apply",
  });
  assert.deepEqual(byVersion.request.document, {
    ...pin,
    fileId: "file-parameter-apply",
    version: 4,
  });
});

test("param.apply uses the no-result Native wrapper and preserves stdout", async () => {
  const admission = createPythonAdmission({
    typingRoot: resolve(sourceRoot, "runtime/python/typing"),
  });
  const inputs: JsonValue[] = [
    { parameters: [{ name: "size", expression: "1 mm", unit: "mm" }] },
    {
      parameters: [{ name: "size", expression: "1 mm", unit: "mm" }],
      overwrite: true,
    },
    {
      parameters: [{ name: "size", expression: "1 mm", unit: "mm" }],
      overwrite: true,
      confirm: true,
    },
  ];
  const nativeCodes = inputs.map((data) => {
    const prepared = prepare(data);
    assert.equal(prepared.request.resultMode, "none");
    const native = preparePinnedPython(
      prepared.request.code,
      prepared.request.document,
      prepared.request.resultMode,
      prepared.request.activateDocument,
      prepared.request.documentBinding
    );
    for (const captureOnly of [
      "_swarm_scope",
      "_swarm_scope.get(",
      'str(_swarm_scope["_mcp_result"])',
    ])
      assert.ok(!native.code.includes(captureOnly), captureOnly);
    return native.code;
  });
  for (const code of nativeCodes)
    await admission.check(admission.prepare(code));

  const defaultNativeCode = nativeCodes[0];
  assert.ok(defaultNativeCode);
  const execution = runPython(defaultNativeCode);
  assert.equal(execution.status, 0, execution.stdout + execution.stderr);
  const outcome = JSON.parse(execution.stdout) as {
    result: { parameters: Array<{ name: string }> };
  };
  assert.equal(outcome.result.parameters[0]?.name, "size");
});

test("param.apply NameCID payloads omit generic selector typing in every mode", async () => {
  const parameters = [{ name: "size", expression: "1 mm", unit: "mm" }];
  const inputs: Array<[string, JsonValue]> = [
    ["default", { parameters }],
    ["overwrite", { parameters, overwrite: true }],
    ["confirm", { parameters, overwrite: true, confirm: true }],
  ];
  const admission = createPythonAdmission({
    typingRoot: resolve(sourceRoot, "runtime/python/typing"),
  });

  for (const [mode, data] of inputs) {
    const prepared = prepare(data);
    const code = prepared.request.code;
    for (const absent of [
      "_CAD_GENERIC",
      "_CAD_TYPEVAR",
      "_CadPinDocumentT",
      "_CadPinApplicationT",
      "class _CadPinDocuments",
      "class _CadPinApplication",
      "_CadPinFileIdDocument",
      "_CadPinVersionDocument",
      'cast("_CadPinApplication',
    ])
      assert.ok(!code.includes(absent), `${mode}: ${absent}`);
    assert.equal(prepared.request.activateDocument, false);
    assert.equal(prepared.request.documentBinding, "__swarm_document__");
    assert.ok(code.includes('globals()["__swarm_document__"]'), mode);
    assert.ok(!code.includes("app = adsk.core.Application.get()"), mode);
    assert.match(
      code,
      /doc = _cad_document_cast\("adsk\.core\.Document", globals\(\)\["__swarm_document__"\]\)/
    );
    assert.ok(!code.includes("_cad_document_target_identity"), mode);
    assert.ok(!code.includes("allDocumentReferences"), mode);
    await admission.check(admission.prepare(code));
  }
});

test("param.apply actual numeric callers omit the text snapshot branch", async () => {
  const dimensioned = {
    parameters: [{ name: "size", expression: "1 mm", unit: "mm" }],
  };
  const unitless = {
    parameters: [{ name: "count", expression: 2, unit: "" }],
  };
  const flexible = {
    parameters: [
      { name: "size", expression: "1 mm", unit: "mm" },
      { name: "count", expression: 2, unit: "" },
    ],
  };
  const inputs: Array<[string, JsonValue]> = [
    ["default-dimensioned", dimensioned],
    ["overwrite-dimensioned", { ...dimensioned, overwrite: true }],
    ["confirm-dimensioned", { ...dimensioned, overwrite: true, confirm: true }],
    ["default-unitless", unitless],
    ["overwrite-unitless", { ...unitless, overwrite: true }],
    ["confirm-unitless", { ...unitless, overwrite: true, confirm: true }],
    ["default-flexible", flexible],
    ["overwrite-flexible", { ...flexible, overwrite: true }],
    ["confirm-flexible", { ...flexible, overwrite: true, confirm: true }],
  ];
  const admission = createPythonAdmission({
    typingRoot: resolve(sourceRoot, "runtime/python/typing"),
  });

  for (const [mode, data] of inputs) {
    const code = prepare(data).request.code;
    for (const unused of [
      "textValue",
      "is_text",
      "'text' if",
      '"text" if',
      "None if is_text",
      "def _cad_parameter_snapshot(",
      "def _cad_parameter_snapshot_record(",
      "value_type",
      "value_units",
    ])
      assert.equal(code.includes(unused), false, `${mode}: ${unused}`);
    assert.ok(
      code.includes("def _cad_parameter_numeric_snapshot("),
      `${mode}: numeric snapshot helper`
    );
    assert.ok(code.includes("parameter.value"), `${mode}: numeric value`);
    assert.ok(
      code.includes("'valueType': 'numeric'"),
      `${mode}: fixed numeric value type`
    );
    assert.ok(
      code.includes("'valueUnits': 'Fusion internal units (cm, rad, kg, s)'"),
      `${mode}: fixed numeric value units`
    );
    await admission.check(admission.prepare(code));
  }
});

test("param.apply actual prepared variants emit only required Fusion imports", async () => {
  const dimensioned = {
    parameters: [{ name: "length", expression: "12 mm", unit: "mm" }],
  };
  const variants: Array<[string, JsonValue]> = [
    ["default", dimensioned],
    [
      "no-op",
      {
        parameters: [{ name: "count", expression: "4" }],
        overwrite: true,
      },
    ],
    ["overwrite", { ...dimensioned, overwrite: true }],
    ["protected-without-confirm", { ...dimensioned, overwrite: true }],
    ["confirm", { ...dimensioned, overwrite: true, confirm: true }],
    ["unitless", { parameters: [{ name: "count", expression: 4, unit: "" }] }],
  ];
  const admission = createPythonAdmission({
    typingRoot: resolve(sourceRoot, "runtime/python/typing"),
  });

  for (const [variant, data] of variants) {
    const code = prepare(data).request.code;
    const fusionImports = code
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter((line) => /^import adsk\.fusion(?: as \w+)?$/.test(line));

    assert.deepEqual(
      fusionImports,
      [
        "import adsk.fusion as _cad_document_fusion",
        "import adsk.fusion as _EntityFusionTypes",
      ],
      `${variant}: only required runtime and typing imports`
    );
    assert.ok(
      !code
        .replace(/^\s*import adsk\.fusion(?: as \w+)?\s*$/gm, "")
        .includes("adsk.fusion."),
      `${variant}: use the selected Fusion aliases`
    );
    assert.ok(
      code.includes("_EntityFusionTypes.Parameter"),
      `${variant}: required Fusion parameter type`
    );
    await admission.check(admission.prepare(code));
  }
});

test("param.apply payloads do not repeat identical local casts", () => {
  const parameters = [{ name: "size", expression: "1 mm", unit: "mm" }];
  const inputs: JsonValue[] = [
    { parameters },
    { parameters, overwrite: true },
    { parameters, overwrite: true, confirm: true },
  ];

  for (const data of inputs) {
    const code = prepare(data).request.code;
    assert.equal(
      [...code.matchAll(/cast\("str", specification\["unit"\]\)/g)].length,
      2
    );
    assert.equal(
      [...code.matchAll(/cast\("str", specification\["name"\]\)/g)].length,
      1
    );
  }
});

test("param.apply validates the full batch before its first mutation", () => {
  const prepared = prepare({
    parameters: [
      { name: "good", expression: "10 mm", unit: "mm" },
      { name: "bad", expression: "10 deg", unit: "mm" },
    ],
  });
  const execution = runPython(prepared.request.code);
  assert.equal(execution.status, 0, execution.stdout + execution.stderr);
  assert.deepEqual(JSON.parse(execution.stdout), {
    errorType: "ValueError",
    error: "Invalid or incompatible expression '10 deg' for units 'mm'",
    writes: [],
    parameterNames: [],
    activeIsTarget: true,
    activateCalls: 0,
  });
});

test("param.apply preserves no-op, overwrite, and unit-change behavior", () => {
  const setup = `
parameter = Parameter("size", "10 mm", "mm", "input")
user_parameters.add_existing(parameter)
`;
  const unchanged = prepare({
    parameters: [
      { name: "size", expression: "10 mm", unit: "mm", comment: "input" },
    ],
  });
  const unchangedExecution = runPython(unchanged.request.code, setup);
  assert.equal(
    unchangedExecution.status,
    0,
    unchangedExecution.stdout + unchangedExecution.stderr
  );
  const unchangedOutcome = JSON.parse(unchangedExecution.stdout) as {
    result: {
      parameters: Array<{ changed: boolean }>;
      created: Array<{ token: string | null; kind: string; name: string }>;
    };
    writes: string[];
  };
  assert.equal(unchangedOutcome.result.parameters[0]?.changed, false);
  assert.deepEqual(unchangedOutcome.result.created, []);
  assert.deepEqual(unchangedOutcome.writes, []);

  const update = prepare({
    parameters: [{ name: "size", expression: "1 cm" }],
    overwrite: true,
  });
  const updateExecution = runPython(update.request.code, setup);
  assert.equal(
    updateExecution.status,
    0,
    updateExecution.stdout + updateExecution.stderr
  );
  const updateOutcome = JSON.parse(updateExecution.stdout) as {
    result: {
      parameters: Array<{ expression: string; changed: boolean }>;
      created: Array<{ token: string | null; kind: string; name: string }>;
    };
    writes: string[];
  };
  assert.deepEqual(updateOutcome.result.created, []);
  assert.deepEqual(updateOutcome.result.parameters[0], {
    name: "size",
    expression: "1 cm",
    unit: "mm",
    value: 1,
    valueType: "numeric",
    valueUnits: "Fusion internal units (cm, rad, kg, s)",
    comment: "input",
    metadata: {},
    changed: true,
  });
  assert.deepEqual(updateOutcome.writes, ["size"]);

  const unitChange = prepare({
    parameters: [{ name: "size", expression: "10 cm", unit: "cm" }],
    overwrite: true,
  });
  const unitChangeExecution = runPython(unitChange.request.code, setup);
  assert.equal(
    unitChangeExecution.status,
    0,
    unitChangeExecution.stdout + unitChangeExecution.stderr
  );
  assert.deepEqual(JSON.parse(unitChangeExecution.stdout), {
    errorType: "ValueError",
    error: "Changing parameter unit is unsupported: size",
    writes: [],
    parameterNames: ["size"],
    activeIsTarget: true,
    activateCalls: 0,
  });
});

test("param.apply preserves overwrite, protected metadata, and confirmation rules", () => {
  const setup = `
parameter = Parameter("size", "1 mm", "mm", "drawing")
parameter.attributes.add("fmcad.parameter", "metadata", '{"protected":true,"source":"drawing"}')
user_parameters.add_existing(parameter)
`;
  const denied = prepare({
    parameters: [{ name: "size", expression: "2 mm" }],
    overwrite: true,
  });
  const deniedExecution = runPython(denied.request.code, setup);
  assert.equal(
    deniedExecution.status,
    0,
    deniedExecution.stdout + deniedExecution.stderr
  );
  assert.deepEqual(JSON.parse(deniedExecution.stdout), {
    errorType: "ValueError",
    error: "This operation requires confirm: true",
    writes: [],
    parameterNames: ["size"],
    activeIsTarget: true,
    activateCalls: 0,
  });

  const accepted = prepare({
    parameters: [{ name: "size", expression: "2 mm" }],
    overwrite: true,
    confirm: true,
  });
  const acceptedExecution = runPython(accepted.request.code, setup);
  assert.equal(
    acceptedExecution.status,
    0,
    acceptedExecution.stdout + acceptedExecution.stderr
  );
  const outcome = JSON.parse(acceptedExecution.stdout) as {
    result: { parameters: Array<{ name: string; metadata: object }> };
    writes: string[];
  };
  assert.equal(outcome.result.parameters[0]?.name, "size");
  assert.deepEqual(outcome.result.parameters[0]?.metadata, {
    protected: true,
    source: "drawing",
  });
  assert.deepEqual(outcome.writes, ["size"]);
});

test("param.apply resolves implicit UI units, unitless values, and forward dependencies", () => {
  const setup = `
implicit = Parameter("implicit_width", "10", "mm", "")
user_parameters.add_existing(implicit)
explicit = Parameter("explicit_width", "5 mm", "mm", "")
user_parameters.add_existing(explicit)
`;
  const prepared = prepare({
    parameters: [
      { name: "implicit_outer", expression: "2 * implicit_width", unit: "mm" },
      { name: "explicit_outer", expression: "2 * explicit_width", unit: "mm" },
      { name: "count", expression: 4, unit: "" },
    ],
  });
  const execution = runPython(prepared.request.code, setup);
  assert.equal(execution.status, 0, execution.stdout + execution.stderr);
  const result = JSON.parse(execution.stdout) as {
    result: {
      parameters: Array<{ name: string; expression: string; value: number }>;
    };
    writes: string[];
  };
  assert.deepEqual(
    result.result.parameters.map(({ name, expression }) => ({
      name,
      expression,
    })),
    [
      { name: "implicit_outer", expression: "2 * implicit_width" },
      { name: "explicit_outer", expression: "2 * explicit_width" },
      { name: "count", expression: "4" },
    ]
  );
  assert.deepEqual(
    result.result.parameters.map(({ value }) => value),
    [2, 1, 4]
  );
  assert.deepEqual(result.writes, [
    "implicit_outer",
    "explicit_outer",
    "count",
  ]);
});

test("param.apply rejects cycles, duplicates, model parameters, and negative tolerance before writes", () => {
  const cycle = prepare({
    parameters: [
      { name: "first", expression: "second", unit: "mm" },
      { name: "second", expression: "first", unit: "mm" },
    ],
  });
  const cycleExecution = runPython(cycle.request.code);
  assert.equal(
    cycleExecution.status,
    0,
    cycleExecution.stdout + cycleExecution.stderr
  );
  assert.deepEqual(JSON.parse(cycleExecution.stdout), {
    errorType: "ValueError",
    error: "Cyclic parameter dependency involving first",
    writes: [],
    parameterNames: [],
    activeIsTarget: true,
    activateCalls: 0,
  });

  const duplicate = prepare({
    parameters: [
      { name: "same", expression: "1 mm", unit: "mm" },
      { name: "same", expression: "2 mm", unit: "mm" },
    ],
  });
  const duplicateExecution = runPython(duplicate.request.code);
  assert.equal(
    duplicateExecution.status,
    0,
    duplicateExecution.stdout + duplicateExecution.stderr
  );
  assert.deepEqual(JSON.parse(duplicateExecution.stdout), {
    errorType: "ValueError",
    error: "Duplicate parameter in batch: same",
    writes: [],
    parameterNames: [],
    activeIsTarget: true,
    activateCalls: 0,
  });

  const model = prepare({
    parameters: [{ name: "model_size", expression: "2 mm", unit: "mm" }],
  });
  const modelExecution = runPython(
    model.request.code,
    'parameter = Parameter("model_size", "1 mm", "mm", "")\nparameter.design = design\nall_parameters.append(parameter)'
  );
  assert.equal(
    modelExecution.status,
    0,
    modelExecution.stdout + modelExecution.stderr
  );
  assert.deepEqual(JSON.parse(modelExecution.stdout), {
    errorType: "ValueError",
    error: "Cannot overwrite a model parameter: model_size",
    writes: [],
    parameterNames: [],
    activeIsTarget: true,
    activateCalls: 0,
  });

  const tolerance = prepare({
    parameters: [
      {
        name: "size",
        expression: "1 mm",
        unit: "mm",
        metadata: { tolerance: "-1 mm" },
      },
    ],
  });
  const toleranceExecution = runPython(tolerance.request.code);
  assert.equal(
    toleranceExecution.status,
    0,
    toleranceExecution.stdout + toleranceExecution.stderr
  );
  assert.deepEqual(JSON.parse(toleranceExecution.stdout), {
    errorType: "ValueError",
    error: "metadata.tolerance cannot be negative",
    writes: [],
    parameterNames: [],
    activeIsTarget: true,
    activateCalls: 0,
  });
});

test("param.apply retains visible partial changes when a later metadata write fails", () => {
  const prepared = prepare({
    parameters: [
      {
        name: "first",
        expression: "1 mm",
        unit: "mm",
        metadata: { source: "fixture" },
      },
      {
        name: "second",
        expression: "2 mm",
        unit: "mm",
        metadata: { source: "fixture" },
      },
    ],
  });
  const execution = runPython(
    prepared.request.code,
    'fail_metadata_names.add("second")'
  );
  assert.equal(execution.status, 0, execution.stdout + execution.stderr);
  assert.deepEqual(JSON.parse(execution.stdout), {
    errorType: "RuntimeError",
    error:
      "Store parameter metadata failed; inspect the document for partial changes",
    writes: ["first", "second"],
    parameterNames: ["first", "second"],
    activeIsTarget: true,
    activateCalls: 0,
  });
});

test("param.apply rejects caller checkpoint data and resolves the exact target", () => {
  assert.throws(
    () =>
      prepare({
        parameters: [{ name: "size", expression: "1 mm", unit: "mm" }],
        _fmcadCheckpointGuard: {},
      }),
    /accepts parameters, overwrite, confirm only/
  );
  const prepared = prepare({
    parameters: [{ name: "size", expression: "1 mm", unit: "mm" }],
  });
  const switched = runPython(
    prepared.request.code,
    "app.activeDocument = peer"
  );
  assert.equal(switched.status, 0, switched.stdout + switched.stderr);
  const selected = JSON.parse(switched.stdout) as {
    result: { parameters: Array<{ name: string }> };
    writes: string[];
    activeIsTarget: boolean;
    activateCalls: number;
  };
  assert.equal(selected.result.parameters[0]?.name, "size");
  assert.deepEqual(selected.writes, ["size"]);
  assert.equal(selected.activeIsTarget, false);
  assert.equal(selected.activateCalls, 0);

  const mismatch = runPython(
    prepared.request.code,
    'target.creationId = "different-creation"'
  );
  assert.equal(mismatch.status, 0, mismatch.stdout + mismatch.stderr);
  assert.match(JSON.parse(mismatch.stdout).error, /DOCUMENT_IDENTITY_MISMATCH/);
});

test("param.apply rejects a caller checkpoint before broker submission", async () => {
  let submissions = 0;
  const broker: BrokerPort = {
    submit: async () => {
      submissions += 1;
      throw new Error("must not submit");
    },
    get: async () => {
      throw new Error("unexpected get");
    },
    cancel: async () => {
      throw new Error("unexpected cancel");
    },
    status: async () => {
      throw new Error("unexpected status");
    },
    control: async () => {
      throw new Error("unexpected control");
    },
  };

  await assert.rejects(
    runtime.execute(broker, "fixture-client", {
      operation: "param.apply",
      data: {
        parameters: [{ name: "size", expression: "1 mm", unit: "mm" }],
        _fmcadCheckpointGuard: {},
      },
      document: pin,
      requestId: "param-apply-forged-checkpoint",
    }),
    /param.apply accepts parameters, overwrite, confirm only/
  );
  assert.equal(submissions, 0);
});

test("param.apply prepared Python passes strict SDK admission", async () => {
  const admission = createPythonAdmission({
    typingRoot: resolve(sourceRoot, "runtime/python/typing"),
  });
  const data = {
    parameters: [
      { name: "outer", expression: "2 * wall", unit: "mm" },
      { name: "wall", expression: "3 mm", unit: "mm" },
    ],
  };
  const variants: JsonValue[] = [
    data,
    { ...data, overwrite: true },
    { ...data, overwrite: true, confirm: true },
    { parameters: [{ name: "count", expression: 4, unit: "" }] },
    { parameters: [{ name: "count", expression: "4" }] },
    {
      parameters: [
        { name: "size", expression: "2 mm", unit: "mm" },
        { name: "count", expression: 4, unit: "" },
      ],
    },
    { parameters: [{ name: "count", expression: 4 }] },
  ];
  const documents: DocumentPin[] = [
    pin,
    { ...pin, fileId: "file-parameter-apply" },
    { ...pin, fileId: "file-parameter-apply", version: 4 },
  ];
  for (const variant of variants) {
    for (const document of documents)
      await admission.check(
        admission.prepare(prepare(variant, document).request.code)
      );
  }
});
