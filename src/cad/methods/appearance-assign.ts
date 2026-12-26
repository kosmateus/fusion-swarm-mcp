import type { JsonValue } from "../../contracts";
import {
  cadAliasObservationGuardLines,
  createCadAliasObservationPreparer,
} from "../alias-observation-preparer";
import { createCadRuntime } from "../compiler";
import {
  createCadObservedAliasPlanner,
  type CadObservedAliasPreparation,
} from "../observed-alias-planner";
import {
  cadObservedChildRequestId,
  type CadObservedRoot,
} from "../observed-advance";
import type { CadObservedBuildFence } from "../observed-build";
import type { CadAliasSnapshot } from "../routing/alias-observations";
import { discoverCadReferenceObservations } from "../routing/alias-observations";
import type {
  CadMethodBuildInput,
  CadMethodModule,
  CadSourceDefinition,
  CadSourceReference,
} from "../types";
import {
  cadDocumentPinDefinitions,
  cadDocumentPinPlan,
  cadDocumentPinSources,
  cadDocumentPinTypingSources,
  cadDocumentTypingSources,
} from "./shared/document";
import {
  cadEntityAliasDefinitions,
  cadEntityAliasSources,
  cadEntityContextDefinitions,
  cadEntityContextMethodProjection,
  cadEntityContextSources,
} from "./shared/entity-context";
import {
  cadEntityQueryDefinitions,
  cadEntityQuerySources,
} from "./shared/entity-query";
import {
  cadReferenceQueryPlan,
  cadReferenceQueryResolverSource,
} from "./shared/reference-query-plan";

const filename = "src/cad/methods/appearance-assign.py";

const assignDefinitions: readonly CadSourceDefinition[] = [
  {
    symbol: "_appearance_assign_reference",
    sourceId: "appearance.assign.reference",
    dependencies: [
      { symbol: "_cad_cast" },
      { symbol: "_cad_kind" },
      { symbol: "_cad_owner" },
    ],
  },
  {
    symbol: "_appearance_assign_style_value",
    sourceId: "appearance.assign.style-value",
    dependencies: [],
  },
  {
    symbol: "_appearance_assign_items",
    sourceId: "appearance.assign.items",
    dependencies: [],
  },
  {
    symbol: "_appearance_assign_deduplicate",
    sourceId: "appearance.assign.deduplicate",
    dependencies: [],
  },
  {
    symbol: "_appearance_assign_style_resolve",
    sourceId: "appearance.assign.style-resolve",
    dependencies: [
      { symbol: "_appearance_assign_deduplicate" },
      { symbol: "_appearance_assign_items" },
    ],
  },
  {
    symbol: "_appearance_assign_targets_from_groups",
    sourceId: "appearance.assign.targets-from-groups",
    dependencies: [{ symbol: "_cad_cast" }, { symbol: "_cad_kind" }],
  },
  {
    symbol: "_appearance_assign_target_groups_direct",
    sourceId: "appearance.assign.target-groups-direct",
    dependencies: [
      { symbol: "_cad_cast" },
      { symbol: "_cad_items" },
      { symbol: "_cad_kind" },
    ],
  },
  {
    symbol: "_appearance_assign_target_groups_children",
    sourceId: "appearance.assign.target-groups-children",
    dependencies: [
      { symbol: "_cad_cast" },
      { symbol: "_cad_items" },
      { symbol: "_cad_kind" },
    ],
  },
  {
    symbol: "_appearance_assign_require_component",
    sourceId: "appearance.assign.require-component",
    dependencies: [{ symbol: "_cad_kind" }],
  },
  {
    symbol: "_appearance_assign_targets_direct",
    sourceId: "appearance.assign.targets-direct",
    dependencies: [
      { symbol: "_appearance_assign_target_groups_direct" },
      { symbol: "_appearance_assign_targets_from_groups" },
    ],
  },
  {
    symbol: "_appearance_assign_targets_direct_component",
    sourceId: "appearance.assign.targets-direct-component",
    dependencies: [
      { symbol: "_appearance_assign_require_component" },
      { symbol: "_appearance_assign_targets_direct" },
    ],
  },
  {
    symbol: "_appearance_assign_targets_children_component",
    sourceId: "appearance.assign.targets-children-component",
    dependencies: [
      { symbol: "_appearance_assign_require_component" },
      { symbol: "_appearance_assign_target_groups_children" },
      { symbol: "_appearance_assign_targets_from_groups" },
    ],
  },
  {
    symbol: "_appearance_assign_local_style",
    sourceId: "appearance.assign.local-style",
    dependencies: [
      { symbol: "_appearance_assign_items" },
      { symbol: "_appearance_assign_style_resolve" },
      { symbol: "_cad_cast" },
    ],
  },
  {
    symbol: "_appearance_assign_library_style",
    sourceId: "appearance.assign.library-style",
    dependencies: [
      { symbol: "_appearance_assign_items" },
      { symbol: "_appearance_assign_style_resolve" },
      { symbol: "_cad_cast" },
    ],
  },
  {
    symbol: "_appearance_assign_local_copy",
    sourceId: "appearance.assign.local-copy",
    dependencies: [],
  },
  {
    symbol: "_appearance_assign_library_copy",
    sourceId: "appearance.assign.library-copy",
    dependencies: [
      { symbol: "_appearance_assign_style_value" },
      { symbol: "_cad_cast" },
      { symbol: "_cad_require_result" },
    ],
  },
  {
    symbol: "_appearance_assign_state",
    sourceId: "appearance.assign.state",
    dependencies: [
      { symbol: "_appearance_assign_style_value" },
      { symbol: "_cad_kind" },
      { symbol: "_cad_owner" },
    ],
  },
  {
    symbol: "appearance_assign",
    sourceId: "appearance.assign.handler",
    dependencies: [
      { symbol: "_appearance_assign_state" },
      { symbol: "_cad_cast" },
      { symbol: "_cad_items" },
      { symbol: "_cad_kind" },
      { symbol: "_cad_owner" },
      { symbol: "json" },
    ],
  },
];

