import { decodeCoordinatorJsonValue } from "../../contracts";
import type { JsonValue } from "../../contracts";
import { expandDefinition } from "../batch-validation/definition";
import { canonical, clone, record } from "../batch-validation/json";

type Dict = Record<string, unknown>;

export interface BatchSummaryFilePort {
  resolve(reportPath: string): string;
  readdir(reportPath: string): Promise<readonly string[]>;
  readFile(reportPath: string, name: string): Promise<string>;
}

export type BatchSummaryDigest = (text: string) => string;

const failures = [
  "fail",
  "failed",
  "blocked",
  "unknown",
  "unsupported",
  "missing",
  "stale",
  "unavailable",
];

const statusAliases: Readonly<Record<string, string>> = {
  pass: "pass",
  fail: "fail",
  failed: "fail",
  error: "fail",
  partial: "partial",
  sampled: "partial",
  unknown: "unknown",
  unresolved: "unknown",
  not_checked: "unknown",
  notchecked: "unknown",
  not_evaluated: "unknown",
  notevaluated: "unknown",
  unsupported: "unsupported",
  missing: "missing",
  stale: "stale",
  blocked: "blocked",
  unavailable: "unavailable",
};

const unresolvedStatuses = [
  "blocked",
  "unsupported",
  "missing",
  "stale",
  "unknown",
  "partial",
  "unavailable",
];

const object = (value: unknown): Dict | null => (record(value) ? value : null);

const classifyEvidence = (value: unknown): string => {
  const evidence = object(value);
  if (!evidence) return "not_checked";

  const statusFields = ["status", "evidenceStatus", "checkOutcome"];
  const qualityFields = ["precision", "coverage"];
  const suppliedStatuses = [...statusFields, ...qualityFields]
    .filter((key) => Object.hasOwn(evidence, key))
    .flatMap((key) => {
      const raw = evidence[key];
      if (key === "coverage" && object(raw)) return [];
      if (typeof raw !== "string") return ["unknown"];
      const normalized = raw.toLowerCase();
      const mapped = Object.hasOwn(statusAliases, normalized)
        ? statusAliases[normalized]
        : undefined;
      if (mapped) return [mapped];
      return ["evidenceStatus", "checkOutcome"].includes(key)
        ? ["unknown"]
        : [];
    });

  const failed =
    evidence["passed"] === false ||
    evidence["sampledPassed"] === false ||
    evidence["checkOutcome"] === "fail" ||
    evidence["failed"] === true ||
    (evidence["restored"] === false &&
      evidence["leftRequestedState"] !== true &&
      evidence["status"] !== "pass");
  if (failed || suppliedStatuses.includes("fail")) return "fail";
  if (evidence["unsupported"] === true || evidence["supported"] === false)
    return "unsupported";
  if (
    [
      "status",
      "evidenceStatus",
      "checkOutcome",
      "precision",
      "coverage",
      "passed",
      "sampledPassed",
    ].some((key) => Object.hasOwn(evidence, key) && evidence[key] === null)
  )
    return "unknown";

  for (const status of unresolvedStatuses)
    if (suppliedStatuses.includes(status)) return status;
  if (evidence["sampledPassed"] === true) return "partial";
  if (
    evidence["passed"] === true ||
    evidence["checkOutcome"] === "pass" ||
    suppliedStatuses.includes("pass")
  )
    return "pass";
  if (
    statusFields.some((key) => Object.hasOwn(evidence, key)) ||
    ["passed", "sampledPassed"].some((key) => Object.hasOwn(evidence, key))
  )
    return "unknown";
  return "not_checked";
};

const acceptedPendingDocumentSave = (value: Dict): boolean => {
  if (value["operation"] !== "document.save_as" || value["success"] !== true)
    return false;
  if (
    (value["status"] !== undefined && value["status"] !== "pending") ||
    value["error"] !== undefined
  )
    return false;
  const result = object(value["result"]);
  if (!result) return false;
  const current = object(result["current"]);
  const target = object(result["target"]);
  if (!current || !target) return false;
  return !!(
    result["accepted"] === true &&
    result["pending"] === true &&
    result["status"] === "pending" &&
    result["targetObserved"] === true &&
    current["saved"] === true &&
    current["modified"] === false &&
    current["isComplete"] === false &&
    ["creationId", "fileId", "fileName", "projectId", "folderId"].every(
      (key) => typeof current[key] === "string" && current[key]
    ) &&
    target["name"] === current["fileName"] &&
    target["projectId"] === current["projectId"] &&
    target["folderId"] === current["folderId"]
  );
};

