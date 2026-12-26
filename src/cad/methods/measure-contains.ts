import type { JsonValue } from "../../contracts";
import { createCadAliasObservationPreparer } from "../alias-observation-preparer";
import { createCadRuntime } from "../compiler";
import { createCadObservedAliasPlanner } from "../observed-alias-planner";
import { cadObservedChildRequestId } from "../observed-advance";
import type { CadObservedRoot } from "../observed-advance";
import type { CadObservedBuildFence } from "../observed-build";
import type {
  CadMethodBuildInput,
  CadMethodModule,
  CadSourceDefinition,
  CadSourceReference,
} from "../types";
import {
  discoverCadReferenceObservations,
  type CadAliasSnapshot,
} from "../routing/alias-observations";
import {
  cadDocumentPinDefinitions,
  cadDocumentPinPlan,
  cadDocumentPinSources,
  cadDocumentPinTypingSources,
  cadDocumentTypingSources,
} from "./shared/document";
import {
  cadEntityAliasAbsenceAssertionPlan,
  cadEntityAliasAssertionPlan,
  cadEntityContextMethodProjection,
  cadEntityContextTypingSources,
  cadEntityQueryContextDefinitions,
  cadEntityQueryContextSources,
} from "./shared/entity-context";
import {
  cadEntityQueryDefinitions,
  cadEntityQuerySources,
} from "./shared/entity-query";
import {
  cadReferenceQueryPlan,
  cadReferenceQueryResolverSource,
} from "./shared/reference-query-plan";

const filename = "src/cad/methods/measure-contains.py";

const containsDefinitions: readonly CadSourceDefinition[] = [
  {
    symbol: "_contains_length",
    sourceId: "measure.contains.length",
    dependencies: ["math", "re"].map((symbol) => ({ symbol })),
  },
  {
    symbol: "_contains_point",
    sourceId: "measure.contains.point",
    dependencies: [{ symbol: "_contains_length" }, { symbol: "cast" }],
  },
  {
    symbol: "_contains_direction",
    sourceId: "measure.contains.direction",
    dependencies: [{ symbol: "math" }, { symbol: "cast" }],
  },
  {
    symbol: "_contains_cylinder_distance",
    sourceId: "measure.contains.cylinder-distance",
    dependencies: [{ symbol: "math" }],
  },
  {
    symbol: "_contains_signed_cylinder",
    sourceId: "measure.contains.signed-cylinder",
    dependencies: [
      { symbol: "_contains_point" },
      { symbol: "_contains_direction" },
      { symbol: "_contains_cylinder_distance" },
      { symbol: "_contains_length" },
    ],
  },
  {
    symbol: "_contains_signed_ring",
    sourceId: "measure.contains.signed-ring",
    dependencies: [
      { symbol: "_contains_point" },
      { symbol: "_contains_direction" },
      { symbol: "_contains_cylinder_distance" },
      { symbol: "_contains_length" },
    ],
  },
  {
    symbol: "_contains_signed_box",
    sourceId: "measure.contains.signed-box",
    dependencies: [{ symbol: "_contains_point" }, { symbol: "math" }],
  },
  {
    symbol: "_contains_signed_sphere",
    sourceId: "measure.contains.signed-sphere",
    dependencies: [
      { symbol: "_contains_point" },
      { symbol: "_contains_length" },
      { symbol: "math" },
    ],
  },
  {
    symbol: "_contains_classify",
    sourceId: "measure.contains.classify",
    dependencies: [{ symbol: "math" }],
  },
  {
    symbol: "_contains_result",
    sourceId: "measure.contains.result",
    dependencies: [],
  },
  {
    symbol: "_contains_analytic",
    sourceId: "measure.contains.analytic",
    dependencies: [
      { symbol: "_contains_length" },
      { symbol: "_contains_point" },
      { symbol: "_contains_classify" },
      { symbol: "_contains_result" },
    ],
  },
  {
    symbol: "_contains_native_face_distance",
    sourceId: "measure.contains.native-face-distance",
    dependencies: [{ symbol: "math" }, { symbol: "cast" }],
  },
  {
    symbol: "_contains_native",
    sourceId: "measure.contains.native",
    dependencies: [
      { symbol: "_contains_point" },
      { symbol: "_contains_classify" },
      { symbol: "_contains_result" },
      { symbol: "_contains_native_face_distance" },
      { symbol: "cast" },
    ],
  },
  { symbol: "math", sourceId: "measure.contains.math", dependencies: [] },
  { symbol: "re", sourceId: "measure.contains.re", dependencies: [] },
  { symbol: "cast", sourceId: "measure.contains.cast", dependencies: [] },
];

const containsSources: readonly CadSourceReference[] = [
  ...containsDefinitions.map(({ symbol, sourceId }) => ({
    id: sourceId,
    filename,
    symbol,
    ...(["math", "re"].includes(symbol) ? { importName: symbol } : {}),
    ...(symbol === "cast" ? { importName: "typing.cast" } : {}),
  })),
];

