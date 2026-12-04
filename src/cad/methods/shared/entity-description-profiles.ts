import type { CadSourceDefinition, CadSourceReference } from "../../types";
import { cadEntityBodySnapshotPlan } from "./entity-context";

const filename = "src/cad/methods/shared/entity-description-profiles.py";

/**
 * The canonical early-return enumerations bypass occurrence proxying.
 * The caller must select the fragment for its qualified kind after preflight.
 */
const enumerationPlan = (symbol: string) => {
  const sourceId = `shared.entity-description-profiles.${symbol}`;
  return {
    roots: [symbol],
    definitions: [
      { symbol, sourceId, dependencies: [] },
    ] satisfies readonly CadSourceDefinition[],
    sources: [
      { id: sourceId, filename, symbol },
    ] satisfies readonly CadSourceReference[],
    typingSources: [
      {
        id: "shared.entity-description-profiles.component-typing.adsk.fusion",
        filename,
        symbol: "adsk",
        importName: "adsk.fusion",
      },
    ] satisfies readonly CadSourceReference[],
  } as const;
};

export const cadEntityComponentEnumerationPlan = enumerationPlan(
  "_cad_entities_component"
);
export const cadEntityOccurrenceEnumerationPlan = enumerationPlan(
  "_cad_entities_occurrence"
);
export const cadEntityParameterEnumerationPlan = enumerationPlan(
  "_cad_entities_parameter"
);

/**
 * For an already-qualified body, describe is ref followed by this snapshot.
 * Reference production remains the caller's guarded resolver/serializer plan;
 * this fragment does not replace it with a query-specific body snapshot.
 */
export const cadEntityBodyDescriptionPlan = cadEntityBodySnapshotPlan;
