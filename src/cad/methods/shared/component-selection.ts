import type { CadSourceDefinition, CadSourceReference } from "../../types";
import {
  cadEntityContextDefinitions,
  cadEntityContextSources,
  cadEntityContextTypingSources,
  cadEntityQueryContextDefinitions,
  cadEntityQueryContextSources,
} from "./entity-context";
import {
  cadEntityQueryDefinitions,
  cadEntityQuerySources,
  cadEntityQueryTypingSources,
  entityGeometrySourceSymbol,
  entityCountIntervalSourceSymbol,
} from "./entity-query";

const filename = "src/cad/methods/shared/component-selection.py";
const sourceId = (symbol: string) => `shared.component-selection.${symbol}`;

const componentDefinitions: readonly CadSourceDefinition[] = [
  {
    symbol: "_COMPONENT_GROUP_FIELDS",
    sourceId: sourceId("_COMPONENT_GROUP_FIELDS"),
    dependencies: [],
  },
  {
    symbol: "_COMPONENT_FILTER_FIELDS",
    sourceId: sourceId("_COMPONENT_FILTER_FIELDS"),
    dependencies: [],
  },
  {
    symbol: "_COMPONENT_GEOMETRY_INVALID",
    sourceId: sourceId("_COMPONENT_GEOMETRY_INVALID"),
    dependencies: [],
  },
  {
    symbol: "_component_scope_root",
    sourceId: sourceId("_component_scope_root"),
    dependencies: [],
  },
  {
    symbol: "_component_scope",
    sourceId: sourceId("_component_scope"),
    dependencies: [
      { symbol: "_cad_context_scope" },
      { symbol: "_entity_fields" },
      { symbol: "_entity_json_object" },
    ],
  },
  {
    symbol: "_component_scope_target",
    sourceId: sourceId("_component_scope_target"),
    dependencies: [
      { symbol: "_cad_cast" },
      { symbol: "_cad_context_scope" },
      { symbol: "_cad_kind" },
      { symbol: "_cad_owner" },
      { symbol: "_entity_fields" },
      { symbol: "_entity_json_object" },
    ],
  },
  {
    symbol: "_component_global_candidates",
    sourceId: sourceId("_component_global_candidates"),
    dependencies: [],
  },
  {
    symbol: "_component_scoped_candidate",
    sourceId: sourceId("_component_scoped_candidate"),
    dependencies: [],
  },
  {
    symbol: "_component_instance_candidates",
    sourceId: sourceId("_component_instance_candidates"),
    dependencies: [{ symbol: "_cad_cast" }, { symbol: "_cad_items" }],
  },
  {
    symbol: "_component_target_single_candidate",
    sourceId: sourceId("_component_target_single_candidate"),
    dependencies: [{ symbol: "_cad_cast" }, { symbol: "_cad_kind" }],
  },
  {
    symbol: "_component_target_instance_candidates",
    sourceId: sourceId("_component_target_instance_candidates"),
    dependencies: [
      { symbol: "_cad_cast" },
      { symbol: "_cad_items" },
      { symbol: "_cad_kind" },
    ],
  },
  {
    symbol: "_component_query_fields",
    sourceId: sourceId("_component_query_fields"),
    dependencies: [
      { symbol: "_ENTITY_QUERY_FIELDS" },
      { symbol: "_entity_fields" },
    ],
  },
  {
    symbol: "_component_query_identity",
    sourceId: sourceId("_component_query_identity"),
    dependencies: [],
  },
  {
    symbol: "_component_filter_fields",
    sourceId: sourceId("_component_filter_fields"),
    dependencies: [
      { symbol: "_COMPONENT_FILTER_FIELDS" },
      { symbol: "_entity_json_object" },
    ],
  },
  {
    symbol: "_component_filter_values",
    sourceId: sourceId("_component_filter_values"),
    dependencies: [{ symbol: "_component_filter_fields" }],
  },
  {
    symbol: "_component_linear_tolerance",
    sourceId: sourceId("_component_linear_tolerance"),
    dependencies: [],
  },
  {
    symbol: "_component_angular_tolerance",
    sourceId: sourceId("_component_angular_tolerance"),
    dependencies: [],
  },
  {
    symbol: "_component_tolerance_values",
    sourceId: sourceId("_component_tolerance_values"),
    dependencies: [],
  },
  {
    symbol: "_component_nonnegative_interval",
    sourceId: sourceId("_component_nonnegative_interval"),
    dependencies: [{ symbol: "_entity_interval_limits" }],
  },
  {
    symbol: "_component_signed_interval",
    sourceId: sourceId("_component_signed_interval"),
    dependencies: [{ symbol: "_entity_interval_limits" }],
  },
  {
    symbol: "_component_position_filter",
    sourceId: sourceId("_component_position_filter"),
    dependencies: [{ symbol: "_cad_xyz" }],
  },
  {
    symbol: "_component_bbox_filter",
    sourceId: sourceId("_component_bbox_filter"),
    dependencies: [
      { symbol: "_cad_cast" },
      { symbol: "_cad_xyz" },
      { symbol: "_entity_fields" },
      { symbol: "_entity_json_object" },
    ],
  },
  {
    symbol: "_component_level_filter",
    sourceId: sourceId("_component_level_filter"),
    dependencies: [
      { symbol: "_cad_cast" },
      { symbol: "_component_signed_interval" },
      { symbol: "_entity_fields" },
      { symbol: "_entity_json_object" },
    ],
  },
  {
    symbol: "_component_attribute_context_validate",
    sourceId: sourceId("_component_attribute_context_validate"),
    dependencies: [{ symbol: "_cad_cast" }],
  },
  {
    symbol: "_component_attribute_reasons",
    sourceId: sourceId("_component_attribute_reasons"),
    dependencies: [{ symbol: "_cad_cast" }],
  },
  {
    symbol: "_component_reason",
    sourceId: sourceId("_component_reason"),
    dependencies: [],
  },
  {
    symbol: "_component_adjacency_filter",
    sourceId: sourceId("_component_adjacency_filter"),
    dependencies: [
      { symbol: "_component_filter_fields" },
      { symbol: "_component_filter_values" },
      { symbol: "_component_tolerance_values" },
      { symbol: "_cad_cast" },
      { symbol: "_entity_fields" },
      { symbol: "_entity_json_object" },
    ],
  },
  {
    symbol: "_component_adjacency_filter_without_refs",
    sourceId: sourceId("_component_adjacency_filter_without_refs"),
    dependencies: [
      { symbol: "_component_filter_fields" },
      { symbol: "_component_filter_values" },
      { symbol: "_component_tolerance_values" },
      { symbol: "_cad_cast" },
      { symbol: "_entity_fields" },
      { symbol: "_entity_json_object" },
    ],
  },
  {
    symbol: "_component_adjacency_reasons",
    sourceId: sourceId("_component_adjacency_reasons"),
    dependencies: [{ symbol: "_cad_cast" }, { symbol: "_entity_in" }],
  },
  {
    symbol: "_component_bounds",
    sourceId: sourceId("_component_bounds"),
    dependencies: [{ symbol: "_cad_cast" }, { symbol: "_cad_xyz" }],
  },
  {
    symbol: "_component_transform_bounds",
    sourceId: sourceId("_component_transform_bounds"),
    dependencies: [{ symbol: "_entity_xyz" }],
  },
  {
    symbol: "_component_bounds_in_root_frame",
    sourceId: sourceId("_component_bounds_in_root_frame"),
    dependencies: [
      { symbol: "_component_bounds" },
      { symbol: "_component_transform_bounds" },
      { symbol: "_entity_owner_matrix" },
    ],
  },
  {
    symbol: "_component_bounds_in_target_frame",
    sourceId: sourceId("_component_bounds_in_target_frame"),
    dependencies: [
      { symbol: "_cad_cast" },
      { symbol: "_component_bounds" },
      { symbol: "_component_transform_bounds" },
      { symbol: "_entity_inverse" },
      { symbol: "_entity_multiply" },
      { symbol: "_entity_owner_matrix" },
    ],
  },
  {
    symbol: "_component_position_reasons",
    sourceId: sourceId("_component_position_reasons"),
    dependencies: [
      { symbol: "_entity_point_position_distance" },
      { symbol: "_entity_position_delta" },
    ],
  },
  {
    symbol: "_component_bbox_reasons",
    sourceId: sourceId("_component_bbox_reasons"),
    dependencies: [
      { symbol: "_cad_cast" },
      { symbol: "_entity_bbox_inside" },
      { symbol: "_entity_bbox_intersects" },
    ],
  },
  {
    symbol: "_component_level_reasons",
    sourceId: sourceId("_component_level_reasons"),
    dependencies: [
      { symbol: "_cad_cast" },
      { symbol: "_entity_in" },
      { symbol: "_entity_level_center" },
      { symbol: "_entity_level_endpoint" },
    ],
  },
  {
    symbol: "_component_frame_scope_target",
    sourceId: sourceId("_component_frame_scope_target"),
    dependencies: [
      { symbol: "_ENTITY_IDENTITY" },
      { symbol: "_cad_cast" },
      { symbol: "_cad_context_scope" },
      { symbol: "_entity_fields" },
      { symbol: "_entity_json_object" },
    ],
  },
  {
    symbol: "_component_frame_datum_target",
    sourceId: sourceId("_component_frame_datum_target"),
    dependencies: [
      { symbol: "_ENTITY_FRAME_GROUP" },
      { symbol: "_cad_cast" },
      { symbol: "_cad_context_scope" },
      { symbol: "_entity_fields" },
      { symbol: "_entity_json_object" },
      { symbol: "_entity_matrix" },
      { symbol: "json" },
    ],
  },
  {
    symbol: "_component_frame_sketch_target",
    sourceId: sourceId("_component_frame_sketch_target"),
    dependencies: [
      { symbol: "_cad_cast" },
      { symbol: "_cad_owner" },
      { symbol: "_entity_fields" },
      { symbol: "_entity_json_object" },
      { symbol: "_entity_matrix" },
      { symbol: "_entity_sketch_model_point" },
    ],
  },
  {
    symbol: "_component_frame_invalid_name",
    sourceId: sourceId("_component_frame_invalid_name"),
    dependencies: [],
  },
  {
    symbol: "_component_query_frame",
    sourceId: sourceId("_component_query_frame"),
    dependencies: [{ symbol: "_entity_json_object" }],
  },
  {
    symbol: "_component_group_by_validate",
    sourceId: sourceId("_component_group_by_validate"),
    dependencies: [
      { symbol: "_COMPONENT_GROUP_FIELDS" },
      { symbol: "_cad_cast" },
    ],
  },
  {
    symbol: "_component_matches",
    sourceId: sourceId("_component_matches"),
    dependencies: [],
  },
];

