import type { JsonValue } from "../../contracts";
import {
  cadAliasObservationGuardLines,
  createCadAliasObservationPreparer,
} from "../alias-observation-preparer";
import { createCadRuntime } from "../compiler";
import { cadObservedChildRequestId } from "../observed-advance";
import type { CadObservedPlanner, CadObservedRoot } from "../observed-advance";
import { reduceCadObservedAliasBatchPrefix } from "../observed-alias-prefix";
import type { CadAliasSnapshot } from "../routing/alias-observations";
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
  cadEntityContextDefinitions,
  cadEntityContextMethodProjection,
  cadEntityContextSources,
} from "./shared/entity-context";
import {
  cadObservedReferenceQueryPlans,
  cadReferenceQueryResolverSource,
} from "./shared/reference-query-plan";
import type { CadReferenceQueryPlan } from "./shared/reference-query-plan";

const filename = "src/cad/methods/explode-plan.py";

const contextPlanFor = (aliases: CadAliasSnapshot, queryReferences = false) =>
  cadEntityContextMethodProjection(["resolve", "ref", "length"], {
    track_profile_selections: null,
    ...(queryReferences ? {} : { track_reference_scope: null }),
    ...(Object.keys(aliases).length === 0
      ? { basic_reference_aliases: null }
      : {}),
  });

const explodeDefinitions: readonly CadSourceDefinition[] = [
  {
    symbol: "_explode_number",
    sourceId: "explode.plan.number",
    dependencies: [{ symbol: "_explode_math" }],
  },
  {
    symbol: "_explode_seconds",
    sourceId: "explode.plan.seconds",
    dependencies: [{ symbol: "_explode_number" }],
  },
  {
    symbol: "_explode_direction",
    sourceId: "explode.plan.direction",
    dependencies: [{ symbol: "_explode_math" }],
  },
  {
    symbol: "_explode_ease",
    sourceId: "explode.plan.ease",
    dependencies: [{ symbol: "_EXPLODE_EASINGS" }],
  },
  {
    symbol: "_explode_version",
    sourceId: "explode.plan.version",
    dependencies: [],
  },
  {
    symbol: "_explode_ref_key",
    sourceId: "explode.plan.ref-key",
    dependencies: [],
  },
  {
    symbol: "_explode_origin",
    sourceId: "explode.plan.origin",
    dependencies: [],
  },
  {
    symbol: "_explode_specs",
    sourceId: "explode.plan.specs",
    dependencies: [
      { symbol: "_explode_direction" },
      { symbol: "_explode_origin" },
      { symbol: "_explode_ref_key" },
    ],
  },
  {
    symbol: "_explode_plan_model",
    sourceId: "explode.plan.model",
    dependencies: [
      { symbol: "_EXPLODE_EASINGS" },
      { symbol: "_explode_ease" },
      { symbol: "_explode_math" },
      { symbol: "_explode_ref_key" },
      { symbol: "_explode_seconds" },
      { symbol: "_explode_specs" },
    ],
  },
  {
    symbol: "explode_plan",
    sourceId: "explode.plan.handler",
    dependencies: [
      { symbol: "_EXPLODE_LIMITS" },
      { symbol: "_explode_occurrence_reference" },
      { symbol: "_explode_plan_model" },
      { symbol: "_explode_version" },
    ],
  },
  {
    symbol: "_EXPLODE_EASINGS",
    sourceId: "explode.plan.easings",
    dependencies: [],
  },
  {
    symbol: "_EXPLODE_LIMITS",
    sourceId: "explode.plan.limits",
    dependencies: [],
  },
  {
    symbol: "_explode_math",
    sourceId: "explode.plan.math",
    dependencies: [],
  },
  {
    symbol: "_explode_json",
    sourceId: "explode.plan.json",
    dependencies: [],
  },
  {
    symbol: "_explode_occurrence_reference",
    sourceId: "explode.plan.occurrence-reference",
    dependencies: [{ symbol: "_cad_cast" }],
  },
  {
    symbol: "_explode_resolve_token",
    sourceId: "explode.plan.resolve-token",
    dependencies: [{ symbol: "_cad_cast" }],
  },
  {
    symbol: "_explode_resolve_token_path",
    sourceId: "explode.plan.resolve-token-path",
    dependencies: [{ symbol: "_cad_cast" }],
  },
  {
    symbol: "_explode_resolve_token_component",
    sourceId: "explode.plan.resolve-token-component",
    dependencies: [{ symbol: "_cad_cast" }],
  },
  {
    symbol: "_explode_resolve_token_path_component",
    sourceId: "explode.plan.resolve-token-path-component",
    dependencies: [{ symbol: "_cad_cast" }],
  },
  {
    symbol: "_explode_occurrence_name_candidates",
    sourceId: "explode.plan.occurrence-name-candidates",
    dependencies: [{ symbol: "_cad_cast" }],
  },
  {
    symbol: "_explode_resolve_name_absent",
    sourceId: "explode.plan.resolve-name-absent",
    dependencies: [
      { symbol: "_cad_alias_assert_absent" },
      { symbol: "_explode_occurrence_name_candidates" },
    ],
  },
  {
    symbol: "_explode_resolve_name_present",
    sourceId: "explode.plan.resolve-name-present",
    dependencies: [
      { symbol: "_cad_alias_assert_current" },
      { symbol: "_explode_json" },
      { symbol: "_explode_occurrence_name_candidates" },
    ],
  },
  {
    symbol: "_explode_resolve_unplanned",
    sourceId: "explode.plan.resolve-unplanned",
    dependencies: [],
  },
  {
    symbol: "_ExplodeQueryContext",
    sourceId: "explode.plan.query-context",
    dependencies: [{ symbol: "_CadQueryContext" }, { symbol: "_cad_cast" }],
  },
  {
    symbol: "_cad_cast",
    sourceId: "shared.entity-context._cad_cast",
    dependencies: [],
  },
];

