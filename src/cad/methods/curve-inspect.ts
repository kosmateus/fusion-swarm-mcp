import type { JsonValue } from "../../contracts";
import { createHash } from "node:crypto";
import {
  cadObservedBasicReferenceSourcePlan,
  type CadBasicReferenceSourcePlan,
} from "../basic-reference-plan";
import {
  cadObservedChildRequestId,
  type CadObservedPlanner,
  type CadObservedRoot,
} from "../observed-advance";
import type { CadObservedBuildFence } from "../observed-build";
import { reduceCadObservedAliasBatchPrefix } from "../observed-alias-prefix";
import { createCadRuntime } from "../compiler";
import { planPayloadDependencies } from "../source-registry";
import type {
  CadMethodBuildInput,
  CadMethodModule,
  CadSourceDefinition,
  CadSourceReference,
  PreparedCadOperation,
} from "../types";
import {
  cadObservedReferenceQueryPlans,
  cadReferenceQueryPlan,
  cadReferenceQueryResolverSource,
  type CadReferenceQueryPlan,
} from "./shared/reference-query-plan";
import {
  discoverCadReferenceGraph,
  type CadAliasSnapshot,
} from "../routing/alias-observations";
import {
  cadDocumentPinDefinitions,
  cadDocumentPinPlan,
  cadDocumentPinSources,
  cadDocumentPinTypingSources,
  cadDocumentTypingSources,
} from "./shared/document";
import { cadEntityContextMethodProjection } from "./shared/entity-context";
import {
  cadAliasObservationGuardLines,
  createCadAliasObservationPreparer,
} from "../alias-observation-preparer";
import { cadRootExpressionContextProjector } from "./shared/root-expression-facet";

const filename = "src/cad/methods/curve-inspect.py";
const wrapperRoots = ["json"];
const emptyAliasSnapshot: CadAliasSnapshot = Object.freeze({});
const contextProjector = cadRootExpressionContextProjector(
  ["length"],
  cadEntityContextMethodProjection
);

const isJsonObject = (
  value: JsonValue
): value is { readonly [key: string]: JsonValue } =>
  value !== null && typeof value === "object" && !Array.isArray(value);

const curveData = (input: CadMethodBuildInput) => {
  if (!isJsonObject(input.data))
    throw new Error("curve.inspect data must be an object");
  const { data } = input;
  const required = ["schemaVersion", "sketch", "frame", "entities"];
  const optional = ["tolerance", "maxSamples", "budgetMs"];
  const missing = required.filter((key) => !Object.hasOwn(data, key));
  const unknown = Object.keys(data)
    .filter((key) => !required.includes(key) && !optional.includes(key))
    .sort();
  if (missing.length || unknown.length)
    throw new Error(
      `Missing inputs: [${missing.map((key) => `'${key}'`).join(", ")}]; unsupported inputs: [${unknown.map((key) => `'${key}'`).join(", ")}]`
    );
  const entities = data["entities"];
  if (!Array.isArray(entities) || entities.length === 0)
    throw new Error("entities must be a nonempty array of references");
  return { data, entities };
};

const curveReferences = (input: CadMethodBuildInput): JsonValue => {
  const { data, entities } = curveData(input);
  return [data["sketch"]!, ...entities];
};

const referenceWithSketchRoleKind = (reference: JsonValue): JsonValue => {
  if (typeof reference === "string") return { name: reference, kind: "sketch" };
  if (!isJsonObject(reference) || reference["kind"] != null) return reference;
  const query = reference["query"];
  return {
    ...reference,
    kind: "sketch",
    ...(query !== undefined && isJsonObject(query) && query["kind"] == null
      ? { query: { ...query, kind: "sketch" } }
      : {}),
  };
};

const queryDispatchValue = (query: JsonValue): JsonValue => {
  if (!isJsonObject(query)) return query;
  const normalized = { ...query };
  const unique = normalized["unique"];
  const objectUnique = unique ?? null;
  const truthy = Array.isArray(unique)
    ? unique.length > 0
    : isJsonObject(objectUnique)
      ? Object.keys(objectUnique).length > 0
      : Boolean(unique);
  if (!Object.hasOwn(normalized, "expect") && !truthy) normalized["expect"] = 1;
  return normalized;
};

interface CurveReferencePlan {
  readonly basic: CadBasicReferenceSourcePlan;
  readonly references: JsonValue;
  readonly observedQueries: readonly JsonValue[];
  readonly queryValues: readonly JsonValue[];
  readonly queryPlans: readonly CadReferenceQueryPlan[];
}

interface CurveKindObservationSlot {
  readonly kind: string;
  readonly objectType: string;
  readonly token: string | null;
  readonly name: string | null;
}

interface CurveQueryDispatchPlan {
  readonly query: JsonValue;
  readonly plan: CadReferenceQueryPlan;
}

const canonicalQueryValue = (value: JsonValue): string => {
  if (value === null) return "null";
  if (typeof value === "string") return JSON.stringify(value);
  if (typeof value === "number" || typeof value === "boolean")
    return String(value);
  if (Array.isArray(value))
    return `[${value.map(canonicalQueryValue).join(",")}]`;
  if (!isJsonObject(value))
    throw new Error("Unsupported curve.inspect query value");
  return `{${Object.keys(value)
    .sort()
    .map((key) => `${JSON.stringify(key)}:${canonicalQueryValue(value[key]!)}`)
    .join(",")}}`;
};