type InputRecord = { readonly [key: string]: JsonValue };

const isRecord = (value: JsonValue): value is InputRecord =>
  value !== null && typeof value === "object" && !Array.isArray(value);

type AnalyticRegionKind = "cylinder" | "ring" | "box" | "sphere";

type AnalyticRegionPlan =
  | {
      readonly kind: AnalyticRegionKind | "body";
      readonly children: readonly [];
    }
  | {
      readonly kind: "union";
      readonly children: readonly AnalyticRegionPlan[];
    };

const parseRegion = (value: JsonValue): AnalyticRegionPlan => {
  if (!isRecord(value))
    throw new Error("measure.contains region must be an object with a type");
  const kind = value["type"];
  if (kind === "union") {
    const regions = value["regions"];
    if (!Array.isArray(regions) || regions.length === 0)
      throw new Error("measure.contains union requires nonempty regions");
    return { kind, children: regions.map(parseRegion) };
  }
  if (
    kind === "cylinder" ||
    kind === "ring" ||
    kind === "box" ||
    kind === "sphere" ||
    (kind === "body" && Object.hasOwn(value, "ref"))
  )
    return { kind, children: [] };
  throw new Error("measure.contains region type is unsupported");
};

interface ContainsInput {
  readonly shape: AnalyticRegionPlan;
  readonly region: InputRecord;
  readonly points: readonly JsonValue[];
  readonly tolerance: JsonValue;
  readonly method: string;
  readonly samplingBudget: number;
}

const parseInput = (value: JsonValue): ContainsInput => {
  if (!isRecord(value))
    throw new Error("measure.contains data must be an object");
  const allowed = new Set([
    "schemaVersion",
    "region",
    "points",
    "boundaryTolerance",
    "method",
    "samplingBudget",
    "frame",
    "units",
  ]);
  const unsupported = Object.keys(value).filter((key) => !allowed.has(key));
  if (
    unsupported.length ||
    !Object.hasOwn(value, "region") ||
    !Object.hasOwn(value, "points")
  )
    throw new Error(
      `measure.contains requires region and points; unsupported inputs: ${unsupported.sort().join(", ")}`
    );

  const schemaVersion = value["schemaVersion"];
  if (schemaVersion !== 1)
    throw new Error("measure.contains schemaVersion must be 1");

  const region = value["region"];
  if (region === undefined || !isRecord(region))
    throw new Error("measure.contains region must be an object with a type");
  const shape = parseRegion(region);
  const points = value["points"];
  if (!Array.isArray(points) || points.length === 0)
    throw new Error("points must be a nonempty array");

  const tolerance = value["boundaryTolerance"] ?? "0.01 mm";
  if (typeof tolerance !== "string")
    throw new Error("boundaryTolerance must be a length expression");

  const method = value["method"] ?? "analytic";
  if (method !== "analytic" && method !== "native" && method !== "sampled")
    throw new Error("method must be analytic, native or sampled");

  const samplingBudget = value["samplingBudget"] ?? 10000;
  if (
    typeof samplingBudget !== "number" ||
    !Number.isInteger(samplingBudget) ||
    samplingBudget < 1
  )
    throw new Error("samplingBudget must be a positive integer");

  return {
    shape,
    region,
    points,
    tolerance,
    method,
    samplingBudget,
  };
};

const shapeRoots = (shape: AnalyticRegionPlan): readonly string[] =>
  shape.kind === "union"
    ? [...new Set(shape.children.flatMap(shapeRoots))]
    : shape.kind === "body"
      ? ["_contains_native"]
      : [`_contains_signed_${shape.kind}`];

const distanceExpression = (
  shape: AnalyticRegionPlan,
  regionExpression: string
): string =>
  shape.kind === "union"
    ? `max([${shape.children
        .map((child, index) =>
          distanceExpression(
            child,
            `cast("list[dict[str, object]]", ${regionExpression}["regions"])[${index}]`
          )
        )
        .join(", ")}])`
    : `_contains_signed_${shape.kind}(d, ${regionExpression}, p)`;

const documentPlan = (document: CadMethodBuildInput["document"]) =>
  cadDocumentPinPlan(document, {
    narrowNameCID: true,
    knownPinDictionary: true,
  });

const buildAnalyticWrapper = (input: CadMethodBuildInput): string => {
  const parsed = parseInput(input.data);
  const pin = JSON.stringify(input.document);
  if (!pin) throw new Error("measure.contains requires an exact document pin");
  const pinPlan = documentPlan(input.document);
  const region = JSON.stringify(parsed.region);
  const points = JSON.stringify(parsed.points);
  const tolerance = JSON.stringify(parsed.tolerance);
  if (parsed.shape.kind === "body")
    throw new Error("Native body regions require an observed reference plan.");
  const distance = distanceExpression(parsed.shape, "r");
  if (!region || !points || !tolerance)
    throw new Error("measure.contains input could not be serialized");

  return [
    "import adsk.core",
    "import json",
    "app = adsk.core.Application.get()",
    `document_pin: dict[str, object] = ${pin}`,
    ...pinPlan.selectionLines({ pin: "document_pin" }),
    "design = _cad_document_design(doc)",
    `region = cast("dict[str, object]", json.loads(${JSON.stringify(region)}))`,
    `points = cast("list[object]", json.loads(${JSON.stringify(points)}))`,
    `result = _contains_analytic(doc, design, region, points, cast("object", json.loads(${JSON.stringify(tolerance)})), ${JSON.stringify(parsed.method)}, ${parsed.samplingBudget}, lambda d, r, p: ${distance})`,
    "print(json.dumps(result, allow_nan=False))",
    "",
  ].join("\n");
};