const assignSources: readonly CadSourceReference[] = [
  ...assignDefinitions.map(({ sourceId, symbol }) => ({
    id: sourceId,
    filename,
    symbol,
  })),
  {
    id: "appearance.assign.json",
    filename,
    symbol: "json",
    importName: "json",
  },
];

const isRecord = (value: unknown): value is Readonly<Record<string, unknown>> =>
  value !== null && typeof value === "object" && !Array.isArray(value);

interface AppearanceAssignInput {
  readonly refs: readonly JsonValue[];
  readonly id: string;
  readonly hasLibrary: boolean;
  readonly library?: string;
  readonly includeChildren: boolean;
  readonly hasIncludeChildren: boolean;
}

const readInput = (data: JsonValue): AppearanceAssignInput => {
  if (!isRecord(data)) throw new Error("appearance.assign requires an object");
  const required = ["refs", "id"];
  const optional = ["library", "includeChildren"];
  const missing = required.filter((key) => !Object.hasOwn(data, key)).sort();
  const unsupported = Object.keys(data)
    .filter((key) => !required.includes(key) && !optional.includes(key))
    .sort();
  if (missing.length || unsupported.length)
    throw new Error(
      `Missing inputs: [${missing.map((key) => `'${key}'`).join(", ")}]; unsupported inputs: [${unsupported.map((key) => `'${key}'`).join(", ")}]`
    );

  const refs = data["refs"];
  if (!Array.isArray(refs) || !refs.length)
    throw new Error("refs must be a nonempty array");
  for (const reference of refs)
    if (
      isRecord(reference) &&
      Object.hasOwn(reference, "query") &&
      !isRecord(reference["query"])
    )
      throw new Error("Reference query must be an object");
  const id = data["id"];
  if (typeof id !== "string" || !id)
    throw new Error("id must be an exact ID from appearance.list");

  const hasLibrary = Object.hasOwn(data, "library");
  const library = data["library"];
  if (hasLibrary && (typeof library !== "string" || !library))
    throw new Error("library must be an exact loaded library ID");

  const hasIncludeChildren = Object.hasOwn(data, "includeChildren");
  const includeChildren = data["includeChildren"] ?? false;
  if (
    (hasIncludeChildren && typeof data["includeChildren"] !== "boolean") ||
    typeof includeChildren !== "boolean"
  )
    throw new Error("includeChildren must be boolean");

  return {
    refs,
    id,
    hasLibrary,
    ...(typeof library === "string" ? { library } : {}),
    includeChildren,
    hasIncludeChildren,
  };
};

