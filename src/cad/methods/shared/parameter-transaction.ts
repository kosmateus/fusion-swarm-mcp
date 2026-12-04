import type {
  CadMethodBuildInput,
  CadSourceDefinition,
  CadSourceReference,
} from "../../types";
import { cadMethod as parameterApplyMethod } from "../param-apply";
import { planPayloadDependencies } from "../../source-registry";

export interface CadSourcePlanFragment {
  readonly roots: readonly string[];
  readonly conditions?: Readonly<Record<string, boolean>>;
  readonly definitions: readonly CadSourceDefinition[];
  readonly sources: readonly CadSourceReference[];
  readonly typingSources?: readonly CadSourceReference[];
}

export interface CadParameterTransactionSourcePlan extends CadSourcePlanFragment {
  readonly conditions: Readonly<Record<string, boolean>>;
  readonly typingSources: readonly CadSourceReference[];
  readonly applyCall: (design: string, parameters: string) => string;
  readonly readExpressionsCall?: (design: string, names: string) => string;
}

const filename = "src/cad/methods/shared/parameter-transaction.py";
const applySymbol = "_param_apply_transaction";
const expressionsSymbol = "_parameter_transaction_expressions";

const transactionDefinitions: readonly CadSourceDefinition[] = [
  {
    symbol: applySymbol,
    sourceId: "shared.parameter-transaction.apply",
    dependencies: [
      { symbol: "_param_apply_plan" },
      { symbol: "_param_apply_expand" },
      { symbol: "_param_apply_validate" },
      { symbol: "_param_apply_write" },
    ],
  },
  {
    symbol: expressionsSymbol,
    sourceId: "shared.parameter-transaction.expressions",
    dependencies: [
      { symbol: "_param_apply_items" },
      { symbol: "_cad_document_cast" },
    ],
  },
];

const transactionSources: readonly CadSourceReference[] = [
  {
    id: "shared.parameter-transaction.apply",
    filename,
    symbol: applySymbol,
  },
  {
    id: "shared.parameter-transaction.expressions",
    filename,
    symbol: expressionsSymbol,
  },
];

const sameDependencies = (
  left: CadSourceDefinition,
  right: CadSourceDefinition
): boolean =>
  JSON.stringify(left.dependencies) === JSON.stringify(right.dependencies);

const sameSourceDetails = (
  left: CadSourceReference,
  right: CadSourceReference
): boolean =>
  left.symbol === right.symbol &&
  left.importName === right.importName &&
  left.guard === right.guard &&
  left.typeOnly === right.typeOnly &&
  JSON.stringify(left.nullArguments) === JSON.stringify(right.nullArguments) &&
  JSON.stringify(left.members) === JSON.stringify(right.members) &&
  JSON.stringify(left.typingMembers) === JSON.stringify(right.typingMembers) &&
  left.typeOnlyClassName === right.typeOnlyClassName &&
  left.typeOnlyProtocol === right.typeOnlyProtocol &&
  JSON.stringify(left.bindings) === JSON.stringify(right.bindings) &&
  JSON.stringify(left.annotationBindings) ===
    JSON.stringify(right.annotationBindings);

const equivalentSource = (
  left: CadSourceReference,
  right: CadSourceReference
): boolean =>
  sameSourceDetails(left, right) &&
  (left.importName !== undefined || left.filename === right.filename);

const selectedClosure = (
  fragment: CadSourcePlanFragment
): readonly {
  readonly definition: CadSourceDefinition;
  readonly source: CadSourceReference;
}[] => {
  const symbols = planPayloadDependencies(
    fragment.definitions,
    fragment.roots,
    fragment.conditions ?? {}
  );
  const definitions = new Map<string, CadSourceDefinition>();
  for (const definition of fragment.definitions) {
    if (definitions.has(definition.symbol))
      throw new Error(`Duplicate CAD source definition: ${definition.symbol}`);
    definitions.set(definition.symbol, definition);
  }
  const sources = new Map<string, CadSourceReference>();
  for (const source of fragment.sources) {
    if (sources.has(source.id))
      throw new Error(`Duplicate CAD source reference: ${source.id}`);
    sources.set(source.id, source);
  }
  return symbols.map((symbol) => {
    const definition = definitions.get(symbol);
    if (!definition)
      throw new Error(`Missing CAD source definition: ${symbol}`);
    const source = sources.get(definition.sourceId);
    if (!source || source.symbol !== symbol)
      throw new Error(`Missing canonical CAD source: ${definition.sourceId}`);
    return { definition, source };
  });
};