const explodeSources: readonly CadSourceReference[] = [
  {
    id: "explode.plan.number",
    filename,
    symbol: "_explode_number",
  },
  {
    id: "explode.plan.seconds",
    filename,
    symbol: "_explode_seconds",
  },
  {
    id: "explode.plan.direction",
    filename,
    symbol: "_explode_direction",
  },
  {
    id: "explode.plan.ease",
    filename,
    symbol: "_explode_ease",
  },
  {
    id: "explode.plan.version",
    filename,
    symbol: "_explode_version",
  },
  {
    id: "explode.plan.ref-key",
    filename,
    symbol: "_explode_ref_key",
  },
  {
    id: "explode.plan.origin",
    filename,
    symbol: "_explode_origin",
  },
  {
    id: "explode.plan.specs",
    filename,
    symbol: "_explode_specs",
  },
  {
    id: "explode.plan.model",
    filename,
    symbol: "_explode_plan_model",
  },
  {
    id: "explode.plan.handler",
    filename,
    symbol: "explode_plan",
  },
  {
    id: "explode.plan.easings",
    filename,
    symbol: "_EXPLODE_EASINGS",
  },
  {
    id: "explode.plan.limits",
    filename,
    symbol: "_EXPLODE_LIMITS",
  },
  {
    id: "explode.plan.math",
    filename,
    symbol: "_explode_math",
    importName: "math",
  },
  {
    id: "explode.plan.json",
    filename,
    symbol: "_explode_json",
    importName: "json",
  },
  {
    id: "explode.plan.occurrence-reference",
    filename,
    symbol: "_explode_occurrence_reference",
  },
  {
    id: "explode.plan.resolve-token",
    filename,
    symbol: "_explode_resolve_token",
  },
  {
    id: "explode.plan.resolve-token-path",
    filename,
    symbol: "_explode_resolve_token_path",
  },
  {
    id: "explode.plan.resolve-token-component",
    filename,
    symbol: "_explode_resolve_token_component",
  },
  {
    id: "explode.plan.resolve-token-path-component",
    filename,
    symbol: "_explode_resolve_token_path_component",
  },
  {
    id: "explode.plan.occurrence-name-candidates",
    filename,
    symbol: "_explode_occurrence_name_candidates",
  },
  {
    id: "explode.plan.resolve-name-absent",
    filename,
    symbol: "_explode_resolve_name_absent",
  },
  {
    id: "explode.plan.resolve-name-present",
    filename,
    symbol: "_explode_resolve_name_present",
  },
  {
    id: "explode.plan.resolve-unplanned",
    filename,
    symbol: "_explode_resolve_unplanned",
  },
  {
    id: "explode.plan.query-context",
    filename,
    symbol: "_ExplodeQueryContext",
    members: ["resolve"],
  },
];

