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

export interface CadReferenceObservation {
  readonly reference: JsonValue;
  readonly expectedKind?: string;
  readonly parentIndex?: number;
}

export interface CadReferenceGraph {
  readonly missing: readonly string[];
  readonly queries: readonly JsonValue[];
  readonly references: readonly CadReferenceObservation[];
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
const discoverCadReferenceGraphInternal = (
  reference: JsonValue,
  snapshot: CadAliasSnapshot,
  expectedKind?: string
): CadReferenceGraph => {
  const missing = new Set<string>();
  const queries: JsonValue[] = [];
  const references: CadReferenceObservation[] = [];
  const visited = new Set<string>();
  const active = new Set<string>();
  const visitAlias = (name: string, parentIndex: number): void => {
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
    visit(target, undefined, parentIndex);
    active.delete(name);
    visited.add(name);
  };
  const visit = (
    value: JsonValue | undefined,
    requiredKind?: string,
    parentIndex?: number
  ): void => {
    if (typeof value === "string") {
      const currentIndex = references.length;
      references.push({
        reference: value,
        ...(requiredKind === undefined ? {} : { expectedKind: requiredKind }),
        ...(parentIndex === undefined ? {} : { parentIndex }),
      });
      if (value) visitAlias(value, currentIndex);
      return;
    }
    if (!record(value)) return;
    const currentIndex = references.length;
    references.push({
      reference: value,
      ...(requiredKind === undefined ? {} : { expectedKind: requiredKind }),
      ...(parentIndex === undefined ? {} : { parentIndex }),
    });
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
        visit(scope[key], key, currentIndex);
      const frame = query["frame"];
      if (record(frame))
        for (const key of ["component", "occurrence", "sketch"])
          visit(frame[key], key, currentIndex);
      const filters = query["filters"];
      const adjacency = record(filters) ? filters["adjacency"] : undefined;
      if (record(adjacency) && Array.isArray(adjacency["refs"])) {
        const adjacentKind =
          typeof adjacency["kind"] === "string" ? adjacency["kind"] : undefined;
        for (const ref of adjacency["refs"])
          visit(ref, adjacentKind, currentIndex);
      }
      return;
    }
    if (
      truthy(requiredKind) &&
      truthy(value["kind"]) &&
      requiredKind !== value["kind"]
    )
      return;
    // Scope resolution happens even for token/name/root references.
    visit(value["component"], "component", currentIndex);
    visit(value["occurrence"], "occurrence", currentIndex);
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
        "sketch",
        currentIndex
      );
      return;
    }
    if (truthy(value["token"])) return;
    if (typeof value["name"] === "string" && value["name"])
      visitAlias(value["name"], currentIndex);
  };
  if (Array.isArray(reference)) {
    for (const root of reference) visit(root, expectedKind);
  } else {
    visit(reference, expectedKind);
  }
  return { missing: [...missing].sort(), queries, references };
};

/** A top-level array is a batch of independent resolver reference roots. */
export const discoverCadReferenceGraph = (
  reference: JsonValue,
  snapshot: CadAliasSnapshot,
  expectedKind?: string
): CadReferenceGraph => {
  return discoverCadReferenceGraphInternal(reference, snapshot, expectedKind);
};

export const discoverCadReferenceObservations = (
  reference: JsonValue,
  snapshot: CadAliasSnapshot,
  expectedKind?: string
): Omit<CadReferenceGraph, "references"> => {
  const { missing, queries } = discoverCadReferenceGraphInternal(
    reference,
    snapshot,
    expectedKind
  );
  return { missing, queries };
};