const componentSources: readonly CadSourceReference[] =
  componentDefinitions.map(({ symbol, sourceId: id }) => ({
    id,
    filename,
    symbol,
  }));

const componentTypingSources: readonly CadSourceReference[] = [
  {
    id: `${sourceId("typing")}.adsk.core`,
    filename: "src/cad/methods/shared/entity-context.py",
    symbol: "adsk",
    importName: "adsk.core",
  },
  ...cadEntityContextTypingSources,
  {
    id: `${sourceId("typing")}._CadComponentSelectionContext`,
    filename,
    symbol: "_CadComponentSelectionContext",
    guard: "_CAD_TYPE_CHECKING",
    members: [
      "root",
      "assert_identity",
      "_scope",
      "resolve",
      "ref",
      "length",
      "angle",
      "point",
    ],
  },
  {
    id: `${sourceId("typing")}.CadQueryLengthContext`,
    filename,
    symbol: "CadQueryLengthContext",
    guard: "_CAD_TYPE_CHECKING",
    members: ["length"],
  },
  {
    id: `${sourceId("typing")}.CadQueryAngleContext`,
    filename,
    symbol: "CadQueryAngleContext",
    guard: "_CAD_TYPE_CHECKING",
    members: ["angle"],
  },
  {
    id: `${sourceId("typing")}.CadQueryPointContext`,
    filename,
    symbol: "CadQueryPointContext",
    guard: "_CAD_TYPE_CHECKING",
    members: ["point"],
  },
  {
    id: `${sourceId("typing")}.CadQueryToleranceContext`,
    filename,
    symbol: "CadQueryToleranceContext",
    guard: "_CAD_TYPE_CHECKING",
    members: ["length", "angle"],
  },
  {
    id: `${sourceId("typing")}.CadQueryAdjacencyContext`,
    filename,
    symbol: "CadQueryAdjacencyContext",
    guard: "_CAD_TYPE_CHECKING",
    members: ["resolve"],
  },
];

