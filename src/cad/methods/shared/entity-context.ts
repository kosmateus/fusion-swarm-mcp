import type { CadSourceDefinition, CadSourceReference } from "../../types";
import {
  cadEntityContextRuntimeMethodProjection,
  isCadEntityContextRuntimeMethod,
} from "./entity-context-runtime-methods";

const filename = "src/cad/methods/shared/entity-context.py";
const sourceId = (symbol: string) => `shared.entity-context.${symbol}`;

const dependencies: Readonly<Record<string, readonly string[]>> = {
  _cad_entity_context: ["CadContext"],
  CadContext: [
    "_cad_cast",
    "_cad_kind",
    "_cad_items",
    "_cad_entity_candidate_bodies",
    "_cad_owner",
    "_cad_unique",
    "_cad_require_result",
    "_cad_alias_snapshot",
    "_CAD_KINDS",
    "_CAD_ORIGINS",
    "json",
  ],
  _cad_items: [],
  _cad_entity_candidate_bodies: [],
  _cad_entity_assert_body_valid: [],
  _cad_entity_native_body_snapshot: ["_cad_entity_assert_body_valid"],
  _cad_type: [],
  _cad_kind: ["_cad_type", "_CAD_KINDS"],
  _cad_owner: ["_cad_cast", "_cad_kind"],
  _cad_unique: [],
  _cad_require_result: [],
  _cad_alias_snapshot: ["_CAD_ALIAS_GROUP"],
  _cad_alias_assert_current: ["_cad_alias_snapshot"],
  _cad_alias_assert_absent: ["_CAD_ALIAS_GROUP"],
  _CAD_ALIAS_GROUP: [],
  _CAD_KINDS: [],
  _CAD_ORIGINS: [],
  _cad_cast: [],
  json: [],
};

// Per-method calls and helper roots; the constructor and identity guard are mandatory.
const cadContextMethodDependencies: Readonly<
  Record<
    string,
    { readonly members: readonly string[]; readonly sources: readonly string[] }
  >
> = {
  __init__: { members: [], sources: [] },
  assert_identity: { members: [], sources: [] },
  _scope: { members: ["resolve"], sources: [] },
  _proxy: {
    members: [],
    sources: ["_cad_cast", "_cad_kind", "_cad_require_result"],
  },
  _entities: {
    members: ["_proxy"],
    sources: [
      "_CAD_KINDS",
      "_cad_cast",
      "_cad_entity_candidate_bodies",
      "_cad_items",
      "_cad_kind",
    ],
  },
  resolve: {
    members: ["_cad_resolve_basic_reference"],
    sources: ["_cad_cast"],
  },
  _cad_resolve_basic_reference: {
    members: ["_scope", "_proxy", "_entities"],
    sources: [
      "_CAD_ORIGINS",
      "_cad_alias_snapshot",
      "_cad_cast",
      "_cad_items",
      "_cad_kind",
      "_cad_owner",
      "_cad_unique",
      "json",
    ],
  },
  ref: {
    members: [],
    sources: ["_cad_cast", "_cad_kind", "_cad_owner"],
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
    id: `${sourceId("typing")}.adsk.fusion`,
    filename,
    symbol: "adsk",
    importName: "adsk.fusion",
  },
  {
    id: `${sourceId("typing")}.adsk.core`,
    filename,
    symbol: "adsk",
    importName: "adsk.core",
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
  {
    id: `${sourceId("typing")}.CadContextRuntimeInterface`,
    filename,
    symbol: "CadContextRuntimeInterface",
    guard: "TYPE_CHECKING",
  },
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
  const contextSource: CadSourceReference = {
    id: sourceId("CadContext"),
    filename,
    symbol: "CadContext",
    members: selectedMembers,
    ...(Object.keys(constructorBindings).length
      ? { bindings: { __init__: constructorBindings } }
      : {}),
  };
  const contextTypeSource: CadSourceReference = {
    id: sourceId("type-check.CadContext"),
    filename,
    symbol: "CadContext",
    typeOnly: true,
    members: selectedMembers,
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