const curveQueryDispatchPlans = (
  plan: CurveReferencePlan
): readonly CurveQueryDispatchPlan[] => {
  const unique = new Map<string, CurveQueryDispatchPlan>();
  plan.queryPlans.forEach((queryPlan, index) => {
    const query = queryDispatchValue(plan.queryValues[index]!);
    const key = canonicalQueryValue(query);
    if (!unique.has(key)) unique.set(key, { query, plan: queryPlan });
  });
  return [...unique.values()];
};

const isDirectRootSketchQuery = (plan: CadReferenceQueryPlan): boolean =>
  plan.candidateSymbol === "_reference_query_candidates_member" &&
  plan.candidateArgument === "sketches" &&
  plan.scopeSymbol === "_reference_query_scope_root" &&
  plan.candidateRunnerSymbol === "_reference_query_candidates_single";

const curveOwnedQueryPlan = (
  plan: CadReferenceQueryPlan
): CadReferenceQueryPlan =>
  isDirectRootSketchQuery(plan)
    ? {
        ...plan,
        roots: plan.roots.filter((symbol) => symbol !== "_cad_context_proxy"),
      }
    : plan;

const isProfileSelection = (reference: JsonValue): boolean =>
  isJsonObject(reference) &&
  reference["kind"] === "profile" &&
  Object.hasOwn(reference, "sketch") &&
  (!reference["token"] ||
    Object.hasOwn(reference, "index") ||
    Object.hasOwn(reference, "loopCount"));

const referenceWithoutKind = (reference: JsonValue): JsonValue => {
  if (!isJsonObject(reference) || !Object.hasOwn(reference, "kind"))
    return reference;
  const withoutKind = { ...reference };
  delete withoutKind["kind"];
  return withoutKind;
};

const referenceWithObservedKind = (
  reference: JsonValue,
  slot: CurveKindObservationSlot
): JsonValue => {
  if (isJsonObject(reference) && Object.hasOwn(reference, "query"))
    return reference;
  if (isJsonObject(reference) && Boolean(reference["token"]))
    return isProfileSelection(reference)
      ? reference
      : referenceWithoutKind(reference);
  if (isProfileSelection(reference)) return reference;
  if (typeof reference === "string")
    return { name: reference, kind: slot.kind };
  if (isJsonObject(reference) && typeof reference["name"] === "string")
    return { ...reference, kind: slot.kind };
  return referenceWithoutKind(reference);
};

const referencesWithObservedKinds = (
  input: CadMethodBuildInput,
  slots: readonly CurveKindObservationSlot[]
): JsonValue => {
  const rawReferences = curveReferences(input);
  if (!Array.isArray(rawReferences) || rawReferences.length !== slots.length)
    throw new Error("curve.inspect kind observation reference count changed");
  const references = [
    referenceWithSketchRoleKind(rawReferences[0]!),
    ...rawReferences.slice(1),
  ];
  if (!Array.isArray(references) || references.length !== slots.length)
    throw new Error("curve.inspect kind observation reference count changed");
  return references.map((reference, index) =>
    referenceWithObservedKind(reference, slots[index]!)
  );
};

const uniqueDefinitions = (
  groups: readonly (readonly CadSourceDefinition[])[]
): readonly CadSourceDefinition[] => {
  const definitions = new Map<string, CadSourceDefinition>();
  for (const definition of groups.flat())
    if (!definitions.has(definition.symbol))
      definitions.set(definition.symbol, definition);
  return [...definitions.values()];
};

const uniqueSources = (
  groups: readonly (readonly CadSourceReference[])[]
): readonly CadSourceReference[] => {
  const sources = new Map<string, CadSourceReference>();
  for (const source of groups.flat())
    if (!sources.has(source.id)) sources.set(source.id, source);
  return [...sources.values()];
};

