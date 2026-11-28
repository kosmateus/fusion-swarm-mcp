import type { CadSourceDefinition, CadSourceReference } from "../../types";

const filename = "src/cad/methods/shared/style-list.py";
const sourceId = (symbol: string) => `shared.style-list.${symbol}`;

const dependencies: Readonly<Record<string, readonly string[]>> = {
  _cad_style_value: [],
  _cad_style_values: [],
  _cad_style_items: ["_cad_style_value", "_cad_style_values"],
  _cad_style_search_items: ["_cad_style_value", "_cad_style_values"],
  _cad_style_loaded_libraries: ["_cad_style_items"],
  _cad_style_library_source: ["_cad_style_values"],
  _cad_style_list_result: [],
};

export const cadStyleListDefinitions: readonly CadSourceDefinition[] =
  Object.entries(dependencies).map(([symbol, requires]) => ({
    symbol,
    sourceId: sourceId(symbol),
    dependencies: requires.map((dependency) => ({ symbol: dependency })),
  }));

export const cadStyleListSources: readonly CadSourceReference[] = Object.keys(
  dependencies
).map((symbol) => ({
  id: sourceId(symbol),
  filename,
  symbol,
}));

export const cadStyleListTypingSources: readonly CadSourceReference[] = [
  {
    id: sourceId("typing.protocol"),
    filename,
    symbol: "_CAD_STYLE_PROTOCOL",
    importName: "typing.Protocol",
    guard: "_CAD_STYLE_TYPE_CHECKING",
  },
  {
    id: sourceId("typing.typevar"),
    filename,
    symbol: "_CAD_STYLE_TYPEVAR",
    importName: "typing.TypeVar",
    guard: "_CAD_STYLE_TYPE_CHECKING",
  },
  ...["_CadStyleValue", "_CadStyleItem", "_CadStyleCollection"].map(
    (symbol) => ({
      id: sourceId(`typing.${symbol}`),
      filename,
      symbol,
      guard: "_CAD_STYLE_TYPE_CHECKING",
    })
  ),
];