const isString = (value: JsonValue | undefined): value is string =>
  typeof value === "string";

interface ReferenceAtom {
  readonly value: JsonValue;
  readonly kind?: string;
}

const referenceAtoms = (
  reference: JsonValue,
  expectedKind: string,
  aliases: CadAliasSnapshot
): readonly ReferenceAtom[] => {
  const atoms: ReferenceAtom[] = [];
  const seen = new Set<string>();
  const activeAliases = new Set<string>();
  const visit = (value: JsonValue, requiredKind?: string): void => {
    const key = JSON.stringify([value, requiredKind]);
    if (!seen.has(key)) {
      seen.add(key);
      atoms.push({
        value,
        ...(requiredKind === undefined ? {} : { kind: requiredKind }),
      });
    }

    if (typeof value === "string") {
      if (["root", "XY", "XZ", "YZ", "X", "Y", "Z", "origin"].includes(value))
        return;
      visitAlias(value);
      return;
    }
    if (!isRecord(value)) return;
    if (Object.hasOwn(value, "query")) {
      const queryValue = value["query"];
      if (queryValue === undefined || !isRecord(queryValue)) return;
      const query = queryValue;
      const scopeValue = query["scope"];
      const scope =
        scopeValue !== undefined && isRecord(scopeValue) ? scopeValue : query;
      for (const [field, kind] of [
        ["component", "component"],
        ["occurrence", "occurrence"],
        ["body", "body"],
        ["feature", "feature"],
      ] as const) {
        const nested = scope[field];
        if (nested !== undefined) visit(nested, kind);
      }
      const frame = query["frame"];
      if (frame !== undefined && isRecord(frame))
        for (const [field, kind] of [
          ["component", "component"],
          ["occurrence", "occurrence"],
          ["sketch", "sketch"],
        ] as const) {
          const nested = frame[field];
          if (nested !== undefined) visit(nested, kind);
        }
      const filters = query["filters"];
      const adjacency =
        filters !== undefined && isRecord(filters)
          ? filters["adjacency"]
          : undefined;
      if (
        adjacency !== undefined &&
        isRecord(adjacency) &&
        Array.isArray(adjacency["refs"])
      )
        for (const nested of adjacency["refs"])
          visit(
            nested,
            isString(adjacency["kind"]) ? adjacency["kind"] : undefined
          );
      return;
    }

    for (const [field, kind] of [
      ["component", "component"],
      ["occurrence", "occurrence"],
    ] as const) {
      const nested = value[field];
      if (nested !== undefined && nested !== null) visit(nested, kind);
    }
    const kind =
      requiredKind ?? (isString(value["kind"]) ? value["kind"] : undefined);
    const hasProfileSelection =
      kind === "profile" &&
      Object.hasOwn(value, "sketch") &&
      (!value["token"] ||
        Object.hasOwn(value, "index") ||
        Object.hasOwn(value, "loopCount"));
    if (hasProfileSelection) {
      const sketch = value["sketch"];
      const sketchReference =
        typeof sketch === "string"
          ? { name: sketch }
          : sketch !== undefined && isRecord(sketch)
            ? sketch
            : {};
      const componentReference = value["component"];
      const occurrenceReference = value["occurrence"];
      visit(
        {
          ...sketchReference,
          ...(componentReference !== undefined
            ? { component: componentReference }
            : {}),
          ...(occurrenceReference !== undefined
            ? { occurrence: occurrenceReference }
            : {}),
        },
        "sketch"
      );
    }
    if (value["token"] && hasProfileSelection)
      visit(
        Object.fromEntries(
          Object.entries(value).filter(([field]) => field !== "token")
        ) as JsonValue,
        "profile"
      );
    if (!value["token"] && isString(value["name"]) && value["name"])
      visitAlias(value["name"]);
  };
  const visitAlias = (name: string): void => {
    if (["root", "XY", "XZ", "YZ", "X", "Y", "Z", "origin"].includes(name))
      return;
    if (!Object.hasOwn(aliases, name)) return;
    const raw = aliases[name];
    if (raw === null) return;
    if (activeAliases.has(name))
      throw new Error("Cyclic observed alias reference: " + name);
    if (typeof raw !== "string")
      throw new Error("Invalid observed alias bytes.");
    activeAliases.add(name);
    visit(JSON.parse(raw) as JsonValue);
    activeAliases.delete(name);
  };
  visit(reference, expectedKind);
  return atoms;
};

