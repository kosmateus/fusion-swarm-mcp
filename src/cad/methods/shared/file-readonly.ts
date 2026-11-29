import type { CadSourceDefinition, CadSourceReference } from "../../types";

const filename = "src/cad/methods/shared/file-readonly.py";
const sourceId = (symbol: string) => `shared.file-readonly.${symbol}`;

const helperSymbols = [
  "_cad_readonly_input_path",
  "_cad_readonly_input_file",
  "_cad_file_metadata_size",
  "_cad_file_metadata",
] as const;

export const cadReadOnlyFileDefinitions: readonly CadSourceDefinition[] = [
  ...helperSymbols.map((symbol) => ({
    symbol,
    sourceId: sourceId(symbol),
    dependencies:
      symbol === "_cad_file_metadata"
        ? [{ symbol: "Path" }, { symbol: "_cad_file_metadata_size" }]
        : [{ symbol: "Path" }],
  })),
  {
    symbol: "_cad_readonly_input_suffix",
    sourceId: sourceId("_cad_readonly_input_suffix"),
    dependencies: [
      { symbol: "Path" },
      { symbol: "_cad_readonly_input_suffix_check" },
    ],
  },
  {
    symbol: "_cad_readonly_input_suffix_check",
    sourceId: sourceId("_cad_readonly_input_suffix_check"),
    dependencies: [{ symbol: "Path" }],
  },
  {
    symbol: "Path",
    sourceId: sourceId("pathlib-path"),
    dependencies: [],
  },
];

export const cadReadOnlyFileSources: readonly CadSourceReference[] = [
  ...helperSymbols.map((symbol) => ({
    id: sourceId(symbol),
    filename,
    symbol,
  })),
  {
    id: sourceId("_cad_readonly_input_suffix"),
    filename,
    symbol: "_cad_readonly_input_suffix",
  },
  {
    id: sourceId("_cad_readonly_input_suffix_check"),
    filename,
    symbol: "_cad_readonly_input_suffix_check",
  },
  {
    id: sourceId("pathlib-path"),
    filename,
    symbol: "Path",
    importName: "pathlib.Path",
  },
];

export const cadReadOnlyFileTypingSources: readonly CadSourceReference[] = [];