const passedParameterTestV2 = (output: Dict, result: Dict): boolean => {
  const coverage = object(result["coverage"]);
  const cases = result["cases"];
  if (
    output["success"] !== true ||
    result["version"] !== 2 ||
    result["status"] !== "pass" ||
    result["passed"] !== true ||
    result["primaryError"] !== null ||
    !Array.isArray(result["restoreErrors"]) ||
    result["restoreErrors"].length !== 0 ||
    result["restored"] !== true ||
    result["budgetExhausted"] !== false ||
    !coverage ||
    !Array.isArray(cases) ||
    cases.length === 0 ||
    !Number.isInteger(coverage["required"]) ||
    coverage["required"] !== cases.length ||
    coverage["completed"] !== cases.length ||
    coverage["skipped"] !== 0
  )
    return false;

  const caseIds = new Set<string>();
  return cases.every((item) => {
    const testCase = object(item);
    if (
      !testCase ||
      typeof testCase["id"] !== "string" ||
      !testCase["id"].trim() ||
      caseIds.has(testCase["id"]) ||
      testCase["status"] !== "pass" ||
      testCase["passed"] !== true ||
      testCase["primaryError"] !== null ||
      !Array.isArray(testCase["restoreErrors"]) ||
      testCase["restoreErrors"].length !== 0 ||
      testCase["restored"] !== true ||
      testCase["healthPassed"] !== true ||
      !Array.isArray(testCase["health"]) ||
      !Array.isArray(testCase["restoredHealth"]) ||
      !Array.isArray(testCase["checks"]) ||
      (testCase["callbackPassed"] !== undefined &&
        testCase["callbackPassed"] !== true) ||
      (testCase["restoredCallbackPassed"] !== undefined &&
        testCase["restoredCallbackPassed"] !== true)
    )
      return false;
    caseIds.add(testCase["id"]);
    return testCase["checks"].every((check) => {
      const value = object(check);
      return value?.["passed"] === true && value["status"] === "pass";
    });
  });
};

const failedOutcome = (output: unknown, operation: unknown): boolean => {
  const value = object(output);
  if (!value || typeof operation !== "string") return true;
  if (value && "version" in value) {
    const validation = object(value["validation"]);
    if (
      value["version"] !== 1 ||
      !validation ||
      typeof value["acceptance"] !== "string" ||
      !["accepted", "unknown"].includes(value["acceptance"]) ||
      typeof value["executionOutcome"] !== "string" ||
      !["not_started", "active", "succeeded"].includes(
        value["executionOutcome"]
      ) ||
      typeof validation["status"] !== "string" ||
      !["not_checked", "pass", "partial"].includes(validation["status"])
    )
      return true;
  }
  if (operation === "parameter.test") {
    const result = object(value["result"]);
    if (result && "version" in result)
      if (!passedParameterTestV2(value, result)) return true;
  }
  if (value && acceptedPendingDocumentSave(value)) return false;
  if (
    !value ||
    value["success"] === false ||
    failures.includes(String(value["status"]))
  )
    return true;
  const evidence = object(value["result"]);
  return !!(evidence && failures.includes(classifyEvidence(evidence)));
};

const formatJsonError = (error: unknown): string => {
  const message = error instanceof Error ? error.message : String(error);
  const location = message.match(
    / at position (\d+)(?: \(line (\d+) column (\d+)\))?$/
  );
  if (location)
    return (
      `Invalid JSON at position ${location[1]}` +
      (location[2] ? ` (line ${location[2]} column ${location[3]})` : "")
    );
  const line = message.match(/(?: at | \()line (\d+) column (\d+)\)?$/);
  return "Invalid JSON" + (line ? ` (line ${line[1]} column ${line[2]})` : "");
};

const validVersionedOutcome = (value: Dict): boolean => {
  if (!("version" in value)) return true;
  const validation = object(value["validation"]);
  return (
    value["version"] === 1 &&
    !!validation &&
    typeof value["acceptance"] === "string" &&
    ["accepted", "rejected", "unknown"].includes(value["acceptance"]) &&
    typeof value["executionOutcome"] === "string" &&
    [
      "not_started",
      "active",
      "partial",
      "succeeded",
      "failed",
      "unknown",
    ].includes(value["executionOutcome"]) &&
    typeof validation["status"] === "string" &&
    [
      "not_checked",
      "pass",
      "fail",
      "partial",
      "unknown",
      "unsupported",
      "missing",
      "stale",
      "blocked",
      "unavailable",
    ].includes(validation["status"])
  );
};

