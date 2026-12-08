import type { JsonValue } from "../../contracts";
import { createCadRuntime } from "../compiler";
import type {
  CadMethodBuildInput,
  CadMethodModule,
  CadSourceDefinition,
  CadSourceReference,
} from "../types";
import {
  createCadAliasObservationPreparer,
  cadAliasObservationGuardLines,
} from "../alias-observation-preparer";
import {
  cadObservedChildRequestId,
  type CadObservedPlanner,
  type CadObservedRoot,
} from "../observed-advance";
import type { CadObservedBuildFence } from "../observed-build";
import { reduceCadObservedAliasBatchPrefix } from "../observed-alias-prefix";
import {
  cadDocumentPinDefinitions,
  cadDocumentPinPlan,
  cadDocumentPinSources,
  cadDocumentPinTypingSources,
  cadDocumentTypingSources,
} from "./shared/document";
import {
  cadEntityContextDefinitions,
  cadEntityContextMethodProjection,
  cadEntityAliasAbsenceAssertionPlan,
  cadEntityAliasAssertionPlan,
  cadEntityAliasDefinitions,
  cadEntityAliasSources,
  cadEntityBodyCandidatesPlan,
  cadEntityContextSources,
  cadEntityContextTypingSources,
  cadEntityRootBodyContextDefinitions,
  cadEntityRootBodyContextSources,
  cadEntityRootBodyContextTypingSources,
} from "./shared/entity-context";
import {
  cadObservedReferenceQueryComposition,
  type CadReferenceQueryComposition,
} from "./shared/reference-query-composer";
import { discoverCadReferenceObservations } from "../routing/alias-observations";

const operation = "measure.section";
const filename = "src/cad/methods/measure-section.py";
const documentContextDefinitions = cadEntityRootBodyContextDefinitions.filter(
  ({ symbol }) => symbol === "_CadDocumentContext"
);
const documentContextSources = cadEntityRootBodyContextSources.filter(
  ({ symbol }) => symbol === "_CadDocumentContext"
);
const itemDefinitions = cadEntityContextDefinitions.filter(
  ({ symbol }) => symbol === "_cad_items"
);
const itemSources = cadEntityContextSources.filter(
  ({ symbol }) => symbol === "_cad_items"
);
const origins: Readonly<Record<string, string>> = {
  XY: "xYConstructionPlane",
  XZ: "xZConstructionPlane",
  YZ: "yZConstructionPlane",
};
const scales = { mm: 10, cm: 1, m: 0.01, in: 1 / 2.54 } as const;
type LengthUnit = keyof typeof scales;
type ReferenceRole = "body" | "plane" | "component" | "occurrence";
type SupportedKind = "body" | "face" | "plane" | "component" | "occurrence";
type RecordValue = { readonly [key: string]: JsonValue };

const requiredKind = (role: ReferenceRole): SupportedKind | undefined =>
  role === "body"
    ? "body"
    : role === "component"
      ? "component"
      : role === "occurrence"
        ? "occurrence"
        : undefined;

type SectionInput = {
  readonly body: JsonValue;
  readonly plane: JsonValue;
  readonly units: LengthUnit;
};

type ReferenceProfile =
  | {
      readonly kind: "name";
      readonly name: string;
      readonly referenceKind?: SupportedKind;
      readonly component?: ReferenceProfile;
      readonly occurrence?: ReferenceProfile;
    }
  | {
      readonly kind: "token";
      readonly token: string;
      readonly referenceKind?: SupportedKind;
      readonly component?: ReferenceProfile;
      readonly occurrence?: ReferenceProfile;
    }
  | {
      readonly kind: "origin";
      readonly name: string;
      readonly component?: ReferenceProfile;
      readonly occurrence?: ReferenceProfile;
    }
  | { readonly kind: "query"; readonly referenceKind?: SupportedKind };

interface NameTarget {
  readonly name: string;
  readonly kind?: SupportedKind;
}

interface ResolvedReference {
  readonly names: readonly NameTarget[];
  readonly token?: string;
  readonly tokenKind?: SupportedKind;
  readonly origin?: string;
  readonly firstName: string;
  readonly component?: ResolvedReference;
  readonly occurrence?: ResolvedReference;
}

const isRecord = (value: JsonValue): value is RecordValue =>
  value !== null && typeof value === "object" && !Array.isArray(value);

const readInput = (data: JsonValue): SectionInput => {
  if (!isRecord(data))
    throw new Error("measure.section data must be an object");
  const missing = ["body", "plane"].filter((key) => !Object.hasOwn(data, key));
  const unsupported = Object.keys(data)
    .filter((key) => !["body", "plane", "mode", "units"].includes(key))
    .sort();
  if (missing.length || unsupported.length)
    throw new Error(
      `Missing inputs: [${missing
        .map((key) => `'${key}'`)
        .join(", ")}]; unsupported inputs: [${unsupported
        .map((key) => `'${key}'`)
        .join(", ")}]`
    );
  if (Object.hasOwn(data, "mode") && data["mode"] !== "curves")
    throw new Error(
      "Section supports computed intersection curves only; filled area and UI section analysis are unsupported"
    );
  const units = Object.hasOwn(data, "units") ? data["units"] : "mm";
  if (typeof units !== "string" || !Object.hasOwn(scales, units))
    throw new Error(
      `Unsupported length units: ${typeof units === "string" ? units : String(units)}`
    );
  return {
    body: data["body"]!,
    plane: data["plane"]!,
    units: units as LengthUnit,
  };
};

