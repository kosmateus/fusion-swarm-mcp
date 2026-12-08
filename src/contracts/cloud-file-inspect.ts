import type { CloudFileInspectInput } from "./types";

const fields = ["latest", "parents", "children"] as const;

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
    throw new TypeError("cloud.file.inspect contains an invalid object");
  return value as Record<string, unknown>;
};

const hasControlCharacter = (value: string): boolean =>
  [...value].some((character) => {
    const code = character.codePointAt(0) ?? 0;
    return code < 32 || (code >= 127 && code <= 159);
  });

const text = (value: unknown, name: string, maximum: number): string => {
  if (
    typeof value !== "string" ||
    !value.trim() ||
    value.length > maximum ||
    hasControlCharacter(value)
  )
    throw new TypeError(`${name} must be a bounded printable string`);
  return value;
};

const exactIdentity = (
  value: unknown,
  name: string,
  maximum: number
): string => {
  const identity = text(value, name, maximum);
  if (/\s/u.test(identity) || identity.startsWith("-"))
    throw new TypeError(`${name} must be an exact identity`);
  return identity;
};

export const decodeCloudFileInspectInput = (
  input: unknown
): CloudFileInspectInput => {
  const value = record(input, [
    "requestId",
    "fileId",
    "projectId",
    "version",
    "fields",
    "maxReferences",
  ]);
  const requestId = text(value["requestId"], "requestId", 256);
  if (!/^[\x21-\x7e]+$/u.test(requestId))
    throw new TypeError("requestId must be printable ASCII");
  const fileId = exactIdentity(value["fileId"], "fileId", 1024);
  const projectId = exactIdentity(value["projectId"], "projectId", 1024);
  const version = value["version"];
  if (
    version !== undefined &&
    (typeof version !== "number" ||
      !Number.isSafeInteger(version) ||
      version < 1)
  )
    throw new TypeError("version must be a positive integer");
  const requestedFields = value["fields"] === undefined ? [] : value["fields"];
  if (
    !Array.isArray(requestedFields) ||
    requestedFields.some(
      (field) =>
        typeof field !== "string" ||
        !(fields as readonly string[]).includes(field)
    ) ||
    new Set(requestedFields).size !== requestedFields.length
  )
    throw new TypeError(
      "fields must contain unique latest, parents or children entries"
    );
  const selectedFields = fields.filter((field) =>
    requestedFields.includes(field)
  );
  const maxReferences =
    value["maxReferences"] === undefined ? 256 : value["maxReferences"];
  if (
    typeof maxReferences !== "number" ||
    !Number.isSafeInteger(maxReferences) ||
    maxReferences < 1 ||
    maxReferences > 10_000
  )
    throw new TypeError("maxReferences must be an integer from 1 to 10000");
  return Object.freeze({
    requestId,
    fileId,
    projectId,
    ...(typeof version === "number" ? { version } : {}),
    fields: Object.freeze(selectedFields),
    maxReferences,
  });
};
