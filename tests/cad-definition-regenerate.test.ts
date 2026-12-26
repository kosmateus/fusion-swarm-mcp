import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { resolve } from "node:path";
import test from "node:test";
import { createCadRuntime, loadPackagedCadMethodModules } from "../src/cad";
import type { DocumentPin, JsonValue } from "../src/contracts";
import { createPythonAdmission } from "../src/python";

const sourceRoot = resolve(__dirname, "../..");
const document: DocumentPin = {
  name: "Definition regenerate offline fixture",
  creationId: "definition-regenerate-offline",
  fileId: "definition-regenerate-file",
};
const recipeInput = {
  id: "recipe-1",
  expectedRevision: 1,
  sourceHash: "a".repeat(64),
};

const prepare = (data: JsonValue) => {
  const method = loadPackagedCadMethodModules().find(
    ({ operation }) => operation === "definition.regenerate"
  );
  assert.ok(method, "definition.regenerate must be a packaged CAD method");
  return createCadRuntime({ sourceRoot, methods: [method] }).prepare({
    operation: "definition.regenerate",
    requestId: "definition-regenerate-offline",
    document,
    data,
  });
};

const runFixture = (code: string, scenario = "ready", secondCode?: string) =>
  spawnSync(
    process.env["FMCAD_PYTHON"] ?? process.env["PYTHON"] ?? "python3",
    [
      "-I",
      "-S",
      "-B",
      resolve(sourceRoot, "tests/fixtures/cad-definition-regenerate.py"),
    ],
    {
      encoding: "utf8",
      input: JSON.stringify({
        code,
        scenario,
        ...(secondCode === undefined ? {} : { secondCode }),
      }),
      timeout: 15_000,
      maxBuffer: 1024 * 1024,
    }
  );

const emittedFunctions = (code: string): string[] =>
  [...code.matchAll(/^def ([A-Za-z_][A-Za-z_0-9]*)/gm)].map(
    ([, name]) => name!
  );
const emittedClasses = (code: string): string[] =>
  [...code.matchAll(/^class ([A-Za-z_][A-Za-z_0-9]*)/gm)].map(
    ([, name]) => name!
  );
const evidence = JSON.parse(
  readFileSync(
    resolve(
      sourceRoot,
      "tests/fixtures/cad-definition-regenerate-evidence.json"
    ),
    "utf8"
  )
) as {
  oracleCommit: string;
  qualificationStatus: string;
  offline: {
    status: string;
    fixture: {
      kind: string;
      path: string;
      liveFusionDocumentCreated: boolean;
      hostWritesAttempted: boolean;
      cloudSavesAttempted: boolean;
      cleanupVerified: boolean;
    };
    preparedCallerPayloads: Array<{
      variant: string;
      bytes: number;
      sha256: string;
    }>;
  };
  live: {
    grantBound: boolean;
    grantBinding: string;
    executionCompleted: boolean;
    exactTargetIndependentReadback: boolean;
    callerNativeRpcHashesMatched: boolean;
    nativePayloadSha256: string;
    rpcPayloadSha256: string;
    reviewer1: string;
    reviewer2: string;
    masterCi: string;
    ownedFixtureCleanup: string;
  };
};

test("definition.regenerate is registered in the packaged CAD method runtime", () => {
  const prepared = prepare({ ...recipeInput, parameters: { height: "15 mm" } });

  assert.equal(prepared.operation, "definition.regenerate");
  assert.deepEqual(prepared.request.document, document);
  assert.equal(prepared.request.documentBinding, "__swarm_document__");
  assert.equal(
    prepared.artifact.sha256,
    createHash("sha256").update(prepared.request.code, "utf8").digest("hex")
  );
  assert.match(prepared.request.code, /_definition_regenerate_preflight/);
});

