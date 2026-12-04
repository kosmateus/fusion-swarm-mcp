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
  cadEntityContextDefinitions,
  cadEntityContextMethodProjection,
  cadEntityContextSources,
  cadEntityContextTypingSources,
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
  cadEntityArcGeometryDescriptionPlan,
  cadEntityCircleGeometryDescriptionPlan,
  cadEntityEllipseGeometryDescriptionPlan,
  cadEntityEllipticalArcGeometryDescriptionPlan,
  cadEntityLineGeometryDescriptionPlan,
  cadEntityNurbsCurveGeometryDescriptionPlan,
  cadEntityNativeEdgeDescriptionPlan,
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
type ObservedQuery = Readonly<{
  candidateCount: number;
  matches: readonly JsonRecord[];
  query: JsonRecord;
  rejected: readonly JsonRecord[];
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

const observedSources: readonly CadSourceReference[] = observedDefinitions.map(
  ({ symbol, sourceId }) => ({
    id: sourceId,
    filename,
    symbol,
  })
);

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

const queryCodeFor = (
  plan: ReturnType<typeof cadReferenceQueryPlan>
): string => {
  if (plan.requiresReferenceResolution)
    throw new Error(
      "Observed entity.stats edge planner would require an unselected reference resolver."
    );
  const source = cadReferenceQueryResolverSource(plan);
  const resolver = "\ndef _reference_query_resolve_for_plan(";
  const resolverOffset = source.indexOf(resolver);
  if (resolverOffset < 0)
    throw new Error("Reference query plan omitted its guarded resolver.");
  return `${source.slice(0, resolverOffset).trimEnd()}\n`;
};

const contextPlanFor = (plan: ReturnType<typeof cadReferenceQueryPlan>) => {
  const members = new Set(["assert_identity"]);
  if (usesLength(plan)) members.add("length");
  if (usesAngle(plan)) members.add("angle");
  if (usesPoint(plan)) members.add("point");
  return cadEntityContextMethodProjection([...members]);
};

const contextLines = (
  projection: ReturnType<typeof contextPlanFor>
): readonly string[] => {
  const className = projection.roots.includes("_CadQueryContext")
    ? "_CadQueryContext"
    : "CadContext";
  return [
    `ctx = ${className}(`,
    "    doc, design, _entity_stats_unavailable_reference,",
    "    lambda _ctx, _entity: {},",
    ")",
  ];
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
    "def _entity_stats_unavailable_reference(ctx: 'CadContext', ref: object, required_kind: str | None) -> 'CadEntity':",
    "    raise ValueError('Observed entity.stats edge planner does not resolve reference values')",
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
      (symbol) => symbol !== "_entity_resolve_reference_impl"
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
    ...(executing ? [cadEntityStatisticsDefinitionsForKind("edge")] : []),
    args.plan.definitions,
    observedDefinitions,
    ...(!observingQuery && hasDescriptions
      ? [
          cadEntityNativeEdgeDescriptionPlan.definitions,
          ...descriptionPlans.map(
            ({ definitions: profileDefinitions }) => profileDefinitions
          ),
        ]
      : []),
  ]);
  const sources = sourceMap([
    cadDocumentPinSources,
    documentSources,
    args.projection.sources,
    cadEntityContextSources,
    args.plan.sources,
    cadEntityQuerySources,
    observedSources,
    ...(executing ? [cadEntityStatisticsSources] : []),
    ...(!observingQuery && hasDescriptions
      ? [
          cadEntityNativeEdgeDescriptionPlan.sources,
          ...descriptionPlans.map(
            ({ sources: profileSources }) => profileSources
          ),
        ]
      : []),
  ]);
  const typingSources = sourceMap([
    cadDocumentPinTypingSources,
    cadDocumentTypingSources.filter(({ symbol }) =>
      ["Callable", "_CadProducts"].includes(symbol)
    ),
    cadEntityContextTypingSources,
    args.plan.typingSources,
    cadEntityQueryTypingSources,
    ...(executing ? [cadEntityStatisticsTypingSources] : []),
  ]);
  const typeCheckCandidates = sourceMap([
    args.projection.typeCheckSources,
    ...(!observingQuery && hasDescriptions
      ? [cadEntityNativeEdgeDescriptionPlan.typeCheckSources]
      : []),
  ]);
  const typingSourceIds = new Set(typingSources.map(({ id }) => id));
  const typeCheckSources = typeCheckCandidates.filter(
    ({ id }) => !typingSourceIds.has(id)
  );
  return {
    roots: [...new Set(roots)],
    definitions,
    sources,
    typingSources,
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
  const runtime = createCadRuntime({ sourceRoot, methods: [method] });
  const prepared = runtime.prepare({
    operation,
    data: root.input.data,
    document: root.input.document,
    requestId: cadObservedChildRequestId(root, index),
    ...(root.input.timeoutMs === undefined
      ? {}
      : { timeoutMs: root.input.timeoutMs }),
  });
  return { request: prepared.request, sourceHash: prepared.sourceHash };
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
  stage: "edge-query-observation" | "edge-geometry-observation",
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
      Object.keys(match).sort().join(",") !==
        "entityType,geometryType,occurrencePath,token" ||
      typeof match["token"] !== "string" ||
      !match["token"] ||
      match["entityType"] !== "adsk::fusion::BRepEdge" ||
      typeof match["geometryType"] !== "string" ||
      match["occurrencePath"] !== null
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

export interface CadEntityStatsObservedPlannerOptions {
  readonly sourceRoot: string;
  readonly build: CadObservedBuildFence;
}

/** Public method-owned observed continuation for the supported edge subset. */
export const createCadObservedEntityStatsPlanner = (
  options: CadEntityStatsObservedPlannerOptions
): CadObservedPlanner => ({
  currentBuildId: () => options.build.currentBuildId(),
  withBuild: (expected, admit) => options.build.withBuild(expected, admit),
  next: (root, observations) => {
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