const documentPlan = (input: CadMethodBuildInput) =>
  cadDocumentPinPlan(input.document, {
    narrowNameCID: true,
    knownPinDictionary: true,
  });

interface QueryEntry {
  readonly query: JsonValue;
  readonly plan: ReturnType<typeof cadReferenceQueryPlan>;
  readonly suffix: number;
}

type ResolverCapability = "name" | "origin" | "query" | "root" | "token";

const origins = new Set(["root", "XY", "XZ", "YZ", "X", "Y", "Z", "origin"]);

const resolverCapability = (reference: JsonValue): ResolverCapability => {
  if (typeof reference === "string") return "name";
  if (!isRecord(reference)) return "name";
  if (Object.hasOwn(reference, "query")) return "query";
  if (reference["token"]) return "token";
  if (reference["name"] === "root") return "root";
  if (typeof reference["name"] === "string" && origins.has(reference["name"]))
    return "origin";
  return "name";
};

const referenceClosure = (
  input: CadMethodBuildInput,
  aliases: CadAliasSnapshot
): readonly JsonValue[] => {
  const { refs } = readInput(input.data);
  const collected = new Map<string, JsonValue>();
  const activeAliases = new Set<string>();
  const observedAliases = new Set<string>();
  const add = (value: JsonValue): void => {
    const key = JSON.stringify(value);
    if (key !== undefined && !collected.has(key)) collected.set(key, value);
  };
  const visitAlias = (name: string): void => {
    if (origins.has(name) || !Object.hasOwn(aliases, name)) return;
    if (activeAliases.has(name))
      throw new Error("Cyclic observed alias reference: " + name);
    if (observedAliases.has(name)) return;
    const value = aliases[name];
    if (value === null) {
      observedAliases.add(name);
      return;
    }
    if (typeof value !== "string")
      throw new Error("Invalid observed alias bytes.");
    let target: JsonValue;
    try {
      target = JSON.parse(value) as JsonValue;
    } catch {
      throw new Error("Observed alias contains invalid JSON.");
    }
    activeAliases.add(name);
    visit(target);
    activeAliases.delete(name);
    observedAliases.add(name);
  };
  const visit = (value: JsonValue): void => {
    if (typeof value === "string") {
      add(value);
      if (value) visitAlias(value);
      return;
    }
    if (!isRecord(value)) return;
    add(value as JsonValue);
    if (Object.hasOwn(value, "query")) {
      const query = value["query"];
      if (!isRecord(query)) return;
      const scope = isRecord(query["scope"]) ? query["scope"] : query;
      for (const key of ["component", "occurrence", "body", "feature"])
        if (scope[key] !== undefined) visit(scope[key] as JsonValue);
      if (isRecord(query["frame"]))
        for (const key of ["component", "occurrence", "sketch"])
          if (query["frame"][key] !== undefined)
            visit(query["frame"][key] as JsonValue);
      if (
        isRecord(query["filters"]) &&
        isRecord(query["filters"]["adjacency"])
      ) {
        const adjacencyRefs = query["filters"]["adjacency"]["refs"];
        if (Array.isArray(adjacencyRefs))
          adjacencyRefs.forEach((reference) => visit(reference));
      }
      return;
    }
    for (const key of ["component", "occurrence"])
      if (value[key] !== undefined) visit(value[key] as JsonValue);
    if (
      (value["kind"] === "profile" || Object.hasOwn(value, "sketch")) &&
      value["sketch"] !== undefined
    )
      visit(value["sketch"] as JsonValue);
    if (!value["token"] && typeof value["name"] === "string")
      visitAlias(value["name"]);
  };
  refs.forEach(visit);
  return [...collected.values()];
};

