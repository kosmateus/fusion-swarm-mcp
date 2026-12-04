import type { JsonValue } from "../../contracts";
import { createCadRuntime } from "../compiler";
import { cadObservedBasicReferenceSourcePlan } from "../basic-reference-plan";
import type { CadBasicReferenceSourcePlan } from "../basic-reference-plan";
import { createCadObservedAliasPlanner } from "../observed-alias-planner";
import { createCadAliasObservationPreparer } from "../alias-observation-preparer";
import type { CadObservedAliasPreparation } from "../observed-alias-planner";
import type { CadObservedBuildFence } from "../observed-build";
import type { CadObservedRoot } from "../observed-advance";
import { cadObservedChildRequestId } from "../observed-advance";
import { planPayloadDependencies } from "../source-registry";
import type {
  CadSourceDefinition,
  CadSourceReference,
  CadMethodBuildInput,
  CadMethodModule,
  CadOperationInput,
} from "../types";
import type { CadAliasSnapshot } from "../routing/alias-observations";
import {
  cadDocumentPinDefinitions,
  cadDocumentPinPlan,
  cadDocumentPinSources,
  cadDocumentPinTypingSources,
  cadDocumentTypingSources,
} from "./shared/document";
import {
  cadEntityContextDefinitions,
  cadEntityContextSources,
  cadEntityContextMethodProjection,
  cadEntityContextTypingSources,
} from "./shared/entity-context";
import {
  cadRootExpressionContextProjector,
  cadRootExpressionReferencePlan,
} from "./shared/root-expression-facet";
import type { CadRootExpressionContextProjector } from "./shared/root-expression-facet";
import { cadDatumPlaneOffsetKnownKindSourcePlan } from "./shared/datum-plane-offset";
import {
  cadObservedReferenceQueryPlans,
  cadReferenceQueryResolverSource,
  type CadReferenceQueryPlan,
} from "./shared/reference-query-plan";

const filename = "src/cad/methods/section-view.py";
const datumPlaneFilename = "src/cad/methods/datum-plane.py";

type SectionViewMode = "create" | "show" | "hide" | "helper";

interface SectionViewInput {
  readonly mode: SectionViewMode;
  readonly data: { readonly [key: string]: JsonValue };
}

const isRecord = (
  data: JsonValue
): data is { readonly [key: string]: JsonValue } =>
  data !== null && typeof data === "object" && !Array.isArray(data);

const pythonList = (keys: readonly string[]): string =>
  `[${keys.map((key) => `'${key.replaceAll("'", "\\'")}'`).join(", ")}]`;

const fields = (
  data: { readonly [key: string]: JsonValue },
  required: readonly string[],
  optional: readonly string[] = []
): void => {
  const allowed = new Set([...required, ...optional]);
  const missing = required.filter((key) => !Object.hasOwn(data, key)).sort();
  const unsupported = Object.keys(data)
    .filter((key) => !allowed.has(key))
    .sort();
  if (missing.length || unsupported.length)
    throw new Error(
      `Missing inputs: ${pythonList(missing)}; unsupported inputs: ${pythonList(unsupported)}`
    );
};

const readInput = (data: JsonValue): SectionViewInput => {
  if (!isRecord(data))
    throw new Error(
      "section.view accepts mode, name, and mode-specific plane, offset, and visible inputs"
    );
  fields(data, ["mode", "name"], ["plane", "offset", "visible"]);
  if (typeof data["name"] !== "string" || !data["name"].trim())
    throw new Error("name must be nonempty");
  const mode = data["mode"];
  if (
    mode !== "create" &&
    mode !== "show" &&
    mode !== "hide" &&
    mode !== "helper"
  )
    throw new Error(
      "mode must be create (real section), show, hide, or helper (no clipping)"
    );
  if (mode === "create")
    fields(data, ["mode", "name", "plane"], ["offset", "visible"]);
  else if (mode === "show" || mode === "hide") fields(data, ["mode", "name"]);
  else fields(data, ["mode", "name", "plane", "offset"]);
  return { mode, data };
};

const emptyAliasSnapshot: CadAliasSnapshot = Object.freeze({});