const isRecord = (value: unknown): value is Readonly<Record<string, unknown>> =>
  value !== null && typeof value === "object" && !Array.isArray(value);

export interface CadComponentFilterStep {
  readonly key: string;
  readonly validatorSymbol?: string;
  readonly predicateSymbol?: string;
  readonly geometrySymbol?: string;
  readonly geometryAllowed?: readonly string[];
  readonly reason?: string;
  readonly resolvesReferences?: boolean;
  readonly expectSymbol?: string;
  readonly nested?: readonly CadComponentFilterStep[];
}

export interface CadComponentSelectionPlan {
  readonly roots: readonly string[];
  readonly candidateSymbol: string;
  readonly scopeSymbol: string;
  readonly filterKeys: readonly string[];
  readonly filterSteps: readonly CadComponentFilterStep[];
  readonly toleranceMode?: "linear" | "angular" | "both";
  /** The caller compares the normalized name directly instead of collecting reasons. */
  readonly directNameMatch?: true;
  readonly preFilterSteps: readonly CadComponentFilterStep[];
  readonly postFilterSteps: readonly CadComponentFilterStep[];
  /** Exact-count helpers permit direct comparison; interval helpers require membership. */
  readonly expectSymbol: string;
  readonly defaultExpect: number | { readonly min: number };
  readonly frameSymbol?: "_component_query_frame";
  readonly frameValue?: "context";
  readonly frameTargetSymbol?:
    | "_component_frame_scope_target"
    | "_component_frame_datum_target"
    | "_component_frame_sketch_target"
    | "_component_frame_invalid_name";
  readonly boundsSymbol?:
    | "_component_bounds"
    | "_component_bounds_in_root_frame"
    | "_component_bounds_in_target_frame";
  readonly identityGuardSymbol: "_component_query_identity";
  readonly requiresReferenceResolution: boolean;
  readonly definitions: readonly CadSourceDefinition[];
  readonly sources: readonly CadSourceReference[];
  readonly typingSources: readonly CadSourceReference[];
}

