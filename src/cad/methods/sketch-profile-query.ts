import type { JsonValue } from "../../contracts";
import type { CadMethodBuildInput, CadMethodModule } from "../types";
import {
  cadDocumentDefinitions,
  cadDocumentSources,
  cadDocumentTypingSources,
} from "./shared/document";
import {
  cadEntityContextMethodProjection,
  cadEntityQueryContextDefinitions,
  cadEntityQueryContextSources,
} from "./shared/entity-context";

const filename = "src/cad/methods/sketch-profile-query.py";
const queryKeys = [
  "index",
  "area",
  "centroid",
  "contains",
  "outerLoops",
  "innerLoops",
] as const;
const expectedKeys = ["profiles", "loops", "outerLoops", "innerLoops"] as const;

const isRecord = (
  value: JsonValue
): value is { readonly [key: string]: JsonValue } =>
  value !== null && typeof value === "object" && !Array.isArray(value);

const integer = (value: JsonValue, name: string): void => {
  if (typeof value !== "number" || !Number.isInteger(value) || value < 0)
    throw new Error(`${name} must be a nonnegative integer`);
};

const finitePositive = (value: JsonValue, name: string): void => {
  if (typeof value !== "number" || !Number.isFinite(value) || value <= 0)
    throw new Error(`${name} must be a positive finite number`);
};

const point = (
  value: JsonValue,
  name: string
): readonly [string, string, string] => {
  if (
    !Array.isArray(value) ||
    value.length !== 3 ||
    typeof value[0] !== "string" ||
    !value[0].trim() ||
    typeof value[1] !== "string" ||
    !value[1].trim() ||
    typeof value[2] !== "string" ||
    !value[2].trim()
  )
    throw new Error(`${name} must contain three length expressions`);
  return [value[0], value[1], value[2]];
};

interface ProfileQueryPlan {
  readonly data: Readonly<Record<string, JsonValue>>;
  readonly query: Readonly<Record<string, JsonValue>>;
  readonly expected: Readonly<Record<string, JsonValue>>;
}

const queryPlan = (input: CadMethodBuildInput): ProfileQueryPlan => {
  const { data } = input;
  if (!isRecord(data))
    throw new Error("sketch.profile-query data must be an object");
  const allowed = new Set([
    "schemaVersion",
    "sketch",
    "query",
    "expected",
    "tolerance",
    "areaTolerance",
    "maxSamples",
    "budgetMs",
  ]);
  if (
    !Object.hasOwn(data, "schemaVersion") ||
    !Object.hasOwn(data, "sketch") ||
    Object.keys(data).some((key) => !allowed.has(key))
  )
    throw new Error("Invalid sketch.profile-query fields");
  if (data["schemaVersion"] !== 1)
    throw new Error("Sketch proof requires schemaVersion 1");
  if (
    typeof data["sketch"] !== "string" &&
    (data["sketch"] === null ||
      typeof data["sketch"] !== "object" ||
      Array.isArray(data["sketch"]))
  )
    throw new Error("sketch must be a name or reference object");
  const queryValue = data["query"];
  const expectedValue = data["expected"];
  const query = queryValue === undefined ? {} : queryValue;
  const expected = expectedValue === undefined ? {} : expectedValue;
  if (!isRecord(query)) throw new Error("query must be an object");
  if (!isRecord(expected)) throw new Error("expected must be an object");
  if (
    Object.keys(query).some(
      (key) => !(queryKeys as readonly string[]).includes(key)
    ) ||
    Object.keys(expected).some(
      (key) => !(expectedKeys as readonly string[]).includes(key)
    )
  )
    throw new Error("Unsupported sketch.profile-query criterion");
  for (const [key, value] of Object.entries(query)) {
    if (key === "area") finitePositive(value, key);
    else if (key === "centroid" || key === "contains") point(value, key);
    else integer(value, key);
  }
  for (const [key, value] of Object.entries(expected)) integer(value, key);
  if (Object.hasOwn(data, "tolerance")) {
    const tolerance = data["tolerance"];
    if (typeof tolerance !== "string" || !tolerance.trim())
      throw new Error("tolerance must be a length expression");
  }
  if (Object.hasOwn(data, "areaTolerance"))
    finitePositive(data["areaTolerance"]!, "areaTolerance");
  if (Object.hasOwn(data, "maxSamples")) {
    const maximum = data["maxSamples"];
    if (
      typeof maximum !== "number" ||
      !Number.isInteger(maximum) ||
      maximum < 2 ||
      maximum > 10000
    )
      throw new Error("Invalid sketch proof work budget");
  }
  if (Object.hasOwn(data, "budgetMs")) {
    const budget = data["budgetMs"];
    if (
      typeof budget !== "number" ||
      !Number.isInteger(budget) ||
      budget < 1 ||
      budget > 120000
    )
      throw new Error("Invalid sketch proof work budget");
  }
  return {
    data,
    query,
    expected,
  };
};

