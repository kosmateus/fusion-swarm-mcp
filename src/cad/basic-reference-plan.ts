import type { JsonValue } from "../contracts";
import {
  cadEntityContextDefinitions,
  cadEntityContextSources,
} from "./methods/shared/entity-context";
import {
  cadEntityContextFaceReferenceDefinitions,
  cadEntityContextFaceReferenceSources,
} from "./methods/shared/entity-context-face-reference";
import {
  discoverCadReferenceGraph,
  type CadAliasSnapshot,
} from "./routing/alias-observations";
import { planPayloadDependencies } from "./source-registry";
import type { CadSourceDefinition, CadSourceReference } from "./types";

type CadOriginName = "XY" | "XZ" | "YZ" | "X" | "Y" | "Z" | "origin";

export type CadBasicReferenceBranch =
  | "final-kind"
  | "invalid"
  | "kind-conflict"
  | "profile"
  | "profile-token-check"
  | "root"
  | "token"
  | `name:${string}`
  | `origin:${CadOriginName}`;

export interface CadBasicReferenceContextProjection {
  readonly roots: readonly string[];
  readonly conditions: Readonly<Record<string, boolean>>;
  readonly definitions: readonly CadSourceDefinition[];
  readonly sources: readonly CadSourceReference[];
  readonly typeCheckSources: readonly CadSourceReference[];
}

export interface CadBasicReferenceSourcePlan extends CadBasicReferenceContextProjection {
  readonly branches: readonly CadBasicReferenceBranch[];
  readonly aliasSnapshotExpression?: string;
  readonly referenceSerializerSymbol?: string;
  readonly trackProfileSelections: boolean;
  readonly resolverSource: string;
}

interface CadBasicReferenceTokenVariant {
  readonly typed: boolean;
  readonly kind?: string;
  readonly path: boolean;
  readonly scope: boolean;
  readonly proxy: boolean;
}

export type CadBasicReferenceContextProjector = (
  members: readonly string[],
  constructorBindings?: Readonly<Record<string, null>>
) => CadBasicReferenceContextProjection;

const origins = new Set<CadOriginName>([
  "XY",
  "XZ",
  "YZ",
  "X",
  "Y",
  "Z",
  "origin",
]);

const record = (
  value: JsonValue
): value is { readonly [key: string]: JsonValue } =>
  value !== null && typeof value === "object" && !Array.isArray(value);

const pythonTruthy = (value: JsonValue | undefined): boolean =>
  Array.isArray(value)
    ? value.length > 0
    : record(value ?? null)
      ? Object.keys(value as { readonly [key: string]: JsonValue }).length > 0
      : Boolean(value);

const branchesFor = (
  reference: JsonValue,
  snapshot: CadAliasSnapshot,
  expectedKind?: string
): readonly CadBasicReferenceBranch[] => {
  if (record(reference) && Object.hasOwn(reference, "query")) return [];
  const data = typeof reference === "string" ? { name: reference } : reference;
  if (!record(data)) return ["invalid"];
  const referenceKind = data["kind"];
  if (
    pythonTruthy(expectedKind) &&
    pythonTruthy(referenceKind) &&
    expectedKind !== referenceKind
  )
    return ["kind-conflict"];
  const kind = pythonTruthy(expectedKind) ? expectedKind : referenceKind;
  const token = data["token"];
  const hasProfileSelection =
    kind === "profile" &&
    Object.hasOwn(data, "sketch") &&
    (!pythonTruthy(token) ||
      Object.hasOwn(data, "index") ||
      Object.hasOwn(data, "loopCount"));
  const branches: CadBasicReferenceBranch[] = [];

  if (pythonTruthy(token)) {
    branches.push("token");
    if (
      kind === "profile" &&
      (Object.hasOwn(data, "index") || Object.hasOwn(data, "loopCount"))
    ) {
      branches.push("profile-token-check");
      if (Object.hasOwn(data, "sketch")) branches.push("profile");
    }
  } else if (hasProfileSelection) {
    branches.push("profile");
  } else {
    const name = data["name"];
    if (name === "root") branches.push("root");
    else if (typeof name === "string" && origins.has(name as CadOriginName))
      branches.push(`origin:${name as CadOriginName}`);
    else if (typeof name === "string" && name) branches.push(`name:${name}`);
    else branches.push("invalid");
  }
  const resolvedKind =
    branches[0] === "root"
      ? "component"
      : branches[0] === "profile"
        ? "profile"
        : branches[0]?.startsWith("origin:")
          ? {
              XY: "plane",
              XZ: "plane",
              YZ: "plane",
              X: "axis",
              Y: "axis",
              Z: "axis",
              origin: "point",
            }[branches[0].slice("origin:".length) as CadOriginName]
          : undefined;
  const handlerValidatesKind =
    branches.includes("token") ||
    branches.includes("profile") ||
    branches.some((branch) => branch.startsWith("name:"));
  if (
    pythonTruthy(kind) &&
    !branches.includes("invalid") &&
    !branches.includes("kind-conflict") &&
    !handlerValidatesKind &&
    kind !== resolvedKind
  )
    branches.push("final-kind");
  return branches;
};