const uniqueDefinitions = (
  ...groups: readonly (readonly CadSourceDefinition[])[]
): readonly CadSourceDefinition[] => {
  const selected = new Map<string, CadSourceDefinition>();
  for (const definition of groups.flat())
    if (!selected.has(definition.symbol))
      selected.set(definition.symbol, definition);
  return [...selected.values()];
};

const uniqueSources = (
  ...groups: readonly (readonly CadSourceReference[])[]
): readonly CadSourceReference[] => {
  const selected = new Map<string, CadSourceReference>();
  for (const source of groups.flat())
    if (!selected.has(source.id)) selected.set(source.id, source);
  return [...selected.values()];
};

const record = (
  value: JsonValue
): value is { readonly [key: string]: JsonValue } =>
  value !== null && typeof value === "object" && !Array.isArray(value);

const pythonAliasMap = (aliases: CadAliasSnapshot): string =>
  `{${Object.entries(aliases)
    .map(
      ([name, value]) =>
        `${JSON.stringify(name)}: ${value === null ? "None" : JSON.stringify(value)}`
    )
    .join(", ")}}`;

const referenceSlots = (data: JsonValue) => {
  if (!record(data)) return [];
  const slots: {
    readonly reference: JsonValue;
    readonly expectedKind: string;
  }[] = [];
  const occurrences = data["occurrences"];
  if (Array.isArray(occurrences))
    for (const occurrence of occurrences)
      if (record(occurrence) && occurrence["ref"] !== undefined)
        slots.push({
          reference: occurrence["ref"],
          expectedKind: "occurrence",
        });
  const disconnections = data["disconnections"];
  if (Array.isArray(disconnections))
    for (const disconnection of disconnections)
      if (record(disconnection))
        for (const field of ["from", "to"])
          if (disconnection[field] !== undefined)
            slots.push({
              reference: disconnection[field],
              expectedKind: "occurrence",
            });
  return slots;
};

type ExplodeTokenResolver =
  | "_explode_resolve_token"
  | "_explode_resolve_token_path"
  | "_explode_resolve_token_component"
  | "_explode_resolve_token_path_component";

type ExplodeNameResolver =
  "_explode_resolve_name_absent" | "_explode_resolve_name_present";

interface ExplodeReferenceProfile {
  readonly resolver: string;
  readonly roots: readonly string[];
  readonly resolverSource?: string;
  readonly queryPlan?: CadReferenceQueryPlan;
}

