import type { JsonValue } from "../../contracts";
import {
  createCadAliasObservationPreparer,
  cadAliasObservationGuardLines,
} from "../alias-observation-preparer";
import { createCadRuntime } from "../compiler";
import { cadObservedChildRequestId } from "../observed-advance";
import type { CadObservedRoot } from "../observed-advance";
import type { CadAliasSnapshot } from "../routing/alias-observations";
import { reduceCadObservedAliasBatchPrefix } from "../observed-alias-prefix";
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
  cadEntityContextSources,
  cadEntityContextTypingSources,
} from "./shared/entity-context";
import {
  cadReferenceQueryCandidateResolverSource,
  cadReferenceQueryPlan,
  cadReferenceQueryResolverSource,
  type CadReferenceQueryPlan,
} from "./shared/reference-query-plan";

const filename = "src/cad/methods/visibility-finalize.py";
const sourceId = (symbol: string) => `visibility.finalize.${symbol}`;

const symbols = [
  "_VISIBILITY_LIMITATIONS",
  "_VisibilityContext",
  "_visibility_identity",
  "_visibility_contract",
  "_visibility_health_name",
  "_visibility_health_check",
  "_visibility_chain",
  "_visibility_snapshot",
  "_visibility_restore",
  "_VisibilityUnhealthyHistory",
  "visibility_finalize",
] as const;

const dependencies: Readonly<Record<string, readonly string[]>> = {
  _VISIBILITY_LIMITATIONS: [],
  _VisibilityContext: [],
  _visibility_identity: [],
  _visibility_contract: ["_VISIBILITY_LIMITATIONS", "_visibility_identity"],
  _visibility_health_name: [],
  _visibility_health_check: ["_visibility_health_name"],
  _visibility_chain: [],
  _visibility_snapshot: ["_visibility_chain"],
  _visibility_restore: [],
  _VisibilityUnhealthyHistory: [],
  visibility_finalize: [
    "_VisibilityUnhealthyHistory",
    "_visibility_contract",
    "_visibility_health_check",
    "_visibility_restore",
    "_visibility_snapshot",
  ],
};

const methodDefinitions: readonly CadSourceDefinition[] = symbols.map(
  (symbol) => ({
    symbol,
    sourceId: sourceId(symbol),
    dependencies: dependencies[symbol]!.map((dependency) => ({
      symbol: dependency,
    })),
  })
);

const methodSources: readonly CadSourceReference[] = symbols.map((symbol) => ({
  id: sourceId(symbol),
  filename,
  symbol,
}));

const aliasSymbols = new Set([
  "_cad_alias_assert_absent",
  "_cad_alias_assert_current",
  "_CAD_ALIAS_GROUP",
]);

const aliasDefinitions = cadEntityAliasDefinitions.filter(({ symbol }) =>
  aliasSymbols.has(symbol)
);

const aliasSources = cadEntityAliasSources.filter(({ symbol }) =>
  aliasSymbols.has(symbol)
);

const record = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === "object" && !Array.isArray(value);

const inputData = (input: CadMethodBuildInput): Record<string, unknown> => {
  if (!record(input.data))
    throw new Error("visibility.finalize data must be an object");
  const data = input.data;
  if (
    Object.keys(data).some(
      (key) => !["hide", "show", "recompute", "checkHealth"].includes(key)
    )
  )
    throw new Error("visibility.finalize data contains an unknown field");
  const hide = Object.hasOwn(data, "hide") ? data["hide"] : [];
  const show = Object.hasOwn(data, "show") ? data["show"] : [];
  if (!Array.isArray(hide) || !Array.isArray(show))
    throw new Error("hide and show must be arrays");
  if (hide.length === 0 && show.length === 0)
    throw new Error("visibility.finalize requires hide and/or show refs");
  for (const [key, value] of [
    ["recompute", Object.hasOwn(data, "recompute") ? data["recompute"] : true],
    [
      "checkHealth",
      Object.hasOwn(data, "checkHealth") ? data["checkHealth"] : true,
    ],
  ] as const)
    if (typeof value !== "boolean") throw new Error(`${key} must be boolean`);
  return data;
};

const referenceSlots = (input: CadMethodBuildInput) => {
  const data = inputData(input);
  const refs = [
    ...((data["hide"] as JsonValue[] | undefined) ?? []),
    ...((data["show"] as JsonValue[] | undefined) ?? []),
  ];
  return refs.map((reference) => ({
    reference,
    ...(record(reference) && typeof reference["kind"] === "string"
      ? { expectedKind: reference["kind"] }
      : {}),
  }));
};

const normalizeNameReference = (
  value: unknown
): { readonly name: string; readonly kind?: string } => {
  const reference = typeof value === "string" ? { name: value } : value;
  if (
    !record(reference) ||
    Object.keys(reference).some((key) => !["name", "kind"].includes(key)) ||
    typeof reference["name"] !== "string" ||
    !reference["name"] ||
    (reference["kind"] !== undefined &&
      (typeof reference["kind"] !== "string" || !reference["kind"]))
  )
    throw new Error(
      "visibility.finalize requires an exact name reference or a root/origin reference"
    );
  return {
    name: reference["name"],
    ...(reference["kind"] === undefined
      ? {}
      : { kind: reference["kind"] as string }),
  };
};