const referenceProfile = (
  value: JsonValue,
  role: ReferenceRole
): ReferenceProfile => {
  if (typeof value === "string") {
    if (!value) throw new Error(`${role} reference must not be empty`);
    if (role === "plane" && Object.hasOwn(origins, value))
      return { kind: "origin", name: value };
    return { kind: "name", name: value };
  }
  if (!isRecord(value))
    throw new Error(`${role} must be a name or reference object`);
  const allowsScope = role === "body" || role === "plane";
  const allowedFields = allowsScope
    ? ["name", "token", "kind", "component", "occurrence", "query"]
    : ["name", "token", "kind"];
  const unsupported = Object.keys(value).filter(
    (key) => !allowedFields.includes(key)
  );
  if (unsupported.length)
    throw new Error(
      `${role} reference fields are not qualified for measure.section: ${unsupported.sort().join(", ")}`
    );
  const component =
    allowsScope && value["component"] != null
      ? referenceProfile(value["component"], "component")
      : undefined;
  const occurrence =
    allowsScope && value["occurrence"] != null
      ? referenceProfile(value["occurrence"], "occurrence")
      : undefined;
  const rawKind = value["kind"];
  const referenceKind =
    rawKind === "body" ||
    rawKind === "plane" ||
    rawKind === "face" ||
    rawKind === "component" ||
    rawKind === "occurrence"
      ? rawKind
      : undefined;
  if (rawKind !== undefined && rawKind !== null) {
    const allowed =
      role === "body"
        ? rawKind === "body"
        : role === "plane"
          ? rawKind === "plane" || rawKind === "face"
          : role === "component"
            ? rawKind === "component"
            : rawKind === "occurrence";
    if (!allowed)
      throw new Error(
        role === "body"
          ? "Section body reference kind must be body"
          : role === "plane"
            ? "Section plane reference kind must be plane or face"
            : `Section ${role} reference kind must be ${role}`
      );
  }
  if (Object.hasOwn(value, "query")) {
    const unsupportedQueryFields = Object.keys(value).filter(
      (key) => !["kind", "query"].includes(key)
    );
    if (unsupportedQueryFields.length)
      throw new Error(
        `${role} query reference fields are not supported: ${unsupportedQueryFields.sort().join(", ")}`
      );
    return {
      kind: "query",
      ...(referenceKind === undefined ? {} : { referenceKind }),
    };
  }
  const token = value["token"];
  if (Object.hasOwn(value, "token")) {
    if (typeof token !== "string" || !token)
      throw new Error(`${role} token must be a nonempty string`);
    return {
      kind: "token",
      token,
      ...(referenceKind === undefined ? {} : { referenceKind }),
      ...(component === undefined ? {} : { component }),
      ...(occurrence === undefined ? {} : { occurrence }),
    };
  }
  const name = value["name"];
  if (typeof name !== "string" || !name)
    throw new Error(`${role} reference requires a nonempty name or token`);
  if (role === "plane" && Object.hasOwn(origins, name))
    return {
      kind: "origin",
      name,
      ...(component === undefined ? {} : { component }),
      ...(occurrence === undefined ? {} : { occurrence }),
    };
  return {
    kind: "name",
    name,
    ...(referenceKind === undefined ? {} : { referenceKind }),
    ...(component === undefined ? {} : { component }),
    ...(occurrence === undefined ? {} : { occurrence }),
  };
};

const supportedAliasTarget = (
  value: JsonValue,
  role: ReferenceRole
): ReferenceProfile => {
  if (typeof value === "string") return referenceProfile(value, role);
  if (!isRecord(value) || Object.hasOwn(value, "query"))
    throw new Error(
      `measure.section ${role} alias must resolve to a basic name or token reference`
    );
  const unsupported = Object.keys(value).filter(
    (key) => !["name", "token", "kind"].includes(key)
  );
  if (unsupported.length)
    throw new Error(
      `measure.section ${role} alias has unqualified fields: ${unsupported.sort().join(", ")}`
    );
  return referenceProfile(value, role);
};

const resolveReference = (
  profile: ReferenceProfile,
  role: ReferenceRole,
  snapshot: Readonly<Record<string, string | null>>
): ResolvedReference => {
  if (profile.kind === "query")
    throw new Error(
      `measure.section ${role} query references require a narrower query resolver`
    );
  if (profile.kind === "origin") {
    if (role !== "plane")
      throw new Error("An origin reference cannot be used as a section body");
    return {
      names: [],
      origin: profile.name,
      firstName: profile.name,
      ...(profile.component === undefined
        ? {}
        : {
            component: resolveReference(
              profile.component,
              "component",
              snapshot
            ),
          }),
      ...(profile.occurrence === undefined
        ? {}
        : {
            occurrence: resolveReference(
              profile.occurrence,
              "occurrence",
              snapshot
            ),
          }),
    };
  }
  if (profile.kind === "token") {
    const tokenKind = profile.referenceKind ?? requiredKind(role);
    return {
      names: [],
      token: profile.token,
      ...(tokenKind === undefined ? {} : { tokenKind }),
      firstName: profile.token,
      ...(profile.component === undefined
        ? {}
        : {
            component: resolveReference(
              profile.component,
              "component",
              snapshot
            ),
          }),
      ...(profile.occurrence === undefined
        ? {}
        : {
            occurrence: resolveReference(
              profile.occurrence,
              "occurrence",
              snapshot
            ),
          }),
    };
  }

  const names: NameTarget[] = [
    {
      name: profile.name,
      ...(profile.referenceKind === undefined
        ? {}
        : { kind: profile.referenceKind }),
    },
  ];
  const visited = new Set<string>();
  let token: string | undefined;
  let tokenKind: SupportedKind | undefined;
  let origin: string | undefined;
  let current = profile.name;
  for (;;) {
    if (visited.has(current))
      throw new Error(`Cyclic measure.section alias: ${current}`);
    visited.add(current);
    if (role === "component" && current === "root") break;
    if (!Object.hasOwn(snapshot, current))
      throw new Error(`measure.section alias was not observed: ${current}`);
    const raw = snapshot[current]!;
    if (raw === null) break;
    if (typeof raw !== "string")
      throw new Error("measure.section alias observation is invalid");
    const target = supportedAliasTarget(JSON.parse(raw) as JsonValue, role);
    if (target.kind === "query")
      throw new Error(
        `measure.section ${role} alias contains a query reference`
      );
    if (target.kind === "origin") {
      origin = target.name;
      break;
    }
    if (target.kind === "token") {
      token = target.token;
      tokenKind = target.referenceKind ?? requiredKind(role);
      break;
    }
    names.push({
      name: target.name,
      ...(target.referenceKind === undefined
        ? {}
        : { kind: target.referenceKind }),
    });
    current = target.name;
  }
  return {
    names,
    ...(token === undefined ? {} : { token }),
    ...(tokenKind === undefined ? {} : { tokenKind }),
    ...(origin === undefined ? {} : { origin }),
    firstName: profile.name,
    ...(profile.component === undefined
      ? {}
      : {
          component: resolveReference(profile.component, "component", snapshot),
        }),
    ...(profile.occurrence === undefined
      ? {}
      : {
          occurrence: resolveReference(
            profile.occurrence,
            "occurrence",
            snapshot
          ),
        }),
  };
};

