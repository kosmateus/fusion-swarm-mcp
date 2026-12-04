import type { CadSourceDefinition, CadSourceReference } from "../../types";
import { cadEntityBodySnapshotPlan } from "./entity-context";

const filename = "src/cad/methods/shared/entity-description-profiles.py";

const fragmentPlan = (symbol: string) => {
  const sourceId = `shared.entity-description-profiles.${symbol}`;
  return {
    roots: [symbol],
    definitions: [
      { symbol, sourceId, dependencies: [] },
    ] satisfies readonly CadSourceDefinition[],
    sources: [
      { id: sourceId, filename, symbol },
    ] satisfies readonly CadSourceReference[],
    typeCheckSources: [
      {
        id: "shared.entity-description-profiles.component-typing.adsk.fusion",
        filename,
        symbol: "adsk",
        importName: "adsk.fusion",
        typeOnly: true,
      },
    ] satisfies readonly CadSourceReference[],
  } as const;
};

// Canonical early-return branches; caller-owned scope preflight still applies.
export const cadEntityComponentEnumerationPlan = fragmentPlan(
  "_cad_entities_component"
);
export const cadEntityOccurrenceEnumerationPlan = fragmentPlan(
  "_cad_entities_occurrence"
);
export const cadEntityParameterEnumerationPlan = fragmentPlan(
  "_cad_entities_parameter"
);

/**
 * Only the observed Component shape with boolean isValid and BoundingBox3D.
 * The caller owns reference/target identity; the fragment refuses shape drift.
 * This is not a fallback for other component shapes or other entity kinds.
 */
const componentBoxSnapshot = fragmentPlan("_cad_entity_component_box_snapshot");
export const cadEntityComponentBoxDescriptionPlan = {
  ...componentBoxSnapshot,
  typeCheckSources: [
    ...componentBoxSnapshot.typeCheckSources,
    {
      id: "shared.entity-description-profiles.component-description-typing.Mapping",
      filename,
      symbol: "Mapping",
      importName: "collections.abc.Mapping",
      typeOnly: true,
    },
  ] satisfies readonly CadSourceReference[],
} as const;

/**
 * For an already-qualified body, describe is ref followed by this snapshot.
 * Reference production remains the caller's guarded resolver/serializer plan;
 * this fragment does not replace it with a query-specific body snapshot.
 */
export const cadEntityBodyDescriptionPlan = cadEntityBodySnapshotPlan;

/**
 * Native BRepEdge with the qualified canonical flag/box/geometry shape.
 * The caller owns identity, reference/frame projection and a separately
 * selected geometry serializer, including its geometry-shape guards.
 */
const nativeEdgeSnapshot = fragmentPlan("_cad_entity_native_edge_snapshot");
export const cadEntityNativeEdgeDescriptionPlan = {
  ...nativeEdgeSnapshot,
  typeCheckSources: [
    ...nativeEdgeSnapshot.typeCheckSources,
    ...(["Mapping", "Callable"] as const).map((symbol) => ({
      id: `shared.entity-description-profiles.edge-typing.${symbol}`,
      filename,
      symbol,
      importName: `collections.abc.${symbol}`,
      typeOnly: true,
    })),
  ] satisfies readonly CadSourceReference[],
} as const;