const selectedNameCandidateRoot = (kind: string | undefined): string => {
  if (kind === undefined) return "_cad_basic_reference_name_candidates";
  if (kind === "component")
    return "_cad_basic_reference_name_candidates_components";
  if (kind === "occurrence")
    return "_cad_basic_reference_name_candidates_occurrences";
  if (kind === "parameter")
    return "_cad_basic_reference_name_candidates_parameters";
  if (kind === "body") return "_cad_basic_reference_name_candidates_bodies";
  if (kind === "profile")
    return "_cad_basic_reference_name_candidates_profiles";
  if (kind === "point") return "_cad_basic_reference_name_candidates_points";
  if (["face", "edge", "vertex"].includes(kind))
    return "_cad_basic_reference_name_candidates_body_subentities";
  if (["sketch", "feature", "plane", "axis"].includes(kind))
    return "_cad_basic_reference_name_candidates_collection";
  return "_cad_basic_reference_name_candidates";
};

const referenceKind = (value: JsonValue): string | undefined =>
  isRecord(value) && isString(value["kind"]) ? value["kind"] : undefined;

const queryLocalNames = [
  "_reference_query_candidates_for_plan",
  "_reference_query_filter_values_for_plan",
  "_reference_query_filter_adjacency_for_plan",
  "_reference_query_reasons_for_plan",
  "_reference_query_frame_matrix_for_plan",
  "_reference_query_nested_reasons_for_plan",
  "_reference_query_query_for_plan",
  "_reference_query_resolve_for_plan",
] as const;

const uniqueDefinitions = (
  definitions: readonly CadSourceDefinition[]
): readonly CadSourceDefinition[] => {
  const bySymbol = new Map<string, CadSourceDefinition>();
  for (const definition of definitions) {
    const previous = bySymbol.get(definition.symbol);
    if (previous === undefined) {
      bySymbol.set(definition.symbol, definition);
      continue;
    }
    if (
      JSON.stringify(previous.dependencies) !==
      JSON.stringify(definition.dependencies)
    )
      throw new Error(
        `Conflicting measure.contains payload definition: ${definition.symbol}`
      );
  }
  return [...bySymbol.values()];
};

const uniqueSources = (
  sources: readonly CadSourceReference[]
): readonly CadSourceReference[] => {
  const byId = new Map<string, CadSourceReference>();
  for (const source of sources) {
    const previous = byId.get(source.id);
    if (
      previous !== undefined &&
      JSON.stringify(previous) !== JSON.stringify(source)
    )
      throw new Error(
        `Conflicting measure.contains source reference: ${source.id}`
      );
    byId.set(source.id, source);
  }
  return [...byId.values()];
};

const queryResolverSource = (
  query: JsonValue,
  kind: string | undefined,
  index: number
): {
  readonly plan: ReturnType<typeof cadReferenceQueryPlan>;
  readonly source: string;
} => {
  const plan = cadReferenceQueryPlan(query, kind);
  let source = cadReferenceQueryResolverSource(plan);
  for (const [nameIndex, name] of queryLocalNames.entries())
    source = source.replaceAll(name, `_contains_query_${index}_${nameIndex}`);
  return { plan, source };
};

