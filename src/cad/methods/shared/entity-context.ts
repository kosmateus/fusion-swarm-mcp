import type { CadSourceDefinition, CadSourceReference } from "../../types";
import {
  cadEntityContextRuntimeMethodProjection,
  isCadEntityContextRuntimeMethod,
} from "./entity-context-runtime-methods";

const filename = "src/cad/methods/shared/entity-context.py";
const sourceId = (symbol: string) => `shared.entity-context.${symbol}`;

const dependencies: Readonly<Record<string, readonly string[]>> = {
  _cad_entity_context: [
    "CadContext",
    "_cad_resolve_basic_reference_full",
    "_cad_basic_reference_ref_full",
  ],
  CadContext: [
    "_cad_cast",
    "_cad_kind",
    "_cad_items",
    "_cad_entity_proxy",
    "_cad_entity_candidate_bodies",
    "_cad_require_result",
    "_CAD_KINDS",
  ],
  _cad_items: [],
  _cad_entity_candidate_bodies: [],
  _cad_entity_assert_body_valid: [],
  _cad_entity_native_body_snapshot: ["_cad_entity_assert_body_valid"],
  _cad_type: [],
  _cad_kind: ["_cad_type", "_CAD_KINDS"],
  _cad_owner: ["_cad_cast", "_cad_kind"],
  _cad_basic_reference_body_owner: ["_cad_cast"],
  _cad_unique: [],
  _cad_require_result: [],
  _cad_entity_proxy: ["_cad_cast", "_cad_require_result"],
  _cad_alias_snapshot: ["_CAD_ALIAS_GROUP"],
  _cad_alias_assert_current: ["_cad_alias_snapshot"],
  _cad_alias_assert_absent: ["_CAD_ALIAS_GROUP"],
  _cad_basic_reference_token: [
    "_cad_cast",
    "_cad_items",
    "_cad_entity_proxy",
    "_cad_owner",
    "_cad_kind",
    "_cad_unique",
  ],
  _cad_basic_reference_token_candidates: ["_cad_cast"],
  _cad_basic_reference_token_path: ["_cad_cast"],
  _cad_basic_reference_token_scope: ["_cad_owner"],
  _cad_basic_reference_token_body_scope: ["_cad_basic_reference_body_owner"],
  _cad_basic_reference_token_proxy: ["_cad_entity_proxy", "_cad_kind"],
  _cad_basic_reference_profile: [
    "_cad_cast",
    "_cad_entity_proxy",
    "_cad_items",
    "_cad_unique",
  ],
  _cad_basic_reference_root: [],
  _cad_basic_reference_ref_root: [],
  _cad_basic_reference_ref_full: ["_cad_cast", "_cad_kind", "_cad_owner"],
  _cad_basic_reference_ref_face: [
    "_cad_cast",
    "_cad_type",
    "_cad_basic_reference_ref_root",
  ],
  _cad_basic_reference_ref_plane: [
    "_cad_cast",
    "_cad_type",
    "_cad_basic_reference_ref_root",
  ],
  _cad_basic_reference_origin_xy: ["_cad_cast", "_cad_entity_proxy"],
  _cad_basic_reference_origin_xz: ["_cad_cast", "_cad_entity_proxy"],
  _cad_basic_reference_origin_yz: ["_cad_cast", "_cad_entity_proxy"],
  _cad_basic_reference_origin_x: ["_cad_cast", "_cad_entity_proxy"],
  _cad_basic_reference_origin_y: ["_cad_cast", "_cad_entity_proxy"],
  _cad_basic_reference_origin_z: ["_cad_cast", "_cad_entity_proxy"],
  _cad_basic_reference_origin_point: ["_cad_cast", "_cad_entity_proxy"],
  _cad_basic_reference_name: [
    "_cad_cast",
    "_cad_basic_reference_name_candidates",
    "_cad_basic_reference_name_snapshot",
    "_cad_basic_reference_name_alias_target",
    "_cad_unique",
  ],
  _cad_basic_reference_name_candidates: ["_cad_cast", "_cad_kind"],
  _cad_basic_reference_name_candidates_components: ["_cad_cast"],
  _cad_basic_reference_name_candidates_occurrences: ["_cad_cast"],
  _cad_basic_reference_name_candidates_parameters: ["_cad_cast", "_cad_items"],
  _cad_basic_reference_name_candidates_bodies: [
    "_cad_cast",
    "_cad_entity_candidate_bodies",
    "_cad_entity_proxy",
  ],
  _cad_basic_reference_name_candidates_bodies_root: ["_cad_cast"],
  _cad_basic_reference_name_candidates_collection: [
    "_cad_cast",
    "_cad_items",
    "_cad_entity_proxy",
  ],
  _cad_basic_reference_name_candidates_collection_root: ["_cad_cast"],
  _cad_basic_reference_name_candidates_body_subentities: [
    "_cad_cast",
    "_cad_entity_candidate_bodies",
    "_cad_items",
    "_cad_entity_proxy",
  ],
  _cad_basic_reference_name_candidates_body_subentities_root: ["_cad_cast"],
  _cad_basic_reference_name_candidates_profiles: [
    "_cad_cast",
    "_cad_items",
    "_cad_entity_proxy",
  ],
  _cad_basic_reference_name_candidates_profiles_root: ["_cad_cast"],
  _cad_basic_reference_name_candidates_points: [
    "_cad_cast",
    "_cad_items",
    "_cad_entity_proxy",
  ],
  _cad_basic_reference_name_candidates_points_root: ["_cad_cast"],
  _cad_basic_reference_name_snapshot: ["_cad_alias_snapshot", "_cad_cast"],
  _cad_basic_reference_name_absent_snapshot: [
    "_cad_alias_snapshot",
    "_cad_cast",
  ],
  _cad_basic_reference_name_present_snapshot: [
    "_cad_alias_snapshot",
    "_cad_cast",
  ],
  _cad_basic_reference_name_alias_target: [
    "_cad_cast",
    "_cad_owner",
    "_cad_kind",
    "_cad_entity_proxy",
    "json",
  ],
  _cad_basic_reference_name_physical: [
    "_cad_cast",
    "_cad_basic_reference_name_absent_snapshot",
    "_cad_unique",
  ],
  _cad_basic_reference_name_alias: [
    "_cad_cast",
    "_cad_basic_reference_name_present_snapshot",
    "_cad_basic_reference_name_alias_target",
    "_cad_unique",
  ],
  _cad_basic_reference_profile_token_check: ["_cad_cast"],
  _cad_basic_reference_input: [
    "_cad_cast",
    "_cad_basic_reference_data",
    "_cad_basic_reference_scope",
  ],
  _cad_basic_reference_data: ["_cad_cast"],
  _cad_basic_reference_scope: [],
  _cad_resolve_basic_reference_full: [
    "_cad_cast",
    "_cad_kind",
    "_cad_basic_reference_input",
    "_cad_basic_reference_token",
    "_cad_basic_reference_profile",
    "_cad_basic_reference_root",
    "_CAD_ORIGINS",
    "_cad_basic_reference_name",
    "_cad_basic_reference_profile_token_check",
  ],
  _CAD_ORIGINS: [],
  _CAD_ALIAS_GROUP: [],
  _CAD_KINDS: [],
  _cad_cast: [],
  json: [],
};

