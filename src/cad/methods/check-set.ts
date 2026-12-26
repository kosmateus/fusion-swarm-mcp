import type { JsonValue } from "../../contracts";
import type { CadMethodBuildInput, CadMethodModule } from "../types";
import {
  cadDocumentPinDefinitions,
  cadDocumentPinPlan,
  cadDocumentPinSources,
  cadDocumentPinTypingSources,
} from "./shared/document";

const filename = "src/cad/methods/check-set.py";
const knownKinds = ["scalar", "vector", "count", "boolean"] as const;
type PredicateKind = (typeof knownKinds)[number];

const isRecord = (
  value: JsonValue
): value is { readonly [key: string]: JsonValue } =>
  value !== null && typeof value === "object" && !Array.isArray(value);

interface CheckSetPlan {
  readonly kinds: readonly PredicateKind[];
  readonly recognizedKinds: readonly PredicateKind[];
  readonly hasDependencies: boolean;
  readonly hasSource: boolean;
  readonly hasApproval: boolean;
}

const checkSetPlan = (data: JsonValue): CheckSetPlan => {
  if (!isRecord(data))
    throw new Error("check.set accepts only schemaVersion, checks and frame");
  const unsupported = Object.keys(data)
    .filter((key) => !["schemaVersion", "checks", "frame"].includes(key))
    .sort();
  if (unsupported.length)
    throw new Error(
      `Missing inputs: []; unsupported inputs: [${unsupported
        .map((key) => `'${key}'`)
        .join(", ")}]`
    );
  if (Object.hasOwn(data, "schemaVersion") && data["schemaVersion"] !== 1)
    throw new Error("check.set requires schemaVersion 1");
  const checks = data["checks"];
  if (!Array.isArray(checks) || checks.length === 0)
    throw new Error("checks must be a nonempty array");

  const kinds = new Set<PredicateKind>();
  const recognizedKinds = new Set<PredicateKind>();
  const statuses = new Map<string, "error" | "missing" | "skipped" | "maybe">();
  let hasDependencies = false;
  let hasSource = false;
  let hasApproval = false;
  for (const [index, value] of checks.entries()) {
    if (!isRecord(value)) throw new Error(`check ${index} must be an object`);
    const itemId = value["id"];
    if (typeof itemId !== "string" || !itemId)
      throw new Error(`check ${index} requires an id`);
    if (
      Object.hasOwn(value, "externalResult") &&
      value["externalResult"] !== null
    )
      throw new Error(
        "check.set externalResult has no pinned runtime consumer; refusing to discard a possibly hidden query"
      );
    const hasDependsOn = Object.hasOwn(value, "dependsOn");
    const dependencies = hasDependsOn ? value["dependsOn"] : [];
    if (!Array.isArray(dependencies))
      throw new Error(`check '${itemId}' dependsOn must be an array`);
    hasDependencies ||= dependencies.length > 0;
    let definitelySkipped = false;
    for (const dependency of dependencies) {
      if (typeof dependency !== "string" || !statuses.has(dependency))
        throw new Error(
          `check '${itemId}' depends on unknown check '${String(dependency)}'`
        );
      if (
        statuses.get(dependency) === "error" ||
        statuses.get(dependency) === "skipped"
      ) {
        definitelySkipped = true;
        break;
      }
    }
    if (definitelySkipped) {
      statuses.set(itemId, "skipped");
      continue;
    }

    const predicate = value["predicate"];
    if (predicate === undefined || !isRecord(predicate)) {
      statuses.set(itemId, "error");
      continue;
    }
    const kind = predicate["kind"];
    if (kind === "scalar" && Object.hasOwn(predicate, "measurement"))
      throw new Error(
        "check.set scalar measurement requires the missing check engine seam at legacy _evaluate_predicate -> ctx.call('check'); no exact child closure is registered"
      );
    if (
      typeof kind !== "string" ||
      !knownKinds.includes(kind as PredicateKind)
    ) {
      statuses.set(itemId, "error");
      continue;
    }
    recognizedKinds.add(kind as PredicateKind);
    const hasValue =
      kind === "scalar"
        ? Object.hasOwn(predicate, "actual") ||
          Object.hasOwn(predicate, "measurement")
        : Object.hasOwn(predicate, "actual");
    if (!hasValue) {
      statuses.set(itemId, "missing");
      continue;
    }
    kinds.add(kind as PredicateKind);
    const expected = Object.hasOwn(predicate, "expected");
    if (expected) {
      hasSource ||= value["source"] !== undefined && value["source"] !== null;
      hasApproval ||=
        value["supplierApproval"] !== undefined &&
        value["supplierApproval"] !== null;
    }
    statuses.set(itemId, expected ? "maybe" : "error");
  }
  return {
    kinds: [...kinds],
    recognizedKinds: [...recognizedKinds],
    hasDependencies,
    hasSource,
    hasApproval,
  };
};

