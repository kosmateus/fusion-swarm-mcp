import type { CadSourceDefinition, CadSourceReference } from "../../types";
import type { JsonValue } from "../../../contracts";
import {
  discoverCadReferenceObservations,
  type CadAliasSnapshot,
} from "../../routing/alias-observations";
import {
  cadEntityContextDefinitions,
  cadEntityContextSources,
  cadEntityContextTypingSources,
  cadEntityQueryContextDefinitions,
  cadEntityQueryContextSources,
} from "./entity-context";
import {
  cadEntityQueryDefinitions,
  cadEntityQueryFacetTypingSources,
  cadEntityQuerySources,
  cadEntityQueryTypingSources,
  entityCountIntervalSourceSymbol,
  entityGeometrySourceSymbol,
} from "./entity-query";
import {
  cadComponentSelectionPlan,
  type CadComponentFilterStep,
  type CadComponentSelectionPlan,
} from "./component-selection";

export type CadReferenceQueryFilterKey =
  | "tolerance"
  | "angleTolerance"
  | "name"
  | "attributes"
  | "geometry"
  | "radius"
  | "length"
  | "axis"
  | "position"
  | "bbox"
  | "level"
  | "adjacency";

export interface CadReferenceQueryFilterStep {
  readonly key: CadReferenceQueryFilterKey;
  readonly validatorSymbol: string;
  readonly predicateSymbol?: string;
  readonly geometryTypeSymbol?: string;
  readonly geometryValue?: string;
  readonly nested?: readonly CadReferenceQueryFilterStep[];
  readonly resolvesReferences?: boolean;
  readonly expectSymbol?: string;
}

type CadReferenceSelectionStep =
  CadReferenceQueryFilterStep | CadComponentFilterStep;

export interface CadReferenceQueryPlan {
  readonly roots: readonly string[];
  readonly resolverSymbol: "_entity_resolve_reference_impl";
  readonly queryRunnerSymbol: "_reference_query_query_for_plan";
  readonly queryKind: unknown;
  readonly queryFields: readonly string[];
  readonly frameValue?: unknown;
  readonly candidateSymbol: string;
  readonly scopeSymbol: string;
  readonly candidateRunnerSymbol?: string;
  readonly candidateArgument?: unknown;
  readonly filterKeys: readonly CadReferenceQueryFilterKey[];
  readonly filterSteps: readonly CadReferenceSelectionStep[];
  readonly preFilterSteps: readonly CadReferenceSelectionStep[];
  readonly postFilterSteps: readonly CadReferenceSelectionStep[];
  readonly validationOrder: readonly string[];
  readonly predicateOrder: readonly string[];
  readonly expectSymbol: string;
  readonly defaultExpect: 1;
  readonly defaultTolerance: 0.0001;
  readonly defaultAngleTolerance: 0.00017453292519943296;
  readonly requiresReferenceResolution: boolean;
  readonly componentSelection?: CadComponentSelectionPlan;
  readonly definitions: readonly CadSourceDefinition[];
  readonly sources: readonly CadSourceReference[];
  readonly typingSources: readonly CadSourceReference[];
}

const isRecord = (value: unknown): value is Readonly<Record<string, unknown>> =>
  value !== null && typeof value === "object" && !Array.isArray(value);

const validationOrder = [
  "attributes",
  "name",
  "geometry",
  "tolerance",
  "angleTolerance",
  "radius",
  "length",
  "axis",
  "position",
  "bbox",
  "level",
  "adjacency",
] as const;

const filterOrder = [
  "attributes",
  "name",
  "geometry",
  "tolerance",
  "angleTolerance",
  "radius",
  "length",
  "axis",
  "position",
  "bbox",
  "level",
  "adjacency",
] as const;

const predicateOrder = [
  "name",
  "attributes",
  "geometry",
  "radius",
  "length",
  "axis",
  "position",
  "bbox",
  "level",
  "adjacency",
] as const;

const allowedQueryFields = [
  "schemaVersion",
  "kind",
  "component",
  "occurrence",
  "scope",
  "instances",
  "frame",
  "filters",
  "expect",
  "unique",
  "groupBy",
] as const;

const filterSymbols: Readonly<
  Record<
    CadReferenceQueryFilterKey,
    { readonly validator: string; readonly predicate?: string }
  >
> = {
  tolerance: {
    validator: "_reference_query_filter_tolerance",
  },
  angleTolerance: {
    validator: "_reference_query_filter_angle_tolerance",
  },
  name: {
    validator: "_entity_name_filter",
    predicate: "_entity_name_reasons",
  },
  attributes: {
    validator: "_reference_query_filter_attributes",
    predicate: "_reference_query_filter_attributes_reasons",
  },
  geometry: {
    validator: "_reference_query_filter_geometry_expected",
    predicate: "_reference_query_filter_geometry_reasons",
  },
  radius: {
    validator: "_reference_query_filter_nonnegative_interval",
    predicate: "_reference_query_filter_radius_reasons",
  },
  length: {
    validator: "_reference_query_filter_nonnegative_interval",
    predicate: "_reference_query_filter_length_reasons",
  },
  axis: {
    validator: "_reference_query_filter_axis",
    predicate: "_reference_query_filter_axis_reasons",
  },
  position: {
    validator: "_reference_query_filter_position",
    predicate: "_reference_query_filter_position_reasons",
  },
  bbox: {
    validator: "_reference_query_filter_bbox",
    predicate: "_reference_query_filter_bbox_reasons",
  },
  level: {
    validator: "_reference_query_filter_level",
    predicate: "_reference_query_filter_level_reasons",
  },
  adjacency: {
    validator: "_reference_query_filter_adjacency_fields",
    predicate: "_reference_query_filter_adjacency_reasons",
  },
};

const candidateFor = (
  kind: unknown,
  scopeKind: "body" | "feature" | undefined
): { readonly symbol: string; readonly argument?: unknown } => {
  if (scopeKind === "body") {
    if (kind === "body")
      return { symbol: "_reference_query_candidates_target_body" };
    if (kind === "face" || kind === "edge" || kind === "vertex")
      return {
        symbol: "_reference_query_candidates_target_body_topology",
        argument: { face: "faces", edge: "edges", vertex: "vertices" }[kind],
      };
    return { symbol: "_reference_query_candidates_target_invalid_body" };
  }
  if (scopeKind === "feature") {
    if (kind === "feature")
      return { symbol: "_reference_query_candidates_target_feature" };
    if (kind === "body" || kind === "face")
      return {
        symbol: "_reference_query_candidates_target_feature_collection",
        argument: kind === "body" ? "bodies" : "faces",
      };
    if (kind === "edge" || kind === "vertex")
      return {
        symbol: "_reference_query_candidates_target_feature_topology",
        argument: kind === "edge" ? "edges" : "vertices",
      };
    return { symbol: "_reference_query_candidates_target_invalid_feature" };
  }
  if (kind === "body") return { symbol: "_reference_query_candidates_body" };
  if (kind === "face" || kind === "edge" || kind === "vertex")
    return {
      symbol: "_reference_query_topology_candidates",
      argument: { face: "faces", edge: "edges", vertex: "vertices" }[kind],
    };
  if (
    kind === "sketch" ||
    kind === "feature" ||
    kind === "plane" ||
    kind === "axis"
  )
    return {
      symbol: "_reference_query_candidates_member",
      argument: {
        sketch: "sketches",
        feature: "features",
        plane: "constructionPlanes",
        axis: "constructionAxes",
      }[kind],
    };
  if (kind === "profile")
    return { symbol: "_reference_query_candidates_profile" };
  if (kind === "point") return { symbol: "_reference_query_candidates_point" };
  if (kind === "parameter")
    return { symbol: "_reference_query_candidates_parameter" };
  if (kind === "occurrence")
    return { symbol: "_reference_query_candidates_occurrence" };
  return {
    symbol: "_reference_query_candidates_invalid_kind",
    argument: kind,
  };
};