const filterOrder = [
  "attributes",
  "name",
  "geometry",
  "tolerance",
  "angleTolerance",
  "radius",
  "length",
  "axis",
  "position",
  "bbox",
  "level",
  "adjacency",
] as const;

const filterCapabilities: Readonly<
  Record<
    string,
    Omit<CadComponentFilterStep, "key" | "nested" | "geometrySymbol">
  >
> = {
  attributes: {
    validatorSymbol: "_entity_attribute_filters",
    predicateSymbol: "_component_attribute_reasons",
  },
  name: {
    validatorSymbol: "_entity_name_filter",
    predicateSymbol: "_entity_name_reasons",
  },
  geometry: {
    validatorSymbol: "_entity_geometry_filter",
    predicateSymbol: "_component_reason",
    reason: "geometry",
  },
  radius: {
    validatorSymbol: "_component_nonnegative_interval",
    predicateSymbol: "_component_reason",
    reason: "radius",
  },
  length: {
    validatorSymbol: "_component_nonnegative_interval",
    predicateSymbol: "_component_reason",
    reason: "length",
  },
  axis: {
    validatorSymbol: "_cad_direction",
    predicateSymbol: "_component_reason",
    reason: "axis",
  },
  position: {
    validatorSymbol: "_component_position_filter",
    predicateSymbol: "_component_position_reasons",
  },
  bbox: {
    validatorSymbol: "_component_bbox_filter",
    predicateSymbol: "_component_bbox_reasons",
  },
  level: {
    validatorSymbol: "_component_level_filter",
    predicateSymbol: "_component_level_reasons",
  },
  adjacency: {
    validatorSymbol: "_component_adjacency_filter",
    predicateSymbol: "_component_adjacency_reasons",
  },
};