const resolverRoots = (references: readonly JsonValue[]): readonly string[] => {
  const capabilities = new Set(
    references
      .map(resolverCapability)
      .filter((capability) => capability !== "query")
  );
  return [
    ...(capabilities.size ? ["_cad_basic_reference_input"] : []),
    ...(capabilities.has("name") ? ["_cad_basic_reference_name"] : []),
    ...(capabilities.has("origin") ? ["_CAD_ORIGINS"] : []),
    ...(capabilities.has("root") ? ["_cad_basic_reference_root"] : []),
    ...(capabilities.has("token") ? ["_cad_basic_reference_token"] : []),
  ];
};

const resolverSource = (
  references: readonly JsonValue[],
  queryMode: boolean
): string => {
  const branches = references.map((reference) => {
    const capability = resolverCapability(reference);
    const literal = JSON.stringify(JSON.stringify(reference));
    if (capability === "query") return "";
    const resolve =
      capability === "token"
        ? "_cad_basic_reference_token(ctx, data, ref_kind, component, occurrence)"
        : capability === "root"
          ? "_cad_basic_reference_root(ctx)"
          : capability === "origin"
            ? "ctx.proxy(_cad_cast('adsk.core.Base', getattr(component, _CAD_ORIGINS[_cad_cast('str', data['name'])])), occurrence)"
            : "_cad_basic_reference_name(_cad_cast('CadContextNameInterface', ctx), data, ref_kind, component, occurrence, ctx.resolve)";
    return [
      `    if ref == json.loads(${literal}):`,
      "        data, ref_kind, component, occurrence = _cad_basic_reference_input(_cad_cast('CadContextScopeInterface', ctx), ref, kind)",
      `        entity = ${resolve}`,
      "        if ref_kind and _cad_kind(entity) != ref_kind:",
      "            raise ValueError('Expected %s, got %s' % (ref_kind, _cad_kind(entity)))",
      "        return entity",
    ].join("\n");
  });
  const queryBranch = queryMode
    ? [
        "    if isinstance(ref, dict) and 'query' in ref:",
        "        return _appearance_assign_query_resolver(ctx, _cad_cast('JsonObject', ref), kind)",
      ].join("\n")
    : "";
  return [
    'def _appearance_assign_basic_resolver(ctx: "CadContext", ref: object, kind: str | None = None) -> "CadEntity":',
    ...(queryBranch ? [queryBranch] : []),
    ...branches.filter(Boolean),
    "    raise ValueError('Reference changed after appearance.assign planning')",
    "",
  ].join("\n");
};

const referenceQueryEntries = (
  input: CadMethodBuildInput,
  aliases: CadAliasSnapshot = {}
): readonly QueryEntry[] => {
  const { refs } = readInput(input.data);
  const entries = new Map<string, JsonValue>();
  for (const ref of refs) {
    const expectedKind =
      isRecord(ref) && typeof ref["kind"] === "string"
        ? ref["kind"]
        : undefined;
    const discovery = discoverCadReferenceObservations(
      ref,
      aliases,
      expectedKind
    );
    for (const query of discovery.queries) {
      if (!isRecord(query))
        throw new Error(
          "appearance.assign cannot establish an exact payload for an invalid reference query"
        );
      const key = JSON.stringify(query);
      if (key !== undefined && !entries.has(key)) entries.set(key, query);
    }
  }
  return [...entries.values()].map((query, suffix) => ({
    query,
    plan: cadReferenceQueryPlan(query),
    suffix,
  }));
};

const querySource = (entry: QueryEntry): string => {
  if (entry.plan.componentSelection)
    throw new Error(
      "appearance.assign cannot yet establish an exact component-query payload"
    );
  return cadReferenceQueryResolverSource(entry.plan).replace(
    /\b(_reference_query_[A-Za-z0-9_]*_for_plan)\b/g,
    `$1_${entry.suffix}`
  );
};