const stepsFor = (
  value: unknown,
  nested = false
): readonly CadReferenceQueryFilterStep[] => {
  if (!isRecord(value)) return [];
  return filterOrder
    .filter((key) => Object.hasOwn(value, key))
    .filter((key) => !nested || key !== "adjacency")
    .map((key) => {
      const symbols = filterSymbols[key];
      if (key === "tolerance" || key === "angleTolerance")
        return {
          key,
          validatorSymbol: symbols.validator,
        };
      if (key !== "adjacency")
        return {
          key,
          validatorSymbol: symbols.validator,
          ...(symbols.predicate ? { predicateSymbol: symbols.predicate } : {}),
          ...(key === "geometry" && typeof value[key] === "string"
            ? {
                geometryTypeSymbol: entityGeometrySourceSymbol(value[key]),
                geometryValue: value[key],
              }
            : {}),
        };
      const adjacency = value["adjacency"];
      const nestedFilters = isRecord(adjacency)
        ? adjacency["filters"]
        : undefined;
      return {
        key,
        validatorSymbol: symbols.validator,
        ...(symbols.predicate ? { predicateSymbol: symbols.predicate } : {}),
        resolvesReferences:
          isRecord(adjacency) && Object.hasOwn(adjacency, "refs"),
        expectSymbol: entityCountIntervalSourceSymbol(
          isRecord(adjacency) && Object.hasOwn(adjacency, "expect")
            ? adjacency["expect"]
            : { min: 1 }
        ),
        nested: stepsFor(nestedFilters, true),
      };
    });
};

const addStepRoots = (
  roots: string[],
  steps: readonly CadReferenceSelectionStep[]
): void => {
  for (const step of steps) {
    if ("validatorSymbol" in step && step.validatorSymbol)
      roots.push(step.validatorSymbol);
    if ("predicateSymbol" in step && step.predicateSymbol)
      roots.push(step.predicateSymbol);
    if ("geometryTypeSymbol" in step && step.geometryTypeSymbol)
      roots.push(step.geometryTypeSymbol);
    if ("geometrySymbol" in step && step.geometrySymbol)
      roots.push(step.geometrySymbol);
    if (step.key === "adjacency") {
      roots.push("_entity_neighbors");
      if ("expectSymbol" in step && step.expectSymbol)
        roots.push(step.expectSymbol);
      addStepRoots(roots, step.nested ?? []);
    }
  }
};

const hasFilter = (
  steps: readonly CadReferenceQueryFilterStep[],
  keys: readonly CadReferenceQueryFilterKey[]
): boolean =>
  steps.some(
    ({ key, nested }) => keys.includes(key) || hasFilter(nested ?? [], keys)
  );

const filterNormalizationUsesContext = (
  steps: readonly CadReferenceQueryFilterStep[]
): boolean =>
  steps.some(({ key }) =>
    [
      "tolerance",
      "angleTolerance",
      "radius",
      "length",
      "position",
      "bbox",
      "level",
      "adjacency",
    ].includes(key)
  );

const referenceBoundsSymbol = (kind: unknown): string =>
  kind === "sketch"
    ? "_reference_query_entity_bounds_sketch"
    : kind === "profile"
      ? "_reference_query_entity_bounds_profile"
      : "_reference_query_entity_bounds";

const addReasonRoots = (
  roots: string[],
  steps: readonly CadReferenceQueryFilterStep[],
  kind: unknown
): void => {
  roots.push("_reference_query_entity_valid");
  for (const { key, nested, resolvesReferences } of steps) {
    switch (key) {
      case "geometry":
        roots.push("_reference_query_geometry_type");
        break;
      case "radius":
        roots.push("_reference_query_geometry_member");
        break;
      case "length":
        roots.push("_reference_query_entity_length");
        break;
      case "axis":
        roots.push("_reference_query_entity_vector");
        break;
      case "position":
        roots.push(
          "_reference_query_entity_position",
          "_reference_query_geometry_type",
          "_reference_query_entity_vector",
          referenceBoundsSymbol(kind)
        );
        break;
      case "bbox":
      case "level":
        roots.push(referenceBoundsSymbol(kind));
        break;
      case "adjacency":
        roots.push(
          "_reference_query_filter_nested_adjacency",
          "_reference_query_filter_adjacency_reasons"
        );
        if (resolvesReferences) roots.push("_reference_query_context_resolve");
        addReasonRoots(roots, nested ?? [], kind);
        break;
      case "tolerance":
      case "angleTolerance":
      case "name":
      case "attributes":
        break;
    }
  }
};

const requiresReferenceResolution = (
  query: Readonly<Record<string, unknown>>,
  steps: readonly CadReferenceQueryFilterStep[]
): boolean => {
  const scope = isRecord(query["scope"]) ? query["scope"] : {};
  const frame = query["frame"];
  return (
    ["component", "occurrence"].some(
      (key) => query[key] != null || scope[key] != null
    ) ||
    ["body", "feature"].some((key) => Object.hasOwn(scope, key)) ||
    steps.some(
      (step) =>
        (step.key === "adjacency" && step.resolvesReferences === true) ||
        (step.nested ?? []).some(
          (nested) =>
            nested.key === "adjacency" && nested.resolvesReferences === true
        )
    ) ||
    isRecord(frame)
  );
};

