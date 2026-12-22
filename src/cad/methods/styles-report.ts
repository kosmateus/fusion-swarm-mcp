import type { JsonValue } from "../../contracts";
import {
  cadDocumentPinDefinitions,
  cadDocumentPinPlan,
  cadDocumentPinSources,
  cadDocumentPinTypingSources,
  cadDocumentTypingSources,
} from "./shared/document";
import {
  cadEntityContextMethodProjection,
  cadEntityRootBodyContextPlan,
} from "./shared/entity-context";
import {
  cadReferenceQueryCandidateResolverSource,
  cadReferenceQueryPlan,
  cadReferenceQueryResolverSource,
  type CadReferenceQueryPlan,
} from "./shared/reference-query-plan";
import {
  cadAliasObservationGuardLines,
  createCadAliasObservationPreparer,
} from "../alias-observation-preparer";
import { createCadObservedAliasPlanner } from "../observed-alias-planner";
import {
  cadObservedChildRequestId,
  type CadObservedRoot,
} from "../observed-advance";
import type { CadAliasSnapshot } from "../routing/alias-observations";
import { discoverCadReferenceObservations } from "../routing/alias-observations";
import { createCadRuntime } from "../compiler";
import type {
  CadMethodBuildInput,
  CadMethodModule,
  CadSourceDefinition,
  CadSourceReference,
} from "../types";

const filename = "src/cad/methods/styles-report.py";
const sourceId = (symbol: string): string => `styles.report.${symbol}`;

const dependencies: Readonly<Record<string, readonly string[]>> = {
  _reference_query_scope_body: [
    "_entity_json_object",
    "_entity_fields",
    "_cad_context_scope",
    "_reference_query_context_resolve",
    "_reference_query_target_reference",
    "_cad_owner",
    "_cad_cast",
  ],
  _styles_report_items: [],
  _styles_report_unique: [],
  _styles_report_occurrence_candidates: [
    "_styles_report_items",
    "_STYLES_REPORT_CAST",
  ],
  _styles_report_kind: [],
  _styles_report_value: [],
  _styles_report_assert_identity: [],
  _styles_report_component_ref: [],
  _styles_report_body_ref: [
    "_styles_report_component_ref",
    "_styles_report_occurrence_ref",
  ],
  _styles_report_face_ref: [
    "_styles_report_component_ref",
    "_styles_report_occurrence_ref",
  ],
  _styles_report_occurrence_ref: ["_styles_report_component_ref"],
  _styles_report_component_row: [
    "_styles_report_component_ref",
    "_styles_report_value",
  ],
  _styles_report_body_row: ["_styles_report_body_ref", "_styles_report_value"],
  _styles_report_face_row: ["_styles_report_face_ref", "_styles_report_value"],
  _styles_report_occurrence_row: [
    "_styles_report_occurrence_ref",
    "_styles_report_value",
  ],
  _styles_report_inventory: ["_styles_report_items", "_STYLES_REPORT_CAST"],
  _styles_report_density_value: ["math"],
  _styles_report_density: [
    "_styles_report_items",
    "_styles_report_density_value",
    "_STYLES_REPORT_CAST",
  ],
  _styles_report_analysis: [
    "_styles_report_items",
    "_styles_report_density",
    "_STYLES_REPORT_CAST",
  ],
  _STYLES_REPORT_CAST: [],
  math: [],
  _styles_report_finalize: ["_styles_report_component_ref"],
};

const definitions: readonly CadSourceDefinition[] = Object.entries(
  dependencies
).map(([symbol, requires]) => ({
  symbol,
  sourceId: sourceId(symbol),
  dependencies: requires.map((dependency) => ({ symbol: dependency })),
}));

const sources: readonly CadSourceReference[] = Object.keys(dependencies).map(
  (symbol) => ({
    id: sourceId(symbol),
    filename,
    symbol,
    ...(symbol === "_STYLES_REPORT_CAST"
      ? { importName: "typing.cast" }
      : symbol === "math"
        ? { importName: "math" }
        : {}),
  })
);

const typeNames = [
  "_StylesReportCollection",
  "_StylesReportStyleValue",
  "_StylesReportProperty",
  "_StylesReportPropertyCollection",
  "_StylesReportComponent",
  "_StylesReportInventoryComponent",
  "_StylesReportInventoryRoot",
  "_StylesReportInventoryDesign",
  "_StylesReportOccurrence",
  "_StylesReportBody",
  "_StylesReportInventoryBody",
  "_StylesReportFace",
  "_StylesReportMaterial",
  "_StylesReportStyleDesign",
  "_StylesReportIdentityDocument",
  "_StylesReportIdentityDesign",
  "_StylesReportKind",
  "_StylesReportDesign",
] as const;