const cadContextMethodDependencies: Readonly<
  Record<
    string,
    { readonly members: readonly string[]; readonly sources: readonly string[] }
  >
> = {
  __init__: { members: [], sources: [] },
  assert_identity: { members: [], sources: [] },
  _scope: {
    members: ["resolve"],
    sources: ["_cad_basic_reference_scope"],
  },
  proxy: {
    members: [],
    sources: ["_cad_cast", "_cad_kind", "_cad_entity_proxy"],
  },
  entities: {
    members: ["proxy"],
    sources: [
      "_CAD_KINDS",
      "_cad_cast",
      "_cad_entity_candidate_bodies",
      "_cad_items",
      "_cad_kind",
    ],
  },
  record_profile_selection: { members: [], sources: [] },
  resolve: {
    members: ["_cad_resolve_basic_reference"],
    sources: ["_cad_cast"],
  },
  _cad_resolve_basic_reference: {
    members: [],
    sources: [],
  },
  ref: {
    members: [],
    sources: [],
  },
};

const cadContextTypeOnlyMembers = new Set([
  "describe",
  "length",
  "angle",
  "point",
  "resolve",
]);

const cadContextConstructorBindings = new Set([
  "basic_reference_serializer",
  "basic_reference_aliases",
  "track_profile_selections",
  "track_reference_scope",
]);