const referenceProfile = (
  data: JsonValue,
  aliases: CadAliasSnapshot,
  queryPlans: readonly CadReferenceQueryPlan[]
): ExplodeReferenceProfile => {
  const slots = referenceSlots(data);
  if (!slots.length)
    throw new Error("explode.plan requires at least one occurrence reference.");
  const tokenResolvers = new Set<ExplodeTokenResolver>();
  const nameResolvers = new Map<string, ExplodeNameResolver>();
  const activeAliases = new Set<string>();
  const visitedAliases = new Set<string>();
  let usesQuery = false;

  const addName = (name: string): void => {
    if (!name)
      throw new Error("explode.plan occurrence names must be nonempty text.");
    if (activeAliases.has(name))
      throw new Error("explode.plan contains a cyclic occurrence alias.");
    if (visitedAliases.has(name)) return;
    if (!Object.hasOwn(aliases, name))
      throw new Error(
        `explode.plan is missing the observed snapshot for occurrence name ${JSON.stringify(name)}.`
      );
    const snapshot = aliases[name];
    if (snapshot !== null && typeof snapshot !== "string")
      throw new Error("explode.plan observed an invalid occurrence alias.");
    const aliasResolver =
      snapshot === null
        ? "_explode_resolve_name_absent"
        : "_explode_resolve_name_present";
    nameResolvers.set(name, aliasResolver);
    if (snapshot !== null) {
      activeAliases.add(name);
      collectReference(JSON.parse(snapshot) as JsonValue);
      activeAliases.delete(name);
    }
    visitedAliases.add(name);
  };

  const collectReference = (reference: JsonValue): void => {
    if (typeof reference === "string") {
      addName(reference);
      return;
    }
    if (!record(reference))
      throw new Error(
        "explode.plan references must be occurrence objects or names."
      );
    if (reference["kind"] !== undefined && reference["kind"] !== "occurrence")
      throw new Error("explode.plan reference kind must be occurrence.");

    if (Object.hasOwn(reference, "query")) {
      if (
        Object.keys(reference).some((key) => key !== "kind" && key !== "query")
      )
        throw new Error(
          "explode.plan query references cannot combine with other qualifiers."
        );
      usesQuery = true;
      return;
    }

    if (Object.hasOwn(reference, "token")) {
      const token = reference["token"];
      if (typeof token !== "string" || !token)
        throw new Error("Occurrence reference requires a nonempty token.");
      if (
        reference["name"] !== undefined &&
        (typeof reference["name"] !== "string" || !reference["name"])
      )
        throw new Error("Occurrence reference name must be nonempty text.");
      if (
        Object.keys(reference).some(
          (key) => !["token", "kind", "name", "path", "component"].includes(key)
        )
      )
        throw new Error(
          "Occurrence token reference has unsupported qualifiers."
        );
      const occurrencePath = reference["path"];
      const componentReference = reference["component"];
      if (
        occurrencePath !== undefined &&
        (typeof occurrencePath !== "string" || !occurrencePath)
      )
        throw new Error("Occurrence path must be nonempty text.");
      if (
        componentReference !== undefined &&
        (!record(componentReference) ||
          componentReference["kind"] !== "component" ||
          typeof componentReference["token"] !== "string" ||
          !componentReference["token"] ||
          (componentReference["name"] !== undefined &&
            (typeof componentReference["name"] !== "string" ||
              !componentReference["name"])) ||
          Object.keys(componentReference).some(
            (key) => !["kind", "token", "name"].includes(key)
          ))
      )
        throw new Error(
          "explode.plan requires component-qualified refs to include a component token."
        );
      tokenResolvers.add(
        occurrencePath !== undefined
          ? componentReference !== undefined
            ? "_explode_resolve_token_path_component"
            : "_explode_resolve_token_path"
          : componentReference !== undefined
            ? "_explode_resolve_token_component"
            : "_explode_resolve_token"
      );
      return;
    }

    const name = reference["name"];
    if (typeof name !== "string" || !name)
      throw new Error(
        "explode.plan references must contain an occurrence token or name."
      );
    if (Object.keys(reference).some((key) => !["kind", "name"].includes(key)))
      throw new Error(
        "explode.plan named occurrence references cannot include scope qualifiers."
      );
    addName(name);
  };

  for (const { reference } of slots) collectReference(reference);

  const uniqueQueryPlans = new Map(
    queryPlans.map((plan) => [JSON.stringify(plan), plan])
  );
  if (usesQuery && uniqueQueryPlans.size === 0)
    throw new Error(
      "explode.plan query references require complete host-owned alias observations."
    );
  if (!usesQuery && uniqueQueryPlans.size > 0)
    throw new Error(
      "explode.plan received a query plan for an input without query references."
    );
  if (uniqueQueryPlans.size > 1)
    throw new Error(
      "explode.plan currently requires one exact query-reference capability profile."
    );
  const queryPlan = uniqueQueryPlans.values().next().value as
    CadReferenceQueryPlan | undefined;
  if (
    queryPlan !== undefined &&
    (queryPlan.queryKind !== "occurrence" ||
      queryPlan.requiresReferenceResolution ||
      queryPlan.componentSelection !== undefined)
  )
    throw new Error(
      "explode.plan query references require an occurrence query without nested reference resolution."
    );

  const resolverSymbols = [
    ...tokenResolvers,
    ...new Set(nameResolvers.values()),
  ];
  const needsDispatcher = resolverSymbols.length > 1 || nameResolvers.size > 1;
  if (!needsDispatcher) {
    return {
      resolver: resolverSymbols[0] ?? "_explode_resolve_unplanned",
      roots: [resolverSymbols[0] ?? "_explode_resolve_unplanned"],
      ...(queryPlan === undefined
        ? {}
        : {
            queryPlan,
            resolverSource: cadReferenceQueryResolverSource(queryPlan),
          }),
    };
  }

  const lines = [
    'def _explode_resolve_occurrence(ctx: "CadContext", ref: object, kind: str | None = None) -> "adsk.fusion.Occurrence":',
    "    if kind is not None and kind != 'occurrence':",
    "        raise ValueError('explode.plan references must be occurrences')",
    "    if isinstance(ref, str):",
    "        name = ref",
  ];
  for (const [index, [name, resolver]] of [...nameResolvers].entries())
    lines.push(
      `        ${index === 0 ? "if" : "elif"} name == ${JSON.stringify(name)}:`,
      `            return ${resolver}(ctx, ref, kind)`
    );
  lines.push(
    "        raise ValueError('Occurrence name was not part of its observed reference plan')"
  );
  lines.push(
    "    if not isinstance(ref, dict):",
    "        raise TypeError('Occurrence reference must be a name or reference object')",
    "    reference = _cad_cast('JsonObject', ref)",
    "    if 'token' in reference:"
  );
  for (const resolver of tokenResolvers) {
    const wantsPath = resolver.includes("_path");
    const wantsComponent = resolver.includes("_component");
    const condition = [
      wantsPath ? "'path' in reference" : "'path' not in reference",
      wantsComponent
        ? "'component' in reference"
        : "'component' not in reference",
    ].join(" and ");
    lines.push(
      `        if ${condition}:`,
      `            return ${resolver}(ctx, reference, kind)`
    );
  }
  lines.push(
    "        raise ValueError('Occurrence token qualifiers were not part of its observed reference plan')",
    "    if 'name' in reference:",
    "        name = reference['name']"
  );
  for (const [index, [name, resolver]] of [...nameResolvers].entries())
    lines.push(
      `        ${index === 0 ? "if" : "elif"} name == ${JSON.stringify(name)}:`,
      `            return ${resolver}(ctx, reference, kind)`
    );
  lines.push(
    "        raise ValueError('Occurrence name was not part of its observed reference plan')"
  );
  lines.push(
    "    raise ValueError('Occurrence reference was not part of its observed reference plan')"
  );
  return {
    resolver: "_explode_resolve_occurrence",
    roots: [...tokenResolvers, ...new Set(nameResolvers.values())],
    resolverSource: lines.join("\n") + "\n",
    ...(queryPlan === undefined
      ? {}
      : {
          queryPlan,
          resolverSource:
            lines.join("\n") +
            "\n" +
            cadReferenceQueryResolverSource(queryPlan),
        }),
  };
};

