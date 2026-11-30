import type { DocumentPin, JsonValue } from "../contracts";
import { createCadRuntime } from "./compiler";
import { createCadAliasObservationPreparer } from "./alias-observation-preparer";
import { cadAliasObservationGuardLines } from "./alias-observation-preparer";
import {
  createCadObservedAliasPlanner,
  type CadObservedAliasPreparation,
} from "./observed-alias-planner";
import {
  cadObservedChildRequestId,
  type CadObservedPlanner,
  type CadObservedRoot,
} from "./observed-advance";
import {
  createCadObservedBuildFence,
  type CadObservedBuildFence,
} from "./observed-build";
import {
  cadDocumentPinDefinitions,
  cadDocumentPinPlan,
  cadDocumentPinSources,
  cadDocumentPinTypingSources,
  cadDocumentTypingSources,
} from "./methods/shared/document";
import {
  cadEntityContextDefinitions,
  cadEntityContextSources,
  cadEntityContextTypingSources,
  cadEntityRootBodyContextDefinitions,
  cadEntityRootBodyContextSources,
  cadEntityRootBodyContextTypingSources,
} from "./methods/shared/entity-context";
import { discoverCadReferenceObservations } from "./routing/alias-observations";
import type { CadAliasSnapshot } from "./routing/alias-observations";
import {
  cadObservedReferenceQueryPlans,
  cadReferenceQueryResolverSource,
  type CadReferenceQueryPlan,
} from "./methods/shared/reference-query-plan";
import type {
  CadMethodBuildInput,
  CadSourceDefinition,
  CadSourcePlan,
  CadSourceReference,
} from "./types";

const sourceFile = "src/cad/measure-volume.py";
export const cadObservedMeasureVolumeOperation = "measure.volume";
const operation = cadObservedMeasureVolumeOperation;

const record = (
  value: JsonValue | undefined
): value is { readonly [key: string]: JsonValue } =>
  value !== null &&
  value !== undefined &&
  typeof value === "object" &&
  !Array.isArray(value);

const referenceOf = (input: CadMethodBuildInput): JsonValue =>
  record(input.data) ? (input.data["ref"] ?? null) : null;

const isRootReference = (reference: JsonValue): boolean =>
  reference === "root" ||
  (record(reference) &&
    reference["name"] === "root" &&
    Object.keys(reference).every((key) => ["name", "kind"].includes(key)) &&
    (reference["kind"] === undefined || reference["kind"] === "component"));

const volumeDefinitions: readonly CadSourceDefinition[] = [
  {
    symbol: "_MEASURE_VOLUME_UNITS",
    sourceId: "measure.volume.units",
    dependencies: [],
  },
  {
    symbol: "_measure_volume_isfinite",
    sourceId: "measure.volume.isfinite",
    dependencies: [],
  },
  {
    symbol: "_measure_volume_cast",
    sourceId: "measure.volume.cast",
    dependencies: [],
  },
  {
    symbol: "_measure_volume_fusion",
    sourceId: "measure.volume.fusion",
    dependencies: [],
  },
  {
    symbol: "_measure_volume_fields",
    sourceId: "measure.volume.fields",
    dependencies: [],
  },
  {
    symbol: "_measure_volume_value",
    sourceId: "measure.volume.value",
    dependencies: [
      { symbol: "_MEASURE_VOLUME_UNITS" },
      { symbol: "_measure_volume_cast" },
      { symbol: "_measure_volume_isfinite" },
    ],
  },
  {
    symbol: "_measure_volume_physical_volume",
    sourceId: "measure.volume.physical-volume",
    dependencies: [
      { symbol: "_measure_volume_cast" },
      { symbol: "_measure_volume_fusion" },
    ],
  },
  {
    symbol: "_measure_volume_root",
    sourceId: "measure.volume.root-handler",
    dependencies: [
      { symbol: "_measure_volume_fields" },
      { symbol: "_measure_volume_value" },
      { symbol: "_measure_volume_physical_volume" },
    ],
  },
  {
    symbol: "_measure_volume_context",
    sourceId: "measure.volume.context",
    dependencies: [
      { symbol: "_cad_kind" },
      { symbol: "_cad_owner" },
      { symbol: "_measure_volume_cast" },
    ],
  },
  {
    symbol: "_measure_volume_entity",
    sourceId: "measure.volume.entity-handler",
    dependencies: [
      { symbol: "_measure_volume_context" },
      { symbol: "_measure_volume_value" },
      { symbol: "_measure_volume_physical_volume" },
      { symbol: "_cad_kind" },
    ],
  },
  {
    symbol: "_measure_volume",
    sourceId: "measure.volume.handler",
    dependencies: [
      { symbol: "_measure_volume_fields" },
      { symbol: "_measure_volume_entity" },
    ],
  },
];