const documentPinPlan = (document: CadMethodBuildInput["document"]) =>
  cadDocumentPinPlan(document, {
    narrowNameCID: true,
    knownPinDictionary: true,
  });

const evaluatorSymbol: Readonly<Record<PredicateKind, string>> = {
  scalar: "_check_set_scalar",
  vector: "_check_set_vector",
  count: "_check_set_count",
  boolean: "_check_set_boolean",
};

const renderCheckSetHandler = (plan: CheckSetPlan): string => {
  const parameters = [
    "data: dict[str, object]",
    "document_name: str",
    ...(plan.kinds.length
      ? [
          'evaluators: "dict[str, _CheckSetCallable[[dict[str, object]], dict[str, object]]]"',
        ]
      : []),
    ...(plan.kinds.length
      ? ["required_value_fields: dict[str, list[str]]"]
      : []),
  ];
  const dependency = plan.hasDependencies
    ? [
        "        skip_reason = _check_set_dependency_gate(spec, statuses)",
        "        if skip_reason is not None:",
        '            statuses[item_id] = "skipped"',
        "            items.append(",
        '                {"id": item_id, "status": "skipped", "outcome": "notEvaluated", "reason": skip_reason}',
        "            )",
        '            outcomes.append("notEvaluated")',
        "            continue",
      ].join("\n")
    : "";
  const invalid = [
    '            outcome = "error"',
    '            reason = "invalid predicate"',
  ].join("\n");
  const invalid16 = invalid
    .split("\n")
    .map((line) => `    ${line}`)
    .join("\n");
  const missing = [
    '                outcome = "missing"',
    '                reason = "no actual value or measurement declared"',
  ].join("\n");
  const evaluation =
    plan.kinds.length > 0
      ? [
          "            if not isinstance(kind, str) or kind not in required_value_fields:",
          invalid16,
          "            elif not any(field in predicate for field in required_value_fields[kind]):",
          missing,
          "            else:",
          "                evaluator = evaluators.get(kind)",
          "                if evaluator is None:",
          ...invalid16.split("\n").map((line) => `    ${line}`),
          "                else:",
          "                    try:",
          "                        evaluated = evaluator(predicate)",
          "                    except Exception as error:",
          '                        outcome = "error"',
          "                        evaluated = {}",
          '                        reason = type(error).__name__ + ": " + str(error)',
          "                    else:",
          '                        outcome = "pass" if evaluated["passed"] else "fail"',
          '                        reason = ""',
        ].join("\n")
      : plan.recognizedKinds.length > 0
        ? [
            `            if isinstance(kind, str) and kind in ${JSON.stringify(plan.recognizedKinds)}:`,
            ...missing.split("\n"),
            "            else:",
            ...invalid16.split("\n"),
          ].join("\n")
        : invalid;
  const statusAssignments = plan.hasDependencies
    ? "            statuses[item_id] = outcome\n"
    : "";
  const rowEffect =
    plan.hasSource && plan.hasApproval
      ? "_check_set_source_approval_effect"
      : plan.hasSource
        ? "_check_set_source_effect"
        : plan.hasApproval
          ? "_check_set_approval_effect"
          : undefined;
  const rowPreparation = rowEffect
    ? `        outcome, fields = ${rowEffect}(spec, outcome)\n`
    : "";
  const rowFields = rowEffect ? "        row.update(fields)\n" : "";
  const statusesSetup = plan.hasDependencies
    ? "\n    statuses: dict[str, str] = {}"
    : "";
  return [
    `def _check_set(${parameters.join(", ")}) -> dict[str, object]:`,
    '    if data.get("schemaVersion", 1) != 1:',
    '        raise ValueError("check.set requires schemaVersion 1")',
    '    checks = data.get("checks")',
    "    if not isinstance(checks, list) or not checks:",
    '        raise ValueError("checks must be a nonempty array")',
    "    checks = _check_set_cast(list[object], checks)",
    "    items: list[dict[str, object]] = []",
    "    outcomes: list[str] = []" + statusesSetup,
    "    for index, value in enumerate(checks):",
    "        if not isinstance(value, dict):",
    '            raise ValueError("check %d must be an object" % index)',
    "        spec = _check_set_cast(dict[str, object], value)",
    '        item_id = spec.get("id")',
    "        if not isinstance(item_id, str) or not item_id:",
    '            raise ValueError("check %d requires an id" % index)',
    ...(dependency ? [dependency] : []),
    "        evaluated: dict[str, object] = {}",
    '        predicate = spec.get("predicate")',
    "        if not isinstance(predicate, dict):",
    ...invalid.split("\n"),
    "        else:",
    "            predicate = _check_set_cast(dict[str, object], predicate)",
    '            kind = predicate.get("kind")',
    evaluation,
    '        if outcome in ("error", "missing"):',
    statusAssignments,
    '            items.append({"id": item_id, "status": outcome, "outcome": outcome, "reason": reason})',
    "            outcomes.append(outcome)",
    "            continue",
    rowPreparation,
    statusAssignments,
    '        row = {"id": item_id, "status": outcome, "outcome": outcome, **evaluated}',
    rowFields,
    "        items.append(row)",
    "        outcomes.append(outcome)",
    '    check_passed = all(outcome == "pass" for outcome in outcomes)',
    '    execution_succeeded = all(outcome != "error" for outcome in outcomes)',
    "    if check_passed:",
    '        status = "pass"',
    '    elif any(outcome == "error" for outcome in outcomes):',
    '        status = "blocked"',
    '    elif any(outcome == "fail" for outcome in outcomes):',
    '        status = "fail"',
    "    else:",
    '        status = "unknown"',
    "    result: dict[str, object] = {",
    '        "schemaVersion": 1,',
    '        "operation": "check.set",',
    '        "documentIdentity": {"name": document_name},',
    '        "units": {"length": "cm", "angle": "deg"},',
    '        "frame": {"space": "component"},',
    '        "associativity": "snapshot",',
    '        "warnings": [],',
    '        "method": "GM37 check/evidence evaluation",',
    '        "limitations": [',
    '            "Declared check and evidence metadata; no files are written and no model acceptance is certified.",',
    '            "A failed test, an execution error, missing data and stale evidence are distinct outcomes and never collapse into one another.",',
    '            "A source document marked valid:true or CHECKED_DOCUMENT is not model acceptance.",',
    '            "An empty required checklist is an error, never a pass.",',
    "        ],",
    '        "provenance": {"requirement": "GM37", "source": "docs/CHECKS.md"},',
    '        "affected": [],',
    '        "items": items,',
    '        "checkPassed": check_passed,',
    '        "executionSucceeded": execution_succeeded,',
    '        "itemCount": len(items),',
    '        "passCount": sum(1 for outcome in outcomes if outcome == "pass"),',
    '        "failCount": sum(1 for outcome in outcomes if outcome == "fail"),',
    '        "errorCount": sum(1 for outcome in outcomes if outcome == "error"),',
    '        "staleCount": sum(1 for outcome in outcomes if outcome == "stale"),',
    '        "missingCount": sum(1 for outcome in outcomes if outcome == "missing"),',
    '        "skippedCount": sum(1 for outcome in outcomes if outcome in ("skipped", "notEvaluated")),',
    '        "executionSucceededIsNotCheckPassed": True,',
    '        "status": status,',
    '        "success": status in ("pass", "unknown"),',
    "    }",
    '    if status == "pass":',
    '        result["passed"] = True',
    '    elif status in ("fail", "blocked"):',
    '        result["passed"] = False',
    "    return result",
  ]
    .filter((line) => line !== "")
    .join("\n");
};

