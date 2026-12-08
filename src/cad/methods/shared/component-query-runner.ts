import {
  cadComponentSelectionPlan,
  type CadComponentFilterStep,
} from "./component-selection";
import {
  cadReferenceQueryCandidateResolverSource,
  cadReferenceQueryLiteral,
  type CadReferenceQueryPlan,
} from "./reference-query-plan";

const pythonTuple = (values: readonly string[]): string =>
  values.length === 0
    ? "()"
    : `(${values.map(cadReferenceQueryLiteral).join(", ")}${values.length === 1 ? "," : ""})`;

const nestedFilterStages = (
  steps: readonly CadComponentFilterStep[]
): {
  readonly preFilterSteps: readonly CadComponentFilterStep[];
  readonly postFilterSteps: readonly CadComponentFilterStep[];
} => {
  const stages = cadComponentSelectionPlan({
    kind: "component",
    filters: Object.fromEntries(steps.map(({ key }) => [key, null])),
  });
  const byKey = new Map(steps.map((step) => [step.key, step]));
  return {
    preFilterSteps: stages.preFilterSteps.map((step) => byKey.get(step.key)!),
    postFilterSteps: stages.postFilterSteps.map((step) => byKey.get(step.key)!),
  };
};

const validatorList = (
  steps: readonly CadComponentFilterStep[],
  context: string
): string =>
  `[${steps
    .map(
      (step) =>
        `(${cadReferenceQueryLiteral(step.key)}, ${componentValidator(step, context)})`
    )
    .join(", ")}]`;

const componentValidator = (
  step: CadComponentFilterStep,
  context: string
): string => {
  const value = "value";
  switch (step.key) {
    case "attributes":
      return `lambda ${value}: _entity_attribute_filters(_cad_cast("JsonValue", ${value}))`;
    case "name":
      return "_entity_name_filter";
    case "geometry":
      return `lambda ${value}: _entity_geometry_filter(${value}, ${cadReferenceQueryLiteral(step.geometryAllowed ?? [])})`;
    case "radius":
    case "length":
      return `lambda ${value}: _component_nonnegative_interval(${context}, ${value}, ${cadReferenceQueryLiteral(step.key)})`;
    case "axis":
      return "_cad_direction";
    case "position":
      return `lambda ${value}: _component_position_filter(${context}, ${value})`;
    case "bbox":
      return `lambda ${value}: _component_bbox_filter(${context}, ${value})`;
    case "level":
      return `lambda ${value}: _component_level_filter(${context}, ${value})`;
    case "adjacency": {
      const stages = nestedFilterStages(step.nested ?? []);
      return `lambda ${value}: ${step.validatorSymbol ?? "_component_adjacency_filter_without_refs"}(${context}, ${value}, ${validatorList(stages.preFilterSteps, context)}, ${validatorList(stages.postFilterSteps, context)}, ${step.expectSymbol ?? "_entity_count_interval_min"})`;
    }
    default:
      throw new Error(`Unsupported component filter validator: ${step.key}`);
  }
};

const predicateSource = (
  step: CadComponentFilterStep,
  selection: NonNullable<CadReferenceQueryPlan["componentSelection"]>
): string[] => {
  switch (step.key) {
    case "attributes":
      return [
        "lambda entity: _component_attribute_reasons(entity, _cad_cast('Sequence[_EntityAttributePredicate]', normalized['attributes']))",
      ];
    case "name":
      return [
        "lambda entity: _entity_name_reasons(getattr(entity, 'name', None), _cad_cast('str', normalized['name']))",
      ];
    case "geometry":
    case "radius":
    case "length":
    case "axis":
      return [
        `lambda entity: _component_reason(entity, ${cadReferenceQueryLiteral(step.key)})`,
      ];
    case "position":
    case "bbox":
    case "level": {
      const valueType =
        step.key === "position"
          ? "Sequence[int | float]"
          : "Mapping[str, object]";
      const boundsSymbol = selection.boundsSymbol ?? "_component_bounds";
      const boundsArgs =
        boundsSymbol === "_component_bounds" ? "entity" : "ctx, entity";
      const frameArgs =
        boundsSymbol === "_component_bounds_in_target_frame"
          ? ", frame_target"
          : "";
      return [
        `lambda entity: _component_${step.key}_reasons(_cad_cast(${cadReferenceQueryLiteral(valueType)}, normalized[${cadReferenceQueryLiteral(step.key)}]), ${boundsSymbol}(${boundsArgs})${frameArgs}, tolerance)`,
      ];
    }
    case "adjacency":
      return [
        "lambda entity: _component_adjacency_reasons(entity, _cad_cast('Mapping[str, object]', normalized['adjacency']))",
      ];
    case "tolerance":
    case "angleTolerance":
      return [];
    default:
      throw new Error(`Unsupported component filter predicate: ${step.key}`);
  }
};

/**
 * Render the component-query callback extracted from the frozen entity-list
 * implementation at c9cf9ee (entity-list-plan.ts:829-1009; file SHA-256
 * b3eeebe6b0b7026581279c03414e9822386acff79db4a09995365ae54ee6f445).
 * Candidate selection and literal encoding remain canonical plan operations.
 */
