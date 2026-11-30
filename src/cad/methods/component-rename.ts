import type { CadMethodBuildInput, CadMethodModule } from "../types";
import { createCadRuntime } from "../compiler";
import type { CadObservedAliasPreparation } from "../observed-alias-planner";
import type { CadObservedRoot } from "../observed-advance";
import { cadObservedChildRequestId } from "../observed-advance";
import type { CadObservedBuildFence } from "../observed-build";
import type { JsonValue } from "../../contracts";
import {
  cadAliasObservationGuardLines,
  createCadAliasObservationPreparer,
} from "../alias-observation-preparer";
import type { CadAliasSnapshot } from "../routing/alias-observations";
import {
  cadDocumentPinDefinitions,
  cadDocumentPinSources,
  cadDocumentTypingSources,
} from "./shared/document";
import {
  cadEntityAliasDefinitions,
  cadEntityAliasSources,
  cadEntityAliasTypingSources,
  cadEntityRootBodyContextTypingSources,
} from "./shared/entity-context";
import { cadComponentSelectionPlan } from "./shared/component-selection";

const filename = "src/cad/methods/component-rename.py";
const castSourceId = "component.rename.cast";
const byTokenSourceId = "component.rename.by-token";

type ReferenceMode = "root" | "token";

const isRecord = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === "object" && !Array.isArray(value);

const isRootReference = (value: unknown): boolean =>
  value === "root" ||
  (isRecord(value) &&
    value["name"] === "root" &&
    Object.keys(value).every((key) => ["kind", "name"].includes(key)) &&
    (value["kind"] === undefined || value["kind"] === "component"));

const referenceMode = (data: CadMethodBuildInput["data"]): ReferenceMode => {
  if (
    !isRecord(data) ||
    Object.keys(data).sort().join(",") !== "component,name"
  )
    throw new Error("component.rename requires only component and name");
  const { component, name } = data;
  if (
    typeof name !== "string" ||
    !name.trim() ||
    (typeof component !== "string" && !isRecord(component))
  )
    throw new Error("component.rename requires a component reference and name");
  if (typeof component === "string") {
    if (component === "root") return "root";
    throw new Error(
      "component.rename non-root names require observed compilation"
    );
  }

  if (component["kind"] !== undefined && component["kind"] !== "component")
    throw new Error("component.rename requires a component reference");
  if (component["query"] !== undefined)
    throw new Error(
      "component.rename query references require observed compilation"
    );
  if (
    component["component"] !== undefined ||
    component["occurrence"] !== undefined
  )
    throw new Error(
      "component.rename scoped references require observed compilation"
    );
  if (
    Object.keys(component).some(
      (key) => !["kind", "name", "token"].includes(key)
    )
  )
    throw new Error(
      "component.rename reference fields need a separate exact source plan"
    );
  if (component["token"]) {
    if (typeof component["token"] !== "string")
      throw new Error("component.rename token must be text");
    return "token";
  }
  if (component["name"] === "root") return "root";
  throw new Error(
    "component.rename non-root names require observed compilation"
  );
};

const observedReference = (root: CadObservedRoot): unknown => {
  if (
    root.input.operation !== "component.rename" ||
    !isRecord(root.input.data) ||
    Object.keys(root.input.data).sort().join(",") !== "component,name" ||
    typeof root.input.data["name"] !== "string" ||
    !root.input.data["name"].trim()
  )
    throw new Error("component.rename requires only component and name");
  const reference = root.input.data["component"];
  if (isRecord(reference) && Object.hasOwn(reference, "query")) {
    if (Object.keys(reference).some((key) => !["kind", "query"].includes(key)))
      throw new Error("component.rename query reference must be unscoped");
    simpleComponentQuery(reference["query"], reference["kind"]);
  } else {
    basicObservedReference(reference);
  }
  return reference;
};

interface BasicObservedReference {
  readonly mode: "name" | "root" | "token";
  readonly value: string;
  readonly scopedRoot?: boolean;
}