const uniqueDefinitions = (
  definitions: readonly CadSourceDefinition[]
): readonly CadSourceDefinition[] => {
  const selected = new Map<string, CadSourceDefinition>();
  for (const definition of definitions) {
    const previous = selected.get(definition.symbol);
    if (previous && JSON.stringify(previous) !== JSON.stringify(definition))
      throw new Error(
        `Conflicting appearance.assign source: ${definition.symbol}`
      );
    selected.set(definition.symbol, definition);
  }
  return [...selected.values()];
};

const uniqueSources = (
  sources: readonly CadSourceReference[]
): readonly CadSourceReference[] => {
  const selected = new Map<string, CadSourceReference>();
  for (const source of sources) {
    const previous = selected.get(source.id);
    if (previous && JSON.stringify(previous) !== JSON.stringify(source))
      throw new Error(
        `Conflicting appearance.assign source reference: ${source.id}`
      );
    selected.set(source.id, source);
  }
  return [...selected.values()];
};

const withoutContextClasses = (
  definitions: readonly CadSourceDefinition[]
): readonly CadSourceDefinition[] =>
  definitions.filter(
    ({ symbol }) => symbol !== "CadContext" && symbol !== "_CadQueryContext"
  );

const withoutContextClassSources = (
  sources: readonly CadSourceReference[]
): readonly CadSourceReference[] =>
  sources.filter(
    ({ symbol }) => symbol !== "CadContext" && symbol !== "_CadQueryContext"
  );

const aliasRoots = (aliases: CadAliasSnapshot): readonly string[] => {
  const values = Object.values(aliases);
  return [
    ...(values.some((value) => value !== null)
      ? ["_cad_alias_assert_current"]
      : []),
    ...(values.includes(null) ? ["_cad_alias_assert_absent"] : []),
  ];
};