const definitions = [
  ...cadDocumentPinDefinitions,
  {
    symbol: "_check_set_require_expected",
    sourceId: "check.set.require-expected",
    dependencies: [],
  },
  {
    symbol: "_check_set_cast",
    sourceId: "check.set.cast",
    dependencies: [],
  },
  {
    symbol: "_check_set_compare_scalar",
    sourceId: "check.set.compare-scalar",
    dependencies: [{ symbol: "_check_set_cast" }],
  },
  {
    symbol: "_check_set_scalar",
    sourceId: "check.set.scalar",
    dependencies: [
      { symbol: "_check_set_require_expected" },
      { symbol: "_check_set_compare_scalar" },
    ],
  },
  {
    symbol: "_check_set_vector",
    sourceId: "check.set.vector",
    dependencies: [
      { symbol: "_check_set_require_expected" },
      { symbol: "_check_set_cast" },
    ],
  },
  {
    symbol: "_check_set_count",
    sourceId: "check.set.count",
    dependencies: [
      { symbol: "_check_set_require_expected" },
      { symbol: "_check_set_compare_scalar" },
    ],
  },
  {
    symbol: "_check_set_boolean",
    sourceId: "check.set.boolean",
    dependencies: [{ symbol: "_check_set_require_expected" }],
  },
  {
    symbol: "_check_set_dependency_gate",
    sourceId: "check.set.dependencies",
    dependencies: [{ symbol: "_check_set_cast" }],
  },
  {
    symbol: "_check_set_source_effect",
    sourceId: "check.set.source",
    dependencies: [],
  },
  {
    symbol: "_check_set_approval_effect",
    sourceId: "check.set.approval",
    dependencies: [{ symbol: "_check_set_cast" }],
  },
  {
    symbol: "_check_set_source_approval_effect",
    sourceId: "check.set.source-approval",
    dependencies: [
      { symbol: "_check_set_source_effect" },
      { symbol: "_check_set_approval_effect" },
    ],
  },
] as const;