const planForQuery = (
  queryValue: unknown,
  expectedKind?: string,
  includeReferenceResolver = true
): CadReferenceQueryPlan => {
  const query = isRecord(queryValue) ? queryValue : {};
  const filters = query["filters"];
  const componentSelection =
    query["kind"] === "component"
      ? cadComponentSelectionPlan({
          ...query,
          expect: Object.hasOwn(query, "expect") ? query["expect"] : 1,
        })
      : undefined;
  const scope = isRecord(query["scope"]) ? query["scope"] : {};
  const targetScopeKind = Object.hasOwn(scope, "body")
    ? "body"
    : Object.hasOwn(scope, "feature")
      ? "feature"
      : undefined;
  const referenceSteps = stepsFor(filters);
  const steps = componentSelection
    ? (componentSelection.filterSteps as readonly CadComponentFilterStep[])
    : referenceSteps;
  const includeResolverRoot =
    includeReferenceResolver ||
    (componentSelection?.requiresReferenceResolution ??
      requiresReferenceResolution(query, referenceSteps));
  const filterKeys = (componentSelection?.filterKeys ??
    referenceSteps.map(
      ({ key }) => key
    )) as readonly CadReferenceQueryFilterKey[];
  const filterRecord = isRecord(filters) ? filters : {};
  const roots = componentSelection ? [...componentSelection.roots] : [];
  const queryKind = Object.hasOwn(query, "kind")
    ? query["kind"]
    : (expectedKind ?? "face");
  const queryFields = [
    ...new Set([
      ...Object.keys(query).filter((key) =>
        allowedQueryFields.includes(key as (typeof allowedQueryFields)[number])
      ),
      "kind",
      ...(query["unique"] === true ? [] : ["expect"]),
    ]),
  ];
  const frameValue = Object.hasOwn(query, "frame")
    ? query["frame"]
    : hasFilter(referenceSteps, ["axis", "position", "bbox", "level"])
      ? "context"
      : undefined;
  const candidate = candidateFor(queryKind, targetScopeKind);
  const candidateSymbol =
    componentSelection?.candidateSymbol ??
    (queryKind === "occurrence"
      ? query["instances"] === true
        ? "_reference_query_candidates_occurrence_instances"
        : "_reference_query_candidates_occurrence_scoped"
      : candidate.symbol);
  const scopeSymbol =
    componentSelection?.scopeSymbol ??
    (targetScopeKind === "body"
      ? "_reference_query_scope_body"
      : targetScopeKind === "feature"
        ? "_reference_query_scope_feature"
        : Object.hasOwn(query, "scope") ||
            Object.hasOwn(query, "component") ||
            Object.hasOwn(query, "occurrence")
          ? "_reference_query_scope"
          : "_reference_query_scope_root");
  const candidateRunnerSymbol = componentSelection
    ? undefined
    : queryKind === "occurrence"
      ? undefined
      : targetScopeKind
        ? query["instances"] === true
          ? "_reference_query_target_candidates_instances"
          : "_reference_query_target_candidates_single"
        : query["instances"] === true
          ? "_reference_query_candidates_instances"
          : "_reference_query_candidates_single";
  const directRootSketchCandidate =
    candidateSymbol === "_reference_query_candidates_member" &&
    candidate.argument === "sketches" &&
    scopeSymbol === "_reference_query_scope_root" &&
    candidateRunnerSymbol === "_reference_query_candidates_single";
  if (!componentSelection) {
    if (directRootSketchCandidate) roots.push("_cad_context_proxy");
    else roots.push(candidateSymbol);
    roots.push(scopeSymbol);
    if (includeResolverRoot) roots.push("_entity_resolve_reference_impl");
    roots.push(
      "_entity_input_keys",
      "_entity_in",
      "_entity_json_object",
      "_cad_cast",
      "_reference_query_assert_identity",
      "_reference_query_validate_kind"
    );
    if (candidateRunnerSymbol && !directRootSketchCandidate)
      roots.push(candidateRunnerSymbol);
    addStepRoots(roots, referenceSteps);
    addReasonRoots(roots, referenceSteps, queryKind);
    if (hasFilter(referenceSteps, ["axis", "position", "bbox", "level"])) {
      if (frameValue === "component") {
        roots.push("_ENTITY_IDENTITY");
      } else if (frameValue === "context") {
        roots.push(
          "_ENTITY_IDENTITY",
          "_cad_cast",
          "_cad_owner",
          "_entity_owner_matrix"
        );
      } else if (frameValue === "root") {
        roots.push("_cad_cast", "_cad_owner", "_entity_owner_matrix");
      } else {
        roots.push("_cad_cast", "_cad_owner", "_entity_frame");
      }
    }
    if (Object.hasOwn(filterRecord, "tolerance"))
      roots.push("_reference_query_filter_tolerance");
    if (Object.hasOwn(filterRecord, "angleTolerance"))
      roots.push("_reference_query_filter_angle_tolerance");
    if (
      hasFilter(referenceSteps, ["tolerance"]) ||
      hasFilter(referenceSteps, ["angleTolerance"])
    )
      roots.push("_reference_query_filter_validate_tolerances");
    if (hasFilter(referenceSteps, ["attributes"]))
      roots.push(
        "_entity_attribute_occurrence_context",
        "_entity_attribute_predicates"
      );
    if (Object.hasOwn(query, "groupBy"))
      roots.push("_reference_query_validate_group_by");
    const frame = Object.hasOwn(query, "frame") ? query["frame"] : "context";
    if (
      typeof frame === "string"
        ? !["context", "component", "root"].includes(frame)
        : isRecord(frame)
    )
      roots.push("_entity_frame_target");
  }
  const expected = Object.hasOwn(query, "expect") ? query["expect"] : 1;
  const expectSymbol = componentSelection?.expectSymbol
    ? componentSelection.expectSymbol
    : entityCountIntervalSourceSymbol(expected);
  roots.push(expectSymbol);
  if (componentSelection && includeResolverRoot)
    roots.push("_entity_resolve_reference_impl");
  return {
    roots: [...new Set(roots)],
    resolverSymbol: "_entity_resolve_reference_impl",
    queryRunnerSymbol: "_reference_query_query_for_plan",
    queryKind,
    queryFields,
    frameValue,
    candidateSymbol,
    scopeSymbol,
    ...(candidateRunnerSymbol ? { candidateRunnerSymbol } : {}),
    ...(candidate.argument !== undefined
      ? { candidateArgument: candidate.argument }
      : {}),
    filterKeys,
    filterSteps: steps,
    preFilterSteps: componentSelection
      ? componentSelection.preFilterSteps
      : referenceSteps.filter(({ key }) =>
          ["attributes", "name", "geometry"].includes(key)
        ),
    postFilterSteps: componentSelection
      ? componentSelection.postFilterSteps
      : referenceSteps.filter(
          ({ key }) =>
            ![
              "attributes",
              "name",
              "geometry",
              "tolerance",
              "angleTolerance",
            ].includes(key)
        ),
    validationOrder: validationOrder.filter(
      (key) =>
        key in filterRecord ||
        (key === "tolerance" &&
          hasFilter(referenceSteps, [
            "radius",
            "length",
            "position",
            "bbox",
            "level",
          ])) ||
        (key === "angleTolerance" && hasFilter(referenceSteps, ["axis"]))
    ),
    predicateOrder: predicateOrder.filter((key) =>
      Object.hasOwn(filterRecord, key)
    ),
    expectSymbol,
    defaultExpect: 1,
    defaultTolerance: 0.0001,
    defaultAngleTolerance: 0.00017453292519943296,
    requiresReferenceResolution:
      componentSelection?.requiresReferenceResolution ??
      requiresReferenceResolution(query, referenceSteps),
    ...(componentSelection ? { componentSelection } : {}),
    definitions: componentSelection?.definitions ?? [
      ...cadEntityContextDefinitions,
      ...cadEntityQueryContextDefinitions,
      ...cadEntityQueryDefinitions,
    ],
    sources: componentSelection?.sources ?? [
      ...cadEntityContextSources,
      ...cadEntityQueryContextSources,
      ...cadEntityQuerySources,
    ],
    typingSources: componentSelection?.typingSources ?? [
      ...referenceTypingSources,
      ...cadEntityQueryTypingSources,
    ],
  };
};