test("definition.regenerate emits only the helpers selected by each input", () => {
  const preflightFunctions = [
    "_cad_document_design",
    "_cad_items",
    "_definition_ready",
    "_definition_id",
    "_definition_load",
    "_definition_kind",
    "_definition_ref",
    "_definition_xyz",
    "_definition_state",
    "_definition_compare",
    "_definition_user_parameters",
    "_definition_resolve_timeline_ref",
    "_definition_regenerate_preflight",
  ];
  const empty = prepare(recipeInput);
  assert.doesNotMatch(empty.request.code, /def _definition_regenerate_plan\(/);
  assert.doesNotMatch(
    empty.request.code,
    /def _definition_feature_parameter\(/
  );
  assert.doesNotMatch(empty.request.code, /def _definition_expression\(/);
  assert.doesNotMatch(empty.request.code, /def _definition_store\(/);
  assert.doesNotMatch(empty.request.code, /def _definition_regenerate_apply\(/);
  assert.doesNotMatch(empty.request.code, /import math/);
  const noChangeApply = prepare({ ...recipeInput, dryRun: false });
  assert.deepEqual(
    emittedFunctions(noChangeApply.request.code),
    preflightFunctions
  );
  assert.doesNotMatch(noChangeApply.request.code, /def _definition_store\(/);
  assert.doesNotMatch(
    noChangeApply.request.code,
    /def _definition_regenerate_apply\(/
  );
  assert.doesNotMatch(noChangeApply.request.code, /import math/);

  const dryRun = prepare({
    ...recipeInput,
    parameters: { height: "15 mm" },
  });
  assert.match(dryRun.request.code, /def _definition_regenerate_plan\(/);
  assert.match(dryRun.request.code, /def _definition_feature_parameter\(/);
  assert.match(dryRun.request.code, /def _definition_expression\(/);
  assert.doesNotMatch(dryRun.request.code, /def _definition_store\(/);
  assert.doesNotMatch(
    dryRun.request.code,
    /def _definition_regenerate_apply\(/
  );
  assert.doesNotMatch(dryRun.request.code, /computeAll\(/);
  assert.doesNotMatch(dryRun.request.code, /record\['status'\] = 'updating'/);

  const apply = prepare({
    ...recipeInput,
    parameters: { height: "15 mm" },
    dryRun: false,
  });
  assert.deepEqual(emittedFunctions(empty.request.code), preflightFunctions);
  assert.deepEqual(emittedClasses(empty.request.code), ["_CadDocumentContext"]);
  assert.deepEqual(emittedFunctions(dryRun.request.code), [
    ...preflightFunctions,
    "_definition_regeneration_bindings",
    "_definition_feature_parameter",
    "_definition_expression_require_units",
    "_definition_expression",
    "_definition_regenerate_plan",
  ]);
  assert.deepEqual(emittedFunctions(apply.request.code), [
    ...preflightFunctions,
    "_definition_regeneration_bindings",
    "_definition_feature_parameter",
    "_definition_expression_require_units",
    "_definition_expression",
    "_definition_regenerate_plan",
    "_definition_store",
    "_definition_snapshot",
    "_definition_regenerate_apply",
  ]);
  assert.deepEqual(emittedClasses(apply.request.code), ["_CadDocumentContext"]);
  assert.match(apply.request.code, /def _definition_store\(/);
  assert.match(apply.request.code, /def _definition_regenerate_apply\(/);
  assert.match(apply.request.code, /record\["status"\] = "updating"/);
  assert.match(apply.request.code, /computeAll\(\)/);
  assert.match(apply.request.code, /Native binding readback differs/);

  const context = apply.artifact.units.find(
    ({ id }) => id === "shared.entity-context._CadDocumentContext"
  )?.source;
  assert.ok(context);
  for (const required of [
    "class _CadDocumentContext:",
    "def __init__(",
    "def assert_identity(",
  ])
    assert.ok(context.includes(required), required);
  for (const unnecessary of [
    "def resolve(",
    "def ref(",
    "def proxy(",
    "def entities(",
    "def record_profile_selection(",
    "def describe(",
    "def length(",
    "def angle(",
    "def point(",
    "class _CadQueryContext",
    "def _cad_geometry(",
    "def _cad_parameter_info(",
  ])
    assert.ok(!apply.request.code.includes(unnecessary), unnecessary);
  for (const forbidden of [
    "ctx.call(",
    "broker.submit(",
    "doc.save(",
    "doc.saveAs(",
    "app.activeDocument",
    "queue.submit(",
  ])
    assert.ok(!apply.request.code.includes(forbidden), forbidden);
});

test("definition.regenerate requires the compiler-provided saved-document pin", () => {
  const method = loadPackagedCadMethodModules().find(
    ({ operation }) => operation === "definition.regenerate"
  );
  assert.ok(method);
  const runtime = createCadRuntime({ sourceRoot, methods: [method] });
  assert.throws(
    () =>
      runtime.prepare({
        operation: "definition.regenerate",
        requestId: "definition-regenerate-offline",
        document: { name: document.name, creationId: document.creationId },
        data: recipeInput,
      }),
    /requires a document pinned with --doc-file-id/
  );
});

test("definition.regenerate variants pass strict offline SDK admission", async () => {
  const admission = createPythonAdmission({
    typingRoot: resolve(sourceRoot, "runtime/python/typing"),
  });
  for (const data of [
    recipeInput,
    { ...recipeInput, parameters: { height: "15 mm" } },
    { ...recipeInput, parameters: { height: "15 mm" }, dryRun: false },
  ]) {
    const prepared = prepare(data);
    await admission.check(admission.prepare(prepared.request.code));
  }
});

test("offline qualification evidence is bound to the exact prepared caller bytes", () => {
  assert.equal(
    evidence.oracleCommit,
    "d4d5b6d127a89b9b05b325f235b4a56e478176ab"
  );
  assert.equal(evidence.qualificationStatus, "NOT_QUALIFIED");
  assert.equal(evidence.offline.status, "PASS");
  assert.deepEqual(evidence.offline.fixture, {
    kind: "synthetic-in-memory",
    path: "tests/fixtures/cad-definition-regenerate.py",
    liveFusionDocumentCreated: false,
    hostWritesAttempted: false,
    cloudSavesAttempted: false,
    cleanupVerified: true,
  });
  const variants = [
    ["read-only", recipeInput],
    ["dry-run", { ...recipeInput, parameters: { height: "15 mm" } }],
    [
      "apply",
      { ...recipeInput, parameters: { height: "15 mm" }, dryRun: false },
    ],
  ] as const;
  assert.equal(evidence.offline.preparedCallerPayloads.length, variants.length);
  for (const [index, [variant, data]] of variants.entries()) {
    const prepared = prepare(data);
    const recorded = evidence.offline.preparedCallerPayloads[index];
    assert.ok(recorded);
    assert.equal(recorded.variant, variant);
    assert.equal(recorded.bytes, Buffer.byteLength(prepared.request.code));
    assert.equal(
      recorded.sha256,
      createHash("sha256").update(prepared.request.code, "utf8").digest("hex")
    );
    assert.equal(prepared.artifact.sha256, recorded.sha256);
  }
  assert.deepEqual(evidence.live, {
    grantBound: false,
    grantBinding: "PENDING",
    executionCompleted: false,
    exactTargetIndependentReadback: false,
    callerNativeRpcHashesMatched: false,
    nativePayloadSha256: "PENDING",
    rpcPayloadSha256: "PENDING",
    reviewer1: "PENDING",
    reviewer2: "PENDING",
    masterCi: "PENDING",
    ownedFixtureCleanup: "PENDING",
  });
});

test("offline fixture proves dry-run, exact-target readback, and owned cleanup", () => {
  const prepared = prepare({
    ...recipeInput,
    parameters: { height: "15 mm" },
  });
  const execution = runFixture(prepared.request.code);
  assert.equal(execution.status, 0, execution.stderr);
  const outcome = JSON.parse(execution.stdout) as {
    caller: string;
    callerHash: string;
    error: { type: string; message: string } | null;
    record: {
      revision: number;
      status: string;
      pending?: unknown;
      snapshot: Array<{ state: { curves?: unknown[] } }>;
    };
    rootWriteStatuses: string[];
    parameterExpression: string;
    parameterWrites: string[];
    computeCalls: number;
    timelineCount: number;
    documentSaveCalls: number;
    documentActivationCalls: number;
    cloudSaveCalls: number;
    fixtureCleaned: boolean;
  };
  assert.equal(outcome.error, null);
  assert.equal(
    outcome.callerHash,
    createHash("sha256").update(prepared.request.code, "utf8").digest("hex")
  );
  assert.deepEqual(JSON.parse(outcome.caller), {
    status: "pass",
    id: "recipe-1",
    revision: 1,
    plan: [
      {
        parameter: "height",
        name: "heightParam",
        unit: "cm",
        target: {
          token: "owned-feature-token",
          kind: "feature",
          name: "Owned feature",
          component: { kind: "component", name: "root" },
        },
        before: "10 mm",
        after: "15 mm",
      },
    ],
    applied: false,
    documentIdentity: { fileId: document.fileId },
    associativity: "recipeRegeneration",
    units: "per-binding unit",
    frame: "native owning component",
    affected: [],
    warnings: [],
    atomic: false,
    provenance: { sourceHash: recipeInput.sourceHash, formatVersion: 1 },
    method: "in-place native model parameter expressions",
    limitations: [
      "Conservative whole-history fence; not a complete downstream dependency graph.",
      "Snapshot checks names, parameter expressions, curve control data and history membership; not every SDK feature property.",
      "No automatic save, rollback, source migration or structural rebuild.",
    ],
  });
  assert.deepEqual(outcome.rootWriteStatuses, []);
  assert.deepEqual(outcome.record.snapshot[0]?.state.curves?.[0], {
    type: "adsk::fusion::SketchLine",
    construction: false,
    fixed: false,
    data: [
      [{ type: "Point3D", xyz: [1, 2, 3] }],
      2,
      [0, 0, 1, 1],
      true,
      [1],
      false,
    ],
  });
  assert.equal(outcome.parameterExpression, "10 mm");
  assert.deepEqual(outcome.parameterWrites, []);
  assert.equal(outcome.computeCalls, 0);
  assert.equal(outcome.timelineCount, 2);
  assert.equal(outcome.documentSaveCalls, 0);
  assert.equal(outcome.documentActivationCalls, 0);
  assert.equal(outcome.cloudSaveCalls, 0);
  assert.equal(outcome.fixtureCleaned, true);
});

test("offline fixture writes uncertainty first, recomputes and independently reads back", () => {
  const prepared = prepare({
    ...recipeInput,
    parameters: { height: "15 mm" },
    dryRun: false,
  });
  const execution = runFixture(prepared.request.code);
  assert.equal(execution.status, 0, execution.stderr);
  const outcome = JSON.parse(execution.stdout) as {
    caller: string;
    error: null;
    record: {
      revision: number;
      status: string;
      pending?: unknown;
      bindings: Array<{ expression: string }>;
    };
    rootWriteStatuses: string[];
    parameterExpression: string;
    parameterWrites: string[];
    computeCalls: number;
    timelineCount: number;
    documentSaveCalls: number;
    documentActivationCalls: number;
    cloudSaveCalls: number;
    fixtureCleaned: boolean;
  };
  assert.equal(outcome.error, null);
  assert.deepEqual(JSON.parse(outcome.caller), {
    status: "pass",
    id: "recipe-1",
    revision: 2,
    plan: [
      {
        parameter: "height",
        name: "heightParam",
        unit: "cm",
        target: {
          token: "owned-feature-token",
          kind: "feature",
          name: "Owned feature",
          component: { kind: "component", name: "root" },
        },
        before: "10 mm",
        after: "15 mm",
      },
    ],
    applied: true,
    documentIdentity: { fileId: document.fileId },
    associativity: "recipeRegeneration",
    units: "per-binding unit",
    frame: "native owning component",
    affected: [
      {
        token: "owned-feature-token",
        kind: "feature",
        name: "Owned feature",
        component: { kind: "component", name: "root" },
      },
    ],
    warnings: [],
    atomic: false,
    provenance: { sourceHash: recipeInput.sourceHash, formatVersion: 1 },
    method: "in-place native model parameter expressions",
    limitations: [
      "Conservative whole-history fence; not a complete downstream dependency graph.",
      "Snapshot checks names, parameter expressions, curve control data and history membership; not every SDK feature property.",
      "No automatic save, rollback, source migration or structural rebuild.",
    ],
  });
  assert.deepEqual(outcome.rootWriteStatuses, ["updating", "ready"]);
  assert.equal(outcome.record.status, "ready");
  assert.equal(outcome.record.revision, 2);
  assert.equal(Object.hasOwn(outcome.record, "pending"), false);
  assert.equal(outcome.record.bindings[0]?.expression, "15 mm");
  assert.equal(outcome.parameterExpression, "15 mm");
  assert.deepEqual(outcome.parameterWrites, ["15 mm"]);
  assert.equal(outcome.computeCalls, 1);
  assert.equal(outcome.timelineCount, 2);
  assert.equal(outcome.documentSaveCalls, 0);
  assert.equal(outcome.documentActivationCalls, 0);
  assert.equal(outcome.cloudSaveCalls, 0);
  assert.equal(outcome.fixtureCleaned, true);
});

test("offline fixture supports successive revisions without rebuilding history", () => {
  const first = prepare({
    ...recipeInput,
    parameters: { height: "15 mm" },
    dryRun: false,
  });
  const second = prepare({
    ...recipeInput,
    expectedRevision: 2,
    parameters: { height: "20 mm" },
    dryRun: false,
  });
  const execution = runFixture(
    first.request.code,
    "ready",
    second.request.code
  );
  assert.equal(execution.status, 0, execution.stderr);
  const outcome = JSON.parse(execution.stdout) as {
    caller: string;
    record: {
      revision: number;
      status: string;
      bindings: Array<{ expression: string }>;
      parameters: Record<string, unknown>;
      pending?: unknown;
    };
    rootWriteStatuses: string[];
    parameterExpression: string;
    parameterWrites: string[];
    computeCalls: number;
    timelineCount: number;
    fixtureCleaned: boolean;
  };
  const results = outcome.caller
    .trim()
    .split("\n")
    .map((line) => JSON.parse(line) as { revision: number; applied: boolean });
  assert.deepEqual(
    results.map(({ revision, applied }) => ({ revision, applied })),
    [
      { revision: 2, applied: true },
      { revision: 3, applied: true },
    ]
  );
  assert.equal(outcome.record.status, "ready");
  assert.equal(outcome.record.revision, 3);
  assert.equal(Object.hasOwn(outcome.record, "pending"), false);
  assert.equal(outcome.record.bindings[0]?.expression, "20 mm");
  assert.equal(outcome.record.parameters["height"], "20 mm");
  assert.deepEqual(outcome.rootWriteStatuses, [
    "updating",
    "ready",
    "updating",
    "ready",
  ]);
  assert.equal(outcome.parameterExpression, "20 mm");
  assert.deepEqual(outcome.parameterWrites, ["15 mm", "20 mm"]);
  assert.equal(outcome.computeCalls, 2);
  assert.equal(outcome.timelineCount, 2);
  assert.equal(outcome.fixtureCleaned, true);
});

test("offline fixture refuses stale, foreign, user-edited and invalid plans before assignment", () => {
  const cases = [
    {
      data: {
        ...recipeInput,
        sourceHash: "b".repeat(64),
        parameters: { height: "15 mm" },
        dryRun: false,
      },
      scenario: "ready",
      expected: /source hash/,
    },
    {
      data: {
        ...recipeInput,
        parameters: { height: "15" },
        dryRun: false,
      },
      scenario: "ready",
      expected: /Explicit units/,
    },
    {
      data: {
        ...recipeInput,
        parameters: { unbound: "15 mm" },
        dryRun: false,
      },
      scenario: "ready",
      expected: /Unbound or structural/,
    },
    {
      data: {
        ...recipeInput,
        parameters: { height: "15 mm" },
        dryRun: false,
      },
      scenario: "foreign-history",
      expected: /Downstream\/history membership conflict/,
    },
    {
      data: {
        ...recipeInput,
        parameters: { height: "15 mm" },
        dryRun: false,
      },
      scenario: "user-edit",
      expected: /User edit or history order conflict/,
    },
    {
      data: {
        ...recipeInput,
        parameters: { height: "15 mm" },
        dryRun: false,
      },
      scenario: "sketch-control-edit",
      expected: /User edit or history order conflict/,
    },
    {
      data: {
        ...recipeInput,
        parameters: { height: "15 mm" },
        dryRun: false,
      },
      scenario: "ownership-loss",
      expected: /Recipe ownership conflict/,
    },
    {
      data: {
        ...recipeInput,
        parameters: { height: "15 mm" },
        dryRun: false,
      },
      scenario: "revision-conflict",
      expected: /revision\/state conflict/,
    },
    {
      data: {
        ...recipeInput,
        parameters: { height: "15 mm" },
        dryRun: false,
      },
      scenario: "missing-source",
      expected: /Missing or changed source hash/,
    },
    {
      data: {
        ...recipeInput,
        parameters: { height: "15 mm" },
        dryRun: false,
      },
      scenario: "building",
      expected: /revision\/state conflict/,
    },
    {
      data: {
        ...recipeInput,
        parameters: { height: "15 mm" },
        dryRun: false,
      },
      scenario: "user-parameter",
      expected: /User parameter\/dependency conflict/,
    },
    {
      data: {
        ...recipeInput,
        parameters: { height: "15 mm" },
        dryRun: false,
      },
      scenario: "invalid-binding",
      expected: /expected one match, found 0/,
    },
    {
      data: {
        ...recipeInput,
        parameters: { height: "15 mm" },
        dryRun: false,
      },
      scenario: "identity-invalid",
      expected: /Pinned document identity changed/,
    },
  ];
  for (const { data, scenario, expected } of cases) {
    const execution = runFixture(prepare(data).request.code, scenario);
    assert.equal(execution.status, 0, execution.stderr);
    const outcome = JSON.parse(execution.stdout) as {
      error: { type: string; message: string };
      rootWriteStatuses: string[];
      parameterWrites: string[];
      computeCalls: number;
      fixtureCleaned: boolean;
    };
    assert.match(outcome.error.message, expected);
    assert.deepEqual(outcome.rootWriteStatuses, []);
    assert.deepEqual(outcome.parameterWrites, []);
    assert.equal(outcome.computeCalls, 0);
    assert.equal(outcome.fixtureCleaned, true);
  }
});

test("offline fixture leaves an updating fence and never retries after recompute failure", () => {
  const prepared = prepare({
    ...recipeInput,
    parameters: { height: "15 mm" },
    dryRun: false,
  });
  const execution = runFixture(prepared.request.code, "compute-fails");
  assert.equal(execution.status, 0, execution.stderr);
  const outcome = JSON.parse(execution.stdout) as {
    error: { type: string; message: string };
    record: { revision: number; status: string; pending: unknown[] };
    rootWriteStatuses: string[];
    parameterExpression: string;
    parameterWrites: string[];
    computeCalls: number;
    fixtureCleaned: boolean;
  };
  assert.deepEqual(outcome.error, {
    type: "RuntimeError",
    message: "Recipe recompute failed; inspect for partial changes",
  });
  assert.equal(outcome.record.status, "updating");
  assert.equal(outcome.record.revision, 1);
  assert.equal(outcome.record.pending.length, 1);
  assert.deepEqual(outcome.rootWriteStatuses, ["updating"]);
  assert.equal(outcome.parameterExpression, "15 mm");
  assert.deepEqual(outcome.parameterWrites, ["15 mm"]);
  assert.equal(outcome.computeCalls, 1);
  assert.equal(outcome.fixtureCleaned, true);
});

test("offline fixture fences the record when pinned identity changes during recompute", () => {
  const prepared = prepare({
    ...recipeInput,
    parameters: { height: "15 mm" },
    dryRun: false,
  });
  const execution = runFixture(prepared.request.code, "identity-change");
  assert.equal(execution.status, 0, execution.stderr);
  const outcome = JSON.parse(execution.stdout) as {
    error: { type: string; message: string };
    record: { revision: number; status: string; pending: unknown[] };
    rootWriteStatuses: string[];
    parameterExpression: string;
    parameterWrites: string[];
    computeCalls: number;
    timelineCount: number;
    documentSaveCalls: number;
    documentActivationCalls: number;
    cloudSaveCalls: number;
    fixtureCleaned: boolean;
  };
  assert.deepEqual(outcome.error, {
    type: "RuntimeError",
    message:
      "Pinned document identity changed during entity reference resolution",
  });
  assert.equal(outcome.record.status, "updating");
  assert.equal(outcome.record.revision, 1);
  assert.equal(outcome.record.pending.length, 1);
  assert.deepEqual(outcome.rootWriteStatuses, ["updating"]);
  assert.equal(outcome.parameterExpression, "15 mm");
  assert.deepEqual(outcome.parameterWrites, ["15 mm"]);
  assert.equal(outcome.computeCalls, 1);
  assert.equal(outcome.timelineCount, 2);
  assert.equal(outcome.documentSaveCalls, 0);
  assert.equal(outcome.documentActivationCalls, 0);
  assert.equal(outcome.cloudSaveCalls, 0);
  assert.equal(outcome.fixtureCleaned, true);
});
