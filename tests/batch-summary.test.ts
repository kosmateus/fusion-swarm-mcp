import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import test from "node:test";
import { capabilityInventory } from "../src/catalog/inventory";
import { batchCatalog } from "../src/coordinators/batch-validation/catalog";
import { canonical, record } from "../src/coordinators/batch-validation/json";
import { executeBatchSummary } from "../src/coordinators/batch-summary";

const temporaryRoot = fs.existsSync("/tmp/opencode")
  ? "/tmp/opencode"
  : os.tmpdir();

test("batch.summary is declared local and keeps filesystem and digest adapters in composition", () => {
  const declaration = batchCatalog["batch.summary"];
  assert.deepEqual(declaration?.required, ["reportPath"]);
  assert.deepEqual(declaration?.inputKeys, ["reportPath", "step"]);
  const publicEntry = capabilityInventory.find(
    ({ item }) => item.id === "batch.summary"
  );
  assert.equal(publicEntry?.item.service, "local:batch-summary");
  assert.deepEqual(publicEntry?.item.prerequisites.requiredInputs, [
    "reportPath",
  ]);

  const coordinator = fs.readFileSync(
    path.resolve("src/coordinators/batch-summary/index.ts"),
    "utf8"
  );
  assert.doesNotMatch(coordinator, /from ["']node:/);
  assert.doesNotMatch(coordinator, /\brequire\s*\(|\bimport\s*\(/);
  assert.doesNotMatch(
    coordinator,
    /formatBatchSummary|Historical reported outcome/
  );
  const cli = fs.readFileSync(path.resolve("src/cli/main.ts"), "utf8");
  assert.match(cli, /formatBatchSummaryText/);
  const composition = fs.readFileSync(
    path.resolve("src/composition/coordinators.ts"),
    "utf8"
  );
  assert.match(composition, /node:fs\/promises/);
  assert.match(composition, /node:crypto/);
});

test("batch.summary binds expected-failure markers to the hashed request and failing result", async () => {
  const source = JSON.parse(
    fs.readFileSync(
      path.resolve("tests/fixtures/batch-summary-history/00000000.json"),
      "utf8"
    )
  ) as {
    version: number;
    success: boolean;
    status: string;
    request: { operations: Record<string, unknown>[] };
    requestHash: string;
    runId: string;
    steps: {
      id?: string;
      expectFail?: unknown;
      operation?: string;
      mutationStatus?: unknown;
      output?: unknown;
      status?: string;
    }[];
  };
  const digest = (text: string) =>
    createHash("sha256").update(text).digest("hex");
  const invoke = (report: typeof source, step?: number) =>
    executeBatchSummary(
      { reportPath: "reports", ...(step === undefined ? {} : { step }) },
      {
        resolve: (reportPath) => reportPath,
        readdir: async () => ["00000000.json"],
        readFile: async () => JSON.stringify(report),
      },
      digest
    );

  const forged = structuredClone(source);
  forged.runId = "different-run";
  await assert.rejects(invoke(forged), /Invalid version-1 report schema/);

  const missingOperation = structuredClone(source);
  delete missingOperation.request.operations[0]!["operation"];
  delete missingOperation.steps[0]!.operation;
  missingOperation.requestHash = digest(
    canonical({ request: missingOperation.request, context: {} })
  );
  await assert.rejects(
    invoke(missingOperation),
    /Invalid version-1 report schema/
  );

  const mismatchedOutputOperation = structuredClone(source);
  mismatchedOutputOperation.steps[0]!.output = {
    success: true,
    operation: "parameter.test",
    result: { passed: true },
  };
  await assert.rejects(
    invoke(mismatchedOutputOperation),
    /Invalid version-1 report schema/
  );

  const failedMismatchedOutputOperation = structuredClone(source);
  failedMismatchedOutputOperation.success = false;
  failedMismatchedOutputOperation.status = "failed";
  failedMismatchedOutputOperation.steps[0]!.status = "failed";
  failedMismatchedOutputOperation.steps[0]!.output = {
    success: false,
    operation: "parameter.test",
    result: { status: "fail" },
  };
  await assert.rejects(
    invoke(failedMismatchedOutputOperation),
    /Invalid version-1 report schema/
  );

  const mismatchedExpectedFailureOperation = structuredClone(source);
  mismatchedExpectedFailureOperation.request.operations[1]!["expectFail"] =
    true;
  mismatchedExpectedFailureOperation.requestHash = digest(
    canonical({
      request: mismatchedExpectedFailureOperation.request,
      context: {},
    })
  );
  mismatchedExpectedFailureOperation.steps[1]!.expectFail = true;
  mismatchedExpectedFailureOperation.steps[1]!.output = {
    success: false,
    status: "fail",
    operation: "not-the-operation",
  };
  await assert.rejects(
    invoke(mismatchedExpectedFailureOperation),
    /Invalid version-1 report schema/
  );

  const parameterTestWithoutOutputOperation = structuredClone(source);
  parameterTestWithoutOutputOperation.request.operations[0]!["operation"] =
    "parameter.test";
  parameterTestWithoutOutputOperation.requestHash = digest(
    canonical({
      request: parameterTestWithoutOutputOperation.request,
      context: {},
    })
  );
  parameterTestWithoutOutputOperation.steps[0]!.operation = "parameter.test";
  parameterTestWithoutOutputOperation.steps[0]!.output = {
    success: true,
    result: { version: 2, status: "pass", passed: true },
  };
  await assert.rejects(
    invoke(parameterTestWithoutOutputOperation),
    /Invalid version-1 report schema/
  );

  const parameterTestEnvelopeMasksInvalidResult = structuredClone(
    parameterTestWithoutOutputOperation
  );
  parameterTestEnvelopeMasksInvalidResult.steps[0]!.output = {
    success: true,
    version: 1,
    acceptance: "accepted",
    executionOutcome: "succeeded",
    validation: { status: "pass" },
    result: { version: 2, status: "pass", passed: true },
  };
  await assert.rejects(
    invoke(parameterTestEnvelopeMasksInvalidResult),
    /Invalid version-1 report schema/
  );

  const parameterTestOutputStatusConflict = structuredClone(
    parameterTestWithoutOutputOperation
  );
  parameterTestOutputStatusConflict.steps[0]!.output = {
    success: true,
    operation: "parameter.test",
    status: "fail",
    result: {
      version: 2,
      status: "pass",
      passed: true,
      primaryError: null,
      restoreErrors: [],
      restored: true,
      budgetExhausted: false,
      coverage: { required: 1, completed: 1, skipped: 0 },
      cases: [
        {
          id: "case-1",
          status: "pass",
          passed: true,
          primaryError: null,
          restoreErrors: [],
          restored: true,
          healthPassed: true,
          health: [],
          restoredHealth: [],
          checks: [{ passed: true, status: "pass" }],
        },
      ],
    },
  };
  await assert.rejects(
    invoke(parameterTestOutputStatusConflict),
    /Invalid version-1 report schema/
  );

  const inheritedStatusAlias = structuredClone(source);
  inheritedStatusAlias.steps[0]!.output = {
    success: true,
    result: { passed: true, checkOutcome: "constructor" },
  };
  await assert.rejects(
    invoke(inheritedStatusAlias),
    /Invalid version-1 report schema/
  );

  const malformedRequestMarker = structuredClone(source);
  malformedRequestMarker.request.operations[1]!["expectFail"] = "true";
  malformedRequestMarker.requestHash = digest(
    canonical({
      request: malformedRequestMarker.request,
      context: {},
    })
  );
  await assert.rejects(
    invoke(malformedRequestMarker),
    /Invalid version-1 report schema/
  );

  const malformedVersionedOutputs = [
    {
      success: true,
      version: 1,
      acceptance: ["accepted"],
      executionOutcome: "succeeded",
      validation: { status: "pass" },
    },
    {
      success: true,
      version: 1,
      acceptance: "accepted",
      executionOutcome: ["succeeded"],
      validation: { status: "pass" },
    },
    {
      success: true,
      version: 1,
      acceptance: "accepted",
      executionOutcome: "succeeded",
      validation: { status: ["pass"] },
    },
  ];
  for (const output of malformedVersionedOutputs) {
    const malformedVersionedOutput = structuredClone(source);
    malformedVersionedOutput.steps[0]!.output = output;
    await assert.rejects(
      invoke(malformedVersionedOutput),
      /Invalid version-1 report schema/
    );

    const malformedExpectedFailure = structuredClone(source);
    malformedExpectedFailure.request.operations[1]!["expectFail"] = true;
    malformedExpectedFailure.requestHash = digest(
      canonical({
        request: malformedExpectedFailure.request,
        context: {},
      })
    );
    malformedExpectedFailure.steps[1]!.expectFail = true;
    malformedExpectedFailure.steps[1]!.output = {
      ...output,
      success: false,
      status: "fail",
    };
    await assert.rejects(
      invoke(malformedExpectedFailure),
      /Invalid version-1 report schema/
    );
  }

  const validVersionedExpectedFailure = structuredClone(source);
  validVersionedExpectedFailure.request.operations[1]!["expectFail"] = true;
  validVersionedExpectedFailure.requestHash = digest(
    canonical({
      request: validVersionedExpectedFailure.request,
      context: {},
    })
  );
  validVersionedExpectedFailure.steps[1]!.expectFail = true;
  validVersionedExpectedFailure.steps[1]!.output = {
    success: false,
    status: "fail",
    version: 1,
    acceptance: "accepted",
    executionOutcome: "succeeded",
    validation: { status: "fail" },
  };
  const validExpectedFailureSummary = await invoke(
    validVersionedExpectedFailure
  );
  if (!record(validExpectedFailureSummary))
    throw new Error(
      "Expected an object summary for the valid expected failure"
    );
  assert.equal(validExpectedFailureSummary["success"], true);

  const invalidExpectedFailureOutputs = [
    undefined,
    { success: false, status: "fail", rollbackVerified: false },
    { success: true, rollbackVerified: false },
    { success: true, restored: false },
    { success: true, result: { restored: false } },
  ];
  for (const output of invalidExpectedFailureOutputs) {
    const invalid = structuredClone(source);
    invalid.request.operations[1]!["expectFail"] = true;
    invalid.requestHash = digest(
      canonical({ request: invalid.request, context: {} })
    );
    invalid.steps[1]!.expectFail = true;
    invalid.steps[1]!.output = output;
    await assert.rejects(invoke(invalid), /Invalid version-1 report schema/);
  }

  const forgedMarker = structuredClone(source);
  forgedMarker.steps[1]!.expectFail = "false";
  forgedMarker.steps[1]!.output = { success: false, status: "fail" };
  await assert.rejects(invoke(forgedMarker), /Invalid version-1 report schema/);

  const expected = structuredClone(source);
  expected.request.operations[1]!["expectFail"] = true;
  expected.requestHash = digest(
    canonical({ request: expected.request, context: {} })
  );
  expected.steps[1]!.expectFail = true;
  expected.steps[1]!.output = { success: false, status: "fail" };
  const summary = await invoke(expected);
  if (!record(summary)) throw new Error("Expected an object summary");
  assert.equal(summary["success"], true);
  assert.ok(Array.isArray(summary["steps"]));
  const summarizedStep = summary["steps"][1];
  if (!record(summarizedStep))
    throw new Error("Expected an object step in the summary");
  assert.equal(summarizedStep["expectFail"], true);

  const omittedV1Marker = structuredClone(expected);
  delete omittedV1Marker.steps[1]!.expectFail;
  await assert.rejects(
    invoke(omittedV1Marker),
    /Invalid version-1 report schema/
  );

  const expectedButSucceeded = structuredClone(expected);
  expectedButSucceeded.steps[1]!.output = {
    success: true,
    result: { passed: true },
  };
  const successfulSummary = await invoke(expectedButSucceeded);
  if (!record(successfulSummary))
    throw new Error("Expected an object summary for the successful output");
  assert.equal(successfulSummary["success"], true);

  const partialWithoutOutput = structuredClone(source);
  partialWithoutOutput.success = false;
  partialWithoutOutput.status = "failed";
  partialWithoutOutput.steps[0]!.output = undefined;
  await assert.rejects(
    invoke(partialWithoutOutput, 1),
    /Invalid version-1 report schema/
  );

  for (const status of ["failed", "pending"]) {
    const contradictorySuccess = structuredClone(source);
    contradictorySuccess.steps[0]!.status = status;
    await assert.rejects(
      invoke(contradictorySuccess, 1),
      /Invalid version-1 report schema/
    );
  }

  for (const output of [
    undefined,
    { success: false, status: "fail", rollbackVerified: false },
  ]) {
    const partial = structuredClone(expected);
    partial.success = false;
    partial.status = "failed";
    partial.steps[1]!.output = output;
    await assert.rejects(invoke(partial, 2), /Invalid version-1 report schema/);
  }

  const v2Pending = structuredClone(expected) as typeof expected & {
    version: number;
    success: boolean;
    status: string;
  };
  v2Pending.version = 2;
  v2Pending.success = false;
  v2Pending.status = "running";
  for (const step of v2Pending.steps) {
    step.expectFail = undefined;
    step.output = undefined;
    step.status = "pending";
  }
  const pendingSummary = await invoke(v2Pending);
  if (!record(pendingSummary))
    throw new Error("Expected an object summary for the v2 report");
  assert.equal(pendingSummary["success"], false);
  assert.equal(pendingSummary["status"], "running");

  const v2Aborted = structuredClone(v2Pending) as typeof v2Pending & {
    atomic: { effective: boolean };
    errorStep?: string | null;
    outcome: string;
  };
  v2Aborted.atomic = { effective: true };
  v2Aborted.success = false;
  v2Aborted.status = "failed";
  v2Aborted.outcome = "aborted";
  v2Aborted.errorStep = "step-2";
  v2Aborted.steps[0]!.status = "success";
  v2Aborted.steps[0]!.mutationStatus = "rolled_back";
  v2Aborted.steps[1]!.status = "failed";
  const abortedSummary = await invoke(v2Aborted);
  if (!record(abortedSummary))
    throw new Error("Expected an object summary for the v2 aborted report");
  assert.equal(abortedSummary["status"], "failed");

  const malformedRollbackStatus = structuredClone(v2Aborted);
  malformedRollbackStatus.steps[0]!.mutationStatus = ["rolled_back"];
  await assert.rejects(
    invoke(malformedRollbackStatus, 1),
    /Invalid version-1 report schema/
  );

  const v2AbortedAfterFailure = structuredClone(v2Aborted);
  v2AbortedAfterFailure.request.operations.push({
    id: "step-3",
    operation: "fixture.local",
    data: {},
  });
  v2AbortedAfterFailure.steps.push({
    id: "step-3",
    operation: "fixture.local",
    status: "success",
    mutationStatus: "rolled_back",
  });
  v2AbortedAfterFailure.requestHash = digest(
    canonical({ request: v2AbortedAfterFailure.request, context: {} })
  );
  await assert.rejects(
    invoke(v2AbortedAfterFailure, 3),
    /Invalid version-1 report schema/
  );

  const v2AbortedWithoutFailedStep = structuredClone(v2Aborted);
  delete v2AbortedWithoutFailedStep.errorStep;
  v2AbortedWithoutFailedStep.steps[1]!.status = "success";
  v2AbortedWithoutFailedStep.steps[1]!.mutationStatus = "unknown";
  v2AbortedWithoutFailedStep.steps[1]!.output = undefined;
  const unidentifiedAbortSummary = await invoke(v2AbortedWithoutFailedStep);
  if (!record(unidentifiedAbortSummary))
    throw new Error(
      "Expected an object summary for the v2 abort without a failed step"
    );
  assert.equal(unidentifiedAbortSummary["status"], "failed");

  const danglingErrorStep = structuredClone(v2AbortedWithoutFailedStep);
  danglingErrorStep.errorStep = "missing-step";
  await assert.rejects(
    invoke(danglingErrorStep),
    /Invalid version-1 report schema/
  );

  const nullErrorStep = structuredClone(v2AbortedWithoutFailedStep);
  nullErrorStep.errorStep = null;
  const nullErrorStepSummary = await invoke(nullErrorStep);
  if (!record(nullErrorStepSummary))
    throw new Error("Expected an object summary for an unknown v2 error step");

  const v2ExpectedFailure = structuredClone(v2Pending);
  v2ExpectedFailure.success = true;
  v2ExpectedFailure.status = "success";
  for (const step of v2ExpectedFailure.steps) step.status = "success";
  v2ExpectedFailure.steps[0]!.output = { success: true };
  v2ExpectedFailure.steps[1]!.output = {
    success: true,
    result: { status: "fail", restored: true },
  };
  const v2Summary = await invoke(v2ExpectedFailure);
  if (!record(v2Summary))
    throw new Error("Expected an object summary for the v2 success report");
  assert.equal(v2Summary["success"], true);

  const contradictedV2 = structuredClone(v2Pending);
  contradictedV2.steps[1]!.expectFail = false;
  await assert.rejects(
    invoke(contradictedV2),
    /Invalid version-1 report schema/
  );
});

test("batch.summary runs through normal CLI and MCP paths as a local read-only operation", (t) => {
  const directory = fs.mkdtempSync(
    path.join(temporaryRoot, "batch-summary-public-")
  );
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  const reportPath = path.join(directory, "reports");
  const stateHome = path.join(directory, "state");
  const trace = path.join(directory, "trace.json");
  const fixture = fs.readFileSync(
    path.resolve("tests/fixtures/batch-summary-history/00000000.json"),
    "utf8"
  );
  const report = JSON.parse(fixture) as {
    sequence: number;
    steps: {
      id: string;
      operation: string;
      status: string;
      output: { success: boolean; result: Record<string, unknown> };
    }[];
  };
  const latest = {
    ...report,
    sequence: 1,
    steps: report.steps.map((step, index) => ({
      ...step,
      output: {
        ...step.output,
        result: {
          ...step.output.result,
          ...(index === 0 ? { value: 33, healthState: "x".repeat(257) } : {}),
        },
      },
    })),
  };
  fs.mkdirSync(reportPath);
  fs.writeFileSync(path.join(reportPath, "00000000.json"), fixture);
  fs.writeFileSync(
    path.join(reportPath, "00000001.json"),
    JSON.stringify(latest)
  );
  fs.writeFileSync(path.join(reportPath, "run.lock"), "stale lock");
  fs.writeFileSync(path.join(reportPath, ".incomplete.tmp"), "{");
  const before = fs
    .readdirSync(reportPath)
    .sort()
    .map((name) => [
      name,
      fs.readFileSync(path.join(reportPath, name), "utf8"),
    ]);
  const input = JSON.stringify({ reportPath });
  const expected = {
    operation: "batch.summary",
    historical: true,
    modelValidated: false,
    success: true,
    status: "success",
    runId: "summary-fixture",
    reportPath,
    sequence: 1,
    steps: [
      {
        step: 1,
        id: "step-1",
        status: "success",
        result: { value: 33, units: "mm", count: 0, passed: true },
      },
      {
        step: 2,
        id: "step-2",
        status: "success",
        result: { passed: true, checkOutcome: "pass" },
      },
    ],
  };
  const environment = {
    ...process.env,
    XDG_STATE_HOME: stateHome,
    FS_BATCH_SUMMARY_TRACE: trace,
  };
  const cli = spawnSync(
    process.execPath,
    [
      "-r",
      path.resolve("tests/fixtures/batch-summary-zero-dispatch.cjs"),
      path.resolve("dist/cli/index.js"),
      "coordinator",
      "batch.summary",
      "--input",
      input,
      "--json",
    ],
    { encoding: "utf8", env: environment }
  );
  assert.equal(cli.error, undefined);
  assert.equal(cli.status, 0, cli.stderr);
  assert.deepEqual(JSON.parse(cli.stdout), expected);
  assert.equal(cli.stderr, "");
  assert.deepEqual(JSON.parse(fs.readFileSync(trace, "utf8")), {
    exitCode: 0,
    externalCalls: [],
    brokerCalls: [],
    legacyImports: [],
  });
  assert.equal(fs.existsSync(path.join(stateHome, "fusion-swarm-mcp")), false);

  const textTrace = path.join(directory, "text-trace.json");
  const text = spawnSync(
    process.execPath,
    [
      "-r",
      path.resolve("tests/fixtures/batch-summary-zero-dispatch.cjs"),
      path.resolve("dist/cli/index.js"),
      "coordinator",
      "batch.summary",
      "--input",
      input,
    ],
    {
      encoding: "utf8",
      env: { ...environment, FS_BATCH_SUMMARY_TRACE: textTrace },
    }
  );
  assert.equal(text.error, undefined);
  assert.equal(text.status, 0, text.stderr);
  assert.equal(text.stderr, "");
  assert.equal(
    text.stdout,
    `Historical reported outcome; not current model validation (modelValidated=false).\nstatus=success runId="summary-fixture" reportPath=${JSON.stringify(reportPath)}\nstep=1 id="step-1" status=success result={"value":33,"units":"mm","count":0,"passed":true}\nstep=2 id="step-2" status=success result={"passed":true,"checkOutcome":"pass"}\n`
  );
  assert.deepEqual(JSON.parse(fs.readFileSync(textTrace, "utf8")), {
    exitCode: 0,
    externalCalls: [],
    brokerCalls: [],
    legacyImports: [],
  });

  const stepTrace = path.join(directory, "step-trace.json");
  const selected = spawnSync(
    process.execPath,
    [
      "-r",
      path.resolve("tests/fixtures/batch-summary-zero-dispatch.cjs"),
      path.resolve("dist/cli/index.js"),
      "coordinator",
      "batch.summary",
      "--input",
      JSON.stringify({ reportPath, step: 2 }),
      "--json",
    ],
    {
      encoding: "utf8",
      env: { ...environment, FS_BATCH_SUMMARY_TRACE: stepTrace },
    }
  );
  assert.equal(selected.error, undefined);
  assert.equal(selected.status, 0, selected.stderr);
  assert.deepEqual(JSON.parse(selected.stdout), {
    ...expected,
    steps: [expected.steps[1]],
  });

  const mcpTrace = path.join(directory, "mcp-trace.json");
  const request = JSON.stringify({
    jsonrpc: "2.0",
    id: 21,
    method: "tools/call",
    params: {
      name: "run_coordinator",
      arguments: { operationId: "batch.summary", input: { reportPath } },
    },
  });
  const mcp = spawnSync(
    process.execPath,
    [
      "-r",
      path.resolve("tests/fixtures/batch-summary-zero-dispatch.cjs"),
      path.resolve("dist/cli/index.js"),
      "mcp",
    ],
    {
      encoding: "utf8",
      env: { ...environment, FS_BATCH_SUMMARY_TRACE: mcpTrace },
      input: request + "\n",
      timeout: 10000,
    }
  );
  assert.equal(mcp.error, undefined);
  assert.equal(mcp.status, 0, mcp.stderr);
  assert.equal(mcp.stderr, "");
  const frames = mcp.stdout
    .trim()
    .split("\n")
    .map((line) => JSON.parse(line));
  assert.deepEqual(frames, [
    {
      jsonrpc: "2.0",
      id: 21,
      result: {
        content: [{ type: "text", text: JSON.stringify(expected) }],
        structuredContent: expected,
      },
    },
  ]);
  assert.deepEqual(JSON.parse(fs.readFileSync(mcpTrace, "utf8")), {
    exitCode: 0,
    externalCalls: [],
    brokerCalls: [],
    legacyImports: [],
  });
  assert.deepEqual(
    fs
      .readdirSync(reportPath)
      .sort()
      .map((name) => [
        name,
        fs.readFileSync(path.join(reportPath, name), "utf8"),
      ]),
    before
  );
  assert.equal(fs.existsSync(path.join(stateHome, "fusion-swarm-mcp")), false);
});

test("batch.summary preserves stored failure and returns a failing CLI exit code", (t) => {
  const directory = fs.mkdtempSync(
    path.join(temporaryRoot, "batch-summary-failed-")
  );
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  const reportPath = path.join(directory, "reports");
  const fixture = JSON.parse(
    fs.readFileSync(
      path.resolve("tests/fixtures/batch-summary-history/00000000.json"),
      "utf8"
    )
  ) as {
    success: boolean;
    status: string;
    steps: {
      status: string;
      error?: { message: string };
      output: { success: boolean; result: Record<string, unknown> };
    }[];
  };
  fixture.success = false;
  fixture.status = "failed";
  fixture.steps[1]!.status = "failed";
  fixture.steps[1]!.error = { message: "stored failure" };
  fixture.steps[1]!.output.success = false;
  fs.mkdirSync(reportPath);
  fs.writeFileSync(
    path.join(reportPath, "00000000.json"),
    JSON.stringify(fixture)
  );
  const trace = path.join(directory, "trace.json");
  const result = spawnSync(
    process.execPath,
    [
      "-r",
      path.resolve("tests/fixtures/batch-summary-zero-dispatch.cjs"),
      path.resolve("dist/cli/index.js"),
      "coordinator",
      "batch.summary",
      "--input",
      JSON.stringify({ reportPath }),
      "--json",
    ],
    {
      encoding: "utf8",
      env: {
        ...process.env,
        XDG_STATE_HOME: path.join(directory, "state"),
        FS_BATCH_SUMMARY_TRACE: trace,
      },
    }
  );
  assert.equal(result.error, undefined);
  assert.equal(result.status, 1);
  assert.deepEqual(JSON.parse(result.stdout), {
    operation: "batch.summary",
    historical: true,
    modelValidated: false,
    success: false,
    status: "failed",
    runId: "summary-fixture",
    reportPath,
    sequence: 0,
    steps: [
      {
        step: 1,
        id: "step-1",
        status: "success",
        result: { value: 12, units: "mm", count: 0, passed: true },
      },
      {
        step: 2,
        id: "step-2",
        status: "failed",
        result: { passed: true, checkOutcome: "pass" },
        error: { message: "stored failure" },
      },
    ],
  });
  assert.deepEqual(JSON.parse(fs.readFileSync(trace, "utf8")), {
    exitCode: 1,
    externalCalls: [],
    brokerCalls: [],
    legacyImports: [],
  });
});

test("batch.summary preserves running status and pending steps", (t) => {
  const directory = fs.mkdtempSync(
    path.join(temporaryRoot, "batch-summary-running-")
  );
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  const reportPath = path.join(directory, "reports");
  const report = JSON.parse(
    fs.readFileSync(
      path.resolve("tests/fixtures/batch-summary-history/00000000.json"),
      "utf8"
    )
  ) as {
    success: boolean;
    status: string;
    steps: { status: string; output?: unknown }[];
  };
  report.success = false;
  report.status = "running";
  report.steps[1]!.status = "pending";
  delete report.steps[1]!.output;
  fs.mkdirSync(reportPath);
  fs.writeFileSync(
    path.join(reportPath, "00000000.json"),
    JSON.stringify(report)
  );
  const trace = path.join(directory, "trace.json");
  const result = spawnSync(
    process.execPath,
    [
      "-r",
      path.resolve("tests/fixtures/batch-summary-zero-dispatch.cjs"),
      path.resolve("dist/cli/index.js"),
      "coordinator",
      "batch.summary",
      "--input",
      JSON.stringify({ reportPath }),
      "--json",
    ],
    {
      encoding: "utf8",
      env: {
        ...process.env,
        XDG_STATE_HOME: path.join(directory, "state"),
        FS_BATCH_SUMMARY_TRACE: trace,
      },
    }
  );
  assert.equal(result.error, undefined);
  assert.equal(result.status, 1);
  assert.deepEqual(JSON.parse(result.stdout), {
    operation: "batch.summary",
    historical: true,
    modelValidated: false,
    success: false,
    status: "running",
    runId: "summary-fixture",
    reportPath,
    sequence: 0,
    steps: [
      {
        step: 1,
        id: "step-1",
        status: "success",
        result: { value: 12, units: "mm", count: 0, passed: true },
      },
      { step: 2, id: "step-2", status: "pending" },
    ],
  });
  assert.deepEqual(JSON.parse(fs.readFileSync(trace, "utf8")), {
    exitCode: 1,
    externalCalls: [],
    brokerCalls: [],
    legacyImports: [],
  });
});

test("batch.summary rejects missing, incomplete, corrupt, and malformed inputs without writes", (t) => {
  const directory = fs.mkdtempSync(
    path.join(temporaryRoot, "batch-summary-invalid-")
  );
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  const stateHome = path.join(directory, "state");
  const invoke = (input: unknown, name: string) => {
    const trace = path.join(directory, `${name}.trace.json`);
    const result = spawnSync(
      process.execPath,
      [
        "-r",
        path.resolve("tests/fixtures/batch-summary-zero-dispatch.cjs"),
        path.resolve("dist/cli/index.js"),
        "coordinator",
        "batch.summary",
        "--input",
        JSON.stringify(input),
        "--json",
      ],
      {
        encoding: "utf8",
        timeout: 5000,
        env: {
          ...process.env,
          XDG_STATE_HOME: stateHome,
          FS_BATCH_SUMMARY_TRACE: trace,
        },
      }
    );
    assert.equal(result.error, undefined);
    assert.equal(result.status, 1, result.stderr);
    assert.equal(result.stdout, "");
    assert.deepEqual(JSON.parse(fs.readFileSync(trace, "utf8")), {
      exitCode: 1,
      externalCalls: [],
      brokerCalls: [],
      legacyImports: [],
    });
    return result;
  };
  const empty = path.join(directory, "empty");
  fs.mkdirSync(empty);
  fs.writeFileSync(path.join(empty, "run.lock"), "stale");
  fs.writeFileSync(path.join(empty, ".incomplete.tmp"), "{");
  const emptyBefore = fs
    .readdirSync(empty)
    .sort()
    .map((name) => [name, fs.readFileSync(path.join(empty, name), "utf8")]);
  assert.match(
    invoke({ reportPath: empty }, "empty").stderr,
    /Missing numbered/
  );
  assert.deepEqual(
    fs
      .readdirSync(empty)
      .sort()
      .map((name) => [name, fs.readFileSync(path.join(empty, name), "utf8")]),
    emptyBefore
  );
  assert.match(
    invoke({ reportPath: path.join(directory, "absent") }, "absent").stderr,
    /ENOENT/
  );

  const incomplete = path.join(directory, "incomplete");
  fs.mkdirSync(incomplete);
  fs.writeFileSync(path.join(incomplete, "00000000.json"), "not read");
  fs.writeFileSync(path.join(incomplete, "00000002.json"), "not read");
  assert.match(
    invoke({ reportPath: incomplete }, "incomplete").stderr,
    /Incomplete report history/
  );
  assert.equal(
    fs.readFileSync(path.join(incomplete, "00000000.json"), "utf8"),
    "not read"
  );
  assert.equal(
    fs.readFileSync(path.join(incomplete, "00000002.json"), "utf8"),
    "not read"
  );

  if (process.platform !== "win32") {
    const fifoReports = path.join(directory, "fifo");
    const fifoFile = path.join(fifoReports, "00000000.json");
    fs.mkdirSync(fifoReports);
    const fifo = spawnSync("mkfifo", [fifoFile], { encoding: "utf8" });
    assert.equal(fifo.error, undefined, fifo.stderr);
    assert.equal(fifo.status, 0, fifo.stderr);
    assert.match(
      invoke({ reportPath: fifoReports }, "fifo").stderr,
      /Corrupt batch report 00000000\.json: Batch report entry must be a regular file/
    );
  }

  const corrupt = path.join(directory, "corrupt");
  fs.mkdirSync(corrupt);
  const corruptFile = path.join(corrupt, "00000000.json");
  fs.writeFileSync(corruptFile, "opaque-unlabeled-fragment");
  const syntaxBefore = fs.readFileSync(corruptFile, "utf8");
  const syntaxError = invoke({ reportPath: corrupt }, "syntax");
  assert.match(
    syntaxError.stderr,
    /^Corrupt batch report 00000000\.json: Invalid JSON/
  );
  assert.doesNotMatch(syntaxError.stderr, /opaque-unlabeled-fragment/);
  assert.equal(fs.readFileSync(corruptFile, "utf8"), syntaxBefore);

  fs.writeFileSync(corruptFile, "{}");
  const schemaBefore = fs.readFileSync(corruptFile, "utf8");
  assert.match(
    invoke({ reportPath: corrupt }, "schema").stderr,
    /Corrupt batch report 00000000\.json: Invalid version-1 report schema or request\/context hash/
  );
  assert.equal(fs.readFileSync(corruptFile, "utf8"), schemaBefore);
  const invalidHash = JSON.parse(
    fs.readFileSync(
      path.resolve("tests/fixtures/batch-summary-history/00000000.json"),
      "utf8"
    )
  ) as { requestHash: string };
  invalidHash.requestHash = "not-the-report-hash";
  fs.writeFileSync(corruptFile, JSON.stringify(invalidHash));
  const hashBefore = fs.readFileSync(corruptFile, "utf8");
  assert.match(
    invoke({ reportPath: corrupt }, "hash").stderr,
    /Corrupt batch report 00000000\.json: Invalid version-1 report schema or request\/context hash/
  );
  assert.equal(fs.readFileSync(corruptFile, "utf8"), hashBefore);

  const valid = path.join(directory, "valid");
  fs.mkdirSync(valid);
  fs.copyFileSync(
    path.resolve("tests/fixtures/batch-summary-history/00000000.json"),
    path.join(valid, "00000000.json")
  );
  const validBefore = fs.readFileSync(
    path.join(valid, "00000000.json"),
    "utf8"
  );
  for (const [name, input, pattern] of [
    ["missing-input", {}, /Missing CAD inputs: reportPath/],
    ["empty-path", { reportPath: " " }, /reportPath must be a nonempty/],
    [
      "unknown-input",
      { reportPath: valid, json: true },
      /Unknown CAD inputs: json/,
    ],
    [
      "invalid-step",
      { reportPath: valid, step: 0 },
      /step must be a 1-based positive integer/,
    ],
    [
      "fractional-step",
      { reportPath: valid, step: 1.5 },
      /step must be a 1-based positive integer/,
    ],
    [
      "out-of-range",
      { reportPath: valid, step: 3 },
      /step out of range: expected 1\.\.2/,
    ],
  ] as const) {
    assert.match(invoke(input, name).stderr, pattern);
  }
  assert.equal(
    fs.readFileSync(path.join(valid, "00000000.json"), "utf8"),
    validBefore
  );
  assert.equal(fs.existsSync(path.join(stateHome, "fusion-swarm-mcp")), false);
});