export const cadComponentReferenceQueryRunnerSource = (
  plan: CadReferenceQueryPlan
): string => {
  const selection = plan.componentSelection;
  if (!selection) throw new TypeError("Expected a component selection plan.");

  const lines = [
    cadReferenceQueryCandidateResolverSource(plan).trimEnd(),
    "",
    'def _reference_query_query_for_plan(ctx: "_CadComponentSelectionContext", data: "JsonObject") -> "tuple[list[adsk.core.Base], JsonRecord]":',
    `    _entity_input_keys(data, optional=${pythonTuple(plan.queryFields)})`,
  ];
  if (plan.queryFields.includes("schemaVersion"))
    lines.push(
      "    if 'schemaVersion' in data and (type(data['schemaVersion']) is not int or data['schemaVersion'] != 1):",
      "        raise ValueError('schemaVersion must be 1')"
    );
  for (const key of ["unique", "instances"]) {
    if (plan.queryFields.includes(key))
      lines.push(
        `    if '${key}' in data and type(data['${key}']) is not bool:`,
        `        raise ValueError('${key} must be boolean')`
      );
  }
  if (
    plan.queryFields.includes("unique") &&
    plan.queryFields.includes("expect")
  )
    lines.push(
      "    if data.get('unique') and 'expect' in data:",
      "        raise ValueError('unique and expect are exclusive')"
    );
  lines.push(
    `    expected = ${selection.expectSymbol}(data.get('expect', ${cadReferenceQueryLiteral(selection.defaultExpect)}), 'expect')`
  );
  if (plan.queryFields.includes("filters"))
    lines.push(
      "    filters = _entity_json_object(data.get('filters', {}), 'filters')",
      `    unsupported = set(filters) - set(${pythonTuple(selection.filterKeys)})`,
      "    if unsupported:",
      "        raise ValueError('Unsupported geometry filters: ' + ', '.join(sorted(unsupported)))",
      `    _entity_input_keys(filters, required=${pythonTuple(selection.filterKeys)})`
    );

  const hasPreFilters = selection.preFilterSteps.length > 0;
  const hasPostFilters = selection.postFilterSteps.length > 0;
  if (hasPreFilters) {
    lines.push(
      `    normalized = _component_filter_values(filters, ${validatorList(selection.preFilterSteps, "ctx")})`
    );
  }

  if (selection.toleranceMode === "linear")
    lines.push("    tolerance = _component_linear_tolerance(ctx, filters)");
  else if (selection.toleranceMode === "angular")
    lines.push(
      "    angle_tolerance = _component_angular_tolerance(ctx, filters)"
    );
  else if (selection.toleranceMode === "both")
    lines.push(
      "    tolerance, angle_tolerance = _component_tolerance_values(ctx, filters)"
    );

  if (hasPostFilters) {
    const operation = hasPreFilters ? "update" : "=";
    const value = `_component_filter_values(filters, ${validatorList(selection.postFilterSteps, "ctx")})`;
    lines.push(
      operation === "update"
        ? `    normalized.update(${value})`
        : `    normalized ${operation} ${value}`
    );
  }

  if (selection.roots.includes("_component_attribute_context_validate"))
    lines.push("    _component_attribute_context_validate(normalized)");

  if (selection.frameSymbol) {
    const frameValue = "_component_query_frame(data)";
    if (selection.frameTargetSymbol === "_component_frame_invalid_name") {
      lines.push(`    _component_frame_invalid_name(ctx, ${frameValue})`);
    } else if (selection.frameTargetSymbol) {
      const frameTarget = `${selection.frameTargetSymbol}(ctx, _cad_cast("JsonValue", ${frameValue}))`;
      if (selection.boundsSymbol === "_component_bounds_in_target_frame")
        lines.push(`    frame_target = ${frameTarget}`);
      else lines.push(`    ${frameTarget}`);
    } else {
      lines.push(`    ${frameValue}`);
    }
  }

  lines.push(
    "    _component_query_identity(ctx)",
    `    candidates = _reference_query_candidates_for_plan(${selection.scopeSymbol === "_component_scope_root" ? "ctx" : "ctx, data"})`
  );
  if (selection.directNameMatch) {
    lines.push(
      "    matches = [entity for entity in candidates if getattr(entity, 'name', None) == normalized['name']]"
    );
  } else if (selection.filterSteps.length > 0) {
    const predicates = selection.filterSteps.flatMap((step) =>
      predicateSource(step, selection)
    );
    if (predicates.length > 0)
      lines.push(
        `    matches = _component_matches(candidates, [${predicates.join(", ")}])`
      );
    else lines.push("    matches = candidates");
  } else {
    lines.push("    matches = candidates");
  }

  if (selection.expectSymbol === "_entity_count_interval_exact")
    lines.push("    passed = len(matches) == expected[0]");
  else lines.push("    passed = _entity_in(len(matches), expected)");
  lines.push(
    "    _component_query_identity(ctx)",
    "    result: JsonRecord = {'success': passed, 'status': 'pass' if passed else 'fail', 'count': len(matches), 'candidateCount': len(candidates)}",
    "    return matches, result",
    ""
  );
  return lines.join("\n");
};

/**
 * The callback above owns its selected field validation. Do not retain the
 * generic field validators as independent roots. Nested helpers can still
 * select them through their real dependencies.
 */
export const cadComponentReferenceQueryRunnerPlan = (
  plan: CadReferenceQueryPlan
): CadReferenceQueryPlan => {
  if (!plan.componentSelection)
    throw new TypeError("Expected a component selection plan.");
  const replacedRoots = new Set([
    "_component_query_fields",
    "_component_filter_fields",
    "_ENTITY_QUERY_FIELDS",
    "_entity_fields",
  ]);
  return {
    ...plan,
    roots: [
      ...plan.roots.filter((symbol) => !replacedRoots.has(symbol)),
      "_entity_input_keys",
      ...(plan.queryFields.includes("filters") ? ["_entity_json_object"] : []),
    ],
    // This helper only invokes the supplied validators; its canonical metadata
    // incorrectly also selects the unrelated filter-field parser.
    definitions: plan.definitions.map((definition) =>
      definition.symbol === "_component_filter_values"
        ? { ...definition, dependencies: [] }
        : definition
    ),
  };
};