export interface CadEntityContextProjection {
  readonly roots: readonly string[];
  readonly conditions: Readonly<Record<string, boolean>>;
  readonly definitions: readonly CadSourceDefinition[];
  readonly sources: readonly CadSourceReference[];
  readonly typeCheckSources: readonly CadSourceReference[];
}

export type CadEntityContextMethodProjector = (
  requestedMembers: readonly string[],
  constructorBindings?: Readonly<Record<string, null>>
) => CadEntityContextProjection;

export const cadEntityContextDefinitions: readonly CadSourceDefinition[] =
  Object.entries(dependencies).map(([symbol, requires]) => ({
    symbol,
    sourceId: sourceId(symbol),
    dependencies: requires.map((dependency) => ({ symbol: dependency })),
  }));

export const cadEntityContextSources: readonly CadSourceReference[] =
  Object.keys(dependencies).map((symbol) => ({
    id: sourceId(symbol),
    filename,
    symbol,
    ...(symbol === "_cad_cast" ? { importName: "typing.cast" } : {}),
    ...(symbol === "json" ? { importName: "json" } : {}),
  }));

const aliasSymbols = new Set([
  "_cad_alias_snapshot",
  "_cad_alias_assert_current",
  "_cad_alias_assert_absent",
  "_CAD_ALIAS_GROUP",
]);

const aliasSnapshotSymbols = new Set([
  "_cad_alias_snapshot",
  "_CAD_ALIAS_GROUP",
]);

const aliasAssertionSymbols = new Set([
  "_cad_alias_snapshot",
  "_cad_alias_assert_current",
  "_CAD_ALIAS_GROUP",
]);

const aliasAbsenceAssertionSymbols = new Set([
  "_cad_alias_assert_absent",
  "_CAD_ALIAS_GROUP",
]);

export const cadEntityAliasDefinitions = cadEntityContextDefinitions.filter(
  ({ symbol }) => aliasSymbols.has(symbol)
);

export const cadEntityAliasSources = cadEntityContextSources.filter(
  ({ symbol }) => aliasSymbols.has(symbol)
);

export const cadEntityBodyCandidatesPlan = {
  roots: ["_cad_entity_candidate_bodies"],
  definitions: [
    {
      symbol: "_cad_entity_candidate_bodies",
      sourceId: sourceId("_cad_entity_candidate_bodies"),
      dependencies: [],
    },
  ],
  sources: [
    {
      id: sourceId("_cad_entity_candidate_bodies"),
      filename,
      symbol: "_cad_entity_candidate_bodies",
    },
  ],
  typingSources: [
    {
      id: `${sourceId("body-candidates-typing")}.adsk.fusion`,
      filename,
      symbol: "adsk",
      importName: "adsk.fusion",
    },
  ],
} as const;

export const cadEntityBodyValidityPlan = {
  roots: ["_cad_entity_assert_body_valid"],
  definitions: [
    {
      symbol: "_cad_entity_assert_body_valid",
      sourceId: sourceId("_cad_entity_assert_body_valid"),
      dependencies: [],
    },
  ],
  sources: [
    {
      id: sourceId("_cad_entity_assert_body_valid"),
      filename,
      symbol: "_cad_entity_assert_body_valid",
    },
  ],
  typingSources: [
    {
      id: `${sourceId("body-validity-typing")}.adsk.fusion`,
      filename,
      symbol: "adsk",
      importName: "adsk.fusion",
    },
  ],
} as const;

const cadEntityBodySnapshotMappingTypingSource: CadSourceReference = {
  id: `${sourceId("body-snapshot-typing")}.Mapping`,
  filename,
  symbol: "Mapping",
  importName: "collections.abc.Mapping",
};

export const cadEntityBodySnapshotPlan = {
  roots: ["_cad_entity_native_body_snapshot"],
  definitions: [
    {
      symbol: "_cad_entity_assert_body_valid",
      sourceId: sourceId("_cad_entity_assert_body_valid"),
      dependencies: [],
    },
    {
      symbol: "_cad_entity_native_body_snapshot",
      sourceId: sourceId("_cad_entity_native_body_snapshot"),
      dependencies: [{ symbol: "_cad_entity_assert_body_valid" }],
    },
  ],
  sources: [
    {
      id: sourceId("_cad_entity_assert_body_valid"),
      filename,
      symbol: "_cad_entity_assert_body_valid",
    },
    {
      id: sourceId("_cad_entity_native_body_snapshot"),
      filename,
      symbol: "_cad_entity_native_body_snapshot",
    },
  ],
  typingSources: [
    {
      id: `${sourceId("body-snapshot-typing")}.adsk.fusion`,
      filename,
      symbol: "adsk",
      importName: "adsk.fusion",
    },
    {
      ...cadEntityBodySnapshotMappingTypingSource,
    },
  ],
} as const;