const referenceResolverSource = (
  atoms: readonly ReferenceAtom[],
  aliases: CadAliasSnapshot,
  queryResolvers: readonly {
    readonly query: JsonValue;
    readonly kind?: string;
    readonly name: string;
  }[]
): string => {
  const lines = [
    'def _contains_resolve_reference(ctx: "CadContext", reference: object, kind: str | None) -> "CadEntity":',
  ];
  for (const [index, atom] of atoms.entries()) {
    const literal = JSON.stringify(atom.value);
    const expectedKind =
      atom.kind === undefined ? "None" : JSON.stringify(atom.kind);
    lines.push(
      `    if reference == json.loads(${JSON.stringify(literal)}) and kind == ${expectedKind}:`,
      "        data, resolved_kind = _cad_basic_reference_data(reference, kind)"
    );
    const record = isRecord(atom.value) ? atom.value : undefined;
    if (record?.["component"] !== undefined && record["component"] !== null) {
      lines.push(
        `        component = ctx.resolve(data["component"], "component")`,
        "        occurrence = None"
      );
    } else {
      lines.push(
        "        component = ctx.component",
        "        occurrence = ctx.occurrence"
      );
    }
    if (record?.["occurrence"] !== undefined && record["occurrence"] !== null) {
      lines.push(
        `        occurrence = ctx.resolve(data["occurrence"], "occurrence")`,
        `        if ${record["component"] !== undefined && record["component"] !== null ? "component != occurrence.component" : "False"}:`,
        "            raise ValueError('Component and occurrence contexts disagree')",
        "        component = occurrence.component"
      );
    }

    if (record && Object.hasOwn(record, "query")) {
      const query = record["query"]!;
      const queryResolver = queryResolvers.find(
        ({ query: candidate, kind: candidateKind }) =>
          JSON.stringify(candidate) === JSON.stringify(query) &&
          candidateKind ===
            (atom.kind ??
              (isString(record["kind"]) ? record["kind"] : undefined))
      );
      if (!queryResolver)
        throw new Error(
          "Native body query was not admitted by its source plan."
        );
      lines.push(
        `        return ${queryResolver.name}(ctx, data, resolved_kind)`
      );
      continue;
    }

    if (record?.["token"]) {
      lines.push(
        "        entity = _cad_basic_reference_token(ctx, data, resolved_kind, component, occurrence)"
      );
    } else if (record?.["name"] === "root" || atom.value === "root") {
      lines.push("        entity = _cad_basic_reference_root(ctx)");
    } else if (
      isString(record?.["name"]) &&
      ["XY", "XZ", "YZ", "X", "Y", "Z", "origin"].includes(record["name"])
    ) {
      const originSymbol = {
        XY: "_cad_basic_reference_origin_xy",
        XZ: "_cad_basic_reference_origin_xz",
        YZ: "_cad_basic_reference_origin_yz",
        X: "_cad_basic_reference_origin_x",
        Y: "_cad_basic_reference_origin_y",
        Z: "_cad_basic_reference_origin_z",
        origin: "_cad_basic_reference_origin_point",
      }[record["name"]]!;
      lines.push(`        entity = ${originSymbol}(component, occurrence)`);
    } else if (
      record &&
      (isString(record["name"]) || typeof atom.value === "string")
    ) {
      const name = isString(record["name"])
        ? record["name"]
        : (atom.value as string);
      const selectedKind =
        atom.kind ?? (isString(record["kind"]) ? record["kind"] : undefined);
      const root = selectedNameCandidateRoot(selectedKind);
      const candidateCall =
        selectedKind === "component"
          ? `${root}(ctx, ${JSON.stringify(name)})`
          : selectedKind === "occurrence"
            ? `${root}(ctx, ${JSON.stringify(name)})`
            : selectedKind === "parameter"
              ? `${root}(ctx, ${JSON.stringify(name)})`
              : ["face", "edge", "vertex"].includes(selectedKind ?? "")
                ? `${root}(${JSON.stringify(name)}, component, occurrence, ${JSON.stringify(
                    selectedKind === "face"
                      ? "faces"
                      : selectedKind === "edge"
                        ? "edges"
                        : "vertices"
                  )})`
                : ["sketch", "feature", "plane", "axis"].includes(
                      selectedKind ?? ""
                    )
                  ? `${root}(${JSON.stringify(name)}, component, occurrence, ${JSON.stringify(
                      {
                        sketch: "sketches",
                        feature: "features",
                        plane: "constructionPlanes",
                        axis: "constructionAxes",
                      }[selectedKind!]!
                    )})`
                  : selectedKind === "profile"
                    ? `${root}(${JSON.stringify(name)}, component, occurrence)`
                    : selectedKind === "point"
                      ? `${root}(${JSON.stringify(name)}, component, occurrence)`
                      : selectedKind === "body"
                        ? `${root}(${JSON.stringify(name)}, component, occurrence)`
                        : `${root}(ctx, ${JSON.stringify(name)}, resolved_kind, component, occurrence)`;
      const aliasName =
        selectedKind === "component" ||
        selectedKind === "occurrence" ||
        selectedKind === "parameter"
          ? "ctx, data, matches"
          : "ctx, data, resolved_kind, component, occurrence, _contains_resolve_alias_reference, matches";
      lines.push(`        matches = ${candidateCall}`);
      if (aliases[name] === null)
        lines.push(
          `        entity = _cad_basic_reference_name_physical(ctx, data, matches)`
        );
      else if (typeof aliases[name] === "string") {
        const aliasCall =
          selectedKind === "component" ||
          selectedKind === "occurrence" ||
          selectedKind === "parameter"
            ? `ctx, data, ${JSON.stringify(selectedKind)}, component, occurrence, _contains_resolve_alias_reference, matches`
            : aliasName;
        lines.push(
          `        entity = _cad_basic_reference_name_alias(${aliasCall})`
        );
      } else
        throw new Error(
          `Native body reference alias ${JSON.stringify(name)} was not observed.`
        );
    } else {
      lines.push(
        "        raise ValueError('Reference requires token, name, or a profile sketch')"
      );
    }
    lines.push(
      "        if resolved_kind and _cad_kind(entity) != resolved_kind:",
      "            raise ValueError('Expected %s, got %s' % (resolved_kind, _cad_kind(entity)))",
      "        return entity"
    );
    if (index !== atoms.length - 1) lines.push("");
  }
  lines.push(
    "    raise RuntimeError('Native body reference changed after source planning')",
    ""
  );
  return lines.join("\n");
};