const curveReferencePlan = (
  input: CadMethodBuildInput,
  snapshot: CadAliasSnapshot,
  observedSlots?: readonly CurveKindObservationSlot[]
): CurveReferencePlan => {
  const rawReferences = curveReferences(input);
  const references =
    observedSlots === undefined
      ? [
          referenceWithSketchRoleKind(
            (rawReferences as readonly JsonValue[])[0]!
          ),
          ...(rawReferences as readonly JsonValue[]).slice(1),
        ]
      : referencesWithObservedKinds(input, observedSlots);
  const graph = discoverCadReferenceGraph(references, snapshot);
  if (graph.missing.length)
    throw new Error(
      "curve.inspect requires observed aliases: " + graph.missing.join(", ")
    );
  const observedQueryPlans = cadObservedReferenceQueryPlans(
    references,
    snapshot
  );
  const queryReferences = graph.references.flatMap(
    ({ reference, expectedKind }) =>
      isJsonObject(reference) && Object.hasOwn(reference, "query")
        ? [{ reference, expectedKind }]
        : []
  );
  if (
    queryReferences.length !== graph.queries.length ||
    observedQueryPlans.length !== graph.queries.length
  )
    throw new Error("curve.inspect query source plan is incomplete");
  const queries = queryReferences.map(({ reference, expectedKind }) => {
    const outerKind =
      typeof reference["kind"] === "string" ? reference["kind"] : expectedKind;
    const query = reference["query"];
    if (query === undefined || !isJsonObject(query))
      throw new Error("curve.inspect query references must contain an object");
    return outerKind && query["kind"] == null
      ? { ...query, kind: outerKind }
      : query;
  });
  const queryPlans = queries.map((query, index) => {
    const observed = observedQueryPlans[index]!;
    const plan =
      isJsonObject(query) &&
      query["kind"] !== undefined &&
      query["kind"] !== observed.queryKind
        ? cadReferenceQueryPlan(query)
        : observed;
    return curveOwnedQueryPlan(plan);
  });
  if (queryPlans.some(({ componentSelection }) => componentSelection))
    throw new Error(
      "curve.inspect component queries have no exact method-owned source plan"
    );
  const contextSymbols = new Set(
    queryPlans.flatMap(({ definitions, roots }) =>
      planPayloadDependencies(definitions, roots, {})
    )
  );
  const queryContextMembers = [
    ...(contextSymbols.has("_cad_context_proxy") ? ["proxy"] : []),
    ...(contextSymbols.has("_cad_context_scope") ? ["_scope"] : []),
    ...(contextSymbols.has("_cad_context_entities") ? ["entities"] : []),
  ];
  const projectContext = (
    requestedMembers: readonly string[],
    constructorBindings: Readonly<Record<string, null>> = {}
  ) => {
    const methodBindings = {
      ...Object.fromEntries(
        Object.entries(constructorBindings).filter(
          ([name]) => name !== "track_reference_scope"
        )
      ),
      basic_reference_serializer: null,
    };
    return contextProjector(
      [...new Set([...requestedMembers, ...queryContextMembers])],
      methodBindings
    );
  };
  const basicPlan = cadObservedBasicReferenceSourcePlan(
    references,
    snapshot,
    projectContext,
    undefined,
    false,
    undefined,
    { useRootCandidateSources: true }
  );
  const basic =
    observedSlots === undefined
      ? basicPlan
      : methodOwnedAliasReferencePlan(
          basicPlan,
          input,
          snapshot,
          observedSlots
        );
  return {
    basic,
    references,
    observedQueries: graph.queries,
    queryValues: queries,
    queryPlans,
  };
};

const methodDefinitions = [
  {
    symbol: "_model_fields",
    sourceId: "curve.inspect.model-fields",
    dependencies: [],
  },
  {
    symbol: "_sketch_target",
    sourceId: "curve.inspect.sketch-target",
    dependencies: [{ symbol: "_cad_cast" }],
  },
  {
    symbol: "_model_entities",
    sourceId: "curve.inspect.entities",
    dependencies: [{ symbol: "_cad_cast" }],
  },
  {
    symbol: "_curve_reference",
    sourceId: "curve.inspect.reference",
    dependencies: [{ symbol: "_cad_cast" }],
  },
  {
    symbol: "_curve_observed_slots",
    sourceId: "curve.inspect.observed-slots",
    dependencies: [],
  },
  {
    symbol: "_curve_alias_shapes",
    sourceId: "curve.inspect.alias-shapes",
    dependencies: [],
  },
  {
    symbol: "_curve_basic_reference_name_alias",
    sourceId: "curve.inspect.alias-target",
    dependencies: [
      { symbol: "_cad_basic_reference_name_present_snapshot" },
      { symbol: "_cad_unique" },
      { symbol: "_cad_cast" },
      { symbol: "json" },
      { symbol: "_curve_alias_shapes" },
    ],
  },
  {
    symbol: "_curve_basic_reference_name_alias_root_sketch",
    sourceId: "curve.inspect.root-sketch-alias-target",
    dependencies: [
      { symbol: "_cad_basic_reference_name_present_snapshot" },
      { symbol: "_cad_unique" },
      { symbol: "_cad_cast" },
      { symbol: "json" },
    ],
  },
  {
    symbol: "_sketch_identity",
    sourceId: "curve.inspect.sketch-identity",
    dependencies: [],
  },
  {
    symbol: "_curve_distance",
    sourceId: "curve.inspect.distance",
    dependencies: [{ symbol: "math" }],
  },
  {
    symbol: "_curve_segment_distance",
    sourceId: "curve.inspect.segment-distance",
    dependencies: [{ symbol: "_curve_distance" }],
  },
  {
    symbol: "_curve_xyz",
    sourceId: "curve.inspect.xyz",
    dependencies: [],
  },
  {
    symbol: "_curve_intersections",
    sourceId: "curve.inspect.intersections",
    dependencies: [
      { symbol: "_curve_distance" },
      { symbol: "_curve_segment_distance" },
      { symbol: "time" },
    ],
  },
  {
    symbol: "_curve_limits",
    sourceId: "curve.inspect.limits",
    dependencies: [{ symbol: "math" }, { symbol: "time" }],
  },
  {
    symbol: "_curve_evidence",
    sourceId: "curve.inspect.evidence",
    dependencies: [
      { symbol: "_curve_distance" },
      { symbol: "_curve_xyz" },
      { symbol: "_curve_intersections" },
      { symbol: "_curve_reference" },
      { symbol: "_cad_cast" },
      { symbol: "math" },
      { symbol: "time" },
    ],
  },
  {
    symbol: "_curve_result",
    sourceId: "curve.inspect.result",
    dependencies: [
      { symbol: "_sketch_identity" },
      { symbol: "_curve_reference" },
    ],
  },
  {
    symbol: "curve_inspect",
    sourceId: "curve.inspect.handler",
    dependencies: [
      { symbol: "_model_fields" },
      { symbol: "_sketch_target" },
      { symbol: "_model_entities" },
      { symbol: "_curve_limits" },
      { symbol: "_curve_evidence" },
      { symbol: "_curve_result" },
    ],
  },
  {
    symbol: "_curve_basic_reference_resolver",
    sourceId: "curve.inspect.basic-reference-resolver",
    dependencies: [],
  },
  {
    symbol: "_curve_query_plans",
    sourceId: "curve.inspect.query-plans",
    dependencies: [],
  },
  {
    symbol: "_curve_query_dispatch",
    sourceId: "curve.inspect.query-dispatch",
    dependencies: [{ symbol: "_curve_query_plans" }],
  },
  {
    symbol: "_curve_query_reference",
    sourceId: "curve.inspect.query-reference",
    dependencies: [{ symbol: "_entity_json_object" }, { symbol: "_cad_cast" }],
  },
  {
    symbol: "_curve_is_query_reference",
    sourceId: "curve.inspect.is-query-reference",
    dependencies: [],
  },
  {
    symbol: "_curve_reference_resolver",
    sourceId: "curve.inspect.reference-resolver",
    dependencies: [
      { symbol: "_curve_basic_reference_resolver" },
      { symbol: "_entity_resolve_reference_impl" },
      { symbol: "_curve_is_query_reference" },
      { symbol: "_curve_query_reference" },
      { symbol: "_curve_query_dispatch" },
      { symbol: "_cad_cast" },
    ],
  },
] as const;