// Ignore member projections so an earlier, narrower method selection stays authoritative.
const sourceDeclaration = ({
  filename,
  symbol,
  importName,
  guard,
  typeOnly,
  typeOnlyClassName,
  typeOnlyProtocol,
  nullArguments,
  annotationBindings,
}: CadSourceReference) =>
  JSON.stringify({
    filename,
    symbol,
    importName,
    guard,
    typeOnly,
    typeOnlyClassName,
    typeOnlyProtocol,
    nullArguments,
    annotationBindings,
  });

const mergeUnique = <T>(
  items: readonly T[],
  keyOf: (item: T) => string,
  compatible: (previous: T, current: T) => boolean
): T[] => {
  const merged = new Map<string, T>();
  for (const item of items) {
    const key = keyOf(item);
    const previous = merged.get(key);
    if (previous !== undefined && !compatible(previous, item))
      throw new Error(`Conflicting observed query source: ${key}`);
    if (previous === undefined) merged.set(key, item);
  }
  return [...merged.values()];
};

const sectionViewBasicReferencePlan = (
  reference: JsonValue,
  snapshot: CadAliasSnapshot,
  projectContext: CadRootExpressionContextProjector,
  expectedKind?: string,
  includeReferenceSerializer = false
): CadBasicReferenceSourcePlan => {
  const projectReferenceContext = includeReferenceSerializer
    ? (members: readonly string[], bindings?: Readonly<Record<string, null>>) =>
        projectContext([...new Set([...members, "ref"])], bindings)
    : projectContext;
  const plan = cadObservedBasicReferenceSourcePlan(
    reference,
    snapshot,
    projectReferenceContext,
    expectedKind,
    false
  );
  if (!includeReferenceSerializer) return plan;

  // The input may resolve to either a construction plane or a planar face.
  // section.view always serializes its created SectionAnalysis, so do not use
  // an input kind to select that independent output serializer.
  const referenceSerializerSymbol = "_cad_basic_reference_ref_full";
  const roots = [...plan.roots, referenceSerializerSymbol];
  planPayloadDependencies(plan.definitions, roots, {});
  return { ...plan, roots, referenceSerializerSymbol };
};