const sectionSymbols = [
  "_measure_section_unique",
  "_measure_section_body_name_candidates",
  "_measure_section_body_proxy_name_candidates",
  "_measure_section_plane_name_candidates",
  "_measure_section_plane_only_name_candidates",
  "_measure_section_face_name_candidates",
  "_measure_section_plane_proxy_name_candidates",
  "_measure_section_plane_only_proxy_name_candidates",
  "_measure_section_face_proxy_name_candidates",
  "_measure_section_proxy",
  "_measure_section_root_query_proxy",
  "_measure_section_component_name_candidates",
  "_measure_section_occurrence_name_candidates",
  "_measure_section_kind",
  "_measure_section_token_any",
  "_measure_section_token_kind",
  "_measure_section_face_geometry",
  "_measure_section_construction_plane_geometry",
  "_measure_section_plane_geometry",
  "_measure_section_xyz",
  "_measure_section_curve_geometry",
  "_measure_section_require_result",
  "_measure_section_copy_local",
  "_measure_section_copy_proxy",
  "_measure_section_owner",
  "_measure_section_assert_owner",
  "_measure_section_component_ref",
  "_measure_section_space",
  "_measure_section_length",
  "_measure_section_intersection",
] as const;

const sectionDependencies: Readonly<
  Record<(typeof sectionSymbols)[number], readonly string[]>
> = {
  _measure_section_unique: [],
  _measure_section_body_name_candidates: ["_cad_entity_candidate_bodies"],
  _measure_section_body_proxy_name_candidates: [
    "_cad_entity_candidate_bodies",
    "_measure_section_proxy",
  ],
  _measure_section_plane_name_candidates: [
    "_measure_section_plane_only_name_candidates",
    "_measure_section_face_name_candidates",
  ],
  _measure_section_plane_only_name_candidates: ["_cad_items"],
  _measure_section_face_name_candidates: [
    "_cad_entity_candidate_bodies",
    "_cad_items",
  ],
  _measure_section_plane_proxy_name_candidates: [
    "_measure_section_plane_only_proxy_name_candidates",
    "_measure_section_face_proxy_name_candidates",
  ],
  _measure_section_plane_only_proxy_name_candidates: [
    "_cad_items",
    "_measure_section_proxy",
  ],
  _measure_section_face_proxy_name_candidates: [
    "_cad_entity_candidate_bodies",
    "_cad_items",
    "_measure_section_proxy",
  ],
  _measure_section_proxy: ["_measure_section_require_result"],
  _measure_section_root_query_proxy: [],
  _measure_section_component_name_candidates: ["_cad_items"],
  _measure_section_occurrence_name_candidates: ["_cad_items"],
  _measure_section_kind: [],
  _measure_section_token_any: ["_measure_section_unique"],
  _measure_section_token_kind: [
    "_measure_section_unique",
    "_measure_section_kind",
  ],
  _measure_section_face_geometry: ["_measure_section_kind"],
  _measure_section_construction_plane_geometry: [],
  _measure_section_plane_geometry: [
    "_measure_section_kind",
    "_measure_section_face_geometry",
    "_measure_section_construction_plane_geometry",
  ],
  _measure_section_xyz: [],
  _measure_section_curve_geometry: [
    "_measure_section_kind",
    "_measure_section_xyz",
    "math",
  ],
  _measure_section_require_result: [],
  _measure_section_copy_local: ["_measure_section_require_result"],
  _measure_section_copy_proxy: ["_measure_section_require_result"],
  _measure_section_owner: ["_measure_section_kind"],
  _measure_section_assert_owner: ["_measure_section_owner"],
  _measure_section_component_ref: [],
  _measure_section_space: [
    "_cad_items",
    "_measure_section_owner",
    "_measure_section_component_ref",
  ],
  _measure_section_length: ["math"],
  _measure_section_intersection: [
    "_cad_items",
    "_measure_section_curve_geometry",
    "_measure_section_length",
  ],
};

const sectionDefinitions: readonly CadSourceDefinition[] = sectionSymbols.map(
  (symbol) => ({
    symbol,
    sourceId: `measure.section.${symbol}`,
    dependencies: sectionDependencies[symbol].map((dependency) => ({
      symbol: dependency,
    })),
  })
);

const sectionSources: readonly CadSourceReference[] = sectionSymbols.map(
  (symbol) => ({
    id: `measure.section.${symbol}`,
    filename,
    symbol,
  })
);

const mathDefinition: CadSourceDefinition = {
  symbol: "math",
  sourceId: "measure.section.math",
  dependencies: [],
};
const mathSource: CadSourceReference = {
  id: "measure.section.math",
  filename,
  symbol: "math",
  importName: "math",
};