const stylesReportTypingSources: readonly CadSourceReference[] = [
  {
    id: sourceId("type.TYPE_CHECKING"),
    filename,
    symbol: "_STYLES_REPORT_TYPE_CHECKING",
    importName: "typing.TYPE_CHECKING",
    typeOnly: true,
  },
  {
    id: sourceId("type.cast"),
    filename,
    symbol: "_STYLES_REPORT_CAST",
    importName: "typing.cast",
    typeOnly: true,
  },
  {
    id: sourceId("type.Sequence"),
    filename,
    symbol: "_STYLES_REPORT_SEQUENCE",
    importName: "collections.abc.Sequence",
    typeOnly: true,
  },
  {
    id: sourceId("type.math"),
    filename,
    symbol: "math",
    importName: "math",
    typeOnly: true,
  },
  ...typeNames.map((symbol) => ({
    id: sourceId(`type.${symbol}`),
    filename,
    symbol,
    guard: "_STYLES_REPORT_TYPE_CHECKING",
    typeOnly: true,
  })),
];

const documentPinPlan = (input: CadMethodBuildInput) =>
  cadDocumentPinPlan(input.document, {
    narrowNameCID: true,
    knownPinDictionary: true,
  });

type JsonRecord = { readonly [key: string]: JsonValue };
type StyleKind = "component" | "body" | "face" | "occurrence";

const isRecord = (value: JsonValue | undefined): value is JsonRecord =>
  value !== null && typeof value === "object" && !Array.isArray(value);

const pythonLiteral = (value: JsonValue): string => {
  if (value === null) return "None";
  if (typeof value === "boolean") return value ? "True" : "False";
  if (typeof value === "string") return JSON.stringify(value);
  if (typeof value === "number") return String(value);
  if (Array.isArray(value)) return `[${value.map(pythonLiteral).join(", ")}]`;
  return `{${Object.entries(value)
    .map(([key, entry]) => `${JSON.stringify(key)}: ${pythonLiteral(entry)}`)
    .join(", ")}}`;
};

interface TokenReference {
  readonly value: JsonRecord;
  readonly token: string;
  readonly kind?: StyleKind;
  readonly path?: string;
}

interface QueryReference {
  readonly value: JsonRecord;
  readonly query: JsonRecord;
  readonly kind?: StyleKind;
}

interface NamedReference {
  readonly value: JsonValue;
  readonly kind?: StyleKind;
}

type StylesReportReference = TokenReference | QueryReference | NamedReference;

interface StylesReportInput {
  readonly refs?: readonly StylesReportReference[];
}

const readInput = (data: JsonValue): StylesReportInput => {
  if (!isRecord(data))
    throw new Error("styles.report accepts only optional refs");
  const unsupported = Object.keys(data)
    .filter((key) => key !== "refs")
    .sort();
  if (unsupported.length)
    throw new Error(
      `Missing inputs: []; unsupported inputs: [${unsupported
        .map((key) => `'${key}'`)
        .join(", ")}]`
    );
  if (!Object.hasOwn(data, "refs")) return {};
  const refs = data["refs"];
  if (!Array.isArray(refs))
    throw new Error("refs must be an array when provided");
  if (refs.length === 0) return {};
  return {
    refs: refs.map((value) => {
      if (typeof value === "string" && value.trim())
        return { value } satisfies NamedReference;
      if (!isRecord(value))
        throw new Error(
          "Each styles.report ref must be a nonempty name or reference object"
        );
      const token = value["token"];
      const kind = value["kind"];
      const path = value["path"];
      if (
        kind !== undefined &&
        kind !== "component" &&
        kind !== "body" &&
        kind !== "face" &&
        kind !== "occurrence"
      )
        throw new Error(`Unsupported target kind: ${String(kind)}`);
      if (path !== undefined && typeof path !== "string")
        throw new Error("Occurrence path must be a string");
      if (path !== undefined && kind !== "occurrence")
        throw new Error("Occurrence path requires an occurrence ref");
      if (Object.hasOwn(value, "query")) {
        if (Object.keys(value).some((key) => !["kind", "query"].includes(key)))
          throw new Error("A styles.report query ref accepts only kind/query");
        const query = value["query"];
        if (!isRecord(query))
          throw new Error("styles.report ref query must be an object");
        const queryKind = query["kind"];
        if (
          queryKind !== undefined &&
          queryKind !== "component" &&
          queryKind !== "body" &&
          queryKind !== "face" &&
          queryKind !== "occurrence"
        )
          throw new Error(
            `Unsupported query target kind: ${String(queryKind)}`
          );
        return {
          value,
          query,
          ...((kind ?? queryKind) === undefined
            ? {}
            : { kind: (kind ?? queryKind) as StyleKind }),
        };
      }
      if (typeof token !== "string" || !token)
        if (typeof value["name"] !== "string" || !value["name"].trim()) {
          throw new Error(
            "styles.report ref requires a nonempty token, name, or query"
          );
        }
      if (typeof token !== "string" || !token) {
        if (
          Object.keys(value).some(
            (key) => !["kind", "name", "component", "occurrence"].includes(key)
          )
        )
          throw new Error("Unsupported styles.report reference fields");
        return {
          value,
          ...(kind === undefined ? {} : { kind }),
        };
      }
      if (
        Object.keys(value).some(
          (key) => !["token", "kind", "path"].includes(key)
        )
      )
        throw new Error(
          "This styles.report profile accepts token refs with optional kind/path only"
        );
      return {
        value,
        token,
        ...(kind === undefined ? {} : { kind }),
        ...(typeof path === "string" ? { path } : {}),
      };
    }),
  };
};