const basicObservedReference = (value: unknown): BasicObservedReference => {
  if (typeof value === "string") {
    if (!value)
      throw new Error("component.rename requires a nonempty reference");
    return value === "root" ? { mode: "root", value } : { mode: "name", value };
  }
  if (!isRecord(value))
    throw new Error("component.rename requires a name or component reference");
  if (value["kind"] !== undefined && value["kind"] !== "component")
    throw new Error("component.rename requires a component reference");
  if (
    value["query"] !== undefined ||
    value["occurrence"] !== undefined ||
    (value["component"] !== undefined &&
      (!isRootReference(value["component"]) ||
        Object.keys(value).some(
          (key) => !["kind", "name", "token", "component"].includes(key)
        )))
  )
    throw new Error(
      "component.rename query and scoped references need a separate exact source plan"
    );
  if (
    Object.keys(value).some(
      (key) => !["kind", "name", "token", "component"].includes(key)
    )
  )
    throw new Error(
      "component.rename reference fields need a separate exact source plan"
    );
  if (value["token"]) {
    if (typeof value["token"] !== "string")
      throw new Error("component.rename token must be text");
    return {
      mode: "token",
      value: value["token"],
      ...(value["component"] !== undefined ? { scopedRoot: true } : {}),
    };
  }
  if (typeof value["name"] !== "string" || !value["name"])
    throw new Error("component.rename requires a component name or token");
  return value["name"] === "root"
    ? { mode: "root", value: "root" }
    : { mode: "name", value: value["name"] };
};

type AliasTarget =
  | {
      readonly mode: "name" | "root" | "token" | "scoped-token-root";
      readonly value: string;
    }
  | { readonly mode: "query"; readonly value: JsonValue };

const aliasTarget = (raw: string): AliasTarget => {
  const parsed: unknown = JSON.parse(raw);
  if (typeof parsed === "string")
    throw new Error(
      "component.rename cannot prove an untyped string alias is component-only"
    );
  if (!isRecord(parsed) || parsed["kind"] !== "component")
    throw new Error(
      "component.rename alias targets must identify a component explicitly"
    );
  if (parsed["query"] !== undefined) {
    if (Object.keys(parsed).some((key) => key !== "kind" && key !== "query"))
      throw new Error(
        "component.rename query aliases must contain only kind and query"
      );
    return {
      mode: "query",
      value: parsed["query"] as JsonValue,
    };
  }
  if (
    Object.keys(parsed).some(
      (key) => !["kind", "name", "token", "component"].includes(key)
    )
  )
    throw new Error(
      "component.rename alias targets need a separate exact source plan"
    );
  if (parsed["token"]) {
    if (typeof parsed["token"] !== "string")
      throw new Error("component.rename alias token must be text");
    if (
      parsed["component"] !== undefined &&
      !isRootReference(parsed["component"])
    )
      throw new Error(
        "component.rename scoped token aliases need a separate exact source plan"
      );
    if (parsed["component"] !== undefined)
      return { mode: "scoped-token-root", value: parsed["token"] };
    return { mode: "token", value: parsed["token"] };
  }
  if (parsed["component"] !== undefined)
    throw new Error(
      "component.rename scoped name aliases need a separate exact source plan"
    );
  if (typeof parsed["name"] !== "string" || !parsed["name"])
    throw new Error("component.rename alias target requires a name or token");
  return parsed["name"] === "root"
    ? { mode: "root", value: "root" }
    : { mode: "name", value: parsed["name"] };
};

const observedNameFunctions = (
  referenceName: string,
  snapshot: CadAliasSnapshot
): {
  readonly functions: readonly string[];
  readonly token: boolean;
  readonly scopedTokenRoot: boolean;
  readonly queries: readonly JsonValue[];
} => {
  const functions: string[] = [];
  const visited = new Set<string>();
  const active = new Set<string>();
  const queryKeys = new Set<string>();
  const queries: JsonValue[] = [];
  let usesToken = false;
  let usesScopedTokenRoot = false;
  const visit = (name: string): void => {
    if (active.has(name))
      throw new Error("Cyclic observed component alias: " + name);
    if (visited.has(name) || name === "root") return;
    if (!Object.hasOwn(snapshot, name))
      throw new Error("Observed alias snapshot is missing " + name);
    visited.add(name);
    functions.push(name);
    const raw = snapshot[name];
    if (raw === undefined)
      throw new Error("Observed alias snapshot is missing " + name);
    if (raw === null) return;
    active.add(name);
    const target = aliasTarget(raw);
    if (target.mode === "token") usesToken = true;
    if (target.mode === "scoped-token-root") usesScopedTokenRoot = true;
    if (target.mode === "name") visit(target.value);
    if (target.mode === "query") {
      const key = JSON.stringify(target.value);
      if (!queryKeys.has(key)) {
        queryKeys.add(key);
        queries.push(target.value);
      }
    }
    active.delete(name);
  };
  visit(referenceName);
  return {
    functions,
    token: usesToken,
    scopedTokenRoot: usesScopedTokenRoot,
    queries,
  };
};