const nativeBodyPlan = (
  input: CadMethodBuildInput,
  aliases?: CadAliasSnapshot
) => {
  const parsed = parseInput(input.data);
  if (parsed.shape.kind !== "body")
    throw new Error("Native body planning requires a body region.");
  if (aliases === undefined) {
    const discovered = discoverCadReferenceObservations(
      parsed.region["ref"]!,
      {},
      "body"
    );
    if (discovered.missing.length)
      throw new Error(
        "Native body references require observed alias snapshots before compilation."
      );
    aliases = {};
  }
  const reference = parsed.region["ref"]!;
  const discovered = discoverCadReferenceObservations(
    reference,
    aliases,
    "body"
  );
  if (discovered.missing.length)
    throw new Error(
      "Native body references require observed aliases: " +
        discovered.missing.join(", ")
    );
  const atoms = referenceAtoms(reference, "body", aliases);
  const queryResolvers: {
    query: JsonValue;
    kind?: string;
    name: string;
    plan: ReturnType<typeof cadReferenceQueryPlan>;
  }[] = [];
  const querySources: string[] = [];
  const queryRoots = new Set<string>();
  for (const [index, query] of discovered.queries.entries()) {
    const kind =
      isRecord(query) && isString(query["kind"]) ? query["kind"] : undefined;
    const resolved = queryResolverSource(query, kind, index);
    const name = `_contains_query_${index}_7`;
    queryResolvers.push({
      query,
      ...(kind === undefined ? {} : { kind }),
      name,
      plan: resolved.plan,
    });
    querySources.push(resolved.source);
    queryRoots.add("_entity_resolve_reference_impl");
    resolved.plan.roots.forEach((root) => queryRoots.add(root));
  }

  const contextMembers = [
    "resolve",
    ...(queryResolvers.length ? ["proxy"] : []),
    ...(queryResolvers.some(
      ({ plan }) => plan.scopeSymbol !== "_reference_query_scope_root"
    )
      ? ["_scope"]
      : []),
    ...(atoms.some(
      ({ value, kind }) =>
        (typeof value === "string" ||
          (isRecord(value) &&
            !value["token"] &&
            !Object.hasOwn(value, "query"))) &&
        (kind ?? referenceKind(value)) === undefined &&
        (typeof value === "string" || isString(value["name"]))
    )
      ? ["entities"]
      : []),
    ...(atoms.some(
      ({ value, kind }) =>
        isRecord(value) &&
        (kind ?? referenceKind(value)) === "profile" &&
        Object.hasOwn(value, "index")
    )
      ? ["record_profile_selection"]
      : []),
  ];
  const projection = cadEntityContextMethodProjection(contextMembers, {});
  const candidateRoots = atoms.flatMap(({ value, kind }) => {
    if (!isRecord(value) || value["token"] || Object.hasOwn(value, "query"))
      return [];
    const selectedKind =
      kind ?? (isString(value["kind"]) ? value["kind"] : undefined);
    const roots = [selectedNameCandidateRoot(selectedKind)];
    if (isString(value["name"]) && value["name"] !== "root")
      roots.push(
        aliases[value["name"]] === null
          ? "_cad_basic_reference_name_physical"
          : "_cad_basic_reference_name_alias"
      );
    return roots;
  });
  const neededContextRoots = new Set<string>([
    "_cad_basic_reference_data",
    ...candidateRoots,
    ...atoms.flatMap(({ value }) => {
      if (!isRecord(value)) return [];
      const roots: string[] = [];
      if (value["token"]) roots.push("_cad_basic_reference_token");
      if (value["name"] === "root") roots.push("_cad_basic_reference_root");
      if (
        isString(value["name"]) &&
        ["XY", "XZ", "YZ", "X", "Y", "Z", "origin"].includes(value["name"])
      ) {
        roots.push(
          {
            XY: "_cad_basic_reference_origin_xy",
            XZ: "_cad_basic_reference_origin_xz",
            YZ: "_cad_basic_reference_origin_yz",
            X: "_cad_basic_reference_origin_x",
            Y: "_cad_basic_reference_origin_y",
            Z: "_cad_basic_reference_origin_z",
            origin: "_cad_basic_reference_origin_point",
          }[value["name"]]!
        );
      }
      if (value["kind"] === "profile" && Object.hasOwn(value, "sketch"))
        roots.push("_cad_basic_reference_profile");
      if (
        value["kind"] === "profile" &&
        value["token"] &&
        Object.hasOwn(value, "index")
      )
        roots.push("_cad_basic_reference_profile_token_check");
      return roots;
    }),
    ...(atoms.some(({ value }) => value === "root")
      ? ["_cad_basic_reference_root"]
      : []),
    ...(candidateRoots.length ? ["_cad_unique"] : []),
    ...(candidateRoots.some((root) => root.includes("name_candidates"))
      ? [
          "_cad_basic_reference_name_absent_snapshot",
          "_cad_basic_reference_name_present_snapshot",
          "_cad_basic_reference_name_alias_target",
        ]
      : []),
  ]);
  const allDefinitions = uniqueDefinitions([
    ...cadDocumentPinDefinitions,
    ...containsDefinitions,
    ...projection.definitions,
    ...cadEntityQueryContextDefinitions,
    ...cadEntityQueryDefinitions,
    ...Object.values(aliases).flatMap((value) =>
      value === null
        ? cadEntityAliasAbsenceAssertionPlan.definitions
        : cadEntityAliasAssertionPlan.definitions
    ),
  ]);
  const allSources = uniqueSources([
    ...cadDocumentPinSources,
    ...containsSources,
    ...projection.sources,
    ...cadEntityQueryContextSources,
    ...cadEntityQuerySources,
    ...Object.values(aliases).flatMap((value) =>
      value === null
        ? cadEntityAliasAbsenceAssertionPlan.sources
        : cadEntityAliasAssertionPlan.sources
    ),
  ]);
  return {
    roots: [
      "_contains_native",
      "_cad_document_design",
      ...documentPlan(input.document).roots,
      ...projection.roots,
      ...neededContextRoots,
      ...queryRoots,
      ...Object.values(aliases).map((value) =>
        value === null
          ? cadEntityAliasAbsenceAssertionPlan.roots[0]!
          : cadEntityAliasAssertionPlan.roots[0]!
      ),
    ],
    definitions: allDefinitions,
    sources: allSources,
    typingSources: [],
    typeCheckSources: uniqueSources([
      ...cadDocumentPinTypingSources,
      ...cadDocumentTypingSources.filter(
        ({ symbol }) => symbol === "_CadProducts"
      ),
      ...cadEntityContextTypingSources,
      ...projection.typeCheckSources,
      ...queryResolvers.flatMap(({ plan }) => plan.typingSources),
    ]),
    wrapper: (preparedInput: CadMethodBuildInput): string => {
      const pin = JSON.stringify(preparedInput.document);
      if (!pin)
        throw new Error("measure.contains requires an exact document pin");
      const pinPlan = documentPlan(preparedInput.document);
      const parsedInput = parseInput(preparedInput.data);
      const region = JSON.stringify(parsedInput.region);
      const points = JSON.stringify(parsedInput.points);
      const tolerance = JSON.stringify(parsedInput.tolerance);
      if (!region || !points || !tolerance)
        throw new Error("measure.contains input could not be serialized");
      const aliasesLiteral = `{${Object.entries(aliases)
        .map(
          ([name, value]) =>
            `${JSON.stringify(name)}: ${value === null ? "None" : JSON.stringify(value)}`
        )
        .join(", ")}}`;
      const aliasGuards = Object.entries(aliases).map(([name, value]) =>
        value === null
          ? `_cad_alias_assert_absent(ctx.root, ${JSON.stringify(name)})`
          : `_cad_alias_assert_current(ctx.root, ${JSON.stringify(name)}, ${JSON.stringify(value)})`
      );
      const wrapper = [
        "import adsk.core",
        "import adsk.fusion",
        ...(queryResolvers.length ? [] : ["import json"]),
        ...querySources,
        referenceResolverSource(atoms, aliases, queryResolvers),
        "app = adsk.core.Application.get()",
        `document_pin: dict[str, object] = ${pin}`,
        ...pinPlan.selectionLines({ pin: "document_pin" }),
        "design = _cad_document_design(doc)",
        `region = cast("dict[str, object]", json.loads(${JSON.stringify(region)}))`,
        `points = cast("list[object]", json.loads(${JSON.stringify(points)}))`,
        `ctx = CadContext(cast("adsk.core.Document", doc), design, _contains_resolve_reference, lambda _ctx, _entity: {}, ${aliasesLiteral}, True, True)`,
        ...(queryResolvers.length ? ['setattr(ctx, "_proxy", ctx.proxy)'] : []),
        ...(contextMembers.includes("_scope")
          ? ['setattr(ctx, "_scope", ctx._scope)']
          : []),
        ...(contextMembers.includes("entities")
          ? ['setattr(ctx, "_entities", ctx.entities)']
          : []),
        'def _contains_resolve_alias_reference(reference: object, kind: str | None) -> "CadEntity":',
        "    return _contains_resolve_reference(ctx, reference, kind)",
        "ctx.assert_identity()",
        ...aliasGuards,
        `tolerance = _contains_length(design, cast("object", json.loads(${JSON.stringify(tolerance)})))`,
        "if tolerance < 0:",
        "    raise ValueError('boundaryTolerance must be nonnegative')",
        `result = _contains_native(doc, ctx, app.measureManager, design, region, points, tolerance, ${JSON.stringify(parsedInput.method)}, ${parsedInput.samplingBudget})`,
        ...aliasGuards,
        "ctx.assert_identity()",
        "print(json.dumps(result, allow_nan=False))",
        "",
      ];
      return wrapper.join("\n");
    },
  };
};