const geometryFor = (
  value: unknown
): Pick<CadComponentFilterStep, "geometrySymbol" | "geometryAllowed"> => {
  try {
    return {
      geometrySymbol: entityGeometrySourceSymbol(value),
      geometryAllowed: typeof value === "string" ? [value] : [],
    };
  } catch {
    return {
      geometrySymbol: "_COMPONENT_GEOMETRY_INVALID",
      geometryAllowed: [],
    };
  }
};

const filterStepsFor = (
  filters: unknown,
  nested = false
): readonly CadComponentFilterStep[] => {
  if (!isRecord(filters)) return [];
  return filterOrder
    .filter((key) => Object.hasOwn(filters, key))
    .filter((key) => !nested || key !== "adjacency")
    .map((key) => {
      const step: CadComponentFilterStep = {
        key,
        ...filterCapabilities[key],
      };
      if (key === "geometry")
        return { ...step, ...geometryFor(filters["geometry"]) };
      if (key !== "adjacency") return step;
      const adjacency = filters["adjacency"];
      const nestedFilters = isRecord(adjacency)
        ? adjacency["filters"]
        : undefined;
      return {
        ...step,
        validatorSymbol:
          isRecord(adjacency) && Object.hasOwn(adjacency, "refs")
            ? "_component_adjacency_filter"
            : "_component_adjacency_filter_without_refs",
        resolvesReferences:
          isRecord(adjacency) && Object.hasOwn(adjacency, "refs"),
        expectSymbol: entityCountIntervalSourceSymbol(
          isRecord(adjacency) && Object.hasOwn(adjacency, "expect")
            ? adjacency["expect"]
            : { min: 1 }
        ),
        nested: filterStepsFor(nestedFilters, true),
      };
    });
};

const referencesSelectedBy = (
  scope: Readonly<Record<string, unknown>>,
  query: Readonly<Record<string, unknown>>,
  filterSteps: readonly CadComponentFilterStep[],
  frameTargetSymbol: CadComponentSelectionPlan["frameTargetSymbol"]
): boolean =>
  ["component", "occurrence"].some(
    (key) => query[key] != null || scope[key] != null
  ) ||
  Object.hasOwn(scope, "body") ||
  Object.hasOwn(scope, "feature") ||
  filterSteps.some(
    ({ key, resolvesReferences }) => key === "adjacency" && resolvesReferences
  ) ||
  (frameTargetSymbol !== undefined &&
    frameTargetSymbol !== "_component_frame_invalid_name");

const frameTargetFor = (
  frame: unknown
): CadComponentSelectionPlan["frameTargetSymbol"] => {
  if (typeof frame === "string") {
    return ["context", "component", "root"].includes(frame)
      ? undefined
      : "_component_frame_invalid_name";
  }
  if (!isRecord(frame)) return undefined;
  if (Object.hasOwn(frame, "sketch")) return "_component_frame_sketch_target";
  if (Object.hasOwn(frame, "datum")) return "_component_frame_datum_target";
  return "_component_frame_scope_target";
};

