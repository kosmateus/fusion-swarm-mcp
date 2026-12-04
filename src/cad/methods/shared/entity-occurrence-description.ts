import type { CadSourceDefinition, CadSourceReference } from "../../types";

const filename = "src/cad/methods/shared/entity-occurrence-description.py";
const symbol = "_cad_entity_native_occurrence_snapshot";
const sourceId = `shared.entity-occurrence-description.${symbol}`;
const nullableSymbol = "_cad_occurrence_value_is_none";
const nullableSourceId = `shared.entity-occurrence-description.${nullableSymbol}`;

export const cadEntityOccurrenceDescriptionPlan = {
  roots: [symbol],
  definitions: [
    { symbol: nullableSymbol, sourceId: nullableSourceId, dependencies: [] },
    {
      symbol,
      sourceId,
      dependencies: [{ symbol: nullableSymbol }],
    },
  ] satisfies readonly CadSourceDefinition[],
  sources: [
    { id: nullableSourceId, filename, symbol: nullableSymbol },
    { id: sourceId, filename, symbol },
  ] satisfies readonly CadSourceReference[],
  typeCheckSources: [
    {
      id: "shared.entity-occurrence-description.typing.adsk.fusion",
      filename,
      symbol: "adsk",
      importName: "adsk.fusion",
      typeOnly: true,
    },
    {
      id: "shared.entity-occurrence-description.typing.Mapping",
      filename,
      symbol: "Mapping",
      importName: "collections.abc.Mapping",
      typeOnly: true,
    },
  ] satisfies readonly CadSourceReference[],
} as const;