const observedNameWrapper = (
  data: CadMethodBuildInput["data"],
  referenceName: string,
  snapshot: CadAliasSnapshot,
  queryRunners: readonly PlannedComponentQuery[]
): string => {
  const planned = observedNameFunctions(referenceName, snapshot);
  const names = new Map(
    planned.functions.map((name, index) => [
      name,
      `_component_rename_name_${index}`,
    ])
  );
  const queryNames = new Map(
    queryRunners.map(({ input, symbol }) => [JSON.stringify(input), symbol])
  );
  const needsContext = queryRunners.length > 0;
  const argumentsFor = needsContext ? "(design, ctx)" : "(design)";
  const functions = planned.functions.map((name) => {
    const matchesAlias = snapshot[name];
    if (matchesAlias === undefined)
      throw new Error("Observed alias snapshot is missing " + name);
    const target =
      matchesAlias === null ? undefined : aliasTarget(matchesAlias);
    const body = [
      `def ${names.get(name)}(design: "adsk.fusion.Design"${needsContext ? ', ctx: "CadContext"' : ""}) -> "adsk.fusion.Component":`,
      "    components = design.allComponents",
      `    matches = [components.item(index) for index in range(components.count) if components.item(index).name == ${JSON.stringify(name)}]`,
    ];
    if (target !== undefined) {
      if (target.mode === "token")
        body.push(
          `    matches.append(_component_rename_by_token(design, ${JSON.stringify(target.value)}))`
        );
      else if (target.mode === "scoped-token-root")
        body.push(
          `    matches.append(_component_rename_by_scoped_token_root(design, ${JSON.stringify(target.value)}))`
        );
      else if (target.mode === "root")
        body.push("    matches.append(design.rootComponent)");
      else if (target.mode === "name") {
        const functionName = names.get(target.value);
        if (!functionName)
          throw new Error(
            "Observed alias target was not planned: " + target.value
          );
        body.push(`    matches.append(${functionName}${argumentsFor})`);
      } else {
        const functionName = queryNames.get(JSON.stringify(target.value));
        if (!functionName)
          throw new Error("Observed alias query was not planned");
        body.push(`    matches.append(${functionName}(ctx))`);
      }
    }
    body.push(
      `    return _component_rename_cast("adsk.fusion.Component", _component_rename_unique(_component_rename_cast("list[adsk.core.Base]", matches), ${JSON.stringify("Reference " + name)}))`
    );
    return body.join("\n");
  });
  const mode = basicObservedReference(
    isRecord(data) ? data["component"] : undefined
  );
  if (mode.mode !== "name" || mode.value !== referenceName)
    throw new Error("Observed component reference changed during planning");
  return [
    "import json",
    'doc = _cad_document_cast("adsk.core.Document", globals()["__swarm_document__"])',
    "design = _cad_document_design(doc)",
    ...(needsContext
      ? ["ctx = _ComponentRenameQueryContext(doc, design)"]
      : []),
    ...cadAliasObservationGuardLines(snapshot, "design.rootComponent"),
    ...queryRunnerLines(queryRunners),
    ...functions,
    `component = ${names.get(referenceName)}${argumentsFor}`,
    `print(json.dumps(_component_rename_finish(design, component, ${JSON.stringify(isRecord(data) ? data["name"] : undefined)}), allow_nan=False))`,
    "",
  ].join("\n");
};