const documentPlan = (document: CadMethodBuildInput["document"]) =>
  cadDocumentPinPlan(document, {
    narrowNameCID: true,
    knownPinDictionary: true,
  });

const aliasPlan = (snapshot: Readonly<Record<string, string | null>>) => {
  const roots: string[] = [];
  if (Object.values(snapshot).some((value) => value !== null)) {
    roots.push(...cadEntityAliasAssertionPlan.roots);
  }
  if (Object.values(snapshot).includes(null)) {
    roots.push(...cadEntityAliasAbsenceAssertionPlan.roots);
  }
  return roots;
};

const referenceRoots = (
  body: ResolvedReference | undefined,
  plane: ResolvedReference | undefined
): readonly string[] => {
  const roots: string[] = [];
  if (body?.names.length)
    roots.push(
      body.occurrence === undefined
        ? "_measure_section_body_name_candidates"
        : "_measure_section_body_proxy_name_candidates"
    );
  if (body?.names.length) roots.push("_measure_section_unique");
  if (body?.token !== undefined)
    roots.push(
      body.tokenKind === undefined
        ? "_measure_section_token_any"
        : "_measure_section_token_kind",
      ...(body.tokenKind === undefined ? [] : ["_measure_section_kind"])
    );
  if (plane?.names.length) {
    for (const target of plane.names) {
      roots.push(
        plane.occurrence === undefined
          ? target.kind === "face"
            ? "_measure_section_face_name_candidates"
            : target.kind === "plane"
              ? "_measure_section_plane_only_name_candidates"
              : "_measure_section_plane_name_candidates"
          : target.kind === "face"
            ? "_measure_section_face_proxy_name_candidates"
            : target.kind === "plane"
              ? "_measure_section_plane_only_proxy_name_candidates"
              : "_measure_section_plane_proxy_name_candidates"
      );
    }
    roots.push("_measure_section_unique");
  }
  if (plane?.token !== undefined)
    roots.push(
      plane.tokenKind === undefined
        ? "_measure_section_token_any"
        : "_measure_section_token_kind",
      ...(plane.tokenKind === undefined ? [] : ["_measure_section_kind"])
    );
  for (const [scope, role] of [
    [body?.component, "component"],
    [body?.occurrence, "occurrence"],
    [plane?.component, "component"],
    [plane?.occurrence, "occurrence"],
  ] as const) {
    if (scope === undefined) continue;
    if (scope.names.some(({ name }) => name !== "root"))
      roots.push(
        role === "component"
          ? "_measure_section_component_name_candidates"
          : "_measure_section_occurrence_name_candidates"
      );
    if (scope.names.length || scope.token !== undefined)
      roots.push("_measure_section_unique");
    if (scope.token !== undefined)
      roots.push("_measure_section_token_kind", "_measure_section_kind");
  }
  const hasScope =
    body?.component !== undefined ||
    body?.occurrence !== undefined ||
    plane?.component !== undefined ||
    plane?.occurrence !== undefined;
  if (hasScope || body?.token !== undefined || plane?.token !== undefined) {
    roots.push(
      "_measure_section_space",
      "_measure_section_owner",
      "_measure_section_component_ref",
      "_cad_items"
    );
    if (body?.occurrence !== undefined || plane?.occurrence !== undefined)
      roots.push("_measure_section_proxy", "_measure_section_require_result");
    if (hasScope && (body?.token !== undefined || plane?.token !== undefined))
      roots.push("_measure_section_assert_owner");
  }
  return roots;
};

const scopeResolutionLines = (
  prefix: "body" | "plane",
  reference: ResolvedReference
): readonly string[] => {
  const component = reference.component;
  const occurrence = reference.occurrence;
  const lines = [`${prefix}_component = root`, `${prefix}_occurrence = None`];
  const componentType = "adsk.fusion.Component";
  if (component !== undefined) {
    lines.push(`${prefix}_component_candidates: list[object] = []`);
    for (const { name } of component.names) {
      lines.push(
        name === "root"
          ? `${prefix}_component_candidates.append(root)`
          : `${prefix}_component_candidates.extend(_measure_section_component_name_candidates(design, ${JSON.stringify(name)}))`
      );
    }
    if (component.token !== undefined)
      lines.push(
        `${prefix}_component_candidates.append(_cad_document_cast(${JSON.stringify(componentType)}, _measure_section_token_kind(design, ${JSON.stringify(component.token)}, "Component")))`
      );
    lines.push(
      `${prefix}_component = _cad_document_cast(${JSON.stringify(componentType)}, _measure_section_unique(${prefix}_component_candidates, ${JSON.stringify(`Reference ${component.firstName}`)}))`
    );
  }
  if (occurrence !== undefined) {
    lines.push(`${prefix}_occurrence_candidates: list[object] = []`);
    for (const { name } of occurrence.names)
      lines.push(
        `${prefix}_occurrence_candidates.extend(_measure_section_occurrence_name_candidates(root, ${JSON.stringify(name)}))`
      );
    if (occurrence.token !== undefined)
      lines.push(
        `${prefix}_occurrence_candidates.append(_cad_document_cast("adsk.fusion.Occurrence", _measure_section_token_kind(design, ${JSON.stringify(occurrence.token)}, "Occurrence")))`
      );
    lines.push(
      `${prefix}_occurrence = _cad_document_cast("adsk.fusion.Occurrence", _measure_section_unique(${prefix}_occurrence_candidates, ${JSON.stringify(`Reference ${occurrence.firstName}`)}))`
    );
    if (component !== undefined)
      lines.push(
        `if ${prefix}_occurrence.component != ${prefix}_component:`,
        `    raise ValueError(${JSON.stringify("Component and occurrence contexts disagree")})`
      );
    lines.push(`${prefix}_component = ${prefix}_occurrence.component`);
  }
  return lines;
};