/** Select basic-resolver source capabilities only after observed aliases are pinned. */
export const cadObservedBasicReferenceBranches = (
  reference: JsonValue,
  snapshot: CadAliasSnapshot,
  expectedKind?: string
): readonly CadBasicReferenceBranch[] => {
  const graph = discoverCadReferenceGraph(reference, snapshot, expectedKind);
  if (graph.missing.length)
    throw new Error(
      "Basic reference plan requires observed aliases: " +
        graph.missing.join(", ")
    );
  const branches = new Set<CadBasicReferenceBranch>();
  const unreachable = new Set<number>();
  for (const [index, observation] of graph.references.entries()) {
    if (
      observation.parentIndex !== undefined &&
      unreachable.has(observation.parentIndex)
    ) {
      unreachable.add(index);
      continue;
    }
    const required = branchesFor(
      observation.reference,
      snapshot,
      observation.expectedKind
    );
    for (const branch of required) branches.add(branch);
    if (required.includes("kind-conflict")) unreachable.add(index);
  }
  return [...branches];
};

const handlerSymbols: Readonly<
  Partial<Record<CadBasicReferenceBranch, string>>
> = {
  profile: "_cad_basic_reference_profile",
  "profile-token-check": "_cad_basic_reference_profile_token_check",
  root: "_cad_basic_reference_root",
  "origin:XY": "_cad_basic_reference_origin_xy",
  "origin:XZ": "_cad_basic_reference_origin_xz",
  "origin:YZ": "_cad_basic_reference_origin_yz",
  "origin:X": "_cad_basic_reference_origin_x",
  "origin:Y": "_cad_basic_reference_origin_y",
  "origin:Z": "_cad_basic_reference_origin_z",
  "origin:origin": "_cad_basic_reference_origin_point",
};

interface CadBasicReferenceNameCandidateSource {
  readonly symbol: string;
  readonly rootSymbol?: string;
  readonly property?: string;
  readonly global?: boolean;
}

interface CadBasicReferenceNameCandidatePlan {
  readonly byKind: Readonly<
    Record<string, CadBasicReferenceNameCandidateSource>
  >;
  readonly untyped: boolean;
  readonly unsupported: boolean;
}

const nameCandidateSources: Readonly<
  Record<string, CadBasicReferenceNameCandidateSource>
> = {
  component: {
    symbol: "_cad_basic_reference_name_candidates_components",
    global: true,
  },
  occurrence: {
    symbol: "_cad_basic_reference_name_candidates_occurrences",
    global: true,
  },
  parameter: {
    symbol: "_cad_basic_reference_name_candidates_parameters",
    global: true,
  },
  body: {
    symbol: "_cad_basic_reference_name_candidates_bodies",
    rootSymbol: "_cad_basic_reference_name_candidates_bodies_root",
  },
  sketch: {
    symbol: "_cad_basic_reference_name_candidates_collection",
    rootSymbol: "_cad_basic_reference_name_candidates_collection_root",
    property: "sketches",
  },
  feature: {
    symbol: "_cad_basic_reference_name_candidates_collection",
    rootSymbol: "_cad_basic_reference_name_candidates_collection_root",
    property: "features",
  },
  plane: {
    symbol: "_cad_basic_reference_name_candidates_collection",
    rootSymbol: "_cad_basic_reference_name_candidates_collection_root",
    property: "constructionPlanes",
  },
  axis: {
    symbol: "_cad_basic_reference_name_candidates_collection",
    rootSymbol: "_cad_basic_reference_name_candidates_collection_root",
    property: "constructionAxes",
  },
  point: {
    symbol: "_cad_basic_reference_name_candidates_points",
    rootSymbol: "_cad_basic_reference_name_candidates_points_root",
  },
  profile: {
    symbol: "_cad_basic_reference_name_candidates_profiles",
    rootSymbol: "_cad_basic_reference_name_candidates_profiles_root",
  },
  face: {
    symbol: "_cad_basic_reference_name_candidates_body_subentities",
    rootSymbol: "_cad_basic_reference_name_candidates_body_subentities_root",
    property: "faces",
  },
  edge: {
    symbol: "_cad_basic_reference_name_candidates_body_subentities",
    rootSymbol: "_cad_basic_reference_name_candidates_body_subentities_root",
    property: "edges",
  },
  vertex: {
    symbol: "_cad_basic_reference_name_candidates_body_subentities",
    rootSymbol: "_cad_basic_reference_name_candidates_body_subentities_root",
    property: "vertices",
  },
};

