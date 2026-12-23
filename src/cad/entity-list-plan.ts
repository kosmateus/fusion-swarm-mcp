import type {
  CadMethodBuildInput,
  CadMethodModule,
  CadSourceDefinition,
  CadSourceReference,
} from "./types";
import type { JsonValue } from "../contracts";
import {
  cadObservedBasicReferenceSourcePlan,
  type CadBasicReferenceSourcePlan,
} from "./basic-reference-plan";
import {
  cadDocumentPinDefinitions,
  cadDocumentPinPlan,
  cadDocumentPinSources,
  cadDocumentPinTypingSources,
  cadDocumentTypingSources,
} from "./methods/shared/document";
import {
  cadEntityContextDefinitions,
  cadEntityBodyCandidatesPlan,
  cadEntityContextMethodProjection,
  cadEntityContextSources,
  cadEntityContextTypingSources,
  cadEntityRootBodyContextPlan,
  cadEntityRootBodyContextSources,
  cadEntityRootBodyContextTypingSources,
} from "./methods/shared/entity-context";
import {
  cadEntityArcGeometryDescriptionPlan,
  cadEntityCircleGeometryDescriptionPlan,
  cadEntityComponentBoxDescriptionPlan,
  cadEntityComponentEnumerationPlan,
  cadEntityEllipseGeometryDescriptionPlan,
  cadEntityEllipticalArcGeometryDescriptionPlan,
  cadEntityLineGeometryDescriptionPlan,
  cadEntityNativeEdgeDescriptionPlan,
  cadEntityNurbsCurveGeometryDescriptionPlan,
  cadEntityOccurrenceEnumerationPlan,
  cadEntityParameterEnumerationPlan,
} from "./methods/shared/entity-description-profiles";
import { cadEntityOccurrenceDescriptionPlan } from "./methods/shared/entity-occurrence-description";
import { cadEntityParameterDescriptionPlan } from "./methods/shared/entity-parameter-description";
import {
  cadEntityAxisEnumerationPlan,
  cadEntityEdgeEnumerationPlan,
  cadEntityFaceEnumerationPlan,
  cadEntityFeatureEnumerationPlan,
  cadEntityPlaneEnumerationPlan,
  cadEntityPointEnumerationPlan,
  cadEntityProfileEnumerationPlan,
  cadEntitySketchEnumerationPlan,
  cadEntityVertexEnumerationPlan,
} from "./methods/shared/entity-kind-enumeration";
import {
  cadReferenceQueryCandidateResolverSource,
  cadObservedReferenceQueryPlans,
  type CadReferenceQueryPlan,
} from "./methods/shared/reference-query-plan";
import {
  cadReferenceQueryComposition,
  type CadReferenceQueryComposition,
} from "./methods/shared/reference-query-composer";
import {
  discoverCadReferenceGraph,
  type CadAliasSnapshot,
} from "./routing/alias-observations";
import { planPayloadDependencies } from "./source-registry";
import { cadAliasObservationGuardLines } from "./alias-observation-preparer";

const filename = "src/cad/methods/entity-list.py";

interface EntityListSourcePlan {
  readonly roots: readonly string[];
  readonly conditions: Readonly<Record<string, boolean>>;
  readonly definitions: readonly CadSourceDefinition[];
  readonly sources: readonly CadSourceReference[];
  readonly typeCheckSources: readonly CadSourceReference[];
  readonly profile: "body-root" | "component-root" | "general";
  readonly general?: {
    readonly enumeration: CadEntityListEnumerationPlan;
    readonly scope: CadEntityListScopeSourcePlan;
    readonly basic: CadBasicReferenceSourcePlan;
    readonly descriptions: readonly EntityListDescriptionPlan[];
    readonly kind: string | null;
    readonly hasScope: boolean;
    readonly aliasExpression: string;
    readonly contextMembers: readonly string[];
    readonly queryContextMethods: readonly string[];
  };
}

interface EntityListDescriptionPlan {
  readonly kind: string;
  readonly symbol: string;
  readonly roots: readonly string[];
  readonly definitions: readonly CadSourceDefinition[];
  readonly sources: readonly CadSourceReference[];
  readonly typeCheckSources: readonly CadSourceReference[];
}

export interface CadEntityListScopePlan {
  readonly field: "component" | "occurrence";
  readonly reference: JsonValue;
  readonly expectedKind: "component" | "occurrence";
  readonly basic?: CadBasicReferenceSourcePlan;
  readonly queries: readonly CadReferenceQueryPlan[];
}

export interface CadEntityListScopeSourcePlan {
  readonly references: readonly JsonValue[];
  readonly basic?: CadBasicReferenceSourcePlan;
  readonly queries: readonly CadReferenceQueryPlan[];
  readonly queryValues: readonly JsonValue[];
  readonly queryResolverSource: string;
  readonly roots: readonly string[];
  readonly definitions: readonly CadSourceDefinition[];
  readonly sources: readonly CadSourceReference[];
  readonly typeCheckSources: readonly CadSourceReference[];
}

export interface CadEntityListEnumerationPlan {
  readonly kind: string | null;
  readonly requiresOccurrenceProxy: boolean;
  readonly roots: readonly string[];
  readonly definitions: readonly CadSourceDefinition[];
  readonly sources: readonly CadSourceReference[];
  readonly typeCheckSources: readonly CadSourceReference[];
}

const record = (
  value: unknown
): value is { readonly [key: string]: JsonValue } =>
  value !== null && typeof value === "object" && !Array.isArray(value);

const isGlobalNameComponentQuery = (
  selection: CadReferenceQueryPlan["componentSelection"]
): boolean =>
  selection?.directNameMatch === true &&
  selection.scopeSymbol === "_component_scope_root" &&
  selection.candidateSymbol === "_component_global_candidates";

type EntityListEnumerationFragment = Omit<
  CadEntityListEnumerationPlan,
  "kind" | "requiresOccurrenceProxy"
>;

const enumerationFragment = (plan: {
  readonly roots: readonly string[];
  readonly definitions: readonly CadSourceDefinition[];
  readonly sources: readonly CadSourceReference[];
  readonly typeCheckSources?: readonly CadSourceReference[];
  readonly typingSources?: readonly CadSourceReference[];
}): EntityListEnumerationFragment => ({
  roots: plan.roots,
  definitions: plan.definitions,
  sources: plan.sources,
  typeCheckSources: plan.typeCheckSources ?? plan.typingSources ?? [],
});

const enumerationsByKind: Readonly<
  Record<string, EntityListEnumerationFragment>
> = {
  component: enumerationFragment(cadEntityComponentEnumerationPlan),
  occurrence: enumerationFragment(cadEntityOccurrenceEnumerationPlan),
  body: enumerationFragment(cadEntityBodyCandidatesPlan),
  sketch: enumerationFragment(cadEntitySketchEnumerationPlan),
  feature: enumerationFragment(cadEntityFeatureEnumerationPlan),
  face: enumerationFragment(cadEntityFaceEnumerationPlan),
  edge: enumerationFragment(cadEntityEdgeEnumerationPlan),
  vertex: enumerationFragment(cadEntityVertexEnumerationPlan),
  profile: enumerationFragment(cadEntityProfileEnumerationPlan),
  plane: enumerationFragment(cadEntityPlaneEnumerationPlan),
  axis: enumerationFragment(cadEntityAxisEnumerationPlan),
  point: enumerationFragment(cadEntityPointEnumerationPlan),
  parameter: enumerationFragment(cadEntityParameterEnumerationPlan),
};

const defaultKindFragments = [
  enumerationsByKind["body"]!,
  enumerationsByKind["sketch"]!,
  enumerationsByKind["feature"]!,
  enumerationsByKind["plane"]!,
  enumerationsByKind["axis"]!,
];

const entityListProxyRoots = ["_cad_entity_proxy"];
const entityListProxySymbols = new Set(
  planPayloadDependencies(cadEntityContextDefinitions, entityListProxyRoots, {})
);
const entityListOccurrenceProxyPlan = {
  roots: entityListProxyRoots,
  definitions: cadEntityContextDefinitions.filter(({ symbol }) =>
    entityListProxySymbols.has(symbol)
  ),
  sources: cadEntityContextSources.filter(({ symbol }) =>
    entityListProxySymbols.has(symbol)
  ),
  typeCheckSources: cadEntityContextTypingSources.filter(({ symbol }) =>
    [
      "adsk",
      "Callable",
      "TypeAlias",
      "TypeVar",
      "CadEntity",
      "_CadItem",
    ].includes(symbol)
  ),
};

const uniqueDefinitions = (
  definitions: readonly CadSourceDefinition[]
): readonly CadSourceDefinition[] => {
  const seen = new Set<string>();
  return definitions.filter(({ symbol }) => {
    if (seen.has(symbol)) return false;
    seen.add(symbol);
    return true;
  });
};

const uniqueSources = (
  sources: readonly CadSourceReference[]
): readonly CadSourceReference[] => {
  const seen = new Set<string>();
  return sources.filter(({ id }) => {
    if (seen.has(id)) return false;
    seen.add(id);
    return true;
  });
};

/**
 * Select only the canonical native enumerator(s) for one entity.list kind.
 * The absent/null kind preserves the legacy default component enumeration.
 */