const pythonLiteral = (value: unknown): string => {
  if (value === null || value === undefined) return "None";
  if (value === true) return "True";
  if (value === false) return "False";
  if (typeof value === "string" || typeof value === "number")
    return JSON.stringify(value);
  if (Array.isArray(value))
    return `[${value.map((item) => pythonLiteral(item)).join(", ")}]`;
  if (record(value))
    return `{${Object.entries(value)
      .map(([key, item]) => `${pythonLiteral(key)}: ${pythonLiteral(item)}`)
      .join(", ")}}`;
  throw new Error("Reference is not a JSON value");
};

const uniqueDefinitions = (
  definitions: readonly CadSourceDefinition[]
): readonly CadSourceDefinition[] => {
  const unique = new Map<string, CadSourceDefinition>();
  for (const definition of definitions) {
    const previous = unique.get(definition.symbol);
    if (previous && previous.sourceId !== definition.sourceId)
      throw new Error(`Conflicting CAD definition: ${definition.symbol}`);
    unique.set(definition.symbol, definition);
  }
  return [...unique.values()];
};

const uniqueSources = (
  sources: readonly CadSourceReference[]
): readonly CadSourceReference[] => {
  const unique = new Map<string, CadSourceReference>();
  for (const source of sources) {
    const previous = unique.get(source.id);
    if (
      previous &&
      (previous.filename !== source.filename ||
        previous.symbol !== source.symbol)
    )
      throw new Error(`Conflicting CAD source reference: ${source.id}`);
    unique.set(source.id, source);
  }
  return [...unique.values()];
};

const supportedKinds = new Set([
  "component",
  "occurrence",
  "body",
  "face",
  "edge",
  "vertex",
  "sketch",
  "profile",
  "plane",
  "axis",
  "point",
  "parameter",
  "feature",
]);

const entityCollectionLines = (kinds: readonly (string | undefined)[]) => {
  const uniqueKinds = [...new Set(kinds)];
  if (
    uniqueKinds.some((kind) => kind !== undefined && !supportedKinds.has(kind))
  )
    throw new Error("Unsupported entity reference kind");
  const lines = [
    "def _visibility_entities(kind: str | None, component: 'adsk.fusion.Component', occurrence: 'adsk.fusion.Occurrence | None') -> 'list[CadEntity]':",
  ];
  const emit = (kind: string | undefined, body: readonly string[]) => {
    const condition =
      kind === undefined ? "kind is None" : `kind == ${JSON.stringify(kind)}`;
    lines.push(`    if ${condition}:`);
    lines.push(...body.map((line) => `        ${line}`));
  };
  if (uniqueKinds.includes(undefined)) {
    emit(undefined, [
      "entities: list[CadEntity] = _visibility_items(component.bRepBodies)",
      "for collection_name in ('sketches', 'features', 'constructionPlanes', 'constructionAxes', 'constructionPoints'):",
      "    collection = _cad_cast('_CadItemCollection[CadEntity]', getattr(component, collection_name))",
      "    entities.extend(_visibility_items(collection))",
      "return entities",
    ]);
  }
  for (const kind of uniqueKinds.filter(
    (item): item is string => item !== undefined
  )) {
    if (kind === "component") {
      emit(kind, ["return _visibility_items(design.allComponents)"]);
    } else if (kind === "occurrence") {
      emit(kind, ["return _visibility_items(ctx.root.allOccurrences)"]);
    } else if (kind === "parameter") {
      emit(kind, ["return _visibility_items(design.allParameters)"]);
    } else if (kind === "body") {
      emit(kind, ["return _visibility_items(component.bRepBodies)"]);
    } else if (["sketch", "feature", "plane", "axis"].includes(kind)) {
      const property = {
        sketch: "sketches",
        feature: "features",
        plane: "constructionPlanes",
        axis: "constructionAxes",
      }[kind]!;
      emit(kind, [
        `return _visibility_items(getattr(component, ${JSON.stringify(property)}))`,
      ]);
    } else if (kind === "point") {
      emit(kind, [
        "entities: list[CadEntity] = _visibility_items(component.constructionPoints)",
        "for sketch in _visibility_items(component.sketches):",
        "    entities.extend(_visibility_items(sketch.sketchPoints))",
        "return entities",
      ]);
    } else if (kind === "profile") {
      emit(kind, [
        "entities: list[CadEntity] = []",
        "for sketch in _visibility_items(component.sketches):",
        "    entities.extend(_visibility_items(sketch.profiles))",
        "return entities",
      ]);
    } else {
      const collection = { face: "faces", edge: "edges", vertex: "vertices" }[
        kind
      ]!;
      emit(kind, [
        "entities: list[CadEntity] = []",
        "for body in _visibility_items(component.bRepBodies):",
        `    entities.extend(_visibility_items(body.${collection}))`,
        "return entities",
      ]);
    }
  }
  lines.push("    raise ValueError('Unsupported kind: ' + str(kind))", "");
  return lines;
};