const untypedNameCandidateKinds = [
  "body",
  "sketch",
  "feature",
  "plane",
  "axis",
  "point",
  "component",
  "occurrence",
] as const;

const nameCandidatePlansFor = (
  reference: JsonValue,
  snapshot: CadAliasSnapshot,
  expectedKind?: string
): Readonly<Record<string, CadBasicReferenceNameCandidatePlan>> => {
  const graph = discoverCadReferenceGraph(reference, snapshot, expectedKind);
  const plans = new Map<
    string,
    {
      byKind: Record<string, CadBasicReferenceNameCandidateSource>;
      untyped: boolean;
      unsupported: boolean;
    }
  >();
  for (const observation of graph.references) {
    const data =
      typeof observation.reference === "string"
        ? { name: observation.reference }
        : observation.reference;
    if (!record(data) || typeof data["name"] !== "string") continue;
    const name = data["name"];
    const requiredKind: JsonValue | undefined = pythonTruthy(
      observation.expectedKind
    )
      ? observation.expectedKind
      : data["kind"];
    const plan = plans.get(name) ?? {
      byKind: {},
      untyped: false,
      unsupported: false,
    };
    if (requiredKind === undefined || requiredKind === null) {
      plan.untyped = true;
      plans.set(name, plan);
      continue;
    }
    if (typeof requiredKind !== "string") {
      plan.unsupported = true;
      plans.set(name, plan);
      continue;
    }
    const source = nameCandidateSources[requiredKind];
    if (!source) {
      plan.unsupported = true;
      plans.set(name, plan);
      continue;
    }
    plan.byKind[requiredKind] = source;
    plans.set(name, plan);
  }
  return Object.fromEntries(plans);
};

const handlerSymbolFor = (
  branch: CadBasicReferenceBranch,
  snapshot: CadAliasSnapshot
): string | undefined => {
  if (branch.startsWith("name:")) {
    const name = branch.slice("name:".length);
    const alias = snapshot[name];
    if (alias === undefined)
      throw new Error(`Missing observed alias source: ${name}`);
    return alias === null
      ? "_cad_basic_reference_name_physical"
      : "_cad_basic_reference_name_alias";
  }
  return handlerSymbols[branch];
};

const mergedBy = <T>(items: readonly T[], keyOf: (item: T) => string) => {
  const merged = new Map(items.map((item) => [keyOf(item), item]));
  return merged;
};

const pythonAliasSnapshot = (
  branches: readonly CadBasicReferenceBranch[],
  snapshot: CadAliasSnapshot
): string | undefined => {
  const entries = branches
    .filter((branch) => branch.startsWith("name:"))
    .map((branch) => {
      const name = branch.slice("name:".length);
      if (snapshot[name] === undefined)
        throw new Error(`Missing observed alias source: ${name}`);
      const value =
        snapshot[name] === null ? "None" : JSON.stringify(snapshot[name]);
      return `${JSON.stringify(name)}: ${value}`;
    });
  return entries.length ? `{${entries.join(", ")}}` : undefined;
};