interface PlannedQuery {
  readonly query: JsonValue;
  readonly referenceIndexes: readonly number[];
  readonly plan: CadReferenceQueryPlan;
}

const queryForDispatch = (query: JsonValue): JsonValue => {
  if (!isRecord(query)) return query;
  if (Object.hasOwn(query, "expect") || query["unique"]) return query;
  return { ...query, expect: 1 };
};

const aliasQueriesWithTargetKind = (
  aliases: CadAliasSnapshot
): CadAliasSnapshot =>
  Object.fromEntries(
    Object.entries(aliases).map(([name, serialized]) => {
      if (serialized === null) return [name, serialized];
      try {
        const value = JSON.parse(serialized) as JsonValue;
        const query = isRecord(value) ? value["query"] : undefined;
        if (
          !isRecord(value) ||
          typeof value["kind"] !== "string" ||
          !isRecord(query) ||
          Object.hasOwn(query, "kind")
        )
          return [name, serialized];
        return [
          name,
          JSON.stringify({
            ...value,
            query: { ...query, kind: value["kind"] },
          }) ?? serialized,
        ];
      } catch {
        return [name, serialized];
      }
    })
  );

const queryPlans = (
  input: CadMethodBuildInput,
  aliases?: CadAliasSnapshot
): readonly PlannedQuery[] => {
  const plans: PlannedQuery[] = [];
  const observedAliases =
    aliases === undefined ? undefined : aliasQueriesWithTargetKind(aliases);
  (readInput(input.data).refs ?? []).forEach((reference, referenceIndex) => {
    let queries: readonly JsonValue[];
    if (aliases !== undefined) {
      const discovered = discoverCadReferenceObservations(
        reference.value,
        observedAliases ?? aliases,
        reference.kind
      );
      if (discovered.missing.length)
        throw new Error(
          "styles.report needs observed aliases: " +
            discovered.missing.join(", ")
        );
      queries = discovered.queries;
    } else if ("query" in reference) {
      const query =
        reference.kind !== undefined && !Object.hasOwn(reference.query, "kind")
          ? { ...reference.query, kind: reference.kind }
          : reference.query;
      queries = [query];
    } else {
      queries = [];
    }

    for (const query of queries) {
      const key = JSON.stringify(query);
      const previousIndex = plans.findIndex(
        (item) => JSON.stringify(item.query) === key
      );
      if (previousIndex >= 0) {
        const previous = plans[previousIndex]!;
        plans[previousIndex] = {
          ...previous,
          referenceIndexes: [...previous.referenceIndexes, referenceIndex],
        };
        continue;
      }
      plans.push({
        query,
        referenceIndexes: [referenceIndex],
        plan: cadReferenceQueryPlan(query),
      });
    }
  });
  return plans;
};

const renameQuerySource = (source: string, index: number): string =>
  source.replace(
    /\b_reference_query_(candidates|filter_values|reasons|query|resolve)_for_plan\b/g,
    (_match, name: string) => `_reference_query_${name}_for_plan_${index}`
  );