const createMethod = (
  input: CadMethodBuildInput,
  aliases?: CadAliasSnapshot
): CadMethodModule => {
  const parsed = parseInput(input.data);
  const pinPlan = documentPlan(input.document);
  const analytic = parsed.shape.kind !== "body";
  const bodyPlan = analytic ? undefined : nativeBodyPlan(input, aliases);
  const roots = analytic
    ? [
        "_contains_analytic",
        ...shapeRoots(parsed.shape),
        ...pinPlan.roots,
        "_cad_document_design",
      ]
    : bodyPlan!.roots;
  return {
    operation: "measure.contains",
    resultMode: "none",
    activateDocument: false,
    documentBinding: "__swarm_document__",
    roots: () => roots,
    conditions: () => pinPlan.conditions,
    definitions: analytic
      ? [...cadDocumentPinDefinitions, ...containsDefinitions]
      : bodyPlan!.definitions,
    sources: analytic
      ? [...cadDocumentPinSources, ...containsSources]
      : bodyPlan!.sources,
    typingSources: analytic ? [] : bodyPlan!.typingSources,
    typeCheckSources: [
      {
        id: "measure.contains.type.adsk-core",
        filename,
        symbol: "adsk",
        importName: "adsk.core",
        typeOnly: true,
      },
      {
        id: "measure.contains.type.adsk-fusion",
        filename,
        symbol: "adsk",
        importName: "adsk.fusion",
        typeOnly: true,
      },
      {
        id: "measure.contains.type.callable",
        filename,
        symbol: "Callable",
        importName: "collections.abc.Callable",
        typeOnly: true,
      },
      {
        id: "measure.contains.type.literal",
        filename,
        symbol: "Literal",
        importName: "typing.Literal",
        typeOnly: true,
      },
      ...(analytic
        ? [
            ...cadDocumentPinTypingSources,
            ...cadDocumentTypingSources.filter(
              ({ symbol }) => symbol === "_CadProducts"
            ),
          ]
        : bodyPlan!.typeCheckSources),
    ],
    buildWrapper: (preparedInput) =>
      analytic
        ? buildAnalyticWrapper(preparedInput)
        : bodyPlan!.wrapper(preparedInput),
  };
};

