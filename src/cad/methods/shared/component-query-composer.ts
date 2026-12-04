import type {
  CadComponentFilterStep,
  CadComponentSelectionPlan,
} from "./component-selection";

const tuple = (values: readonly string[]): string =>
  `(${values.map((value) => JSON.stringify(value)).join(", ")}${values.length === 1 ? "," : ""})`;

const validator = (
  step: CadComponentFilterStep,
  value: string,
  jsonValue = false
): string => {
  switch (step.key) {
    case "attributes":
      return `_entity_attribute_filters(${jsonValue ? value : `_cad_cast("JsonValue", ${value})`})`;
    case "name":
      return `_entity_name_filter(${value})`;
    case "geometry":
      return `_entity_geometry_filter(${value}, ${tuple(step.geometryAllowed ?? [])})`;
    case "radius":
    case "length":
      return `_component_nonnegative_interval(context, ${value}, ${JSON.stringify(step.key)})`;
    case "axis":
      return `_cad_direction(${value})`;
    case "position":
    case "bbox":
    case "level":
      return `${step.validatorSymbol}(context, ${value})`;
    case "adjacency": {
      const nested = step.nested ?? [];
      const callbacks = (pre: boolean): string =>
        `[${nested
          .filter(({ key }) =>
            pre
              ? ["attributes", "name", "geometry"].includes(key)
              : ![
                  "attributes",
                  "name",
                  "geometry",
                  "tolerance",
                  "angleTolerance",
                ].includes(key)
          )
          .map(
            (item) =>
              `(${JSON.stringify(item.key)}, lambda value: ${validator(item, "value")})`
          )
          .join(", ")}]`;
      return `${step.validatorSymbol}(context, ${value}, ${callbacks(true)}, ${callbacks(false)}, ${step.expectSymbol})`;
    }
    default:
      throw new Error(`Unsupported component filter validator: ${step.key}`);
  }
};

const valueName = (step: CadComponentFilterStep): string =>
  `_component_${step.key}`;
const needsValue = (step: CadComponentFilterStep): boolean =>
  ["attributes", "name", "position", "bbox", "level", "adjacency"].includes(
    step.key
  );

