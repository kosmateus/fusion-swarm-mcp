import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { resolve } from "node:path";
import test from "node:test";
import { createCadRuntime, loadCadMethodModules } from "../src/cad";
import type { DocumentPin, JsonValue } from "../src/contracts";
import { createPythonAdmission } from "../src/python";
import { preparePinnedPython } from "../src/runtime/python";

const sourceRoot = resolve(__dirname, "../..");
const typingRoot = resolve(sourceRoot, "runtime/python/typing");
const admission = createPythonAdmission({ typingRoot });
const cadMethod = loadCadMethodModules(
  resolve(sourceRoot, "dist/cad/methods")
).find(({ operation }) => operation === "param.import");
assert.ok(cadMethod, "production CAD registry must load param.import");
const document: DocumentPin = {
  name: "Parameter apply fixture",
  creationId: "parameter-apply-creation",
};

const runtime = createCadRuntime({
  sourceRoot,
  detachTypeCheckSources: true,
  methods: [cadMethod],
});

const prepare = (data: JsonValue, requestId: string) =>
  runtime.prepare({
    operation: "param.import",
    data,
    document,
    requestId,
  });

const planFromCaller = (source: string): Record<string, unknown> => {
  const match = source.match(
    /^plan = _cad_document_cast\("dict\[str, object\]", json\.loads\((.+)\)\)$/m
  );
  assert.ok(match, "compiled caller must embed one versioned import plan");
  return JSON.parse(JSON.parse(match[1]!) as string) as Record<string, unknown>;
};

const runFixture = (code: string, setup = "") => {
  const result = spawnSync(
    process.env["REFERENCE_TEST_PYTHON"] ?? process.env["PYTHON"] ?? "python3",
    [
      "-I",
      "-S",
      "-B",
      resolve(sourceRoot, "tests/fixtures/cad-param-apply.py"),
    ],
    {
      encoding: "utf8",
      input: JSON.stringify({ code, setup }),
      timeout: 15_000,
      maxBuffer: 1024 * 1024,
    }
  );
  assert.equal(result.error, undefined, result.error?.message);
  assert.equal(result.status, 0, result.stdout + result.stderr);
  return JSON.parse(result.stdout) as {
    result?: Record<string, unknown>;
    error?: string;
    writes: string[];
    parameterNames: string[];
    activeIsTarget: boolean;
    activateCalls: number;
  };
};

const nativeFor = (prepared: ReturnType<typeof prepare>) =>
  preparePinnedPython(
    prepared.request.code,
    prepared.request.document,
    prepared.request.resultMode,
    prepared.request.activateDocument,
    prepared.request.documentBinding,
    [],
    prepared.typeCheckPrelude
  );

const ownedParameterSetup = (
  prepared: ReturnType<typeof prepare>,
  options: {
    readonly expression: string;
    readonly revision: string;
    readonly digest?: string;
    readonly protected?: boolean;
  }
) => {
  const plan = planFromCaller(prepared.request.code);
  const parameters = (
    plan["result"] as {
      parameters: Array<Record<string, unknown>>;
    }
  ).parameters;
  assert.equal(parameters.length, 1);
  const parameter = parameters[0]!;
  const provenance = JSON.stringify(parameter["provenance"]);
  const metadata = options.protected
    ? `{"source": source, "protected": True}`
    : `{"source": source}`;
  const snapshotMetadata = options.protected
    ? `{"source": source, "protected": True}`
    : `{"source": source}`;
  return `
import json
existing = Parameter(
    ${JSON.stringify(parameter["name"])},
    ${JSON.stringify(options.expression)},
    ${JSON.stringify(parameter["unit"])},
    ""
)
user_parameters.add_existing(existing)
source = json.dumps(json.loads(${JSON.stringify(provenance)}), sort_keys=True)
existing.attributes.add(
    "fmcad.parameter",
    "metadata",
    json.dumps(${metadata}, allow_nan=False)
)
state = {
    "name": ${JSON.stringify(parameter["name"])},
    "expression": ${JSON.stringify(options.expression)},
    "unit": ${JSON.stringify(parameter["unit"])},
    "value": 0.2,
    "valueType": "numeric",
    "valueUnits": "Fusion internal units (cm, rad, kg, s)",
    "comment": "",
    "metadata": ${snapshotMetadata},
}
owned = {
    "owner": ${JSON.stringify(plan["owner"])},
    "revision": ${JSON.stringify(options.revision)},
    "digest": ${JSON.stringify(options.digest ?? "previous-revision-digest")},
    "state": state,
    "provenance": json.loads(${JSON.stringify(provenance)}),
}
existing.attributes.add(
    "fmcad.dataImport.v1",
    "parameter",
    json.dumps(owned, allow_nan=False)
)
`;
};

