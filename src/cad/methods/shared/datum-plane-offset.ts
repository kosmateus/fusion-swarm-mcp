import type { JsonValue } from "../../../contracts";
import { cadObservedBasicReferenceSourcePlan } from "../../basic-reference-plan";
import type { CadAliasSnapshot } from "../../routing/alias-observations";
import type { CadSourceDefinition, CadSourceReference } from "../../types";
import { cadEntityContextMethodProjection } from "./entity-context";

const filename = "src/cad/methods/shared/datum-plane-offset.py";

const definitions: readonly CadSourceDefinition[] = [
  {
    symbol: "_datum_plane_core",
    sourceId: "shared.datum-plane-offset.import.core",
    dependencies: [],
  },
  {
    symbol: "_datum_plane_fusion",
    sourceId: "shared.datum-plane-offset.import.fusion",
    dependencies: [],
  },
  {
    symbol: "_datum_plane_cast",
    sourceId: "shared.datum-plane-offset.import.cast",
    dependencies: [],
  },
  {
    symbol: "_datum_plane_associativity",
    sourceId: "shared.datum-plane-offset.associativity",
    dependencies: [
      { symbol: "_datum_plane_fusion" },
      { symbol: "_datum_plane_cast" },
    ],
  },
  {
    symbol: "_datum_plane_name",
    sourceId: "shared.datum-plane-offset.name",
    dependencies: [{ symbol: "_cad_items" }, { symbol: "_datum_plane_cast" }],
  },
  {
    symbol: "_datum_plane_finish",
    sourceId: "shared.datum-plane-offset.finish",
    dependencies: [
      { symbol: "_cad_require_result" },
      { symbol: "_datum_plane_fusion" },
      { symbol: "_datum_plane_cast" },
      { symbol: "_datum_plane_associativity" },
    ],
  },
  {
    symbol: "_datum_plane",
    sourceId: "shared.datum-plane-offset.handler",
    dependencies: [
      { symbol: "_datum_plane_name" },
      { symbol: "_datum_plane_finish" },
      { symbol: "_datum_plane_core" },
      { symbol: "_cad_require_result" },
      { symbol: "_datum_plane_cast" },
    ],
  },
];

const sources: readonly CadSourceReference[] = [
  {
    id: "shared.datum-plane-offset.import.core",
    filename,
    symbol: "_datum_plane_core",
    importName: "adsk.core",
  },
  {
    id: "shared.datum-plane-offset.import.fusion",
    filename,
    symbol: "_datum_plane_fusion",
    importName: "adsk.fusion",
  },
  {
    id: "shared.datum-plane-offset.import.cast",
    filename,
    symbol: "_datum_plane_cast",
    importName: "typing.cast",
  },
  {
    id: "shared.datum-plane-offset.associativity",
    filename,
    symbol: "_datum_plane_associativity",
  },
  {
    id: "shared.datum-plane-offset.name",
    filename,
    symbol: "_datum_plane_name",
  },
  {
    id: "shared.datum-plane-offset.finish",
    filename,
    symbol: "_datum_plane_finish",
  },
  {
    id: "shared.datum-plane-offset.handler",
    filename,
    symbol: "_datum_plane",
  },
];

const typeCheckSources: readonly CadSourceReference[] = [
  {
    id: "shared.datum-plane-offset.type-context",
    filename,
    symbol: "_DatumPlaneContext",
    typeOnly: true,
    members: [
      "design",
      "component",
      "occurrence",
      "assert_identity",
      "proxy",
      "ref",
      "resolve",
    ],
    typeOnlyClassName: "_DatumPlaneContext",
    typeOnlyProtocol: true,
  },
  {
    id: "shared.datum-plane-offset.type-offset-context",
    filename,
    symbol: "_DatumPlaneOffsetContext",
    typeOnly: true,
    members: ["length"],
    typeOnlyClassName: "_DatumPlaneOffsetContext",
    typeOnlyProtocol: true,
  },
  {
    id: "shared.datum-plane-offset.type-xyz",
    filename,
    symbol: "_DatumPlaneXYZ",
    typeOnly: true,
    members: ["x", "y", "z"],
    typeOnlyClassName: "_DatumPlaneXYZ",
    typeOnlyProtocol: true,
  },
  {
    id: "shared.datum-plane-offset.type-geometry",
    filename,
    symbol: "_DatumPlaneGeometry",
    typeOnly: true,
    members: ["origin", "normal"],
    typeOnlyClassName: "_DatumPlaneGeometry",
    typeOnlyProtocol: true,
  },
  {
    id: "shared.datum-plane-offset.type-bounding-box",
    filename,
    symbol: "_DatumPlaneBoundingBox",
    typeOnly: true,
    members: ["minPoint", "maxPoint"],
    typeOnlyClassName: "_DatumPlaneBoundingBox",
    typeOnlyProtocol: true,
  },
];

const projectContext = (
  members: readonly string[],
  constructorBindings?: Readonly<Record<string, null>>
) =>
  cadEntityContextMethodProjection(
    [...new Set([...members, "proxy", "length"])],
    constructorBindings
  );

const mergeBy = <T>(values: readonly T[], keyOf: (value: T) => string) => {
  const merged = new Map<string, T>();
  for (const value of values) merged.set(keyOf(value), value);
  return [...merged.values()];
};

/** Plans only the offset-plane handler and its concrete reference capabilities. */
export const cadDatumPlaneOffsetSourcePlan = (
  plane: JsonValue,
  aliases: CadAliasSnapshot
) => {
  const referencePlan = cadObservedBasicReferenceSourcePlan(
    plane,
    aliases,
    projectContext,
    "plane",
    true
  );
  return {
    ...referencePlan,
    roots: [...referencePlan.roots, "_datum_plane"],
    definitions: mergeBy(
      [...referencePlan.definitions, ...definitions],
      ({ symbol }) => symbol
    ),
    sources: mergeBy([...referencePlan.sources, ...sources], ({ id }) => id),
    typeCheckSources: mergeBy(
      [...referencePlan.typeCheckSources, ...typeCheckSources],
      ({ id }) => id
    ),
  };
};

export {
  definitions as cadDatumPlaneOffsetDefinitions,
  sources as cadDatumPlaneOffsetSources,
  typeCheckSources as cadDatumPlaneOffsetTypeCheckSources,
};
