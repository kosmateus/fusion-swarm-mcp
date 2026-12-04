import type { DocumentPin, JsonValue } from "../../contracts";

export type CadAliasSnapshot = Readonly<Record<string, string | null>>;

export const decodeCadAliasObservation = (
  result: JsonValue,
  document: DocumentPin,
  names: readonly string[]
): CadAliasSnapshot => {
  if (
    !record(result) ||
    typeof result["stdout"] !== "string" ||
    result["stderr"] !== "" ||
    result["returnValue"] !== null
  )
    throw new Error("Invalid alias observation execution result.");
  const decoded: JsonValue = JSON.parse(result["stdout"]) as JsonValue;
  if (
    !record(decoded) ||
    Object.keys(decoded).sort().join(",") !== "aliases,document,version" ||
    decoded["version"] !== 1 ||
    !record(decoded["document"]) ||
    Object.keys(decoded["document"]).sort().join(",") !== "creationId,name" ||
    decoded["document"]["name"] !== document.name ||
    decoded["document"]["creationId"] !== document.creationId ||
    !record(decoded["aliases"])
  )
    throw new Error(
      "Alias observation has a foreign target or invalid schema."
    );
  const aliases = decoded["aliases"];
  const keys = Object.keys(aliases).sort();
  const required = [...new Set(names)].sort();
  if (
    keys.length !== required.length ||
    keys.some((key, index) => key !== required[index]) ||
    keys.some(
      (key) => aliases[key] !== null && typeof aliases[key] !== "string"
    )
  )
    throw new Error(
      "Alias observation does not contain exactly the requested raw values."
    );
  return Object.freeze(
    Object.fromEntries(keys.map((key) => [key, aliases[key] as string | null]))
  );
};

interface ReferenceDiscovery {
  readonly missing: readonly string[];
  readonly queries: readonly JsonValue[];
}

const record = (
  value: JsonValue | undefined
): value is { readonly [key: string]: JsonValue } =>
  value !== null &&
  value !== undefined &&
  typeof value === "object" &&
  !Array.isArray(value);

const origins = new Set(["root", "XY", "XZ", "YZ", "X", "Y", "Z", "origin"]);
const truthy = (value: JsonValue | undefined): boolean =>
  Array.isArray(value)
    ? value.length > 0
    : record(value)
      ? Object.keys(value).length > 0
      : Boolean(value);

/**
 * Inspect only slots the historical resolver can visit. Alias values add
 * capabilities; they never replace the physical name candidates at execution.
 */
export const discoverCadReferenceObservations = (
  reference: JsonValue,
  snapshot: CadAliasSnapshot,
  expectedKind?: string
): ReferenceDiscovery => {
  const missing = new Set<string>();
  const queries: JsonValue[] = [];
  const visited = new Set<string>();
  const active = new Set<string>();
  const visitAlias = (name: string): void => {
    if (origins.has(name)) return;
    if (!Object.hasOwn(snapshot, name)) {
      missing.add(name);
      return;
    }
    if (active.has(name))
      throw new Error("Cyclic observed alias reference: " + name);
    if (visited.has(name)) return;
    const value = snapshot[name];
    if (value === null) {
      visited.add(name);
      return;
    }
    if (typeof value !== "string")
      throw new Error("Invalid observed alias bytes.");
    // Empty strings and malformed JSON are errors, not absence permissions.
    const target: JsonValue = JSON.parse(value) as JsonValue;
    active.add(name);
    // Canonical name resolution resolves an alias target with kind=None, then
    // checks the resulting entity against the outer required kind.
    visit(target);
    active.delete(name);
    visited.add(name);
  };
  const visit = (value: JsonValue | undefined, requiredKind?: string): void => {
    if (typeof value === "string") {
      if (value) visitAlias(value);
      return;
    }
    if (!record(value)) return;
    if (Object.hasOwn(value, "query")) {
      const query = value["query"];
      // Invalid queries are still a query capability; execution owns validation.
      queries.push(
        record(query) && requiredKind && !Object.hasOwn(query, "kind")
          ? { ...query, kind: requiredKind }
          : (query ?? null)
      );
      if (!record(query)) return;
      const scope = record(query["scope"]) ? query["scope"] : query;
      for (const key of ["component", "occurrence", "body", "feature"])
        visit(scope[key], key);
      const frame = query["frame"];
      if (record(frame))
        for (const key of ["component", "occurrence", "sketch"])
          visit(frame[key], key);
      const filters = query["filters"];
      const adjacency = record(filters) ? filters["adjacency"] : undefined;
      if (record(adjacency) && Array.isArray(adjacency["refs"])) {
        const adjacentKind =
          typeof adjacency["kind"] === "string" ? adjacency["kind"] : undefined;
        for (const ref of adjacency["refs"]) visit(ref, adjacentKind);
      }
      return;
    }
    // Scope resolution happens even for token/name/root references.
    visit(value["component"], "component");
    visit(value["occurrence"], "occurrence");
    const kind = requiredKind || value["kind"];
    const hasProfileSelection =
      kind === "profile" &&
      Object.hasOwn(value, "sketch") &&
      (!truthy(value["token"]) ||
        Object.hasOwn(value, "index") ||
        Object.hasOwn(value, "loopCount"));
    if (hasProfileSelection) {
      // A profile selector propagates its outer scope onto the sketch reference.
      const sketch = value["sketch"];
      const sketchReference =
        typeof sketch === "string"
          ? { name: sketch }
          : record(sketch)
            ? sketch
            : {};
      visit(
        {
          ...sketchReference,
          ...(Object.hasOwn(value, "component")
            ? { component: value["component"] as JsonValue }
            : {}),
          ...(Object.hasOwn(value, "occurrence")
            ? { occurrence: value["occurrence"] as JsonValue }
            : {}),
        },
        "sketch"
      );
      return;
    }
    if (truthy(value["token"])) return;
    if (typeof value["name"] === "string" && value["name"])
      visitAlias(value["name"]);
  };
  visit(reference, expectedKind);
  return { missing: [...missing].sort(), queries };
};