const observedNameMethod = (
  referenceName: string,
  snapshot: CadAliasSnapshot,
  data: CadMethodBuildInput["data"],
  queries: readonly JsonValue[]
): CadMethodModule => {
  const planned = observedNameFunctions(referenceName, snapshot);
  const plannedQueryKeys = new Set(
    planned.queries.map((query) => JSON.stringify(query))
  );
  if (
    queries.some((query) => !plannedQueryKeys.has(JSON.stringify(query))) ||
    [...plannedQueryKeys].some(
      (query) => !queries.some((value) => JSON.stringify(value) === query)
    )
  )
    throw new Error("Observed component queries do not match alias snapshots");
  const queryRunners = planComponentQueries(planned.queries);
  const querySources = queryPlanBundle(queryRunners);
  const hasQueryRunners = queryRunners.length > 0;
  const queryTypes = queryContextTypingSources.filter(
    (queryType) =>
      !("importName" in queryType) ||
      !cadEntityAliasTypingSources.some(
        (aliasType) => aliasType.importName === queryType.importName
      )
  );
  const guardRoots = [
    ...(Object.values(snapshot).some((value) => value !== null)
      ? ["_cad_alias_assert_current"]
      : []),
    ...(Object.values(snapshot).includes(null)
      ? ["_cad_alias_assert_absent"]
      : []),
  ];
  return {
    operation: "component.rename",
    resultMode: "none",
    activateDocument: false,
    documentBinding: "__swarm_document__",
    roots: [
      "_cad_document_design",
      "_component_rename_cast",
      "_component_rename_finish",
      "_component_rename_reference",
      "_component_rename_unique",
      ...(planned.token ? ["_component_rename_by_token"] : []),
      ...(planned.scopedTokenRoot
        ? ["_component_rename_by_scoped_token_root"]
        : []),
      ...querySources.roots,
      ...(hasQueryRunners ? ["_ComponentRenameQueryContext"] : []),
      ...guardRoots,
    ],
    conditions: {},
    definitions: [
      ...cadDocumentPinDefinitions,
      ...cadEntityAliasDefinitions,
      ...querySources.definitions,
      ...(hasQueryRunners ? [queryContextDefinition] : []),
      ...methodDefinitions.filter(({ symbol }) =>
        [
          "_component_rename_cast",
          "_component_rename_unique",
          "_component_rename_kind",
          "_component_rename_reference",
          "_component_rename_finish",
          "_component_rename_by_token",
          "_component_rename_by_scoped_token_root",
        ].includes(symbol)
      ),
    ],
    sources: [
      ...cadDocumentPinSources,
      ...cadEntityAliasSources,
      ...querySources.sources,
      ...(hasQueryRunners ? [queryContextSource] : []),
      ...methodSources.filter(({ symbol }) =>
        [
          "_component_rename_cast",
          "_component_rename_unique",
          "_component_rename_kind",
          "_component_rename_reference",
          "_component_rename_finish",
          "_component_rename_by_token",
          "_component_rename_by_scoped_token_root",
        ].includes(symbol)
      ),
    ],
    typingSources: [
      ...cadDocumentTypingSources.filter(({ symbol }) =>
        ["Callable", "_CAD_PROTOCOL", "_CadProducts"].includes(symbol)
      ),
      ...cadEntityAliasTypingSources,
      ...(hasQueryRunners ? queryTypes : []),
      ...(!hasQueryRunners
        ? cadEntityRootBodyContextTypingSources.filter(
            ({ importName }) => importName === "adsk.core"
          )
        : []),
    ],
    buildWrapper: () =>
      observedNameWrapper(data, referenceName, snapshot, queryRunners),
  };
};

const observedTokenMethod = (
  data: CadMethodBuildInput["data"],
  snapshot: CadAliasSnapshot
): CadMethodModule => {
  const mode = basicObservedReference(
    isRecord(data) ? data["component"] : undefined
  );
  if (mode.mode !== "token")
    throw new Error("Observed token reference changed during planning");
  if (Object.keys(snapshot).length > 0)
    throw new Error("Token references cannot have alias observations");
  const scopedRoot = mode.scopedRoot === true;
  return {
    operation: "component.rename",
    resultMode: "none",
    activateDocument: false,
    documentBinding: "__swarm_document__",
    roots: [
      scopedRoot
        ? "component_rename_scoped_token_root"
        : "component_rename_token",
      "_cad_document_design",
    ],
    conditions: {},
    definitions: [...cadDocumentPinDefinitions, ...methodDefinitions],
    sources: [...cadDocumentPinSources, ...methodSources],
    typingSources: [
      ...cadDocumentTypingSources.filter(({ symbol }) =>
        ["Callable", "_CAD_PROTOCOL", "_CadProducts"].includes(symbol)
      ),
      ...cadEntityRootBodyContextTypingSources,
    ],
    buildWrapper: ({ data: input }) =>
      [
        "import json",
        'doc = _cad_document_cast("adsk.core.Document", globals()["__swarm_document__"])',
        "design = _cad_document_design(doc)",
        `print(json.dumps(${scopedRoot ? "component_rename_scoped_token_root" : "component_rename_token"}(design, ${JSON.stringify(input)}), allow_nan=False))`,
        "",
      ].join("\n"),
  };
};