const typingSourcesFor = (
  scopeSymbol: string,
  candidateSymbol: string,
  filterSteps: readonly CadComponentFilterStep[],
  toleranceMode: CadComponentSelectionPlan["toleranceMode"],
  frameTargetSymbol: CadComponentSelectionPlan["frameTargetSymbol"],
  boundsSymbol: CadComponentSelectionPlan["boundsSymbol"]
): readonly CadSourceReference[] => {
  const members = new Set(["assert_identity"]);
  const hasFilter = (
    steps: readonly CadComponentFilterStep[],
    keys: readonly string[]
  ): boolean =>
    steps.some(
      ({ key, nested }) => keys.includes(key) || hasFilter(nested ?? [], keys)
    );
  if (toleranceMode === "linear" || toleranceMode === "both")
    members.add("length");
  if (toleranceMode === "angular" || toleranceMode === "both")
    members.add("angle");
  if (filterSteps.some(({ key }) => key === "adjacency")) {
    members.add("length");
    members.add("angle");
  }
  if (scopeSymbol === "_component_scope_root") members.add("root");
  if (
    scopeSymbol === "_component_scope" ||
    scopeSymbol === "_component_scope_target"
  )
    members.add("_scope");
  if (candidateSymbol === "_component_global_candidates") {
    members.add("design");
    members.add("root");
  }
  if (
    candidateSymbol === "_component_instance_candidates" ||
    candidateSymbol === "_component_target_instance_candidates"
  )
    members.add("root");
  if (scopeSymbol === "_component_scope_target") members.add("resolve");
  if (
    boundsSymbol === "_component_bounds_in_root_frame" ||
    boundsSymbol === "_component_bounds_in_target_frame"
  )
    members.add("root");
  if (
    filterSteps.some(
      ({ key, nested }) =>
        key === "position" ||
        key === "bbox" ||
        (key === "adjacency" &&
          (nested ?? []).some(({ key: nestedKey }) =>
            ["position", "bbox"].includes(nestedKey)
          ))
    )
  )
    members.add("point");
  if (
    frameTargetSymbol === "_component_frame_sketch_target" ||
    filterSteps.some(
      ({ key, resolvesReferences }) => key === "adjacency" && resolvesReferences
    )
  )
    members.add("resolve");
  if (
    frameTargetSymbol === "_component_frame_scope_target" ||
    frameTargetSymbol === "_component_frame_datum_target" ||
    frameTargetSymbol === "_component_frame_sketch_target"
  )
    members.add("ref");
  if (scopeSymbol === "_component_scope_target") members.add("resolve");
  const queryContextSymbols = new Set<string>();
  if (
    toleranceMode === "linear" ||
    hasFilter(filterSteps, ["radius", "length", "level"])
  )
    queryContextSymbols.add("CadQueryLengthContext");
  if (toleranceMode === "angular")
    queryContextSymbols.add("CadQueryAngleContext");
  if (toleranceMode === "both")
    queryContextSymbols.add("CadQueryToleranceContext");
  if (hasFilter(filterSteps, ["position", "bbox"]))
    queryContextSymbols.add("CadQueryPointContext");
  if (hasFilter(filterSteps, ["adjacency"])) {
    queryContextSymbols.add("CadQueryAdjacencyContext");
    queryContextSymbols.add("CadQueryToleranceContext");
  }
  const queryContextTypeSymbols = new Set([
    "CadQueryLengthContext",
    "CadQueryAngleContext",
    "CadQueryPointContext",
    "CadQueryToleranceContext",
    "CadQueryAdjacencyContext",
  ]);
  const refs = componentTypingSources
    .filter(
      ({ symbol }) =>
        !queryContextTypeSymbols.has(symbol) || queryContextSymbols.has(symbol)
    )
    .map((reference) =>
      reference.symbol === "_CadComponentSelectionContext"
        ? { ...reference, members: [...members] }
        : reference
    );
  const usesAttributes = filterSteps.some(
    ({ key, nested }) =>
      key === "attributes" ||
      (nested ?? []).some(({ key: nestedKey }) => nestedKey === "attributes")
  );
  const queryTypeSymbols = new Set<string>();
  if (usesAttributes) {
    queryTypeSymbols.add("_EntityAttributePredicate");
    queryTypeSymbols.add("_EntityTypedDict");
    queryTypeSymbols.add("Literal");
  }
  const usesTopLevelAttributes = filterSteps.some(
    ({ key }) => key === "attributes"
  );
  if (
    usesTopLevelAttributes ||
    frameTargetSymbol === "_component_frame_datum_target"
  ) {
    queryTypeSymbols.add("_CadAttributes");
    queryTypeSymbols.add("_EntityAttributeValue");
    queryTypeSymbols.add("_EntityProtocol");
  }
  if (
    frameTargetSymbol === "_component_frame_datum_target" ||
    frameTargetSymbol === "_component_frame_sketch_target" ||
    boundsSymbol === "_component_bounds_in_root_frame" ||
    boundsSymbol === "_component_bounds_in_target_frame"
  )
    queryTypeSymbols.add("Iterable");
  return [
    ...refs,
    ...cadEntityQueryTypingSources.filter(({ symbol }) =>
      queryTypeSymbols.has(symbol)
    ),
  ];
};

/**
 * Select component-only candidates, validators and predicates for one concrete
 * query. The returned filter stages preserve frozen entity-query order.
 */