export interface CadMeasureContainsObservedPlannerOptions {
  readonly sourceRoot: string;
  readonly build: CadObservedBuildFence;
}

export const createCadMeasureContainsObservedPlanner = ({
  sourceRoot,
  build,
}: CadMeasureContainsObservedPlannerOptions) => {
  const observation = createCadAliasObservationPreparer({ sourceRoot });
  const prepare = (
    root: CadObservedRoot,
    index: number,
    method: CadMethodModule
  ) => {
    const prepared = createCadRuntime({
      sourceRoot,
      methods: [method],
      detachTypeCheckSources: true,
    }).prepare({
      operation: root.input.operation,
      data: root.input.data,
      document: root.input.document,
      requestId: cadObservedChildRequestId(root, index),
      ...(root.input.timeoutMs === undefined
        ? {}
        : { timeoutMs: root.input.timeoutMs }),
    });
    if (prepared.typeCheckPrelude === undefined)
      throw new Error(
        "measure.contains requires host-owned Python type admission."
      );
    return {
      request: prepared.request,
      sourceHash: prepared.sourceHash,
      typeCheckPrelude: prepared.typeCheckPrelude,
    };
  };
  return createCadObservedAliasPlanner({
    build,
    reference: (root: CadObservedRoot): JsonValue => {
      const parsed = parseInput(root.input.data);
      return parsed.shape.kind === "body" ? parsed.region["ref"]! : null;
    },
    expectedKind: (root: CadObservedRoot) =>
      parseInput(root.input.data).shape.kind === "body" ? "body" : undefined,
    observation,
    execution: (root, aliases, _queries, index) =>
      prepare(
        root,
        index,
        createMethod(
          {
            data: root.input.data,
            document: root.input.document,
          },
          aliases
        )
      ),
  });
};

export const cadMethod: CadMethodModule = {
  operation: "measure.contains",
  createObservedPlanner: createCadMeasureContainsObservedPlanner,
  resultMode: "none",
  activateDocument: false,
  documentBinding: "__swarm_document__",
  roots: (input) => {
    const method = createMethod(input);
    return typeof method.roots === "function"
      ? method.roots(input)
      : method.roots;
  },
  conditions: (input) => {
    const method = createMethod(input);
    return typeof method.conditions === "function"
      ? method.conditions(input)
      : method.conditions;
  },
  definitions: [...cadDocumentPinDefinitions, ...containsDefinitions],
  sources: [...cadDocumentPinSources, ...containsSources],
  selectSourcePlan: (input) => {
    const method = createMethod(input);
    return {
      definitions: method.definitions,
      sources: method.sources,
    };
  },
  typingSources: (input) => {
    const method = createMethod(input);
    return typeof method.typingSources === "function"
      ? method.typingSources(input)
      : (method.typingSources ?? []);
  },
  typeCheckSources: (input) => {
    const method = createMethod(input);
    return typeof method.typeCheckSources === "function"
      ? method.typeCheckSources(input)
      : (method.typeCheckSources ?? []);
  },
  buildWrapper: (input) => createMethod(input).buildWrapper(input),
};