const referenceTypingSources: readonly CadSourceReference[] = [
  {
    id: "shared.entity-query.reference-filter-typing.adsk.core",
    filename: "src/cad/methods/shared/entity-context.py",
    symbol: "adsk",
    importName: "adsk.core",
  },
  {
    id: "shared.entity-query.reference-filter-typing.adsk.fusion",
    filename: "src/cad/methods/shared/entity-context.py",
    symbol: "adsk",
    importName: "adsk.fusion",
  },
  ...cadEntityContextTypingSources.filter(
    ({ symbol }) =>
      !["Callable", "Mapping", "Sequence", "adsk"].includes(symbol)
  ),
  ...cadEntityQueryFacetTypingSources,
];

const pythonLiteral = (value: unknown): string => {
  if (value === null || value === undefined) return "None";
  if (value === true) return "True";
  if (value === false) return "False";
  if (typeof value === "string") return JSON.stringify(value);
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  if (Array.isArray(value)) return `[${value.map(pythonLiteral).join(", ")}]`;
  if (isRecord(value))
    return `{${Object.entries(value)
      .map(([key, entry]) => `${pythonLiteral(key)}: ${pythonLiteral(entry)}`)
      .join(", ")}}`;
  throw new Error("Candidate selector argument is not a Python literal.");
};

const pythonTuple = (values: readonly unknown[]): string =>
  `(${values.map(pythonLiteral).join(", ")}${values.length === 1 ? "," : ""})`;

const normalizeFilterSteps = (
  lines: string[],
  steps: readonly CadReferenceQueryFilterStep[],
  source: string,
  output: string,
  indent: string
): void => {
  for (const step of steps) {
    const key = pythonLiteral(step.key);
    const input = `${source}[${key}]`;
    const target = `${output}[${key}]`;
    switch (step.key) {
      case "tolerance":
        lines.push(
          `${indent}${target} = _reference_query_filter_tolerance(ctx, ${input})`
        );
        if (!steps.some(({ key }) => key === "angleTolerance"))
          lines.push(
            `${indent}_reference_query_filter_validate_tolerances(_cad_cast(float, ${output}.get('tolerance', 0.0001)), _cad_cast(float, ${output}.get('angleTolerance', 0.00017453292519943296)))`
          );
        break;
      case "angleTolerance":
        lines.push(
          `${indent}${target} = _reference_query_filter_angle_tolerance(ctx, ${input})`
        );
        lines.push(
          `${indent}_reference_query_filter_validate_tolerances(_cad_cast(float, ${output}.get('tolerance', 0.0001)), _cad_cast(float, ${output}.get('angleTolerance', 0.00017453292519943296)))`
        );
        break;
      case "name":
        lines.push(`${indent}${target} = ${step.validatorSymbol}(${input})`);
        break;
      case "attributes":
        lines.push(
          `${indent}${target} = _reference_query_filter_attributes(${input})`
        );
        break;
      case "geometry":
        lines.push(
          `${indent}${target} = _reference_query_filter_geometry_expected(${input}, ${pythonLiteral(step.geometryValue)})`
        );
        break;
      case "radius":
      case "length":
        lines.push(
          `${indent}${target} = _reference_query_filter_nonnegative_interval(ctx, ${input}, ${key})`
        );
        break;
      case "axis":
        lines.push(
          `${indent}${target} = _reference_query_filter_axis(${input})`
        );
        break;
      case "position":
        lines.push(
          `${indent}${target} = _reference_query_filter_position(ctx, ${input})`
        );
        break;
      case "bbox":
        lines.push(
          `${indent}${target} = _reference_query_filter_bbox(ctx, ${input})`
        );
        break;
      case "level":
        lines.push(
          `${indent}${target} = _reference_query_filter_level(ctx, ${input})`
        );
        break;
      case "adjacency":
        lines.push(
          `${indent}${target} = _reference_query_filter_adjacency_for_plan(ctx, ${input})`
        );
        break;
    }
  }
};

const reasonSteps = (
  lines: string[],
  steps: readonly CadReferenceQueryFilterStep[],
  boundsSymbol: string,
  indent: string,
  nested = false
): void => {
  for (const step of steps) {
    const key = pythonLiteral(step.key);
    const filter = `filters[${key}]`;
    switch (step.key) {
      case "tolerance":
      case "angleTolerance":
        break;
      case "name":
        if (!step.predicateSymbol)
          throw new Error("Name filter has no selected predicate.");
        lines.push(
          `${indent}reasons.extend(${step.predicateSymbol}(getattr(entity, 'name', None), _cad_cast('str', ${filter})))`
        );
        break;
      case "attributes":
        lines.push(
          `${indent}reasons.extend(_reference_query_filter_attributes_reasons(entity, _cad_cast("Sequence[_EntityAttributePredicate]", ${filter})))`
        );
        break;
      case "geometry":
        lines.push(
          `${indent}reasons.extend(_reference_query_filter_geometry_reasons(_reference_query_geometry_type(entity), ${step.geometryTypeSymbol}))`
        );
        break;
      case "radius":
        lines.push(
          `${indent}reasons.extend(_reference_query_filter_radius_reasons(_reference_query_geometry_member(entity, 'radius'), _cad_cast("tuple[int | float | None, int | float | None]", ${filter}), _cad_cast(float, filters.get('tolerance', 0.0001))))`
        );
        break;
      case "length":
        lines.push(
          `${indent}reasons.extend(_reference_query_filter_length_reasons(_reference_query_entity_length(entity), _cad_cast("tuple[int | float | None, int | float | None]", ${filter}), _cad_cast(float, filters.get('tolerance', 0.0001))))`
        );
        break;
      case "axis":
        lines.push(
          `${indent}reasons.extend(_reference_query_filter_axis_reasons(_reference_query_entity_vector(entity, matrix, 'axis', 'normal', 'direction'), _cad_cast("Sequence[int | float]", ${filter}), _cad_cast(float, filters.get('angleTolerance', 0.00017453292519943296))))`
        );
        break;
      case "position":
        lines.push(
          `${indent}reasons.extend(_reference_query_filter_position_reasons(_cad_cast("Sequence[int | float]", ${filter}), _reference_query_entity_position(entity, matrix, ${boundsSymbol}), _reference_query_geometry_type(entity), _reference_query_entity_vector(entity, matrix, 'normal'), _reference_query_entity_vector(entity, matrix, 'axis', 'direction'), _cad_cast(float, filters.get('tolerance', 0.0001))))`
        );
        break;
      case "bbox":
        lines.push(
          `${indent}reasons.extend(_reference_query_filter_bbox_reasons(${boundsSymbol}(entity, matrix), _cad_cast("_EntityBox", ${filter}), _cad_cast(float, filters.get('tolerance', 0.0001))))`
        );
        break;
      case "level":
        lines.push(
          `${indent}reasons.extend(_reference_query_filter_level_reasons(${boundsSymbol}(entity, matrix), _cad_cast("_EntityLevel", ${filter}), _cad_cast(float, filters.get('tolerance', 0.0001))))`
        );
        break;
      case "adjacency":
        if (!nested) {
          lines.push(
            `${indent}adjacency = _cad_cast("Mapping[str, object]", ${filter})`
          );
          lines.push(
            `${indent}def _reference_query_adjacent_reasons(neighbor: "adsk.core.Base") -> list[str]:`
          );
          lines.push(
            `${indent}    return _reference_query_nested_reasons_for_plan(ctx, neighbor, _cad_cast("JsonObject", adjacency['filters']))`
          );
          lines.push(
            `${indent}reasons.extend(_reference_query_filter_adjacency_reasons(ctx, entity, adjacency, (_reference_query_adjacent_reasons,)))`
          );
        }
        break;
    }
  }
};

