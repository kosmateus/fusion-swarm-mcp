import { createHash } from "node:crypto";
import type { JsonValue } from "../contracts";
import { createCadRuntime } from "./compiler";
import type {
  CadObservedPlanner,
  CadObservedRoot,
  CadObservedStep,
} from "./observed-advance";
import type { CadObservedBuildFence } from "./observed-build";
import {
  cadEntityBodyCandidatesPlan,
  cadEntityContextDefinitions,
  cadEntityContextMethodProjection,
  cadEntityContextSources,
  cadEntityContextTypingSources,
  cadEntityRootBodyContextPlan,
} from "./methods/shared/entity-context";
import {
  cadEntityQuerySources,
  cadEntityQueryTypingSources,
} from "./methods/shared/entity-query";
import {
  cadReferenceQueryPlan,
  cadReferenceQueryResolverSource,
} from "./methods/shared/reference-query-plan";
import {
  cadEntityStatisticsDefinitionsForKind,
  cadEntityStatisticsSources,
  cadEntityStatisticsTypingSources,
} from "./methods/shared/query-statistics";
import {
  cadDocumentPinDefinitions,
  cadDocumentPinPlan,
  cadDocumentPinSources,
  cadDocumentPinTypingSources,
  cadDocumentDefinitions,
  cadDocumentSources,
  cadDocumentTypingSources,
} from "./methods/shared/document";
import {
  cadEntityBodyDescriptionPlan,
  cadEntityArcGeometryDescriptionPlan,
  cadEntityCircleGeometryDescriptionPlan,
  cadEntityComponentBoxDescriptionPlan,
  cadEntityEllipseGeometryDescriptionPlan,
  cadEntityEllipticalArcGeometryDescriptionPlan,
  cadEntityLineGeometryDescriptionPlan,
  cadEntityNurbsCurveGeometryDescriptionPlan,
  cadEntityNativeEdgeDescriptionPlan,
  cadEntityOccurrenceEnumerationPlan,
  cadEntityParameterEnumerationPlan,
} from "./methods/shared/entity-description-profiles";
import type {
  CadMethodModule,
  CadSourceDefinition,
  CadSourceReference,
} from "./types";
import { cadObservedChildRequestId } from "./observed-advance";

type JsonRecord = { readonly [key: string]: JsonValue };
type PreparedStep = CadObservedStep["prepared"];
type DocumentIdentity = { readonly name: string; readonly creationId: string };
type Stage = "query-observation" | "geometry-observation" | "execute";
type BodyStage =
  "body-query-observation" | "body-shape-observation" | "body-execute";
type NamedProfileStage = "component-query-observation" | "component-execute";
type NamedProfileKind = "component" | "occurrence" | "parameter";
type NamedProfileResultMetadata = {
  readonly method: string;
  readonly limitations: readonly string[];
};
const namedProfileResultMetadata: Record<
  NamedProfileKind,
  NamedProfileResultMetadata
> = {
  component: {
    method: "current native component identity and bounding box",
    limitations: [
      "Re-run after component or topology changes; no native selection rule is stored.",
    ],
  },
  occurrence: {
    method: "current native occurrence identity, transform and bounding box",
    limitations: [
      "Re-run after occurrence, pose, or topology changes; no native selection rule is stored.",
    ],
  },
  parameter: {
    method: "current native parameter expression, value and metadata",
    limitations: [
      "Re-run after parameter changes; no native selection rule is stored.",
    ],
  },
};
type ObservedQuery = Readonly<{
  candidateCount: number;
  matches: readonly JsonRecord[];
  query: JsonRecord;
  rejected: readonly JsonRecord[];
}>;
type NamedObservedQuery = ObservedQuery &
  Readonly<{
    expect: Readonly<{
      min: number | null;
      max: number | null;
      passed: boolean;
    }>;
    ambiguous: boolean;
  }>;

const geometryProfiles = {
  Arc3D: {
    symbol: "_cad_entity_arc_geometry_snapshot",
    plan: cadEntityArcGeometryDescriptionPlan,
  },
  Line3D: {
    symbol: "_cad_entity_line_geometry_snapshot",
    plan: cadEntityLineGeometryDescriptionPlan,
  },
  Circle3D: {
    symbol: "_cad_entity_circle_geometry_snapshot",
    plan: cadEntityCircleGeometryDescriptionPlan,
  },
  Ellipse3D: {
    symbol: "_cad_entity_ellipse_geometry_snapshot",
    plan: cadEntityEllipseGeometryDescriptionPlan,
  },
  EllipticalArc3D: {
    symbol: "_cad_entity_elliptical_arc_geometry_snapshot",
    plan: cadEntityEllipticalArcGeometryDescriptionPlan,
  },
  NurbsCurve3D: {
    symbol: "_cad_entity_nurbs_curve_geometry_snapshot",
    plan: cadEntityNurbsCurveGeometryDescriptionPlan,
  },
} as const;
type GeometryType = keyof typeof geometryProfiles;

const operation = "entity.stats";
const filename = "src/cad/methods/entity-stats-observed.py";

const isRecord = (value: unknown): value is JsonRecord =>
  value !== null && typeof value === "object" && !Array.isArray(value);

const canonical = (value: unknown): string => {
  if (value === null || typeof value === "string" || typeof value === "boolean")
    return JSON.stringify(value);
  if (typeof value === "number" && Number.isFinite(value))
    return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  if (typeof value === "object" && value !== null) {
    const record = value as Record<string, unknown>;
    return `{${Object.keys(record)
      .sort()
      .map((key) => `${JSON.stringify(key)}:${canonical(record[key])}`)
      .join(",")}}`;
  }
  throw new Error("Observed entity.stats binding must be finite JSON.");
};

const documentIdentity = (root: CadObservedRoot): DocumentIdentity => {
  const { name, creationId } = root.input.document;
  if (
    typeof name !== "string" ||
    !name.trim() ||
    typeof creationId !== "string" ||
    !creationId
  )
    throw new Error(
      "Observed entity.stats requires a name and creationId document pin."
    );
  return { name, creationId };
};

const documentPlan = (root: CadObservedRoot) =>
  cadDocumentPinPlan(root.input.document, {
    narrowNameCID: true,
    knownPinDictionary: true,
  });

const queryInputFor = (root: CadObservedRoot): JsonRecord => {
  if (root.input.operation !== operation || !isRecord(root.input.data))
    throw new Error("Observed entity.stats requires an object input.");
  const data = root.input.data;
  if (data["kind"] !== "edge")
    throw new Error("Observed entity.stats currently plans only kind=edge.");
  for (const key of ["component", "occurrence", "scope"]) {
    if (Object.hasOwn(data, key))
      throw new Error(
        "Observed entity.stats edge planner does not accept component, occurrence, or scope references."
      );
  }
  if (data["instances"] === true)
    throw new Error(
      "Observed entity.stats native edge planner does not accept instances=true."
    );
  const frame = data["frame"];
  if (
    frame !== undefined &&
    frame !== "context" &&
    frame !== "component" &&
    frame !== "root"
  )
    throw new Error(
      "Observed entity.stats edge planner requires a named rigid frame."
    );
  const filters = data["filters"];
  if (isRecord(filters)) {
    const adjacency = filters["adjacency"];
    if (isRecord(adjacency) && Object.hasOwn(adjacency, "refs"))
      throw new Error(
        "Observed entity.stats edge planner does not accept adjacency reference slots."
      );
  }
  const groupBy = data["groupBy"];
  if (
    groupBy !== undefined &&
    (!Array.isArray(groupBy) ||
      groupBy.some((key) => key !== "body" && key !== "geometry") ||
      new Set(groupBy).size !== groupBy.length)
  )
    throw new Error(
      "Observed entity.stats edge planner currently groups by distinct body/geometry fields."
    );
  const query: Record<string, JsonValue> = { ...data };
  if (!Object.hasOwn(query, "expect") && query["unique"] !== true)
    query["expect"] = { min: 0 };
  delete query["groupBy"];
  return query;
};

const bodyQueryInputFor = (root: CadObservedRoot): JsonRecord => {
  if (root.input.operation !== operation || !isRecord(root.input.data))
    throw new Error("Observed entity.stats requires an object input.");
  const data = root.input.data;
  if (data["kind"] !== "body")
    throw new Error("Observed entity.stats body planner requires kind=body.");
  if (
    Object.hasOwn(data, "component") ||
    Object.hasOwn(data, "occurrence") ||
    Object.hasOwn(data, "scope")
  )
    throw new Error(
      "Observed entity.stats body planner does not accept component, occurrence, or scope references."
    );
  if (data["instances"] === true)
    throw new Error(
      "Observed entity.stats body planner does not accept instances=true."
    );
  if (data["frame"] !== undefined && data["frame"] !== "context")
    throw new Error(
      "Observed entity.stats body planner currently requires frame=context."
    );
  const filters = data["filters"];
  if (filters !== undefined && !isRecord(filters))
    throw new Error("Observed entity.stats body filters must be an object.");
  if (isRecord(filters) && Object.keys(filters).some((key) => key !== "name"))
    throw new Error(
      "Observed entity.stats body planner currently supports only the name filter."
    );
  const groupBy = data["groupBy"];
  if (
    groupBy !== undefined &&
    (!Array.isArray(groupBy) || groupBy.length !== 0)
  )
    throw new Error(
      "Observed entity.stats body planner currently supports no grouping fields."
    );
  const query: Record<string, JsonValue> = { ...data };
  if (!Object.hasOwn(query, "expect") && query["unique"] !== true)
    query["expect"] = { min: 0 };
  delete query["groupBy"];
  return query;
};

const componentQueryInputFor = (root: CadObservedRoot): JsonRecord => {
  if (root.input.operation !== operation || !isRecord(root.input.data))
    throw new Error("Observed entity.stats requires an object input.");
  const data = root.input.data;
  if (data["kind"] !== "component")
    throw new Error(
      "Observed entity.stats component planner requires kind=component."
    );
  const unsupported = Object.keys(data).filter(
    (key) => !["schemaVersion", "kind", "filters", "expect"].includes(key)
  );
  if (unsupported.length)
    throw new Error(
      "Observed entity.stats component planner supports only a name filter."
    );
  if (data["schemaVersion"] !== undefined && data["schemaVersion"] !== 1)
    throw new Error(
      "Observed entity.stats component planner requires schemaVersion=1."
    );
  const filters = data["filters"];
  if (
    !isRecord(filters) ||
    Object.keys(filters).length !== 1 ||
    typeof filters["name"] !== "string"
  )
    throw new Error(
      "Observed entity.stats component planner requires exactly filters.name."
    );
  const query: Record<string, JsonValue> = { ...data };
  if (!Object.hasOwn(query, "expect")) query["expect"] = { min: 0 };
  return query;
};

