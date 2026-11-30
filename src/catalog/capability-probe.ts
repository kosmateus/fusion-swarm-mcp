import type { CapabilityEntry } from "./capabilities";

export interface CapabilityProbeInvocation {
  readonly data: { readonly capabilityId: string };
  readonly doc: string;
  readonly docId?: string;
  readonly docFileId?: string;
}

export interface CapabilityProbeRequest {
  readonly capabilityId: string;
  readonly backend: "addin";
  readonly document: Readonly<{
    name: string;
    docId?: string;
    docFileId?: string;
  }>;
}

export interface CapabilityProbeEvidence {
  readonly capabilityId: string;
  readonly status: "partial" | "unsupported" | "blocked" | "stale" | "unknown";
  readonly precision: "unknown";
  readonly coverage: "partial" | "unsupported" | "unknown";
  readonly build: string | null;
  readonly identity: "verified" | "mismatch" | "unknown";
  readonly mutation: "none" | "unknown";
  readonly restoration: "not_applicable" | "unknown";
  readonly limitations: readonly string[];
  readonly backend: "addin";
  readonly documentIdentity: CapabilityProbeRequest["document"];
  readonly source: "broker-sdk-probe";
  readonly requestId?: string;
  readonly sourceHash?: string;
}

/** The composition root supplies the only SDK observation path: the broker. */
export interface BrokerSdkProbePort {
  readonly boundary: "fusion-swarm-mcp-broker";
  readonly kind: "sdk-probe";
  probe(request: CapabilityProbeRequest): Promise<CapabilityProbeEvidence>;
}

export type CapabilityProbePortFactory = (
  invocation: CapabilityProbeInvocation
) => BrokerSdkProbePort;

const record = (value: unknown): value is Record<string, unknown> =>
  value !== null && typeof value === "object" && !Array.isArray(value);

const exactIdentity = (value: unknown, maximum: number): value is string =>
  typeof value === "string" &&
  value.length > 0 &&
  value.length <= maximum &&
  // eslint-disable-next-line no-control-regex -- Identity pins cannot contain controls or whitespace.
  !/[\x00-\x20\x7f]/u.test(value) &&
  !value.startsWith("-");

const documentName = (value: unknown): value is string =>
  typeof value === "string" &&
  value.trim().length > 0 &&
  value.length <= 1024 &&
  // eslint-disable-next-line no-control-regex -- Document names must be printable.
  !/[\x00-\x1f\x7f-\x9f]/u.test(value);

export const decodeCapabilityProbeInvocation = (
  input: unknown
): CapabilityProbeInvocation => {
  if (!record(input))
    throw new Error("Capability invocation must be an object");
  if (
    Object.keys(input).some(
      (key) => !["data", "doc", "docId", "docFileId"].includes(key)
    )
  )
    throw new Error("Unknown capability probe invocation fields");
  if (!record(input["data"]))
    throw new Error("Capability probe requires a data object");
  const data = input["data"];
  if (
    Object.keys(data).some((key) => key !== "capabilityId") ||
    typeof data["capabilityId"] !== "string" ||
    !/^[a-z][a-z0-9_.-]{0,127}$/u.test(data["capabilityId"])
  )
    throw new Error("Capability probe requires a valid capabilityId");
  if (!documentName(input["doc"]))
    throw new Error("Capability probe requires a document name");
  const hasDocId = Object.hasOwn(input, "docId");
  const hasDocFileId = Object.hasOwn(input, "docFileId");
  if (
    (!hasDocId && !hasDocFileId) ||
    (hasDocId && !exactIdentity(input["docId"], 256)) ||
    (hasDocFileId && !exactIdentity(input["docFileId"], 1024))
  )
    throw new Error(
      "Capability probe requires an exact pinned document identity"
    );
  return Object.freeze({
    data: Object.freeze({ capabilityId: data["capabilityId"] }),
    doc: input["doc"],
    ...(hasDocId ? { docId: input["docId"] as string } : {}),
    ...(hasDocFileId ? { docFileId: input["docFileId"] as string } : {}),
  });
};

