import type { JsonValue } from "../../contracts";
import type { CadMethodModule } from "../types";

const filename = "src/cad/methods/atomic-holder-status.py";

const object = (
  value: JsonValue,
  keys: readonly string[],
  label: string
): Record<string, JsonValue> => {
  if (
    value === null ||
    typeof value !== "object" ||
    Array.isArray(value) ||
    Object.keys(value).length !== keys.length ||
    Object.keys(value).some((key) => !keys.includes(key))
  )
    throw new TypeError(label + " contains unknown or invalid fields");
  return value as Record<string, JsonValue>;
};

const text = (value: JsonValue, label: string, maximum: number): string => {
  if (typeof value !== "string" || !value.trim() || value.length > maximum)
    throw new TypeError(label + " must be a bounded exact value");
  return value;
};

const statusArguments = (
  data: JsonValue,
  document: {
    readonly name: string;
    readonly creationId?: string;
    readonly fileId?: string;
    readonly version?: number;
  }
) => {
  const identity = object(
    data,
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
  const documentIdentity = object(
    identity["documentIdentity"]!,
    ["expected", "resolved", "assertionsOnly"],
    "atomic holder document identity"
  );
  const expected = object(
    documentIdentity["expected"]!,
    ["name", "creationId", "fileId"],
    "expected document identity"
  );
  const resolved = object(
    documentIdentity["resolved"]!,
    ["name", "creationId", "fileId"],
    "resolved document identity"
  );
  const resolvedName = text(resolved["name"]!, "resolved.name", 256);
  const expectedCreationId = expected["creationId"];
  const expectedFileId = expected["fileId"];
  const resolvedCreationId = resolved["creationId"];
  const resolvedFileId = resolved["fileId"];
  if (
    (expectedCreationId !== null && typeof expectedCreationId !== "string") ||
    (expectedFileId !== null && typeof expectedFileId !== "string") ||
    (resolvedCreationId !== null && typeof resolvedCreationId !== "string") ||
    (resolvedFileId !== null && typeof resolvedFileId !== "string") ||
    typeof documentIdentity["assertionsOnly"] !== "boolean" ||
    expected["name"] !== resolvedName ||
    (expectedCreationId !== null &&
      expectedCreationId !== resolvedCreationId) ||
    (expectedFileId !== null && expectedFileId !== resolvedFileId) ||
    document.name !== resolvedName ||
    (document.creationId ?? null) !== resolvedCreationId ||
    (document.fileId ?? null) !== resolvedFileId ||
    document.version !== undefined
  )
    throw new TypeError(
      "document pin must exactly match the resolved holder identity"
    );

  const commandId = text(identity["commandId"]!, "commandId", 64);
  const runId = text(identity["runId"]!, "runId", 256);
  const requestHash = text(identity["requestHash"]!, "requestHash", 64);
  const sessionNonce = text(identity["sessionNonce"]!, "sessionNonce", 32);
  if (
    !/^fmcad_atomic_[0-9a-f]{32}$/.test(commandId) ||
    !/^[a-f0-9]{64}$/.test(requestHash) ||
    identity["backend"] !== "addin" ||
    !/^[a-f0-9]{32}$/.test(sessionNonce)
  )
    throw new TypeError("atomic holder identity is not a pinned v1 identity");

  return {
    operation: "atomic_status",
    commandId,
    runId,
    requestHash,
    backend: "addin",
    sessionNonce,
    documentIdentity,
  };
};

const imports = [
  ["_atomic_status_re", "re"],
  ["_atomic_status_sys", "sys"],
  ["_AtomicStatusMapping", "collections.abc.Mapping"],
  ["_AtomicStatusNamedTuple", "typing.NamedTuple"],
  ["_AtomicStatusProtocol", "typing.Protocol"],
  ["_AtomicStatusTypeAlias", "typing.TypeAlias"],
  ["_AtomicStatusUnion", "typing.Union"],
  ["_atomic_status_cast", "typing.cast"],
] as const;

const protocols = [
  ["_AtomicStatusDataFile", ["id"]],
  ["_AtomicStatusDocument", ["name", "creationId", "dataFile", "isValid"]],
  ["_AtomicStatusDocuments", ["count", "item"]],
  ["_AtomicStatusDefinition", ["id", "isNative", "isValid"]],
  ["_AtomicStatusDefinitions", ["itemById"]],
  ["_AtomicStatusUi", ["activeCommand", "commandDefinitions"]],
  ["AtomicStatusApplication", ["documents", "userInterface"]],
  ["_AtomicStatusHolder", ["identity", "state", "definitionId"]],
] as const;

const dependencies: Readonly<Record<string, readonly string[]>> = {
  AtomicStatusJson: ["_AtomicStatusTypeAlias", "_AtomicStatusUnion"],
  AtomicStatusObject: ["_AtomicStatusTypeAlias", "AtomicStatusJson"],
  _AtomicStatusDataFile: ["_AtomicStatusProtocol"],
  _AtomicStatusDocument: ["_AtomicStatusProtocol", "_AtomicStatusDataFile"],
  _AtomicStatusDocuments: ["_AtomicStatusProtocol", "_AtomicStatusDocument"],
  _AtomicStatusDefinition: ["_AtomicStatusProtocol"],
  _AtomicStatusDefinitions: [
    "_AtomicStatusProtocol",
    "_AtomicStatusDefinition",
  ],
  _AtomicStatusUi: ["_AtomicStatusProtocol", "_AtomicStatusDefinitions"],
  AtomicStatusApplication: [
    "_AtomicStatusProtocol",
    "_AtomicStatusDocuments",
    "_AtomicStatusUi",
  ],
  _AtomicStatusHolder: [
    "_AtomicStatusProtocol",
    "_AtomicStatusMapping",
    "AtomicStatusJson",
  ],
  _AtomicStatusResolution: [
    "_AtomicStatusNamedTuple",
    "AtomicStatusObject",
    "AtomicStatusJson",
  ],
  _atomic_status_object: ["AtomicStatusJson", "AtomicStatusObject"],
  _atomic_status_string: ["AtomicStatusObject"],
  _atomic_status_document_identity: [
    "_AtomicStatusDocument",
    "AtomicStatusObject",
  ],
  _atomic_status_resolve: [
    "AtomicStatusApplication",
    "AtomicStatusObject",
    "_AtomicStatusResolution",
    "_atomic_status_document_identity",
  ],
  atomic_status_readonly: [
    "_atomic_status_re",
    "_atomic_status_sys",
    "_atomic_status_cast",
    "_AtomicStatusHolder",
    "AtomicStatusApplication",
    "AtomicStatusObject",
    "_atomic_status_object",
    "_atomic_status_string",
    "_atomic_status_resolve",
  ],
};

export const cadMethod: CadMethodModule = {
  operation: "atomic.holder.status",
  resultMode: "none",
  activateDocument: false,
  roots: ["atomic_status_readonly"],
  conditions: {},
  definitions: [
    ...imports.map(([symbol]) => ({
      symbol,
      sourceId: "atomic.holder.status." + symbol,
      dependencies: [],
    })),
    ...protocols.map(([symbol]) => ({
      symbol,
      sourceId: "atomic.holder.status." + symbol,
      dependencies: dependencies[symbol]!.map((dependency) => ({
        symbol: dependency,
      })),
    })),
    ...[
      "AtomicStatusJson",
      "AtomicStatusObject",
      "_AtomicStatusResolution",
      "_atomic_status_object",
      "_atomic_status_string",
      "_atomic_status_document_identity",
      "_atomic_status_resolve",
      "atomic_status_readonly",
    ].map((symbol) => ({
      symbol,
      sourceId: "atomic.holder.status." + symbol,
      dependencies: (dependencies[symbol] ?? []).map((dependency) => ({
        symbol: dependency,
      })),
    })),
  ],
  sources: [
    ...imports.map(([symbol, importName]) => ({
      id: "atomic.holder.status." + symbol,
      filename,
      symbol,
      importName,
    })),
    ...protocols.map(([symbol, members]) => ({
      id: "atomic.holder.status." + symbol,
      filename,
      symbol,
      members: [...members],
    })),
    ...[
      "AtomicStatusJson",
      "AtomicStatusObject",
      "_AtomicStatusResolution",
      "_atomic_status_object",
      "_atomic_status_string",
      "_atomic_status_document_identity",
      "_atomic_status_resolve",
      "atomic_status_readonly",
    ].map((symbol) => ({
      id: "atomic.holder.status." + symbol,
      filename,
      symbol,
    })),
  ],
  buildWrapper: ({ data, document }) => {
    const args = statusArguments(data, document);
    return [
      "import adsk.core",
      "import json",
      `print(json.dumps(atomic_status_readonly(_atomic_status_cast(AtomicStatusApplication, adsk.core.Application.get()), _atomic_status_cast(AtomicStatusObject, json.loads(${JSON.stringify(JSON.stringify(args))}))), allow_nan=False))`,
      "",
    ].join("\n");
  },
};