const frameMatrixSource = (frame: unknown): string[] => {
  const lines = [
    "",
    'def _reference_query_frame_matrix_for_plan(ctx: object, entity: "adsk.core.Base") -> "list[int | float]":',
  ];
  if (frame === "component") {
    lines.push(
      '    return _cad_cast("list[int | float]", list(_ENTITY_IDENTITY))'
    );
    return lines;
  }
  lines.push(
    '    occurrence = _cad_cast("adsk.fusion.Occurrence | None", getattr(entity, "assemblyContext", None))',
    `    if getattr(entity, "objectType", "").split("::")[-1] == "Occurrence":`,
    '        occurrence = _cad_cast("adsk.fusion.Occurrence", entity)'
  );
  if (frame === "context") {
    lines.push(
      "    if occurrence is None:",
      '        return _cad_cast("list[int | float]", list(_ENTITY_IDENTITY))'
    );
  }
  if (frame === "context" || frame === "root") {
    lines.push(
      "    return _entity_owner_matrix(ctx, _cad_owner(entity), occurrence)"
    );
    return lines;
  }
  lines.push(
    `    matrix, _label = _entity_frame(ctx, _cad_cast("JsonValue", ${pythonLiteral(frame)}), _cad_owner(entity), occurrence)`,
    "    return matrix"
  );
  return lines;
};

export const cadReferenceQueryFilterCallbacksSource = (
  plan: CadReferenceQueryPlan
): string => {
  if (plan.componentSelection)
    throw new Error(
      "Component filter callbacks are provided by cadComponentSelectionPlan."
    );
  const filterSteps =
    plan.filterSteps as readonly CadReferenceQueryFilterStep[];
  const normalizeUsesContext = filterNormalizationUsesContext(filterSteps);
  const normalize = [
    `def _reference_query_filter_values_for_plan(${normalizeUsesContext ? 'ctx: object, data: "JsonObject"' : 'data: "JsonObject"'}) -> "JsonObject":`,
    "    filters = _entity_json_object(data.get('filters', {}), 'filters')",
    `    _entity_input_keys(filters, required=${pythonTuple(filterSteps.map(({ key }) => key))})`,
    "    normalized: dict[str, object] = {}",
  ];
  normalizeFilterSteps(normalize, filterSteps, "filters", "normalized", "    ");
  if (hasFilter(filterSteps, ["attributes"])) {
    normalize.push(
      "    _entity_attribute_occurrence_context(data, _entity_attribute_predicates(_cad_cast('_EntityNormalizedFilters', normalized)))"
    );
  }
  normalize.push("    return _cad_cast('JsonObject', normalized)");
  const output = [...normalize];
  if (filterSteps.some(({ key }) => key === "adjacency")) {
    const adjacency = filterSteps.find(({ key }) => key === "adjacency")!;
    output.push(
      "",
      'def _reference_query_filter_adjacency_for_plan(ctx: object, value: "JsonValue") -> "JsonObject":',
      "    kind, adjacency = _reference_query_filter_adjacency_fields(value)",
      "    nested = _reference_query_filter_nested_adjacency(adjacency.get('filters', {}))",
      `    _entity_input_keys(nested, required=${pythonTuple((adjacency.nested ?? []).map(({ key }) => key))})`,
      "    normalized: dict[str, object] = {}"
    );
    normalizeFilterSteps(
      output,
      adjacency.nested ?? [],
      "nested",
      "normalized",
      "    "
    );
    output.push(
      `    expect = ${adjacency.expectSymbol}(adjacency.get('expect', {'min': 1}), 'adjacency expect')`,
      "    result: dict[str, object] = {'kind': kind, 'filters': _cad_cast('JsonObject', normalized), 'expect': expect}"
    );
    if (adjacency.resolvesReferences) {
      output.push(
        "    refs = adjacency.get('refs')",
        "    if not isinstance(refs, list) or not refs:",
        "        raise ValueError('adjacency refs must be a nonempty array')",
        "    result['refs'] = [_reference_query_context_resolve(ctx, ref, kind) for ref in _cad_cast('list[object]', refs)]"
      );
    } else {
      output.push(
        "    if 'refs' in adjacency:",
        "        raise ValueError('adjacency refs changed after reference query planning')"
      );
    }
    output.push("    return _cad_cast('JsonObject', result)");
  }
  const usesFrameMatrix = hasFilter(filterSteps, [
    "axis",
    "position",
    "bbox",
    "level",
  ]);
  const reasonsUseContext =
    usesFrameMatrix || hasFilter(filterSteps, ["adjacency"]);
  if (usesFrameMatrix) output.push(...frameMatrixSource(plan.frameValue));
  output.push(
    "",
    `def _reference_query_reasons_for_plan(${reasonsUseContext ? 'ctx: object, entity: "adsk.core.Base", filters: "JsonObject"' : 'entity: "adsk.core.Base", filters: "JsonObject"'}) -> list[str]:`,
    "    _reference_query_entity_valid(entity)",
    "    reasons: list[str] = []"
  );
  if (usesFrameMatrix)
    output.push(
      "    matrix = _reference_query_frame_matrix_for_plan(ctx, entity)"
    );
  const boundsSymbol = referenceBoundsSymbol(plan.queryKind);
  reasonSteps(output, filterSteps, boundsSymbol, "    ");
  output.push("    return reasons");
  const nestedSteps = filterSteps.find(
    ({ key }) => key === "adjacency"
  )?.nested;
  if (nestedSteps) {
    const nestedUsesFrameMatrix = hasFilter(nestedSteps, [
      "axis",
      "position",
      "bbox",
      "level",
    ]);
    output.push(
      "",
      'def _reference_query_nested_reasons_for_plan(ctx: object, entity: "adsk.core.Base", filters: "JsonObject") -> list[str]:',
      "    _reference_query_entity_valid(entity)",
      "    reasons: list[str] = []"
    );
    if (nestedUsesFrameMatrix)
      output.push(
        "    matrix = _reference_query_frame_matrix_for_plan(ctx, entity)"
      );
    reasonSteps(output, nestedSteps, boundsSymbol, "    ", true);
    output.push("    return reasons");
  }
  return output.join("\n") + "\n";
};