const context = cadEntityContextMethodProjection([
  "assert_identity",
  "resolve",
  "ref",
  "proxy",
  "entities",
  "record_profile_selection",
]);
const unitlessDefinitions = cadEntityQueryContextDefinitions.filter(
  ({ symbol }) => symbol === "_CAD_UNITLESS"
);
const unitlessSources = cadEntityQueryContextSources.filter(
  ({ symbol }) => symbol === "_CAD_UNITLESS"
);
const sourceDefinitions = [
  ...cadDocumentDefinitions,
  ...context.definitions,
  ...unitlessDefinitions,
  {
    symbol: "_spq_math",
    sourceId: "sketch.profile-query.math",
    dependencies: [],
  },
  {
    symbol: "_spq_time",
    sourceId: "sketch.profile-query.time",
    dependencies: [],
  },
  {
    symbol: "_spq_re",
    sourceId: "sketch.profile-query.re",
    dependencies: [],
  },
  {
    symbol: "_spq_cast",
    sourceId: "sketch.profile-query.cast",
    dependencies: [],
  },
  {
    symbol: "_spq_core",
    sourceId: "sketch.profile-query.core",
    dependencies: [],
  },
  {
    symbol: "_spq_Iterable",
    sourceId: "sketch.profile-query.iterable",
    dependencies: [],
  },
  {
    symbol: "_spq_fusion",
    sourceId: "sketch.profile-query.fusion",
    dependencies: [],
  },
  {
    symbol: "_spq_status",
    sourceId: "sketch.profile-query._spq_status",
    dependencies: [{ symbol: "_spq_Iterable" }],
  },
  {
    symbol: "_spq_number",
    sourceId: "sketch.profile-query._spq_number",
    dependencies: [{ symbol: "_spq_math" }],
  },
  {
    symbol: "_spq_length",
    sourceId: "sketch.profile-query._spq_length",
    dependencies: [
      { symbol: "_spq_number" },
      { symbol: "_spq_re" },
      { symbol: "_CAD_UNITLESS" },
    ],
  },
  {
    symbol: "_spq_point",
    sourceId: "sketch.profile-query._spq_point",
    dependencies: [{ symbol: "_spq_length" }, { symbol: "_spq_core" }],
  },
  {
    symbol: "_spq_vector",
    sourceId: "sketch.profile-query._spq_vector",
    dependencies: [{ symbol: "_spq_number" }],
  },
  {
    symbol: "_spq_distance",
    sourceId: "sketch.profile-query._spq_distance",
    dependencies: [{ symbol: "_spq_vector" }, { symbol: "_spq_math" }],
  },
  {
    symbol: "_spq_compare_number",
    sourceId: "sketch.profile-query._spq_compare_number",
    dependencies: [{ symbol: "_spq_number" }],
  },
  {
    symbol: "_spq_compare_point",
    sourceId: "sketch.profile-query._spq_compare_point",
    dependencies: [{ symbol: "_spq_distance" }],
  },
  {
    symbol: "_spq_segment_distance",
    sourceId: "sketch.profile-query._spq_segment_distance",
    dependencies: [{ symbol: "_spq_distance" }],
  },
  {
    symbol: "_spq_intersections",
    sourceId: "sketch.profile-query._spq_intersections",
    dependencies: [
      { symbol: "_spq_segment_distance" },
      { symbol: "_spq_distance" },
      { symbol: "_spq_time" },
    ],
  },
  {
    symbol: "_spq_curve_evidence",
    sourceId: "sketch.profile-query._spq_curve_evidence",
    dependencies: [
      { symbol: "_spq_intersections" },
      { symbol: "_spq_distance" },
      { symbol: "_spq_time" },
      { symbol: "_spq_math" },
      { symbol: "_spq_cast" },
    ],
  },
  {
    symbol: "_spq_topology",
    sourceId: "sketch.profile-query._spq_topology",
    dependencies: [{ symbol: "_spq_distance" }, { symbol: "_spq_cast" }],
  },
  {
    symbol: "_spq_contains",
    sourceId: "sketch.profile-query._spq_contains",
    dependencies: [{ symbol: "_spq_distance" }],
  },
  {
    symbol: "_spq_contains_match",
    sourceId: "sketch.profile-query._spq_contains_match",
    dependencies: [{ symbol: "_spq_contains" }, { symbol: "_spq_cast" }],
  },
  {
    symbol: "_spq_profile_match",
    sourceId: "sketch.profile-query._spq_profile_match",
    dependencies: [{ symbol: "_spq_status" }, { symbol: "_spq_cast" }],
  },
  {
    symbol: "_spq_select",
    sourceId: "sketch.profile-query._spq_select",
    dependencies: [{ symbol: "_spq_profile_match" }, { symbol: "_spq_cast" }],
  },
  {
    symbol: "SketchProfileQueryFusion",
    sourceId: "sketch.profile-query.fusion-adapter",
    dependencies: [
      { symbol: "_spq_length" },
      { symbol: "_spq_time" },
      { symbol: "_spq_status" },
      { symbol: "_spq_select" },
      { symbol: "_spq_topology" },
      { symbol: "_spq_curve_evidence" },
      { symbol: "_spq_cast" },
      { symbol: "_spq_fusion" },
      { symbol: "_cad_items" },
    ],
  },
  {
    symbol: "_sketch_profile_query",
    sourceId: "sketch.profile-query._sketch_profile_query",
    dependencies: [{ symbol: "SketchProfileQueryFusion" }],
  },
] as const;