const documentPlan = (document: CadMethodBuildInput["document"]) => {
  if (!document.creationId?.trim())
    throw new Error("explode.plan requires a creationId-pinned document.");
  return cadDocumentPinPlan(document, {
    narrowNameCID: true,
    knownPinDictionary: true,
  });
};

const methodFor = (
  aliases: CadAliasSnapshot,
  queryPlans: readonly CadReferenceQueryPlan[] = []
): CadMethodModule => {
  const contextPlan = contextPlanFor(aliases, queryPlans.length > 0);
  return {
    operation: "explode.plan",
    resultMode: "none",
    activateDocument: false,
    documentBinding: "__swarm_document__",
    roots: (input) => {
      const pin = documentPlan(input.document);
      const reference = referenceProfile(input.data, aliases, queryPlans);
      const aliasValues = Object.values(aliases);
      return [
        "explode_plan",
        "_cad_document_design",
        "_explode_json",
        ...reference.roots,
        ...(reference.queryPlan?.roots ?? []),
        ...(reference.queryPlan ? ["_ExplodeQueryContext"] : []),
        ...contextPlan.roots,
        ...pin.roots,
        ...(aliasValues.some((value) => value !== null)
          ? ["_cad_alias_assert_current"]
          : []),
        ...(aliasValues.includes(null) ? ["_cad_alias_assert_absent"] : []),
      ];
    },
    conditions: (input) => documentPlan(input.document).conditions,
    definitions: uniqueDefinitions(
      cadDocumentPinDefinitions,
      contextPlan.definitions,
      cadEntityContextDefinitions,
      explodeDefinitions,
      ...queryPlans.map(({ definitions }) => definitions)
    ),
    sources: uniqueSources(
      cadDocumentPinSources,
      contextPlan.sources,
      cadEntityContextSources,
      explodeSources,
      ...queryPlans.map(({ sources }) => sources)
    ),
    typeCheckSources: uniqueSources(
      cadDocumentPinTypingSources,
      cadDocumentTypingSources.filter(({ symbol }) =>
        ["_CAD_FUSION", "Callable", "_CadProducts"].includes(symbol)
      ),
      contextPlan.typeCheckSources,
      ...queryPlans.map(({ typingSources }) => typingSources)
    ),
    buildWrapper: ({ data, document }: CadMethodBuildInput) => {
      const pin = documentPlan(document);
      const reference = referenceProfile(data, aliases, queryPlans);
      const selectionLines = pin.selectionLines({
        app: "app",
        pin: JSON.stringify(document),
      });
      const aliasLiteral = pythonAliasMap(aliases);
      const aliasArgument =
        Object.keys(aliases).length > 0 ? `, ${aliasLiteral}` : "";
      const contextName = reference.queryPlan
        ? "_ExplodeQueryContext"
        : "_CadQueryContext";
      const queryResolverSetup = reference.queryPlan
        ? [
            "setattr(ctx, '_explode_query_resolver', _reference_query_resolve_for_plan)",
          ]
        : [];
      return [
        "import adsk.core",
        "app = adsk.core.Application.get()",
        ...selectionLines,
        'doc = _cad_document_cast("adsk.core.Document", doc)',
        "design = _cad_document_design(doc)",
        ...(reference.resolverSource
          ? [reference.resolverSource.trimEnd()]
          : []),
        `ctx = ${contextName}(doc, design, ${reference.resolver}, _explode_occurrence_reference${aliasArgument})`,
        ...queryResolverSetup,
        "ctx.assert_identity()",
        ...cadAliasObservationGuardLines(aliases),
        `data: "JsonObject" = ${JSON.stringify(data)}`,
        "result = explode_plan(ctx, data)",
        "print(_explode_json.dumps(result, allow_nan=False))",
        "",
      ].join("\n");
    },
  };
};

