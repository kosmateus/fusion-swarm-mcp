import type { DocumentPin, ExecuteRequest } from "./types";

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
    throw new TypeError("Request contains an invalid object or unknown field");
  return value as Record<string, unknown>;
};

const text = (value: unknown, name: string, max: number): string => {
  if (typeof value !== "string" || !value.trim() || value.length > max)
    throw new TypeError(
      `${name} must be a nonempty string of at most ${max} characters`
    );
  return value;
};

export const decodeDocumentPin = (input: unknown): DocumentPin => {
  const document = record(input, ["name", "creationId", "fileId", "version"]);
  const name = text(document["name"], "document.name", 1024);
  const hasCreationId = Object.hasOwn(document, "creationId");
  const creationId = hasCreationId
    ? text(document["creationId"], "document.creationId", 256)
    : undefined;
  const hasFileId = Object.hasOwn(document, "fileId");
  const fileId = hasFileId
    ? text(document["fileId"], "document.fileId", 1024)
    : undefined;
  const hasVersion = Object.hasOwn(document, "version");
  const version = document["version"];
  if (
    creationId !== undefined &&
    (/\s/.test(creationId) || creationId.startsWith("-"))
  )
    throw new TypeError("document.creationId must be an exact identity");
  if (fileId !== undefined && (/\s/.test(fileId) || fileId.startsWith("-")))
    throw new TypeError("document.fileId must be an exact identity");
  if (creationId === undefined && fileId === undefined)
    throw new TypeError(
      "document requires an exact creationId or fileId identity pin"
    );
  if (
    hasVersion &&
    (fileId === undefined ||
      typeof version !== "number" ||
      !Number.isSafeInteger(version) ||
      version < 1)
  )
    throw new TypeError(
      "document.version requires a file pin and a positive integer"
    );
  return Object.freeze(
    creationId !== undefined
      ? {
          name,
          creationId,
          ...(fileId === undefined ? {} : { fileId }),
          ...(typeof version === "number" ? { version } : {}),
        }
      : {
          name,
          fileId: fileId!,
          ...(typeof version === "number" ? { version } : {}),
        }
  );
};

export const decodeExecuteRequest = (input: unknown): ExecuteRequest => {
  const value = record(input, [
    "requestId",
    "code",
    "document",
    "timeoutMs",
    "resultMode",
    "activateDocument",
    "documentBinding",
  ]);
  const requestId = text(value["requestId"], "requestId", 256);
  const code = text(value["code"], "code", 1_048_576);
  const pinnedDocument = decodeDocumentPin(value["document"]);
  const timeoutMs = value["timeoutMs"];
  const resultMode = value["resultMode"];
  const activateDocument = value["activateDocument"];
  const documentBinding = value["documentBinding"];
  if (
    timeoutMs !== undefined &&
    (!Number.isSafeInteger(timeoutMs) ||
      Number(timeoutMs) < 1 ||
      Number(timeoutMs) > 2_147_483_647)
  )
    throw new TypeError("timeoutMs must be a bounded positive integer");
  if (
    resultMode !== undefined &&
    resultMode !== "capture" &&
    resultMode !== "none"
  )
    throw new TypeError("resultMode must be capture or none");
  if (activateDocument !== undefined && typeof activateDocument !== "boolean")
    throw new TypeError("activateDocument must be boolean");
  if (documentBinding !== undefined) {
    if (documentBinding !== "__swarm_document__")
      throw new TypeError("documentBinding must be __swarm_document__");
    if (activateDocument !== false)
      throw new TypeError("documentBinding requires activateDocument: false");
  }
  return Object.freeze({
    requestId,
    code,
    document: pinnedDocument,
    ...(typeof timeoutMs === "number" ? { timeoutMs } : {}),
    ...(resultMode === "capture" || resultMode === "none"
      ? { resultMode }
      : {}),
    ...(typeof activateDocument === "boolean" ? { activateDocument } : {}),
    ...(documentBinding === "__swarm_document__" ? { documentBinding } : {}),
  });
};
