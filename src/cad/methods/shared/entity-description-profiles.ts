import type { CadSourceDefinition, CadSourceReference } from "../../types";
import {
  cadEntityBodySnapshotPlan,
  cadEntityContextDefinitions,
  cadEntityContextSources,
} from "./entity-context";
import {
  cadEntityQueryDefinitions,
  cadEntityQuerySources,
} from "./entity-query";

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

const arcGeometrySymbol = "_cad_entity_arc_geometry_snapshot";
const arcGeometrySource = "shared.entity-description-profiles.arc-geometry";
const arcGeometryImport = "shared.entity-description-profiles.arc-adsk-core";

/** Qualified Arc3D only; no generic geometry dispatcher or sibling fields. */
export const cadEntityArcGeometryDescriptionPlan = {
  roots: [arcGeometrySymbol],
  definitions: [
    {
      symbol: arcGeometrySymbol,
      sourceId: arcGeometrySource,
      dependencies: [
        { symbol: "adsk" },
        { symbol: "_cad_type" },
        { symbol: "_cad_xyz" },
      ],
    },
    { symbol: "adsk", sourceId: arcGeometryImport, dependencies: [] },
    ...cadEntityContextDefinitions.filter(
      ({ symbol }) => symbol === "_cad_type"
    ),
    ...cadEntityQueryDefinitions.filter(({ symbol }) => symbol === "_cad_xyz"),
  ] satisfies readonly CadSourceDefinition[],
  sources: [
    { id: arcGeometrySource, filename, symbol: arcGeometrySymbol },
    {
      id: arcGeometryImport,
      filename,
      symbol: "adsk",
      importName: "adsk.core",
    },
    ...cadEntityContextSources.filter(({ symbol }) => symbol === "_cad_type"),
    ...cadEntityQuerySources.filter(({ symbol }) => symbol === "_cad_xyz"),
  ] satisfies readonly CadSourceReference[],
} as const;

const lineGeometrySymbol = "_cad_entity_line_geometry_snapshot";
const lineGeometrySource = "shared.entity-description-profiles.line-geometry";
const lineGeometryMath = "shared.entity-description-profiles.line-math";

/** Canonical direction validation for the known three-float endpoint delta. */
export const cadEntityLineGeometryDescriptionPlan = {
  roots: [lineGeometrySymbol],
  definitions: [
    {
      symbol: lineGeometrySymbol,
      sourceId: lineGeometrySource,
      dependencies: [
        { symbol: "adsk" },
        { symbol: "_cad_type" },
        { symbol: "_cad_xyz" },
        { symbol: "math" },
      ],
    },
    ...cadEntityArcGeometryDescriptionPlan.definitions.filter(
      ({ symbol }) => symbol !== arcGeometrySymbol
    ),
    { symbol: "math", sourceId: lineGeometryMath, dependencies: [] },
  ] satisfies readonly CadSourceDefinition[],
  sources: [
    { id: lineGeometrySource, filename, symbol: lineGeometrySymbol },
    ...cadEntityArcGeometryDescriptionPlan.sources.filter(
      ({ symbol }) => symbol !== arcGeometrySymbol
    ),
    { id: lineGeometryMath, filename, symbol: "math", importName: "math" },
  ] satisfies readonly CadSourceReference[],
} as const;

const curveGeometryDescriptionPlan = (symbol: string, coordinates: boolean) => {
  const sourceId = `shared.entity-description-profiles.${symbol}`;
  const common = (candidate: string) =>
    candidate !== arcGeometrySymbol &&
    (coordinates || candidate !== "_cad_xyz");
  return {
    roots: [symbol],
    definitions: [
      {
        symbol,
        sourceId,
        dependencies: [
          { symbol: "adsk" },
          { symbol: "_cad_type" },
          ...(coordinates ? [{ symbol: "_cad_xyz" }] : []),
        ],
      },
      ...cadEntityArcGeometryDescriptionPlan.definitions.filter((definition) =>
        common(definition.symbol)
      ),
    ] satisfies readonly CadSourceDefinition[],
    sources: [
      { id: sourceId, filename, symbol },
      ...cadEntityArcGeometryDescriptionPlan.sources.filter((source) =>
        common(source.symbol)
      ),
    ] satisfies readonly CadSourceReference[],
  } as const;
};

export const cadEntityCircleGeometryDescriptionPlan =
  curveGeometryDescriptionPlan("_cad_entity_circle_geometry_snapshot", true);
export const cadEntityEllipseGeometryDescriptionPlan =
  curveGeometryDescriptionPlan("_cad_entity_ellipse_geometry_snapshot", true);
export const cadEntityEllipticalArcGeometryDescriptionPlan =
  curveGeometryDescriptionPlan(
    "_cad_entity_elliptical_arc_geometry_snapshot",
    true
  );
export const cadEntityNurbsCurveGeometryDescriptionPlan =
  curveGeometryDescriptionPlan(
    "_cad_entity_nurbs_curve_geometry_snapshot",
    false
  );