const observedRootMethod = (
  data: CadMethodBuildInput["data"],
  snapshot: CadAliasSnapshot
): CadMethodModule => {
  const mode = basicObservedReference(
    isRecord(data) ? data["component"] : undefined
  );
  if (mode.mode !== "root")
    throw new Error("Observed root reference changed during planning");
  if (Object.keys(snapshot).length > 0)
    throw new Error("Root references cannot have alias observations");
  return {
    operation: "component.rename",
    resultMode: "none",
    activateDocument: false,
    documentBinding: "__swarm_document__",
    roots: ["component_rename_root", "_cad_document_design"],
    conditions: {},
    definitions: [...cadDocumentPinDefinitions, ...methodDefinitions],
    sources: [...cadDocumentPinSources, ...methodSources],
    typingSources: [
      ...cadDocumentTypingSources.filter(({ symbol }) =>
        ["Callable", "_CAD_PROTOCOL", "_CadProducts"].includes(symbol)
      ),
      ...cadEntityRootBodyContextTypingSources.filter(
        ({ importName }) =>
          importName === "adsk.core" || importName === "adsk.fusion"
      ),
    ],
    buildWrapper: ({ data: input }) =>
      [
        "import json",
        'doc = _cad_document_cast("adsk.core.Document", globals()["__swarm_document__"])',
        "design = _cad_document_design(doc)",
        `print(json.dumps(component_rename_root(design, ${JSON.stringify(input)}), allow_nan=False))`,
        "",
      ].join("\n"),
  };
};

interface SimpleComponentQuery {
  readonly data: Record<string, unknown>;
  readonly plan: ReturnType<typeof cadComponentSelectionPlan>;
  readonly expected: readonly [number | null, number | null];
}

const simpleComponentQuery = (
  value: unknown,
  referenceKind: unknown
): SimpleComponentQuery => {
  if (!isRecord(value))
    throw new Error("component.rename query must be an object");
  if (referenceKind !== undefined && referenceKind !== "component")
    throw new Error("component.rename query reference kind must be component");
  if (value["kind"] !== undefined && value["kind"] !== "component")
    throw new Error("component.rename query kind must be component");
  if (
    Object.keys(value).some(
      (key) =>
        ![
          "schemaVersion",
          "kind",
          "component",
          "filters",
          "expect",
          "unique",
          "scope",
        ].includes(key)
    )
  )
    throw new Error(
      "component.rename query needs a separate exact source plan for these fields"
    );
  if (Object.hasOwn(value, "scope")) {
    const scope = value["scope"];
    if (
      !isRecord(scope) ||
      Object.keys(scope).some((key) => key !== "component") ||
      (Object.keys(scope).length > 0 && !isRootReference(scope["component"])) ||
      (Object.hasOwn(value, "component") && value["component"] !== undefined)
    )
      throw new Error(
        "component.rename query scope needs a separate exact source plan"
      );
  }
  if (Object.hasOwn(value, "component") && !isRootReference(value["component"]))
    throw new Error(
      "component.rename query component needs a separate exact source plan"
    );
  if (value["schemaVersion"] !== undefined && value["schemaVersion"] !== 1)
    throw new Error("component.rename query schemaVersion must be 1");
  if (value["unique"] !== undefined && typeof value["unique"] !== "boolean")
    throw new Error("component.rename query unique must be boolean");
  if (value["unique"] === true && Object.hasOwn(value, "expect"))
    throw new Error("component.rename query cannot combine unique and expect");
  let expected: readonly [number | null, number | null] = [1, 1];
  const expect = value["expect"];
  if (expect !== undefined) {
    if (typeof expect === "number" && Number.isInteger(expect) && expect >= 0) {
      expected = [expect, expect];
    } else if (isRecord(expect)) {
      const keys = Object.keys(expect);
      const min = expect["min"];
      const max = expect["max"];
      if (
        keys.length === 0 ||
        keys.some((key) => key !== "min" && key !== "max") ||
        (min !== undefined &&
          (typeof min !== "number" || !Number.isInteger(min) || min < 0)) ||
        (max !== undefined &&
          (typeof max !== "number" || !Number.isInteger(max) || max < 0)) ||
        (min !== undefined && max !== undefined && min > max)
      )
        throw new Error("component.rename query expect interval is invalid");
      expected = [
        typeof min === "number" ? min : null,
        typeof max === "number" ? max : null,
      ];
    } else {
      throw new Error("component.rename query expect is invalid");
    }
  }
  const filters = value["filters"];
  if (
    !isRecord(filters) ||
    Object.keys(filters).length !== 1 ||
    !Object.hasOwn(filters, "name") ||
    typeof filters["name"] !== "string"
  )
    throw new Error(
      "component.rename query needs a separate exact source plan for these filters"
    );
  const query: Record<string, unknown> = {
    ...value,
    kind: "component",
    ...(!Object.hasOwn(value, "expect") && value["unique"] !== true
      ? { expect: 1 }
      : {}),
  };
  const plan = cadComponentSelectionPlan(query);
  const rootScoped =
    plan.scopeSymbol === "_component_scope" &&
    plan.candidateSymbol === "_component_scoped_candidate";
  const emptyScope =
    plan.scopeSymbol === "_component_scope" &&
    plan.candidateSymbol === "_component_global_candidates" &&
    isRecord(query["scope"]) &&
    Object.keys(query["scope"]).length === 0;
  if (
    plan.directNameMatch !== true ||
    (!rootScoped &&
      !emptyScope &&
      (plan.scopeSymbol !== "_component_scope_root" ||
        plan.candidateSymbol !== "_component_global_candidates") &&
      !(
        plan.scopeSymbol === "_component_scope" &&
        plan.candidateSymbol === "_component_scoped_candidate" &&
        isRootReference(query["component"])
      )) ||
    plan.filterKeys.join(",") !== "name" ||
    plan.frameSymbol !== undefined ||
    Object.hasOwn(query, "groupBy")
  )
    throw new Error("component.rename query has no exact selector plan");
  return { data: query, plan, expected };
};

