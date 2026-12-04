import type { JsonValue } from "../../../contracts";
import { cadObservedBasicReferenceSourcePlan } from "../../basic-reference-plan";
import {
  discoverCadReferenceGraph,
  type CadAliasSnapshot,
} from "../../routing/alias-observations";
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
    symbol: "_datum_plane_reference_kind",
    sourceId: "shared.datum-plane-offset.reference-kind",
    dependencies: [{ symbol: "_datum_plane_cast" }],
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
    symbol: "_datum_plane_start",
    sourceId: "shared.datum-plane-offset.start",
    dependencies: [
      { symbol: "_datum_plane_name" },
      { symbol: "_cad_require_result" },
    ],
  },
  {
    symbol: "_datum_plane_apply",
    sourceId: "shared.datum-plane-offset.apply",
    dependencies: [
      { symbol: "_datum_plane_finish" },
      { symbol: "_datum_plane_core" },
      { symbol: "_cad_require_result" },
      { symbol: "_datum_plane_cast" },
    ],
  },
  {
    symbol: "_datum_plane",
    sourceId: "shared.datum-plane-offset.handler",
    dependencies: [
      { symbol: "_datum_plane_reference_kind" },
      { symbol: "_datum_plane_start" },
      { symbol: "_datum_plane_apply" },
      { symbol: "_datum_plane_cast" },
    ],
  },
  {
    symbol: "_datum_plane_with_kind",
    sourceId: "shared.datum-plane-offset.handler-with-kind",
    dependencies: [
      { symbol: "_datum_plane_start" },
      { symbol: "_datum_plane_apply" },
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
    id: "shared.datum-plane-offset.reference-kind",
    filename,
    symbol: "_datum_plane_reference_kind",
  },
  {
    id: "shared.datum-plane-offset.finish",
    filename,
    symbol: "_datum_plane_finish",
  },
  {
    id: "shared.datum-plane-offset.start",
    filename,
    symbol: "_datum_plane_start",
  },
  {
    id: "shared.datum-plane-offset.apply",
    filename,
    symbol: "_datum_plane_apply",
  },
  {
    id: "shared.datum-plane-offset.handler",
    filename,
    symbol: "_datum_plane",
  },
  {
    id: "shared.datum-plane-offset.handler-with-kind",
    filename,
    symbol: "_datum_plane_with_kind",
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
) => {
  const contextBindings = { ...constructorBindings };
  // Datum-plane creation uses the active owner even when its reference has no scope.
  delete contextBindings["track_reference_scope"];
  return cadEntityContextMethodProjection(
    [...new Set([...members, "proxy", "length"])],
    contextBindings
  );
};

const mergeBy = <T>(values: readonly T[], keyOf: (value: T) => string) => {
  const merged = new Map<string, T>();
  for (const value of values) merged.set(keyOf(value), value);
  return [...merged.values()];
};

const isRecord = (
  value: JsonValue | undefined
): value is { readonly [key: string]: JsonValue } =>
  value !== null &&
  value !== undefined &&
  typeof value === "object" &&
  !Array.isArray(value);

const originKinds: Readonly<Record<string, string>> = {
  root: "component",
  XY: "plane",
  XZ: "plane",
  YZ: "plane",
  X: "axis",
  Y: "axis",
  Z: "axis",
  origin: "point",
};

type OffsetReferenceKind = "plane" | "face";

const offsetReferenceKind = (
  reference: JsonValue,
  aliases: CadAliasSnapshot
): OffsetReferenceKind => {
  const graph = discoverCadReferenceGraph(reference, aliases);
  if (graph.queries.length)
    throw new Error("Query aliases are not supported for offset planes");

  for (const observation of graph.references) {
    if (!isRecord(observation.reference)) continue;
    const token = observation.reference["token"];
    if (token === undefined || token === null || token === "") continue;
    if (
      typeof observation.reference["kind"] !== "string" &&
      observation.expectedKind === undefined
    )
      throw new Error(
        "Offset reference token requires a method-owned observed kind"
      );
  }

  const visit = (value: JsonValue, visited: ReadonlySet<string>): string => {
    const data =
      typeof value === "string"
        ? { name: value }
        : isRecord(value)
          ? value
          : undefined;
    if (data === undefined)
      throw new Error("Offset reference must be a plane or planar face");
    if (Object.hasOwn(data, "query"))
      throw new Error("Query aliases are not supported for offset planes");
    const token = data["token"];
    const name = data["name"];
    if (token !== undefined && token !== null && typeof token !== "string")
      throw new Error("Offset reference token must be text");
    if (name !== undefined && name !== null && typeof name !== "string")
      throw new Error("Offset reference name must be text");
    const kind = data["kind"];
    if (typeof kind === "string") {
      if (kind !== "plane" && kind !== "face")
        throw new Error(
          "Offset reference must be a construction plane or planar face"
        );
      if (
        !(typeof token === "string" && token.length > 0) &&
        !(typeof name === "string" && name.length > 0)
      )
        throw new Error(
          "Offset reference must identify a plane or planar face"
        );
      return kind;
    }
    if (kind !== undefined && kind !== null)
      throw new Error("Offset reference kind must be text");
    if (token)
      throw new Error(
        "Offset reference token requires a method-owned observed kind"
      );
    if (typeof name !== "string" || name.length === 0)
      throw new Error("Offset reference must be a plane or planar face");
    const originKind = originKinds[name];
    if (originKind !== undefined) return originKind;
    if (!Object.hasOwn(aliases, name))
      throw new Error(
        "Basic reference plan requires observed aliases: " + name
      );
    if (visited.has(name))
      throw new Error("Cyclic observed alias reference: " + name);
    const next = new Set(visited);
    next.add(name);
    const alias = aliases[name];
    if (alias === undefined)
      throw new Error(
        "Basic reference plan requires observed aliases: " + name
      );
    return alias === null
      ? "plane"
      : visit(JSON.parse(alias) as JsonValue, next);
  };

  const kind = visit(reference, new Set());
  if (kind !== "plane" && kind !== "face")
    throw new Error(
      "Offset reference must be a construction plane or planar face"
    );
  return kind;
};

const createDatumPlaneOffsetSourcePlan = (
  plane: JsonValue,
  aliases: CadAliasSnapshot,
  knownKindHandler: boolean
) => {
  const inputKind = offsetReferenceKind(plane, aliases);
  const referencePlan = cadObservedBasicReferenceSourcePlan(
    plane,
    aliases,
    projectContext,
    inputKind,
    true,
    "plane"
  );
  return {
    ...referencePlan,
    referenceKind: inputKind,
    roots: [
      ...referencePlan.roots,
      knownKindHandler ? "_datum_plane_with_kind" : "_datum_plane",
    ],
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

/** Plans the compatible runtime handler and its observed reference capabilities. */
export const cadDatumPlaneOffsetSourcePlan = (
  plane: JsonValue,
  aliases: CadAliasSnapshot
) => createDatumPlaneOffsetSourcePlan(plane, aliases, false);

/** Plans a minimal handler call when the host can supply its guarded kind. */
export const cadDatumPlaneOffsetKnownKindSourcePlan = (
  plane: JsonValue,
  aliases: CadAliasSnapshot
) => createDatumPlaneOffsetSourcePlan(plane, aliases, true);

export {
  definitions as cadDatumPlaneOffsetDefinitions,
  sources as cadDatumPlaneOffsetSources,
  typeCheckSources as cadDatumPlaneOffsetTypeCheckSources,
};