export const cadComponentSelectionPlan = (
  queryValue: unknown
): CadComponentSelectionPlan => {
  const query = isRecord(queryValue) ? queryValue : {};
  const scope = isRecord(query["scope"]) ? query["scope"] : {};
  const hasTargetScope =
    Object.hasOwn(scope, "body") || Object.hasOwn(scope, "feature");
  const explicitScope =
    Object.hasOwn(scope, "component") ||
    Object.hasOwn(scope, "occurrence") ||
    Object.hasOwn(query, "component") ||
    Object.hasOwn(query, "occurrence");
  const instances = query["instances"] === true;
  const hasScopeInput =
    Object.hasOwn(query, "scope") ||
    Object.hasOwn(query, "component") ||
    Object.hasOwn(query, "occurrence");
  const scopeSymbol = hasTargetScope
    ? "_component_scope_target"
    : hasScopeInput
      ? "_component_scope"
      : "_component_scope_root";
  const candidateSymbol = hasTargetScope
    ? instances
      ? "_component_target_instance_candidates"
      : "_component_target_single_candidate"
    : instances
      ? "_component_instance_candidates"
      : explicitScope
        ? "_component_scoped_candidate"
        : "_component_global_candidates";
  const filters = query["filters"];
  const rawFilterSteps = filterStepsFor(filters);
  const directNameMatch =
    isRecord(filters) &&
    Object.keys(filters).length === 1 &&
    Object.hasOwn(filters, "name") &&
    rawFilterSteps.length === 1 &&
    rawFilterSteps[0]?.key === "name";
  const filterSteps: readonly CadComponentFilterStep[] = directNameMatch
    ? rawFilterSteps.map((step) => ({
        key: step.key,
        ...(step.validatorSymbol
          ? { validatorSymbol: step.validatorSymbol }
          : {}),
      }))
    : rawFilterSteps;
  const hasLinearTolerance =
    isRecord(filters) && Object.hasOwn(filters, "tolerance");
  const hasAngularTolerance =
    isRecord(filters) && Object.hasOwn(filters, "angleTolerance");
  const toleranceMode = (() => {
    const usesLinear =
      hasLinearTolerance ||
      filterSteps.some(({ key }) =>
        ["radius", "length", "position", "bbox", "level"].includes(key)
      );
    const usesAngular =
      hasAngularTolerance || filterSteps.some(({ key }) => key === "axis");
    if (usesLinear && usesAngular) return "both" as const;
    if (usesLinear) return "linear" as const;
    if (usesAngular) return "angular" as const;
    return undefined;
  })();
  const filterKeys = filterSteps.map(({ key }) => key);
  const preFilterSteps = filterSteps.filter(({ key }) =>
    ["attributes", "name", "geometry"].includes(key)
  );
  const postFilterSteps = filterSteps.filter(
    ({ key }) =>
      ![
        "attributes",
        "name",
        "geometry",
        "tolerance",
        "angleTolerance",
      ].includes(key)
  );
  const expected = Object.hasOwn(query, "expect")
    ? query["expect"]
    : query["unique"] === true
      ? 1
      : { min: 0 };
  const expectSymbol = entityCountIntervalSourceSymbol(expected);
  const hasFrame = Object.hasOwn(query, "frame");
  const frame = hasFrame ? query["frame"] : "context";
  const frameSymbol = hasFrame ? "_component_query_frame" : undefined;
  const frameTargetSymbol = hasFrame ? frameTargetFor(frame) : undefined;
  const spatialFilter = filterSteps.some(({ key }) =>
    ["position", "bbox", "level"].includes(key)
  );
  const boundsSymbol = spatialFilter
    ? frame === "root"
      ? "_component_bounds_in_root_frame"
      : isRecord(frame)
        ? "_component_bounds_in_target_frame"
        : "_component_bounds"
    : undefined;
  const roots = [
    scopeSymbol,
    candidateSymbol,
    "_component_query_fields",
    "_component_query_identity",
    "_component_filter_fields",
    "_ENTITY_QUERY_FIELDS",
    "_entity_fields",
    expectSymbol,
  ];

  if (toleranceMode === "linear") roots.push("_component_linear_tolerance");
  else if (toleranceMode === "angular")
    roots.push("_component_angular_tolerance");
  else if (toleranceMode === "both") roots.push("_component_tolerance_values");

  if (expectSymbol !== "_entity_count_interval_exact") roots.push("_entity_in");
  if (frameSymbol) roots.push(frameSymbol);
  if (filterSteps.length) roots.push("_component_filter_values");
  if (filterSteps.some(({ predicateSymbol }) => predicateSymbol))
    roots.push("_component_matches");
  for (const step of filterSteps) {
    if (step.validatorSymbol) roots.push(step.validatorSymbol);
    if (step.predicateSymbol) roots.push(step.predicateSymbol);
    if (step.reason) roots.push("_component_reason");
    if (step.geometrySymbol) roots.push(step.geometrySymbol);
    if (step.key === "attributes")
      roots.push("_component_attribute_context_validate");
    for (const nested of step.nested ?? []) {
      if (nested.validatorSymbol) roots.push(nested.validatorSymbol);
      if (nested.geometrySymbol) roots.push(nested.geometrySymbol);
      if (nested.key === "attributes")
        roots.push("_component_attribute_context_validate");
    }
    if (step.key === "adjacency") {
      if (step.expectSymbol) roots.push(step.expectSymbol);
    }
  }
  if (
    filterSteps.some(
      ({ key, nested }) =>
        ["radius", "length"].includes(key) ||
        (nested ?? []).some(({ key: nestedKey }) =>
          ["radius", "length"].includes(nestedKey)
        )
    )
  )
    roots.push("_entity_interval_limits");
  if (
    filterSteps.some(
      ({ key, nested }) =>
        key === "axis" ||
        (nested ?? []).some(({ key: nestedKey }) => nestedKey === "axis")
    )
  )
    roots.push("_cad_direction");
  if (filterSteps.some(({ key }) => key === "position"))
    roots.push("_entity_point_position_distance", "_entity_position_delta");
  if (filterSteps.some(({ key }) => key === "bbox"))
    roots.push("_entity_bbox_inside", "_entity_bbox_intersects");
  if (filterSteps.some(({ key }) => key === "level"))
    roots.push("_entity_level_center", "_entity_level_endpoint");
  if (boundsSymbol) {
    roots.push(boundsSymbol, "_cad_xyz");
    if (boundsSymbol === "_component_bounds_in_target_frame")
      roots.push("_entity_xyz");
  }
  if (Object.hasOwn(query, "groupBy"))
    roots.push("_COMPONENT_GROUP_FIELDS", "_component_group_by_validate");
  if (frameTargetSymbol) roots.push(frameTargetSymbol);

  const typingSources = typingSourcesFor(
    scopeSymbol,
    candidateSymbol,
    filterSteps,
    toleranceMode,
    frameTargetSymbol,
    boundsSymbol
  );
  return {
    roots: [...new Set(roots)],
    candidateSymbol,
    scopeSymbol,
    filterKeys,
    filterSteps,
    ...(toleranceMode === undefined ? {} : { toleranceMode }),
    ...(directNameMatch ? { directNameMatch: true as const } : {}),
    preFilterSteps,
    postFilterSteps,
    expectSymbol,
    defaultExpect: query["unique"] === true ? 1 : { min: 0 },
    ...(frameSymbol === undefined ? {} : { frameSymbol }),
    ...(!hasFrame && spatialFilter ? { frameValue: "context" as const } : {}),
    ...(frameTargetSymbol === undefined ? {} : { frameTargetSymbol }),
    ...(boundsSymbol === undefined ? {} : { boundsSymbol }),
    identityGuardSymbol: "_component_query_identity",
    requiresReferenceResolution: referencesSelectedBy(
      scope,
      query,
      filterSteps,
      frameTargetSymbol
    ),
    definitions: [
      ...cadEntityContextDefinitions,
      ...cadEntityQueryContextDefinitions,
      ...cadEntityQueryDefinitions,
      ...componentDefinitions,
    ],
    sources: [
      ...cadEntityContextSources,
      ...cadEntityQueryContextSources,
      ...cadEntityQuerySources,
      ...componentSources,
    ],
    typingSources,
  };
};
