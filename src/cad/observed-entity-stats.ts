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
  cadEntityLineGeometryDescriptionPlan,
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
type Stage = "observe" | "execute";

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
        "Observed edge fixture does not accept component, occurrence, or scope references."
      );
  }
  if (data["instances"] === true)
    throw new Error(
      "Observed native edge fixture does not accept instances=true."
    );
  const frame = data["frame"];
  if (
    frame !== undefined &&
    frame !== "context" &&
    frame !== "component" &&
    frame !== "root"
  )
    throw new Error(
      "Observed native edge fixture requires a named rigid frame."
    );
  const filters = data["filters"];
  if (isRecord(filters)) {
    const adjacency = filters["adjacency"];
    if (isRecord(adjacency) && Object.hasOwn(adjacency, "refs"))
      throw new Error(
        "Observed edge fixture does not accept adjacency reference slots."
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
      "Observed edge fixture currently groups by distinct body/geometry fields."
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
      "Observed edge fixture would require an unselected reference resolver."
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
  readonly observed?: Readonly<{
    readonly candidateCount: number;
    readonly matches: readonly JsonRecord[];
  }>;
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
    "    raise ValueError('Observed edge fixture does not resolve reference values')",
    queryCode,
    ...contextLines(args.projection),
    "setattr(ctx, '_proxy', _entity_stats_native_proxy)",
    "ctx.assert_identity()",
    `data = _cad_document_cast("JsonObject", json.loads(${JSON.stringify(serializedQuery)}))`,
  ];
  if (args.stage === "observe") {
    return [
      ...common,
      "matches, query_result = _reference_query_query_for_plan(ctx, data)",
      "observed = _entity_stats_observe_edge_matches(ctx, matches)",
      "ctx.assert_identity()",
      "print(json.dumps({'stage': 'edge-geometry-observation', 'version': 1, 'buildId': expected_build, 'binding': expected_binding, 'document': expected_document, 'candidateCount': query_result['candidateCount'], 'matches': observed}, allow_nan=False))",
      "",
    ].join("\n");
  }
  if (!args.observed) throw new Error("Final edge plan requires observations.");
  const frame = frameFor(args.data);
  const hasDescriptions = Boolean(args.geometryTypes?.length);
  const selectionValidator = hasDescriptions
    ? "_entity_stats_assert_observed_edges"
    : "_entity_stats_assert_empty_edges";
  const resultBuilder = hasDescriptions
    ? "_entity_stats_build_observed_edge_result"
    : "_entity_stats_build_empty_edge_result";
  return [
    ...common,
    ...queryRunnerCapture(args.plan),
    `input_data = _cad_document_cast("JsonObject", json.loads(${JSON.stringify(serializedData)}))`,
    `observed_matches = _cad_document_cast("list[JsonRecord]", json.loads(${JSON.stringify(JSON.stringify(args.observed.matches))}))`,
    `observed_candidate_count = ${args.observed.candidateCount}`,
    `frame = ${JSON.stringify(frame)}`,
    `selection_validator = ${selectionValidator}`,
    ...(hasDescriptions
      ? [
          'def describe_edge(edge: "adsk.core.Base") -> "JsonRecord":',
          ...(args.geometryTypes ?? []).flatMap((geometryType) => {
            const descriptor =
              geometryType === "Arc3D"
                ? "_cad_entity_arc_geometry_snapshot"
                : "_cad_entity_line_geometry_snapshot";
            return [
              `    if _cad_type(_cad_cast("adsk.core.Base", getattr(edge, "geometry"))) == ${JSON.stringify(geometryType)}:`,
              `        return _entity_stats_describe_native_edge(ctx, edge, frame, ${descriptor})`,
            ];
          }),
          "    raise ValueError('Observed edge geometry profile changed')",
        ]
      : []),
    `result = ${resultBuilder}(`,
    "    ctx, input_data, matches, query_result, _cad_cast('Sequence[JsonRecord]', rejected), observed_matches,",
    ...(hasDescriptions
      ? [
          "    observed_candidate_count, frame, selection_validator, describe_edge,",
        ]
      : ["    observed_candidate_count, frame, selection_validator,"]),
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
  const descriptionPlans = [
    ...(args.geometryTypes.includes("Arc3D")
      ? [cadEntityArcGeometryDescriptionPlan]
      : []),
    ...(args.geometryTypes.includes("Line3D")
      ? [cadEntityLineGeometryDescriptionPlan]
      : []),
  ];
  const roots = [
    ...pinPlan.roots,
    "_cad_document_cast",
    "_cad_document_design",
    ...args.projection.roots,
    "_entity_stats_native_proxy",
    ...(args.stage === "execute" ? ["_entity_stats_edge_reference"] : []),
    ...args.plan.roots.filter(
      (symbol) => symbol !== "_entity_resolve_reference_impl"
    ),
    ...(args.stage === "observe"
      ? ["_cad_type", "_entity_stats_observe_edge_matches"]
      : [
          "_entity_statistics",
          args.geometryTypes.length
            ? "_entity_stats_assert_observed_edges"
            : "_entity_stats_assert_empty_edges",
          args.geometryTypes.length
            ? "_entity_stats_build_observed_edge_result"
            : "_entity_stats_build_empty_edge_result",
          ...(args.geometryTypes.length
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
    cadEntityStatisticsDefinitionsForKind("edge"),
    args.plan.definitions,
    observedDefinitions,
    ...(args.stage === "execute" && args.geometryTypes.length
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
    cadEntityStatisticsSources,
    observedSources,
    ...(args.stage === "execute" && args.geometryTypes.length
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
    ...(args.stage === "execute" ? [cadEntityStatisticsTypingSources] : []),
  ]);
  const typeCheckCandidates = sourceMap([
    args.projection.typeCheckSources,
    ...(args.stage === "execute" && args.geometryTypes.length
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
    definitions: selected.definitions,
    sources: selected.sources,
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

const decodeObservation = (
  result: JsonValue,
  root: CadObservedRoot,
  binding: string
): Readonly<{
  candidateCount: number;
  matches: readonly JsonRecord[];
}> => {
  if (
    !isRecord(result) ||
    typeof result["stdout"] !== "string" ||
    result["stderr"] !== "" ||
    result["returnValue"] !== null
  )
    throw new Error("Invalid entity.stats edge observation result.");
  const decoded: JsonValue = JSON.parse(result["stdout"]) as JsonValue;
  const identity = documentIdentity(root);
  if (
    !isRecord(decoded) ||
    Object.keys(decoded).sort().join(",") !==
      "binding,buildId,candidateCount,document,matches,stage,version" ||
    decoded["stage"] !== "edge-geometry-observation" ||
    decoded["version"] !== 1 ||
    decoded["buildId"] !== root.buildId ||
    decoded["binding"] !== binding ||
    !isRecord(decoded["document"]) ||
    decoded["document"]["name"] !== identity.name ||
    decoded["document"]["creationId"] !== identity.creationId ||
    !Number.isInteger(decoded["candidateCount"]) ||
    (decoded["candidateCount"] as number) < 0 ||
    !Array.isArray(decoded["matches"])
  )
    throw new Error(
      "Entity.stats observation has a foreign binding or schema."
    );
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
    if (!["Arc3D", "Line3D"].includes(String(match["geometryType"])))
      throw new Error(
        `No minimal edge description serializer is available for ${String(match["geometryType"])}.`
      );
  }
  return {
    candidateCount: decoded["candidateCount"] as number,
    matches,
  };
};

export interface CadEntityStatsObservedPlannerOptions {
  readonly sourceRoot: string;
  readonly build: CadObservedBuildFence;
}

/**
 * Internal offline continuation for the catalog edge fixture. It is not
 * attached to the public method module until the remaining kinds are ready.
 */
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
        stage: "observe",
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
          "observe",
          originalData,
          query,
          []
        ),
      };
    }
    if (observations.length !== 1)
      throw new Error("Unexpected additional entity.stats observation.");
    const observed = decodeObservation(observations[0]!, root, binding);
    const geometryTypes = [
      ...new Set(
        observed.matches.map(({ geometryType }) => String(geometryType))
      ),
    ].sort();
    const wrapper = buildWrapper({
      root,
      data: originalData,
      query,
      binding,
      plan,
      projection,
      stage: "execute",
      observed,
      geometryTypes,
    });
    return {
      kind: "execute",
      prepared: prepareStep(
        options.sourceRoot,
        root,
        1,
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
