import type { CadSourceDefinition, CadSourceReference } from "../../types";

const filename = "src/cad/methods/shared/file-stat.py";
const sourceId = (symbol: string) => `shared.file-stat.${symbol}`;

export const cadFileStatDefinitions: readonly CadSourceDefinition[] = [
  {
    symbol: "_cad_regular_file_stat",
    sourceId: sourceId("_cad_regular_file_stat"),
    dependencies: [
      { symbol: "Path" },
      { symbol: "stat_result" },
      { symbol: "S_ISREG" },
      { symbol: "errno" },
    ],
  },
  {
    symbol: "_cad_readonly_input_stat",
    sourceId: sourceId("_cad_readonly_input_stat"),
    dependencies: [
      { symbol: "Path" },
      { symbol: "stat_result" },
      { symbol: "_cad_regular_file_stat" },
    ],
  },
  ...["stat_result", "S_ISREG", "errno"].map((symbol) => ({
    symbol,
    sourceId: sourceId(symbol),
    dependencies: [],
  })),
];

export const cadFileStatSources: readonly CadSourceReference[] = [
  ...["_cad_regular_file_stat", "_cad_readonly_input_stat"].map((symbol) => ({
    id: sourceId(symbol),
    filename,
    symbol,
  })),
  ...(
    [
      ["stat_result", "os.stat_result"],
      ["S_ISREG", "stat.S_ISREG"],
      ["errno", "errno"],
    ] as const
  ).map(([symbol, importName]) => ({
    id: sourceId(symbol),
    filename,
    symbol,
    importName,
  })),
];
