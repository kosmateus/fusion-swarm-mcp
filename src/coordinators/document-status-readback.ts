import type { DocumentPin } from "../contracts";

type ExactSavedDocumentPin = DocumentPin & {
  readonly creationId: string;
  readonly fileId: string;
};

/**
 * Exact saved-file child contract: Native requires name/CID, fileId binds the
 * saved artifact, and projectId verifies its current project. This does not
 * narrow the generic CoordinatorRequest envelope.
 */
export interface DocumentStatusReadbackRequest {
  readonly requestId: string;
  readonly document: ExactSavedDocumentPin;
  readonly projectId: string;
}

export interface DocumentStatusSnapshot {
  readonly creationId: string;
  readonly fileId: string;
  readonly projectId: string;
  /** Observed current version; compare with the handoff baseline, do not pin it. */
  readonly version: number | null;
  readonly saved: boolean;
  readonly modified: boolean;
  readonly isComplete: boolean | null;
}

export type DocumentStatusReadbackResult =
  | {
      readonly status: "read";
      readonly requestId: string;
      readonly document: ExactSavedDocumentPin;
      readonly sourceHash: string;
      readonly nativePayloadHash: string;
      readonly nativeRpcHash: string;
      readonly snapshot: DocumentStatusSnapshot;
    }
  | {
      readonly status: "blocked";
      readonly requestId: string;
      readonly document: ExactSavedDocumentPin;
      readonly reason: string;
    }
  | {
      readonly status: "unknown";
      readonly requestId: string;
      readonly document: ExactSavedDocumentPin;
      readonly reason: string;
      readonly sourceHash?: string;
      readonly nativePayloadHash?: string;
      readonly nativeRpcHash?: string;
    };

export interface DocumentStatusReadbackPort {
  read(
    input: unknown,
    timeoutMs?: number
  ): Promise<DocumentStatusReadbackResult>;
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
    Object.keys(value).some((key) => !keys.includes(key))
  )
    throw new TypeError(label + " contains unknown or invalid fields");
  return value as Record<string, unknown>;
};

const text = (
  value: unknown,
  label: string,
  maxLength: number,
  identity = false
): string => {
  if (
    typeof value !== "string" ||
    !value.trim() ||
    value.length > maxLength ||
    (identity && (/\s/.test(value) || value.startsWith("-")))
  )
    throw new TypeError(label + " must be a bounded exact value");
  return value;
};

export const decodeDocumentStatusReadbackRequest = (
  value: unknown
): DocumentStatusReadbackRequest => {
  const input = exactObject(
    value,
    ["requestId", "document", "projectId"],
    "document.status.readback input"
  );
  const document = exactObject(
    input["document"],
    ["name", "creationId", "fileId"],
    "document.status.readback document"
  );
  const requestId = text(input["requestId"], "requestId", 128);
  if (!/^[A-Za-z0-9_-]+$/.test(requestId))
    throw new TypeError(
      "requestId must use letters, digits, underscores or hyphens"
    );
  const name = text(document["name"], "document.name", 1024);
  const creationId = text(
    document["creationId"],
    "document.creationId",
    256,
    true
  );
  const fileId = text(document["fileId"], "document.fileId", 1024, true);
  const projectId = text(input["projectId"], "projectId", 1024, true);
  return Object.freeze({
    requestId,
    document: Object.freeze({ name, creationId, fileId }),
    projectId,
  });
};
