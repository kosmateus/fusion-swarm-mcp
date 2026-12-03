import type { DocumentPin, JsonValue } from "../contracts";
import { decodeDocumentPin } from "../contracts/execute-request";

export interface AtomicHolderDocumentIdentityPart {
  readonly name: string;
  readonly creationId: string | null;
  readonly fileId: string | null;
}

export interface AtomicHolderDocumentIdentity {
  readonly expected: AtomicHolderDocumentIdentityPart;
  readonly resolved: AtomicHolderDocumentIdentityPart;
  readonly assertionsOnly: boolean;
}

export interface AtomicHolderIdentity {
  readonly commandId: string;
  readonly runId: string;
  readonly requestHash: string;
  readonly backend: "addin";
  readonly sessionNonce: string;
  readonly documentIdentity: AtomicHolderDocumentIdentity;
}

export interface AtomicHolderStatusRequest {
  readonly requestId: string;
  readonly document: DocumentPin;
  readonly identity: AtomicHolderIdentity;
}

interface AtomicHolderStatusBase {
  readonly requestId: string;
  readonly document: DocumentPin;
}

interface AtomicHolderStatusEvidence {
  readonly sourceHash: string;
  readonly nativePayloadHash: string;
  readonly nativeRpcHash?: string;
}

export type AtomicHolderStatusResult =
  | (AtomicHolderStatusBase &
      AtomicHolderStatusEvidence & {
        readonly status: "observed" | "unavailable" | "identity_mismatch";
        readonly observation: JsonValue;
      })
  | (AtomicHolderStatusBase &
      Partial<AtomicHolderStatusEvidence> & {
        readonly status: "blocked" | "unknown";
        readonly reason: string;
        readonly observation?: JsonValue;
      });

export interface AtomicHolderStatusPort {
  /** Reads one pinned holder through a stable child request; it never replays. */
  read(input: unknown): Promise<AtomicHolderStatusResult>;
}

const exactObject = (
  value: unknown,
  keys: readonly string[],
  label: string
): Record<string, unknown> => {
  if (
    value === null ||
    typeof value !== "object" ||
    Array.isArray(value) ||
    Object.getPrototypeOf(value) !== Object.prototype ||
    Object.keys(value).length !== keys.length ||
    Object.keys(value).some((key) => !keys.includes(key))
  )
    throw new TypeError(label + " contains unknown or invalid fields");
  return value as Record<string, unknown>;
};

const text = (value: unknown, label: string, maximum: number): string => {
  if (typeof value !== "string" || !value.trim() || value.length > maximum)
    throw new TypeError(label + " must be a bounded exact value");
  return value;
};

const identityPart = (
  value: unknown,
  label: string
): AtomicHolderDocumentIdentityPart => {
  const input = exactObject(value, ["name", "creationId", "fileId"], label);
  const identityValue = (item: unknown, key: string): string | null => {
    if (item === null) return null;
    const result = text(item, label + "." + key, 256);
    if (/\s/.test(result) || result.startsWith("-"))
      throw new TypeError(label + "." + key + " must be an exact identity");
    return result;
  };
  return Object.freeze({
    name: text(input["name"], label + ".name", 256),
    creationId: identityValue(input["creationId"], "creationId"),
    fileId: identityValue(input["fileId"], "fileId"),
  });
};

export const decodeAtomicHolderStatusRequest = (
  value: unknown
): AtomicHolderStatusRequest => {
  const input = exactObject(
    value,
    ["requestId", "document", "identity"],
    "atomic holder status input"
  );
  const requestId = text(input["requestId"], "requestId", 256);
  if (!/^[A-Za-z0-9_-]+$/.test(requestId))
    throw new TypeError(
      "requestId must use letters, digits, underscores or hyphens"
    );

  const document = decodeDocumentPin(input["document"]);
  if (document.version !== undefined)
    throw new TypeError("atomic holder status cannot pin a file version");

  const rawIdentity = exactObject(
    input["identity"],
    [
      "commandId",
      "runId",
      "requestHash",
      "backend",
      "sessionNonce",
      "documentIdentity",
    ],
    "atomic holder identity"
  );
  const documentIdentity = exactObject(
    rawIdentity["documentIdentity"],
    ["expected", "resolved", "assertionsOnly"],
    "atomic holder document identity"
  );
  const expected = identityPart(
    documentIdentity["expected"],
    "documentIdentity.expected"
  );
  const resolved = identityPart(
    documentIdentity["resolved"],
    "documentIdentity.resolved"
  );
  if (
    typeof documentIdentity["assertionsOnly"] !== "boolean" ||
    expected.name !== resolved.name ||
    (expected.creationId !== null &&
      expected.creationId !== resolved.creationId) ||
    (expected.fileId !== null && expected.fileId !== resolved.fileId)
  )
    throw new TypeError(
      "atomic holder expected and resolved document identities differ"
    );
  if (
    document.name !== resolved.name ||
    (document.creationId ?? null) !== resolved.creationId ||
    (document.fileId ?? null) !== resolved.fileId
  )
    throw new TypeError(
      "document pin must exactly match the resolved holder document"
    );

  const commandId = text(rawIdentity["commandId"], "commandId", 64);
  const runId = text(rawIdentity["runId"], "runId", 256);
  const requestHash = text(rawIdentity["requestHash"], "requestHash", 64);
  const sessionNonce = text(rawIdentity["sessionNonce"], "sessionNonce", 32);
  if (
    !/^fmcad_atomic_[0-9a-f]{32}$/.test(commandId) ||
    !/^[a-f0-9]{64}$/.test(requestHash) ||
    rawIdentity["backend"] !== "addin" ||
    !/^[a-f0-9]{32}$/.test(sessionNonce)
  )
    throw new TypeError("atomic holder identity is not a pinned v1 identity");

  return Object.freeze({
    requestId,
    document,
    identity: Object.freeze({
      commandId,
      runId,
      requestHash,
      backend: "addin",
      sessionNonce,
      documentIdentity: Object.freeze({
        expected,
        resolved,
        assertionsOnly: documentIdentity["assertionsOnly"],
      }),
    }),
  });
};