const tokenVariantsFor = (
  reference: JsonValue,
  snapshot: CadAliasSnapshot,
  expectedKind?: string
): readonly CadBasicReferenceTokenVariant[] => {
  const graph = discoverCadReferenceGraph(reference, snapshot, expectedKind);
  const variants = new Map<string, CadBasicReferenceTokenVariant>();
  const unreachable = new Set<number>();
  for (const [index, observation] of graph.references.entries()) {
    if (
      observation.parentIndex !== undefined &&
      unreachable.has(observation.parentIndex)
    ) {
      unreachable.add(index);
      continue;
    }
    const data =
      typeof observation.reference === "string"
        ? { name: observation.reference }
        : observation.reference;
    if (
      !record(data) ||
      !pythonTruthy(data["token"]) ||
      branchesFor(
        observation.reference,
        snapshot,
        observation.expectedKind
      ).includes("kind-conflict")
    ) {
      if (
        record(data) &&
        branchesFor(
          observation.reference,
          snapshot,
          observation.expectedKind
        ).includes("kind-conflict")
      )
        unreachable.add(index);
      continue;
    }
    const kind = pythonTruthy(observation.expectedKind)
      ? observation.expectedKind
      : data["kind"];
    const variant: CadBasicReferenceTokenVariant = {
      typed: pythonTruthy(kind),
      ...(typeof kind === "string" ? { kind } : {}),
      path: data["path"] !== undefined && data["path"] !== null,
      scope:
        Object.hasOwn(data, "component") || Object.hasOwn(data, "occurrence"),
      proxy: Object.hasOwn(data, "occurrence") && data["occurrence"] !== null,
    };
    variants.set(JSON.stringify(variant), variant);
  }
  return [...variants.values()];
};

const tokenVariantCondition = (
  variant: CadBasicReferenceTokenVariant
): string =>
  [
    "data.get('token')",
    variant.typed ? "kind" : "not kind",
    variant.path ? "data.get('path') is not None" : "data.get('path') is None",
    variant.scope
      ? "('component' in data or 'occurrence' in data)"
      : "('component' not in data and 'occurrence' not in data)",
    variant.proxy
      ? "data.get('occurrence') is not None"
      : "(data.get('occurrence') is None)",
  ].join(" and ");

