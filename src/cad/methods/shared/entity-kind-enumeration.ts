import type { CadSourceDefinition, CadSourceReference } from "../../types";

const filename = "src/cad/methods/shared/entity-kind-enumeration.py";

/**
 * Scope and occurrence proxying belong to the caller; each plan contains only
 * the native enumerator for its qualified kind.
 */
const enumerationPlan = (symbol: string) => {
  const sourceId = `shared.entity-kind-enumeration.${symbol}`;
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
        id: "shared.entity-kind-enumeration.typing.adsk.fusion",
        filename,
        symbol: "adsk",
        importName: "adsk.fusion",
      },
    ] satisfies readonly CadSourceReference[],
  } as const;
};

export const cadEntitySketchEnumerationPlan = enumerationPlan(
  "_cad_entities_sketch"
);
export const cadEntityFeatureEnumerationPlan = enumerationPlan(
  "_cad_entities_feature"
);
export const cadEntityPlaneEnumerationPlan = enumerationPlan(
  "_cad_entities_plane"
);
export const cadEntityAxisEnumerationPlan =
  enumerationPlan("_cad_entities_axis");
export const cadEntityPointEnumerationPlan = enumerationPlan(
  "_cad_entities_point"
);
export const cadEntityFaceEnumerationPlan =
  enumerationPlan("_cad_entities_face");
export const cadEntityEdgeEnumerationPlan =
  enumerationPlan("_cad_entities_edge");
export const cadEntityVertexEnumerationPlan = enumerationPlan(
  "_cad_entities_vertex"
);
export const cadEntityProfileEnumerationPlan = enumerationPlan(
  "_cad_entities_profile"
);