const volumeSources: readonly CadSourceReference[] = [
  {
    id: "measure.volume.units",
    filename: sourceFile,
    symbol: "_MEASURE_VOLUME_UNITS",
  },
  {
    id: "measure.volume.isfinite",
    filename: sourceFile,
    symbol: "_measure_volume_isfinite",
    importName: "math.isfinite",
  },
  {
    id: "measure.volume.cast",
    filename: sourceFile,
    symbol: "_measure_volume_cast",
    importName: "typing.cast",
  },
  {
    id: "measure.volume.fusion",
    filename: sourceFile,
    symbol: "_measure_volume_fusion",
    importName: "adsk.fusion",
  },
  {
    id: "measure.volume.fields",
    filename: sourceFile,
    symbol: "_measure_volume_fields",
  },
  {
    id: "measure.volume.value",
    filename: sourceFile,
    symbol: "_measure_volume_value",
  },
  {
    id: "measure.volume.physical-volume",
    filename: sourceFile,
    symbol: "_measure_volume_physical_volume",
  },
  {
    id: "measure.volume.root-handler",
    filename: sourceFile,
    symbol: "_measure_volume_root",
  },
  {
    id: "measure.volume.context",
    filename: sourceFile,
    symbol: "_measure_volume_context",
  },
  {
    id: "measure.volume.entity-handler",
    filename: sourceFile,
    symbol: "_measure_volume_entity",
  },
  {
    id: "measure.volume.handler",
    filename: sourceFile,
    symbol: "_measure_volume",
  },
];

const uniqueSources = (
  references: readonly CadSourceReference[]
): readonly CadSourceReference[] => {
  const seen = new Set<string>();
  return references.filter((reference) => {
    if (seen.has(reference.id)) return false;
    seen.add(reference.id);
    return true;
  });
};

const uniqueDefinitions = (
  definitions: readonly CadSourceDefinition[]
): readonly CadSourceDefinition[] => [
  ...new Map(
    definitions.map((definition) => [definition.symbol, definition])
  ).values(),
];

const documentPinPlan = (document: DocumentPin) =>
  cadDocumentPinPlan(document, {
    narrowNameCID: true,
    knownPinDictionary: true,
  });

const buildRootWrapper = ({ data, document }: CadMethodBuildInput): string => {
  const pinPlan = documentPinPlan(document);
  return [
    "import adsk.core",
    "import json",
    `data = _cad_document_cast("dict[str, object]", json.loads(${JSON.stringify(JSON.stringify(data))}))`,
    "app = adsk.core.Application.get()",
    `document_pin: dict[str, object] = ${JSON.stringify(document)}`,
    ...pinPlan.selectionLines({ app: "app", pin: "document_pin" }),
    "design = _cad_document_design(doc)",
    'identity = _CadDocumentContext(_cad_document_cast("adsk.core.Document", doc), design)',
    "identity.assert_identity()",
    "result = _measure_volume_root(design.rootComponent, data)",
    "identity.assert_identity()",
    "print(json.dumps(result, allow_nan=False))",
    "",
  ].join("\n");
};

const aliasRoots = (snapshot: CadAliasSnapshot): readonly string[] => {
  const values = Object.values(snapshot);
  return [
    ...(values.some((value) => value !== null)
      ? ["_cad_alias_assert_current"]
      : []),
    ...(values.includes(null) ? ["_cad_alias_assert_absent"] : []),
  ];
};