const componentFilterValidator = (
  step: CadComponentFilterStep
): string | undefined => {
  if (!step.validatorSymbol) return undefined;
  switch (step.key) {
    case "attributes":
      return "lambda value: _entity_attribute_filters(_cad_cast('JsonValue', value))";
    case "name":
      return "_entity_name_filter";
    case "geometry":
      return `lambda value: _entity_geometry_filter(value, ${pythonTuple(step.geometryAllowed ?? [])})`;
    case "radius":
    case "length":
      return `lambda value: _component_nonnegative_interval(ctx, value, ${pythonLiteral(step.key)})`;
    case "axis":
      return "_cad_direction";
    case "position":
      return "lambda value: _component_position_filter(ctx, value)";
    case "bbox":
      return "lambda value: _component_bbox_filter(ctx, value)";
    case "level":
      return "lambda value: _component_level_filter(ctx, value)";
    case "adjacency": {
      const nested = step.nested ?? [];
      const pre = nested.filter(({ key }) =>
        ["attributes", "name", "geometry"].includes(key)
      );
      const post = nested.filter(
        ({ key }) =>
          ![
            "attributes",
            "name",
            "geometry",
            "tolerance",
            "angleTolerance",
          ].includes(key)
      );
      if (!step.expectSymbol)
        throw new Error(
          "Component adjacency plan is missing its count helper."
        );
      return `lambda value: ${step.validatorSymbol}(ctx, value, ${componentValidatorList(pre)}, ${componentValidatorList(post)}, ${step.expectSymbol})`;
    }
    case "tolerance":
    case "angleTolerance":
      return undefined;
  }
  return undefined;
};

const componentValidatorList = (
  steps: readonly CadComponentFilterStep[]
): string => {
  const validators = steps.flatMap((step) => {
    const validator = componentFilterValidator(step);
    return validator ? [`(${pythonLiteral(step.key)}, ${validator})`] : [];
  });
  return `[${validators.join(", ")}]`;
};

const componentFilterValuesSource = (
  selection: CadComponentSelectionPlan
): string => {
  const pre = componentValidatorList(selection.preFilterSteps);
  const post = componentValidatorList(selection.postFilterSteps);
  const lines = [
    'def _reference_query_filter_values_for_plan(ctx: "_CadComponentSelectionContext", data: "JsonObject") -> "JsonObject":',
    `    filters = _component_filter_fields(data.get('filters', {}), ${pythonTuple(selection.filterKeys)})`,
    "    normalized: dict[str, object] = {}",
  ];
  if (pre !== "[]")
    lines.push(
      `    normalized.update(_component_filter_values(filters, ${pre}))`
    );
  switch (selection.toleranceMode) {
    case "linear":
      lines.push(
        "    normalized['tolerance'] = _component_linear_tolerance(ctx, filters)"
      );
      break;
    case "angular":
      lines.push(
        "    normalized['angleTolerance'] = _component_angular_tolerance(ctx, filters)"
      );
      break;
    case "both":
      lines.push(
        "    tolerance, angle_tolerance = _component_tolerance_values(ctx, filters)",
        "    normalized['tolerance'] = tolerance",
        "    normalized['angleTolerance'] = angle_tolerance"
      );
      break;
  }
  if (post !== "[]")
    lines.push(
      `    normalized.update(_component_filter_values(filters, ${post}))`
    );
  if (selection.roots.includes("_component_attribute_context_validate"))
    lines.push("    _component_attribute_context_validate(normalized)");
  lines.push("    return _cad_cast('JsonObject', normalized)");
  return lines.join("\n") + "\n";
};

const componentFilterReason = (
  step: CadComponentFilterStep
): string | undefined => {
  if (!step.predicateSymbol) return undefined;
  const filter = `filters[${pythonLiteral(step.key)}]`;
  switch (step.key) {
    case "attributes":
      return `_component_attribute_reasons(entity, _cad_cast("Sequence[_EntityAttributePredicate]", ${filter}))`;
    case "name":
      return `_entity_name_reasons(getattr(entity, 'name', None), _cad_cast("str", ${filter}))`;
    case "geometry":
    case "radius":
    case "length":
    case "axis":
      return `_component_reason(entity, ${pythonLiteral(step.key)})`;
    case "position":
      return `_component_position_reasons(_cad_cast("Sequence[int | float]", ${filter}), bounds, _cad_cast(float, filters['tolerance']))`;
    case "bbox":
      return `_component_bbox_reasons(_cad_cast("Mapping[str, object]", ${filter}), bounds, _cad_cast(float, filters['tolerance']))`;
    case "level":
      return `_component_level_reasons(_cad_cast("Mapping[str, object]", ${filter}), bounds, _cad_cast(float, filters['tolerance']))`;
    case "adjacency":
      return `_component_adjacency_reasons(entity, _cad_cast("Mapping[str, object]", ${filter}))`;
    case "tolerance":
    case "angleTolerance":
      return undefined;
  }
  return undefined;
};

