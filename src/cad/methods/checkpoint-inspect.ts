import type { CadMethodModule } from "../types";
import type { JsonValue } from "../../contracts";
import {
  cadDocumentPinDefinitions,
  cadDocumentPinPlan,
  cadDocumentPinSources,
  cadDocumentPinTypingSources,
} from "./shared/document";
import {
  cadReadOnlyFileDefinitions,
  cadReadOnlyFileSources,
  cadReadOnlyFileTypingSources,
} from "./shared/file-readonly";

const filename = "src/cad/methods/checkpoint-inspect.py";

const hasPath = (
  data: JsonValue
): data is { readonly [key: string]: JsonValue } =>
  data !== null &&
  typeof data === "object" &&
  !Array.isArray(data) &&
  Object.hasOwn(data, "path");

const checkpointPath = (data: JsonValue): string => {
  if (!hasPath(data) || Object.keys(data).some((key) => key !== "path"))
    throw new Error("checkpoint.inspect accepts only path");
  const value = data["path"];
  if (typeof value !== "string")
    throw new Error("checkpoint.inspect path must be a string");
  return value;
};

export const cadMethod: CadMethodModule = {
  operation: "checkpoint.inspect",
  roots: ({ document }) => [
    "checkpoint_inspect",
    "_cad_readonly_input_path",
    "_cad_readonly_input_suffix_check",
    "_cad_readonly_input_file",
    "_cad_file_metadata",
    ...cadDocumentPinPlan(document, { narrowNameCID: true }).roots,
  ],
  conditions: ({ document }) =>
    cadDocumentPinPlan(document, { narrowNameCID: true }).conditions,
  definitions: [
    ...cadDocumentPinDefinitions,
    ...cadReadOnlyFileDefinitions,
    {
      symbol: "checkpoint_inspect",
      sourceId: "checkpoint.inspect.handler",
      dependencies: [
        { symbol: "_cad_readonly_input_path" },
        { symbol: "_cad_readonly_input_suffix_check" },
        { symbol: "_cad_readonly_input_file" },
        { symbol: "_cad_file_metadata" },
      ],
    },
  ],
  sources: [
    ...cadDocumentPinSources,
    ...cadReadOnlyFileSources,
    {
      id: "checkpoint.inspect.handler",
      filename,
      symbol: "checkpoint_inspect",
    },
  ],
  typingSources: [
    ...cadDocumentPinTypingSources,
    ...cadReadOnlyFileTypingSources,
  ],
  buildWrapper: ({ data, document }) => {
    const path = checkpointPath(data);
    const pinPlan = cadDocumentPinPlan(document, { narrowNameCID: true });
    const narrowNameCID = pinPlan.conditions.documentPinNarrowNameCID === true;
    const hasVersion =
      document.version !== undefined && document.version !== null;
    const hasFileId = document.fileId !== undefined && document.fileId !== null;
    const pinDocumentType = hasVersion
      ? "_CadPinVersionDocument"
      : hasFileId
        ? "_CadPinFileIdDocument"
        : "_CadPinDocument";
    const pinFields = [
      `"name": ${JSON.stringify(document.name)}`,
      `"creationId": ${JSON.stringify(document.creationId)}`,
      ...(hasFileId ? [`"fileId": ${JSON.stringify(document.fileId)}`] : []),
      ...(hasVersion ? [`"version": ${JSON.stringify(document.version)}`] : []),
    ];

    return [
      "import adsk.core",
      "import json",
      ...(!narrowNameCID ? ["from typing import cast"] : []),
      narrowNameCID
        ? "app = adsk.core.Application.get()"
        : `app = cast("_CadPinApplication[${pinDocumentType}]", adsk.core.Application.get())`,
      `pin: dict[str, object] = {${pinFields.join(", ")}}`,
      ...pinPlan.selectionLines(),
      `print(json.dumps(checkpoint_inspect(${JSON.stringify(path)}), allow_nan=False))`,
      "",
    ].join("\n");
  },
};