const identityFor = (invocation: CapabilityProbeInvocation) => ({
  name: invocation.doc,
  ...(invocation.docId === undefined ? {} : { docId: invocation.docId }),
  ...(invocation.docFileId === undefined
    ? {}
    : { docFileId: invocation.docFileId }),
});

const evidenceMatches = (
  value: unknown,
  request: CapabilityProbeRequest
): value is CapabilityProbeEvidence => {
  if (!record(value)) return false;
  const identity = value["documentIdentity"];
  const expectedIdentity = request.document;
  if (!record(identity)) return false;
  const expectedKeys = ["name", "docId", "docFileId"].filter(
    (key) =>
      expectedIdentity[key as keyof typeof expectedIdentity] !== undefined
  );
  if (
    Object.keys(identity).some((key) => !expectedKeys.includes(key)) ||
    expectedKeys.some(
      (key) =>
        identity[key] !== expectedIdentity[key as keyof typeof expectedIdentity]
    )
  )
    return false;
  return (
    value["capabilityId"] === request.capabilityId &&
    value["backend"] === request.backend &&
    value["source"] === "broker-sdk-probe" &&
    value["precision"] === "unknown" &&
    ["partial", "unsupported", "blocked", "stale", "unknown"].includes(
      String(value["status"])
    ) &&
    ["partial", "unsupported", "unknown"].includes(String(value["coverage"])) &&
    ["verified", "mismatch", "unknown"].includes(String(value["identity"])) &&
    ["none", "unknown"].includes(String(value["mutation"])) &&
    ["not_applicable", "unknown"].includes(String(value["restoration"])) &&
    Array.isArray(value["limitations"]) &&
    value["limitations"].every((item) => typeof item === "string") &&
    (value["build"] === null ||
      (typeof value["build"] === "string" && value["build"].length > 0)) &&
    (value["requestId"] === undefined ||
      (typeof value["requestId"] === "string" &&
        value["requestId"].length > 0)) &&
    (value["sourceHash"] === undefined ||
      (typeof value["sourceHash"] === "string" &&
        /^[a-f0-9]{64}$/u.test(value["sourceHash"])))
  );
};

/** Offline discovery stays distinct: only this explicit route invokes the port. */
export const executeCapabilityProbe = async (
  entries: readonly CapabilityEntry[],
  input: unknown,
  createPort?: CapabilityProbePortFactory
) => {
  const invocation = decodeCapabilityProbeInvocation(input);
  const capabilityId = invocation.data.capabilityId;
  const base = {
    operation: "capabilities.probe" as const,
    success: false as const,
  };
  const entry = entries.find(({ item }) => item.id === capabilityId);
  if (!entry)
    return {
      ...base,
      status: "missing" as const,
      result: { capabilityId, reason: "notRegistered" as const },
    };
  if (entry.item.prerequisites.sdk === "none")
    return {
      ...base,
      status: "unsupported" as const,
      result: { capabilityId, reason: "sdkNotRequired" as const },
    };
  if (!createPort)
    throw new Error(
      "Capability probe requires an explicit broker SDK probe port"
    );
  const request: CapabilityProbeRequest = {
    capabilityId,
    backend: "addin",
    document: identityFor(invocation),
  };
  const port = createPort(invocation);
  if (
    !port ||
    port.boundary !== "fusion-swarm-mcp-broker" ||
    port.kind !== "sdk-probe" ||
    typeof port.probe !== "function"
  )
    throw new Error(
      "Capability probe requires an explicit broker SDK probe port"
    );
  const result = await port.probe(request);
  if (!evidenceMatches(result, request))
    throw new Error("Broker SDK probe returned invalid or mismatched evidence");
  return { ...base, status: result.status, result };
};
