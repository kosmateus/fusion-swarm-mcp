import type {
  ApplicationDocumentsDiscoveryInput,
  ApplicationDocumentsDiscoveryResult,
  DiscoveredApplicationDocument,
} from "./types";

const record = (
  value: unknown,
  keys: readonly string[]
): Record<string, unknown> => {
  if (
    value === null ||
    typeof value !== "object" ||
    Array.isArray(value) ||
    Object.keys(value).some((key) => !keys.includes(key))
  )
    throw new TypeError("Application document discovery input is invalid");
  return value as Record<string, unknown>;
};

const text = (value: unknown, name: string, maximum = 256): string => {
  if (typeof value !== "string" || !value.trim() || value.length > maximum)
    throw new TypeError(`${name} must be a bounded nonempty string`);
  return value;
};

const exactIdentity = (value: unknown, name: string): string => {
  const identity = text(value, name);
  if (/\s/.test(identity) || identity.startsWith("-"))
    throw new TypeError(`${name} must be an exact identity`);
  return identity;
};

export const decodeApplicationDocumentsDiscoveryInput = (
  input: unknown
): ApplicationDocumentsDiscoveryInput => {
  const value = record(input, ["requestId"]);
  return Object.freeze({ requestId: text(value["requestId"], "requestId") });
};

const decodeDocument = (input: unknown): DiscoveredApplicationDocument => {
  const value = record(input, ["name", "creationId", "fileId", "version"]);
  const name = text(value["name"], "document.name", 1024);
  const creationId = exactIdentity(value["creationId"], "document.creationId");
  const fileId =
    value["fileId"] === undefined
      ? undefined
      : exactIdentity(value["fileId"], "document.fileId");
  const version = value["version"];
  if (
    version !== undefined &&
    (fileId === undefined ||
      typeof version !== "number" ||
      !Number.isSafeInteger(version) ||
      version < 1)
  )
    throw new TypeError(
      "document.version requires an exact fileId and version"
    );
  return Object.freeze({
    name,
    creationId,
    ...(fileId === undefined ? {} : { fileId }),
    ...(typeof version === "number" ? { version } : {}),
  });
};

export const decodeApplicationDocumentsDiscoveryResult = (
  input: unknown,
  expectedRequestId: string
): ApplicationDocumentsDiscoveryResult => {
  const value = record(input, ["requestId", "documents"]);
  if (value["requestId"] !== expectedRequestId)
    throw new TypeError(
      "Application document discovery request identity changed"
    );
  if (!Array.isArray(value["documents"]) || value["documents"].length > 4096)
    throw new TypeError("Application document discovery result is invalid");
  return Object.freeze({
    requestId: expectedRequestId,
    documents: Object.freeze(value["documents"].map(decodeDocument)),
  });
};