const createMethod = (aliases: CadAliasSnapshot = {}): CadMethodModule => {
  const buildInputPlan = (input: CadMethodBuildInput) => {
    const options = readInput(input.data);
    const queries = referenceQueryEntries(input, aliases);
    const references = referenceClosure(input, aliases);
    const docPlan = documentPlan(input);
    const queryMode = queries.length > 0;
    const queryRoots = queries.flatMap(({ plan }) => plan.roots);
    const queryNeedsProxy = queries.some(({ plan }) =>
      plan.definitions.some(({ symbol }) => symbol === "_cad_context_proxy")
    );
    const capabilities = new Set(references.map(resolverCapability));
    const contextMembers = new Set(["ref", "resolve"]);
    if (capabilities.has("name")) contextMembers.add("entities");
    if (capabilities.has("origin")) contextMembers.add("proxy");
    if (queryRoots.includes("_cad_context_scope")) contextMembers.add("_scope");
    if (queryRoots.includes("_cad_context_entities"))
      contextMembers.add("entities");
    if (queryNeedsProxy) contextMembers.add("proxy");
    if (queryRoots.includes("_reference_query_context_length"))
      contextMembers.add("length");
    if (queryRoots.includes("_reference_query_context_angle"))
      contextMembers.add("angle");
    if (queryRoots.includes("_reference_query_context_point"))
      contextMembers.add("point");
    const constructorBindings = {
      ...(Object.keys(aliases).length ? {} : { basic_reference_aliases: null }),
      track_profile_selections: null,
    };
    const contextPlan = cadEntityContextMethodProjection(
      [...contextMembers],
      constructorBindings
    );
    const targetRoot = options.hasIncludeChildren
      ? options.includeChildren
        ? "_appearance_assign_targets_children_component"
        : "_appearance_assign_targets_direct_component"
      : "_appearance_assign_targets_direct";
    const styleRoot = options.hasLibrary
      ? "_appearance_assign_library_style"
      : "_appearance_assign_local_style";
    const copyRoot = options.hasLibrary
      ? "_appearance_assign_library_copy"
      : "_appearance_assign_local_copy";
    const definitions = uniqueDefinitions([
      ...cadDocumentPinDefinitions,
      ...contextPlan.definitions,
      ...withoutContextClasses(cadEntityContextDefinitions),
      ...(queryMode ? [...cadEntityQueryDefinitions] : []),
      ...cadEntityAliasDefinitions,
      ...assignDefinitions,
      ...queries.flatMap(({ plan }) => withoutContextClasses(plan.definitions)),
    ]);
    const sources = uniqueSources([
      ...cadDocumentPinSources,
      ...contextPlan.sources,
      ...withoutContextClassSources(cadEntityContextSources),
      ...(queryMode ? [...cadEntityQuerySources] : []),
      ...cadEntityAliasSources,
      ...assignSources,
      ...queries.flatMap(({ plan }) =>
        withoutContextClassSources(plan.sources)
      ),
    ]);
    const roots = [
      "appearance_assign",
      ...contextPlan.roots,
      "_appearance_assign_reference",
      targetRoot,
      styleRoot,
      copyRoot,
      ...resolverRoots(references),
      "_cad_document_design",
      ...docPlan.roots,
      ...aliasRoots(aliases),
      ...queryRoots,
    ];
    const pinLiteral = JSON.stringify(input.document);
    if (!pinLiteral)
      throw new Error("appearance.assign requires an exact document pin");
    const documentType =
      input.document.version !== undefined && input.document.version !== null
        ? "_CadPinVersionDocument"
        : input.document.fileId !== undefined && input.document.fileId !== null
          ? "_CadPinFileIdDocument"
          : "_CadPinDocument";
    const selectionLines = docPlan.selectionLines({
      app: docPlan.conditions.documentPinNarrowNameCID
        ? "app"
        : `_cad_document_cast("_CadPinApplication[${documentType}]", app)`,
      pin: docPlan.conditions.documentPinNarrowNameCID ? pinLiteral : "pin",
    });
    const generatedQueries = queries.map(querySource).join("\n");
    const dispatcher =
      queryMode && queries.length
        ? [
            'def _appearance_assign_query_resolver(ctx: object, ref: "JsonObject", kind: str | None = None) -> "adsk.core.Base":',
            "    query = ref.get('query')",
            "    if isinstance(query, dict) and 'expect' not in query and query.get('unique') is not True:",
            "        query = {**query, 'expect': 1}",
            ...queries
              .map(({ query }) => {
                const normalized = isRecord(query)
                  ? {
                      ...query,
                      ...(!Object.hasOwn(query, "expect") &&
                      query["unique"] !== true
                        ? { expect: 1 }
                        : {}),
                    }
                  : query;
                return `    if query == json.loads(${JSON.stringify(JSON.stringify(normalized))}):`;
              })
              .flatMap((line, index) => [
                line,
                `        return _reference_query_resolve_for_plan_${queries[index]!.suffix}(ctx, ref, kind)`,
              ]),
            "    raise ValueError('Reference query changed after appearance.assign planning')",
            "",
          ].join("\n")
        : "";
    const documentData = JSON.stringify(input.data);
    const aliasLiteral = JSON.stringify(aliases);
    const aliasGuards = cadAliasObservationGuardLines(aliases);
    const aliasArgument = Object.keys(aliases).length
      ? `json.loads(${JSON.stringify(aliasLiteral)})`
      : undefined;
    const contextArguments = [
      "doc",
      "design",
      "_appearance_assign_basic_resolver",
      "_appearance_assign_reference",
      ...(aliasArgument ? [aliasArgument] : []),
      "True",
    ];
    const wrapper = [
      "import adsk.core",
      generatedQueries,
      dispatcher,
      resolverSource(references, queryMode),
      "app = adsk.core.Application.get()",
      ...(docPlan.conditions.documentPinNarrowNameCID
        ? []
        : [`pin: dict[str, object] = ${pinLiteral}`]),
      ...selectionLines,
      'doc = _cad_cast("adsk.core.Document", doc)',
      "design = _cad_document_design(doc)",
      queryMode
        ? contextPlan.roots[0] === "_CadQueryContext"
          ? "ctx = _CadQueryContext(doc, design, _appearance_assign_query_resolver, _appearance_assign_basic_resolver)"
          : `ctx = CadContext(${contextArguments.join(", ")})`
        : `ctx = CadContext(${contextArguments.join(", ")})`,
      ...(queryNeedsProxy ? ['setattr(ctx, "_proxy", ctx.proxy)'] : []),
      ...aliasGuards,
      `_appearance_assign_data = _cad_cast("JsonObject", json.loads(${JSON.stringify(documentData)}))`,
      "selected = [ctx.resolve(ref) for ref in _cad_cast('list[object]', _appearance_assign_data['refs'])]",
      `entities, mappings = ${targetRoot}(ctx, selected)`,
      options.hasLibrary
        ? `item, resolution = _appearance_assign_library_style(app, ctx, _cad_cast('str', _appearance_assign_data['id']), ${JSON.stringify(options.library)})`
        : "item, resolution = _appearance_assign_local_style(ctx, _cad_cast('str', _appearance_assign_data['id']))",
      `result = appearance_assign(ctx, entities, mappings, item, resolution, ${copyRoot}, _cad_cast('str', _appearance_assign_data['id']), ${options.includeChildren ? "True" : "False"}, ${options.hasLibrary ? JSON.stringify(options.library) : "None"})`,
      ...aliasGuards,
      "ctx.assert_identity()",
      "print(json.dumps(result, allow_nan=False))",
      "",
    ].join("\n");
    return {
      roots: [...new Set(roots)],
      definitions,
      sources,
      queries,
      wrapper,
      queryMode,
      documentConditions: docPlan.conditions,
      contextTypeCheckSources: contextPlan.typeCheckSources,
    };
  };

  return {
    operation: "appearance.assign",
    resultMode: "none",
    activateDocument: false,
    documentBinding: "__swarm_document__",
    roots: (input) => buildInputPlan(input).roots,
    conditions: (input) => buildInputPlan(input).documentConditions,
    definitions: [],
    sources: [],
    selectSourcePlan: (input) => {
      const plan = buildInputPlan(input);
      return { definitions: plan.definitions, sources: plan.sources };
    },
    typingSources: (input) => {
      const plan = buildInputPlan(input);
      return uniqueSources([
        ...cadDocumentPinTypingSources,
        ...cadDocumentTypingSources.filter(({ symbol }) =>
          ["_CAD_FUSION", "Callable", "_CadProducts"].includes(symbol)
        ),
        ...plan.contextTypeCheckSources,
        {
          id: "appearance.assign.type.style",
          filename,
          symbol: "_AppearanceAssignStyle",
          guard: "_APPEARANCE_ASSIGN_TYPE_CHECKING",
          typeOnly: true,
        },
        ...plan.queries.flatMap(({ plan: query }) => query.typingSources),
      ]);
    },
    buildWrapper: (input) => buildInputPlan(input).wrapper,
  };
};

const referenceForObservation = (input: CadObservedRoot): JsonValue => {
  const data = input.input.data;
  return isRecord(data) && Array.isArray(data["refs"])
    ? (data["refs"] as JsonValue)
    : null;
};

const observationPreparation = (
  sourceRoot: string,
  build: CadObservedBuildFence
): CadObservedAliasPreparation => {
  const observation = createCadAliasObservationPreparer({ sourceRoot });
  return {
    build,
    reference: referenceForObservation,
    observation,
    execution: (root, aliases, _queries, index) => {
      const method = createMethod(aliases);
      const runtime = createCadRuntime({
        sourceRoot,
        methods: [method],
        detachTypeCheckSources: true,
      });
      return runtime.prepare({
        operation: root.input.operation,
        data: root.input.data,
        document: root.input.document,
        requestId: cadObservedChildRequestId(root, index),
        ...(root.input.timeoutMs === undefined
          ? {}
          : { timeoutMs: root.input.timeoutMs }),
      });
    },
  };
};

export const cadMethod: CadMethodModule = {
  ...createMethod(),
  createObservedPlanner: ({ sourceRoot, build }) =>
    createCadObservedAliasPlanner(observationPreparation(sourceRoot, build)),
};