const pythonBasicReferenceResolver = (
  branches: readonly CadBasicReferenceBranch[],
  snapshot: CadAliasSnapshot,
  needsReferenceData: boolean,
  nameCandidatePlansByName: Readonly<
    Record<string, CadBasicReferenceNameCandidatePlan>
  >,
  tokenVariants: readonly CadBasicReferenceTokenVariant[],
  hasExplicitScope: boolean,
  useRootCandidateSources: boolean
): string => {
  const indent = (source: string, spaces: number) =>
    source
      .split("\n")
      .map((line) => `${" ".repeat(spaces)}${line}`)
      .join("\n");
  const callableBranches = branches.filter(
    (branch) =>
      branch !== "final-kind" &&
      branch !== "invalid" &&
      branch !== "kind-conflict" &&
      branch !== "profile-token-check"
  );
  interface NameCandidateMode {
    readonly source?: CadBasicReferenceNameCandidateSource;
    readonly untyped?: boolean;
    readonly unsupported?: boolean;
  }
  const candidateCall = (
    source: CadBasicReferenceNameCandidateSource,
    name: string
  ): string => {
    const rootSelected =
      useRootCandidateSources &&
      !hasExplicitScope &&
      source.rootSymbol !== undefined;
    const symbol = rootSelected ? source.rootSymbol! : source.symbol;
    const occurrence = rootSelected ? "" : ", occurrence";
    return source.global
      ? `${symbol}(ctx, ${name})`
      : `${symbol}(${name}, component${occurrence}${source.property === undefined ? "" : `, ${JSON.stringify(source.property)}`})`;
  };
  const callHandler = (
    branch: CadBasicReferenceBranch,
    candidateMode?: NameCandidateMode,
    tokenVariant?: CadBasicReferenceTokenVariant
  ): string => {
    if (branch === "token") {
      if (tokenVariant === undefined)
        throw new Error("Token branch has no observed source variant");
      const statements = [
        ...(tokenVariant.scope
          ? [
              useRootCandidateSources && !hasExplicitScope
                ? "component, occurrence = ctx.component, ctx.occurrence"
                : "component, occurrence = _cad_basic_reference_scope(ctx, data)",
            ]
          : []),
        "candidates = _cad_basic_reference_token_candidates(ctx, data)",
        ...(tokenVariant.path
          ? [
              "candidates = _cad_basic_reference_token_path(ctx, data, candidates)",
            ]
          : []),
        ...(tokenVariant.scope
          ? [
              tokenVariant.kind === "body"
                ? "candidates = _cad_basic_reference_token_body_scope(candidates, component)"
                : "candidates = _cad_basic_reference_token_scope(candidates, component)",
            ]
          : []),
        ...(tokenVariant.typed
          ? [
              tokenVariant.kind === "body"
                ? "candidates = [entity for entity in candidates if _cad_type(entity) == 'BRepBody']"
                : "candidates = [entity for entity in candidates if _cad_kind(entity) == kind]",
            ]
          : []),
        "entity = _cad_unique(candidates, 'Entity token')",
        ...(tokenVariant.proxy
          ? [
              tokenVariant.kind === "body"
                ? "entity = _cad_entity_proxy(entity, _cad_cast('adsk.fusion.Occurrence', occurrence))"
                : "entity = _cad_basic_reference_token_proxy(entity, _cad_cast('adsk.fusion.Occurrence', occurrence))",
            ]
          : []),
      ];
      return statements.join("\n");
    }
    if (branch === "profile")
      return "entity = _cad_basic_reference_profile(ctx, data, ctx.resolve)";
    if (branch === "root")
      return [
        ...(hasExplicitScope
          ? [
              "if data.get('component') is not None or data.get('occurrence') is not None:",
              "    component, occurrence = _cad_basic_reference_scope(ctx, data)",
            ]
          : []),
        "entity = _cad_basic_reference_root(ctx)",
      ].join("\n");
    if (branch.startsWith("origin:")) {
      const symbol = handlerSymbolFor(branch, snapshot)!;
      return `entity = ${symbol}(component, occurrence)`;
    }
    if (branch.startsWith("name:")) {
      const name = branch.slice("name:".length);
      const symbol = handlerSymbolFor(branch, snapshot)!;
      const plan = nameCandidatePlansByName[name];
      const nameArgument = `_cad_cast('str', data['name'])`;
      const mode =
        candidateMode ??
        (plan?.untyped
          ? { untyped: true }
          : plan?.unsupported
            ? { unsupported: true }
            : undefined);
      if (mode?.unsupported)
        return "raise ValueError('Unsupported kind: ' + str(kind))";
      if (!mode?.source && !mode?.untyped)
        return "raise RuntimeError('Basic reference source branch was not included')";
      const candidateStatements = mode.untyped
        ? [
            "matches = []",
            ...untypedNameCandidateKinds.map((kind) => {
              const source = nameCandidateSources[kind]!;
              return `matches.extend(${candidateCall(source, nameArgument)})`;
            }),
          ]
        : [`matches = ${candidateCall(mode.source!, nameArgument)}`];
      return [
        ...candidateStatements,
        `entity = ${snapshot[name] === null ? `${symbol}(ctx, data, matches)` : `${symbol}(ctx, data, kind, component, occurrence, ctx.resolve, matches)`}`,
      ].join("\n");
    }
    throw new Error(`Not a callable basic-reference branch: ${branch}`);
  };
  const needsNameDispatch = callableBranches.some(
    (branch) =>
      branch.startsWith("name:") &&
      Object.keys(
        nameCandidatePlansByName[branch.slice("name:".length)]?.byKind ?? {}
      ).length > 0
  );
  const needsMatchesType = callableBranches.some(
    (branch) =>
      branch.startsWith("name:") &&
      nameCandidatePlansByName[branch.slice("name:".length)]?.untyped === true
  );
  const needsDispatch =
    callableBranches.length > 1 ||
    branches.includes("invalid") ||
    needsNameDispatch ||
    (callableBranches.includes("token") && tokenVariants.length > 1);
  const dispatch: string[] = [];
  if (callableBranches.length === 0 && branches.includes("invalid")) {
    dispatch.push(
      "    raise ValueError('Reference requires token, name, or a profile sketch')"
    );
  } else if (!needsDispatch && callableBranches.length === 1) {
    const branch = callableBranches[0]!;
    const handler = callHandler(
      branch,
      undefined,
      branch === "token" ? tokenVariants[0] : undefined
    );
    const needsBranchScope =
      branch.startsWith("name:") || branch.startsWith("origin:");
    dispatch.push(
      indent(
        needsBranchScope
          ? [
              useRootCandidateSources && !hasExplicitScope
                ? "component, occurrence = ctx.component, ctx.occurrence"
                : "component, occurrence = _cad_basic_reference_scope(ctx, data)",
              handler,
            ].join("\n")
          : handler,
        4
      )
    );
  } else {
    const routed: {
      readonly branch: CadBasicReferenceBranch;
      readonly condition: string;
      readonly candidateMode?: NameCandidateMode;
      readonly tokenVariant?: CadBasicReferenceTokenVariant;
    }[] = [];
    if (callableBranches.includes("token"))
      for (const tokenVariant of tokenVariants)
        routed.push({
          branch: "token",
          condition: tokenVariantCondition(tokenVariant),
          tokenVariant,
        });
    if (callableBranches.includes("profile"))
      routed.push({
        branch: "profile",
        condition: "kind == 'profile' and 'sketch' in data",
      });
    if (callableBranches.includes("root"))
      routed.push({ branch: "root", condition: "name == 'root'" });
    for (const branch of callableBranches.filter((item) =>
      item.startsWith("origin:")
    ))
      routed.push({
        branch,
        condition: `name == ${JSON.stringify(branch.slice("origin:".length))}`,
      });
    for (const branch of callableBranches.filter((item) =>
      item.startsWith("name:")
    )) {
      const name = branch.slice("name:".length);
      const plan = nameCandidatePlansByName[name];
      for (const [kind, source] of Object.entries(plan?.byKind ?? {}))
        routed.push({
          branch,
          condition: `name == ${JSON.stringify(name)} and kind == ${JSON.stringify(kind)}`,
          candidateMode: { source },
        });
      if (plan?.untyped)
        routed.push({
          branch,
          condition: `name == ${JSON.stringify(name)} and kind is None`,
          candidateMode: { untyped: true },
        });
      if (plan?.unsupported)
        routed.push({
          branch,
          condition: `name == ${JSON.stringify(name)} and kind is not None`,
          candidateMode: { unsupported: true },
        });
    }
    routed.forEach(
      ({ branch, condition, candidateMode, tokenVariant }, index) => {
        const needsBranchScope =
          branch.startsWith("name:") || branch.startsWith("origin:");
        const handler = callHandler(branch, candidateMode, tokenVariant);
        const body = needsBranchScope
          ? [
              useRootCandidateSources && !hasExplicitScope
                ? "        component, occurrence = ctx.component, ctx.occurrence"
                : "        component, occurrence = _cad_basic_reference_scope(ctx, data)",
              ...indent(handler, 8).split("\n"),
            ].join("\n")
          : indent(handler, 8);
        dispatch.push(`    ${index === 0 ? "if" : "elif"} ${condition}:`, body);
      }
    );
    if (routed.length === 0 && branches.includes("invalid")) {
      dispatch.push(
        "    raise ValueError('Reference requires token, name, or a profile sketch')"
      );
    } else if (branches.includes("invalid")) {
      dispatch.push(
        "    else:",
        "        raise ValueError('Reference requires token, name, or a profile sketch')"
      );
    } else if (routed.length) {
      dispatch.push(
        "    else:",
        "        raise RuntimeError('Basic reference source branch was not included')"
      );
    } else if (routed.length === 0) {
      dispatch.push(
        "    raise RuntimeError('Basic reference source branch was not included')"
      );
    }
  }
  const tokenCheck = branches.includes("profile-token-check")
    ? [
        "    if kind == 'profile' and data.get('token') and (",
        "            'index' in data or 'loopCount' in data):",
        "        _cad_basic_reference_profile_token_check(ctx, data, entity, ctx.resolve)",
      ].join("\n")
    : "";
  const finalKind = branches.includes("final-kind")
    ? [
        "    if kind and _cad_kind(entity) != kind:",
        "        raise ValueError('Expected %s, got %s' % (kind, _cad_kind(entity)))",
      ].join("\n")
    : "";
  return [
    "def _cad_basic_reference_resolver(ctx: 'CadContext', ref: object, required_kind: str | None) -> 'CadEntity':",
    ...(needsReferenceData
      ? ["    data, kind = _cad_basic_reference_data(ref, required_kind)"]
      : []),
    ...(needsMatchesType ? ["    matches: list[CadEntity]"] : []),
    ...(needsDispatch &&
    callableBranches.some(
      (branch) =>
        branch === "root" ||
        branch.startsWith("origin:") ||
        branch.startsWith("name:")
    )
      ? ["    name = _cad_cast('str | None', data.get('name'))"]
      : []),
    ...(needsDispatch ? ["    entity: CadEntity"] : []),
    ...dispatch,
    ...(finalKind ? [finalKind] : []),
    ...(tokenCheck ? [tokenCheck] : []),
    "    return entity",
    "",
  ].join("\n");
};