const methodSources = [
  ...methodDefinitions.map(({ sourceId, symbol }) => ({
    id: sourceId,
    filename,
    symbol,
  })),
  {
    id: "curve.inspect.time",
    filename,
    symbol: "time",
    importName: "time",
  },
];
const methodSourceDefinitions = [
  ...methodDefinitions,
  {
    symbol: "time",
    sourceId: "curve.inspect.time",
    dependencies: [],
  },
];

const documentPinPlan = (input: CadMethodBuildInput) =>
  cadDocumentPinPlan(input.document, {
    narrowNameCID: true,
    knownPinDictionary: true,
  });
const documentRoots = (input: CadMethodBuildInput): readonly string[] => [
  ...documentPinPlan(input).roots,
  "_cad_document_design",
];
const documentTypingSources = [
  ...cadDocumentPinTypingSources,
  ...cadDocumentTypingSources.filter(({ symbol }) =>
    ["_CAD_FUSION", "Callable", "_CadProducts"].includes(symbol)
  ),
];

const querySource = (plan: CurveReferencePlan): string => {
  if (!plan.queryPlans.length) return "";
  return curveQueryDispatchPlans(plan)
    .map(({ plan: queryPlan }, index) => {
      const source = cadReferenceQueryResolverSource(queryPlan);
      const methodSource = isDirectRootSketchQuery(queryPlan)
        ? source.replace(
            "_cad_context_proxy(ctx, sketches.item(index), occurrence)",
            "sketches.item(index)"
          )
        : source;
      return methodSource.replace(
        /\b(_reference_query_[A-Za-z0-9_]*_for_plan)\b/g,
        `$1_${index}`
      );
    })
    .join("\n");
};

const queryDispatchLines = (plan: CurveReferencePlan): readonly string[] =>
  plan.queryPlans.length
    ? [
        "_curve_query_plans = [",
        ...curveQueryDispatchPlans(plan).map(
          ({ query }, index) =>
            `    (json.loads(${JSON.stringify(JSON.stringify(query))}), _reference_query_query_for_plan_${index}),`
        ),
        "]",
      ]
    : [];

const digest = (value: unknown): string =>
  createHash("sha256").update(JSON.stringify(value)).digest("hex");

interface CurveKindObservationBinding {
  readonly buildId: string;
  readonly documentDigest: string;
  readonly referenceDigest: string;
  readonly queryFactsDigest: string;
  readonly aliasFactsDigest: string;
}

const kindObservationBinding = (
  root: CadObservedRoot,
  input: CadMethodBuildInput,
  plan: CurveReferencePlan,
  snapshot: CadAliasSnapshot
): CurveKindObservationBinding => ({
  buildId: root.buildId,
  documentDigest: digest(input.document),
  referenceDigest: digest(curveReferences(input)),
  queryFactsDigest: digest(plan.observedQueries),
  aliasFactsDigest: digest(Object.entries(snapshot)),
});

const aliasGuardRoots = (snapshot: CadAliasSnapshot): readonly string[] => [
  ...(Object.values(snapshot).some((value) => value !== null)
    ? ["_cad_alias_assert_current"]
    : []),
  ...(Object.values(snapshot).includes(null)
    ? ["_cad_alias_assert_absent"]
    : []),
];

const observedAliasReference = (
  reference: JsonValue,
  snapshot: CadAliasSnapshot,
  ancestors: readonly string[] = []
): JsonValue => {
  const name =
    typeof reference === "string"
      ? reference
      : isJsonObject(reference) &&
          !Object.hasOwn(reference, "query") &&
          !reference["token"] &&
          typeof reference["name"] === "string"
        ? reference["name"]
        : undefined;
  if (name === undefined || !Object.hasOwn(snapshot, name)) return reference;
  const raw = snapshot[name];
  if (raw === null || raw === undefined) return reference;
  if (ancestors.includes(name))
    throw new Error("Observed curve.inspect aliases contain a cycle");
  let decoded: JsonValue;
  try {
    decoded = JSON.parse(raw) as JsonValue;
  } catch {
    throw new Error("Observed curve.inspect alias is not valid JSON");
  }
  const expanded = observedAliasReference(decoded, snapshot, [
    ...ancestors,
    name,
  ]);
  if (
    isJsonObject(reference) &&
    typeof reference["kind"] === "string" &&
    isJsonObject(expanded) &&
    !Object.hasOwn(expanded, "kind")
  )
    return { ...expanded, kind: reference["kind"] };
  return expanded;
};

