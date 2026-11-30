import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { resolve } from "node:path";
import test from "node:test";
import { createCadRuntime } from "../src/cad";
import type { CadMethodModule } from "../src/cad/types";
import {
  cadDocumentDefinitions,
  cadDocumentSources,
  cadDocumentTypingSources,
} from "../src/cad/methods/shared/document";
import {
  composeCadParameterTransactionSources,
  type CadSourcePlanFragment,
} from "../src/cad/methods/shared/parameter-transaction";
import type { DocumentPin, JsonValue } from "../src/contracts";
import { createPythonAdmission } from "../src/python";
import { preparePinnedPython } from "../src/runtime/python";

const sourceRoot = resolve(__dirname, "../..");
const document: DocumentPin = {
  name: "Parameter apply fixture",
  creationId: "parameter-apply-creation",
};

const isRecord = (
  value: JsonValue
): value is { readonly [key: string]: JsonValue } =>
  value !== null && typeof value === "object" && !Array.isArray(value);

const baseSources: CadSourcePlanFragment = {
  roots: ["_cad_document_design"],
  conditions: {},
  definitions: cadDocumentDefinitions,
  sources: cadDocumentSources,
  typingSources: cadDocumentTypingSources,
};

const prepare = (
  data: JsonValue,
  readNames?: readonly string[],
  base: CadSourcePlanFragment = baseSources
) => {
  if (!isRecord(data) || !Array.isArray(data["parameters"]))
    throw new Error("Test input must contain a parameter array");
  const plan = composeCadParameterTransactionSources(
    base,
    { data, document },
    { readExpressions: readNames !== undefined }
  );
  const applyCall = plan.applyCall("design", "parameters");
  const readExpressionsCall = plan.readExpressionsCall?.(
    "design",
    "parameter_names"
  );
  const parameters = data["parameters"];
  const wrapper = [
    "import adsk.core",
    'doc = _cad_document_cast("adsk.core.Document", globals()["__swarm_document__"])',
    "design = _cad_document_design(doc)",
    `parameters = _cad_document_cast("list[object]", json.loads(${JSON.stringify(JSON.stringify(parameters))}))`,
    ...(readExpressionsCall
      ? [
          `parameter_names = _cad_document_cast("list[str]", json.loads(${JSON.stringify(JSON.stringify(readNames))}))`,
          `expressions = ${readExpressionsCall}`,
        ]
      : []),
    `result = ${applyCall}`,
    ...(readExpressionsCall
      ? ['result = {"expressions": expressions, "apply": result}']
      : []),
    "print(json.dumps(result, allow_nan=False))",
    "",
  ].join("\n");
  const method: CadMethodModule = {
    operation: "test.parameter-transaction",
    resultMode: "none",
    activateDocument: false,
    documentBinding: "__swarm_document__",
    roots: plan.roots,
    conditions: plan.conditions,
    definitions: plan.definitions,
    sources: plan.sources,
    typingSources: plan.typingSources,
    buildWrapper: () => wrapper,
  };
  const runtime = createCadRuntime({ sourceRoot, methods: [method] });
  return {
    plan,
    prepared: runtime.prepare({
      operation: "test.parameter-transaction",
      data: {},
      document,
      requestId: "parameter-transaction-offline",
    }),
  };
};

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
          document,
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