const namedProfileQueryInputFor = (
  root: CadObservedRoot,
  kind: Exclude<NamedProfileKind, "component">
): JsonRecord => {
  if (root.input.operation !== operation || !isRecord(root.input.data))
    throw new Error("Observed entity.stats requires an object input.");
  const data = root.input.data;
  const allowed = ["schemaVersion", "kind", "filters", "expect"];
  if (
    data["kind"] !== kind ||
    Object.keys(data).some((key) => !allowed.includes(key))
  )
    throw new Error(
      `Observed entity.stats ${kind} planner supports only a name filter.`
    );
  if (data["schemaVersion"] !== undefined && data["schemaVersion"] !== 1)
    throw new Error(
      `Observed entity.stats ${kind} planner requires schemaVersion=1.`
    );
  const filters = data["filters"];
  if (
    !isRecord(filters) ||
    Object.keys(filters).length !== 1 ||
    typeof filters["name"] !== "string"
  )
    throw new Error(
      `Observed entity.stats ${kind} planner requires exactly filters.name.`
    );
  const query: Record<string, JsonValue> = { ...data };
  if (!Object.hasOwn(query, "expect")) query["expect"] = { min: 0 };
  return query;
};

const sourceMap = (
  groups: readonly (readonly CadSourceReference[])[]
): readonly CadSourceReference[] => {
  const output = new Map<string, CadSourceReference>();
  for (const group of groups)
    for (const source of group)
      if (!output.has(source.id)) output.set(source.id, source);
  return [...output.values()];
};

const definitionMap = (
  groups: readonly (readonly CadSourceDefinition[])[]
): readonly CadSourceDefinition[] => {
  const output = new Map<string, CadSourceDefinition>();
  for (const group of groups)
    for (const definition of group)
      if (!output.has(definition.symbol))
        output.set(definition.symbol, definition);
  return [...output.values()];
};

const observedDefinitions: readonly CadSourceDefinition[] = [
  {
    symbol: "_entity_stats_native_proxy",
    sourceId: "entity.stats.observed.native-proxy",
    dependencies: [],
  },
  {
    symbol: "_entity_stats_edge_reference",
    sourceId: "entity.stats.observed.edge-reference",
    dependencies: [],
  },
  {
    symbol: "_entity_stats_observe_edge_matches",
    sourceId: "entity.stats.observed.edge-matches",
    dependencies: [{ symbol: "_cad_type" }],
  },
  {
    symbol: "_entity_stats_assert_observed_edges",
    sourceId: "entity.stats.observed.assert-edges",
    dependencies: [{ symbol: "_cad_type" }],
  },
  {
    symbol: "_entity_stats_assert_empty_edges",
    sourceId: "entity.stats.observed.assert-empty-edges",
    dependencies: [],
  },
  {
    symbol: "_entity_stats_describe_native_edge",
    sourceId: "entity.stats.observed.describe-native-edge",
    dependencies: [
      { symbol: "_cad_entity_native_edge_snapshot" },
      { symbol: "_cad_cast" },
      { symbol: "_entity_stats_edge_reference" },
    ],
  },
  {
    symbol: "_entity_stats_build_observed_edge_result",
    sourceId: "entity.stats.observed.build-edge-result",
    dependencies: [
      { symbol: "_entity_stats_edge_reference" },
      { symbol: "_reference_query_validate_group_by" },
      { symbol: "_entity_statistics" },
      { symbol: "_cad_cast" },
    ],
  },
  {
    symbol: "_entity_stats_build_empty_edge_result",
    sourceId: "entity.stats.observed.build-empty-edge-result",
    dependencies: [
      { symbol: "_reference_query_validate_group_by" },
      { symbol: "_entity_statistics" },
      { symbol: "_cad_cast" },
    ],
  },
];

const bodyObservedDefinitions: readonly CadSourceDefinition[] = [
  {
    symbol: "_entity_stats_body_proxy",
    sourceId: "entity.stats.observed.body-proxy",
    dependencies: [],
  },
  {
    symbol: "_entity_stats_body_reference",
    sourceId: "entity.stats.observed.body-reference",
    dependencies: [{ symbol: "_cad_cast" }],
  },
  {
    symbol: "_entity_stats_observe_bodies",
    sourceId: "entity.stats.observed.body-matches",
    dependencies: [
      { symbol: "_entity_stats_body_reference" },
      { symbol: "_cad_cast" },
    ],
  },
  {
    symbol: "_entity_stats_assert_observed_bodies",
    sourceId: "entity.stats.observed.assert-bodies",
    dependencies: [{ symbol: "_entity_stats_body_reference" }],
  },
  {
    symbol: "_entity_stats_build_body_result",
    sourceId: "entity.stats.observed.build-body-result",
    dependencies: [
      { symbol: "_entity_stats_body_reference" },
      { symbol: "_entity_statistics" },
      { symbol: "_cad_cast" },
    ],
  },
];

const componentProfileDefinitions: readonly CadSourceDefinition[] = [
  {
    symbol: "_entity_stats_component_reference",
    sourceId: "entity.stats.observed.component-reference",
    dependencies: [],
  },
  {
    symbol: "_entity_stats_observe_components",
    sourceId: "entity.stats.observed.component-matches",
    dependencies: [{ symbol: "_entity_stats_component_reference" }],
  },
  {
    symbol: "_entity_stats_query_component",
    sourceId: "entity.stats.observed.query-component",
    dependencies: [
      { symbol: "_entity_input_keys" },
      { symbol: "_entity_json_object" },
      { symbol: "_entity_name_filter" },
      { symbol: "_entity_name_reasons" },
      { symbol: "_entity_in" },
      { symbol: "_component_global_candidates" },
      { symbol: "_component_query_identity" },
      { symbol: "_entity_stats_component_reference" },
    ],
  },
  {
    symbol: "_entity_stats_build_named_profile_result",
    sourceId: "entity.stats.observed.build-named-profile-result",
    dependencies: [{ symbol: "_entity_statistics_missing" }],
  },
];
const occurrenceDescriptionDefinition: CadSourceDefinition = {
  symbol: "_entity_stats_occurrence_description",
  sourceId: "entity.stats.observed.occurrence-description",
  dependencies: [],
};
const occurrenceProfileDefinitions: readonly CadSourceDefinition[] = [
  {
    symbol: "_entity_stats_component_reference",
    sourceId: "entity.stats.observed.component-reference",
    dependencies: [],
  },
  {
    symbol: "_entity_stats_occurrence_reference",
    sourceId: "entity.stats.observed.occurrence-reference",
    dependencies: [{ symbol: "_entity_stats_component_reference" }],
  },
  {
    symbol: "_entity_stats_observe_occurrences",
    sourceId: "entity.stats.observed.occurrence-matches",
    dependencies: [
      { symbol: "_entity_stats_occurrence_reference" },
      { symbol: "_cad_cast" },
    ],
  },
  {
    symbol: "_entity_stats_query_occurrence",
    sourceId: "entity.stats.observed.query-occurrence",
    dependencies: [
      { symbol: "_entity_input_keys" },
      { symbol: "_entity_json_object" },
      { symbol: "_entity_name_filter" },
      { symbol: "_entity_name_reasons" },
      { symbol: "_entity_in" },
      { symbol: "_cad_entities_occurrence" },
      { symbol: "_entity_stats_occurrence_reference" },
    ],
  },
  {
    symbol: "_entity_stats_build_named_profile_result",
    sourceId: "entity.stats.observed.build-named-profile-result",
    dependencies: [{ symbol: "_entity_statistics_missing" }],
  },
  occurrenceDescriptionDefinition,
];
const numericParameterDescriptionDefinition: CadSourceDefinition = {
  symbol: "_entity_stats_numeric_parameter_description",
  sourceId: "entity.stats.observed.numeric-parameter-description",
  dependencies: [],
};
const textParameterDescriptionDefinition: CadSourceDefinition = {
  symbol: "_entity_stats_text_parameter_description",
  sourceId: "entity.stats.observed.text-parameter-description",
  dependencies: [],
};
const parameterProfileDefinitions: readonly CadSourceDefinition[] = [
  {
    symbol: "_EntityStatsParameterContext",
    sourceId: "entity.stats.observed.parameter-context",
    dependencies: [],
  },
  {
    symbol: "_entity_stats_parameter_reference",
    sourceId: "entity.stats.observed.parameter-reference",
    dependencies: [],
  },
  {
    symbol: "_entity_stats_observe_parameters",
    sourceId: "entity.stats.observed.parameter-matches",
    dependencies: [{ symbol: "_entity_stats_parameter_reference" }],
  },
  {
    symbol: "_entity_stats_query_parameter",
    sourceId: "entity.stats.observed.query-parameter",
    dependencies: [
      { symbol: "_entity_input_keys" },
      { symbol: "_entity_json_object" },
      { symbol: "_entity_name_filter" },
      { symbol: "_entity_name_reasons" },
      { symbol: "_entity_in" },
      { symbol: "_cad_entities_parameter" },
      { symbol: "_entity_stats_parameter_reference" },
    ],
  },
  {
    symbol: "_entity_stats_build_named_profile_result",
    sourceId: "entity.stats.observed.build-named-profile-result",
    dependencies: [{ symbol: "_entity_statistics_missing" }],
  },
  numericParameterDescriptionDefinition,
  textParameterDescriptionDefinition,
];

const observedSources: readonly CadSourceReference[] = observedDefinitions.map(
  ({ symbol, sourceId }) => ({
    id: sourceId,
    filename,
    symbol,
  })
);
const edgeEntityContextSources: readonly CadSourceReference[] =
  cadEntityContextSources
    .filter(({ symbol }) => symbol !== "CadContext")
    .map((source) =>
      source.symbol === "_cad_items" ? { ...source, filename } : source
    );
const bodyObservedSources: readonly CadSourceReference[] =
  bodyObservedDefinitions.map(({ symbol, sourceId }) => ({
    id: sourceId,
    filename,
    symbol,
  }));
const componentProfileSources: readonly CadSourceReference[] =
  componentProfileDefinitions.map(({ symbol, sourceId }) => ({
    id: sourceId,
    filename,
    symbol,
  }));
const occurrenceProfileSources: readonly CadSourceReference[] =
  occurrenceProfileDefinitions.map(({ symbol, sourceId }) => ({
    id: sourceId,
    filename,
    symbol,
  }));
const parameterProfileSources: readonly CadSourceReference[] =
  parameterProfileDefinitions.map(({ symbol, sourceId }) => ({
    id: sourceId,
    filename,
    symbol,
  }));
const documentDefinitions = cadDocumentDefinitions;
const documentSources = cadDocumentSources.filter(({ symbol }) =>
  [
    "_cad_document_cast",
    "_cad_document_design",
    "_cad_document_fusion",
  ].includes(symbol)
);
const frameFor = (data: JsonRecord): "context" | "component" | "root" =>
  data["frame"] === "component" || data["frame"] === "root"
    ? data["frame"]
    : "context";

const usesLength = (plan: ReturnType<typeof cadReferenceQueryPlan>): boolean =>
  plan.filterKeys.some((key) =>
    ["tolerance", "radius", "length", "position", "bbox", "level"].includes(key)
  );

const usesAngle = (plan: ReturnType<typeof cadReferenceQueryPlan>): boolean =>
  plan.filterKeys.includes("angleTolerance");