const entityExpression = (
  reference: unknown,
  aliases: CadAliasSnapshot,
  aliasTargets: readonly unknown[]
): string => {
  const { name, kind } = normalizeNameReference(reference);
  if (name === "root") {
    if (kind !== undefined && kind !== "component")
      throw new Error("Root reference kind must be component");
    return "_cad_basic_reference_root(ctx)";
  }
  const origins: Readonly<Record<string, string>> = {
    XY: "_cad_basic_reference_origin_xy",
    XZ: "_cad_basic_reference_origin_xz",
    YZ: "_cad_basic_reference_origin_yz",
    X: "_cad_basic_reference_origin_x",
    Y: "_cad_basic_reference_origin_y",
    Z: "_cad_basic_reference_origin_z",
    origin: "_cad_basic_reference_origin_point",
  };
  if (origins[name]) {
    if (
      kind !== undefined &&
      kind !==
        ({
          XY: "plane",
          XZ: "plane",
          YZ: "plane",
          X: "axis",
          Y: "axis",
          Z: "axis",
          origin: "point",
        }[name] as string)
    )
      throw new Error("Origin reference kind conflicts with its target");
    const property: Readonly<Record<string, string>> = {
      XY: "xYConstructionPlane",
      XZ: "xZConstructionPlane",
      YZ: "yZConstructionPlane",
      X: "xConstructionAxis",
      Y: "yConstructionAxis",
      Z: "zConstructionAxis",
      origin: "originConstructionPoint",
    };
    return `ctx.component.${property[name]}`;
  }
  if (kind !== undefined && !supportedKinds.has(kind))
    throw new Error("Unsupported entity reference kind");
  if (
    kind !== undefined &&
    kind !== "component" &&
    kind !== "occurrence" &&
    kind !== "parameter"
  )
    return `_cad_basic_reference_name(_cad_cast('CadContextNameInterface', ctx), ${pythonLiteral({ name, ...(kind ? { kind } : {}) })}, ${pythonLiteral(kind ?? null)}, ctx.component, None, ctx.resolve)`;
  if (kind !== undefined)
    return `_cad_basic_reference_name(_cad_cast('CadContextNameInterface', ctx), ${pythonLiteral({ name, kind })}, ${pythonLiteral(kind)}, ctx.component, None, ctx.resolve)`;
  if (
    aliasTargets.some((target) => {
      try {
        return normalizeNameReference(target).name === name;
      } catch {
        return false;
      }
    })
  )
    return `_cad_basic_reference_name(_cad_cast('CadContextNameInterface', ctx), ${pythonLiteral({ name })}, None, ctx.component, None, ctx.resolve)`;
  if (Object.hasOwn(aliases, name) && aliases[name] !== null)
    return `_cad_basic_reference_name(_cad_cast('CadContextNameInterface', ctx), ${pythonLiteral({ name })}, None, ctx.component, None, ctx.resolve)`;
  return `_cad_basic_reference_name(_cad_cast('CadContextNameInterface', ctx), ${pythonLiteral({ name })}, None, ctx.component, None, ctx.resolve)`;
};

const queryResolverSymbols = [
  "_reference_query_filter_values_for_plan",
  "_reference_query_filter_adjacency_for_plan",
  "_reference_query_reasons_for_plan",
  "_reference_query_nested_reasons_for_plan",
  "_reference_query_frame_matrix_for_plan",
  "_reference_query_adjacent_reasons",
  "_reference_query_candidates_for_plan",
  "_reference_query_resolve_for_plan",
  "_reference_query_query_for_plan",
] as const;

const queryPlanKey = (query: unknown): string => JSON.stringify(query);

const pythonTuple = (values: readonly string[]): string =>
  values.length === 1
    ? `(${JSON.stringify(values[0])},)`
    : `(${values.map((value) => JSON.stringify(value)).join(", ")})`;

