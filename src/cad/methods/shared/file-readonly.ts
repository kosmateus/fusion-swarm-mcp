import type { CadSourceDefinition, CadSourceReference } from "../../types";

const filename = "src/cad/methods/shared/file-readonly.py";
const sourceId = (symbol: string) => `shared.file-readonly.${symbol}`;

const helperSymbols = [
  "_cad_readonly_input_path",
  "_cad_readonly_input_file",
  "_cad_file_metadata",
  "_cad_readonly_input_suffix",
] as const;

export const cadReadOnlyFileDefinitions: readonly CadSourceDefinition[] = [
  ...helperSymbols.map((symbol) => ({
    symbol,
    sourceId: sourceId(symbol),
    dependencies: [{ symbol: "Path" }],
  })),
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
    id: sourceId("pathlib-path"),
    filename,
    symbol: "Path",
    importName: "pathlib.Path",
  },
];

export const cadReadOnlyFileTypingSources: readonly CadSourceReference[] = [];