const usesPoint = (plan: ReturnType<typeof cadReferenceQueryPlan>): boolean =>
  plan.filterKeys.includes("position");

const observedContextConstructorBindings = {
  basic_reference_serializer: null,
  basic_reference_aliases: null,
  track_profile_selections: null,
  track_reference_scope: null,
} as const;

const queryCodeFor = (
  plan: ReturnType<typeof cadReferenceQueryPlan>
): string => {
  if (plan.requiresReferenceResolution)
    throw new Error(
      "Observed entity.stats edge planner would require an unselected reference resolver."
    );
  if (
    plan.scopeSymbol !== "_reference_query_scope_root" ||
    plan.componentSelection !== undefined
  )
    throw new Error(
      "Observed entity.stats edge planner requires its unscoped root query profile."
    );
  const source = cadReferenceQueryResolverSource(plan);
  const resolver = "\ndef _reference_query_resolve_for_plan(";
  const resolverOffset = source.indexOf(resolver);
  if (resolverOffset < 0)
    throw new Error("Reference query plan omitted its guarded resolver.");
  return [
    'def _reference_query_scope_root(ctx: object) -> "tuple[adsk.fusion.Component, adsk.fusion.Occurrence | None]":',
    '    return (_cad_cast("adsk.fusion.Component", getattr(ctx, "root")), None)',
    source.slice(0, resolverOffset).trimEnd(),
    "",
  ].join("\n");
};

const contextPlanFor = (plan: ReturnType<typeof cadReferenceQueryPlan>) => {
  const members = new Set(["assert_identity"]);
  if (usesLength(plan)) members.add("length");
  if (usesAngle(plan)) members.add("angle");
  if (usesPoint(plan)) members.add("point");
  return cadEntityContextMethodProjection(
    [...members],
    observedContextConstructorBindings
  );
};

const contextLines = (
  projection: ReturnType<typeof contextPlanFor>,
  kind?: NamedProfileKind
): readonly string[] => {
  if (kind === "parameter")
    return ["ctx = _EntityStatsParameterContext(doc, design)"];
  const className = projection.roots.includes("_CadQueryContext")
    ? "_CadQueryContext"
    : "CadContext";
  return [`ctx = ${className}(doc, design)`];
};

const queryRunnerCapture = (
  plan: ReturnType<typeof cadReferenceQueryPlan>
): readonly string[] => {
  const contextReasons = plan.filterKeys.some((key) =>
    ["axis", "position", "bbox", "level", "adjacency"].includes(key)
  );
  const parameters = contextReasons
    ? 'ctx: "CadContext", entity: "adsk.core.Base", filters: "JsonObject"'
    : 'entity: "adsk.core.Base", filters: "JsonObject"';
  const call = contextReasons
    ? "_entity_stats_original_reasons(ctx, entity, filters)"
    : "_entity_stats_original_reasons(entity, filters)";
  return [
    "rejected: list[dict[str, object]] = []",
    "_entity_stats_original_reasons = _reference_query_reasons_for_plan",
    `def _entity_stats_capture_reasons(${parameters}) -> "list[str]":`,
    `    reasons = ${call}`,
    "    if reasons:",
    "        rejected.append({'ref': _entity_stats_edge_reference(ctx, entity), 'reasons': reasons})",
    "    return reasons",
    "_reference_query_reasons_for_plan = _entity_stats_capture_reasons",
    "try:",
    "    matches, query_result = _reference_query_query_for_plan(ctx, data)",
    "finally:",
    "    _reference_query_reasons_for_plan = _entity_stats_original_reasons",
  ];
};

const bodyQueryRunnerCapture = (): readonly string[] => {
  return [
    "rejected: list[dict[str, object]] = []",
    "_entity_stats_original_reasons = _reference_query_reasons_for_plan",
    'def _entity_stats_capture_body_reasons(entity: "adsk.core.Base", filters: "JsonObject") -> "list[str]":',
    "    reasons = _entity_stats_original_reasons(entity, filters)",
    "    if reasons:",
    "        rejected.append({'ref': _entity_stats_body_reference(ctx, entity), 'reasons': reasons})",
    "    return reasons",
    "_reference_query_reasons_for_plan = _entity_stats_capture_body_reasons",
    "try:",
    "    matches, query_result = _reference_query_query_for_plan(ctx, data)",
    "finally:",
    "    _reference_query_reasons_for_plan = _entity_stats_original_reasons",
  ];
};

const bodySourcePlan = (args: {
  readonly root: CadObservedRoot;
  readonly plan: ReturnType<typeof cadReferenceQueryPlan>;
  readonly stage: BodyStage;
  readonly hasMatches: boolean;
}): Readonly<{
  roots: readonly string[];
  definitions: readonly CadSourceDefinition[];
  sources: readonly CadSourceReference[];
  typingSources: readonly CadSourceReference[];
  typeCheckSources: readonly CadSourceReference[];
}> => {
  const pinPlan = documentPlan(args.root);
  const observingQuery = args.stage === "body-query-observation";
  const executing = args.stage === "body-execute";
  const hasShape = args.hasMatches;
  const roots = [
    ...pinPlan.roots,
    "_cad_document_cast",
    "_cad_document_design",
    ...cadEntityRootBodyContextPlan.roots,
    "_entity_stats_body_proxy",
    "_entity_stats_body_reference",
    ...cadEntityBodyCandidatesPlan.roots,
    ...args.plan.roots.filter(
      (symbol) => symbol !== "_entity_resolve_reference_impl"
    ),
    ...(observingQuery
      ? ["_entity_stats_observe_bodies"]
      : [
          ...(hasShape ? ["_entity_stats_assert_observed_bodies"] : []),
          ...(executing
            ? ["_entity_stats_build_body_result", "_entity_statistics"]
            : []),
          ...(hasShape ? cadEntityBodyDescriptionPlan.roots : []),
        ]),
  ];
  const definitions = definitionMap([
    cadDocumentPinDefinitions,
    documentDefinitions,
    cadEntityRootBodyContextPlan.definitions,
    cadEntityBodyCandidatesPlan.definitions,
    ...(executing ? [cadEntityStatisticsDefinitionsForKind("body")] : []),
    args.plan.definitions,
    bodyObservedDefinitions,
    ...(!observingQuery && hasShape
      ? [cadEntityBodyDescriptionPlan.definitions]
      : []),
  ]);
  const sources = sourceMap([
    cadDocumentPinSources,
    documentSources,
    cadEntityRootBodyContextPlan.sources,
    cadEntityBodyCandidatesPlan.sources,
    args.plan.sources,
    cadEntityQuerySources,
    bodyObservedSources,
    ...(executing ? [cadEntityStatisticsSources] : []),
    ...(!observingQuery && hasShape
      ? [cadEntityBodyDescriptionPlan.sources]
      : []),
  ]);
  const typeCheckSources = sourceMap([
    cadDocumentPinTypingSources,
    cadDocumentTypingSources.filter(({ symbol }) =>
      ["Callable", "_CadProducts"].includes(symbol)
    ),
    cadEntityRootBodyContextPlan.typingSources,
    cadEntityBodyCandidatesPlan.typingSources,
    args.plan.typingSources,
    cadEntityQueryTypingSources,
    ...(executing ? [cadEntityStatisticsTypingSources] : []),
    ...(!observingQuery && hasShape
      ? [cadEntityBodyDescriptionPlan.typingSources]
      : []),
  ]);
  return {
    roots: [...new Set(roots)],
    definitions,
    sources,
    typingSources: [],
    typeCheckSources,
  };
};

const componentSourcePlan = (args: {
  readonly root: CadObservedRoot;
  readonly plan: ReturnType<typeof cadReferenceQueryPlan>;
  readonly projection: ReturnType<typeof contextPlanFor>;
  readonly stage: NamedProfileStage;
  readonly hasMatches: boolean;
}): Readonly<{
  roots: readonly string[];
  definitions: readonly CadSourceDefinition[];
  sources: readonly CadSourceReference[];
  typingSources: readonly CadSourceReference[];
  typeCheckSources: readonly CadSourceReference[];
}> => {
  const selection = args.plan.componentSelection;
  if (
    !selection ||
    selection.scopeSymbol !== "_component_scope_root" ||
    selection.candidateSymbol !== "_component_global_candidates" ||
    selection.directNameMatch !== true
  )
    throw new Error(
      "Observed entity.stats component planner requires the global name profile."
    );
  const pinPlan = documentPlan(args.root);
  const executing = args.stage === "component-execute";
  const roots = [
    ...pinPlan.roots,
    "_cad_document_cast",
    "_cad_document_design",
    ...args.projection.roots,
    "_component_global_candidates",
    "_component_query_identity",
    args.plan.expectSymbol,
    "_entity_in",
    "_entity_input_keys",
    "_entity_json_object",
    "_entity_name_filter",
    "_entity_name_reasons",
    "_entity_stats_component_reference",
    "_entity_stats_observe_components",
    "_entity_stats_query_component",
    ...(executing
      ? [
          "_cad_cast",
          "_entity_stats_build_named_profile_result",
          ...(args.hasMatches
            ? cadEntityComponentBoxDescriptionPlan.roots
            : []),
          "_entity_statistics_missing",
        ]
      : []),
  ];
  const definitions = definitionMap([
    cadDocumentPinDefinitions,
    documentDefinitions,
    args.projection.definitions,
    cadEntityContextDefinitions,
    args.plan.definitions,
    componentProfileDefinitions,
    ...(executing
      ? [
          cadEntityStatisticsDefinitionsForKind("component"),
          ...(args.hasMatches
            ? [cadEntityComponentBoxDescriptionPlan.definitions]
            : []),
        ]
      : []),
  ]);
  const sources = sourceMap([
    cadDocumentPinSources,
    documentSources,
    args.projection.sources,
    args.plan.sources,
    cadEntityContextSources,
    cadEntityQuerySources,
    componentProfileSources,
    ...(executing
      ? [
          cadEntityStatisticsSources,
          ...(args.hasMatches
            ? [cadEntityComponentBoxDescriptionPlan.sources]
            : []),
        ]
      : []),
  ]);
  const typeCheckSources = sourceMap([
    cadDocumentPinTypingSources,
    cadDocumentTypingSources.filter(({ symbol }) =>
      ["Callable", "_CadProducts"].includes(symbol)
    ),
    args.projection.typeCheckSources,
    args.plan.typingSources.filter(({ symbol }) => symbol !== "CadContext"),
    cadEntityQueryTypingSources,
    ...(executing && args.hasMatches
      ? [cadEntityComponentBoxDescriptionPlan.typeCheckSources]
      : []),
  ]);
  return {
    roots: [...new Set(roots)],
    definitions,
    sources,
    typingSources: [],
    typeCheckSources,
  };
};