export const cadEntityListEnumerationPlan = (
  input: CadMethodBuildInput
): CadEntityListEnumerationPlan => {
  const data = input.data;
  if (!record(data)) throw new TypeError("Operation data must be an object");
  const value = data["kind"];
  if (value !== undefined && value !== null && typeof value !== "string")
    throw new TypeError("Entity kind must be a string or null");
  const kind = value ?? null;
  const fragments =
    kind === null
      ? [
          ...defaultKindFragments,
          {
            roots: ["_cad_entity_list_default_points"],
            definitions: [
              {
                symbol: "_cad_entity_list_default_points",
                sourceId: "entity-list.default.points",
                dependencies: [],
              },
            ],
            sources: [
              {
                id: "entity-list.default.points",
                filename,
                symbol: "_cad_entity_list_default_points",
              },
            ],
            typeCheckSources: [
              {
                id: "entity-list.default-points-typing.adsk.fusion",
                filename,
                symbol: "adsk",
                importName: "adsk.fusion",
              },
            ],
          },
        ]
      : Object.hasOwn(enumerationsByKind, kind)
        ? [enumerationsByKind[kind]!]
        : [];
  if (fragments.length === 0)
    throw new Error(`Unsupported entity.list kind: ${String(value)}`);
  const occurrenceScope = data["occurrence"];
  const hasOccurrenceScope =
    typeof occurrenceScope === "string" ||
    (record(occurrenceScope) && occurrenceScope !== null);
  const requiresOccurrenceProxy =
    hasOccurrenceScope &&
    (kind === null || !["component", "occurrence", "parameter"].includes(kind));
  const selectedFragments = requiresOccurrenceProxy
    ? [...fragments, entityListOccurrenceProxyPlan]
    : fragments;
  return {
    kind,
    requiresOccurrenceProxy,
    roots: selectedFragments.flatMap(({ roots }) => roots),
    definitions: uniqueDefinitions(
      selectedFragments.flatMap(({ definitions }) => definitions)
    ),
    sources: uniqueSources(selectedFragments.flatMap(({ sources }) => sources)),
    typeCheckSources: distinctTypes(
      selectedFragments.flatMap(({ typeCheckSources }) => typeCheckSources)
    ),
  };
};

/**
 * Keep scope references as independent observation roots so each retains its
 * own component/occurrence kind during alias and nested-query discovery.
 */
export const cadEntityListObservedScopeReferences = (
  input: CadMethodBuildInput
): readonly {
  reference: JsonValue;
  expectedKind: "component" | "occurrence";
}[] => {
  const data = input.data;
  if (!record(data)) throw new TypeError("Operation data must be an object");
  return (["component", "occurrence"] as const).flatMap((field) => {
    const reference = data[field];
    if (reference === undefined || reference === null) return [];
    return [{ reference, expectedKind: field }];
  });
};

/**
 * Encode the independent resolver kinds into one alias-observation batch.
 * Kind-conflicting references are unreachable before their nested slots.
 */
export const cadEntityListObservedScopeReferenceBatch = (
  input: CadMethodBuildInput
): readonly JsonValue[] =>
  cadEntityListObservedScopeReferences(input).map(
    ({ reference, expectedKind }) => {
      if (typeof reference === "string")
        return { kind: expectedKind, name: reference };
      if (!record(reference)) return reference;
      if (Object.hasOwn(reference, "query")) {
        const query = reference["query"];
        if (
          (Object.hasOwn(reference, "kind") &&
            reference["kind"] !== expectedKind) ||
          !record(query) ||
          (Object.hasOwn(query, "kind") && query["kind"] !== expectedKind)
        )
          return null;
        return {
          ...reference,
          ...(Object.hasOwn(reference, "kind") ? {} : { kind: expectedKind }),
          query: Object.hasOwn(query, "kind")
            ? query
            : { ...query, kind: expectedKind },
        };
      }
      const kind = reference["kind"];
      if (pythonTruthy(kind) && kind !== expectedKind) return null;
      return { ...reference, kind: expectedKind };
    }
  );

const pythonTruthy = (value: JsonValue | undefined): boolean =>
  Array.isArray(value)
    ? value.length > 0
    : record(value)
      ? Object.keys(value).length > 0
      : Boolean(value);

/**
 * Select only the resolver capabilities required by entity.list's optional
 * component and occurrence references after their aliases have been observed.
 */
export const cadEntityListScopePlans = (
  input: CadMethodBuildInput,
  snapshot: CadAliasSnapshot
): readonly CadEntityListScopePlan[] => {
  const data = input.data;
  if (!record(data)) throw new TypeError("Operation data must be an object");
  return (["component", "occurrence"] as const).flatMap((field) => {
    const reference = data[field];
    if (reference === undefined || reference === null) return [];
    const expectedKind = field;
    const queryBacked = record(reference) && Object.hasOwn(reference, "query");
    return [
      {
        field,
        reference,
        expectedKind,
        ...(queryBacked
          ? {}
          : {
              basic: cadObservedBasicReferenceSourcePlan(
                reference as JsonValue,
                snapshot,
                cadEntityContextMethodProjection,
                expectedKind
              ),
            }),
        queries: cadObservedReferenceQueryPlans(
          reference as JsonValue,
          snapshot,
          expectedKind
        ),
      },
    ];
  });
};

/** Union only the basic and query capabilities reachable from observed scopes. */
export const cadEntityListScopeSourcePlan = (
  input: CadMethodBuildInput,
  snapshot: CadAliasSnapshot,
  observedQueries?: readonly JsonValue[]
): CadEntityListScopeSourcePlan => {
  const references = cadEntityListObservedScopeReferenceBatch(input);
  const graph = discoverCadReferenceGraph(references, snapshot);
  const allQueries =
    references.length === 0
      ? []
      : cadObservedReferenceQueryPlans(references, snapshot);
  const discovered = { queries: graph.queries };
  const queryPlans: CadReferenceQueryPlan[] = [];
  const queryValues: JsonValue[] = [];
  const seenQueries = new Set<string>();
  discovered.queries.forEach((query, index) => {
    if (!record(query)) return;
    const key = canonicalJson(normalizedObservedQuery(query));
    if (seenQueries.has(key)) return;
    seenQueries.add(key);
    queryPlans.push(allQueries[index]!);
    queryValues.push(query);
  });
  if (observedQueries !== undefined) {
    const observedKeys = [
      ...new Set(
        observedQueries.flatMap((query) =>
          record(query) ? [canonicalJson(normalizedObservedQuery(query))] : []
        )
      ),
    ];
    const plannedKeys = queryValues.map((query) =>
      canonicalJson(normalizedObservedQuery(query))
    );
    if (
      observedKeys.length !== plannedKeys.length ||
      observedKeys.some((key, index) => key !== plannedKeys[index])
    )
      throw new Error(
        "Observed entity.list queries do not match its source plan"
      );
  }
  const queries = queryPlans;
  const needsReferenceSerializer = queries.some(
    ({ componentSelection }) =>
      componentSelection?.frameTargetSymbol !== undefined &&
      componentSelection.frameTargetSymbol !== "_component_frame_invalid_name"
  );
  const componentQueryRoots = queries.flatMap(({ componentSelection }) => {
    if (!componentSelection) return [];
    if (!componentSelection.directNameMatch) return componentSelection.roots;
    const omitted = new Set([
      "_component_query_fields",
      "_component_filter_fields",
      "_COMPONENT_FILTER_FIELDS",
      "_ENTITY_QUERY_FIELDS",
      "_component_filter_values",
    ]);
    if (isGlobalNameComponentQuery(componentSelection)) {
      omitted.add("_component_scope_root");
      omitted.add("_component_global_candidates");
    }
    return componentSelection.roots.filter(
      (symbol) =>
        !omitted.has(symbol) &&
        (componentSelection.scopeSymbol !== "_component_scope_root" ||
          symbol !== "_entity_fields")
    );
  });
  const basicReferences = graph.references.flatMap(
    ({ reference, expectedKind }) => {
      if (record(reference) && Object.hasOwn(reference, "query")) return [];
      if (typeof reference === "string" && expectedKind)
        return [{ kind: expectedKind, name: reference }];
      if (record(reference) && expectedKind && !pythonTruthy(reference["kind"]))
        return [{ ...reference, kind: expectedKind }];
      return [reference];
    }
  );
  const basicCandidate =
    basicReferences.length === 0
      ? undefined
      : cadObservedBasicReferenceSourcePlan(
          basicReferences,
          snapshot,
          cadEntityContextMethodProjection,
          undefined,
          needsReferenceSerializer
        );
  const basic =
    basicCandidate?.branches.length === 0 ? undefined : basicCandidate;
  const nonComponentQueries = queries.flatMap((query, index) =>
    query.componentSelection ? [] : [queryValues[index]!]
  );
  const nonComponentComposition =
    nonComponentQueries.length > 0
      ? cadReferenceQueryComposition(nonComponentQueries)
      : undefined;
  const queryResolverSource = selectedQueryResolverSource(
    queries,
    queryValues,
    nonComponentComposition
  );
  const scopeReferenceRoots =
    needsReferenceSerializer &&
    basicCandidate?.referenceSerializerSymbol !== undefined
      ? [basicCandidate.referenceSerializerSymbol]
      : [];
  const roots = [
    ...(basic?.roots ?? []),
    ...scopeReferenceRoots,
    // The entity.list component-query emitter does not call this validator.
    ...queries.flatMap(({ roots: queryRoots, componentSelection }) =>
      componentSelection
        ? queryRoots.filter((symbol) => {
            if (symbol === "_reference_query_validate_kind") return false;
            if (
              componentSelection.directNameMatch &&
              [
                "_component_query_fields",
                "_component_filter_fields",
                "_COMPONENT_FILTER_FIELDS",
                "_ENTITY_QUERY_FIELDS",
                "_component_filter_values",
              ].includes(symbol)
            )
              return false;
            if (
              isGlobalNameComponentQuery(componentSelection) &&
              [
                "_entity_fields",
                "_component_scope_root",
                "_component_global_candidates",
              ].includes(symbol)
            )
              return false;
            return !(
              componentSelection.directNameMatch &&
              componentSelection.scopeSymbol === "_component_scope_root" &&
              symbol === "_entity_fields"
            );
          })
        : []
    ),
    ...(nonComponentComposition?.roots ?? []),
    ...(queries.length > 0 ? ["_entity_resolve_reference_impl"] : []),
    ...componentQueryRoots,
  ];
  const definitions = uniqueDefinitions([
    ...(basic?.definitions ?? []),
    ...(scopeReferenceRoots.length > 0
      ? (basicCandidate?.definitions ?? [])
      : []),
    ...queries.flatMap(
      ({ definitions: queryDefinitions, componentSelection }) =>
        componentSelection ? queryDefinitions : []
    ),
    ...(nonComponentComposition?.definitions ?? []),
  ]);
  const sources = uniqueSources([
    ...(basic?.sources ?? []),
    ...(scopeReferenceRoots.length > 0 ? (basicCandidate?.sources ?? []) : []),
    ...queries.flatMap(({ sources: querySources, componentSelection }) =>
      componentSelection ? querySources : []
    ),
    ...(nonComponentComposition?.sources ?? []),
  ]);
  const typeCheckSources = distinctTypes([
    ...(basic?.typeCheckSources ?? []),
    ...(scopeReferenceRoots.length > 0
      ? (basicCandidate?.typeCheckSources ?? [])
      : []),
    ...queries.flatMap(({ typingSources, componentSelection }) =>
      componentSelection ? typingSources : []
    ),
    ...(nonComponentComposition?.typingSources ?? []),
  ]);
  return {
    references,
    ...(basic === undefined ? {} : { basic }),
    queries,
    queryValues,
    queryResolverSource,
    roots,
    definitions,
    sources,
    typeCheckSources,
  };
};