const expectedFailure = (output: unknown): boolean => {
  const value = object(output);
  if (!value || !validVersionedOutcome(value)) return false;
  const result = object(value["result"]);
  if (
    value["restored"] === false ||
    value["rollbackVerified"] === false ||
    result?.["restored"] === false
  )
    return false;
  return (value["status"] ?? result?.["status"]) === "fail";
};

const validateBatchReport = (
  value: unknown,
  count: number,
  digest: BatchSummaryDigest
): Dict => {
  const expanded =
    record(value) && record(value["request"])
      ? expandDefinition(value["request"])["operations"]
      : null;
  const steps =
    record(value) && Array.isArray(value["steps"]) ? value["steps"] : [];
  const errorStep = record(value) ? value["errorStep"] : undefined;
  const invalidErrorStep =
    errorStep !== undefined &&
    errorStep !== null &&
    (typeof errorStep !== "string" ||
      !steps.some((step) => record(step) && step["id"] === errorStep));
  const failedStepIndex = steps.findIndex(
    (step) =>
      record(step) &&
      (step["status"] === "failed" ||
        (typeof errorStep === "string" && step["id"] === errorStep))
  );
  if (
    !record(value) ||
    ![1, 2].some((version) => version === value["version"]) ||
    value["operation"] !== "batch.run" ||
    typeof value["success"] !== "boolean" ||
    !["running", "success", "failed", "unknown"].some(
      (status) => status === value["status"]
    ) ||
    typeof value["runId"] !== "string" ||
    !value["runId"] ||
    value["sequence"] !== count - 1 ||
    !record(value["request"]) ||
    value["runId"] !== value["request"]["runId"] ||
    invalidErrorStep ||
    !record(value["context"]) ||
    digest(
      canonical({ request: value["request"], context: value["context"] })
    ) !== value["requestHash"] ||
    !Array.isArray(value["steps"]) ||
    !value["steps"].length ||
    !Array.isArray(expanded) ||
    value["steps"].length !== expanded.length ||
    value["steps"].some((step: unknown, index: number) => {
      const storedStep = record(step) ? step : null;
      const output =
        storedStep && record(storedStep["output"])
          ? storedStep["output"]
          : null;
      const requestStep = record(expanded[index]) ? expanded[index] : null;
      const requestOperation = requestStep?.["operation"];
      const requestExpectFail = requestStep?.["expectFail"];
      const requestExpectsFail = requestStep?.["expectFail"] === true;
      return (
        !storedStep ||
        !requestStep ||
        typeof storedStep["id"] !== "string" ||
        storedStep["id"] !== expanded[index]?.id ||
        typeof storedStep["operation"] !== "string" ||
        !storedStep["operation"] ||
        typeof requestOperation !== "string" ||
        !requestOperation ||
        storedStep["operation"] !== requestOperation ||
        (requestExpectFail !== undefined &&
          typeof requestExpectFail !== "boolean") ||
        (storedStep["expectFail"] !== undefined &&
          typeof storedStep["expectFail"] !== "boolean") ||
        (storedStep["expectFail"] !== undefined &&
          (storedStep["expectFail"] === true) !== requestExpectsFail) ||
        (value["version"] === 1 &&
          requestExpectsFail &&
          storedStep["expectFail"] !== true) ||
        !["pending", "running", "success", "failed", "unknown", "skipped"].some(
          (status) => status === storedStep["status"]
        ) ||
        (storedStep["error"] !== undefined &&
          (!record(storedStep["error"]) ||
            typeof storedStep["error"]["message"] !== "string")) ||
        (!!output &&
          output["operation"] !== undefined &&
          output["operation"] !== storedStep["operation"])
      );
    }) ||
    value["success"] !== (value["status"] === "success") ||
    value["steps"].some((step: Dict, index: number) => {
      if (step["status"] !== "success") return value["success"] === true;
      const atomicRollbackOmission =
        value["version"] === 2 &&
        value["status"] === "failed" &&
        value["outcome"] === "aborted" &&
        record(value["atomic"]) &&
        value["atomic"]["effective"] === true &&
        !Object.hasOwn(step, "output") &&
        (failedStepIndex === -1 || index < failedStepIndex) &&
        (step["mutationStatus"] === "rolled_back" ||
          step["mutationStatus"] === "unknown");
      if (atomicRollbackOmission) return false;
      const expectsFail =
        record(expanded[index]) && expanded[index]["expectFail"] === true;
      const output = record(step["output"]) ? step["output"] : null;
      const rollbackUnsafe =
        expectsFail &&
        !!output &&
        (output["restored"] === false ||
          output["rollbackVerified"] === false ||
          object(output["result"])?.["restored"] === false);
      return (
        rollbackUnsafe ||
        (!(expectsFail && expectedFailure(output)) &&
          (!output ||
            output["success"] !== true ||
            failedOutcome(output, step["operation"])))
      );
    })
  )
    throw new Error("Invalid version-1 report schema or request/context hash");
  return value;
};