const otherProfileSourcePlan = (args: {
  readonly root: CadObservedRoot;
  readonly kind: Exclude<NamedProfileKind, "component">;
  readonly plan: ReturnType<typeof cadReferenceQueryPlan>;
  readonly projection: ReturnType<typeof contextPlanFor>;
  readonly stage: NamedProfileStage;
  readonly hasMatches: boolean;
  readonly observedQuery?: NamedObservedQuery;
}): Readonly<{
  roots: readonly string[];
  definitions: readonly CadSourceDefinition[];
  sources: readonly CadSourceReference[];
  typingSources: readonly CadSourceReference[];
  typeCheckSources: readonly CadSourceReference[];
}> => {
  if (args.plan.queryKind !== args.kind)
    throw new Error(
      `Observed entity.stats ${args.kind} planner received a mismatched query plan.`
    );
  const executing = args.stage === "component-execute";
  const parameterContext = args.kind === "parameter";
  const enumeration =
    args.kind === "occurrence"
      ? cadEntityOccurrenceEnumerationPlan
      : cadEntityParameterEnumerationPlan;
  const profileDefinitions =
    args.kind === "occurrence"
      ? occurrenceProfileDefinitions
      : parameterProfileDefinitions;
  const profileSources =
    args.kind === "occurrence"
      ? occurrenceProfileSources
      : parameterProfileSources;
  const descriptorFunction =
    args.kind === "occurrence"
      ? "_entity_stats_occurrence_description"
      : args.observedQuery?.matches[0]?.["valueType"] === "text"
        ? "_entity_stats_text_parameter_description"
        : "_entity_stats_numeric_parameter_description";
  if (
    executing &&
    args.hasMatches &&
    args.kind === "parameter" &&
    (args.observedQuery === undefined ||
      args.observedQuery.matches.some(
        ({ valueType }) =>
          valueType !== args.observedQuery?.matches[0]?.["valueType"]
      ))
  )
    throw new Error(
      "Observed entity.stats parameter values do not share one description profile."
    );
  if (executing && args.hasMatches && args.observedQuery === undefined)
    throw new Error(
      "Observed entity.stats description requires its guarded query profile."
    );
  const queryFunction =
    args.kind === "occurrence"
      ? "_entity_stats_query_occurrence"
      : "_entity_stats_query_parameter";
  const observeFunction =
    args.kind === "occurrence"
      ? "_entity_stats_observe_occurrences"
      : "_entity_stats_observe_parameters";
  const referenceFunction =
    args.kind === "occurrence"
      ? "_entity_stats_occurrence_reference"
      : "_entity_stats_parameter_reference";
  const pinPlan = documentPlan(args.root);
  const roots = [
    ...pinPlan.roots,
    "_cad_document_cast",
    "_cad_document_design",
    ...(parameterContext ? [] : args.projection.roots),
    ...enumeration.roots,
    ...(parameterContext ? ["_EntityStatsParameterContext"] : []),
    args.plan.expectSymbol,
    ...(args.kind === "occurrence" ? ["_cad_cast"] : []),
    "_entity_input_keys",
    "_entity_json_object",
    "_entity_name_filter",
    "_entity_name_reasons",
    "_entity_in",
    queryFunction,
    observeFunction,
    referenceFunction,
    ...(args.kind === "occurrence"
      ? ["_entity_stats_component_reference"]
      : []),
    ...(executing
      ? [
          "_cad_cast",
          "_entity_stats_build_named_profile_result",
          "_entity_statistics_missing",
          ...(args.hasMatches ? [descriptorFunction] : []),
        ]
      : []),
  ];
  const definitions = definitionMap([
    cadDocumentPinDefinitions,
    documentDefinitions,
    ...(parameterContext
      ? []
      : [args.projection.definitions, cadEntityContextDefinitions]),
    args.plan.definitions,
    enumeration.definitions,
    profileDefinitions,
    ...(executing ? [cadEntityStatisticsDefinitionsForKind(args.kind)] : []),
  ]);
  const sources = sourceMap([
    cadDocumentPinSources,
    documentSources,
    ...(parameterContext ? [] : [args.projection.sources]),
    args.plan.sources,
    ...(parameterContext ? [] : [cadEntityContextSources]),
    cadEntityQuerySources,
    enumeration.sources,
    profileSources,
    ...(executing ? [cadEntityStatisticsSources] : []),
  ]);
  const typeCheckSources = sourceMap([
    cadDocumentPinTypingSources,
    cadDocumentTypingSources.filter(({ symbol }) =>
      ["Callable", "_CadProducts"].includes(symbol)
    ),
    ...(parameterContext ? [] : [args.projection.typeCheckSources]),
    args.plan.typingSources.filter(({ symbol }) => symbol !== "CadContext"),
    cadEntityQueryTypingSources,
    enumeration.typeCheckSources,
  ]);
  return {
    roots: [...new Set(roots)],
    definitions,
    sources,
    typingSources: [],
    typeCheckSources,
  };
};

const bodyQueryCodeFor = (
  plan: ReturnType<typeof cadReferenceQueryPlan>
): string => {
  if (plan.requiresReferenceResolution)
    throw new Error(
      "Observed entity.stats body planner would require an unselected reference resolver."
    );
  const source = cadReferenceQueryResolverSource(plan);
  const resolver = "\ndef _reference_query_resolve_for_plan(";
  const resolverOffset = source.indexOf(resolver);
  if (resolverOffset < 0)
    throw new Error("Body reference query plan omitted its guarded resolver.");
  return `${source.slice(0, resolverOffset).trimEnd()}\n`;
};

const bodyQueryGuard = (
  observedQuery: ObservedQuery,
  hasMatches: boolean
): readonly string[] => {
  const expectedQuery = JSON.stringify(JSON.stringify(observedQuery.query));
  const expectedRejected = JSON.stringify(
    JSON.stringify(observedQuery.rejected)
  );
  return [
    `expected_query_result = _cad_cast("JsonRecord", json.loads(${expectedQuery}))`,
    `expected_rejected = _cad_cast("list[JsonRecord]", json.loads(${expectedRejected}))`,
    "if query_result != expected_query_result or rejected != expected_rejected:",
    "    raise RuntimeError('Observed body query facts or rejection order changed')",
    "observed_matches = _cad_cast('list[JsonRecord]', json.loads(" +
      JSON.stringify(JSON.stringify(observedQuery.matches)) +
      "))",
    "expected_candidate_count = _cad_cast(int, expected_query_result['candidateCount'])",
    "observed_candidate_count = _cad_cast(int, query_result['candidateCount'])",
    ...(hasMatches
      ? [
          "_entity_stats_assert_observed_bodies(ctx, matches, observed_matches, expected_candidate_count, observed_candidate_count)",
        ]
      : [
          "if matches or observed_matches or expected_candidate_count != observed_candidate_count:",
          "    raise RuntimeError('Observed empty body selection changed')",
        ]),
  ];
};

const buildBodyWrapper = (args: {
  readonly root: CadObservedRoot;
  readonly data: JsonRecord;
  readonly query: JsonRecord;
  readonly binding: string;
  readonly plan: ReturnType<typeof cadReferenceQueryPlan>;
  readonly stage: BodyStage;
  readonly observedQuery?: ObservedQuery;
  readonly observedRows?: readonly JsonRecord[];
}): string => {
  const identity = documentIdentity(args.root);
  const pin = JSON.stringify(args.root.input.document);
  if (!pin) throw new Error("Observed entity.stats requires a document pin.");
  const pinPlan = documentPlan(args.root);
  const serializedData = JSON.stringify(args.data);
  const serializedQuery = JSON.stringify(args.query);
  const queryCode = bodyQueryCodeFor(args.plan);
  const constants = [
    `expected_document = ${JSON.stringify(identity)}`,
    `expected_build = ${JSON.stringify(args.root.buildId)}`,
    `expected_binding = ${JSON.stringify(args.binding)}`,
  ];
  const common = [
    "import json",
    "import adsk.core",
    "app = adsk.core.Application.get()",
    `document_pin: dict[str, object] = ${pin}`,
    ...pinPlan.selectionLines({ app: "app", pin: "document_pin" }),
    'doc = _cad_document_cast("adsk.core.Document", doc)',
    "design = _cad_document_design(doc)",
    ...constants,
    queryCode,
    "ctx = _cad_entity_root_body_context(doc, design)",
    "setattr(ctx, 'component', ctx.root)",
    "setattr(ctx, 'occurrence', None)",
    "setattr(ctx, '_proxy', _entity_stats_body_proxy)",
    `data = _cad_document_cast("JsonObject", json.loads(${JSON.stringify(serializedQuery)}))`,
  ];
  if (args.stage === "body-query-observation") {
    return [
      ...common,
      ...bodyQueryRunnerCapture(),
      "observed = _entity_stats_observe_bodies(ctx, matches)",
      "ctx.assert_identity()",
      "print(json.dumps({'stage': 'body-query-observation', 'version': 1, 'buildId': expected_build, 'binding': expected_binding, 'document': expected_document, 'candidateCount': query_result['candidateCount'], 'matches': observed, 'query': query_result, 'rejected': rejected}, allow_nan=False))",
      "",
    ].join("\n");
  }
  if (!args.observedQuery)
    throw new Error("Observed body plan requires its query observation.");
  const queryGuard = bodyQueryGuard(
    args.observedQuery,
    args.observedQuery.matches.length > 0
  );
  if (args.stage === "body-shape-observation") {
    return [
      ...common,
      ...bodyQueryRunnerCapture(),
      ...queryGuard,
      "rows = [_cad_cast('JsonRecord', _cad_entity_native_body_snapshot(_cad_cast('adsk.fusion.BRepBody', body), _entity_stats_body_reference(ctx, body))) for body in matches]",
      "ctx.assert_identity()",
      "print(json.dumps({'stage': 'body-shape-observation', 'version': 1, 'buildId': expected_build, 'binding': expected_binding, 'document': expected_document, 'candidateCount': query_result['candidateCount'], 'matches': observed_matches, 'query': query_result, 'rejected': rejected, 'rows': rows}, allow_nan=False))",
      "",
    ].join("\n");
  }
  if (!args.observedRows)
    throw new Error("Final body plan requires a shape observation.");
  return [
    ...common,
    ...bodyQueryRunnerCapture(),
    ...queryGuard,
    `input_data = _cad_document_cast("JsonObject", json.loads(${JSON.stringify(serializedData)}))`,
    `observed_rows = _cad_cast("list[JsonRecord]", json.loads(${JSON.stringify(JSON.stringify(args.observedRows))}))`,
    ...(args.observedQuery.matches.length > 0
      ? [
          "rows = [_cad_cast('JsonRecord', _cad_entity_native_body_snapshot(_cad_cast('adsk.fusion.BRepBody', body), _entity_stats_body_reference(ctx, body))) for body in matches]",
        ]
      : ["rows = _cad_cast('list[JsonRecord]', [])"]),
    "if rows != observed_rows:",
    "    raise RuntimeError('Observed body shape or order changed')",
    "result = _entity_stats_build_body_result(ctx, input_data, matches, query_result, _cad_cast('list[JsonRecord]', rejected), rows)",
    "ctx.assert_identity()",
    "print(json.dumps(result, allow_nan=False))",
    "",
  ].join("\n");
};

