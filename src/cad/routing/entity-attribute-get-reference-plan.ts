type Data = Record<string, unknown>;

export type EntityAttributeGetReferencePlan = "root" | "basic" | "query";

const record = (value: unknown): value is Data =>
  value !== null && typeof value === "object" && !Array.isArray(value);

const truthy = (value: unknown): boolean =>
  Array.isArray(value)
    ? value.length > 0
    : record(value)
      ? Object.keys(value).length > 0
      : Boolean(value);

const originNames = new Set(["XY", "XZ", "YZ", "X", "Y", "Z", "origin"]);

const basicName = (value: unknown): boolean =>
  value === "root" || (typeof value === "string" && originNames.has(value));

const reservedRoot = (value: unknown): boolean =>
  value === "root" ||
  (record(value) &&
    value["name"] === "root" &&
    Object.keys(value).every((key) => ["name", "kind"].includes(key)) &&
    (value["kind"] === undefined || value["kind"] === "component"));

const queries = (reference: unknown, result: Data[]): void => {
  if (!record(reference)) return;
  if ("query" in reference) {
    const query = record(reference["query"]) ? reference["query"] : {};
    result.push(query);
    const scope = record(query["scope"]) ? query["scope"] : query;
    for (const key of ["component", "occurrence", "body", "feature"])
      queries(scope[key], result);
    if (record(query["frame"]))
      for (const key of ["component", "occurrence", "sketch"])
        queries(query["frame"][key], result);
    const filters = record(query["filters"]) ? query["filters"] : {};
    const adjacency = record(filters["adjacency"]) ? filters["adjacency"] : {};
    if (Array.isArray(adjacency["refs"]))
      for (const item of adjacency["refs"]) queries(item, result);
  } else {
    queries(reference["component"], result);
    queries(reference["occurrence"], result);
    if (reference["kind"] === "profile" || reference["kind"] == null)
      queries(reference["sketch"], result);
  }
};

type Callback = "root" | "query" | "name" | "basic" | "invalid";

const callback = (reference: unknown, hasQuery: boolean): Callback => {
  if (!record(reference) && typeof reference !== "string") return "invalid";
  if (reservedRoot(reference)) return "root";
  if (typeof reference === "string")
    return truthy(reference) && !basicName(reference) ? "name" : "basic";
  if (hasQuery) return "query";
  if (truthy(reference["token"])) return "basic";
  return truthy(reference["name"]) && !basicName(reference["name"])
    ? "name"
    : "basic";
};

const nestedReferences = (reference: Data): unknown[] => [
  reference["component"],
  reference["occurrence"],
  ...(reference["kind"] === "profile" || reference["kind"] == null
    ? [reference["sketch"]]
    : []),
];

const requiresQuery = (reference: unknown): boolean => {
  const foundQueries: Data[] = [];
  queries(reference, foundQueries);
  const route = callback(reference, foundQueries.length > 0);
  if (route === "query" || route === "name") return true;
  if (!record(reference) || reservedRoot(reference)) return false;
  return nestedReferences(reference).some(requiresQuery);
};

/**
 * Select a source plan from reference slots only. Without observed alias bytes,
 * non-root names stay query-capable because a stored fmcad.aliases value can
 * recursively contain a query reference.
 */
export const entityAttributeGetReferencePlan = (
  reference: unknown
): EntityAttributeGetReferencePlan => {
  const foundQueries: Data[] = [];
  queries(reference, foundQueries);
  if (callback(reference, foundQueries.length > 0) === "root") return "root";
  return requiresQuery(reference) ? "query" : "basic";
};