/** Compose the existing selector helpers; no alternate candidate enumeration. */
export const cadComponentReferenceQueryResolverSource = (input: {
  readonly selection: CadComponentSelectionPlan;
  readonly queryFields: readonly string[];
  readonly includeReferenceResolver?: boolean;
  readonly candidateSource: string;
  readonly frameLiteral?: string;
}): string => {
  const { selection, queryFields } = input;
  const lines = [
    input.candidateSource.trimEnd(),
    "",
    'def _reference_query_query_for_plan(ctx: object, data: "JsonObject") -> "tuple[list[adsk.core.Base], JsonRecord]":',
    `    _entity_input_keys(data, optional=${tuple(queryFields)})`,
  ];
  if (queryFields.includes("unique"))
    lines.push(
      "    if type(data['unique']) is not bool:",
      "        raise ValueError('unique must be boolean')"
    );
  if (queryFields.includes("schemaVersion"))
    lines.push(
      "    if 'schemaVersion' in data and (type(data['schemaVersion']) is not int or data['schemaVersion'] != 1):",
      "        raise ValueError('schemaVersion must be 1')"
    );
  if (queryFields.includes("instances"))
    lines.push(
      "    if 'instances' in data and type(data['instances']) is not bool:",
      "        raise ValueError('instances must be boolean')"
    );
  if (queryFields.includes("unique") && queryFields.includes("expect"))
    lines.push(
      "    if data.get('unique') and 'expect' in data:",
      "        raise ValueError('unique and expect are exclusive')"
    );
  lines.push(
    `    expected = ${selection.expectSymbol}(data.get('expect', 1), 'expect')`,
    `    filters = _entity_json_object(data.get('filters', {}), 'filters')`,
    `    unsupported = set(filters)${selection.filterKeys.length ? ` - set(${tuple(selection.filterKeys)})` : ""}`,
    "    if unsupported:",
    "        raise ValueError('Unsupported geometry filters: ' + ', '.join(sorted(unsupported)))",
    '    context = _cad_cast("_CadComponentSelectionContext", ctx)'
  );
  const validate = (step: CadComponentFilterStep): void => {
    const expression = validator(
      step,
      `filters[${JSON.stringify(step.key)}]`,
      true
    );
    lines.push(
      `    ${needsValue(step) ? `${valueName(step)} = ` : ""}${expression}`
    );
  };
  selection.preFilterSteps.forEach(validate);
  const spatial = selection.boundsSymbol !== undefined;
  if (selection.toleranceMode) {
    const call =
      selection.toleranceMode === "both"
        ? "_component_tolerance_values(context, filters)"
        : selection.toleranceMode === "linear"
          ? "_component_linear_tolerance(context, filters)"
          : "_component_angular_tolerance(context, filters)";
    lines.push(
      `    ${spatial ? "_component_tolerance = " : ""}${call}${spatial && selection.toleranceMode === "both" ? "[0]" : ""}`
    );
  }
  selection.postFilterSteps.forEach(validate);
  if (
    selection.filterSteps.some(
      ({ key, nested }) =>
        key === "attributes" ||
        nested?.some((step) => step.key === "attributes")
    )
  ) {
    const fields = selection.filterSteps
      .filter(
        ({ key, nested }) =>
          key === "attributes" ||
          (key === "adjacency" &&
            nested?.some((step) => step.key === "attributes"))
      )
      .map((step) => `${JSON.stringify(step.key)}: ${valueName(step)}`);
    lines.push(
      `    _component_attribute_context_validate({${fields.join(", ")}})`
    );
  }
  if (queryFields.includes("groupBy"))
    lines.push("    _component_group_by_validate(data['groupBy'])");
  if (selection.frameSymbol) {
    lines.push(
      `    frame = ${selection.frameSymbol}(data)`,
      `    if frame != ${input.frameLiteral}:`,
      "        raise ValueError('frame changed after reference query planning')"
    );
  }
  lines.push(
    "    _component_query_identity(context)",
    '    _reference_query_validate_kind(data.get("kind", "component"), "component")'
  );
  if (selection.frameTargetSymbol)
    lines.push(
      `    ${selection.boundsSymbol === "_component_bounds_in_target_frame" ? "_component_frame_target = " : ""}${selection.frameTargetSymbol}(context, frame)`
    );
  lines.push(
    `    candidates = _reference_query_candidates_for_plan(context${selection.scopeSymbol === "_component_scope_root" ? "" : ", data"})`
  );
  if (selection.directNameMatch)
    lines.push(
      "    matches = [entity for entity in candidates if getattr(entity, 'name', None) == _component_name]"
    );
  else if (
    selection.filterSteps.every(({ predicateSymbol }) => !predicateSymbol)
  )
    lines.push("    matches = candidates");
  else {
    lines.push(
      "    matches: list[adsk.core.Base] = []",
      "    for entity in candidates:"
    );
    if (selection.boundsSymbol) {
      const args =
        selection.boundsSymbol === "_component_bounds"
          ? "entity"
          : selection.boundsSymbol === "_component_bounds_in_target_frame"
            ? "context, entity, _component_frame_target"
            : "context, entity";
      lines.push(`        bounds = ${selection.boundsSymbol}(${args})`);
    }
    lines.push("        reasons: list[str] = []");
    for (const step of selection.filterSteps) {
      if (!step.predicateSymbol) continue;
      const args =
        step.key === "name"
          ? "getattr(entity, 'name', None), _component_name"
          : step.reason
            ? `entity, ${JSON.stringify(step.reason)}`
            : ["position", "bbox", "level"].includes(step.key)
              ? `${valueName(step)}, bounds, _component_tolerance`
              : `entity, ${valueName(step)}`;
      lines.push(`        reasons.extend(${step.predicateSymbol}(${args}))`);
    }
    lines.push("        if not reasons:", "            matches.append(entity)");
  }
  lines.push(
    `    passed = ${selection.expectSymbol === "_entity_count_interval_exact" ? "len(matches) == expected[0]" : "_entity_in(len(matches), expected)"}`,
    "    _component_query_identity(context)",
    "    result: JsonRecord = {",
    "        'success': passed,",
    "        'status': 'pass' if passed else 'fail',",
    "        'count': len(matches),",
    "        'candidateCount': len(candidates),",
    "        'expect': {'min': expected[0], 'max': expected[1], 'passed': passed},",
    "    }",
    "    return matches, result"
  );
  if (input.includeReferenceResolver !== false)
    lines.push(
      "",
      'def _reference_query_resolve_for_plan(ctx: object, ref: "JsonObject", kind: "str | None" = None) -> "adsk.core.Base":',
      "    return _entity_resolve_reference_impl(ctx, ref, kind, _reference_query_query_for_plan)"
    );
  lines.push("");
  return lines.join("\n");
};