const renamedQuerySource = (
  plan: CadReferenceQueryPlan,
  index: number
): string => {
  if (!plan.componentSelection)
    return renameQuerySource(cadReferenceQueryResolverSource(plan), index);

  const selection = plan.componentSelection;
  if (
    selection.filterSteps.some(
      (step) => step.key !== "name" && step.key !== "attributes"
    )
  )
    throw new Error(
      "styles.report component query refs support name and attribute filters"
    );
  const candidateSource = renameQuerySource(
    cadReferenceQueryCandidateResolverSource(plan).replace(
      "ctx: object",
      'ctx: "CadContext"'
    ),
    index
  );
  const expected = pythonLiteral(1);
  const validators = selection.filterSteps
    .map(
      ({ key, validatorSymbol }) =>
        `(${JSON.stringify(key)}, ${
          key === "attributes"
            ? `lambda value: _entity_attribute_filters(_STYLES_REPORT_CAST("JsonValue", value))`
            : validatorSymbol
        })`
    )
    .join(", ");
  const nameOnly = selection.directNameMatch;
  const matchExpression =
    selection.filterSteps.length === 0
      ? "matches = candidates"
      : nameOnly
        ? `matches = [entity for entity in candidates if getattr(entity, "name", None) == values["name"]]`
        : `matches = _component_matches(candidates, (${selection.filterSteps
            .map(({ key }) =>
              key === "name"
                ? `lambda entity: _entity_name_reasons(getattr(entity, "name", None), _STYLES_REPORT_CAST("str", values["name"]))`
                : `lambda entity: _component_attribute_reasons(entity, _STYLES_REPORT_CAST("Sequence[_EntityAttributePredicate]", values["attributes"]))`
            )
            .join(", ")}))`;
  const expectation =
    selection.expectSymbol === "_entity_count_interval_exact"
      ? "len(matches) == expected[0]"
      : "_entity_in(len(matches), expected)";
  return [
    candidateSource.trimEnd(),
    "",
    `def _reference_query_query_for_plan_${index}(ctx: "CadContext", data: "JsonObject") -> "tuple[list[adsk.core.Base], JsonRecord]":`,
    `    expected = _component_query_fields(data, ${selection.expectSymbol}, ${expected})`,
    `    filters = _component_filter_fields(data.get("filters", {}), allowed=${JSON.stringify(selection.filterKeys)})`,
    `    values = _component_filter_values(filters, (${validators},))`,
    "    _component_query_identity(ctx)",
    `    candidates = _reference_query_candidates_for_plan_${index}(ctx, data)`,
    `    ${matchExpression}`,
    `    success = ${expectation}`,
    "    _component_query_identity(ctx)",
    `    return matches, {"success": success, "status": "pass" if success else "fail", "count": len(matches)}`,
    "",
    `def _reference_query_resolve_for_plan_${index}(ctx: "CadContext", ref: "JsonObject", kind: "str | None" = None) -> "adsk.core.Base":`,
    `    return _entity_resolve_reference_impl(ctx, ref, kind, _reference_query_query_for_plan_${index})`,
    "",
  ].join("\n");
};

const uniqueDefinitions = (
  ...groups: readonly (readonly CadSourceDefinition[])[]
): readonly CadSourceDefinition[] => [
  ...new Map(
    groups.flat().map((definition) => [definition.symbol, definition])
  ).values(),
];

const uniqueSources = (
  ...groups: readonly (readonly CadSourceReference[])[]
): readonly CadSourceReference[] => [
  ...new Map(groups.flat().map((source) => [source.symbol, source])).values(),
];

const rowKinds: readonly StyleKind[] = [
  "component",
  "body",
  "face",
  "occurrence",
];

const basicContextProjection = cadEntityContextMethodProjection([
  "assert_identity",
  "resolve",
  "ref",
  "record_profile_selection",
  "_scope",
  "entities",
  "proxy",
]);

const needsBasicContext = (input: CadMethodBuildInput): boolean =>
  (readInput(input.data).refs ?? []).some(
    (reference) => !("token" in reference) && !("query" in reference)
  );

const needsQueryContext = (
  input: CadMethodBuildInput,
  plans: readonly PlannedQuery[]
): boolean => {
  const refs = readInput(input.data).refs ?? [];
  return plans.some(
    ({ plan, referenceIndexes }) =>
      plan.requiresReferenceResolution ||
      referenceIndexes.some((index) => !("query" in refs[index]!))
  );
};