export const cadEntityQueryContextDefinitions: readonly CadSourceDefinition[] =
  [
    {
      symbol: "_cad_entity_query_context",
      sourceId: sourceId("_cad_entity_query_context"),
      dependencies: [{ symbol: "_CadQueryContext" }],
    },
    {
      symbol: "_CadQueryContext",
      sourceId: sourceId("_CadQueryContext"),
      dependencies: [
        "CadContext",
        "_cad_resolve_basic_reference_full",
        "_cad_basic_reference_ref_full",
        "_cad_entity_native_body_snapshot",
        "_cad_json",
        "_cad_geometry",
        "_cad_xyz",
        "_cad_parameter_info",
        "_CAD_UNITLESS",
        "math",
        "re",
        "adsk",
      ].map((symbol) => ({ symbol })),
    },
    ...["_CAD_UNITLESS", "math", "re", "adsk"].map((symbol) => ({
      symbol,
      sourceId: sourceId(symbol),
      dependencies: [],
    })),
  ];

export const cadEntityQueryContextSources: readonly CadSourceReference[] = [
  "_cad_entity_query_context",
  "_CadQueryContext",
  "_CAD_UNITLESS",
  "math",
  "re",
  "adsk",
].map((symbol) => ({
  id: sourceId(symbol),
  filename,
  symbol,
  ...(["math", "re"].includes(symbol) ? { importName: symbol } : {}),
  ...(symbol === "adsk" ? { importName: "adsk.fusion" } : {}),
}));

export const cadEntityContextTypingSources: readonly CadSourceReference[] = [
  {
    id: `${sourceId("typing")}.adsk.core`,
    filename,
    symbol: "adsk",
    importName: "adsk.core",
  },
  {
    id: `${sourceId("typing")}.adsk.fusion`,
    filename,
    symbol: "adsk",
    importName: "adsk.fusion",
  },
  ...["Callable", "Mapping", "Sequence"].map((symbol) => ({
    id: `${sourceId("typing")}.${symbol}`,
    filename,
    symbol,
    importName: `collections.abc.${symbol}`,
  })),
  ...["Literal", "Protocol", "TypeAlias", "TypeVar"].map((symbol) => ({
    id: `${sourceId("typing")}.${symbol}`,
    filename,
    symbol,
    importName: `typing.${symbol}`,
  })),
  {
    id: `${sourceId("typing")}.overload`,
    filename,
    symbol: "_cad_overload",
    importName: "typing.overload",
  },
  ...[
    "JsonValue",
    "JsonObject",
    "JsonRecord",
    "CadEntity",
    "_CadItem",
    "_CadItemCo",
    "_CadItemCollection",
  ].map((symbol) => ({
    id: `${sourceId("typing")}.${symbol}`,
    filename,
    symbol,
  })),
  ...[
    "CadContextScopeInterface",
    "CadContextRootInterface",
    "CadContextDesignInterface",
    "CadContextProxyInterface",
    "CadContextEntitiesInterface",
    "CadContextProfileSelectionInterface",
    "CadContextPhysicalNameInterface",
    "CadContextProxyNameInterface",
    "CadContextNameInterface",
    "CadContextTokenInterface",
    "CadContextProfileInterface",
    "CadContextRuntimeInterface",
  ].map((symbol) => ({
    id: `${sourceId("typing")}.${symbol}`,
    filename,
    symbol,
    guard: "TYPE_CHECKING",
  })),
];

