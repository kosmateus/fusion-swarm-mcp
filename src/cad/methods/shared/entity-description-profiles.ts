import type { CadSourceDefinition, CadSourceReference } from "../../types";
import { cadEntityBodySnapshotPlan } from "./entity-context";

const filename = "src/cad/methods/shared/entity-description-profiles.py";
const symbol = "_cad_entities_component";
const sourceId = `shared.entity-description-profiles.${symbol}`;

/**
 * The canonical component enumeration returns allComponents before proxying.
 * The caller must select this fragment only for the qualified component kind.
 */
export const cadEntityComponentEnumerationPlan = {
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

/**
 * For an already-qualified body, describe is ref followed by this snapshot.
 * Reference production remains the caller's guarded resolver/serializer plan;
 * this fragment does not replace it with a query-specific body snapshot.
 */
export const cadEntityBodyDescriptionPlan = cadEntityBodySnapshotPlan;