const tokenObjectType = (
  kind: SupportedKind | undefined
): string | undefined =>
  kind === undefined
    ? undefined
    : kind === "body"
      ? "BRepBody"
      : kind === "face"
        ? "BRepFace"
        : kind === "plane"
          ? "ConstructionPlane"
          : kind === "component"
            ? "Component"
            : "Occurrence";

const tokenLines = (
  prefix: "body" | "plane",
  reference: ResolvedReference
): readonly string[] => {
  if (reference.token === undefined) return [];
  const objectType = tokenObjectType(reference.tokenKind);
  const resolver =
    objectType === undefined
      ? "_measure_section_token_any"
      : "_measure_section_token_kind";
  const entityType =
    prefix === "body"
      ? "adsk.fusion.BRepBody"
      : reference.tokenKind === "face"
        ? "adsk.fusion.BRepFace"
        : reference.tokenKind === "plane"
          ? "adsk.fusion.ConstructionPlane"
          : "adsk.core.Base";
  const lines = [
    `${prefix}_token_entity = _cad_document_cast(${JSON.stringify(entityType)}, ${resolver}(design, ${JSON.stringify(reference.token)}${objectType === undefined ? "" : `, ${JSON.stringify(objectType)}`}))`,
  ];
  if (reference.component !== undefined || reference.occurrence !== undefined)
    lines.push(
      `_measure_section_assert_owner(${prefix}_token_entity, ${prefix}_component)`
    );
  if (reference.occurrence !== undefined)
    lines.push(
      `${prefix}_token_entity = _measure_section_proxy(${prefix}_token_entity, ${prefix}_occurrence)`
    );
  return lines;
};

const planeGeometryResolver = (plane: ResolvedReference): string => {
  const onlyConstructionPlanes =
    plane.origin !== undefined ||
    (plane.token !== undefined &&
      plane.names.length === 0 &&
      plane.tokenKind === "plane") ||
    (plane.token === undefined &&
      plane.names.length > 0 &&
      plane.names.every(({ kind }) => kind === "plane"));
  if (onlyConstructionPlanes)
    return "_measure_section_construction_plane_geometry";

  const onlyFaces =
    plane.origin === undefined &&
    ((plane.token !== undefined &&
      plane.names.length === 0 &&
      plane.tokenKind === "face") ||
      (plane.token === undefined &&
        plane.names.length > 0 &&
        plane.names.every(({ kind }) => kind === "face")));
  if (onlyFaces) return "_measure_section_face_geometry";
  return "_measure_section_plane_geometry";
};

const queryUsesOccurrenceScope = (query: JsonValue): boolean => {
  if (!isRecord(query)) return false;
  const rawScope = query["scope"];
  const scope = rawScope !== undefined && isRecord(rawScope) ? rawScope : query;
  return scope["occurrence"] !== undefined && scope["occurrence"] !== null;
};

const queryHasDynamicScope = (query: JsonValue): boolean => {
  if (!isRecord(query)) return false;
  const rawScope = query["scope"];
  const scope = rawScope !== undefined && isRecord(rawScope) ? rawScope : query;
  return ["component", "occurrence", "body", "feature"].some(
    (key) => scope[key] !== undefined && scope[key] !== null
  );
};

const isRootScopedNameQuery = (
  profile: ReferenceProfile,
  queries: readonly JsonValue[],
  role: "body" | "plane"
): boolean => {
  if (profile.kind !== "query" || queries.length !== 1) return false;
  const query = queries.at(0);
  if (query === undefined) return false;
  if (!isRecord(query)) return false;
  if (
    (role === "body" &&
      query["kind"] !== undefined &&
      query["kind"] !== "body") ||
    (role === "plane" &&
      query["kind"] !== undefined &&
      query["kind"] !== "face" &&
      query["kind"] !== "plane")
  )
    return false;
  if (
    ["scope", "component", "occurrence", "instances", "frame"].some((key) =>
      Object.hasOwn(query, key)
    )
  )
    return false;
  const filters = query["filters"];
  return (
    filters === undefined ||
    (isRecord(filters) && Object.keys(filters).every((key) => key === "name"))
  );
};

const usesRootQueryContext = (
  bodyProfile: ReferenceProfile,
  bodyQueries: readonly JsonValue[],
  planeProfile: ReferenceProfile,
  planeQueries: readonly JsonValue[],
  composition: CadReferenceQueryComposition
): boolean => {
  const querySlots = [
    { profile: bodyProfile, queries: bodyQueries, role: "body" as const },
    { profile: planeProfile, queries: planeQueries, role: "plane" as const },
  ].filter(({ queries }) => queries.length > 0);
  if (
    querySlots.length === 0 ||
    !querySlots.every(({ profile, queries, role }) =>
      isRootScopedNameQuery(profile, queries, role)
    )
  )
    return false;
  if (!composition.roots.includes("_reference_query_scope_root")) return false;
  return !composition.roots.some(
    (symbol) =>
      symbol === "_reference_query_scope" ||
      symbol === "_reference_query_scope_body" ||
      symbol === "_reference_query_scope_feature" ||
      symbol === "_reference_query_context_resolve" ||
      symbol === "_reference_query_candidates_instances" ||
      symbol === "_reference_query_target_candidates_single" ||
      symbol === "_reference_query_target_candidates_instances" ||
      symbol.startsWith("_component_")
  );
};

const queryPlaneGeometryResolver = (query: JsonValue): string => {
  const kind = isRecord(query) ? query["kind"] : undefined;
  if (kind === "plane") return "_measure_section_construction_plane_geometry";
  if (kind === "face" || kind === undefined)
    return "_measure_section_face_geometry";
  return "_measure_section_plane_geometry";
};