const adapterMembers = [
  "__init__",
  "_xyz",
  "_length",
  "_area",
  "_target",
  "_result",
  "_limits",
  "_sample",
  "_profile",
  "profile_query",
] as const;

const sourceReferences = [
  ...cadDocumentSources,
  ...context.sources,
  ...unitlessSources,
  {
    id: "sketch.profile-query.math",
    filename,
    symbol: "_spq_math",
    importName: "math",
  },
  {
    id: "sketch.profile-query.time",
    filename,
    symbol: "_spq_time",
    importName: "time",
  },
  {
    id: "sketch.profile-query.re",
    filename,
    symbol: "_spq_re",
    importName: "re",
  },
  {
    id: "sketch.profile-query.cast",
    filename,
    symbol: "_spq_cast",
    importName: "typing.cast",
  },
  {
    id: "sketch.profile-query.iterable",
    filename,
    symbol: "_spq_Iterable",
    importName: "collections.abc.Iterable",
  },
  {
    id: "sketch.profile-query.core",
    filename,
    symbol: "_spq_core",
    importName: "adsk.core",
  },
  {
    id: "sketch.profile-query.fusion",
    filename,
    symbol: "_spq_fusion",
    importName: "adsk.fusion",
  },
  ...[
    "_spq_status",
    "_spq_number",
    "_spq_length",
    "_spq_point",
    "_spq_vector",
    "_spq_distance",
    "_spq_compare_number",
    "_spq_compare_point",
    "_spq_segment_distance",
    "_spq_intersections",
    "_spq_curve_evidence",
    "_spq_topology",
    "_spq_contains",
    "_spq_contains_match",
    "_spq_profile_match",
    "_spq_select",
    "_sketch_profile_query",
  ].map((symbol) => ({
    id: `sketch.profile-query.${symbol}`,
    filename,
    symbol,
  })),
  {
    id: "sketch.profile-query.fusion-adapter",
    filename,
    symbol: "SketchProfileQueryFusion",
    members: adapterMembers,
  },
] as const;

const documentTypingSources = cadDocumentTypingSources.filter(({ symbol }) =>
  ["_CAD_PROTOCOL", "Callable", "_CadProducts"].includes(symbol)
);