const inputWithObservedAliases = (
  input: CadMethodBuildInput,
  snapshot: CadAliasSnapshot
): CadMethodBuildInput => {
  const { data, entities } = curveData(input);
  return {
    ...input,
    data: {
      ...data,
      sketch: referenceWithSketchRoleKind(
        observedAliasReference(data["sketch"]!, snapshot)
      ),
      entities: entities.map((reference) =>
        observedAliasReference(reference, snapshot)
      ),
    },
  };
};

const prepareKindObservation = (
  root: CadObservedRoot,
  input: CadMethodBuildInput,
  snapshot: CadAliasSnapshot,
  queries: readonly JsonValue[],
  index: number,
  sourceRoot: string
): PreparedCadOperation => {
  const observedPlan = curveReferencePlan(input, snapshot);
  if (JSON.stringify(observedPlan.observedQueries) !== JSON.stringify(queries))
    throw new Error("curve.inspect observed query capabilities changed");
  const resolvedInput = inputWithObservedAliases(input, snapshot);
  const plan = curveReferencePlan(resolvedInput, snapshot);
  if (JSON.stringify(plan.observedQueries) !== JSON.stringify(queries))
    throw new Error("curve.inspect expanded alias query capabilities changed");
  const binding = kindObservationBinding(root, input, observedPlan, snapshot);
  const pinPlan = documentPinPlan(input);
  const resolverSymbol = plan.queryPlans.length
    ? "_curve_reference_resolver"
    : "_cad_basic_reference_resolver";
  const constructorArguments = [resolverSymbol];
  if (
    plan.basic.aliasSnapshotExpression !== undefined ||
    plan.basic.trackProfileSelections
  )
    constructorArguments.push(plan.basic.aliasSnapshotExpression ?? "None");
  if (plan.basic.trackProfileSelections) constructorArguments.push("True");
  if (plan.queryPlans.length) constructorArguments.push("True");
  const aliasRoots = aliasGuardRoots(snapshot);
  const wrapper = [
    "import adsk.core",
    `data = _cad_cast('JsonObject', json.loads(${JSON.stringify(JSON.stringify(resolvedInput.data))}))`,
    "app = adsk.core.Application.get()",
    `document_pin: dict[str, object] = ${JSON.stringify(input.document)}`,
    ...pinPlan.selectionLines({ app: "app", pin: "document_pin" }),
    "design = _cad_document_design(doc)",
    plan.basic.resolverSource,
    ...(plan.queryPlans.length
      ? [
          querySource(plan),
          ...queryDispatchLines(plan),
          "_curve_basic_reference_resolver = _cad_basic_reference_resolver",
        ]
      : []),
    `ctx = _CadQueryContext(_cad_cast('adsk.core.Document', doc), design, ${constructorArguments.join(", ")})`,
    "ctx.assert_identity()",
    ...cadAliasObservationGuardLines(snapshot),
    "_model_fields(data, ('schemaVersion', 'sketch', 'frame', 'entities'), ('tolerance', 'maxSamples', 'budgetMs'))",
    "_curve_limits(ctx, data)",
    "references = [data['sketch'], *_cad_cast('list[object]', data['entities'])]",
    "slots: list[JsonRecord] = []",
    "for reference in references:",
    "    entity = ctx.resolve(reference)",
    "    native = _cad_cast('adsk.core.Base', getattr(entity, 'nativeObject', None) or entity)",
    "    kind = _cad_kind(native)",
    "    object_type = native.objectType",
    "    if not object_type:",
    "        raise ValueError('Reference has no stable SDK object type')",
    "    token = _cad_cast('str | None', getattr(native, 'entityToken', None))",
    "    name = _cad_cast('str | None', getattr(native, 'name', None))",
    "    slots.append({'kind': kind, 'objectType': object_type, 'token': token, 'name': name})",
    "ctx.assert_identity()",
    `print(json.dumps({'version': 1, 'documentIdentity': {'name': doc.name, 'creationId': doc.creationId}, 'binding': ${JSON.stringify(binding)}, 'slots': slots}, allow_nan=False))`,
    "",
  ].join("\n");
  const method: CadMethodModule = {
    operation: "curve.inspect.observe-kind",
    resultMode: "none",
    activateDocument: false,
    documentBinding: "__swarm_document__",
    roots: [
      ...wrapperRoots,
      "_model_fields",
      "_curve_limits",
      "_cad_kind",
      ...plan.basic.roots,
      ...plan.queryPlans.flatMap(({ roots }) => roots),
      ...(plan.queryPlans.length ? ["_curve_reference_resolver"] : []),
      ...aliasRoots,
      ...documentRoots(input),
    ],
    conditions: pinPlan.conditions,
    definitions: uniqueDefinitions([
      cadDocumentPinDefinitions,
      plan.basic.definitions,
      ...plan.queryPlans.map(({ definitions }) => definitions),
      methodSourceDefinitions,
    ]),
    sources: uniqueSources([
      cadDocumentPinSources,
      plan.basic.sources,
      ...plan.queryPlans.map(({ sources }) => sources),
      methodSources,
    ]),
    typeCheckSources: uniqueSources([
      documentTypingSources,
      plan.basic.typeCheckSources,
      ...plan.queryPlans.map(({ typingSources }) => typingSources),
    ]),
    buildWrapper: () => wrapper,
  };
  return createCadRuntime({
    sourceRoot,
    methods: [method],
    detachTypeCheckSources: true,
  }).prepare({
    operation: method.operation,
    data: {},
    document: input.document,
    requestId: cadObservedChildRequestId(root, index),
    ...(root.input.timeoutMs === undefined
      ? {}
      : { timeoutMs: root.input.timeoutMs }),
  });
};