test("parameter transaction composes the canonical apply closure and expression-only reader", async () => {
  const parameters = [
    { name: "outer", expression: "2 * wall", unit: "mm" },
    { name: "wall", expression: "3 mm", unit: "mm" },
  ];
  const { plan, prepared } = prepare({ parameters }, ["existing"]);
  const code = prepared.request.code;

  assert.equal(
    plan.applyCall("design", "parameters"),
    "_param_apply_transaction(design, parameters, _param_apply_expression_input, _param_apply_expression, _param_apply_reject_existing, _param_apply_create)"
  );
  assert.equal(
    plan.readExpressionsCall?.("design", "parameter_names"),
    "_parameter_transaction_expressions(design, parameter_names)"
  );
  assert.equal(prepared.request.activateDocument, false);
  assert.equal(prepared.request.documentBinding, "__swarm_document__");
  assert.match(code, /globals\(\)\["__swarm_document__"\]/);
  assert.ok(code.includes("def _param_apply_transaction("));
  assert.ok(code.includes("def _parameter_transaction_expressions("));
  assert.ok(code.includes("def _param_apply_plan("));
  assert.ok(code.includes("def _param_apply_expand("));
  assert.ok(code.includes("def _param_apply_validate("));
  assert.ok(code.includes("def _param_apply_write("));
  assert.ok(code.includes("def _cad_parameter_numeric_snapshot("));
  assert.doesNotMatch(code, /def _cad_parameter_snapshot\(/);
  assert.doesNotMatch(code, /def _param_inspect_names\(/);
  assert.doesNotMatch(code, /def _entity_query\(/);
  assert.doesNotMatch(code, /ctx\.call/);
  assert.doesNotMatch(code, /app\.documents/);
  assert.doesNotMatch(code, /_fmcadCheckpointGuard|_param_checkpoint/);
  const admission = createPythonAdmission({
    typingRoot: resolve(sourceRoot, "runtime/python/typing"),
  });
  await admission.check(admission.prepare(code));
  const native = preparePinnedPython(
    code,
    document,
    prepared.request.resultMode,
    prepared.request.activateDocument,
    prepared.request.documentBinding
  );
  await admission.check(admission.prepare(native.code));
});

test("parameter transaction retains dependency order, old-expression reads, and write receipt", () => {
  const { prepared } = prepare(
    {
      parameters: [
        { name: "outer", expression: "2 * wall", unit: "mm" },
        { name: "wall", expression: "3 mm", unit: "mm" },
      ],
    },
    ["existing"]
  );
  const execution = runPython(
    prepared.request.code,
    `
existing = Parameter("existing", "5 mm", "mm", "fixture")
user_parameters.add_existing(existing)
`
  );
  assert.equal(execution.status, 0, execution.stdout + execution.stderr);
  const outcome = JSON.parse(execution.stdout) as {
    result: {
      expressions: string[];
      apply: {
        parameters: Array<{ name: string; expression: string }>;
        prevalidated: boolean;
        atomic: boolean;
      };
    };
    writes: string[];
  };

  assert.deepEqual(outcome.result.expressions, ["5 mm"]);
  assert.deepEqual(
    outcome.result.apply.parameters.map(({ name, expression }) => ({
      name,
      expression,
    })),
    [
      { name: "wall", expression: "3 mm" },
      { name: "outer", expression: "2 * wall" },
    ]
  );
  assert.equal(outcome.result.apply.prevalidated, true);
  assert.equal(outcome.result.apply.atomic, false);
  assert.deepEqual(outcome.writes, ["wall", "outer"]);
});

test("parameter transaction preserves protected confirmation and partial-write behavior", () => {
  const protectedParameter = {
    name: "protected_size",
    expression: "2 mm",
    unit: "mm",
    comment: "protected fixture",
    metadata: { protected: true, source: "fixture" },
  };
  const protectedWithoutConfirm = prepare(
    {
      parameters: [{ name: "protected_size", expression: "3 mm" }],
      overwrite: true,
    },
    undefined
  );
  const denied = runPython(
    protectedWithoutConfirm.prepared.request.code,
    `
protected = Parameter("protected_size", "2 mm", "mm", "protected fixture")
protected.attributes.add("fmcad.parameter", "metadata", '{"protected":true,"source":"fixture"}')
user_parameters.add_existing(protected)
`
  );
  assert.equal(denied.status, 0, denied.stdout + denied.stderr);
  assert.match(JSON.parse(denied.stdout).error, /requires confirm: true/);
  assert.deepEqual(JSON.parse(denied.stdout).writes, []);

  const confirmed = prepare(
    {
      parameters: [
        {
          name: protectedParameter.name,
          expression: "3 mm",
        },
      ],
      overwrite: true,
      confirm: true,
    },
    undefined
  );
  const accepted = runPython(
    confirmed.prepared.request.code,
    `
protected = Parameter("protected_size", "2 mm", "mm", "protected fixture")
protected.attributes.add("fmcad.parameter", "metadata", '{"protected":true,"source":"fixture"}')
user_parameters.add_existing(protected)
`
  );
  assert.equal(accepted.status, 0, accepted.stdout + accepted.stderr);
  const acceptedResult = JSON.parse(accepted.stdout).result as {
    parameters: Array<{ expression: string; metadata: object }>;
  };
  assert.equal(acceptedResult.parameters[0]?.expression, "3 mm");
  assert.deepEqual(acceptedResult.parameters[0]?.metadata, {
    protected: true,
    source: "fixture",
  });
  assert.deepEqual(JSON.parse(accepted.stdout).writes, ["protected_size"]);

  const partial = prepare(
    {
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
    },
    undefined
  );
  const failedLater = runPython(
    partial.prepared.request.code,
    'fail_metadata_names.add("second")'
  );
  assert.equal(failedLater.status, 0, failedLater.stdout + failedLater.stderr);
  assert.match(JSON.parse(failedLater.stdout).error, /partial changes/);
  assert.deepEqual(JSON.parse(failedLater.stdout).writes, ["first", "second"]);
});

test("parameter transaction selects only the helpers required by each apply input", async () => {
  const admission = createPythonAdmission({
    typingRoot: resolve(sourceRoot, "runtime/python/typing"),
  });
  const cases: readonly {
    readonly name: string;
    readonly data: JsonValue;
    readonly present: readonly string[];
    readonly absent: readonly string[];
  }[] = [
    {
      name: "create-only",
      data: {
        parameters: [{ name: "length", expression: "2 mm", unit: "mm" }],
      },
      present: [
        "_param_apply_reject_existing",
        "_param_apply_create",
        "_param_apply_expression(",
      ],
      absent: [
        "def _parameter_transaction_expressions(",
        "_param_apply_require_confirm",
        "_param_apply_upsert",
        "_param_apply_expression_unitless(",
        "_param_apply_expression_flexible(",
      ],
    },
    {
      name: "overwrite-needs-confirm",
      data: {
        parameters: [{ name: "length", expression: "2 mm", unit: "mm" }],
        overwrite: true,
      },
      present: [
        "_param_apply_require_confirm",
        "_param_apply_upsert",
        "_param_apply_create",
      ],
      absent: ["_param_apply_reject_existing"],
    },
    {
      name: "confirmed-overwrite",
      data: {
        parameters: [{ name: "length", expression: "2 mm", unit: "mm" }],
        overwrite: true,
        confirm: true,
      },
      present: ["_param_apply_upsert", "_param_apply_create"],
      absent: ["_param_apply_require_confirm", "_param_apply_reject_existing"],
    },
    {
      name: "unitless",
      data: {
        parameters: [{ name: "count", expression: 4, unit: "" }],
      },
      present: [
        "_param_apply_expression_input_unitless(",
        "_param_apply_expression_unitless(",
      ],
      absent: ["_param_apply_expression_flexible("],
    },
    {
      name: "flexible-unit",
      data: {
        parameters: [{ name: "count", expression: "4" }],
      },
      present: ["_param_apply_expression_flexible("],
      absent: ["_param_apply_expression_input_unitless("],
    },
  ];

  for (const item of cases) {
    const { prepared } = prepare(item.data);
    const code = prepared.request.code;
    for (const source of item.present)
      assert.ok(code.includes(source), item.name + ": " + source);
    for (const source of item.absent)
      assert.ok(!code.includes(source), item.name + ": " + source);
    await admission.check(admission.prepare(code));
    const native = preparePinnedPython(
      code,
      document,
      prepared.request.resultMode,
      prepared.request.activateDocument,
      prepared.request.documentBinding
    );
    await admission.check(admission.prepare(native.code));
  }
});

test("parameter transaction rejects forged public data and unsafe Python call targets", () => {
  assert.throws(
    () =>
      prepare({
        parameters: [{ name: "length", expression: "2 mm", unit: "mm" }],
        _fmcadCheckpointGuard: {},
      }),
    /param.apply accepts parameters, overwrite, confirm only/
  );
  const { plan } = prepare(
    { parameters: [{ name: "length", expression: "2 mm", unit: "mm" }] },
    []
  );
  assert.throws(
    () => plan.applyCall("design; print(1)", "parameters"),
    /Python identifier/
  );
  assert.throws(
    () => plan.applyCall("class", "parameters"),
    /Python identifier/
  );
  assert.ok(plan.readExpressionsCall);
  assert.throws(
    () => plan.readExpressionsCall!("design", "names[0]"),
    /Python identifier/
  );
});

test("parameter transaction prefers the canonical apply cast alias when plans overlap", () => {
  const base: CadSourcePlanFragment = {
    roots: ["_cad_cast"],
    conditions: {},
    definitions: [
      ...cadDocumentDefinitions,
      {
        symbol: "_cad_cast",
        sourceId: "shared.entity-context._cad_cast",
        dependencies: [],
      },
    ],
    sources: [
      ...cadDocumentSources,
      {
        id: "shared.entity-context._cad_cast",
        filename: "src/cad/methods/shared/entity-context.py",
        symbol: "_cad_cast",
        importName: "typing.cast",
      },
    ],
    typingSources: cadDocumentTypingSources,
  };
  const { prepared } = prepare(
    { parameters: [{ name: "length", expression: "2 mm", unit: "mm" }] },
    [],
    base
  );
  const matches =
    prepared.request.code.match(/^_cad_cast = _cad_document_cast$/gm) ?? [];
  assert.deepEqual(matches, ["_cad_cast = _cad_document_cast"]);
  assert.match(
    prepared.request.code,
    /from typing import cast as _cad_document_cast/
  );
});