interface PlannedComponentQuery extends SimpleComponentQuery {
  readonly input: JsonValue;
  readonly symbol: string;
}

const planComponentQueries = (
  values: readonly JsonValue[]
): readonly PlannedComponentQuery[] => {
  const unique = new Map<string, JsonValue>();
  for (const value of values) unique.set(JSON.stringify(value), value);
  return [...unique.values()].map((input, index) => {
    const planned = simpleComponentQuery(input, undefined);
    return {
      ...planned,
      input,
      symbol: `_component_rename_query_${index}`,
    };
  });
};

const queryRunnerLines = (
  plans: readonly PlannedComponentQuery[]
): readonly string[] =>
  plans.flatMap(({ plan, data, expected, symbol }) => [
    `def ${symbol}(ctx: "CadContext") -> "adsk.fusion.Component":`,
    "    ctx.assert_identity()",
    `    candidates = ${
      plan.candidateSymbol === "_component_scoped_candidate"
        ? `${plan.candidateSymbol}(ctx.root)`
        : `${plan.candidateSymbol}(ctx, ctx.root, None)`
    }`,
    '    matches: list["adsk.fusion.Component"] = []',
    "    for candidate in candidates:",
    '        component = _component_rename_cast("adsk.fusion.Component", candidate)',
    `        if component.name == ${JSON.stringify((data["filters"] as Record<string, unknown>)["name"])}:`,
    "            matches.append(component)",
    `    passed = ${expected[0] === null ? "True" : `len(matches) >= ${expected[0]}`} and ${expected[1] === null ? "True" : `len(matches) <= ${expected[1]}`}`,
    "    ctx.assert_identity()",
    "    if not passed:",
    "        result = {'success': False, 'status': 'fail', 'count': len(matches), 'candidateCount': len(candidates), 'expect': {'min': " +
      `${expected[0] === null ? "None" : expected[0]}, 'max': ${expected[1] === null ? "None" : expected[1]}, 'passed': False}}`,
    "        raise ValueError('Reference query expectation failed: ' + json.dumps(result))",
    '    return _component_rename_cast("adsk.fusion.Component", _component_rename_unique(_component_rename_cast("list[adsk.core.Base]", matches), "Reference query"))',
    "",
  ]);

const queryPlanBundle = (plans: readonly PlannedComponentQuery[]) => {
  const first = plans[0];
  if (!first) return { definitions: [], sources: [], roots: [] };
  const selectorSymbols = new Set(
    plans.map(({ plan }) => plan.candidateSymbol)
  );
  return {
    definitions: first.plan.definitions.filter(({ symbol }) =>
      selectorSymbols.has(symbol)
    ),
    sources: first.plan.sources.filter(({ symbol }) =>
      selectorSymbols.has(symbol)
    ),
    roots: [first.plan.candidateSymbol],
  };
};