const componentReferenceQuerySource = (
  plan: CadReferenceQueryPlan,
  selection: CadComponentSelectionPlan,
  includeReferenceResolver: boolean
): string => {
  const lines = [
    cadReferenceQueryCandidateResolverSource(plan).trimEnd(),
    componentFilterValuesSource(selection).trimEnd(),
  ];
  const predicates = selection.filterSteps
    .map(componentFilterReason)
    .filter((reason): reason is string => reason !== undefined);
  const needsContext = [
    "_component_bounds_in_root_frame",
    "_component_bounds_in_target_frame",
  ].includes(selection.boundsSymbol ?? "");
  const needsFrameTarget =
    selection.boundsSymbol === "_component_bounds_in_target_frame";
  const reasonArguments = [
    ...(needsContext ? ["ctx"] : []),
    "entity",
    "filters",
    ...(needsFrameTarget ? ["frame_target"] : []),
  ].join(", ");
  if (predicates.length) {
    const reasonParameters = [
      ...(needsContext ? ['ctx: "_CadComponentSelectionContext"'] : []),
      'entity: "adsk.core.Base"',
      'filters: "JsonObject"',
      ...(needsFrameTarget
        ? [
            'frame_target: "tuple[adsk.fusion.Component, adsk.fusion.Occurrence | None, list[int | float]]"',
          ]
        : []),
    ];
    lines.push(
      "",
      `def _reference_query_reasons_for_plan(${reasonParameters.join(", ")}) -> list[str]:`,
      "    reasons: list[str] = []"
    );
    if (selection.boundsSymbol) {
      const boundsCall =
        selection.boundsSymbol === "_component_bounds"
          ? "_component_bounds(entity)"
          : selection.boundsSymbol === "_component_bounds_in_root_frame"
            ? "_component_bounds_in_root_frame(ctx, entity)"
            : "_component_bounds_in_target_frame(ctx, entity, frame_target)";
      lines.push(`    bounds = ${boundsCall}`);
    }
    for (const predicate of predicates)
      lines.push(`    reasons.extend(${predicate})`);
    lines.push("    return reasons");
  }

  lines.push(
    "",
    'def _reference_query_query_for_plan(ctx: "_CadComponentSelectionContext", data: "JsonObject") -> "tuple[list[adsk.core.Base], JsonRecord]":',
    `    expected = _component_query_fields(data, ${selection.expectSymbol}, ${pythonLiteral(selection.defaultExpect)})`,
    "    _component_query_identity(ctx)",
    "    filters = _reference_query_filter_values_for_plan(ctx, data)"
  );
  if (plan.queryFields.includes("groupBy"))
    lines.push("    _component_group_by_validate(data['groupBy'])");
  if (selection.frameSymbol) {
    lines.push("    frame = _component_query_frame(data)");
    if (selection.frameTargetSymbol)
      lines.push(
        `    frame_target = ${selection.frameTargetSymbol}(ctx, frame)`
      );
  }
  lines.push(
    `    candidates = _reference_query_candidates_for_plan(${selection.scopeSymbol === "_component_scope_root" ? "ctx" : "ctx, data"})`
  );
  if (selection.directNameMatch) {
    lines.push(
      "    matches = [entity for entity in candidates if getattr(entity, 'name', None) == filters['name']]"
    );
  } else if (predicates.length) {
    lines.push(
      "    matches = _component_matches(candidates, [",
      `        lambda entity: _reference_query_reasons_for_plan(${reasonArguments})`,
      "    ])"
    );
  } else {
    lines.push("    matches = candidates");
  }
  lines.push(
    `    passed = ${selection.expectSymbol === "_entity_count_interval_exact" ? "len(matches) == expected[0]" : "_entity_in(len(matches), expected)"}`,
    "    _component_query_identity(ctx)",
    "    result: JsonRecord = {",
    "        'success': passed,",
    "        'status': 'pass' if passed else 'fail',",
    "        'count': len(matches),",
    "        'candidateCount': len(candidates),",
    "        'expect': {'min': expected[0], 'max': expected[1], 'passed': passed},",
    "    }",
    "    return matches, result"
  );
  if (includeReferenceResolver)
    lines.push(
      "",
      'def _reference_query_resolve_for_plan(ctx: object, ref: "JsonObject", kind: "str | None" = None) -> "adsk.core.Base":',
      "    return _entity_resolve_reference_impl(ctx, ref, kind, _reference_query_query_for_plan)"
    );
  return lines.join("\n") + "\n";
};

export const cadReferenceQueryResolverSource = (
  plan: CadReferenceQueryPlan,
  includeReferenceResolver = true
): string => {
  if (plan.componentSelection)
    return componentReferenceQuerySource(
      plan,
      plan.componentSelection,
      includeReferenceResolver
    );
  const lines = [
    cadReferenceQueryCandidateResolverSource(plan).trimEnd(),
    cadReferenceQueryFilterCallbacksSource(plan).trimEnd(),
    "",
    'def _reference_query_query_for_plan(ctx: object, data: "JsonObject") -> "tuple[list[adsk.core.Base], JsonRecord]":',
    `    _entity_input_keys(data, optional=${pythonTuple(plan.queryFields)})`,
  ];
  if (plan.queryFields.includes("schemaVersion")) {
    lines.push(
      "    if 'schemaVersion' in data and (type(data['schemaVersion']) is not int or data['schemaVersion'] != 1):",
      "        raise ValueError('schemaVersion must be 1')"
    );
  }
  if (plan.queryFields.includes("instances")) {
    lines.push(
      "    if 'instances' in data and type(data['instances']) is not bool:",
      "        raise ValueError('instances must be boolean')"
    );
  }
  if (plan.queryFields.includes("unique"))
    lines.push(
      "    if 'unique' in data and type(data['unique']) is not bool:",
      "        raise ValueError('unique must be boolean')"
    );
  if (
    plan.queryFields.includes("unique") &&
    plan.queryFields.includes("expect")
  )
    lines.push(
      "    if data.get('unique') and 'expect' in data:",
      "        raise ValueError('unique and expect are exclusive')"
    );
  lines.push(
    `    expected = ${plan.expectSymbol}(data.get('expect', 1), 'expect')`,
    `    filters = _reference_query_filter_values_for_plan(${filterNormalizationUsesContext(plan.filterSteps as readonly CadReferenceQueryFilterStep[]) ? "ctx, data" : "data"})`
  );
  if (plan.queryFields.includes("groupBy"))
    lines.push(
      "    if 'groupBy' in data:",
      "        _reference_query_validate_group_by(data['groupBy'])"
    );
  const plannedFrame = plan.frameValue;
  if (plan.queryFields.includes("frame")) {
    if (
      typeof plannedFrame === "string" &&
      ["context", "component", "root"].includes(plannedFrame)
    ) {
      lines.push(
        `    if data.get('frame', 'context') != ${pythonLiteral(plannedFrame)}:`,
        "        raise ValueError('frame changed after reference query planning')"
      );
    } else {
      lines.push(
        "    frame = data.get('frame', 'context')",
        "    if not isinstance(frame, (str, dict)):",
        "        raise ValueError('frame must be context, component, root, or a frame descriptor')",
        "    if isinstance(frame, dict):",
        "        frame = _entity_json_object(frame, 'frame')",
        "    if frame != " + pythonLiteral(plannedFrame) + ":",
        "        raise ValueError('frame changed after reference query planning')",
        "    if frame not in ('context', 'component', 'root'):",
        "        _entity_frame_target(ctx, _cad_cast('JsonValue', frame))"
      );
    }
  }
  lines.push(
    "    _reference_query_assert_identity(ctx)",
    `    _reference_query_validate_kind(data.get('kind', ${pythonLiteral(plan.queryKind)}), ${pythonLiteral(plan.queryKind)})`
  );
  const candidateArgs =
    plan.scopeSymbol === "_reference_query_scope_root" ? "ctx" : "ctx, data";
  const reasonArgs = hasFilter(
    plan.filterSteps as readonly CadReferenceQueryFilterStep[],
    ["axis", "position", "bbox", "level", "adjacency"]
  )
    ? "ctx, entity, filters"
    : "entity, filters";
  lines.push(
    `    candidates = _reference_query_candidates_for_plan(${candidateArgs})`,
    "    matches: list[adsk.core.Base] = []",
    "    for entity in candidates:",
    `        if not _reference_query_reasons_for_plan(${reasonArgs}):`,
    "            matches.append(entity)",
    "    passed = _entity_in(len(matches), expected)",
    "    _reference_query_assert_identity(ctx)",
    "    result: JsonRecord = {",
    "        'success': passed,",
    "        'status': 'pass' if passed else 'fail',",
    "        'count': len(matches),",
    "        'candidateCount': len(candidates),",
    "        'expect': {'min': expected[0], 'max': expected[1], 'passed': passed},",
    "    }",
    "    return matches, result"
  );
  if (includeReferenceResolver)
    lines.push(
      "",
      'def _reference_query_resolve_for_plan(ctx: object, ref: "JsonObject", kind: "str | None" = None) -> "adsk.core.Base":',
      "    return _entity_resolve_reference_impl(ctx, ref, kind, _reference_query_query_for_plan)"
    );
  return lines.join("\n") + "\n";
};

