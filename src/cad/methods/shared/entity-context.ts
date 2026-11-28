import type { CadSourceDefinition, CadSourceReference } from "../../types";

const filename = "src/cad/methods/shared/entity-context.py";
const sourceId = (symbol: string) => `shared.entity-context.${symbol}`;

const dependencies: Readonly<Record<string, readonly string[]>> = {
  _cad_entity_context: ["CadContext"],
  CadContext: [
    "_cad_cast",
    "_cad_kind",
    "_cad_items",
    "_cad_owner",
    "_cad_unique",
    "_cad_require_result",
    "_CAD_ALIAS_GROUP",
    "_CAD_KINDS",
    "_CAD_ORIGINS",
    "json",
  ],
  _cad_items: [],
  _cad_type: [],
  _cad_kind: ["_cad_type", "_CAD_KINDS"],
  _cad_owner: ["_cad_cast", "_cad_kind"],
  _cad_unique: [],
  _cad_require_result: [],
  _CAD_ALIAS_GROUP: [],
  _CAD_KINDS: [],
  _CAD_ORIGINS: [],
  _cad_cast: [],
  json: [],
};

export const cadEntityContextDefinitions: readonly CadSourceDefinition[] =
  Object.entries(dependencies).map(([symbol, requires]) => ({
    symbol,
    sourceId: sourceId(symbol),
    dependencies: requires.map((dependency) => ({ symbol: dependency })),
  }));

export const cadEntityContextSources: readonly CadSourceReference[] =
  Object.keys(dependencies).map((symbol) => ({
    id: sourceId(symbol),
    filename,
    symbol,
    ...(symbol === "_cad_cast" ? { importName: "typing.cast" } : {}),
    ...(symbol === "json" ? { importName: "json" } : {}),
  }));

export const cadEntityQueryContextDefinitions: readonly CadSourceDefinition[] =
  [
    {
      symbol: "_cad_entity_query_context",
      sourceId: sourceId("_cad_entity_query_context"),
      dependencies: [{ symbol: "_CadQueryContext" }],
    },
    {
      symbol: "_CadQueryContext",
      sourceId: sourceId("_CadQueryContext"),
      dependencies: [
        "CadContext",
        "_cad_json",
        "_cad_geometry",
        "_cad_xyz",
        "_cad_parameter_info",
        "_CAD_UNITLESS",
        "math",
        "re",
        "adsk",
      ].map((symbol) => ({ symbol })),
    },
    ...["_CAD_UNITLESS", "math", "re", "adsk"].map((symbol) => ({
      symbol,
      sourceId: sourceId(symbol),
      dependencies: [],
    })),
  ];

export const cadEntityQueryContextSources: readonly CadSourceReference[] = [
  "_cad_entity_query_context",
  "_CadQueryContext",
  "_CAD_UNITLESS",
  "math",
  "re",
  "adsk",
].map((symbol) => ({
  id: sourceId(symbol),
  filename,
  symbol,
  ...(["math", "re"].includes(symbol) ? { importName: symbol } : {}),
  ...(symbol === "adsk" ? { importName: "adsk.fusion" } : {}),
}));

export const cadEntityContextTypingSources: readonly CadSourceReference[] = [
  {
    id: `${sourceId("typing")}.adsk.fusion`,
    filename,
    symbol: "adsk",
    importName: "adsk.fusion",
  },
  ...["Callable", "Mapping", "Sequence"].map((symbol) => ({
    id: `${sourceId("typing")}.${symbol}`,
    filename,
    symbol,
    importName: `collections.abc.${symbol}`,
  })),
  ...["Literal", "Protocol", "TypeAlias", "TypeVar"].map((symbol) => ({
    id: `${sourceId("typing")}.${symbol}`,
    filename,
    symbol,
    importName: `typing.${symbol}`,
  })),
  {
    id: `${sourceId("typing")}.overload`,
    filename,
    symbol: "_cad_overload",
    importName: "typing.overload",
  },
  ...[
    "JsonValue",
    "JsonObject",
    "JsonRecord",
    "CadEntity",
    "_CadItem",
    "_CadItemCo",
    "_CadItemCollection",
  ].map((symbol) => ({
    id: `${sourceId("typing")}.${symbol}`,
    filename,
    symbol,
  })),
];