const queryContextDefinition = {
  symbol: "_ComponentRenameQueryContext",
  sourceId: "component.rename.query-context",
  dependencies: [],
} as const;

const queryContextSource = {
  id: queryContextDefinition.sourceId,
  filename,
  symbol: queryContextDefinition.symbol,
  members: ["__init__", "assert_identity"],
} as const;

const queryContextTypingSources = [
  {
    id: "component.rename.query-context.type",
    filename,
    symbol: "CadContext",
    guard: "_COMPONENT_RENAME_TYPE_CHECKING",
  },
  {
    id: "component.rename.query-context.type.adsk-core",
    filename,
    symbol: "adsk",
    importName: "adsk.core",
  },
  {
    id: "component.rename.query-context.type.adsk-fusion",
    filename,
    symbol: "adsk",
    importName: "adsk.fusion",
  },
] as const;

const observedQueryMethod = (
  data: CadMethodBuildInput["data"],
  queries: readonly JsonValue[]
): CadMethodModule => {
  if (!isRecord(data) || !isRecord(data["component"]))
    throw new Error("component.rename query reference is malformed");
  const reference = data["component"];
  if (
    Object.keys(reference).some((key) => !["kind", "query"].includes(key)) ||
    !Object.hasOwn(reference, "query")
  )
    throw new Error("component.rename query reference must be unscoped");
  simpleComponentQuery(reference["query"], reference["kind"]);
  if (
    queries.length !== 1 ||
    JSON.stringify(queries[0]) !== JSON.stringify(reference["query"])
  )
    throw new Error("component.rename query observations do not match input");
  const queryRunners = planComponentQueries(queries);
  const querySources = queryPlanBundle(queryRunners);
  const queryRunner = queryRunners[0];
  if (!queryRunner)
    throw new Error("component.rename query plan is missing its runner");
  const moduleDefinitions = [
    ...cadDocumentPinDefinitions,
    ...querySources.definitions,
    ...methodDefinitions,
    queryContextDefinition,
  ];
  const moduleSources = [
    ...cadDocumentPinSources,
    ...querySources.sources,
    ...methodSources,
    queryContextSource,
  ];
  return {
    operation: "component.rename",
    resultMode: "none",
    activateDocument: false,
    documentBinding: "__swarm_document__",
    roots: [
      ...querySources.roots,
      "_component_rename_cast",
      "_component_rename_finish",
      "_component_rename_unique",
      "_ComponentRenameQueryContext",
      "_cad_document_design",
    ],
    conditions: {},
    definitions: moduleDefinitions,
    sources: moduleSources,
    typingSources: [
      ...cadDocumentTypingSources.filter(({ symbol }) =>
        ["Callable", "_CAD_PROTOCOL", "_CadProducts"].includes(symbol)
      ),
      ...queryContextTypingSources,
    ],
    buildWrapper: () =>
      [
        "import json",
        'doc = _cad_document_cast("adsk.core.Document", globals()["__swarm_document__"])',
        "design = _cad_document_design(doc)",
        "ctx = _ComponentRenameQueryContext(doc, design)",
        ...queryRunnerLines(queryRunners),
        `_component_rename_component = ${queryRunner.symbol}(ctx)`,
        `print(json.dumps(_component_rename_finish(design, _component_rename_component, ${JSON.stringify(isRecord(data) ? data["name"] : undefined)}), allow_nan=False))`,
        "",
      ].join("\n"),
  };
};

const observedMethod = (
  data: CadMethodBuildInput["data"],
  snapshot: CadAliasSnapshot,
  queries: readonly JsonValue[]
): CadMethodModule => {
  if (
    isRecord(data) &&
    isRecord(data["component"]) &&
    Object.hasOwn(data["component"], "query")
  )
    return observedQueryMethod(data, queries);
  const reference = basicObservedReference(
    isRecord(data) ? data["component"] : undefined
  );
  if (reference.mode === "name")
    return observedNameMethod(reference.value, snapshot, data, queries);
  if (reference.mode === "token") return observedTokenMethod(data, snapshot);
  return observedRootMethod(data, snapshot);
};