const decodeKindObservation = (
  result: JsonValue,
  root: CadObservedRoot,
  input: CadMethodBuildInput,
  plan: CurveReferencePlan,
  snapshot: CadAliasSnapshot
): readonly CurveKindObservationSlot[] => {
  const expectedBinding = kindObservationBinding(root, input, plan, snapshot);
  if (
    !isJsonObject(result) ||
    typeof result["stdout"] !== "string" ||
    result["stderr"] !== "" ||
    result["returnValue"] !== null
  )
    throw new Error("Invalid curve.inspect kind observation execution result");
  let decodedValue: JsonValue;
  try {
    decodedValue = JSON.parse(result["stdout"]) as JsonValue;
  } catch {
    throw new Error("Invalid curve.inspect kind observation JSON");
  }
  if (!isJsonObject(decodedValue))
    throw new Error(
      "Curve kind observation has a foreign target or changed reference facts"
    );
  const documentIdentity = decodedValue["documentIdentity"];
  const binding = decodedValue["binding"];
  const observedSlots = decodedValue["slots"];
  if (
    Object.keys(decodedValue).sort().join(",") !==
      "binding,documentIdentity,slots,version" ||
    decodedValue["version"] !== 1 ||
    documentIdentity === undefined ||
    !isJsonObject(documentIdentity) ||
    Object.keys(documentIdentity).sort().join(",") !== "creationId,name" ||
    documentIdentity["name"] !== input.document.name ||
    documentIdentity["creationId"] !== input.document.creationId ||
    binding === undefined ||
    !isJsonObject(binding) ||
    Object.keys(binding).sort().join(",") !==
      "aliasFactsDigest,buildId,documentDigest,queryFactsDigest,referenceDigest" ||
    Object.entries(expectedBinding).some(
      ([key, value]) => binding[key] !== value
    ) ||
    !Array.isArray(observedSlots)
  )
    throw new Error(
      "Curve kind observation has a foreign target or changed reference facts"
    );
  const expectedCount = (curveReferences(input) as readonly JsonValue[]).length;
  if (observedSlots.length !== expectedCount)
    throw new Error("Curve kind observation returned an incomplete slot list");
  const slots = observedSlots.map((slot): CurveKindObservationSlot => {
    if (
      !isJsonObject(slot) ||
      Object.keys(slot).sort().join(",") !== "kind,name,objectType,token" ||
      typeof slot["kind"] !== "string" ||
      !slot["kind"] ||
      typeof slot["objectType"] !== "string" ||
      !slot["objectType"] ||
      (slot["token"] !== null && typeof slot["token"] !== "string") ||
      (slot["name"] !== null && typeof slot["name"] !== "string")
    )
      throw new Error(
        "Curve kind observation returned an invalid reference slot"
      );
    return {
      kind: slot["kind"],
      objectType: slot["objectType"],
      token: slot["token"],
      name: slot["name"],
    };
  });
  const references = curveReferences(input) as readonly JsonValue[];
  if (
    references.some(
      (reference, index) =>
        isJsonObject(reference) &&
        typeof reference["token"] === "string" &&
        slots[index]?.token !== reference["token"]
    )
  )
    throw new Error("Curve kind observation resolved a different entity token");
  if (slots[0]?.kind !== "sketch")
    throw new Error(
      "curve.inspect sketch reference did not resolve to a sketch"
    );
  return slots;
};

const observedAliasShapes = (
  input: CadMethodBuildInput,
  snapshot: CadAliasSnapshot,
  slots: readonly CurveKindObservationSlot[]
): Readonly<Record<string, string>> => {
  const references = curveReferences(input);
  if (!Array.isArray(references) || references.length !== slots.length)
    throw new Error("curve.inspect alias shape reference count changed");
  const shapes: Record<string, string> = {};
  const truthy = (value: JsonValue | undefined): boolean =>
    Array.isArray(value)
      ? value.length > 0
      : isJsonObject(value ?? null)
        ? Object.keys(value as { readonly [key: string]: JsonValue }).length > 0
        : Boolean(value);
  const aliasName = (reference: JsonValue): string | undefined => {
    if (typeof reference === "string") return reference || undefined;
    if (
      !isJsonObject(reference) ||
      Object.hasOwn(reference, "query") ||
      truthy(reference["token"]) ||
      typeof reference["name"] !== "string"
    )
      return undefined;
    return reference["name"] || undefined;
  };
  references.forEach((reference, index) => {
    let current: JsonValue = reference;
    const visited = new Set<string>();
    while (true) {
      const name = aliasName(current);
      if (
        name === undefined ||
        name === "root" ||
        ["XY", "XZ", "YZ", "X", "Y", "Z", "origin"].includes(name) ||
        visited.has(name) ||
        snapshot[name] == null
      )
        return;
      visited.add(name);
      const existing = shapes[name];
      if (existing !== undefined && existing !== slots[index]!.objectType)
        throw new Error("Observed alias name refers to conflicting SDK shapes");
      shapes[name] = slots[index]!.objectType;
      const target = JSON.parse(snapshot[name]!) as JsonValue;
      if (
        typeof target === "string" ||
        (isJsonObject(target) &&
          !Object.hasOwn(target, "query") &&
          !truthy(target["token"]) &&
          typeof target["name"] === "string")
      )
        current = target;
      else return;
    }
  });
  return shapes;
};