const sources = [
  ...cadDocumentPinSources,
  {
    id: "check.set.require-expected",
    filename,
    symbol: "_check_set_require_expected",
  },
  {
    id: "check.set.cast",
    filename,
    symbol: "_check_set_cast",
    importName: "typing.cast",
  },
  {
    id: "check.set.compare-scalar",
    filename,
    symbol: "_check_set_compare_scalar",
  },
  {
    id: "check.set.scalar",
    filename,
    symbol: "_check_set_scalar",
  },
  {
    id: "check.set.vector",
    filename,
    symbol: "_check_set_vector",
  },
  {
    id: "check.set.count",
    filename,
    symbol: "_check_set_count",
  },
  {
    id: "check.set.boolean",
    filename,
    symbol: "_check_set_boolean",
  },
  {
    id: "check.set.dependencies",
    filename,
    symbol: "_check_set_dependency_gate",
  },
  {
    id: "check.set.source",
    filename,
    symbol: "_check_set_source_effect",
  },
  {
    id: "check.set.approval",
    filename,
    symbol: "_check_set_approval_effect",
  },
  {
    id: "check.set.source-approval",
    filename,
    symbol: "_check_set_source_approval_effect",
  },
] as const;

const roots = (input: CadMethodBuildInput): readonly string[] => {
  const plan = checkSetPlan(input.data);
  const document = documentPinPlan(input.document);
  const selected = ["_check_set_cast"];
  for (const kind of plan.kinds) selected.push(evaluatorSymbol[kind]);
  if (plan.hasDependencies) selected.push("_check_set_dependency_gate");
  if (plan.hasSource && plan.hasApproval)
    selected.push("_check_set_source_approval_effect");
  else if (plan.hasSource) selected.push("_check_set_source_effect");
  else if (plan.hasApproval) selected.push("_check_set_approval_effect");
  return [...selected, ...document.roots];
};

const buildWrapper = ({ data, document }: CadMethodBuildInput): string => {
  const plan = checkSetPlan(data);
  const pinPlan = documentPinPlan(document);
  const pinLiteral = JSON.stringify(document);
  const dataLiteral = JSON.stringify(JSON.stringify(data));
  if (!pinLiteral || !dataLiteral)
    throw new Error("check.set requires JSON data and an exact document pin");
  const narrowNameCID = pinPlan.conditions.documentPinNarrowNameCID;
  const selectionLines = pinPlan.selectionLines({
    pin: narrowNameCID ? pinLiteral : "pin",
  });
  const evaluators = `{${plan.kinds
    .map((kind) => `${JSON.stringify(kind)}: ${evaluatorSymbol[kind]}`)
    .join(", ")}}`;
  const requiredValueFields = `{${plan.recognizedKinds
    .map((kind) => `${JSON.stringify(kind)}: ["actual"]`)
    .join(", ")}}`;
  return [
    "import adsk.core",
    "import json",
    "app = adsk.core.Application.get()",
    ...(narrowNameCID ? [] : [`pin: dict[str, object] = ${pinLiteral}`]),
    ...selectionLines,
    ...(plan.kinds.length ? [""] : []),
    renderCheckSetHandler(plan),
    `data = _check_set_cast(dict[str, object], json.loads(${dataLiteral}))`,
    `print(json.dumps(_check_set(data, doc.name${plan.kinds.length ? `, ${evaluators}, ${requiredValueFields}` : ""}), allow_nan=False))`,
    "",
  ].join("\n");
};

export const cadMethod: CadMethodModule = {
  operation: "check.set",
  resultMode: "none",
  activateDocument: false,
  roots,
  conditions: (input) => documentPinPlan(input.document).conditions,
  definitions,
  sources,
  typingSources: [
    ...cadDocumentPinTypingSources,
    {
      id: "check.set.type.callable",
      filename,
      symbol: "_CheckSetCallable",
      importName: "collections.abc.Callable",
      guard: "_CHECK_SET_TYPE_CHECKING",
      typeOnly: true,
    },
  ],
  buildWrapper,
};
