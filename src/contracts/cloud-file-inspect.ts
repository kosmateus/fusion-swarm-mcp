import type {
  CloudFileInspectError,
  CloudFileInspectField,
  CloudFileInspectGroup,
  CloudFileInspectInput,
  CloudFileInspectResult,
  CloudFileSnapshot,
} from "./types";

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

const decodeSnapshot = (input: unknown): CloudFileSnapshot => {
  const value = record(input, [
    "fileId",
    "projectId",
    "version",
    "versionId",
    "name",
    "isComplete",
    "folderId",
  ]);
  const version = value["version"];
  if (
    typeof version !== "number" ||
    !Number.isSafeInteger(version) ||
    version < 1 ||
    typeof value["isComplete"] !== "boolean"
  )
    throw new TypeError("cloud.file.inspect snapshot is invalid");
  return Object.freeze({
    fileId: exactIdentity(value["fileId"], "fileId", 1024),
    projectId: exactIdentity(value["projectId"], "projectId", 1024),
    version,
    versionId: exactIdentity(value["versionId"], "versionId", 1024),
    name: text(value["name"], "name", 1024),
    isComplete: value["isComplete"],
    folderId: exactIdentity(value["folderId"], "folderId", 1024),
  });
};

const decodeGroupError = (
  input: unknown
): { readonly type: string; readonly message: string } => {
  const value = record(input, ["type", "message"]);
  return Object.freeze({
    type: text(value["type"], "error.type", 256),
    message: text(value["message"], "error.message", 2048),
  });
};

const decodeGroup = <T>(
  input: unknown,
  field: CloudFileInspectField,
  decodeValue: (value: unknown) => T
): CloudFileInspectGroup<T> => {
  const value = record(input, ["status", "value", "error", "truncated"]);
  if (value["status"] === "error") {
    if (
      Object.keys(value).sort().join(",") !== "error,status" ||
      !Object.hasOwn(value, "error")
    )
      throw new TypeError(`${field} error group has invalid fields`);
    return Object.freeze({
      status: "error",
      error: decodeGroupError(value["error"]),
    });
  }
  if (
    value["status"] !== "available" ||
    !Object.hasOwn(value, "value") ||
    (field === "latest" && "truncated" in value) ||
    ("truncated" in value && typeof value["truncated"] !== "boolean")
  )
    throw new TypeError(`${field} available group is invalid`);
  const truncated = value["truncated"];
  return Object.freeze({
    status: "available",
    value: decodeValue(value["value"]),
    ...(typeof truncated === "boolean" ? { truncated } : {}),
  });
};

const decodeFieldError = (input: unknown): CloudFileInspectError => {
  const value = record(input, ["field", "type", "message"]);
  const field = value["field"];
  if (
    typeof field !== "string" ||
    !(fields as readonly string[]).includes(field)
  )
    throw new TypeError("cloud.file.inspect error field is invalid");
  const error = decodeGroupError({
    type: value["type"],
    message: value["message"],
  });
  return Object.freeze({ field: field as CloudFileInspectField, ...error });
};

export const decodeCloudFileInspectResult = (
  input: unknown,
  expected: CloudFileInspectInput
): CloudFileInspectResult => {
  const allowed = [
    "fileId",
    "projectId",
    "version",
    "versionId",
    "name",
    "isComplete",
    "folderId",
    "versionSelection",
    "observedAt",
    "complete",
    "errors",
    ...expected.fields,
  ];
  const value = record(input, allowed);
  if (
    value["fileId"] !== expected.fileId ||
    value["projectId"] !== expected.projectId ||
    value["versionSelection"] !==
      (expected.version === undefined ? "observed" : "exact") ||
    typeof value["isComplete"] !== "boolean" ||
    typeof value["complete"] !== "boolean" ||
    !Array.isArray(value["errors"]) ||
    value["errors"].length > expected.fields.length
  )
    throw new TypeError(
      "cloud.file.inspect result identity or status is invalid"
    );
  const version = value["version"];
  if (
    typeof version !== "number" ||
    !Number.isSafeInteger(version) ||
    version < 1 ||
    (expected.version !== undefined && version !== expected.version)
  )
    throw new TypeError("cloud.file.inspect result version changed");
  const observedAt = text(value["observedAt"], "observedAt", 64);
  if (
    !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/u.test(
      observedAt
    ) ||
    Number.isNaN(Date.parse(observedAt))
  )
    throw new TypeError("observedAt must include an ISO 8601 timezone");
  const errors = Object.freeze(value["errors"].map(decodeFieldError));
  const errorFields = new Set(errors.map(({ field }) => field));
  if (errorFields.size !== errors.length)
    throw new TypeError("cloud.file.inspect result repeats a field error");
  const groups = {} as {
    latest?: CloudFileInspectGroup<CloudFileSnapshot>;
    parents?: CloudFileInspectGroup<readonly CloudFileSnapshot[]>;
    children?: CloudFileInspectGroup<readonly CloudFileSnapshot[]>;
  };
  let truncated = false;
  const checkGroup = <T>(
    field: CloudFileInspectField,
    group: CloudFileInspectGroup<T>
  ): void => {
    if (group.status === "error" && !errorFields.has(field))
      throw new TypeError(`${field} group error is absent from errors`);
    if (group.status === "available" && errorFields.has(field))
      throw new TypeError(`${field} errors disagree with the available group`);
    if (
      group.status === "error" &&
      !errors.some(
        (error) =>
          error.field === field &&
          error.type === group.error?.type &&
          error.message === group.error?.message
      )
    )
      throw new TypeError(`${field} error details disagree with errors`);
    if (group.status === "available" && group.truncated === true) {
      if (field === "latest" || value["complete"] !== false)
        throw new TypeError(
          `${field} truncation must make the result incomplete`
        );
      truncated = true;
    }
  };
  for (const field of expected.fields) {
    if (!Object.hasOwn(value, field))
      throw new TypeError(`cloud.file.inspect omitted requested ${field}`);
    if (field === "latest") {
      const group = decodeGroup<CloudFileSnapshot>(
        value[field],
        field,
        decodeSnapshot
      );
      checkGroup(field, group);
      if (
        group.status === "available" &&
        (!group.value ||
          group.value.fileId !== expected.fileId ||
          group.value.projectId !== expected.projectId ||
          group.value.version < version)
      )
        throw new TypeError(
          "latest snapshot does not match the target lineage"
        );
      groups.latest = group;
    } else {
      const group = decodeGroup<readonly CloudFileSnapshot[]>(
        value[field],
        field,
        (items) => {
          if (!Array.isArray(items) || items.length > expected.maxReferences)
            throw new TypeError(`${field} references are invalid`);
          return Object.freeze(items.map(decodeSnapshot));
        }
      );
      checkGroup(field, group);
      if (field === "parents") groups.parents = group;
      else groups.children = group;
    }
  }
  if (
    errors.some((error) => !expected.fields.includes(error.field)) ||
    value["complete"] !== (errors.length === 0 && !truncated)
  )
    throw new TypeError("cloud.file.inspect result errors are inconsistent");
  return Object.freeze({
    fileId: expected.fileId,
    projectId: expected.projectId,
    version,
    versionId: exactIdentity(value["versionId"], "versionId", 1024),
    name: text(value["name"], "name", 1024),
    isComplete: value["isComplete"],
    folderId: exactIdentity(value["folderId"], "folderId", 1024),
    versionSelection: expected.version === undefined ? "observed" : "exact",
    observedAt,
    complete: value["complete"],
    errors,
    ...groups,
  });
};