const smallResult = (output: unknown): Dict => {
  const result = record(output) ? output["result"] : undefined;
  if (!record(result)) return {};
  return Object.fromEntries(
    [
      "value",
      "units",
      "count",
      "healthy",
      "healthState",
      "passed",
      "sampledPassed",
      "checkOutcome",
    ]
      .filter(
        (key) =>
          Object.hasOwn(result, key) &&
          (result[key] === null ||
            typeof result[key] === "number" ||
            typeof result[key] === "boolean" ||
            (typeof result[key] === "string" && result[key].length <= 256))
      )
      .map((key) => [key, result[key]])
  );
};

const summarizeBatchReport = (report: Dict, reportPath: string) => {
  const steps = report["steps"] as Dict[];
  return {
    operation: "batch.summary",
    historical: true,
    modelValidated: false,
    success: report["success"],
    status: report["status"],
    runId: report["runId"],
    reportPath,
    sequence: report["sequence"],
    ...(report["error"] ? { error: clone(report["error"]) } : {}),
    steps: steps.map((step, index) => {
      const result = smallResult(step["output"]);
      return {
        step: index + 1,
        id: step["id"],
        status: step["status"],
        ...(Object.keys(result).length ? { result } : {}),
        ...(step["expectFail"] ? { expectFail: true } : {}),
        ...(step["error"] ? { error: clone(step["error"]) } : {}),
      };
    }),
  };
};

export const executeBatchSummary = async (
  input: unknown,
  files: BatchSummaryFilePort,
  digest: BatchSummaryDigest
): Promise<JsonValue> => {
  if (!record(input)) throw new Error("CAD data must be an object");
  if (!Object.hasOwn(input, "reportPath"))
    throw new Error("Missing CAD inputs: reportPath");
  const unknown = Object.keys(input).filter(
    (key) => !["reportPath", "step"].includes(key)
  );
  if (unknown.length)
    throw new Error("Unknown CAD inputs: " + unknown.join(", "));
  if (typeof input["reportPath"] !== "string" || !input["reportPath"].trim())
    throw new Error("reportPath must be a nonempty directory path");
  const step = input["step"];
  if (
    step !== undefined &&
    (typeof step !== "number" || !Number.isSafeInteger(step) || step < 1)
  )
    throw new Error("step must be a 1-based positive integer");

  const reportPath = files.resolve(input["reportPath"]);
  const numberedFiles = (await files.readdir(reportPath))
    .filter((name) => /^\d{8}\.json$/.test(name))
    .sort();
  if (!numberedFiles.length) throw new Error("Missing numbered batch report");
  if (
    numberedFiles.some(
      (name, index) => name !== `${String(index).padStart(8, "0")}.json`
    )
  )
    throw new Error("Incomplete report history; operator inspection required");

  const latest = numberedFiles.at(-1)!;
  let report: Dict;
  try {
    report = validateBatchReport(
      JSON.parse(await files.readFile(reportPath, latest)) as unknown,
      numberedFiles.length,
      digest
    );
  } catch (error) {
    throw new Error(
      `Corrupt batch report ${latest}: ${error instanceof SyntaxError ? formatJsonError(error) : error instanceof Error ? error.message : String(error)}`,
      { cause: error }
    );
  }

  const summary = summarizeBatchReport(report, reportPath);
  if (step !== undefined) {
    if (step > summary.steps.length)
      throw new Error(`step out of range: expected 1..${summary.steps.length}`);
    summary.steps = [summary.steps[step - 1]!];
  }
  return decodeCoordinatorJsonValue(summary);
};

export const formatBatchSummary = (report: JsonValue): string => {
  const summary = object(report) ?? {};
  const text = (value: unknown): string => JSON.stringify(value ?? null);
  const steps = (summary["steps"] || []) as Dict[];
  return (
    [
      "Historical reported outcome; not current model validation (modelValidated=false).",
      `status=${String(summary["status"] || (summary["success"] ? "input-validated-only" : "failed"))} runId=${text(summary["runId"])} reportPath=${text(summary["reportPath"])}`,
      ...(summary["error"] ? [`error=${text(summary["error"])}`] : []),
      ...steps.map(
        (step) =>
          `step=${String(step["step"])} id=${text(step["id"])} status=${String(step["status"])}${step["result"] ? ` result=${text(step["result"])}` : ""}${step["error"] ? ` error=${text(step["error"])}` : ""}`
      ),
    ].join("\n") + "\n"
  );
};
