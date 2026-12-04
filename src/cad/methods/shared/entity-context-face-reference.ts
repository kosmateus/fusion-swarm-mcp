import type { CadSourceDefinition, CadSourceReference } from "../../types";

const filename = "src/cad/methods/shared/entity-context-face-reference.py";
const sourceId = "shared.entity-context.face-reference";
const symbol = "_cad_basic_reference_ref_face";

export const cadEntityContextFaceReferenceDefinitions: readonly CadSourceDefinition[] =
  [
    {
      symbol,
      sourceId,
      dependencies: [
        "_cad_cast",
        "_cad_type",
        "_cad_basic_reference_ref_root",
      ].map((dependency) => ({ symbol: dependency })),
    },
  ];

export const cadEntityContextFaceReferenceSources: readonly CadSourceReference[] =
  [
    {
      id: sourceId,
      filename,
      symbol,
    },
  ];