const buildWrapper = (args: {
  readonly root: CadObservedRoot;
  readonly data: JsonRecord;
  readonly query: JsonRecord;
  readonly binding: string;
  readonly plan: ReturnType<typeof cadReferenceQueryPlan>;
  readonly projection: ReturnType<typeof contextPlanFor>;
  readonly stage: Stage;
  readonly observedQuery?: ObservedQuery;
  readonly observedRows?: readonly JsonRecord[];
  readonly geometryTypes?: readonly string[];
}): string => {
  const identity = documentIdentity(args.root);
  const pin = JSON.stringify(args.root.input.document);
  if (!pin) throw new Error("Observed entity.stats requires a document pin.");
  const pinPlan = documentPlan(args.root);
  const serializedData = JSON.stringify(args.data);
  const serializedQuery = JSON.stringify(args.query);
  const queryCode = queryCodeFor(args.plan);
  const constants = [
    `expected_document = ${JSON.stringify(identity)}`,
    `expected_build = ${JSON.stringify(args.root.buildId)}`,
    `expected_binding = ${JSON.stringify(args.binding)}`,
  ];
  const common = [
    "import json",
    "import adsk.core",
    "app = adsk.core.Application.get()",
    `document_pin: dict[str, object] = ${pin}`,
    ...pinPlan.selectionLines({ app: "app", pin: "document_pin" }),
    'doc = _cad_document_cast("adsk.core.Document", doc)',
    "design = _cad_document_design(doc)",
    ...constants,
    queryCode,
    ...contextLines(args.projection),
    "setattr(ctx, '_proxy', _entity_stats_native_proxy)",
    "ctx.assert_identity()",
    `data = _cad_document_cast("JsonObject", json.loads(${JSON.stringify(serializedQuery)}))`,
  ];
  if (args.stage === "query-observation") {
    return [
      ...common,
      ...queryRunnerCapture(args.plan),
      "matches, query_result = _reference_query_query_for_plan(ctx, data)",
      "observed = _entity_stats_observe_edge_matches(ctx, matches)",
      "ctx.assert_identity()",
      "print(json.dumps({'stage': 'edge-query-observation', 'version': 1, 'buildId': expected_build, 'binding': expected_binding, 'document': expected_document, 'candidateCount': query_result['candidateCount'], 'matches': observed, 'query': query_result, 'rejected': rejected}, allow_nan=False))",
      "",
    ].join("\n");
  }
  if (!args.observedQuery)
    throw new Error("Observed edge plan requires its query observation.");
  const frame = frameFor(args.data);
  const hasDescriptions = Boolean(args.geometryTypes?.length);
  const expectedQuery = JSON.stringify(
    JSON.stringify(args.observedQuery.query)
  );
  const expectedRejected = JSON.stringify(
    JSON.stringify(args.observedQuery.rejected)
  );
  const selectionValidator = args.observedQuery.matches.length
    ? "_entity_stats_assert_observed_edges"
    : "_entity_stats_assert_empty_edges";
  const queryGuard = [
    `expected_query_result = _cad_cast("JsonRecord", json.loads(${expectedQuery}))`,
    `expected_rejected = _cad_cast("list[JsonRecord]", json.loads(${expectedRejected}))`,
    "if query_result != expected_query_result or rejected != expected_rejected:",
    "    raise RuntimeError('Observed edge query facts or rejection order changed')",
    "observed_matches = _cad_cast('list[JsonRecord]', json.loads(" +
      JSON.stringify(JSON.stringify(args.observedQuery.matches)) +
      "))",
    "expected_candidate_count = _cad_cast(int, expected_query_result['candidateCount'])",
    "observed_candidate_count = _cad_cast(int, query_result['candidateCount'])",
    `selection_validator = ${selectionValidator}`,
    "selection_validator(ctx, matches, observed_matches, expected_candidate_count, observed_candidate_count)",
  ];
  const describeLines = hasDescriptions
    ? [
        'def describe_edge(edge: "adsk.core.Base") -> "JsonRecord":',
        ...(args.geometryTypes ?? []).flatMap((geometryType) => {
          const descriptor =
            geometryProfiles[geometryType as GeometryType]?.symbol;
          if (!descriptor)
            throw new Error(
              `No minimal edge description serializer is available for ${geometryType}.`
            );
          return [
            `    if _cad_type(_cad_cast("adsk.core.Base", getattr(edge, "geometry"))) == ${JSON.stringify(geometryType)}:`,
            `        return _entity_stats_describe_native_edge(ctx, edge, frame, ${descriptor})`,
          ];
        }),
        "    raise ValueError('Observed edge geometry profile changed')",
        "rows = [describe_edge(edge) for edge in matches]",
      ]
    : ["rows = []"];
  if (args.stage === "geometry-observation") {
    return [
      ...common,
      ...queryRunnerCapture(args.plan),
      ...queryGuard,
      `frame = ${JSON.stringify(frame)}`,
      ...describeLines,
      "ctx.assert_identity()",
      "print(json.dumps({'stage': 'edge-geometry-observation', 'version': 1, 'buildId': expected_build, 'binding': expected_binding, 'document': expected_document, 'candidateCount': query_result['candidateCount'], 'matches': observed_matches, 'query': query_result, 'rejected': rejected, 'rows': rows}, allow_nan=False))",
      "",
    ].join("\n");
  }
  if (!args.observedRows)
    throw new Error("Final edge plan requires a geometry observation.");
  const resultBuilder = hasDescriptions
    ? "_entity_stats_build_observed_edge_result"
    : "_entity_stats_build_empty_edge_result";
  return [
    ...common,
    ...queryRunnerCapture(args.plan),
    ...queryGuard,
    `input_data = _cad_document_cast("JsonObject", json.loads(${JSON.stringify(serializedData)}))`,
    `observed_rows = _cad_cast("list[JsonRecord]", json.loads(${JSON.stringify(JSON.stringify(args.observedRows))}))`,
    `frame = ${JSON.stringify(frame)}`,
    ...describeLines,
    "if rows != observed_rows:",
    "    raise RuntimeError('Observed edge geometry facts or order changed')",
    `result = ${resultBuilder}(`,
    "    ctx, input_data, matches, query_result, _cad_cast('Sequence[JsonRecord]', rejected), observed_matches,",
    "    expected_candidate_count, frame, selection_validator,",
    ...(hasDescriptions ? ["    rows,"] : []),
    ")",
    "ctx.assert_identity()",
    "print(json.dumps(result, allow_nan=False))",
    "",
  ].join("\n");
};

const buildComponentWrapper = (args: {
  readonly kind: NamedProfileKind;
  readonly root: CadObservedRoot;
  readonly data: JsonRecord;
  readonly query: JsonRecord;
  readonly binding: string;
  readonly plan: ReturnType<typeof cadReferenceQueryPlan>;
  readonly projection: ReturnType<typeof contextPlanFor>;
  readonly stage: NamedProfileStage;
  readonly observedQuery?: NamedObservedQuery;
}): string => {
  const identity = documentIdentity(args.root);
  const pin = JSON.stringify(args.root.input.document);
  if (!pin) throw new Error("Observed entity.stats requires a document pin.");
  const pinPlan = documentPlan(args.root);
  const serializedData = JSON.stringify(args.data);
  const serializedQuery = JSON.stringify(args.query);
  const queryFunction =
    args.kind === "component"
      ? "_entity_stats_query_component"
      : args.kind === "occurrence"
        ? "_entity_stats_query_occurrence"
        : "_entity_stats_query_parameter";
  const observeFunction =
    args.kind === "component"
      ? "_entity_stats_observe_components"
      : args.kind === "occurrence"
        ? "_entity_stats_observe_occurrences"
        : "_entity_stats_observe_parameters";
  const referenceFunction =
    args.kind === "component"
      ? "_entity_stats_component_reference"
      : args.kind === "occurrence"
        ? "_entity_stats_occurrence_reference"
        : "_entity_stats_parameter_reference";
  const parameterDescription =
    args.observedQuery?.matches[0]?.["valueType"] === "text"
      ? "_entity_stats_text_parameter_description"
      : "_entity_stats_numeric_parameter_description";
  const descriptionExpression =
    args.kind === "component"
      ? "_cad_entity_component_box_snapshot(_cad_cast('adsk.fusion.Component', entity), reference)"
      : args.kind === "occurrence"
        ? "_entity_stats_occurrence_description(_cad_cast('adsk.fusion.Occurrence', entity), reference)"
        : `${parameterDescription}(_cad_cast('adsk.fusion.UserParameter', entity), reference)`;
  const describedRow =
    args.kind === "component"
      ? `_cad_cast('JsonRecord', ${descriptionExpression})`
      : descriptionExpression;
  const referenceCall =
    args.kind === "parameter"
      ? `${referenceFunction}(entity)`
      : `${referenceFunction}(ctx, entity)`;
  const constants = [
    `expected_document = ${JSON.stringify(identity)}`,
    `expected_build = ${JSON.stringify(args.root.buildId)}`,
    `expected_binding = ${JSON.stringify(args.binding)}`,
  ];
  const common = [
    "import json",
    "import adsk.core",
    "app = adsk.core.Application.get()",
    `document_pin: dict[str, object] = ${pin}`,
    ...pinPlan.selectionLines({ app: "app", pin: "document_pin" }),
    'doc = _cad_document_cast("adsk.core.Document", doc)',
    "design = _cad_document_design(doc)",
    ...constants,
    ...contextLines(args.projection, args.kind),
    `data = _cad_document_cast("JsonObject", json.loads(${JSON.stringify(serializedQuery)}))`,
    `matches, query_result, rejected = ${queryFunction}(ctx, data, ${args.plan.expectSymbol})`,
  ];
  if (args.stage === "component-query-observation") {
    return [
      ...common,
      `observed_matches = ${observeFunction}(ctx, matches)`,
      "ctx.assert_identity()",
      "print(json.dumps({'stage': 'component-query-observation', 'version': 1, 'buildId': expected_build, 'binding': expected_binding, 'document': expected_document, 'candidateCount': query_result['candidateCount'], 'matches': observed_matches, 'query': query_result, 'rejected': rejected}, allow_nan=False))",
      "",
    ].join("\n");
  }
  if (!args.observedQuery)
    throw new Error("Observed component plan requires its query observation.");
  const expectedQuery = JSON.stringify(
    JSON.stringify(args.observedQuery.query)
  );
  const expectedRejected = JSON.stringify(
    JSON.stringify(args.observedQuery.rejected)
  );
  const expectedMatches = JSON.stringify(
    JSON.stringify(args.observedQuery.matches)
  );
  const { expect } = args.observedQuery;
  const expectLiteral = `{'min': ${expect.min ?? "None"}, 'max': ${expect.max ?? "None"}, 'passed': ${expect.passed ? "True" : "False"}}`;
  const hasMatches = args.observedQuery.matches.length > 0;
  const resultMetadata = namedProfileResultMetadata[args.kind];
  return [
    ...common,
    `expected_query_result = _cad_cast("JsonRecord", json.loads(${expectedQuery}))`,
    `expected_rejected = _cad_cast("list[JsonRecord]", json.loads(${expectedRejected}))`,
    "if query_result != expected_query_result or rejected != expected_rejected:",
    "    raise RuntimeError('Observed named-profile query facts or rejection order changed')",
    `expected_matches = _cad_cast("list[JsonRecord]", json.loads(${expectedMatches}))`,
    `observed_matches = ${observeFunction}(ctx, matches)`,
    "if observed_matches != expected_matches:",
    "    raise RuntimeError('Observed named-profile identities or order changed')",
    `references = [${referenceCall} for entity in matches]`,
    ...(hasMatches
      ? [
          `rows = [${describedRow} for entity, reference in zip(matches, references)]`,
        ]
      : ["rows = _cad_cast('list[JsonRecord]', [])"]),
    `input_data = _cad_cast("JsonObject", json.loads(${JSON.stringify(serializedData)}))`,
    `expect = _cad_cast('JsonRecord', ${expectLiteral})`,
    `ambiguous = ${args.observedQuery.ambiguous ? "True" : "False"}`,
    `result = _entity_stats_build_named_profile_result(doc, input_data, matches, query_result, _cad_cast('Sequence[JsonRecord]', rejected), references, rows, expect, ambiguous, ${JSON.stringify(resultMetadata.method)}, ${JSON.stringify(resultMetadata.limitations)})`,
    "ctx.assert_identity()",
    "print(json.dumps(result, allow_nan=False))",
    "",
  ].join("\n");
};