const pythonLiteral = (value: JsonValue): string => {
  if (value === null) return "None";
  if (value === true) return "True";
  if (value === false) return "False";
  if (typeof value === "number") {
    if (!Number.isFinite(value))
      throw new Error("Reference query value must be finite.");
    return String(value);
  }
  if (typeof value === "string") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(pythonLiteral).join(", ")}]`;
  return `{${Object.entries(value)
    .map(([key, entry]) => `${pythonLiteral(key)}: ${pythonLiteral(entry)}`)
    .join(", ")}}`;
};

const queryResolverSource = (
  plans: readonly CadReferenceQueryPlan[],
  queries: readonly JsonValue[]
): string => {
  if (plans.length !== queries.length)
    throw new Error("Reference query plans differ from the observed queries.");
  if (plans.length === 0) return "";
  const snippets = plans.map((plan, index) =>
    cadReferenceQueryResolverSource(plan).replace(
      /\b(_reference_query_[A-Za-z0-9_]*_for_plan)\b/g,
      `$1_${index}`
    )
  );
  const cases = queries.map((query, index) => {
    return `    if query == ${pythonLiteral(query)}:\n        return _reference_query_resolve_for_plan_${index}(ctx, ref, kind)`;
  });
  return [
    ...snippets.map((snippet) => snippet.trimEnd()),
    "",
    'def _measure_volume_resolve_query(ctx: object, ref: "JsonObject", kind: "str | None" = None) -> "adsk.core.Base":',
    "    query_value = ref.get('query')",
    `    if not isinstance(query_value, dict):\n        return _reference_query_resolve_for_plan_0(ctx, ref, kind)`,
    "    query = dict(query_value)",
    "    required_kind = kind or _cad_cast('str | None', ref.get('kind'))",
    "    if required_kind and 'kind' not in query:",
    "        query['kind'] = required_kind",
    ...cases,
    "    raise ValueError('Reference query changed after planning')",
    "",
  ].join("\n");
};

const buildContextWrapper = (
  input: CadMethodBuildInput,
  snapshot: CadAliasSnapshot,
  plans: readonly CadReferenceQueryPlan[]
): string => {
  const pinPlan = documentPinPlan(input.document);
  const guards = cadAliasObservationGuardLines(snapshot, "ctx.root");
  return [
    "import adsk.core",
    `data = _cad_document_cast("dict[str, object]", json.loads(${JSON.stringify(JSON.stringify(input.data))}))`,
    "app = adsk.core.Application.get()",
    `document_pin: dict[str, object] = ${JSON.stringify(input.document)}`,
    ...pinPlan.selectionLines({ app: "app", pin: "document_pin" }),
    "design = _cad_document_design(doc)",
    `ctx = CadContext(_cad_document_cast('adsk.core.Document', doc), design${plans.length ? ", _measure_volume_resolve_query" : ""})`,
    "ctx.assert_identity()",
    ...guards,
    "result = _measure_volume(ctx, data)",
    "ctx.assert_identity()",
    ...guards,
    "print(json.dumps(result, allow_nan=False))",
    "",
  ].join("\n");
};

const contextMethod = (
  input: CadMethodBuildInput,
  snapshot: CadAliasSnapshot,
  queries: readonly JsonValue[],
  queryPlans: readonly CadReferenceQueryPlan[]
): CadSourcePlan => {
  const pinPlan = documentPinPlan(input.document);
  return {
    operation,
    resultMode: "none",
    activateDocument: false,
    roots: [
      "_measure_volume",
      "CadContext",
      "_cad_document_design",
      ...queryPlans.flatMap(({ roots }) => roots),
      ...aliasRoots(snapshot),
      ...pinPlan.roots,
    ],
    conditions: pinPlan.conditions,
    definitions: uniqueDefinitions([
      ...cadDocumentPinDefinitions,
      ...cadEntityContextDefinitions,
      ...volumeDefinitions,
      ...queryPlans.flatMap(({ definitions }) => definitions),
    ]),
    sources: uniqueSources([
      ...cadDocumentPinSources,
      ...cadEntityContextSources,
      ...volumeSources,
      ...queryPlans.flatMap(({ sources }) => sources),
    ]),
    typingSources: uniqueSources([
      ...cadDocumentPinTypingSources,
      ...cadDocumentTypingSources.filter(({ symbol }) =>
        ["Callable", "_CAD_FUSION", "_CadProducts"].includes(symbol)
      ),
      ...cadEntityContextTypingSources,
      ...queryPlans.flatMap(({ typingSources }) => typingSources),
    ]),
    buildWrapper: () =>
      [
        queryResolverSource(queryPlans, queries),
        buildContextWrapper(input, snapshot, queryPlans),
      ].join("\n"),
  };
};

const rootMethod = (input: CadMethodBuildInput): CadSourcePlan => {
  const pinPlan = documentPinPlan(input.document);
  return {
    operation,
    resultMode: "none",
    activateDocument: false,
    roots: [
      "_measure_volume_root",
      "_CadDocumentContext",
      "_cad_document_design",
      ...pinPlan.roots,
    ],
    conditions: pinPlan.conditions,
    definitions: [
      ...cadDocumentPinDefinitions,
      ...cadEntityRootBodyContextDefinitions,
      ...volumeDefinitions,
    ],
    sources: [
      ...cadDocumentPinSources,
      ...cadEntityRootBodyContextSources.filter(
        ({ symbol }) => symbol === "_CadDocumentContext"
      ),
      ...volumeSources,
    ],
    typingSources: uniqueSources([
      ...cadDocumentPinTypingSources,
      ...cadDocumentTypingSources.filter(({ symbol }) =>
        ["Callable", "_CAD_FUSION", "_CadProducts"].includes(symbol)
      ),
      ...cadEntityRootBodyContextTypingSources,
    ]),
    buildWrapper: buildRootWrapper,
  };
};

const buildPreparedOperation = (
  sourceRoot: string,
  root: CadObservedRoot,
  snapshot: CadAliasSnapshot,
  queries: readonly JsonValue[],
  index: number
) => {
  const runtime = createCadRuntime({
    sourceRoot,
    methods: [cadMeasureVolumeSourcePlan(root.input, snapshot, queries)],
  });
  return runtime.prepare({
    ...root.input,
    requestId: cadObservedChildRequestId(root, index),
  });
};

export const createCadMeasureVolumeObservedPlanner = (options: {
  readonly sourceRoot: string;
  readonly build: CadObservedBuildFence;
}): CadObservedPlanner => {
  const observe = createCadAliasObservationPreparer({
    sourceRoot: options.sourceRoot,
  });
  const preparation: CadObservedAliasPreparation = {
    build: options.build,
    reference: (root) => referenceOf(root.input),
    observation: (root, names, previous, index) =>
      observe(root, names, previous, index),
    execution: (root, snapshot, queries, index) => {
      const prepared = buildPreparedOperation(
        options.sourceRoot,
        root,
        snapshot,
        queries,
        index
      );
      return {
        request: prepared.request,
        sourceHash: prepared.sourceHash,
      };
    },
  };
  return createCadObservedAliasPlanner(preparation);
};

export const createDefaultCadMeasureVolumeObservedPlanner = (
  sourceRoot: string,
  buildId: string
): CadObservedPlanner =>
  createCadMeasureVolumeObservedPlanner({
    sourceRoot,
    build: createCadObservedBuildFence(buildId),
  });

export const cadMeasureVolumeSourcePlan = (
  input: CadMethodBuildInput,
  snapshot: CadAliasSnapshot = {},
  observedQueries?: readonly JsonValue[]
): CadSourcePlan => {
  const reference = referenceOf(input);
  if (isRootReference(reference)) return rootMethod(input);
  const observed = discoverCadReferenceObservations(reference, snapshot);
  if (
    observedQueries &&
    JSON.stringify(observed.queries) !== JSON.stringify(observedQueries)
  )
    throw new Error(
      "Observed reference queries changed during payload planning."
    );
  if (observed.missing.length > 0)
    throw new Error(
      "measure.volume basic references require an observed alias snapshot."
    );
  const queryPlans = cadObservedReferenceQueryPlans(reference, snapshot);
  return contextMethod(input, snapshot, observed.queries, queryPlans);
};
