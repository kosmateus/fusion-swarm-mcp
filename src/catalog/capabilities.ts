/** The registered catalog describes availability, not SDK execution evidence. */
export interface CapabilityEntry {
  readonly item: CapabilityItem;
  readonly searchText: string;
  readonly example: Readonly<Record<string, unknown>> | null;
}

export interface CapabilityItem {
  readonly id: string;
  readonly kind: "operation" | "helper";
  readonly method: string;
  readonly summary: string;
  readonly implementation: "catalog-declared" | "cad-v1-helper";
  readonly service: string;
  readonly prerequisites: {
    readonly backend: readonly string[];
    readonly sdk: string;
    readonly cloud: string;
    readonly requiredInputs: readonly string[];
    readonly build: {
      readonly contractVersion: number;
      readonly nativeCompatibility: "unknown";
    };
    readonly identity: {
      readonly documentRequired: boolean;
      readonly targetInspected: false;
      readonly pinning: "operation-specific";
    };
  };
  readonly mutation: {
    readonly readOnlyRequested: boolean | null;
    readonly readOnlyEnforced: false;
    readonly possible: "none" | "possible" | "unknown";
    readonly restoration: "not-applicable" | "operation-specific" | "unknown";
  };
  readonly evidence: {
    readonly status: "unknown";
    readonly precision: "unknown";
    readonly coverage: "unknown";
    readonly sdkProbe: "not-run";
  };
  readonly limitations: readonly string[];
}

const normalize = (value: string) =>
  value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();

const searchParts = (input: unknown) => {
  if (!input || typeof input !== "object" || Array.isArray(input))
    throw new Error("Capability search input must be an object");
  const value = input as Record<string, unknown>;
  const unknown = Object.keys(value).filter(
    (key) => !["query", "limit", "offset"].includes(key)
  );
  if (unknown.length)
    throw new Error("Unknown capability search inputs: " + unknown.join(", "));
  const query = Object.hasOwn(value, "query") ? value["query"] : "";
  if (
    typeof query !== "string" ||
    Array.from(query).length > 256 ||
    // eslint-disable-next-line no-control-regex -- Preserve printable-query validation.
    /[\x00-\x1f\x7f-\x9f]/u.test(query)
  )
    throw new Error("Capability query must be up to 256 printable characters");
  const limit = Object.hasOwn(value, "limit") ? value["limit"] : 50;
  const offset = Object.hasOwn(value, "offset") ? value["offset"] : 0;
  if (
    typeof limit !== "number" ||
    !Number.isSafeInteger(limit) ||
    limit < 1 ||
    limit > 100
  )
    throw new Error("Capability limit must be an integer from 1 to 100");
  if (
    typeof offset !== "number" ||
    !Number.isSafeInteger(offset) ||
    offset < 0 ||
    offset > 1_000_000
  )
    throw new Error("Capability offset must be a nonnegative safe integer");
  const normalizedQuery = query.trim();
  return {
    query: normalizedQuery,
    tokens: normalize(normalizedQuery).match(/[\p{L}\p{N}]+/gu) ?? [],
    limit,
    offset,
  };
};

/** Pure search over declaration metadata; no execution or probe port exists. */
export const inspectCapabilities = (
  entries: readonly CapabilityEntry[],
  input: unknown
) => {
  const { query, tokens, limit, offset } = searchParts(input);
  const ranked = entries
    .map((entry) => {
      const text = normalize(entry.searchText);
      const score = tokens.reduce(
        (sum, token) => sum + (text.includes(token) ? 1 : 0),
        0
      );
      return { ...entry, score };
    })
    .filter((entry) => !query || entry.score > 0)
    .sort(
      (left, right) =>
        right.score - left.score ||
        (left.item.id < right.item.id
          ? -1
          : left.item.id > right.item.id
            ? 1
            : 0)
    );
  const page = ranked.slice(offset, offset + limit);
  return {
    success: true,
    status: "pass" as const,
    schemaVersion: 1 as const,
    source: "catalog+cad-v1" as const,
    query: query || null,
    totalMatches: ranked.length,
    offset,
    limit,
    nextOffset:
      offset + page.length < ranked.length ? offset + page.length : null,
    items: page.map(({ item }) => item),
    cookbook: page.flatMap(({ item, example }) =>
      item.kind === "operation" && example
        ? [
            {
              capabilityId: item.id,
              method: item.method,
              title: item.summary,
              example,
            },
          ]
        : []
    ),
    boundaries: {
      inventoryCoverage: "exact-registered-catalog-and-public-helper-index",
      modelValidation: "not-performed",
      nativeSdkProbe:
        "not-run; separate explicit broker SDK probe port required",
    },
  };
};