const componentCandidateCall = (
  selection: CadComponentSelectionPlan
): string => {
  switch (selection.candidateSymbol) {
    case "_component_global_candidates":
    case "_component_instance_candidates":
      return `${selection.candidateSymbol}(ctx, component, occurrence)`;
    case "_component_scoped_candidate":
      return `${selection.candidateSymbol}(component)`;
    case "_component_target_single_candidate":
      return `${selection.candidateSymbol}(component, occurrence, target)`;
    case "_component_target_instance_candidates":
      return `${selection.candidateSymbol}(ctx, component, occurrence, target)`;
    default:
      throw new Error(
        "Unsupported cadComponentSelectionPlan candidate symbol: " +
          selection.candidateSymbol
      );
  }
};

/**
 * Compose the selected candidate/scope helpers without adding another
 * enumerator or changing the component selector's public contract.
 */
export const cadReferenceQueryCandidateResolverSource = (
  plan: CadReferenceQueryPlan
): string => {
  const lines = [
    `def _reference_query_candidates_for_plan(${plan.componentSelection ? 'ctx: "_CadComponentSelectionContext"' : "ctx: object"}${["_reference_query_scope_root", "_component_scope_root"].includes(plan.scopeSymbol) ? "" : ', data: "JsonObject"'}) -> "list[adsk.core.Base]":`,
  ];
  if (plan.componentSelection) {
    const selection = plan.componentSelection;
    if (selection.scopeSymbol === "_component_scope_root") {
      lines.push(
        `    _scope, component, occurrence = ${selection.scopeSymbol}(ctx)`
      );
      lines.push(`    return ${componentCandidateCall(selection)}`);
    } else if (selection.scopeSymbol === "_component_scope_target") {
      lines.push(
        `    _scope, component, occurrence, target = ${selection.scopeSymbol}(ctx, data)`
      );
      lines.push(`    return ${componentCandidateCall(selection)}`);
    } else if (selection.scopeSymbol === "_component_scope") {
      lines.push(
        `    _scope, component, occurrence = ${selection.scopeSymbol}(ctx, data)`
      );
      lines.push(`    return ${componentCandidateCall(selection)}`);
    } else {
      throw new Error(
        "Unsupported cadComponentSelectionPlan scope symbol: " +
          selection.scopeSymbol
      );
    }
    return lines.join("\n") + "\n";
  }

  if (plan.scopeSymbol === "_reference_query_scope_root") {
    lines.push(`    component, occurrence = ${plan.scopeSymbol}(ctx)`);
  } else if (plan.scopeSymbol === "_reference_query_scope") {
    lines.push(`    component, occurrence = ${plan.scopeSymbol}(ctx, data)`);
  } else if (
    plan.scopeSymbol === "_reference_query_scope_body" ||
    plan.scopeSymbol === "_reference_query_scope_feature"
  ) {
    lines.push(
      `    component, occurrence, target = ${plan.scopeSymbol}(ctx, data)`
    );
  } else {
    throw new Error("Unsupported reference query scope symbol.");
  }

  if (
    plan.candidateSymbol === "_reference_query_candidates_member" &&
    plan.candidateArgument === "sketches" &&
    plan.scopeSymbol === "_reference_query_scope_root" &&
    plan.candidateRunnerSymbol === "_reference_query_candidates_single"
  ) {
    lines.push(
      "    sketches = component.sketches",
      "    return [",
      "        _cad_context_proxy(ctx, sketches.item(index), occurrence)",
      "        for index in range(sketches.count)",
      "    ]"
    );
    return lines.join("\n") + "\n";
  }

  if (plan.candidateArgument !== undefined) {
    lines.push(
      '    def _reference_query_select(ctx: object, component: "adsk.fusion.Component", occurrence: "adsk.fusion.Occurrence | None", target: "adsk.core.Base | None") -> "list[adsk.core.Base]":'
    );
    lines.push(
      `        return ${plan.candidateSymbol}(ctx, component, occurrence, target, ${pythonLiteral(plan.candidateArgument)})`
    );
  } else if (
    plan.candidateSymbol === "_reference_query_candidates_invalid_kind"
  ) {
    lines.push(
      '    def _reference_query_select(ctx: object, component: "adsk.fusion.Component", occurrence: "adsk.fusion.Occurrence | None", target: "adsk.core.Base | None") -> "list[adsk.core.Base]":'
    );
    lines.push(
      `        return ${plan.candidateSymbol}(ctx, component, occurrence, target, ${pythonLiteral(plan.candidateArgument)})`
    );
  } else {
    lines.push(`    _reference_query_select = ${plan.candidateSymbol}`);
  }

  if (!plan.candidateRunnerSymbol) {
    lines.push(
      `    return ${plan.candidateSymbol}(ctx, component, occurrence, None)`
    );
  } else if (
    plan.candidateRunnerSymbol === "_reference_query_candidates_single"
  ) {
    lines.push(
      `    return ${plan.candidateRunnerSymbol}(ctx, component, occurrence, _reference_query_select)`
    );
  } else if (
    plan.candidateRunnerSymbol === "_reference_query_candidates_instances"
  ) {
    lines.push(
      `    return ${plan.candidateRunnerSymbol}(ctx, component, occurrence, _reference_query_select)`
    );
  } else if (
    plan.candidateRunnerSymbol ===
      "_reference_query_target_candidates_single" ||
    plan.candidateRunnerSymbol ===
      "_reference_query_target_candidates_instances"
  ) {
    lines.push(
      `    return ${plan.candidateRunnerSymbol}(ctx, component, occurrence, _reference_query_select, target)`
    );
  } else {
    throw new Error("Unsupported reference query candidate runner.");
  }
  return lines.join("\n") + "\n";
};

/**
 * Select filter and cardinality capabilities for one concrete reference query.
 * Component queries reuse their dedicated selector; other kinds select a
 * per-kind candidate enumerator and only the scope/instance runner required by
 * that input.
 */
export const cadReferenceQueryPlan = (
  queryValue: unknown,
  expectedKind?: string,
  includeReferenceResolver = true
): CadReferenceQueryPlan =>
  planForQuery(queryValue, expectedKind, includeReferenceResolver);

/**
 * Build plans only after the alias values referenced by this reference have
 * been observed and identity-checked. Missing observations never broaden code.
 */
export const cadObservedReferenceQueryPlans = (
  reference: JsonValue,
  snapshot: CadAliasSnapshot,
  expectedKind?: string,
  includeReferenceResolver = true
): readonly CadReferenceQueryPlan[] => {
  const discovered = discoverCadReferenceObservations(
    reference,
    snapshot,
    expectedKind
  );
  if (discovered.missing.length)
    throw new Error(
      "Reference query plan requires observed aliases: " +
        discovered.missing.join(", ")
    );
  return discovered.queries.map((query) =>
    planForQuery(query, expectedKind, includeReferenceResolver)
  );
};