const mergeConditions = (
  left: Readonly<Record<string, boolean>>,
  right: Readonly<Record<string, boolean>>
): Readonly<Record<string, boolean>> => {
  const conditions = { ...left };
  for (const [name, enabled] of Object.entries(right)) {
    if (Object.hasOwn(conditions, name) && conditions[name] !== enabled)
      throw new Error(`Conflicting CAD source condition: ${name}`);
    conditions[name] = enabled;
  }
  return conditions;
};

const mergeClosures = (
  fragments: readonly (readonly {
    readonly definition: CadSourceDefinition;
    readonly source: CadSourceReference;
  }[])[]
): {
  readonly definitions: readonly CadSourceDefinition[];
  readonly sources: readonly CadSourceReference[];
} => {
  const selected = new Map<
    string,
    { definition: CadSourceDefinition; source: CadSourceReference }
  >();
  for (let index = 0; index < fragments.length; index += 1) {
    for (const item of fragments[index] ?? []) {
      const existing = selected.get(item.definition.symbol);
      if (!existing) {
        selected.set(item.definition.symbol, item);
        continue;
      }
      if (
        JSON.stringify(existing.definition) ===
          JSON.stringify(item.definition) &&
        equivalentSource(existing.source, item.source)
      )
        continue;
      if (
        sameDependencies(existing.definition, item.definition) &&
        equivalentSource(existing.source, item.source)
      )
        continue;
      if (
        item.definition.symbol === "_cad_cast" &&
        item.source.id === "param.apply.cast-alias"
      ) {
        selected.set(item.definition.symbol, item);
        continue;
      }
      throw new Error(
        `Conflicting CAD source definition: ${item.definition.symbol}`
      );
    }
  }
  const sourceIds = new Map<string, string>();
  const definitions: CadSourceDefinition[] = [];
  const sources: CadSourceReference[] = [];
  for (const { definition, source } of selected.values()) {
    const priorSymbol = sourceIds.get(source.id);
    if (priorSymbol && priorSymbol !== source.symbol)
      throw new Error(`CAD source ID is reused: ${source.id}`);
    sourceIds.set(source.id, source.symbol);
    definitions.push(definition);
    sources.push(source);
  }
  return { definitions, sources };
};

const mergeTypingSources = (
  sources: readonly CadSourceReference[]
): readonly CadSourceReference[] => {
  const selected = new Map<string, CadSourceReference>();
  const ids = new Set<string>();
  for (const source of sources) {
    const priorId = [...selected.values()].find(
      (item) => item.id === source.id && item.symbol !== source.symbol
    );
    if (priorId)
      throw new Error(`CAD typing source ID is reused: ${source.id}`);
    const existing = selected.get(source.symbol);
    if (existing) {
      if (!equivalentSource(existing, source))
        throw new Error(`Conflicting CAD typing source: ${source.symbol}`);
      continue;
    }
    if (ids.has(source.id)) continue;
    ids.add(source.id);
    selected.set(source.symbol, source);
  }
  return [...selected.values()];
};

const pythonKeywords = new Set([
  "False",
  "None",
  "True",
  "and",
  "as",
  "assert",
  "async",
  "await",
  "break",
  "class",
  "continue",
  "def",
  "del",
  "elif",
  "else",
  "except",
  "finally",
  "for",
  "from",
  "global",
  "if",
  "import",
  "in",
  "is",
  "lambda",
  "nonlocal",
  "not",
  "or",
  "pass",
  "raise",
  "return",
  "try",
  "while",
  "with",
  "yield",
]);

const pythonIdentifier = (value: string): string => {
  if (!/^[A-Za-z_][A-Za-z_0-9]*$/.test(value) || pythonKeywords.has(value))
    throw new Error(
      "Python identifier required for parameter transaction call"
    );
  return value;
};

