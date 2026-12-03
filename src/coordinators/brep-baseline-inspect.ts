import type { JsonValue } from "../contracts";

export interface BrepBaselineReference {
  readonly version: 1;
  readonly scope: "durable";
  readonly owner: string;
  readonly id: string;
  readonly sha256: string;
}

export interface BrepBaselineInspectionArtifact {
  readonly manifest: JsonValue;
  readonly bodyPayloads: readonly {
    readonly role: string;
    readonly bytes: number;
    readonly sha256: string;
  }[];
}

/** Reads one exact, project-owned artifact; implementations stay in composition. */
export interface BrepBaselineInspectionPort {
  read(reference: BrepBaselineReference): BrepBaselineInspectionArtifact | null;
}

const operation = "measure.baseline.inspect";
const allowedInputs = ["baseline", "workBudgetMs"] as const;
const referenceKeys = ["version", "scope", "owner", "id", "sha256"] as const;

const record = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === "object" && !Array.isArray(value);

const exactKeys = (
  value: Record<string, unknown>,
  keys: readonly string[],
  label: string
): void => {
  const actual = Object.keys(value).sort();
  const expected = [...keys].sort();
  if (actual.join(",") !== expected.join(","))
    throw new TypeError(
      `${label} fields must be exactly ${expected.join(", ")}`
    );
};

const decodeReference = (value: unknown): BrepBaselineReference => {
  if (!record(value)) throw new TypeError("baseline must be an object");
  exactKeys(value, referenceKeys, "baseline");
  if (
    value["version"] !== 1 ||
    value["scope"] !== "durable" ||
    typeof value["owner"] !== "string" ||
    !/^[a-f0-9]{64}$/.test(value["owner"]) ||
    typeof value["id"] !== "string" ||
    !/^[A-Za-z0-9_-]+$/.test(value["id"]) ||
    typeof value["sha256"] !== "string" ||
    !/^[a-f0-9]{64}$/.test(value["sha256"])
  )
    throw new TypeError(
      "baseline must be an opaque version-1 durable artifact reference"
    );
  return value as unknown as BrepBaselineReference;
};

const validateInput = (value: unknown): BrepBaselineReference => {
  if (!record(value)) throw new TypeError("CAD data must be an object");
  const missing = !Object.hasOwn(value, "baseline");
  if (missing) throw new TypeError("Missing CAD inputs: baseline");
  const unknown = Object.keys(value).filter(
    (key) => !allowedInputs.includes(key as (typeof allowedInputs)[number])
  );
  if (unknown.length)
    throw new TypeError("Unknown CAD inputs: " + unknown.join(", "));
  const budget = value["workBudgetMs"];
  // Keep the declared public bound; local disk reads remain synchronous.
  if (
    budget !== undefined &&
    (typeof budget !== "number" ||
      !Number.isSafeInteger(budget) ||
      budget < 1 ||
      budget > 300000)
  )
    throw new TypeError("workBudgetMs must be an integer from 1 to 300000");
  return decodeReference(value["baseline"]);
};

/** Inspects the declared durable reference and never dispatches CAD work. */
export const executeBrepBaselineInspection = (
  input: unknown,
  artifacts: BrepBaselineInspectionPort
): JsonValue => {
  const reference = validateInput(input);
  const stored = artifacts.read(reference);
  if (!stored)
    return {
      success: false,
      operation,
      result: { status: "missing", precision: "exact" },
    };
  return {
    success: true,
    operation,
    result: {
      status: "pass",
      precision: "exact",
      manifest: stored.manifest,
      baseline: {
        version: reference.version,
        scope: reference.scope,
        owner: reference.owner,
        id: reference.id,
        sha256: reference.sha256,
      },
      bodyPayloads: stored.bodyPayloads.map((payload) => ({
        role: payload.role,
        bytes: payload.bytes,
        sha256: payload.sha256,
      })),
      limitations: [
        "Integrity and manifest were verified offline; this does not qualify native Fusion serialization or geometry.",
      ],
    },
  };
};