const componentNameQueryResolverSource = (
  plan: CadReferenceQueryPlan
): string => {
  const selection = plan.componentSelection;
  if (
    !selection?.directNameMatch ||
    selection.filterKeys.length !== 1 ||
    selection.filterKeys[0] !== "name" ||
    plan.queryFields.some(
      (field) =>
        ![
          "schemaVersion",
          "kind",
          "component",
          "occurrence",
          "scope",
          "instances",
          "filters",
          "expect",
          "unique",
          "groupBy",
        ].includes(field)
    )
  )
    throw new Error(
      "visibility.finalize supports only exact component name query aliases"
    );
  const candidateParameters =
    plan.scopeSymbol === "_component_scope_root"
      ? "ctx: object"
      : 'ctx: object, data: "JsonObject"';
  const candidateSource = cadReferenceQueryCandidateResolverSource(plan)
    .trimEnd()
    .replace(
      `def _reference_query_candidates_for_plan(${candidateParameters})`,
      `def _reference_query_candidates_for_plan(${candidateParameters.replace(
        "ctx: object",
        'ctx: "CadContext"'
      )})`
    );
  const lines = [
    candidateSource,
    "",
    'def _reference_query_query_for_plan(ctx: "CadContext", data: "JsonObject") -> "tuple[list[adsk.core.Base], JsonRecord]":',
    `    _entity_input_keys(data, optional=${pythonTuple(plan.queryFields)})`,
    ...(plan.queryFields.includes("schemaVersion")
      ? [
          "    if 'schemaVersion' in data and (type(data['schemaVersion']) is not int or data['schemaVersion'] != 1):",
          "        raise ValueError('schemaVersion must be 1')",
        ]
      : []),
    ...(plan.queryFields.includes("instances")
      ? [
          "    if 'instances' in data and type(data['instances']) is not bool:",
          "        raise ValueError('instances must be boolean')",
        ]
      : []),
    ...(plan.queryFields.includes("unique")
      ? [
          "    if 'unique' in data and type(data['unique']) is not bool:",
          "        raise ValueError('unique must be boolean')",
        ]
      : []),
    ...(plan.queryFields.includes("unique") &&
    plan.queryFields.includes("expect")
      ? [
          "    if data.get('unique') and 'expect' in data:",
          "        raise ValueError('unique and expect are exclusive')",
        ]
      : []),
    `    expected = ${plan.expectSymbol}(data.get('expect', ${pythonLiteral(selection.defaultExpect)}), 'expect')`,
    "    filters = _entity_json_object(data.get('filters', {}), 'filters')",
    "    _entity_input_keys(filters, required=('name',))",
    "    name = _entity_name_filter(filters['name'])",
    ...(plan.queryFields.includes("groupBy")
      ? [
          "    if 'groupBy' in data:",
          "        _component_group_by_validate(data['groupBy'])",
        ]
      : []),
    "    _component_query_identity(ctx)",
    `    candidates = _reference_query_candidates_for_plan(${plan.scopeSymbol === "_component_scope_root" ? "ctx" : "ctx, data"})`,
    "    matches = [entity for entity in candidates if getattr(entity, 'name', None) == name]",
    ...(plan.expectSymbol === "_entity_count_interval_exact"
      ? ["    passed = len(matches) == expected[0]"]
      : ["    passed = _entity_in(len(matches), expected)"]),
    "    _component_query_identity(ctx)",
    "    result: JsonRecord = {",
    "        'success': passed,",
    "        'status': 'pass' if passed else 'fail',",
    "        'count': len(matches),",
    "        'candidateCount': len(candidates),",
    "        'expect': {'min': expected[0], 'max': expected[1], 'passed': passed},",
    "    }",
    "    return matches, result",
    "",
    'def _reference_query_resolve_for_plan(ctx: object, ref: "JsonObject", kind: "str | None" = None) -> "adsk.core.Base":',
    "    return _entity_resolve_reference_impl(ctx, ref, kind, _reference_query_query_for_plan)",
  ];
  return lines.join("\n") + "\n";
};

const namespaceQueryResolverSource = (
  plan: CadReferenceQueryPlan,
  index: number
): string => {
  let source = plan.componentSelection
    ? componentNameQueryResolverSource(plan)
    : cadReferenceQueryResolverSource(plan);
  for (const symbol of [...queryResolverSymbols].sort(
    (left, right) => right.length - left.length
  ))
    source = source.replaceAll(symbol, `${symbol}_${index}`);
  return source;
};

const referenceQueryPlans = (
  queries: readonly JsonValue[]
): readonly {
  readonly query: JsonValue;
  readonly plan: CadReferenceQueryPlan;
}[] => {
  const unique = new Map<string, JsonValue>();
  for (const query of queries) {
    if (!record(query))
      throw new Error("visibility.finalize observed a malformed query alias");
    unique.set(queryPlanKey(query), query);
  }
  return [...unique.values()].map((query) => ({
    query,
    plan: cadReferenceQueryPlan(query),
  }));
};

const queryReferences = (query: JsonValue): readonly JsonValue[] => {
  const found: JsonValue[] = [];
  const visitQuery = (value: JsonValue | undefined): void => {
    if (!record(value)) return;
    const visitReference = (reference: JsonValue | undefined): void => {
      if (reference === undefined) return;
      found.push(reference);
      if (!record(reference)) return;
      for (const key of ["component", "occurrence", "sketch"])
        if (Object.hasOwn(reference, key))
          visitReference(reference[key] as JsonValue);
      if (Object.hasOwn(reference, "query")) visitQuery(reference["query"]);
    };
    for (const key of ["component", "occurrence"])
      if (Object.hasOwn(value, key)) visitReference(value[key] as JsonValue);
    const scope = value["scope"];
    if (record(scope))
      for (const key of ["component", "occurrence", "body", "feature"])
        if (Object.hasOwn(scope, key)) visitReference(scope[key] as JsonValue);
    const frame = value["frame"];
    if (record(frame))
      for (const key of ["component", "occurrence", "sketch"])
        if (Object.hasOwn(frame, key)) visitReference(frame[key] as JsonValue);
    const filters = value["filters"];
    const adjacency = record(filters) ? filters["adjacency"] : undefined;
    if (record(adjacency) && Array.isArray(adjacency["refs"]))
      for (const reference of adjacency["refs"]) visitReference(reference);
  };
  visitQuery(query);
  return found;
};

const referenceName = (value: unknown): string | undefined =>
  typeof value === "string"
    ? value
    : record(value) && typeof value["name"] === "string"
      ? value["name"]
      : undefined;