const distinctTypes = (
  references: readonly CadSourceReference[]
): readonly CadSourceReference[] => {
  const seen = new Set<string>();
  return references.filter((reference) => {
    const key = [
      reference.importName ?? reference.symbol,
      reference.guard ?? "",
    ].join(":");
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
};

const distinctTypeAliases = (
  references: readonly CadSourceReference[]
): readonly CadSourceReference[] => {
  const seen = new Set<string>();
  return references.filter((reference) => {
    const key = [
      reference.symbol,
      reference.importName ?? "",
      reference.guard ?? "",
      reference.typeOnly ? "type" : "runtime",
    ].join(":");
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
};

const canonicalJson = (value: JsonValue): string => {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value))
    return `[${value.map((entry) => canonicalJson(entry)).join(",")}]`;
  if (!record(value)) throw new TypeError("Expected a JSON object.");
  return `{${Object.keys(value)
    .sort()
    .map((key) => `${JSON.stringify(key)}:${canonicalJson(value[key]!)}`)
    .join(",")}}`;
};

const pythonLiteral = (value: JsonValue): string => {
  if (value === null) return "None";
  if (typeof value === "boolean") return value ? "True" : "False";
  if (typeof value === "string") return JSON.stringify(value);
  if (typeof value === "number") {
    if (!Number.isFinite(value))
      throw new Error("Scope query values must be finite JSON numbers.");
    return String(value);
  }
  if (Array.isArray(value))
    return `[${value.map((entry) => pythonLiteral(entry)).join(", ")}]`;
  return `{${Object.entries(value)
    .map(
      ([key, entry]) =>
        `${JSON.stringify(key)}: ${pythonLiteral(entry as JsonValue)}`
    )
    .join(", ")}}`;
};

const normalizedObservedQuery = (query: JsonValue): JsonValue => {
  if (!record(query)) return query;
  return Object.hasOwn(query, "expect") || query["unique"] === true
    ? query
    : { ...query, expect: 1 };
};

const selectedQueryResolverSource = (
  plans: readonly CadReferenceQueryPlan[],
  queryValues: readonly JsonValue[],
  nonComponentComposition?: CadReferenceQueryComposition
): string => {
  if (plans.length !== queryValues.length)
    throw new Error("Scope query plans and observed values differ.");
  if (plans.length === 0) return "";
  const componentQueries: {
    readonly source: string;
    readonly query: JsonValue;
    readonly symbol: string;
  }[] = [];
  plans.forEach((plan, index) => {
    const query = normalizedObservedQuery(queryValues[index]!);
    if (!plan.componentSelection) return;
    const suffix = `_${index}`;
    let source: string;
    if (isGlobalNameComponentQuery(plan.componentSelection)) {
      const candidates = [
        `def _reference_query_candidates_for_plan${suffix}(ctx: "_CadComponentSelectionContext") -> "list[adsk.core.Base]":`,
        "    collection = ctx.design.allComponents",
        '    result: list["adsk.core.Base"] = []',
        "    for index in range(collection.count):",
        "        entity = collection.item(index)",
        "        if not any(entity == other for other in result):",
        "            result.append(entity)",
        "    return result",
        "",
      ].join("\n");
      source = [
        candidates.trimEnd(),
        componentReferenceQuerySource(plan, suffix).trimEnd(),
      ].join("\n\n");
    } else {
      const candidates = cadReferenceQueryCandidateResolverSource(plan)
        .replaceAll(
          "_reference_query_candidates_for_plan",
          `_reference_query_candidates_for_plan${suffix}`
        )
        .replaceAll("ctx: object", 'ctx: "CadContext"');
      source = [
        candidates.trimEnd(),
        componentReferenceQuerySource(plan, suffix).trimEnd(),
      ].join("\n\n");
    }
    componentQueries.push({
      source,
      query,
      symbol: `_reference_query_query_for_plan${suffix}`,
    });
  });
  if (componentQueries.length === 0)
    return nonComponentComposition?.resolverSource ?? "";
  const dispatch = [
    'def _cad_entity_list_query_for_scope(ctx: object, query: "JsonObject") -> "tuple[list[adsk.core.Base], JsonRecord]":',
    ...componentQueries.flatMap(({ query, symbol }, index) => [
      `    ${index === 0 ? "if" : "elif"} query == ${pythonLiteral(query)}:`,
      `        return ${symbol}(_cad_cast("_CadComponentSelectionContext", ctx), query)`,
    ]),
    "    raise ValueError('Reference query changed after scope planning')",
  ];
  return [
    ...componentQueries.map(({ source }) => source),
    "",
    ...dispatch,
    "",
    ...(nonComponentComposition === undefined
      ? [""]
      : [nonComponentComposition.resolverSource.trimEnd(), ""]),
  ].join("\n");
};

const referenceKindsByType: Readonly<Record<string, readonly string[]>> = {
  component: ["Component"],
  occurrence: ["Occurrence"],
  body: ["BRepBody"],
  face: ["BRepFace"],
  edge: ["BRepEdge"],
  vertex: ["BRepVertex"],
  sketch: ["Sketch"],
  profile: ["Profile"],
  plane: ["ConstructionPlane"],
  axis: ["ConstructionAxis"],
  point: ["ConstructionPoint", "SketchPoint"],
  parameter: ["UserParameter", "ModelParameter"],
};

const entityListReferenceSerializerSource = (
  outputKinds: readonly string[],
  requiresOccurrenceProxy: boolean,
  trackProfileSelections: boolean
): string => {
  const kinds = new Set(outputKinds);
  if (kinds.has("profile")) kinds.add("sketch");
  if (requiresOccurrenceProxy) kinds.add("occurrence");
  if (
    [...kinds].some((kind) =>
      [
        "occurrence",
        "body",
        "sketch",
        "feature",
        "face",
        "edge",
        "vertex",
        "profile",
        "plane",
        "axis",
        "point",
      ].includes(kind)
    )
  )
    kinds.add("component");

  const typeEntries = [...kinds].flatMap((kind) =>
    (referenceKindsByType[kind] ?? []).map(
      (typeName) => [typeName, kind] as const
    )
  );
  const lines = [
    'def _cad_entity_list_reference(ctx: "CadContext", entity: "adsk.core.Base") -> "JsonRecord":',
    ...(kinds.has("component")
      ? [
          "    if entity == ctx.root:",
          "        return {'kind': 'component', 'name': 'root'}",
        ]
      : []),
    "    object_type = entity.objectType.split('::')[-1]",
    `    kind = ${pythonLiteral(Object.fromEntries(typeEntries))}.get(object_type)`,
  ];
  if (kinds.has("feature"))
    lines.push(
      "    if kind is None and object_type.endswith('Feature'):",
      "        kind = 'feature'"
    );
  lines.push(
    "    if kind is None:",
    "        raise ValueError('Entity type is outside the selected entity.list reference kinds')",
    "    result: JsonRecord = {",
    "        'token': _cad_cast('str | None', getattr(entity, 'entityToken', None)),",
    "        'kind': kind,",
    "        'name': _cad_cast('str | None', getattr(entity, 'name', None)),",
    "    }"
  );

  const ownerKinds = [...kinds].filter((kind) =>
    [
      "occurrence",
      "body",
      "sketch",
      "feature",
      "face",
      "edge",
      "vertex",
      "profile",
      "plane",
      "axis",
      "point",
    ].includes(kind)
  );
  if (ownerKinds.length > 0) {
    lines.push(
      "    native = _cad_cast('adsk.core.Base', getattr(entity, 'nativeObject', None) or entity)",
      "    owner: 'adsk.fusion.Component | None' = None"
    );
    for (const [index, kind] of ownerKinds.entries()) {
      lines.push(
        `    ${index === 0 ? "if" : "elif"} kind == ${JSON.stringify(kind)}:`
      );
      if (kind === "occurrence")
        lines.push(
          "        owner = _cad_cast('adsk.fusion.Component', getattr(native, 'component'))"
        );
      else if (["body", "sketch", "feature"].includes(kind))
        lines.push(
          "        owner = _cad_cast('adsk.fusion.Component | None', getattr(native, 'parentComponent', None))"
        );
      else if (["face", "edge", "vertex"].includes(kind))
        lines.push(
          "        body = _cad_cast('adsk.fusion.BRepBody', getattr(native, 'body'))",
          "        owner = _cad_cast('adsk.fusion.Component | None', getattr(body, 'parentComponent', None))"
        );
      else if (kind === "profile")
        lines.push(
          "        sketch = _cad_cast('adsk.fusion.Sketch', getattr(native, 'parentSketch'))",
          "        owner = _cad_cast('adsk.fusion.Component | None', getattr(sketch, 'parentComponent', None))"
        );
      else if (kind === "point")
        lines.push(
          "        if object_type == 'SketchPoint':",
          "            sketch = _cad_cast('adsk.fusion.Sketch', getattr(native, 'parentSketch'))",
          "            owner = _cad_cast('adsk.fusion.Component | None', getattr(sketch, 'parentComponent', None))",
          "        else:",
          "            owner = _cad_cast('adsk.fusion.Component | None', getattr(native, 'component', None))"
        );
      else
        lines.push(
          "        owner = _cad_cast('adsk.fusion.Component | None', getattr(native, 'component', None))"
        );
    }
    lines.push(
      "    if owner is not None and owner != entity:",
      "        result['component'] = ctx.ref(owner)"
    );
  }
  if (kinds.has("occurrence"))
    lines.push(
      "    if kind == 'occurrence':",
      "        result['path'] = _cad_cast('adsk.fusion.Occurrence', entity).fullPathName"
    );
  if (requiresOccurrenceProxy)
    lines.push(
      "    if kind != 'occurrence':",
      "        occurrence = _cad_cast('adsk.fusion.Occurrence | None', getattr(entity, 'assemblyContext', None))",
      "        if occurrence is not None:",
      "            result['occurrence'] = ctx.ref(occurrence)"
    );
  if (outputKinds.includes("profile")) {
    lines.push(
      "    if kind == 'profile':",
      "        sketch = _cad_cast('adsk.fusion.Sketch', getattr(entity, 'parentSketch'))",
      "        result['sketch'] = ctx.ref(sketch)"
    );
    if (trackProfileSelections)
      lines.push(
        "        profile_selections = _cad_cast('list[tuple[adsk.fusion.Profile, int]]', getattr(ctx, '_profile_selections', []))",
        "        for selected, index in profile_selections:",
        "            if selected == entity:",
        "                result['index'] = index",
        "                break"
      );
  }
  lines.push("    return result");
  return lines.join("\n");
};

const componentValidator = (
  step: NonNullable<
    CadReferenceQueryPlan["componentSelection"]
  >["filterSteps"][number],
  context: string,
  allowedGeometry: readonly string[]
): string => {
  const value = "value";
  switch (step.key) {
    case "attributes":
      return `lambda ${value}: _entity_attribute_filters(_cad_cast("JsonValue", ${value}))`;
    case "name":
      return "_entity_name_filter";
    case "geometry":
      return `lambda ${value}: _entity_geometry_filter(${value}, ${pythonLiteral([...allowedGeometry])})`;
    case "radius":
    case "length":
      return `lambda ${value}: _component_nonnegative_interval(${context}, ${value}, ${pythonLiteral(step.key)})`;
    case "axis":
      return "_cad_direction";
    case "position":
      return `lambda ${value}: _component_position_filter(${context}, ${value})`;
    case "bbox":
      return `lambda ${value}: _component_bbox_filter(${context}, ${value})`;
    case "level":
      return `lambda ${value}: _component_level_filter(${context}, ${value})`;
    case "adjacency": {
      const symbol =
        step.validatorSymbol ?? "_component_adjacency_filter_without_refs";
      return `lambda ${value}: ${symbol}(${context}, ${value}, ${componentValidatorList(step.nested ?? [], context, true)}, ${componentValidatorList(step.nested ?? [], context, false)}, ${step.expectSymbol ?? "_entity_count_interval_min"})`;
    }
    default:
      throw new Error(`Unsupported component filter validator: ${step.key}`);
  }
};

const componentValidatorList = (
  steps: NonNullable<
    CadReferenceQueryPlan["componentSelection"]
  >["filterSteps"],
  context: string,
  pre: boolean
): string => {
  const keys = pre
    ? new Set(["attributes", "name", "geometry"])
    : new Set(["radius", "length", "axis", "position", "bbox", "level"]);
  return `[${steps
    .filter(({ key }) => keys.has(key))
    .map(
      (step) =>
        `(${pythonLiteral(step.key)}, ${componentValidator(step, context, step.geometryAllowed ?? [])})`
    )
    .join(", ")}]`;
};

const componentReferenceQuerySource = (
  plan: CadReferenceQueryPlan,
  suffix: string
): string => {
  const selection = plan.componentSelection;
  if (!selection) throw new TypeError("Expected a component selection plan.");
  const queryFunction = `_reference_query_query_for_plan${suffix}`;
  const directNameMatch = selection.directNameMatch === true;
  const lines = [
    `def ${queryFunction}(ctx: "_CadComponentSelectionContext", data: "JsonObject") -> "tuple[list[adsk.core.Base], JsonRecord]":`,
    ...(directNameMatch
      ? [
          `    expected = ${selection.expectSymbol}(data.get('expect', ${pythonLiteral(selection.defaultExpect)}), 'expect')`,
          '    filters = _cad_cast("JsonObject", data["filters"])',
          '    normalized_name = _entity_name_filter(filters["name"])',
        ]
      : [
          `    expected = _component_query_fields(data, ${selection.expectSymbol}, ${pythonLiteral(selection.defaultExpect)})`,
          "    filters = _component_filter_fields(data.get('filters', {}))",
          `    _entity_input_keys(filters, required=${pythonTuple(selection.filterKeys)})`,
        ]),
  ];
  if (!directNameMatch && selection.preFilterSteps.length > 0) {
    lines.push(
      `    pre = _component_filter_values(filters, ${componentValidatorList(selection.preFilterSteps, "ctx", true)})`
    );
  } else if (!directNameMatch) {
    lines.push("    pre: dict[str, object] = {}");
  }
  if (!directNameMatch && selection.toleranceMode === "linear")
    lines.push("    tolerance = _component_linear_tolerance(ctx, filters)");
  else if (!directNameMatch && selection.toleranceMode === "angular")
    lines.push(
      "    angle_tolerance = _component_angular_tolerance(ctx, filters)"
    );
  else if (!directNameMatch && selection.toleranceMode === "both")
    lines.push(
      "    tolerance, angle_tolerance = _component_tolerance_values(ctx, filters)"
    );
  if (!directNameMatch && selection.postFilterSteps.length > 0) {
    lines.push(
      `    post = _component_filter_values(filters, ${componentValidatorList(selection.postFilterSteps, "ctx", false)})`
    );
  } else if (!directNameMatch) {
    lines.push("    post: dict[str, object] = {}");
  }
  if (!directNameMatch)
    lines.push("    normalized: dict[str, object] = {**pre, **post}");
  if (
    !directNameMatch &&
    (selection.toleranceMode === "linear" || selection.toleranceMode === "both")
  )
    lines.push("    normalized['tolerance'] = tolerance");
  if (
    !directNameMatch &&
    (selection.toleranceMode === "angular" ||
      selection.toleranceMode === "both")
  )
    lines.push("    normalized['angleTolerance'] = angle_tolerance");
  if (
    !directNameMatch &&
    selection.roots.includes("_component_attribute_context_validate")
  )
    lines.push("    _component_attribute_context_validate(normalized)");
  if (selection.frameSymbol)
    lines.push("    frame = _component_query_frame(data)");
  if (selection.frameTargetSymbol === "_component_frame_invalid_name")
    lines.push("    _component_frame_invalid_name(ctx, frame)");
  else if (selection.frameTargetSymbol)
    lines.push(
      `    frame_target = ${selection.frameTargetSymbol}(ctx, _cad_cast("JsonValue", frame))`
    );
  lines.push(
    "    _component_query_identity(ctx)",
    `    candidates = _reference_query_candidates_for_plan${suffix}(ctx${selection.scopeSymbol === "_component_scope_root" ? "" : ", data"})`
  );
  if (directNameMatch) {
    lines.push(
      "    matches = [entity for entity in candidates if getattr(entity, 'name', None) == normalized_name]"
    );
  } else if (selection.filterSteps.length > 0) {
    const predicates = selection.filterSteps.flatMap((step) => {
      switch (step.key) {
        case "attributes":
          return [
            "lambda entity: _component_attribute_reasons(entity, _cad_cast('Sequence[_EntityAttributePredicate]', normalized['attributes']))",
          ];
        case "name":
          return [
            "lambda entity: _entity_name_reasons(getattr(entity, 'name', None), _cad_cast('str', normalized['name']))",
          ];
        case "geometry":
        case "radius":
        case "length":
        case "axis":
          return [
            `lambda entity: _component_reason(entity, ${pythonLiteral(step.key)})`,
          ];
        case "position":
        case "bbox":
        case "level": {
          const valueType =
            step.key === "position"
              ? "Sequence[int | float]"
              : "Mapping[str, object]";
          return [
            `lambda entity: _component_${step.key}_reasons(_cad_cast(${pythonLiteral(valueType)}, normalized[${pythonLiteral(step.key)}]), ${selection.boundsSymbol ?? "_component_bounds"}${selection.boundsSymbol === "_component_bounds" || selection.boundsSymbol === undefined ? "(entity)" : "(ctx, entity)"}${selection.boundsSymbol === "_component_bounds_in_target_frame" ? ", frame_target" : ""}, tolerance)`,
          ];
        }
        case "adjacency":
          return [
            "lambda entity: _component_adjacency_reasons(entity, _cad_cast('Mapping[str, object]', normalized['adjacency']))",
          ];
        case "tolerance":
        case "angleTolerance":
          return [];
        default:
          throw new Error(
            `Unsupported component filter predicate: ${step.key}`
          );
      }
    });
    if (predicates.length > 0)
      lines.push(
        `    matches = _component_matches(candidates, [${predicates.join(", ")}])`
      );
    else lines.push("    matches = candidates");
  } else {
    lines.push("    matches = candidates");
  }
  if (selection.expectSymbol === "_entity_count_interval_exact")
    lines.push("    passed = len(matches) == expected[0]");
  else lines.push("    passed = _entity_in(len(matches), expected)");
  lines.push(
    "    _component_query_identity(ctx)",
    "    result: JsonRecord = {'success': passed, 'status': 'pass' if passed else 'fail', 'count': len(matches), 'candidateCount': len(candidates)}",
    "    return matches, result",
    ""
  );
  return lines.join("\n");
};

const pythonTuple = (values: readonly string[]): string =>
  values.length === 0
    ? "()"
    : `(${values.map((value) => pythonLiteral(value)).join(", ")}${values.length === 1 ? "," : ""})`;

const documentTypingSources = [
  ...cadDocumentPinTypingSources,
  ...cadDocumentTypingSources.filter(({ symbol }) =>
    ["_CAD_FUSION", "Callable", "_CadProducts"].includes(symbol)
  ),
];

const sharedDocumentContextDefinition =
  cadEntityRootBodyContextPlan.definitions.find(
    ({ symbol }) => symbol === "_CadDocumentContext"
  )!;
const sharedDocumentContextSource = cadEntityRootBodyContextSources.find(
  ({ symbol }) => symbol === "_CadDocumentContext"
)!;

const entityListBodyRootDefinitions: readonly CadSourceDefinition[] = [
  ...cadDocumentPinDefinitions,
  ...cadEntityRootBodyContextPlan.definitions,
  ...cadEntityBodyCandidatesPlan.definitions,
  {
    symbol: "_cad_entity_list_root_body_description",
    sourceId: "entity-list.root-body.describe",
    dependencies: [],
  },
  {
    symbol: "entity_list_root_body",
    sourceId: "entity-list.root-body.handler",
    dependencies: [
      { symbol: "_cad_entity_list_root_body_description" },
      { symbol: "_cad_entity_candidate_bodies" },
    ],
  },
];

const entityListBodyRootSources: readonly CadSourceReference[] = [
  ...cadDocumentPinSources,
  ...cadEntityRootBodyContextPlan.sources,
  ...cadEntityBodyCandidatesPlan.sources,
  {
    id: "entity-list.root-body.describe",
    filename,
    symbol: "_cad_entity_list_root_body_description",
  },
  {
    id: "entity-list.root-body.handler",
    filename,
    symbol: "entity_list_root_body",
  },
];

const entityListComponentDefinitions: readonly CadSourceDefinition[] = [
  ...cadDocumentPinDefinitions,
  sharedDocumentContextDefinition,
  ...cadEntityComponentEnumerationPlan.definitions,
  ...cadEntityComponentBoxDescriptionPlan.definitions,
  {
    symbol: "_cad_entity_list_component_reference",
    sourceId: "entity-list.component.reference",
    dependencies: [],
  },
  {
    symbol: "_cad_entity_list_component_description",
    sourceId: "entity-list.component.description",
    dependencies: [
      { symbol: "_cad_entity_list_component_reference" },
      { symbol: "_cad_entity_component_box_snapshot" },
    ],
  },
  {
    symbol: "entity_list_component_root",
    sourceId: "entity-list.component.handler",
    dependencies: [
      { symbol: "_cad_entities_component" },
      { symbol: "_cad_entity_list_component_description" },
    ],
  },
];

const entityListComponentSources: readonly CadSourceReference[] = [
  ...cadDocumentPinSources,
  sharedDocumentContextSource,
  ...cadEntityComponentEnumerationPlan.sources,
  ...cadEntityComponentBoxDescriptionPlan.sources,
  {
    id: "entity-list.component.reference",
    filename,
    symbol: "_cad_entity_list_component_reference",
  },
  {
    id: "entity-list.component.description",
    filename,
    symbol: "_cad_entity_list_component_description",
  },
  {
    id: "entity-list.component.handler",
    filename,
    symbol: "entity_list_component_root",
  },
];

const entityListMethodDefinition = (
  symbol: string,
  dependencies: readonly string[] = []
): CadSourceDefinition => ({
  symbol,
  sourceId: `entity-list.${symbol}`,
  dependencies: dependencies.map((dependency) => ({ symbol: dependency })),
});

const entityListQueryContextSourceId = "entity-list.query-context";
const entityListQueryContextDefinition: CadSourceDefinition = {
  symbol: "_CadEntityListQueryContext",
  sourceId: entityListQueryContextSourceId,
  dependencies: [{ symbol: "CadContext" }, { symbol: "_cad_cast" }],
};

const entityListQueryContextSource = (
  members: readonly string[]
): CadSourceReference => ({
  id: entityListQueryContextSourceId,
  filename,
  symbol: "_CadEntityListQueryContext",
  members,
});

const queryContextMethods = (
  queries: readonly CadReferenceQueryPlan[]
): readonly string[] => {
  const keys = new Set<string>();
  const visit = (
    steps: readonly {
      readonly key: string;
      readonly nested?: readonly unknown[];
    }[]
  ): void => {
    for (const step of steps) {
      keys.add(step.key);
      if (step.nested)
        visit(
          step.nested as readonly {
            readonly key: string;
            readonly nested?: readonly unknown[];
          }[]
        );
    }
  };
  for (const query of queries) visit(query.filterSteps);
  const needsAdjacency = keys.has("adjacency");
  const needsLength =
    needsAdjacency ||
    ["tolerance", "radius", "length", "position", "bbox", "level"].some((key) =>
      keys.has(key)
    );
  const needsAngle =
    needsAdjacency || keys.has("angleTolerance") || keys.has("axis");
  const needsPoint = keys.has("position") || keys.has("bbox");
  return [
    ...(needsLength || needsAngle || needsPoint ? ["_expression"] : []),
    ...(needsLength || needsPoint ? ["length"] : []),
    ...(needsAngle ? ["angle"] : []),
    ...(needsPoint ? ["point"] : []),
  ];
};

const entityListDescriptionDefinitions: readonly CadSourceDefinition[] = [
  entityListMethodDefinition("_cad_entity_list_entity_base"),
  entityListMethodDefinition("_cad_entity_list_bounding_box"),
  entityListMethodDefinition("_cad_entity_list_xyz"),
  entityListMethodDefinition("_cad_entity_list_health_state"),
  entityListMethodDefinition("_cad_entity_list_geometry", [
    "_cad_type",
    "_cad_entity_list_xyz",
    "math",
  ]),
  entityListMethodDefinition("_cad_entity_list_sketch_description", [
    "_cad_entity_list_entity_base",
    "_cad_entity_list_bounding_box",
    "_cad_entity_list_health_state",
    "_cad_entity_list_geometry",
  ]),
  entityListMethodDefinition("_cad_entity_list_feature_description", [
    "_cad_entity_list_entity_base",
    "_cad_entity_list_bounding_box",
    "_cad_entity_list_health_state",
    "_cad_entity_list_geometry",
  ]),
  entityListMethodDefinition("_cad_entity_list_face_description", [
    "_cad_entity_list_entity_base",
    "_cad_entity_list_bounding_box",
    "_cad_entity_list_geometry",
  ]),
  entityListMethodDefinition("_cad_entity_list_vertex_description", [
    "_cad_entity_list_entity_base",
    "_cad_entity_list_bounding_box",
    "_cad_entity_list_geometry",
  ]),
  entityListMethodDefinition("_cad_entity_list_profile_description", [
    "_cad_entity_list_entity_base",
    "_cad_entity_list_bounding_box",
  ]),
  entityListMethodDefinition("_cad_entity_list_plane_description", [
    "_cad_entity_list_entity_base",
    "_cad_entity_list_geometry",
  ]),
  entityListMethodDefinition("_cad_entity_list_axis_description", [
    "_cad_entity_list_entity_base",
    "_cad_entity_list_geometry",
  ]),
  entityListMethodDefinition("_cad_entity_list_point_description", [
    "_cad_entity_list_entity_base",
    "_cad_entity_list_bounding_box",
    "_cad_entity_list_geometry",
  ]),
  entityListMethodDefinition("_cad_entity_list_edge_proxy_description", [
    "_cad_entity_list_bounding_box",
    "_cad_entity_list_edge_geometry",
  ]),
  entityListMethodDefinition("_cad_entity_list_edge_geometry", [
    "adsk",
    "_cad_entity_arc_geometry_snapshot",
    "_cad_entity_line_geometry_snapshot",
    "_cad_entity_circle_geometry_snapshot",
    "_cad_entity_ellipse_geometry_snapshot",
    "_cad_entity_elliptical_arc_geometry_snapshot",
    "_cad_entity_nurbs_curve_geometry_snapshot",
  ]),
];

const entityListMethodSources: readonly CadSourceReference[] =
  entityListDescriptionDefinitions.map(({ symbol, sourceId }) => ({
    id: sourceId,
    filename,
    symbol,
  }));

const entityListMathDefinition: CadSourceDefinition = {
  symbol: "math",
  sourceId: "entity-list.geometry-math",
  dependencies: [],
};
const entityListMathSource: CadSourceReference = {
  id: "entity-list.geometry-math",
  filename: "src/cad/methods/shared/entity-description-profiles.py",
  symbol: "math",
  importName: "math",
};
const entityListGenericDescriptionPlans: Readonly<
  Record<string, EntityListDescriptionPlan>
> = {
  sketch: {
    kind: "sketch",
    symbol: "_cad_entity_list_sketch_description",
    roots: ["_cad_entity_list_sketch_description"],
    definitions: entityListDescriptionDefinitions,
    sources: entityListMethodSources,
    typeCheckSources: [],
  },
  feature: {
    kind: "feature",
    symbol: "_cad_entity_list_feature_description",
    roots: ["_cad_entity_list_feature_description"],
    definitions: entityListDescriptionDefinitions,
    sources: entityListMethodSources,
    typeCheckSources: [],
  },
  face: {
    kind: "face",
    symbol: "_cad_entity_list_face_description",
    roots: ["_cad_entity_list_face_description"],
    definitions: entityListDescriptionDefinitions,
    sources: entityListMethodSources,
    typeCheckSources: [],
  },
  vertex: {
    kind: "vertex",
    symbol: "_cad_entity_list_vertex_description",
    roots: ["_cad_entity_list_vertex_description"],
    definitions: entityListDescriptionDefinitions,
    sources: entityListMethodSources,
    typeCheckSources: [],
  },
  profile: {
    kind: "profile",
    symbol: "_cad_entity_list_profile_description",
    roots: ["_cad_entity_list_profile_description"],
    definitions: entityListDescriptionDefinitions,
    sources: entityListMethodSources,
    typeCheckSources: [],
  },
  plane: {
    kind: "plane",
    symbol: "_cad_entity_list_plane_description",
    roots: ["_cad_entity_list_plane_description"],
    definitions: entityListDescriptionDefinitions,
    sources: entityListMethodSources,
    typeCheckSources: [],
  },
  axis: {
    kind: "axis",
    symbol: "_cad_entity_list_axis_description",
    roots: ["_cad_entity_list_axis_description"],
    definitions: entityListDescriptionDefinitions,
    sources: entityListMethodSources,
    typeCheckSources: [],
  },
  point: {
    kind: "point",
    symbol: "_cad_entity_list_point_description",
    roots: ["_cad_entity_list_point_description"],
    definitions: entityListDescriptionDefinitions,
    sources: entityListMethodSources,
    typeCheckSources: [],
  },
};

const entityListDescriptionPlan = (kind: string): EntityListDescriptionPlan => {
  if (kind === "body")
    return {
      kind,
      symbol: "_cad_entity_list_root_body_description",
      roots: ["_cad_entity_list_root_body_description"],
      definitions: entityListBodyRootDefinitions,
      sources: entityListBodyRootSources,
      typeCheckSources: [],
    };
  if (kind === "component")
    return {
      kind,
      symbol: "_cad_entity_list_component_description",
      roots: ["_cad_entity_list_component_description"],
      definitions: entityListComponentDefinitions,
      sources: entityListComponentSources,
      typeCheckSources: cadEntityComponentBoxDescriptionPlan.typeCheckSources,
    };
  if (kind === "occurrence")
    return {
      kind,
      symbol: "_cad_entity_native_occurrence_snapshot",
      roots: cadEntityOccurrenceDescriptionPlan.roots,
      definitions: cadEntityOccurrenceDescriptionPlan.definitions,
      sources: cadEntityOccurrenceDescriptionPlan.sources,
      typeCheckSources: cadEntityOccurrenceDescriptionPlan.typeCheckSources,
    };
  if (kind === "parameter")
    return {
      kind,
      symbol: "_cad_entity_parameter_description",
      roots: cadEntityParameterDescriptionPlan.roots,
      definitions: cadEntityParameterDescriptionPlan.definitions,
      sources: cadEntityParameterDescriptionPlan.sources,
      typeCheckSources: cadEntityParameterDescriptionPlan.typeCheckSources,
    };
  if (kind === "edge")
    return {
      kind,
      symbol: "_cad_entity_list_edge_proxy_description",
      roots: [
        "_cad_entity_list_edge_proxy_description",
        "_cad_entity_native_edge_snapshot",
        "_cad_entity_list_edge_geometry",
      ],
      definitions: [
        ...entityListDescriptionDefinitions,
        ...cadEntityNativeEdgeDescriptionPlan.definitions,
        ...cadEntityArcGeometryDescriptionPlan.definitions,
        ...cadEntityLineGeometryDescriptionPlan.definitions,
        ...cadEntityCircleGeometryDescriptionPlan.definitions,
        ...cadEntityEllipseGeometryDescriptionPlan.definitions,
        ...cadEntityEllipticalArcGeometryDescriptionPlan.definitions,
        ...cadEntityNurbsCurveGeometryDescriptionPlan.definitions,
      ],
      sources: [
        ...entityListMethodSources,
        ...cadEntityNativeEdgeDescriptionPlan.sources,
        ...cadEntityArcGeometryDescriptionPlan.sources,
        ...cadEntityLineGeometryDescriptionPlan.sources,
        ...cadEntityCircleGeometryDescriptionPlan.sources,
        ...cadEntityEllipseGeometryDescriptionPlan.sources,
        ...cadEntityEllipticalArcGeometryDescriptionPlan.sources,
        ...cadEntityNurbsCurveGeometryDescriptionPlan.sources,
      ],
      typeCheckSources: [
        ...cadEntityNativeEdgeDescriptionPlan.typeCheckSources,
        ...cadEntityContextTypingSources.filter(
          ({ symbol, importName }) =>
            symbol === "adsk" && importName === "adsk.core"
        ),
      ],
    };
  const plan = entityListGenericDescriptionPlans[kind];
  if (!plan) throw new Error(`No entity.list description profile for ${kind}`);
  return {
    ...plan,
    definitions: uniqueDefinitions([
      ...plan.definitions,
      ...(kind === "sketch" ||
      kind === "feature" ||
      kind === "face" ||
      kind === "vertex" ||
      kind === "plane" ||
      kind === "axis" ||
      kind === "point"
        ? []
        : []),
      ...(kind === "sketch" ||
      kind === "feature" ||
      kind === "face" ||
      kind === "vertex" ||
      kind === "plane" ||
      kind === "axis" ||
      kind === "point"
        ? [entityListMathDefinition]
        : []),
    ]),
    sources: uniqueSources([
      ...plan.sources,
      ...(kind === "sketch" ||
      kind === "feature" ||
      kind === "face" ||
      kind === "vertex" ||
      kind === "plane" ||
      kind === "axis" ||
      kind === "point"
        ? []
        : []),
      ...(kind === "sketch" ||
      kind === "feature" ||
      kind === "face" ||
      kind === "vertex" ||
      kind === "plane" ||
      kind === "axis" ||
      kind === "point"
        ? [entityListMathSource]
        : []),
    ]),
    typeCheckSources: [
      ...plan.typeCheckSources,
      ...cadEntityContextTypingSources.filter(({ symbol }) =>
        ["adsk", "Mapping"].includes(symbol)
      ),
    ],
  };
};

const resolveRootProfile = (
  input: CadMethodBuildInput
): EntityListSourcePlan => {
  const data = input.data;
  if (
    !record(data) ||
    Object.keys(data).length !== 1 ||
    (data["kind"] !== "body" && data["kind"] !== "component")
  )
    throw new Error(
      "No qualified entity.list profile for this input; " +
        "only root body and component profiles are prepared"
    );

  const documentPlan = cadDocumentPinPlan(input.document, {
    narrowNameCID: true,
    knownPinDictionary: true,
  });
  if (data["kind"] === "body") {
    return {
      profile: "body-root",
      roots: [
        ...documentPlan.roots,
        "_cad_document_design",
        ...cadEntityRootBodyContextPlan.roots,
        ...cadEntityBodyCandidatesPlan.roots,
        "entity_list_root_body",
      ],
      conditions: documentPlan.conditions,
      definitions: entityListBodyRootDefinitions,
      sources: entityListBodyRootSources,
      typeCheckSources: distinctTypes([
        ...documentTypingSources,
        ...cadEntityRootBodyContextTypingSources,
      ]),
    };
  }

  return {
    profile: "component-root",
    roots: [
      ...documentPlan.roots,
      "_cad_document_design",
      "_CadDocumentContext",
      ...cadEntityComponentEnumerationPlan.roots,
      ...cadEntityComponentBoxDescriptionPlan.roots,
      "entity_list_component_root",
    ],
    conditions: documentPlan.conditions,
    definitions: entityListComponentDefinitions,
    sources: entityListComponentSources,
    typeCheckSources: distinctTypes([
      ...documentTypingSources,
      ...cadEntityRootBodyContextTypingSources,
      ...cadEntityComponentEnumerationPlan.typeCheckSources,
      ...cadEntityComponentBoxDescriptionPlan.typeCheckSources,
    ]),
  };
};

const resolveGeneralProfile = (
  input: CadMethodBuildInput,
  snapshot: CadAliasSnapshot
): EntityListSourcePlan => {
  const data = input.data;
  if (!record(data)) throw new TypeError("Operation data must be an object");
  const unknown = Object.keys(data).filter(
    (key) => !["kind", "component", "occurrence"].includes(key)
  );
  if (unknown.length)
    throw new Error(
      "Missing inputs: []; unsupported inputs: " +
        JSON.stringify(unknown.sort())
    );

  const observedReferences = cadEntityListObservedScopeReferenceBatch(input);
  if (discoverCadReferenceGraph(observedReferences, snapshot).missing.length)
    throw new Error("No qualified entity.list profile for this input");

  const enumeration = cadEntityListEnumerationPlan(input);
  const kind = enumeration.kind;
  const selectedKinds =
    kind === null
      ? ["body", "sketch", "feature", "plane", "axis", "point"]
      : [kind];
  const descriptions = selectedKinds.map(entityListDescriptionPlan);
  const scope = cadEntityListScopeSourcePlan(input, snapshot);
  const hasScope = scope.references.length > 0;
  const basic = cadObservedBasicReferenceSourcePlan(
    [],
    snapshot,
    cadEntityContextMethodProjection,
    undefined,
    false
  );
  const contextMembers = [
    ...(hasScope ? ["resolve"] : []),
    "ref",
    ...(scope.basic?.trackProfileSelections
      ? ["record_profile_selection"]
      : []),
  ];
  const contextBindings = hasScope
    ? {
        ...(scope.basic === undefined ? { basic_reference_aliases: null } : {}),
        ...(!scope.basic?.trackProfileSelections
          ? { track_profile_selections: null }
          : {}),
        ...(scope.basic === undefined && data["occurrence"] == null
          ? { track_reference_scope: null }
          : {}),
      }
    : {
        basic_reference_aliases: null,
        track_profile_selections: null,
        track_reference_scope: null,
      };
  const context = cadEntityContextMethodProjection(
    contextMembers,
    contextBindings
  );
  const queryMethods = queryContextMethods(scope.queries);
  const documentPlan = cadDocumentPinPlan(input.document, {
    narrowNameCID: true,
    knownPinDictionary: true,
  });
  const roots = [
    ...documentPlan.roots,
    "_cad_document_design",
    ...(Object.values(snapshot).some((value) => value !== null)
      ? ["_cad_alias_assert_current"]
      : []),
    ...(Object.values(snapshot).includes(null)
      ? ["_cad_alias_assert_absent"]
      : []),
    "_cad_cast",
    ...context.roots,
    ...enumeration.roots,
    ...scope.roots,
    ...(queryMethods.length > 0 ? ["_CadEntityListQueryContext"] : []),
    ...descriptions.flatMap(({ roots: descriptionRoots }) => descriptionRoots),
  ];
  const definitions = uniqueDefinitions([
    ...cadDocumentPinDefinitions,
    ...context.definitions,
    ...enumeration.definitions,
    ...scope.definitions,
    ...basic.definitions.filter(({ symbol }) => symbol !== "CadContext"),
    ...(queryMethods.length > 0 ? [entityListQueryContextDefinition] : []),
    ...descriptions.flatMap(({ definitions: selected }) => selected),
  ]);
  const sources = uniqueSources([
    ...cadDocumentPinSources,
    ...context.sources,
    ...enumeration.sources,
    ...scope.sources,
    ...basic.sources.filter(({ symbol }) => symbol !== "CadContext"),
    ...(queryMethods.length > 0
      ? [entityListQueryContextSource(queryMethods)]
      : []),
    ...descriptions.flatMap(({ sources: selected }) => selected),
  ]);
  const typeCheckSources = distinctTypeAliases([
    ...documentTypingSources,
    ...context.typeCheckSources,
    ...cadEntityContextTypingSources,
    ...enumeration.typeCheckSources,
    ...scope.typeCheckSources.filter(
      ({ symbol, typeOnlyClassName }) =>
        symbol !== "CadContext" || typeOnlyClassName !== undefined
    ),
    ...basic.typeCheckSources,
    ...descriptions.flatMap(({ typeCheckSources: selected }) => selected),
  ]);
  return {
    profile: "general",
    roots: [...new Set(roots)],
    conditions: documentPlan.conditions,
    definitions,
    sources,
    typeCheckSources,
    general: {
      enumeration,
      scope,
      basic,
      descriptions,
      kind,
      hasScope,
      aliasExpression: scope.basic?.aliasSnapshotExpression ?? "None",
      contextMembers,
      queryContextMethods: queryMethods,
    },
  };
};

const resolveProfile = (
  input: CadMethodBuildInput,
  snapshot: CadAliasSnapshot
): EntityListSourcePlan => {
  const data = input.data;
  if (
    record(data) &&
    Object.keys(data).length === 1 &&
    (data["kind"] === "body" || data["kind"] === "component")
  )
    return resolveRootProfile(input);
  if (
    record(data) &&
    (data["kind"] === "body" || data["kind"] === "component") &&
    Object.keys(data).some(
      (key) => !["kind", "component", "occurrence"].includes(key)
    )
  )
    throw new Error("No qualified entity.list profile for this input");
  return resolveGeneralProfile(input, snapshot);
};

const generalWrapper = (
  input: CadMethodBuildInput,
  plan: EntityListSourcePlan,
  snapshot: CadAliasSnapshot
): string => {
  const general = plan.general;
  if (!general) throw new Error("Missing general entity.list source plan.");
  const pin = JSON.stringify(input.document);
  if (!pin) throw new Error("An exact document pin is required");
  const documentPlan = cadDocumentPinPlan(input.document, {
    narrowNameCID: true,
    knownPinDictionary: true,
  });
  const selectedSymbols = new Set(
    planPayloadDependencies(plan.definitions, plan.roots, plan.conditions)
  );
  const selectedImports = new Set(
    plan.sources
      .filter(({ symbol }) => selectedSymbols.has(symbol))
      .map(({ importName }) => importName)
      .filter((name): name is string => name !== undefined)
  );
  const queryContext = general.queryContextMethods;
  const hasQueryExpression = queryContext.includes("_expression");
  const componentQueryValues = general.scope.queries.flatMap((query, index) =>
    query.componentSelection ? [general.scope.queryValues[index]!] : []
  );
  const hasNonComponentQueries = general.scope.queries.some(
    (query) => query.componentSelection === undefined
  );
  const componentQueryTuple = `(${componentQueryValues
    .map((query) => pythonLiteral(normalizedObservedQuery(query)))
    .join(", ")}${componentQueryValues.length === 1 ? "," : ""})`;
  const aliasExpression = general.aliasExpression;
  const aliasGuards = cadAliasObservationGuardLines(snapshot);
  const hasOccurrenceScope =
    record(input.data) && input.data["occurrence"] != null;
  const profileTracking = general.scope.basic?.trackProfileSelections ?? false;
  const referenceSerializerSource = entityListReferenceSerializerSource(
    general.descriptions.map(({ kind }) => kind),
    general.enumeration.requiresOccurrenceProxy,
    profileTracking
  );
  const lines = [
    ...(selectedImports.has("adsk.core") ? [] : ["import adsk.core"]),
    ...(selectedImports.has("json") ? [] : ["import json"]),
    ...(hasQueryExpression && !selectedImports.has("math")
      ? ["import math"]
      : []),
    ...(hasQueryExpression && !selectedImports.has("re") ? ["import re"] : []),
    referenceSerializerSource,
    "",
    "app = adsk.core.Application.get()",
    ...documentPlan.selectionLines({ pin }),
    'doc = _cad_document_cast("adsk.core.Document", doc)',
    "design = _cad_document_design(doc)",
    ...(general.hasScope
      ? [
          `data = _cad_cast("JsonObject", json.loads(${JSON.stringify(JSON.stringify(input.data))}))`,
        ]
      : []),
  ];

  if (general.hasScope) {
    if (general.scope.basic)
      lines.push(general.scope.basic.resolverSource.trimEnd());
    if (general.scope.queryResolverSource) {
      const querySource =
        queryContext.length > 0
          ? general.scope.queryResolverSource
              .replaceAll('_cad_cast("CadContext", ctx)', "ctx")
              .replaceAll("ctx: object", 'ctx: "_CadEntityListQueryContext"')
              .replaceAll('"CadContext"', '"_CadEntityListQueryContext"')
          : general.scope.queryResolverSource;
      lines.push(querySource.trimEnd());
    }
    if (
      general.scope.queries.length > 0 &&
      general.scope.basic &&
      !hasNonComponentQueries
    ) {
      lines.push(
        'def _cad_entity_list_resolve_reference(ctx: "CadContext", reference: object, required_kind: str | None) -> "CadEntity":',
        "    if isinstance(reference, dict):",
        "        if 'query' in reference:",
        '            return _entity_resolve_reference_impl(ctx, _cad_cast("JsonObject", reference), required_kind, _cad_entity_list_query_for_scope)',
        '        return _cad_basic_reference_resolver(ctx, _cad_cast("JsonObject", reference), required_kind)',
        "    return _cad_basic_reference_resolver(ctx, reference, required_kind)"
      );
    } else if (
      general.scope.queries.length > 0 &&
      general.scope.basic &&
      componentQueryValues.length > 0
    ) {
      lines.push(
        'def _cad_entity_list_resolve_reference(ctx: "CadContext", reference: object, required_kind: str | None) -> "CadEntity":',
        "    if isinstance(reference, dict):",
        "        if 'query' in reference:",
        `            if reference['query'] in ${componentQueryTuple}:`,
        '                return _entity_resolve_reference_impl(ctx, _cad_cast("JsonObject", reference), required_kind, _cad_entity_list_query_for_scope)',
        '            return _reference_query_resolve_composed(ctx, _cad_cast("JsonObject", reference), required_kind)',
        '        return _cad_basic_reference_resolver(ctx, _cad_cast("JsonObject", reference), required_kind)',
        "    return _cad_basic_reference_resolver(ctx, reference, required_kind)"
      );
    } else if (general.scope.queries.length > 0 && general.scope.basic) {
      lines.push(
        'def _cad_entity_list_resolve_reference(ctx: "CadContext", reference: object, required_kind: str | None) -> "CadEntity":',
        "    if isinstance(reference, dict):",
        "        if 'query' in reference:",
        '            return _reference_query_resolve_composed(ctx, _cad_cast("JsonObject", reference), required_kind)',
        '        return _cad_basic_reference_resolver(ctx, _cad_cast("JsonObject", reference), required_kind)',
        "    return _cad_basic_reference_resolver(ctx, reference, required_kind)"
      );
    } else if (general.scope.queries.length > 0 && !hasNonComponentQueries) {
      lines.push(
        'def _cad_entity_list_resolve_reference(ctx: "CadContext", reference: object, required_kind: str | None) -> "CadEntity":',
        "    if not isinstance(reference, dict) or 'query' not in reference:",
        "        raise ValueError('Expected an observed entity query reference')",
        '    return _entity_resolve_reference_impl(ctx, _cad_cast("JsonObject", reference), required_kind, _cad_entity_list_query_for_scope)'
      );
    } else if (general.scope.queries.length > 0) {
      if (componentQueryValues.length > 0) {
        lines.push(
          'def _cad_entity_list_resolve_reference(ctx: "CadContext", reference: object, required_kind: str | None) -> "CadEntity":',
          "    if not isinstance(reference, dict) or 'query' not in reference:",
          "        raise ValueError('Expected an observed entity query reference')",
          `    if reference['query'] in ${componentQueryTuple}:`,
          '        return _entity_resolve_reference_impl(ctx, _cad_cast("JsonObject", reference), required_kind, _cad_entity_list_query_for_scope)',
          '    return _reference_query_resolve_composed(ctx, _cad_cast("JsonObject", reference), required_kind)'
        );
      } else {
        lines.push(
          'def _cad_entity_list_resolve_reference(ctx: "CadContext", reference: object, required_kind: str | None) -> "CadEntity":',
          "    if not isinstance(reference, dict) or 'query' not in reference:",
          "        raise ValueError('Expected an observed entity query reference')",
          '    return _reference_query_resolve_composed(ctx, _cad_cast("JsonObject", reference), required_kind)'
        );
      }
    }
    if (hasOccurrenceScope) {
      lines.push(
        'def _cad_entity_list_scope(ctx: "CadContext", data: "JsonObject") -> "tuple[adsk.fusion.Component, adsk.fusion.Occurrence | None]":',
        "    ctx.assert_identity()",
        "    component = ctx.component",
        "    occurrence = ctx.occurrence",
        "    component_reference = data.get('component')",
        "    if component_reference is not None:",
        '        component = _cad_cast("adsk.fusion.Component", ctx.resolve(component_reference, "component"))',
        "        occurrence = None",
        "    occurrence_reference = data.get('occurrence')",
        "    if occurrence_reference is not None:",
        '        occurrence = _cad_cast("adsk.fusion.Occurrence", ctx.resolve(occurrence_reference, "occurrence"))',
        "        if component_reference is not None and occurrence.component != component:",
        "            raise ValueError('Component and occurrence contexts disagree')",
        "        component = occurrence.component",
        "    ctx.assert_identity()",
        "    return component, occurrence"
      );
    } else {
      lines.push(
        'def _cad_entity_list_scope(ctx: "CadContext", data: "JsonObject") -> "adsk.fusion.Component":',
        "    ctx.assert_identity()",
        "    component = _cad_cast(\"adsk.fusion.Component\", ctx.resolve(data['component'], 'component'))",
        "    ctx.assert_identity()",
        "    return component"
      );
    }
  }
  const contextClass =
    queryContext.length > 0 ? "_CadEntityListQueryContext" : "CadContext";
  const referenceResolver = general.hasScope
    ? general.scope.queries.length > 0
      ? "_cad_entity_list_resolve_reference"
      : "_cad_basic_reference_resolver"
    : '_cad_cast("Callable[[CadContext, object, str | None], CadEntity]", None)';
  const contextArguments = general.hasScope
    ? [
        referenceResolver,
        "_cad_entity_list_reference",
        ...(general.scope.basic === undefined ? [] : [aliasExpression]),
        ...(profileTracking ? ["True"] : []),
      ]
    : ["_cad_entity_list_reference"];
  lines.push(
    `ctx = ${contextClass}(doc, design, ${contextArguments.join(", ")})`,
    "ctx.assert_identity()",
    ...aliasGuards
  );
  if (general.hasScope)
    lines.push(
      hasOccurrenceScope
        ? "component, occurrence = _cad_entity_list_scope(ctx, data)"
        : "component = _cad_entity_list_scope(ctx, data)"
    );
  else if (general.kind !== "occurrence" && general.kind !== "parameter")
    lines.push("component = ctx.root");

  const groups: readonly (readonly [string, string])[] =
    general.kind === null
      ? [
          ["body", "_cad_entity_candidate_bodies(component)"],
          ["sketch", "_cad_entities_sketch(component)"],
          ["feature", "_cad_entities_feature(component)"],
          ["plane", "_cad_entities_plane(component)"],
          ["axis", "_cad_entities_axis(component)"],
          ["point", "_cad_entity_list_default_points(component)"],
        ]
      : [
          [
            general.kind,
            general.kind === "component"
              ? "_cad_entities_component(design)"
              : general.kind === "occurrence"
                ? "_cad_entities_occurrence(ctx.root)"
                : general.kind === "parameter"
                  ? "_cad_entities_parameter(design)"
                  : general.kind === "body"
                    ? "_cad_entity_candidate_bodies(component)"
                    : `${enumerationsByKind[general.kind]?.roots[0]}(component)`,
          ],
        ];
  lines.push("entities: list[dict[str, object]] = []");
  for (const [kind, enumerator] of groups) {
    const description = general.descriptions.find(
      (candidate) => candidate.kind === kind
    );
    if (!description)
      throw new Error(`Missing entity.list description for ${kind}`);
    const entries =
      general.enumeration.requiresOccurrenceProxy &&
      !["component", "occurrence", "parameter"].includes(kind)
        ? `[_cad_entity_proxy(entity, occurrence) for entity in ${enumerator}]`
        : enumerator;
    const castType: Readonly<Record<string, string>> = {
      body: "adsk.fusion.BRepBody",
      component: "adsk.fusion.Component",
      occurrence: "adsk.fusion.Occurrence",
      parameter: "adsk.fusion.Parameter",
      sketch: "adsk.fusion.Sketch",
      feature: "adsk.fusion.Feature",
      face: "adsk.fusion.BRepFace",
      edge: "adsk.fusion.BRepEdge",
      vertex: "adsk.fusion.BRepVertex",
      profile: "adsk.fusion.Profile",
      plane: "adsk.fusion.ConstructionPlane",
      axis: "adsk.fusion.ConstructionAxis",
      point: "adsk.core.Base",
    };
    const typedEntity =
      general.enumeration.requiresOccurrenceProxy &&
      !["component", "occurrence", "parameter"].includes(kind)
        ? `_cad_cast("${castType[kind]}", entity)`
        : "entity";
    const reference = `ctx.ref(${typedEntity})`;
    let describe: string;
    if (kind === "component") {
      describe = `${description.symbol}(${typedEntity}, ctx.root)`;
    } else if (kind === "edge") {
      describe = `(_cad_entity_native_edge_snapshot(${typedEntity}, ${reference}, _cad_entity_list_edge_geometry) if getattr(entity, 'assemblyContext', None) is None else _cad_entity_list_edge_proxy_description(${typedEntity}, ${reference}))`;
    } else if (kind === "body") {
      describe = `${description.symbol}(${typedEntity}, _cad_cast("dict[str, object]", ${reference}))`;
    } else {
      describe = `${description.symbol}(${typedEntity}, ${reference})`;
    }
    lines.push(`entities.extend([${describe} for entity in ${entries}])`);
  }
  lines.push(
    "ctx.assert_identity()",
    ...aliasGuards,
    "print(json.dumps({'entities': entities}, allow_nan=False))",
    ""
  );
  return lines.join("\n");
};

const wrapper = (
  input: CadMethodBuildInput,
  plan: EntityListSourcePlan,
  snapshot: CadAliasSnapshot
) => {
  if (plan.profile === "general") return generalWrapper(input, plan, snapshot);
  const pin = JSON.stringify(input.document);
  if (!pin) throw new Error("An exact document pin is required");
  const documentPlan = cadDocumentPinPlan(input.document, {
    narrowNameCID: true,
    knownPinDictionary: true,
  });
  const lines = [
    "import adsk.core",
    "import json",
    "app = adsk.core.Application.get()",
    ...documentPlan.selectionLines({ pin }),
    'doc = _cad_document_cast("adsk.core.Document", doc)',
    "design = _cad_document_design(doc)",
  ];

  if (plan.profile === "body-root") {
    lines.push(
      "ctx = _cad_entity_root_body_context(doc, design)",
      "print(json.dumps(entity_list_root_body(ctx), allow_nan=False))"
    );
  } else {
    lines.push(
      "ctx = _CadDocumentContext(doc, design)",
      "ctx.assert_identity()",
      "print(json.dumps(entity_list_component_root(ctx), allow_nan=False))"
    );
  }
  lines.push("");
  return lines.join("\n");
};

/** Build the private method after all reference aliases have been observed. */
export const cadEntityListProfileMethodForSnapshot = (
  snapshot: CadAliasSnapshot
): CadMethodModule => ({
  operation: "entity.list",
  resultMode: "none",
  activateDocument: false,
  roots: (input) => resolveProfile(input, snapshot).roots,
  conditions: (input) => resolveProfile(input, snapshot).conditions,
  definitions: [],
  sources: [],
  selectSourcePlan: (input) => {
    const plan = resolveProfile(input, snapshot);
    return {
      definitions: plan.definitions,
      sources: plan.sources,
    };
  },
  typeCheckSources: (input) => resolveProfile(input, snapshot).typeCheckSources,
  buildWrapper: (input) =>
    wrapper(input, resolveProfile(input, snapshot), snapshot),
});

/**
 * Private default-snapshot consumer for already-qualified inputs without
 * aliases. Alias-bearing callers must use the snapshot-bound factory above.
 */
export const cadEntityListProfileMethod = cadEntityListProfileMethodForSnapshot(
  {}
);