export const createCadComponentRenameAliasPreparation = (options: {
  readonly sourceRoot: string;
  readonly build: CadObservedBuildFence;
}): CadObservedAliasPreparation => {
  const observe = createCadAliasObservationPreparer({
    sourceRoot: options.sourceRoot,
  });
  return {
    build: options.build,
    reference: (root) => observedReference(root) as JsonValue,
    expectedKind: () => "component",
    observation: observe,
    execution: (root, snapshot, queries, index) => {
      const method = observedMethod(root.input.data, snapshot, queries);
      const runtime = createCadRuntime({
        sourceRoot: options.sourceRoot,
        methods: [method],
      });
      return runtime.prepare({
        operation: "component.rename",
        data: root.input.data,
        document: root.input.document,
        requestId: cadObservedChildRequestId(root, index),
        ...(root.input.timeoutMs === undefined
          ? {}
          : { timeoutMs: root.input.timeoutMs }),
      });
    },
  };
};

const methodDefinitions = [
  {
    symbol: "_component_rename_cast",
    sourceId: castSourceId,
    dependencies: [],
  },
  {
    symbol: "_component_rename_unique",
    sourceId: "component.rename.unique",
    dependencies: [],
  },
  {
    symbol: "_component_rename_kind",
    sourceId: "component.rename.kind",
    dependencies: [],
  },
  {
    symbol: "_component_rename_reference",
    sourceId: "component.rename.reference",
    dependencies: [],
  },
  {
    symbol: "_component_rename_finish",
    sourceId: "component.rename.finish",
    dependencies: [{ symbol: "_component_rename_reference" }],
  },
  {
    symbol: "_component_rename_by_token",
    sourceId: byTokenSourceId,
    dependencies: [
      { symbol: "_component_rename_cast" },
      { symbol: "_component_rename_kind" },
      { symbol: "_component_rename_unique" },
    ],
  },
  {
    symbol: "_component_rename_by_scoped_token_root",
    sourceId: "component.rename.by-scoped-token-root",
    dependencies: [
      { symbol: "_component_rename_cast" },
      { symbol: "_component_rename_kind" },
      { symbol: "_component_rename_unique" },
    ],
  },
  {
    symbol: "component_rename_token",
    sourceId: "component.rename.token-handler",
    dependencies: [
      { symbol: "_component_rename_cast" },
      { symbol: "_component_rename_by_token" },
      { symbol: "_component_rename_finish" },
    ],
  },
  {
    symbol: "component_rename_scoped_token_root",
    sourceId: "component.rename.scoped-token-root-handler",
    dependencies: [
      { symbol: "_component_rename_cast" },
      { symbol: "_component_rename_by_scoped_token_root" },
      { symbol: "_component_rename_finish" },
    ],
  },
  {
    symbol: "component_rename_root",
    sourceId: "component.rename.root-handler",
    dependencies: [
      { symbol: "_component_rename_cast" },
      { symbol: "_component_rename_finish" },
    ],
  },
] as const;

const methodSources = [
  ...methodDefinitions.map(({ symbol, sourceId }) => ({
    id: sourceId,
    filename,
    symbol,
    ...(symbol === "_component_rename_cast"
      ? { importName: "typing.cast" }
      : {}),
  })),
];

const handlerFor = (mode: ReferenceMode): string =>
  ({
    root: "component_rename_root",
    token: "component_rename_token",
  })[mode];

const buildWrapper = (input: CadMethodBuildInput): string => {
  const mode = referenceMode(input.data);
  return [
    "import json",
    'doc = _cad_document_cast("adsk.core.Document", globals()["__swarm_document__"])',
    "design = _cad_document_design(doc)",
    `print(json.dumps(${handlerFor(mode)}(design, ${JSON.stringify(input.data)}), allow_nan=False))`,
    "",
  ].join("\n");
};

export const cadMethod: CadMethodModule = {
  operation: "component.rename",
  resultMode: "none",
  activateDocument: false,
  documentBinding: "__swarm_document__",
  roots: (input) => [
    handlerFor(referenceMode(input.data)),
    "_cad_document_design",
  ],
  conditions: {},
  definitions: [...cadDocumentPinDefinitions, ...methodDefinitions],
  sources: [...cadDocumentPinSources, ...methodSources],
  typingSources: [
    ...cadDocumentTypingSources.filter(({ symbol }) =>
      ["Callable", "_CAD_PROTOCOL", "_CadProducts"].includes(symbol)
    ),
    ...cadEntityRootBodyContextTypingSources,
  ],
  buildWrapper,
};