const oneSelected = (
  roots: readonly string[],
  candidates: readonly string[],
  label: string
): string => {
  const matches = roots.filter((root) => candidates.includes(root));
  if (matches.length !== 1)
    throw new Error(`Expected one selected ${label} source`);
  return matches[0]!;
};

const optionalSelected = (
  roots: readonly string[],
  candidates: readonly string[],
  label: string
): string | undefined => {
  const matches = roots.filter((root) => candidates.includes(root));
  if (matches.length > 1)
    throw new Error(`Expected at most one selected ${label} source`);
  return matches[0];
};

const parameterTypingSources = (
  input: CadMethodBuildInput
): readonly CadSourceReference[] => {
  const sources = parameterApplyMethod.typingSources;
  return typeof sources === "function" ? sources(input) : (sources ?? []);
};

/**
 * Adds the canonical parameter engine to an already selected CAD source plan.
 * The caller must pass the design selected from its pinned, host-bound document.
 * Its wrapper must also retain the canonical `import adsk.core` needed by the
 * existing parameter writer.
 */
export const composeCadParameterTransactionSources = (
  base: CadSourcePlanFragment,
  input: CadMethodBuildInput,
  options: { readonly readExpressions?: boolean } = {}
): CadParameterTransactionSourcePlan => {
  // Reuse the public validator so private checkpoint fields cannot be dropped
  // while preparing the internal callable.
  parameterApplyMethod.buildWrapper(input);
  const methodRoots =
    typeof parameterApplyMethod.roots === "function"
      ? parameterApplyMethod.roots(input)
      : parameterApplyMethod.roots;
  const designRoot = "_cad_document_design";
  const selectedApplyRoots = methodRoots.filter((root) => root !== designRoot);
  const prepareExpression = oneSelected(
    selectedApplyRoots,
    [
      "_param_apply_expression_input",
      "_param_apply_expression_input_unitless",
      "_param_apply_expression_input_flexible",
    ],
    "expression input"
  );
  const expressionValidator = oneSelected(
    selectedApplyRoots,
    [
      "_param_apply_expression",
      "_param_apply_expression_unitless",
      "_param_apply_expression_flexible",
    ],
    "expression validator"
  );
  const guard = optionalSelected(
    selectedApplyRoots,
    ["_param_apply_reject_existing", "_param_apply_require_confirm"],
    "apply guard"
  );
  const writer = oneSelected(
    selectedApplyRoots,
    ["_param_apply_create", "_param_apply_upsert"],
    "apply writer"
  );
  const readExpressions = options.readExpressions ?? false;
  const roots = [
    applySymbol,
    prepareExpression,
    expressionValidator,
    ...(guard ? [guard] : []),
    writer,
    ...(readExpressions ? [expressionsSymbol] : []),
  ];
  const methodConditions =
    typeof parameterApplyMethod.conditions === "function"
      ? parameterApplyMethod.conditions(input)
      : parameterApplyMethod.conditions;
  const parameterFragment: CadSourcePlanFragment = {
    roots,
    conditions: methodConditions,
    definitions: [
      ...parameterApplyMethod.definitions,
      ...transactionDefinitions,
    ],
    sources: [...parameterApplyMethod.sources, ...transactionSources],
    typingSources: parameterTypingSources(input),
  };
  const conditions = mergeConditions(
    base.conditions ?? {},
    parameterFragment.conditions ?? {}
  );
  const merged = mergeClosures([
    selectedClosure({ ...base, conditions }),
    selectedClosure(parameterFragment),
  ]);
  const typingSources = mergeTypingSources([
    ...(base.typingSources ?? []),
    ...(parameterFragment.typingSources ?? []),
  ]);
  const mergedRoots = [...new Set([...base.roots, ...roots])];
  return {
    roots: mergedRoots,
    conditions,
    definitions: merged.definitions,
    sources: merged.sources,
    typingSources,
    applyCall: (design, parameters) =>
      `${applySymbol}(${pythonIdentifier(design)}, ${pythonIdentifier(parameters)}, ${prepareExpression}, ${expressionValidator}, ${guard ?? "None"}, ${writer})`,
    ...(readExpressions
      ? {
          readExpressionsCall: (design: string, names: string) =>
            `${expressionsSymbol}(${pythonIdentifier(design)}, ${pythonIdentifier(names)})`,
        }
      : {}),
  };
};
