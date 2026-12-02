import type { JsonValue } from "../../../contracts";
import type { CadSourceDefinition, CadSourceReference } from "../../types";
import {
  cadStyleListDefinitions,
  cadStyleListSources,
  cadStyleListTypingSources,
} from "./style-list";

const filename = "src/cad/methods/shared/style-resolution.py";
const sourceId = (symbol: string) => `shared.style-resolution.${symbol}`;

const styleListSymbols = new Set(["_cad_style_values"]);

const styleListDefinitions = cadStyleListDefinitions.filter(({ symbol }) =>
  styleListSymbols.has(symbol)
);

const styleListSources = cadStyleListSources.filter(({ symbol }) =>
  styleListSymbols.has(symbol)
);

const dependencies: Readonly<Record<string, readonly string[]>> = {
  _cad_style_resolution_dedup: [],
  _cad_style_is_design_local: ["_cad_style_values"],
  _cad_style_resolve: [
    "_cad_style_values",
    "_cad_style_resolution_dedup",
    "_cad_style_is_design_local",
  ],
  _cad_style_resolution_warning: [],
  _cad_material_style_library_source: [
    "_cad_style_values",
    "_cad_style_resolution_dedup",
    "_cad_cast",
  ],
  _cad_cast: [],
};

const resolutionDefinitions: readonly CadSourceDefinition[] = Object.entries(
  dependencies
).map(([symbol, requires]) => ({
  symbol,
  sourceId: sourceId(symbol),
  dependencies: requires.map((dependency) => ({ symbol: dependency })),
}));

const resolutionSources: readonly CadSourceReference[] = Object.keys(
  dependencies
).map((symbol) => ({
  id: sourceId(symbol),
  filename,
  symbol,
  ...(symbol === "_cad_cast" ? { importName: "typing.cast" } : {}),
}));

// The caller's document pin typing sources provide _CAD_PROTOCOL to both plans.
const resolutionTypingSources: readonly CadSourceReference[] = [
  {
    id: sourceId("typing.TYPE_CHECKING"),
    filename,
    symbol: "_CAD_STYLE_RESOLUTION_TYPE_CHECKING",
    importName: "typing.TYPE_CHECKING",
  },
  {
    id: sourceId("typing.TypedDict"),
    filename,
    symbol: "_CAD_STYLE_RESOLUTION_TYPED_DICT",
    importName: "typing.TypedDict",
  },
  ...["_CadStyleIdentity", "_CadStyleResolutionInfo"].map((symbol) => ({
    id: sourceId(`typing.${symbol}`),
    filename,
    symbol,
    guard: "_CAD_STYLE_RESOLUTION_TYPE_CHECKING",
  })),
];

const libraryTypingSources: readonly CadSourceReference[] = [
  {
    id: sourceId("typing._CadMaterialStyleLibrary"),
    filename,
    symbol: "_CadMaterialStyleLibrary",
    guard: "_CAD_STYLE_RESOLUTION_TYPE_CHECKING",
  },
];

const isRecord = (
  value: JsonValue
): value is { readonly [key: string]: JsonValue } =>
  value !== null && typeof value === "object" && !Array.isArray(value);

const pythonLiteral = (value: JsonValue): string => {
  if (value === null) return "None";
  if (typeof value === "boolean") return value ? "True" : "False";
  if (typeof value === "string") return JSON.stringify(value);
  if (typeof value === "number") {
    if (!Number.isFinite(value))
      throw new Error("Style resolution input must be finite.");
    return String(value);
  }
  if (Array.isArray(value))
    return `[${value.map((entry) => pythonLiteral(entry)).join(", ")}]`;
  if (isRecord(value))
    return `{${Object.entries(value)
      .map(([key, entry]) => `${JSON.stringify(key)}: ${pythonLiteral(entry)}`)
      .join(", ")}}`;
  throw new Error("Style resolution input is not a JSON value.");
};

const identifier = (value: string): string => {
  if (!/^[_A-Za-z][_A-Za-z0-9]*$/.test(value))
    throw new Error("Style resolution binding must be a Python identifier.");
  return value;
};

export const cadStyleResolutionPlan = (input: {
  readonly id: JsonValue;
  readonly library?: JsonValue;
}) => {
  const hasLibrary = input.library !== undefined && input.library !== null;
  const idLiteral = pythonLiteral(input.id);
  const roots = [
    "_cad_style_resolve",
    "_cad_style_resolution_warning",
    "_cad_cast",
    ...(hasLibrary ? ["_cad_material_style_library_source"] : []),
  ];

  return Object.freeze({
    roots: Object.freeze(roots),
    definitions: Object.freeze([
      ...styleListDefinitions,
      ...resolutionDefinitions.filter(
        ({ symbol }) =>
          symbol !== "_cad_material_style_library_source" || hasLibrary
      ),
    ]),
    sources: Object.freeze([
      ...styleListSources,
      ...resolutionSources.filter(
        ({ symbol }) =>
          symbol !== "_cad_material_style_library_source" || hasLibrary
      ),
    ]),
    typingSources: Object.freeze([
      ...cadStyleListTypingSources,
      ...resolutionTypingSources,
      ...(hasLibrary ? libraryTypingSources : []),
    ]),
    selectSource: (bindings: {
      readonly application: string;
      readonly design: string;
    }) => {
      const design = identifier(bindings.design);
      const application = hasLibrary
        ? identifier(bindings.application)
        : undefined;
      const source = hasLibrary ? "_material_create_style_source" : design;
      const collection = "_material_create_style_collection";
      return Object.freeze({
        source,
        collection,
        lines: Object.freeze([
          ...(hasLibrary
            ? [
                `${source} = _cad_material_style_library_source(${application}.materialLibraries, ${pythonLiteral(input.library!)})`,
                `${collection} = ${source}.materials`,
              ]
            : [`${collection} = ${design}.materials`]),
        ]),
      });
    },
    resolve: (bindings: {
      readonly design: string;
      readonly collection: string;
    }): readonly string[] => {
      const design = identifier(bindings.design);
      const collection = identifier(bindings.collection);
      return Object.freeze([
        `_material_create_style_id = _cad_cast(str, ${idLiteral})`,
        `_material_create_style_item, _material_create_style_resolution = _cad_style_resolve(${collection}, ${design}.materials, _material_create_style_id)`,
        `_material_create_style_warning = _cad_style_resolution_warning(_material_create_style_id, _material_create_style_resolution)`,
      ]);
    },
  });
};
