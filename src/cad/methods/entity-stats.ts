import type {
  CadMethodBuildInput,
  CadMethodModule,
  CadSourceDefinition,
} from "../types";
import {
  cadDocumentPinDefinitions,
  cadDocumentPinPlan,
  cadDocumentPinSources,
  cadDocumentPinTypingSources,
  cadDocumentTypingSources,
} from "./shared/document";
import {
  cadEntityContextDefinitions,
  cadEntityContextSources,
  cadEntityContextTypingSources,
  cadEntityQueryContextDefinitions,
  cadEntityQueryContextSources,
} from "./shared/entity-context";
import {
  cadEntityQueryDefinitions,
  cadEntityQuerySources,
  cadEntityQueryTypingSources,
} from "./shared/entity-query";
import { cadEntityStatisticsDependencies } from "./shared/query-statistics";
import { createCadObservedEntityStatsPlanner } from "../observed-entity-stats";

const filename = "src/cad/methods/entity-stats.py";
const supportedKinds = new Set([
  "component",
  "occurrence",
  "body",
  "face",
  "edge",
  "vertex",
  "sketch",
  "profile",
  "plane",
  "axis",
  "point",
  "parameter",
  "feature",
]);

const record = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === "object" && !Array.isArray(value);

const queryKind = (data: unknown): unknown =>
  record(data) && Object.hasOwn(data, "kind") ? data["kind"] : "face";

const statisticDependencies = (data: unknown): readonly string[] => {
  const kind = queryKind(data);
  if (typeof kind !== "string" || !supportedKinds.has(kind)) return [];
  return cadEntityStatisticsDependencies(kind).map(({ symbol }) => symbol);
};

const referencePlanRequired = (data: unknown): boolean => {
  if (!record(data)) return false;
  for (const key of ["component", "occurrence"]) {
    if (data[key] !== undefined && data[key] !== null) return true;
  }

  const scope = data["scope"];
  if (record(scope)) {
    for (const key of ["component", "occurrence", "body", "feature"]) {
      if (scope[key] !== undefined && scope[key] !== null) return true;
    }
  }

  const frame = data["frame"];
  if (record(frame)) {
    for (const key of ["component", "occurrence", "sketch"]) {
      if (frame[key] !== undefined && frame[key] !== null) return true;
    }
  }

  const filters = data["filters"];
  if (record(filters)) {
    const adjacency = filters["adjacency"];
    if (record(adjacency) && adjacency["refs"] !== undefined) return true;
  }
  return false;
};

const documentPlan = (input: CadMethodBuildInput) =>
  cadDocumentPinPlan(input.document, {
    narrowNameCID: true,
    knownPinDictionary: true,
  });

const documentRoots = (input: CadMethodBuildInput): readonly string[] => [
  ...documentPlan(input).roots,
  "_cad_document_design",
];

const definitions: readonly CadSourceDefinition[] = [
  ...cadDocumentPinDefinitions,
  ...cadEntityContextDefinitions,
  ...cadEntityQueryContextDefinitions,
  ...cadEntityQueryDefinitions.map((definition) =>
    definition.symbol === "_entity_statistics"
      ? {
          ...definition,
          dependencies: [
            { symbol: "_ENTITY_STAT_EXTRACTORS" },
            { symbol: "_entity_metric_stats" },
            {
              symbol: "_entity_stat_radius_known",
              when: "entityStatsRadius",
            },
            { symbol: "_entity_stat_length", when: "entityStatsLength" },
            { symbol: "_entity_stat_area", when: "entityStatsArea" },
            { symbol: "_entity_stat_volume", when: "entityStatsVolume" },
          ],
        }
      : definition
  ),
  {
    symbol: "_entity_stats_without_query_references",
    sourceId: "entity.stats.no-query-references",
    dependencies: [],
  },
  {
    symbol: "entity_stats",
    sourceId: "entity.stats.handler",
    dependencies: [{ symbol: "_entity_query" }],
  },
];

const sources = [
  ...cadDocumentPinSources,
  ...cadEntityContextSources,
  ...cadEntityQueryContextSources,
  ...cadEntityQuerySources,
  {
    id: "entity.stats.no-query-references",
    filename,
    symbol: "_entity_stats_without_query_references",
  },
  {
    id: "entity.stats.handler",
    filename,
    symbol: "entity_stats",
  },
] as const;

const documentTypingSources = [
  ...cadDocumentPinTypingSources,
  ...cadDocumentTypingSources.filter(({ symbol }) =>
    ["Callable", "_CadProducts"].includes(symbol)
  ),
];

const buildWrapper = (input: CadMethodBuildInput): string => {
  const pin = JSON.stringify(input.document);
  const data = JSON.stringify(input.data);
  if (!pin || data === undefined)
    throw new Error(
      "entity.stats requires a serializable input and document pin"
    );

  const pinPlan = documentPlan(input);
  const pinDocumentType =
    input.document.version !== undefined && input.document.version !== null
      ? "_CadPinVersionDocument"
      : input.document.fileId !== undefined && input.document.fileId !== null
        ? "_CadPinFileIdDocument"
        : "_CadPinDocument";
  const app = pinPlan.conditions.documentPinNarrowNameCID
    ? "app"
    : `_cad_document_cast("_CadPinApplication[${pinDocumentType}]", app)`;
  const referenceResolver = referencePlanRequired(input.data)
    ? "_entity_resolve_reference"
    : "_entity_stats_without_query_references";

  return [
    "import adsk.core",
    "app = adsk.core.Application.get()",
    `document_pin: dict[str, object] = ${pin}`,
    ...pinPlan.selectionLines({ app, pin: "document_pin" }),
    "design = _cad_document_design(doc)",
    `ctx = _cad_entity_query_context(_cad_document_cast("adsk.core.Document", doc), design, ${referenceResolver})`,
    `data = _cad_document_cast("JsonObject", json.loads(${JSON.stringify(data)}))`,
    "result = entity_stats(ctx, data)",
    "print(json.dumps(result, allow_nan=False))",
    "",
  ].join("\n");
};

export const cadMethod: CadMethodModule = {
  operation: "entity.stats",
  createObservedPlanner: createCadObservedEntityStatsPlanner,
  resultMode: "none",
  roots: (input) => [
    ...documentRoots(input),
    "_cad_entity_query_context",
    "entity_stats",
    ...(referencePlanRequired(input.data)
      ? ["_entity_resolve_reference"]
      : ["_entity_stats_without_query_references"]),
  ],
  conditions: (input) => {
    const dependencies = statisticDependencies(input.data);
    return {
      ...documentPlan(input).conditions,
      entityStatsRadius: dependencies.includes("_entity_stat_radius_known"),
      entityStatsLength: dependencies.includes("_entity_stat_length"),
      entityStatsArea: dependencies.includes("_entity_stat_area"),
      entityStatsVolume: dependencies.includes("_entity_stat_volume"),
    };
  },
  definitions,
  sources,
  typingSources: [
    ...documentTypingSources,
    ...cadEntityContextTypingSources,
    ...cadEntityQueryTypingSources,
  ],
  buildWrapper,
};