const roots = (
  input: CadMethodBuildInput,
  aliases?: CadAliasSnapshot
): readonly string[] => {
  const options = readInput(input.data);
  const plans = queryPlans(input, aliases);
  const pin = documentPinPlan(input);
  const result = new Set<string>([
    "_styles_report_assert_identity",
    "_styles_report_analysis",
    "_styles_report_finalize",
    "_cad_document_design",
    ...pin.roots,
  ]);
  if (options.refs === undefined) {
    result.add("_styles_report_inventory");
    for (const kind of rowKinds) result.add(`_styles_report_${kind}_row`);
  } else {
    result.add("_STYLES_REPORT_CAST");
    for (const reference of options.refs) {
      const kinds = reference.kind ? [reference.kind] : rowKinds;
      for (const kind of kinds) {
        result.add(`_styles_report_${kind}_row`);
        if (kind === "body" || kind === "face" || kind === "occurrence")
          result.add("_styles_report_component_ref");
        if (kind === "body" || kind === "face")
          result.add("_styles_report_occurrence_ref");
      }
      if ("token" in reference) {
        result.add("_styles_report_unique");
        result.add("_styles_report_kind");
      } else if (reference.kind === undefined) {
        result.add("_styles_report_kind");
      }
      if ("path" in reference && reference.path !== undefined)
        result.add("_styles_report_occurrence_candidates");
    }
  }
  for (const { plan } of plans) {
    for (const root of plan.roots) result.add(root);
  }
  if (
    plans.some(
      ({ plan, referenceIndexes }) =>
        !plan.requiresReferenceResolution &&
        referenceIndexes.some((index) => "query" in options.refs![index]!)
    )
  ) {
    for (const root of cadEntityRootBodyContextPlan.roots) result.add(root);
  }
  if (needsBasicContext(input) && !needsQueryContext(input, plans)) {
    for (const root of basicContextProjection.roots) result.add(root);
    result.add("_cad_resolve_basic_reference_full");
    result.add("_cad_basic_reference_ref_full");
  }
  if (needsQueryContext(input, plans)) result.add("_cad_entity_query_context");
  if (aliases && Object.keys(aliases).length) {
    if (Object.values(aliases).some((value) => value !== null))
      result.add("_cad_alias_assert_current");
    if (Object.values(aliases).includes(null))
      result.add("_cad_alias_assert_absent");
  }
  return [...result];
};

const typeCheckingSources = [
  ...cadDocumentPinTypingSources,
  ...cadDocumentTypingSources.filter(
    ({ symbol }) =>
      symbol === "_CAD_FUSION" ||
      symbol === "_CAD_PROTOCOL" ||
      symbol === "Callable" ||
      symbol === "_CadProducts"
  ),
];

const stylesReportTypesFor = (
  input: CadMethodBuildInput
): ReadonlySet<string> => {
  const options = readInput(input.data);
  const selected = new Set([
    "_StylesReportCollection",
    "_StylesReportStyleValue",
    "_StylesReportProperty",
    "_StylesReportPropertyCollection",
    "_StylesReportComponent",
    "_StylesReportMaterial",
    "_StylesReportStyleDesign",
    "_StylesReportIdentityDocument",
    "_StylesReportIdentityDesign",
    "_StylesReportDesign",
  ]);
  if (options.refs === undefined) {
    for (const type of [
      "_StylesReportInventoryComponent",
      "_StylesReportInventoryRoot",
      "_StylesReportInventoryDesign",
      "_StylesReportInventoryBody",
      "_StylesReportBody",
      "_StylesReportFace",
      "_StylesReportOccurrence",
    ])
      selected.add(type);
    return selected;
  }
  for (const reference of options.refs) {
    const kinds = reference.kind ? [reference.kind] : rowKinds;
    if (reference.kind === undefined || "token" in reference)
      selected.add("_StylesReportKind");
    for (const kind of kinds) {
      if (kind === "body") {
        selected.add("_StylesReportBody");
        selected.add("_StylesReportOccurrence");
      } else if (kind === "face") {
        selected.add("_StylesReportFace");
        selected.add("_StylesReportBody");
        selected.add("_StylesReportOccurrence");
      } else if (kind === "occurrence") {
        selected.add("_StylesReportOccurrence");
      }
    }
  }
  return selected;
};

const stylesReportTypingSourcesFor = (
  input: CadMethodBuildInput
): readonly CadSourceReference[] => {
  const types = stylesReportTypesFor(input);
  return stylesReportTypingSources.filter(
    ({ symbol }) =>
      symbol === "_STYLES_REPORT_TYPE_CHECKING" ||
      symbol === "_STYLES_REPORT_CAST" ||
      symbol === "_STYLES_REPORT_SEQUENCE" ||
      symbol === "math" ||
      types.has(symbol)
  );
};