const queryReferenceKinds = (query: JsonValue): readonly string[] => {
  const kinds = new Set<string>();
  const visitReference = (
    reference: JsonValue | undefined,
    expected: string
  ) => {
    if (reference === undefined) return;
    kinds.add(expected);
    if (!record(reference)) return;
    if (typeof reference["kind"] === "string") kinds.add(reference["kind"]);
    for (const key of ["component", "occurrence", "sketch"])
      if (Object.hasOwn(reference, key))
        visitReference(
          reference[key] as JsonValue,
          key === "sketch" ? "sketch" : key
        );
    if (Object.hasOwn(reference, "query")) visitQuery(reference["query"]);
  };
  const visitQuery = (value: JsonValue | undefined): void => {
    if (!record(value)) return;
    for (const key of ["component", "occurrence"])
      if (Object.hasOwn(value, key))
        visitReference(value[key] as JsonValue, key);
    const scope = value["scope"];
    if (record(scope))
      for (const key of ["component", "occurrence", "body", "feature"])
        if (Object.hasOwn(scope, key))
          visitReference(scope[key] as JsonValue, key);
    const frame = value["frame"];
    if (record(frame))
      for (const key of ["component", "occurrence", "sketch"])
        if (Object.hasOwn(frame, key))
          visitReference(frame[key] as JsonValue, key);
    const filters = value["filters"];
    const adjacency = record(filters) ? filters["adjacency"] : undefined;
    if (record(adjacency) && Array.isArray(adjacency["refs"])) {
      const adjacencyKind =
        typeof adjacency["kind"] === "string" ? adjacency["kind"] : "face";
      for (const reference of adjacency["refs"])
        visitReference(reference, adjacencyKind);
    }
  };
  visitQuery(query);
  return [...kinds];
};

const resolverSource = (
  queryPlans: readonly {
    readonly query: JsonValue;
    readonly plan: CadReferenceQueryPlan;
  }[],
  references: readonly unknown[],
  hasTokenReference: boolean,
  needsScope: boolean
): readonly string[] => {
  const specialSymbols: Readonly<Record<string, string>> = {
    root: "_cad_basic_reference_root",
    XY: "_cad_basic_reference_origin_xy",
    XZ: "_cad_basic_reference_origin_xz",
    YZ: "_cad_basic_reference_origin_yz",
    X: "_cad_basic_reference_origin_x",
    Y: "_cad_basic_reference_origin_y",
    Z: "_cad_basic_reference_origin_z",
    origin: "_cad_basic_reference_origin_point",
  };
  const specialKinds: Readonly<Record<string, string>> = {
    root: "component",
    XY: "plane",
    XZ: "plane",
    YZ: "plane",
    X: "axis",
    Y: "axis",
    Z: "axis",
    origin: "point",
  };
  const specialNames = new Set(
    references
      .map(referenceName)
      .filter((name): name is string => name !== undefined)
  );
  const hasNamedReference = references.some((reference) => {
    const name = referenceName(reference);
    return typeof name === "string" && !Object.hasOwn(specialSymbols, name);
  });
  const hasSpecialReference = [...specialNames].some((name) =>
    Object.hasOwn(specialSymbols, name)
  );
  const lines = [
    "def _visibility_resolve_reference(ctx: _VisibilityContext, reference: object, kind: str | None = None) -> CadEntity:",
    "    if isinstance(reference, dict) and 'query' in reference:",
    "        query = _cad_cast('JsonValue', reference['query'])",
  ];
  for (const [index, { query }] of queryPlans.entries())
    lines.push(
      `        if query == ${pythonLiteral(query)}:`,
      `            return _reference_query_resolve_for_plan_${index}(ctx, _cad_cast('JsonObject', reference), kind)`,
      `        if kind is not None and isinstance(query, dict) and 'kind' not in query and {**query, 'kind': kind} == ${pythonLiteral(query)}:`,
      `            return _reference_query_resolve_for_plan_${index}(ctx, _cad_cast('JsonObject', reference), kind)`
    );
  lines.push(
    "        raise ValueError('Reference query was not included in the observed query plan')"
  );
  if (hasTokenReference)
    lines.push(
      "    if isinstance(reference, dict) and 'token' in reference:",
      "        data = _cad_cast('JsonObject', reference)",
      ...(needsScope
        ? [
            "        component, occurrence = _cad_basic_reference_scope(_cad_cast('CadContextScopeInterface', ctx), data)",
          ]
        : ["        component, occurrence = ctx.component, ctx.occurrence"]),
      "        return _cad_basic_reference_token(_cad_cast('CadContextTokenInterface', ctx), data, kind, component, occurrence)"
    );
  if (hasNamedReference || hasSpecialReference) {
    lines.push(
      "    if isinstance(reference, str):",
      "        data: JsonObject = {'name': reference}",
      "    elif isinstance(reference, dict) and 'name' in reference:",
      "        data = _cad_cast('JsonObject', reference)",
      "    else:",
      "        raise TypeError('Observed reference form is not supported by visibility.finalize')",
      "    name = _cad_cast('str', data['name'])",
      "    reference_kind = data.get('kind')",
      "    if reference_kind is not None and not isinstance(reference_kind, str):",
      "        raise ValueError('Reference kind must be a string')",
      "    if kind is not None and reference_kind is not None and kind != reference_kind:",
      "        raise ValueError('Reference kind conflicts with required kind')",
      "    resolved_kind = kind or reference_kind"
    );
    for (const [name, symbol] of Object.entries(specialSymbols))
      if (specialNames.has(name))
        lines.push(
          `    if name == ${JSON.stringify(name)}:`,
          `        if resolved_kind is not None and resolved_kind != ${JSON.stringify(specialKinds[name])}:`,
          "            raise ValueError('Reference kind conflicts with its target')",
          ...(name === "root"
            ? [
                `        return ${symbol}(_cad_cast('CadContextRootInterface', ctx))`,
              ]
            : [`        return ${symbol}(ctx.component, ctx.occurrence)`])
        );
    if (hasNamedReference)
      lines.push(
        `    if name in ${pythonLiteral([...Object.keys(specialSymbols)])}:`,
        "        raise ValueError('Reference name was not included in the observed plan')",
        "    component, occurrence = _cad_basic_reference_scope(_cad_cast('CadContextScopeInterface', ctx), data)",
        "    return _cad_basic_reference_name(_cad_cast('CadContextNameInterface', ctx), data, resolved_kind, component, occurrence, ctx.resolve)"
      );
    else
      lines.push(
        "    raise ValueError('Reference name was not included in the observed plan')"
      );
  } else {
    lines.push(
      "    raise TypeError('Observed reference form is not supported by visibility.finalize')"
    );
  }
  return lines;
};