const createSourcePlan = (
  input: CadMethodBuildInput,
  aliasSnapshot: CadAliasSnapshot = emptyAliasSnapshot,
  queryPlans: readonly CadReferenceQueryPlan[] = []
) => {
  const parsed = readInput(input.data);
  if (parsed.mode !== "create")
    throw new Error("section.view create source plan requires mode=create");
  const expressionProjector = cadRootExpressionContextProjector(
    ["length"],
    cadEntityContextMethodProjection
  );
  const projectContext = queryPlans.length
    ? (
        members: readonly string[],
        bindings: Readonly<Record<string, null>> = {}
      ) => {
        const queryBindings = { ...bindings };
        delete queryBindings["track_profile_selections"];
        return expressionProjector(members, queryBindings);
      }
    : expressionProjector;
  const plan = cadRootExpressionReferencePlan(
    parsed.data["plane"] as JsonValue,
    aliasSnapshot,
    projectContext,
    sectionViewBasicReferencePlan,
    ["length"]
  );
  if (!queryPlans.length) return plan;

  const queryDefinitions = queryPlans.flatMap((queryPlan) => {
    const required = new Set(
      planPayloadDependencies(queryPlan.definitions, queryPlan.roots, {})
    );
    return queryPlan.definitions.filter(({ symbol }) => required.has(symbol));
  });
  const querySourceIds = new Set(
    queryDefinitions.map(({ sourceId }) => sourceId)
  );
  const querySources = queryPlans.flatMap((queryPlan) =>
    queryPlan.sources.filter(({ id }) => querySourceIds.has(id))
  );
  const queryTypingSources = queryPlans.flatMap(
    ({ typingSources }) => typingSources
  );
  const queryContext = plan.sources.find(
    ({ symbol }) => symbol === "_CadQueryContext"
  );
  if (!queryContext)
    throw new Error("section.view query source plan omitted its query context");
  const sources = plan.sources.map((source) =>
    source.id === queryContext.id
      ? {
          ...source,
          members: [
            ...new Set([...(source.members ?? []), "__init__", "resolve"]),
          ],
        }
      : source
  );
  // Avoid a duplicate admission declaration when a query Protocol shares an emitted runtime class name.
  const runtimeClassSymbols = new Set(
    sources
      .filter(
        ({ importName, guard, typeOnly }) =>
          importName === undefined && guard === undefined && typeOnly !== true
      )
      .map(({ symbol }) => symbol)
  );
  const selectedQueryTypingSources = queryTypingSources.filter(
    ({ guard, symbol }) =>
      guard !== "_CAD_TYPE_CHECKING" || !runtimeClassSymbols.has(symbol)
  );
  const references = new Map(
    [...plan.sources, ...querySources].map((source) => [source.id, source])
  );
  const referenceIdentity = (id: string) => {
    const source = references.get(id);
    return source === undefined ? undefined : sourceDeclaration(source);
  };
  const definitions = mergeUnique(
    [...plan.definitions, ...queryDefinitions],
    ({ symbol }) => symbol,
    (previous: CadSourceDefinition, current: CadSourceDefinition) => {
      if (
        JSON.stringify(previous.dependencies) !==
        JSON.stringify(current.dependencies)
      )
        return false;
      if (previous.sourceId === current.sourceId) return true;
      const previousIdentity = referenceIdentity(previous.sourceId);
      return (
        previousIdentity !== undefined &&
        previousIdentity === referenceIdentity(current.sourceId)
      );
    }
  );
  const selectedSourceIds = new Set(
    definitions.map(({ sourceId }) => sourceId)
  );
  const selectedQuerySources = querySources.filter(({ id }) =>
    selectedSourceIds.has(id)
  );
  return {
    ...plan,
    roots: [...plan.roots, ...queryPlans.flatMap(({ roots }) => roots)],
    definitions,
    sources: mergeUnique(
      [...sources, ...selectedQuerySources],
      ({ id }) => id,
      (previous: CadSourceReference, current: CadSourceReference) =>
        sourceDeclaration(previous) === sourceDeclaration(current)
    ),
    typeCheckSources: mergeUnique(
      [...plan.typeCheckSources, ...selectedQueryTypingSources],
      ({ id }) => id,
      (previous: CadSourceReference, current: CadSourceReference) =>
        sourceDeclaration(previous) === sourceDeclaration(current)
    ),
  };
};

const helperSourcePlan = (
  input: CadMethodBuildInput,
  aliasSnapshot: CadAliasSnapshot = emptyAliasSnapshot
) => {
  const parsed = readInput(input.data);
  if (parsed.mode !== "helper")
    throw new Error("section.view helper source plan requires mode=helper");
  const plan = cadDatumPlaneOffsetKnownKindSourcePlan(
    parsed.data["plane"] as JsonValue,
    aliasSnapshot
  );
  const roots = [...plan.roots, "_cad_basic_reference_ref_full"];
  planPayloadDependencies(plan.definitions, roots, {});
  return {
    ...plan,
    roots,
    referenceSerializerSymbol: "_cad_basic_reference_ref_full",
  };
};

const documentPinPlan = (document: CadMethodBuildInput["document"]) =>
  cadDocumentPinPlan(document, {
    narrowNameCID: true,
    knownPinDictionary: true,
  });

const roots = (
  input: CadMethodBuildInput,
  aliasSnapshot: CadAliasSnapshot = emptyAliasSnapshot,
  queryPlans: readonly CadReferenceQueryPlan[] = []
): readonly string[] => {
  const { mode } = readInput(input.data);
  return [
    mode === "create"
      ? "_section_view_create"
      : mode === "helper"
        ? "_section_view_helper"
        : "_section_view_toggle",
    ...(mode === "create"
      ? createSourcePlan(input, aliasSnapshot, queryPlans).roots
      : mode === "helper"
        ? helperSourcePlan(input, aliasSnapshot).roots
        : ["_cad_entity_context"]),
    ...documentPinPlan(input.document).roots,
    "_cad_document_design",
  ];
};

