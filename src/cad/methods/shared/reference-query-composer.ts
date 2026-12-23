import type { JsonValue } from "../../../contracts";
import type { CadSourceDefinition, CadSourceReference } from "../../types";
import {
  cadComponentReferenceQueryRunnerPlan,
  cadComponentReferenceQueryRunnerSource,
} from "./component-query-runner";
import {
  discoverCadReferenceObservations,
  type CadAliasSnapshot,
} from "../../routing/alias-observations";
import {
  cadReferenceQueryLiteral,
  cadReferenceQueryPlan,
  cadReferenceQueryRunnerSource,
  type CadReferenceQueryContext,
} from "./reference-query-plan";

export interface CadReferenceQueryComposition {
  readonly roots: readonly string[];
  readonly definitions: readonly CadSourceDefinition[];
  readonly sources: readonly CadSourceReference[];
  readonly typingSources: readonly CadSourceReference[];
  readonly resolverSource: string;
}

const isQueryObject = (
  value: JsonValue
): value is Readonly<Record<string, JsonValue>> =>
  value !== null && typeof value === "object" && !Array.isArray(value);

const uniqueSources = <T>(
  values: readonly T[],
  identity: (value: T) => string
): readonly T[] => {
  const selected = new Map<string, T>();
  for (const value of values) {
    const key = identity(value);
    const previous = selected.get(key);
    if (previous && JSON.stringify(previous) !== JSON.stringify(value))
      throw new Error("Conflicting reference query source: " + key);
    selected.set(key, value);
  }
  return [...selected.values()];
};

// Only reference-query nodes may acquire the canonical resolver's default
// expectation. Other added fields and changed values remain unbound.
const normalizedQueryMatcherSource = [
  'def _reference_query_matches_observed(actual: object, expected: "JsonValue", query: bool = False) -> bool:',
  "    if isinstance(expected, dict):",
  "        if not isinstance(actual, dict):",
  "            return False",
  "        observed = expected",
  "        current = _cad_cast('JsonObject', actual)",
  "        extra = set(current) - set(observed)",
  "        if extra and not (query and extra == {'expect'} and type(current['expect']) is int and current['expect'] == 1 and not observed.get('unique')):",
  "            return False",
  "        return all(key in current and _reference_query_matches_observed(current[key], value, key == 'query') for key, value in observed.items())",
  "    if isinstance(expected, list):",
  "        if not isinstance(actual, list):",
  "            return False",
  "        items = _cad_cast('list[JsonValue]', actual)",
  "        return len(items) == len(expected) and all(_reference_query_matches_observed(left, right) for left, right in zip(items, expected))",
  "    return actual == expected",
  "",
].join("\n");

/**
 * Compose concrete, already observed query values. The enclosing reference
 * context still owns alias-byte and document guards; this dispatcher refuses
 * every query not bound by the observed plan, before candidate enumeration.
 */
export const cadReferenceQueryComposition = (
  queries: readonly JsonValue[],
  context?: CadReferenceQueryContext
): CadReferenceQueryComposition => {
  if (!queries.length)
    throw new Error("Reference query composition requires observed queries.");
  const groups = new Map<
    string,
    { readonly component: boolean; readonly values: JsonValue[] }
  >();
  const plans = queries.map((query) => {
    if (!isQueryObject(query))
      throw new Error("Reference query composition requires query objects.");
    // The canonical single-reference resolver supplies the default expectation
    // before invoking its query callback.
    const normalized = {
      ...query,
      ...(!Object.hasOwn(query, "expect") && !query["unique"]
        ? { expect: 1 }
        : {}),
    };
    const observedPlan = cadReferenceQueryPlan(normalized, undefined, context);
    const plan = observedPlan.componentSelection
      ? cadComponentReferenceQueryRunnerPlan(observedPlan)
      : observedPlan;
    const component = plan.componentSelection !== undefined;
    const source = (
      component
        ? cadComponentReferenceQueryRunnerSource(plan)
        : cadReferenceQueryRunnerSource(plan)
    ).trimEnd();
    const values = groups.get(source)?.values ?? [];
    if (
      !values.some(
        (value) => JSON.stringify(value) === JSON.stringify(normalized)
      )
    )
      values.push(normalized);
    groups.set(source, { component, values });
    return plan;
  });
  const lines: string[] = [];
  const nested = (values: readonly JsonValue[]) =>
    values.some(
      (query) =>
        discoverCadReferenceObservations({ query }, {}).queries.length > 1
    );
  if ([...groups.values()].some(({ values }) => nested(values)))
    lines.push(normalizedQueryMatcherSource);
  const dispatch: string[] = [
    'def _reference_query_query_composed(ctx: object, data: "JsonObject") -> "tuple[list[adsk.core.Base], JsonRecord]":',
  ];
  let index = 0;
  for (const [source, { component, values }] of groups) {
    const name = `_reference_query_variant_${index++}`;
    lines.push(
      `def ${name}(ctx: object, data: "JsonObject") -> "tuple[list[adsk.core.Base], JsonRecord]":`,
      ...source.split("\n").map((line) => (line ? "    " + line : "")),
      `    return _reference_query_query_for_plan(${component ? "_cad_cast('_CadComponentSelectionContext', ctx)" : "ctx"}, data)`,
      ""
    );
    const candidates = values.map(cadReferenceQueryLiteral).join(", ");
    dispatch.push(
      nested(values)
        ? `    if any(_reference_query_matches_observed(data, observed, True) for observed in (${candidates},)):`
        : `    if data in (${candidates},):`,
      `        return ${name}(ctx, data)`
    );
  }
  dispatch.push(
    "    raise ValueError('Reference query changed after observed planning')",
    "",
    'def _reference_query_resolve_composed(ctx: object, ref: "JsonObject", kind: "str | None" = None) -> "adsk.core.Base":',
    "    return _entity_resolve_reference_impl(ctx, ref, kind, _reference_query_query_composed)",
    ""
  );
  return {
    roots: [...new Set(plans.flatMap((plan) => plan.roots))],
    definitions: uniqueSources(
      plans.flatMap((plan) => plan.definitions),
      (definition) => definition.symbol
    ),
    sources: uniqueSources(
      plans.flatMap((plan) => plan.sources),
      (source) => source.id
    ),
    typingSources: uniqueSources(
      plans.flatMap((plan) => plan.typingSources),
      (source) => source.id
    ),
    resolverSource: [...lines, ...dispatch].join("\n"),
  };
};

/**
 * Discover each independently typed slot rather than treating an array of slots
 * as one reference. Use the same decoded snapshot in the enclosing canonical
 * reference context, which verifies alias bytes when those aliases are visited.
 */
export const cadObservedReferenceQueryComposition = (
  references: readonly {
    readonly reference: JsonValue;
    readonly expectedKind?: string;
  }[],
  snapshot: CadAliasSnapshot,
  context?: CadReferenceQueryContext
): CadReferenceQueryComposition => {
  const queries = references.flatMap(({ reference, expectedKind }) => {
    const discovered = discoverCadReferenceObservations(
      reference,
      snapshot,
      expectedKind
    );
    if (discovered.missing.length)
      throw new Error(
        "Reference query composition requires observed aliases: " +
          discovered.missing.join(", ")
      );
    return discovered.queries;
  });
  return cadReferenceQueryComposition(queries, context);
};