const buildPreparedMethod = (
  sourceRoot: string,
  input: CadMethodBuildInput,
  aliases: CadAliasSnapshot,
  aliasTargets: readonly unknown[],
  queryPlans: ReturnType<typeof referenceQueryPlans>
): CadMethodModule => {
  const data = inputData(input);
  const hide = (data["hide"] as unknown[] | undefined) ?? [];
  const show = (data["show"] as unknown[] | undefined) ?? [];
  const refs = [...hide, ...show];
  const normalized = refs.map((reference) => normalizeNameReference(reference));
  const targetKinds: (string | undefined)[] = normalized.map(
    ({ kind }) => kind
  );
  for (const target of aliasTargets) {
    if (record(target) && Object.hasOwn(target, "query")) continue;
    targetKinds.push(normalizeNameReference(target).kind);
  }
  const kinds = [...new Set(targetKinds)];
  if (
    aliasTargets.some((target) => {
      if (record(target) && Object.hasOwn(target, "query")) return false;
      const { name, kind } = normalizeNameReference(target);
      return (
        kind === undefined &&
        !["root", "XY", "XZ", "YZ", "X", "Y", "Z", "origin"].includes(name)
      );
    })
  )
    kinds.push(undefined);
  if (kinds.includes(undefined)) {
    kinds.push("component", "occurrence");
  }
  const queryRefValues = queryPlans.flatMap(({ query }) =>
    queryReferences(query)
  );
  const resolverReferences = [...aliasTargets, ...queryRefValues];
  if (
    resolverReferences.some(
      (reference) =>
        !(
          typeof reference === "string" ||
          (record(reference) &&
            (typeof reference["name"] === "string" ||
              Object.hasOwn(reference, "query") ||
              Object.hasOwn(reference, "token")))
        )
    )
  )
    throw new Error(
      "visibility.finalize observed a reference form without an exact resolver closure"
    );
  const resolverReferenceNames = resolverReferences
    .map(referenceName)
    .filter((name): name is string => name !== undefined);
  const specialReferenceNames = new Set([
    "root",
    "XY",
    "XZ",
    "YZ",
    "X",
    "Y",
    "Z",
    "origin",
  ]);
  const hasNamedResolverReference = resolverReferenceNames.some(
    (name) => !specialReferenceNames.has(name)
  );
  const planNeedsScope = (plan: CadReferenceQueryPlan): boolean =>
    plan.componentSelection
      ? plan.scopeSymbol !== "_component_scope_root"
      : plan.scopeSymbol !== "_reference_query_scope_root";
  const hasTokenReference = resolverReferences.some(
    (reference) => record(reference) && Object.hasOwn(reference, "token")
  );
  const needsScope =
    hasNamedResolverReference ||
    resolverReferences.some(
      (reference) =>
        record(reference) &&
        (Object.hasOwn(reference, "component") ||
          Object.hasOwn(reference, "occurrence"))
    ) ||
    queryPlans.some(({ plan }) => planNeedsScope(plan));
  const hasAliasTargets = aliasTargets.length > 0;
  const hasResolver = hasAliasTargets || queryPlans.length > 0;
  const pin = cadDocumentPinPlan(input.document, {
    narrowNameCID: true,
    knownPinDictionary: true,
  });
  const guards = cadAliasObservationGuardLines(aliases);
  const aliasNames = Object.keys(aliases);
  const contextRootSymbols = [
    "_cad_basic_reference_name",
    "_cad_basic_reference_ref_full",
    ...(normalized.some(({ name }) => name === "root") ||
    resolverReferenceNames.includes("root")
      ? ["_cad_basic_reference_root"]
      : []),
    ...[
      ...normalized.map(({ name }) => name),
      ...resolverReferenceNames,
    ].flatMap((name) => {
      const originSymbols: Readonly<Record<string, string>> = {
        XY: "_cad_basic_reference_origin_xy",
        XZ: "_cad_basic_reference_origin_xz",
        YZ: "_cad_basic_reference_origin_yz",
        X: "_cad_basic_reference_origin_x",
        Y: "_cad_basic_reference_origin_y",
        Z: "_cad_basic_reference_origin_z",
        origin: "_cad_basic_reference_origin_point",
      };
      return originSymbols[name] ? [originSymbols[name]!] : [];
    }),
    ...(needsScope ? ["_cad_basic_reference_scope"] : []),
    ...(hasTokenReference ? ["_cad_basic_reference_token"] : []),
  ];
  const aliasGuardRoots = [
    ...(aliasNames.some((name) => aliases[name] === null)
      ? ["_cad_alias_assert_absent"]
      : []),
    ...(aliasNames.some((name) => aliases[name] !== null)
      ? ["_cad_alias_assert_current"]
      : []),
  ];
  const aliasTargetKinds = aliasTargets.flatMap((target) =>
    record(target) && Object.hasOwn(target, "query")
      ? []
      : [normalizeNameReference(target).kind]
  );
  const allKinds = [...new Set([...kinds, ...aliasTargetKinds])];
  for (const { query } of queryPlans) {
    allKinds.push(...queryReferenceKinds(query));
  }
  const queryResolverLines = queryPlans.flatMap(({ plan }, index) => [
    namespaceQueryResolverSource(plan, index),
  ]);
  const queryNeedsEntityProxy = queryPlans.some(
    ({ plan }) =>
      !plan.componentSelection &&
      ([
        "_reference_query_topology_candidates",
        "_reference_query_candidates_body",
        "_reference_query_candidates_member",
        "_reference_query_candidates_profile",
        "_reference_query_candidates_point",
        "_reference_query_candidates_target_body",
        "_reference_query_candidates_target_feature",
        "_reference_query_candidates_target_feature_collection",
        "_reference_query_candidates_target_body_topology",
        "_reference_query_candidates_target_feature_topology",
      ].includes(plan.candidateSymbol) ||
        plan.filterSteps.some(({ key }) => key === "adjacency"))
  );
  const queryNeedsScope = queryPlans.some(({ plan }) => planNeedsScope(plan));
  const queryNeedsComponentContext = queryPlans.some(
    ({ plan }) => plan.componentSelection !== undefined
  );
  const queryTypingSources = queryPlans.flatMap(
    ({ plan }) => plan.typingSources
  );
  const componentContextMembers = [
    ...new Set([
      "ref",
      ...queryTypingSources
        .filter((source) => source.symbol === "CadContext")
        .flatMap((source) => source.members ?? []),
    ]),
  ];
  const resolverLines = hasResolver
    ? resolverSource(
        queryPlans,
        resolverReferences,
        hasTokenReference,
        needsScope
      )
    : [];
  const wrapper = [
    "import adsk.core",
    "app = adsk.core.Application.get()",
    `document_pin: dict[str, object] = ${JSON.stringify(input.document)}`,
    ...pin.selectionLines({ app: "app", pin: "document_pin" }),
    `doc = _cad_document_cast("adsk.core.Document", doc)`,
    "design = _cad_document_design(doc)",
    "ctx = _VisibilityContext()",
    ...(!queryNeedsComponentContext ? ["CadContext = _VisibilityContext"] : []),
    "ctx.doc = doc",
    "ctx.design = design",
    "ctx.root = design.rootComponent",
    "ctx.component = ctx.root",
    "ctx.occurrence = None",
    `ctx.basic_reference_aliases = ${pythonLiteral(aliases)}`,
    "def _visibility_items(collection: object) -> list[CadEntity]:",
    "    items = _cad_cast('_CadItemCollection[CadEntity]', collection)",
    "    return [items.item(index) for index in range(items.count)]",
    "def _visibility_entities(kind: str | None = None, component: 'adsk.fusion.Component | None' = None, occurrence: 'adsk.fusion.Occurrence | None' = None) -> 'list[CadEntity]':",
    "    if component is None:",
    "        component = ctx.component",
    ...entityCollectionLines(allKinds).slice(1),
    "ctx.entities = _visibility_entities",
    ...(queryNeedsEntityProxy
      ? ["setattr(ctx, '_proxy', _cad_entity_proxy)"]
      : []),
    ...(queryNeedsScope
      ? [
          "def _visibility_scope(data: JsonObject) -> tuple[adsk.fusion.Component, adsk.fusion.Occurrence | None]:",
          "    return _cad_basic_reference_scope(_cad_cast('CadContextScopeInterface', ctx), data)",
          "setattr(ctx, '_scope', _visibility_scope)",
        ]
      : []),
    queryNeedsComponentContext
      ? "ctx.ref = lambda entity: _cad_basic_reference_ref_full(_cad_cast('CadContext', ctx), entity)"
      : "ctx.ref = lambda entity: _cad_basic_reference_ref_full(ctx, entity)",
    ...queryResolverLines,
    ...resolverLines,
    ...(hasResolver
      ? [
          "ctx.resolve = lambda reference, kind=None: _visibility_resolve_reference(ctx, reference, kind)",
        ]
      : [
          "ctx.resolve = lambda reference, kind=None: (_ for _ in ()).throw(ValueError('Unobserved alias resolution'))",
        ]),
    "def _visibility_assert_identity() -> None:",
    `    if not ctx.doc.isValid or ctx.doc.creationId != ${JSON.stringify(input.document.creationId)}:`,
    "        raise RuntimeError('Pinned document identity changed during entity reference resolution')",
    "    if ctx.design.parentDocument != ctx.doc:",
    "        raise RuntimeError('Design no longer belongs to the pinned document')",
    "ctx.assert_identity = _visibility_assert_identity",
    "ctx.assert_identity()",
    ...guards,
    `to_hide: list[CadEntity] = [${hide.map((reference) => entityExpression(reference, aliases, aliasTargets)).join(", ")}]`,
    `to_show: list[CadEntity] = [${show.map((reference) => entityExpression(reference, aliases, aliasTargets)).join(", ")}]`,
    `result = visibility_finalize(ctx, ${pythonLiteral(data)}, _cad_document_fusion.FeatureHealthStates, to_hide, to_show)`,
    ...guards,
    "ctx.assert_identity()",
    "print(json.dumps(result, allow_nan=False))",
    "",
  ].join("\n");
  const entityDefinitions = uniqueDefinitions(cadEntityContextDefinitions);
  const entitySources = uniqueSources(cadEntityContextSources);
  return {
    operation: "visibility.finalize",
    resultMode: "none",
    activateDocument: false,
    documentBinding: "__swarm_document__",
    roots: [
      ...pin.roots,
      "_cad_document_design",
      "visibility_finalize",
      "_VisibilityContext",
      "_cad_cast",
      ...contextRootSymbols,
      ...(queryNeedsEntityProxy ? ["_cad_entity_proxy"] : []),
      ...queryPlans.flatMap(({ plan }) =>
        plan.componentSelection?.directNameMatch
          ? plan.roots.filter(
              (symbol) =>
                symbol !== "_component_query_fields" &&
                symbol !== "_component_filter_fields" &&
                symbol !== "_component_filter_values"
            )
          : plan.roots
      ),
      ...aliasGuardRoots,
    ],
    conditions: pin.conditions,
    definitions: uniqueDefinitions([
      ...methodDefinitions,
      ...cadDocumentPinDefinitions,
      ...entityDefinitions,
      ...queryPlans.flatMap(({ plan }) => plan.definitions),
      ...aliasDefinitions,
    ]),
    sources: uniqueSources([
      ...methodSources,
      ...cadDocumentPinSources,
      ...entitySources,
      ...queryPlans.flatMap(({ plan }) => plan.sources),
      ...aliasSources,
    ]),
    typingSources: uniqueSources([
      ...cadDocumentPinTypingSources,
      ...cadDocumentTypingSources.filter(({ symbol }) =>
        ["_CAD_FUSION", "Callable", "_CadProducts"].includes(symbol)
      ),
      ...cadEntityContextTypingSources,
      ...queryTypingSources.map((source) =>
        source.symbol === "CadContext"
          ? { ...source, members: componentContextMembers }
          : source
      ),
    ]),
    buildWrapper: () => wrapper,
  };
};