const buildInputModule = (
  input: CadMethodBuildInput,
  section: SectionInput,
  body: ResolvedReference | undefined,
  plane: ResolvedReference | undefined,
  aliases: Readonly<Record<string, string | null>>,
  queryComposition: CadReferenceQueryComposition | undefined,
  rootQueryContext: boolean,
  bodyQueryUsesOccurrence: boolean,
  queryRequiresDynamicContext: boolean,
  planeQueryKind: "face" | "plane" | undefined,
  planeQuery: JsonValue | undefined
): CadMethodModule => {
  const pin = documentPlan(input.document);
  const guards = cadAliasObservationGuardLines(aliases, "root");
  const extraAliasRoots = aliasPlan(aliases);
  const planeGeometry =
    plane === undefined
      ? queryPlaneGeometryResolver(planeQuery ?? {})
      : planeGeometryResolver(plane);
  const bodyIsProxy =
    bodyQueryUsesOccurrence ||
    body?.occurrence !== undefined ||
    body?.token !== undefined;
  const copyBody = bodyIsProxy
    ? "_measure_section_copy_proxy(body)"
    : "_measure_section_copy_local(body)";
  const roots = [
    ...pin.roots,
    "_CadDocumentContext",
    "_cad_document_design",
    "_measure_section_intersection",
    planeGeometry,
    "_measure_section_require_result",
    copyBody === "_measure_section_copy_proxy(body)"
      ? "_measure_section_copy_proxy"
      : "_measure_section_copy_local",
    ...referenceRoots(body, plane),
    ...(queryComposition
      ? [
          ...queryComposition.roots,
          ...(rootQueryContext
            ? ["_measure_section_root_query_proxy"]
            : ["_cad_entity_query_context"]),
          ...(!rootQueryContext && queryRequiresDynamicContext
            ? [
                "_measure_section_space",
                "_measure_section_owner",
                "_measure_section_component_ref",
                "_cad_items",
              ]
            : []),
        ]
      : []),
    ...extraAliasRoots,
  ].filter(Boolean);

  const documentType =
    input.document.version !== undefined && input.document.version !== null
      ? "_CadPinVersionDocument"
      : input.document.fileId !== undefined && input.document.fileId !== null
        ? "_CadPinFileIdDocument"
        : "_CadPinDocument";
  const app = pin.conditions.documentPinNarrowNameCID
    ? "app"
    : `_cad_document_cast("_CadPinApplication[${documentType}]", app)`;
  const pinLiteral = JSON.stringify(input.document);
  if (!pinLiteral)
    throw new Error("measure.section requires an exact document pin");
  const selection = pin.selectionLines({
    app,
    pin: pin.conditions.documentPinNarrowNameCID ? pinLiteral : "document_pin",
  });
  const bodyResolution =
    body === undefined
      ? []
      : [
          ...scopeResolutionLines("body", body),
          ...(body.names.length
            ? [
                "body_candidates: list[object] = []",
                ...body.names.map(
                  ({ name }) =>
                    `body_candidates.extend(${body.occurrence === undefined ? "_measure_section_body_name_candidates" : "_measure_section_body_proxy_name_candidates"}(body_component, ${JSON.stringify(name)}${body.occurrence === undefined ? "" : ", body_occurrence"}))`
                ),
              ]
            : []),
          ...tokenLines("body", body),
          ...(body.token === undefined
            ? []
            : [
                body.names.length
                  ? "body_candidates.append(body_token_entity)"
                  : "body = body_token_entity",
              ]),
          ...(body.names.length
            ? [
                `body = _measure_section_unique(body_candidates, ${JSON.stringify(`Reference ${body.firstName}`)})`,
                'body = _cad_document_cast("adsk.fusion.BRepBody", body)',
              ]
            : []),
        ];
  const planeResolution =
    plane === undefined
      ? []
      : [
          ...scopeResolutionLines("plane", plane),
          ...(plane.origin !== undefined
            ? [
                `plane = _cad_document_cast("adsk.core.Base", getattr(plane_component, ${JSON.stringify(origins[plane.origin]!)}))`,
                ...(plane.occurrence === undefined
                  ? []
                  : [
                      "plane = _measure_section_proxy(plane, plane_occurrence)",
                    ]),
              ]
            : []),
          ...(plane.names.length || plane.token !== undefined
            ? ["plane_candidates: list[object] = []"]
            : []),
          ...plane.names.map(({ name, kind }) => {
            const helper =
              plane.occurrence === undefined
                ? kind === "face"
                  ? "_measure_section_face_name_candidates"
                  : kind === "plane"
                    ? "_measure_section_plane_only_name_candidates"
                    : "_measure_section_plane_name_candidates"
                : kind === "face"
                  ? "_measure_section_face_proxy_name_candidates"
                  : kind === "plane"
                    ? "_measure_section_plane_only_proxy_name_candidates"
                    : "_measure_section_plane_proxy_name_candidates";
            return `plane_candidates.extend(${helper}(plane_component, ${JSON.stringify(name)}${plane.occurrence === undefined ? "" : ", plane_occurrence"}))`;
          }),
          ...tokenLines("plane", plane),
          ...(plane.token === undefined
            ? []
            : ["plane_candidates.append(plane_token_entity)"]),
          ...(plane.origin === undefined
            ? []
            : plane.names.length || plane.token !== undefined
              ? ["plane_candidates.append(plane)"]
              : []),
          ...(plane.names.length || plane.token !== undefined
            ? [
                `plane = _cad_document_cast("adsk.core.Base", _measure_section_unique(plane_candidates, ${JSON.stringify(`Reference ${plane.firstName}`)}))`,
              ]
            : []),
        ];
  const resolveQueryReference = (
    reference: JsonValue,
    kind: string
  ): string => {
    const literal = `json.loads(${JSON.stringify(JSON.stringify(reference))})`;
    return rootQueryContext
      ? `_reference_query_resolve_composed(query_ctx, _cad_document_cast("JsonObject", ${literal}), ${JSON.stringify(kind)})`
      : `query_ctx.resolve(_cad_document_cast("str | JsonObject", ${literal}), ${JSON.stringify(kind)})`;
  };
  const queryResolverLines = queryComposition
    ? [
        ...(rootQueryContext
          ? [
              "query_ctx = guard_ctx",
              "setattr(query_ctx, 'component', root)",
              "setattr(query_ctx, 'occurrence', None)",
              "setattr(query_ctx, '_proxy', _measure_section_root_query_proxy)",
            ]
          : [
              "query_ctx = _cad_entity_query_context(_cad_document_cast('adsk.core.Document', doc), design, _reference_query_resolve_composed)",
              `query_ctx.basic_reference_aliases = json.loads(${JSON.stringify(JSON.stringify(aliases))})`,
              'setattr(query_ctx, "_proxy", query_ctx.proxy)',
            ]),
        ...(body === undefined
          ? [
              `body = _cad_document_cast("adsk.fusion.BRepBody", ${resolveQueryReference(section.body, "body")})`,
            ]
          : []),
        ...(plane === undefined
          ? [
              `plane = ${resolveQueryReference(section.plane, planeQueryKind ?? "face")}`,
            ]
          : []),
      ]
    : [];
  const hasDynamicContext =
    body?.token !== undefined ||
    plane?.token !== undefined ||
    body?.component !== undefined ||
    body?.occurrence !== undefined ||
    plane?.component !== undefined ||
    plane?.occurrence !== undefined ||
    queryRequiresDynamicContext;
  const dynamicContext = hasDynamicContext
    ? "context: dict[str, object] = _measure_section_space(guard_ctx, [body, plane])"
    : "context: dict[str, object] = {'space': 'assembly', 'component': {'kind': 'component', 'name': 'root'}}";
  const wrapper = [
    "import adsk.core",
    ...(queryComposition ? [] : ["import adsk.fusion", "import json"]),
    ...(queryComposition ? [queryComposition.resolverSource] : []),
    "app = adsk.core.Application.get()",
    ...(pin.conditions.documentPinNarrowNameCID
      ? []
      : [`document_pin: dict[str, object] = ${pinLiteral}`]),
    ...selection,
    "design = _cad_document_design(doc)",
    'guard_ctx = _CadDocumentContext(_cad_document_cast("adsk.core.Document", doc), design)',
    "root = guard_ctx.root",
    "guard_ctx.assert_identity()",
    ...guards,
    ...bodyResolution,
    ...planeResolution,
    ...queryResolverLines,
    dynamicContext,
    `temporary_body = ${copyBody}`,
    `result = _measure_section_intersection(temporary_body, ${planeGeometry}(plane), context, ${scales[section.units]}, ${JSON.stringify(section.units)})`,
    "guard_ctx.assert_identity()",
    "print(json.dumps(result, allow_nan=False))",
    "",
  ].join("\n");
  const definitions = [
    ...cadDocumentPinDefinitions,
    ...documentContextDefinitions,
    ...itemDefinitions,
    ...cadEntityBodyCandidatesPlan.definitions,
    ...cadEntityAliasDefinitions,
    ...sectionDefinitions,
    mathDefinition,
  ];
  const sources = [
    ...cadDocumentPinSources,
    ...documentContextSources,
    ...itemSources,
    ...cadEntityBodyCandidatesPlan.sources,
    ...cadEntityAliasSources,
    ...sectionSources,
    mathSource,
  ];
  let queryDefinitions = [...(queryComposition?.definitions ?? [])];
  let querySources = [...(queryComposition?.sources ?? [])];
  if (queryComposition && !rootQueryContext) {
    const projection = cadEntityContextMethodProjection([
      "_scope",
      "proxy",
      "entities",
      "resolve",
      "ref",
      "record_profile_selection",
    ]);
    const projectedContext = projection.sources.find(
      ({ symbol }) => symbol === "CadContext"
    );
    if (!projectedContext)
      throw new Error("measure.section query context projection is incomplete");
    const projectedDefinition = projection.definitions.find(
      ({ symbol }) => symbol === "CadContext"
    );
    if (!projectedDefinition)
      throw new Error(
        "measure.section query context dependencies are incomplete"
      );
    queryDefinitions = queryDefinitions.map((definition) =>
      definition.symbol === "CadContext"
        ? projectedDefinition
        : definition.symbol === "_CadQueryContext"
          ? {
              ...definition,
              dependencies: [
                { symbol: "CadContext" },
                { symbol: "_cad_resolve_basic_reference_full" },
                { symbol: "_cad_basic_reference_ref_full" },
              ],
            }
          : definition
    );
    querySources = querySources.map((source) =>
      source.symbol === "CadContext"
        ? projectedContext
        : source.symbol === "_CadQueryContext"
          ? { ...source, members: ["__init__", "resolve"] }
          : source
    );
  }
  for (const definition of queryDefinitions) {
    const existing = definitions.find(
      ({ symbol }) => symbol === definition.symbol
    );
    if (
      existing &&
      JSON.stringify(existing.dependencies) !==
        JSON.stringify(definition.dependencies)
    )
      throw new Error(
        `Conflicting measure.section query dependency: ${definition.symbol}`
      );
    if (!existing) definitions.push(definition);
  }
  for (const source of querySources)
    if (!sources.some(({ id }) => id === source.id)) sources.push(source);
  const typeCheckSources = [
    ...cadDocumentPinTypingSources,
    ...cadDocumentTypingSources.filter(({ symbol }) =>
      ["Callable", "_CadProducts"].includes(symbol)
    ),
    ...cadEntityRootBodyContextTypingSources,
    ...cadEntityContextTypingSources.filter(({ symbol }) =>
      [
        "Sequence",
        "Protocol",
        "TypeVar",
        "_CadItem",
        "_CadItemCo",
        "_CadItemCollection",
      ].includes(symbol)
    ),
    ...cadEntityBodyCandidatesPlan.typingSources,
    ...(queryComposition?.typingSources ?? []),
  ];
  return {
    operation,
    resultMode: "none",
    activateDocument: false,
    roots,
    conditions: {
      ...pin.conditions,
    },
    definitions,
    sources,
    typeCheckSources: [
      ...new Map(
        typeCheckSources.map((source) => [source.id, source])
      ).values(),
    ],
    buildWrapper: () => wrapper,
  };
};

