import type { JsonValue } from "../../contracts";
import {
  cadObservedBasicReferenceSourcePlan,
  type CadBasicReferenceContextProjector,
  type CadBasicReferenceSourcePlan,
} from "../basic-reference-plan";
import {
  cadAliasObservationGuardLines,
  createCadAliasObservationPreparer,
} from "../alias-observation-preparer";
import { createCadRuntime } from "../compiler";
import { cadObservedChildRequestId } from "../observed-advance";
import type { CadObservedPlanner, CadObservedRoot } from "../observed-advance";
import { reduceCadObservedAliasBatchPrefix } from "../observed-alias-prefix";
import type { CadAliasSnapshot } from "../routing/alias-observations";
import { cadObservedReferenceQueryComposition } from "./shared/reference-query-composer";
import type { CadReferenceQueryComposition } from "./shared/reference-query-composer";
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
import { cadReferenceQueryLiteral } from "./shared/reference-query-plan";

const filename = "src/cad/methods/explode-plan.py";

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

const referenceProfile = (
  data: JsonValue,
  aliases: CadAliasSnapshot,
  queryReferences = false,
  queryContextScope = false
): CadBasicReferenceSourcePlan => {
  const slots = referenceSlots(data);
  if (!slots.length)
    throw new Error("explode.plan requires at least one occurrence reference.");
  const projectContext: CadBasicReferenceContextProjector = (
    members,
    constructorBindings
  ) => {
    const effectiveBindings = queryReferences
      ? Object.fromEntries(
          Object.entries(constructorBindings ?? {}).filter(
            ([parameter]) => parameter !== "track_reference_scope"
          )
        )
      : constructorBindings;
    return cadEntityContextMethodProjection(
      [
        ...new Set([
          ...members,
          "ref",
          "length",
          ...(queryContextScope ? ["_scope"] : []),
        ]),
      ],
      effectiveBindings
    );
  };
  return cadObservedBasicReferenceSourcePlan(
    slots.map(({ reference }) => reference),
    aliases,
    projectContext,
    "occurrence"
  );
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
  queryComposition?: CadReferenceQueryComposition
): CadMethodModule => {
  const queryContextScope = Boolean(
    queryComposition?.roots.some((symbol) =>
      [
        "_reference_query_scope",
        "_reference_query_scope_body",
        "_reference_query_scope_feature",
        "_entity_frame_target",
      ].includes(symbol)
    )
  );
  return {
    operation: "explode.plan",
    resultMode: "none",
    activateDocument: false,
    documentBinding: "__swarm_document__",
    roots: (input) => {
      const pin = documentPlan(input.document);
      const reference = referenceProfile(
        input.data,
        aliases,
        queryComposition !== undefined,
        queryContextScope
      );
      const aliasValues = Object.values(aliases);
      return [
        "explode_plan",
        "_cad_document_design",
        "_explode_json",
        ...reference.roots,
        ...(queryComposition?.roots ?? []),
        ...(queryComposition ? ["_ExplodeQueryContext"] : []),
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
      cadEntityContextDefinitions,
      explodeDefinitions,
      queryComposition?.definitions ?? []
    ),
    sources: uniqueSources(
      cadDocumentPinSources,
      cadEntityContextSources,
      explodeSources,
      queryComposition?.sources ?? []
    ),
    selectSourcePlan: (input) => {
      const reference = referenceProfile(
        input.data,
        aliases,
        queryComposition !== undefined,
        queryContextScope
      );
      return {
        definitions: uniqueDefinitions(
          cadDocumentPinDefinitions,
          reference.definitions,
          explodeDefinitions,
          queryComposition?.definitions ?? []
        ),
        sources: uniqueSources(
          cadDocumentPinSources,
          reference.sources,
          explodeSources,
          queryComposition?.sources ?? []
        ),
      };
    },
    typeCheckSources: (input) =>
      uniqueSources(
        cadDocumentPinTypingSources,
        cadDocumentTypingSources.filter(({ symbol }) =>
          ["_CAD_FUSION", "Callable", "_CadProducts"].includes(symbol)
        ),
        referenceProfile(
          input.data,
          aliases,
          queryComposition !== undefined,
          queryContextScope
        ).typeCheckSources,
        queryComposition?.typingSources ?? []
      ),
    buildWrapper: ({ data, document }: CadMethodBuildInput) => {
      const pin = documentPlan(document);
      const reference = referenceProfile(
        data,
        aliases,
        queryComposition !== undefined,
        queryContextScope
      );
      const selectionLines = pin.selectionLines({
        app: "app",
        pin: JSON.stringify(document),
      });
      const aliasLiteral = pythonAliasMap(aliases);
      const aliasArgument =
        Object.keys(aliases).length > 0 ? `, ${aliasLiteral}` : "";
      const contextName = queryComposition
        ? "_ExplodeQueryContext"
        : "_CadQueryContext";
      const queryResolverSetup = queryComposition
        ? [
            "setattr(ctx, '_explode_query_resolver', _reference_query_resolve_composed)",
          ]
        : [];
      return [
        "import adsk.core",
        "app = adsk.core.Application.get()",
        ...selectionLines,
        'doc = _cad_document_cast("adsk.core.Document", doc)',
        "design = _cad_document_design(doc)",
        reference.resolverSource.trimEnd(),
        ...(queryComposition
          ? [queryComposition.resolverSource.trimEnd()]
          : []),
        `ctx = ${contextName}(doc, design, _cad_basic_reference_resolver, _explode_occurrence_reference${aliasArgument})`,
        ...queryResolverSetup,
        "ctx.assert_identity()",
        ...cadAliasObservationGuardLines(aliases),
        `data: "JsonObject" = ${cadReferenceQueryLiteral(data)}`,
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
        const queryComposition =
          prefix.queries.length > 0
            ? cadObservedReferenceQueryComposition(
                referenceSlots(root.input.data),
                prefix.snapshot
              )
            : undefined;

        const runtime = createCadRuntime({
          sourceRoot,
          methods: [methodFor(prefix.snapshot, queryComposition)],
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