const typeSources = (
  input: CadMethodBuildInput,
  aliases?: CadAliasSnapshot
): readonly CadSourceReference[] => {
  const plans = queryPlans(input, aliases);
  return uniqueSources(
    typeCheckingSources,
    stylesReportTypingSourcesFor(input),
    ...(plans.length ? [cadEntityRootBodyContextPlan.typingSources] : []),
    ...plans.map(({ plan }) => plan.typingSources),
    ...(needsBasicContext(input) && !needsQueryContext(input, plans)
      ? [basicContextProjection.typeCheckSources]
      : [])
  );
};

const selectSourcePlan = (
  input: CadMethodBuildInput,
  aliases?: CadAliasSnapshot
) => {
  const plans = queryPlans(input, aliases);
  const useBasicProjection =
    needsBasicContext(input) && !needsQueryContext(input, plans);
  const bodyScope = plans.some(({ plan }) =>
    plan.roots.includes("_reference_query_scope_body")
  );
  return {
    definitions: uniqueDefinitions(
      cadDocumentPinDefinitions,
      definitions,
      cadEntityRootBodyContextPlan.definitions,
      ...plans.map(({ plan }) => plan.definitions),
      ...(useBasicProjection ? [basicContextProjection.definitions] : []),
      ...(bodyScope
        ? [
            [
              definitions.find(
                ({ symbol }) => symbol === "_reference_query_scope_body"
              )!,
            ],
          ]
        : [])
    ),
    sources: uniqueSources(
      cadDocumentPinSources,
      sources,
      cadEntityRootBodyContextPlan.sources,
      ...plans.map(({ plan }) => plan.sources),
      ...(useBasicProjection ? [basicContextProjection.sources] : []),
      ...(bodyScope
        ? [
            [
              sources.find(
                ({ symbol }) => symbol === "_reference_query_scope_body"
              )!,
            ],
          ]
        : [])
    ),
  };
};

const typeCheckSources = (
  input: CadMethodBuildInput,
  aliases?: CadAliasSnapshot
): readonly CadSourceReference[] => {
  const plans = queryPlans(input, aliases);
  return needsBasicContext(input) && !needsQueryContext(input, plans)
    ? basicContextProjection.typeCheckSources
    : [];
};