const edgeStatisticsDefinitionsForGeometryTypes = (
  geometryTypes: readonly string[]
): readonly CadSourceDefinition[] => {
  const hasRadius = geometryTypes.some(
    (geometryType) => geometryType === "Arc3D" || geometryType === "Circle3D"
  );
  return cadEntityStatisticsDefinitionsForKind("edge").map((definition) =>
    definition.symbol === "_entity_statistics" && !hasRadius
      ? {
          ...definition,
          dependencies: definition.dependencies.filter(
            ({ symbol }) => symbol !== "_entity_stat_radius_known"
          ),
        }
      : definition
  );
};

const edgeStatisticsSourcesForGeometryTypes = (
  geometryTypes: readonly string[]
): readonly CadSourceReference[] => {
  const hasRadius = geometryTypes.some(
    (geometryType) => geometryType === "Arc3D" || geometryType === "Circle3D"
  );
  return hasRadius
    ? cadEntityStatisticsSources
    : cadEntityStatisticsSources.filter(
        ({ id }) => id !== "shared.query-statistics.radius-known"
      );
};

const sourcePlan = (args: {
  readonly root: CadObservedRoot;
  readonly data: JsonRecord;
  readonly query: JsonRecord;
  readonly plan: ReturnType<typeof cadReferenceQueryPlan>;
  readonly projection: ReturnType<typeof contextPlanFor>;
  readonly stage: Stage;
  readonly geometryTypes: readonly string[];
}): Readonly<{
  roots: readonly string[];
  definitions: readonly CadSourceDefinition[];
  sources: readonly CadSourceReference[];
  typingSources: readonly CadSourceReference[];
  typeCheckSources: readonly CadSourceReference[];
}> => {
  const pinPlan = documentPlan(args.root);
  const descriptionPlans = args.geometryTypes.map((geometryType) => {
    const profile = geometryProfiles[geometryType as GeometryType];
    if (!profile)
      throw new Error(
        `No minimal edge description serializer is available for ${geometryType}.`
      );
    return profile.plan;
  });
  const observingQuery = args.stage === "query-observation";
  const executing = args.stage === "execute";
  const hasDescriptions = args.geometryTypes.length > 0;
  const roots = [
    ...pinPlan.roots,
    "_cad_document_cast",
    "_cad_document_design",
    ...args.projection.roots,
    "_entity_stats_native_proxy",
    "_entity_stats_edge_reference",
    ...args.plan.roots.filter(
      (symbol) =>
        symbol !== "_entity_resolve_reference_impl" &&
        symbol !== "_reference_query_scope_root"
    ),
    ...(observingQuery
      ? ["_cad_type", "_entity_stats_observe_edge_matches"]
      : [
          hasDescriptions
            ? "_entity_stats_assert_observed_edges"
            : "_entity_stats_assert_empty_edges",
          ...(executing
            ? [
                "_entity_statistics",
                hasDescriptions
                  ? "_entity_stats_build_observed_edge_result"
                  : "_entity_stats_build_empty_edge_result",
              ]
            : []),
          ...(hasDescriptions
            ? [
                "_entity_stats_describe_native_edge",
                ...cadEntityNativeEdgeDescriptionPlan.roots,
                ...descriptionPlans.flatMap(
                  ({ roots: profileRoots }) => profileRoots
                ),
              ]
            : []),
        ]),
  ];
  const definitions = definitionMap([
    cadDocumentPinDefinitions,
    documentDefinitions,
    args.projection.definitions,
    cadEntityContextDefinitions,
    ...(executing
      ? [edgeStatisticsDefinitionsForGeometryTypes(args.geometryTypes)]
      : []),
    args.plan.definitions,
    observedDefinitions,
    ...(!observingQuery && hasDescriptions
      ? [
          cadEntityNativeEdgeDescriptionPlan.definitions,
          ...descriptionPlans.map(
            // The wrapper provides runtime adsk.core; quoted profile types need no adsk.fusion binding.
            ({ definitions: profileDefinitions }) =>
              profileDefinitions
                .filter(({ symbol }) => symbol !== "adsk")
                .map((definition) => ({
                  ...definition,
                  dependencies: definition.dependencies.filter(
                    ({ symbol }) => symbol !== "adsk"
                  ),
                }))
          ),
        ]
      : []),
  ]);
  const sources = sourceMap([
    cadDocumentPinSources,
    documentSources,
    edgeEntityContextSources,
    args.projection.sources,
    args.plan.sources,
    cadEntityQuerySources,
    observedSources,
    ...(executing
      ? [edgeStatisticsSourcesForGeometryTypes(args.geometryTypes)]
      : []),
    ...(!observingQuery && hasDescriptions
      ? [
          cadEntityNativeEdgeDescriptionPlan.sources,
          ...descriptionPlans.map(
            ({ sources: profileSources }) => profileSources
          ),
        ]
      : []),
  ]);
  const typeCheckSources = sourceMap([
    cadDocumentPinTypingSources,
    cadDocumentTypingSources.filter(({ symbol }) =>
      ["Callable", "_CadProducts"].includes(symbol)
    ),
    cadEntityContextTypingSources,
    args.plan.typingSources,
    cadEntityQueryTypingSources,
    ...(executing ? [cadEntityStatisticsTypingSources] : []),
    args.projection.typeCheckSources,
    ...(!observingQuery && hasDescriptions
      ? [cadEntityNativeEdgeDescriptionPlan.typeCheckSources]
      : []),
  ]);
  return {
    roots: [...new Set(roots)],
    definitions,
    sources,
    typingSources: [],
    typeCheckSources,
  };
};

const prepareStep = (
  sourceRoot: string,
  root: CadObservedRoot,
  index: number,
  wrapper: string,
  plan: ReturnType<typeof cadReferenceQueryPlan>,
  projection: ReturnType<typeof contextPlanFor>,
  stage: Stage,
  data: JsonRecord,
  query: JsonRecord,
  geometryTypes: readonly string[]
): PreparedStep => {
  const selected = sourcePlan({
    root,
    data,
    query,
    plan,
    projection,
    stage,
    geometryTypes,
  });
  const method: CadMethodModule = {
    operation,
    resultMode: "none",
    activateDocument: false,
    documentBinding: "__swarm_document__",
    roots: selected.roots,
    conditions: documentPlan(root).conditions,
    definitions: [],
    sources: [],
    selectSourcePlan: (input) => {
      if (
        canonical(input.data) !== canonical(root.input.data) ||
        canonical(input.document) !== canonical(root.input.document)
      )
        throw new Error(
          "Observed entity.stats source plan differs from its bound request."
        );
      return {
        definitions: selected.definitions,
        sources: selected.sources,
      };
    },
    typingSources: selected.typingSources,
    typeCheckSources: selected.typeCheckSources,
    buildWrapper: () => wrapper,
  };
  const runtime = createCadRuntime({
    sourceRoot,
    methods: [method],
    detachTypeCheckSources: true,
  });
  const prepared = runtime.prepare({
    operation,
    data: root.input.data,
    document: root.input.document,
    requestId: cadObservedChildRequestId(root, index),
    ...(root.input.timeoutMs === undefined
      ? {}
      : { timeoutMs: root.input.timeoutMs }),
  });
  return {
    request: prepared.request,
    sourceHash: prepared.sourceHash,
    ...(prepared.typeCheckPrelude === undefined
      ? {}
      : { typeCheckPrelude: prepared.typeCheckPrelude }),
  };
};

const prepareBodyStep = (
  sourceRoot: string,
  root: CadObservedRoot,
  index: number,
  wrapper: string,
  plan: ReturnType<typeof cadReferenceQueryPlan>,
  stage: BodyStage,
  hasMatches: boolean
): PreparedStep => {
  const selected = bodySourcePlan({
    root,
    plan,
    stage,
    hasMatches,
  });
  const method: CadMethodModule = {
    operation,
    resultMode: "none",
    activateDocument: false,
    documentBinding: "__swarm_document__",
    roots: selected.roots,
    conditions: documentPlan(root).conditions,
    definitions: [],
    sources: [],
    selectSourcePlan: (input) => {
      if (
        canonical(input.data) !== canonical(root.input.data) ||
        canonical(input.document) !== canonical(root.input.document)
      )
        throw new Error(
          "Observed entity.stats body source plan differs from its bound request."
        );
      return {
        definitions: selected.definitions,
        sources: selected.sources,
      };
    },
    typingSources: selected.typingSources,
    typeCheckSources: selected.typeCheckSources,
    buildWrapper: () => wrapper,
  };
  const runtime = createCadRuntime({
    sourceRoot,
    methods: [method],
    detachTypeCheckSources: true,
  });
  const prepared = runtime.prepare({
    operation,
    data: root.input.data,
    document: root.input.document,
    requestId: cadObservedChildRequestId(root, index),
    ...(root.input.timeoutMs === undefined
      ? {}
      : { timeoutMs: root.input.timeoutMs }),
  });
  return {
    request: prepared.request,
    sourceHash: prepared.sourceHash,
    ...(prepared.typeCheckPrelude === undefined
      ? {}
      : { typeCheckPrelude: prepared.typeCheckPrelude }),
  };
};