const methodOwnedAliasReferencePlan = (
  plan: CadBasicReferenceSourcePlan,
  input: CadMethodBuildInput,
  snapshot: CadAliasSnapshot,
  slots: readonly CurveKindObservationSlot[]
): CadBasicReferenceSourcePlan => {
  const shapes = observedAliasShapes(input, snapshot, slots);
  if (Object.keys(shapes).length === 0) return plan;
  const aliasNames = plan.branches
    .filter((branch) => branch.startsWith("name:"))
    .map((branch) => branch.slice("name:".length));
  const useRootSketchAlias =
    aliasNames.length > 0 &&
    !plan.roots.includes("_cad_basic_reference_scope") &&
    aliasNames.every((name) => shapes[name] === "adsk::fusion::Sketch");
  const aliasSymbol = useRootSketchAlias
    ? "_curve_basic_reference_name_alias_root_sketch"
    : "_curve_basic_reference_name_alias";
  return {
    ...plan,
    roots: [
      ...plan.roots.map((root) =>
        root === "_cad_basic_reference_name_alias" ? aliasSymbol : root
      ),
      ...(useRootSketchAlias ? [] : ["_curve_alias_shapes"]),
    ],
    resolverSource: plan.resolverSource.replaceAll(
      "_cad_basic_reference_name_alias",
      aliasSymbol
    ),
  };
};

const dataWithObservedKinds = (
  input: CadMethodBuildInput,
  slots: readonly CurveKindObservationSlot[]
): JsonValue => {
  const references = referencesWithObservedKinds(input, slots);
  if (!Array.isArray(references) || !isJsonObject(input.data))
    throw new Error("curve.inspect observed references are not an array");
  return {
    ...input.data,
    sketch: references[0]!,
    entities: references.slice(1),
  };
};

const buildWrapper = (
  input: CadMethodBuildInput,
  snapshot: CadAliasSnapshot,
  observedSlots?: readonly CurveKindObservationSlot[]
): string => {
  if (observedSlots === undefined)
    throw new Error(
      "curve.inspect requires host-owned runtime kind observations"
    );
  const plan = curveReferencePlan(input, snapshot, observedSlots);
  const data = dataWithObservedKinds(input, observedSlots);
  const aliasShapes = observedAliasShapes(input, snapshot, observedSlots);
  const needsAliasShapeMap = plan.basic.roots.includes(
    "_curve_basic_reference_name_alias"
  );
  const constructorArguments = [
    plan.queryPlans.length
      ? "_curve_reference_resolver"
      : "_cad_basic_reference_resolver",
  ];
  if (
    plan.basic.aliasSnapshotExpression !== undefined ||
    plan.basic.trackProfileSelections
  )
    constructorArguments.push(plan.basic.aliasSnapshotExpression ?? "None");
  if (plan.basic.trackProfileSelections) constructorArguments.push("True");
  const pinPlan = documentPinPlan(input);
  const { document } = input;
  return [
    "import adsk.core",
    `data = _cad_cast('JsonObject', json.loads(${JSON.stringify(JSON.stringify(data))}))`,
    `expected_slots = _cad_cast('list[JsonRecord]', json.loads(${JSON.stringify(JSON.stringify(observedSlots))}))`,
    ...(plan.queryPlans.length
      ? ["_curve_observed_slots = expected_slots"]
      : []),
    ...(needsAliasShapeMap
      ? [
          `_curve_alias_shapes = _cad_cast('dict[str, str]', json.loads(${JSON.stringify(JSON.stringify(aliasShapes))}))`,
        ]
      : []),
    "app = adsk.core.Application.get()",
    `document_pin: dict[str, object] = ${JSON.stringify(document)}`,
    ...pinPlan.selectionLines({ app: "app", pin: "document_pin" }),
    "design = _cad_document_design(doc)",
    plan.basic.resolverSource,
    ...(plan.queryPlans.length
      ? [
          querySource(plan),
          ...queryDispatchLines(plan),
          "_curve_basic_reference_resolver = _cad_basic_reference_resolver",
        ]
      : []),
    `ctx = _CadQueryContext(_cad_cast('adsk.core.Document', doc), design, ${constructorArguments.join(", ")})`,
    "ctx.assert_identity()",
    ...cadAliasObservationGuardLines(snapshot),
    "result = curve_inspect(ctx, data, expected_slots)",
    "ctx.assert_identity()",
    "print(json.dumps(result, allow_nan=False))",
    "",
  ].join("\n");
};