const compileStep = (
  sourceRoot: string,
  root: CadObservedRoot,
  index: number,
  method: CadMethodModule
) => {
  const prepared = createCadRuntime({
    sourceRoot,
    methods: [method],
    detachTypeCheckSources: true,
  }).prepare({
    operation,
    data: root.input.data,
    document: root.input.document,
    requestId: cadObservedChildRequestId(root, index),
    ...(root.input.timeoutMs === undefined
      ? {}
      : { timeoutMs: root.input.timeoutMs }),
  });
  if (prepared.typeCheckPrelude === undefined)
    throw new Error("measure.section requires host-side Python type admission");
  return {
    request: prepared.request,
    sourceHash: prepared.sourceHash,
    typeCheckPrelude: prepared.typeCheckPrelude,
  };
};

export const createMeasureSectionObservedPlanner = (options: {
  readonly sourceRoot: string;
  readonly build: CadObservedBuildFence;
}): CadObservedPlanner => {
  const observeAliases = createCadAliasObservationPreparer({
    sourceRoot: options.sourceRoot,
  });
  return {
    currentBuildId: () => options.build.currentBuildId(),
    withBuild: (expected, admit) => options.build.withBuild(expected, admit),
    next: (root, observations) => {
      if (root.input.operation !== operation)
        throw new Error("Observed input is not measure.section");
      if (!root.input.document.creationId?.trim())
        throw new Error(
          "measure.section requires a creationId-pinned document"
        );
      const section = readInput(root.input.data);
      const bodyProfile = referenceProfile(section.body, "body");
      const planeProfile = referenceProfile(section.plane, "plane");
      const prefix = reduceCadObservedAliasBatchPrefix(
        [
          { reference: section.body, expectedKind: "body" },
          { reference: section.plane },
        ],
        root.input.document,
        observations
      );
      if (prefix.kind === "observe") {
        const prepared = observeAliases(
          root,
          prefix.names,
          prefix.snapshot,
          prefix.consumed
        );
        return {
          kind: "observe",
          prepared: {
            request: prepared.request,
            sourceHash: prepared.sourceHash,
          },
        };
      }
      if (observations.length !== prefix.consumed)
        throw new Error(
          "measure.section received an unexpected observation suffix"
        );
      const bodyQueries = discoverCadReferenceObservations(
        section.body,
        prefix.snapshot,
        "body"
      ).queries;
      const planeQueries = discoverCadReferenceObservations(
        section.plane,
        prefix.snapshot,
        planeProfile.kind === "query" ? planeProfile.referenceKind : undefined
      ).queries;
      const bodyQuery = bodyQueries[0];
      const planeQuery = planeQueries[0];
      const planeQueryKind =
        planeProfile.kind !== "query"
          ? undefined
          : planeProfile.referenceKind === "face" ||
              planeProfile.referenceKind === "plane"
            ? planeProfile.referenceKind
            : planeQuery !== undefined &&
                isRecord(planeQuery) &&
                (planeQuery["kind"] === "face" ||
                  planeQuery["kind"] === "plane")
              ? planeQuery["kind"]
              : "face";
      const queryComposition =
        bodyQueries.length || planeQueries.length
          ? cadObservedReferenceQueryComposition(
              [
                { reference: section.body, expectedKind: "body" },
                {
                  reference: section.plane,
                  ...(planeProfile.kind === "query" &&
                  planeProfile.referenceKind !== undefined
                    ? { expectedKind: planeProfile.referenceKind }
                    : {}),
                },
              ],
              prefix.snapshot
            )
          : undefined;
      const rootQueryContext =
        queryComposition !== undefined &&
        usesRootQueryContext(
          bodyProfile,
          bodyQueries,
          planeProfile,
          planeQueries,
          queryComposition
        );
      const body = bodyQueries.length
        ? undefined
        : resolveReference(bodyProfile, "body", prefix.snapshot);
      const plane = planeQueries.length
        ? undefined
        : resolveReference(planeProfile, "plane", prefix.snapshot);
      const method = buildInputModule(
        { data: root.input.data, document: root.input.document },
        section,
        body,
        plane,
        prefix.snapshot,
        queryComposition,
        rootQueryContext,
        bodyQuery !== undefined &&
          isRecord(bodyQuery) &&
          bodyQuery["kind"] === "body" &&
          queryUsesOccurrenceScope(bodyQuery),
        [...bodyQueries, ...planeQueries].some(queryHasDynamicScope),
        planeQueryKind,
        planeQuery
      );
      return {
        kind: "execute",
        prepared: compileStep(
          options.sourceRoot,
          root,
          prefix.consumed,
          method
        ),
      };
    },
  };
};

export const cadMethod: CadMethodModule = {
  operation,
  createObservedPlanner: ({ sourceRoot, build }) =>
    createMeasureSectionObservedPlanner({ sourceRoot, build }),
  resultMode: "none",
  activateDocument: false,
  roots: [],
  conditions: {},
  definitions: [],
  sources: [],
  buildWrapper: () => {
    throw new Error(
      "measure.section requires its host-owned alias/source planner"
    );
  },
};