const prepareNamedProfileStep = (
  sourceRoot: string,
  root: CadObservedRoot,
  kind: NamedProfileKind,
  index: number,
  wrapper: string,
  plan: ReturnType<typeof cadReferenceQueryPlan>,
  projection: ReturnType<typeof contextPlanFor>,
  stage: NamedProfileStage,
  hasMatches: boolean,
  observedQuery?: NamedObservedQuery
): PreparedStep => {
  const selected =
    kind === "component"
      ? componentSourcePlan({
          root,
          plan,
          projection,
          stage,
          hasMatches,
        })
      : otherProfileSourcePlan({
          root,
          kind,
          plan,
          projection,
          stage,
          hasMatches,
          ...(observedQuery === undefined ? {} : { observedQuery }),
        });
  const method: CadMethodModule = {
    operation,
    resultMode: "none",
    activateDocument: false,
    documentBinding: "__swarm_document__",
    roots: selected.roots,
    conditions: documentPlan(root).conditions,
    definitions: [],
    sources: [],
    selectSourcePlan: (input) => {
      if (
        canonical(input.data) !== canonical(root.input.data) ||
        canonical(input.document) !== canonical(root.input.document)
      )
        throw new Error(
          "Observed entity.stats named-profile source plan differs from its bound request."
        );
      return {
        definitions: selected.definitions,
        sources: selected.sources,
      };
    },
    typingSources: selected.typingSources,
    typeCheckSources: selected.typeCheckSources,
    buildWrapper: () => wrapper,
  };
  const runtime = createCadRuntime({
    sourceRoot,
    methods: [method],
    detachTypeCheckSources: true,
  });
  const prepared = runtime.prepare({
    operation,
    data: root.input.data,
    document: root.input.document,
    requestId: cadObservedChildRequestId(root, index),
    ...(root.input.timeoutMs === undefined
      ? {}
      : { timeoutMs: root.input.timeoutMs }),
  });
  return {
    request: prepared.request,
    sourceHash: prepared.sourceHash,
    ...(prepared.typeCheckPrelude === undefined
      ? {}
      : { typeCheckPrelude: prepared.typeCheckPrelude }),
  };
};

const decodeResult = (result: JsonValue): JsonValue => {
  if (
    !isRecord(result) ||
    typeof result["stdout"] !== "string" ||
    result["stderr"] !== "" ||
    result["returnValue"] !== null
  )
    throw new Error("Invalid entity.stats edge observation result.");
  return JSON.parse(result["stdout"]) as JsonValue;
};

const decodeObservationEnvelope = (
  result: JsonValue,
  root: CadObservedRoot,
  binding: string,
  stage:
    | "edge-query-observation"
    | "edge-geometry-observation"
    | "body-query-observation"
    | "body-shape-observation"
    | "component-query-observation",
  keys: string
): JsonRecord => {
  const decoded = decodeResult(result);
  const identity = documentIdentity(root);
  if (
    !isRecord(decoded) ||
    Object.keys(decoded).sort().join(",") !== keys ||
    decoded["stage"] !== stage ||
    decoded["version"] !== 1 ||
    decoded["buildId"] !== root.buildId ||
    decoded["binding"] !== binding ||
    !isRecord(decoded["document"]) ||
    decoded["document"]["name"] !== identity.name ||
    decoded["document"]["creationId"] !== identity.creationId ||
    !Number.isInteger(decoded["candidateCount"]) ||
    (decoded["candidateCount"] as number) < 0
  )
    throw new Error(
      "Entity.stats observation has a foreign binding or schema."
    );
  return decoded;
};

const decodeQueryObservation = (
  result: JsonValue,
  root: CadObservedRoot,
  binding: string
): ObservedQuery => {
  const decoded = decodeObservationEnvelope(
    result,
    root,
    binding,
    "edge-query-observation",
    "binding,buildId,candidateCount,document,matches,query,rejected,stage,version"
  );
  if (
    !Array.isArray(decoded["matches"]) ||
    !isRecord(decoded["query"]) ||
    Object.keys(decoded["query"]).sort().join(",") !==
      "candidateCount,count,expect,status,success" ||
    decoded["query"]["candidateCount"] !== decoded["candidateCount"] ||
    !Number.isInteger(decoded["query"]["count"]) ||
    decoded["query"]["count"] !== decoded["matches"].length ||
    typeof decoded["query"]["success"] !== "boolean" ||
    !["pass", "fail"].includes(String(decoded["query"]["status"])) ||
    !Array.isArray(decoded["rejected"])
  )
    throw new Error("Entity.stats query observation has an invalid shape.");
  const matches = decoded["matches"];
  for (const match of matches) {
    if (
      !isRecord(match) ||
      Object.keys(match).sort().join(",") !== "entityType,geometryType,token" ||
      typeof match["token"] !== "string" ||
      !match["token"] ||
      match["entityType"] !== "adsk::fusion::BRepEdge" ||
      typeof match["geometryType"] !== "string"
    )
      throw new Error("Entity.stats observation has an invalid edge shape.");
    if (!Object.hasOwn(geometryProfiles, String(match["geometryType"])))
      throw new Error(
        `No minimal edge description serializer is available for ${String(match["geometryType"])}.`
      );
  }
  const rejected = decoded["rejected"];
  for (const item of rejected) {
    if (
      !isRecord(item) ||
      Object.keys(item).sort().join(",") !== "reasons,ref" ||
      !isRecord(item["ref"]) ||
      !Array.isArray(item["reasons"]) ||
      item["reasons"].some((reason) => typeof reason !== "string")
    )
      throw new Error(
        "Entity.stats rejection observation has an invalid shape."
      );
  }
  return {
    candidateCount: decoded["candidateCount"] as number,
    matches,
    query: decoded["query"],
    rejected,
  };
};

const decodeGeometryObservation = (
  result: JsonValue,
  root: CadObservedRoot,
  binding: string,
  expected: ObservedQuery
): readonly JsonRecord[] => {
  const decoded = decodeObservationEnvelope(
    result,
    root,
    binding,
    "edge-geometry-observation",
    "binding,buildId,candidateCount,document,matches,query,rejected,rows,stage,version"
  );
  if (
    decoded["candidateCount"] !== expected.candidateCount ||
    canonical(decoded["matches"]) !== canonical(expected.matches) ||
    canonical(decoded["query"]) !== canonical(expected.query) ||
    canonical(decoded["rejected"]) !== canonical(expected.rejected) ||
    !Array.isArray(decoded["rows"]) ||
    decoded["rows"].length !== expected.matches.length
  )
    throw new Error(
      "Entity.stats geometry observation differs from its guarded query."
    );
  const rows = decoded["rows"];
  for (let index = 0; index < rows.length; index += 1) {
    const row = rows[index];
    const match = expected.matches[index];
    if (
      !isRecord(row) ||
      !isRecord(row["geometry"]) ||
      row["geometry"]["type"] !== match?.["geometryType"]
    )
      throw new Error("Entity.stats geometry observation has an invalid row.");
  }
  return rows;
};

const decodeBodyQueryObservation = (
  result: JsonValue,
  root: CadObservedRoot,
  binding: string
): ObservedQuery => {
  const decoded = decodeObservationEnvelope(
    result,
    root,
    binding,
    "body-query-observation",
    "binding,buildId,candidateCount,document,matches,query,rejected,stage,version"
  );
  if (
    !Array.isArray(decoded["matches"]) ||
    !isRecord(decoded["query"]) ||
    Object.keys(decoded["query"]).sort().join(",") !==
      "candidateCount,count,expect,status,success" ||
    decoded["query"]["candidateCount"] !== decoded["candidateCount"] ||
    !Number.isInteger(decoded["query"]["count"]) ||
    decoded["query"]["count"] !== decoded["matches"].length ||
    typeof decoded["query"]["success"] !== "boolean" ||
    !["pass", "fail"].includes(String(decoded["query"]["status"])) ||
    !Array.isArray(decoded["rejected"])
  )
    throw new Error(
      "Entity.stats body query observation has an invalid shape."
    );
  for (const match of decoded["matches"]) {
    if (
      !isRecord(match) ||
      Object.keys(match).sort().join(",") !== "entityType,owner,token" ||
      match["entityType"] !== "adsk::fusion::BRepBody" ||
      typeof match["token"] !== "string" ||
      !match["token"] ||
      !isRecord(match["owner"]) ||
      Object.keys(match["owner"]).sort().join(",") !== "kind,name" ||
      match["owner"]["kind"] !== "component" ||
      match["owner"]["name"] !== "root"
    )
      throw new Error("Entity.stats body observation has an invalid shape.");
  }
  for (const item of decoded["rejected"]) {
    if (
      !isRecord(item) ||
      Object.keys(item).sort().join(",") !== "reasons,ref" ||
      !isRecord(item["ref"]) ||
      item["ref"]["kind"] !== "body" ||
      !Array.isArray(item["reasons"]) ||
      item["reasons"].some((reason) => typeof reason !== "string")
    )
      throw new Error(
        "Entity.stats body rejection observation has an invalid shape."
      );
  }
  return {
    candidateCount: decoded["candidateCount"] as number,
    matches: decoded["matches"],
    query: decoded["query"],
    rejected: decoded["rejected"],
  };
};

const decodeBodyShapeObservation = (
  result: JsonValue,
  root: CadObservedRoot,
  binding: string,
  expected: ObservedQuery
): readonly JsonRecord[] => {
  const decoded = decodeObservationEnvelope(
    result,
    root,
    binding,
    "body-shape-observation",
    "binding,buildId,candidateCount,document,matches,query,rejected,rows,stage,version"
  );
  if (
    decoded["candidateCount"] !== expected.candidateCount ||
    canonical(decoded["matches"]) !== canonical(expected.matches) ||
    canonical(decoded["query"]) !== canonical(expected.query) ||
    canonical(decoded["rejected"]) !== canonical(expected.rejected) ||
    !Array.isArray(decoded["rows"]) ||
    decoded["rows"].length !== expected.matches.length
  )
    throw new Error(
      "Entity.stats body shape observation differs from its guarded query."
    );
  const rows = decoded["rows"];
  for (let index = 0; index < rows.length; index += 1) {
    const row = rows[index];
    const match = expected.matches[index];
    if (
      !isRecord(row) ||
      Object.keys(row).sort().join(",") !==
        "area,boundingBox,component,isSolid,isValid,isVisible,kind,name,objectType,token,volume" ||
      row["token"] !== match?.["token"] ||
      row["kind"] !== "body" ||
      row["objectType"] !== "adsk::fusion::BRepBody" ||
      row["component"] === undefined ||
      row["isValid"] !== true ||
      typeof row["isVisible"] !== "boolean" ||
      typeof row["isSolid"] !== "boolean"
    )
      throw new Error(
        "Entity.stats body shape observation has an invalid row."
      );
  }
  return rows;
};

