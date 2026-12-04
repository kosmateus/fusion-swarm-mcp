import type { CadSourceDefinition, CadSourceReference } from "../../types";

const filename = "src/cad/methods/shared/entity-occurrence-description.py";
const symbol = "_cad_entity_native_occurrence_snapshot";
const sourceId = `shared.entity-occurrence-description.${symbol}`;

export const cadEntityOccurrenceDescriptionPlan = {
  roots: [symbol],
  definitions: [
    {
      symbol,
      sourceId,
      dependencies: [],
    },
  ] satisfies readonly CadSourceDefinition[],
  sources: [
    { id: sourceId, filename, symbol },
  ] satisfies readonly CadSourceReference[],
  typeCheckSources: [
    {
      id: "shared.entity-occurrence-description.typing.adsk.core",
      filename,
      symbol: "adsk",
      importName: "adsk.core",
      typeOnly: true,
    },
    {
      id: "shared.entity-occurrence-description.typing.Protocol",
      filename,
      symbol: "Protocol",
      importName: "typing.Protocol",
      guard: "TYPE_CHECKING",
      typeOnly: true,
    },
    {
      id: "shared.entity-occurrence-description.typing.input",
      filename,
      symbol: "_CadOccurrenceDescriptionInput",
      guard: "TYPE_CHECKING",
      typeOnly: true,
    },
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
