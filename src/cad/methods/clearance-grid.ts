import type { JsonValue } from "../../contracts";
import type {
  CadMethodBuildInput,
  CadMethodModule,
  CadSourceDefinition,
  CadSourceReference,
} from "../types";
import {
  cadDocumentDefinitions,
  cadDocumentSources,
  cadDocumentTypingSources,
} from "./shared/document";
import {
  cadEntityContextDefinitions,
  cadEntityContextMethodProjection,
  cadEntityContextSources,
} from "./shared/entity-context";
import {
  cadJointMotionDefinitions,
  cadJointMotionSources,
  cadJointMotionTypingSources,
} from "./shared/joint-motion";

const filename = "src/cad/methods/clearance-grid.py";
const typingFilename = "src/cad/methods/clearance-grid.types.py";
const sourceId = (symbol: string) => `clearance.grid.${symbol}`;

type JsonObject = { readonly [key: string]: JsonValue };
type Pair = {
  readonly id: string;
  readonly a: JsonValue;
  readonly b: JsonValue;
};
type GridAxis = {
  readonly joint: JsonValue;
  readonly dof: "rotation" | "slide";
  readonly start: JsonValue;
  readonly end: JsonValue;
  readonly unit: "rad" | "cm";
};
type GridPlan = {
  readonly data: JsonObject;
  readonly pairs: readonly Pair[];
  readonly instances: readonly JsonValue[] | undefined;
  readonly expected: Readonly<Record<string, JsonObject>>;
  readonly axes: readonly GridAxis[];
  readonly samples: number;
  readonly configCount: bigint;
  readonly maxChecks: number | undefined;
  readonly broadPhase: boolean;
  readonly namesUsed: boolean;
  readonly scopedOrPathReferences: boolean;
  readonly earlyBroadPhaseRejection: boolean;
  readonly staticBudgetExceeded: boolean;
  readonly measures: boolean;
};

const isRecord = (value: unknown): value is JsonObject =>
  value !== null && typeof value === "object" && !Array.isArray(value);

const requireRecord = (value: unknown, message: string): JsonObject => {
  if (!isRecord(value)) inputError(message);
  return value as JsonObject;
};

const requireArray = (
  value: unknown,
  message: string
): readonly JsonValue[] => {
  if (!Array.isArray(value)) inputError(message);
  return value as readonly JsonValue[];
};

const has = (record: JsonObject, key: string): boolean =>
  Object.hasOwn(record, key);

const pythonJsonString = (value: string): string =>
  JSON.stringify(value).replace(
    /[\u0080-\uffff]/g,
    (character) => `\\u${character.charCodeAt(0).toString(16).padStart(4, "0")}`
  );

