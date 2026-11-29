import type { CadSourceDefinition, CadSourceReference } from "../../types";

const filename = "src/cad/methods/shared/query-statistics.py";
const entityQueryFilename = "src/cad/methods/shared/entity-query.py";

const metrics = ["radius", "length", "area", "volume"] as const;
type EntityStatistic = (typeof metrics)[number];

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

const metricsByKind: Readonly<
  Partial<Record<string, readonly EntityStatistic[]>>
> = {
  body: ["area", "volume"],
  face: ["radius", "area"],
  edge: ["radius", "length"],
  profile: ["area"],
};

const metricDefinitions: readonly CadSourceDefinition[] = metrics.map(
  (metric) => ({
    symbol: `_entity_stat_${metric}`,
    sourceId: `shared.query-statistics.${metric}`,
    dependencies: [
      { symbol: "_entity_stat_metric" },
      { symbol: "_ENTITY_STAT_EXTRACTORS" },
      ...(metric === "radius"
        ? [{ symbol: "_entity_geometry" }]
        : [{ symbol: "_entity_stat_quantity" }]),
    ],
  })
);

export const cadEntityStatisticsDefinitions: readonly CadSourceDefinition[] = [
  {
    symbol: "_ENTITY_STAT_EXTRACTORS",
    sourceId: "shared.query-statistics.extractors",
    dependencies: [],
  },
  {
    symbol: "_entity_stat_metric",
    sourceId: "shared.query-statistics.metric-decorator",
    dependencies: [{ symbol: "_ENTITY_STAT_EXTRACTORS" }],
  },
  {
    symbol: "_entity_metric_stats",
    sourceId: "shared.query-statistics.metric-stats",
    dependencies: [],
  },
  {
    symbol: "_entity_stat_quantity",
    sourceId: "shared.query-statistics.quantity",
    dependencies: [{ symbol: "_entity_quantity" }],
  },
  ...metricDefinitions,
  {
    symbol: "_entity_statistics",
    sourceId: "shared.query-statistics.statistics",
    dependencies: [
      { symbol: "_ENTITY_STAT_EXTRACTORS" },
      { symbol: "_entity_metric_stats" },
      ...metrics.map((metric) => ({ symbol: `_entity_stat_${metric}` })),
    ],
  },
];

export const cadEntityStatisticsSources: readonly CadSourceReference[] = [
  {
    id: "shared.query-statistics.extractors",
    filename,
    symbol: "_ENTITY_STAT_EXTRACTORS",
  },
  {
    id: "shared.query-statistics.metric-decorator",
    filename,
    symbol: "_entity_stat_metric",
  },
  {
    id: "shared.query-statistics.metric-stats",
    filename,
    symbol: "_entity_metric_stats",
  },
  {
    id: "shared.query-statistics.quantity",
    filename,
    symbol: "_entity_stat_quantity",
  },
  ...metrics.map((metric) => ({
    id: `shared.query-statistics.${metric}`,
    filename,
    symbol: `_entity_stat_${metric}`,
  })),
  {
    id: "shared.query-statistics.statistics",
    filename,
    symbol: "_entity_statistics",
  },
];

export const cadEntityStatisticsTypingSources: readonly CadSourceReference[] = [
  {
    id: "shared.query-statistics.type._EntityQuantity",
    filename: entityQueryFilename,
    symbol: "_EntityQuantity",
    guard: "_CAD_TYPE_CHECKING",
  },
  {
    id: "shared.query-statistics.type._EntityGeometry",
    filename: entityQueryFilename,
    symbol: "_EntityGeometry",
    guard: "_CAD_TYPE_CHECKING",
  },
];

export const cadEntityStatisticsDependencies = (
  kind: unknown
): readonly { readonly symbol: string }[] => {
  const capabilities =
    kind === undefined
      ? metricsByKind["face"]!
      : typeof kind !== "string" || !supportedKinds.has(kind)
        ? metrics
        : (metricsByKind[kind] ?? []);
  return [
    { symbol: "_ENTITY_STAT_EXTRACTORS" },
    { symbol: "_entity_metric_stats" },
    ...capabilities.map((metric) => ({
      symbol: `_entity_stat_${metric}`,
    })),
  ];
};

export const cadEntityStatisticsDefinitionsForKind = (
  kind: unknown
): readonly CadSourceDefinition[] =>
  cadEntityStatisticsDefinitions.map((definition) =>
    definition.symbol === "_entity_statistics"
      ? {
          ...definition,
          dependencies: cadEntityStatisticsDependencies(kind),
        }
      : definition
  );