export const cadMethod: CadMethodModule = {
  operation: "sketch.profile-query",
  resultMode: "none",
  activateDocument: false,
  documentBinding: "__swarm_document__",
  roots: (input) => {
    const plan = queryPlan(input);
    return [
      "_cad_entity_context",
      "_cad_document_design",
      "_sketch_profile_query",
      "_spq_curve_evidence",
      "_spq_topology",
      "_spq_status",
      ...(Object.hasOwn(plan.query, "area") ||
      Object.hasOwn(plan.query, "outerLoops") ||
      Object.hasOwn(plan.query, "innerLoops") ||
      Object.keys(plan.expected).length > 0
        ? ["_spq_compare_number"]
        : []),
      ...(Object.hasOwn(plan.query, "centroid") ? ["_spq_compare_point"] : []),
      ...(Object.hasOwn(plan.query, "contains") ? ["_spq_contains_match"] : []),
      ...(Object.hasOwn(plan.query, "centroid") ||
      Object.hasOwn(plan.query, "contains")
        ? ["_spq_point"]
        : []),
    ];
  },
  conditions: {},
  definitions: sourceDefinitions,
  sources: sourceReferences,
  typingSources: [...context.typeCheckSources, ...documentTypingSources],
  buildWrapper: (input) => {
    const plan = queryPlan(input);
    const runtimeData: Record<string, JsonValue> = {};
    for (const key of [
      "schemaVersion",
      "sketch",
      "tolerance",
      "areaTolerance",
      "maxSamples",
      "budgetMs",
    ])
      if (Object.hasOwn(plan.data, key)) runtimeData[key] = plan.data[key]!;

    const setup: string[] = [];
    const matcherFunctions: string[] = [];
    const matchers: string[] = [];
    let matcherIndex = 0;
    const addMatcher = (body: string): void => {
      const name = `_spq_query_match_${matcherIndex++}`;
      matcherFunctions.push(
        [
          `    def ${name}(profile: "JsonObject", length_tolerance: float, area_tolerance: float) -> "JsonObject":`,
          `        return ${body}`,
        ].join("\n")
      );
      matchers.push(name);
    };
    for (const key of Object.keys(plan.query)) {
      const expected = plan.query[key]!;
      if (key === "index") {
        const literal = JSON.stringify(expected);
        addMatcher(
          `{"check": "index", "status": "pass" if profile["index"] == ${literal} else "fail", "actual": profile["index"], "expected": ${literal}, "method": "nativeTopology"}`
        );
      } else if (key === "area") {
        addMatcher(
          `_spq_compare_number("area", profile.get("area"), ${JSON.stringify(expected)}, area_tolerance, "nativeIntegral")`
        );
      } else if (key === "centroid" || key === "contains") {
        const coordinates = point(expected, key);
        const local =
          key === "centroid" ? "_spq_centroid" : "_spq_contains_point";
        setup.push(
          `    ${local} = _spq_point(ctx.design, ${JSON.stringify(coordinates)}, ${JSON.stringify(key)})`
        );
        addMatcher(
          key === "centroid"
            ? `_spq_compare_point("centroid", profile.get("centroid"), ${local}, length_tolerance, "nativeIntegral")`
            : `_spq_contains_match(profile, ${local}, length_tolerance)`
        );
      } else {
        addMatcher(
          `_spq_compare_number(${JSON.stringify(key)}, profile.get(${JSON.stringify(key)}), ${JSON.stringify(expected)}, 0.0)`
        );
      }
    }

    const querySetup = [
      'def _spq_query_setup(length_tolerance: float, area_tolerance: float) -> "list[Callable[[JsonObject, float, float], JsonObject]]":',
      ...setup,
      ...matcherFunctions,
      `    return [${matchers.join(", ")}]`,
    ].join("\n");
    const expectedChecks = Object.entries(plan.expected).map(
      ([key, expected]) =>
        `_spq_compare_number(${JSON.stringify(key)}, counts[${JSON.stringify(key)}], ${JSON.stringify(expected)}, 0.0, "nativeTopology")`
    );
    const expectedChecksSetup = [
      'def _spq_expected_checks(counts: "JsonObject") -> "list[JsonObject]":',
      `    return [${expectedChecks.join(", ")}]`,
    ].join("\n");
    const data = JSON.stringify(JSON.stringify(runtimeData));
    return [
      'doc = _cad_document_cast("adsk.core.Document", globals()["__swarm_document__"])',
      "design = _cad_document_design(doc)",
      "ctx = _cad_entity_context(doc, design)",
      `_data = _cad_cast("JsonObject", json.loads(${data}))`,
      querySetup,
      expectedChecksSetup,
      "result = _sketch_profile_query(ctx, _data, _spq_query_setup, _spq_expected_checks)",
      "ctx.assert_identity()",
      "print(json.dumps(result, allow_nan=False))",
      "",
    ].join("\n");
  },
};
