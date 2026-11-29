import type { CadSourceDefinition, CadSourceReference } from "../../types";

const filename = "src/cad/methods/shared/file-output.py";
const sourceId = (symbol: string) => `shared.file-output.${symbol}`;
const symbols = [
  "_cad_output_regular_target",
  "_cad_output_require_missing",
] as const;

export const cadOutputFileDefinitions: readonly CadSourceDefinition[] =
  symbols.map((symbol) => ({
    symbol,
    sourceId: sourceId(symbol),
    dependencies: [{ symbol: "Path" }],
  }));

export const cadOutputFileSources: readonly CadSourceReference[] = symbols.map(
  (symbol) => ({ id: sourceId(symbol), filename, symbol })
);

/** Flags are host-known inputs; filesystem state remains a guarded runtime read. */
export const cadOutputFilePlan = (data: Readonly<Record<string, unknown>>) => {
  const refusal =
    data["overwrite"] !== true
      ? "Existing output requires overwrite: true and confirm: true"
      : data["confirm"] !== true
        ? "This operation requires confirm: true"
        : undefined;
  return {
    roots: [
      "_cad_output_regular_target",
      ...(refusal === undefined ? [] : ["_cad_output_require_missing"]),
    ],
    guardLines: (path = "path"): readonly string[] => [
      `_cad_output_regular_target(${path})`,
      ...(refusal === undefined
        ? []
        : [`_cad_output_require_missing(${path}, ${JSON.stringify(refusal)})`]),
    ],
  };
};