export const createCadCurveInspectMethod = (
  snapshot: CadAliasSnapshot = emptyAliasSnapshot,
  observedSlots?: readonly CurveKindObservationSlot[]
): CadMethodModule => ({
  operation: "curve.inspect",
  resultMode: "none",
  roots: (input) => {
    const plan = curveReferencePlan(input, snapshot, observedSlots);
    return [
      ...wrapperRoots,
      "curve_inspect",
      ...plan.basic.roots,
      ...plan.queryPlans.flatMap(({ roots }) => roots),
      ...(plan.queryPlans.length
        ? ["_curve_reference_resolver", "_curve_observed_slots"]
        : []),
      ...(observedSlots === undefined ? [] : aliasGuardRoots(snapshot)),
      ...(observedSlots !== undefined &&
      plan.basic.roots.includes("_curve_basic_reference_name_alias")
        ? ["_curve_alias_shapes"]
        : []),
      ...documentRoots(input),
    ];
  },
  conditions: (input) => documentPinPlan(input).conditions,
  definitions: [...cadDocumentPinDefinitions, ...methodSourceDefinitions],
  sources: [...cadDocumentPinSources, ...methodSources],
  selectSourcePlan: (input) => {
    const plan = curveReferencePlan(input, snapshot, observedSlots);
    return {
      definitions: uniqueDefinitions([
        cadDocumentPinDefinitions,
        plan.basic.definitions,
        ...plan.queryPlans.map(({ definitions }) => definitions),
        methodSourceDefinitions,
      ]),
      sources: uniqueSources([
        cadDocumentPinSources,
        plan.basic.sources,
        ...plan.queryPlans.map(({ sources }) => sources),
        methodSources,
      ]),
    };
  },
  typeCheckSources: (input) => {
    const plan = curveReferencePlan(input, snapshot, observedSlots);
    return uniqueSources([
      documentTypingSources,
      plan.basic.typeCheckSources,
      ...plan.queryPlans.map(({ typingSources }) => typingSources),
    ]);
  },
  buildWrapper: (input) => buildWrapper(input, snapshot, observedSlots),
});

export interface CadCurveInspectObservedPlannerOptions {
  readonly sourceRoot: string;
  readonly build: CadObservedBuildFence;
}

export const createCadObservedCurveInspectPlanner = (
  options: CadCurveInspectObservedPlannerOptions
): CadObservedPlanner => {
  const aliasObservation = createCadAliasObservationPreparer({
    sourceRoot: options.sourceRoot,
    detachTypeCheckSources: true,
  });
  return {
    currentBuildId: () => options.build.currentBuildId(),
    withBuild: (expected, admit) => options.build.withBuild(expected, admit),
    next: (root, observations) => {
      if (root.input.operation !== "curve.inspect")
        throw new Error("Observed root is not curve.inspect");
      const input: CadMethodBuildInput = {
        data: root.input.data,
        document: root.input.document,
      };
      const references = curveReferences(input);
      if (!Array.isArray(references))
        throw new Error("curve.inspect references must be an array");
      const prefix = reduceCadObservedAliasBatchPrefix(
        [
          referenceWithSketchRoleKind(references[0]!),
          ...references.slice(1),
        ].map((reference) => ({ reference })),
        input.document,
        observations
      );
      if (prefix.kind === "observe") {
        if (!root.input.document.creationId)
          throw new Error(
            "curve.inspect alias observations require a creationId document pin"
          );
        const prepared = aliasObservation(
          root,
          prefix.names,
          prefix.snapshot,
          prefix.consumed
        );
        return { kind: "observe", prepared };
      }

      const plan = curveReferencePlan(input, prefix.snapshot);
      if (
        JSON.stringify(plan.observedQueries) !== JSON.stringify(prefix.queries)
      )
        throw new Error("curve.inspect observed query capabilities changed");
      const suffix = observations.slice(prefix.consumed);
      if (suffix.length === 0)
        return {
          kind: "observe",
          prepared: prepareKindObservation(
            root,
            input,
            prefix.snapshot,
            prefix.queries,
            prefix.consumed,
            options.sourceRoot
          ),
        };
      if (suffix.length !== 1)
        throw new Error(
          "Unexpected observations after curve.inspect kind read"
        );
      const slots = decodeKindObservation(
        suffix[0]!,
        root,
        input,
        plan,
        prefix.snapshot
      );
      const finalPlan = curveReferencePlan(input, prefix.snapshot, slots);
      if (
        JSON.stringify(finalPlan.observedQueries) !==
        JSON.stringify(prefix.queries)
      )
        throw new Error(
          "curve.inspect final query facts changed after observation"
        );
      const runtime = createCadRuntime({
        sourceRoot: options.sourceRoot,
        methods: [createCadCurveInspectMethod(prefix.snapshot, slots)],
        detachTypeCheckSources: true,
      });
      const prepared = runtime.prepare({
        operation: "curve.inspect",
        data: root.input.data,
        document: root.input.document,
        requestId: cadObservedChildRequestId(
          root,
          prefix.consumed + suffix.length
        ),
        ...(root.input.timeoutMs === undefined
          ? {}
          : { timeoutMs: root.input.timeoutMs }),
      });
      return { kind: "execute", prepared };
    },
  };
};

export const cadMethod = Object.assign(createCadCurveInspectMethod(), {
  createObservedPlanner: createCadObservedCurveInspectPlanner,
});