/** Build a runtime closure and a separate host-only Protocol for one context slice. */
export const cadEntityContextMethodProjection = (
  requestedMembers: readonly string[],
  constructorBindings: Readonly<Record<string, null>> = {},
  requestedTypeOnlyMembers: readonly string[] = []
): CadEntityContextProjection => {
  if (
    !Array.isArray(requestedMembers) ||
    requestedMembers.length === 0 ||
    requestedMembers.some((member) => typeof member !== "string") ||
    new Set(requestedMembers).size !== requestedMembers.length ||
    typeof constructorBindings !== "object" ||
    constructorBindings === null ||
    Array.isArray(constructorBindings) ||
    Object.entries(constructorBindings).some(
      ([parameter, value]) =>
        !cadContextConstructorBindings.has(parameter) || value !== null
    ) ||
    !Array.isArray(requestedTypeOnlyMembers) ||
    requestedTypeOnlyMembers.some((member) => typeof member !== "string") ||
    new Set(requestedTypeOnlyMembers).size !== requestedTypeOnlyMembers.length
  )
    throw new TypeError(
      "Expected unique CadContext methods and valid bindings"
    );

  const members = new Set(["__init__", "assert_identity"]);
  const sourceSymbols = new Set<string>();
  const runtimeMethodNames = requestedMembers.filter(
    isCadEntityContextRuntimeMethod
  );
  const runtimeMethodProjection =
    cadEntityContextRuntimeMethodProjection(runtimeMethodNames);
  const visit = (member: string): void => {
    if (isCadEntityContextRuntimeMethod(member)) return;
    if (!Object.hasOwn(cadContextMethodDependencies, member))
      throw new Error(`Unknown CadContext method: ${member}`);
    if (members.has(member)) return;
    members.add(member);
    const dependencies = cadContextMethodDependencies[member]!;
    dependencies.members.forEach(visit);
    dependencies.sources.forEach((symbol) => sourceSymbols.add(symbol));
  };
  requestedMembers.forEach(visit);
  if (
    Object.hasOwn(constructorBindings, "basic_reference_serializer") &&
    members.has("ref")
  )
    throw new Error("Basic reference serializer is required by ref");
  if (
    Object.hasOwn(constructorBindings, "track_profile_selections") &&
    members.has("record_profile_selection")
  )
    throw new Error(
      "Profile selection tracking is required by record_profile_selection"
    );

  const selectedMembers = [...members];
  const selectedSourceSymbols = [...sourceSymbols];
  const selectedTypeOnly = new Set(requestedTypeOnlyMembers);
  for (const member of selectedTypeOnly) {
    if (!cadContextTypeOnlyMembers.has(member))
      throw new Error(`Unknown type-only CadContext method: ${member}`);
  }
  if (selectedMembers.includes("resolve")) selectedTypeOnly.add("resolve");
  for (const member of runtimeMethodProjection.members) {
    if (cadContextTypeOnlyMembers.has(member)) selectedTypeOnly.add(member);
  }
  const selectedDefinitions = cadEntityContextDefinitions.filter(
    ({ symbol }) => symbol !== "CadContext"
  );
  const selectedSources = cadEntityContextSources.filter(
    ({ symbol }) => symbol !== "CadContext"
  );
  const projectedConstructorBindings = members.has("resolve")
    ? constructorBindings
    : { ...constructorBindings, basic_reference_resolver: null };
  const contextSource: CadSourceReference = {
    id: sourceId("CadContext"),
    filename,
    symbol: "CadContext",
    members: selectedMembers,
    ...(Object.keys(projectedConstructorBindings).length
      ? {
          bindings: { __init__: projectedConstructorBindings },
        }
      : {}),
  };
  const contextTypeSource: CadSourceReference = {
    id: sourceId("type-check.CadContext"),
    filename,
    symbol: "CadContext",
    typeOnly: true,
    members: selectedMembers,
    ...(Object.keys(projectedConstructorBindings).length
      ? { bindings: { __init__: projectedConstructorBindings } }
      : {}),
    typingMembers: [...selectedTypeOnly],
    typeOnlyClassName: "CadContextInterface",
    typeOnlyProtocol: true,
  };
  return {
    roots: runtimeMethodProjection.members.length
      ? ["_CadQueryContext"]
      : ["CadContext"],
    conditions: {},
    definitions: [
      {
        symbol: "CadContext",
        sourceId: sourceId("CadContext"),
        dependencies: selectedSourceSymbols.map((symbol) => ({ symbol })),
      },
      ...selectedDefinitions,
      ...runtimeMethodProjection.definitions,
    ],
    sources: [
      ...selectedSources,
      contextSource,
      ...runtimeMethodProjection.sources,
    ],
    typeCheckSources: [...cadEntityContextTypingSources, contextTypeSource],
  };
};