/**
 * Combine a projected context with only the handlers proved by its references.
 * A top-level array plans the union for independent references resolved one by one.
 * The expected kind is method-owned and may be supplied by a host observation;
 * it is rechecked against the resolved entity before the selected serializer runs.
 * The serializer kind describes the entity passed to CadContext.ref, which may
 * differ from the input reference handled by this plan.
 */
export const cadObservedBasicReferenceSourcePlan = (
  reference: JsonValue,
  snapshot: CadAliasSnapshot,
  projectContext: CadBasicReferenceContextProjector,
  expectedKind?: string,
  includeReferenceSerializer = false,
  referenceSerializerKind?: string,
  options: { readonly useRootCandidateSources?: boolean } = {}
): CadBasicReferenceSourcePlan => {
  const branches = cadObservedBasicReferenceBranches(
    reference,
    snapshot,
    expectedKind
  );
  const graph = discoverCadReferenceGraph(reference, snapshot, expectedKind);
  const tokenVariants = tokenVariantsFor(reference, snapshot, expectedKind);
  const useRootCandidateSources = options.useRootCandidateSources === true;
  const hasExplicitScope = graph.references.some(
    ({ reference: ref, expectedKind: observedKind }) => {
      if (!record(ref)) return false;
      if (branchesFor(ref, snapshot, observedKind).includes("kind-conflict"))
        return false;
      return (
        (Object.hasOwn(ref, "component") && ref["component"] !== null) ||
        (Object.hasOwn(ref, "occurrence") && ref["occurrence"] !== null)
      );
    }
  );
  const needsScope =
    hasExplicitScope ||
    tokenVariants.some((variant) => variant.scope) ||
    branches.some(
      (branch) =>
        branch !== "root" &&
        branch !== "invalid" &&
        branch !== "kind-conflict" &&
        branch !== "final-kind" &&
        branch !== "token"
    );
  const rootOnly =
    expectedKind === undefined &&
    branches.length === 1 &&
    branches[0] === "root";
  const needsReferenceData = needsScope || !rootOnly;
  const nameCandidatePlan = nameCandidatePlansFor(
    reference,
    snapshot,
    expectedKind
  );
  const hasAliases = branches.some((branch) => branch.startsWith("name:"));
  const trackProfileSelections =
    branches.includes("profile") || branches.includes("profile-token-check");
  const serializerKinds =
    referenceSerializerKind === undefined
      ? (Array.isArray(reference) ? reference : [reference]).map((item) => {
          const data = record(item) ? item : undefined;
          const kind = pythonTruthy(expectedKind)
            ? expectedKind
            : data?.["kind"];
          return pythonTruthy(kind) ? kind : undefined;
        })
      : [referenceSerializerKind];
  const hasResolvableBranch = branches.some(
    (branch) => branch !== "invalid" && branch !== "kind-conflict"
  );
  const allFaceReferences =
    hasResolvableBranch &&
    serializerKinds.length > 0 &&
    serializerKinds.every((kind) => kind === "face");
  const allBodyReferences =
    hasResolvableBranch &&
    serializerKinds.length > 0 &&
    serializerKinds.every((kind) => kind === "body");
  let referenceSerializerSymbol: string | undefined;
  if (includeReferenceSerializer) {
    if (
      referenceSerializerKind === undefined &&
      branches.length === 1 &&
      branches[0] === "root" &&
      !hasExplicitScope
    )
      referenceSerializerSymbol = "_cad_basic_reference_ref_root";
    else if (allFaceReferences)
      referenceSerializerSymbol = "_cad_basic_reference_ref_face";
    else if (allBodyReferences)
      referenceSerializerSymbol = "_cad_basic_reference_ref_body";
    else if (
      hasResolvableBranch &&
      serializerKinds.some((kind) => kind === undefined)
    )
      throw new Error(
        "Reference serializer requires a method-owned observed kind"
      );
    else referenceSerializerSymbol = "_cad_basic_reference_ref_full";
  }
  const constructorBindings: Record<string, null> = {};
  if (!hasAliases) constructorBindings["basic_reference_aliases"] = null;
  if (!trackProfileSelections)
    constructorBindings["track_profile_selections"] = null;
  if (!needsScope) constructorBindings["track_reference_scope"] = null;
  const members = new Set(["resolve"]);
  if (branches.includes("profile") || branches.includes("profile-token-check"))
    members.add("record_profile_selection");
  if (includeReferenceSerializer) members.add("ref");
  const projection = projectContext([...members], constructorBindings);
  const definitions = mergedBy(
    [
      ...cadEntityContextDefinitions,
      ...(referenceSerializerSymbol === "_cad_basic_reference_ref_face"
        ? cadEntityContextFaceReferenceDefinitions
        : []),
      ...projection.definitions,
    ],
    ({ symbol }) => symbol
  );
  const sources = mergedBy(
    [
      ...cadEntityContextSources,
      ...(referenceSerializerSymbol === "_cad_basic_reference_ref_face"
        ? cadEntityContextFaceReferenceSources
        : []),
      ...projection.sources,
    ],
    ({ id }) => id
  );
  const handlerRoots = branches.flatMap((branch) => {
    const symbol = handlerSymbolFor(branch, snapshot);
    return symbol === undefined ? [] : [symbol];
  });
  if (useRootCandidateSources ? hasExplicitScope : needsScope)
    handlerRoots.push("_cad_basic_reference_scope");
  for (const branch of branches) {
    if (!branch.startsWith("name:")) continue;
    const plan = nameCandidatePlan[branch.slice("name:".length)];
    for (const source of Object.values(plan?.byKind ?? {}))
      handlerRoots.push(
        useRootCandidateSources && !hasExplicitScope
          ? (source.rootSymbol ?? source.symbol)
          : source.symbol
      );
    if (plan?.untyped)
      for (const kind of untypedNameCandidateKinds) {
        const source = nameCandidateSources[kind]!;
        handlerRoots.push(
          useRootCandidateSources && !hasExplicitScope
            ? (source.rootSymbol ?? source.symbol)
            : source.symbol
        );
      }
  }
  if (tokenVariants.length) {
    handlerRoots.push("_cad_basic_reference_token_candidates", "_cad_unique");
    if (tokenVariants.some(({ path }) => path))
      handlerRoots.push("_cad_basic_reference_token_path");
    if (tokenVariants.some(({ scope }) => scope)) {
      if (tokenVariants.some(({ scope, kind }) => scope && kind !== "body"))
        handlerRoots.push("_cad_basic_reference_token_scope");
      if (tokenVariants.some(({ scope, kind }) => scope && kind === "body"))
        handlerRoots.push("_cad_basic_reference_token_body_scope");
    }
    if (tokenVariants.some(({ typed, kind }) => typed && kind === "body"))
      handlerRoots.push("_cad_type");
    if (tokenVariants.some(({ typed, kind }) => typed && kind !== "body"))
      handlerRoots.push("_cad_kind");
    if (tokenVariants.some(({ proxy, kind }) => proxy && kind !== "body"))
      handlerRoots.push("_cad_basic_reference_token_proxy");
    if (tokenVariants.some(({ proxy, kind }) => proxy && kind === "body"))
      handlerRoots.push("_cad_entity_proxy");
  }
  if (branches.includes("final-kind")) handlerRoots.push("_cad_kind");
  const roots = [...projection.roots, ...handlerRoots];
  if (referenceSerializerSymbol !== undefined)
    roots.push(referenceSerializerSymbol);
  if (needsReferenceData) roots.push("_cad_basic_reference_data");
  planPayloadDependencies([...definitions.values()], roots, {});
  const aliasSnapshotExpression = pythonAliasSnapshot(branches, snapshot);
  return {
    ...projection,
    roots,
    definitions: [...definitions.values()],
    sources: [...sources.values()],
    branches,
    ...(aliasSnapshotExpression === undefined
      ? {}
      : { aliasSnapshotExpression }),
    ...(referenceSerializerSymbol === undefined
      ? {}
      : { referenceSerializerSymbol }),
    trackProfileSelections,
    resolverSource: pythonBasicReferenceResolver(
      branches,
      snapshot,
      needsReferenceData,
      nameCandidatePlan,
      tokenVariants,
      hasExplicitScope,
      useRootCandidateSources
    ),
  };
};