const buildWrapper = (
  input: CadMethodBuildInput,
  aliases?: CadAliasSnapshot
): string => {
  const options = readInput(input.data);
  const plans = queryPlans(input, aliases);
  const basicContext = needsBasicContext(input);
  const queryContext = needsQueryContext(input, plans);
  const hasContext = basicContext || queryContext;
  const pin = JSON.stringify(input.document);
  if (!pin) throw new Error("styles.report requires an exact document pin");
  const pinPlan = documentPinPlan(input);
  const lines = [
    ...plans.map(({ plan }, index) =>
      renamedQuerySource(plan, index).trimEnd()
    ),
    ...(queryContext
      ? [
          "",
          'def _styles_report_resolve_query(ctx: object, ref: "JsonObject", kind: "str | None" = None) -> "adsk.core.Base":',
          '    query = ref.get("query")',
          "    if not isinstance(query, dict):",
          '        raise ValueError("Reference query must be an object")',
          "    query = dict(query)",
          "    required_kind = kind or ref.get('kind')",
          "    if kind and ref.get('kind', kind) != kind:",
          '        raise ValueError("Reference kind conflicts with required kind")',
          "    if required_kind:",
          "        if query.get('kind', required_kind) != required_kind:",
          '            raise ValueError("Query kind conflicts with required reference kind")',
          "        query['kind'] = required_kind",
          "    if 'expect' not in query and not query.get('unique'):",
          "        query['expect'] = 1",
          ...plans.flatMap(({ query, plan }, index) => [
            `    if query == ${pythonLiteral(queryForDispatch(query))}:`,
            `        return _reference_query_resolve_for_plan_${index}(${plan.componentSelection ? '_STYLES_REPORT_CAST("CadContext", ctx)' : "ctx"}, ref, kind)`,
          ]),
          '    raise ValueError("Reference query was not admitted for this report")',
        ]
      : []),
    ...(plans.length ? [""] : []),
    "import adsk.core",
    ...(plans.length || hasContext ? [] : ["import json"]),
    `pin: dict[str, object] = ${pythonLiteral(input.document as unknown as JsonValue)}`,
    "app = adsk.core.Application.get()",
    ...pinPlan.selectionLines({ app: "app", pin: "pin" }),
    'design: "_StylesReportDesign" = _STYLES_REPORT_CAST("_StylesReportDesign", _cad_document_design(doc))',
    "root = design.rootComponent",
    `_styles_report_assert_identity(doc, design, ${JSON.stringify(input.document.creationId)})`,
  ];
  if (queryContext) {
    lines.push(
      'ctx = _cad_entity_query_context(_STYLES_REPORT_CAST("adsk.core.Document", doc), _STYLES_REPORT_CAST("adsk.fusion.Design", design), _styles_report_resolve_query)'
    );
    lines.push(
      `setattr(ctx, "basic_reference_aliases", _STYLES_REPORT_CAST("Mapping[str, str | None]", ${pythonLiteral(aliases ?? {})}))`
    );
  } else if (basicContext) {
    lines.push(
      `ctx = CadContext(_STYLES_REPORT_CAST("adsk.core.Document", doc), _STYLES_REPORT_CAST("adsk.fusion.Design", design), _cad_resolve_basic_reference_full, _cad_basic_reference_ref_full, _STYLES_REPORT_CAST("Mapping[str, str | None]", ${pythonLiteral(aliases ?? {})}), True, True)`
    );
  }
  if (hasContext) {
    lines.push("ctx.assert_identity()");
    if (aliases !== undefined)
      lines.push(...cadAliasObservationGuardLines(aliases, "ctx.root"));
  }
  const requestedKinds =
    options.refs === undefined
      ? rowKinds
      : [
          ...new Set(
            options.refs.flatMap((reference) =>
              reference.kind === undefined ? rowKinds : [reference.kind]
            )
          ),
        ];
  if (
    requestedKinds.some((kind) => ["body", "face", "occurrence"].includes(kind))
  )
    lines.push(
      "if TYPE_CHECKING:",
      "    _styles_report_occurrence_type: _StylesReportOccurrence"
    );

  if (options.refs === undefined) {
    lines.push(
      'components, bodies, faces, occurrences = _styles_report_inventory(_STYLES_REPORT_CAST("_StylesReportInventoryDesign", design))',
      "rows = [",
      "    *[_styles_report_body_row(body, root) for body in bodies],",
      "    *[_styles_report_component_row(component, root) for component in components],",
      "    *[_styles_report_face_row(face, root) for face in faces],",
      "    *[_styles_report_occurrence_row(occurrence, root) for occurrence in occurrences],",
      "]",
      "definitions = [_styles_report_component_ref(component, root) for component in components]"
    );
  } else {
    lines.push(
      "rows: list[dict[str, object]] = []",
      'definition_entities: list["_StylesReportComponent"] = []'
    );
    options.refs.forEach((reference, index) => {
      if ("query" in reference) {
        const query =
          reference.kind !== undefined &&
          !Object.hasOwn(reference.query, "kind")
            ? { ...reference.query, kind: reference.kind }
            : reference.query;
        const resolverIndex = plans.findIndex(
          (plan) => JSON.stringify(plan.query) === JSON.stringify(query)
        );
        if (resolverIndex < 0)
          throw new Error("Missing styles.report query resolver");
        if (queryContext) {
          lines.push(
            `entity_${index} = ctx.resolve(${pythonLiteral(reference.value)}, ${pythonLiteral(reference.kind ?? null)})`
          );
        } else {
          const contextType = plans[resolverIndex]?.plan.componentSelection
            ? `_STYLES_REPORT_CAST("CadContext", query_context_${index})`
            : `query_context_${index}`;
          lines.push(
            `query_context_${index} = _cad_entity_root_body_context(_STYLES_REPORT_CAST("adsk.core.Document", doc), _STYLES_REPORT_CAST("adsk.fusion.Design", design))`,
            `entity_${index} = _reference_query_resolve_for_plan_${resolverIndex}(${contextType}, ${pythonLiteral(reference.value)}, ${pythonLiteral(reference.kind ?? null)})`
          );
        }
      } else if ("token" in reference && reference.path !== undefined) {
        lines.push(
          `token_candidates_${index} = _styles_report_occurrence_candidates(root, ${JSON.stringify(reference.token)}, ${JSON.stringify(reference.path)})`
        );
      } else if ("token" in reference) {
        lines.push(
          `token_candidates_${index} = list(design.findEntityByToken(${JSON.stringify(reference.token)}))`
        );
      } else {
        if (!hasContext)
          throw new Error(
            "Named styles.report ref requires a resolver context"
          );
        lines.push(
          `entity_${index} = ctx.resolve(${pythonLiteral(reference.value)}, ${pythonLiteral(reference.kind ?? null)})`
        );
      }
      if ("token" in reference && reference.kind !== undefined) {
        lines.push(
          `token_candidates_${index} = [entity for entity in token_candidates_${index} if _styles_report_kind(_STYLES_REPORT_CAST("_StylesReportKind", entity)) == ${JSON.stringify(reference.kind)}]`
        );
      }
      if ("token" in reference)
        lines.push(
          `entity_${index} = _STYLES_REPORT_CAST("adsk.core.Base", _styles_report_unique(token_candidates_${index}, "Entity token"))`,
          `if not entity_${index}.isValid:`,
          `    raise ValueError("Invalid entity; re-query current topology")`
        );
      const kinds = reference.kind ? [reference.kind] : rowKinds;
      if (reference.kind === undefined) {
        lines.push(
          `kind_${index} = _styles_report_kind(_STYLES_REPORT_CAST("_StylesReportKind", entity_${index}))`,
          `if kind_${index} not in ("component", "body", "face", "occurrence"):`,
          `    raise ValueError("Unsupported target kind: " + kind_${index})`
        );
      }
      for (const kind of kinds) {
        const condition =
          reference.kind === undefined ? `kind_${index} == "${kind}"` : "True";
        const typeName =
          kind === "component"
            ? "_StylesReportComponent"
            : kind === "body"
              ? "_StylesReportBody"
              : kind === "face"
                ? "_StylesReportFace"
                : "_StylesReportOccurrence";
        const entityName = `${kind}_${index}`;
        lines.push(
          ...(condition === "True" ? [] : [`if ${condition}:`]),
          `${condition === "True" ? "" : "    "}${entityName} = _STYLES_REPORT_CAST("${typeName}", entity_${index})`,
          `${condition === "True" ? "" : "    "}rows.append(_styles_report_${kind}_row(${entityName}, root))`
        );
        if (kind !== "occurrence") {
          const definition =
            kind === "component"
              ? entityName
              : kind === "body"
                ? `${entityName}.parentComponent`
                : `${entityName}.body.parentComponent`;
          lines.push(
            `${condition === "True" ? "" : "    "}definition_entities.append(${definition})`
          );
        }
      }
    });
    lines.push(
      ...(hasContext
        ? [
            ...(aliases !== undefined
              ? cadAliasObservationGuardLines(aliases, "ctx.root")
              : []),
            "ctx.assert_identity()",
          ]
        : []),
      'unique_definitions: list["_StylesReportComponent"] = []',
      "for definition in definition_entities:",
      "    if not any(definition == item for item in unique_definitions):",
      "        unique_definitions.append(definition)",
      "definitions = [_styles_report_component_ref(definition, root) for definition in unique_definitions]"
    );
  }

  lines.push(
    "appearance_count, material_count, duplicate_names, duplicate_ids, density = _styles_report_analysis(design)",
    `_styles_report_assert_identity(doc, design, ${JSON.stringify(input.document.creationId)})`,
    "_styles_report_result = _styles_report_finalize(doc, root, rows, definitions, appearance_count, material_count, duplicate_names, duplicate_ids, density)",
    "print(json.dumps(_styles_report_result, allow_nan=False))",
    ""
  );
  return lines.join("\n");
};