const stableStringify = (value: JsonValue): string => {
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(", ")}]`;
  if (isRecord(value)) {
    return `{${Object.keys(value)
      .sort()
      .map((key) => `${pythonJsonString(key)}: ${stableStringify(value[key]!)}`)
      .join(", ")}}`;
  }
  if (typeof value === "string") return pythonJsonString(value);
  return JSON.stringify(value) ?? "null";
};

const referenceKey = (reference: JsonValue): string => {
  if (isRecord(reference)) {
    for (const key of ["token", "name", "path"]) {
      const value = reference[key];
      if (value) return String(value);
    }
    return stableStringify(reference);
  }
  return String(reference);
};

const pairId = (a: JsonValue, b: JsonValue): string =>
  `${referenceKey(a)}:${referenceKey(b)}`;

const inputError = (message: string): never => {
  throw new Error(message);
};

const parsePair = (value: JsonValue): Pair => {
  const pair = requireRecord(value, "pairs entries require a and b");
  if (
    Object.keys(pair).some((key) => !["a", "b"].includes(key)) ||
    !has(pair, "a") ||
    !has(pair, "b")
  )
    inputError(`pairs entries require a and b`);
  const a = pair["a"]!;
  const b = pair["b"]!;
  if (referenceKey(a) === referenceKey(b))
    inputError("pairs require distinct instances");
  return { id: pairId(a, b), a, b };
};

const parsePairs = (data: JsonObject): Pair[] => {
  if (has(data, "pairs")) {
    const raw = requireArray(
      data["pairs"],
      "pairs must be a nonempty array of {a,b}"
    );
    if (!raw.length) inputError("pairs must be a nonempty array of {a,b}");
    return raw.map(parsePair);
  }
  if (!has(data, "instances"))
    inputError("clearance.grid requires pairs or instances");
  const instances = requireArray(
    data["instances"],
    "instances must be an array of at least two refs"
  );
  if (instances.length < 2)
    inputError("instances must be an array of at least two refs");
  const keys = instances.map(referenceKey);
  if (new Set(keys).size !== keys.length)
    inputError("instances must be distinct");
  const pairs: Pair[] = [];
  for (let first = 0; first < instances.length; first += 1) {
    for (let second = first + 1; second < instances.length; second += 1) {
      const a = instances[first]!;
      const b = instances[second]!;
      pairs.push({ id: pairId(a, b), a, b });
    }
  }
  return pairs;
};

const filterPairs = (data: JsonObject, pairs: readonly Pair[]): Pair[] => {
  let selected = [...pairs];
  for (const [field, keep] of [
    ["include", true],
    ["exclude", false],
  ] as const) {
    const value = data[field];
    if (value === undefined || value === null) continue;
    const entries = requireArray(
      value,
      `${field} must be an array of pair ids`
    );
    const ids = new Set(
      entries.map((entry) => {
        if (isRecord(entry)) {
          if (!has(entry, "a") || !has(entry, "b"))
            inputError(`${field} pair entries require a and b`);
          return pairId(entry["a"]!, entry["b"]!);
        }
        return String(entry);
      })
    );
    selected = selected.filter((pair) => ids.has(pair.id) === keep);
  }
  if (!selected.length)
    inputError("No pairs remain after include/exclude filtering");
  return selected;
};

const parseExpectedContacts = (
  value: JsonValue | undefined
): Record<string, JsonObject> => {
  if (value === undefined) return {};
  const contacts = requireArray(value, "expectedContacts must be an array");
  const result: Record<string, JsonObject> = {};
  for (const entry of contacts) {
    const contact = requireRecord(
      entry,
      "expectedContacts entries require a, b and a cause"
    );
    if (!has(contact, "a") || !has(contact, "b") || !has(contact, "cause"))
      inputError("expectedContacts entries require a, b and a cause");
    const clearance = requireRecord(
      contact["clearance"],
      "expectedContacts require a clearance {min,max} range"
    );
    if (
      Object.keys(clearance).some((key) => !["min", "max"].includes(key)) ||
      !has(clearance, "min") ||
      !has(clearance, "max")
    )
      inputError("expectedContacts require a clearance {min,max} range");
    result[pairId(contact["a"]!, contact["b"]!)] = {
      cause: contact["cause"]!,
      min: clearance["min"]!,
      max: clearance["max"]!,
    };
  }
  return result;
};

const usesNameReference = (reference: JsonValue): boolean => {
  if (typeof reference === "string") return true;
  if (!isRecord(reference)) return false;
  if (!reference["token"]) return true;
  return ["component", "occurrence"].some(
    (key) => reference[key] !== undefined && usesNameReference(reference[key]!)
  );
};

const usesScopedOrPathReference = (reference: JsonValue): boolean => {
  if (!isRecord(reference)) return false;
  if (
    reference["path"] !== undefined ||
    reference["component"] !== undefined ||
    reference["occurrence"] !== undefined
  )
    return true;
  return false;
};

const literalLengthCm = (value: JsonValue): number | undefined => {
  if (typeof value !== "string") return undefined;
  const match =
    /^\s*([+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?)\s*(mm|cm|m|in)\s*$/.exec(
      value
    );
  if (!match) return undefined;
  const number = Number(match[1]);
  const factor = { mm: 0.1, cm: 1, m: 100, in: 2.54 }[
    match[2] as "mm" | "cm" | "m" | "in"
  ];
  return number * factor;
};

const parseAxes = (
  data: JsonObject,
  broadPhase: boolean
): { axes: GridAxis[]; samples: number } => {
  if (!has(data, "joints") || broadPhase) return { axes: [], samples: 5 };
  const joints = requireArray(
    data["joints"],
    "joints must be a nonempty array"
  );
  if (!joints.length) inputError("joints must be a nonempty array");
  const samples = data["samples"] === undefined ? 5 : data["samples"];
  if (
    typeof samples !== "number" ||
    !Number.isInteger(samples) ||
    samples < 2 ||
    samples > 10000
  )
    inputError("samples must be an integer in 2..10000");
  const sampleCount = samples as number;
  const axes: GridAxis[] = [];
  const keys = new Set<string>();
  for (const entry of joints) {
    const track = requireRecord(entry, "joints entries require a joint ref");
    if (!has(track, "joint")) inputError("joints entries require a joint ref");
    const key = referenceKey(track["joint"]!);
    if (keys.has(key))
      inputError("joints must contain one range per distinct joint ref");
    keys.add(key);
    const dofValue: "rotation" | "slide" | undefined = has(track, "rotation")
      ? "rotation"
      : has(track, "slide")
        ? "slide"
        : undefined;
    if (dofValue === undefined)
      inputError("joints entries require rotation or slide {from,to}");
    const dof = dofValue as "rotation" | "slide";
    const rangeValue = track[dof];
    const range = requireRecord(
      rangeValue,
      "joints entries require rotation or slide {from,to}"
    );
    if (
      Object.keys(range).some((keyName) => !["from", "to"].includes(keyName)) ||
      !has(range, "from") ||
      !has(range, "to")
    )
      inputError("joints entries require rotation or slide {from,to}");
    axes.push({
      joint: track["joint"]!,
      dof,
      start: range["from"]!,
      end: range["to"]!,
      unit: dof === "rotation" ? "rad" : "cm",
    });
  }
  return { axes, samples: sampleCount };
};

const gridPlan = (data: JsonValue): GridPlan => {
  const command = requireRecord(data, "Command data must be an object");
  if (command["schemaVersion"] !== 1 || command["frame"] !== "component")
    inputError("GM19 operations require schemaVersion:1 and frame:component");
  const allowed = [
    "schemaVersion",
    "frame",
    "pairs",
    "instances",
    "include",
    "exclude",
    "expectedContacts",
    "joints",
    "samples",
    "minimum",
    "volumeTolerance",
    "budget",
    "broadPhase",
    "tolerance",
  ];
  const unknown = Object.keys(command)
    .filter((key) => !allowed.includes(key))
    .sort();
  if (unknown.length)
    inputError(
      `Missing inputs: []; unsupported inputs: ['${unknown.join("', '")}']`
    );
  const pairs = filterPairs(command, parsePairs(command));
  const expected = parseExpectedContacts(command["expectedContacts"]);
  const budget = has(command, "budget")
    ? requireRecord(command["budget"], "budget must be an object")
    : {};
  const maxChecksValue = budget["maxChecks"];
  if (
    maxChecksValue !== undefined &&
    maxChecksValue !== null &&
    (typeof maxChecksValue !== "number" ||
      !Number.isInteger(maxChecksValue) ||
      maxChecksValue < 1)
  )
    inputError("budget.maxChecks must be a positive integer");
  const maxChecks =
    maxChecksValue === undefined || maxChecksValue === null
      ? undefined
      : (maxChecksValue as number);
  const broadPhase =
    command["broadPhase"] === undefined ? false : command["broadPhase"];
  if (typeof broadPhase !== "boolean") inputError("broadPhase must be boolean");
  const useBroadPhase = broadPhase as boolean;
  const hasJoints = has(command, "joints");
  const earlyBroadPhaseRejection = useBroadPhase && hasJoints;
  const axisPlan = parseAxes(command, useBroadPhase);
  const configCount = axisPlan.axes.length
    ? BigInt(axisPlan.samples) ** BigInt(axisPlan.axes.length)
    : 1n;
  const staticBudgetExceeded =
    !useBroadPhase &&
    maxChecks !== undefined &&
    BigInt(pairs.length) * configCount > BigInt(maxChecks);
  const positiveMinimum = literalLengthCm(
    command["minimum"] === undefined ? "0 mm" : command["minimum"]
  );
  const earlyPositiveMinimum =
    useBroadPhase && positiveMinimum !== undefined && positiveMinimum > 0;
  const earlyBroadPhase = earlyBroadPhaseRejection || earlyPositiveMinimum;
  const measures = !earlyBroadPhase && (!staticBudgetExceeded || useBroadPhase);
  const instances =
    useBroadPhase && has(command, "instances")
      ? requireArray(command["instances"], "instances must be an array")
      : undefined;
  const allReferences = [
    ...pairs.flatMap(({ a, b }) => [a, b]),
    ...(instances ?? []),
    ...axisPlan.axes.map(({ joint }) => joint),
  ];
  return {
    data: command,
    pairs,
    instances,
    expected,
    axes: axisPlan.axes,
    samples: axisPlan.samples,
    configCount,
    maxChecks,
    broadPhase: useBroadPhase,
    namesUsed: allReferences.some(usesNameReference),
    scopedOrPathReferences: allReferences.some(usesScopedOrPathReference),
    earlyBroadPhaseRejection: earlyBroadPhase,
    staticBudgetExceeded,
    measures,
  };
};

const localDependencies: Readonly<Record<string, readonly string[]>> = {
  _clearance_grid_core: [],
  _clearance_grid_contract: ["_cad_cast"],
  _clearance_grid_contract_restore: ["_clearance_grid_contract", "_cad_cast"],
  _clearance_grid_measure_space: [
    "_cad_document_fusion",
    "_cad_items",
    "_cad_cast",
    "_clearance_grid_body_owner",
  ],
  _clearance_grid_measure_arguments: [
    "_cad_document_fusion",
    "_cad_items",
    "_cad_cast",
    "_clearance_grid_body_owner",
    "_cad_entity_proxy",
  ],
  _clearance_grid_type_name: [],
  _clearance_grid_body_owner: [],
  _clearance_grid_reference_owner: ["_clearance_grid_type_name"],
  _clearance_grid_require_result: [],
  _clearance_grid_measurement_manager: ["_clearance_grid_core", "_cad_cast"],
  _clearance_grid_copy_body: [
    "_cad_document_fusion",
    "_cad_cast",
    "_clearance_grid_type_name",
    "_clearance_grid_require_result",
  ],
  _clearance_grid_measure_minimum: [
    "_clearance_grid_measurement_manager",
    "_clearance_grid_require_result",
    "_cad_cast",
  ],
  _clearance_grid_volume_tolerance: ["_cad_cast", "math", "re"],
  _clearance_grid_measure_distance_points: [
    "_clearance_grid_measure_arguments",
    "_clearance_grid_measure_minimum",
    "_cad_cast",
  ],
  _clearance_grid_measure_pair: [
    "_clearance_grid_measure_space",
    "_clearance_grid_copy_body",
    "_clearance_grid_measure_minimum",
    "_clearance_grid_volume_tolerance",
    "_clearance_grid_measure_distance_points",
    "_cad_document_fusion",
    "_cad_cast",
  ],
  _clearance_grid_bounds: [
    "_clearance_grid_measure_space",
    "_cad_cast",
    "_cad_items",
    "_clearance_grid_type_name",
    "math",
  ],
  _clearance_grid_aabb_overlap: ["_cad_cast"],
  _clearance_grid_length_cm: ["_cad_cast"],
  _clearance_grid_expected_pass: ["_clearance_grid_length_cm", "_cad_cast"],
  _clearance_grid_summary: ["_clearance_grid_length_cm", "math"],
  _clearance_grid_summary_restore: ["_clearance_grid_summary"],
  _clearance_grid_rotation_values: ["_cad_cast"],
  _clearance_grid_slide_values: ["_cad_cast"],
  _clearance_grid_joint_rotation: [
    "_cad_joint_motion_read_target",
    "_cad_joint_motion_type_name",
    "_cad_joint_motion_cast",
  ],
  _clearance_grid_joint_slide: [
    "_cad_joint_motion_read_target",
    "_cad_joint_motion_type_name",
    "_cad_joint_motion_cast",
  ],
  _clearance_grid_drive_rotation: [
    "_cad_joint_motion_drive_rotation",
    "_cad_joint_motion_cast",
  ],
  _clearance_grid_drive_slide: [
    "_cad_joint_motion_drive_slide",
    "_cad_joint_motion_cast",
  ],
  _clearance_grid_ref: ["_clearance_grid_type_name"],
  _clearance_grid_resolve_direct_token: [
    "_cad_basic_reference_data",
    "_cad_unique",
    "_clearance_grid_type_name",
    "_cad_cast",
  ],
  _clearance_grid_resolve_body_token: ["_clearance_grid_resolve_direct_token"],
  _clearance_grid_resolve_motion_token: [
    "_clearance_grid_resolve_direct_token",
  ],
  _clearance_grid_resolve_instance_token: [
    "_clearance_grid_resolve_direct_token",
  ],
  _clearance_grid_resolve_scoped_token: [
    "_cad_basic_reference_data",
    "_cad_basic_reference_scope",
    "_cad_unique",
    "_clearance_grid_type_name",
    "_clearance_grid_reference_owner",
    "_cad_entity_proxy",
    "_cad_items",
    "_cad_cast",
  ],
  _clearance_grid_resolve_name: [
    "_cad_basic_reference_data",
    "_cad_basic_reference_scope",
    "_cad_basic_reference_name_candidates_bodies",
    "_cad_basic_reference_name_candidates_components",
    "_cad_basic_reference_name_candidates_occurrences",
    "_cad_basic_reference_name_snapshot",
    "_cad_alias_snapshot",
    "_clearance_grid_resolve_scoped_token",
    "_clearance_grid_type_name",
    "_clearance_grid_reference_owner",
    "_cad_entity_proxy",
    "_cad_unique",
    "json",
    "_cad_cast",
  ],
};

const localDefinitions: readonly CadSourceDefinition[] = Object.entries(
  localDependencies
).map(([symbol, dependencies]) => ({
  symbol,
  sourceId: sourceId(symbol),
  dependencies: dependencies.map((dependency) => ({ symbol: dependency })),
}));

const localSources: readonly CadSourceReference[] = [
  ...Object.keys(localDependencies).map((symbol) => ({
    id: sourceId(symbol),
    filename,
    symbol,
  })),
  {
    id: sourceId("_clearance_grid_core"),
    filename,
    symbol: "_clearance_grid_core",
    importName: "adsk.core",
  },
  {
    id: sourceId("math"),
    filename,
    symbol: "math",
    importName: "math",
  },
  {
    id: sourceId("re"),
    filename,
    symbol: "re",
    importName: "re",
  },
];

const localTypeSources: readonly CadSourceReference[] = [
  ...[
    "_ClearanceGridPoint",
    "_ClearanceGridBoundingBox",
    "_ClearanceGridBody",
    "_ClearanceGridBoundedBody",
    "_ClearanceGridCollection",
    "_ClearanceGridOccurrence",
    "_ClearanceGridMeasureResult",
    "_ClearanceGridMeasureManager",
    "_ClearanceGridTemporaryManager",
  ].map((symbol) => ({
    id: sourceId(`type.${symbol}`),
    filename: typingFilename,
    symbol,
    typeOnly: true,
  })),
];

const uniqueDefinitions = (
  ...groups: readonly (readonly CadSourceDefinition[])[]
): CadSourceDefinition[] => {
  const result = new Map<string, CadSourceDefinition>();
  for (const group of groups)
    for (const definition of group)
      if (!result.has(definition.symbol))
        result.set(definition.symbol, definition);
  return [...result.values()];
};

const uniqueSources = (
  ...groups: readonly (readonly CadSourceReference[])[]
): CadSourceReference[] => {
  const result = new Map<string, CadSourceReference>();
  for (const group of groups)
    for (const source of group)
      if (!result.has(source.id)) result.set(source.id, source);
  return [...result.values()];
};

const pythonValue = (value: JsonValue): string =>
  `_cad_cast("object", json.loads(${JSON.stringify(JSON.stringify(value))}))`;

const pythonRecord = (value: object): string =>
  `json.loads(${JSON.stringify(JSON.stringify(value))})`;

const buildWrapper = (plan: GridPlan): string => {
  const needsResolve = plan.measures;
  const needsJointMotion = needsResolve && plan.axes.length > 0;
  const dimensions = [...new Set(plan.axes.map(({ dof }) => dof))];
  const mixedDimensions = dimensions.length > 1;
  const needsSerializer = needsJointMotion;
  const resolver = plan.namesUsed
    ? "_clearance_grid_resolve_name"
    : plan.scopedOrPathReferences
      ? "_clearance_grid_resolve_scoped_token"
      : plan.axes.length
        ? "_clearance_grid_resolve_motion_token"
        : plan.broadPhase && plan.instances
          ? "_clearance_grid_resolve_instance_token"
          : "_clearance_grid_resolve_body_token";
  const contextArguments = [
    ...(needsResolve ? [resolver] : []),
    ...(needsSerializer ? ["_clearance_grid_ref"] : []),
  ];
  const minimum =
    plan.data["minimum"] === undefined ? "0 mm" : plan.data["minimum"]!;
  const volumeTolerance =
    plan.data["volumeTolerance"] === undefined
      ? "0 mm^3"
      : plan.data["volumeTolerance"]!;
  const pythonPairs = pythonRecord(
    plan.pairs.map((pair) => ({
      ...pair,
      ...(plan.broadPhase && plan.instances
        ? { keyA: referenceKey(pair.a), keyB: referenceKey(pair.b) }
        : {}),
    }))
  );
  const expected = pythonRecord(plan.expected);
  const lines = [
    `doc = _cad_document_cast("adsk.core.Document", globals()["__swarm_document__"])`,
    "design = _cad_document_design(doc)",
    `ctx = _CadQueryContext(doc, design${contextArguments.length ? `, ${contextArguments.join(", ")}` : ""})`,
    "ctx.assert_identity()",
    `minimum_expression = ${pythonValue(minimum)}`,
    "minimum_cm = ctx.length(minimum_expression)",
    "if minimum_cm < 0:",
    "    raise ValueError('minimum must be nonnegative')",
  ];
  if (plan.earlyBroadPhaseRejection) {
    lines.push(
      "raise ValueError('broadPhase is unsupported with joint sampling or a positive minimum until safe pruning is established')"
    );
  } else if (plan.broadPhase) {
    lines.push(
      "if minimum_cm > 0:",
      "    raise ValueError('broadPhase is unsupported with joint sampling or a positive minimum until safe pruning is established')"
    );
  }
  if (plan.axes.length) {
    lines.push(`samples = ${plan.samples}`);
    if (plan.staticBudgetExceeded) {
      for (const axis of plan.axes) {
        const helper =
          axis.dof === "rotation"
            ? "_clearance_grid_rotation_values"
            : "_clearance_grid_slide_values";
        lines.push(
          `${helper}(ctx, ${pythonValue(axis.start)}, ${pythonValue(axis.end)}, samples)`
        );
      }
    } else {
      lines.push("axes: list[dict[str, object]] = [");
      for (const axis of plan.axes) {
        const helper =
          axis.dof === "rotation"
            ? "_clearance_grid_rotation_values"
            : "_clearance_grid_slide_values";
        const dof = mixedDimensions
          ? `"dof": ${JSON.stringify(axis.dof)}, `
          : "";
        lines.push(
          `    {"joint": ${pythonValue(axis.joint)}, ${dof}"values": ${helper}(ctx, ${pythonValue(axis.start)}, ${pythonValue(axis.end)}, samples)},`
        );
      }
      lines.push(
        "]",
        "configs: list[list[tuple[dict[str, object], float]]] = [[]]",
        "for axis in axes:",
        `    configs = [config + [(axis, value)] for config in configs for value in _cad_cast("list[float]", axis["values"])]`
      );
    }
  }
  const configCount = plan.configCount.toString();
  const maxChecks =
    plan.maxChecks === undefined ? "None" : String(plan.maxChecks);
  const initialPairCount = String(plan.pairs.length);
  if (!plan.measures) {
    const totalChecks = (
      BigInt(plan.pairs.length) * plan.configCount
    ).toString();
    lines.push(
      `pair_count = ${initialPairCount}`,
      `config_count = ${configCount}`,
      `total_checks = ${totalChecks}`,
      `max_checks = ${maxChecks}`,
      'plan = {"pairCount": pair_count, "configCount": config_count, "totalChecks": total_checks, "broadPhasePruned": 0, "budget": {"maxChecks": max_checks}, "withinBudget": False}',
      'result: dict[str, object] = {"plan": plan, "results": [], "minimumConfig": None, "worstCaseGap": None, "coverage": {"tested": 0, "skipped": 0, "failed": 0, "unknown": total_checks, "total": total_checks, "continuousVerified": False}, "poseRestored": True, "skippedReason": "budget exceeded", "limitations": ["Sample x pair explosion exceeded budget.maxChecks; no pairs were tested."]}',
      'output = _clearance_grid_contract(doc, result, "unknown")',
      "ctx.assert_identity()",
      "print(json.dumps(output, allow_nan=False))",
      ""
    );
    return lines.join("\n");
  }

  lines.push(
    `pairs = _cad_cast("list[dict[str, object]]", ${pythonPairs})`,
    ...(Object.keys(plan.expected).length
      ? [
          `expected_by_id = _cad_cast("dict[str, dict[str, object]]", ${expected})`,
        ]
      : []),
    `volume_tolerance_expression = ${pythonValue(volumeTolerance)}`
  );

  if (plan.broadPhase && plan.instances) {
    const instances = plan.instances ?? [];
    lines.push(
      `instances = _cad_cast("list[dict[str, object]]", ${pythonRecord(
        instances.map((reference) => ({
          key: referenceKey(reference),
          reference,
        }))
      )})`,
      "bounds: dict[str, dict[str, object] | None] = {}",
      "for instance_row in instances:",
      '    instance = instance_row["reference"]',
      "    try:",
      '        bounds[_cad_cast("str", instance_row["key"])] = _clearance_grid_bounds(ctx, instance)',
      "    except Exception:",
      '        bounds[_cad_cast("str", instance_row["key"])] = None',
      "kept: list[dict[str, object]] = []",
      "pruned = 0",
      "for pair in pairs:",
      '    first_bounds = bounds.get(_cad_cast("str", pair["keyA"]))',
      '    second_bounds = bounds.get(_cad_cast("str", pair["keyB"]))',
      "    if first_bounds and second_bounds and not _clearance_grid_aabb_overlap(first_bounds, second_bounds):",
      "        pruned += 1",
      "    else:",
      "        kept.append(pair)",
      "pairs = kept"
    );
  } else {
    lines.push("pruned = 0");
  }

  lines.push(
    `config_count = ${configCount}`,
    "pair_count = len(pairs)",
    "total_checks = pair_count * config_count",
    `max_checks = ${maxChecks}`
  );

  if (plan.broadPhase && plan.maxChecks !== undefined) {
    lines.push(
      "if total_checks > max_checks:",
      '    result: dict[str, object] = {"plan": {"pairCount": pair_count, "configCount": config_count, "totalChecks": total_checks, "broadPhasePruned": pruned, "budget": {"maxChecks": max_checks}, "withinBudget": False}, "results": [], "minimumConfig": None, "worstCaseGap": None, "coverage": {"tested": 0, "skipped": 0, "failed": 0, "unknown": total_checks, "total": total_checks, "continuousVerified": False}, "poseRestored": True, "skippedReason": "budget exceeded", "limitations": ["Sample x pair explosion exceeded budget.maxChecks; no pairs were tested."]}',
      '    output = _clearance_grid_contract(doc, result, "unknown")',
      "    ctx.assert_identity()",
      "    print(json.dumps(output, allow_nan=False))",
      "else:"
    );
  }
  const indent = plan.broadPhase && plan.maxChecks !== undefined ? "    " : "";
  const add = (...items: string[]) =>
    lines.push(...items.map((item) => `${indent}${item}`));
  add("results: list[dict[str, object]] = []");
  if (needsJointMotion) {
    add(
      "original: dict[str, dict[str, object]] = {}",
      "restore_errors: list[dict[str, object]] = []"
    );
    for (const [index, axis] of plan.axes.entries()) {
      const reader =
        axis.dof === "rotation"
          ? "_clearance_grid_joint_rotation"
          : "_clearance_grid_joint_slide";
      const dof = mixedDimensions ? `, "dof": ${JSON.stringify(axis.dof)}` : "";
      add(
        `value, motion_type = ${reader}(ctx, ${pythonValue(axis.joint)})`,
        `original[${JSON.stringify(referenceKey(axis.joint))}] = {"joint": ${pythonValue(axis.joint)}, "value": value, "unit": ${JSON.stringify(axis.unit)}, "motionType": motion_type${dof}}`,
        `axes[${index}]["motionType"] = motion_type`
      );
    }
    add(
      "try:",
      "    for config_index, config in enumerate(configs):",
      "        for axis, value in config:"
    );
    for (const [index, dof] of dimensions.entries()) {
      const drive =
        dof === "rotation"
          ? "_clearance_grid_drive_rotation"
          : "_clearance_grid_drive_slide";
      const unit = dof === "rotation" ? "rad" : "cm";
      const condition = dof === "rotation" ? "rotation" : "slide";
      if (mixedDimensions)
        add(
          `            ${index === 0 ? "if" : "elif"} axis["dof"] == ${JSON.stringify(condition)}:`
        );
      add(
        `${mixedDimensions ? "                " : "            "}${drive}(ctx, axis["joint"], format(value, ".17g") + " ${unit}", _cad_cast("str", axis["motionType"]))`
      );
    }
    add("        for pair in pairs:");
    add(
      '            pair_result: dict[str, object] = {"id": pair["id"], "a": pair["a"], "b": pair["b"], "configIndex": config_index}'
    );
    add(
      "            try:",
      '                measured = _clearance_grid_measure_pair(ctx, pair["a"], pair["b"], minimum_expression, volume_tolerance_expression)',
      "                pair_result.update(measured)"
    );
    if (Object.keys(plan.expected).length) {
      add(
        '                contact = expected_by_id.get(_cad_cast("str", pair["id"]))',
        "                if contact:",
        '                    pair_result["expected"] = True',
        '                    pair_result["cause"] = contact["cause"]',
        '                    pair_result["status"] = "tested"',
        '                    pair_result["passed"] = _clearance_grid_expected_pass(ctx, pair_result, contact)',
        "                else:",
        '                    pair_result["expected"] = False',
        '                    pair_result["status"] = "failed" if not pair_result["clearancePassed"] else "tested"',
        '                    pair_result["passed"] = pair_result["clearancePassed"]'
      );
    } else {
      add(
        '                pair_result["expected"] = False',
        '                pair_result["status"] = "failed" if not pair_result["clearancePassed"] else "tested"',
        '                pair_result["passed"] = pair_result["clearancePassed"]'
      );
    }
    add(
      "            except Exception as exc:",
      '                pair_result["status"] = "unknown"',
      '                pair_result["passed"] = False',
      '                pair_result["error"] = type(exc).__name__ + ": " + str(exc)',
      "            results.append(pair_result)"
    );
    add(
      "finally:",
      "    for state in original.values():",
      '        joint = state["joint"]',
      '        if state["value"] is None:',
      '            restore_errors.append({"joint": joint, "stage": "baseline", "error": "original joint value unavailable"})',
      "            continue",
      "        try:"
    );
    for (const [index, dof] of dimensions.entries()) {
      const drive =
        dof === "rotation"
          ? "_clearance_grid_drive_rotation"
          : "_clearance_grid_drive_slide";
      const unit = dof === "rotation" ? "rad" : "cm";
      if (mixedDimensions)
        add(
          `            ${index === 0 ? "if" : "elif"} state["dof"] == ${JSON.stringify(dof)}:`
        );
      add(
        `${mixedDimensions ? "                " : "            "}${drive}(ctx, joint, format(float(_cad_cast("float", state["value"])), ".17g") + " ${unit}", _cad_cast("str", state["motionType"]))`
      );
    }
    add(
      "        except Exception as exc:",
      '            restore_errors.append({"joint": joint, "stage": "setter", "error": type(exc).__name__ + ": " + str(exc)})',
      "        try:"
    );
    for (const [index, dof] of dimensions.entries()) {
      const reader =
        dof === "rotation"
          ? "_clearance_grid_joint_rotation"
          : "_clearance_grid_joint_slide";
      if (mixedDimensions)
        add(
          `            ${index === 0 ? "if" : "elif"} state["dof"] == ${JSON.stringify(dof)}:`
        );
      add(
        `${mixedDimensions ? "                " : "            "}actual, actual_type = ${reader}(ctx, joint)`,
        `${mixedDimensions ? "                " : "            "}if actual_type != state["motionType"] or actual is None or not math.isclose(float(_cad_cast("float", actual)), float(_cad_cast("float", state["value"])), rel_tol=0, abs_tol=1e-9):`,
        `${mixedDimensions ? "                    " : "                "}restore_errors.append({"joint": joint, "stage": "readback", "expected": state["value"], "actual": actual, "tolerance": 1e-9, "units": state["unit"]})`
      );
    }
    add(
      "        except Exception as exc:",
      '            restore_errors.append({"joint": joint, "stage": "readback", "error": type(exc).__name__ + ": " + str(exc)})'
    );
  } else {
    add("for pair in pairs:");
    add(
      '    pair_result: dict[str, object] = {"id": pair["id"], "a": pair["a"], "b": pair["b"], "configIndex": None}'
    );
    add(
      "    try:",
      '        measured = _clearance_grid_measure_pair(ctx, pair["a"], pair["b"], minimum_expression, volume_tolerance_expression)',
      "        pair_result.update(measured)"
    );
    if (Object.keys(plan.expected).length) {
      add(
        '        contact = expected_by_id.get(_cad_cast("str", pair["id"]))',
        "        if contact:",
        '            pair_result["expected"] = True',
        '            pair_result["cause"] = contact["cause"]',
        '            pair_result["status"] = "tested"',
        '            pair_result["passed"] = _clearance_grid_expected_pass(ctx, pair_result, contact)',
        "        else:",
        '            pair_result["expected"] = False',
        '            pair_result["status"] = "failed" if not pair_result["clearancePassed"] else "tested"',
        '            pair_result["passed"] = pair_result["clearancePassed"]'
      );
    } else {
      add(
        '        pair_result["expected"] = False',
        '        pair_result["status"] = "failed" if not pair_result["clearancePassed"] else "tested"',
        '        pair_result["passed"] = pair_result["clearancePassed"]'
      );
    }
    add(
      "    except Exception as exc:",
      '        pair_result["status"] = "unknown"',
      '        pair_result["passed"] = False',
      '        pair_result["error"] = type(exc).__name__ + ": " + str(exc)',
      "    results.append(pair_result)"
    );
  }
  const summary = needsJointMotion
    ? "_clearance_grid_summary_restore(results, restore_errors, pair_count, config_count, total_checks, pruned, max_checks)"
    : "_clearance_grid_summary(results, pair_count, config_count, total_checks, pruned, max_checks)";
  const contract = needsJointMotion
    ? "_clearance_grid_contract_restore"
    : "_clearance_grid_contract";
  add(
    `result, status = ${summary}`,
    `output = ${contract}(doc, result, status)`,
    "ctx.assert_identity()",
    "print(json.dumps(output, allow_nan=False))",
    ""
  );
  return lines.join("\n");
};

const methodProjection = (plan: GridPlan) => {
  const methods = ["length"];
  const needsResolve = plan.measures;
  if (needsResolve) methods.push("resolve");
  if (
    plan.axes.some((axis) => axis.dof === "rotation") &&
    !plan.earlyBroadPhaseRejection
  )
    methods.push("angle");
  if (plan.measures && plan.axes.length) methods.push("ref");
  const constructorBindings: Record<string, null> = {
    basic_reference_aliases: null,
    track_profile_selections: null,
  };
  if (!plan.measures || !plan.axes.length)
    constructorBindings["basic_reference_serializer"] = null;
  return cadEntityContextMethodProjection(methods, constructorBindings);
};

const methodRoots = (input: CadMethodBuildInput): readonly string[] => {
  const plan = gridPlan(input.data);
  const projection = methodProjection(plan);
  const roots = [
    "json",
    "_cad_cast",
    "_clearance_grid_contract",
    "_cad_document_design",
    ...projection.roots,
  ];
  if (plan.measures) {
    roots.push(
      ...(plan.axes.length ? ["_clearance_grid_contract_restore"] : []),
      "_clearance_grid_measure_pair",
      ...(plan.axes.length
        ? ["_clearance_grid_summary_restore"]
        : ["_clearance_grid_summary"]),
      ...(plan.namesUsed
        ? ["_clearance_grid_resolve_name"]
        : plan.scopedOrPathReferences
          ? ["_clearance_grid_resolve_scoped_token"]
          : plan.axes.length
            ? ["_clearance_grid_resolve_motion_token"]
            : plan.broadPhase && plan.instances
              ? ["_clearance_grid_resolve_instance_token"]
              : ["_clearance_grid_resolve_body_token"]),
      "_clearance_grid_type_name",
      ...(Object.keys(plan.expected).length
        ? ["_clearance_grid_expected_pass"]
        : []),
      ...(plan.broadPhase && plan.instances
        ? ["_clearance_grid_bounds", "_clearance_grid_aabb_overlap"]
        : [])
    );
  }
  if (plan.axes.length && !plan.earlyBroadPhaseRejection) {
    roots.push(
      ...plan.axes.map((axis) =>
        axis.dof === "rotation"
          ? "_clearance_grid_rotation_values"
          : "_clearance_grid_slide_values"
      )
    );
  }
  if (plan.measures && plan.axes.length) {
    roots.push("_clearance_grid_ref");
    const dimensions = [...new Set(plan.axes.map(({ dof }) => dof))];
    roots.push(
      ...dimensions.map((dof) =>
        dof === "rotation"
          ? "_clearance_grid_joint_rotation"
          : "_clearance_grid_joint_slide"
      ),
      ...dimensions.map((dof) =>
        dof === "rotation"
          ? "_clearance_grid_drive_rotation"
          : "_clearance_grid_drive_slide"
      )
    );
  }
  return roots;
};

const localTypesForPlan = (plan: GridPlan): readonly CadSourceReference[] => {
  const required = new Set<string>();
  if (plan.measures) {
    for (const symbol of [
      "_ClearanceGridPoint",
      "_ClearanceGridBody",
      "_ClearanceGridMeasureResult",
      "_ClearanceGridMeasureManager",
      "_ClearanceGridTemporaryManager",
    ])
      required.add(symbol);
  }
  if (plan.broadPhase && plan.instances) {
    for (const symbol of [
      "_ClearanceGridBoundingBox",
      "_ClearanceGridBoundedBody",
      "_ClearanceGridCollection",
      "_ClearanceGridOccurrence",
    ])
      required.add(symbol);
  }
  return localTypeSources.filter(({ symbol }) => required.has(symbol));
};

export const cadMethod: CadMethodModule = {
  operation: "clearance.grid",
  resultMode: "none",
  activateDocument: false,
  documentBinding: "__swarm_document__",
  roots: methodRoots,
  conditions: {},
  definitions: uniqueDefinitions(
    localDefinitions,
    cadDocumentDefinitions,
    cadJointMotionDefinitions,
    cadEntityContextDefinitions
  ),
  sources: uniqueSources(
    localSources,
    cadDocumentSources,
    cadEntityContextSources,
    cadJointMotionSources
  ),
  selectSourcePlan: (input) => {
    const projection = methodProjection(gridPlan(input.data));
    return {
      definitions: uniqueDefinitions(
        projection.definitions,
        localDefinitions,
        cadDocumentDefinitions,
        cadJointMotionDefinitions,
        cadEntityContextDefinitions
      ),
      sources: uniqueSources(
        projection.sources,
        localSources,
        cadDocumentSources,
        cadEntityContextSources,
        cadJointMotionSources
      ),
    };
  },
  typingSources: (input) => [
    ...cadDocumentTypingSources,
    ...cadJointMotionTypingSources,
    ...localTypesForPlan(gridPlan(input.data)),
  ],
  typeCheckSources: (input) =>
    methodProjection(gridPlan(input.data)).typeCheckSources,
  buildWrapper: (input) => buildWrapper(gridPlan(input.data)),
};