const cadDocumentContextDefinition: CadSourceDefinition = {
  symbol: "_CadDocumentContext",
  sourceId: sourceId("_CadDocumentContext"),
  dependencies: [],
};

const cadDocumentContextSource: CadSourceReference = {
  id: sourceId("_CadDocumentContext"),
  filename,
  symbol: "_CadDocumentContext",
  members: ["__init__", "assert_identity"],
};

export const cadEntityRootBodyContextDefinitions: readonly CadSourceDefinition[] =
  [
    {
      symbol: "_cad_entity_root_body_context",
      sourceId: sourceId("_cad_entity_root_body_context"),
      dependencies: [{ symbol: "_CadRootBodyContext" }],
    },
    {
      symbol: "_CadRootBodyContext",
      sourceId: sourceId("_CadRootBodyContext"),
      dependencies: [{ symbol: "_CadDocumentContext" }],
    },
    cadDocumentContextDefinition,
  ];

export const cadEntityRootBodyContextSources: readonly CadSourceReference[] = [
  {
    id: sourceId("_cad_entity_root_body_context"),
    filename,
    symbol: "_cad_entity_root_body_context",
  },
  {
    id: sourceId("_CadRootBodyContext"),
    filename,
    symbol: "_CadRootBodyContext",
    members: ["ref"],
  },
  cadDocumentContextSource,
];

export const cadEntityRootBodyContextTypingSources: readonly CadSourceReference[] =
  [
    {
      id: `${sourceId("root-body-typing")}.adsk.core`,
      filename,
      symbol: "adsk",
      importName: "adsk.core",
    },
    {
      id: `${sourceId("root-body-typing")}.adsk.fusion`,
      filename,
      symbol: "adsk",
      importName: "adsk.fusion",
    },
  ];

export const cadEntityAliasTypingSources =
  cadEntityRootBodyContextTypingSources.filter(
    ({ importName }) => importName !== "adsk.core"
  );

export const cadEntityAliasSnapshotPlan = {
  roots: ["_cad_alias_snapshot"],
  definitions: cadEntityAliasDefinitions.filter(({ symbol }) =>
    aliasSnapshotSymbols.has(symbol)
  ),
  sources: cadEntityAliasSources.filter(({ symbol }) =>
    aliasSnapshotSymbols.has(symbol)
  ),
  typingSources: cadEntityAliasTypingSources,
} as const;

export const cadEntityAliasAssertionPlan = {
  roots: ["_cad_alias_assert_current"],
  definitions: cadEntityAliasDefinitions.filter(({ symbol }) =>
    aliasAssertionSymbols.has(symbol)
  ),
  sources: cadEntityAliasSources.filter(({ symbol }) =>
    aliasAssertionSymbols.has(symbol)
  ),
  typingSources: cadEntityAliasTypingSources,
} as const;

export const cadEntityAliasAbsenceAssertionPlan = {
  roots: ["_cad_alias_assert_absent"],
  definitions: cadEntityAliasDefinitions.filter(({ symbol }) =>
    aliasAbsenceAssertionSymbols.has(symbol)
  ),
  sources: cadEntityAliasSources.filter(({ symbol }) =>
    aliasAbsenceAssertionSymbols.has(symbol)
  ),
  typingSources: cadEntityAliasTypingSources,
} as const;

export const cadEntityRootBodyContextPlan = {
  roots: ["_cad_entity_root_body_context"],
  definitions: cadEntityRootBodyContextDefinitions,
  sources: cadEntityRootBodyContextSources,
  typingSources: cadEntityRootBodyContextTypingSources,
} as const;

export const cadEntityRootBodySnapshotPlan = {
  roots: [
    ...cadEntityRootBodyContextPlan.roots,
    ...cadEntityBodyCandidatesPlan.roots,
    ...cadEntityBodySnapshotPlan.roots,
  ],
  definitions: [
    ...cadEntityRootBodyContextPlan.definitions,
    ...cadEntityBodyCandidatesPlan.definitions,
    ...cadEntityBodySnapshotPlan.definitions,
  ],
  sources: [
    ...cadEntityRootBodyContextPlan.sources,
    ...cadEntityBodyCandidatesPlan.sources,
    ...cadEntityBodySnapshotPlan.sources,
  ],
  typingSources: [
    ...cadEntityRootBodyContextTypingSources,
    cadEntityBodySnapshotMappingTypingSource,
  ],
} as const;