const createStylesReportMethod = (
  aliases?: CadAliasSnapshot
): CadMethodModule => ({
  operation: "styles.report",
  resultMode: "none",
  activateDocument: false,
  roots: (input) => roots(input, aliases),
  conditions: (input) => documentPinPlan(input).conditions,
  definitions: [...cadDocumentPinDefinitions, ...definitions],
  sources: [...cadDocumentPinSources, ...sources],
  selectSourcePlan: (input) => selectSourcePlan(input, aliases),
  typingSources: (input) => typeSources(input, aliases),
  typeCheckSources: (input) => typeCheckSources(input, aliases),
  buildWrapper: (input) => buildWrapper(input, aliases),
  createObservedPlanner: ({ sourceRoot, build }) => {
    const observation = createCadAliasObservationPreparer({ sourceRoot });
    return createCadObservedAliasPlanner({
      build,
      reference: (root: CadObservedRoot): JsonValue => {
        const refs = readInput(root.input.data).refs;
        if (refs === undefined) return null;
        return {
          query: {
            kind: "component",
            filters: {
              adjacency: {
                refs: refs.map((reference) => reference.value),
              },
            },
          },
        };
      },
      observation,
      execution: (
        root: CadObservedRoot,
        snapshot: CadAliasSnapshot,
        _queries: readonly JsonValue[],
        index: number
      ) => {
        const runtime = createCadRuntime({
          sourceRoot,
          methods: [createStylesReportMethod(snapshot)],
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
    });
  },
});

export const cadMethod: CadMethodModule = createStylesReportMethod();