const assertParameterImportMinimum = (
  source: string,
  expected: {
    readonly expression: "dimensioned" | "flexible";
    readonly update: boolean;
    readonly existing?: "error" | "reuse" | "update";
  }
) => {
  const existing = expected.existing ?? (expected.update ? "update" : "error");
  const existingHelpers = {
    error: "_param_import_existing_error",
    reuse: "_param_import_existing_reuse",
    update: "_param_import_existing_update",
  } as const;
  assert.match(source, /def _param_import_execute\(/);
  assert.match(source, /def _param_import_validate\(/);
  if (existing === "update")
    assert.match(source, /def _param_import_validate_update\(/);
  else assert.doesNotMatch(source, /def _param_import_validate_update\(/);
  assert.match(source, new RegExp(`def ${existingHelpers[existing]}\\(`));
  for (const [policy, helper] of Object.entries(existingHelpers)) {
    if (policy !== existing)
      assert.doesNotMatch(source, new RegExp(`def ${helper}\\(`));
  }
  assert.match(source, /def _param_apply_transaction\(/);
  assert.match(source, /def _cad_parameter_numeric_snapshot\(/);
  assert.doesNotMatch(source, /def _cad_parameter_snapshot\(/);
  assert.doesNotMatch(
    source,
    /CadContext|_di_catalog|_di_placement|_di_replace|_di_model_preflight|_DiCatalog|_DiPlacement|_DIPath|pathlib|import csv|csv\.reader|catalog\.import|placement\.import/
  );
  if (expected.expression === "dimensioned") {
    assert.match(source, /def _param_apply_expression\(/);
    assert.doesNotMatch(
      source,
      /def _param_apply_expression_(?:unitless|flexible)\(/
    );
    assert.doesNotMatch(
      source,
      /def _param_apply_expression_input_(?:unitless|flexible)\(/
    );
  } else {
    assert.match(source, /def _param_apply_expression_flexible\(/);
    assert.match(source, /def _param_apply_expression_input\(/);
    assert.doesNotMatch(source, /def _param_apply_expression\(/);
    assert.doesNotMatch(
      source,
      /def _param_apply_expression_input_(?:unitless|flexible)\(/
    );
  }
  if (existing === "error") {
    assert.doesNotMatch(source, /def _param_import_get\(/);
    assert.doesNotMatch(source, /def _param_import_owned\(/);
    assert.doesNotMatch(source, /_ParamImportReadable/);
  } else {
    assert.match(source, /def _param_import_get\(/);
    assert.match(source, /def _param_import_owned\(/);
    assert.match(source, /_ParamImportReadable/);
    if (existing === "reuse")
      assert.doesNotMatch(source, /expectedRevision conflict/);
    else assert.doesNotMatch(source, /reuse requires identical revision/);
  }
  if (expected.update) {
    assert.match(source, /def _param_apply_require_confirm\(/);
    assert.match(source, /def _param_apply_upsert\(/);
    assert.doesNotMatch(source, /def _param_apply_reject_existing\(/);
  } else {
    assert.match(source, /def _param_apply_reject_existing\(/);
    assert.match(source, /def _param_apply_create\(/);
    assert.doesNotMatch(source, /def _param_apply_require_confirm\(/);
    assert.doesNotMatch(source, /def _param_apply_upsert\(/);
  }
};

const checkCallerAndNative = async (
  prepared: ReturnType<typeof prepare>,
  expected: Parameters<typeof assertParameterImportMinimum>[1]
) => {
  const caller = prepared.request.code;
  const native = nativeFor(prepared);
  assert.equal(
    prepared.sourceHash,
    createHash("sha256").update(caller, "utf8").digest("hex")
  );
  assert.equal(native.sourceHash, prepared.sourceHash);
  assert.equal(
    native.wireHash,
    createHash("sha256").update(native.code, "utf8").digest("hex")
  );
  assertParameterImportMinimum(caller, expected);
  assertParameterImportMinimum(native.code, expected);
  assert.match(native.code, /DOCUMENT_IDENTITY_MISMATCH/);
  assert.match(native.code, /_swarm_assert_target\(\)/);
  assert.match(native.code, /_ParamImportAttributes/);
  const checked = await admission.check(
    admission.prepare(native.admissionCode)
  );
  assert.equal(
    checked.report.status,
    "passed",
    JSON.stringify(checked.report.diagnostics)
  );
  assert.deepEqual(checked.report.diagnostics, []);
};

test("literal param.import compiles one minimal document-bound parameter closure", async () => {
  const data = {
    version: 1,
    owner: "fixture-import",
    revision: "r1",
    records: [
      {
        name: "outer",
        expression: "2 * wall",
        unit: "mm",
        status: "CONFIRMED",
        source: "Fixture drawing",
      },
      {
        name: "wall",
        expression: "4 mm",
        unit: "mm",
        status: "CONFIRMED",
        source: "Fixture drawing",
      },
    ],
  };
  const prepared = prepare(data, "param-import-literal");
  const caller = prepared.request.code;
  const plan = planFromCaller(caller);
  const provenance = plan["provenance"] as Record<string, unknown>;
  const result = plan["result"] as {
    parameters: Array<Record<string, unknown>>;
  };

  assert.equal(prepared.operation, "param.import");
  assert.deepEqual(prepared.request.document, document);
  assert.equal(prepared.request.requestId, "param-import-literal");
  assert.equal(prepared.request.resultMode, "none");
  assert.equal(prepared.request.activateDocument, false);
  assert.equal(prepared.request.documentBinding, "__swarm_document__");
  assert.equal(plan["version"], 1);
  assert.equal(plan["operation"], "param.import");
  assert.equal(plan["owner"], "fixture-import");
  assert.equal(plan["revision"], "r1");
  assert.equal(plan["onExisting"], "error");
  assert.equal(plan["maxItems"], 10000);
  assert.equal(plan["budgetMs"], 120000);
  assert.equal(provenance["path"], null);
  assert.equal(provenance["pathHost"], "inline");
  assert.equal(
    provenance["sha256"],
    "50bfef43b540cc2dbd4c1e058753715c56092b152323ad42c01063b21e0fe998"
  );
  assert.deepEqual(
    result.parameters.map(({ name, expression, unit }) => ({
      name,
      expression,
      unit,
    })),
    [
      { name: "outer", expression: "2 * wall", unit: "mm" },
      { name: "wall", expression: "4 mm", unit: "mm" },
    ]
  );
  await checkCallerAndNative(prepared, {
    expression: "dimensioned",
    update: false,
  });
});

test("CSV source selection preserves mapped values, line evidence and file digest without sending file I/O", async () => {
  const fixtureDirectory = resolve(sourceRoot, "tests/fixtures/param-import");
  const sourcePath = resolve(fixtureDirectory, "parameters.csv");
  const bytes = readFileSync(sourcePath);
  const prepared = prepare(
    {
      version: 1,
      owner: "csv-import",
      revision: "csv-r1",
      source: "parameters.csv",
      baseDir: fixtureDirectory,
      schema: {
        delimiter: ";",
        columns: {
          name: "symbol",
          expression: "value",
          unit: "units",
          comment: "note",
          status: "status",
          source: "source",
        },
      },
    },
    "param-import-csv"
  );
  const caller = prepared.request.code;
  const plan = planFromCaller(caller);
  const provenance = plan["provenance"] as Record<string, unknown>;
  const result = plan["result"] as {
    parameters: Array<Record<string, unknown>>;
  };
  const recordProvenance = result.parameters.map(
    (parameter) => parameter["provenance"] as Record<string, unknown>
  );

  assert.equal(provenance["path"], sourcePath);
  assert.equal(
    provenance["sha256"],
    createHash("sha256").update(bytes).digest("hex")
  );
  assert.equal(provenance["revision"], "csv-r1");
  assert.equal(provenance["pathHost"], "CLI");
  assert.deepEqual(
    result.parameters.map(({ name, expression, unit, comment }) => ({
      name,
      expression,
      unit,
      comment,
    })),
    [
      {
        name: "wall",
        expression: "2 mm",
        unit: "mm",
        comment: "Fixture\ndrawing",
      },
      { name: "count", expression: "4", unit: "", comment: "counter" },
    ]
  );
  assert.deepEqual(
    recordProvenance.map(({ row, status, source }) => ({
      row,
      status,
      source,
    })),
    [
      { row: 2, status: "CONFIRMED", source: "Fixture drawing" },
      { row: 4, status: "ESTIMATED", source: "Bench counter" },
    ]
  );
  await checkCallerAndNative(prepared, {
    expression: "flexible",
    update: false,
  });
});

test("JSON recordsPath, dotted columns, defaults and explicit value maps remain supported", () => {
  const fixtureDirectory = resolve(sourceRoot, "tests/fixtures/param-import");
  const prepared = prepare(
    {
      version: 1,
      owner: "json-import",
      revision: "json-r1",
      source: "mapped.json",
      baseDir: fixtureDirectory,
      schema: {
        recordsPath: "table",
        columns: {
          name: "parameter.symbol",
          expression: "parameter.formula",
          unit: "parameter.units",
          status: "parameter.state",
          source: "parameter.evidence",
        },
        values: { status: { approved: "CONFIRMED" } },
      },
    },
    "param-import-json"
  );
  const plan = planFromCaller(prepared.request.code);
  const result = plan["result"] as {
    parameters: Array<Record<string, unknown>>;
  };

  assert.deepEqual(result.parameters[0], {
    name: "depth",
    expression: "2 mm",
    unit: "mm",
    provenance: {
      path: resolve(fixtureDirectory, "mapped.json"),
      sha256: createHash("sha256")
        .update(readFileSync(resolve(fixtureDirectory, "mapped.json")))
        .digest("hex"),
      revision: "json-r1",
      pathHost: "CLI",
      row: 1,
      status: "CONFIRMED",
      source: "Fixture drawing",
      derivation: null,
    },
  });
  assert.doesNotMatch(prepared.request.code, /import csv|pathlib|_DIPath/);
});

test("onExisting update selects only the guarded upsert branch and requires expectedRevision", async () => {
  const prepared = prepare(
    {
      version: 1,
      owner: "fixture-import",
      revision: "r2",
      expectedRevision: "r1",
      onExisting: "update",
      records: [
        {
          name: "wall",
          expression: "5 mm",
          unit: "mm",
          status: "CONFIRMED",
          source: "Fixture drawing",
        },
      ],
    },
    "param-import-update"
  );
  assert.equal(planFromCaller(prepared.request.code)["expectedRevision"], "r1");
  await checkCallerAndNative(prepared, {
    expression: "dimensioned",
    update: true,
    existing: "update",
  });
});

test("each onExisting policy emits only its ownership checks", async () => {
  for (const policy of ["error", "reuse", "update"] as const) {
    const prepared = prepare(
      {
        version: 1,
        owner: "fixture-import",
        revision: "r2",
        ...(policy === "update" ? { expectedRevision: "r1" } : {}),
        ...(policy === "error" ? {} : { onExisting: policy }),
        records: [
          {
            name: "wall",
            expression: "5 mm",
            unit: "mm",
            status: "CONFIRMED",
            source: "Fixture drawing",
          },
        ],
      },
      `param-import-${policy}-minimum`
    );
    const plan = planFromCaller(prepared.request.code);
    assert.equal(
      Object.hasOwn(plan, "expectedRevision"),
      policy === "update",
      `${policy} policy should only carry an expected revision when required`
    );
    await checkCallerAndNative(prepared, {
      expression: "dimensioned",
      update: policy === "update",
      existing: policy,
    });
  }
});

test("reuse accepts only the identical owned revision and leaves the parameter unchanged", () => {
  const prepared = prepare(
    {
      version: 1,
      owner: "fixture-import",
      revision: "r1",
      onExisting: "reuse",
      records: [
        {
          name: "width",
          expression: "2 mm",
          unit: "mm",
          status: "CONFIRMED",
          source: "Fixture drawing",
        },
      ],
    },
    "param-import-reuse"
  );
  const plan = planFromCaller(prepared.request.code);
  const success = runFixture(
    nativeFor(prepared).code,
    ownedParameterSetup(prepared, {
      expression: "2 mm",
      revision: "r1",
      digest: String(plan["digest"]),
    })
  );
  assert.equal(success.result?.["status"], "pass", JSON.stringify(success));
  assert.deepEqual(success.writes, []);
  assert.deepEqual(success.parameterNames, ["width"]);
});

test("reuse rejects changed content or state without mutating the existing parameter", () => {
  const prepared = prepare(
    {
      version: 1,
      owner: "fixture-import",
      revision: "r1",
      onExisting: "reuse",
      records: [
        {
          name: "width",
          expression: "2 mm",
          unit: "mm",
          status: "CONFIRMED",
          source: "Fixture drawing",
        },
      ],
    },
    "param-import-reuse-conflict"
  );
  const native = nativeFor(prepared).code;

  const contentConflict = runFixture(
    native,
    ownedParameterSetup(prepared, {
      expression: "2 mm",
      revision: "r1",
      digest: "different-content-digest",
    })
  );
  assert.match(
    String(contentConflict.result?.["error"]),
    /identical revision and content/
  );
  assert.deepEqual(contentConflict.writes, []);

  const stateConflict = runFixture(
    native,
    ownedParameterSetup(prepared, {
      expression: "2 mm",
      revision: "r1",
    }) + '\nexisting.comment = "changed outside import"\n'
  );
  assert.match(
    String(stateConflict.result?.["error"]),
    /changed outside import/
  );
  assert.deepEqual(stateConflict.writes, []);
});

test("update accepts the exact prior revision before changing an owned parameter", () => {
  const prepared = prepare(
    {
      version: 1,
      owner: "fixture-import",
      revision: "r2",
      expectedRevision: "r1",
      onExisting: "update",
      records: [
        {
          name: "width",
          expression: "3 mm",
          unit: "mm",
          status: "CONFIRMED",
          source: "Updated fixture drawing",
        },
      ],
    },
    "param-import-update-success"
  );
  const success = runFixture(
    nativeFor(prepared).code,
    ownedParameterSetup(prepared, {
      expression: "2 mm",
      revision: "r1",
    })
  );
  assert.equal(success.result?.["status"], "pass", JSON.stringify(success));
  assert.deepEqual(success.writes, ["width"]);
  assert.deepEqual(success.parameterNames, ["width"]);
  assert.equal(
    (success.result?.["parameters"] as Array<Record<string, unknown>>)[0]![
      "expression"
    ],
    "3 mm"
  );
});

test("update rejects a stale expectedRevision before parameter writes", () => {
  const prepared = prepare(
    {
      version: 1,
      owner: "fixture-import",
      revision: "r2",
      expectedRevision: "r1",
      onExisting: "update",
      records: [
        {
          name: "width",
          expression: "3 mm",
          unit: "mm",
          status: "CONFIRMED",
          source: "Updated fixture drawing",
        },
      ],
    },
    "param-import-update-conflict"
  );
  const conflict = runFixture(
    nativeFor(prepared).code,
    ownedParameterSetup(prepared, {
      expression: "2 mm",
      revision: "r0",
    })
  );
  assert.match(String(conflict.result?.["error"]), /expectedRevision conflict/);
  assert.deepEqual(conflict.writes, []);
});

test("param.import validates the complete expression graph before writes and stores owner/provenance", () => {
  const prepared = prepare(
    {
      version: 1,
      owner: "fixture-import",
      revision: "r1",
      records: [
        {
          name: "first",
          expression: "1 mm",
          unit: "mm",
          status: "CONFIRMED",
          source: "Fixture drawing",
        },
        {
          name: "late_bad",
          expression: "missing * 2",
          unit: "mm",
          status: "CONFIRMED",
          source: "Fixture drawing",
        },
      ],
    },
    "param-import-invalid-expression"
  );
  const native = nativeFor(prepared);
  const blocked = runFixture(native.code);
  assert.match(String(blocked.result?.["error"] ?? blocked.error), /missing/);
  assert.deepEqual(blocked.writes, []);
  assert.deepEqual(blocked.parameterNames, []);

  const successPrepared = prepare(
    {
      version: 1,
      owner: "fixture-import",
      revision: "r1",
      records: [
        {
          name: "width",
          expression: "4 mm",
          unit: "mm",
          status: "CONFIRMED",
          source: "Fixture drawing",
        },
      ],
    },
    "param-import-success"
  );
  const success = runFixture(nativeFor(successPrepared).code);
  assert.equal(
    (success.result?.["status"] as string | undefined) ?? success.error,
    "pass",
    JSON.stringify(success)
  );
  assert.deepEqual(success.writes, ["width"]);
  assert.deepEqual(success.parameterNames, ["width"]);
});

test("existing parameters require exact ownership, revision and protected-value confirmation before mutation", () => {
  const prepared = prepare(
    {
      version: 1,
      owner: "fixture-import",
      revision: "r2",
      expectedRevision: "r1",
      onExisting: "update",
      records: [
        {
          name: "width",
          expression: "3 mm",
          unit: "mm",
          comment: "protected fixture",
          status: "CONFIRMED",
          source: "Fixture drawing",
        },
      ],
    },
    "param-import-protected-update"
  );
  const native = nativeFor(prepared);

  const unowned = runFixture(
    native.code,
    `
existing = Parameter("width", "2 mm", "mm", "protected fixture")
user_parameters.add_existing(existing)
`
  );
  assert.match(String(unowned.result?.["error"] ?? unowned.error), /unowned/i);
  assert.deepEqual(unowned.writes, []);
  assert.deepEqual(unowned.parameterNames, ["width"]);

  const owned = {
    owner: "fixture-import",
    revision: "r1",
    digest: "previous-revision-digest",
    state: {
      name: "width",
      expression: "2 mm",
      unit: "mm",
      value: 0.2,
      valueType: "numeric",
      valueUnits: "Fusion internal units (cm, rad, kg, s)",
      comment: "protected fixture",
      metadata: { protected: true },
    },
    provenance: { path: "previous-source.json", row: 1 },
  };
  const protectedUpdate = runFixture(
    native.code,
    `
existing = Parameter("width", "2 mm", "mm", "protected fixture")
existing.attributes.add("fmcad.parameter", "metadata", '{"protected":true}')
user_parameters.add_existing(existing)
existing.attributes.add("fmcad.dataImport.v1", "parameter", ${JSON.stringify(JSON.stringify(owned))})
`
  );
  assert.match(
    String(protectedUpdate.result?.["error"] ?? protectedUpdate.error),
    /confirm/i
  );
  assert.deepEqual(protectedUpdate.writes, []);
  assert.deepEqual(protectedUpdate.parameterNames, ["width"]);
});

test("version, units, ownership policy and bounds fail before a CAD payload is prepared", () => {
  const valid = {
    version: 1,
    owner: "fixture-import",
    revision: "r1",
    records: [
      {
        name: "width",
        expression: "4 mm",
        unit: "mm",
        status: "CONFIRMED",
        source: "Fixture drawing",
      },
    ],
  };
  for (const [data, error] of [
    [{ ...valid, version: 2 }, /Unsupported data adapter version/],
    [
      {
        ...valid,
        records: [{ name: "count", expression: "4", status: "CONFIRMED" }],
      },
      /Explicit numeric parameter unit required/,
    ],
    [
      { ...valid, onExisting: "update" },
      /expectedRevision must be nonempty text/,
    ],
    [{ ...valid, maxItems: 0 }, /maxItems must be an integer >= 1/],
    [{ ...valid, budgetMs: 0 }, /budgetMs must be an integer >= 1/],
    [
      { ...valid, expectedRevision: 7 },
      /expectedRevision must be text or null/,
    ],
    [
      { ...valid, records: [{ ...valid.records[0], extra: true }] },
      /unknown fields extra/,
    ],
  ] as const)
    assert.throws(
      () => prepare(data as JsonValue, "param-import-invalid"),
      error
    );
});