const conditions = (input: CadMethodBuildInput) =>
  documentPinPlan(input.document).conditions;

const querySnapshotKey = (value: JsonValue): string => {
  if (Array.isArray(value))
    return `[${value.map((item) => querySnapshotKey(item)).join(",")}]`;
  if (value !== null && typeof value === "object") {
    const record = value as { readonly [key: string]: JsonValue };
    return `{${Object.keys(record)
      .sort()
      .map((key) => `${JSON.stringify(key)}:${querySnapshotKey(record[key]!)}`)
      .join(",")}}`;
  }
  const serialized = JSON.stringify(value);
  if (serialized === undefined)
    throw new Error("section.view observed an invalid query value");
  return serialized;
};

const observedQueryResolverSource = (
  plans: readonly CadReferenceQueryPlan[],
  queries: readonly JsonValue[]
): string => {
  if (!plans.length) return "";
  if (plans.length !== queries.length)
    throw new Error(
      "section.view observed query plans do not match the alias snapshot"
    );
  const sources = plans.map((plan, index) => {
    const source = cadReferenceQueryResolverSource(plan);
    if (plans.length === 1) return source;
    const symbols = [
      ...source.matchAll(/^def (_reference_query_[^(]+)\(/gm),
    ].map((match) => match[1]!);
    return symbols.reduce(
      (output, symbol) =>
        output.replace(
          new RegExp(`\\b${symbol}\\b`, "g"),
          `${symbol}_${index}`
        ),
      source
    );
  });
  if (plans.length === 1) return sources[0]!;

  const cases = plans
    .map(
      (_plan, index) =>
        `    ${index === 0 ? "if" : "elif"} query == _section_view_json.loads(${JSON.stringify(JSON.stringify(queries[index]))}):\n` +
        `        return _reference_query_resolve_for_plan_${index}(ctx, ref, kind)`
    )
    .join("\n");
  return [
    ...sources,
    'def _section_view_observed_query_resolve(ctx: "CadContext", ref: "JsonObject", kind: "str | None" = None) -> "CadEntity":',
    "    query = ref.get('query')",
    "    if isinstance(query, dict):",
    "        query = dict(query)",
    "        required_kind = kind or ref.get('kind')",
    "        if required_kind and 'kind' not in query:",
    "            query['kind'] = required_kind",
    cases,
    "    raise ValueError('Reference query plan was not observed')",
  ].join("\n");
};

const buildWrapper = (
  input: CadMethodBuildInput,
  aliasSnapshot: CadAliasSnapshot = emptyAliasSnapshot,
  queryPlans: readonly CadReferenceQueryPlan[] = [],
  queryValues: readonly JsonValue[] = []
): string => {
  const parsed = readInput(input.data);
  const pin = JSON.stringify(input.document);
  if (!pin) throw new Error("section.view requires an exact document pin");
  const pinPlan = documentPinPlan(input.document);
  const narrowNameCID = pinPlan.conditions.documentPinNarrowNameCID;
  const documentType =
    input.document.version !== undefined && input.document.version !== null
      ? "_CadPinVersionDocument"
      : input.document.fileId !== undefined && input.document.fileId !== null
        ? "_CadPinFileIdDocument"
        : "_CadPinDocument";
  const selectedDocument = pinPlan.selectionLines({
    app: narrowNameCID
      ? "app"
      : `_cad_document_cast("_CadPinApplication[${documentType}]", app)`,
    pin: narrowNameCID ? pin : "document_pin",
  });
  const handler =
    parsed.mode === "create"
      ? `_section_view_create(ctx, design, runtime_ctx.resolve, data)`
      : parsed.mode === "helper"
        ? (() => {
            const sourcePlan = helperSourcePlan(input, aliasSnapshot);
            return `_section_view_helper(ctx, data, _datum_plane_with_kind, ${JSON.stringify(sourcePlan.referenceKind)})`;
          })()
        : `_section_view_toggle(ctx, data, ${parsed.mode === "show" ? "True" : "False"})`;
  const queryResolverSource = observedQueryResolverSource(
    queryPlans,
    queryValues
  );
  const queryResolver =
    queryPlans.length > 1
      ? "_section_view_observed_query_resolve"
      : "_reference_query_resolve_for_plan";

  const context =
    parsed.mode === "create"
      ? (() => {
          const sourcePlan = createSourcePlan(input, aliasSnapshot, queryPlans);
          if (queryPlans.length) {
            return [
              sourcePlan.resolverSource,
              `runtime_ctx = _CadQueryContext(_cad_document_cast("adsk.core.Document", doc), design, ${queryResolver}, _cad_basic_reference_resolver)`,
              ...(sourcePlan.aliasSnapshotExpression === undefined
                ? []
                : [
                    `runtime_ctx.basic_reference_aliases = ${sourcePlan.aliasSnapshotExpression}`,
                  ]),
              `ctx: "CadRootExpressionContext" = runtime_ctx`,
              "ctx.assert_identity()",
            ].join("\n");
          }
          const serializer = sourcePlan.referenceSerializerSymbol;
          if (serializer === undefined)
            throw new Error(
              "section.view create source plan omitted its reference serializer"
            );
          const constructorArguments = [
            "_cad_basic_reference_resolver",
            serializer,
          ];
          if (
            sourcePlan.aliasSnapshotExpression !== undefined ||
            sourcePlan.trackProfileSelections
          )
            constructorArguments.push(
              sourcePlan.aliasSnapshotExpression ?? "None"
            );
          if (sourcePlan.trackProfileSelections)
            constructorArguments.push("True");
          return [
            sourcePlan.resolverSource,
            `runtime_ctx = _CadQueryContext(_cad_document_cast("adsk.core.Document", doc), design, ${constructorArguments.join(", ")})`,
            `ctx: "CadRootExpressionContext" = runtime_ctx`,
            "ctx.assert_identity()",
          ].join("\n");
        })()
      : parsed.mode === "helper"
        ? (() => {
            const sourcePlan = helperSourcePlan(input, aliasSnapshot);
            return [
              sourcePlan.resolverSource,
              'runtime_ctx = _CadQueryContext(_cad_document_cast("adsk.core.Document", doc), design, _cad_basic_reference_resolver, _cad_basic_reference_ref_full)',
              ...(sourcePlan.aliasSnapshotExpression === undefined
                ? []
                : [
                    `runtime_ctx.basic_reference_aliases = ${sourcePlan.aliasSnapshotExpression}`,
                  ]),
              `ctx: "_DatumPlaneOffsetContext" = _datum_plane_cast("_DatumPlaneOffsetContext", runtime_ctx)`,
              "ctx.assert_identity()",
            ].join("\n");
          })()
        : `ctx = _cad_entity_context(_cad_document_cast("adsk.core.Document", doc), design)`;

  return [
    queryResolverSource,
    "import adsk.core",
    "import json as _section_view_json",
    "app = adsk.core.Application.get()",
    ...(narrowNameCID ? [] : [`document_pin: dict[str, object] = ${pin}`]),
    ...selectedDocument,
    "design = _cad_document_design(doc)",
    context,
    `data = _cad_document_cast("JsonObject", _section_view_json.loads(${JSON.stringify(JSON.stringify(parsed.data))}))`,
    `result = ${handler}`,
    "print(_section_view_json.dumps(result, allow_nan=False))",
    "",
  ].join("\n");
};

const selectSourcePlan = (
  input: CadMethodBuildInput,
  aliasSnapshot: CadAliasSnapshot = emptyAliasSnapshot,
  queryPlans: readonly CadReferenceQueryPlan[] = []
): Pick<CadMethodModule, "definitions" | "sources"> => {
  const parsed = readInput(input.data);
  if (parsed.mode === "show" || parsed.mode === "hide")
    return { definitions: cadMethod.definitions, sources: cadMethod.sources };
  const sourcePlan =
    parsed.mode === "create"
      ? createSourcePlan(input, aliasSnapshot, queryPlans)
      : helperSourcePlan(input, aliasSnapshot);
  return {
    definitions: [
      ...cadDocumentPinDefinitions,
      ...sourcePlan.definitions,
      ...cadMethod.definitions.filter(
        ({ symbol }) =>
          !cadEntityContextDefinitions.some(
            (definition) => definition.symbol === symbol
          ) &&
          !cadDocumentPinDefinitions.some(
            (definition) => definition.symbol === symbol
          ) &&
          !(parsed.mode === "helper" && symbol === "_datum_plane")
      ),
    ],
    sources: [
      ...cadDocumentPinSources,
      ...sourcePlan.sources,
      ...cadMethod.sources.filter(
        ({ id }) =>
          !cadEntityContextSources.some((source) => source.id === id) &&
          !cadDocumentPinSources.some((source) => source.id === id) &&
          !(parsed.mode === "helper" && id === "datum.plane.handler")
      ),
    ],
  };
};

const typeCheckSources = (
  input: CadMethodBuildInput,
  aliasSnapshot: CadAliasSnapshot = emptyAliasSnapshot,
  queryPlans: readonly CadReferenceQueryPlan[] = []
) => {
  const parsed = readInput(input.data);
  const sources =
    parsed.mode === "create"
      ? [
          ...cadDocumentPinTypingSources,
          ...cadDocumentTypingSources.filter(
            ({ symbol }) =>
              symbol === "_CAD_FUSION" || symbol === "_CadProducts"
          ),
          ...createSourcePlan(input, aliasSnapshot, queryPlans)
            .typeCheckSources,
        ]
      : parsed.mode === "helper"
        ? [
            ...cadDocumentPinTypingSources,
            ...cadDocumentTypingSources.filter(
              ({ symbol }) =>
                symbol === "_CAD_FUSION" || symbol === "_CadProducts"
            ),
            ...helperSourcePlan(input, aliasSnapshot).typeCheckSources,
          ]
        : [];
  const merged = new Map<string, (typeof sources)[number]>();
  for (const source of sources) {
    const key = JSON.stringify({ ...source, id: undefined });
    if (!merged.has(key)) merged.set(key, source);
  }
  return [...merged.values()];
};

export const cadMethod: CadMethodModule = {
  operation: "section.view",
  resultMode: "none",
  createObservedPlanner: ({ sourceRoot, build }) =>
    createCadObservedAliasPlanner(
      createSectionViewObservedAliasPreparation({ sourceRoot, build })
    ),
  roots,
  conditions,
  definitions: [
    ...cadDocumentPinDefinitions,
    ...cadEntityContextDefinitions,
    {
      symbol: "_section_view_fields",
      sourceId: "section.view.fields",
      dependencies: [],
    },
    {
      symbol: "_section_view_name",
      sourceId: "section.view.name",
      dependencies: [],
    },
    {
      symbol: "_section_view_apply_visibility",
      sourceId: "section.view.apply-visibility",
      dependencies: [],
    },
    {
      symbol: "_section_view_create",
      sourceId: "section.view.create",
      dependencies: [
        { symbol: "_section_view_fields" },
        { symbol: "_section_view_name" },
        { symbol: "_section_view_apply_visibility" },
        { symbol: "_cad_items" },
        { symbol: "_cad_kind" },
        { symbol: "_cad_require_result" },
      ],
    },
    {
      symbol: "_section_view_toggle",
      sourceId: "section.view.toggle",
      dependencies: [
        { symbol: "_section_view_fields" },
        { symbol: "_section_view_name" },
        { symbol: "_section_view_apply_visibility" },
        { symbol: "_cad_items" },
        { symbol: "_cad_unique" },
      ],
    },
    {
      symbol: "_section_view_helper",
      sourceId: "section.view.helper",
      dependencies: [
        { symbol: "_section_view_fields" },
        { symbol: "_section_view_name" },
        { symbol: "_datum_plane_with_kind" },
      ],
    },
    {
      symbol: "_datum_plane",
      sourceId: "datum.plane.handler",
      dependencies: [],
    },
  ],
  sources: [
    ...cadDocumentPinSources,
    ...cadEntityContextSources,
    {
      id: "section.view.fields",
      filename,
      symbol: "_section_view_fields",
    },
    {
      id: "section.view.name",
      filename,
      symbol: "_section_view_name",
    },
    {
      id: "section.view.apply-visibility",
      filename,
      symbol: "_section_view_apply_visibility",
    },
    {
      id: "section.view.create",
      filename,
      symbol: "_section_view_create",
    },
    {
      id: "section.view.toggle",
      filename,
      symbol: "_section_view_toggle",
    },
    {
      id: "section.view.helper",
      filename,
      symbol: "_section_view_helper",
    },
    {
      id: "datum.plane.handler",
      filename: datumPlaneFilename,
      symbol: "_datum_plane",
    },
  ],
  selectSourcePlan: (input) => selectSourcePlan(input),
  typingSources: (input) =>
    readInput(input.data).mode === "create" ||
    readInput(input.data).mode === "helper"
      ? []
      : [
          ...cadDocumentPinTypingSources,
          ...cadDocumentTypingSources.filter(
            ({ symbol }) =>
              symbol === "_CAD_FUSION" || symbol === "_CadProducts"
          ),
          ...cadEntityContextTypingSources,
        ],
  typeCheckSources: (input) => typeCheckSources(input),
  buildWrapper,
};

const cadMethodForAliasSnapshot = (
  aliasSnapshot: CadAliasSnapshot,
  queryPlans: readonly CadReferenceQueryPlan[] = [],
  queryValues: readonly JsonValue[] = []
): CadMethodModule => ({
  ...cadMethod,
  roots: (input) => roots(input, aliasSnapshot, queryPlans),
  selectSourcePlan: (input) =>
    selectSourcePlan(input, aliasSnapshot, queryPlans),
  typeCheckSources: (input) =>
    typeCheckSources(input, aliasSnapshot, queryPlans),
  buildWrapper: (input) =>
    buildWrapper(input, aliasSnapshot, queryPlans, queryValues),
});

export const createSectionViewObservedAliasPreparation = (options: {
  readonly sourceRoot: string;
  readonly build: CadObservedBuildFence;
}): CadObservedAliasPreparation => {
  const prepareObservation = createCadAliasObservationPreparer({
    sourceRoot: options.sourceRoot,
  });
  return {
    build: options.build,
    reference: (root: CadObservedRoot): JsonValue => {
      if (root.input.operation !== "section.view")
        throw new Error("Expected section.view observed input");
      const parsed = readInput(root.input.data);
      return parsed.mode === "create" || parsed.mode === "helper"
        ? parsed.data["plane"]!
        : null;
    },
    observation: (root, names, previous, index) =>
      prepareObservation(root, names, previous, index),
    execution: (root, aliasSnapshot, queries, index) => {
      if (root.input.operation !== "section.view")
        throw new Error("Expected section.view observed input");
      const parsed = readInput(root.input.data);
      const queryPlans =
        parsed.mode === "create"
          ? cadObservedReferenceQueryPlans(parsed.data["plane"]!, aliasSnapshot)
          : [];
      if (queryPlans.length !== queries.length)
        throw new Error(
          "section.view observed query plans do not match the alias snapshot"
        );
      const uniqueQueries = new Map<
        string,
        { readonly query: JsonValue; readonly plan: CadReferenceQueryPlan }
      >();
      queries.forEach((query, queryIndex) => {
        const key = querySnapshotKey(query);
        if (!uniqueQueries.has(key))
          uniqueQueries.set(key, {
            query,
            plan: queryPlans[queryIndex]!,
          });
      });
      const selectedQueries = [...uniqueQueries.values()];
      const methodRuntime = createCadRuntime({
        sourceRoot: options.sourceRoot,
        methods: [
          cadMethodForAliasSnapshot(
            aliasSnapshot,
            selectedQueries.map(({ plan }) => plan),
            selectedQueries.map(({ query }) => query)
          ),
        ],
        detachTypeCheckSources: true,
      });
      const childInput: CadOperationInput = {
        ...root.input,
        requestId: cadObservedChildRequestId(root, index),
      };
      return methodRuntime.prepare(childInput);
    },
  };
};