const cadMethod: CadMethodModule = {
  ...methodFor(Object.freeze({})),
  createObservedPlanner: ({ sourceRoot, build }): CadObservedPlanner => {
    const observation = createCadAliasObservationPreparer({ sourceRoot });
    const planner: CadObservedPlanner = {
      currentBuildId: () => build.currentBuildId(),
      withBuild: (expected, admit) => build.withBuild(expected, admit),
      next: (root: CadObservedRoot, observations) => {
        if (root.input.operation !== "explode.plan")
          throw new Error(
            "Observed input is not the catalog explode.plan operation."
          );
        if (!root.input.document.creationId?.trim())
          throw new Error(
            "explode.plan requires a creationId-pinned document."
          );
        const prefix = reduceCadObservedAliasBatchPrefix(
          referenceSlots(root.input.data),
          root.input.document,
          observations
        );
        if (prefix.kind === "observe")
          return {
            kind: "observe",
            prepared: observation(
              root,
              prefix.names,
              prefix.snapshot,
              prefix.consumed
            ),
          };
        if (prefix.consumed !== observations.length)
          throw new Error(
            "explode.plan received an unexpected observed suffix."
          );
        const queryPlans = referenceSlots(root.input.data).flatMap(
          ({ reference, expectedKind }) =>
            cadObservedReferenceQueryPlans(
              reference,
              prefix.snapshot,
              expectedKind
            )
        );
        if (queryPlans.length !== prefix.queries.length)
          throw new Error(
            "explode.plan observed query count changed during exact payload planning."
          );

        const runtime = createCadRuntime({
          sourceRoot,
          methods: [methodFor(prefix.snapshot, queryPlans)],
          detachTypeCheckSources: true,
        });
        const prepared = runtime.prepare({
          operation: root.input.operation,
          data: root.input.data,
          document: root.input.document,
          requestId: cadObservedChildRequestId(root, prefix.consumed),
          ...(root.input.timeoutMs === undefined
            ? {}
            : { timeoutMs: root.input.timeoutMs }),
        });
        if (prepared.typeCheckPrelude === undefined)
          throw new Error(
            "explode.plan requires host-owned Python type admission."
          );
        return {
          kind: "execute",
          prepared: {
            request: prepared.request,
            sourceHash: prepared.sourceHash,
            typeCheckPrelude: prepared.typeCheckPrelude,
          },
        };
      },
    };
    return planner;
  },
};

export { cadMethod };