const observedTargets = (aliases: CadAliasSnapshot): readonly unknown[] =>
  Object.values(aliases)
    .filter((raw): raw is string => raw !== null)
    .map((raw) => JSON.parse(raw) as unknown)
    .filter(
      (value, index, values) =>
        values.findIndex(
          (candidate) => JSON.stringify(candidate) === JSON.stringify(value)
        ) === index
    );

export const cadMethod: CadMethodModule = {
  operation: "visibility.finalize",
  resultMode: "none",
  activateDocument: false,
  documentBinding: "__swarm_document__",
  roots: (input) => {
    inputData(input);
    throw new Error(
      "visibility.finalize must be prepared from identity-checked reference observations"
    );
  },
  conditions: {},
  definitions: methodDefinitions,
  sources: methodSources,
  typingSources: [...cadEntityContextTypingSources],
  buildWrapper: () => {
    throw new Error(
      "visibility.finalize must be prepared from an identity-checked reference plan"
    );
  },
  createObservedPlanner: ({ sourceRoot, build }) => {
    const observation = createCadAliasObservationPreparer({ sourceRoot });
    return {
      currentBuildId: () => build.currentBuildId(),
      withBuild: (expected, admit) => build.withBuild(expected, admit),
      next: (root: CadObservedRoot, observations) => {
        const slots = referenceSlots({
          data: root.input.data,
          document: root.input.document,
        } as CadMethodBuildInput);
        const prefix = reduceCadObservedAliasBatchPrefix(
          slots,
          root.input.document,
          observations
        );
        if (prefix.kind === "observe")
          return {
            kind: "observe" as const,
            prepared: observation(
              root,
              prefix.names,
              prefix.snapshot,
              prefix.consumed
            ),
          };
        const targets = observedTargets(prefix.snapshot);
        const plans = referenceQueryPlans(prefix.queries);
        for (const target of targets) {
          if (record(target) && Object.hasOwn(target, "query")) {
            if (!record(target["query"]))
              throw new Error(
                "visibility.finalize observed a malformed query alias"
              );
            continue;
          }
          normalizeNameReference(target);
        }
        const method = buildPreparedMethod(
          sourceRoot,
          {
            data: root.input.data,
            document: root.input.document,
          },
          prefix.snapshot,
          targets,
          plans
        );
        const runtime = createCadRuntime({ sourceRoot, methods: [method] });
        const prepared = runtime.prepare({
          operation: root.input.operation,
          data: root.input.data,
          document: root.input.document,
          requestId: cadObservedChildRequestId(root, prefix.consumed),
          ...(root.input.timeoutMs === undefined
            ? {}
            : { timeoutMs: root.input.timeoutMs }),
        });
        return {
          kind: "execute" as const,
          prepared: {
            request: prepared.request,
            sourceHash: prepared.sourceHash,
            ...(prepared.typeCheckPrelude === undefined
              ? {}
              : { typeCheckPrelude: prepared.typeCheckPrelude }),
          },
        };
      },
    };
  },
};