const decodeNamedProfileQueryObservation = (
  result: JsonValue,
  root: CadObservedRoot,
  binding: string,
  kind: NamedProfileKind
): NamedObservedQuery => {
  const decoded = decodeObservationEnvelope(
    result,
    root,
    binding,
    "component-query-observation",
    "binding,buildId,candidateCount,document,matches,query,rejected,stage,version"
  );
  const expectedObjectType = {
    component: "adsk::fusion::Component",
    occurrence: "adsk::fusion::Occurrence",
    parameter: "adsk::fusion::UserParameter",
  }[kind];
  if (
    !Array.isArray(decoded["matches"]) ||
    !Number.isInteger(decoded["candidateCount"]) ||
    (decoded["candidateCount"] as number) < 0 ||
    !isRecord(decoded["query"]) ||
    Object.keys(decoded["query"]).sort().join(",") !==
      "candidateCount,count,expect,status,success" ||
    decoded["query"]["candidateCount"] !== decoded["candidateCount"] ||
    !Number.isInteger(decoded["query"]["count"]) ||
    decoded["query"]["count"] !== decoded["matches"].length ||
    typeof decoded["query"]["success"] !== "boolean" ||
    !["pass", "fail"].includes(String(decoded["query"]["status"])) ||
    !Array.isArray(decoded["rejected"])
  )
    throw new Error(
      "Entity.stats component observation has an invalid query shape."
    );
  const expect = decoded["query"]["expect"];
  if (
    !isRecord(expect) ||
    Object.keys(expect).sort().join(",") !== "max,min,passed" ||
    (expect["min"] !== null && !Number.isInteger(expect["min"])) ||
    (expect["max"] !== null && !Number.isInteger(expect["max"])) ||
    typeof expect["passed"] !== "boolean" ||
    expect["passed"] !== decoded["query"]["success"]
  )
    throw new Error(
      "Entity.stats component observation has an invalid expectation."
    );
  for (const match of decoded["matches"]) {
    const expectedMatchKeys =
      kind === "occurrence"
        ? "boundingBoxType,isValid,name,objectType,reference,transformType"
        : kind === "parameter"
          ? "isValid,name,objectType,reference,valueType"
          : "isValid,name,objectType,reference";
    if (
      !isRecord(match) ||
      Object.keys(match).sort().join(",") !== expectedMatchKeys ||
      typeof match["name"] !== "string" ||
      match["objectType"] !== expectedObjectType ||
      typeof match["isValid"] !== "boolean" ||
      (kind === "occurrence" &&
        (match["boundingBoxType"] !== "adsk::core::BoundingBox3D" ||
          match["transformType"] !== "adsk::core::Matrix3D")) ||
      (kind === "parameter" &&
        match["valueType"] !== "numeric" &&
        match["valueType"] !== "text") ||
      !isRecord(match["reference"])
    )
      throw new Error(
        `Entity.stats ${kind} observation has an invalid match shape.`
      );
    const reference = match["reference"];
    const refKeys = Object.keys(reference).sort().join(",");
    const validReference =
      kind === "component"
        ? ["kind,name", "kind,name,token"].includes(refKeys)
        : kind === "occurrence"
          ? refKeys === "component,kind,name,path,token" &&
            isRecord(reference["component"]) &&
            typeof reference["path"] === "string"
          : refKeys === "kind,name,token";
    if (
      !validReference ||
      reference["kind"] !== kind ||
      reference["name"] !== match["name"] ||
      (typeof reference["token"] === "string" && !reference["token"]) ||
      (typeof reference["token"] !== "string" &&
        !(kind === "component" && reference["name"] === "root"))
    )
      throw new Error(
        `Entity.stats ${kind} observation has an invalid reference.`
      );
  }
  for (const item of decoded["rejected"]) {
    if (
      !isRecord(item) ||
      Object.keys(item).sort().join(",") !== "reasons,ref" ||
      !isRecord(item["ref"]) ||
      !Array.isArray(item["reasons"]) ||
      item["reasons"].some((reason) => typeof reason !== "string")
    )
      throw new Error(
        `Entity.stats ${kind} rejection observation has an invalid shape.`
      );
  }
  return {
    candidateCount: decoded["candidateCount"] as number,
    matches: decoded["matches"],
    query: decoded["query"],
    rejected: decoded["rejected"],
    expect: {
      min: expect["min"] as number | null,
      max: expect["max"] as number | null,
      passed: expect["passed"],
    },
    ambiguous:
      expect["max"] !== null &&
      decoded["query"]["count"] > (expect["max"] as number),
  };
};

export interface CadEntityStatsObservedPlannerOptions {
  readonly sourceRoot: string;
  readonly build: CadObservedBuildFence;
}

const nextBody = (
  options: CadEntityStatsObservedPlannerOptions,
  root: CadObservedRoot,
  observations: readonly JsonValue[]
): CadObservedStep => {
  const data = bodyQueryInputFor(root);
  const originalData = root.input.data as JsonRecord;
  const binding = createHash("sha256")
    .update(
      canonical({
        buildId: root.buildId,
        document: root.input.document,
        input: root.input.data,
      })
    )
    .digest("hex");
  const plan = cadReferenceQueryPlan(data, "body");
  if (observations.length === 0) {
    const wrapper = buildBodyWrapper({
      root,
      data: originalData,
      query: data,
      binding,
      plan,
      stage: "body-query-observation",
    });
    return {
      kind: "observe",
      prepared: prepareBodyStep(
        options.sourceRoot,
        root,
        0,
        wrapper,
        plan,
        "body-query-observation",
        false
      ),
    };
  }
  const observedQuery = decodeBodyQueryObservation(
    observations[0]!,
    root,
    binding
  );
  if (observedQuery.matches.length > 0 && observations.length === 1) {
    const wrapper = buildBodyWrapper({
      root,
      data: originalData,
      query: data,
      binding,
      plan,
      stage: "body-shape-observation",
      observedQuery,
    });
    return {
      kind: "observe",
      prepared: prepareBodyStep(
        options.sourceRoot,
        root,
        1,
        wrapper,
        plan,
        "body-shape-observation",
        true
      ),
    };
  }
  if (
    observations.length !== 1 &&
    !(observedQuery.matches.length > 0 && observations.length === 2)
  )
    throw new Error("Unexpected additional entity.stats body observation.");
  const observedRows =
    observedQuery.matches.length === 0
      ? []
      : decodeBodyShapeObservation(
          observations[1]!,
          root,
          binding,
          observedQuery
        );
  const wrapper = buildBodyWrapper({
    root,
    data: originalData,
    query: data,
    binding,
    plan,
    stage: "body-execute",
    observedQuery,
    observedRows,
  });
  return {
    kind: "execute",
    prepared: prepareBodyStep(
      options.sourceRoot,
      root,
      observedQuery.matches.length === 0 ? 1 : 2,
      wrapper,
      plan,
      "body-execute",
      observedQuery.matches.length > 0
    ),
  };
};

const nextNamedProfile = (
  options: CadEntityStatsObservedPlannerOptions,
  root: CadObservedRoot,
  kind: NamedProfileKind,
  observations: readonly JsonValue[]
): CadObservedStep => {
  const query =
    kind === "component"
      ? componentQueryInputFor(root)
      : namedProfileQueryInputFor(root, kind);
  const originalData = root.input.data as JsonRecord;
  const binding = createHash("sha256")
    .update(
      canonical({
        buildId: root.buildId,
        document: root.input.document,
        input: root.input.data,
      })
    )
    .digest("hex");
  const plan = cadReferenceQueryPlan(query, kind);
  const projection = contextPlanFor(plan);
  if (observations.length === 0) {
    const wrapper = buildComponentWrapper({
      kind,
      root,
      data: originalData,
      query,
      binding,
      plan,
      projection,
      stage: "component-query-observation",
    });
    return {
      kind: "observe",
      prepared: prepareNamedProfileStep(
        options.sourceRoot,
        root,
        kind,
        0,
        wrapper,
        plan,
        projection,
        "component-query-observation",
        false
      ),
    };
  }
  if (observations.length !== 1)
    throw new Error(
      `Observed entity.stats ${kind} planner received an unexpected observation suffix.`
    );
  const observedQuery = decodeNamedProfileQueryObservation(
    observations[0]!,
    root,
    binding,
    kind
  );
  const wrapper = buildComponentWrapper({
    kind,
    root,
    data: originalData,
    query,
    binding,
    plan,
    projection,
    stage: "component-execute",
    observedQuery,
  });
  return {
    kind: "execute",
    prepared: prepareNamedProfileStep(
      options.sourceRoot,
      root,
      kind,
      1,
      wrapper,
      plan,
      projection,
      "component-execute",
      observedQuery.matches.length > 0,
      observedQuery
    ),
  };
};

/** Public method-owned observed continuation for the supported body and edge subsets. */
export const createCadObservedEntityStatsPlanner = (
  options: CadEntityStatsObservedPlannerOptions
): CadObservedPlanner => ({
  currentBuildId: () => options.build.currentBuildId(),
  withBuild: (expected, admit) => options.build.withBuild(expected, admit),
  next: (root, observations) => {
    if (isRecord(root.input.data) && root.input.data["kind"] === "body")
      return nextBody(options, root, observations);
    if (isRecord(root.input.data) && root.input.data["kind"] === "component")
      return nextNamedProfile(options, root, "component", observations);
    if (
      isRecord(root.input.data) &&
      (root.input.data["kind"] === "occurrence" ||
        root.input.data["kind"] === "parameter")
    )
      return nextNamedProfile(
        options,
        root,
        root.input.data["kind"],
        observations
      );
    const data = root.input.data;
    const query = queryInputFor(root);
    const binding = createHash("sha256")
      .update(
        canonical({
          buildId: root.buildId,
          document: root.input.document,
          input: data,
        })
      )
      .digest("hex");
    const plan = cadReferenceQueryPlan(query, "edge");
    const projection = contextPlanFor(plan);
    const originalData = data as JsonRecord;
    if (observations.length === 0) {
      const wrapper = buildWrapper({
        root,
        data: originalData,
        query,
        binding,
        plan,
        projection,
        stage: "query-observation",
      });
      return {
        kind: "observe",
        prepared: prepareStep(
          options.sourceRoot,
          root,
          0,
          wrapper,
          plan,
          projection,
          "query-observation",
          originalData,
          query,
          []
        ),
      };
    }
    const observedQuery = decodeQueryObservation(
      observations[0]!,
      root,
      binding
    );
    const geometryTypes = [
      ...new Set(
        observedQuery.matches.map(({ geometryType }) => String(geometryType))
      ),
    ].sort();
    if (observedQuery.matches.length > 0 && observations.length === 1) {
      const wrapper = buildWrapper({
        root,
        data: originalData,
        query,
        binding,
        plan,
        projection,
        stage: "geometry-observation",
        observedQuery,
        geometryTypes,
      });
      return {
        kind: "observe",
        prepared: prepareStep(
          options.sourceRoot,
          root,
          1,
          wrapper,
          plan,
          projection,
          "geometry-observation",
          originalData,
          query,
          geometryTypes
        ),
      };
    }
    if (
      observations.length !== 1 &&
      !(observedQuery.matches.length > 0 && observations.length === 2)
    )
      throw new Error("Unexpected additional entity.stats observation.");
    const observedRows =
      observedQuery.matches.length === 0
        ? []
        : decodeGeometryObservation(
            observations[1]!,
            root,
            binding,
            observedQuery
          );
    const wrapper = buildWrapper({
      root,
      data: originalData,
      query,
      binding,
      plan,
      projection,
      stage: "execute",
      observedQuery,
      observedRows,
      geometryTypes,
    });
    return {
      kind: "execute",
      prepared: prepareStep(
        options.sourceRoot,
        root,
        observedQuery.matches.length === 0 ? 1 : 2,
        wrapper,
        plan,
        projection,
        "execute",
        originalData,
        query,
        geometryTypes
      ),
    };
  },
});
