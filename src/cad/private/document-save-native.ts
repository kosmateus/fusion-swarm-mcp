import type { CadMethodBuildInput, CadMethodModule } from "../types";
import type { DocumentPin } from "../../contracts";

const filename = "src/cad/private/document-save-native.py";

interface SaveNativeInput {
  readonly requestId: string;
  readonly operationId: string;
  readonly projectId: string;
  readonly fileId: string;
  readonly creationId: string;
  readonly version: number;
  readonly description: string;
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  value !== null &&
  typeof value === "object" &&
  !Array.isArray(value) &&
  Object.getPrototypeOf(value) === Object.prototype;

const exactText = (value: unknown, label: string, identity = false): string => {
  if (
    typeof value !== "string" ||
    !value.trim() ||
    (identity && (/\s/.test(value) || value.startsWith("-")))
  )
    throw new Error(label + " must be a nonempty exact value");
  return value;
};

const readInput = (
  value: CadMethodBuildInput["data"],
  document: DocumentPin
): SaveNativeInput => {
  if (!isObject(value))
    throw new Error("document.save_native data must be an object");
  const keys = [
    "requestId",
    "operationId",
    "projectId",
    "fileId",
    "creationId",
    "version",
    "description",
  ];
  if (
    Object.keys(value).some((key) => !keys.includes(key)) ||
    keys.some((key) => !Object.hasOwn(value, key))
  )
    throw new Error("document.save_native requires its exact internal fields");
  const requestId = exactText(value["requestId"], "requestId");
  const operationId = exactText(value["operationId"], "operationId");
  if (
    !/^[A-Za-z0-9_-]{1,128}$/.test(requestId) ||
    !/^[A-Za-z0-9_-]{1,128}$/.test(operationId)
  )
    throw new Error("save request and operation IDs must be stable identities");
  const projectId = exactText(value["projectId"], "projectId", true);
  const fileId = exactText(value["fileId"], "fileId", true);
  const creationId = exactText(value["creationId"], "creationId", true);
  const version = value["version"];
  const description = value["description"];
  if (typeof description !== "string")
    throw new Error("description must be a string");
  if (!Number.isSafeInteger(version) || Number(version) < 1)
    throw new Error("version must be a positive safe integer");
  if (
    document.creationId !== creationId ||
    document.fileId !== fileId ||
    document.version !== version
  )
    throw new Error("document.save_native target differs from its exact pin");
  return {
    requestId,
    operationId,
    projectId,
    fileId,
    creationId,
    version: Number(version),
    description,
  };
};

const validate = (input: CadMethodBuildInput): SaveNativeInput =>
  readInput(input.data, input.document);

export const cadMethod: CadMethodModule = {
  operation: "document.save_native",
  resultMode: "none",
  activateDocument: false,
  documentBinding: "__swarm_document__",
  roots: ["_document_save_native"],
  conditions: {},
  definitions: [
    {
      symbol: "_document_save_blocked",
      sourceId: "document.save.native.blocked",
      dependencies: [],
    },
    {
      symbol: "_document_save_native",
      sourceId: "document.save.native.handler",
      dependencies: [{ symbol: "_document_save_blocked" }, { symbol: "adsk" }],
    },
    {
      symbol: "adsk",
      sourceId: "document.save.native.adsk",
      dependencies: [],
    },
  ],
  sources: [
    {
      id: "document.save.native.blocked",
      filename,
      symbol: "_document_save_blocked",
    },
    {
      id: "document.save.native.handler",
      filename,
      symbol: "_document_save_native",
    },
    {
      id: "document.save.native.adsk",
      filename,
      symbol: "adsk",
      importName: "adsk.core",
    },
  ],
  typeCheckSources: [
    {
      id: "document.save.native.type-checking",
      filename,
      symbol: "_DOCUMENT_SAVE_TYPE_CHECKING",
      importName: "typing.TYPE_CHECKING",
      typeOnly: true,
    },
    {
      id: "document.save.native.protocol",
      filename,
      symbol: "_DOCUMENT_SAVE_PROTOCOL",
      importName: "typing.Protocol",
      typeOnly: true,
    },
    ...[
      ["_DocumentSaveProject", "_DOCUMENT_SAVE_TYPE_CHECKING"],
      ["_DocumentSaveDataFile", "_DOCUMENT_SAVE_TYPE_CHECKING"],
      ["_DocumentSaveDocument", "_DOCUMENT_SAVE_TYPE_CHECKING"],
      ["_DocumentSaveUserInterface", "_DOCUMENT_SAVE_TYPE_CHECKING"],
      ["_DocumentSaveApplication", "_DOCUMENT_SAVE_TYPE_CHECKING"],
      ["__swarm_document__", "_DOCUMENT_SAVE_TYPE_CHECKING"],
    ].map(([symbol, guard]) => ({
      id: "document.save.native.type." + symbol,
      filename,
      symbol: symbol!,
      guard: guard!,
      typeOnly: true,
    })),
  ],
  buildWrapper: (input) => {
    const request = validate(input);
    return [
      "import json",
      "def _document_save_execute() -> None:",
      "    app = adsk.core.Application.get()",
      "    doc = __swarm_document__",
      `    request: dict[str, str | int] = ${JSON.stringify(request)}`,
      "    print(json.dumps(_document_save_native(app, doc, request), allow_nan=False))",
      "_document_save_execute()",
      "",
    ].join("\n");
  },
};
